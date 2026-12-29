import { readdirSync, readFileSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { ehChavePrivada } from './src/dominio/chaves-privadas'

const ARQUIVO_PRIVADO = /(?:escalas|contatos|contacts|contactos|bloqueios|exclusoes|exclusions)(?:[._-].*)?\.json(?:\..*)?$/i
const TELEFONE_EM_TEXTO = /(?<!\d)(?:\+?55[\s().-]*)?\(?[1-9]\d\)?[\s().-]*(?:9\d{4}|[2-9]\d{3})[\s.-]?\d{4}(?!\d)/

function textoPossuiChavePrivada(texto: string): boolean {
  for (const [, chave] of texto.matchAll(/"([^"\r\n]+)"\s*:/g)) {
    if (ehChavePrivada(chave)) return true
  }
  return false
}

function possuiCampoPrivado(valor: unknown): boolean {
  if (Array.isArray(valor)) return valor.some(possuiCampoPrivado)
  if (typeof valor === 'string') return TELEFONE_EM_TEXTO.test(valor)
  if (typeof valor === 'number') return Number.isSafeInteger(valor) && String(Math.abs(valor)).length >= 10
  if (!valor || typeof valor !== 'object') return false
  return Object.entries(valor).some(([chave, conteudo]) =>
    ehChavePrivada(chave) || possuiCampoPrivado(conteudo),
  )
}

function arquivosDaArvore(raiz: string): string[] {
  try {
    return readdirSync(raiz, { withFileTypes: true }).flatMap((item) => {
      const caminho = join(raiz, item.name)
      if (item.isDirectory()) return arquivosDaArvore(caminho)
      return item.isFile() ? [caminho] : []
    })
  } catch (erro) {
    const causa = erro as NodeJS.ErrnoException
    if (causa.code === 'ENOENT') return []
    throw erro
  }
}

export function encontrarDadosPrivadosPublicaveis(raizes: readonly string[]): string[] {
  const achados = new Set<string>()
  for (const raiz of raizes) {
    for (const arquivo of arquivosDaArvore(resolve(raiz))) {
      if (/(?:^|[\\/])\.escalas-[^/]+\.tmp$/i.test(arquivo) || ARQUIVO_PRIVADO.test(arquivo.split(/[\\/]/).pop() ?? '')) achados.add(arquivo)
      if (extname(arquivo).toLowerCase() !== '.json') continue
      const texto = readFileSync(arquivo, 'utf8')
      try {
        if (possuiCampoPrivado(JSON.parse(texto))) achados.add(arquivo)
      } catch {
        if (textoPossuiChavePrivada(texto)
          || TELEFONE_EM_TEXTO.test(texto)) achados.add(arquivo)
      }
    }
  }
  return [...achados]
}

export function exigirArvoresPublicasSemDadosPrivados(raizes: readonly string[]): void {
  const achados = encontrarDadosPrivadosPublicaveis(raizes)
  if (achados.length) {
    throw new Error(`Build recusado: arquivo de contato/bloqueio ou dado privado em saída pública: ${achados.map((arquivo) => relative(process.cwd(), arquivo)).join(', ')}`)
  }
}
