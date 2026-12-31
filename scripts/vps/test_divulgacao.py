"""SOL-20261231-02 — divulgação mensal da escala no grupo e aviso de alteração só em mês divulgado.

Nenhum caso abre a rede: Evolution falsa, publicação em memória, JID de grupo fictício. Cada trava
tem as duas metades: o INFRATOR (o que ela recusa) e o CONTROLE (o legítimo que ela deixa passar).
"""
import datetime as dt
import json
import os
import unittest

from scripts.vps import disparo
from scripts.vps import divulgacao as dv
from scripts.vps import test_disparo as duplos
from scripts.vps.test_disparo import DONO_TESTE, IRMAO, EvolutionFalsa, quando

GRUPO = "120363" + "0" * 12 + "@g.us"          # fictício
NOME_GRUPO = "Grupo Fictício da Portaria"
PESSOAS = ("ana", "bia", "eli")
TEL = {"ana": IRMAO, "bia": "5511965432000", "eli": "5511965432001"}


class EvolutionDivulgacao(EvolutionFalsa):
    respostas = []
    assunto = NOME_GRUPO

    def enviar_imagem(self, destino, png_base64, legenda, nome_arquivo="x.png"):
        assert png_base64 and len(png_base64) > 1000
        self.enviados.append((self.instancia, destino, "IMG|" + legenda))
        return {"resultado": "enviado", "http": 201, "id": f"IMG{len(self.enviados)}"}

    def _pedir(self, metodo, caminho, corpo=None):
        if caminho.startswith("/group/findGroupInfos/"):
            return 200, {"id": caminho.split("groupJid=")[1], "subject": self.assunto}
        raise AssertionError("rota inesperada " + caminho)

    def mensagens_recebidas(self, jid, desde_epoch):
        return list(self.respostas)


def turnos_do_periodo(inicio, fim, trocas=None):
    """Quarta, sábado e domingo à noite, um porteiro por turno, em rodízio."""
    saida, d, n = [], dt.date.fromisoformat(inicio), 0
    while d <= dt.date.fromisoformat(fim):
        if d.isoweekday() in (3, 6, 7):
            pid = (trocas or {}).get(d.isoformat(), PESSOAS[n % 3])
            saida.append({"data": d.isoformat(), "tipo": "NOITE", "capacidade": 1, "pessoas": [pid]})
            n += 1
        d += dt.timedelta(days=1)
    return saida


class Base(unittest.TestCase):
    divulgado_ate = "2026-12"
    com_estado = True

    def setUp(self):
        t = duplos.TestDisparo()
        t.setUp()
        self.addCleanup(t.doCleanups)
        self.t = t
        EvolutionDivulgacao.enviados = EvolutionFalsa.enviados = []
        EvolutionDivulgacao.respostas = []
        EvolutionDivulgacao.assunto = NOME_GRUPO
        from unittest.mock import patch
        p = patch.object(disparo.aw, "Evolution", EvolutionDivulgacao)
        p.start()
        self.addCleanup(p.stop)
        e = t.banco["escalas"][0]
        e["horarios"] = {}
        for lem in e["lembretes"]:
            lem["ativo"] = lem["cobertura"] == "alteracao"
        e["pessoas"] = [{"id": pid, "nomeCompleto": pid.title() + " Fictícia", "comoChamar": pid.title(),
                         "telefone": TEL[pid], "ativo": True, "bloqueado": False} for pid in PESSOAS]
        t.publicado[0]["pessoas"] = [{"id": pid, "nome": pid, "ativo": True} for pid in PESSOAS]
        self.turnos = turnos_do_periodo("2026-12-01", "2027-02-28")
        t.publicado[1]["blocos"] = [{"inicio": "2026-12-01", "fim": "2027-02-28", "turnos": self.turnos}]
        t.gravar()
        t.amb.update({"ESCALA_GRUPO_JID": GRUPO, "ESCALA_GRUPO_NOME": NOME_GRUPO})
        if self.com_estado:
            estado = dv.estado_vazio()
            estado["divulgadoAte"] = self.divulgado_ate
            dv.gravar_estado(t.raiz, estado)
        disparo.alternar(t.raiz, "ligar", "LIGAR")

    def passo(self, hora):
        return disparo.agendado(self.t.raiz, self.t.amb, agora=quando(hora), publicado=self.t.publicado,
                                dormir=lambda s: None)

    def trocar(self, data, pid):
        for turno in self.turnos:
            if turno["data"] == data:
                turno["pessoas"] = [pid]
                return
        raise AssertionError(data)

    def enviados(self):
        return list(EvolutionDivulgacao.enviados)

    def ao_grupo(self):
        return [m for _, dest, m in self.enviados() if dest == GRUPO]

    def ao_dono(self):
        return [m for _, dest, m in self.enviados() if dest == DONO_TESTE]

    def aos_irmaos(self):
        return [(dest, m) for _, dest, m in self.enviados() if dest not in (GRUPO, DONO_TESTE)]

    def estado(self):
        return dv.ler_estado(self.t.raiz)


# ── Unidades ─────────────────────────────────────────────────────────────────────────────────────

class TestAgendaEUnidades(unittest.TestCase):
    def test_agenda_de_janeiro_ultimo_dia_do_mes_anterior_as_18h(self):
        ag = dv.agenda_do_mes("2027-01", duplos.SP)
        self.assertEqual(ag["envio"], quando("2026-12-31T18:00"))
        self.assertEqual(ag["previa"], quando("2026-12-30T18:00"))
        self.assertEqual(ag["limite"], quando("2027-01-02T22:00"))
        self.assertEqual(dv.agenda_do_mes("2027-03", duplos.SP)["envio"], quando("2027-02-28T18:00"))

    def test_legendas_iguais_ao_habito_do_dono(self):
        self.assertEqual(dv.legenda("2027-01"), "Escala geral de Porteiros - *Janeiro*")
        self.assertEqual(dv.legenda("2027-03", atualizada=True), "Escala geral de Porteiros - *Março* (ATUALIZADA)")

    def test_cancelar_aceita_variacoes_e_recusa_frases(self):
        for t in ("CANCELAR", "cancelar", " Cancelar! ", "STOP", "não enviar", "Nao enviar"):
            self.assertTrue(dv.eh_pedido_de_cancelar(t), t)
        for t in ("pode enviar", "não cancelar", "TESTE — CANCELAR", "ok", ""):
            self.assertFalse(dv.eh_pedido_de_cancelar(t), t)

    def test_mudanca_grande_santa_ceia_ou_mais_de_cinco_datas(self):
        pub = lambda turnos, ceia=(): ({}, {"blocos": [{"turnos": turnos}]}, {"santaCeia": list(ceia)})
        base = turnos_do_periodo("2027-01-01", "2027-01-31")
        foto = dv.conteudo_do_mes(pub(base), "2027-01")
        hoje = dt.date(2027, 1, 1)
        cinco = turnos_do_periodo("2027-01-01", "2027-01-31", {d["data"]: "zz" for d in base[:5]})
        seis = turnos_do_periodo("2027-01-01", "2027-01-31", {d["data"]: "zz" for d in base[:6]})
        self.assertFalse(dv.eh_grande(dv.diferenca(foto, dv.conteudo_do_mes(pub(cinco), "2027-01"), hoje)))
        self.assertTrue(dv.eh_grande(dv.diferenca(foto, dv.conteudo_do_mes(pub(seis), "2027-01"), hoje)))
        ceia = dv.diferenca(foto, dv.conteudo_do_mes(pub(base, ["2027-01-17"]), "2027-01"), hoje)
        self.assertTrue(ceia["santaCeiaMudou"] and dv.eh_grande(ceia))
        # O passado não conta e não muda: mudanças antes de hoje são ignoradas.
        depois = dv.diferenca(foto, dv.conteudo_do_mes(pub(seis), "2027-01"), dt.date(2027, 1, 20))
        self.assertFalse(dv.eh_grande(depois))

    def test_mesclar_passado_preserva_o_que_foi_divulgado(self):
        foto = {"mes": "2027-01", "dias": [{"data": "2027-01-03", "santaCeia": False, "turnos": [{"tipo": "NOITE", "rotulo": "", "pessoas": ["ana"]}]}]}
        atual = {"mes": "2027-01", "dias": [{"data": "2027-01-03", "santaCeia": False, "turnos": [{"tipo": "NOITE", "rotulo": "", "pessoas": ["bia"]}]},
                                             {"data": "2027-01-20", "santaCeia": False, "turnos": [{"tipo": "NOITE", "rotulo": "", "pessoas": ["eli"]}]}]}
        m = dv.mesclar_passado(atual, foto, dt.date(2027, 1, 10))
        self.assertEqual([d["turnos"][0]["pessoas"] for d in m["dias"]], [["ana"], ["eli"]])

    def test_leitura_da_resposta_encontra_o_chat_em_lid(self):
        """Medido ao vivo em 31/12/2026: a resposta do 2614 vem com remoteJid …@lid e o número em
        remoteJidAlt. INFRATOR: buscar só por remoteJid perde o CANCELAR."""
        jid = DONO_TESTE + "@s.whatsapp.net"

        class Ev(disparo.aw.Evolution):
            def _pedir(self, metodo, caminho, corpo=None):
                campo = next(iter(corpo["where"]["key"]))
                registros = [] if campo == "remoteJid" else [
                    {"key": {"id": "A", "fromMe": False, "remoteJid": "123@lid", "remoteJidAlt": jid},
                     "messageTimestamp": 200, "message": {"conversation": "CANCELAR"}},
                    {"key": {"id": "B", "fromMe": True, "remoteJid": "123@lid", "remoteJidAlt": jid},
                     "messageTimestamp": 210, "message": {"conversation": "prévia"}},
                    {"key": {"id": "C", "fromMe": False, "remoteJid": "123@lid", "remoteJidAlt": jid},
                     "messageTimestamp": 50, "message": {"conversation": "antiga"}}]
                return 200, {"messages": {"records": registros}}

        self.assertEqual(Ev("http://x", "k", "i").mensagens_recebidas(jid, 100), ["CANCELAR"])

    def test_imagem_png_legivel(self):
        try:
            import PIL  # noqa: F401
        except ImportError:
            self.skipTest("Pillow ausente")
        c = {"mes": "2027-01", "dias": [{"data": "2027-01-03", "santaCeia": False,
                                         "turnos": [{"tipo": "MANHA", "rotulo": "", "pessoas": ["ana", "bia"]},
                                                    {"tipo": "TARDE", "rotulo": "ENSAIO", "pessoas": ["eli"]}]},
                                        {"data": "2027-01-17", "santaCeia": True, "turnos": []}]}
        png = dv.desenhar(c, {"ana": "Ana", "bia": "Bia", "eli": "Eli"}, {"titulo": "Escala"}, {}, None, atualizada=True)
        self.assertTrue(png.startswith(b"\x89PNG"))
        from PIL import Image
        import io
        self.assertEqual(Image.open(io.BytesIO(png)).size[0], 1080)


# ── R6 condicionada ao mês divulgado ─────────────────────────────────────────────────────────────

class TestSilencioEmMesNaoDivulgado(Base):
    def _resumo_e_troca(self):
        e = self.t.banco["escalas"][0]
        next(l for l in e["lembretes"] if l["id"] == "semanal")["ativo"] = True
        self.t.gravar()
        self.passo("2026-12-28T08:00")       # resumo da semana 28/12–03/01 (cruza o mês)
        EvolutionDivulgacao.enviados.clear()
        dono_de_02 = next(t for t in self.turnos if t["data"] == "2027-01-02")["pessoas"][0]
        novo = next(p for p in PESSOAS if p != dono_de_02)
        self.trocar("2027-01-02", novo)       # muda um dia de JANEIRO já informado no resumo
        for hora in ("2026-12-28T10:00", "2026-12-28T10:06", "2026-12-28T10:12"):
            self.passo(hora)

    def test_infrator_mes_nao_divulgado_nao_gera_aviso(self):
        self._resumo_e_troca()
        self.assertEqual(self.aos_irmaos(), [], "janeiro ainda não foi divulgado: silêncio total")
        self.assertEqual(self.ao_grupo(), [])


class TestControleLegadoSemArquivo(TestSilencioEmMesNaoDivulgado):
    com_estado = False

    def test_infrator_mes_nao_divulgado_nao_gera_aviso(self):
        self.skipTest("controle abaixo")

    def test_controle_sem_divulgacao_json_o_aviso_da_r6_continua(self):
        self._resumo_e_troca()
        self.assertEqual(len(self.aos_irmaos()), 2, "sem o marcador, a R6 segue como antes (quem sai e quem entra)")


class TestAvisoIndividualEmMesDivulgado(Base):
    divulgado_ate = "2027-01"

    def test_mudanca_em_mes_divulgado_avisa_so_os_afetados_e_nada_no_grupo(self):
        self.passo("2027-01-04T10:00")        # grava a foto inicial de janeiro como já conhecida
        self.assertEqual(self.enviados(), [])
        self.assertEqual(self.estado()["historico"][-1]["tipo"], "foto-inicial")
        antes = next(t for t in self.turnos if t["data"] == "2027-01-13")["pessoas"][0]
        novo = next(p for p in PESSOAS if p != antes)
        self.trocar("2027-01-13", novo)
        for hora in ("2027-01-04T10:02", "2027-01-04T10:08", "2027-01-04T10:14"):
            self.passo(hora)
        destinos = sorted(d for d, _ in self.aos_irmaos())
        self.assertEqual(destinos, sorted([TEL[antes], TEL[novo]]))
        self.assertEqual(self.ao_grupo(), [], "mudança pequena não vai ao grupo")

    def test_mudanca_em_fevereiro_nao_divulgado_continua_em_silencio(self):
        self.passo("2027-01-04T10:00")
        self.trocar("2027-02-10", "eli" if self.turnos[0]["pessoas"] != ["eli"] else "ana")
        for hora in ("2027-01-04T10:02", "2027-01-04T10:08"):
            self.passo(hora)
        self.assertEqual(self.aos_irmaos(), [])


# ── Divulgação mensal ────────────────────────────────────────────────────────────────────────────

class TestEnvioMensal(Base):
    def test_previa_na_vespera_envio_as_18h_marca_e_nao_duplica(self):
        self.passo("2026-12-30T17:58")
        self.assertEqual(self.enviados(), [])
        self.passo("2026-12-30T18:00")
        self.assertEqual(len(self.ao_dono()), 1)
        self.assertTrue(self.ao_dono()[0].startswith("IMG|*PRÉVIA"))
        self.assertIn("Escala geral de Porteiros - *Janeiro*", self.ao_dono()[0])
        self.assertIn("31/12/2026 às 18:00", self.ao_dono()[0])
        self.passo("2026-12-31T17:58")
        self.assertEqual(self.ao_grupo(), [])
        self.passo("2026-12-31T18:00")
        self.assertEqual(self.ao_grupo(), ["IMG|Escala geral de Porteiros - *Janeiro*"])
        self.assertIn("Fixar", self.ao_dono()[-1])
        self.assertEqual(self.estado()["divulgadoAte"], "2027-01")
        for hora in ("2026-12-31T18:02", "2026-12-31T18:30", "2027-01-01T09:00"):
            self.passo(hora)
        self.assertEqual(len(self.ao_grupo()), 1, "mensal:2027-01 não se repete")
        self.assertEqual(self.aos_irmaos(), [], "a divulgação não manda mensagem individual a ninguém")
        with open(os.path.join(self.t.raiz, "registro-escalas.jsonl"), encoding="utf-8") as f:
            eventos = [json.loads(l) for l in f if l.strip()]
        conhecidos = [e for e in eventos if e.get("tipoAviso") == "mensal" and e["janela"] == ["2027-01-01", "2027-01-31"]]
        self.assertEqual({e["pessoaId"] for e in conhecidos}, set(PESSOAS))
        self.assertTrue(all("telefone" not in e for e in eventos if e.get("tipoAviso") == "mensal"))

    def test_servidor_que_volta_no_dia_1_ainda_divulga_com_previa_antes(self):
        self.passo("2027-01-01T10:00")
        self.assertEqual(len(self.ao_dono()), 1)
        self.passo("2027-01-01T10:20")
        self.assertEqual(self.ao_grupo(), [], "30 min de margem para o dono cancelar")
        self.passo("2027-01-01T10:30")
        self.assertEqual(len(self.ao_grupo()), 1)

    def test_depois_do_limite_nao_divulga_mes_velho(self):
        self.passo("2027-01-03T10:00")
        self.assertEqual(self.enviados(), [])

    def test_publicacao_incompleta_nao_vai_ao_grupo(self):
        next(t for t in self.turnos if t["data"] == "2027-01-13")["pessoas"] = []
        with self.assertRaises(disparo.Recusado):   # com a R6 ligada, a passada inteira para (já era assim)
            self.passo("2026-12-30T18:00")
        for lem in self.t.banco["escalas"][0]["lembretes"]:
            lem["ativo"] = False
        self.t.gravar()
        r = self.passo("2026-12-30T18:00")          # sem a R6, a própria divulgação recusa
        self.assertEqual(self.enviados(), [])
        self.assertIn("incompleta", json.dumps(r["divulgacao"], ensure_ascii=False))


class TestTravaDoMotorFinal(Base):
    def test_travado_nada_sai_e_liberar_manda_previa_depois_grupo(self):
        rc, texto = self.t.rodar("--divulgacao", "travar", "--mes", "2027-01", agora=quando("2026-12-31T02:00"))
        self.assertEqual(rc, 0, texto)
        for hora in ("2026-12-30T18:00", "2026-12-31T18:00", "2026-12-31T18:30"):
            self.passo(hora)
        self.assertEqual(self.enviados(), [], "janeiro travado: nem prévia, nem grupo")
        rc, _ = self.t.rodar("--divulgacao", "liberar", "--mes", "2027-01", agora=quando("2026-12-31T18:35"))
        self.assertEqual(rc, 2, "sem --confirmo LIBERAR não libera")
        rc, _ = self.t.rodar("--divulgacao", "liberar", "--mes", "2027-01", "--confirmo", "LIBERAR",
                             agora=quando("2026-12-31T18:35"))
        self.assertEqual(rc, 0)
        self.passo("2026-12-31T18:36")
        self.assertEqual(len(self.ao_dono()), 1, "a prévia só sai depois da liberação")
        self.passo("2026-12-31T19:00")
        self.assertEqual(self.ao_grupo(), [])
        self.passo("2026-12-31T19:06")
        self.assertEqual(self.ao_grupo(), ["IMG|Escala geral de Porteiros - *Janeiro*"])


class TestCancelamento(Base):
    def test_resposta_cancelar_no_2614_segura_o_mes(self):
        self.passo("2026-12-30T18:00")
        EvolutionDivulgacao.respostas = ["Cancelar"]
        self.passo("2026-12-30T19:00")
        self.assertIn("2027-01", self.estado()["naoEnviar"])
        self.assertIn("NÃO será enviada", self.ao_dono()[-1])
        self.passo("2026-12-31T18:00")
        self.assertEqual(self.ao_grupo(), [])
        self.assertEqual(self.estado()["divulgadoAte"], "2026-12")

    def test_controle_resposta_qualquer_nao_cancela(self):
        self.passo("2026-12-30T18:00")
        EvolutionDivulgacao.respostas = ["Amém, obrigado"]
        self.passo("2026-12-31T18:00")
        self.assertEqual(len(self.ao_grupo()), 1)

    def test_botao_nao_enviar_do_admin(self):
        dv.alternar_nao_enviar(self.t.raiz, "2027-01", True)
        for hora in ("2026-12-30T18:00", "2026-12-31T18:00"):
            self.passo(hora)
        self.assertEqual(self.enviados(), [])


class TestAtualizada(Base):
    def setUp(self):
        super().setUp()
        self.passo("2026-12-30T18:00")
        self.passo("2026-12-31T18:00")
        self.assertEqual(len(self.ao_grupo()), 1)
        EvolutionDivulgacao.enviados.clear()

    def _trocar_datas(self, n):
        datas = [t["data"] for t in self.turnos if "2027-01-10" <= t["data"] <= "2027-01-31"][:n]
        for d in datas:
            atual = next(t for t in self.turnos if t["data"] == d)["pessoas"][0]
            self.trocar(d, PESSOAS[(PESSOAS.index(atual) + 1) % 3])

    def test_mais_de_cinco_datas_reenvia_o_mes_atualizado_uma_vez(self):
        self._trocar_datas(6)
        horas = ["2027-01-04T10:00", "2027-01-04T10:02", "2027-01-04T10:08", "2027-01-04T10:14",
                 "2027-01-04T10:40", "2027-01-04T10:46", "2027-01-04T11:30"]
        for hora in horas:
            self.passo(hora)
        self.assertEqual(self.ao_grupo(), ["IMG|Escala geral de Porteiros - *Janeiro* (ATUALIZADA)"])
        self.assertTrue(any(m.startswith("IMG|*PRÉVIA") and "6 data(s)" in m for m in self.ao_dono()))
        self.assertGreater(len(self.aos_irmaos()), 0, "os afetados também recebem o aviso individual")
        historico = [h for h in self.estado()["historico"] if h["tipo"] == "atualizada"]
        self.assertEqual(len(historico), 1)

    def test_controle_cinco_datas_so_individual(self):
        self._trocar_datas(5)
        for hora in ("2027-01-04T10:00", "2027-01-04T10:06", "2027-01-04T10:12", "2027-01-04T10:50"):
            self.passo(hora)
        self.assertEqual(self.ao_grupo(), [])
        self.assertGreater(len(self.aos_irmaos()), 0)


class TestTravaDeDestino(Base):
    def test_infrator_jid_que_nao_e_grupo_e_recusado(self):
        self.t.amb["ESCALA_GRUPO_JID"] = IRMAO + "@s.whatsapp.net"
        self.passo("2026-12-30T18:00")
        r = self.passo("2026-12-31T18:00")
        self.assertEqual(self.ao_grupo(), [])
        self.assertFalse(any(dest == IRMAO for _, dest, m in self.enviados() if m.startswith("IMG|Escala")))
        self.assertIn("recusado", json.dumps(r["divulgacao"], ensure_ascii=False))

    def test_infrator_nome_do_grupo_diferente_nao_envia(self):
        EvolutionDivulgacao.assunto = "Outro grupo"
        self.passo("2026-12-30T18:00")
        self.passo("2026-12-31T18:00")
        self.assertEqual(self.ao_grupo(), [])
        self.assertEqual(self.estado()["divulgadoAte"], "2026-12")

    def test_envio_geral_desligado_nada_sai(self):
        disparo.alternar(self.t.raiz, "desligar")
        self.passo("2026-12-30T18:00")
        self.passo("2026-12-31T18:00")
        self.assertEqual(self.enviados(), [])


class TestTesteSoNo2614(Base):
    def test_previa_e_atualizada_de_teste_vao_so_ao_dono_marcadas_e_sem_repetir(self):
        for tipo in ("previa", "atualizada"):
            rc, texto = self.t.rodar("--teste-divulgacao", tipo, "--mes", "2027-01", "--rotulo", "SOL-T",
                                     "--enviar", agora=quando("2026-12-31T02:00"))
            self.assertEqual(rc, 0, texto)
        self.assertEqual({dest for _, dest, _ in self.enviados()}, {DONO_TESTE})
        legendas = [m for _, _, m in self.enviados()]
        self.assertTrue(all(m.startswith("IMG|" + dv.AVISO_TESTE) for m in legendas))
        self.assertIn("(ATUALIZADA)", legendas[1])
        rc, texto = self.t.rodar("--teste-divulgacao", "previa", "--mes", "2027-01", "--rotulo", "SOL-T",
                                 "--enviar", agora=quando("2026-12-31T02:00"))
        self.assertIn("não reenvia", texto)
        self.assertEqual(len(self.enviados()), 2)
        self.assertEqual(self.estado()["divulgadoAte"], "2026-12", "teste não marca divulgação")


if __name__ == "__main__":
    unittest.main()
