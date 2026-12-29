#!/usr/bin/env python3
"""API local autenticada para editar escalas privadas e montar prévias."""

import copy
import datetime as dt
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
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    from scripts.vps import avisos_whatsapp, escalas
    from scripts.vps import mensagens, motor_modelo
except ModuleNotFoundError:
    import avisos_whatsapp
    import escalas
    import mensagens
    import motor_modelo

VIDA_CODIGO_SEGUNDOS = 120   # código de um uso que o atalho entrega ao navegador (SOL-20261229-28)
MAX_TROCAS_ERRADAS = 5
ROTAS = ("/escalas", "/escalas/pendencias-contato", "/previa", "/modelos", "/modelo/previa", "/modelo/gerar", "/sessao/par", "/sessao/trocar",
         "/sessao/encerrar")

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
                   buscar_site=None, encerrar=None):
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
            if "http://" + self.headers.get("Host", "") != self.origem_local():
                raise ErroRequisicao(403, "host recusado")

        def validar_origem_host(self):
            self.validar_host()
            origem = self.headers.get("Origin")
            if origem in (ORIGEM_PERMITIDA, self.origem_local()):
                return
            # GET da própria página local: o navegador não manda Origin, mas marca same-origin.
            if origem is None and self.headers.get("Sec-Fetch-Site") == "same-origin":
                return
            raise ErroRequisicao(403, "origem recusada")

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
                self.send_header("Location", PREFIXO_SITE)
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
            if self.path.split("?", 1)[0] not in ROTAS:
                self.servir_site(metodo)
                return
            try:
                self.validar_origem_host()
                rota = self.path
                if metodo == "OPTIONS":
                    self.preflight(rota)
                    return
                if metodo == "POST" and rota == "/sessao/trocar":
                    self.trocar_codigo()
                    return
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
    token = secrets.token_urlsafe(32)
    parar = threading.Event()
    servidor = criar_servidor(token=token, expira_em=time.monotonic() + VIDA_TOKEN_SEGUNDOS,
                              encerrar=parar.set)
    print(token, flush=True)

    def vigiar_stdin():
        try:
            while sys.stdin.buffer.read(1):
                pass
        except Exception:
            pass
        parar.set()

    thread = threading.Thread(target=servidor.serve_forever, kwargs={"poll_interval": 0.25}, daemon=True)
    thread.start()
    threading.Thread(target=vigiar_stdin, daemon=True).start()
    try:
        parar.wait(VIDA_TOKEN_SEGUNDOS)
    finally:
        servidor.shutdown()
        thread.join(timeout=2)
        servidor.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(executar())
