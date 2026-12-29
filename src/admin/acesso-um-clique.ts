/**
 * Acesso em um clique ao cadastro privado (SOL-20261229-28, 29/12/2026).
 *
 * O atalho da estação abre `#/admin?conectar=<código>`. O código vale UMA vez e por 2 minutos: a
 * página o troca pela chave da sessão direto com a API local (túnel SSH) e apaga o código do
 * endereço antes de qualquer outra coisa. A chave nunca passa pelo endereço, pelo histórico do
 * navegador nem pela área de transferência; o código que fica no histórico já morreu.
 */
let pendente: string | null = null

const FORMATO = /^[A-Za-z0-9_-]{20,100}$/

/** Lê e REMOVE o código do endereço. Chamar uma vez, antes de desenhar a tela. */
export function capturarCodigoDeAcesso(local: Pick<Location, 'hash' | 'pathname' | 'search'> = location,
  historico: Pick<History, 'replaceState'> = history): string | null {
  const m = /^#\/?admin\?(.*)$/.exec(local.hash)
  if (!m) return null
  const codigo = new URLSearchParams(m[1]).get('conectar')
  historico.replaceState(null, '', `${local.pathname}${local.search}#/admin`)
  pendente = codigo && FORMATO.test(codigo) ? codigo : null
  return pendente
}

/** Entrega o código capturado uma única vez (o segundo pedido recebe null). */
export function consumirCodigoDeAcesso(): string | null {
  const c = pendente
  pendente = null
  return c
}

export function haCodigoPendente(): boolean {
  return pendente !== null
}
