import datetime
import hashlib
import json
import os
import tempfile
import unittest

from scripts.vps import escalas


class TestEscalas(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()
        self.addCleanup(self.pasta.cleanup)
        self.raiz = self.pasta.name
        self.dados = self.raiz
        with open(os.path.join(self.dados, "pessoas.json"), "w", encoding="utf-8") as arquivo:
            json.dump({"pessoas": [{"id": "porteiro-1", "nome": "Pessoa Teste", "ativo": True}]}, arquivo)
        with open(os.path.join(self.dados, "blocos.json"), "w", encoding="utf-8") as arquivo:
            json.dump({"blocos": [{"inicio": "2026-12-28", "fim": "2027-01-04", "turnos": [
                {"data": "2026-12-28", "tipo": "NOITE", "pessoas": ["porteiro-1"]},
                {"data": "2027-01-03", "tipo": "MANHA", "pessoas": ["porteiro-1"]},
                {"data": "2027-01-04", "tipo": "NOITE", "pessoas": ["porteiro-1"]},
            ]}]}, arquivo)
        with open(os.path.join(self.dados, "config.json"), "w", encoding="utf-8") as arquivo:
            json.dump({"identidade": {"titulo": "Escala de teste"}}, arquivo)
        with open(os.path.join(self.dados, "contatos.json"), "w", encoding="utf-8") as arquivo:
            numero = "11" + "9" * 8 + "8"
            json.dump({"versao": 1, "contatos": [{
                "id": "porteiro-1", "nomeCompleto": "Pessoa Teste",
                "comoChamar": "Teste", "telefone": numero}]}, arquivo)
        self.bloqueios = {"ids": set(), "telefones": set()}

    def escala(self):
        return {
            "id": "recepcao-teste", "nome": "Recepção teste", "tipo": "recepção",
            "origem": "manual", "teste": True, "turnos": ["NOITE"],
            "funcoes": ["Recepção"], "modelo": "Olá, {tratamento}! {escala}\n{turnos}",
            "agenda": {"dia": 1, "hora": "08:00"},
            "pessoas": [{"id": "p1", "nomeCompleto": "Pessoa Fictícia",
                         "comoChamar": "Fictícia", "telefone": "", "ativo": True,
                         "bloqueado": False}],
            "alocacoes": [{"pessoaId": "p1", "data": "2026-12-28",
                           "turno": "NOITE", "funcao": "Recepção"}],
        }

    def test_migracao_nao_muda_bloco_publicado(self):
        banco = escalas.migrar(self.raiz)
        self.assertEqual(banco["escalas"][0]["id"], "porteiros")
        self.assertEqual(len(banco["escalas"][0]["pessoas"]), 1)
        self.assertEqual(len(banco["escalas"][0]["alocacoes"]), 0)

    def test_previas_individuais_para_origem_publicada_e_manual(self):
        banco = escalas.migrar(self.raiz)
        from unittest.mock import patch
        published = ({"pessoas": [{"id": "porteiro-1", "nome": "Pessoa Teste", "ativo": True}]},
                     {"blocos": [{"turnos": [
                         {"data": "2026-12-28", "tipo": "NOITE", "pessoas": ["porteiro-1"]},
                         {"data": "2027-01-03", "tipo": "MANHA", "pessoas": ["porteiro-1"]},
                         {"data": "2027-01-04", "tipo": "NOITE", "pessoas": ["porteiro-1"]},
                     ]}]}, {})
        with patch.object(escalas.aw, "carregar_publicado", return_value=published):
            saida = escalas.previa(banco["escalas"][0], "2026-12-28", self.bloqueios)
        self.assertEqual(len(saida), 1)
        self.assertIn("28/12/2026", saida[0]["mensagem"])
        self.assertIn("03/01/2027", saida[0]["mensagem"])
        self.assertNotIn("04/01/2027", saida[0]["mensagem"])
        with patch.object(escalas.aw, "carregar_publicado", return_value=published):
            domingo = escalas.previa(banco["escalas"][0], "2027-01-03", self.bloqueios)
        self.assertIn("03/01/2027", domingo[0]["mensagem"])
        self.assertNotIn("04/01/2027", domingo[0]["mensagem"])
        escala = self.escala()
        saida = escalas.previa(escala, "2026-12-28", self.bloqueios)
        self.assertEqual([x["pessoaId"] for x in saida], ["p1"])
        self.assertNotIn("telefone", saida[0])

    def test_previa_de_modelo_alteracao_mostra_variavel_com_explicacao(self):
        escala = self.escala()
        lembrete = {"id": "alteracao", "nome": "Aviso de alteração", "ativo": False,
                    "cobertura": "alteracao", "dias": [1], "antecedencia": 0, "hora": "09:00",
                    "modelo": {"texto": "Olá {nome}!\n{mudancas}", "objetivo": "mudanças futuras",
                               "tamanho": "medio", "padrao": None, "versao": 1, "historico": []}}
        r = escalas.previa_de_modelo(escala, lembrete, lembrete["modelo"]["texto"],
                                     "2026-12-28", self.bloqueios)
        self.assertEqual(r["erros"], [])
        self.assertIn("As mudanças específicas serão preenchidas após a publicação", r["exemplos"][0]["mensagem"])
        self.assertIn("o aviso de alteração precisa de {mudancas}", escalas.msg.erros_do_texto("Olá {nome}", "alteracao"))

    def test_bloqueio_e_inativo_nao_recebem(self):
        escala = self.escala()
        escala["pessoas"][0]["bloqueado"] = True
        self.assertEqual(escalas.previa(escala, "2026-12-28", self.bloqueios), [])
        escala["pessoas"][0]["bloqueado"] = False
        escala["pessoas"][0]["ativo"] = False
        self.assertEqual(escalas.previa(escala, "2026-12-28", self.bloqueios), [])

    def test_modelo_invalido_falha_sem_vazar_valor(self):
        escala = self.escala()
        escala["modelo"] = "{campo-inesperado}"
        with self.assertRaises(ValueError) as erro:
            escalas.validar({"versao": 1, "revisao": 0, "escalas": [escala]}, self.bloqueios)
        self.assertNotIn("inesperado", str(erro.exception))

    def test_bloqueio_id_e_telefone_normalizado(self):
        escala = self.escala()
        telefone = "11" + "9" * 8 + "8"
        escala["pessoas"][0]["telefone"] = telefone
        # Variante do mesmo telefone, associada a outra identidade bloqueada.
        bloqueios = {"ids": {"outra-identidade"}, "telefones": set(escalas.aw.equivalentes_telefone("+55 (11) " + "9" * 8 + "8"))}
        self.assertEqual(escalas.previa(escala, "2026-12-28", bloqueios), [])
        bloqueios["ids"].add("p1")
        self.assertEqual(escalas.previa(escala, "2026-12-28", bloqueios), [])

    def test_rejeita_opcoes_vazias_duplicidades_e_modelo_ambiguo(self):
        def conferir(equipe):
            with self.assertRaises(ValueError):
                escalas.previa(equipe, "2026-12-28", self.bloqueios)

        for campo, valor in (("modelo", "{{turnos}}"), ("turnos", []), ("funcoes", [])):
            conferir({**self.escala(), campo: valor})
        equipe = self.escala()
        equipe["alocacoes"] *= 2
        conferir(equipe)
        equipe = self.escala()
        pessoa = equipe["pessoas"][0]
        pessoa["telefone"] = "11" + "9" * 8 + "8"
        equipe["pessoas"].append({**pessoa, "id": "p2", "telefone": "11" + "9" * 7 + "8"})
        conferir(equipe)

    def test_data_invalida_e_rejeitada(self):
        with self.assertRaises(ValueError):
            escalas.previa(self.escala(), "domingo", self.bloqueios)

    def test_agenda_semanal_iso(self):
        escala = self.escala()
        self.assertEqual(escala["agenda"]["dia"], 1)
        self.assertEqual(datetime.date(2026, 12, 28).isoweekday(), 1)

    def test_hash_bloqueios_fixa_arquivo_incompleto(self):
        caminho = os.path.join(self.raiz, "bloqueios.json")
        integra = json.dumps({"versao": 1, "ids": ["id-ficticio"], "telefones": []}).encode()
        with open(caminho, "wb") as arquivo:
            arquivo.write(integra)
        esperado = hashlib.sha256(integra).hexdigest()
        self.assertEqual(escalas.carregar_bloqueios_verificados(caminho, esperado)["ids"], {"id-ficticio"})
        with open(caminho, "wb") as arquivo:
            arquivo.write(b"{}")
        with self.assertRaisesRegex(ValueError, "integridade"):
            escalas.carregar_bloqueios_verificados(caminho, esperado)


if __name__ == "__main__":
    unittest.main()
