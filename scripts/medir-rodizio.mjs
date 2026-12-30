/**
 * MEDE O RODÍZIO POR DIA DA SEMANA numa escala publicada — SOL-20261230-35 / DEC-20261230-17.
 *
 * Responde, com número, às perguntas da prova de pronto:
 *   • maior sequência de semanas seguidas do MESMO participante no MESMO dia da semana, contando a
 *     virada de dezembro/2026 (o histórico entra na conta, a sequência é só reportada se tocar o período);
 *   • quantas pessoas cada slot (data + turno) tem, por combinação de dia/turno/rótulo;
 *   • se o Ensaio Local está ausente/presente nas datas pedidas;
 *   • se o passado até uma data de corte é idêntico ao de um backup.
 *
 * Uso:
 *   node scripts/medir-rodizio.mjs --blocos public/dados/blocos.json --de 2027-01-01 --ate 2027-12-31 \
 *        [--backup <blocos-antes.json> --passado-ate 2026-12-31] [--json]
 *
 * Não importa o domínio de propósito: é uma régua de fora, sobre o JSON publicado.
 */
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const arg = (n, p) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : p }
const DE = arg('--de', '2027-01-01')
const ATE = arg('--ate', '2027-12-31')
const ARQ = arg('--blocos', 'public/dados/blocos.json')
const BACKUP = arg('--backup', null)
const PASSADO_ATE = arg('--passado-ate', '2026-12-31')

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
// Calendário puro, sem `Date` (o portão de datas do projeto recusa ler dia em UTC): dias desde
// 1970-01-01 pelo algoritmo civil de Howard Hinnant, e de volta.
function paraDias(iso) {
  let [a, m, d] = iso.split('-').map(Number)
  a -= m <= 2 ? 1 : 0
  const era = Math.floor(a / 400)
  const ano = a - era * 400
  const dia = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1
  return era * 146097 + (ano * 365 + Math.floor(ano / 4) - Math.floor(ano / 100) + dia) - 719468
}
function deDias(z) {
  z += 719468
  const era = Math.floor(z / 146097)
  const doe = z - era * 146097
  const ano = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const doy = doe - (365 * ano + Math.floor(ano / 4) - Math.floor(ano / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1
  const m = mp + (mp < 10 ? 3 : -9)
  const a = ano + era * 400 + (m <= 2 ? 1 : 0)
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
const dia = (d) => (((paraDias(d) + 4) % 7) + 7) % 7 // 01/01/1970 foi quinta-feira
const somar = (d, n) => deDias(paraDias(d) + n)

/** Turnos vigentes: cada bloco só vale entre o próprio início e fim. */
export function turnosVigentes(arquivo) {
  const saida = []
  for (const b of arquivo.blocos) for (const t of b.turnos) if (t.data >= b.inicio && t.data <= b.fim) saida.push(t)
  return saida.sort((a, b) => (a.data === b.data ? a.tipo.localeCompare(b.tipo) : a.data < b.data ? -1 : 1))
}

/** Maior sequência de semanas seguidas no mesmo dia da semana, por pessoa, que toque [de, ate]. */
export function sequencias(turnos, de, ate) {
  const porPessoa = new Map()
  for (const t of turnos) if (!t.santaCeia) for (const id of t.pessoas) {
    if (!porPessoa.has(id)) porPessoa.set(id, new Set())
    porPessoa.get(id).add(t.data)
  }
  const resultado = []
  for (const [id, datas] of porPessoa) {
    let melhor = { tamanho: 0 }
    for (const d of [...datas].sort()) {
      if (datas.has(somar(d, -7))) continue // não é início de sequência
      let n = 1, fim = d
      while (datas.has(somar(fim, 7))) { n++; fim = somar(fim, 7) }
      if (fim < de || d > ate) continue
      if (n > melhor.tamanho) melhor = { tamanho: n, inicio: d, fim, dia: DIAS[dia(d)] }
    }
    resultado.push({ id, ...melhor })
  }
  return resultado.sort((a, b) => b.tamanho - a.tamanho || (a.id < b.id ? -1 : 1))
}

export function porDiaDaSemana(turnos, de, ate) {
  const saida = {}
  for (const t of turnos) {
    if (t.data < de || t.data > ate || t.santaCeia) continue
    for (const id of t.pessoas) {
      saida[id] ??= [0, 0, 0, 0, 0, 0, 0]
      saida[id][dia(t.data)]++
    }
  }
  return saida
}

const arquivo = JSON.parse(readFileSync(ARQ, 'utf8'))
const turnos = turnosVigentes(arquivo)
const seqs = sequencias(turnos, DE, ATE)
const doPeriodo = turnos.filter((t) => t.data >= DE && t.data <= ATE && !t.santaCeia)
const slots = {}
for (const t of doPeriodo) {
  const k = `${DIAS[dia(t.data)]} ${t.tipo}${t.rotulo ? ` ${t.rotulo}` : ''}`
  slots[k] ??= { turnos: 0, pessoas: new Set(), incompletos: 0 }
  slots[k].turnos++
  slots[k].pessoas.add(t.pessoas.length)
  if (t.pessoas.length !== t.capacidade) slots[k].incompletos++
}
const ensaio = (d) => turnos.some((t) => t.data === d && t.rotulo === 'ENSAIO')
let passado = null
if (BACKUP) {
  const antes = turnosVigentes(JSON.parse(readFileSync(BACKUP, 'utf8'))).filter((t) => t.data <= PASSADO_ATE)
  const depois = turnos.filter((t) => t.data <= PASSADO_ATE)
  passado = { ate: PASSADO_ATE, turnosAntes: antes.length, turnosDepois: depois.length, identico: JSON.stringify(antes) === JSON.stringify(depois) }
}
const saida = {
  arquivo: ARQ, periodo: [DE, ATE], turnos: doPeriodo.length,
  vagas: doPeriodo.reduce((s, t) => s + t.capacidade, 0),
  maiorSequencia: seqs[0] ?? null,
  sequencias: seqs.filter((s) => s.tamanho >= 3),
  slots: Object.fromEntries(Object.entries(slots).map(([k, v]) => [k, { turnos: v.turnos, pessoas: [...v.pessoas], incompletos: v.incompletos }])),
  ensaio: { '2027-01-02': ensaio('2027-01-02'), '2027-01-16': ensaio('2027-01-16'), '2027-02-06': ensaio('2027-02-06') },
  porDiaDaSemana: porDiaDaSemana(turnos, DE, ATE),
  passado,
}
if (args.includes('--json')) console.log(JSON.stringify(saida, null, 2))
else {
  console.log(`Período ${DE} → ${ATE}: ${saida.turnos} turnos, ${saida.vagas} vagas`)
  const m = saida.maiorSequencia
  console.log(`Maior sequência no mesmo dia da semana: ${m?.tamanho ?? 0} (${m?.id ?? '-'}, ${m?.dia ?? ''} ${m?.inicio ?? ''} → ${m?.fim ?? ''})`)
  console.log(`Pessoas com 3+ semanas seguidas no mesmo dia: ${saida.sequencias.length}`)
  for (const s of saida.sequencias.slice(0, 10)) console.log(`  · ${s.id}: ${s.tamanho} ${s.dia}s seguidos (${s.inicio} → ${s.fim})`)
  for (const [k, v] of Object.entries(saida.slots)) console.log(`  slot ${k}: ${v.turnos} turnos, pessoas ${v.pessoas.join('/')}, incompletos ${v.incompletos}`)
  console.log(`Ensaio: 02/01 ${saida.ensaio['2027-01-02'] ? 'PRESENTE' : 'ausente'} · 16/01 ${saida.ensaio['2027-01-16'] ? 'presente' : 'AUSENTE'} · 06/02 ${saida.ensaio['2027-02-06'] ? 'presente' : 'AUSENTE'}`)
  if (passado) console.log(`Passado até ${passado.ate}: ${passado.identico ? 'IDÊNTICO' : 'DIFERENTE'} (${passado.turnosAntes} → ${passado.turnosDepois} turnos)`)
}
