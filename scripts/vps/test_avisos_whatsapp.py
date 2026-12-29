#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Testes de `avisos_whatsapp.py` — dado FABRICADO, Evolution SIMULADA, nenhuma chamada de rede.
Rodar:  python3 -m unittest scripts/vps/test_avisos_whatsapp.py -v      (ou `npm run whatsapp:teste`)

Cobre: seleção (contato privado, ativo, Santa Ceia, turno passado, janela da semana — os dois
defeitos da S-066), mensagens, telefone (normalizar/mascarar), dado público com telefone ignorado,
dry-run sem rede e sem registro, recusa sem configuração, STOP, conferência do remetente,
idempotência (enviado/incerto/falhou), retentativa só no que é seguro, ritmo e teto.
"""
import io
import json
import os
import socket
import sys
import tempfile
import unittest
import urllib.error
from contextlib import redirect_stderr, redirect_stdout

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import avisos_whatsapp as aw  # noqa: E402

SITE = "https://exemplo.invalid/escala/"
TEL_A = "5511900000001"   # fictícios — nunca de uma pessoa real
TEL_B = "5511900000002"


def pessoas(*extra):
    base = [
        {"id": "ana", "nome": "Ana", "ativo": True, "restricoes": {}},
        {"id": "bruno", "nome": "Bruno", "ativo": True, "restricoes": {}},
        {"id": "caio", "nome": "Caio", "ativo": True, "restricoes": {}},
        {"id": "dario", "nome": "Dario", "ativo": False, "restricoes": {}},
    ]
    return {"versao": 1, "pessoas": base + list(extra)}


def turno(data, tipo, *ids, **kw):
    t = {"data": data, "tipo": tipo, "pessoas": list(ids)}
    t.update(kw)
    return t


def blocos(*turnos):
    return {"versao": 1, "blocos": [{"id": "b1", "turnos": list(turnos)}]}


CONFIG = {"identidade": {"titulo": "Escala Teste"}}
CONTATOS = {"ana": {"id": "ana", "telefone": TEL_A, "nomeCompleto": "Ana Maria", "comoChamar": "Ana"},
            "bruno": {"id": "bruno", "telefone": TEL_B, "nomeCompleto": ""},
            "dario": {"id": "dario", "telefone": "5511900000004", "nomeCompleto": ""}}


class Resposta:
    def __init__(self, status=201, corpo=None):
        self.status = status
        self._corpo = json.dumps(corpo if corpo is not None else {"key": {"id": "MSG1"}}).encode()

    def read(self):
        return self._corpo

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class EvolutionFalsa:
    """Substitui `urllib.request.urlopen`. `roteiro` = lista de respostas/exceções para os POST."""

    def __init__(self, roteiro=None, estado="open", dono="5511999994950", publicado=None):
        self.roteiro = list(roteiro or [])
        self.estado, self.dono = estado, dono
        self.publicado = publicado or {}
        self.posts, self.gets = [], []

    def __call__(self, req, timeout=None):
        url = req if isinstance(req, str) else req.full_url
        metodo = "GET" if isinstance(req, str) else req.get_method()
        if metodo == "POST":
            self.posts.append(json.loads(req.data.decode()))
            item = self.roteiro.pop(0) if self.roteiro else Resposta()
            if isinstance(item, BaseException):
                raise item
            return item
        self.gets.append(url)
        if "/instance/connectionState/" in url:
            return Resposta(200, {"instance": {"instanceName": "inst", "state": self.estado}})
        if "/instance/fetchInstances" in url:
            return Resposta(200, [{"name": "inst", "ownerJid": f"{self.dono}@s.whatsapp.net"}])
        for nome, dado in self.publicado.items():
            if f"dados/{nome}" in url:
                return Resposta(200, dado)
        raise AssertionError(f"rede inesperada: {url}")


def http_erro(code):
    return urllib.error.HTTPError("http://x", code, "erro", {}, io.BytesIO(b"{}"))


class TestDatasETelefone(unittest.TestCase):
    def test_dia_da_semana_convencao_domingo_zero(self):
        self.assertEqual(aw.dia_da_semana("2026-12-27"), 0)  # domingo
        self.assertEqual(aw.dia_da_semana("2026-12-28"), 1)  # segunda
        self.assertEqual(aw.dia_da_semana("2027-01-02"), 6)  # sábado

    def test_normalizar_telefone(self):
        self.assertEqual(aw.normalizar_telefone("(11) 90000-0001"), TEL_A)
        self.assertEqual(aw.normalizar_telefone("+55 11 90000-0001"), TEL_A)
        self.assertEqual(aw.normalizar_telefone("1133334444"), "551133334444")
        self.assertEqual(aw.normalizar_telefone("123"), "")
        self.assertEqual(aw.normalizar_telefone(None), "")

    def test_mascarar_nunca_mostra_o_numero_inteiro(self):
        m = aw.mascarar_telefone(TEL_A)
        self.assertEqual(m, "****-0001")
        self.assertNotIn("90000", m)
        self.assertEqual(aw.mascarar_telefone(m), m)

    def test_bloqueio_de_celular_cobre_formas_de_oito_e_nove_digitos(self):
        celular_atual = TEL_A[:4] + "9" + "87654321"
        celular_antigo = celular_atual[:4] + celular_atual[5:]
        self.assertEqual(aw.equivalentes_telefone(celular_atual), {celular_atual, celular_antigo})
        self.assertEqual(aw.equivalentes_telefone(celular_antigo), {celular_antigo, celular_atual})

    def test_hoje_em_sao_paulo_vira_o_dia_as_3h_utc(self):
        from datetime import datetime, timezone
        self.assertEqual(aw.hoje_sao_paulo(datetime(2026, 12, 29, 2, 59, tzinfo=timezone.utc)).strftime("%Y-%m-%d"), "2026-12-28")
        self.assertEqual(aw.hoje_sao_paulo(datetime(2026, 12, 29, 3, 0, tzinfo=timezone.utc)).strftime("%Y-%m-%d"), "2026-12-29")

    def test_data_invalida_recusada(self):
        with self.assertRaises(aw.Recusado):
            aw.validar_data("29/12/2026")


class TestSelecao(unittest.TestCase):
    def test_diario_so_quem_tem_contato_e_esta_escalado(self):
        b = blocos(turno("2026-12-30", "NOITE", "ana", "caio"), turno("2026-12-31", "NOITE", "bruno"))
        sel = aw.selecionar_diario("2026-12-30", pessoas(), b, CONTATOS)
        self.assertEqual([p["id"] for p, _, _ in sel], ["ana"])  # caio sem contato, bruno outro dia

    def test_inativo_nao_recebe_mesmo_com_contato(self):
        b = blocos(turno("2026-12-30", "NOITE", "dario"))
        self.assertEqual(aw.selecionar_diario("2026-12-30", pessoas(), b, CONTATOS), [])

    def test_santa_ceia_nunca_gera_aviso(self):
        b = blocos(turno("2026-12-30", "NOITE", "ana", santaCeia=True))
        self.assertEqual(aw.selecionar_diario("2026-12-30", pessoas(), b, CONTATOS), [])

    def test_dois_turnos_no_mesmo_dia_viram_uma_mensagem_ordenada(self):
        b = blocos(turno("2027-01-03", "NOITE", "ana"), turno("2027-01-03", "MANHA", "ana"))
        sel = aw.selecionar_diario("2027-01-03", pessoas(), b, CONTATOS)
        self.assertEqual(len(sel), 1)
        self.assertEqual([t["tipo"] for t in sel[0][2]], ["MANHA", "NOITE"])

    def test_semanal_na_segunda_nao_lista_o_domingo_que_passou(self):
        # S-066, 1º defeito: disparo na segunda; turno de ontem (domingo) não pode aparecer.
        b = blocos(turno("2026-12-27", "NOITE", "ana"), turno("2026-12-30", "NOITE", "ana"))
        inicio, fim, sel = aw.selecionar_semanal("2026-12-28", pessoas(), b, CONTATOS)
        self.assertEqual(inicio, "2026-12-28")
        self.assertEqual([t["data"] for t in sel[0][2]], ["2026-12-30"])

    def test_semanal_busca_ate_o_dia_que_o_texto_promete(self):
        # S-066, 2º defeito: o fim do texto e o fim do filtro são o MESMO valor.
        b = blocos(turno("2027-01-03", "MANHA", "bruno"))
        inicio, fim, sel = aw.selecionar_semanal("2026-12-28", pessoas(), b, CONTATOS)
        self.assertEqual(fim, "2027-01-03")
        self.assertEqual(len(sel), 1)
        msg = aw.montar_mensagem_semanal(sel[0][0], sel[0][1], inicio, fim, sel[0][2], "T", SITE)
        self.assertIn("a 03/01/2027", msg)

    def test_semanal_janela_consistente_em_outros_dias(self):
        for alvo, fim_esperado in (("2026-12-29", "2027-01-03"), ("2027-01-02", "2027-01-03"), ("2027-01-03", "2027-01-10")):
            _, fim, _ = aw.selecionar_semanal(alvo, pessoas(), blocos(), CONTATOS)
            self.assertEqual(fim, fim_esperado, alvo)

    def test_semanal_quem_nao_tem_turno_nao_recebe(self):
        b = blocos(turno("2026-12-30", "NOITE", "caio"))
        self.assertEqual(aw.selecionar_semanal("2026-12-28", pessoas(), b, CONTATOS)[2], [])


class TestMensagens(unittest.TestCase):
    def test_diaria_prefere_como_chamar_a_nome_completo(self):
        p, c = pessoas()["pessoas"][0], CONTATOS["ana"]
        msg = aw.montar_mensagem_diaria(p, c, "2026-12-30", [turno("2026-12-30", "NOITE", "ana")], "Escala Teste", SITE)
        linhas = msg.split("\n")
        self.assertEqual(linhas[0], "🔔 *Escala Teste* — lembrete de escala")
        self.assertIn("🕊️ A paz de Deus, irmão Ana!", msg)
        self.assertIn("*Amanhã:* quarta-feira, 30/12/2026", msg)
        self.assertIn("Peço que confira seus dias também pelo site da escala.", msg)
        self.assertIn("*Turno:* noite", msg)
        self.assertEqual(linhas[-1], SITE)

    def test_sem_nome_completo_usa_o_nome_curto(self):
        p = pessoas()["pessoas"][1]
        msg = aw.montar_mensagem_diaria(p, CONTATOS["bruno"], "2026-12-30", [turno("2026-12-30", "NOITE", "bruno")], "T", SITE)
        self.assertIn("🕊️ A paz de Deus, irmão Bruno!", msg)

    def test_mensagem_diaria_exata_com_nome_informado_para_chamada(self):
        p, c = pessoas()["pessoas"][0], {**CONTATOS["ana"], "comoChamar": "Nina"}
        msg = aw.montar_mensagem_diaria(p, c, "2026-12-30", [turno("2026-12-30", "NOITE", "ana")], "Escala Teste", SITE)
        self.assertEqual(msg, "\n".join([
            "🔔 *Escala Teste* — lembrete de escala", "",
            "🕊️ A paz de Deus, irmão Nina!",
            "Espero que esteja bem, pela misericórdia do Criador.", "",
            "📋 *Amanhã:* quarta-feira, 30/12/2026", "*Turno:* noite",
            "Peço que confira seus dias também pelo site da escala.", "",
            "🙏 Que Deus abençoe o seu serviço!", "", SITE,
        ]))

    def test_rotulo_especial_vence_o_tipo(self):
        p = pessoas()["pessoas"][0]
        msg = aw.montar_mensagem_diaria(p, CONTATOS["ana"], "2027-01-02", [turno("2027-01-02", "TARDE", "ana", rotulo="ENSAIO")], "T", SITE)
        self.assertIn("*Turno:* ENSAIO", msg)

    def test_semanal_usa_marcador_digitado_e_nao_sintaxe_de_lista(self):
        p = pessoas()["pessoas"][0]
        msg = aw.montar_mensagem_semanal(p, CONTATOS["ana"], "2026-12-28", "2027-01-03",
                                         [turno("2026-12-30", "NOITE", "ana")], "T", SITE)
        self.assertIn("🕊️ A paz de Deus, irmão Ana!", msg)
        self.assertIn("Peço que confira seus dias também pelo site da escala.", msg)
        self.assertEqual(msg.splitlines()[-1], SITE)
        self.assertIn("• qua, 30/12/2026 — noite", msg)
        self.assertNotIn("\n- ", msg)

    def test_chave_do_aviso(self):
        self.assertEqual(aw.chave_aviso("diario", "2026-12-30", "ana"), "diario:2026-12-30:ana")


class TestContatos(unittest.TestCase):
    def test_arquivo_privado_valida_e_ignora_invalidos(self):
        with tempfile.TemporaryDirectory() as d:
            arq = os.path.join(d, "contatos.json")
            with open(arq, "w", encoding="utf-8") as f:
                json.dump({"versao": 1, "contatos": [
                    {"id": "ana", "telefone": "(11) 90000-0001", "nomeCompleto": " Ana Maria "},
                    {"id": "bruno", "telefone": "123"},
                    {"id": "caio", "telefone": TEL_B, "ativo": False},
                    {"telefone": TEL_B},
                    {"id": "ana", "telefone": TEL_B},
                ]}, f)
            mapa, problemas = aw.carregar_contatos(arq)
        self.assertEqual(list(mapa), ["ana"])
        self.assertEqual(mapa["ana"], {"id": "ana", "telefone": TEL_A,
                                        "nomeCompleto": "Ana Maria", "comoChamar": ""})
        self.assertEqual(len(problemas), 3)

    def test_exclusoes_privadas_bloqueiam_por_id_e_por_telefone(self):
        with tempfile.TemporaryDirectory() as d:
            contatos = os.path.join(d, "contatos.json")
            bloqueios = os.path.join(d, "bloqueios.json")
            tel_caio = TEL_A[:-1] + "3"
            telefone_bloqueado = TEL_A[:-1] + "2"
            with open(contatos, "w", encoding="utf-8") as f:
                json.dump({"versao": 1, "contatos": [
                    {"id": "ana", "telefone": TEL_A, "nomeCompleto": "Ana Maria", "comoChamar": "Ana"},
                    {"id": "bruno", "telefone": TEL_B, "nomeCompleto": "Bruno Silva", "comoChamar": "Bruno"},
                    {"id": "caio", "telefone": tel_caio, "nomeCompleto": "Caio Lima", "comoChamar": "Caio"},
                ]}, f)
            with open(bloqueios, "w", encoding="utf-8") as f:
                json.dump({"versao": 1, "ids": ["ana"], "telefones": [telefone_bloqueado]}, f)
            mapa, problemas = aw.carregar_contatos(contatos, aw.carregar_bloqueios(bloqueios))
        self.assertEqual(list(mapa), ["caio"])
        self.assertEqual(mapa["caio"]["nomeCompleto"], "Caio Lima")
        self.assertEqual(mapa["caio"]["comoChamar"], "Caio")
        self.assertEqual(problemas, ["2 contato(s) omitido(s) pelo arquivo privado de bloqueios"])

    def test_bloqueios_ausentes_ou_invalidos_recusam_previa(self):
        with self.assertRaises(aw.Recusado):
            aw.carregar_bloqueios("/nao/existe-bloqueios.json")
        with tempfile.TemporaryDirectory() as d:
            arquivo = os.path.join(d, "bloqueios.json")
            with open(arquivo, "w", encoding="utf-8") as f:
                json.dump({"versao": 1, "ids": "ana", "telefones": []}, f)
            with self.assertRaises(aw.Recusado):
                aw.carregar_bloqueios(arquivo)

    def test_sem_arquivo_ninguem_recebe_e_avisa(self):
        mapa, problemas = aw.carregar_contatos("/nao/existe.json")
        self.assertEqual(mapa, {})
        self.assertIn("não encontrado", problemas[0])

    def test_previa_mostra_so_os_ultimos_quatro_digitos(self):
        relatorio = {"modo": "diario", "referencia": "2026-12-30", "enviar": False,
                     "problemas": [], "itens": [{"nome": "Ana", "telefone": TEL_A,
                     "chave": "diario:2026-12-30:ana", "resultado": "prévia", "mensagem": "texto"}],
                     "resumo": {"prévia": 1}}
        saida = io.StringIO()
        with redirect_stdout(saida):
            aw.imprimir(relatorio)
        self.assertNotIn(TEL_A, saida.getvalue())
        self.assertIn("0001", saida.getvalue())

    def test_telefone_no_dado_publico_e_contado_e_ignorado(self):
        pub = pessoas({"id": "eva", "nome": "Eva", "ativo": True, "restricoes": {}, "telefone": TEL_A})
        self.assertEqual(aw.telefones_no_publico(pub), 1)
        b = blocos(turno("2026-12-30", "NOITE", "eva"))
        self.assertEqual(aw.selecionar_diario("2026-12-30", pub, b, {}), [])  # só o privado vale


class TestConfiguracao(unittest.TestCase):
    def test_env_arquivo_nao_sobrescreve_ambiente(self):
        with tempfile.TemporaryDirectory() as d:
            arq = os.path.join(d, ".env")
            with open(arq, "w", encoding="utf-8") as f:
                f.write("# comentário\nEVOLUTION_INSTANCE=do-arquivo\nEVOLUTION_API_URL=\"http://x:8080/\"\n")
            amb = {"EVOLUTION_INSTANCE": "do-ambiente"}
            aw.carregar_env_arquivo(arq, amb)
        self.assertEqual(amb["EVOLUTION_INSTANCE"], "do-ambiente")
        self.assertEqual(aw.configuracao(amb)["url"], "http://x:8080")

    def test_recusa_sem_configuracao(self):
        with self.assertRaises(aw.Recusado) as ctx:
            aw.exigir_envio(aw.configuracao({}))
        msg = str(ctx.exception)
        for nome in ("EVOLUTION_API_URL", "EVOLUTION_INSTANCE", "EVOLUTION_API_KEY"):
            self.assertIn(nome, msg)

    def test_chave_apontada_para_o_arquivo_onde_ja_vive(self):
        with tempfile.TemporaryDirectory() as d:
            arq = os.path.join(d, "outro.env")
            with open(arq, "w", encoding="utf-8") as f:
                f.write("OUTRA=1\nEVO_API_KEY=valor-de-teste\n")
            cfg = aw.configuracao({"EVOLUTION_API_URL": "http://x", "EVOLUTION_INSTANCE": "i",
                                   "EVOLUTION_API_KEY_ARQUIVO": f"{arq}#EVO_API_KEY"})
            self.assertEqual(aw.exigir_envio(cfg), "valor-de-teste")
            cfg["chave_arquivo"] = f"{arq}#NAO_TEM"
            with self.assertRaises(aw.Recusado):
                aw.exigir_envio(cfg)


class TestEvolution(unittest.TestCase):
    def cliente(self, falsa, **kw):
        self.esperas = []
        return aw.Evolution("http://evo", "k", "inst", abrir=falsa, dormir=self.esperas.append, **kw)

    def test_envio_ok_manda_numero_e_texto_e_cabecalho(self):
        falsa = EvolutionFalsa()
        r = self.cliente(falsa).enviar_texto(TEL_A, "oi")
        self.assertEqual(r["resultado"], "enviado")
        self.assertEqual(r["id"], "MSG1")
        self.assertEqual(falsa.posts, [{"number": TEL_A, "text": "oi"}])

    def test_repete_429_e_503_com_espera_crescente(self):
        falsa = EvolutionFalsa([http_erro(429), http_erro(503), Resposta()])
        r = self.cliente(falsa).enviar_texto(TEL_A, "oi")
        self.assertEqual((r["resultado"], r["tentativas"]), ("enviado", 3))
        self.assertEqual(self.esperas, [2.0, 4.0])

    def test_nao_repete_400(self):
        falsa = EvolutionFalsa([http_erro(400), Resposta()])
        r = self.cliente(falsa).enviar_texto(TEL_A, "oi")
        self.assertEqual((r["resultado"], r["http"], len(falsa.posts)), ("falhou", 400, 1))

    def test_timeout_e_incerto_e_nao_repete(self):
        falsa = EvolutionFalsa([socket.timeout("lento"), Resposta()])
        r = self.cliente(falsa).enviar_texto(TEL_A, "oi")
        self.assertEqual((r["resultado"], len(falsa.posts)), ("incerto", 1))

    def test_502_e_504_sao_incertos_e_nao_repetem(self):
        # Achado A2 da auditoria (28/12/2026): o gateway pode responder 502/504 DEPOIS de a
        # Evolution aceitar. Repetir, ou liberar como "falhou", duplicaria o aviso.
        for code in (500, 502, 504):  # 500 entrou na REVISA (achado B3)
            falsa = EvolutionFalsa([http_erro(code), Resposta()])
            r = self.cliente(falsa).enviar_texto(TEL_A, "oi")
            self.assertEqual((r["resultado"], len(falsa.posts)), ("incerto", 1), code)

    def test_reset_de_conexao_e_incerto_e_nao_repete(self):
        # Achado A3: só "conexão recusada" prova que nada saiu; reset pode vir depois do aceite.
        falsa = EvolutionFalsa([urllib.error.URLError(ConnectionResetError("reset")), Resposta()])
        r = self.cliente(falsa).enviar_texto(TEL_A, "oi")
        self.assertEqual((r["resultado"], len(falsa.posts)), ("incerto", 1))

    def test_excecao_crua_de_rede_vira_incerto_sem_derrubar(self):
        # Achado A4: erro na leitura da resposta não vem embrulhado em URLError.
        import http.client
        for exc in (ConnectionResetError("x"), http.client.RemoteDisconnected("x"), OSError("x")):
            falsa = EvolutionFalsa([exc, Resposta()])
            r = self.cliente(falsa).enviar_texto(TEL_A, "oi")
            self.assertEqual((r["resultado"], len(falsa.posts)), ("incerto", 1), type(exc).__name__)

    def test_corpo_nao_json_com_2xx_conta_como_enviado(self):
        class Crua(Resposta):
            def read(self):
                return b"ok, nao e json"
        r = self.cliente(EvolutionFalsa([Crua(201)])).enviar_texto(TEL_A, "oi")
        self.assertEqual((r["resultado"], r["http"]), ("enviado", 201))

    def test_conexao_recusada_repete_ate_o_teto(self):
        falsa = EvolutionFalsa([urllib.error.URLError(ConnectionRefusedError("recusado"))] * 3)
        r = self.cliente(falsa).enviar_texto(TEL_A, "oi")
        self.assertEqual((r["resultado"], len(falsa.posts)), ("falhou", 3))

    def test_remetente_desconectado_ou_de_outro_numero_e_recusado(self):
        with self.assertRaises(aw.Recusado):
            self.cliente(EvolutionFalsa(estado="close")).conferir_remetente("4950")
        with self.assertRaises(aw.Recusado):
            self.cliente(EvolutionFalsa(dono="5511999991234")).conferir_remetente("4950")
        self.assertEqual(self.cliente(EvolutionFalsa()).conferir_remetente("4950")["estado"], "open")


class TestProcessar(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.reg = os.path.join(self.dir.name, "registro.jsonl")
        b = blocos(turno("2026-12-30", "NOITE", "ana", "bruno"))
        self.avisos = aw.montar_avisos("diario", "2026-12-30", pessoas(), b, CONTATOS, "T", SITE)
        self.esperas = []

    def tearDown(self):
        self.dir.cleanup()

    def rodar(self, falsa=None, **kw):
        cliente = aw.Evolution("http://evo", "k", "inst", abrir=falsa, dormir=lambda s: None) if falsa else None
        return aw.processar(self.avisos, aw.Registro(self.reg), cliente=cliente, dormir=self.esperas.append,
                            sorteio=lambda: 0.5, **kw)

    def test_dry_run_nao_toca_rede_nem_registro(self):
        itens = self.rodar()
        self.assertTrue(all(i["resultado"].startswith("prévia") for i in itens))
        self.assertFalse(os.path.exists(self.reg))
        self.assertNotIn(TEL_A, json.dumps(itens))  # telefone só mascarado no relatório

    def test_envio_real_registra_e_segunda_rodada_nao_duplica(self):
        falsa = EvolutionFalsa()
        primeira = self.rodar(falsa, enviar=True)
        self.assertEqual([i["resultado"] for i in primeira], ["enviado", "enviado"])
        self.assertEqual(self.esperas, [10.0])  # intervalo 8 + variação 4 × 0,5 entre os dois
        segunda = self.rodar(falsa, enviar=True)
        self.assertTrue(all(i["resultado"].startswith("duplicado") for i in segunda))
        self.assertEqual(len(falsa.posts), 2)

    def test_registro_nao_guarda_telefone_inteiro(self):
        self.rodar(EvolutionFalsa(), enviar=True)
        with open(self.reg, encoding="utf-8") as f:
            conteudo = f.read()
        self.assertNotIn(TEL_A, conteudo)
        self.assertIn("****-0001", conteudo)

    def test_reserva_sem_desfecho_vira_incerto_e_nao_reenvia(self):
        aw.Registro(self.reg).anotar(self.avisos[0]["chave"], "reservado")
        falsa = EvolutionFalsa()
        itens = self.rodar(falsa, enviar=True)
        self.assertTrue(itens[0]["resultado"].startswith("incerto"))
        self.assertEqual(len(falsa.posts), 1)  # só o segundo irmão
        itens = self.rodar(falsa, enviar=True, reenviar_incertos=True)
        self.assertEqual(itens[0]["resultado"], "enviado")

    def test_falha_certa_libera_nova_tentativa_na_proxima_execucao(self):
        falsa = EvolutionFalsa([http_erro(400), Resposta(), Resposta()])
        itens = self.rodar(falsa, enviar=True)
        self.assertTrue(itens[0]["resultado"].startswith("FALHOU"))
        itens = self.rodar(falsa, enviar=True)
        self.assertEqual(itens[0]["resultado"], "enviado")
        self.assertTrue(itens[1]["resultado"].startswith("duplicado"))

    def test_504_esgotado_nao_libera_reenvio_na_proxima_execucao(self):
        # Achado A2, ponta a ponta: o cron do dia seguinte não pode mandar de novo.
        falsa = EvolutionFalsa([http_erro(504)])
        primeira = self.rodar(falsa, enviar=True)
        self.assertTrue(primeira[0]["resultado"].startswith("INCERTO"))
        segunda = self.rodar(falsa, enviar=True)
        self.assertTrue(segunda[0]["resultado"].startswith("incerto"))
        self.assertEqual(len(falsa.posts), 2)  # 1º irmão uma vez só + 2º irmão uma vez

    def test_teto_de_envios_adia_o_resto(self):
        itens = self.rodar(EvolutionFalsa(), enviar=True, max_envios=1)
        self.assertEqual(itens[0]["resultado"], "enviado")
        self.assertTrue(itens[1]["resultado"].startswith("adiado"))

    def test_linha_truncada_no_registro_nao_derruba(self):
        with open(self.reg, "w", encoding="utf-8") as f:
            f.write('{"chave": "diario:2026-12-30:ana", "estado": "enviado"}\n{"chave": "trunc')
        self.assertEqual(aw.Registro(self.reg).situacao("diario:2026-12-30:ana"), "enviado")


class TestPrincipal(unittest.TestCase):
    """Ponta a ponta pela linha de comando, com dado local e Evolution falsa."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        d = self.dir.name
        self.dados = os.path.join(d, "dados")
        os.makedirs(self.dados)
        for nome, dado in (("pessoas.json", pessoas()), ("config.json", CONFIG),
                           ("blocos.json", blocos(turno("2026-12-30", "NOITE", "ana", "caio")))):
            with open(os.path.join(self.dados, nome), "w", encoding="utf-8") as f:
                json.dump(dado, f)
        self.contatos = os.path.join(d, "contatos.json")
        with open(self.contatos, "w", encoding="utf-8") as f:
            json.dump({"versao": 1, "contatos": [{"id": "ana", "telefone": TEL_A,
                                                    "nomeCompleto": "Ana Maria", "comoChamar": "Ana"}]}, f)
        self.bloqueios = os.path.join(d, "bloqueios.json")
        with open(self.bloqueios, "w", encoding="utf-8") as f:
            json.dump({"versao": 1, "ids": [], "telefones": []}, f)
        self.reg = os.path.join(d, "registro.jsonl")
        self.amb = {"EVOLUTION_API_URL": "http://evo", "EVOLUTION_API_KEY": "k",
                    "EVOLUTION_INSTANCE": "inst", "EVOLUTION_NUMERO_SUFIXO": "4950"}

    def tearDown(self):
        self.dir.cleanup()

    def cli(self, *args, ambiente=None, falsa=None):
        falsa = falsa or EvolutionFalsa()
        out, err = io.StringIO(), io.StringIO()
        argv = ["--dados-locais", self.dados, "--contatos", self.contatos,
                "--bloqueios", self.bloqueios, "--registro", self.reg,
                "--env-arquivo", os.path.join(self.dir.name, "nao-existe.env"), *args]
        with redirect_stdout(out), redirect_stderr(err):
            rc = aw.principal(argv, ambiente=self.amb if ambiente is None else ambiente,
                              abrir=falsa, dormir=lambda s: None)
        return rc, out.getvalue(), err.getvalue(), falsa

    def test_padrao_e_dry_run_mesmo_com_configuracao(self):
        rc, out, _, falsa = self.cli("--modo", "diario", "--data", "2026-12-30")
        self.assertEqual(rc, aw.SAIDA_OK)
        self.assertIn("DRY-RUN", out)
        self.assertIn("Ana Maria · chamado de Ana", out)
        self.assertIn("****-0001", out)
        self.assertNotIn(TEL_A, out)
        self.assertEqual(falsa.posts, [])
        self.assertEqual(falsa.gets, [])
        self.assertFalse(os.path.exists(self.reg))

    def test_dry_run_funciona_sem_nenhuma_configuracao(self):
        rc, out, _, _ = self.cli("--modo", "diario", "--data", "2026-12-30", ambiente={})
        self.assertEqual(rc, aw.SAIDA_OK)
        self.assertIn("🕊️ A paz de Deus, irmão Ana!", out)

    def test_json_previa_tambem_mascara_o_telefone(self):
        rc, out, _, _ = self.cli("--modo", "diario", "--data", "2026-12-30", "--json")
        self.assertEqual(rc, aw.SAIDA_OK)
        self.assertNotIn(TEL_A, out)
        self.assertIn("****-0001", out)

    def test_enviar_sem_configuracao_e_recusado_antes_da_rede(self):
        rc, _, err, falsa = self.cli("--modo", "diario", "--data", "2026-12-30", "--enviar", ambiente={})
        self.assertEqual(rc, aw.SAIDA_RECUSADO)
        self.assertIn("EVOLUTION_API_URL", err)
        self.assertEqual((falsa.posts, falsa.gets), ([], []))

    def test_cadastro_migrado_recusa_envio_com_contatos_antigos(self):
        from unittest.mock import patch
        with patch.object(aw, "AQUI", self.dir.name):
            with open(os.path.join(self.dir.name, "escalas.json"), "w", encoding="utf-8") as arq:
                arq.write("{}")
            rc, _, erro, falsa = self.cli("--modo", "semanal", "--data", "2026-12-28", "--enviar")
        self.assertEqual(rc, aw.SAIDA_RECUSADO)
        self.assertIn("migrado", erro)
        self.assertEqual(falsa.gets + falsa.posts, [])

    def test_stop_bloqueia_envio_real(self):
        open(os.path.join(self.dir.name, "STOP"), "w").close()
        rc, _, err, falsa = self.cli("--modo", "diario", "--data", "2026-12-30", "--enviar")
        self.assertEqual(rc, aw.SAIDA_RECUSADO)
        self.assertIn("STOP", err)
        self.assertEqual(falsa.posts, [])

    def test_envio_real_confere_remetente_e_e_idempotente(self):
        rc, out, _, falsa = self.cli("--modo", "diario", "--data", "2026-12-30", "--enviar", "--json")
        self.assertEqual(rc, aw.SAIDA_OK)
        rel = json.loads(out)
        self.assertEqual(rel["resumo"], {"enviado": 1})
        self.assertTrue(any("connectionState" in g for g in falsa.gets))
        rc, out, _, falsa2 = self.cli("--modo", "diario", "--data", "2026-12-30", "--enviar", "--json")
        self.assertEqual(json.loads(out)["resumo"], {"duplicado": 1})
        self.assertEqual(falsa2.posts, [])
        self.assertFalse(os.path.exists(self.reg + ".trava"))

    def test_chip_errado_recusa_sem_enviar(self):
        rc, _, err, falsa = self.cli("--modo", "diario", "--data", "2026-12-30", "--enviar",
                                     falsa=EvolutionFalsa(dono="5511999991234"))
        self.assertEqual(rc, aw.SAIDA_RECUSADO)
        self.assertIn("outro número", err)
        self.assertEqual(falsa.posts, [])

    def test_falha_de_envio_sai_com_codigo_1(self):
        rc, out, _, _ = self.cli("--modo", "diario", "--data", "2026-12-30", "--enviar",
                                 falsa=EvolutionFalsa([http_erro(400)]))
        self.assertEqual(rc, aw.SAIDA_FALHA_ENVIO)
        self.assertIn("FALHOU", out)

    def test_incerto_pendente_continua_saindo_com_codigo_1(self):
        # Achado B1 da REVISA (28/12/2026): na 2ª execução o incerto vinha em minúscula e o código
        # de saída voltava a 0 — o cron parava de acusar um aviso que pode não ter chegado.
        rc1, _, _, _ = self.cli("--modo", "diario", "--data", "2026-12-30", "--enviar",
                                falsa=EvolutionFalsa([http_erro(504)]))
        rc2, out2, _, falsa2 = self.cli("--modo", "diario", "--data", "2026-12-30", "--enviar")
        self.assertEqual((rc1, rc2), (aw.SAIDA_FALHA_ENVIO, aw.SAIDA_FALHA_ENVIO))
        self.assertEqual(falsa2.posts, [])

    def test_execucao_simultanea_e_recusada(self):
        open(self.reg + ".trava", "w").close()
        rc, _, err, _ = self.cli("--modo", "diario", "--data", "2026-12-30", "--enviar")
        self.assertEqual(rc, aw.SAIDA_RECUSADO)
        self.assertIn("outra execução", err)

    def test_verificar_so_le(self):
        rc, out, _, falsa = self.cli("--verificar")
        self.assertEqual(rc, aw.SAIDA_OK)
        self.assertEqual(json.loads(out)["estado"], "open")
        self.assertEqual(falsa.posts, [])

    def test_sem_ninguem_escalado_sai_em_silencio_com_ok(self):
        rc, out, _, _ = self.cli("--modo", "diario", "--data", "2026-12-31")
        self.assertEqual(rc, aw.SAIDA_OK)
        self.assertIn("nada a enviar", out)

    def test_le_do_site_publicado_quando_nao_ha_pasta_local(self):
        falsa = EvolutionFalsa(publicado={"pessoas.json": pessoas(), "config.json": CONFIG,
                                          "blocos.json": blocos(turno("2026-12-30", "NOITE", "ana"))})
        out = io.StringIO()
        with redirect_stdout(out):
            rc = aw.principal(["--modo", "diario", "--data", "2026-12-30", "--contatos", self.contatos,
                               "--bloqueios", self.bloqueios,
                               "--registro", self.reg, "--env-arquivo", "/nao/existe"],
                              ambiente={"ESCALA_SITE_URL": SITE}, abrir=falsa)
        self.assertEqual(rc, aw.SAIDA_OK)
        self.assertEqual(sum(1 for g in falsa.gets if g.startswith(SITE + "dados/")), 3)
        self.assertIn("🕊️ A paz de Deus, irmão Ana!", out.getvalue())

    def test_bloqueios_ausentes_recusam_previa_antes_de_ler_dados(self):
        falsa = EvolutionFalsa()
        rc, out, err, falsa = self.cli("--modo", "diario", "--data", "2026-12-30",
                                      "--bloqueios", os.path.join(self.dir.name, "ausente.json"), falsa=falsa)
        self.assertEqual(rc, aw.SAIDA_RECUSADO)
        self.assertIn("bloqueios", err)
        self.assertEqual(falsa.gets, [])



class TestAgendaPrivada(unittest.TestCase):
    """Nenhum teste abre a rede. Até a identidade da instância é simulada."""

    def setUp(self):
        import hashlib
        from pathlib import Path
        from unittest.mock import patch
        from scripts.vps import escalas
        self.motor = escalas
        pasta = tempfile.TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        self.raiz = Path(pasta.name)
        self.origem = self.raiz / "escalas.json"
        self.stop = self.raiz / "STOP"
        self.tel = "11" + "9" * 9
        bloqueios = self.raiz / "bloqueios.json"
        bloqueios.write_text(json.dumps({"versao": 1, "ids": ["fora"], "telefones": [self.tel]}))
        self.amb = {"ESCALAS_BLOQUEIOS_SHA256": hashlib.sha256(bloqueios.read_bytes()).hexdigest(),
                    "EVOLUTION_API_URL": "http://localhost", "EVOLUTION_INSTANCE": "simulada", "EVOLUTION_API_KEY": "simulada",
                    "EVOLUTION_NUMERO_SUFIXO": self.tel[-9:]}
        self.equipe = {"id": "som", "nome": "Equipe fictícia", "tipo": "Áudio", "origem": "manual",
                       "teste": False, "turnos": ["Tarde"], "funcoes": ["Mesa"],
                       "agenda": {"dia": 1, "hora": "08:00"}, "modelo": "{tratamento}: {turnos}",
                       "pessoas": [{"id": "p1", "nomeCompleto": "Participante fictício", "comoChamar": "Teste",
                                    "telefone": "11" + "9" * 8 + "7", "ativo": True, "bloqueado": False}],
                       "alocacoes": [{"pessoaId": "p1", "data": "2026-12-30", "turno": "Tarde", "funcao": "Mesa"}]}
        def substituir(obj, campo, *args):
            p = patch.object(obj, campo, *args)
            self.addCleanup(p.stop)
            return p.start()
        substituir(escalas, "__file__", str(self.raiz / "escalas.py"))
        self.agora = substituir(escalas.aw, "hoje_sao_paulo")
        from datetime import datetime
        self.agora.return_value = datetime(2026, 12, 28, 8, 0)
        self.cliente = substituir(escalas.aw, "Evolution").return_value
        self.cliente.conferir_remetente.return_value = {"dono": "55" + self.tel, "estado": "open"}
        self.cliente.enviar_texto.return_value = {"resultado": "enviado"}

    def executar(self):
        self.origem.write_text(json.dumps({"versao": 1, "revisao": 0, "escalas": [self.equipe]}))
        texto = io.StringIO()
        with redirect_stdout(texto):
            retorno = self.motor.principal(["--escala", self.equipe["id"], "--enviar"], ambiente=self.amb)
        self.assertNotIn(self.equipe["pessoas"][0]["telefone"], texto.getvalue())
        return retorno

    def test_entrega_simulada_uma_vez_por_equipe_e_semana(self):
        self.assertEqual(self.executar(), 0)
        self.assertEqual(self.executar(), 0)
        self.cliente.enviar_texto.assert_called_once()
        self.assertIn("30/12/2026", self.cliente.enviar_texto.call_args.args[1])
        self.equipe["id"] = "outra"
        self.assertEqual(self.executar(), 0)
        self.assertEqual(self.cliente.enviar_texto.call_count, 2)

    def test_stop_teste_e_horario_barram_transporte(self):
        self.stop.touch()
        self.assertEqual(self.executar(), 2)
        self.stop.unlink()
        self.equipe["teste"] = True
        self.assertEqual(self.executar(), 2)
        self.equipe["teste"] = False
        self.equipe["agenda"]["hora"] = "08:01"
        self.assertEqual(self.executar(), 2)
        self.cliente.enviar_texto.assert_not_called()

    def test_remetente_fora_dos_bloqueios_nao_envia(self):
        self.cliente.conferir_remetente.return_value = {"dono": "55" + "11" + "9" * 8 + "7", "estado": "open"}
        self.assertEqual(self.executar(), 2)
        self.cliente.enviar_texto.assert_not_called()


if __name__ == "__main__":
    unittest.main()
