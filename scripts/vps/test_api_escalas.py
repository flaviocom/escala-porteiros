import http.client
import hashlib
import datetime as dt
import json
import os
import secrets
import tempfile
import threading
import unittest

from scripts.vps import api_escalas


class TestPendenciasContato(unittest.TestCase):
    def test_lista_somente_escalados_sem_whatsapp_e_indica_bloqueio_sem_expor_lista(self):
        escala = {"origem": "publicada", "pessoas": [{"id": "com-contato", "telefone": "11999999998", "ativo": True}]}
        publicado = (
            {"pessoas": [{"id": "sem-contato", "nome": "Pessoa Sem Contato", "ativo": True},
                         {"id": "com-contato", "nome": "Pessoa Com Contato", "ativo": True}]},
            {"blocos": [{"turnos": [{"data": "2026-12-30", "pessoas": ["sem-contato", "com-contato"]},
                                      {"data": "2027-01-10", "pessoas": ["fora-do-prazo"]}]}]},
            {},
        )
        r = api_escalas.pendencias_contato(escala, publicado, {"ids": {"sem-contato"}, "telefones": set()},
                                           dt.date(2026, 12, 29))
        self.assertEqual(r, [{"pessoaId": "sem-contato", "nome": "Pessoa Sem Contato",
                              "status": "sem cadastro", "bloqueado": True}])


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
        self.encerrado = threading.Event()
        self.buscados = []
        self.server = api_escalas.criar_servidor(
            "127.0.0.1", 0, self.db, self.bloqueios, self.token,
            env_arquivo=self.env, ambiente={},
            buscar_site=self.site_falso, encerrar=self.encerrado.set,
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.encerrar_servidor)
        self.porta = self.server.server_address[1]

    def site_falso(self, caminho):
        self.buscados.append(caminho)
        arquivos = {
            "/escala-porteiros/index.html": ("text/html; charset=utf-8", b"<html>escala</html>"),
            "/escala-porteiros/assets/app-abc.js": ("application/javascript", b"console.log(1)"),
            "/escala-porteiros/estranho.bin": ("application/x-msdownload", b"MZ"),
        }
        if caminho in arquivos:
            return (200,) + arquivos[caminho]
        return 404, "text/plain", b""

    def encerrar_servidor(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def pedido(self, metodo, caminho, corpo=None, token=None, origem="https://flaviocom.github.io",
               host=None, extras=None):
        conexao = http.client.HTTPConnection("127.0.0.1", self.porta, timeout=2)
        cabecalhos = {"Host": host or f"127.0.0.1:{self.porta}"}
        if origem is not None:
            cabecalhos["Origin"] = origem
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
        from scripts.vps import mensagens
        return mensagens.normalizar_banco(self.banco_r3())

    def banco_r3(self):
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
        banco = self.banco_r3()
        with open(self.db, "w", encoding="utf-8") as arquivo:
            json.dump(banco, arquivo)
        status, _, corpo = self.autorizado("GET", "/escalas")
        self.assertEqual(status, 200)
        # O cadastro R3 (versão 1) volta já no formato R5: lembretes e horários, sem modelo solto.
        banco = json.loads(corpo)
        self.assertEqual(banco["versao"], 2)
        self.assertEqual([l["id"] for l in banco["escalas"][0]["lembretes"]], ["semanal", "vespera", "alteracao"])
        self.assertFalse(banco["escalas"][0]["lembretes"][2]["ativo"])
        self.assertNotIn("modelo", banco["escalas"][0])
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

    # ── R5 · SOL-20261229-28: código de um uso para o atalho abrir o navegador já conectado ──
    def test_codigo_de_acesso_vale_uma_vez_e_exige_a_chave_para_ser_criado(self):
        status, _, _ = self.pedido("POST", "/sessao/par", {})
        self.assertEqual(status, 401)
        status, _, corpo = self.autorizado("POST", "/sessao/par", {})
        self.assertEqual(status, 200)
        codigo = json.loads(corpo)["codigo"]
        status, cab, corpo = self.pedido("POST", "/sessao/trocar", {"codigo": codigo})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(corpo), {"chave": self.token})
        self.assertEqual(cab.get("Cache-Control"), "no-store")
        status, _, _ = self.pedido("POST", "/sessao/trocar", {"codigo": codigo})
        self.assertEqual(status, 401)  # segundo uso recusado
        status, _, _ = self.pedido("POST", "/sessao/trocar", {"codigo": codigo}, origem="https://outro.example")
        self.assertEqual(status, 403)

    def test_codigo_errado_cinco_vezes_fecha_a_troca(self):
        _, _, corpo = self.autorizado("POST", "/sessao/par", {})
        codigo = json.loads(corpo)["codigo"]
        for _ in range(5):
            self.assertEqual(self.pedido("POST", "/sessao/trocar", {"codigo": "errado"})[0], 401)
        self.assertEqual(self.pedido("POST", "/sessao/trocar", {"codigo": codigo})[0], 401)

    # ── SOL-20261229-72: administrador na mesma origem da API (sem pedido de rede local) ──
    def local(self):
        return f"http://127.0.0.1:{self.porta}"

    def test_pagina_do_site_e_servida_na_origem_local_sem_chave(self):
        status, cab, _ = self.pedido("GET", "/", origem=None)
        self.assertEqual((status, cab.get("Location")), (302, "/escala-porteiros/"))
        status, cab, corpo = self.pedido("GET", "/escala-porteiros/", origem=None)
        self.assertEqual((status, corpo), (200, b"<html>escala</html>"))
        self.assertTrue(cab["Content-Type"].startswith("text/html"))
        self.assertEqual(cab.get("X-Frame-Options"), "DENY")
        self.assertEqual(self.pedido("GET", "/escala-porteiros/assets/app-abc.js", origem=None)[0], 200)
        self.assertEqual(self.pedido("GET", "/escala-porteiros/assets/app-abc.js", origem=None)[0], 200)
        self.assertEqual(self.buscados.count("/escala-porteiros/assets/app-abc.js"), 1)  # arquivo com hash fica em cache

    def test_site_local_recusa_caminho_fora_do_prefixo_tipo_estranho_e_host_errado(self):
        for caminho in ("/escala-porteiros/../segredo", "/outro/index.html", "/escala-porteiros/a%2f..%2fb"):
            self.assertEqual(self.pedido("GET", caminho, origem=None)[0], 404, caminho)
        self.assertEqual(self.pedido("GET", "/escala-porteiros/estranho.bin", origem=None)[0], 502)
        self.assertEqual(self.pedido("POST", "/escala-porteiros/index.html", {}, origem=None)[0], 404)
        self.assertEqual(self.pedido("GET", "/escala-porteiros/", origem=None, host="evil.example:80")[0], 403)
        self.assertFalse(any(".." in c for c in self.buscados))

    def test_favicon_sem_arquivo_responde_vazio_apenas_get_head_e_host_valido(self):
        for metodo in ("GET", "HEAD"):
            status, _, corpo = self.pedido(metodo, "/favicon.ico", origem=None)
            self.assertEqual((status, corpo), (204, b""))
        self.assertEqual(self.pedido("GET", "/favicon.ico", origem=None, host="evil.example:80")[0], 403)
        self.assertEqual(self.pedido("GET", "/outro-arquivo", origem=None)[0], 404)
        self.assertEqual(self.pedido("POST", "/favicon.ico", origem=None)[0], 404)

    def test_pagina_local_conecta_pela_mesma_origem(self):
        _, _, corpo = self.autorizado("POST", "/sessao/par", {})
        codigo = json.loads(corpo)["codigo"]
        status, _, corpo = self.pedido("POST", "/sessao/trocar", {"codigo": codigo}, origem=self.local())
        self.assertEqual((status, json.loads(corpo)), (200, {"chave": self.token}))
        # GET da mesma origem: o navegador não manda Origin, mas manda Sec-Fetch-Site.
        status, _, _ = self.autorizado("GET", "/escalas", origem=None, extras={"Sec-Fetch-Site": "same-origin"})
        self.assertEqual(status, 200)
        status, _, _ = self.autorizado("GET", "/escalas", origem=None, extras={"Sec-Fetch-Site": "cross-site"})
        self.assertEqual(status, 403)
        self.assertEqual(self.autorizado("GET", "/escalas", origem=None)[0], 403)
        self.assertEqual(self.autorizado("GET", "/escalas", origem="http://localhost:18763")[0], 403)

    def test_encerrar_exige_a_chave_e_desliga_o_tunel(self):
        self.assertEqual(self.pedido("POST", "/sessao/encerrar", {}, origem=self.local())[0], 401)
        self.assertFalse(self.encerrado.is_set())
        status, _, corpo = self.autorizado("POST", "/sessao/encerrar", {}, origem=self.local())
        self.assertEqual((status, json.loads(corpo)), (200, {"encerrado": True}))
        self.assertTrue(self.encerrado.wait(2))

    # ── R5 · SOL-20261229-30: editor de modelos ──
    def test_modelos_lista_variaveis_e_aprovados(self):
        status, _, corpo = self.autorizado("GET", "/modelos")
        self.assertEqual(status, 200)
        dados = json.loads(corpo)
        self.assertIn("horario", dados["variaveis"])
        self.assertIn("igreja-vespera-v1", dados["aprovados"])

    def test_previa_de_modelo_aponta_variavel_desconhecida_e_preenche_a_valida(self):
        banco = self.banco()
        with open(self.db, "w", encoding="utf-8") as arquivo:
            json.dump(banco, arquivo)
        lem = banco["escalas"][0]["lembretes"][1]  # véspera
        status, _, corpo = self.autorizado("POST", "/modelo/previa", {
            "id": "teste-ficticio", "lembrete": lem, "texto": "Oi {nme} {data}", "data": "2026-12-27"})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(corpo)["erros"], ["variável desconhecida: {nme}"])
        status, _, corpo = self.autorizado("POST", "/modelo/previa", {
            "id": "teste-ficticio", "lembrete": lem, "texto": "Oi {nome}, {dia} {data} {turno}\nàs {horario}",
            "data": "2026-12-27", "horarios": {"Noite": "19:30"}})
        r = json.loads(corpo)
        self.assertEqual(r["erros"], [])
        self.assertEqual(r["exemplos"][0]["mensagem"], "Oi Fictícia, segunda-feira 28/12/2026 Noite\nàs 19:30")

    def test_gerar_modelo_usa_o_motor_e_nao_salva(self):
        chamadas = []

        def motor(carga, rede):
            chamadas.append((carga["corpo"]["model"], rede))
            return "Olá {nome}! {turnos} {desconhecida}"
        self.encerrar_servidor()
        self.server = api_escalas.criar_servidor("127.0.0.1", 0, self.db, self.bloqueios, self.token,
                                                 env_arquivo=self.env, ambiente={"LITELLM_KEY": "simulada"},
                                                 motor=motor)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.porta = self.server.server_address[1]
        status, _, corpo = self.autorizado("POST", "/modelo/gerar", {
            "objetivo": "Resumo fraterno", "tamanho": "curto", "cobertura": "semana", "escala": "Equipe", "atual": ""})
        self.assertEqual(status, 200)
        r = json.loads(corpo)
        self.assertEqual(r["erros"], ["variável desconhecida: {desconhecida}"])
        self.assertEqual(chamadas, [("claude", "evonet")])
        self.assertFalse(os.path.exists(self.db))  # gerar não grava nada
        status, _, _ = self.autorizado("POST", "/modelo/gerar", {"objetivo": "", "tamanho": "curto", "cobertura": "semana"})
        self.assertEqual(status, 400)

    def test_a7_lembrete_salvo_nao_e_excluido(self):
        banco = self.banco()
        with open(self.db, "w", encoding="utf-8") as arquivo:
            json.dump(banco, arquivo)
        sem = json.loads(json.dumps(banco))
        sem["escalas"][0]["lembretes"] = sem["escalas"][0]["lembretes"][:1]
        status, _, corpo = self.autorizado("PUT", "/escalas", sem)
        self.assertEqual(status, 400)
        self.assertIn("desligue", json.loads(corpo)["erro"])

    def test_put_recusa_troca_de_modelo_sem_historico(self):
        banco = self.banco()
        with open(self.db, "w", encoding="utf-8") as arquivo:
            json.dump(banco, arquivo)
        alterado = json.loads(json.dumps(banco))
        modelo = alterado["escalas"][0]["lembretes"][0]["modelo"]
        anterior = {"texto": modelo["texto"], "versao": modelo["versao"]}
        modelo["texto"] = "Novo {nome}\n{turnos}"
        status, _, corpo = self.autorizado("PUT", "/escalas", alterado)
        self.assertEqual(status, 400)
        self.assertIn("nova versão", json.loads(corpo)["erro"])
        modelo.update({"versao": 2, "historico": [anterior]})
        status, _, corpo = self.autorizado("PUT", "/escalas", alterado)
        self.assertEqual(status, 200, corpo)
        modelo["texto"] = "Novo {nme}\n{turnos}"
        modelo.update({"versao": 3, "historico": [anterior, {"texto": "Novo {nome}\n{turnos}", "versao": 2}]})
        alterado["revisao"] = 1
        status, _, corpo = self.autorizado("PUT", "/escalas", alterado)
        self.assertEqual(status, 400)
        self.assertIn("{nme}", json.loads(corpo)["erro"])

    def test_divulgacao_estado_nao_enviar_e_marcar_sem_vazar_jid(self):
        """SOL-20261231-02: cartão «Divulgação no grupo» do administrador."""
        from scripts.vps import divulgacao
        status, _, _ = self.pedido("GET", "/divulgacao")
        self.assertEqual(status, 401, "sem chave não lê")
        status, _, corpo = self.autorizado("GET", "/divulgacao")
        self.assertEqual(status, 200)
        self.assertFalse(json.loads(corpo)["ativo"])
        estado = divulgacao.estado_vazio()
        estado["divulgadoAte"] = "2026-12"
        divulgacao.gravar_estado(self.temp.name, estado)
        with open(self.env, "a", encoding="utf-8") as arquivo:
            arquivo.write("ESCALA_GRUPO_JID=120363" + "1" * 12 + "@g.us\n")
        status, _, corpo = self.autorizado("POST", "/divulgacao", {"acao": "nao-enviar", "mes": "2027-01"})
        self.assertEqual(status, 200, corpo)
        r = json.loads(corpo)
        self.assertTrue(r["ativo"] and r["grupoConfigurado"])
        self.assertEqual(r["naoEnviar"], ["2027-01"])
        self.assertNotIn(b"@g.us", corpo)
        status, _, corpo = self.autorizado("POST", "/divulgacao", {"acao": "marcar", "ate": "2027-01"})
        self.assertEqual(json.loads(corpo)["divulgadoAte"], "2027-01")
        status, _, corpo = self.autorizado("POST", "/divulgacao", {"acao": "marcar", "ate": "janeiro"})
        self.assertEqual(status, 400)
        status, _, _ = self.autorizado("POST", "/divulgacao", {"acao": "liberar", "mes": "2027-01"})
        self.assertEqual(status, 400, "liberar a trava do motor é só pela linha de comando")


if __name__ == "__main__":
    unittest.main()
