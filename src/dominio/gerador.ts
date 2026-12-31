/**
 * O GERADOR — distribui as pessoas pelos turnos.
 *
 * 🔴 A DECISÃO QUE DEFINE ESTE ARQUIVO: o piso de distanciamento **não é cravado**.
 *
 * O Flavio foi explícito em 04/08/2026: *"não posso fixar um número mínimo de dias, porque senão eu
 * posso (…) não conseguir atender a escala. (…) Cada irmão deve estar o mais distante possível da
 * sua última escala. (…) E quando não tiver a possibilidade de gerar a escala, você vai me dizer que
 * não foi possível."*
 *
 * Então o piso é **descoberto**: calcula-se o maior espaçamento teoricamente possível, tenta-se com
 * ele, e desce-se de um em um até caber. O número final não foi escolhido por ninguém, e ele é
 * **informado**, junto com os que foram tentados e não deram.
 *
 * ⚠️ O QUE ESSE NÚMERO *NÃO* É — precisão exigida por auditoria independente em 04/08/2026.
 *
 * Cada piso é tentado **uma vez**, com escolha gulosa em ordem cronológica: no primeiro turno sem
 * gente suficiente, aquele piso é descartado inteiro. **Não há retrocesso.** Logo o piso alcançado é
 * *o maior que esta busca conseguiu*, não *o maior que existe* — o algoritmo não tem como distinguir
 * "impossível de verdade" de "esta sequência de escolhas travou".
 *
 * Na escala de 05/08 → 30/12 isso foi medido: o piso 7 falha em 03/10/2026 (sábado com Ensaio +
 * Noite, 6 vagas no mesmo dia) porque 9 das 16 pessoas estavam a 3–6 dias por escolhas feitas em
 * 20/09, 27/09 e 30/09. Inverter o desempate daquele dia **não** destravou — evidência de que 6 está
 * perto do limite real ali. Evidência, não prova.
 *
 * Dizer "o maior possível" seria afirmar mais do que o código sustenta. Se um dia a folga apertar,
 * cabe trocar a busca gulosa por uma com retrocesso — e aí, sim, o número passa a ser um máximo.
 *
 * Se não couber nem com piso 1, o gerador **declara que não foi possível** e diz onde travou. Nunca
 * entrega uma escala pela metade em silêncio.
 *
 * O que ele NÃO faz: escolher sozinho entre duas escalas válidas. Isso é do Flavio, na tela de
 * conferência.
 */
import { diaDaSemana, diferencaEmDias, formatarBR, hojeSaoPaulo, mesDe, somarDias, type DataISO } from './datas'
import { podeAssumir } from './regras'
import type { Bloco, Malha, Pessoa, Turno } from './tipos'
import { normalizarPisoMinimo, ROTULO_TURNO } from './tipos'
import {
  compararQualidade, iteracoesPadrao, JANELA_TROCA_DIAS, LIMIAR_INICIAL, medirQualidade, otimizarTurnos, PASSADAS_PADRAO, pisoComFronteiras,
  VERSAO_OTIMIZADOR, type Qualidade,
} from './otimizador'

export interface OpcoesGeracao {
  inicio: DataISO
  fim: DataISO
  grade: Turno[]
  pessoas: Pessoa[]
  /** IDs no elenco deste bloco. Quem não está aqui não é escalado. */
  elenco: string[]
  malha: Malha
  /** Última data de cada pessoa no bloco ANTERIOR — a fronteira do ESPAÇAMENTO. */
  ultimaEscalaAnterior?: Record<string, DataISO>
  /**
   * 🔴 O HISTÓRICO REAL ANTES DO INÍCIO — SOL-20261230-35 / DEC-20261230-17 (30/12/2026).
   *
   * Todas as datas publicadas de cada pessoa ANTES do início do bloco (o chamador recorta a janela;
   * ver `historicoPublicadoAntes`). É o que deixa o rodízio por dia da semana atravessar a virada de
   * bloco, de mês e de ano sem zerar: quem serviu nas três últimas quartas de dezembro entra em
   * janeiro já no fim da fila das quartas. Ausente = só a última data (`ultimaEscalaAnterior`).
   */
  historicoAnterior?: Record<string, DataISO[]>
  /**
   * Peso do rodízio por dia da semana. Ausente = `PESO_RODIZIO_PADRAO`; 0 desliga (o gerador antigo).
   * É PREFERÊNCIA, nunca trava: não tira ninguém da lista de elegíveis, só muda a ordem.
   */
  pesoRodizio?: number
  /**
   * ⚖️ Peso da VARIEDADE DE COMPANHIA (SOL-20261230-50 · DEC-20261230-21). Cada vez que o candidato já
   * dividiu turno com quem já entrou neste turno vale `peso` turnos a mais de carga; repetir a
   * formação exata vale o dobro. Preferência, nunca trava. Ausente = 0 em `gerar` (o gerador de antes,
   * para refazer blocos antigos byte a byte); `gerarVariasVersoes` liga `PESO_COMPANHIA_PADRAO`.
   */
  pesoCompanhia?: number
  /**
   * Quantas vezes cada PAR (`"a|b"`, ids em ordem) dividiu turno no histórico publicado antes do
   * início — ver `companhiaPublicadaAntes`. Entra com metade do peso das repetições do próprio bloco.
   */
  companhiaAnterior?: Record<string, number>
  /**
   * 🔴 A FRONTEIRA DA COTA — e ela não existia. Sétima auditoria externa, 05/08/2026.
   *
   * `ultimaEscalaAnterior` fechou a fronteira do **espaçamento** em 04/08. Ninguém perguntou pela
   * fronteira do **teto mensal**: o contador `porMes` nascia vazio a cada geração, então um bloco que
   * começa no meio do mês não enxergava as escalas daquele mês que já estavam publicadas.
   *
   * Medido no dado que está NO AR: **Williams tem teto de 3 e aparece 5 vezes em agosto de 2026** —
   * três no bloco congelado (01, 02 e 05/08) e duas no bloco novo (15 e 26/08). Cada bloco, isolado,
   * está dentro do teto; o mês que o irmão vive, não.
   *
   * `{ id → "AAAA-MM" → quantas vezes JÁ está escalado nesse mês }`, contado sobre o que já foi
   * publicado antes do início deste bloco.
   */
  escalasPorMesAnterior?: Record<string, Record<string, number>>
  /** Teto de piso a tentar. Ausente = calculado a partir da folga da escala. */
  pisoMaximo?: number
  /**
   * Piso abaixo do qual a busca NÃO desce. Ausente = 1. Se nem com ele couber, a geração falha e diz
   * onde travou — ver `Configuracao.pisoMinimo`.
   */
  pisoMinimo?: number
  /**
   * A PRÓXIMA escala já publicada de cada pessoa, depois do fim deste bloco — a fronteira da frente
   * (03/11/2026). Quando o período gerado termina antes do que está no ar, a escala nova não pode
   * encostar na que continua publicada abaixo do piso. Ver `proximaEscalaPublicada`.
   */
  proximaEscalaPosterior?: Record<string, DataISO>
  /** Escalas por mês já publicadas DEPOIS do fim — soma com `escalasPorMesAnterior` no teto mensal. */
  escalasPorMesPosterior?: Record<string, Record<string, number>>
  /**
   * Tamanho da lista restrita de candidatos (GRASP). Ausente ou 1 = guloso puro, como sempre foi.
   * Ver `docs/superpowers/specs/PESQUISA_2026-08-05-gerar-n-versoes.md`.
   */
  candidatos?: number
  /**
   * Semente do sorteio. **Sem ela não há sorteio nenhum** — a escala volta a ser a gulosa.
   * Com ela, mesma entrada + mesma semente = mesma escala, byte a byte.
   */
  semente?: number
}

export interface Sucesso {
  ok: true
  bloco: Bloco
  pisoAlcancado: number
  pisosTentados: number[]
  relato: string
}

export interface Falha {
  ok: false
  motivo: string
  /** Onde travou: o primeiro turno que não conseguiu ser preenchido nem com piso 1. */
  turnoQueTravou?: { data: DataISO; tipo: string; faltaram: number }
  candidatosBarrados: { pessoa: string; motivo: string }[]
  pisosTentados: number[]
}

export type Resultado = Sucesso | Falha

// ---------------------------------------------------------------------------

/**
 * Maior piso que vale a pena tentar.
 *
 * A conta é a folga da escala: se há V vagas para N pessoas em D dias, cada pessoa pega V/N escalas,
 * o que dá um intervalo médio de D·N/V dias. Não adianta tentar um piso acima da média — ele é
 * impossível por aritmética, e cada tentativa custa uma passada inteira.
 */
export function pisoTeorico(grade: Turno[], qtdPessoas: number, inicio: DataISO, fim: DataISO): number {
  const vagas = grade.filter((t) => !t.santaCeia).reduce((s, t) => s + t.capacidade, 0)
  if (vagas === 0 || qtdPessoas === 0) return 1
  const dias = diferencaEmDias(inicio, fim) + 1
  const escalasPorPessoa = vagas / qtdPessoas
  if (escalasPorPessoa <= 1) return dias
  return Math.max(1, Math.floor(dias / escalasPorPessoa))
}

interface Estado {
  /** Datas em que cada pessoa já foi escalada, em ordem. */
  datas: Map<string, DataISO[]>
  /** Dias da semana já servidos (histórico anterior + o que este bloco já escalou), por pessoa. */
  diasServidos: Map<string, Set<DataISO>>
  /** Contagem por pessoa e mês, para o teto. */
  porMes: Map<string, number>
}

/**
 * ⚖️ VARIEDADE DE COMPANHIA: medida, não perseguida — e isto é decisão declarada.
 *
 * Até 04/08/2026 havia aqui um `formacoes: Map<string, number>` com o comentário *"formações já
 * usadas, para variar a companhia"*. Ele era inicializado e **gravado a cada turno — e nunca lido**.
 * O desempate de quem entra (adiante, em `tentarComPiso`) olha total de turnos, distância desde a
 * última escala e teto mensal; nunca consultou as formações. Estado morto sob um comentário que
 * prometia um recurso: quem lesse o código — pessoa ou assistente — concluiria que existe controle
 * de variedade, e não existe. Uma auditoria independente o encontrou.
 *
 * Removido em vez de ligado, de propósito: ligar mudaria a escala já publicada, e escala publicada
 * não se reescreve por conta própria. A regra **Q4 mede** a repetição de formações e avisa (hoje:
 * 7 trios repetidos 3+ vezes) — o número aparece na aba Validação. Se um dia isso passar a incomodar,
 * é item de backlog com nova geração e nova publicação, não um efeito colateral silencioso.
 */

const chaveMes = (id: string, data: DataISO) => `${id}|${mesDe(data)}`

/**
 * ⚖️ VARIEDADE DE COMPANHIA — agora PERSEGUIDA, como preferência forte (SOL-20261230-50, 30/12/2026).
 *
 * O bloco acima registra por que ela ficou só medida em 2026: ligá-la mudaria a escala publicada.
 * Em 30/12/2026 o Flavio pediu o contrário, para as PRÓXIMAS gerações (DEC-20261230-21): na simulação
 * de 01/01 a 31/03/2027, Carlos Henrique + Leandro caíram juntos 5 vezes como dupla exata e 8 contando
 * trios. Os blocos já publicados continuam refeitos sem ela (`pesoCompanhia` ausente = 0).
 */
export const PESO_COMPANHIA_PADRAO = 1
const FATOR_HISTORICO_COMPANHIA = 0.5
const chavePar = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

/**
 * ⚖️ RODÍZIO POR DIA DA SEMANA — preferência forte, sem trava dura (DEC-20261230-17, 30/12/2026).
 *
 * Medido antes desta mudança: Flavio ficou em 7 quartas seguidas (16/12/2026 → 27/01/2027) e, de
 * 23/08 a 06/12/2026, 15 das suas 16 escalas foram em domingos. O desempate antigo olhava só o total
 * e a distância desde a última escala — nunca o dia da semana.
 *
 * O peso entra na PRIMEIRA chave da ordenação, somado ao total de turnos: cada semana seguida no
 * mesmo dia da semana vale `peso` turnos a mais de carga, e servir aquele dia mais vezes que os
 * outros (nas últimas 26 semanas) vale meio ponto por escala acima da média. Assim quem está em
 * sequência vai para o fim da fila daquele dia, mas continua elegível: se faltar gente, ele entra
 * como antes. A geração nunca falha por causa do rodízio — a regra Q3 mostra o que sobrou.
 */
export const PESO_RODIZIO_PADRAO = 2
const pesoEfetivo = (op: Pick<OpcoesGeracao, 'pesoRodizio'>) =>
  op.pesoRodizio == null ? PESO_RODIZIO_PADRAO : Math.max(0, Number(op.pesoRodizio) || 0)
const JANELA_RODIZIO_DIAS = 182

/** Quantas semanas seguidas, terminando 7 dias antes de `data`, a pessoa serviu no mesmo dia da semana. */
export function sequenciaNoDia(servidos: Set<DataISO>, data: DataISO): number {
  let n = 0
  let d = somarDias(data, -7)
  while (servidos.has(d)) { n++; d = somarDias(d, -7) }
  return n
}

/** Escalas no dia da semana de `data` acima da média dos dias da semana em que a pessoa serviu. */
function excessoNoDia(servidos: Set<DataISO>, data: DataISO): number {
  const limite = somarDias(data, -JANELA_RODIZIO_DIAS)
  const porDia = new Map<number, number>()
  for (const d of servidos) if (d >= limite && d < data) porDia.set(diaDaSemana(d), (porDia.get(diaDaSemana(d)) ?? 0) + 1)
  if (porDia.size === 0) return 0
  const media = [...porDia.values()].reduce((a, b) => a + b, 0) / Math.max(porDia.size, 1)
  return Math.max(0, (porDia.get(diaDaSemana(data)) ?? 0) - media)
}

function ultimaData(est: Estado, id: string): DataISO | undefined {
  const d = est.datas.get(id)
  return d?.length ? d[d.length - 1] : undefined
}

/**
 * Gerador de números pseudoaleatórios semeado — 32 bits, `mulberry32`.
 *
 * `Math.random()` NÃO serve aqui: não aceita semente, então a escala deixaria de ser reproduzível
 * e a promessa de conferência cairia junto. Este cabe em cinco linhas, é determinístico por
 * construção, e não traz dependência nova para um problema deste tamanho.
 */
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

/**
 * Uma passada com um piso FIXO. Devolve os turnos preenchidos, ou o primeiro que travou.
 *
 * ⚠️ Este comentário dizia *"sem sorteio"* até 05/08/2026, e passou a mentir quando o GRASP entrou.
 * A promessa correta hoje: **mesma entrada e mesma semente dão a mesma escala, byte a byte**. Sem
 * semente, não há sorteio nenhum e o comportamento é o guloso de sempre. O que a promessa protegia —
 * uma escala que se possa conferir e reproduzir — continua de pé.
 */
function tentarComPiso(
  op: OpcoesGeracao,
  piso: number,
): { ok: true; turnos: Turno[] } | { ok: false; turno: Turno; faltaram: number; barrados: { pessoa: string; motivo: string }[] } {
  // Uma semente por PISO, derivada da semente do bloco: assim tentar 9, 8, 7… não repete a
  // mesma sequência de sorteios em cada tentativa, o que enviesaria todas para o mesmo lado.
  const sorteio = op.semente != null ? sorteioSemeado(op.semente + piso * 7919) : null
  const noElenco = new Set(op.elenco)
  const candidatas = op.pessoas.filter((p) => p.ativo && noElenco.has(p.id))

  const est: Estado = { datas: new Map(), diasServidos: new Map(), porMes: new Map() }
  for (const p of candidatas) { est.datas.set(p.id, []); est.diasServidos.set(p.id, new Set()) }
  for (const [id, datas] of Object.entries(op.historicoAnterior ?? {})) {
    const s = est.diasServidos.get(id)
    if (s) for (const d of datas) if (d < op.inicio) s.add(d)
  }
  for (const [id, d] of Object.entries(op.ultimaEscalaAnterior ?? {})) est.diasServidos.get(id)?.add(d)
  const peso = pesoEfetivo(op)
  /*
    Quem tem TETO MENSAL fica fora do rodízio, pelo mesmo motivo que fica fora do índice de Jain: joga
    outro jogo. Com teto e poucos dias permitidos, o peso o empurrava para o fim da fila justamente nos
    únicos dias que ele pode, e a cota deixava de ser aproveitada (`npm run ensaio`, promessa b:
    6 de 8, abaixo dos 80% — medido em 30/12/2026).
  */
  const comTeto = new Set(candidatas.filter((p) => p.restricoes.tetoMensal != null).map((p) => p.id))
  const cargaDoDia = (id: string, data: DataISO) => {
    if (peso === 0 || comTeto.has(id)) return 0
    const s = est.diasServidos.get(id)!
    return peso * sequenciaNoDia(s, data) + (peso / 4) * excessoNoDia(s, data)
  }

  // A fronteira com o bloco anterior: quem trabalhou em 30/08 não pode cair em 01/09.
  for (const [id, data] of Object.entries(op.ultimaEscalaAnterior ?? {})) {
    if (est.datas.has(id)) est.datas.set(id, [data])
  }

  /*
    🔴 E A COTA DO MÊS TAMBÉM ATRAVESSA. Ver `escalasPorMesAnterior` para a medição que expôs isto:
    o contador nascia zerado, e quem já tinha 3 escalas em agosto num bloco publicado entrava no
    bloco novo como se tivesse zero.
  */
  // As duas pontas somam: o mês que começa antes do bloco e o que continua publicado depois dele.
  for (const fonte of [op.escalasPorMesAnterior, op.escalasPorMesPosterior]) {
    for (const [id, meses] of Object.entries(fonte ?? {})) {
      if (!est.datas.has(id)) continue
      for (const [m, n] of Object.entries(meses)) est.porMes.set(`${id}|${m}`, (est.porMes.get(`${id}|${m}`) ?? 0) + n)
    }
  }

  const turnos = op.grade.map((t) => ({ ...t, pessoas: [] as string[] }))

  // Companhia: pares e formações já usados NESTE bloco, mais o histórico real com metade do peso.
  const pesoComp = Math.max(0, Number(op.pesoCompanhia) || 0)
  const paresBloco = new Map<string, number>()
  const formacoesBloco = new Map<string, number>()
  const penalidadeCompanhia = (id: string, ja: string[], capacidade: number) => {
    // Quem tem teto fica fora, como no rodízio: com poucos dias permitidos, o peso o tirava justamente
    // dos únicos turnos que ele pode, e a cota deixava de ser aproveitada (`npm run ensaio`, promessa b:
    // Elson 6 de 8, abaixo dos 80% — medido em 30/12/2026).
    if (pesoComp === 0 || ja.length === 0 || comTeto.has(id)) return 0
    let n = 0
    for (const q of ja) {
      const k = chavePar(id, q)
      n += (paresBloco.get(k) ?? 0) + FATOR_HISTORICO_COMPANHIA * (op.companhiaAnterior?.[k] ?? 0)
    }
    if (ja.length === capacidade - 1) n += 2 * (formacoesBloco.get([...ja, id].sort().join('|')) ?? 0)
    return pesoComp * n
  }

  for (const turno of turnos) {
    if (turno.santaCeia || turno.capacidade === 0) continue

    const noDia = new Set(
      turnos.filter((t) => t.data === turno.data).flatMap((t) => t.pessoas),
    )

    const barrados: { pessoa: string; motivo: string }[] = []
    const elegiveis = candidatas.filter((p) => {
      const r = podeAssumir(p, turno, noDia.has(p.id), est.porMes.get(chaveMes(p.id, turno.data)) ?? 0)
      if (!r.pode) {
        barrados.push({ pessoa: p.nome, motivo: r.motivo ?? 'restrição' })
        return false
      }
      const ultima = ultimaData(est, p.id)
      if (ultima) {
        const gap = diferencaEmDias(ultima, turno.data)
        if (gap < piso) {
          barrados.push({ pessoa: p.nome, motivo: `${gap} dia(s) desde ${formatarBR(ultima)}, abaixo do piso ${piso}` })
          return false
        }
      }
      const proxima = op.proximaEscalaPosterior?.[p.id]
      if (proxima) {
        const gap = diferencaEmDias(turno.data, proxima)
        if (gap < piso) {
          barrados.push({ pessoa: p.nome, motivo: `${gap} dia(s) até ${formatarBR(proxima)}, que já está publicada, abaixo do piso ${piso}` })
          return false
        }
      }
      return true
    })

    if (elegiveis.length < turno.capacidade) {
      return { ok: false, turno, faltaram: turno.capacidade - elegiveis.length, barrados }
    }

    // Ordem de preferência, e cada critério existe por um motivo:
    //  1. quem pegou MENOS turnos até aqui        → equilíbrio de carga
    //  2. quem está há MAIS tempo sem escalar     → maximiza o distanciamento
    //  3. quem tem teto mensal e está atrasado    → a cota precisa caber no mês
    //  4. o id, para desempate estável            → mesma entrada, mesma escala
    // A carga do dia é calculada UMA vez por candidato: dentro do comparador ela custava O(n log n)
    // varreduras do histórico, e a varredura semeada de 150 elencos estourou o tempo (30/12/2026).
    const carga = new Map(elegiveis.map((p) => [p.id, est.datas.get(p.id)!.length + cargaDoDia(p.id, turno.data)]))
    // A companhia muda a cada pessoa que entra no turno; o resto da chave, não.
    const extra = new Map<string, number>()
    const ordem = (a: Pessoa, b: Pessoa) => {
        const totalA = carga.get(a.id)! + (extra.get(a.id) ?? 0)
        const totalB = carga.get(b.id)! + (extra.get(b.id) ?? 0)
        if (totalA !== totalB) return totalA - totalB

        const ua = ultimaData(est, a.id)
        const ub = ultimaData(est, b.id)
        const gapA = ua ? diferencaEmDias(ua, turno.data) : 9999
        const gapB = ub ? diferencaEmDias(ub, turno.data) : 9999
        if (gapA !== gapB) return gapB - gapA

        const faltaA = a.restricoes.tetoMensal != null
          ? a.restricoes.tetoMensal - (est.porMes.get(chaveMes(a.id, turno.data)) ?? 0)
          : 0
        const faltaB = b.restricoes.tetoMensal != null
          ? b.restricoes.tetoMensal - (est.porMes.get(chaveMes(b.id, turno.data)) ?? 0)
          : 0
        if (faltaA !== faltaB) return faltaB - faltaA

        return a.id < b.id ? -1 : 1
    }
    const escolhidas = [...elegiveis].sort(ordem)

    /**
     * 🔴 GRASP — a lista restrita de candidatos, e por que ela não quebra o determinismo.
     *
     * Decisão registrada em `docs/superpowers/specs/PESQUISA_2026-08-05-gerar-n-versoes.md`.
     *
     * O Flavio pediu que o sistema gerasse várias versões e escolhesse a melhor. A armadilha: este
     * algoritmo é **determinístico**, então rodá-lo N vezes com a mesma entrada devolve N cópias
     * idênticas — "três versões" seriam a mesma escala três vezes.
     *
     * A técnica que resolve isso chama-se GRASP: em vez de pegar sempre o topo da ordenação, monta-se
     * uma lista com os `k` melhores e sorteia-se **dentro dela**. A heurística continua mandando —
     * quem está há mais tempo sem servir segue favorecido —, mas caminhos que o guloso puro nunca
     * visitava passam a existir.
     *
     * ⚠️ E o determinismo, que `gerador.ts` prometia com todas as letras? Continua de pé, mais forte:
     * o sorteio é **semeado**. Mesma entrada **e mesma semente** dão a mesma escala byte a byte, e a
     * semente fica gravada no bloco. A promessa deixa de ser *"não há sorteio"* e passa a ser
     * *"não há sorteio irreproduzível"* — antes havia um caminho só; agora há muitos, cada um com
     * endereço.
     *
     * Com `k = 1` (o padrão quando não há semente), isto é exatamente o guloso de antes.
     */
    const k = Math.max(1, Math.min(op.candidatos ?? 1, escolhidas.length))
    const escolhidasFinal: Pessoa[] = []
    const restantes = [...escolhidas]
    while (escolhidasFinal.length < turno.capacidade && restantes.length > 0) {
      if (pesoComp > 0 && escolhidasFinal.length > 0) {
        const ja = escolhidasFinal.map((p) => p.id)
        for (const p of restantes) extra.set(p.id, penalidadeCompanhia(p.id, ja, turno.capacidade))
        restantes.sort(ordem)
      }
      // A lista restrita só existe entre os que ainda não foram escolhidos para ESTE turno.
      const lista = restantes.slice(0, k)
      const i = lista.length > 1 && sorteio ? Math.floor(sorteio() * lista.length) : 0
      escolhidasFinal.push(restantes.splice(i, 1)[0])
    }

    if (escolhidasFinal.length >= 2) {
      const ids = escolhidasFinal.map((p) => p.id)
      for (let a = 0; a < ids.length; a++)
        for (let b = a + 1; b < ids.length; b++) paresBloco.set(chavePar(ids[a], ids[b]), (paresBloco.get(chavePar(ids[a], ids[b])) ?? 0) + 1)
      const f = [...ids].sort().join('|')
      formacoesBloco.set(f, (formacoesBloco.get(f) ?? 0) + 1)
    }

    for (const p of escolhidasFinal) {
      turno.pessoas.push(p.id)
      est.datas.get(p.id)!.push(turno.data)
      est.diasServidos.get(p.id)!.add(turno.data)
      est.porMes.set(chaveMes(p.id, turno.data), (est.porMes.get(chaveMes(p.id, turno.data)) ?? 0) + 1)
    }
  }

  return { ok: true, turnos }
}

// `normalizarPisoMinimo` mora em `tipos.ts` (leve, sem regras) porque o carregador do site público
// também a usa; reexportada aqui para quem já a procura no gerador.
export { normalizarPisoMinimo }

/**
 * Gera a escala, descobrindo o maior piso de distanciamento que cabe.
 */
export function gerar(op: OpcoesGeracao): Resultado {
  /*
    🔴 GRADE VAZIA NÃO É SUCESSO — varredura de 07/08/2026.

    Período invertido (fim < início) e período sem nenhum dia de culto produziam uma grade vazia, e
    o laço abaixo "preenchia" zero turnos com zero falhas: `ok: true` com uma escala vazia. É a
    definição literal de meia escala com cara de sucesso — o contrato deste gerador é gerar por
    inteiro OU dizer que não deu.

    A tela já recusava esses períodos antes de chamar; o guarda aqui protege quem chama por script,
    que é exatamente por onde os dados entram sem a tela no meio.
  */
  if (op.grade.length === 0) {
    return {
      ok: false,
      motivo: op.fim < op.inicio
        ? `O período está invertido: começa em ${formatarBR(op.inicio)} e termina em ${formatarBR(op.fim)}.`
        : `Não há nenhum dia de culto entre ${formatarBR(op.inicio)} e ${formatarBR(op.fim)} — não existe turno a escalar.`,
      pisosTentados: [],
      candidatosBarrados: [],
    }
  }

  const minimo = normalizarPisoMinimo(op.pisoMinimo)
  // O teto teórico é uma estimativa pela média; se o mínimo pedido passar dele, tenta-se o mínimo
  // mesmo assim — a média não prova que ele é impossível.
  const teto = Math.max(minimo, op.pisoMaximo ?? pisoTeorico(op.grade, op.elenco.length, op.inicio, op.fim))
  const tentados: number[] = []
  let ultimaFalha: Extract<ReturnType<typeof tentarComPiso>, { ok: false }> | null = null

  for (let piso = teto; piso >= minimo; piso--) {
    tentados.push(piso)
    const r = tentarComPiso(op, piso)
    if (r.ok) {
      const bloco: Bloco = {
        id: `bloco-${op.inicio}-${op.fim}`,
        inicio: op.inicio,
        fim: op.fim,
        // `hojeSaoPaulo()`, não `deData(new Date())`: o segundo lê a data local da MÁQUINA que
        // gerou. O projeto tem a função certa para isto desde o começo (`datas.ts:117`) e este era
        // o único ponto que não a usava — achado de auditoria independente em 04/08/2026.
        geradoEm: hojeSaoPaulo(),
        origem: 'algoritmo',
        pisoAlcancado: piso,
        // O mínimo exigido viaja com o bloco: a proposta do motor nasce deste bloco e herda a
        // exigência, e a regra D10 a cobra dela também.
        ...(minimo > 1 ? { pisoMinimo: minimo } : {}),
        // As fronteiras mudam quando alguém publica outro período na frente ou atrás: grava-se a que valeu.
        ...(Object.keys(op.ultimaEscalaAnterior ?? {}).length || Object.keys(op.escalasPorMesAnterior ?? {}).length
          ? { fronteiraDeTras: { ultima: { ...op.ultimaEscalaAnterior }, porMes: { ...op.escalasPorMesAnterior } } }
          : {}),
        ...(Object.keys(op.proximaEscalaPosterior ?? {}).length || Object.keys(op.escalasPorMesPosterior ?? {}).length
          ? { fronteiraDaFrente: { proxima: { ...op.proximaEscalaPosterior }, porMes: { ...op.escalasPorMesPosterior } } }
          : {}),
        ...(pesoEfetivo(op) > 0
          ? { rodizio: { peso: pesoEfetivo(op), ...(Object.keys(op.historicoAnterior ?? {}).length ? { historico: op.historicoAnterior } : {}) } }
          : {}),
        ...(Number(op.pesoCompanhia) > 0
          ? { companhia: { peso: Number(op.pesoCompanhia), ...(Object.keys(op.companhiaAnterior ?? {}).length ? { historico: op.companhiaAnterior } : {}) } }
          : {}),
        elenco: [...op.elenco],
        // O cadastro de restrições que valeu: o refazer não pode depender do cadastro de amanhã.
        restricoesDaGeracao: Object.fromEntries(
          op.pessoas.filter((p) => op.elenco.includes(p.id)).map((p) => {
            const { anteriores: _historico, ...vigentes } = structuredClone(p.restricoes)
            return [p.id, vigentes]
          }),
        ),
        malha: op.malha,
        // Gravada para que esta escala possa ser refeita exatamente igual, por qualquer pessoa.
        ...(op.semente != null ? { semente: op.semente } : {}),
        // O tamanho da lista restrita só é gravado quando foge do 3 de sempre (SOL-20261230-50).
        ...(op.semente != null && op.candidatos != null && op.candidatos !== 3 ? { candidatos: op.candidatos } : {}),
        turnos: r.turnos,
      }
      const naoCouberam = tentados.filter((p) => p !== piso)
      const relato = naoCouberam.length
        ? `Piso alcançado: ${piso} dia(s). Tentei ${naoCouberam.join(', ')} — não foi possível cobrir todos os turnos.`
        : `Piso alcançado: ${piso} dia(s), o maior que a folga desta escala permite.`
      return { ok: true, bloco, pisoAlcancado: piso, pisosTentados: tentados, relato }
    }
    ultimaFalha = r
  }

  // Nem com o piso mínimo. Aqui a resposta honesta é dizer que não deu — e onde travou.
  const t = ultimaFalha?.turno
  return {
    ok: false,
    motivo: minimo > 1
      ? `Não foi possível gerar a escala com distância mínima de ${minimo} dias entre as escalas de cada pessoa: um turno ficaria sem gente suficiente. ` +
        'Para resolver, é preciso diminuir a distância mínima, acrescentar pessoas ao elenco, afrouxar alguma restrição, ou reduzir a capacidade do turno.'
      : 'Não foi possível gerar a escala: mesmo sem exigir nenhum espaçamento, um turno ficaria sem gente suficiente. ' +
        'Para resolver, é preciso acrescentar pessoas ao elenco, afrouxar alguma restrição, ou reduzir a capacidade do turno.',
    ...(t ? { turnoQueTravou: { data: t.data, tipo: ROTULO_TURNO[t.tipo], faltaram: ultimaFalha!.faltaram } } : {}),
    candidatosBarrados: ultimaFalha?.barrados ?? [],
    pisosTentados: tentados,
  }
}

/**
 * GERAR VÁRIAS VERSÕES E ESCOLHER A MELHOR.
 *
 * 🔴 Pedido do Flavio em 05/08/2026, e a decisão inteira — com o que foi RECUSADO da pesquisa —
 * está em `docs/superpowers/specs/PESQUISA_2026-08-05-gerar-n-versoes.md`.
 *
 * 🔴 E a SEGUNDA pesquisa (07/08/2026, mundial — nurse rostering, competições INRC, sistemas de
 * igreja) confirmou este desenho e teve a recomendação central MEDIDA E RECUSADA: busca local
 * pós-GRASP achou **zero trocas melhoradoras** nos dados reais publicados — esta cascata já produz
 * um ótimo local, e Jain 0,9965 é o máximo que a aritmética permite (258 vagas ∤ 14 pessoas).
 * Registro auditado: `docs/superpowers/specs/PESQUISA_2026-08-07-metodos-rostering.md` · prova
 * re-rodável: `npm run experimento:busca-local` (se um dia achar troca, a recusa perde a prova e a
 * decisão reabre — é o portão de reabertura, não um enfeite).
 *
 * 🔴 30/12/2026 — A DECISÃO REABRIU, como o portão acima previa (SOL-20261230-50 · DEC-20261230-21).
 * Com o Elson, os novos slots e o rodízio por dia da semana, a mesma medição achou trocas válidas que
 * reduzem os avisos de Q3 e Q4 sem tocar no piso nem na carga (`sim-porteiros-otimo2`: 530 versões
 * distintas, 112 com piso 7; a escolhida tinha 7 avisos de Q3, outras tinham 3). A busca local entrou
 * (`otimizador.ts`) e a cascata ganhou os critérios de qualidade.
 *
 * O critério de escolha é em CASCATA, e a ordem importa mais que os pesos:
 *
 *   1. **todas as regras duras aprovadas** — quando quem chama passa o juiz (`aprovar`);
 *   2. **maior piso alcançado** — espaçamento é o defeito que originou o projeto, e nenhum ganho de
 *      equilíbrio compensa alguém servindo quarta e voltando no sábado;
 *   3. **menor diferença de carga** entre quem não tem teto, e depois o maior índice de Jain;
 *   4. **menos avisos de Q3** (dia da semana) e menor maior-sequência no mesmo dia;
 *   5. **menos avisos de Q4** (formação repetida) e menor repetição máxima de dupla e de trio.
 *
 * ⚠️ Por que cascata e não soma ponderada: somar critérios com pesos escolhidos a dedo é a armadilha
 * que a literatura documenta — produz um ótimo agregado que concentra todo o sacrifício numa pessoa,
 * e o sistema fica cego para a injustiça individual. Cascata não tem peso para escolher errado.
 */
export interface VersaoGerada {
  resultado: Resultado
  /**
   * 🔴 `null` NA VERSÃO 0, e isso importa — quinta auditoria externa, 05/08/2026.
   *
   * Ela era registrada com `semente: 0`, mas foi gerada **sem semente e com `candidatos: 1`**. Quem
   * lesse a lista e tentasse refazê-la com `semente: 0` e `candidatos: 3` obteria outra escala — e
   * concluiria que o gerador não é determinístico, quando o defeito estava no registro.
   *
   * `null` é a única resposta honesta: esta versão não tem semente porque não usou nenhuma.
   */
  semente: number | null
  jain: number
  /** A régua de qualidade da versão (depois da busca local, quando ela rodou). */
  qualidade?: Qualidade
  /** Presente quando a busca local rodou nesta versão: quantos movimentos aceitou e como ela estava antes. */
  otimizada?: { movimentos: number; antes: Qualidade }
}

export interface EscolhaDeVersoes {
  melhor: Resultado
  /** Todas as tentativas, para a tela poder dizer o que foi comparado. */
  versoes: VersaoGerada[]
  /**
   * ⚠️ Sem leitor hoje (auditoria externa, 05/08/2026): `Admin.tsx` recalcula o complemento à mão,
   * e `gerar-bloco.mjs` imprime este campo. Fica porque é a resposta direta de "quantas das oito
   * não fecharam?", e recalcular na tela é a fonte dupla que este projeto evita. O caminho certo é
   * a tela passar a lê-lo — não este campo sumir.
   */
  descartadas: number
}

/**
 * Índice de Jain sobre a carga por pessoa: `(Σx)² / (n · Σx²)`, de 0 a 1 — 1 é carga idêntica.
 *
 * Quem tem teto mensal fica FORA da conta: ele joga outro jogo, e incluí-lo faria uma escala justa
 * parecer injusta só por respeitar a restrição de alguém.
 */
export function indiceDeJain(cargas: number[]): number {
  if (cargas.length === 0) return 1
  const soma = cargas.reduce((s, n) => s + n, 0)
  const somaQuadrados = cargas.reduce((s, n) => s + n * n, 0)
  if (somaQuadrados === 0) return 1
  return (soma * soma) / (cargas.length * somaQuadrados)
}

export function gerarVariasVersoes(
  op: OpcoesGeracao,
  quantas = VERSOES_PADRAO,
  candidatos = 3,
  sementeBase = 1,
  /**
   * 🔴 A ESCALA QUE ELE ACABOU DE RECUSAR — e o motivo de este parâmetro existir.
   *
   * 06/08/2026, o dono, depois de clicar em "Não gostei — gerar outra combinação" várias vezes:
   * *"mesmo clicando várias vezes não muda nada, o 'Não gostei' é uma farsa."*
   *
   * Ele estava certo, e a causa não era a semente. Medido: **cada rodada produz 8 versões
   * distintas** — as sementes funcionam. Só que a cascata escolhe sempre a versão **gulosa**, que
   * não usa semente nenhuma; então o botão gerava oito alternativas e descartava todas em favor da
   * mesma de sempre. Com este elenco, isso acontece em toda rodada.
   *
   * "Não gostei" é um pedido explícito: **dê-me outra**. Quando ele chega com a escala recusada, a
   * escolha passa a ser feita entre as que DIFEREM dela — mesmo que a melhor delas seja um pouco
   * pior. Preferir a mesma resposta a uma resposta um pouco pior é ignorar o pedido.
   *
   * ⚠️ Sem `recusada`, o comportamento é o de antes: a melhor de todas, ponto. É assim que a
   * primeira geração continua sendo a melhor poss√≠vel.
   */
  recusada?: Turno[],
  /**
   * O que mais a escolha precisa saber (SOL-20261230-50):
   * - `aprovar`: o juiz das regras duras (a tela passa `validar`); a versão reprovada perde para
   *   qualquer aprovada, por melhor que seja nos outros números;
   * - `otimizar: false` desliga a busca local (só para medir o motor de antes, lado a lado).
   */
  extra?: { aprovar?: (bloco: Bloco) => boolean; otimizar?: boolean },
): EscolhaDeVersoes {
  const versoes: VersaoGerada[] = []
  const semTeto = new Set(
    op.pessoas.filter((p) => p.ativo && op.elenco.includes(p.id) && p.restricoes.tetoMensal == null).map((p) => p.id),
  )
  // A companhia entra ligada nas gerações novas; quem quiser o motor de antes passa 0.
  const opc: OpcoesGeracao = { ...op, pesoCompanhia: op.pesoCompanhia ?? PESO_COMPANHIA_PADRAO }
  // Três tamanhos de lista restrita, alternados: mais caminhos distintos com o mesmo número de versões.
  const tamanhos = [candidatos, candidatos + 1, Math.max(2, candidatos - 1)]

  for (let i = 0; i < Math.max(1, quantas); i++) {
    // A primeira versão é o GULOSO PURO, sem sorteio. Ela é a rede: se todas as sorteadas saírem
    // piores, a escala de sempre continua na mesa.
    const semente = sementeBase + i
    const k = tamanhos[i % tamanhos.length]
    const resultado = i === 0
      ? gerar({ ...opc, candidatos: 1, semente: undefined })
      : gerar({ ...opc, candidatos: k, semente })
    let jain = 0
    if (resultado.ok) {
      const cargas = [...semTeto].map(
        (id) => resultado.bloco.turnos.filter((t) => t.pessoas.includes(id)).length,
      )
      jain = indiceDeJain(cargas)
    }
    // `null` na versão 0: ela é o guloso puro, e não usou semente nenhuma. Ver `VersaoGerada`.
    versoes.push({ resultado, semente: i === 0 ? null : semente, jain })
  }

  const validas = versoes.filter((v) => v.resultado.ok)
  if (validas.length === 0) return { melhor: versoes[0].resultado, versoes, descartadas: versoes.length }

  /*
    🔴 A BUSCA LOCAL SÓ RODA ONDE PODE VENCER. Ela nunca baixa o piso, então uma versão com piso menor
    que o melhor perde a cascata de qualquer jeito: otimizá-la seria gastar o tempo do navegador num
    resultado já descartado. Medido em 30/12/2026: é o corte que mantém 3 meses abaixo de 1 segundo.
  */
  const pisoTopo = Math.max(...validas.map((v) => (v.resultado as Sucesso).pisoAlcancado))
  for (const v of validas) {
    v.qualidade = medirQualidade((v.resultado as Sucesso).bloco.turnos, opc)
    v.jain = v.qualidade.jain
  }
  // E, entre as de piso máximo, só as VERSOES_OTIMIZADAS que já saem na frente (hoje, 1: ver a constante).
  const naFrente = validas
    .filter((v) => (v.resultado as Sucesso).pisoAlcancado === pisoTopo)
    .sort((a, b) => compararQualidade(a.qualidade!, b.qualidade!) || versoes.indexOf(a) - versoes.indexOf(b))
    .slice(0, extra?.otimizar === false ? 0 : VERSOES_OTIMIZADAS)
  for (const v of naFrente) {
    const s = v.resultado as Sucesso
    // A semente da busca é a do clique: «gerar outra combinação» troca a semente e, com ela, o caminho
    // da busca — a escala recusada não volta igual.
    const o = otimizarBloco(opc, s.bloco, { semente: sementeBase })
    v.resultado = { ...s, bloco: o.bloco, pisoAlcancado: o.bloco.pisoAlcancado ?? s.pisoAlcancado }
    v.otimizada = { movimentos: o.movimentos, antes: o.antes }
    v.qualidade = o.depois
    v.jain = o.depois.jain
  }

  const aprovadaCache = new Map<VersaoGerada, boolean>()
  const aprovada = (v: VersaoGerada) => {
    if (!extra?.aprovar) return true
    if (!aprovadaCache.has(v)) aprovadaCache.set(v, extra.aprovar((v.resultado as Sucesso).bloco))
    return aprovadaCache.get(v)!
  }
  /** −1 = `a` melhor. A ordem é a da DEC-20261230-21 — ver o cabeçalho de `VersaoGerada`. */
  const comparar = (a: VersaoGerada, b: VersaoGerada) => {
    const pa = (a.resultado as Sucesso).pisoAlcancado
    const pb = (b.resultado as Sucesso).pisoAlcancado
    if (pa !== pb) return pa > pb ? -1 : 1
    return compararQualidade(a.qualidade!, b.qualidade!)
  }
  const escolher = (entre: VersaoGerada[]) => {
    const ordenadas = [...entre].sort((a, b) => comparar(a, b) || versoes.indexOf(a) - versoes.indexOf(b))
    // O juiz das regras duras só é chamado na ordem da cascata, até a primeira aprovada: barato.
    return ordenadas.find(aprovada) ?? ordenadas[0]
  }

  /*
    Se ele recusou uma escala, as iguais a ela saem da disputa. Comparação por CONTEÚDO — o mesmo
    conjunto de turnos gerado duas vezes é a mesma escala, e é exatamente isso que ele não quer ver
    de novo.
  */
  if (recusada) {
    const digital = JSON.stringify(recusada)
    const diferentes = validas.filter((v) => JSON.stringify((v.resultado as Sucesso).bloco.turnos) !== digital)
    // Todas iguais à recusada? Então a resposta honesta é a de sempre — e a tela dirá que repetiu.
    if (diferentes.length > 0) {
      const outra = escolher(diferentes)
      return { melhor: outra.resultado, versoes, descartadas: versoes.length - validas.length }
    }
  }

  const melhor = escolher(validas)
  return { melhor: melhor.resultado, versoes, descartadas: versoes.length - validas.length }
}

/**
 * Passa a busca local num bloco recém-construído e grava no bloco o que rodou, para o refazer
 * repetir. O piso declarado passa a ser o ENTREGUE com as fronteiras, que nunca é menor que o da
 * construção (nenhum movimento pode estreitá-lo).
 */
export function otimizarBloco(
  op: OpcoesGeracao,
  bloco: Bloco,
  parametros?: {
    versao?: number; passadas?: number; janelaDias?: number; maxAvaliacoes?: number; piso?: number
    iteracoes?: number; semente?: number; limiarInicial?: number
  },
): { bloco: Bloco; movimentos: number; antes: Qualidade; depois: Qualidade } {
  const piso = parametros?.piso ?? bloco.pisoAlcancado ?? 1
  const vagas = bloco.turnos.reduce((s, t) => s + (t.santaCeia ? 0 : t.pessoas.length), 0)
  const passadas = parametros?.passadas ?? PASSADAS_PADRAO
  const janelaDias = parametros?.janelaDias ?? JANELA_TROCA_DIAS
  const maxAvaliacoes = parametros?.maxAvaliacoes ?? Math.max(20_000, vagas * 400)
  const iteracoes = parametros?.iteracoes ?? iteracoesPadrao(vagas)
  const semente = parametros?.semente ?? 1
  const limiarInicial = parametros?.limiarInicial ?? LIMIAR_INICIAL
  const r = otimizarTurnos(bloco.turnos, {
    ...op, piso, maxPassadas: passadas, janelaDias, maxAvaliacoes, iteracoes, semente, limiarInicial,
  })
  const entregue = pisoComFronteiras(r.turnos, op.ultimaEscalaAnterior, op.proximaEscalaPosterior)
  return {
    bloco: {
      ...bloco,
      turnos: r.turnos,
      pisoAlcancado: Math.max(piso, entregue ?? piso),
      otimizacao: { versao: VERSAO_OTIMIZADOR, passadas, janelaDias, maxAvaliacoes, piso, iteracoes, semente, limiarInicial },
    },
    movimentos: r.movimentos,
    antes: r.antes,
    depois: r.depois,
  }
}

/** Quantas versões a tela gera por clique (eram 8 até 30/12/2026). */
export const VERSOES_PADRAO = 24
/**
 * Quantas delas passam pela busca local: a que já sai na frente, com o piso máximo.
 *
 * Eram 6 com a descida da versão 1 (cada uma parava em segundos). A busca por limiar da versão 2
 * (SOL-20261230-51) gasta o orçamento inteiro numa só: medido em 30/12/2026, uma busca longa vence
 * seis curtas, e seis longas não cabem nos 2 segundos do navegador em 12 meses.
 */
export const VERSOES_OTIMIZADAS = 1
