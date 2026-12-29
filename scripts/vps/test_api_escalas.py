import http.client
import hashlib
import json
import os
import secrets
import tempfile
import threading
import unittest

from scripts.vps import api_escalas


class TestApiEscalas(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = os.path.join(self.temp.name, "escalas.json")
        self.bloqueios = os.path.join(self.temp.name, "bloqueios.json")
        self.env = os.path.join(self.temp.name, ".env")
        bytes_bloqueios = json.dumps({"versao": 1, "ids": [], "telefones": []},
                                     separators=(",", ":")).encode("utf-8")
        with open(self.bloqueios, "w", encoding="utf-8") as arquivo:
            arquivo.write(bytes_bloqueios.decode("utf-8"))
        hash_bloqueios = hashlib.sha256(bytes_bloqueios).hexdigest()
        with open(self.env, "w", encoding="utf-8") as arquivo:
            arquivo.write("ESCALAS_BLOQUEIOS_SHA256=" + hash_bloqueios + "\n")
        self.token = secrets.token_urlsafe(32)
        self.server = api_escalas.criar_servidor(
            "127.0.0.1", 0, self.db, self.bloqueios, self.token,
            env_arquivo=self.env, ambiente={}
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.encerrar_servidor)
        self.porta = self.server.server_address[1]

    def encerrar_servidor(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def pedido(self, metodo, caminho, corpo=None, token=None, origem="https://flaviocom.github.io",
               host=None, extras=None):
        conexao = http.client.HTTPConnection("127.0.0.1", self.porta, timeout=2)
        cabecalhos = {"Origin": origem, "Host": host or f"127.0.0.1:{self.porta}"}
        if token is not None:
            cabecalhos["Authorization"] = "Bearer " + token
        dados = None
        if corpo is not None:
            dados = json.dumps(corpo).encode("utf-8") if not isinstance(corpo, bytes) else corpo
            cabecalhos["Content-Type"] = "application/json"
        cabecalhos.update(extras or {})
        conexao.request(metodo, caminho, body=dados, headers=cabecalhos)
        resposta = conexao.getresponse()
        corpo_resposta = resposta.read()
        saida = resposta.status, dict(resposta.getheaders()), corpo_resposta
        conexao.close()
        return saida

    def banco(self):
        return {"versao": 1, "revisao": 0, "escalas": [{
            "id": "teste-ficticio", "nome": "Equipe fictícia", "tipo": "teste",
            "origem": "manual", "teste": True, "turnos": ["Noite"],
            "funcoes": ["Apoio"], "modelo": "Olá, {tratamento}: {escala} {turnos}",
            "agenda": {"dia": 1, "hora": "08:00"},
            "pessoas": [{"id": "p1", "nomeCompleto": "Pessoa Fictícia",
                         "comoChamar": "Fictícia", "telefone": "", "ativo": True,
                         "bloqueado": False}],
            "alocacoes": [{"pessoaId": "p1", "data": "2026-12-28",
                           "turno": "Noite", "funcao": "Apoio"}],
        }]}

    def autorizado(self, metodo, caminho, corpo=None, **kwargs):
        return self.pedido(metodo, caminho, corpo, token=self.token, **kwargs)

    def test_sem_token_e_origem_errada_sao_recusados_sem_dados(self):
        status, cab, corpo = self.pedido("GET", "/escalas")
        self.assertEqual(status, 401)
        self.assertEqual(cab.get("Cache-Control"), "no-store")
        self.assertNotIn(b"Pessoa Ficticia", corpo)
        status, _, _ = self.pedido("GET", "/escalas", token=self.token,
                                   origem="https://evil.example")
        self.assertEqual(status, 403)

    def test_host_incorreto_e_bearer_invalido_sao_recusados(self):
        status, _, _ = self.pedido("GET", "/escalas", token=self.token, host="localhost:1234")
        self.assertEqual(status, 403)
        status, _, _ = self.pedido("GET", "/escalas", token="token-errado")
        self.assertEqual(status, 401)

    def test_preflight_cors_pna_e_restrito(self):
        status, cab, _ = self.pedido("OPTIONS", "/escalas", extras={
            "Access-Control-Request-Method": "PUT",
            "Access-Control-Request-Headers": "authorization,content-type",
            "Access-Control-Request-Private-Network": "true",
        })
        self.assertEqual(status, 204)
        self.assertEqual(cab.get("Access-Control-Allow-Origin"), "https://flaviocom.github.io")
        self.assertEqual(cab.get("Access-Control-Allow-Private-Network"), "true")
        status, _, _ = self.pedido("OPTIONS", "/escalas", origem="https://evil.example")
        self.assertEqual(status, 403)

    def test_get_put_revisao_e_conflicto_obsoleto(self):
        banco = self.banco()
        with open(self.db, "w", encoding="utf-8") as arquivo:
            json.dump(banco, arquivo)
        status, _, corpo = self.autorizado("GET", "/escalas")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(corpo), banco)
        banco["escalas"][0]["nome"] = "Equipe fictícia editada"
        status, _, corpo = self.autorizado("PUT", "/escalas", banco)
        self.assertEqual(status, 200)
        atualizado = json.loads(corpo)
        self.assertEqual(atualizado["revisao"], 1)
        status, _, corpo = self.autorizado("PUT", "/escalas", banco)
        self.assertEqual(status, 409)
        self.assertEqual(json.loads(corpo), {"erro": "revisão desatualizada"})

    def test_put_nao_remove_escala_pessoa_nem_alterar_origem_teste_ou_alocacoes_publicadas(self):
        banco = self.banco()
        escala = banco["escalas"][0]
        escala.update({"origem": "publicada", "teste": False})
        with open(self.db, "w", encoding="utf-8") as arquivo:
            json.dump(banco, arquivo)
        casos = []
        removida = json.loads(json.dumps(banco))
        removida["escalas"] = []
        casos.append(removida)
        sem_pessoa = json.loads(json.dumps(banco))
        sem_pessoa["escalas"][0]["pessoas"] = []
        casos.append(sem_pessoa)
        alterada = json.loads(json.dumps(banco))
        alterada["escalas"][0]["origem"] = "manual"
        casos.append(alterada)
        alterada = json.loads(json.dumps(banco))
        alterada["escalas"][0]["teste"] = True
        casos.append(alterada)
        alterada = json.loads(json.dumps(banco))
        alterada["escalas"][0]["alocacoes"] = []
        casos.append(alterada)
        for entrada in casos:
            status, _, _ = self.autorizado("PUT", "/escalas", entrada)
            self.assertEqual(status, 400)

    def test_put_nao_adiciona_segunda_escala_publicada(self):
        banco = self.banco()
        banco["escalas"][0].update({"origem": "publicada", "teste": False})
        segunda = json.loads(json.dumps(banco["escalas"][0]))
        segunda.update({"id": "teste-publicada-2", "nome": "Outra escala fictícia"})
        banco["escalas"].append(segunda)
        with open(self.db, "w", encoding="utf-8") as arquivo:
            json.dump(banco, arquivo)
        status, _, _ = self.autorizado("PUT", "/escalas", banco)
        self.assertEqual(status, 400)

    def test_post_previa_confere_revisao_e_retorna_apenas_mensagem(self):
        banco = self.banco()
        with open(self.db, "w", encoding="utf-8") as arquivo:
            json.dump(banco, arquivo)
        status, _, corpo = self.autorizado("POST", "/previa", {
            "id": "teste-ficticio", "data": "2026-12-28", "revisao": 0,
        })
        self.assertEqual(status, 200)
        previa = json.loads(corpo)["previas"]
        self.assertEqual([item["pessoaId"] for item in previa], ["p1"])
        self.assertNotIn("telefone", previa[0])
        status, _, _ = self.autorizado("POST", "/previa", {
            "id": "teste-ficticio", "data": "2026-12-28", "revisao": 7,
        })
        self.assertEqual(status, 409)

    def test_tamanho_excessivo_e_metodos_inexistentes_sao_recusados(self):
        status, _, _ = self.pedido("PUT", "/escalas", token=self.token,
                                   extras={"Content-Length": str(1024 * 1024 + 1)})
        self.assertEqual(status, 413)
        status, _, _ = self.autorizado("DELETE", "/escalas")
        self.assertEqual(status, 405)

    def test_hash_de_bloqueios_incorreto_recusa_previa_sem_detalhes(self):
        banco = self.banco()
        with open(self.db, "w", encoding="utf-8") as arquivo:
            json.dump(banco, arquivo)
        with open(self.bloqueios, "a", encoding="utf-8") as arquivo:
            arquivo.write(" ")
        status, _, corpo = self.autorizado("POST", "/previa", {
            "id": "teste-ficticio", "data": "2026-12-28", "revisao": 0,
        })
        self.assertEqual(status, 500)
        self.assertEqual(json.loads(corpo), {"erro": "bloqueios indisponíveis"})


if __name__ == "__main__":
    unittest.main()
