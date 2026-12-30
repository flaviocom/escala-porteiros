"""Provas do login por código e sessão HTTPS persistente (sem rede externa)."""

import json
import os
import re
import tempfile
import threading
import unittest
import http.client

from scripts.vps import api_escalas


class TestLoginWeb(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.destinos = []
        self.server = api_escalas.criar_servidor(
            "127.0.0.1", 0,
            banco=os.path.join(self.tmp.name, "escalas.json"),
            bloqueios=os.path.join(self.tmp.name, "bloqueios.json"),
            env_arquivo=os.path.join(self.tmp.name, ".env"),
            ambiente={"ESCALAS_ADMIN_TELEFONE": "+55" + "1" * 10 + "2614"},
            enviar_codigo=lambda numero, texto: self.destinos.append((numero, texto)) or {"resultado": "enviado"},
            publico_seguro=True,
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.fechar)

    def fechar(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def req(self, method, path, body=None, cookie=None, origin=None):
        port = self.server.server_address[1]
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
        headers = {"Host": f"127.0.0.1:{port}"}
        if origin is not None:
            headers["Origin"] = origin
        elif path.startswith("/api/"):
            headers["Origin"] = f"http://127.0.0.1:{port}"
        if body is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(body)
        if cookie:
            headers["Cookie"] = cookie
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

    def test_admin_api_requires_cookie_and_logout_invalidates_it(self):
        self.assertEqual(self.req("GET", "/api/admin/escalas")[0], 401)
        self.req("POST", "/api/auth/request-code", {})
        code = re.search(r"(?<!\d)\d{6}(?!\d)", self.destinos[0][1]).group()
        _, headers, _ = self.req("POST", "/api/auth/verify-code", {"code": code})
        cookie = headers["Set-Cookie"].split(";", 1)[0]
        self.assertEqual(self.req("GET", "/api/admin/escalas", cookie=cookie)[0], 200)
        self.assertEqual(self.req("POST", "/api/auth/logout", {}, cookie=cookie)[0], 200)
        self.assertEqual(self.req("GET", "/api/admin/escalas", cookie=cookie)[0], 401)


if __name__ == "__main__":
    unittest.main()
