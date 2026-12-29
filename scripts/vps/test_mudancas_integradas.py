"""Reprodução completa com transporte simulado e relógio de São Paulo, sem rede."""
import unittest
from scripts.vps import test_disparo as duplos
from scripts.vps.test_disparo import EvolutionFalsa, quando
from scripts.vps import disparo

class TestMudancasIntegradas(unittest.TestCase):

    def setUp(self):
        t = duplos.TestDisparo()
        t.setUp()
        self.addCleanup(t.doCleanups)
        self.cenario = t
        e = t.banco['escalas'][0]
        for l in e['lembretes']:
            l['ativo'] = True
        self.assertTrue(any((l['cobertura'] == 'alteracao' for l in e['lembretes'])))
        for n, pid in enumerate(('bia', 'deb', 'eli', 'fabi')):
            e['pessoas'].append(dict(e['pessoas'][0], id=pid, nomeCompleto=pid, comoChamar=pid, telefone='55119' + str(65432000 + n)))
            t.publicado[0]['pessoas'].append({'id': pid, 'nome': pid, 'ativo': True})
        t.gravar()
        self.turnos = [
            {'data': '2027-01-06', 'tipo': 'NOITE', 'capacidade': 3, 'pessoas': ['ana', 'bia', 'deb']},
            {'data': '2027-01-09', 'tipo': 'TARDE', 'capacidade': 3, 'pessoas': ['ana', 'eli', 'fabi']},
            {'data': '2027-12-29', 'tipo': 'NOITE', 'capacidade': 3, 'pessoas': ['bia', 'eli', 'fabi']},
        ]
        t.publicado[1]['blocos'] = [{'inicio': '2027-01-01', 'fim': '2027-12-31', 'turnos': self.turnos}]
        disparo.alternar(t.raiz, 'ligar', 'LIGAR')
        if self._testMethodName == 'test_vespera_imediata':
            return
        self.passo('2027-01-05T18:00')
        self.assertEqual(len(EvolutionFalsa.enviados), 3)
        EvolutionFalsa.enviados.clear()

    def passo(self, hora):
        return disparo.agendado(self.cenario.raiz, self.cenario.amb, agora=quando(hora), publicado=self.cenario.publicado, dormir=lambda s: None)

    def test_horizonte_e_troca(self):
        self.passo('2027-01-05T18:10')
        self.assertEqual(len(EvolutionFalsa.enviados), 0, 'vazou o horizonte')
        self.turnos[0]['pessoas'][0] = 'eli'
        self.passo('2027-01-05T21:10')
        self.assertEqual(len(EvolutionFalsa.enviados), 0, 'sem estabilidade')
        self.turnos[0]['pessoas'][0] = 'fabi'
        self.passo('2027-01-05T21:14')
        self.assertEqual(len(EvolutionFalsa.enviados), 0)
        self.passo('2027-01-05T21:21')
        self.assertEqual(len(EvolutionFalsa.enviados), 2, 'precisa dispensar e incluir')
        self.passo('2027-01-05T21:26')
        self.assertEqual(len(EvolutionFalsa.enviados), 2, 'duplicou')
        self.assertTrue(all(('29/12' not in m[2] and '09/01' not in m[2] for m in EvolutionFalsa.enviados)))

    def test_madrugada(self):
        self.turnos[0]['pessoas'][0] = 'eli'
        self.passo('2027-01-05T23:28')
        self.passo('2027-01-06T03:00')
        self.assertEqual(len(EvolutionFalsa.enviados), 0)
        self.passo('2027-01-06T06:00')
        self.passo('2027-01-06T06:10')
        self.assertEqual(len(EvolutionFalsa.enviados), 2)

    def test_remocao_turno_parcial(self):
        self.turnos.pop(0)
        for h in ['2027-01-05T21:00', '2027-01-05T21:08']:
            try:
                self.passo(h)
            except (disparo.Recusado, ValueError):
                pass
        self.assertEqual(len(EvolutionFalsa.enviados), 0, 'dispensa indevida em leitura parcial')

    def test_vespera_imediata(self):
        self.passo('2027-01-04T08:00')
        EvolutionFalsa.enviados.clear()
        self.turnos[1]['pessoas'][1] = 'deb'
        self.passo('2027-01-08T17:49')
        self.passo('2027-01-08T17:56')
        self.passo('2027-01-08T18:00')
        self.passo('2027-01-08T18:10')
        self.passo('2027-01-08T20:58')
        destinos = [m[1] for m in EvolutionFalsa.enviados]
        self.assertEqual(len(destinos), len(set(destinos)), 'alteração e véspera repetiram para a mesma pessoa')
        self.assertEqual(len(destinos), 4)

    def test_volta_e_nova_troca(self):
        for i, pessoa in enumerate(('eli', 'ana', 'eli')):
            self.turnos[0]['pessoas'][0] = pessoa
            self.passo('2027-01-05T21:' + str(10 + i * 10))
            self.passo('2027-01-05T21:' + str(17 + i * 10))
            self.assertEqual(len(EvolutionFalsa.enviados), 2 * (i + 1))

    def test_pessoas_incompletas(self):
        self.cenario.publicado[0]['pessoas'] = []
        for h in ['2027-01-05T21:00', '2027-01-05T21:08']:
            try:
                self.passo(h)
            except (disparo.Recusado, ValueError):
                pass
        self.assertEqual(len(EvolutionFalsa.enviados), 0, 'dispensa por falta do elenco')
