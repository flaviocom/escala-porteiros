/**
 * Prova a regra de ENTRADA da área administrativa (PR #18), nas três pontas:
 *
 *   (a) SEM sessão, a página mostra «Área administrativa» e «Enviar código pelo WhatsApp», e NÃO
 *       aparece nenhum campo de token, senha ou chave do motor (medido pelo rótulo E pelo tipo);
 *   (b) COM sessão (simulada, com API fictícia), o painel abre com a aba «Irmãos e lembretes»;
 *   (c) em NENHUM dos dois estados se grava cofre no localStorage.
 *
 * Provar só (a) deixaria passar uma tela que nunca abre o painel. Provar só (b) deixaria passar um
 * painel que guarda o token no navegador. As duas, juntas, fecham o caso.
 */
import { chromium } from 'playwright'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { subirServidor } from './lib/servidor-de-teste.mjs'
import { simularSessaoAdmin } from './_admin-sessao-simulada.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const PORTA = 4292

const checagens = []
const conferir = (nome, ok, detalhe = '') => checagens.push({ nome, ok, detalhe })

console.log('ENTRADA DA ÁREA ADMINISTRATIVA — sem sessão, com sessão, e nada de cofre\n')

const servidor = await subirServidor({ raiz: RAIZ, porta: PORTA, modo: 'preview' })
let navegador
try {
  navegador = await chromium.launch()
  const contexto = await navegador.newContext({ viewport: { width: 1400, height: 1000 } })
  const erros = []

  // ── (a) SEM sessão ───────────────────────────────────────────────────────
  const semSessao = await contexto.newPage()
  semSessao.on('pageerror', (e) => erros.push(e.message))
  await simularSessaoAdmin(semSessao, { autenticado: false })
  await semSessao.goto(servidor.url + '#/admin', { waitUntil: 'networkidle', timeout: 60_000 })
  await semSessao.waitForTimeout(900)

  const textoSem = await semSessao.locator('body').innerText()
  conferir('(a) sem sessão aparece «Área administrativa»', /Área administrativa/.test(textoSem),
    /Área administrativa/.test(textoSem) ? 'título presente' : 'título AUSENTE')
  const botaoCodigo = await semSessao.getByRole('button', { name: /Enviar código pelo WhatsApp/i }).count()
  conferir('(a) sem sessão aparece «Enviar código pelo WhatsApp»', botaoCodigo > 0,
    botaoCodigo > 0 ? 'botão presente' : 'botão AUSENTE')

  // Medido por TIPO e por RÓTULO: o campo de senha de verdade e o de token/chave também são mascarados
  // ou rotulados de outro jeito, então contar só um dos dois esconderia um campo que sobrou.
  const camposSenha = await semSessao.locator('input[type="password"]').count()
  const rotulos = await semSessao.locator('label').allInnerTexts()
  const rotulosProibidos = rotulos.filter((r) => /token|senha|chave/i.test(r))
  conferir('(a) sem sessão NÃO há campo de token, senha ou chave', camposSenha === 0 && rotulosProibidos.length === 0,
    `campos mascarados: ${camposSenha} · rótulos proibidos: ${rotulosProibidos.length}${rotulosProibidos.length ? ' → ' + rotulosProibidos.join(' / ') : ''}`)

  const cofreSem = await semSessao.evaluate(() => Object.keys(localStorage).filter((k) => /cofre/i.test(k)))
  conferir('(c) sem sessão, nada de cofre no localStorage', cofreSem.length === 0,
    cofreSem.length ? `guardou: ${cofreSem.join(', ')}` : 'nenhuma chave de cofre')
  await semSessao.close()

  // ── (b) COM sessão simulada ──────────────────────────────────────────────
  const comSessao = await contexto.newPage()
  comSessao.on('pageerror', (e) => erros.push(e.message))
  await simularSessaoAdmin(comSessao, { autenticado: true })
  await comSessao.goto(servidor.url + '#/admin', { waitUntil: 'networkidle', timeout: 60_000 })
  await comSessao.getByRole('button', { name: /^Sair$/ }).first().waitFor({ timeout: 15_000 }).catch(() => {})
  await comSessao.waitForTimeout(600)

  const textoCom = await comSessao.locator('body').innerText()
  conferir('(b) com sessão o painel abre (botão Sair presente)', (await comSessao.getByRole('button', { name: /^Sair$/ }).count()) > 0,
    /Enviar código pelo WhatsApp/.test(textoCom) ? 'ainda na tela de entrada' : 'painel aberto')
  conferir('(b) com sessão a primeira aba é «Irmãos e lembretes»', /Irmãos e lembretes/.test(textoCom),
    /Irmãos e lembretes/.test(textoCom) ? 'aba presente' : 'aba AUSENTE')
  conferir('(b) com sessão o cadastro fictício carrega', /Cadastro carregado/.test(textoCom),
    /Cadastro carregado/.test(textoCom) ? 'aviso «Cadastro carregado» na tela' : 'cadastro não apareceu')

  const cofreCom = await comSessao.evaluate(() => Object.keys(localStorage).filter((k) => /cofre/i.test(k)))
  conferir('(c) com sessão, nada de cofre no localStorage', cofreCom.length === 0,
    cofreCom.length ? `guardou: ${cofreCom.join(', ')}` : 'nenhuma chave de cofre')

  conferir('nenhum erro de página', erros.length === 0, erros.slice(0, 2).join(' · ') || 'limpo')
  await comSessao.screenshot({ path: join(RAIZ, 'capturas', 'entrar-sem-senha.png'), fullPage: false })
  await comSessao.close()
} finally {
  if (navegador) await navegador.close()
  await servidor.derrubar()
}

console.log('')
for (const c of checagens) console.log(`  ${c.ok ? '✅' : '🔴'} ${c.nome.padEnd(56)} ${c.detalhe}`)
const falhas = checagens.filter((c) => !c.ok)
console.log(`\n  ${checagens.length - falhas.length} de ${checagens.length} checagens aprovadas`)
if (falhas.length) { console.log('\n🔴 A entrada NÃO está como a regra nova manda.'); process.exit(1) }
console.log('\n✅ Sem sessão mostra o código pelo WhatsApp e nenhum campo de segredo; com sessão abre o painel; nada vai para o navegador.')
