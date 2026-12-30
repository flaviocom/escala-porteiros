import { describe, expect, it } from 'vitest'
import { mesclarContatosNaEscala } from './pessoas-unificadas'

describe('lista unificada de irmãos', () => {
  it('preserva nomes, restrições e pessoas sem contato ao carregar o cadastro', () => {
    const publicadas = [{ id: 'a', nome: 'Nome público', ativo: true, restricoes: { dias: ['domingo'] } }, { id: 'b', nome: 'Sem contato', ativo: true, restricoes: {} }]
    const privadas = [{ id: 'a', nomePublico: 'Outra grafia', nomeCompleto: 'Nome legal', comoChamar: 'Irmão', telefone: '', ativo: false, bloqueado: false }]
    expect(mesclarContatosNaEscala(publicadas, privadas)).toEqual(publicadas)
  })

  it('inclui irmão novo só pelo nome público e aplica desativação depois de salvar', () => {
    const publicadas = [{ id: 'a', nome: 'Nome público', ativo: true, restricoes: { dias: ['domingo'] } }]
    const privadas = [{ id: 'a', nomePublico: '', nomeCompleto: 'Nome legal', comoChamar: 'Irmão', telefone: '', ativo: false, bloqueado: false }, { id: 'novo', nomePublico: 'Nome da escala', nomeCompleto: 'Nome legal completo', comoChamar: 'Irmão', telefone: '000', ativo: true, bloqueado: false }]
    expect(mesclarContatosNaEscala(publicadas, privadas, true)).toEqual([
      { ...publicadas[0], ativo: false },
      { id: 'novo', nome: 'Nome da escala', ativo: true, restricoes: {} },
    ])
  })
})
