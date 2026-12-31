#!/usr/bin/env python3
"""API local autenticada para editar escalas privadas e montar prévias."""

import copy
import datetime as dt
import hashlib
import hmac
import json
import os
import secrets
import sys
import tempfile
import threading
import re
import time
import urllib.error
import urllib.request
import urllib.parse
import subprocess
import shlex
import shutil
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    from scripts.vps import avisos_whatsapp, divulgacao, escalas
    from scripts.vps import mensagens, motor_modelo
except ModuleNotFoundError:
    import avisos_whatsapp
    import divulgacao
    import escalas
    import mensagens
    import motor_modelo

VIDA_CODIGO_SEGUNDOS = 120   # código de um uso que o atalho entrega ao navegador (SOL-20261229-28)
MAX_TROCAS_ERRADAS = 5
ROTAS = ("/escalas", "/escalas/pendencias-contato", "/previa", "/modelos", "/modelo/previa", "/modelo/gerar", "/sessao/par", "/sessao/trocar",
         "/sessao/encerrar", "/divulgacao")

# SOL-20261229-72: a página do administrador é servida pela MESMA origem da API (o túnel local
# http://127.0.0.1:18763). Página local falando com API local não dispara o pedido de "acesso à
# rede local" do Chrome/Edge. O conteúdo é o site público, buscado do GitHub Pages pela VPS;
# nenhum dado privado passa por este caminho.
SITE_ORIGEM = "https://flaviocom.github.io"
PREFIXO_SITE = "/escala-porteiros/"
CAMINHO_SITE = re.compile(r"^/escala-porteiros/(?:[A-Za-z0-9_.\-]+/)*[A-Za-z0-9_.\-]*$")
LIMITE_ARQUIVO_SITE = 8 * 1024 * 1024
TIPOS_SITE = ("text/html", "text/css", "application/javascript", "text/javascript", "application/json",
              "image/", "font/", "application/manifest+json", "text/plain", "application/octet-stream")

VIDA_SESSAO_WEB_SEGUNDOS = 30 * 24 * 60 * 60
VIDA_CODIGO_WEB_SEGUNDOS = 5 * 60
MAX_PEDIDOS_CODIGO_WEB = 3
MAX_TENTATIVAS_CODIGO_WEB = 5
ROTAS_WEB = {
    "POST /api/auth/request-code", "POST /api/auth/verify-code", "GET /api/auth/session", "POST /api/auth/logout",
    "GET /api/admin/escalas", "PUT /api/admin/escalas", "POST /api/admin/escalas/pendencias-contato",
    "GET /api/admin/catalogo-modelos", "POST /api/admin/previas",
    "POST /api/admin/modelo/previa", "POST /api/admin/modelo/gerar",
    "GET /api/admin/publish/status", "POST /api/admin/publish",
    "GET /api/admin/divulgacao", "POST /api/admin/divulgacao",
}
ARQUIVOS_PUBLICOS = {"blocos.json", "pessoas.json", "config.json"}
PASTAS_PUBLICACAO = ("public/dados", "docs/dados")
REPOSITORIO_GIT_PUBLICACAO = "git@github.com:flaviocom/escala-porteiros.git"


def _contem_telefone(valor):
    if not isinstance(valor, str):
        return False
    sem_datas = re.sub(r"\b(?:\d{4}[-/]\d{2}[-/]\d{2}|\d{2}[-/]\d{2}[-/]\d{4})\b", "", valor)
    return re.search(r"\+?\d(?:[\s().-]*\d){7,14}", sem_datas) is not None


def preparar_dado_publico(nome, conteudo):
    """Allowlist espelhada em src/dominio/pessoas-publicas.ts antes de qualquer escrita pública."""
    if nome not in ARQUIVOS_PUBLICOS or not isinstance(conteudo, dict):
        raise ErroRequisicao(400, "arquivo de publicação inválido")
    chaves_privadas = {"telefone", "fone", "phone", "phonenumber", "mobile", "mobilenumber", "celular",
                       "whatsapp", "whatsappnumber", "jid", "nomecompleto", "fullname", "comochamar", "callingname"}
    if nome == "pessoas.json":
        pessoas = conteudo.get("pessoas")
        if set(conteudo) != {"versao", "pessoas"} or conteudo.get("versao") != 1 or not isinstance(pessoas, list):
            raise ErroRequisicao(400, "lista pública de pessoas inválida")
        limpas = []
        for pessoa in pessoas:
            if not isinstance(pessoa, dict) or not isinstance(pessoa.get("id"), str) or not isinstance(pessoa.get("nome"), str):
                raise ErroRequisicao(400, "pessoa pública inválida")
            if _contem_telefone(pessoa["id"]) or _contem_telefone(pessoa["nome"]):
                raise ErroRequisicao(400, "nome ou identificador parece conter telefone")
            def limpar(valor):
                if isinstance(valor, str):
                    return None if _contem_telefone(valor) else valor
                if isinstance(valor, (int, float)) and not isinstance(valor, bool):
                    return valor if abs(valor) < 10_000_000 else None
                if isinstance(valor, list):
                    return [item for entrada in valor if (item := limpar(entrada)) is not None]
                if isinstance(valor, dict):
                    return {chave: item for chave, entrada in valor.items()
                            if re.sub(r"[^a-z0-9]", "", str(chave).lower()) not in chaves_privadas
                            and (item := limpar(entrada)) is not None}
                return valor
            restricoes = limpar(pessoa.get("restricoes") or {})
            limpas.append({"id": pessoa["id"], "nome": pessoa["nome"], "ativo": pessoa.get("ativo"),
                           "restricoes": restricoes if isinstance(restricoes, dict) else {}})
        return {"versao": 1, "pessoas": limpas}

    def conferir(valor):
        if isinstance(valor, str) and _contem_telefone(valor):
            raise ErroRequisicao(400, "conteúdo contém dado de contato privado")
        if isinstance(valor, list):
            for item in valor:
                conferir(item)
        elif isinstance(valor, dict):
            for chave, item in valor.items():
                normalizada = re.sub(r"[^a-z0-9]", "", str(chave).lower())
                if normalizada in chaves_privadas:
                    raise ErroRequisicao(400, "conteúdo contém campo privado")
                conferir(item)
    conferir(conteudo)
    return conteudo


def enviar_codigo_de_acesso(numero, codigo, ambiente):
    """Envia o OTP pelo remetente Evolution já configurado e validado na VPS."""
    cfg = avisos_whatsapp.configuracao(ambiente)
    if not cfg["sufixo"]:
        raise ErroRequisicao(503, "acesso indisponível")
    chave = avisos_whatsapp.exigir_envio(cfg)
    cliente = avisos_whatsapp.Evolution(cfg["url"], chave, cfg["instancia"], tentativas=1)
    cliente.conferir_remetente(cfg["sufixo"])
    return cliente.enviar_texto(numero, f"Código para entrar na escala: {codigo}. Válido por 5 minutos. Não compartilhe.")


def ambiente_git_restrito(ambiente):
    chave = ambiente.get("ESCALAS_GIT_CHAVE", "")
    hosts = ambiente.get("ESCALAS_GIT_HOSTS", "")
    if not chave or not hosts or not os.path.isabs(chave) or not os.path.isabs(hosts):
        raise ErroRequisicao(503, "publicação indisponível")
    if not os.path.isfile(chave) or not os.path.isfile(hosts):
        raise ErroRequisicao(503, "publicação indisponível")
    binario_git = shutil.which("git")
    if not binario_git:
        raise ErroRequisicao(503, "publicação indisponível")
    comando_ssh = " ".join(("ssh", "-i", shlex.quote(chave), "-o", "IdentitiesOnly=yes",
                            "-o", "StrictHostKeyChecking=yes", "-o", "BatchMode=yes",
                            "-o", "ConnectTimeout=10", "-o", "UserKnownHostsFile=" + shlex.quote(hosts)))
    env = {"PATH": os.path.dirname(binario_git), "HOME": tempfile.gettempdir(), "LANG": "C.UTF-8",
           "LC_ALL": "C.UTF-8", "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1",
           "GIT_CONFIG_GLOBAL": os.devnull, "GIT_SSH_COMMAND": comando_ssh, "GIT_SSH_VARIANT": "ssh"}
    return binario_git, env


def executar_git(args, cwd, ambiente, timeout=60):
    binario, env = ambiente_git_restrito(ambiente)
    try:
        resultado = subprocess.run([binario, *args], cwd=cwd, env=env, text=True,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   timeout=timeout, check=False)
    except (OSError, subprocess.TimeoutExpired):
        raise ErroRequisicao(503, "operação com o GitHub expirou ou falhou")
    if resultado.returncode != 0:
        raise ErroRequisicao(503, "operação com o GitHub falhou; confira o histórico antes de repetir")
    return resultado.stdout.strip()


def publicar_dado_git(modo, nome=None, conteudo=None, ambiente=None, repositorio=REPOSITORIO_GIT_PUBLICACAO):
    """Confere acesso ou publica dois JSON permitidos por um único commit, via chave exclusiva."""
    ambiente = ambiente or {}
    if modo not in ("status", "dry-run", "publicar"):
        raise ErroRequisicao(400, "operação de publicação inválida")
    with tempfile.TemporaryDirectory(prefix="escala-git-") as temporario:
        checkout = os.path.join(temporario, "repo")
        executar_git(["clone", "--depth=1", "--branch", "main", repositorio, checkout], temporario, ambiente)
        executar_git(["push", "--dry-run", "origin", "HEAD:main"], checkout, ambiente)
        if modo == "status":
            return {"ok": True, "podePublicar": True}
        if nome not in ARQUIVOS_PUBLICOS or not isinstance(conteudo, dict):
            raise ErroRequisicao(400, "arquivo de publicação inválido")
        caminhos = [f"{pasta}/{nome}" for pasta in PASTAS_PUBLICACAO]
        texto = json.dumps(preparar_dado_publico(nome, conteudo), ensure_ascii=False, indent=2) + "\n"
        for caminho in caminhos:
            destino = os.path.realpath(os.path.join(checkout, *caminho.split("/")))
            if os.path.commonpath((checkout, destino)) != os.path.realpath(checkout):
                raise ErroRequisicao(400, "caminho de publicação recusado")
            os.makedirs(os.path.dirname(destino), exist_ok=True)
            with open(destino, "w", encoding="utf-8", newline="\n") as arquivo:
                arquivo.write(texto)
        if modo == "dry-run":
            return {"ok": True, "dryRun": True, "commits": [], "arquivosConferidos": 2}
        executar_git(["add", "--", *caminhos], checkout, ambiente)
        executar_git(["-c", "user.name=Flavio Oliveira", "-c", "user.email=flaviocom@users.noreply.github.com",
                      "-c", "core.hooksPath=/dev/null", "commit", "-m",
                      "dados: atualizar arquivo pelo painel administrativo"], checkout, ambiente)
        sha = executar_git(["rev-parse", "HEAD"], checkout, ambiente)
        executar_git(["push", "origin", "HEAD:main"], checkout, ambiente)
        return {"ok": True, "commits": [{"caminho": caminho, "sha": sha} for caminho in caminhos]}


def buscar_site_publico(caminho):
    """Busca um arquivo do site público. Devolve (status, tipo, bytes)."""
    pedido = urllib.request.Request(SITE_ORIGEM + caminho, headers={"User-Agent": "escalas-api"})
    try:
        with urllib.request.urlopen(pedido, timeout=10) as resposta:
            dados = resposta.read(LIMITE_ARQUIVO_SITE + 1)
            if len(dados) > LIMITE_ARQUIVO_SITE:
                return 502, "text/plain; charset=utf-8", b""
            return 200, resposta.headers.get("Content-Type", "application/octet-stream"), dados
    except urllib.error.HTTPError as erro:
        return (404 if erro.code == 404 else 502), "text/plain; charset=utf-8", b""
    except Exception:
        return 502, "text/plain; charset=utf-8", b""


ORIGEM_PERMITIDA = "https://flaviocom.github.io"
HOST_PERMITIDO = "127.0.0.1:18763"
PORTA = 18763
LIMITE_CORPO = 1024 * 1024
VIDA_TOKEN_SEGUNDOS = 60 * 60
BANCO_PADRAO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "escalas.json")
BLOQUEIOS_PADRAO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "bloqueios.json")
ENV_PADRAO = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
ENV_ADMIN_PADRAO = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env-admin")


class ErroRequisicao(Exception):
    def __init__(self, status, mensagem):
        super().__init__(mensagem)
        self.status = status
        self.mensagem = mensagem


@contextmanager
def trava_arquivo(caminho):
    """Serializa leituras e gravações entre requisições e processos locais."""
    trava = caminho + ".lock"
    os.makedirs(os.path.dirname(os.path.abspath(trava)), exist_ok=True)
    with open(trava, "a+b") as arquivo:
        os.chmod(trava, 0o600)
        if os.name == "nt":
            import msvcrt
            arquivo.seek(0, os.SEEK_END)
            if arquivo.tell() == 0:
                arquivo.write(b"\0")
                arquivo.flush()
            arquivo.seek(0)
            msvcrt.locking(arquivo.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(arquivo.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            if os.name == "nt":
                arquivo.seek(0)
                msvcrt.locking(arquivo.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(arquivo.fileno(), fcntl.LOCK_UN)


def banco_vazio():
    return {"versao": 1, "revisao": 0, "escalas": []}


def ler_banco(caminho):
    if not os.path.exists(caminho):
        return banco_vazio()
    try:
        with open(caminho, "r", encoding="utf-8") as arquivo:
            banco = json.load(arquivo)
    except (OSError, UnicodeError, json.JSONDecodeError):
        raise ErroRequisicao(500, "banco indisponível")
    if (not isinstance(banco, dict) or banco.get("versao") not in (1, 2)
            or type(banco.get("revisao")) is not int or not isinstance(banco.get("escalas"), list)):
        raise ErroRequisicao(500, "banco indisponível")
    # R3 (versão 1) ganha lembretes e horários na leitura; o disco só muda no próximo salvamento.
    return mensagens.normalizar_banco(banco)


def gravar_banco_atomico(caminho, banco):
    pasta = os.path.dirname(os.path.abspath(caminho))
    os.makedirs(pasta, mode=0o700, exist_ok=True)
    descritor, temporario = tempfile.mkstemp(prefix=".escalas-", suffix=".tmp", dir=pasta)
    try:
        try:
            os.fchmod(descritor, 0o600)
        except AttributeError:
            os.chmod(temporario, 0o600)
        with os.fdopen(descritor, "w", encoding="utf-8") as arquivo:
            json.dump(banco, arquivo, ensure_ascii=False, separators=(",", ":"))
            arquivo.flush()
            os.fsync(arquivo.fileno())
        os.replace(temporario, caminho)
        os.chmod(caminho, 0o600)
        if hasattr(os, "O_DIRECTORY"):
            pasta_fd = os.open(pasta, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(pasta_fd)
            finally:
                os.close(pasta_fd)
    finally:
        try:
            os.unlink(temporario)
        except FileNotFoundError:
            pass


def carregar_bloqueios(caminho, env_arquivo=ENV_PADRAO, ambiente=None):
    try:
        configuracao = dict(os.environ if ambiente is None else ambiente)
        avisos_whatsapp.carregar_env_arquivo(env_arquivo, configuracao)
        esperado = configuracao.get("ESCALAS_BLOQUEIOS_SHA256")
        return escalas.carregar_bloqueios_verificados(caminho, esperado)
    except Exception:
        raise ErroRequisicao(500, "bloqueios indisponíveis")


def validar_protecao(origem, novo):
    if not isinstance(origem, dict) or not isinstance(novo, dict):
        raise ErroRequisicao(400, "banco inválido")
    antigas = {e.get("id"): e for e in origem.get("escalas", []) if isinstance(e, dict)}
    novas = {e.get("id"): e for e in novo.get("escalas", []) if isinstance(e, dict)}
    if len(antigas) != len(origem.get("escalas", [])) or len(novas) != len(novo.get("escalas", [])):
        raise ErroRequisicao(400, "banco inválido")
    if set(antigas) - set(novas):
        raise ErroRequisicao(400, "não é permitido remover escalas")
    for escala_id, antiga in antigas.items():
        atual = novas[escala_id]
        if antiga.get("origem") != atual.get("origem") or antiga.get("teste") != atual.get("teste"):
            raise ErroRequisicao(400, "origem e tipo de teste não podem ser alterados")
        if antiga.get("origem") == "publicada" and antiga.get("alocacoes") != atual.get("alocacoes"):
            raise ErroRequisicao(400, "alocações publicadas são imutáveis")
        antigas_pessoas = antiga.get("pessoas", [])
        novas_pessoas = atual.get("pessoas", [])
        ids_antigos = {p.get("id") for p in antigas_pessoas if isinstance(p, dict)}
        ids_novos = {p.get("id") for p in novas_pessoas if isinstance(p, dict)}
        if len(ids_antigos) != len(antigas_pessoas) or len(ids_novos) != len(novas_pessoas):
            raise ErroRequisicao(400, "cadastro de pessoas inválido")
        if ids_antigos - ids_novos:
            raise ErroRequisicao(400, "não é permitido remover pessoas")
        novos_lembretes = {l.get("id"): l for l in atual.get("lembretes", []) or [] if isinstance(l, dict)}
        for lem in antiga.get("lembretes", []) or []:
            if isinstance(lem, dict) and lem.get("id") not in novos_lembretes:
                # Excluir e recriar com o mesmo id zeraria o histórico (achado A7): desligue em vez disso.
                raise ErroRequisicao(400, "lembrete salvo não pode ser excluído; desligue-o")
            if isinstance(lem, dict) and lem.get("id") in novos_lembretes:
                try:
                    mensagens.conferir_alteracao_de_modelo(lem.get("modelo"), novos_lembretes[lem["id"]].get("modelo"))
                except mensagens.ModeloInvalido as e:
                    raise ErroRequisicao(400, str(e))
    if sum(1 for escala in novas.values() if escala.get("origem") == "publicada") > 1:
        raise ErroRequisicao(400, "é permitido apenas uma escala publicada")


def pendencias_contato(escala, publicado, bloqueios, hoje=None):
    """Resumo autenticado dos escalados próximos sem canal válido; nunca devolve lista de bloqueios."""
    if escala.get("origem") != "publicada":
        return []
    pessoas, blocos, _ = publicado
    hoje = hoje or avisos_whatsapp.hoje_sao_paulo().date()
    fim = hoje + dt.timedelta(days=6)
    atuais = {p.get("id"): p for p in pessoas.get("pessoas", []) if isinstance(p, dict) and p.get("ativo") is True}
    contatos = {p.get("id"): p for p in escala.get("pessoas", []) if isinstance(p, dict)}
    pendentes = {}
    for bloco in (blocos or {}).get("blocos", []):
        for turno in bloco.get("turnos", []):
            data = turno.get("data")
            if not isinstance(data, str) or not hoje.isoformat() <= data <= fim.isoformat() or turno.get("santaCeia"):
                continue
            for pid in turno.get("pessoas") or []:
                if pid not in atuais or pid in pendentes:
                    continue
                contato = contatos.get(pid)
                nome = atuais[pid].get("nome") or "Pessoa escalada"
                bloqueado = pid in bloqueios.get("ids", set())
                if not contato:
                    status = "sem cadastro"
                elif contato.get("ativo") is not True:
                    status = "desativado"
                else:
                    telefone = avisos_whatsapp.normalizar_telefone(contato.get("telefone"))
                    if not telefone:
                        status = "sem telefone"
                    elif avisos_whatsapp.equivalentes_telefone(telefone).intersection(bloqueios.get("telefones", set())):
                        status = "sem WhatsApp"
                        bloqueado = True
                    else:
                        continue
                if pid in bloqueios.get("ids", set()):
                    bloqueado = True
                pendentes[pid] = {"pessoaId": pid, "nome": nome, "status": status, "bloqueado": bloqueado}
    return sorted(pendentes.values(), key=lambda x: (x["nome"].casefold(), x["pessoaId"]))


def criar_servidor(host="127.0.0.1", porta=PORTA, banco=BANCO_PADRAO,
                   bloqueios=BLOQUEIOS_PADRAO, token=None, expira_em=None,
                   env_arquivo=ENV_PADRAO, ambiente=None, motor=None, publicado=None,
                   buscar_site=None, encerrar=None, enviar_codigo=None, git_publicador=None,
                   publico_seguro=False, arquivo_sessoes=None):
    token = token or secrets.token_urlsafe(32)
    expira_em = expira_em if expira_em is not None else time.monotonic() + VIDA_TOKEN_SEGUNDOS
    caminho_banco = os.path.abspath(banco)
    caminho_bloqueios = os.path.abspath(bloqueios)
    caminho_env = os.path.abspath(env_arquivo)
    # Código de um uso: o atalho pede com a chave; o navegador troca pela chave UMA vez.
    sessao = {"codigo": None, "validade": 0.0, "erradas": 0, "trava": threading.Lock()}
    cache_publicado = {"em": 0.0, "dados": None}
    buscar_site = buscar_site or buscar_site_publico
    cache_site = {}  # caminho -> (momento, status, tipo, dados); arquivos com hash ficam, os demais 30 s
    web = {"codigo_hash": None, "codigo_expira": 0.0, "erros": 0, "pedidos": [],
           "trava": threading.Lock()}
    conf_web = dict(os.environ if ambiente is None else ambiente)
    avisos_whatsapp.carregar_env_arquivo(caminho_env, conf_web)
    origem_web = conf_web.get("ESCALAS_ADMIN_ORIGEM", "").rstrip("/")
    caminho_sessoes = os.path.abspath(arquivo_sessoes or conf_web.get(
        "ESCALAS_ADMIN_SESSOES_ARQUIVO", os.path.join(os.path.dirname(caminho_banco), "sessoes-admin.json")))

    def ler_sessoes():
        if not os.path.exists(caminho_sessoes):
            return {}
        try:
            with open(caminho_sessoes, "r", encoding="utf-8") as arquivo:
                valor = json.load(arquivo)
            if not isinstance(valor, dict) or valor.get("versao") != 1 or not isinstance(valor.get("sessoes"), dict):
                raise ValueError("formato")
            return {k: v for k, v in valor["sessoes"].items()
                    if isinstance(k, str) and type(v) in (int, float) and v > time.time()}
        except Exception:
            raise ErroRequisicao(503, "sessão indisponível")

    def gravar_sessoes(sessoes):
        gravar_banco_atomico(caminho_sessoes, {"versao": 1, "sessoes": sessoes})

    def operar_git(modo, nome=None, conteudo=None):
        if git_publicador is not None:
            return git_publicador(modo, nome, conteudo)
        conf = dict(os.environ if ambiente is None else ambiente)
        avisos_whatsapp.carregar_env_arquivo(caminho_env, conf)
        avisos_whatsapp.carregar_env_arquivo(ENV_ADMIN_PADRAO, conf)
        return publicar_dado_git(modo, nome, conteudo, conf)

    def preparar_publicacao(pedido):
        if not isinstance(pedido, dict) or pedido.get("nome") not in ARQUIVOS_PUBLICOS:
            raise ErroRequisicao(400, "arquivo de publicação inválido")
        if type(pedido.get("dryRun")) is not bool:
            raise ErroRequisicao(400, "informe se deseja apenas conferir a publicação")
        nome = pedido["nome"]
        conteudo = preparar_dado_publico(nome, pedido.get("conteudo"))
        return operar_git("dry-run" if pedido["dryRun"] else "publicar", nome, conteudo)

    def ler_publicado():
        if publicado is not None:
            return publicado()
        if time.monotonic() - cache_publicado["em"] > 60 or cache_publicado["dados"] is None:
            cache_publicado["dados"] = avisos_whatsapp.carregar_publicado(avisos_whatsapp.SITE_PADRAO)
            cache_publicado["em"] = time.monotonic()
        return cache_publicado["dados"]

    def ambiente_motor():
        conf = dict(os.environ if ambiente is None else ambiente)
        avisos_whatsapp.carregar_env_arquivo(caminho_env, conf)
        return conf

    class Manipulador(BaseHTTPRequestHandler):
        timeout = 10
        server_version = "EscalasAPI"
        sys_version = ""

        def log_message(self, formato, *args):
            return

        def send_error(self, code, message=None, explain=None):
            self.resposta(code, {"erro": "requisição inválida"})

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            self.send_header("Pragma", "no-cache")
            self.send_header("X-Content-Type-Options", "nosniff")
            super().end_headers()

        def resposta(self, status, objeto=None, cabecalhos=None):
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            if self.headers.get("Origin") == ORIGEM_PERMITIDA:
                self.send_header("Access-Control-Allow-Origin", ORIGEM_PERMITIDA)
                self.send_header("Vary", "Origin")
            if cabecalhos:
                for nome, valor in cabecalhos.items():
                    self.send_header(nome, valor)
            dados = b"" if objeto is None else json.dumps(
                objeto, ensure_ascii=False, separators=(",", ":")
            ).encode("utf-8")
            self.send_header("Content-Length", str(len(dados)))
            self.end_headers()
            if dados:
                self.wfile.write(dados)

        def erro(self, status, mensagem):
            self.resposta(status, {"erro": mensagem})

        def origem_local(self):
            endereco, porta_real = self.server.server_address[:2]
            return f"http://{endereco}:{porta_real}"

        def validar_host(self):
            host = self.headers.get("Host", "").lower()
            local = urllib.parse.urlsplit(self.origem_local()).netloc.lower()
            publico = urllib.parse.urlsplit(origem_web).netloc.lower() if origem_web else ""
            if host not in (local, publico):
                raise ErroRequisicao(403, "host recusado")

        def validar_origem_host(self):
            self.validar_host()
            origem = self.headers.get("Origin")
            if origem in (ORIGEM_PERMITIDA, self.origem_local(), origem_web):
                return
            # GET da própria página local: o navegador não manda Origin, mas marca same-origin.
            if origem is None and self.headers.get("Sec-Fetch-Site") == "same-origin":
                return
            raise ErroRequisicao(403, "origem recusada")

        def validar_origem_web(self):
            origem_esperada = origem_web or self.origem_local()
            host_esperado = urllib.parse.urlsplit(origem_esperada).netloc
            if self.headers.get("Host", "").lower() != host_esperado.lower():
                raise ErroRequisicao(403, "host recusado")
            origem = self.headers.get("Origin")
            if origem == origem_esperada:
                return
            if origem is None and self.headers.get("Sec-Fetch-Site") == "same-origin":
                return
            raise ErroRequisicao(403, "origem recusada")

        def cookie_sessao(self):
            bruto = self.headers.get("Cookie", "")
            for parte in bruto.split(";"):
                nome, separador, valor = parte.strip().partition("=")
                if separador and nome == "escala_admin":
                    return valor
            return ""

        def sessao_web_valida(self):
            valor = self.cookie_sessao()
            if not valor:
                return False
            digest = hashlib.sha256(valor.encode("utf-8")).hexdigest()
            agora = time.time()
            with web["trava"]:
                sessoes = ler_sessoes()
                validade = sessoes.get(digest, 0)
                if validade <= agora:
                    if digest in sessoes:
                        del sessoes[digest]
                        gravar_sessoes(sessoes)
                    return False
                return True

        def cookie_header(self, valor, expira=False):
            seguro = "; Secure" if publico_seguro or origem_web.startswith("https://") else ""
            if expira:
                return f"escala_admin=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax{seguro}"
            return (f"escala_admin={valor}; Path=/; Max-Age={VIDA_SESSAO_WEB_SEGUNDOS}; "
                    f"HttpOnly; SameSite=Lax{seguro}")

        def solicitar_codigo_web(self):
            p = self.corpo_json()
            if not isinstance(p, dict) or set(p) - {""}:
                raise ErroRequisicao(400, "pedido inválido")
            conf = dict(os.environ if ambiente is None else ambiente)
            avisos_whatsapp.carregar_env_arquivo(caminho_env, conf)
            destino = re.sub(r"\D", "", conf.get("ESCALAS_ADMIN_TELEFONE", ""))
            if not 10 <= len(destino) <= 15 or not destino.endswith("2614"):
                raise ErroRequisicao(503, "acesso indisponível")
            agora = time.monotonic()
            with web["trava"]:
                web["pedidos"] = [momento for momento in web["pedidos"] if agora - momento < 900]
                if len(web["pedidos"]) >= MAX_PEDIDOS_CODIGO_WEB:
                    raise ErroRequisicao(429, "aguarde antes de pedir outro código")
                web["pedidos"].append(agora)
                codigo = f"{secrets.randbelow(1_000_000):06d}"
                web["codigo_hash"] = hashlib.sha256(codigo.encode("ascii")).hexdigest()
                web["codigo_expira"] = agora + VIDA_CODIGO_WEB_SEGUNDOS
                web["erros"] = 0
            try:
                resultado = (enviar_codigo or (lambda n, c: enviar_codigo_de_acesso(n, c, conf)))(destino, codigo)
                if not isinstance(resultado, dict) or resultado.get("resultado") != "enviado":
                    raise ErroRequisicao(503, "não foi possível enviar o código")
            except ErroRequisicao:
                raise
            except Exception:
                with web["trava"]:
                    web["codigo_hash"] = None
                raise ErroRequisicao(503, "não foi possível enviar o código")
            self.resposta(200, {"ok": True})

        def conferir_codigo_web(self):
            pedido = self.corpo_json()
            codigo = pedido.get("code") if isinstance(pedido, dict) else None
            agora = time.monotonic()
            with web["trava"]:
                hash_recebido = hashlib.sha256(codigo.encode("ascii", errors="ignore")).hexdigest() if isinstance(codigo, str) else ""
                valido = (isinstance(codigo, str) and re.fullmatch(r"\d{6}", codigo) is not None
                          and web["codigo_hash"] is not None and web["erros"] < MAX_TENTATIVAS_CODIGO_WEB
                          and agora < web["codigo_expira"]
                          and hmac.compare_digest(hash_recebido, web["codigo_hash"]))
                if not valido:
                    web["erros"] += 1
                    if web["erros"] >= MAX_TENTATIVAS_CODIGO_WEB or agora >= web["codigo_expira"]:
                        web["codigo_hash"] = None
                    raise ErroRequisicao(401, "código inválido ou expirado")
                web["codigo_hash"] = None
                sessao = secrets.token_urlsafe(32)
                digest = hashlib.sha256(sessao.encode("utf-8")).hexdigest()
                sessoes = ler_sessoes()
                sessoes[digest] = time.time() + VIDA_SESSAO_WEB_SEGUNDOS
                gravar_sessoes(sessoes)
            self.resposta(200, {"authenticated": True}, {"Set-Cookie": self.cookie_header(sessao)})

        def publicar_web(self):
            if not self.sessao_web_valida():
                raise ErroRequisicao(401, "não autenticado")
            pedido = self.corpo_json()
            resultado = preparar_publicacao(pedido)
            self.resposta(200, resultado)

        def servir_site(self, metodo):
            """Entrega a página pública na origem local (só GET/HEAD, só o prefixo do site)."""
            try:
                self.validar_host()
            except ErroRequisicao as erro:
                self.erro(erro.status, erro.mensagem)
                return
            caminho = self.path.split("?", 1)[0]
            if metodo in ("GET", "HEAD") and caminho == "/favicon.ico":
                self.send_response(204)
                self.end_headers()
                return
            if metodo in ("GET", "HEAD") and caminho in ("/", PREFIXO_SITE.rstrip("/")):
                self.send_response(302)
                destino = ("/escala-porteiros/#/admin" if origem_web and
                           self.headers.get("Host", "").lower() == urllib.parse.urlsplit(origem_web).netloc.lower()
                           else PREFIXO_SITE)
                self.send_header("Location", destino)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if metodo not in ("GET", "HEAD") or ".." in caminho or not CAMINHO_SITE.match(caminho):
                self.erro(404, "rota não encontrada")
                return
            if caminho.endswith("/"):
                caminho += "index.html"
            fixo = "/assets/" in caminho
            guardado = cache_site.get(caminho)
            if guardado and (fixo or time.monotonic() - guardado[0] < 30):
                _, status, tipo, dados = guardado
            else:
                status, tipo, dados = buscar_site(caminho)
                if status == 200 and not any(tipo.startswith(t) for t in TIPOS_SITE):
                    status, tipo, dados = 502, "text/plain; charset=utf-8", b""
                if status == 200:
                    cache_site[caminho] = (time.monotonic(), status, tipo, dados)
            if status != 200:
                self.erro(status, "arquivo do site indisponível")
                return
            self.send_response(200)
            self.send_header("Content-Type", tipo)
            self.send_header("Content-Length", str(len(dados)))
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Frame-Options", "DENY")
            self.end_headers()
            if metodo == "GET":
                self.wfile.write(dados)

        def validar_token(self):
            if time.monotonic() >= expira_em:
                raise ErroRequisicao(401, "token expirado")
            cabecalho = self.headers.get("Authorization", "")
            prefixo = "Bearer "
            fornecido = cabecalho[len(prefixo):] if cabecalho.startswith(prefixo) else ""
            if not hmac.compare_digest(fornecido.encode("utf-8"), token.encode("utf-8")):
                raise ErroRequisicao(401, "não autenticado")

        def corpo_json(self):
            tamanho = self.headers.get("Content-Length")
            if tamanho is None or not tamanho.isdecimal():
                raise ErroRequisicao(411, "tamanho do corpo inválido")
            tamanho = int(tamanho)
            if tamanho > LIMITE_CORPO:
                self.close_connection = True
                raise ErroRequisicao(413, "corpo excede o limite")
            if tamanho == 0:
                raise ErroRequisicao(400, "corpo inválido")
            try:
                return json.loads(self.rfile.read(tamanho).decode("utf-8"))
            except (UnicodeError, json.JSONDecodeError):
                raise ErroRequisicao(400, "JSON inválido")

        def atender(self, metodo):
            caminho = self.path.split("?", 1)[0]
            chave_rota = f"{metodo} {caminho}"
            if chave_rota in ROTAS_WEB:
                try:
                    self.validar_origem_web()
                    if metodo == "POST" and caminho == "/api/auth/request-code":
                        self.solicitar_codigo_web()
                        return
                    if metodo == "POST" and caminho == "/api/auth/verify-code":
                        self.conferir_codigo_web()
                        return
                    if metodo == "GET" and caminho == "/api/auth/session":
                        valido = self.sessao_web_valida()
                        self.resposta(200, {"authenticated": valido})
                        return
                    if metodo == "POST" and caminho == "/api/auth/logout":
                        digest = hashlib.sha256(self.cookie_sessao().encode("utf-8")).hexdigest()
                        with web["trava"]:
                            sessoes = ler_sessoes()
                            sessoes.pop(digest, None)
                            gravar_sessoes(sessoes)
                        self.resposta(200, {"ok": True}, {"Set-Cookie": self.cookie_header("", expira=True)})
                        return
                    if not self.sessao_web_valida():
                        raise ErroRequisicao(401, "não autenticado")
                    aliases = {
                        "/api/admin/escalas": "/escalas",
                        "/api/admin/escalas/pendencias-contato": "/escalas/pendencias-contato",
                        "/api/admin/catalogo-modelos": "/modelos",
                        "/api/admin/previas": "/previa",
                        "/api/admin/modelo/previa": "/modelo/previa",
                        "/api/admin/modelo/gerar": "/modelo/gerar",
                        "/api/admin/divulgacao": "/divulgacao",
                    }
                    if caminho == "/api/admin/publish/status":
                        try:
                            publicador = operar_git("status")
                        except ErroRequisicao:
                            publicador = {"ok": False, "podePublicar": False}
                        if not isinstance(publicador, dict) or publicador.get("ok") is not True:
                            self.resposta(200, {"ok": True, "podePublicar": False,
                                                "erro": "A VPS não confirmou permissão para publicar."})
                        else:
                            self.resposta(200, {"ok": True, "podePublicar": publicador.get("podePublicar") is True})
                        return
                    if caminho == "/api/admin/publish":
                        self.publicar_web()
                        return
                    rota_antiga = aliases.get(caminho)
                    if not rota_antiga:
                        raise ErroRequisicao(404, "rota não encontrada")
                    original_path = self.path
                    self.path = rota_antiga
                    try:
                        self._atender_legado(metodo, sessao_validada=True)
                    finally:
                        self.path = original_path
                    return
                except ErroRequisicao as erro:
                    self.erro(erro.status, erro.mensagem)
                except (BrokenPipeError, ConnectionResetError):
                    return
                except Exception:
                    self.erro(500, "falha interna")
                return
            if caminho not in ROTAS:
                self.servir_site(metodo)
                return
            self._atender_legado(metodo)

        def _atender_legado(self, metodo, sessao_validada=False):
            try:
                if (origem_web and self.headers.get("Host", "").lower()
                        == urllib.parse.urlsplit(origem_web).netloc.lower() and not sessao_validada):
                    raise ErroRequisicao(404, "rota não encontrada")
                self.validar_origem_host()
                rota = self.path
                if metodo == "OPTIONS":
                    self.preflight(rota)
                    return
                if metodo == "POST" and rota == "/sessao/trocar":
                    self.trocar_codigo()
                    return
                if not sessao_validada:
                    self.validar_token()
                if metodo == "POST" and rota == "/sessao/encerrar":
                    # "Desconectar" no site encerra o túnel: nada fica aberto à espera de Enter.
                    self.resposta(200, {"encerrado": True})
                    if encerrar:
                        threading.Thread(target=encerrar, daemon=True).start()
                    return
                if metodo == "POST" and rota == "/sessao/par":
                    with sessao["trava"]:
                        sessao["codigo"] = secrets.token_urlsafe(32)
                        sessao["validade"] = time.monotonic() + VIDA_CODIGO_SEGUNDOS
                        sessao["erradas"] = 0
                        codigo = sessao["codigo"]
                    self.resposta(200, {"codigo": codigo, "validadeSegundos": VIDA_CODIGO_SEGUNDOS})
                    return
                if metodo == "GET" and rota == "/modelos":
                    self.resposta(200, {
                        "variaveis": mensagens.VARIAVEIS, "opcionais": sorted(mensagens.OPCIONAIS),
                        "tamanhos": mensagens.TAMANHOS,
                        "aprovados": {k: {"nome": v["nome"], "texto": v["texto"]} for k, v in mensagens.MODELOS_APROVADOS.items()},
                    })
                    return
                if metodo == "POST" and rota == "/modelo/gerar":
                    p = self.corpo_json()
                    if not isinstance(p, dict):
                        raise ErroRequisicao(400, "pedido inválido")
                    try:
                        r = motor_modelo.gerar(p.get("objetivo"), p.get("tamanho"), p.get("cobertura"),
                                               str(p.get("escala") or "")[:80], str(p.get("atual") or "")[:2000],
                                               ambiente_motor(), **({"executar": motor} if motor else {}))
                    except ValueError as e:
                        raise ErroRequisicao(400, str(e))
                    except motor_modelo.MotorIndisponivel as e:
                        raise ErroRequisicao(503, str(e))
                    self.resposta(200, r)
                    return
                if metodo == "POST" and rota == "/modelo/previa":
                    p = self.corpo_json()
                    if not isinstance(p, dict) or not isinstance(p.get("lembrete"), dict):
                        raise ErroRequisicao(400, "pedido inválido")
                    lem = p["lembrete"]
                    if lem.get("cobertura") not in mensagens.COBERTURAS or type(lem.get("antecedencia")) is not int \
                            or not 0 <= lem["antecedencia"] <= 14:
                        raise ErroRequisicao(400, "tipo ou antecedência inválidos")
                    with trava_arquivo(caminho_banco):
                        atual = ler_banco(caminho_banco)
                    escala = next((e for e in atual.get("escalas", []) if e.get("id") == p.get("id")), None)
                    if escala is None:
                        raise ErroRequisicao(404, "escala não encontrada")
                    horarios = p.get("horarios")
                    if horarios is not None:
                        try:
                            escala = {**escala, "horarios": mensagens.validar_horarios(horarios)}
                        except mensagens.ModeloInvalido as e:
                            raise ErroRequisicao(400, str(e))
                    bloqueios_atuais = carregar_bloqueios(caminho_bloqueios, caminho_env, ambiente)
                    try:
                        import datetime as _dt
                        data = p.get("data")
                        if not isinstance(data, str) or _dt.date.fromisoformat(data).isoformat() != data:
                            raise ValueError
                        pub = ler_publicado() if escala.get("origem") == "publicada" else None
                        r = escalas.previa_de_modelo(escala, lem, p.get("texto"), data, bloqueios_atuais, pub)
                    except (ValueError, TypeError, KeyError):
                        raise ErroRequisicao(400, "prévia não pôde ser montada")
                    self.resposta(200, r)
                    return
                if rota == "/divulgacao" and metodo in ("GET", "POST"):
                    self.responder_divulgacao(metodo)
                    return
                if metodo == "GET" and rota == "/escalas":
                    with trava_arquivo(caminho_banco):
                        atual = ler_banco(caminho_banco)
                    self.resposta(200, atual)
                    return
                if metodo == "POST" and rota == "/escalas/pendencias-contato":
                    pedido = self.corpo_json()
                    if not isinstance(pedido, dict) or not isinstance(pedido.get("id"), str):
                        raise ErroRequisicao(400, "pedido inválido")
                    with trava_arquivo(caminho_banco):
                        atual = ler_banco(caminho_banco)
                    escala = next((e for e in atual.get("escalas", []) if e.get("id") == pedido["id"]), None)
                    if escala is None:
                        raise ErroRequisicao(404, "escala não encontrada")
                    try:
                        bloqueios_atuais = carregar_bloqueios(caminho_bloqueios, caminho_env, ambiente)
                        publicado_atual = ler_publicado() if escala.get("origem") == "publicada" else None
                        resultado = pendencias_contato(escala, publicado_atual, bloqueios_atuais)
                    except ErroRequisicao:
                        raise
                    except Exception:
                        raise ErroRequisicao(503, "não foi possível conferir o cadastro de avisos")
                    self.resposta(200, {"pendenciasContato": resultado})
                    return
                if metodo == "PUT" and rota == "/escalas":
                    recebido = self.corpo_json()
                    if not isinstance(recebido, dict):
                        raise ErroRequisicao(400, "banco inválido")
                    with trava_arquivo(caminho_banco):
                        atual = ler_banco(caminho_banco)
                        if recebido.get("revisao") != atual.get("revisao"):
                            raise ErroRequisicao(409, "revisão desatualizada")
                        try:
                            validar_protecao(atual, recebido)
                        except ErroRequisicao:
                            raise
                        except Exception:
                            raise ErroRequisicao(400, "banco inválido")
                        bloqueios_atuais = carregar_bloqueios(caminho_bloqueios, caminho_env, ambiente)
                        try:
                            escalas.validar(recebido, bloqueios_atuais)
                        except mensagens.ModeloInvalido as e:
                            raise ErroRequisicao(400, str(e))
                        except (ValueError, TypeError, KeyError):
                            raise ErroRequisicao(400, "banco inválido")
                        salvo = copy.deepcopy(recebido)
                        salvo["revisao"] = atual["revisao"] + 1
                        gravar_banco_atomico(caminho_banco, salvo)
                    self.resposta(200, salvo)
                    return
                if metodo == "POST" and rota == "/previa":
                    pedido = self.corpo_json()
                    if not isinstance(pedido, dict):
                        raise ErroRequisicao(400, "pedido inválido")
                    with trava_arquivo(caminho_banco):
                        atual = ler_banco(caminho_banco)
                        if pedido.get("revisao") != atual.get("revisao"):
                            raise ErroRequisicao(409, "revisão desatualizada")
                        escala_id = pedido.get("id")
                        escala = next((item for item in atual.get("escalas", [])
                                       if item.get("id") == escala_id), None)
                        if escala is None:
                            raise ErroRequisicao(404, "escala não encontrada")
                        bloqueios_atuais = carregar_bloqueios(caminho_bloqueios, caminho_env, ambiente)
                        try:
                            pub = ler_publicado() if escala.get("origem") == "publicada" else None
                            previas = escalas.previa(escala, pedido.get("data"), bloqueios_atuais,
                                                     pedido.get("lembrete") or "semanal", pub)
                        except mensagens.ModeloInvalido as e:
                            raise ErroRequisicao(400, str(e))
                        except (ValueError, TypeError, KeyError):
                            raise ErroRequisicao(400, "pedido inválido")
                    resultado = [{"pessoaId": item["pessoaId"], "mensagem": item["mensagem"]}
                                 for item in previas]
                    self.resposta(200, {"previas": resultado})
                    return
                raise ErroRequisicao(405, "método ou rota não permitido")
            except ErroRequisicao as erro:
                self.erro(erro.status, erro.mensagem)
            except (BrokenPipeError, ConnectionResetError):
                return
            except Exception:
                self.erro(500, "falha interna")

        def responder_divulgacao(self, metodo):
            """Cartão «Divulgação no grupo» do administrador (SOL-20261231-02). Sem JID, sem turnos."""
            raiz = os.path.dirname(caminho_banco)
            agora = avisos_whatsapp.hoje_sao_paulo()
            try:
                if metodo == "POST":
                    p = self.corpo_json()
                    if not isinstance(p, dict):
                        raise ErroRequisicao(400, "pedido inválido")
                    acao = p.get("acao")
                    if acao in ("nao-enviar", "reativar"):
                        divulgacao.alternar_nao_enviar(raiz, p.get("mes"), acao == "nao-enviar", "admin", agora)
                    elif acao == "marcar":
                        divulgacao.marcar(raiz, p.get("ate") or None, "admin", agora)
                    else:
                        raise ErroRequisicao(400, "ação inválida")
                ativo = divulgacao.existe_estado(raiz)
                resumo = divulgacao.resumo_publico(divulgacao.ler_estado(raiz), agora)
            except divulgacao.Recusado as e:
                raise ErroRequisicao(400, str(e))
            conf = dict(os.environ if ambiente is None else ambiente)
            avisos_whatsapp.carregar_env_arquivo(caminho_env, conf)
            resumo["ativo"] = ativo
            resumo["grupoConfigurado"] = bool(divulgacao.RE_GRUPO.match((conf.get("ESCALA_GRUPO_JID") or "").strip()))
            self.resposta(200, resumo)

        def trocar_codigo(self):
            """Sem chave: o navegador entrega o código de um uso e recebe a chave da sessão.
            Código errado conta; depois de 5 erros a troca fica fechada até o atalho pedir outro."""
            if time.monotonic() >= expira_em:
                raise ErroRequisicao(401, "token expirado")
            pedido = self.corpo_json()
            fornecido = pedido.get("codigo") if isinstance(pedido, dict) else None
            with sessao["trava"]:
                codigo = sessao["codigo"]
                valido = (isinstance(fornecido, str) and codigo is not None and sessao["erradas"] < MAX_TROCAS_ERRADAS
                          and time.monotonic() < sessao["validade"]
                          and hmac.compare_digest(fornecido.encode("utf-8"), codigo.encode("utf-8")))
                if not valido:
                    sessao["erradas"] += 1
                    if sessao["erradas"] >= MAX_TROCAS_ERRADAS:
                        sessao["codigo"] = None
                    raise ErroRequisicao(401, "código de acesso inválido ou expirado")
                sessao["codigo"] = None  # um uso só
            self.resposta(200, {"chave": token})

        def preflight(self, rota):
            if rota not in ROTAS:
                raise ErroRequisicao(404, "rota não encontrada")
            metodo = self.headers.get("Access-Control-Request-Method", "")
            if metodo not in ("GET", "PUT", "POST"):
                raise ErroRequisicao(405, "método não permitido")
            cabecalhos = {h.strip().lower() for h in
                          self.headers.get("Access-Control-Request-Headers", "").split(",") if h.strip()}
            if cabecalhos - {"authorization", "content-type"}:
                raise ErroRequisicao(403, "cabeçalho recusado")
            privados = self.headers.get("Access-Control-Request-Private-Network", "").lower()
            if privados not in ("", "true"):
                raise ErroRequisicao(403, "rede privada recusada")
            resposta = {
                "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
                "Access-Control-Allow-Headers": "Authorization, Content-Type",
                "Access-Control-Max-Age": "300",
            }
            if privados == "true":
                resposta["Access-Control-Allow-Private-Network"] = "true"
            self.resposta(204, None, resposta)

        def do_GET(self):
            self.atender("GET")

        def do_PUT(self):
            self.atender("PUT")

        def do_POST(self):
            self.atender("POST")

        def do_OPTIONS(self):
            self.atender("OPTIONS")

        def do_DELETE(self):
            self.atender("DELETE")

        def do_PATCH(self):
            self.atender("PATCH")

        def do_HEAD(self):
            self.atender("HEAD")

    servidor = ThreadingHTTPServer((host, porta), Manipulador)
    servidor.daemon_threads = True
    return servidor


def executar():
    if sys.stdin.isatty() or sys.stdout.isatty():
        print("API recusada em sessão interativa", file=sys.stderr)
        return 2
    configuracao_api = dict(os.environ)
    avisos_whatsapp.carregar_env_arquivo(ENV_PADRAO, configuracao_api)
    avisos_whatsapp.carregar_env_arquivo(ENV_ADMIN_PADRAO, configuracao_api)
    origem_publica = configuracao_api.get("ESCALAS_ADMIN_ORIGEM", "").startswith("https://")
    host_api = configuracao_api.get("ESCALAS_API_HOST", "127.0.0.1")
    try:
        porta_api = int(configuracao_api.get("ESCALAS_API_PORT", str(PORTA)))
    except ValueError:
        print("ESCALAS_API_PORT inválida", file=sys.stderr)
        return 2
    if not 1 <= porta_api <= 65535:
        print("ESCALAS_API_PORT inválida", file=sys.stderr)
        return 2
    token = secrets.token_urlsafe(32)
    parar = threading.Event()
    servidor = criar_servidor(host=host_api, porta=porta_api, token=token,
                              expira_em=time.monotonic() + VIDA_TOKEN_SEGUNDOS,
                              ambiente=configuracao_api, publico_seguro=origem_publica,
                              encerrar=parar.set)
    if not origem_publica:
        print(token, flush=True)

    if not origem_publica:
        def vigiar_stdin():
            try:
                while sys.stdin.buffer.read(1):
                    pass
            except Exception:
                pass
            parar.set()
        threading.Thread(target=vigiar_stdin, daemon=True).start()

    thread = threading.Thread(target=servidor.serve_forever, kwargs={"poll_interval": 0.25}, daemon=True)
    thread.start()
    try:
        parar.wait(None if origem_publica else VIDA_TOKEN_SEGUNDOS)
    finally:
        servidor.shutdown()
        thread.join(timeout=2)
        servidor.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(executar())
