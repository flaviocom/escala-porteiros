import { describe, expect, it } from 'vitest'
import type { Pessoa } from '../dominio/tipos'
import { mesclarContatosNaEscala } from './pessoas-unificadas'

describe('lista unificada de irmãos', () => {
  it('preserva nomes, restrições e pessoas sem contato ao carregar o cadastro', () => {
    const publicadas: Pessoa[] = [{ id: 'a', nome: 'Nome público', ativo: true, restricoes: { diasProibidos: [0] } }, { id: 'b', nome: 'Sem contato', ativo: true, restricoes: {} }]
    const privadas = [{ id: 'a', nomePublico: 'Outra grafia', nomeCompleto: 'Nome legal', comoChamar: 'Irmão', telefone: '', ativo: false, bloqueado: false }]
    expect(mesclarContatosNaEscala(publicadas, privadas)).toEqual(publicadas)
  })

  it('inclui irmão novo pelo nome público e aplica edição de nome e desativação depois de salvar', () => {
    const publicadas: Pessoa[] = [{ id: 'a', nome: 'Nome público', ativo: true, restricoes: { diasProibidos: [0] } }]
    const privadas = [{ id: 'a', nomePublico: 'Outra grafia', nomeCompleto: 'Nome legal', comoChamar: 'Irmão', telefone: '', ativo: false, bloqueado: false }, { id: 'novo', nomePublico: 'Nome da escala', nomeCompleto: 'Nome legal completo', comoChamar: 'Irmão', telefone: '000', ativo: true, bloqueado: false }]
    expect(mesclarContatosNaEscala(publicadas, privadas, true)).toEqual([
      { ...publicadas[0], nome: 'Outra grafia', ativo: false },
      { id: 'novo', nome: 'Nome da escala', ativo: true, restricoes: {} },
    ])
  })

  it('nome público em branco não apaga o nome já publicado', () => {
    const publicadas: Pessoa[] = [{ id: 'a', nome: 'Nome público', ativo: true, restricoes: {} }]
    const privadas = [{ id: 'a', nomePublico: '  ', nomeCompleto: 'Nome legal', comoChamar: 'Irmão', telefone: '', ativo: true, bloqueado: false }]
    expect(mesclarContatosNaEscala(publicadas, privadas, true)[0].nome).toBe('Nome público')
  })
})
