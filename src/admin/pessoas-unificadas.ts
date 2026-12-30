import type { Pessoa } from '../dominio/tipos'
import type { PessoaEscala } from './EscalasPrivadas'

/** Phones and private names remain in the protected record. Only an explicit public name reaches roster data. */
export function mesclarContatosNaEscala(
  publicadas: Pessoa[],
  privadas: PessoaEscala[],
  sincronizarSituacao = false,
): Pessoa[] {
  const porId = new Map(privadas.map((pessoa) => [pessoa.id, pessoa]))
  const resultado = publicadas.map((publica) => {
    const privada = porId.get(publica.id)
    return privada && sincronizarSituacao
      ? { ...publica, nome: privada.nomePublico?.trim() || publica.nome, ativo: privada.ativo }
      : publica
  })
  const ids = new Set(publicadas.map((pessoa) => pessoa.id))
  for (const privada of privadas) {
    const nome = privada.nomePublico?.trim() ?? ''
    if (!ids.has(privada.id) && nome) {
      resultado.push({ id: privada.id, nome, ativo: privada.ativo, restricoes: {} })
    }
  }
  return resultado
}
