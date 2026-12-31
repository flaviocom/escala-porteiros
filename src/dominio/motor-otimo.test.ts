/**
 * SOL-20261230-50 · DEC-20261230-21 — o motor otimizado: companhia com peso, mais versões, busca local
 * e a cascata de cinco critérios.
 *
 * 🔴 A PROVA DE MORDIDA tem as duas metades, com os dados REAIS publicados (o histórico de dezembro de
 * 2026, o Elson só no domingo à noite com teto 2, domingo de manhã com 2 pessoas) e o período que o
 * Flavio vai gerar: 01/01 a 31/03/2027.
 *   • INFRATOR — o motor de antes (8 versões, sem companhia, sem busca local, escolha só por piso e
 *     Jain) reproduz o diagnóstico de 30/12: 7 avisos de Q3, 2 de Q4, Carlos Henrique + Leandro juntos
 *     5 vezes como dupla e 8 contando trios. As travas abaixo REPROVAM esse resultado.
 *   • CONTROLE — o motor novo passa nas mesmas travas, sem perder piso, carga nem regra dura.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gerar, gerarVariasVersoes, indiceDeJain, otimizarBloco, PESO_COMPANHIA_PADRAO, VERSOES_PADRAO, type Sucesso } from './gerador'
import { compararQualidade, medirQualidade, otimizarTurnos, pisoComFronteiras } from './otimizador'
import { comRestricoesAnteriores } from './pessoas-publicas'
import { companhiaPublicadaAntes, cotaMensalJaPublicada, cotaMensalPublicadaDepois, historicoPublicadoAntes, proximaEscalaPublicada } from './blocos'
import { construirGrade, MALHA_ATUAL } from './malha'
import { diaDaSemana, diferencaEmDias } from './datas'
import { validar } from './validacao'
import { pessoasDaGeracao, type Bloco, type Configuracao, type Pessoa, type Turno } from './tipos'

const ler = <T,>(nome: string): T => JSON.parse(readFileSync(new URL(`../../docs/dados/${nome}`, import.meta.url), 'utf8')) as T
const config = ler<Configuracao>('config.json')
const pessoas = ler<{ pessoas: Pessoa[] }>('pessoas.json').pessoas
/*
  Retrato CONGELADO do que estava publicado até a publicação de 2027 (31/12/2026, SOL-20261231-03).
  Estas provas medem o motor contra os dados reais de 30/12 — inclusive o bloco antigo de 2027, com o
  Elson de manhã — que a publicação substituiu. Ler o `blocos.json` vivo trocaria a entrada da prova.
*/
const publicados = (JSON.parse(readFileSync(new URL('./fixtures/blocos-publicados-ate-30-12-2026.json', import.meta.url), 'utf8')) as { blocos: Bloco[] }).blocos

const INICIO = '2027-01-01'
const FIM = '2027-03-31'
const fronteira: Record<string, string> = {}
for (const b of publicados) for (const t of b.turnos) {
  if (diferencaEmDias(t.data, INICIO) <= 0) continue
  for (const id of t.pessoas) if (!fronteira[id] || t.data > fronteira[id]) fronteira[id] = t.data
}
const grade = construirGrade({ inicio: INICIO, fim: FIM, malha: config.malhaPadrao, capacidadePadrao: config.capacidadePadrao, santaCeia: config.santaCeia })
const elenco = pessoas.filter((p) => p.ativo).map((p) => p.id)
const historico = historicoPublicadoAntes(publicados, INICIO)
const posterior = proximaEscalaPublicada(publicados, FIM)
const op = {
  inicio: INICIO, fim: FIM, grade, pessoas, elenco, malha: config.malhaPadrao,
  ultimaEscalaAnterior: fronteira, historicoAnterior: historico, pisoMinimo: config.pisoMinimo,
  escalasPorMesAnterior: cotaMensalJaPublicada(publicados, INICIO),
  escalasPorMesPosterior: cotaMensalPublicadaDepois(publicados, FIM),
  proximaEscalaPosterior: posterior,
  companhiaAnterior: companhiaPublicadaAntes(publicados, INICIO),
}
const relatorio = (bloco: Bloco) => validar({
  bloco, pessoas, config, ultimaEscalaAnterior: fronteira, historicoAnterior: historico,
  escalasPorMesAnterior: cotaMensalJaPublicada(publicados, INICIO, FIM), proximaEscalaPosterior: posterior,
})

/** O motor de origin/main em 37df4ce, exatamente como a tela o chamava: 8 versões, k=3, piso → Jain. */
function motorAntigo(): Bloco {
  const semTeto = pessoas.filter((p) => p.ativo && p.restricoes.tetoMensal == null).map((p) => p.id)
  const versoes = Array.from({ length: 8 }, (_, i) => gerar(i === 0
    ? { ...op, pesoCompanhia: 0, candidatos: 1 }
    : { ...op, pesoCompanhia: 0, candidatos: 3, semente: 1 + i }))
    .filter((r): r is Sucesso => r.ok)
    .map((r) => ({ r, jain: indiceDeJain(semTeto.map((id) => r.bloco.turnos.filter((t) => t.pessoas.includes(id)).length)) }))
  return versoes.reduce((a, b) => (a.r.pisoAlcancado !== b.r.pisoAlcancado
    ? (a.r.pisoAlcancado > b.r.pisoAlcancado ? a : b)
    : (a.jain >= b.jain ? a : b))).r.bloco
}

function medir(bloco: Bloco) {
  const rel = relatorio(bloco)
  const q = Object.fromEntries(rel.resultados.map((r) => [r.id, r]))
  const pares = new Map<string, number>()
  const duplas = new Map<string, number>()
  for (const t of bloco.turnos) {
    const ps = [...t.pessoas].sort()
    if (ps.length === 2) duplas.set(ps.join('|'), (duplas.get(ps.join('|')) ?? 0) + 1)
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) pares.set(`${ps[i]}|${ps[j]}`, (pares.get(`${ps[i]}|${ps[j]}`) ?? 0) + 1)
  }
  const qual = medirQualidade(bloco.turnos, op)
  return {
    aprovada: rel.aprovada,
    q3: q.Q3.violacoes.length,
    q4: q.Q4.violacoes.length,
    maiorPar: Math.max(...pares.values()),
    maiorDupla: Math.max(0, ...duplas.values()),
    carlosLeandro: pares.get('carlos_henrique|leandro') ?? 0,
    piso: pisoComFronteiras(bloco.turnos, fronteira, posterior),
    amplitude: qual.amplitude,
    maiorSequencia: qual.maiorSequencia,
  }
}

/** As travas que a DEC-20261230-21 pede para 01/01–31/03/2027 — a mesma régua para os dois motores. */
function travas(m: ReturnType<typeof medir>) {
  return m.aprovada && (m.piso ?? 0) >= 7 && m.amplitude <= 1 && m.q3 <= 2 && m.maiorSequencia <= 4 && m.q4 <= 1 && m.maiorPar <= 3
}

describe('o cadastro oficial (DEC-20261230-21)', () => {
  it('Elson: só domingo, só à noite, no máximo 2 por mês — sem dia proibido redundante', () => {
    const { anteriores, ...vigentes } = pessoas.find((p) => p.id === 'elson')!.restricoes
    expect(vigentes).toEqual({ diasPermitidos: [0], turnosPermitidos: ['NOITE'], tetoMensal: 2 })
    // A regra de antes fica registrada só para conferir a escala publicada antes dela.
    expect(anteriores).toEqual([{ ate: '2026-12-30', restricoes: { diasProibidos: [3] } }])
  })

  it('🔴 INFRATOR × CONTROLE: a escala publicada de 2027 reprova com a regra de hoje e passa com a da época', () => {
    // O bloco publicado antes da regra nova que tem o Elson fora dela (sobrevive ao recorte da publicação).
    const b = publicados.find((x) => x.geradoEm <= '2026-12-30' && x.turnos.some((t) => t.pessoas.includes('elson') && t.tipo === 'MANHA' && t.data >= '2027-01-01'))!
    const f: Record<string, string> = {}
    for (const o of publicados) for (const t of o.turnos) {
      if (diferencaEmDias(t.data, b.inicio) <= 0) continue
      for (const id of t.pessoas) if (!f[id] || t.data > f[id]) f[id] = t.data
    }
    const comHoje = validar({ bloco: b, pessoas, config, ultimaEscalaAnterior: f })
    expect(comHoje.falhasDuras.map((r) => r.id)).toEqual(expect.arrayContaining(['D3', 'D5']))
    const comEpoca = validar({ bloco: b, pessoas: pessoasDaGeracao(pessoas, b), config, ultimaEscalaAnterior: f })
    expect(comEpoca.aprovada).toBe(true)
  })

  it('bloco que gravou as próprias restrições ignora o histórico do cadastro', () => {
    const b = { geradoEm: '2026-12-01', restricoesDaGeracao: { elson: { tetoMensal: 9 } } }
    expect(pessoasDaGeracao(pessoas, b).find((p) => p.id === 'elson')!.restricoes).toEqual({ tetoMensal: 9 })
    expect(pessoasDaGeracao(pessoas, { geradoEm: '2026-12-31' }).find((p) => p.id === 'elson')!.restricoes.tetoMensal).toBe(2)
  })

  it('as quantidades por slot: domingo manhã 2 e noite 3, quarta 2, sábado 2, Ensaio 2 — e o Ensaio de janeiro em 16/01', () => {
    const cap = (dia: number, turno: string) => config.malhaPadrao.regras.find((r) => r.diaSemana === dia && r.turnos.includes(turno as never))?.capacidade
    expect([cap(0, 'MANHA'), cap(0, 'NOITE'), cap(3, 'NOITE'), cap(6, 'NOITE'), cap(6, 'TARDE')]).toEqual([2, 3, 2, 2, 2])
    expect(config.malhaPadrao.excecoes).toEqual([expect.objectContaining({ tipo: 'mover', data: '2027-01-02', para: '2027-01-16', turno: 'TARDE' })])
    const ensaios = grade.filter((t) => t.rotulo === 'ENSAIO').map((t) => t.data)
    expect(ensaios).toEqual(['2027-01-16', '2027-02-06', '2027-03-06'])
    expect(grade.filter((t) => !t.santaCeia).length).toBe(55)
    expect(grade.reduce((s, t) => s + t.capacidade, 0)).toBe(123)
  })
})

describe('🔴 prova de mordida — 01/01 a 31/03/2027 com os dados reais', () => {
  const antigo = medir(motorAntigo())
  const inicio = performance.now()
  const escolha = gerarVariasVersoes(op, VERSOES_PADRAO, 3, 1, undefined, { aprovar: (b) => relatorio(b).aprovada })
  const ms = performance.now() - inicio
  if (!escolha.melhor.ok) throw new Error(escolha.melhor.motivo)
  const blocoNovo = escolha.melhor.bloco
  const novo = medir(blocoNovo)

  it('INFRATOR: o motor antigo reproduz o diagnóstico de 30/12 e a trava o REPROVA', () => {
    expect(antigo).toMatchObject({ aprovada: true, q3: 7, q4: 2, maiorDupla: 5, carlosLeandro: 8, piso: 7, amplitude: 1 })
    expect(travas(antigo)).toBe(false)
  })

  it('CONTROLE: o motor novo passa nas mesmas travas', () => {
    expect(travas(novo)).toBe(true)
  })

  it('o novo é melhor que o antigo em Q3, Q4 e repetição de par, sem perder piso nem carga', () => {
    expect(novo.q3).toBeLessThan(antigo.q3)
    expect(novo.q4).toBeLessThan(antigo.q4)
    expect(novo.maiorPar).toBeLessThan(antigo.maiorPar)
    expect(novo.maiorSequencia).toBeLessThanOrEqual(antigo.maiorSequencia)
    expect(novo.piso!).toBeGreaterThanOrEqual(antigo.piso!)
    expect(novo.amplitude).toBeLessThanOrEqual(antigo.amplitude)
  })

  it('o Elson só aparece em domingo à noite, no máximo 2 vezes por mês', () => {
    const dele = blocoNovo.turnos.filter((t) => t.pessoas.includes('elson'))
    expect(dele.length).toBeGreaterThan(0)
    expect(dele.every((t) => diaDaSemana(t.data) === 0 && t.tipo === 'NOITE')).toBe(true)
    const porMes = new Map<string, number>()
    for (const t of dele) porMes.set(t.data.slice(0, 7), (porMes.get(t.data.slice(0, 7)) ?? 0) + 1)
    expect(Math.max(...porMes.values())).toBeLessThanOrEqual(2)
  })

  it('quantidade EXATA de pessoas em cada um dos 55 turnos, 123 vagas', () => {
    const comGente = blocoNovo.turnos.filter((t) => !t.santaCeia)
    expect(comGente.length).toBe(55)
    expect(comGente.every((t) => t.pessoas.length === t.capacidade)).toBe(true)
    expect(comGente.reduce((s, t) => s + t.pessoas.length, 0)).toBe(123)
  })

  it('quase instantâneo: 3 meses abaixo de 2 segundos (24 versões + busca local)', () => {
    // Medido em 30/12/2026: 0,8 s nesta máquina e 2,4 s no executor compartilhado do GitHub, com os
    // arquivos de teste rodando em paralelo e o código ainda frio. O limite de 2 s vale na máquina do
    // gate; no CI a folga declarada é 3x, para o portão pegar regressão de ordem de grandeza sem
    // reprovar por vizinho barulhento.
    expect(ms).toBeLessThan(process.env.CI ? 6000 : 2000)
  })

  it('o bloco escolhido grava o que precisa para ser refeito byte a byte', () => {
    expect(blocoNovo.companhia?.peso).toBe(PESO_COMPANHIA_PADRAO)
    expect(blocoNovo.otimizacao).toBeDefined()
    expect(blocoNovo.restricoesDaGeracao?.elson).toEqual({ diasPermitidos: [0], turnosPermitidos: ['NOITE'], tetoMensal: 2 })
    // O caminho do `npm run refazer`: gerar com o que o bloco registra, depois a mesma busca local.
    const r = gerar({
      ...op,
      ...(blocoNovo.semente != null ? { semente: blocoNovo.semente, candidatos: blocoNovo.candidatos ?? 3 } : { candidatos: 1 }),
      pesoCompanhia: blocoNovo.companhia!.peso,
      companhiaAnterior: blocoNovo.companhia!.historico,
    })
    if (!r.ok) throw new Error(r.motivo)
    const refeito = otimizarBloco(op, r.bloco, blocoNovo.otimizacao!)
    expect(JSON.stringify(refeito.bloco.turnos)).toBe(JSON.stringify(blocoNovo.turnos))
    expect(refeito.bloco.pisoAlcancado).toBe(blocoNovo.pisoAlcancado)
  })
})

// ---------------------------------------------------------------------------
// O otimizador por dentro, com elenco sintético
// ---------------------------------------------------------------------------

const sinteticas = (n: number): Pessoa[] => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, nome: `P${i + 1}`, ativo: true, restricoes: {} }))
const CONFIG_SINT: Configuracao = {
  versao: 1, capacidadePadrao: 3, malhaPadrao: MALHA_ATUAL, santaCeia: [],
  identidade: { titulo: 't', subtitulo: 's', logo: '', pessoa: { singular: 'Pessoa', plural: 'Pessoas' } },
}
const opSint = (n = 12) => {
  const ps = sinteticas(n)
  return {
    inicio: '2026-09-01', fim: '2026-11-30', pessoas: ps, elenco: ps.map((p) => p.id), malha: MALHA_ATUAL,
    grade: construirGrade({ inicio: '2026-09-01', fim: '2026-11-30', malha: MALHA_ATUAL, capacidadePadrao: 3, santaCeia: [] }),
  }
}

describe('busca local — nunca piora e nunca quebra regra dura', () => {
  const o = opSint()
  const base = gerar({ ...o, pesoCompanhia: 0 })
  if (!base.ok) throw new Error(base.motivo)

  it('a qualidade depois é igual ou melhor, e a escala continua aprovada com o mesmo piso', () => {
    const r = otimizarTurnos(base.bloco.turnos, { ...o, piso: base.pisoAlcancado })
    expect(compararQualidade(r.depois, r.antes)).toBeLessThanOrEqual(0)
    const bloco = { ...base.bloco, turnos: r.turnos }
    expect(validar({ bloco, pessoas: o.pessoas, ultimaEscalaAnterior: {}, config: CONFIG_SINT }).aprovada).toBe(true)
    expect(pisoComFronteiras(r.turnos)!).toBeGreaterThanOrEqual(base.pisoAlcancado)
    expect(r.turnos.every((t, i) => t.pessoas.length === base.bloco.turnos[i].pessoas.length)).toBe(true)
  })

  it('determinística: mesma entrada, mesma saída, byte a byte', () => {
    const a = otimizarTurnos(base.bloco.turnos, { ...o, piso: base.pisoAlcancado })
    const b = otimizarTurnos(base.bloco.turnos, { ...o, piso: base.pisoAlcancado })
    expect(JSON.stringify(a.turnos)).toBe(JSON.stringify(b.turnos))
  })

  it('não altera a escala de entrada (trabalha numa cópia)', () => {
    const antes = JSON.stringify(base.bloco.turnos)
    otimizarTurnos(base.bloco.turnos, { ...o, piso: base.pisoAlcancado })
    expect(JSON.stringify(base.bloco.turnos)).toBe(antes)
  })

  it('respeita restrições: quem só pode no domingo à noite nunca é trocado para outro turno', () => {
    const ps = sinteticas(12).map((p, i) => (i === 0 ? { ...p, restricoes: { diasPermitidos: [0], turnosPermitidos: ['NOITE' as const], tetoMensal: 2 } } : p))
    const oo = { ...opSint(), pessoas: ps }
    const g = gerar(oo)
    if (!g.ok) throw new Error(g.motivo)
    const r = otimizarTurnos(g.bloco.turnos, { ...oo, piso: g.pisoAlcancado })
    const dele = r.turnos.filter((t) => t.pessoas.includes('p1'))
    expect(dele.every((t) => diaDaSemana(t.data) === 0 && t.tipo === 'NOITE')).toBe(true)
    expect(validar({ bloco: { ...g.bloco, turnos: r.turnos }, pessoas: ps, ultimaEscalaAnterior: {}, config: CONFIG_SINT }).aprovada).toBe(true)
  })

  it('a régua rápida conta os mesmos avisos de Q3 e Q4 que a validação oficial', () => {
    const rel = validar({ bloco: base.bloco, pessoas: o.pessoas, ultimaEscalaAnterior: {}, config: CONFIG_SINT })
    const q = Object.fromEntries(rel.resultados.map((r) => [r.id, r]))
    const m = medirQualidade(base.bloco.turnos, o)
    expect(m.avisosQ3).toBe(q.Q3.violacoes.length)
    expect(Math.min(10, m.avisosQ4)).toBe(q.Q4.violacoes.length)
  })
})

describe('peso de companhia na construção', () => {
  const contarMaiorPar = (turnos: Turno[]) => {
    const pares = new Map<string, number>()
    for (const t of turnos) {
      const ps = [...t.pessoas].sort()
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) pares.set(`${ps[i]}|${ps[j]}`, (pares.get(`${ps[i]}|${ps[j]}`) ?? 0) + 1)
    }
    return Math.max(...pares.values())
  }

  it('INFRATOR × CONTROLE: com peso, o par mais repetido cai; com peso 0, é o gerador de antes', () => {
    const o = opSint(9)
    const sem = gerar({ ...o, pesoCompanhia: 0 })
    const com = gerar({ ...o, pesoCompanhia: PESO_COMPANHIA_PADRAO })
    if (!sem.ok || !com.ok) throw new Error('não gerou')
    expect(contarMaiorPar(com.bloco.turnos)).toBeLessThan(contarMaiorPar(sem.bloco.turnos))
    // Peso ausente = 0: os blocos antigos continuam refeitos byte a byte.
    const ausente = gerar(o)
    if (!ausente.ok) throw new Error('não gerou')
    expect(JSON.stringify(ausente.bloco.turnos)).toBe(JSON.stringify(sem.bloco.turnos))
    expect(sem.bloco.companhia).toBeUndefined()
  })

  it('o histórico de companhia lê só pares do MESMO turno, antes do início, dentro da janela', () => {
    const b: Bloco = {
      id: 'b', inicio: '2026-12-01', fim: '2026-12-31', geradoEm: '2026-12-01', origem: 'algoritmo', pisoAlcancado: 7,
      elenco: ['a', 'b', 'c'], malha: MALHA_ATUAL,
      turnos: [
        { data: '2026-12-27', tipo: 'MANHA', pessoas: ['b', 'a'], capacidade: 2 },
        { data: '2026-12-27', tipo: 'NOITE', pessoas: ['c'], capacidade: 1 },
        { data: '2026-12-20', tipo: 'NOITE', pessoas: ['a', 'b', 'c'], capacidade: 3 },
        { data: '2026-08-01', tipo: 'NOITE', pessoas: ['a', 'c'], capacidade: 2 },
      ],
    }
    expect(companhiaPublicadaAntes([b], '2027-01-01')).toEqual({ 'a|b': 2, 'a|c': 1, 'b|c': 1 })
  })
})

describe('a cascata de escolha (DEC-20261230-21)', () => {
  it('uma versão reprovada pelo juiz das regras duras perde para qualquer aprovada', () => {
    const o = opSint()
    const todas = gerarVariasVersoes(o, 6, 3, 1)
    if (!todas.melhor.ok) throw new Error('não gerou')
    const recusada = JSON.stringify(todas.melhor.bloco.turnos)
    const comJuiz = gerarVariasVersoes(o, 6, 3, 1, undefined, { aprovar: (b) => JSON.stringify(b.turnos) !== recusada })
    if (!comJuiz.melhor.ok) throw new Error('não gerou')
    expect(JSON.stringify(comJuiz.melhor.bloco.turnos)).not.toBe(recusada)
  })

  it('entre as de piso máximo, a escolhida é a melhor pela régua de qualidade', () => {
    const o = opSint()
    const r = gerarVariasVersoes(o, 12, 3, 5)
    if (!r.melhor.ok) throw new Error('não gerou')
    const topo = Math.max(...r.versoes.filter((v) => v.resultado.ok).map((v) => (v.resultado as Sucesso).pisoAlcancado))
    const doTopo = r.versoes.filter((v) => v.resultado.ok && (v.resultado as Sucesso).pisoAlcancado === topo)
    const melhorQ = medirQualidade(r.melhor.bloco.turnos, o)
    for (const v of doTopo) expect(compararQualidade(melhorQ, v.qualidade!)).toBeLessThanOrEqual(0)
  })
})

describe('a regra anterior vai junto quando a tela publica uma mudança de restrição (achado C3)', () => {
  const ana = (r: Pessoa['restricoes']): Pessoa => ({ id: 'ana', nome: 'Ana', ativo: true, restricoes: r })

  it('INFRATOR × CONTROLE: restrição mudada ganha a de antes com a data de hoje; a igual não muda', () => {
    const [mudou] = comRestricoesAnteriores([ana({ diasProibidos: [3] })], [ana({ diasPermitidos: [0] })], '2027-02-01')
    expect(mudou.restricoes).toEqual({ diasPermitidos: [0], anteriores: [{ ate: '2027-02-01', restricoes: { diasProibidos: [3] } }] })
    const [igual] = comRestricoesAnteriores([ana({ diasProibidos: [3] })], [ana({ diasProibidos: [3] })], '2027-02-01')
    expect(igual.restricoes).toEqual({ diasProibidos: [3] })
  })

  it('duas mudanças no mesmo dia guardam a regra de antes da primeira', () => {
    const primeira = comRestricoesAnteriores([ana({ tetoMensal: 3 })], [ana({ tetoMensal: 2 })], '2027-02-01')
    const [segunda] = comRestricoesAnteriores(primeira, [{ ...primeira[0], restricoes: { ...primeira[0].restricoes, tetoMensal: 1 } }], '2027-02-01')
    expect(segunda.restricoes.anteriores).toEqual([{ ate: '2027-02-01', restricoes: { tetoMensal: 3 } }])
  })

  it('o bloco gerado antes da mudança é conferido com a regra de antes; o de depois, com a de hoje', () => {
    const [p] = comRestricoesAnteriores([ana({ diasProibidos: [3] })], [ana({ diasPermitidos: [0] })], '2027-02-01')
    expect(pessoasDaGeracao([p], { geradoEm: '2027-01-15' })[0].restricoes).toEqual({ diasProibidos: [3] })
    expect(pessoasDaGeracao([p], { geradoEm: '2027-02-02' })[0].restricoes.diasPermitidos).toEqual([0])
  })
})
