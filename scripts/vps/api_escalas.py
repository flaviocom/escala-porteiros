#!/usr/bin/env python3
"""API local autenticada para editar escalas privadas e montar prévias."""

import copy
import hmac
import json
import os
import secrets
import sys
import tempfile
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    from scripts.vps import avisos_whatsapp, escalas
except ModuleNotFoundError:
    import avisos_whatsapp
    import escalas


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
    if (not isinstance(banco, dict) or banco.get("versao") != 1
            or type(banco.get("revisao")) is not int or not isinstance(banco.get("escalas"), list)):
        raise ErroRequisicao(500, "banco indisponível")
    return banco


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
    if sum(1 for escala in novas.values() if escala.get("origem") == "publicada") > 1:
        raise ErroRequisicao(400, "é permitido apenas uma escala publicada")


def criar_servidor(host="127.0.0.1", porta=PORTA, banco=BANCO_PADRAO,
                   bloqueios=BLOQUEIOS_PADRAO, token=None, expira_em=None,
                   env_arquivo=ENV_PADRAO, ambiente=None):
    token = token or secrets.token_urlsafe(32)
    expira_em = expira_em if expira_em is not None else time.monotonic() + VIDA_TOKEN_SEGUNDOS
    caminho_banco = os.path.abspath(banco)
    caminho_bloqueios = os.path.abspath(bloqueios)
    caminho_env = os.path.abspath(env_arquivo)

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

        def validar_origem_host(self):
            endereco, porta_real = self.server.server_address[:2]
            host_correto = f"{endereco}:{porta_real}"
            if self.headers.get("Host", "") != host_correto:
                raise ErroRequisicao(403, "host recusado")
            if self.headers.get("Origin", "") != ORIGEM_PERMITIDA:
                raise ErroRequisicao(403, "origem recusada")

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
            try:
                self.validar_origem_host()
                rota = self.path
                if metodo == "OPTIONS":
                    self.preflight(rota)
                    return
                self.validar_token()
                if metodo == "GET" and rota == "/escalas":
                    with trava_arquivo(caminho_banco):
                        atual = ler_banco(caminho_banco)
                    self.resposta(200, atual)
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
                            previas = escalas.previa(escala, pedido.get("data"), bloqueios_atuais)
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

        def preflight(self, rota):
            if rota not in ("/escalas", "/previa"):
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
    servidor = criar_servidor(token=token, expira_em=time.monotonic() + VIDA_TOKEN_SEGUNDOS)
    print(token, flush=True)

    parar = threading.Event()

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
