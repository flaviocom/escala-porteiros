"""SOL-20261230-35 / DEC-20261230-17 — o dono como porteiro, os quatro testes marcados, o
cancelamento no texto de alteração, a exceção de malha na conferência de cobertura e a absorção de
uma publicação sem aviso. Nenhum caso abre a rede (Evolution falsa, publicado em memória)."""
import json
import os
import unittest

from scripts.vps import disparo
from scripts.vps import test_disparo as duplos
from scripts.vps.test_disparo import DONO_TESTE, IRMAO, EvolutionFalsa, quando


class TestDonoComoPorteiro(unittest.TestCase):
    def setUp(self):
        t = duplos.TestDisparo()
        t.setUp()
        self.addCleanup(t.doCleanups)
        self.t = t
        e = t.banco["escalas"][0]
        for lem in e["lembretes"]:
            lem["ativo"] = True
        e["pessoas"].append({"id": "flavio", "nomeCompleto": "Flávio Fictício", "comoChamar": "Flavio",
                             "telefone": DONO_TESTE, "ativo": True, "bloqueado": False})
        t.publicado[0]["pessoas"].append({"id": "flavio", "nome": "Flavio", "ativo": True})
        t.publicado[1]["blocos"] = [{"inicio": "2027-01-01", "fim": "2027-12-31", "turnos": [
            {"data": "2027-01-06", "tipo": "NOITE", "capacidade": 1, "pessoas": ["ana"]},
            {"data": "2027-01-10", "tipo": "MANHA", "capacidade": 1, "pessoas": ["flavio"]},
            {"data": "2027-01-13", "tipo": "NOITE", "capacidade": 1, "pessoas": ["flavio"]},
        ]}]
        t.gravar()
        t.amb["TESTE_DESTINO_PESSOA_ID"] = "flavio"

    def test_flavio_recebe_vespera_e_resumo_semanal_como_os_demais(self):
        disparo.alternar(self.t.raiz, "ligar", "LIGAR")
        disparo.agendado(self.t.raiz, self.t.amb, agora=quando("2027-01-04T08:00"), publicado=self.t.publicado,
                         dormir=lambda s: None)
        semanais = {tel for _, tel, _ in EvolutionFalsa.enviados}
        self.assertEqual(semanais, {IRMAO, DONO_TESTE}, "o resumo de segunda vai para os dois porteiros")
        EvolutionFalsa.enviados.clear()
        disparo.agendado(self.t.raiz, self.t.amb, agora=quando("2027-01-09T18:00"), publicado=self.t.publicado,
                         dormir=lambda s: None)
        self.assertEqual([tel for _, tel, _ in EvolutionFalsa.enviados], [DONO_TESTE], "véspera do domingo 10/01")
        self.assertIn("Flavio", EvolutionFalsa.enviados[0][2])

    def test_quatro_testes_so_para_o_2614_com_aviso_explicito_e_sem_repetir(self):
        casos = [("vespera", None), ("semanal", None), ("alteracao", "troca"), ("alteracao", "cancelamento")]
        for lembrete, cenario in casos:
            args = ["--teste", "--lembrete", lembrete, "--rotulo", "SOL-20261230-35", "--enviar"]
            if cenario:
                args += ["--cenario-alteracao", cenario]
            rc, texto = self.t.rodar(*args, agora=quando("2027-01-04T10:00"))
            self.assertEqual(rc, 0, texto)
        self.assertEqual(len(EvolutionFalsa.enviados), 4)
        self.assertEqual({(inst, tel) for inst, tel, _ in EvolutionFalsa.enviados}, {("remetente", DONO_TESTE)})
        for _, _, msg in EvolutionFalsa.enviados:
            self.assertTrue(msg.startswith(disparo.AVISO_TESTE), msg[:60])
            self.assertIn("TESTE — esta é uma mensagem de teste. Você pode desconsiderar.", msg)
        vespera, semanal, troca, cancelamento = (m for _, _, m in EvolutionFalsa.enviados)
        self.assertIn("Flavio", vespera)   # a própria escala dele, não a de outro irmão
        self.assertIn("10/01/2027", vespera)
        self.assertIn("Seu turno mudou", troca)
        self.assertIn("Este turno foi cancelado", cancelamento)
        # Retomada: nenhum dos quatro sai de novo.
        for lembrete, cenario in casos:
            args = ["--teste", "--lembrete", lembrete, "--rotulo", "SOL-20261230-35", "--enviar"]
            if cenario:
                args += ["--cenario-alteracao", cenario]
            _, texto = self.t.rodar(*args, agora=quando("2027-01-04T10:00"))
            self.assertIn("não reenvia", texto)
        self.assertEqual(len(EvolutionFalsa.enviados), 4)

    def test_destino_que_e_telefone_de_outro_porteiro_continua_recusado(self):
        self.t.banco["escalas"][0]["pessoas"][0]["telefone"] = DONO_TESTE  # Ana com o número do dono
        self.t.gravar()
        rc, _ = self.t.rodar("--teste", "--lembrete", "vespera", "--rotulo", "X", "--enviar",
                             agora=quando("2027-01-04T10:00"))
        self.assertEqual(rc, 2)
        self.assertEqual(EvolutionFalsa.enviados, [])

    def test_sem_ficha_declarada_o_dono_cadastrado_bloqueia_o_teste(self):
        del self.t.amb["TESTE_DESTINO_PESSOA_ID"]
        rc, _ = self.t.rodar("--teste", "--lembrete", "vespera", "--rotulo", "Y", "--enviar",
                             agora=quando("2027-01-04T10:00"))
        self.assertEqual(rc, 2)


class TestCancelamentoEAbsorcao(unittest.TestCase):
    def setUp(self):
        t = duplos.TestDisparo()
        t.setUp()
        self.addCleanup(t.doCleanups)
        self.t = t
        e = t.banco["escalas"][0]
        for lem in e["lembretes"]:
            lem["ativo"] = True
        for n, pid in enumerate(("bia", "eli")):
            e["pessoas"].append(dict(e["pessoas"][0], id=pid, nomeCompleto=pid, comoChamar=pid,
                                     telefone="55119" + str(65432000 + n)))
            t.publicado[0]["pessoas"].append({"id": pid, "nome": pid, "ativo": True})
        t.gravar()
        self.turnos = [
            {"data": "2027-01-06", "tipo": "NOITE", "capacidade": 2, "pessoas": ["ana", "bia"]},
            {"data": "2027-01-09", "tipo": "TARDE", "capacidade": 1, "pessoas": ["eli"]},
        ]
        t.publicado[1]["blocos"] = [{"inicio": "2027-01-01", "fim": "2027-12-31", "turnos": self.turnos}]
        disparo.alternar(t.raiz, "ligar", "LIGAR")
        disparo.agendado(t.raiz, t.amb, agora=quando("2027-01-04T08:00"), publicado=t.publicado, dormir=lambda s: None)
        self.assertEqual(len(EvolutionFalsa.enviados), 3)  # resumo semanal confirmado
        EvolutionFalsa.enviados.clear()

    def passo(self, hora):
        return disparo.agendado(self.t.raiz, self.t.amb, agora=quando(hora), publicado=self.t.publicado,
                                dormir=lambda s: None)

    def test_data_cancelada_diz_cancelado_e_nao_dispensado(self):
        self.turnos.pop(0)
        self.passo("2027-01-04T10:00")
        self.passo("2027-01-04T10:06")
        textos = [m for _, _, m in EvolutionFalsa.enviados]
        self.assertEqual(len(textos), 2)
        self.assertTrue(all("Este turno foi cancelado" in m and "dispensado" not in m for m in textos))

    def test_absorver_registra_a_publicacao_e_ninguem_recebe_aviso(self):
        self.turnos[0]["pessoas"] = ["eli", "bia"]  # troca ana → eli numa semana já avisada
        previa = disparo.absorver_publicacao(self.t.raiz, self.t.amb, "SOL-T", publicado=self.t.publicado,
                                             agora=quando("2027-01-04T10:00"))
        self.assertEqual(previa["escalas"][0]["pessoas"], 2)
        self.assertFalse(previa["aplicado"])
        feito = disparo.absorver_publicacao(self.t.raiz, self.t.amb, "SOL-T", confirmo="ABSORVER",
                                            publicado=self.t.publicado, agora=quando("2027-01-04T10:00"))
        self.assertTrue(feito["aplicado"])
        for hora in ("2027-01-04T10:02", "2027-01-04T10:08", "2027-01-04T10:20"):
            r = self.passo(hora)
        self.assertEqual(EvolutionFalsa.enviados, [], "a absorção não pode virar aviso depois")
        self.assertEqual(r["alteracoes"][0]["avisos"], 0)
        with open(os.path.join(self.t.raiz, "registro-escalas.jsonl"), encoding="utf-8") as f:
            eventos = [json.loads(l) for l in f if l.strip()]
        absorvidos = [e for e in eventos if e["estado"] == "absorvido"]
        self.assertEqual(len(absorvidos), 2)
        self.assertTrue(all("telefone" not in e and "mensagem" not in e for e in absorvidos))
        # E a véspera normal continua saindo para quem está escalado agora.
        self.passo("2027-01-05T18:00")
        self.assertEqual(len(EvolutionFalsa.enviados), 2)


class TestExcecaoNaCobertura(unittest.TestCase):
    def _foto(self, excecoes):
        bloco = {"inicio": "2027-01-01", "fim": "2027-01-09",
                 "malha": {"regras": [{"diaSemana": 6, "turnos": ["TARDE"], "somenteOcorrencia": 1, "rotulo": "ENSAIO"},
                                      {"diaSemana": 6, "turnos": ["NOITE"]}], "excecoes": excecoes},
                 "turnos": [{"data": "2027-01-02", "tipo": "NOITE", "capacidade": 1, "pessoas": ["ana"]},
                            {"data": "2027-01-09", "tipo": "NOITE", "capacidade": 1, "pessoas": ["ana"]}]}
        publicado = ({"pessoas": [{"id": "ana", "nome": "Ana", "ativo": True}]}, {"blocos": [bloco]}, {})
        escala = {"funcoes": ["Porteiro"]}
        return disparo._foto_publicada(escala, publicado, quando("2027-01-01T08:00"))

    def test_ensaio_movido_nao_e_publicacao_incompleta(self):
        mover = [{"tipo": "mover", "data": "2027-01-02", "para": "2027-01-16", "turno": "TARDE", "rotulo": "ENSAIO"}]
        self.assertIn("ana", self._foto(mover)["porPessoa"])

    def test_sem_a_excecao_o_ensaio_ausente_continua_recusado(self):
        with self.assertRaises(disparo.Recusado):
            self._foto([])

    def test_excecao_de_outro_rotulo_nao_desculpa_o_ensaio(self):
        with self.assertRaises(disparo.Recusado):
            self._foto([{"tipo": "cancelar", "data": "2027-01-02", "rotulo": "JOVENS"}])


if __name__ == "__main__":
    unittest.main()
