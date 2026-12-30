/**
 * VALIDAÇÃO AO VIVO DA ÁREA ADMINISTRATIVA (regra de entrada do PR #18).
 *
 * Confere o que só o navegador prova:
 *   • sem sessão, a engrenagem leva à tela «Área administrativa» com «Enviar código pelo WhatsApp»,
 *     e NÃO aparece nenhum campo de token, senha ou chave do motor;
 *   • nada de cofre é gravado no localStorage;
 *   • com sessão (simulada, com API fictícia), o painel abre com a aba «Irmãos e lembretes».
 *
 * ⚠️ A sessão, o cadastro e as pessoas são de MENTIRA (`_admin-sessao-simulada.mjs`). Este script
 * nunca publica nada e nunca toca em credencial de verdade.
 *
 * O cofre cifrado com senha foi REMOVIDO do produto. A checagem antiga que o testava provava só a
 * API WebCrypto do navegador, não o produto; saiu junto com o cofre, e o caso que a substitui
 * está acima (nada de cofre no localStorage).
 *
 * Uso: node scripts/validar-admin.mjs [url]
 * Com URL, mede o endereço dado SEM simular sessão (só a tela pública e a tela de entrada).
 */
import { chromium } from 'playwright'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { subirServidor } from './lib/servidor-de-teste.mjs'
import { simularSessaoAdmin } from './_admin-sessao-simulada.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const PORTA = 4302
const servidor = process.argv[2] ? null : await subirServidor({ raiz: RAIZ, porta: PORTA, modo: 'preview' })
const BASE = process.argv[2] ?? servidor.url
const navegador = await chromium.launch()
const contexto = await navegador.newContext()
const pagina = await contexto.newPage()

const erros = []
pagina.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()) })
pagina.on('pageerror', (e) => erros.push(`pageerror: ${e.message}`))

const checagens = []
const conferir = async (nome, fn) => {
  try { checagens.push({ nome, ...(await fn()) }) } catch (e) { checagens.push({ nome, ok: false, detalhe: e.message }) }
}

// --- 1. Sem sessão: engrenagem -> tela de entrada --------------------------------------------------
if (!process.argv[2]) await simularSessaoAdmin(pagina, { autenticado: false })
console.log(`Abrindo ${BASE}\n`)
await pagina.goto(BASE, { waitUntil: 'networkidle', timeout: 60_000 })

await conferir('a engrenagem existe no site público', async () => {
  const n = await pagina.locator('a[href="#/admin"]').count()
  return { ok: n > 0, detalhe: `${n} engrenagem(ns)` }
})

await conferir('sem sessão, a engrenagem abre «Área administrativa» com «Enviar código pelo WhatsApp»', async () => {
  await pagina.locator('a[href="#/admin"]').first().click()
  await pagina.waitForTimeout(900)
  const texto = await pagina.locator('#root').innerText()
  const temTitulo = /Área administrativa/.test(texto)
  const temBotao = await pagina.getByRole('button', { name: /Enviar código pelo WhatsApp/i }).count()
  return { ok: temTitulo && temBotao > 0, detalhe: `título: ${temTitulo ? 'sim' : 'NÃO'} · botão de código: ${temBotao > 0 ? 'sim' : 'NÃO'}` }
})

await conferir('sem sessão, NÃO aparece campo de token, senha ou chave do motor', async () => {
  const senhas = await pagina.locator('input[type="password"]').count()
  const rotulos = await pagina.locator('label').allInnerTexts()
  const proibidos = rotulos.filter((r) => /token|senha|chave/i.test(r))
  return {
    ok: senhas === 0 && proibidos.length === 0,
    detalhe: `campos de senha: ${senhas} · rótulos de token/senha/chave: ${proibidos.length}${proibidos.length ? ' → ' + proibidos.join(' / ') : ''}`,
  }
})

await conferir('nada de cofre é gravado no localStorage', async () => {
  const chaves = await pagina.evaluate(() => Object.keys(localStorage).filter((k) => /cofre/i.test(k)))
  return { ok: chaves.length === 0, detalhe: chaves.length ? `🔴 chaves de cofre: ${chaves.join(', ')}` : 'nenhuma chave de cofre no localStorage' }
})

// --- 2. Com sessão simulada: o painel abre --------------------------------------------------------
if (!process.argv[2]) {
  const paginaLogada = await contexto.newPage()
  await simularSessaoAdmin(paginaLogada, { autenticado: true })
  const errosLogada = []
  paginaLogada.on('pageerror', (e) => errosLogada.push(`pageerror: ${e.message}`))
  paginaLogada.on('console', (m) => { if (m.type() === 'error') errosLogada.push(m.text()) })
  await paginaLogada.goto(`${BASE}#/admin`, { waitUntil: 'networkidle', timeout: 60_000 })
  await paginaLogada.getByRole('button', { name: /^Sair$/ }).first().waitFor({ timeout: 15_000 }).catch(() => {})

  await conferir('com sessão, o painel abre com a aba «Irmãos e lembretes»', async () => {
    const texto = await paginaLogada.locator('#root').innerText()
    const abas = ['Irmãos e lembretes', 'Gerar escala', 'Ajustar', 'Conferir por fora', 'Publicar'].filter((a) => texto.includes(a))
    const sair = await paginaLogada.getByRole('button', { name: /^Sair$/ }).count()
    return { ok: abas.length === 5 && sair > 0, detalhe: `abas visíveis: ${abas.join(', ') || 'nenhuma'} · botão Sair: ${sair > 0 ? 'sim' : 'NÃO'}` }
  })

  await conferir('a aba Publicar, no endereço local, mostra o caminho manual (sem token)', async () => {
    await paginaLogada.getByRole('button', { name: /^Publicar$/i }).first().click().catch(() => {})
    await paginaLogada.waitForTimeout(900)
    const texto = await paginaLogada.locator('#root').innerText()
    const mostraCaminho = /publique assim|duas paradas|sem token/i.test(texto)
    return { ok: mostraCaminho, detalhe: mostraCaminho ? 'a aba Publicar explica como publicar à mão' : '🔴 não diz como publicar sem token' }
  })

  await conferir('com sessão, nada de cofre é gravado no localStorage', async () => {
    const chaves = await paginaLogada.evaluate(() => Object.keys(localStorage).filter((k) => /cofre/i.test(k)))
    return { ok: chaves.length === 0, detalhe: chaves.length ? `🔴 chaves de cofre: ${chaves.join(', ')}` : 'localStorage sem cofre' }
  })

  erros.push(...errosLogada)
  await paginaLogada.screenshot({ path: 'capturas/ao-vivo-admin.png' }).catch(() => {})
  await paginaLogada.close()
}

console.log('CHECAGENS')
for (const c of checagens) console.log(`  ${c.ok ? '✅' : '🔴'} ${c.nome}\n        ${c.detalhe}`)

// Erros de rede esperados: o endereço público e o de dev podem pedir recursos externos (fontes, mapas).
const relevantes = erros.filter((e) => !/Failed to load resource|fonts\.g|api\.github\.com/i.test(e))
console.log('\nCONSOLE')
if (relevantes.length) relevantes.slice(0, 8).forEach((e) => console.log('  🔴', e))
else console.log('  ✅ sem erros inesperados')

await navegador.close()
await servidor?.derrubar()

const falhou = checagens.some((c) => !c.ok) || relevantes.length > 0
console.log(falhou ? '\n🔴 REPROVOU' : '\n✅ ÁREA ADMINISTRATIVA APROVADA AO VIVO')
process.exit(falhou ? 1 : 0)
