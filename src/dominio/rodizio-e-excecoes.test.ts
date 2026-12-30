/**
 * SOL-20261230-35 / DEC-20261230-17 — malha configurável com exceções, continuidade pelo histórico,
 * rodízio por dia da semana (peso, sem trava) e Q3 com sequências.
 *
 * Cada caso é a prova de um item da "prova de pronto" do pedido. Os nomes dizem qual.
 */
import { describe, expect, it } from 'vitest'
import { gerar, sequenciaNoDia } from './gerador'
import { construirGrade, diaTemCulto, turnosDaData } from './malha'
import { diaDaSemana } from './datas'
import { distribuir, maiorSequenciaNoDia } from './estatisticas'
import { historicoPublicadoAntes } from './blocos'
import { validar } from './validacao'
import type { Bloco, Configuracao, Malha, Pessoa } from './tipos'

const pessoas = (n: number, extra: (i: number) => Partial<Pessoa> = () => ({})): Pessoa[] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${String(i + 1).padStart(2, '0')}`, nome: `Pessoa ${i + 1}`, ativo: true, restricoes: {}, ...extra(i) }))

const MALHA: Malha = {
  regras: [
    { diaSemana: 0, turnos: ['MANHA'], capacidade: 3 },
    { diaSemana: 0, turnos: ['NOITE'], capacidade: 3 },
    { diaSemana: 3, turnos: ['NOITE'], capacidade: 2 },
    { diaSemana: 6, turnos: ['NOITE'], capacidade: 2 },
    { diaSemana: 6, turnos: ['TARDE'], somenteOcorrencia: 1, rotulo: 'ENSAIO', capacidade: 2 },
  ],
}
const config = (malha: Malha): Configuracao => ({
  versao: 1, capacidadePadrao: 3, malhaPadrao: malha, santaCeia: [],
  identidade: { titulo: 't', subtitulo: 's', logo: '', pessoa: { singular: 'Pessoa', plural: 'Pessoas' } },
})

describe('quantidade configurável em qualquer slot', () => {
  it('cada regra usa a própria quantidade, inclusive 1ª quinta-feira do mês e vários turnos no dia', () => {
    const malha: Malha = {
      regras: [
        { diaSemana: 4, turnos: ['NOITE'], somenteOcorrencia: 1, rotulo: 'JOVENS', capacidade: 5 },
        { diaSemana: 0, turnos: ['MANHA'], capacidade: 1 },
        { diaSemana: 0, turnos: ['TARDE'], rotulo: 'BATISMO', capacidade: 4 },
      ],
    }
    const grade = construirGrade({ inicio: '2027-01-01', fim: '2027-01-31', malha, capacidadePadrao: 3 })
    const quintas = grade.filter((t) => diaDaSemana(t.data) === 4)
    expect(quintas.map((t) => [t.data, t.capacidade, t.rotulo])).toEqual([['2027-01-07', 5, 'JOVENS']])
    const domingo = grade.filter((t) => t.data === '2027-01-03')
    expect(domingo.map((t) => [t.tipo, t.capacidade])).toEqual([['MANHA', 1], ['TARDE', 4]])
  })
})

describe('exceções por data: mover, cancelar, adicionar', () => {
  const comExcecoes: Malha = {
    ...MALHA,
    excecoes: [
      { tipo: 'mover', data: '2027-01-02', para: '2027-01-16', turno: 'TARDE', rotulo: 'ENSAIO' },
      { tipo: 'cancelar', data: '2027-01-20' },
      { tipo: 'extra', data: '2027-01-23', turno: 'MANHA', capacidade: 4, rotulo: 'BATISMO' },
    ],
  }
  const grade = construirGrade({ inicio: '2027-01-01', fim: '2027-02-28', malha: comExcecoes, capacidadePadrao: 3 })
  const ensaios = grade.filter((t) => t.rotulo === 'ENSAIO').map((t) => t.data)

  it('Ensaio Local de janeiro/2027 sai de 02/01 e vai para 16/01; fevereiro segue no 1º sábado', () => {
    expect(ensaios).toEqual(['2027-01-16', '2027-02-06'])
    const movido = grade.find((t) => t.data === '2027-01-16' && t.rotulo === 'ENSAIO')!
    expect(movido).toMatchObject({ tipo: 'TARDE', capacidade: 2 })
  })
  it('mover não leva a NOITE de sábado de 02/01: só o turno e o rótulo indicados', () => {
    expect(grade.filter((t) => t.data === '2027-01-02').map((t) => t.tipo)).toEqual(['NOITE'])
  })
  it('cancelar tira só aquela data; a quarta seguinte continua', () => {
    expect(grade.some((t) => t.data === '2027-01-20')).toBe(false)
    expect(grade.some((t) => t.data === '2027-01-27')).toBe(true)
    expect(diaTemCulto('2027-01-20', comExcecoes)).toBe(false)
  })
  it('dia extra entra com turno e quantidade livres', () => {
    expect(turnosDaData('2027-01-23', comExcecoes, 3).map((t) => [t.tipo, t.capacidade, t.rotulo ?? ''])).toEqual([
      ['NOITE', 2, ''], ['MANHA', 4, 'BATISMO'],
    ])
    expect(grade.filter((t) => t.data === '2027-01-23').map((t) => t.tipo)).toEqual(['MANHA', 'NOITE'])
  })
  it('gerar só o fim de janeiro ainda encontra o Ensaio movido de fora do período', () => {
    const g = construirGrade({ inicio: '2027-01-10', fim: '2027-01-17', malha: comExcecoes, capacidadePadrao: 3 })
    expect(g.filter((t) => t.rotulo === 'ENSAIO').map((t) => t.data)).toEqual(['2027-01-16'])
  })
  it('a validação (D10/D11) aceita a grade com exceções, porque a malha viaja no bloco', () => {
    const elenco = pessoas(14)
    const r = gerar({ inicio: '2027-01-01', fim: '2027-02-28', grade, pessoas: elenco, elenco: elenco.map((p) => p.id), malha: comExcecoes })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const rel = validar({ bloco: r.bloco, pessoas: elenco, ultimaEscalaAnterior: {}, config: config(comExcecoes) })
    expect(rel.falhasDuras.map((f) => f.id)).toEqual([])
  })
  it('data de exceção que não existe é recusada na porta', () => {
    expect(() => construirGrade({ inicio: '2027-01-01', fim: '2027-01-31', capacidadePadrao: 3,
      malha: { ...MALHA, excecoes: [{ tipo: 'cancelar', data: '2027-02-31' }] } })).toThrow(/não existe/)
  })
})

describe('continuidade pelo histórico entre blocos', () => {
  it('historicoPublicadoAntes atravessa bloco, mês e ano, e respeita o fim de cada bloco', () => {
    const bloco = (id: string, inicio: string, fim: string, turnos: [string, string[]][]): Bloco => ({
      id, inicio, fim, geradoEm: '2026-12-01', origem: 'algoritmo', pisoAlcancado: 7, elenco: [], malha: MALHA,
      turnos: turnos.map(([data, ps]) => ({ data, tipo: 'NOITE', pessoas: ps, capacidade: 2 })),
    })
    const h = historicoPublicadoAntes([
      bloco('a', '2026-11-01', '2026-12-20', [['2026-12-16', ['ana']], ['2026-12-30', ['ana']]]), // 30/12 fora do bloco
      bloco('b', '2026-12-21', '2027-06-30', [['2026-12-23', ['ana']], ['2026-12-30', ['bia']], ['2027-01-06', ['ana']]]),
    ], '2027-01-01')
    expect(h).toEqual({ ana: ['2026-12-16', '2026-12-23'], bia: ['2026-12-30'] })
  })

  it('quem serviu as últimas quartas do bloco anterior vai para o fim da fila da quarta', () => {
    const elenco = pessoas(4)
    const grade = construirGrade({ inicio: '2027-01-06', fim: '2027-01-06', capacidadePadrao: 3,
      malha: { regras: [{ diaSemana: 3, turnos: ['NOITE'], capacidade: 2 }] } })
    const historicoAnterior = { p01: ['2026-12-16', '2026-12-23', '2026-12-30'], p02: ['2026-12-23', '2026-12-30'] }
    const sem = gerar({ inicio: '2027-01-06', fim: '2027-01-06', grade, pessoas: elenco, elenco: elenco.map((p) => p.id),
      malha: { regras: [] }, pisoMaximo: 1 })
    const com = gerar({ inicio: '2027-01-06', fim: '2027-01-06', grade, pessoas: elenco, elenco: elenco.map((p) => p.id),
      malha: { regras: [] }, pisoMaximo: 1, historicoAnterior })
    expect(sem.ok && sem.bloco.turnos[0].pessoas).toEqual(['p01', 'p02'])
    expect(com.ok && com.bloco.turnos[0].pessoas).toEqual(['p03', 'p04'])
    // E o histórico fica gravado no bloco, para refazer byte a byte.
    expect(com.ok && com.bloco.rodizio).toEqual({ peso: 2, historico: historicoAnterior })
  })

  it('sequenciaNoDia conta só semanas seguidas no mesmo dia', () => {
    expect(sequenciaNoDia(new Set(['2026-12-16', '2026-12-23', '2026-12-30']), '2027-01-06')).toBe(3)
    expect(sequenciaNoDia(new Set(['2026-12-16', '2026-12-30']), '2027-01-06')).toBe(1)
    expect(sequenciaNoDia(new Set(['2026-12-27']), '2027-01-06')).toBe(0)
  })
})

describe('rodízio por dia da semana — reduz sequências sem travar', () => {
  // A forma da escala publicada antes desta mudança: 3 pessoas em todo slot e três pessoas que não
  // podem na quarta (como no elenco real) — o caso que produziu 27 sábados seguidos em 2027.
  const malha: Malha = { regras: MALHA.regras.filter((r) => !r.somenteOcorrencia).map((r) => ({ ...r, capacidade: 3 })) }
  const grade = construirGrade({ inicio: '2027-01-01', fim: '2027-06-30', malha, capacidadePadrao: 2 })
  const elenco = pessoas(14, (i) => (i < 3 ? { restricoes: { diasProibidos: [3] } } : {}))
  const maior = (b: Bloco) => Math.max(...elenco.map((p) =>
    maiorSequenciaNoDia(b.turnos.filter((t) => t.pessoas.includes(p.id)).map((t) => t.data))?.semanas ?? 0))

  it('com peso, a maior sequência no mesmo dia cai em relação ao gerador antigo (peso 0)', () => {
    const op = { inicio: '2027-01-01', fim: '2027-06-30', grade, pessoas: elenco, elenco: elenco.map((p) => p.id), malha }
    const antigo = gerar({ ...op, pesoRodizio: 0 })
    const novo = gerar(op)
    expect(antigo.ok && novo.ok).toBe(true)
    if (!antigo.ok || !novo.ok) return
    // Medido em 30/12/2026: peso 0 → 5 semanas seguidas; peso 2 → 3, com o mesmo piso de 7 dias.
    expect(maior(novo.bloco)).toBeLessThan(maior(antigo.bloco))
    expect(maior(novo.bloco)).toBeLessThanOrEqual(3)
    expect(novo.pisoAlcancado).toBeGreaterThanOrEqual(antigo.pisoAlcancado)
  })

  it('com pouca gente disponível a geração conclui do mesmo jeito, e a Q3 mostra a repetição', () => {
    // 2 pessoas para 2 vagas por semana: a sequência é inevitável — o peso nunca tira ninguém.
    const dois = pessoas(2)
    const g = construirGrade({ inicio: '2027-01-01', fim: '2027-02-28', malha: { regras: [{ diaSemana: 3, turnos: ['NOITE'], capacidade: 2 }] }, capacidadePadrao: 2 })
    const r = gerar({ inicio: '2027-01-01', fim: '2027-02-28', grade: g, pessoas: dois, elenco: ['p01', 'p02'], malha: { regras: [{ diaSemana: 3, turnos: ['NOITE'], capacidade: 2 }] } })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.bloco.turnos.every((t) => t.pessoas.length === 2)).toBe(true)
    const rel = validar({ bloco: r.bloco, pessoas: dois, ultimaEscalaAnterior: {}, config: config(r.bloco.malha) })
    expect(rel.aprovada).toBe(true)
    const q3 = rel.resultados.find((x) => x.id === 'Q3')!
    expect(q3.status).toBe('aviso')
    expect(q3.violacoes[0].mensagem).toMatch(/semanas seguidas, sempre em quarta/)
  })
})

describe('Q3 detecta sequências, inclusive vindas do bloco anterior', () => {
  const elenco = pessoas(3)
  const bloco: Bloco = {
    id: 'b', inicio: '2027-01-01', fim: '2027-01-31', geradoEm: '2026-12-30', origem: 'algoritmo', pisoAlcancado: 7,
    elenco: elenco.map((p) => p.id), malha: { regras: [{ diaSemana: 3, turnos: ['NOITE'], capacidade: 1 }] },
    turnos: ['2027-01-06', '2027-01-13', '2027-01-20', '2027-01-27'].map((data, i) => ({ data, tipo: 'NOITE' as const, pessoas: [i < 2 ? 'p01' : 'p02'], capacidade: 1 })),
  }
  const ctx = (historicoAnterior?: Record<string, string[]>) => ({ bloco, pessoas: elenco, ultimaEscalaAnterior: {}, config: config(bloco.malha), historicoAnterior })
  it('sem o histórico, 2 quartas não avisam', () => {
    const q3 = validar(ctx()).resultados.find((r) => r.id === 'Q3')!
    expect(q3.violacoes.filter((v) => v.mensagem.includes('seguidas'))).toEqual([])
  })
  it('com dezembro no histórico, as mesmas 2 quartas viram 5 seguidas e avisam', () => {
    const q3 = validar(ctx({ p01: ['2026-12-16', '2026-12-23', '2026-12-30'] })).resultados.find((r) => r.id === 'Q3')!
    expect(q3.status).toBe('aviso')
    expect(q3.violacoes[0]).toMatchObject({ pessoaId: 'p01' })
    expect(q3.violacoes[0].mensagem).toContain('5 semanas seguidas, sempre em quarta (16/12/2026 a 13/01/2027)')
    expect(q3.medida).toContain('maior sequência no mesmo dia da semana: 5')
  })
})

describe('estatísticas por dia da semana', () => {
  it('conta por pessoa e dia da semana, e a maior sequência atravessa a virada', () => {
    const turnos = [
      { data: '2027-01-03', tipo: 'MANHA' as const, pessoas: ['ana', 'bia'], capacidade: 2 },
      { data: '2027-01-06', tipo: 'NOITE' as const, pessoas: ['ana'], capacidade: 1 },
      { data: '2027-01-10', tipo: 'NOITE' as const, pessoas: ['bia'], capacidade: 1 },
    ]
    const ps: Pessoa[] = [{ id: 'ana', nome: 'Ana', ativo: true, restricoes: {} }, { id: 'bia', nome: 'Bia', ativo: true, restricoes: {} }]
    const d = distribuir(turnos, ps, { bia: ['2026-12-27'] })
    expect(d.dias).toEqual([0, 3])
    const bia = d.linhas.find((l) => l.id === 'bia')!
    expect(bia.porDiaSemana).toEqual([2, 0, 0, 0, 0, 0, 0])
    expect(bia.maiorSequencia).toBe(3)
    expect(d.linhas.find((l) => l.id === 'ana')!.porDiaSemana[3]).toBe(1)
  })
})
