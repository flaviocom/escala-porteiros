/**
 * O OTIMIZADOR — busca local depois da construção.
 *
 * Versão 1 (SOL-20261230-50 · DEC-20261230-21, 30/12/2026): descida por primeira melhora, critério
 * lexicográfico (carga → Q3 → Q4 → desempate). Resolvia bem 3 meses.
 *
 * 🔴 Versão 2 (SOL-20261230-51 · DEC-20261230-22, 30/12/2026): o ANO INTEIRO. O crítico independente
 * gerou 01/01–31/12/2027 com a versão 1 e comparou com uma escala de referência feita num solver CP-SAT.
 * Regras duras: 0 violações nos dois. Mas a versão 1 perdia em tudo o que é preferência:
 *   meses com diferença de carga 2+ = 9 (referência 0) · pessoas com 3 semanas seguidas no mesmo dia = 10
 *   (ref 1) · pares juntos 5+ vezes = 25 (ref 3) · par mais repetido 7 (ref 5) · dupla exata 6 (ref 3) ·
 *   intervalos de exatamente 7 dias = 169 (ref 117).
 * Três causas, todas medidas:
 *   1. a carga era só ANUAL — nada impedia 2 turnos num mês e 4 no seguinte para a mesma pessoa;
 *   2. a descida lexicográfica para no primeiro ótimo local: uma troca que reduz pares mas cria um
 *      aviso de 3 semanas nunca é aceita, nem como passo intermediário;
 *   3. o teto de avaliações (vagas × 400) acabava antes da primeira passada completa em 12 meses.
 * A versão 2 troca a régua por um CUSTO ÚNICO em números inteiros (pesos em ordem de prioridade, ver
 * `PESOS`) e a descida por ACEITAÇÃO POR LIMIAR (*threshold accepting*, Dueck & Scheuer 1990 — a irmã
 * determinística do recozimento simulado: aceita piorar até um limiar que cai linearmente até zero),
 * seguida de uma descida final por primeira melhora. É a vizinhança clássica de *nurse rostering*
 * (troca 2-opt entre turnos + substituição), com a meta-heurística clássica por cima.
 *
 * 🔴 Versão 3 (SOL-20261230-51, R1 do terceiro crítico, 31/12/2026): o custo contava só a PIOR sequência
 * no mesmo dia de cada pessoa. Lucas e Luíz Cezar já tinham uma de 4 domingos vinda de dezembro, então
 * mais quatro semanas seguidas para eles não custavam nada a mais — e a v2 criou 5 sequências novas de
 * 4 domingos em 2027 (Lucas 2, Luíz Cezar 3) sem que a Q3, a busca ou a tabela mostrassem. Agora CADA
 * sequência de 4+ paga o aviso inteiro (`recalcularPessoa`), e o peso do par subiu de 60 para 150.
 *
 * O QUE NÃO MUDA — as regras duras continuam garantidas POR CONSTRUÇÃO. Cada movimento só é tentado se
 * quem entra PODE assumir o turno (`podeAssumir`: dia, turno, ausência, teto mensal contando o que já
 * está publicado fora do bloco, mesmo dia) e se o seu espaçamento continua ≥ piso, contando as
 * fronteiras de trás e da frente. Quantidade por turno, elenco e Santa Ceia não mudam.
 *
 * O CRITÉRIO (DEC-20261230-21, ampliada pela DEC-20261230-22), lexicográfico no topo:
 *   1. menor diferença de carga ANUAL entre quem não tem teto, e maior índice de Jain — nunca piora:
 *      a substituição só passa vaga de quem tem mais para quem tem menos;
 *   2. o CUSTO, nesta ordem de peso: equilíbrio MENSAL → avisos Q3 → sequências de 3 semanas no mesmo
 *      dia → formações repetidas (Q4) → pares repetidos → intervalos de exatamente 7 dias.
 * O piso não entra porque nenhum movimento pode baixá-lo: ele é restrição, não objetivo.
 *
 * ⚖️ DETERMINÍSTICO, em qualquer motor de JavaScript. Sorteio semeado (`mulberry32`, só `Math.imul`),
 * custos inteiros, limiar com aritmética básica — nada de `Math.exp`/`Math.log`, cujo último bit pode
 * mudar entre navegadores. Teto em CONTAGEM de movimentos, nunca em relógio: a mesma entrada dá a mesma
 * saída, byte a byte, no celular do Flavio e no `npm run refazer`.
 */
import { diferencaEmDias, type DataISO } from './datas'
import { LIMIAR_SEQUENCIA_NO_DIA, podeAssumir } from './regras'
import type { Pessoa, Turno } from './tipos'

/** Versão do algoritmo de busca local. Muda quando o resultado mudaria para a mesma entrada. */
export const VERSAO_OTIMIZADOR = 3
/** Teto de passadas completas da descida final. */
export const PASSADAS_PADRAO = 8
/** Só se trocam turnos a até esta distância: troca longe quase nunca melhora e custa caro em 12 meses. */
export const JANELA_TROCA_DIAS = 35
/** Movimentos sorteados por vaga na fase de aceitação por limiar. Medido: ver docs/MOTOR_OTIMO.md. */
export const ITERACOES_POR_VAGA = 2_000
/**
 * Piso de movimentos sorteados, por menor que seja o período. Medido em 30/12/2026: em 01/01–31/03/2027
 * (123 vagas), 246 mil movimentos deixavam o 3º aviso de Q3 (Lucas, Luis Henrique e Luíz Cezar com os
 * domingos 13, 20 e 27/12 e mais o 03/01); com 500 mil, ficam os 2 que nenhuma escala evita.
 */
export const ITERACOES_MINIMAS = 500_000
/** Quantos movimentos a fase por limiar sorteia numa escala com `vagas` vagas. */
export const iteracoesPadrao = (vagas: number) => Math.max(ITERACOES_MINIMAS, vagas * ITERACOES_POR_VAGA)
/** Limiar inicial (em unidades de custo): menor que uma sequência de 3 semanas, maior que um par repetido. */
export const LIMIAR_INICIAL = 60_000

/**
 * Os pesos do custo, em ordem de prioridade. Inteiros, para a conta ser exata em qualquer máquina.
 * Cada degrau custa mais que o pior caso realista do degrau de baixo num mês, para que nenhuma soma de
 * preferências menores compre uma maior.
 */
export const PESOS = {
  /** Cada turno de diferença ALÉM DE 1 entre quem não tem teto, num mês. */
  mesExcesso: 1_000_000,
  /** Soma dos quadrados da carga mensal (empurra 4/2 para 3/3 mesmo sem mudar a diferença). */
  mesQuadrado: 300,
  /**
   * Cada aviso de Q3 e cada semana além de 4. Desde a versão 3 (R1, 31/12/2026), CADA sequência de 4+
   * semanas no mesmo dia é um aviso — não só a pior de cada pessoa —, mais o aviso dos 70% num dia só.
   */
  q3: 1_000_000,
  /** Cada sequência de exatamente 3 semanas seguidas no mesmo dia da semana. */
  sequencia3: 80_000,
  /** Cada formação exata que chega a 3 repetições (aviso Q4) e cada repetição além disso. */
  q4: 20_000,
  /** Cada repetição de uma mesma formação exata além da 3ª. */
  formacao4: 100_000,
  /** Quadrado das repetições de cada formação exata. */
  formacaoQuadrado: 400,
  /**
   * Quadrado dos encontros de cada par. Era 60; 150 desde a versão 3 (R1, 31/12/2026): com o custo novo
   * de Q3, 60 deixava 2 pares com 5 encontros em 2027 pela semente do botão; 150 deixa 0 e par máximo 4,
   * sem passar de 103 intervalos de 7 dias. Varredura medida em docs/MOTOR_OTIMO.md §R1.
   */
  parQuadrado: 150,
  /** Cada encontro de um par além do 4º, e (somado) além do 5º. */
  par5: 40_000,
  par6: 20_000,
  /** Cada intervalo de exatamente 7 dias (a mesma pessoa em semanas seguidas). */
  intervalo7: 22_000,
} as const

export interface ContextoQualidade {
  pessoas: Pessoa[]
  elenco: string[]
  inicio: DataISO
  fim: DataISO
  ultimaEscalaAnterior?: Record<string, DataISO>
  historicoAnterior?: Record<string, DataISO[]>
}

export interface ContextoOtimizacao extends ContextoQualidade {
  /** O espaçamento mínimo que nenhum movimento pode furar (o piso que a construção alcançou). */
  piso: number
  proximaEscalaPosterior?: Record<string, DataISO>
  escalasPorMesAnterior?: Record<string, Record<string, number>>
  escalasPorMesPosterior?: Record<string, Record<string, number>>
  maxPassadas?: number
  janelaDias?: number
  /** Teto de movimentos avaliados na descida final. Ausente = proporcional ao tamanho da escala. */
  maxAvaliacoes?: number
  /** Movimentos sorteados na fase por limiar. 0 = só a descida (o comportamento da versão 1). */
  iteracoes?: number
  /** Semente do sorteio dos movimentos. */
  semente?: number
  limiarInicial?: number
}

export interface Qualidade {
  /** Maior menos menor número de turnos entre as pessoas sem teto mensal. */
  amplitude: number
  jain: number
  /**
   * O Jain dividido pelo MAIOR Jain possível com o mesmo total de vagas entre as mesmas pessoas (todos
   * com ⌊T/n⌋ ou ⌈T/n⌉). É 1 em toda distribuição tão equilibrada quanto a aritmética permite.
   *
   * 🔴 Por que não o Jain cru: ele muda quando quem tem teto absorve uma vaga a mais ou a menos — o
   * total dos outros muda, não a justiça entre eles. Medido em 30/12/2026: 0,9975 contra 0,9973
   * escolhia a escala com o Luiz Felipe em 8 domingos seguidos em vez da que tinha no máximo 4.
   */
  equilibrio: number
  /** Meses em que a diferença de carga entre quem não tem teto chegou a 2 ou mais. */
  mesesDesequilibrados: number
  /** Quantos avisos a regra Q3 daria (sequência ≥ 4 semanas no mesmo dia + concentração > 70%). */
  avisosQ3: number
  maiorSequencia: number
  /** Sequências de exatamente 3 semanas seguidas no mesmo dia da semana (com o histórico). */
  sequencias3: number
  /** TODAS as sequências de 4+ semanas no mesmo dia que tocam o bloco, com o histórico (R1, 31/12/2026). */
  sequencias4mais: number
  /** Quantas formações (o conjunto exato de quem divide o turno) aparecem 3 vezes ou mais. */
  avisosQ4: number
  /** Maior número de vezes que um mesmo PAR dividiu turno (dupla exata ou dentro de trio). */
  maiorRepeticaoPar: number
  /** Maior número de vezes que uma mesma FORMAÇÃO exata se repetiu. */
  maiorRepeticaoFormacao: number
  /** Intervalos de exatamente 7 dias entre dois turnos da mesma pessoa (com o último de antes). */
  intervalos7: number
  /** O custo único que a busca persegue (ver `PESOS`). */
  custo: number
}

// Dias desde 01/01/1970 pela função oficial de `datas.ts` (fonte única de conta de calendário).
// Com cache: a busca converte as mesmas poucas centenas de datas milhares de vezes.
const cacheDia = new Map<DataISO, number>()
const diaNum = (d: DataISO) => {
  let n = cacheDia.get(d)
  if (n === undefined) cacheDia.set(d, (n = diferencaEmDias('1970-01-01', d)))
  return n
}
/** 01/01/1970 foi quinta-feira (4). */
const diaDaSemanaNum = (n: number) => (((n + 4) % 7) + 7) % 7

const custoPar = (c: number) =>
  PESOS.parQuadrado * c * c + PESOS.par5 * Math.max(0, c - 4) + PESOS.par6 * Math.max(0, c - 5)
const custoFormacao = (c: number) =>
  PESOS.formacaoQuadrado * c * c + (c >= 3 ? PESOS.q4 * (c - 2) : 0) + PESOS.formacao4 * Math.max(0, c - 3)

/** −1 se `a` é melhor, 1 se `b` é melhor, 0 se empatam. A ordem é a da DEC-20261230-21/22. */
export function compararQualidade(a: Qualidade, b: Qualidade): number {
  const chaves: [number, number][] = [
    [a.amplitude, b.amplitude],
    [-Math.round(a.equilibrio * 1e9), -Math.round(b.equilibrio * 1e9)],
    [a.custo, b.custo],
  ]
  for (const [x, y] of chaves) if (x !== y) return x < y ? -1 : 1
  return 0
}

/** Gerador semeado de 32 bits (`mulberry32`), o mesmo do gerador: só `Math.imul`, igual em todo motor. */
function sorteioSemeado(semente: number): () => number {
  let a = semente >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Quantas semanas de histórico antes do início entram na conta (uma sequência que chega ao bloco é contínua). */
const SEMANAS_DE_HISTORICO = 60

/**
 * O estado incremental, todo em índices inteiros: cada movimento atualiza só o que tocou, para que
 * avaliar uma troca custe poucos microssegundos e não uma validação inteira. `medirQualidade` usa o
 * mesmo estado, então o número que a busca persegue é o mesmo que a tela mostra.
 *
 * Medido em 30/12/2026: com chaves em texto (`"a|b"`, formação ordenada e juntada) cada avaliação
 * custava ~30 µs e 12 meses não cabiam em 2 s; com índices, ~2 µs.
 */
class Estado {
  readonly turnos: Turno[]
  readonly ids: string[] = []
  readonly ix = new Map<string, number>()
  readonly pessoaIx: (Pessoa | undefined)[] = []
  readonly noElenco: Uint8Array
  readonly semTeto: number[]
  readonly ehSemTeto: Uint8Array
  readonly teto: Int32Array
  private readonly restrito1: Uint8Array
  private readonly livreDeDias: Uint8Array
  private readonly avaliada: Uint8Array
  readonly P: number
  readonly ini: number
  readonly fim: number
  readonly base: number
  readonly span: number
  private readonly hist: Uint8Array
  readonly cnt: Uint8Array
  readonly lista: number[][]
  readonly diaT: Int32Array
  readonly mesT: Int32Array
  readonly ativoT: Uint8Array
  readonly occ: number[][]
  readonly M: number
  readonly meses: string[]
  readonly porMes: Int32Array
  readonly carga: Int32Array
  private somaQuadCarga = 0
  private readonly pares: Int32Array
  private readonly histPares: number[] = [0]
  private readonly formacoes = new Map<number, number>()
  private readonly histForm: number[] = [0]
  private formRepetidas = 0
  private custoPares = 0
  private custoForm = 0
  private readonly pSeq: Int32Array
  private readonly pAviso: Int32Array
  private readonly pS3: Int32Array
  private readonly pS4: Int32Array
  private readonly pG7: Int32Array
  private readonly pCusto: Float64Array
  private custoPessoas = 0
  private readonly mCusto: Float64Array
  private readonly mDeseq: Uint8Array
  private custoMeses = 0
  private mesesDesequilibrados = 0

  constructor(turnos: Turno[], ctx: ContextoQualidade) {
    this.turnos = turnos
    const registrar = (id: string) => {
      let i = this.ix.get(id)
      if (i === undefined) { i = this.ids.length; this.ix.set(id, i); this.ids.push(id) }
      return i
    }
    for (const p of ctx.pessoas) registrar(p.id)
    for (const t of turnos) for (const id of t.pessoas) registrar(id)
    const P = (this.P = this.ids.length)
    for (const p of ctx.pessoas) this.pessoaIx[this.ix.get(p.id)!] = p
    const elenco = new Set(ctx.elenco)
    this.noElenco = new Uint8Array(P)
    this.avaliada = new Uint8Array(P)
    this.ehSemTeto = new Uint8Array(P)
    this.restrito1 = new Uint8Array(P)
    this.livreDeDias = new Uint8Array(P)
    this.teto = new Int32Array(P).fill(-1)
    this.semTeto = []
    for (let i = 0; i < P; i++) {
      const p = this.pessoaIx[i]
      if (!p) continue
      if (elenco.has(p.id)) this.noElenco[i] = 1
      const r = p.restricoes
      if (r.tetoMensal != null) this.teto[i] = r.tetoMensal
      if (r.diasPermitidos && r.diasPermitidos.length <= 1) this.restrito1[i] = 1
      if (!r.diasPermitidos) this.livreDeDias[i] = 1
      if (p.ativo && elenco.has(p.id)) {
        this.avaliada[i] = 1
        if (r.tetoMensal == null) { this.semTeto.push(i); this.ehSemTeto[i] = 1 }
      }
    }

    this.ini = diaNum(ctx.inicio)
    this.fim = diaNum(ctx.fim)
    let maxDia = this.fim
    for (const t of turnos) maxDia = Math.max(maxDia, diaNum(t.data))
    this.base = Math.min(this.ini, ...turnos.map((t) => diaNum(t.data))) - 7 * SEMANAS_DE_HISTORICO - 7
    this.span = maxDia - this.base + 15
    this.hist = new Uint8Array(P * this.span)
    this.cnt = new Uint8Array(P * this.span)
    this.lista = Array.from({ length: P }, () => [])
    for (let i = 0; i < P; i++) {
      const p = this.pessoaIx[i]
      if (!p || !this.avaliada[i]) continue
      const marcar = (d: DataISO) => {
        if (d >= ctx.inicio) return
        const n = diaNum(d) - this.base
        if (n >= 0 && n < this.span) this.hist[i * this.span + n] = 1
      }
      for (const d of ctx.historicoAnterior?.[p.id] ?? []) marcar(d)
      const u = ctx.ultimaEscalaAnterior?.[p.id]
      if (u) marcar(u)
    }

    const meses = new Set<string>()
    for (const t of turnos) meses.add(t.data.slice(0, 7))
    this.meses = [...meses].sort()
    this.M = this.meses.length
    const mesIx = new Map(this.meses.map((m, k) => [m, k]))
    const T = turnos.length
    this.diaT = new Int32Array(T)
    this.mesT = new Int32Array(T)
    this.ativoT = new Uint8Array(T)
    this.occ = []
    this.porMes = new Int32Array(P * this.M)
    this.carga = new Int32Array(P)
    this.pares = new Int32Array(P * P)
    for (let k = 0; k < T; k++) {
      const t = turnos[k]
      this.diaT[k] = diaNum(t.data)
      this.mesT[k] = mesIx.get(t.data.slice(0, 7))!
      const o = t.pessoas.map((id) => this.ix.get(id)!)
      this.occ.push(o)
      if (t.santaCeia) continue
      this.ativoT[k] = 1
      for (const i of o) {
        this.cnt[i * this.span + this.diaT[k] - this.base]++
        this.lista[i].push(this.diaT[k])
        this.carga[i]++
        this.porMes[i * this.M + this.mesT[k]]++
      }
      this.ajustarTurno(o, 1)
    }
    for (const i of this.semTeto) this.somaQuadCarga += this.carga[i] * this.carga[i]
    this.mCusto = new Float64Array(this.M)
    this.mDeseq = new Uint8Array(this.M)
    for (let m = 0; m < this.M; m++) this.recalcularMes(m)
    this.pSeq = new Int32Array(P)
    this.pAviso = new Int32Array(P)
    this.pS3 = new Int32Array(P)
    this.pS4 = new Int32Array(P)
    this.pG7 = new Int32Array(P)
    this.pCusto = new Float64Array(P)
    for (let i = 0; i < P; i++) if (this.avaliada[i]) this.recalcularPessoa(i)
  }

  private recalcularMes(m: number) {
    this.custoMeses -= this.mCusto[m]
    this.mesesDesequilibrados -= this.mDeseq[m]
    let min = Infinity
    let max = -Infinity
    let quad = 0
    for (const i of this.semTeto) {
      const c = this.porMes[i * this.M + m]
      if (c < min) min = c
      if (c > max) max = c
      quad += c * c
    }
    const amp = this.semTeto.length ? max - min : 0
    this.mDeseq[m] = amp >= 2 ? 1 : 0
    this.mCusto[m] = PESOS.mesExcesso * Math.max(0, amp - 1) + PESOS.mesQuadrado * quad
    this.custoMeses += this.mCusto[m]
    this.mesesDesequilibrados += this.mDeseq[m]
  }

  private mexerPar(k: number, delta: number) {
    const antes = this.pares[k]
    const depois = antes + delta
    if (antes > 0) this.histPares[antes]--
    if (depois > 0) this.histPares[depois] = (this.histPares[depois] ?? 0) + 1
    this.pares[k] = depois
    this.custoPares += custoPar(depois) - custoPar(antes)
  }

  private chaveFormacao(o: number[]) {
    const B = this.P + 1
    // Dupla e trio (quase todos os turnos) sem alocar: ordenar à mão.
    if (o.length === 2) return o[0] < o[1] ? (o[0] + 1) * B + o[1] + 1 : (o[1] + 1) * B + o[0] + 1
    if (o.length === 3) {
      let [a, b, c] = o
      if (a > b) [a, b] = [b, a]
      if (b > c) [b, c] = [c, b]
      if (a > b) [a, b] = [b, a]
      return ((a + 1) * B + b + 1) * B + c + 1
    }
    const s = [...o].sort((x, y) => x - y)
    let k = 0
    for (const i of s) k = k * B + i + 1
    return k
  }

  private ajustarTurno(o: number[], delta: number) {
    if (o.length < 2) return
    for (let a = 0; a < o.length; a++)
      for (let b = a + 1; b < o.length; b++) {
        const x = o[a] < o[b] ? o[a] : o[b]
        const y = o[a] < o[b] ? o[b] : o[a]
        this.mexerPar(x * this.P + y, delta)
      }
    const chave = this.chaveFormacao(o)
    const antes = this.formacoes.get(chave) ?? 0
    const depois = antes + delta
    if (antes > 0) this.histForm[antes]--
    if (depois > 0) { this.formacoes.set(chave, depois); this.histForm[depois] = (this.histForm[depois] ?? 0) + 1 }
    else this.formacoes.delete(chave)
    this.formRepetidas += (depois >= 3 ? 1 : 0) - (antes >= 3 ? 1 : 0)
    this.custoForm += custoFormacao(depois) - custoFormacao(antes)
  }

  /** A pessoa `i` tem turno (no bloco ou no histórico) no dia `d`? */
  tem(i: number, d: number) {
    const n = d - this.base
    if (n < 0 || n >= this.span) return false
    const k = i * this.span + n
    return this.cnt[k] > 0 || this.hist[k] > 0
  }

  /** A pessoa `i` tem turno NO BLOCO no dia `d`? */
  noBloco(i: number, d: number) {
    const n = d - this.base
    return n >= 0 && n < this.span && this.cnt[i * this.span + n] > 0
  }

  /**
   * Sequências no mesmo dia da semana, intervalos de 7 dias e o aviso Q3 de uma pessoa — a mesma conta
   * da regra Q3 (`regras.ts`), com datas como inteiros para caber no laço da busca.
   */
  recalcularPessoa(i: number) {
    if (!this.avaliada[i]) return
    this.custoPessoas -= this.pCusto[i]
    const dias = this.lista[i]
    let g7 = 0
    let seq = 0
    let s3 = 0
    let aviso = 0
    let excesso = 0
    let s4 = 0
    const multiDia = !this.restrito1[i]
    for (const d0 of dias) {
      if (!this.tem(i, d0 - 7)) {
        // Começo de cadeia (nada a 7 dias antes): conta para a frente.
        if (!multiDia) continue
      } else {
        g7++
        // A cadeia é contada uma vez só, a partir do seu PRIMEIRO dia no bloco. O histórico é todo
        // anterior ao bloco, então o primeiro dia no bloco é o que não tem dia do BLOCO 7 dias antes.
        if (!multiDia || this.noBloco(i, d0 - 7)) continue
      }
      let k = 1
      let d = d0
      while (this.tem(i, d - 7)) { k++; d -= 7 }
      let f = d0
      while (this.tem(i, f + 7)) { k++; f += 7 }
      if (f < this.ini || d > this.fim) continue
      if (k > seq) seq = k
      if (k === 3) s3++
      // 🔴 R1 (SOL-20261230-51, 31/12/2026): CADA sequência de 4+ é um aviso e paga as semanas além de 4 —
      // não só a pior da pessoa. Com a pior só, quem já tinha uma de 4 herdada de dezembro virou o
      // depósito das repetições: 5 sequências novas de 4 domingos em 2027, invisíveis no custo.
      if (k >= LIMIAR_SEQUENCIA_NO_DIA) { aviso++; s4++; excesso += k - LIMIAR_SEQUENCIA_NO_DIA }
    }
    if (this.livreDeDias[i] && dias.length >= 4) {
      const freq = this.freq
      freq.fill(0)
      let maior = 0
      for (const d of dias) { const n = ++freq[diaDaSemanaNum(d)]; if (n > maior) maior = n }
      if (maior / dias.length > 0.7) aviso++
    }
    const custo = PESOS.q3 * (aviso + excesso) + PESOS.sequencia3 * s3 + PESOS.intervalo7 * g7
    this.pSeq[i] = seq
    this.pAviso[i] = aviso
    this.pS3[i] = s3
    this.pS4[i] = s4
    this.pG7[i] = g7
    this.pCusto[i] = custo
    this.custoPessoas += custo
  }

  private readonly freq = new Int32Array(7)
  private readonly guardado = new Float64Array(12)
  /** Guarda a conta da pessoa `i` na posição `slot` (0 ou 1), para desfazer um movimento sem recalcular. */
  guardar(i: number, slot: number) {
    const g = this.guardado
    const o = slot * 6
    g[o] = this.pSeq[i]; g[o + 1] = this.pAviso[i]; g[o + 2] = this.pS3[i]; g[o + 3] = this.pG7[i]; g[o + 4] = this.pCusto[i]; g[o + 5] = this.pS4[i]
  }
  restaurar(i: number, slot: number) {
    if (!this.avaliada[i]) return
    const g = this.guardado
    const o = slot * 6
    this.custoPessoas += g[o + 4] - this.pCusto[i]
    this.pSeq[i] = g[o]; this.pAviso[i] = g[o + 1]; this.pS3[i] = g[o + 2]; this.pG7[i] = g[o + 3]; this.pCusto[i] = g[o + 4]; this.pS4[i] = g[o + 5]
  }

  /** Põe a pessoa `nova` no lugar de quem ocupa a posição `pos` do turno `k`. Devolve quem saiu. */
  substituir(k: number, pos: number, nova: number): number {
    const o = this.occ[k]
    const velha = o[pos]
    const dia = this.diaT[k]
    const m = this.mesT[k]
    if (this.ativoT[k]) this.ajustarTurno(o, -1)
    o[pos] = nova
    this.turnos[k].pessoas[pos] = this.ids[nova]
    if (!this.ativoT[k]) return velha
    this.ajustarTurno(o, 1)
    this.cnt[velha * this.span + dia - this.base]--
    this.cnt[nova * this.span + dia - this.base]++
    const lv = this.lista[velha]
    lv.splice(lv.indexOf(dia), 1)
    this.lista[nova].push(dia)
    this.porMes[velha * this.M + m]--
    this.porMes[nova * this.M + m]++
    const cv = this.carga[velha]
    const cn = this.carga[nova]
    if (this.ehSemTeto[velha]) this.somaQuadCarga += (cv - 1) * (cv - 1) - cv * cv
    if (this.ehSemTeto[nova]) this.somaQuadCarga += (cn + 1) * (cn + 1) - cn * cn
    this.carga[velha] = cv - 1
    this.carga[nova] = cn + 1
    if (this.ehSemTeto[velha] || this.ehSemTeto[nova]) this.recalcularMes(m)
    return velha
  }

  /** A soma dos quadrados da carga anual de quem não tem teto: menor = mais equilibrado (soma fixa). */
  quadCarga() { return this.somaQuadCarga }
  custo() { return this.custoMeses + this.custoPessoas + this.custoPares + this.custoForm }

  qualidade(): Qualidade {
    const cargas = this.semTeto.map((i) => this.carga[i])
    const soma = cargas.reduce((s, n) => s + n, 0)
    const quad = cargas.reduce((s, n) => s + n * n, 0)
    let maiorSeq = 0
    let avisosQ3 = 0
    let s3 = 0
    let s4 = 0
    let g7 = 0
    for (let i = 0; i < this.P; i++) {
      if (!this.avaliada[i]) continue
      if (this.pSeq[i] > maiorSeq) maiorSeq = this.pSeq[i]
      avisosQ3 += this.pAviso[i]
      s3 += this.pS3[i]
      s4 += this.pS4[i]
      g7 += this.pG7[i]
    }
    let maiorPar = 0
    for (let k = this.histPares.length - 1; k > 0; k--) if (this.histPares[k] > 0) { maiorPar = k; break }
    let maiorForm = 0
    for (let k = this.histForm.length - 1; k > 0; k--) if (this.histForm[k] > 0) { maiorForm = k; break }
    const jain = quad === 0 ? 1 : (soma * soma) / (cargas.length * quad)
    const n = cargas.length
    const base = n ? Math.floor(soma / n) : 0
    const acima = n ? soma - base * n : 0
    const quadIdeal = acima * (base + 1) ** 2 + (n - acima) * base ** 2
    const jainIdeal = quadIdeal === 0 ? 1 : (soma * soma) / (n * quadIdeal)
    return {
      amplitude: cargas.length ? Math.max(...cargas) - Math.min(...cargas) : 0,
      jain,
      equilibrio: jain / jainIdeal,
      mesesDesequilibrados: this.mesesDesequilibrados,
      avisosQ3,
      maiorSequencia: maiorSeq,
      sequencias3: s3,
      sequencias4mais: s4,
      avisosQ4: this.formRepetidas,
      maiorRepeticaoPar: maiorPar,
      maiorRepeticaoFormacao: maiorForm,
      intervalos7: g7,
      custo: this.custo(),
    }
  }
}

/** Mede a qualidade de uma escala com a mesma régua que a busca local persegue. */
export function medirQualidade(turnos: Turno[], ctx: ContextoQualidade): Qualidade {
  return new Estado(turnos.map((t) => ({ ...t, pessoas: [...t.pessoas] })), ctx).qualidade()
}

export interface ResultadoOtimizacao {
  turnos: Turno[]
  antes: Qualidade
  depois: Qualidade
  /** Movimentos aceitos (trocas + substituições), nas duas fases. */
  movimentos: number
  avaliacoes: number
  passadas: number
}

/**
 * Aceitação por limiar + descida final. Recebe turnos válidos e devolve turnos válidos, iguais ou
 * melhores pela régua de `compararQualidade` — nunca piores (no pior caso, devolve a entrada).
 */
export function otimizarTurnos(turnosEntrada: Turno[], ctx: ContextoOtimizacao): ResultadoOtimizacao {
  const turnos = turnosEntrada.map((t) => ({ ...t, pessoas: [...t.pessoas] }))
  let est = new Estado(turnos, ctx)
  const antes = est.qualidade()
  const maxPassadas = ctx.maxPassadas ?? PASSADAS_PADRAO
  const janela = ctx.janelaDias ?? JANELA_TROCA_DIAS
  const vagas = turnos.reduce((s, t) => s + (t.santaCeia ? 0 : t.pessoas.length), 0)
  const maxAvaliacoes = ctx.maxAvaliacoes ?? Math.max(20_000, vagas * 400)
  const iteracoes = ctx.iteracoes ?? iteracoesPadrao(vagas)
  const limiar0 = ctx.limiarInicial ?? LIMIAR_INICIAL
  const piso = Math.max(1, ctx.piso)
  const P = est.P
  const T = turnos.length

  // O que `podeAssumir` diz sem contar "já está no dia" e o teto mensal: depende só da pessoa e do
  // turno, então se calcula uma vez. O resto (mesmo dia, teto) é conferido a cada movimento abaixo —
  // a conjunção é exatamente `podeAssumir(p, t, jaNoDia, contagemNoMes)`.
  const estatico = new Uint8Array(P * T)
  for (let i = 0; i < P; i++) {
    const p = est.pessoaIx[i]
    if (!p || !est.noElenco[i]) continue
    for (let k = 0; k < T; k++) if (podeAssumir(p, turnos[k], false, 0).pode) estatico[i * T + k] = 1
  }
  // Turnos de fora do bloco no mesmo mês, para o teto (o que já está publicado antes e depois).
  const fora = new Int32Array(P * est.M)
  for (let i = 0; i < P; i++) {
    const id = est.ids[i]
    for (let m = 0; m < est.M; m++) {
      const mes = est.meses[m]
      fora[i * est.M + m] = (ctx.escalasPorMesAnterior?.[id]?.[mes] ?? 0) + (ctx.escalasPorMesPosterior?.[id]?.[mes] ?? 0)
    }
  }
  const anterior = new Float64Array(P).fill(-Infinity)
  const posterior = new Float64Array(P).fill(Infinity)
  for (const [id, d] of Object.entries(ctx.ultimaEscalaAnterior ?? {})) { const i = est.ix.get(id); if (i !== undefined) anterior[i] = diaNum(d) }
  for (const [id, d] of Object.entries(ctx.proximaEscalaPosterior ?? {})) { const i = est.ix.get(id); if (i !== undefined) posterior[i] = diaNum(d) }

  /**
   * `i` pode entrar no turno `k` saindo do turno `foraK` (ou de nenhum, −1)? Pode assumir (estático +
   * mesmo dia + teto do mês) e o espaçamento continua ≥ piso, com as fronteiras de trás e da frente.
   */
  const podeEntrar = (i: number, k: number, foraK: number) => {
    if (!estatico[i * T + k]) return false
    const dia = est.diaT[k]
    const sai = foraK >= 0 ? est.diaT[foraK] : null
    // Mesmo dia (D2): o dia está no calendário dele, e não por causa do turno que ele está deixando.
    if (est.noBloco(i, dia) && sai !== dia) return false
    if (est.teto[i] >= 0) {
      const m = est.mesT[k]
      let n = fora[i * est.M + m] + est.porMes[i * est.M + m]
      if (foraK >= 0 && est.mesT[foraK] === m) n--
      if (n >= est.teto[i]) return false
    }
    let antesMais = anterior[i]
    let depoisMenos = posterior[i]
    for (const d of est.lista[i]) {
      if (d === sai) continue
      if (d === dia) return false
      if (d < dia && d > antesMais) antesMais = d
      if (d > dia && d < depoisMenos) depoisMenos = d
    }
    return dia - antesMais >= piso && depoisMenos - dia >= piso
  }

  let movimentos = 0
  let avaliacoes = 0
  let passadas = 0

  const idx: number[] = []
  for (let k = 0; k < T; k++) if (est.ativoT[k] && est.occ[k].length > 0) idx.push(k)
  idx.sort((a, b) => est.diaT[a] - est.diaT[b] || a - b)
  const diaIdx = idx.map((k) => est.diaT[k])
  /** O primeiro índice de `idx` com dia ≥ `dia` (busca binária; `idx` está em ordem de data). */
  const primeiroIndice = (dia: number) => {
    let a = 0
    let b = idx.length
    while (a < b) { const m = (a + b) >> 1; if (diaIdx[m] < dia) a = m + 1; else b = m }
    return a
  }
  const semTeto = est.semTeto
  const melhorQue = (q1: number, c1: number, q2: number, c2: number) => q1 < q2 || (q1 === q2 && c1 < c2)

  // ---------------------------------------------------------------------------------------------
  // Fase 1 — aceitação por limiar. Sorteia um movimento válido, aplica, e aceita se a carga anual
  // não piorou e o custo não subiu mais que o limiar do momento (que cai linearmente até zero).
  // ---------------------------------------------------------------------------------------------
  if (iteracoes > 0 && idx.length > 1) {
    const sortear = sorteioSemeado(ctx.semente ?? 1)
    const inteiro = (n: number) => Math.floor(sortear() * n)
    let custoAtual = est.custo()
    let quadAtual = est.quadCarga()
    let melhorCusto = custoAtual
    let melhorQuad = quadAtual
    let melhor: string[][] | null = null
    let recordesSemGuardar = 0
    for (let it = 0; it < iteracoes; it++) {
      const limiar = (limiar0 * (iteracoes - it)) / iteracoes
      const x = inteiro(idx.length)
      const kA = idx[x]
      const oA = est.occ[kA]
      const a = inteiro(oA.length)
      const pa = oA[a]
      let desfazer: () => void
      let p1: number
      let p2: number
      if (semTeto.length > 1 && inteiro(10) === 0) {
        // Substituição: só de quem tem mais para quem tem menos (a carga anual nunca piora).
        if (!est.ehSemTeto[pa]) continue
        const entra = semTeto[inteiro(semTeto.length)]
        if (entra === pa || oA.includes(entra) || est.carga[pa] <= est.carga[entra]) continue
        if (!podeEntrar(entra, kA, -1)) continue
        est.guardar(pa, 0)
        est.guardar(entra, 1)
        est.substituir(kA, a, entra)
        desfazer = () => { est.substituir(kA, a, pa) }
        p1 = pa
        p2 = entra
      } else {
        // Troca dirigida: sorteia o outro turno só entre as datas em que `pa` cabe (o espaço entre o
        // turno dele de antes e o de depois, menos o piso). O sorteio cego acertava 4% das vezes.
        const diaA = est.diaT[kA]
        let antesMais = anterior[pa]
        let depoisMenos = posterior[pa]
        for (const d of est.lista[pa]) {
          if (d === diaA) continue
          if (d < diaA && d > antesMais) antesMais = d
          if (d > diaA && d < depoisMenos) depoisMenos = d
        }
        const yLo = primeiroIndice(Math.max(antesMais + piso, diaA - janela))
        const yHi = primeiroIndice(Math.min(depoisMenos - piso, diaA + janela) + 1) - 1
        if (yHi < yLo) continue
        const y = yLo + inteiro(yHi - yLo + 1)
        if (y === x) continue
        const kB = idx[y]
        const oB = est.occ[kB]
        const b = inteiro(oB.length)
        const pb = oB[b]
        if (pa === pb || oA.includes(pb) || oB.includes(pa)) continue
        if (!podeEntrar(pa, kB, kA) || !podeEntrar(pb, kA, kB)) continue
        est.guardar(pa, 0)
        est.guardar(pb, 1)
        est.substituir(kA, a, pb)
        est.substituir(kB, b, pa)
        desfazer = () => { est.substituir(kB, b, pb); est.substituir(kA, a, pa) }
        p1 = pa
        p2 = pb
      }
      est.recalcularPessoa(p1)
      est.recalcularPessoa(p2)
      avaliacoes++
      const quad = est.quadCarga()
      const custo = est.custo()
      if (quad < quadAtual || (quad === quadAtual && custo - custoAtual <= limiar)) {
        custoAtual = custo
        quadAtual = quad
        movimentos++
        if (melhorQue(quad, custo, melhorQuad, melhorCusto)) {
          melhorQuad = quad
          melhorCusto = custo
          recordesSemGuardar++
          // Copiar a escala inteira a cada recorde custaria caro no começo, quando quase todo passo é
          // recorde; guarda-se o recorde só quando o limiar já está baixo, ou a cada 64 recordes.
          if (limiar < limiar0 / 4 || recordesSemGuardar >= 64) { melhor = turnos.map((t) => [...t.pessoas]); recordesSemGuardar = 0 }
        }
      } else {
        desfazer()
        est.restaurar(p1, 0)
        est.restaurar(p2, 1)
      }
    }
    // Volta ao melhor estado guardado, se o atual for pior que ele.
    if (melhor && melhorQue(melhorQuad, melhorCusto, quadAtual, custoAtual)) {
      const copia = turnos.map((t, i) => ({ ...t, pessoas: [...melhor![i]] }))
      const guardado = new Estado(copia, ctx)
      if (melhorQue(guardado.quadCarga(), guardado.custo(), quadAtual, custoAtual)) {
        for (let i = 0; i < T; i++) turnos[i].pessoas = [...melhor[i]]
        est = new Estado(turnos, ctx)
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Fase 2 — descida por primeira melhora (a da versão 1), com a régua nova: termina o polimento.
  // ---------------------------------------------------------------------------------------------
  let quadAtual = est.quadCarga()
  let custoAtual = est.custo()
  const tentar = (aplicar: () => void, desfazer: () => void, p1: number, p2: number) => {
    avaliacoes++
    est.guardar(p1, 0)
    est.guardar(p2, 1)
    aplicar()
    est.recalcularPessoa(p1)
    est.recalcularPessoa(p2)
    const q = est.quadCarga()
    const c = est.custo()
    if (melhorQue(q, c, quadAtual, custoAtual)) { quadAtual = q; custoAtual = c; movimentos++; return true }
    desfazer()
    est.restaurar(p1, 0)
    est.restaurar(p2, 1)
    return false
  }
  const limiteDescida = avaliacoes + maxAvaliacoes
  for (; passadas < maxPassadas && avaliacoes < limiteDescida; ) {
    passadas++
    let melhorou = false

    // 1) TROCAS entre turnos — a carga de todos fica igual.
    for (let x = 0; x < idx.length && avaliacoes < limiteDescida; x++) {
      const kA = idx[x]
      for (let y = x + 1; y < idx.length && avaliacoes < limiteDescida; y++) {
        const kB = idx[y]
        if (est.diaT[kB] - est.diaT[kA] > janela) break
        const oA = est.occ[kA]
        const oB = est.occ[kB]
        for (let a = 0; a < oA.length; a++) {
          for (let b = 0; b < oB.length; b++) {
            const pa = oA[a]
            const pb = oB[b]
            if (pa === pb || oA.includes(pb) || oB.includes(pa)) continue
            if (!podeEntrar(pa, kB, kA) || !podeEntrar(pb, kA, kB)) continue
            const ok = tentar(
              () => { est.substituir(kA, a, pb); est.substituir(kB, b, pa) },
              () => { est.substituir(kB, b, pb); est.substituir(kA, a, pa) },
              pa, pb,
            )
            if (ok) melhorou = true
          }
        }
      }
    }

    // 2) SUBSTITUIÇÕES entre pessoas sem teto — só de quem tem mais para quem tem menos.
    for (const kX of idx) {
      if (avaliacoes >= limiteDescida) break
      const oX = est.occ[kX]
      for (let a = 0; a < oX.length; a++) {
        const sai = oX[a]
        if (!est.ehSemTeto[sai]) continue
        for (const entra of semTeto) {
          if (entra === sai || oX.includes(entra)) continue
          if (est.carga[sai] <= est.carga[entra]) continue
          if (!podeEntrar(entra, kX, -1)) continue
          const ok = tentar(
            () => { est.substituir(kX, a, entra) },
            () => { est.substituir(kX, a, sai) },
            sai, entra,
          )
          if (ok) { melhorou = true; break }
        }
      }
    }

    if (!melhorou) break
  }

  const depois = est.qualidade()
  // A rede: nunca devolver algo pior que a entrada pela régua oficial.
  if (compararQualidade(depois, antes) > 0) {
    return { turnos: turnosEntrada.map((t) => ({ ...t, pessoas: [...t.pessoas] })), antes, depois: antes, movimentos: 0, avaliacoes, passadas }
  }
  return { turnos, antes, depois, movimentos, avaliacoes, passadas }
}

/**
 * O menor espaçamento que a escala ENTREGA, contando as fronteiras de trás e da frente — o número
 * que a regra D10 confere. A busca local pode alargá-lo (nunca estreitá-lo); quem declara o piso do
 * bloco otimizado usa este valor.
 */
export function pisoComFronteiras(
  turnos: Turno[],
  ultimaEscalaAnterior: Record<string, DataISO> = {},
  proximaEscalaPosterior: Record<string, DataISO> = {},
): number | null {
  const por = new Map<string, number[]>()
  for (const t of turnos) for (const id of t.pessoas) (por.get(id) ?? por.set(id, []).get(id)!).push(diaNum(t.data))
  let menor = Infinity
  for (const [id, ds] of por) {
    const u = ultimaEscalaAnterior[id]
    const p = proximaEscalaPosterior[id]
    const todos = [...(u ? [diaNum(u)] : []), ...ds, ...(p ? [diaNum(p)] : [])].sort((a, b) => a - b)
    for (let i = 1; i < todos.length; i++) menor = Math.min(menor, todos[i] - todos[i - 1])
  }
  return Number.isFinite(menor) ? menor : null
}
