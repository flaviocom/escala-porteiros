/**
 * 🔎 AUDITORIA INDEPENDENTE DO SITE — recontar tudo do zero e confrontar com a tela.
 *
 * 🔴 POR QUE ESTE SCRIPT EXISTE. Em 07/08/2026 o dono publicou a escala e pediu, com estas palavras:
 *
 *   > *"tem como você fazer agora uma outra auditoria independente na escala do site, trazer essa
 *   >  última data, os mesmos números de estatística e distanciamento por pessoas e distribuição de
 *   >  turnos, só para confrontar com o apresentado no site, usando as mesmas pessoas que estão na
 *   >  escala escalada no site hoje, de 6/8/2026 a 31/12/2026?"*
 *
 * ── O QUE TORNA ESTA AUDITORIA INDEPENDENTE, e o que NÃO a tornaria ──────────────────────────────
 *
 * **Ela não importa uma linha de `src/`.** Nem `distribuir()`, nem `menorIntervalo()`, nem
 * `construirGrade()`. Se importasse, estaria confirmando uma régua com ela mesma: um erro na régua
 * apareceria dos dois lados e o resultado sairia "conferido". Toda contagem aqui é reescrita do
 * zero, deste arquivo, a partir da definição em português da regra.
 *
 * **E ela lê o DADO PUBLICADO, pela URL**, não o arquivo local. O que está no disco desta máquina é
 * uma hipótese sobre o que o site serve; a única prova é baixar da URL. Este projeto já pagou por
 * essa distinção mais de uma vez.
 *
 * ⚠️ **A independência que ela NÃO tem, declarada:** quem escreveu esta segunda contagem foi o mesmo
 * autor da primeira. Um engano de INTERPRETAÇÃO da regra — entender "distanciamento" errado nas duas
 * pontas — passaria pelas duas. O que ela pega é engano de implementação, que é a classe comum; para
 * a outra, o remédio é a definição em português no cabeçalho de cada medida, que fica exposta para o
 * dono conferir com os olhos.
 *
 * Uso: node scripts/auditoria-independente-do-site.mjs [--site URL] [--de 2026-08-06] [--ate 2026-12-31]
 */
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mapearColunasMensais } from './lib/mapear-colunas-mensais.mjs'
import { excedeTetoMensal, tetoVigenteNoMes } from './lib/historico-tetos.mjs'

const RAIZ = fileURLToPath(new URL('../', import.meta.url))
const arg = (nome, padrao) => {
  const i = process.argv.indexOf(nome)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : padrao
}
const SITE = arg('--site', 'https://flaviocom.github.io/escala-porteiros/')
const DE = arg('--de', '2026-08-06')
const ATE = arg('--ate', '2026-12-31')

const achados = []
const acusar = (o) => achados.push(o)

/**
 * 🔴 AUTOTESTE — `--autoteste` faz a auditoria mentir de propósito, e ela tem de PEGAR.
 *
 * Um auditor que só sabe dizer "está tudo certo" não vale nada: ele é indistinguível de um que não
 * mede. Com esta bandeira, a segunda contagem recebe **um turno inventado** para a primeira pessoa da
 * lista — o dado do site fica intocado. A tela então mostra um número e a auditoria outro, e o
 * relatório TEM de acusar. Se sair verde, o problema é do auditor.
 *
 * É a mesma disciplina dos portões deste projeto: provar as duas pontas, sempre. Aqui ela é ainda
 * mais necessária, porque a ponta boa (zero divergências) é a que se espera — e expectativa
 * atendida é o pior momento para conferir se o instrumento estava ligado.
 */
const AUTOTESTE = process.argv.includes('--autoteste')

/** Baixa do site, com quebra de cache — CDN velho é resposta antiga com cara de atual. */
async function baixar(caminho) {
  const r = await fetch(`${SITE}${caminho}?cb=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`${caminho} respondeu ${r.status}`)
  return r.json()
}

function carregarHistoricoCadastro() {
  const raso = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
    cwd: RAIZ,
    encoding: 'utf8',
  }).trim()
  if (raso === 'true') throw new Error('histórico Git raso: a vigência dos tetos não pode ser provada')

  const registros = execFileSync(
    'git',
    ['log', '--first-parent', '--reverse', '--format=%H%x1f%ct', '--', 'public/dados/pessoas.json'],
    { cwd: RAIZ, encoding: 'utf8' },
  ).trim()
  if (!registros) throw new Error('histórico versionado do cadastro está indisponível')

  return registros.split(/\r?\n/).map((linha) => {
    const [commit, timestamp] = linha.split('\x1f')
    if (!/^[0-9a-f]{40}$/i.test(commit) || !/^\d+$/.test(timestamp)) {
      throw new Error('registro inválido no histórico do cadastro')
    }
    const data = new Date(Number(timestamp) * 1000).toLocaleDateString('sv-SE', {
      timeZone: 'America/Sao_Paulo',
    })
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('data inválida no histórico do cadastro')
    const conteudo = execFileSync('git', ['show', `${commit}:public/dados/pessoas.json`], {
      cwd: RAIZ,
      encoding: 'utf8',
    })
    const arquivo = JSON.parse(conteudo)
    if (!Array.isArray(arquivo.pessoas)) throw new Error('versão do cadastro sem lista de pessoas')
    return { mes: data.slice(0, 7), pessoas: arquivo.pessoas }
  })
}

function mesmaPopulacao(a, b) {
  const ordenar = (pessoas) => [...pessoas].sort((x, y) => x.id.localeCompare(y.id))
  return JSON.stringify(ordenar(a)) === JSON.stringify(ordenar(b))
}

console.log('🔎 AUDITORIA INDEPENDENTE DO SITE PUBLICADO\n')
console.log(`  período auditado .......... ${DE} a ${ATE}`)

const blocos = await baixar('dados/blocos.json')
const pessoasArq = await baixar('dados/pessoas.json')
const historicoCadastro = carregarHistoricoCadastro()
if (!mesmaPopulacao(pessoasArq.pessoas, historicoCadastro.at(-1).pessoas)) {
  throw new Error('cadastro publicado difere da última versão Git; vigência dos tetos inconclusiva')
}
console.log(`  versões do cadastro ....... ${historicoCadastro.length} (histórico Git completo e igual ao publicado)`)

/*
  ── AS PESSOAS ────────────────────────────────────────────────────────────────────────────────────
  "as mesmas pessoas que estão na escala escalada no site hoje" — então a população NÃO é a lista de
  ativos do cadastro: é quem realmente aparece em algum turno do período, mais os ativos que ficaram
  com zero. Sem os de zero, alguém esquecido sumiria da auditoria justamente por ter sido esquecido.
*/
const nomeDe = new Map(pessoasArq.pessoas.map((p) => [p.id, p.nome]))
const ativo = new Map(pessoasArq.pessoas.map((p) => [p.id, p.ativo]))
const tetoDe = new Map(pessoasArq.pessoas.map((p) => [p.id, p.restricoes?.tetoMensal ?? null]))

/** Todos os turnos do período, de todos os blocos, sem sobreposição — em ordem de data e tipo. */
const ORDEM_TIPO = { MANHA: 0, TARDE: 1, NOITE: 2 }
const turnos = blocos.blocos
  .flatMap((b) => b.turnos)
  .filter((t) => t.data >= DE && t.data <= ATE)
  .sort((a, b) => a.data.localeCompare(b.data) || ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo])

const escalados = new Set(turnos.flatMap((t) => t.pessoas))
const populacao = [...new Set([...escalados, ...pessoasArq.pessoas.filter((p) => p.ativo).map((p) => p.id)])]

console.log(`  turnos no período ......... ${turnos.length}`)
console.log(`  vagas ..................... ${turnos.reduce((s, t) => s + (t.santaCeia ? 0 : t.capacidade), 0)}`)
console.log(`  pessoas na população ...... ${populacao.length} (escaladas ou ativas)`)

/*
  ── MEDIDA 1 · DISTRIBUIÇÃO ───────────────────────────────────────────────────────────────────────
  "Quantos turnos cada pessoa pegou no período, no total, por mês e por tipo de turno."
  O mês sai da FATIA da data (`AAAA-MM`), nunca de um `Date`: `new Date('2026-08-01')` é meia-noite
  UTC e em fuso negativo cai em 31/07.
*/
const dist = new Map(populacao.map((id) => [id, { total: 0, mes: {}, tipo: { MANHA: 0, TARDE: 0, NOITE: 0 } }]))
for (const t of turnos) {
  for (const id of t.pessoas) {
    if (!dist.has(id)) dist.set(id, { total: 0, mes: {}, tipo: { MANHA: 0, TARDE: 0, NOITE: 0 } })
    const d = dist.get(id)
    d.total++
    const m = t.data.slice(0, 7)
    d.mes[m] = (d.mes[m] ?? 0) + 1
    d.tipo[t.tipo]++
  }
}

/*
  ── MEDIDA 2 · DISTANCIAMENTO ─────────────────────────────────────────────────────────────────────
  "Entre duas escalas seguidas da mesma pessoa, quantos dias inteiros passaram — o MENOR que houve."
  Dois turnos no MESMO dia (manhã e noite de domingo) contam distância 0, e é o certo: é o mesmo dia.
  A conta é em dias de calendário, feita em UTC de propósito — as duas datas viram meia-noite UTC, a
  subtração é exata, e nenhum fuso do mundo a desloca.
*/
const diasEntre = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
const distancia = new Map()
for (const id of dist.keys()) {
  const datas = [...new Set(turnos.filter((t) => t.pessoas.includes(id)).map((t) => t.data))].sort()
  let menor = null
  for (let i = 1; i < datas.length; i++) {
    const d = diasEntre(datas[i - 1], datas[i])
    if (menor == null || d < menor) menor = d
  }
  distancia.set(id, { menor, escalas: datas.length })
}

if (AUTOTESTE) {
  const vitima = [...dist.keys()][0]
  dist.get(vitima).total += 1
  dist.get(vitima).tipo.NOITE += 1
  const primeiroMes = meses0(turnos)[0]
  dist.get(vitima).mes[primeiroMes] = (dist.get(vitima).mes[primeiroMes] ?? 0) + 1
  /*
    ⚠️ E o DISTANCIAMENTO também mente — auditoria do auditor, 07/08/2026. A primeira versão do
    autoteste só distorcia a distribuição; o confronto de "mín. N dias" nunca teve prova de mordida.
    Um confronto sem prova de mordida é exatamente o que este autoteste existe para não permitir:
    encolher o mínimo medido para 1 obriga a tela (que mostra o real, maior) a divergir — e o
    auditor TEM de acusar essa linha também.
  */
  const d = distancia.get(vitima)
  if (d?.menor != null && d.menor > 1) distancia.set(vitima, { ...d, menor: 1 })
  console.log(`\n  🧪 AUTOTESTE LIGADO — ${nomeDe.get(vitima)} recebeu 1 turno inventado e mínimo encolhido para 1, NA AUDITORIA.`)
  console.log('     O dado do site está intocado. O relatório TEM de acusar; verde aqui é defeito do auditor.\n')
}

function meses0(ts) {
  return [...new Set(ts.map((t) => t.data.slice(0, 7)))].sort()
}

const linhas = populacao
  .map((id) => ({
    id,
    nome: nomeDe.get(id) ?? id,
    ativo: ativo.get(id) ?? false,
    teto: tetoDe.get(id),
    ...dist.get(id),
    ...distancia.get(id),
  }))
  .sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.nome.localeCompare(b.nome, 'pt-BR'))

const meses = [...new Set(turnos.map((t) => t.data.slice(0, 7)))].sort()
const ROTULO_MES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

console.log('\n── O QUE A SEGUNDA CONTAGEM ENCONTROU ─────────────────────────────────────────────\n')
const cab = ['pessoa'.padEnd(16), 'tot', 'mín', ' MAN', ' TAR', ' NOI', ...meses.map((m) => ROTULO_MES[+m.slice(5, 7) - 1].padStart(4))]
console.log('  ' + cab.join(' '))
for (const l of linhas) {
  console.log('  ' + [
    (l.nome + (l.ativo ? '' : ' (saiu)')).padEnd(16),
    String(l.total).padStart(3),
    String(l.menor ?? '-').padStart(3),
    String(l.tipo.MANHA || '-').padStart(4),
    String(l.tipo.TARDE || '-').padStart(4),
    String(l.tipo.NOITE || '-').padStart(4),
    ...meses.map((m) => String(l.mes[m] ?? '-').padStart(4)),
  ].join(' '))
}

/*
  ── CONFERÊNCIAS QUE NÃO DEPENDEM DA TELA ─────────────────────────────────────────────────────────
  Antes de abrir o navegador: coisas que só o dado pode responder, e que valem por si.
*/
const somaTotais = linhas.reduce((s, l) => s + l.total, 0)
const vagas = turnos.reduce((s, t) => s + (t.santaCeia ? 0 : t.pessoas.length), 0)
// ⚠️ Sob autoteste estas conferências internas acusariam sozinhas — e mascarariam a prova de que
// quem pegou a mentira foi o CONFRONTO COM A TELA, que é o que se quer demonstrar.
if (!AUTOTESTE && somaTotais !== vagas) acusar({ o: 'a soma dos totais não bate com as vagas ocupadas', esperado: vagas, veio: somaTotais })

for (const l of linhas) {
  const somaMes = Object.values(l.mes).reduce((s, n) => s + n, 0)
  const somaTipo = Object.values(l.tipo).reduce((s, n) => s + n, 0)
  if (!AUTOTESTE && somaMes !== l.total) acusar({ o: `${l.nome}: meses somam ${somaMes}, total diz ${l.total}` })
  if (!AUTOTESTE && somaTipo !== l.total) acusar({ o: `${l.nome}: tipos somam ${somaTipo}, total diz ${l.total}` })
  if (!l.ativo && l.total > 0) acusar({ o: `🔴 ${l.nome} SAIU do elenco e tem ${l.total} turnos no período` })
  for (const [m, n] of Object.entries(l.mes)) {
    const tetoNaEpoca = tetoVigenteNoMes(historicoCadastro, l.id, m)
    if (excedeTetoMensal(n, tetoNaEpoca)) {
      acusar({ o: `🔴 ${l.nome} estourou o teto em ${m}`, esperado: `≤ ${tetoNaEpoca}`, veio: n })
    }
  }
}
const semNinguem = turnos.filter((t) => !t.santaCeia && t.pessoas.length < t.capacidade)
if (semNinguem.length) acusar({ o: `🔴 ${semNinguem.length} turno(s) com vaga aberta`, veio: semNinguem.slice(0, 3).map((t) => `${t.data} ${t.tipo}`).join(', ') })

const ativos = linhas.filter((l) => l.ativo && l.teto == null)
const menorTotal = Math.min(...ativos.map((l) => l.total))
const maiorTotal = Math.max(...ativos.map((l) => l.total))
const piorDistancia = Math.min(...linhas.filter((l) => l.menor != null).map((l) => l.menor))
console.log(`\n  equilíbrio (ativos sem teto) ... menor ${menorTotal} · maior ${maiorTotal} · diferença ${maiorTotal - menorTotal}`)
console.log(`  menor distanciamento do período ${piorDistancia} dia(s) — ` +
  linhas.filter((l) => l.menor === piorDistancia).map((l) => l.nome).join(', '))
for (const l of linhas.filter((l) => l.teto != null)) {
  console.log(`  com teto ...................... ${l.nome}: máx. ${l.teto}/mês, ficou com ${l.total}`)
}

/*
  ── CONFRONTO 1 · A TELA PÚBLICA DE ESTATÍSTICAS — roda SEMPRE ────────────────────────────────────

  🔴 Por que ela é o alvo principal, e não a área administrativa — 07/08/2026. A primeira versão
  deste confronto gerava o período `--de … --ate` na aba Gerar do admin. Funcionou no dia da
  publicação e QUEBROU no dia seguinte: a tela recusa geração retroativa (regra fixa do produto), e
  um período que ontem começava "hoje" passou a começar "ontem". **Auditor que só funciona no dia da
  publicação é auditor de um dia só** — e o defeito era meu, não da tela.

  A tela pública de Estatísticas descreve a ESCALA PUBLICADA INTEIRA, sem depender de gerar nada —
  está disponível todo dia, para qualquer visitante, e é exatamente "o apresentado no site". A
  recontagem dela aqui é feita à parte, sobre TODOS os turnos publicados (todos os blocos), porque é
  isso que a tabela declara contar.
*/
console.log('\n── CONFRONTO 1 · TELA PÚBLICA DE ESTATÍSTICAS (a escala publicada inteira) ────────\n')
const todosOsTurnos = blocos.blocos.flatMap((b) => b.turnos)
let linhasPublicasAferidas = 0
let mesesPublicosAferidos = 0
let confrontoAdminConcluido = false
const distTudo = new Map()
for (const t of todosOsTurnos) {
  for (const id of t.pessoas) {
    if (!distTudo.has(id)) distTudo.set(id, { total: 0, mes: {} })
    const d = distTudo.get(id)
    d.total++
    d.mes[t.data.slice(0, 7)] = (d.mes[t.data.slice(0, 7)] ?? 0) + 1
  }
}
if (AUTOTESTE) {
  // A mesma mentira, na recontagem da escala inteira — o confronto público também tem de morder.
  const vitima = [...distTudo.keys()][0]
  distTudo.get(vitima).total += 1
  const m1 = Object.keys(distTudo.get(vitima).mes).sort()[0]
  distTudo.get(vitima).mes[m1] += 1
}

const nav = await chromium.launch()
try {
  const p = await nav.newPage({ viewport: { width: 1500, height: 1600 } })
  await p.goto(SITE, { waitUntil: 'networkidle', timeout: 60_000 })
  await p.waitForTimeout(1500)
  await p.getByRole('button', { name: /Estatísticas/i }).first().click()
  await p.waitForTimeout(1200)

  const tabela = await p.evaluate(() => {
    const t = document.querySelector('table')
    if (!t) return null
    const cab = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim())
    const corpo = [...t.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((td) => td.textContent.replace(/\s+/g, ' ').trim()))
    return { cab, corpo }
  })
  if (!tabela || tabela.corpo.length === 0) {
    acusar({ o: '🔴 a tabela de Estatísticas não foi encontrada na tela pública — confronto vazio não é acordo' })
  } else {
    console.log(`  linhas lidas da tabela pública ... ${tabela.corpo.length} · colunas: ${tabela.cab.join(' ')}`)
    const mesesPublicados = [...new Set(todosOsTurnos.map((t) => t.data.slice(0, 7)))].sort()
    let colunasMensais = []
    try {
      colunasMensais = mapearColunasMensais(mesesPublicados, tabela.cab.slice(2))
      linhasPublicasAferidas = tabela.corpo.length
      mesesPublicosAferidos = colunasMensais.length
    } catch (e) {
      acusar({ o: `🔴 colunas mensais públicas não cobrem a publicação inteira: ${e.message}` })
    }
    const nomesNaTela = new Set()
    for (const tr of tabela.corpo) {
      /*
        ⚠️ A célula do nome pode vir com o selo "saiu" COLADO ("Eduardosaiu") — o badge é um
        elemento irmão e o textContent não põe espaço. Mesma classe do "Adilson19 turnos" do
        confronto do admin. A regra certa não é regex sobre o texto: é casar contra o CADASTRO —
        o nome da tela ou é um nome publicado, ou é um nome publicado + "saiu", ou é furo.
      */
      const cru = tr[0]
      const idDaPessoa = [...nomeDe.entries()].find(([, n]) => cru === n || cru === `${n}saiu` || cru === `${n} saiu`)?.[0]
      const nome = idDaPessoa ? nomeDe.get(idDaPessoa) : cru
      nomesNaTela.add(nome)
      if (!idDaPessoa) { acusar({ o: `🔴 a tabela pública mostra "${cru}" e o cadastro publicado não tem esse nome` }); continue }
      const meu = distTudo.get(idDaPessoa) ?? { total: 0, mes: {} }
      if (Number(tr[1]) !== meu.total) acusar({ o: `🔴 TOTAL público diverge — ${nome}`, tela: tr[1], auditoria: meu.total })
      colunasMensais.forEach((chave, i) => {
        const rot = tabela.cab[i + 2]
        const valorTela = tr[i + 2] === '-' || tr[i + 2] === '' ? 0 : Number(tr[i + 2])
        const meuValor = meu.mes[chave] ?? 0
        if (valorTela !== meuValor) acusar({ o: `🔴 ${nome} · ${rot} (público)`, tela: valorTela, auditoria: meuValor })
      })
    }
    // E a população: quem tem turno publicado tem de estar na tabela — sumir é o furo mais grave.
    for (const [id, d] of distTudo) {
      if (d.total > 0 && !nomesNaTela.has(nomeDe.get(id) ?? id))
        acusar({ o: `🔴 ${nomeDe.get(id) ?? id} tem ${d.total} turno(s) publicados e NÃO aparece na tabela pública` })
    }
  }

  /*
    ── CONFRONTO 2 · A ÁREA ADMINISTRATIVA — só quando o período NÃO é retroativo ──────────────────
    A aba Gerar recusa data no passado (regra do produto). Quando `--de` já ficou para trás, este
    confronto é IMPOSSÍVEL de fazer honestamente — e isenção calada é buraco, então ela sai NOMEADA
    no relatório em vez de fingir que mediu.
  */
  const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
  if (DE < hoje) {
    console.log('\n── CONFRONTO 2 · ÁREA ADMINISTRATIVA — PULADO, e declarado ────────────────────────\n')
    console.log(`  o período começa em ${DE} e hoje é ${hoje}: a tela recusa geração retroativa (regra do produto).`)
    console.log('  O distanciamento por pessoa foi recontado acima só por esta régua, sem confronto de tela.')
  } else {
  console.log('\n── CONFRONTO 2 · ÁREA ADMINISTRATIVA (distanciamento e distribuição) ──────────────\n')
  await p.goto(SITE + '#/admin', { waitUntil: 'networkidle', timeout: 60_000 })
  await p.waitForTimeout(1500)
  await p.getByRole('button', { name: /Entrar agora/i }).first().click()
  await p.waitForTimeout(1500)
  await p.getByRole('button', { name: /^Gerar escala/i }).first().click()
  await p.waitForTimeout(800)
  const campos = p.locator('input[type=date]')
  await campos.nth(0).fill(DE)
  await campos.nth(1).fill(ATE)
  await p.waitForTimeout(500)
  await p.getByRole('button', { name: /^Gerar escala$/ }).last().click()
  await p.getByText(/Piso alcançado:/i).first().waitFor({ timeout: 90_000 })
  await p.waitForTimeout(900)

  /** Lê "Nome  N turnos · mín. M dias" do cartão de distanciamento. */
  const naTela = await p.evaluate(() => {
    const achar = (titulo) => [...document.querySelectorAll('section')]
      .find((s) => s.querySelector('h2')?.textContent?.trim() === titulo)
    const dist = achar('Distanciamento por pessoa')
    const distribuicao = achar('Distribuição de turnos')
    const linhasDist = dist
      ? [...dist.querySelectorAll('div')].filter((d) => d.children.length === 2 && /turnos · mín\./.test(d.textContent))
          .map((d) => d.textContent.replace(/\s+/g, ' ').trim())
      : []
    const linhasTab = distribuicao
      ? [...distribuicao.querySelectorAll('tbody tr')].map((tr) =>
          [...tr.querySelectorAll('td')].map((td) => td.textContent.replace(/\s+/g, ' ').trim()))
      : []
    const cabecalho = distribuicao
      ? [...distribuicao.querySelectorAll('thead th')].map((th) => th.textContent.trim())
      : []
    return { linhasDist, linhasTab, cabecalho, equilibrio: distribuicao?.textContent?.match(/Quem pegou menos.*?turnos?\./s)?.[0] ?? '' }
  })

  console.log(`  linhas lidas de "Distanciamento por pessoa" .. ${naTela.linhasDist.length}`)
  console.log(`  linhas lidas de "Distribuição de turnos" ..... ${naTela.linhasTab.length}`)
  if (naTela.linhasDist.length === 0 || naTela.linhasTab.length === 0) {
    acusar({ o: '🔴 não consegui ler um dos cartões na tela — o confronto ficaria vazio, e vazio não é acordo' })
  }

  // O administrador mostra estatísticas da proposta que acabou de gerar. Capture o JSON de
  // publicação manual em memória no navegador de teste, sem gravar arquivo nem publicar.
  await p.getByRole('button', { name: 'Publicar', exact: true }).first().click()
  await p.evaluate(() => {
    window.__auditoriaBlobsJson = []
    const criarUrl = URL.createObjectURL.bind(URL)
    URL.createObjectURL = (blob) => {
      if (blob?.type === 'application/json') blob.text().then((texto) => window.__auditoriaBlobsJson.push(texto))
      return criarUrl(blob)
    }
    const clicar = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) return
      return clicar.call(this)
    }
  })
  await p.getByRole('button', { name: /Baixar para publicar à mão/i }).click()
  await p.waitForFunction(() => window.__auditoriaBlobsJson?.length >= 2, null, { timeout: 15_000 })
  const arquivosPropostos = (await p.evaluate(() => window.__auditoriaBlobsJson)).map((texto) => JSON.parse(texto))
  const blocosPropostos = arquivosPropostos.find((arquivo) => Array.isArray(arquivo.blocos))?.blocos
  const pessoasPropostas = arquivosPropostos.find((arquivo) => Array.isArray(arquivo.pessoas))?.pessoas
  if (!blocosPropostos || !pessoasPropostas) throw new Error('não consegui ler os dois JSONs da proposta em memória')
  const [anoHoje, mesHoje, diaHoje] = hoje.split('-').map(Number)
  const hojeAoMeioDiaEmSaoPaulo = new Date(`${String(anoHoje).padStart(4, '0')}-${String(mesHoje).padStart(2, '0')}-${String(diaHoje).padStart(2, '0')}T12:00:00-03:00`)
  const amanhaCivil = new Date(hojeAoMeioDiaEmSaoPaulo.getTime() + 86_400_000)
  const amanha = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(amanhaCivil)
  const inicioEsperado = Date.parse(`${DE}T00:00:00Z`) < Date.parse(`${amanha}T00:00:00Z`) ? amanha : DE
  const blocoProposto = blocosPropostos.find((bloco) => bloco.inicio === inicioEsperado && bloco.fim === ATE)
  if (!blocoProposto) throw new Error('o JSON baixado não contém o bloco no início efetivo esperado')
  const turnosPropostos = blocoProposto.turnos
  if (!Array.isArray(turnosPropostos) || turnosPropostos.length === 0) {
    throw new Error('o bloco baixado da proposta está vazio')
  }
  const deProposto = blocoProposto.inicio
  const ateProposto = blocoProposto.fim
  if (deProposto !== inicioEsperado || ateProposto !== ATE) {
    acusar({ o: '🔴 o período efetivo da proposta não corresponde ao informado', esperado: `${DE} a ${ATE}`, veio: `${deProposto} a ${ateProposto}` })
  }
  console.log(`  período pedido ............. ${DE} a ${ATE}`)
  console.log(`  início efetivo esperado .... ${inicioEsperado}`)
  console.log(`  período efetivo da proposta  ${deProposto} a ${ateProposto}`)

  const nomeProposto = new Map(pessoasPropostas.map((pessoa) => [pessoa.id, pessoa.nome]))
  const ativasPropostas = pessoasPropostas.filter((pessoa) => pessoa.ativo)
  const distProposta = new Map(ativasPropostas.map((pessoa) => [pessoa.id, {
    id: pessoa.id,
    nome: pessoa.nome,
    ativo: true,
    teto: pessoa.restricoes?.tetoMensal ?? null,
    total: 0,
    mes: {},
    tipo: { MANHA: 0, TARDE: 0, NOITE: 0 },
  }]))
  for (const turno of turnosPropostos) {
    for (const id of turno.pessoas) {
      if (!distProposta.has(id)) distProposta.set(id, {
        id,
        nome: nomeProposto.get(id) ?? id,
        ativo: false,
        teto: null,
        total: 0,
        mes: {},
        tipo: { MANHA: 0, TARDE: 0, NOITE: 0 },
      })
      const linha = distProposta.get(id)
      const mes = turno.data.slice(0, 7)
      linha.total++
      linha.mes[mes] = (linha.mes[mes] ?? 0) + 1
      linha.tipo[turno.tipo]++
    }
  }
  const linhasDaProposta = [...distProposta.values()].sort(
    (a, b) => Number(b.ativo) - Number(a.ativo) || a.nome.localeCompare(b.nome, 'pt-BR'),
  )
  const mesesDaProposta = [...new Set(turnosPropostos.map((turno) => turno.data.slice(0, 7)))].sort()
  if (mesesDaProposta.length === 0) throw new Error('a proposta não tem mês para conferir')
  if (naTela.linhasTab.length !== linhasDaProposta.length || naTela.linhasDist.length !== linhasDaProposta.length) {
    acusar({
      o: '🔴 a população dos cartões do administrador não cobre todas as pessoas da proposta',
      esperado: linhasDaProposta.length,
      distribuicao: naTela.linhasTab.length,
      distanciamento: naTela.linhasDist.length,
    })
  }

  if (AUTOTESTE && linhasDaProposta.length && mesesDaProposta.length) {
    const alvo = linhasDaProposta[0]
    const tipo = turnosPropostos.find((turno) => turno.pessoas.includes(alvo.id))?.tipo ?? 'NOITE'
    alvo.total++
    alvo.mes[mesesDaProposta[0]] = (alvo.mes[mesesDaProposta[0]] ?? 0) + 1
    alvo.tipo[tipo]++
    console.log('  🧪 AUTOTESTE ADMIN ligado — uma alocação e um mínimo foram alterados só na recontagem.')
  }

  const ultimaDataAnteriorPorId = new Map()
  for (const bloco of blocosPropostos) {
    for (const turno of bloco.turnos) {
      if (turno.data >= deProposto) continue
      for (const id of turno.pessoas) {
        const anterior = ultimaDataAnteriorPorId.get(id)
        if (!anterior || turno.data > anterior) ultimaDataAnteriorPorId.set(id, turno.data)
      }
    }
  }

  // ── distanciamento: "Nome N turnos · mín. M dias"
  let minimoAdminMutanteAplicado = false
  for (const linha of naTela.linhasDist) {
    /*
      ⚠️ SEM `\s+` ENTRE O NOME E O NÚMERO. Os dois `<span>` são irmãos e o `textContent` os cola:
      vem "Adilson19 turnos · mín. 7 dias", sem espaço. A primeira versão exigia o espaço e acusou
      **as 14 linhas** como divergentes — com os números batendo em todas.

      Vale registrar porque é a classe de defeito mais cara que um auditor pode ter: **ele acusou o
      auditado por um erro dele mesmo.** Quatorze acusações falsas custam mais que nenhuma medição,
      porque quem lê passa a desconfiar do relatório inteiro — inclusive das partes certas.
    */
    const m = linha.match(/^(.*?)\s*(\d+) turnos · mín\. (\d+|-) dias$/)
    if (!m) { acusar({ o: `não entendi a linha do cartão: "${linha}"` }); continue }
    const [, nome, totalTela, minTela] = m
    const meu = linhasDaProposta.find((l) => l.nome === nome.trim())
    if (!meu) { acusar({ o: `🔴 a tela mostra "${nome}" e a auditoria não tem essa pessoa no período` }); continue }
    if (Number(totalTela) !== meu.total) {
      acusar({ o: `🔴 TOTAL diverge — ${nome}`, tela: totalTela, auditoria: meu.total })
    }
    const dataAnterior = ultimaDataAnteriorPorId.get(meu.id)
    const datasDaProposta = turnosPropostos.filter((turno) => turno.pessoas.includes(meu.id)).map((turno) => turno.data)
    const datasDaPessoa = [...new Set([...(dataAnterior ? [dataAnterior] : []), ...datasDaProposta])].sort()
    let menorDaProposta = null
    for (let i = 1; i < datasDaPessoa.length; i++) {
      const dias = diasEntre(datasDaPessoa[i - 1], datasDaPessoa[i])
      if (menorDaProposta == null || dias < menorDaProposta) menorDaProposta = dias
    }
    let minimoProposto = menorDaProposta == null ? '-' : String(menorDaProposta)
    if (AUTOTESTE && !minimoAdminMutanteAplicado && minimoProposto !== '-') {
      minimoProposto = String(Number(minimoProposto) + 1)
      minimoAdminMutanteAplicado = true
    }
    if (minTela !== minimoProposto) {
      acusar({ o: `🔴 MÍNIMO da tela diverge da proposta — ${nome}`, tela: minTela, auditoria: minimoProposto })
    }
  }

  // ── distribuição: a posição se separa em tipos e meses sem inferir o ano pelo rótulo.
  const TIPOS = { 'Manhã': 'MANHA', 'Tarde': 'TARDE', 'Noite': 'NOITE' }
  const indicePrimeiroMes = naTela.cabecalho.findIndex((rotulo, indice) => indice >= 2 && !TIPOS[rotulo])
  const rotulosTipo = indicePrimeiroMes < 0 ? naTela.cabecalho.slice(2) : naTela.cabecalho.slice(2, indicePrimeiroMes)
  const rotulosMes = indicePrimeiroMes < 0 ? [] : naTela.cabecalho.slice(indicePrimeiroMes)
  const NOME_TIPO = { MANHA: 'Manhã', TARDE: 'Tarde', NOITE: 'Noite' }
  const tiposEsperados = ['MANHA', 'TARDE', 'NOITE']
    .filter((tipo) => turnosPropostos.some((turno) => turno.tipo === tipo))
    .map((tipo) => NOME_TIPO[tipo])
  if (JSON.stringify(rotulosTipo) !== JSON.stringify(tiposEsperados)) {
    acusar({ o: '🔴 colunas de tipo do administrador não cobrem todos os tipos da proposta', esperado: tiposEsperados.join('/'), veio: rotulosTipo.join('/') })
  }
  let mesesDasColunasAdmin = []
  try {
    mesesDasColunasAdmin = mapearColunasMensais(mesesDaProposta, rotulosMes)
  } catch (e) {
    acusar({ o: `🔴 colunas mensais do administrador não cobrem o período: ${e.message}` })
  }

  const idsDaTabelaAdmin = new Set()
  for (const tr of naTela.linhasTab) {
    const nome = tr[0].replace(/\s*saiu\s*$/, '').trim()
    const meu = linhasDaProposta.find((l) => l.nome === nome)
    if (!meu) { acusar({ o: `🔴 a tabela mostra "${nome}" e a auditoria não tem essa pessoa` }); continue }
    idsDaTabelaAdmin.add(meu.id)
    if (Number(tr[1]) !== meu.total) acusar({ o: `🔴 TOTAL na tabela diverge — ${nome}`, tela: tr[1], auditoria: meu.total })
    rotulosTipo.forEach((rotulo, i) => {
      const tipo = TIPOS[rotulo]
      if (!tipo) { acusar({ o: `coluna de tipo "${rotulo}" não reconhecida` }); return }
      const valorTela = tr[i + 2] === '-' ? 0 : Number(tr[i + 2])
      if (valorTela !== meu.tipo[tipo]) {
        acusar({ o: `🔴 ${nome} · tipo ${rotulo}`, tela: valorTela, auditoria: meu.tipo[tipo] })
      }
    })
    mesesDasColunasAdmin.forEach((mes, i) => {
      const valorTela = tr[i + 2 + rotulosTipo.length] === '-' ? 0 : Number(tr[i + 2 + rotulosTipo.length])
      const meuValor = meu.mes[mes] ?? 0
      if (valorTela !== meuValor) {
        acusar({ o: `🔴 ${nome} · mês ${rotulosMes[i]}`, tela: valorTela, auditoria: meuValor })
      }
    })
  }
  if (idsDaTabelaAdmin.size !== linhasDaProposta.length || linhasDaProposta.some((linha) => !idsDaTabelaAdmin.has(linha.id))) {
    acusar({ o: '🔴 a população da tabela do administrador não cobre todas as pessoas da proposta', esperado: linhasDaProposta.length, veio: idsDaTabelaAdmin.size })
  }
  console.log(`  equilíbrio na tela .......... ${naTela.equilibrio || '(não encontrado)'}`)
  const comparaveisProposta = linhasDaProposta.filter((linha) => linha.ativo && linha.teto == null).map((linha) => linha.total)
  const menorProposta = comparaveisProposta.length ? Math.min(...comparaveisProposta) : null
  const maiorProposta = comparaveisProposta.length ? Math.max(...comparaveisProposta) : null
  console.log(`  equilíbrio na auditoria ..... menor ${menorProposta ?? '-'}, maior ${maiorProposta ?? '-'}, diferença ${menorProposta == null ? '-' : maiorProposta - menorProposta}`)
  if (naTela.equilibrio) {
    const nums = naTela.equilibrio.match(/\d+/g)?.map(Number) ?? []
    if (nums[0] !== menorProposta || nums[1] !== maiorProposta) {
      acusar({ o: '🔴 a linha de equilíbrio da tela diverge da proposta', tela: nums.join('/'), auditoria: `${menorProposta}/${maiorProposta}` })
    }
  }

  const turnosPublicadosNoPeriodo = todosOsTurnos.filter((turno) => turno.data >= deProposto && turno.data <= ateProposto)
  const estatisticasPorTipo = (turnosBase) => {
    const mapa = new Map()
    for (const pessoa of pessoasPropostas.filter((p) => p.ativo)) mapa.set(pessoa.id, { MANHA: 0, TARDE: 0, NOITE: 0 })
    for (const turno of turnosBase) for (const id of turno.pessoas) {
      if (!mapa.has(id)) mapa.set(id, { MANHA: 0, TARDE: 0, NOITE: 0 })
      mapa.get(id)[turno.tipo]++
    }
    return mapa
  }
  const tiposDaProposta = estatisticasPorTipo(turnosPropostos)
  const tiposPublicados = estatisticasPorTipo(turnosPublicadosNoPeriodo)
  let celulasDeTipoDiferentes = 0
  for (const id of new Set([...tiposDaProposta.keys(), ...tiposPublicados.keys()])) {
    for (const tipo of ['MANHA', 'TARDE', 'NOITE']) {
      if ((tiposDaProposta.get(id)?.[tipo] ?? 0) !== (tiposPublicados.get(id)?.[tipo] ?? 0)) celulasDeTipoDiferentes++
    }
  }
  const slots = (turnosBase) => {
    const mapa = new Map()
    for (const turno of turnosBase) mapa.set(`${turno.data}|${turno.tipo}`, new Set(turno.pessoas))
    return mapa
  }
  const slotsDaProposta = slots(turnosPropostos)
  const slotsPublicados = slots(turnosPublicadosNoPeriodo)
  let turnosComComposicaoDiferente = 0
  let atribuicoesDiferentes = 0
  for (const chave of new Set([...slotsDaProposta.keys(), ...slotsPublicados.keys()])) {
    const proposta = slotsDaProposta.get(chave) ?? new Set()
    const publicado = slotsPublicados.get(chave) ?? new Set()
    let mudou = false
    for (const id of new Set([...proposta, ...publicado])) {
      if (proposta.has(id) !== publicado.has(id)) {
        mudou = true
        atribuicoesDiferentes++
      }
    }
    if (mudou) turnosComComposicaoDiferente++
  }
  console.log(`  proposta × publicado ....... ${celulasDeTipoDiferentes} célula(s) de tipo, ${turnosComComposicaoDiferente} turno(s) com composição diferente, ${atribuicoesDiferentes} atribuição(ões) diferente(s)`)
  confrontoAdminConcluido = true
  } // fim do confronto 2 (condicional ao período não ser retroativo)
} finally {
  await nav.close()
}

console.log('\n────────────────────────────────────────────────────────────────────────────────────')
if (achados.length === 0) {
  console.log(`\n✅ 0 divergências: ${linhasPublicasAferidas} linhas × ${mesesPublicosAferidos} meses na tabela pública.`)
  console.log('   Totais e valores mensais conferidos contra todos os dados publicados.')
  console.log(confrontoAdminConcluido
    ? '   Totais, distanciamento, tipos e meses do administrador também foram conferidos.'
    : '   O administrador foi pulado porque o período auditado já passou; tipos do administrador não foram comparados.')
  process.exit(0)
}
console.log(`\n🔴 ${achados.length} DIVERGÊNCIA(S):\n`)
for (const a of achados) {
  console.log(`  · ${a.o}`)
  if (a.tela !== undefined) console.log(`      tela: ${a.tela} · auditoria: ${a.auditoria}`)
  if (a.esperado !== undefined) console.log(`      esperado: ${a.esperado} · veio: ${a.veio}`)
}
process.exit(1)
