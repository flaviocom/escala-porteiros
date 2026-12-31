/**
 * FATOS DO MOTOR — os números e nomes que `docs/MOTOR_OTIMO.md` cita, MEDIDOS da escala de referência.
 *
 * 🔴 POR QUE ESTE ARQUIVO EXISTE (SOL-20261231-10, filha da SOL-20261230-51). O `MOTOR_OTIMO.md` dizia
 * que as 2 sequências de 4 domingos herdadas de dezembro eram de "Luis Henrique e Luíz Cezar". Na escala
 * real de 2027 são Lucas e Luíz Cezar — achado do QUARTO crítico independente. O motor e a aba Conferir
 * sempre estiveram certos; quem errou foi um texto escrito à mão. Número e nome digitados apodrecem; o
 * remédio é o mesmo do catálogo de regras: medir e cobrar.
 *
 * Aqui: (1) gera 2027 pelo caminho do botão «Gerar escala» (24 versões, semente 1, juiz = aba Conferir),
 * igual ao `motor-anual.test.ts`; (2) mede os fatos; (3) escreve o bloco entre os marcadores
 * `AUTO-INICIO`/`AUTO-FIM`; (4) confere o documento: bloco desatualizado ou texto livre que repete os
 * nomes das sequências herdadas fora do bloco REPROVA (`fatos-do-motor.test.ts`, que roda no CI).
 *
 * Puro: recebe os dados já lidos (sem `fs`), para servir ao teste e a qualquer script.
 */
import { companhiaPublicadaAntes, cotaMensalJaPublicada, cotaMensalPublicadaDepois, historicoPublicadoAntes, proximaEscalaPublicada } from './blocos'
import { diaDaSemana, diferencaEmDias, type DataISO } from './datas'
import { sequenciasNoDia } from './estatisticas'
import { gerarVariasVersoes, VERSOES_PADRAO } from './gerador'
import { construirGrade } from './malha'
import { medirAno } from './metricas-anuais'
import type { Bloco, Configuracao, Pessoa, Turno } from './tipos'
import { validar } from './validacao'

export const INICIO_REFERENCIA = '2027-01-01'
export const FIM_REFERENCIA = '2027-12-31'
export const SEMENTE_REFERENCIA = 1

export const MARCADOR_INICIO = '<!-- AUTO-INICIO: fatos-do-motor (gerado por `npm run doc:motor`; não edite à mão) -->'
export const MARCADOR_FIM = '<!-- AUTO-FIM: fatos-do-motor -->'

/**
 * As duas referências CP-SAT dos críticos — fonte EXTERNA (o script deles, não o nosso código), por isso
 * são as únicas colunas citadas, não medidas. Valores da tabela de 31/12/2026 (prévia de 12 meses em
 * `thetalens-cmds/escala-previa-2027.md`), na mesma ordem das linhas de `LINHAS`.
 */
const CPSAT_CRITICO_2 = ['0', '7', '38–39 · 0,9999', '0', '0', '2', '1', '2 / 10', '5', '3', '3 / 2', '38', '4', '117', '10,37', '20 · 21 · 56', '24']
const CPSAT_CRITICO_3 = ['0', '7', '38–39 · 0,9999', '0', '0', '2', '4', '2 / 10', '4', '0', '3 / 2', '40', '3', '120', '10,35', '17 · 21 · 56', '24']

const LINHAS = [
  'Violações de regra dura',
  'Piso de dias entre turnos (com dezembro)',
  'Carga anual sem teto · Jain',
  'Meses com diferença de carga 2+',
  'Sequências de 4+ semanas **criadas em 2027**',
  'Sequências de 4+ herdadas de dezembro',
  'Sequências de 3 semanas (todas)',
  'Avisos Q3 / Q4 (régua nova)',
  'Par mais repetido',
  'Pares juntos 5+ vezes',
  'Dupla exata / trio exato mais repetidos',
  'Formações exatas repetidas 3+ vezes',
  'Elson junto com Adilson',
  'Intervalos de exatamente 7 dias',
  'Média de dias entre turnos',
  'Maior intervalo sem teto · Elson · Adilson',
  'Elson',
] as const

export interface Sequencia { pessoa: string; nome: string; semanas: number; inicio: DataISO; fim: DataISO }

export interface FatosDeUmaEscala {
  colunas: string[]
  herdadas: Sequencia[]
  criadas: Sequencia[]
}

export interface FatosDoMotor {
  referencia: FatosDeUmaEscala
  versao2: FatosDeUmaEscala | null
  /** A escala de 2027 publicada em `blocos.json` é turno a turno a de referência? */
  publicadaIgual: boolean | null
}

export interface DadosDoMotor {
  config: Configuracao
  pessoas: Pessoa[]
  publicados: Bloco[]
  /** A escala exata da versão 2 (`fixtures/escala-2027-motor-00ef5ef.json`), para a coluna dela. */
  turnosVersao2?: { data: string; tipo: string; pessoas: string[] }[]
}

const br = (n: number, casas = 2) => n.toFixed(casas).replace('.', ',')
const dataBR = (d: DataISO) => `${d.slice(8, 10)}/${d.slice(5, 7)}`

/** Monta as opções exatamente como o botão (Admin.tsx) e o `motor-anual.test.ts`. */
function montar(d: DadosDoMotor) {
  const { config, pessoas, publicados } = d
  const fronteira: Record<string, string> = {}
  for (const b of publicados) for (const t of b.turnos) {
    if (diferencaEmDias(t.data, INICIO_REFERENCIA) <= 0) continue
    for (const id of t.pessoas) if (!fronteira[id] || t.data > fronteira[id]) fronteira[id] = t.data
  }
  const grade = construirGrade({ inicio: INICIO_REFERENCIA, fim: FIM_REFERENCIA, malha: config.malhaPadrao, capacidadePadrao: config.capacidadePadrao, santaCeia: config.santaCeia })
  const elenco = pessoas.filter((p) => p.ativo).map((p) => p.id)
  const historico = historicoPublicadoAntes(publicados, INICIO_REFERENCIA)
  const posterior = proximaEscalaPublicada(publicados, FIM_REFERENCIA)
  const op = {
    inicio: INICIO_REFERENCIA, fim: FIM_REFERENCIA, grade, pessoas, elenco, malha: config.malhaPadrao,
    ultimaEscalaAnterior: fronteira, historicoAnterior: historico, pisoMinimo: config.pisoMinimo,
    escalasPorMesAnterior: cotaMensalJaPublicada(publicados, INICIO_REFERENCIA),
    escalasPorMesPosterior: cotaMensalPublicadaDepois(publicados, FIM_REFERENCIA),
    proximaEscalaPosterior: posterior,
    companhiaAnterior: companhiaPublicadaAntes(publicados, INICIO_REFERENCIA),
  }
  const relatorio = (bloco: Bloco) => validar({
    bloco, pessoas, config, ultimaEscalaAnterior: fronteira, historicoAnterior: historico,
    escalasPorMesAnterior: cotaMensalJaPublicada(publicados, INICIO_REFERENCIA, FIM_REFERENCIA), proximaEscalaPosterior: posterior,
  })
  return { op, relatorio, elenco, historico, fronteira }
}

function medirEscala(turnos: Turno[], bloco: Bloco, d: DadosDoMotor, ctx: ReturnType<typeof montar>): FatosDeUmaEscala {
  const { pessoas } = d
  const m = medirAno(turnos, pessoas, ctx.elenco, ctx.historico)
  const rel = ctx.relatorio({ ...bloco, turnos })
  const avisos = (id: string) => rel.resultados.find((r) => r.id === id)?.violacoes.length ?? 0
  const duras = rel.resultados.filter((r) => /^D\d+$/.test(r.id)).reduce((s, r) => s + r.violacoes.length, 0)
  const comGente = turnos.filter((t) => !t.santaCeia && t.pessoas.length > 0)
  const ativas = pessoas.filter((p) => p.ativo && ctx.elenco.includes(p.id))
  const semTeto = ativas.filter((p) => p.restricoes.tetoMensal == null).map((p) => m.carga[p.id] ?? 0)
  const soma = semTeto.reduce((s, x) => s + x, 0)
  const jain = (soma * soma) / (semTeto.length * semTeto.reduce((s, x) => s + x * x, 0))

  const formacoes = new Map<string, number>()
  for (const t of comGente) if (t.pessoas.length >= 2) {
    const k = [...t.pessoas].sort().join('|')
    formacoes.set(k, (formacoes.get(k) ?? 0) + 1)
  }
  const formacoes3 = [...formacoes.values()].filter((v) => v >= 3).length

  // Maior intervalo de uma pessoa, com o último turno de antes — a mesma conta de `medirAno`.
  const maiorIntervalo = (id: string) => {
    const doBloco = comGente.filter((t) => t.pessoas.includes(id)).map((t) => t.data).sort()
    const antes = (ctx.historico[id] ?? []).filter((x) => x < INICIO_REFERENCIA).sort()
    const datas = antes.length ? [antes[antes.length - 1], ...doBloco] : doBloco
    let maior = 0
    for (let i = 1; i < datas.length; i++) maior = Math.max(maior, diferencaEmDias(datas[i - 1], datas[i]))
    return maior
  }

  const elson = comGente.filter((t) => t.pessoas.includes('elson'))
  const elsonPorMes = new Map<string, number>()
  for (const t of elson) elsonPorMes.set(t.data.slice(0, 7), (elsonPorMes.get(t.data.slice(0, 7)) ?? 0) + 1)
  const porMes = [...new Set(elsonPorMes.values())]
  const soDomingoNoite = elson.every((t) => diaDaSemana(t.data) === 0 && t.tipo === 'NOITE')
  const elsonTexto = `${elson.length}${elsonPorMes.size === 12 && porMes.length === 1 ? `, ${porMes[0]} por mês` : ''}${soDomingoNoite ? ', só domingo à noite' : ''}`

  // As sequências uma a uma, com nome: a mesma conta de `medirAno` (quem só pode um dia da semana fica fora).
  const herdadas: Sequencia[] = []
  const criadas: Sequencia[] = []
  for (const p of ativas) {
    if (p.restricoes.diasPermitidos && p.restricoes.diasPermitidos.length <= 1) continue
    const datas = [...(ctx.historico[p.id] ?? []).filter((x) => x < INICIO_REFERENCIA), ...comGente.filter((t) => t.pessoas.includes(p.id)).map((t) => t.data)]
    for (const s of sequenciasNoDia(datas, INICIO_REFERENCIA)) {
      if (s.semanas < 4) continue
      const seq = { pessoa: p.id, nome: p.nome, semanas: s.semanas, inicio: s.inicio, fim: s.fim }
      ;(s.inicio < INICIO_REFERENCIA ? herdadas : criadas).push(seq)
    }
  }

  const colunas = [
    String(duras),
    String(m.piso),
    `${Math.min(...semTeto)}–${Math.max(...semTeto)} · ${br(jain, 4)}`,
    String(m.mesesComDiferenca2),
    String(m.sequencias4maisCriadas),
    String(m.sequencias4maisHerdadas),
    String(m.sequencias3),
    `${avisos('Q3')} / ${avisos('Q4')}`,
    String(m.maiorPar),
    String(m.pares5mais),
    `${m.maiorDupla} / ${m.maiorTrio}`,
    String(formacoes3),
    String(m.pares['adilson|elson'] ?? 0),
    String(m.intervalos7),
    br(m.mediaIntervalo),
    `${m.maiorIntervaloSemTeto} · ${maiorIntervalo('elson')} · ${maiorIntervalo('adilson')}`,
    elsonTexto,
  ]
  return { colunas, herdadas, criadas }
}

/** Gera 2027 pelo caminho do botão e mede tudo o que o documento cita. ~2–3 s. */
export function medirFatosDoMotor(d: DadosDoMotor): FatosDoMotor {
  const ctx = montar(d)
  const escolha = gerarVariasVersoes(ctx.op, VERSOES_PADRAO, 3, SEMENTE_REFERENCIA, undefined, { aprovar: (b) => ctx.relatorio(b).aprovada })
  if (!escolha.melhor.ok) throw new Error(`a escala de referência não fechou: ${escolha.melhor.motivo}`)
  const bloco = escolha.melhor.bloco
  const referencia = medirEscala(bloco.turnos, bloco, d, ctx)

  let versao2: FatosDeUmaEscala | null = null
  if (d.turnosVersao2) {
    const fx = d.turnosVersao2
    const turnos = bloco.turnos.map((g) => ({ ...g, pessoas: [...(fx.find((x) => x.data === g.data && x.tipo === g.tipo)?.pessoas ?? [])] }))
    versao2 = medirEscala(turnos, bloco, d, ctx)
  }

  const chave = (ts: { data: string; tipo: string; pessoas: string[] }[]) =>
    ts.filter((t) => t.data >= INICIO_REFERENCIA && t.data <= FIM_REFERENCIA).map((t) => `${t.data}|${t.tipo}|${[...t.pessoas].sort().join(',')}`).sort().join('\n')
  const publicadosNoAno = d.publicados.flatMap((b) => b.turnos).filter((t) => t.data >= INICIO_REFERENCIA && t.data <= FIM_REFERENCIA)
  const publicadaIgual = publicadosNoAno.length ? chave(publicadosNoAno) === chave(bloco.turnos) : null

  return { referencia, versao2, publicadaIgual }
}

const listaDeSequencias = (ss: Sequencia[]) =>
  ss.length ? ss.map((s) => `${s.nome} (${s.semanas} semanas, ${dataBR(s.inicio)} a ${dataBR(s.fim)})`).join('; ') : 'nenhuma'

/** O bloco de markdown que vai entre os marcadores. Determinístico: mesma entrada, mesmo texto. */
export function renderizarBlocoDoMotor(f: FatosDoMotor): string {
  const r = f.referencia
  const v2 = f.versao2
  const linhas = [
    MARCADOR_INICIO,
    '',
    `**Resultado — 01/01 a 31/12/2027, pelo botão «Gerar escala» (24 versões, semente ${SEMENTE_REFERENCIA}, juiz = aba Conferir).**`,
    'Este bloco é GERADO pela escala de referência; o teste `fatos-do-motor.test.ts` reprova no CI se ele',
    'ficar diferente do que o motor produz. As duas colunas CP-SAT são a única parte citada (fonte externa,',
    'o script dos críticos); as colunas «Versão 2» e «Versão 3» são medidas.',
    '',
    `- **Sequências de 4+ semanas herdadas de dezembro (versão 3):** ${listaDeSequencias(r.herdadas)}.`,
    `- **Sequências de 4+ semanas criadas em 2027 (versão 3):** ${listaDeSequencias(r.criadas)}.`,
  ]
  if (v2) linhas.push(`- **Sequências de 4+ semanas criadas em 2027 pela versão 2 (00ef5ef):** ${listaDeSequencias(v2.criadas)}.`)
  if (f.publicadaIgual != null) {
    linhas.push(`- **A escala de 2027 publicada em \`blocos.json\`** ${f.publicadaIgual ? 'é, turno a turno, esta escala de referência.' : '⚠️ NÃO é esta escala de referência — os números abaixo são da referência, não do publicado.'}`)
  }
  linhas.push(
    '',
    '| Métrica | CP-SAT crítico 2 | CP-SAT crítico 3 | Versão 2 (00ef5ef) | **Versão 3** |',
    '|---|---|---|---|---|',
    ...LINHAS.map((nome, i) => `| ${nome} | ${CPSAT_CRITICO_2[i]} | ${CPSAT_CRITICO_3[i]} | ${v2 ? v2.colunas[i] : '—'} | **${r.colunas[i]}** |`),
    '',
    MARCADOR_FIM,
  )
  return linhas.join('\n')
}

/** Troca o bloco entre os marcadores pelo novo. Sem marcadores: erro (não cria às cegas). */
export function substituirBloco(doc: string, bloco: string): string {
  const i = doc.indexOf(MARCADOR_INICIO)
  const j = doc.indexOf(MARCADOR_FIM)
  if (i < 0 || j < 0 || j < i) throw new Error('marcadores AUTO-INICIO/AUTO-FIM ausentes ou fora de ordem no MOTOR_OTIMO.md')
  return doc.slice(0, i) + bloco + doc.slice(j + MARCADOR_FIM.length)
}

/**
 * O PORTÃO. Devolve a lista de problemas (vazia = aprovado):
 * 1. os marcadores existem, uma vez cada, e o bloco é exatamente o gerado;
 * 2. fora do bloco, nenhuma linha que fala de sequência herdada / de dezembro / Q3 cita o nome de quem
 *    está ativo — o nome das herdadas só pode vir do bloco gerado (foi assim que "Luis Henrique" entrou);
 * 3. fora do bloco, nenhuma tabela com a coluna «Versão 3» (a tabela de números é a do bloco).
 */
export function conferirDocDoMotor(doc: string, f: FatosDoMotor, pessoas: Pessoa[]): string[] {
  const problemas: string[] = []
  const conta = (s: string) => doc.split(s).length - 1
  if (conta(MARCADOR_INICIO) !== 1 || conta(MARCADOR_FIM) !== 1) {
    problemas.push('os marcadores AUTO-INICIO/AUTO-FIM devem aparecer exatamente uma vez cada')
    return problemas
  }
  const i = doc.indexOf(MARCADOR_INICIO)
  const j = doc.indexOf(MARCADOR_FIM) + MARCADOR_FIM.length
  const atual = doc.slice(i, j)
  const esperado = renderizarBlocoDoMotor(f)
  if (atual.replace(/\r\n/g, '\n') !== esperado) {
    const a = atual.replace(/\r\n/g, '\n').split('\n')
    const e = esperado.split('\n')
    const k = e.findIndex((l, n) => a[n] !== l)
    problemas.push(`bloco AUTO desatualizado (rode \`npm run doc:motor\`). 1ª diferença na linha ${k + 1} do bloco:\n  no doc:   ${a[k] ?? '(fim)'}\n  esperado: ${e[k] ?? '(fim)'}`)
  }

  const fora = (doc.slice(0, i) + '\n' + doc.slice(j)).split(/\r?\n/)
  // Só quem PODE ter sequência herdada (a Q3 ignora quem só pode um dia da semana, como o Elson).
  const nomes = pessoas.filter((p) => p.ativo && !(p.restricoes.diasPermitidos && p.restricoes.diasPermitidos.length <= 1)).map((p) => p.nome)
  const contexto = /herdad|de dezembro|\bQ3\b/i
  for (const linha of fora) {
    if (!contexto.test(linha)) continue
    const citados = nomes.filter((n) => new RegExp(`(^|[^\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u').test(linha))
    if (citados.length) problemas.push(`texto livre cita ${citados.join(', ')} junto de herdadas/dezembro/Q3 fora do bloco gerado: «${linha.trim().slice(0, 140)}»`)
  }
  for (const linha of fora) {
    if (/^\|\s*Métrica\s*\|.*Versão 3/.test(linha)) problemas.push(`tabela com a coluna «Versão 3» fora do bloco gerado: «${linha.trim().slice(0, 140)}»`)
  }
  return problemas
}
