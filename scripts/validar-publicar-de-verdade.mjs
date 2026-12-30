/**
 * 📤 O BOTÃO PUBLICAR, APERTADO DE VERDADE — com a rede interceptada na borda.
 *
 * 🔴 POR QUE ESTE ARQUIVO EXISTE. Em 06/08/2026, prestes a divulgar a escala, o dono perguntou se
 * restava alguma entrelinha. Restava esta, e era a última do caminho dele:
 *
 *     **o botão Publicar nunca tinha sido apertado.**
 *
 * Todas as publicações até então — inclusive a escala no ar — saíram do terminal por `git push`. O
 * caminho do painel (token → API do GitHub → grava nas DUAS pastas) tinha 25 testes, todos com o
 * módulo de rede trocado por um dublê. **Nenhum deles apertava o botão.**
 *
 * A diferença importa: teste de módulo prova que a função monta o pedido certo *quando é chamada*.
 * Não prova que a tela chama, nem em que ordem, nem o que ela faz com a resposta, nem o que aparece
 * para quem clicou. Este projeto já registrou essa distância três vezes — a mais cara foi
 * `capacidade: 0`, que passava nas duas réguas e quebrava a tela.
 *
 * ── COMO ELE TESTA SEM TOCAR NO TOKEN DO DONO ────────────────────────────────────────────────────
 *
 * A rede é interceptada em `api.github.com` **dentro do navegador**. Roda o `fetch` de verdade, o
 * base64 de verdade, a sequência de verdade, a tela de verdade — e o único pedaço que não roda é o
 * servidor do GitHub, que é justamente o que ninguém consegue testar.
 *
 * ⚠️ O token usado é um valor **inventado**, obviamente falso, que nunca sai desta máquina. É o
 * mesmo recurso que o portão `segredos` usa para provar que morde. **O token real do dono não é
 * lido, digitado nem tocado em passo nenhum** — esse limite não tem exceção.
 *
 * O que ele prova, medindo o que chegou ao servidor falso:
 *   · o botão dispara a publicação;
 *   · chega `public/dados/blocos.json` **e** `docs/dados/blocos.json` — subir em só uma é o erro que
 *     não avisa, e é a razão de as duas pastas existirem;
 *   · o conteúdo das duas é **idêntico** e é um JSON de escala válido;
 *   · acentos sobrevivem (o base64 é de UTF-8, não de bytes soltos);
 *   · a tela diz que publicou.
 *
 * ── 30/12/2026 · SOL-20261230-35 — O CAMINHO MUDOU, A PROVA ACOMPANHA ─────────────────────────────
 *
 * Desde o PR #18 o administrador entra por código no WhatsApp e publica pelo SERVIDOR do painel
 * (`POST /api/admin/publish`), que grava as duas pastas no GitHub do lado de lá. O cofre de token no
 * navegador só existe fora do endereço oficial. Este validador passou a apertar o botão no caminho
 * que o dono usa: a página é servida no endereço oficial (`porteiros.charmway.com.br`) POR
 * INTERCEPTAÇÃO, com o build local, e as rotas `/api/*` respondem um servidor FALSO. Nenhum pedido
 * sai da máquina, nenhum código é enviado, nenhum aviso é disparado. A gravação nas DUAS pastas é
 * responsabilidade do servidor e é conferida pelo que ele DEVOLVE (os dois caminhos gravados).
 *
 * Uso: node scripts/validar-publicar-de-verdade.mjs
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { subirServidor } from './lib/servidor-de-teste.mjs'
import { simularSessaoAdmin } from './_admin-sessao-simulada.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const PORTA = 4291

/** O endereço oficial do painel — servido aqui por interceptação, com o build local. */
const ORIGEM_ADMIN = 'https://porteiros.charmway.com.br'

const checagens = []
const conferir = (nome, ok, detalhe = '') => checagens.push({ nome, ok, detalhe })

console.log('📤 O BOTÃO PUBLICAR, APERTADO DE VERDADE\n')

const servidor = await subirServidor({ raiz: RAIZ, porta: PORTA, modo: 'preview' })
let navegador
let mensagemPublicacaoFinal = false
/** O que o servidor de publicação gravou (as duas pastas que ele devolve). É sobre isto que as checagens falam. */
const recebido = []
/** O que foi apenas SIMULADO (Testar publicação) — não pode gravar nada. */
const simulados = []

try {
  navegador = await chromium.launch()
  const pagina = await navegador.newPage({ viewport: { width: 1400, height: 1200 } })
  const errosDeConsole = []
  pagina.on('pageerror', (e) => errosDeConsole.push(e.message))

  // ── O ENDEREÇO OFICIAL, servido pelo build local ───────────────────────────────────────────────
  // A rota mais antiga é a mais genérica: o Playwright consulta as rotas da MAIS NOVA para a mais
  // antiga, então as de `/api/*` registradas depois vencem, e esta só serve HTML, JS, CSS e dados.
  await pagina.route(`${ORIGEM_ADMIN}/**`, async (rota) => {
    const u = new URL(rota.request().url())
    if (u.pathname.startsWith('/api/')) return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"erro":"rota não simulada"}' })
    const resposta = await rota.fetch({ url: servidor.url.replace(/\/$/, '') + u.pathname + u.search })
    return rota.fulfill({ response: resposta })
  })
  await simularSessaoAdmin(pagina, { autenticado: true })
  await pagina.route('**/api/admin/publish/status', (rota) => rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, podePublicar: true }) }))
  // ── O SERVIDOR DE PUBLICAÇÃO FALSO. É o que este validador existe para ver. ─────────────────────
  await pagina.route('**/api/admin/publish', async (rota) => {
    const corpo = rota.request().postDataJSON?.() ?? {}
    const caminhos = [`public/dados/${corpo.nome}`, `docs/dados/${corpo.nome}`]
    if (corpo.dryRun) {
      simulados.push(corpo.nome)
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, dryRun: true, arquivosConferidos: 2, commits: [] }) })
    }
    for (const caminho of caminhos) recebido.push({ caminho, mensagem: corpo.descricao, conteudo: JSON.stringify(corpo.conteudo) })
    return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, commits: caminhos.map((caminho) => ({ caminho, sha: 'sha-novo' })) }) })
  })

  let subiu = false
  for (let i = 0; i < 40 && !subiu; i++) {
    try { await pagina.goto(ORIGEM_ADMIN + '/#/admin', { waitUntil: 'networkidle', timeout: 3000 }); subiu = true }
    catch { await pagina.waitForTimeout(500) }
  }
  if (!subiu) throw new Error('o servidor não subiu')
  await pagina.getByRole('button', { name: /^Sair$/ }).first().waitFor({ timeout: 20_000 }).catch(() => {})
  await pagina.waitForTimeout(600)

  const noPainel = (await pagina.getByRole('button', { name: /^Gerar escala/i }).count()) > 0
  conferir('a sessão do administrador (simulada) abriu o painel', noPainel,
    noPainel ? 'entrou no endereço oficial, sem código real' : 'não chegou ao painel')

  // ── Gerar uma escala, que é o que se publica ───────────────────────────────────────────────────
  await pagina.getByRole('button', { name: /^Gerar escala/i }).first().click()
  await pagina.waitForTimeout(900)
  // SOL-20261230-35: a tela única da malha acha cada linha pelo título, não por "Domingo · Manhã".
  await pagina.locator('input[title^="Quantidade de pessoas para todo domingo · Manhã"]').fill('2')
  await pagina.locator('input[title^="Quantidade de pessoas para todo domingo · Noite"]').fill('4')
  // ⚠️ UM MÊS, não dois. Este passo entrou no gate gerando 01/01 → 28/02 e virou o mais lento de
  // todos — o gate deixou de caber numa espera razoável, e gate que ninguém consegue rodar é gate
  // desligado. Um mês exercita exatamente as mesmas peças: o botão, o `fetch`, o base64, a ordem das
  // duas pastas. O que se prova aqui é o CAMINHO, não o tamanho da escala.
  await pagina.locator('input[type="date"]').first().fill('2027-01-01')
  await pagina.locator('input[type="date"]').nth(1).fill('2027-01-31')
  await pagina.waitForTimeout(300)
  await pagina.getByRole('button', { name: /^Gerar escala$/ }).last().click()
  await pagina.getByText(/Piso alcançado|não foi possível cobrir/i).first().waitFor({ timeout: 90_000 }).catch(() => {})
  const gerou = /Piso alcançado|não foi possível cobrir/i.test(await pagina.locator('body').innerText())
  conferir('há escala gerada para publicar (sem isto o resto é vácuo)', gerou, gerou ? 'proposta na tela' : 'NADA foi gerado')

  // ── TESTAR PUBLICAÇÃO (simulação) — não grava nada ───────────────────────────────────────────
  await pagina.getByRole('button', { name: /^Publicar/i }).first().click()
  await pagina.waitForTimeout(900)
  const botaoTestar = pagina.getByRole('button', { name: /Testar publicação/i }).first()
  if (await botaoTestar.count()) {
    await botaoTestar.click()
    await pagina.getByText(/Simulação concluída/i).first().waitFor({ timeout: 15_000 }).catch(() => {})
  }
  const simulouSemGravar = simulados.length > 0 && recebido.length === 0 && (await pagina.getByText(/Simulação concluída/i).count()) > 0
  conferir('🔴 "Testar publicação" só simula: nada é gravado', simulouSemGravar,
    `${simulados.length} arquivo(s) simulado(s) · ${recebido.length} gravação(ões)`)

  // ── O BOTÃO ───────────────────────────────────────────────────────────────────────────────────
  await pagina.getByRole('button', { name: /^Publicar/i }).first().click()
  await pagina.waitForTimeout(900)
  const botaoPublicar = pagina.getByRole('button', { name: /^Publicar$|Publicando/ }).last()
  const habilitado = (await botaoPublicar.count()) > 0 && (await botaoPublicar.isEnabled())
  conferir('🔴 o botão Publicar está HABILITADO com a sessão do administrador', habilitado,
    habilitado ? 'clicável' : 'desabilitado — a permissão de publicar não abriu')
  if (habilitado) {
    let mensagemCancelamento = ''
    pagina.once('dialog', async (dialogo) => {
      if (dialogo.type() !== 'confirm') return dialogo.dismiss()
      mensagemCancelamento = dialogo.message()
      await dialogo.dismiss()
    })
    await botaoPublicar.click()
    await pagina.waitForTimeout(300)
    const cancelamentoSeguro = /confirma publicar/i.test(mensagemCancelamento) && recebido.length === 0
    conferir('🔴 cancelar a confirmação não envia nem grava arquivos', cancelamentoSeguro,
      cancelamentoSeguro ? 'confirmação descartada; servidor recebeu zero pedidos' : `${recebido.length} gravação(ões); diálogo: ${mensagemCancelamento || 'não apareceu'}`)

    let mensagemConfirmacao = ''
    pagina.once('dialog', async (dialogo) => {
      if (dialogo.type() !== 'confirm') return dialogo.dismiss()
      mensagemConfirmacao = dialogo.message()
      await dialogo.accept()
    })
    await botaoPublicar.click()
    const esperados = [
      'public/dados/pessoas.json',
      'docs/dados/pessoas.json',
      'public/dados/blocos.json',
      'docs/dados/blocos.json',
    ]
    const prazo = Date.now() + 15_000
    const concluiu = () => pagina.getByText('O site mostra a escala nova em cerca de um minuto. Ele não saiu do ar em momento nenhum.').count()
    const chegaramTodos = () => esperados.every((caminho) => recebido.some((arquivo) => arquivo.caminho === caminho))
    while (Date.now() < prazo && (!(await concluiu()) || !chegaramTodos())) await pagina.waitForTimeout(100)
    mensagemPublicacaoFinal = (await concluiu()) > 0
    const todosEsperados = chegaramTodos()
    conferir('🔴 confirmar a publicação autoriza a gravação no servidor simulado',
      /confirma publicar/i.test(mensagemConfirmacao) && mensagemPublicacaoFinal && todosEsperados,
      todosEsperados && mensagemPublicacaoFinal
        ? `${esperados.length} gravação(ões) esperadas recebidas e mensagem final exibida`
        : `${recebido.length} gravação(ões); resultado final ${mensagemPublicacaoFinal ? 'exibido' : 'ausente'}; arquivos completos ${todosEsperados ? 'sim' : 'não'}`)
  }

  // ── O QUE CHEGOU DO OUTRO LADO ────────────────────────────────────────────────────────────────
  const caminhos = recebido.map((r) => r.caminho)
  const blocos = recebido.filter((r) => r.caminho.endsWith('dados/blocos.json'))
  conferir('🔴 chegou nas DUAS pastas (subir em só uma é o erro que não avisa)',
    caminhos.some((c) => c.startsWith('public/')) && caminhos.some((c) => c.startsWith('docs/')),
    caminhos.join(' · ') || 'NADA chegou ao servidor')

  const arquivosConfig = recebido.filter((r) => r.caminho.endsWith('dados/config.json'))
  let capacidadesDivergentesGravadas = false
  if (arquivosConfig.length === 2) {
    try {
      const configuracao = JSON.parse(arquivosConfig[0].conteudo)
      const domingo = configuracao.malhaPadrao.regras.filter((regra) => regra.diaSemana === 0)
      capacidadesDivergentesGravadas = domingo.length === 2 &&
        domingo.find((regra) => regra.turnos.includes('MANHA'))?.capacidade === 2 &&
        domingo.find((regra) => regra.turnos.includes('NOITE'))?.capacidade === 4 &&
        arquivosConfig.every((r) => r.conteudo === arquivosConfig[0].conteudo)
    } catch { capacidadesDivergentesGravadas = false }
  }
  conferir('🔴 config.json guarda capacidades distintas para manhã e noite', capacidadesDivergentesGravadas,
    capacidadesDivergentesGravadas ? 'domingo manhã=2 · domingo noite=4 nas duas pastas' : `${arquivosConfig.length} arquivo(s) de configuração recebidos`)

  const iguais = blocos.length === 2 && blocos[0].conteudo === blocos[1].conteudo
  conferir('🔴 o conteúdo das duas pastas é IDÊNTICO', iguais,
    blocos.length === 2 ? (iguais ? `${blocos[0].conteudo.length} caracteres, iguais` : 'DIFERENTES') : `${blocos.length} arquivo(s) de blocos`)

  let turnos = 0
  let jsonOk = false
  if (blocos.length) {
    try {
      const j = JSON.parse(blocos[0].conteudo)
      turnos = (j.blocos ?? []).flatMap((b) => b.turnos ?? []).length
      jsonOk = turnos > 0
    } catch { jsonOk = false }
  }
  conferir('🔴 o que foi gravado é uma escala válida, com turnos', jsonOk, `${turnos} turnos no arquivo`)

  const comAcento = recebido.some((r) => /[áàâãéêíóôõúç]/i.test(r.conteudo))
  conferir('acentos sobreviveram à viagem (JSON em UTF-8)', comAcento,
    comAcento ? 'acentos íntegros' : 'nenhum acento encontrado — suspeito')

  conferir('🔴 a tela mostra o resultado específico da publicação', mensagemPublicacaoFinal,
    mensagemPublicacaoFinal ? 'confirmação final da nova escala' : 'mensagem de conclusão ausente')

  conferir('nenhum erro no console', errosDeConsole.length === 0, errosDeConsole.slice(0, 2).join(' · ') || 'limpo')
} finally {
  await navegador?.close()
  // 🔴 `derrubar`, NÃO `parar`. Escrevi `servidor.parar?.()` em três scripts hoje: o método não
  // existe, o `?.` engoliu em silêncio, e cada execução deixou um servidor vivo. Foi a raiz dos
  // conflitos de porta que atrapalharam a sessão inteira — e, no `vivo:publicar`, do processo que
  // terminava o trabalho com 9 de 9 e **nunca encerrava**, porque o servidor segurava o laço.
  // Encadeamento opcional em cima de nome errado transforma defeito em silêncio.
  await servidor.derrubar()
}

console.log('')
for (const c of checagens) console.log(`  ${c.ok ? '✅' : '🔴'} ${c.nome.padEnd(58)} ${c.detalhe}`)
const falhas = checagens.filter((c) => !c.ok)
console.log(`\n  ${checagens.length - falhas.length} de ${checagens.length} · ${recebido.length} gravação(ões) chegaram ao servidor`)
if (falhas.length) {
  console.log('\n🔴 O caminho que o dono aperta NÃO está provado.')
  process.exit(1)
}
console.log('\n✅ O botão Publicar foi apertado, e as duas pastas receberam a mesma escala.')

// Sem isto o processo fica vivo depois de imprimir o resultado — já aconteceu.
process.exit(0)
