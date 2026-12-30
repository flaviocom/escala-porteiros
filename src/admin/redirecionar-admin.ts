/**
 * Endereço único do administrador (SOL-20261229-147 · DEC-20261229-69).
 *
 * Em 29/12/2026 às 22:37 o responsável abriu o link antigo `<usuário>.github.io/<repositório>/#/admin`
 * e caiu na tela que pedia token do GitHub e chave do motor. Aquela tela não existe mais: quem abrir o
 * administrador pelo endereço antigo é levado, antes de qualquer desenho, ao endereço novo, onde se
 * entra com o código enviado ao WhatsApp.
 *
 * Só o ADMINISTRADOR muda de casa. A escala pública continua no github.io, porque é o link que as
 * pessoas já receberam e porque ela não pode depender do servidor do administrador estar no ar.
 *
 * O endereço é configuração de implantação (`VITE_ENDERECO_ADMIN`, no `define` do `vite.config.ts`), não
 * texto do cliente no código: a trilha genérica não define a variável e não redireciona nada.
 */
export const ENDERECO_ADMIN: string = import.meta.env.VITE_ENDERECO_ADMIN ?? ''

const PREFIXO_PRINCIPAL = '/escala-porteiros/'
const PREFIXO_GENERICO = '/escala-porteiros/generico/'

type Local = { hostname: string; pathname: string; hash: string }

/** A página está sendo servida pelo endereço novo do administrador? */
export function estaNoEnderecoAdmin(origem: string, endereco: string = ENDERECO_ADMIN): boolean {
  if (!endereco) return false
  try { return new URL(endereco).origin === origem } catch { return false }
}

export function destinoDoAdminAntigo(local: Local | null | undefined, endereco: string = ENDERECO_ADMIN): string | null {
  const { hostname = '', pathname = '', hash = '' } = local || {}
  if (!endereco || !hostname.toLowerCase().endsWith('.github.io')) return null
  const caminho = pathname.endsWith('/') ? pathname : `${pathname}/`
  if (!caminho.startsWith(PREFIXO_PRINCIPAL) || caminho.startsWith(PREFIXO_GENERICO)) return null
  const rota = hash.replace(/^#/, '').replace(/^\//, '')
  return /^admin(?:$|[/?&])/i.test(rota) ? endereco : null
}
