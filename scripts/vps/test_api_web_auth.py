"""Provas do login por código e sessão HTTPS persistente (sem rede externa)."""

import json
import os
import re
import tempfile
import threading
import unittest
import http.client
import subprocess

from scripts.vps import api_escalas


class TestLoginWeb(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.destinos = []
        self.github = []
        self.server = api_escalas.criar_servidor(
            "127.0.0.1", 0,
            banco=os.path.join(self.tmp.name, "escalas.json"),
            bloqueios=os.path.join(self.tmp.name, "bloqueios.json"),
            env_arquivo=os.path.join(self.tmp.name, ".env"),
            ambiente={"ESCALAS_ADMIN_TELEFONE": "+55" + "1" * 9 + "2614"},
            enviar_codigo=lambda numero, texto: self.destinos.append((numero, texto)) or {"resultado": "enviado"},
            git_publicador=lambda modo, nome=None, conteudo=None: self.github.append((modo, nome, conteudo)) or
                ({"ok": True, "podePublicar": True} if modo == "status" else
                 {"ok": True, "dryRun": True, "commits": [], "arquivosConferidos": 2}),
            publico_seguro=True,
            arquivo_sessoes=os.path.join(self.tmp.name, "sessoes-admin.json"),
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.fechar)

    def fechar(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def req(self, method, path, body=None, cookie=None, origin=None, host=None, extras=None):
        port = self.server.server_address[1]
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
        headers = {"Host": host or f"127.0.0.1:{port}"}
        if origin is not None:
            headers["Origin"] = origin
        elif path.startswith("/api/") and host is None:
            headers["Origin"] = f"http://127.0.0.1:{port}"
        if body is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(body)
        if cookie:
            headers["Cookie"] = cookie
        headers.update(extras or {})
        conn.request(method, path, body=body, headers=headers)
        response = conn.getresponse()
        data = response.read()
        result = response.status, dict(response.getheaders()), data
        conn.close()
        return result

    def test_request_code_sends_only_to_fixed_admin_and_verify_sets_30_day_secure_cookie(self):
        status, _, body = self.req("POST", "/api/auth/request-code", {})
        self.assertEqual(status, 200, body)
        self.assertEqual(len(self.destinos), 1)
        self.assertTrue(self.destinos[0][0].endswith("2614"))
        code = re.search(r"(?<!\d)\d{6}(?!\d)", self.destinos[0][1]).group()
        status, headers, _ = self.req("POST", "/api/auth/verify-code", {"code": code})
        self.assertEqual(status, 200)
        cookie = headers["Set-Cookie"]
        self.assertIn("HttpOnly", cookie)
        self.assertIn("Secure", cookie)
        self.assertIn("SameSite=Lax", cookie)
        self.assertIn("Max-Age=2592000", cookie)
        status, _, body = self.req("GET", "/api/auth/session", cookie=cookie.split(";", 1)[0])
        self.assertEqual((status, json.loads(body)), (200, {"authenticated": True}))

    def test_wrong_origin_does_not_send_code_and_code_is_single_use(self):
        status, _, _ = self.req("POST", "/api/auth/request-code", {}, origin="https://evil.example")
        self.assertEqual(status, 403)
        self.assertEqual(self.destinos, [])
        self.req("POST", "/api/auth/request-code", {})
        code = re.search(r"(?<!\d)\d{6}(?!\d)", self.destinos[0][1]).group()
        self.assertEqual(self.req("POST", "/api/auth/verify-code", {"code": code})[0], 200)
        self.assertEqual(self.req("POST", "/api/auth/verify-code", {"code": code})[0], 401)

    def test_web_session_survives_server_restart(self):
        self.req("POST", "/api/auth/request-code", {})
        code = re.search(r"(?<!\d)\d{6}(?!\d)", self.destinos[0][1]).group()
        _, headers, _ = self.req("POST", "/api/auth/verify-code", {"code": code})
        cookie = headers["Set-Cookie"].split(";", 1)[0]
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.server = api_escalas.criar_servidor(
            "127.0.0.1", 0, banco=os.path.join(self.tmp.name, "escalas.json"),
            bloqueios=os.path.join(self.tmp.name, "bloqueios.json"),
            env_arquivo=os.path.join(self.tmp.name, ".env"), ambiente={},
            arquivo_sessoes=os.path.join(self.tmp.name, "sessoes-admin.json"), publico_seguro=True,
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        status, _, body = self.req("GET", "/api/auth/session", cookie=cookie)
        self.assertEqual((status, json.loads(body)), (200, {"authenticated": True}))
        with open(os.path.join(self.tmp.name, "sessoes-admin.json"), encoding="utf-8") as arquivo:
            persistido = arquivo.read()
        self.assertNotIn(cookie.split("=", 1)[1], persistido)

    def test_admin_api_requires_cookie_and_logout_invalidates_it(self):
        self.assertEqual(self.req("GET", "/api/admin/escalas")[0], 401)
        self.req("POST", "/api/auth/request-code", {})
        code = re.search(r"(?<!\d)\d{6}(?!\d)", self.destinos[0][1]).group()
        _, headers, _ = self.req("POST", "/api/auth/verify-code", {"code": code})
        cookie = headers["Set-Cookie"].split(";", 1)[0]
        self.assertEqual(self.req("GET", "/api/admin/escalas", cookie=cookie)[0], 200)
        self.assertEqual(self.req("POST", "/api/auth/logout", {}, cookie=cookie)[0], 200)
        self.assertEqual(self.req("GET", "/api/admin/escalas", cookie=cookie)[0], 401)

    def test_invalid_code_is_rejected_and_five_attempts_close_the_login(self):
        self.req("POST", "/api/auth/request-code", {})
        actual = re.search(r"(?<!\d)\d{6}(?!\d)", self.destinos[0][1]).group()
        self.assertNotEqual(actual, "000000")
        for _ in range(5):
            self.assertEqual(self.req("POST", "/api/auth/verify-code", {"code": "000000"})[0], 401)
        self.assertEqual(self.req("POST", "/api/auth/verify-code", {"code": actual})[0], 401)

    def test_publication_dry_run_checks_both_files_without_writing(self):
        self.req("POST", "/api/auth/request-code", {})
        code = re.search(r"(?<!\d)\d{6}(?!\d)", self.destinos[0][1]).group()
        _, headers, _ = self.req("POST", "/api/auth/verify-code", {"code": code})
        cookie = headers["Set-Cookie"].split(";", 1)[0]
        self.github.clear()
        status, _, body = self.req("POST", "/api/admin/publish", {
            "nome": "pessoas.json", "conteudo": {"versao": 1, "pessoas": [
                {"id": "teste", "nome": "Pessoa de teste", "ativo": True,
                 "restricoes": {"telefone": "contato sintético", "diasPermitidos": [0]}}]},
            "descricao": "descartável", "dryRun": True,
        }, cookie=cookie)
        self.assertEqual(status, 200, body)
        self.assertEqual(json.loads(body)["arquivosConferidos"], 2)
        self.assertEqual([item[0] for item in self.github], ["dry-run"])
        self.assertEqual(json.loads(body)["commits"], [])

    def test_publication_rejects_private_fields_paths_and_implicit_write(self):
        with self.assertRaises(api_escalas.ErroRequisicao):
            api_escalas.preparar_dado_publico("outro.json", {"versao": 1})
        dado = api_escalas.preparar_dado_publico("pessoas.json", {
            "versao": 1, "pessoas": [{"id": "p1", "nome": "Pessoa", "ativo": True,
                                        "telefone": "contato sintético", "nomeCompleto": "Nome privado",
                                        "restricoes": {"whatsapp": "dado privado", "diasPermitidos": [0]}}]})
        self.assertNotIn("telefone", dado["pessoas"][0])
        self.assertNotIn("nomeCompleto", dado["pessoas"][0])
        self.assertNotIn("whatsapp", dado["pessoas"][0]["restricoes"])
        self.assertEqual(dado["pessoas"][0]["restricoes"]["diasPermitidos"], [0])
        self.github.clear()
        self.assertEqual(self.req("POST", "/api/admin/publish", {
            "nome": "config.json", "conteudo": {"versao": 1}, "descricao": "teste",
        })[0], 401)
        self.assertEqual(self.github, [])

    def test_public_host_redirects_to_admin_and_old_api_paths_are_closed(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.server = api_escalas.criar_servidor(
            "127.0.0.1", 0, banco=os.path.join(self.tmp.name, "escalas.json"),
            bloqueios=os.path.join(self.tmp.name, "bloqueios.json"),
            env_arquivo=os.path.join(self.tmp.name, ".env"),
            ambiente={"ESCALAS_ADMIN_ORIGEM": "https://porteiros.example"},
            buscar_site=lambda caminho: (200, "text/html", b"site"),
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.assertEqual(self.req("GET", "/", host="porteiros.example")[1]["Location"],
                         "/escala-porteiros/#/admin")
        self.assertEqual(self.req("GET", "/favicon.ico", host="porteiros.example")[0], 204)
        self.assertEqual(self.req("GET", "/escalas", host="porteiros.example",
                                  origin="https://porteiros.example")[0], 404)
        status, _, body = self.req("GET", "/api/auth/session", host="porteiros.example",
                                   origin=None, extras={"Sec-Fetch-Site": "same-origin"})
        self.assertEqual((status, json.loads(body)), (200, {"authenticated": False}))

    def test_git_dry_run_uses_local_remote_and_does_not_change_main(self):
        remote = os.path.join(self.tmp.name, "remote.git")
        source = os.path.join(self.tmp.name, "source")
        subprocess.run(["git", "init", "--bare", "--initial-branch=main", remote], check=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        subprocess.run(["git", "init", "--initial-branch=main", source], check=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        subprocess.run(["git", "-C", source, "config", "user.name", "Prueba local"], check=True)
        subprocess.run(["git", "-C", source, "config", "user.email", "teste@example.invalid"], check=True)
        for caminho in ("public/dados/pessoas.json", "docs/dados/pessoas.json"):
            destino = os.path.join(source, *caminho.split("/"))
            os.makedirs(os.path.dirname(destino), exist_ok=True)
            with open(destino, "w", encoding="utf-8") as arquivo:
                json.dump({"versao": 1, "pessoas": []}, arquivo)
        subprocess.run(["git", "-C", source, "add", "--", "public/dados/pessoas.json",
                        "docs/dados/pessoas.json"], check=True)
        subprocess.run(["git", "-C", source, "commit", "-m", "seed"], check=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        subprocess.run(["git", "-C", source, "remote", "add", "origin", remote], check=True)
        subprocess.run(["git", "-C", source, "push", "origin", "main"], check=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        original = subprocess.run(["git", "--git-dir", remote, "rev-parse", "refs/heads/main"],
                                  check=True, text=True, stdout=subprocess.PIPE).stdout.strip()
        chave = os.path.join(self.tmp.name, "chave-sintetica")
        hosts = os.path.join(self.tmp.name, "known-hosts-sintetico")
        for caminho in (chave, hosts):
            with open(caminho, "w", encoding="utf-8") as arquivo:
                arquivo.write("fixture")
        resultado = api_escalas.publicar_dado_git(
            "dry-run", "pessoas.json", {"versao": 1, "pessoas": []},
            {"ESCALAS_GIT_CHAVE": chave, "ESCALAS_GIT_HOSTS": hosts}, repositorio=remote,
        )
        atual = subprocess.run(["git", "--git-dir", remote, "rev-parse", "refs/heads/main"],
                               check=True, text=True, stdout=subprocess.PIPE).stdout.strip()
        self.assertTrue(resultado["ok"])
        self.assertEqual(original, atual)


if __name__ == "__main__":
    unittest.main()
