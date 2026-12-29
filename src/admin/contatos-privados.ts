/** Campos guardados no arquivo privado transferido manualmente para o servidor de avisos. */
export interface ContatoPrivado {
  id: string
  telefone: string
  nomeCompleto: string
  comoChamar: string
  ativo: boolean
}

const telefoneValido = (valor: string): boolean => {
  if (!/^\+?[\d\s().-]+$/.test(valor.trim())) return false
  const digitos = valor.replace(/\D/g, '')
  return digitos.length === 10 || digitos.length === 11 || ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55'))
}

/** Lê o formato da VPS, aceita campos opcionais de versões anteriores e falha sem expor números. */
export function parseContatosPrivados(texto: string): ContatoPrivado[] {
  let arquivo: unknown
  try {
    arquivo = JSON.parse(texto)
  } catch {
    throw new Error('O arquivo de contatos não contém JSON válido.')
  }
  if (!arquivo || typeof arquivo !== 'object' || (arquivo as { versao?: unknown }).versao !== 1 || !Array.isArray((arquivo as { contatos?: unknown }).contatos)) {
    throw new Error('O arquivo de contatos precisa ter versão 1 e uma lista de contatos.')
  }

  const vistos = new Set<string>()
  return (arquivo as { contatos: unknown[] }).contatos.map((valor) => {
    if (!valor || typeof valor !== 'object') throw new Error('Há um contato inválido no arquivo.')
    const contato = valor as Record<string, unknown>
    const id = typeof contato.id === 'string' ? contato.id.trim() : ''
    const telefone = typeof contato.telefone === 'string' ? contato.telefone.trim() : ''
    const nomeCompleto = contato.nomeCompleto == null ? '' : typeof contato.nomeCompleto === 'string' ? contato.nomeCompleto.trim() : null
    const comoChamar = contato.comoChamar == null ? '' : typeof contato.comoChamar === 'string' ? contato.comoChamar.trim() : null
    const ativo = contato.ativo === undefined ? true : contato.ativo
    if (
      !id || id.length > 120 || !telefoneValido(telefone) || nomeCompleto == null || comoChamar == null ||
      /[\r\n\0]/.test(nomeCompleto) || /[\r\n\0]/.test(comoChamar) || typeof ativo !== 'boolean'
    ) {
      throw new Error('Há um contato com número inválido ou campos em formato incorreto.')
    }
    if (vistos.has(id)) throw new Error('O arquivo tem mais de um contato para a mesma pessoa.')
    vistos.add(id)
    return { id, telefone, nomeCompleto, comoChamar, ativo }
  })
}

/** Serializa somente os campos conhecidos, mantendo contatos inativos no arquivo privado. */
export function serializarContatosPrivados(contatos: readonly ContatoPrivado[]): string {
  const validados = parseContatosPrivados(JSON.stringify({ versao: 1, contatos }))
  return JSON.stringify({ versao: 1, contatos: validados }, null, 2) + '\n'
}
