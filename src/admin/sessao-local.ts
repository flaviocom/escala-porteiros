let chave: string | null = null
const ouvintes = new Set<() => void>()

/** A chave da API privada fica somente em memória para liberar o publicador local nesta página. */
export function definirSessaoLocal(valor: string | null): void {
  chave = typeof valor === 'string' && valor.length > 0 ? valor : null
  for (const ouvinte of ouvintes) ouvinte()
}

export function lerSessaoLocal(): string | null {
  return chave
}

export function assinarSessaoLocal(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte)
  return () => ouvintes.delete(ouvinte)
}
