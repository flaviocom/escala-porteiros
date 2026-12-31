/**
 * MÉTRICAS DO ANO INTEIRO — a régua do crítico independente, em código (SOL-20261230-51 · DEC-20261230-22).
 *
 * 🔴 POR QUE EXISTE. Em 30/12/2026 o crítico gerou 01/01–31/12/2027 com o motor de b192154 e comparou com
 * uma escala de referência feita por ele num solver CP-SAT. Todas as regras duras passavam, mas em 9 dos
 * 12 meses alguém fazia 2 turnos e outro 4; havia 10 sequências de 3 semanas no mesmo dia da semana (a
 * referência tinha 1) e 25 pares que se encontravam 5 vezes ou mais (a referência tinha 3). Nenhuma dessas
 * contas existia no motor nem nos testes — a régua só olhava 3 meses e só os avisos Q3/Q4.
 *
 * Esta função recalcula, a partir da escala pronta e do histórico publicado, os números da tabela do
 * crítico. É usada pelo teste do ano inteiro e pela prévia anual; não participa da geração.
 */
import { diferencaEmDias, somarDias, type DataISO } from './datas'
import type { Pessoa, Turno } from './tipos'

export interface MetricasAnuais {
  /** Meses em que a diferença de carga entre quem não tem teto chegou a 2 ou mais. */
  mesesComDiferenca2: number
  /** Por mês: menor e maior carga entre quem não tem teto. */
  porMes: Record<string, { min: number; max: number }>
  /** Sequências de exatamente 3 semanas seguidas no mesmo dia da semana (com o histórico). */
  sequencias3: number
  /** Sequências de 4 semanas ou mais (com o histórico). */
  sequencias4mais: number
  /**
   * 🔴 R1 do terceiro crítico (31/12/2026): das sequências de 4+, quantas COMEÇAM dentro do período (o
   * motor as criou) e quantas começaram antes (herdadas do publicado). Contar por pessoa (`pessoasCom…`)
   * escondeu 5 criadas em 2027 atrás das 2 herdadas de dezembro.
   */
  sequencias4maisCriadas: number
  sequencias4maisHerdadas: number
  /**
   * A conta do crítico: pessoas cuja PIOR sequência no mesmo dia tem exatamente 3 semanas (e 4+).
   * Medido em 30/12/2026 contra a tabela dele: novo 10 e 2, CP-SAT 1 e 2 — bate.
   */
  pessoasComSequencia3: number
  pessoasComSequencia4mais: number
  /** Intervalos de exatamente 7 dias entre dois turnos da mesma pessoa (com o último de antes). */
  intervalos7: number
  /** Menor intervalo entre turnos, contando o último de antes. */
  piso: number
  /** Maior intervalo entre turnos de quem não tem teto. */
  maiorIntervaloSemTeto: number
  mediaIntervalo: number
  /** Maior número de encontros de um mesmo par (em qualquer turno). */
  maiorPar: number
  /** Pares que se encontraram 5 vezes ou mais. */
  pares5mais: number
  /** Maior repetição de uma dupla exata (turno de 2 pessoas). */
  maiorDupla: number
  /** Maior repetição de um trio exato. */
  maiorTrio: number
  /** Carga anual por pessoa. */
  carga: Record<string, number>
  amplitudeSemTeto: number
  /** Encontros por par, `a|b` em ordem alfabética. */
  pares: Record<string, number>
}

export function medirAno(
  turnos: Turno[],
  pessoas: Pessoa[],
  elenco: string[],
  historicoAnterior: Record<string, DataISO[]> = {},
): MetricasAnuais {
  const comGente = turnos.filter((t) => !t.santaCeia && t.pessoas.length > 0)
  const noElenco = new Set(elenco)
  const ativas = pessoas.filter((p) => p.ativo && noElenco.has(p.id))
  const semTeto = ativas.filter((p) => p.restricoes.tetoMensal == null).map((p) => p.id)
  const inicio = comGente.reduce((m, t) => (t.data < m ? t.data : m), comGente[0]?.data ?? '9999-12-31')

  const carga: Record<string, number> = {}
  const porPessoaMes = new Map<string, number>()
  const meses = new Set<string>()
  for (const t of turnos) meses.add(t.data.slice(0, 7))
  for (const t of comGente) for (const id of t.pessoas) {
    carga[id] = (carga[id] ?? 0) + 1
    const k = `${id}|${t.data.slice(0, 7)}`
    porPessoaMes.set(k, (porPessoaMes.get(k) ?? 0) + 1)
  }
  const porMes: Record<string, { min: number; max: number }> = {}
  let mesesComDiferenca2 = 0
  for (const m of [...meses].sort()) {
    const cs = semTeto.map((id) => porPessoaMes.get(`${id}|${m}`) ?? 0)
    if (!cs.length) continue
    const min = Math.min(...cs)
    const max = Math.max(...cs)
    porMes[m] = { min, max }
    if (max - min >= 2) mesesComDiferenca2++
  }

  let sequencias3 = 0
  let sequencias4mais = 0
  let sequencias4maisCriadas = 0
  let sequencias4maisHerdadas = 0
  let pessoasComSequencia3 = 0
  let pessoasComSequencia4mais = 0
  let intervalos7 = 0
  let piso = Infinity
  let maiorIntervaloSemTeto = 0
  let somaIntervalos = 0
  let nIntervalos = 0
  for (const p of ativas) {
    const doBloco = comGente.filter((t) => t.pessoas.includes(p.id)).map((t) => t.data).sort()
    const antes = (historicoAnterior[p.id] ?? []).filter((d) => d < inicio).sort()
    const todas = [...antes, ...doBloco]
    // Intervalos: o último de antes + os do bloco.
    const comUltimo = antes.length ? [antes[antes.length - 1], ...doBloco] : doBloco
    for (let i = 1; i < comUltimo.length; i++) {
      const g = diferencaEmDias(comUltimo[i - 1], comUltimo[i])
      if (g === 7) intervalos7++
      if (g < piso) piso = g
      somaIntervalos += g
      nIntervalos++
      if (p.restricoes.tetoMensal == null && g > maiorIntervaloSemTeto) maiorIntervaloSemTeto = g
    }
    // Sequências no mesmo dia da semana: cadeias de datas a 7 dias, com pelo menos uma no bloco.
    // Quem só pode servir num dia da semana fica fora, como na regra Q3: para ele, repetir é a regra.
    if (p.restricoes.diasPermitidos && p.restricoes.diasPermitidos.length <= 1) continue
    const set = new Set(todas)
    const soma7 = (d: DataISO) => somarDias(d, 7)
    const tem7antes = new Set(todas.map(soma7))
    let pior = 0
    for (const d of todas) {
      if (tem7antes.has(d)) continue // não é começo de cadeia
      let n = 1
      let f = d
      while (set.has(soma7(f))) { n++; f = soma7(f) }
      if (f < inicio) continue
      if (n === 3) sequencias3++
      if (n >= 4) { sequencias4mais++; if (d < inicio) sequencias4maisHerdadas++; else sequencias4maisCriadas++ }
      if (n > pior) pior = n
    }
    if (pior === 3) pessoasComSequencia3++
    if (pior >= 4) pessoasComSequencia4mais++
  }

  const pares: Record<string, number> = {}
  const formacoes = new Map<string, number>()
  for (const t of comGente) {
    const ps = [...t.pessoas].sort()
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const k = `${ps[i]}|${ps[j]}`
      pares[k] = (pares[k] ?? 0) + 1
    }
    if (ps.length >= 2) formacoes.set(ps.join('|'), (formacoes.get(ps.join('|')) ?? 0) + 1)
  }
  const valoresPares = Object.values(pares)
  let maiorDupla = 0
  let maiorTrio = 0
  for (const [k, v] of formacoes) {
    const n = k.split('|').length
    if (n === 2 && v > maiorDupla) maiorDupla = v
    if (n === 3 && v > maiorTrio) maiorTrio = v
  }
  const cargasSemTeto = semTeto.map((id) => carga[id] ?? 0)
  return {
    mesesComDiferenca2,
    porMes,
    sequencias3,
    sequencias4mais,
    sequencias4maisCriadas,
    sequencias4maisHerdadas,
    pessoasComSequencia3,
    pessoasComSequencia4mais,
    intervalos7,
    piso: Number.isFinite(piso) ? piso : 0,
    maiorIntervaloSemTeto,
    mediaIntervalo: nIntervalos ? +(somaIntervalos / nIntervalos).toFixed(2) : 0,
    maiorPar: valoresPares.length ? Math.max(...valoresPares) : 0,
    pares5mais: valoresPares.filter((v) => v >= 5).length,
    maiorDupla,
    maiorTrio,
    carga,
    amplitudeSemTeto: cargasSemTeto.length ? Math.max(...cargasSemTeto) - Math.min(...cargasSemTeto) : 0,
    pares,
  }
}
