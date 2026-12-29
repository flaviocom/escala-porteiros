import datetime as dt
import unittest

from scripts.vps import mensagens as msg

SP = dt.timezone(dt.timedelta(hours=-3))


def quando(texto):
    return dt.datetime.fromisoformat(texto).replace(tzinfo=SP)


class TestTexto(unittest.TestCase):
    def test_variavel_desconhecida_e_chave_solta_sao_erro(self):
        self.assertIn("variável desconhecida: {nme}", msg.erros_do_texto("Olá {nme} {turnos}"))
        self.assertIn("há chave { ou } sem par", msg.erros_do_texto("Olá {nome {turnos}"))
        self.assertEqual(msg.erros_do_texto("Olá {nome}\n{turnos}", "semana"), [])
        self.assertIn("o resumo semanal precisa de {turnos}", msg.erros_do_texto("Olá {nome}", "semana"))
        self.assertIn("o lembrete precisa de {data} ou {turnos}", msg.erros_do_texto("Olá {nome}", "turno"))
        with self.assertRaises(msg.ModeloInvalido):
            msg.preencher("{inexistente}", {})

    def test_linha_de_horario_some_sem_horario_e_nao_inventa(self):
        texto = "Turno: {turno}\nHorário: {horario}\nFim"
        self.assertEqual(msg.preencher(texto, {"turno": "Noite", "horario": ""}), "Turno: Noite\nFim")
        self.assertEqual(msg.preencher(texto, {"turno": "Noite", "horario": "19:30"}), "Turno: Noite\nHorário: 19:30\nFim")

    def test_rotulo_sem_caixa_alta(self):
        self.assertEqual(msg.rotulo_humano({"tipo": "TARDE", "rotulo": "ENSAIO"}), "Ensaio")
        self.assertEqual(msg.rotulo_humano({"tipo": "MANHA"}), "Manhã")
        self.assertEqual(msg.rotulo_humano({"tipo": "Recepção da tarde"}), "Recepção da tarde")

    def test_modelos_aprovados_da_igreja_validos_e_com_os_ajustes(self):
        semanal = msg.MODELOS_APROVADOS["igreja-semanal-v1"]["texto"]
        vespera = msg.MODELOS_APROVADOS["igreja-vespera-v1"]["texto"]
        alteracao = msg.MODELOS_APROVADOS["igreja-alteracao-v1"]["texto"]
        self.assertEqual(msg.erros_do_texto(semanal, "semana"), [])
        self.assertEqual(msg.erros_do_texto(vespera, "turno"), [])
        self.assertIn("\n\nPeço que confira seus dias", semanal)
        self.assertIn("\n\nPeço que confira seu dia", vespera)
        self.assertIn("A paz de Deus, irmão {nome}!", semanal)
        self.assertIn("*Horário:* {horario}", vespera)
        self.assertEqual(msg.erros_do_texto(alteracao, "alteracao"), [])
        self.assertIn("A paz de Deus, irmão {nome}!", alteracao)


class TestLembretes(unittest.TestCase):
    def test_padrao_da_igreja_segunda_8h_e_vespera_18h(self):
        semanal, vespera, alteracao = msg.lembretes_padrao("igreja")
        self.assertEqual((semanal["cobertura"], semanal["dias"], semanal["hora"]), ("semana", [1], "08:00"))
        self.assertEqual((vespera["cobertura"], vespera["antecedencia"], vespera["hora"]), ("turno", 1, "18:00"))
        self.assertEqual(semanal["modelo"]["padrao"], "igreja-semanal-v1")
        self.assertEqual((alteracao["id"], alteracao["cobertura"], alteracao["ativo"]), ("alteracao", "alteracao", False))
        self.assertEqual(alteracao["modelo"]["padrao"], "igreja-alteracao-v1")
        msg.validar_lembretes([semanal, vespera, alteracao])

    def test_vencimento_respeita_dia_hora_e_janela(self):
        semanal, vespera, _ = msg.lembretes_padrao("igreja")
        self.assertEqual(msg.vencimento(semanal, quando("2027-01-04T08:00")), ("2027-01-04", "2027-01-04", "2027-01-10"))
        self.assertIsNone(msg.vencimento(semanal, quando("2027-01-04T07:59")))
        self.assertIsNone(msg.vencimento(semanal, quando("2027-01-04T11:00")))  # fora da janela de 3 h
        self.assertIsNone(msg.vencimento(semanal, quando("2027-01-05T08:00")))  # terça
        self.assertEqual(msg.vencimento(vespera, quando("2027-01-01T18:15")), ("2027-01-02", "2027-01-02", "2027-01-02"))
        vespera["ativo"] = False
        self.assertIsNone(msg.vencimento(vespera, quando("2027-01-01T18:15")))

    def test_lembrete_invalido_e_recusado(self):
        semanal, _, _ = msg.lembretes_padrao("neutro")
        for campo, valor in (("hora", "25:00"), ("dias", []), ("cobertura", "mensal"), ("antecedencia", 30)):
            with self.subTest(campo=campo), self.assertRaises(msg.ModeloInvalido):
                msg.validar_lembretes([{**semanal, campo: valor}])
        with self.assertRaises(msg.ModeloInvalido):
            msg.validar_lembretes([semanal, dict(semanal)])  # mesmo identificador

    def test_migracao_r5_acrescenta_alteracao_desligado_sem_reescrever_lembretes(self):
        existentes = msg.lembretes_padrao("neutro")[:2]
        existentes[0]["ativo"] = False
        antes = __import__("copy").deepcopy(existentes)
        escala = {"origem": "manual", "lembretes": existentes}
        primeira = msg.normalizar_escala(escala)
        segunda = msg.normalizar_escala(primeira)
        self.assertEqual(primeira["lembretes"][:2], antes)
        self.assertEqual([x["id"] for x in primeira["lembretes"]], ["semanal", "vespera", "alteracao"])
        self.assertFalse(primeira["lembretes"][2]["ativo"])
        self.assertEqual(segunda["lembretes"], primeira["lembretes"])

    def test_alterar_modelo_exige_nova_versao_e_historico_para_voltar(self):
        antigo = msg.lembretes_padrao("igreja")[0]["modelo"]
        novo = {**antigo, "texto": antigo["texto"] + "\nObrigado!"}
        with self.assertRaises(msg.ModeloInvalido):
            msg.conferir_alteracao_de_modelo(antigo, novo)  # sem versão nova nem histórico
        novo["versao"] = 2
        with self.assertRaises(msg.ModeloInvalido):
            msg.conferir_alteracao_de_modelo(antigo, novo)  # sem guardar o texto anterior
        novo["historico"] = [{"texto": antigo["texto"], "versao": 1}]
        msg.conferir_alteracao_de_modelo(antigo, novo)
        reescrito = {**novo, "versao": 3, "texto": "x {turnos}",
                     "historico": [{"texto": "outro", "versao": 1}, {"texto": novo["texto"], "versao": 2}]}
        with self.assertRaises(msg.ModeloInvalido):
            msg.conferir_alteracao_de_modelo(novo, reescrito)
        msg.conferir_alteracao_de_modelo(antigo, dict(antigo))  # sem mudança, sem exigência
        # Achado A3: mesmo texto, mas histórico apagado — recusado (senão o anterior se perde).
        with self.assertRaises(msg.ModeloInvalido):
            msg.conferir_alteracao_de_modelo(novo, {**novo, "historico": []})

    def test_cadastro_r3_ganha_lembretes(self):
        publicada = msg.normalizar_escala({"origem": "publicada", "modelo": "Olá, {tratamento}! {escala}\n{turnos}",
                                           "agenda": {"dia": 1, "hora": "08:00"}})
        self.assertEqual(publicada["lembretes"][0]["modelo"]["padrao"], "igreja-semanal-v1")
        self.assertEqual(publicada["horarios"], {})
        self.assertNotIn("modelo", publicada)
        manual = msg.normalizar_escala({"origem": "manual", "modelo": "Olá, {tratamento}! {turnos}",
                                        "agenda": {"dia": 3, "hora": "09:30"}})
        self.assertEqual(manual["lembretes"][0]["modelo"]["texto"], "Olá, {nome}! {turnos}")
        self.assertEqual((manual["lembretes"][0]["dias"], manual["lembretes"][0]["hora"]), ([3], "09:30"))


if __name__ == "__main__":
    unittest.main()
