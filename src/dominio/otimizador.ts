/**
 * O OTIMIZADOR — busca local depois da construção (SOL-20261230-50 · DEC-20261230-21, 30/12/2026).
 *
 * 🔴 POR QUE ELE EXISTE. Simulação de 01/01 a 31/03/2027 com o motor de 30/12: todas as regras duras
 * aprovadas, piso 7, carga entre 9 e 10 — e mesmo assim a versão escolhida tinha 7 avisos de Q3 (dia
 * da semana) e 2 de Q4 (companhia), com Carlos Henrique + Leandro juntos 5 vezes. Havia alternativas
 * com o mesmo piso e a mesma carga e só 3 avisos de Q3 e 1 de Q4: a tela escolhia entre oito versões
 * olhando só piso e carga, e a companhia nunca tinha peso nenhum.
 *
 * O QUE ELE FAZ. Parte de uma escala já válida (a que o gerador guloso/GRASP construiu) e tenta duas
 * vizinhanças, sempre preservando as regras duras D1–D12 por construção:
 *
 *   • TROCA entre dois turnos (2-opt): A sai do turno X e entra no Y, B faz o caminho inverso. A carga
 *     de todos fica igual; só muda quem acompanha quem e em que dia da semana.
 *   • SUBSTITUIÇÃO entre duas pessoas sem teto: A cede a vaga a B quando A tem mais turnos que B. É a
 *     única vizinhança que mexe na carga, e só para estreitar a diferença.
 *
 * Cada movimento só é tentado se a pessoa que entra PODE assumir aquele turno (`podeAssumir`: dia,
 * turno, ausência, teto mensal contando o que já está publicado fora do bloco, mesmo dia) e se o seu
 * espaçamento continua ≥ piso, contando as fronteiras de trás e da frente. Quantidade por turno não
 * muda, elenco não muda, Santa Ceia continua vazia: as regras duras não têm por onde quebrar.
 *
 * O CRITÉRIO é lexicográfico, na ordem pedida pelo Flavio (DEC-20261230-21):
 *   1. menor diferença de carga entre quem não tem teto, e maior índice de Jain;
 *   2. menos avisos de Q3 e menor maior-sequência no mesmo dia da semana;
 *   3. menos avisos de Q4 e menor repetição máxima de dupla (par em qualquer turno) e de formação;
 *   4. desempate suave: soma das repetições de pares e das sequências — é o que guia a descida quando
 *      os números inteiros acima ainda não mudaram.
 * O piso não entra aqui porque nenhum movimento pode baixá-lo: ele é restrição, não objetivo.
 *
 * ⚖️ DETERMINÍSTICO. Ordem fixa de varredura e teto de avaliações em CONTAGEM, nunca em relógio: a mesma
 * escala de entrada dá a mesma escala de saída, byte a byte, em qualquer máquina. Por isso o bloco
 * pode ser refeito a partir do que ele registra (`npm run refazer`).
 */
import { diferencaEmDias, type DataISO } from './datas'
import { LIMIAR_SEQUENCIA_NO_DIA, podeAssumir } from './regras'
import type { Pessoa, Turno } from './tipos'

/** Versão do algoritmo de busca local. Muda quando o resultado mudaria para a mesma entrada. */
export const VERSAO_OTIMIZADOR = 1
/** Teto de passadas completas pela vizinhança. Medido: 3 meses param sozinhos em 2–4 passadas. */
export const PASSADAS_PADRAO = 8
/** Só se trocam turnos a até esta distância: troca longe quase nunca melhora e custa caro em 12 meses. */
export const JANELA_TROCA_DIAS = 35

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
  /** Teto de movimentos avaliados. Ausente = proporcional ao tamanho da escala. */
  maxAvaliacoes?: number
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
  /** Quantos avisos a regra Q3 daria (sequência ≥ 4 semanas no mesmo dia + concentração > 70%). */
  avisosQ3: number
  maiorSequencia: number
  /** Quantas formações (o conjunto exato de quem divide o turno) aparecem 3 vezes ou mais. */
  avisosQ4: number
  /** Maior número de vezes que um mesmo PAR dividiu turno (dupla exata ou dentro de trio). */
  maiorRepeticaoPar: number
  /** Maior número de vezes que uma mesma FORMAÇÃO exata se repetiu. */
  maiorRepeticaoFormacao: number
  suave: number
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
const chavePar = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
const chaveFormacao = (ids: string[]) => [...ids].sort().join('|')

/** −1 se `a` é melhor, 1 se `b` é melhor, 0 se empatam. A ordem é a da DEC-20261230-21. */
export function compararQualidade(a: Qualidade, b: Qualidade): number {
  /*
    Q3 conta os avisos E o tamanho do pior: cada semana além do limiar pesa como um aviso a mais.
    Contar só avisos trocava 3 sequências de 4 semanas por 2 avisos com uma de 8 (Luiz Felipe, 7
    domingos publicados em dezembro + 03/01) — medido em 30/12/2026.
  */
  const q3 = (q: Qualidade) => q.avisosQ3 + Math.max(0, q.maiorSequencia - LIMIAR_SEQUENCIA_NO_DIA)
  const chaves: [number, number][] = [
    [a.amplitude, b.amplitude],
    [-Math.round(a.equilibrio * 1e9), -Math.round(b.equilibrio * 1e9)],
    [q3(a), q3(b)],
    [a.avisosQ3, b.avisosQ3],
    [a.maiorSequencia, b.maiorSequencia],
    [a.avisosQ4, b.avisosQ4],
    [a.maiorRepeticaoPar, b.maiorRepeticaoPar],
    [a.maiorRepeticaoFormacao, b.maiorRepeticaoFormacao],
    [a.suave, b.suave],
  ]
  for (const [x, y] of chaves) if (x !== y) return x < y ? -1 : 1
  return 0
}

/**
 * O estado incremental: cada movimento atualiza só o que tocou, para que avaliar uma troca custe
 * microssegundos e não uma validação inteira. `medirQualidade` usa o mesmo estado, então o número que
 * a busca persegue é o mesmo que a tela mostra.
 */
class Estado {
  readonly turnos: Turno[]
  private readonly ini: number
  private readonly fim: number
  private readonly pessoa = new Map<string, Pessoa>()
  private readonly avaliadasQ3: string[]
  private readonly semTeto: string[]
  private readonly historico = new Map<string, Set<number>>()
  readonly dias = new Map<string, Map<number, number>>()
  /** `id|AAAA-MM` → turnos no bloco naquele mês (para o teto mensal sem varrer a escala). */
  readonly porMes = new Map<string, number>()
  private readonly carga = new Map<string, number>()
  private readonly pares = new Map<string, number>()
  private readonly histPares: number[] = [0]
  private readonly formacoes = new Map<string, number>()
  private readonly histForm: number[] = [0]
  private formRepetidas = 0
  private readonly q3 = new Map<string, { seq: number; aviso: number }>()
  private q3Total = 0
  private seqQuad = 0

  constructor(turnos: Turno[], ctx: ContextoQualidade) {
    this.turnos = turnos
    this.ini = diaNum(ctx.inicio)
    this.fim = diaNum(ctx.fim)
    const noElenco = new Set(ctx.elenco)
    const ativas = ctx.pessoas.filter((p) => p.ativo && noElenco.has(p.id))
    for (const p of ctx.pessoas) this.pessoa.set(p.id, p)
    this.avaliadasQ3 = ativas.map((p) => p.id)
    this.semTeto = ativas.filter((p) => p.restricoes.tetoMensal == null).map((p) => p.id)
    for (const p of ativas) {
      const h = new Set<number>()
      for (const d of ctx.historicoAnterior?.[p.id] ?? []) if (d < ctx.inicio) h.add(diaNum(d))
      const u = ctx.ultimaEscalaAnterior?.[p.id]
      if (u) h.add(diaNum(u))
      this.historico.set(p.id, h)
    }
    for (const t of turnos) {
      if (t.santaCeia) continue
      for (const id of t.pessoas) {
        this.ajustarDia(id, diaNum(t.data), 1)
        this.carga.set(id, (this.carga.get(id) ?? 0) + 1)
        this.ajustarMes(id, t.data, 1)
      }
      this.ajustarTurno(t.pessoas, 1)
    }
    for (const id of this.avaliadasQ3) this.recalcularQ3(id)
  }

  private ajustarDia(id: string, dia: number, delta: number) {
    let m = this.dias.get(id)
    if (!m) this.dias.set(id, (m = new Map()))
    const n = (m.get(dia) ?? 0) + delta
    if (n <= 0) m.delete(dia)
    else m.set(dia, n)
  }

  private ajustarMes(id: string, data: DataISO, delta: number) {
    const k = `${id}|${data.slice(0, 7)}`
    this.porMes.set(k, (this.porMes.get(k) ?? 0) + delta)
  }

  private static mexer(mapa: Map<string, number>, hist: number[], chave: string, delta: number) {
    const antes = mapa.get(chave) ?? 0
    const depois = antes + delta
    if (antes > 0) hist[antes]--
    if (depois > 0) {
      mapa.set(chave, depois)
      hist[depois] = (hist[depois] ?? 0) + 1
    } else mapa.delete(chave)
    return { antes, depois }
  }

  private ajustarTurno(ids: string[], delta: number) {
    if (ids.length < 2) return
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) Estado.mexer(this.pares, this.histPares, chavePar(ids[i], ids[j]), delta)
    const { antes, depois } = Estado.mexer(this.formacoes, this.histForm, chaveFormacao(ids), delta)
    this.formRepetidas += (depois >= 3 ? 1 : 0) - (antes >= 3 ? 1 : 0)
  }

  /** A mesma conta da regra Q3 (`regras.ts`), com datas como inteiros para caber no laço da busca. */
  recalcularQ3(id: string) {
    const antes = this.q3.get(id)
    if (antes) { this.q3Total -= antes.aviso; this.seqQuad -= antes.seq * antes.seq }
    const p = this.pessoa.get(id)
    if (!p) return
    const r = p.restricoes
    const doBloco = [...(this.dias.get(id)?.keys() ?? [])]
    let seq = 0
    let aviso = 0
    if (!(r.diasPermitidos && r.diasPermitidos.length <= 1)) {
      const todos = new Set<number>(this.historico.get(id) ?? [])
      for (const d of doBloco) todos.add(d)
      for (const d of todos) {
        if (todos.has(d - 7)) continue
        let n = 1
        let f = d
        while (todos.has(f + 7)) { n++; f += 7 }
        if (f < this.ini || d > this.fim) continue
        if (n > seq) seq = n
      }
      if (seq >= LIMIAR_SEQUENCIA_NO_DIA) aviso++
    }
    if (!r.diasPermitidos && doBloco.length >= 4) {
      const freq = [0, 0, 0, 0, 0, 0, 0]
      for (const d of doBloco) freq[diaDaSemanaNum(d)]++
      if (Math.max(...freq) / doBloco.length > 0.7) aviso++
    }
    this.q3.set(id, { seq, aviso })
    this.q3Total += aviso
    this.seqQuad += seq * seq
  }

  /** Põe `nova` no lugar de quem ocupa `turnos[i].pessoas[pos]`. Devolve quem saiu. */
  substituir(i: number, pos: number, nova: string): string {
    const t = this.turnos[i]
    const velha = t.pessoas[pos]
    const dia = diaNum(t.data)
    this.ajustarTurno(t.pessoas, -1)
    t.pessoas[pos] = nova
    this.ajustarTurno(t.pessoas, 1)
    this.ajustarDia(velha, dia, -1)
    this.ajustarDia(nova, dia, 1)
    this.ajustarMes(velha, t.data, -1)
    this.ajustarMes(nova, t.data, 1)
    this.carga.set(velha, (this.carga.get(velha) ?? 0) - 1)
    this.carga.set(nova, (this.carga.get(nova) ?? 0) + 1)
    return velha
  }

  cargaDe(id: string) { return this.carga.get(id) ?? 0 }
  temTeto(id: string) { return this.pessoa.get(id)?.restricoes.tetoMensal != null }
  pessoasSemTeto() { return this.semTeto }
  pessoaDe(id: string) { return this.pessoa.get(id) }

  qualidade(): Qualidade {
    const cargas = this.semTeto.map((id) => this.carga.get(id) ?? 0)
    const soma = cargas.reduce((s, n) => s + n, 0)
    const quad = cargas.reduce((s, n) => s + n * n, 0)
    let maiorSeq = 0
    for (const v of this.q3.values()) if (v.seq > maiorSeq) maiorSeq = v.seq
    let maiorPar = 0
    for (let k = this.histPares.length - 1; k > 0; k--) if (this.histPares[k] > 0) { maiorPar = k; break }
    let maiorForm = 0
    for (let k = this.histForm.length - 1; k > 0; k--) if (this.histForm[k] > 0) { maiorForm = k; break }
    let paresRepetidos = 0
    for (let k = 2; k < this.histPares.length; k++) paresRepetidos += (this.histPares[k] ?? 0) * ((k * (k - 1)) / 2)
    let formRepetidas = 0
    for (let k = 2; k < this.histForm.length; k++) formRepetidas += (this.histForm[k] ?? 0) * ((k * (k - 1)) / 2)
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
      avisosQ3: this.q3Total,
      maiorSequencia: maiorSeq,
      avisosQ4: this.formRepetidas,
      maiorRepeticaoPar: maiorPar,
      maiorRepeticaoFormacao: maiorForm,
      suave: paresRepetidos * 4 + formRepetidas * 8 + this.seqQuad,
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
  /** Movimentos aceitos (trocas + substituições). */
  movimentos: number
  avaliacoes: number
  passadas: number
}

/**
 * Busca local por primeira melhora. Recebe turnos válidos e devolve turnos válidos, iguais ou melhores
 * pela régua de `compararQualidade` — nunca piores.
 */
export function otimizarTurnos(turnosEntrada: Turno[], ctx: ContextoOtimizacao): ResultadoOtimizacao {
  const turnos = turnosEntrada.map((t) => ({ ...t, pessoas: [...t.pessoas] }))
  const est = new Estado(turnos, ctx)
  const antes = est.qualidade()
  const maxPassadas = ctx.maxPassadas ?? PASSADAS_PADRAO
  const janela = ctx.janelaDias ?? JANELA_TROCA_DIAS
  const vagas = turnos.reduce((s, t) => s + (t.santaCeia ? 0 : t.pessoas.length), 0)
  const maxAvaliacoes = ctx.maxAvaliacoes ?? Math.max(20_000, vagas * 400)
  const piso = Math.max(1, ctx.piso)
  const noElenco = new Set(ctx.elenco)

  const idx = turnos.map((t, i) => ({ t, i, dia: diaNum(t.data) })).filter((x) => !x.t.santaCeia && x.t.pessoas.length > 0)
  const anterior = new Map(Object.entries(ctx.ultimaEscalaAnterior ?? {}).map(([id, d]) => [id, diaNum(d)]))
  const posterior = new Map(Object.entries(ctx.proximaEscalaPosterior ?? {}).map(([id, d]) => [id, diaNum(d)]))

  /**
   * Quantas vezes `id` está no mês de `data`, dentro e fora do bloco, sem contar o turno `foraIdx`.
   * Só importa a quem tem teto (`podeAssumir` não olha a contagem dos outros): para eles, conta-se.
   */
  const noMes = (id: string, data: DataISO, foraIdx: number) => {
    if (!est.temTeto(id)) return 0
    const mes = data.slice(0, 7)
    let n = (ctx.escalasPorMesAnterior?.[id]?.[mes] ?? 0) + (ctx.escalasPorMesPosterior?.[id]?.[mes] ?? 0)
    n += est.porMes.get(`${id}|${mes}`) ?? 0
    const f = foraIdx >= 0 ? turnos[foraIdx] : null
    if (f && f.data.slice(0, 7) === mes && f.pessoas.includes(id)) n--
    return n
  }
  // Ninguém está duas vezes no mesmo dia (D2), então "já está no dia" é "o dia está no calendário dele,
  // e não por causa do turno que ele está deixando".
  const jaNoDia = (id: string, data: DataISO, foraIdx: number) => {
    if (!est.dias.get(id)?.has(diaNum(data))) return false
    const f = foraIdx >= 0 ? turnos[foraIdx] : null
    return !(f && f.data === data && f.pessoas.includes(id))
  }

  /** `id` sai do dia `sai` (ou de nenhum, `null`) e entra no dia `entra`: o espaçamento aguenta? */
  const espacoOk = (id: string, sai: number | null, entra: number) => {
    let antesMais = anterior.get(id) ?? -Infinity
    let depoisMenos = posterior.get(id) ?? Infinity
    for (const d of est.dias.get(id)?.keys() ?? []) {
      if (d === sai) continue
      if (d === entra) return false
      if (d < entra && d > antesMais) antesMais = d
      if (d > entra && d < depoisMenos) depoisMenos = d
    }
    return entra - antesMais >= piso && depoisMenos - entra >= piso
  }

  const podeEntrar = (id: string, i: number, sai: number | null, foraIdx: number) => {
    const p = est.pessoaDe(id)
    if (!p || !noElenco.has(id)) return false
    const t = turnos[i]
    if (!podeAssumir(p, t, jaNoDia(id, t.data, foraIdx), noMes(id, t.data, foraIdx)).pode) return false
    return espacoOk(id, sai, diaNum(t.data))
  }

  let atual = antes
  let movimentos = 0
  let avaliacoes = 0
  let passadas = 0

  const tentar = (aplicar: () => void, desfazer: () => void, afetados: string[]) => {
    avaliacoes++
    aplicar()
    for (const id of afetados) est.recalcularQ3(id)
    const q = est.qualidade()
    if (compararQualidade(q, atual) < 0) { atual = q; movimentos++; return true }
    desfazer()
    for (const id of afetados) est.recalcularQ3(id)
    return false
  }

  for (; passadas < maxPassadas && avaliacoes < maxAvaliacoes; ) {
    passadas++
    let melhorou = false

    // 1) TROCAS entre turnos — a carga de todos fica igual.
    for (let x = 0; x < idx.length && avaliacoes < maxAvaliacoes; x++) {
      const A = idx[x]
      for (let y = x + 1; y < idx.length && avaliacoes < maxAvaliacoes; y++) {
        const B = idx[y]
        if (B.dia - A.dia > janela) break
        for (let a = 0; a < A.t.pessoas.length; a++) {
          for (let b = 0; b < B.t.pessoas.length; b++) {
            const pa = A.t.pessoas[a]
            const pb = B.t.pessoas[b]
            if (pa === pb || A.t.pessoas.includes(pb) || B.t.pessoas.includes(pa)) continue
            if (!podeEntrar(pa, B.i, A.dia, A.i) || !podeEntrar(pb, A.i, B.dia, B.i)) continue
            const ok = tentar(
              () => { est.substituir(A.i, a, pb); est.substituir(B.i, b, pa) },
              () => { est.substituir(B.i, b, pb); est.substituir(A.i, a, pa) },
              [pa, pb],
            )
            if (ok) melhorou = true
          }
        }
      }
    }

    // 2) SUBSTITUIÇÕES entre pessoas sem teto — só de quem tem mais para quem tem menos.
    const semTeto = est.pessoasSemTeto()
    for (const X of idx) {
      if (avaliacoes >= maxAvaliacoes) break
      for (let a = 0; a < X.t.pessoas.length; a++) {
        const sai = X.t.pessoas[a]
        if (est.temTeto(sai)) continue
        for (const entra of semTeto) {
          if (entra === sai || X.t.pessoas.includes(entra)) continue
          if (est.cargaDe(sai) <= est.cargaDe(entra)) continue
          if (!podeEntrar(entra, X.i, null, -1)) continue
          const ok = tentar(
            () => { est.substituir(X.i, a, entra) },
            () => { est.substituir(X.i, a, sai) },
            [sai, entra],
          )
          if (ok) { melhorou = true; break }
        }
      }
    }

    if (!melhorou) break
  }

  return { turnos, antes, depois: atual, movimentos, avaliacoes, passadas }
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
