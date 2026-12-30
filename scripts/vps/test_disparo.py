"""Disparo agendado e modo de teste — nenhum caso abre a rede (Evolution falsa por instância)."""
import datetime as dt
import hashlib
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

from scripts.vps import disparo
from scripts.vps import mensagens as msg

SP = dt.timezone(dt.timedelta(hours=-3))
REMETENTE = "5511" + "9" * 8 + "1"      # número fictício do remetente
DONO_TESTE = "5511" + "8" * 5 + "2614"  # número fictício que termina no final autorizado
IRMAO = "5511" + "9" * 8 + "7"


def quando(texto):
    return dt.datetime.fromisoformat(texto).replace(tzinfo=SP)


class EvolutionFalsa:
    enviados = []
    donos = {}

    def __init__(self, url, chave, instancia, abrir=None, dormir=None, **_):
        self.chave, self.instancia = chave, instancia

    def estado(self):
        return {"estado": "open", "dono": self.donos.get(self.instancia, "")}

    def conferir_remetente(self, sufixo):
        e = self.estado()
        if not e["dono"].endswith(sufixo):
            raise disparo.aw.Recusado("outro número")
        return e

    def enviar_texto(self, telefone, texto):
        self.enviados.append((self.instancia, telefone, texto))
        return {"resultado": "enviado", "http": 201, "id": f"ID{len(self.enviados)}"}


class TestDisparo(unittest.TestCase):
    def setUp(self):
        pasta = tempfile.TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        self.raiz = pasta.name
        bloqueios = json.dumps({"versao": 1, "ids": [], "telefones": [REMETENTE]}).encode()
        with open(os.path.join(self.raiz, "bloqueios.json"), "wb") as f:
            f.write(bloqueios)
        self.amb = {"ESCALAS_BLOQUEIOS_SHA256": hashlib.sha256(bloqueios).hexdigest(),
                    "EVOLUTION_API_URL": "http://simulada", "EVOLUTION_INSTANCE": "remetente",
                    "EVOLUTION_API_KEY": "simulada", "EVOLUTION_NUMERO_SUFIXO": REMETENTE[-9:],
                    "TESTE_INSTANCIA_DESTINO": "dono-teste", "TESTE_DESTINO_SUFIXO": DONO_TESTE[-9:]}
        self.publicado = ({"pessoas": [{"id": "ana", "nome": "Ana", "ativo": True}]},
                          {"blocos": [{"turnos": [
                              {"data": "2027-01-06", "tipo": "NOITE", "pessoas": ["ana"]},
                              {"data": "2027-01-09", "tipo": "TARDE", "rotulo": "ENSAIO", "pessoas": ["ana"]}]}]},
                          {"identidade": {"titulo": "Escala Fictícia"}})
        self.banco = {"versao": 2, "revisao": 0, "escalas": [{
            "id": "porteiros", "nome": "Porteiros", "tipo": "portaria", "origem": "publicada", "teste": False,
            "turnos": ["MANHA", "TARDE", "NOITE"], "funcoes": ["Porteiro"],
            "lembretes": msg.lembretes_padrao("igreja"), "horarios": {"NOITE": "19:30"},
            "pessoas": [{"id": "ana", "nomeCompleto": "Ana Fictícia", "comoChamar": "Ana", "telefone": IRMAO,
                         "ativo": True, "bloqueado": False}], "alocacoes": []}]}
        self.gravar()
        EvolutionFalsa.enviados = []
        EvolutionFalsa.donos = {"remetente": REMETENTE, "dono-teste": DONO_TESTE}
        p = patch.object(disparo.aw, "Evolution", EvolutionFalsa)
        p.start()
        self.addCleanup(p.stop)
        p2 = patch.object(disparo.aw, "carregar_publicado", return_value=self.publicado)
        p2.start()
        self.addCleanup(p2.stop)
        open(os.path.join(self.raiz, "STOP"), "a").close()  # estado de fábrica: desligado

    def gravar(self):
        with open(os.path.join(self.raiz, "escalas.json"), "w", encoding="utf-8") as f:
            json.dump(self.banco, f)

    def rodar(self, *args, agora=None):
        saida, erro = io.StringIO(), io.StringIO()
        with redirect_stdout(saida), redirect_stderr(erro):
            rc = disparo.principal(list(args), ambiente=dict(self.amb), agora=agora, raiz=self.raiz, dormir=lambda s: None)
        texto = saida.getvalue() + erro.getvalue()
        self.assertNotIn(IRMAO, texto)
        self.assertNotIn(DONO_TESTE, texto)
        return rc, texto

    def test_desligado_por_padrao_conta_sem_enviar(self):
        rc, texto = self.rodar("--agendado", agora=quando("2027-01-04T08:05"))
        self.assertEqual(rc, 0)
        r = json.loads(texto)
        self.assertEqual(r["envioGeral"], "desligado")
        self.assertEqual(r["lembretes"][0]["avisos"], 1)
        self.assertEqual(EvolutionFalsa.enviados, [])
        self.assertNotIn("Ana", texto)  # o log do agendador não leva nome

    def test_ligar_exige_confirmacao_e_desligar_volta_o_stop(self):
        rc, _ = self.rodar("--envio-geral", "ligar")
        self.assertEqual(rc, 2)
        self.assertFalse(disparo.envio_geral(self.raiz)["ligado"])
        self.rodar("--envio-geral", "ligar", "--confirmo", "LIGAR")
        self.assertTrue(disparo.envio_geral(self.raiz)["ligado"])
        self.assertFalse(os.path.exists(os.path.join(self.raiz, "STOP")))
        self.rodar("--envio-geral", "desligar")
        self.assertFalse(disparo.envio_geral(self.raiz)["ligado"])
        self.assertTrue(os.path.exists(os.path.join(self.raiz, "STOP")))

    def test_ligado_envia_uma_vez_formato_da_igreja(self):
        disparo.alternar(self.raiz, "ligar", "LIGAR")
        self.assertEqual(self.rodar("--agendado", agora=quando("2027-01-04T08:00"))[0], 0)
        self.assertEqual(self.rodar("--agendado", agora=quando("2027-01-04T08:15"))[0], 0)  # cron seguinte
        self.assertEqual(len(EvolutionFalsa.enviados), 1)
        inst, tel, texto = EvolutionFalsa.enviados[0]
        self.assertEqual((inst, tel), ("remetente", IRMAO))
        self.assertIn("🕊️ A paz de Deus, irmão Ana!", texto)
        self.assertIn("• qua, 06/01/2027 — Noite às 19:30", texto)
        self.assertIn("• sáb, 09/01/2027 — Ensaio", texto)
        # véspera 18:00 de sexta: lembrete do ensaio de sábado
        self.rodar("--agendado", agora=quando("2027-01-08T18:00"))
        self.assertEqual(len(EvolutionFalsa.enviados), 2)
        self.assertIn("*Turno:* Ensaio", EvolutionFalsa.enviados[1][2])
        self.assertIn("Peço que confira seu dia também", EvolutionFalsa.enviados[1][2])

    def test_lembrete_desligado_escala_de_teste_e_stop_nao_enviam(self):
        disparo.alternar(self.raiz, "ligar", "LIGAR")
        self.banco["escalas"][0]["lembretes"][0]["ativo"] = False
        self.gravar()
        self.rodar("--agendado", agora=quando("2027-01-04T08:00"))
        self.banco["escalas"][0]["lembretes"][0]["ativo"] = True
        self.banco["escalas"][0]["teste"] = True
        self.gravar()
        self.rodar("--agendado", agora=quando("2027-01-04T08:00"))
        self.banco["escalas"][0]["teste"] = False
        self.gravar()
        open(os.path.join(self.raiz, "STOP"), "a").close()
        self.rodar("--agendado", agora=quando("2027-01-04T08:00"))
        self.assertEqual(EvolutionFalsa.enviados, [])

    def test_remetente_fora_dos_bloqueios_recusa(self):
        disparo.alternar(self.raiz, "ligar", "LIGAR")
        EvolutionFalsa.donos["remetente"] = "5511" + "7" * 9
        self.amb["EVOLUTION_NUMERO_SUFIXO"] = "7" * 9
        rc, _ = self.rodar("--agendado", agora=quando("2027-01-04T08:00"))
        self.assertEqual(rc, 2)
        self.assertEqual(EvolutionFalsa.enviados, [])

    def test_ensaio_nao_envia_nem_registra(self):
        disparo.alternar(self.raiz, "ligar", "LIGAR")
        rc, texto = self.rodar("--agendado", "--ensaio", "--exemplo", "--agora", "2027-01-04T08:00")
        self.assertEqual(rc, 0)
        self.assertIn("A paz de Deus", json.loads(texto)["lembretes"][0]["exemplo"])
        self.assertEqual(EvolutionFalsa.enviados, [])
        self.assertFalse(os.path.exists(os.path.join(self.raiz, "registro-escalas.jsonl")))
        self.assertFalse(os.path.exists(os.path.join(self.raiz, "agenda.jsonl")))
        self.assertEqual(self.rodar("--agendado", "--agora", "2027-01-04T08:00")[0], 2)  # --agora só em ensaio

    def test_modo_teste_so_no_final_2614_uma_vez_mesmo_com_envio_desligado(self):
        rc, texto = self.rodar("--teste", "--lembrete", "vespera", "--rotulo", "SOL-X", "--enviar",
                               agora=quando("2027-01-04T10:00"))
        self.assertEqual(rc, 0, texto)
        self.assertEqual(len(EvolutionFalsa.enviados), 1)
        inst, tel, texto_enviado = EvolutionFalsa.enviados[0]
        self.assertEqual((inst, tel), ("remetente", DONO_TESTE))
        self.assertTrue(texto_enviado.startswith(disparo.AVISO_TESTE + "🔔"))
        rc, texto = self.rodar("--teste", "--lembrete", "vespera", "--rotulo", "SOL-X", "--enviar",
                               agora=quando("2027-01-04T10:00"))
        self.assertIn("não reenvia", texto)
        self.assertEqual(len(EvolutionFalsa.enviados), 1)  # retomada não reenvia

    def test_cli_teste_alteracao_entrada_e_dispensa_com_rotulos_separados(self):
        rc, texto = self.rodar("--teste", "--lembrete", "alteracao", "--cenario-alteracao", "entrada",
                               "--rotulo", "SOL-20261229-124-entrada", "--enviar",
                               agora=quando("2027-01-04T10:00"))
        self.assertEqual(rc, 0, texto)
        self.assertTrue(EvolutionFalsa.enviados[0][2].startswith(disparo.AVISO_TESTE))
        self.assertIn("incluído", EvolutionFalsa.enviados[0][2])
        rc, texto = self.rodar("--teste", "--lembrete", "alteracao", "--cenario-alteracao", "dispensa",
                               "--rotulo", "SOL-20261229-124-dispensa", "--enviar",
                               agora=quando("2027-01-04T10:00"))
        self.assertEqual(rc, 0, texto)
        self.assertEqual(len(EvolutionFalsa.enviados), 2)
        self.assertIn("dispensado", EvolutionFalsa.enviados[1][2])

    # ── Achados da auditoria R5 viram casos ──
    def test_a1_outro_cron_enviou_entre_a_leitura_e_a_trava_nao_reenvia(self):
        disparo.alternar(self.raiz, "ligar", "LIGAR")
        original = disparo.escalas._RegistroSemDadosPessoais
        chamadas = {"n": 0}

        def registro_com_corrida(caminho):
            chamadas["n"] += 1
            if chamadas["n"] == 2:  # segunda leitura = dentro da trava: o "outro cron" já enviou
                with open(caminho, "a", encoding="utf-8") as f:
                    f.write(json.dumps({"chave": "lembrete:porteiros:semanal:2027-01-04:ana", "estado": "enviado"}) + "\n")
            return original(caminho)
        with patch.object(disparo.escalas, "_RegistroSemDadosPessoais", registro_com_corrida):
            self.rodar("--agendado", agora=quando("2027-01-04T08:00"))
        self.assertEqual(EvolutionFalsa.enviados, [])

    def test_a2_desligar_no_meio_da_execucao_para_os_envios_seguintes(self):
        disparo.alternar(self.raiz, "ligar", "LIGAR")
        cliente = disparo._Interruptor(EvolutionFalsa("u", "c", "remetente"), self.raiz)
        self.assertEqual(cliente.enviar_texto(IRMAO, "a")["resultado"], "enviado")
        disparo.alternar(self.raiz, "desligar")
        self.assertEqual(cliente.enviar_texto(IRMAO, "b")["resultado"], "falhou")
        self.assertEqual(len(EvolutionFalsa.enviados), 1)

    def test_a4_recusa_de_remetente_sem_digitos(self):
        with self.assertRaises(disparo.aw.Recusado) as erro:
            disparo.aw.Evolution.__mro__  # garante que o patch não esconde a classe real
            from scripts.vps import avisos_whatsapp as real
            cliente = real.Evolution.__new__(real.Evolution)
            cliente.instancia = "x"
            cliente.estado = lambda: {"estado": "open", "dono": "5511" + "7" * 9}
            real.Evolution.conferir_remetente(cliente, "123456789")
        self.assertNotRegex(str(erro.exception), r"\d{3,}")

    def test_modo_teste_recusa_outro_destino(self):
        self.amb["TESTE_DESTINO_SUFIXO"] = "888881234"  # não termina em 2614
        self.assertEqual(self.rodar("--teste", "--enviar", agora=quando("2027-01-04T10:00"))[0], 2)
        self.amb["TESTE_DESTINO_SUFIXO"] = DONO_TESTE[-9:]
        EvolutionFalsa.donos["dono-teste"] = "5511" + "7" * 5 + "2614"  # instância de outro número
        self.assertEqual(self.rodar("--teste", "--enviar", agora=quando("2027-01-04T10:00"))[0], 2)
        EvolutionFalsa.donos["dono-teste"] = DONO_TESTE
        self.banco["escalas"][0]["pessoas"][0]["telefone"] = DONO_TESTE  # destino = alguém da escala
        self.gravar()
        self.assertEqual(self.rodar("--teste", "--enviar", agora=quando("2027-01-04T10:00"))[0], 2)
        self.assertEqual(EvolutionFalsa.enviados, [])

    def test_calcular_mudancas_separa_entrada_troca_e_dispensa(self):
        conhecidos = [
            {"data": "2027-01-06", "tipo": "NOITE", "funcao": "Porteiro"},
            {"data": "2027-01-09", "tipo": "TARDE", "funcao": "Porteiro"},
        ]
        atuais = [
            {"data": "2027-01-07", "tipo": "NOITE", "funcao": "Porteiro"},
            {"data": "2027-01-10", "tipo": "NOITE", "funcao": "Porteiro"},
        ]
        r = disparo.calcular_mudancas(conhecidos, atuais)
        self.assertEqual(len(r["adicionados"]), 1)
        self.assertEqual(len(r["alterados"]), 1)
        self.assertEqual(len(r["removidos"]), 1)
        self.assertEqual(r["alterados"][0]["antes"]["data"], "2027-01-06")
        self.assertEqual(r["alterados"][0]["depois"]["data"], "2027-01-07")

    def test_conhecimento_so_usa_eventos_enviados_e_suporta_volta_a_estado_anterior(self):
        caminho = os.path.join(self.raiz, "registro-escalas.jsonl")
        primeira = [{"data": "2027-01-06", "tipo": "NOITE", "funcao": "Porteiro"}]
        segunda = [{"data": "2027-01-07", "tipo": "TARDE", "funcao": "Porteiro"}]
        disparo.registrar_conhecimento(caminho, "k1", "porteiros", "ana", "2027-01-01", "2027-12-31", primeira)
        with open(caminho, "a", encoding="utf-8") as f:
            f.write(json.dumps({"chave": "k2", "estado": "incerto", "escalaId": "porteiros",
                                "pessoaId": "ana", "janela": ["2027-01-01", "2027-12-31"],
                                "turnos": segunda}) + "\n")
        self.assertEqual(disparo.conhecimento_por_pessoa(caminho, "porteiros")["ana"], primeira)
        disparo.registrar_conhecimento(caminho, "k3", "porteiros", "ana", "2027-01-01", "2027-12-31", segunda)
        self.assertEqual(disparo.conhecimento_por_pessoa(caminho, "porteiros")["ana"], segunda)
        disparo.registrar_conhecimento(caminho, "k4", "porteiros", "ana", "2027-01-01", "2027-12-31", primeira)
        self.assertEqual(disparo.conhecimento_por_pessoa(caminho, "porteiros")["ana"], primeira)

    def test_turno_do_dia_e_futuro_ate_o_horario_configurado_e_tem_ultimo_turno_como_reserva(self):
        turnos = [
            {"data": "2027-01-06", "tipo": "MANHA", "funcao": "Porteiro"},
            {"data": "2027-01-06", "tipo": "NOITE", "funcao": "Porteiro"},
        ]
        self.assertEqual(len(disparo.turnos_futuros(turnos, quando("2027-01-06T17:59"), {"NOITE": "18:00"})), 1)
        self.assertEqual(disparo.turnos_futuros(turnos, quando("2027-01-06T18:00"), {"NOITE": "18:00"}), [])
        manha = [{"data": "2027-01-06", "tipo": "MANHA", "funcao": "Porteiro"}]
        self.assertEqual(len(disparo.turnos_futuros(manha, quando("2027-01-06T08:59"), {})), 1)
        self.assertEqual(disparo.turnos_futuros(manha, quando("2027-01-06T09:00"), {}), [])

    def test_primeira_publicacao_aguarda_estabilidade_e_ensaio_nao_grava_estado(self):
        foto = {"inicio": "2027-01-01", "fim": "2027-01-07", "porPessoa": {"ana": []}}
        self.assertIsNone(disparo._candidato_estavel(self.raiz, "porteiros", foto, quando("2027-01-01T21:10")))
        self.assertEqual(disparo._candidato_estavel(
            self.raiz, "porteiros", foto, quando("2027-01-01T21:14")), None)
        self.assertEqual(disparo._candidato_estavel(
            self.raiz, "porteiros", foto, quando("2027-01-01T21:15")), "2027-01-01T21:10:00-03:00")

    def test_falta_do_unico_turno_em_janela_comunicada_suspende_dispensas(self):
        caminho = os.path.join(self.raiz, "registro-escalas.jsonl")
        disparo.registrar_conhecimento(caminho, "resumo-1", "porteiros", "ana",
                                       "2027-01-06", "2027-01-06",
                                       [{"data": "2027-01-06", "tipo": "NOITE", "funcao": "Porteiro"}])
        foto = {"coberturas": [["2027-01-01", "2027-12-31"]],
                "turnosPublicados": [{"data": "2027-01-09", "tipo": "NOITE"}]}
        with self.assertRaises(disparo.Recusado):
            disparo._validar_cobertura_das_janelas(foto, disparo.janelas_comunicadas(caminho, "porteiros"),
                                                  dt.date(2027, 1, 1))

    def test_foto_nao_exige_cadastro_privado_de_todos_os_escalados_publicamente(self):
        escala = dict(self.banco["escalas"][0])
        escala["pessoas"] = []
        foto = disparo._foto_publicada(escala, self.publicado, quando("2027-01-04T08:00"))
        self.assertIn("ana", foto["porPessoa"])


if __name__ == "__main__":
    unittest.main()
