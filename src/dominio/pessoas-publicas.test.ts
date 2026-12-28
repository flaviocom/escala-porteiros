import { describe, expect, it } from 'vitest'
import { pessoasParaPublicar } from './pessoas-publicas'
import type { Pessoa } from './tipos'

describe('pessoasParaPublicar — só o que pode ir para o site público', () => {
  const comContato = {
    id: 'ana',
    nome: 'Ana',
    ativo: true,
    restricoes: { diasProibidos: [3] },
    telefone: '5511900000001',
    nomeCompleto: 'Ana Maria',
    qualquerCampoNovo: 'x',
  } as unknown as Pessoa

  it('tira telefone, nome completo e qualquer campo fora da lista branca', () => {
    const [p] = pessoasParaPublicar([comContato])
    expect(p).toEqual({ id: 'ana', nome: 'Ana', ativo: true, restricoes: { diasProibidos: [3] } })
    expect(JSON.stringify(p)).not.toContain('5511900000001')
  })

  it('mantém id, nome, ativo e restrições de todos, na mesma ordem', () => {
    const b: Pessoa = { id: 'bruno', nome: 'Bruno', ativo: false, restricoes: {} }
    expect(pessoasParaPublicar([comContato, b]).map((p) => [p.id, p.ativo])).toEqual([['ana', true], ['bruno', false]])
  })

  it('entrada nula vira lista vazia', () => {
    expect(pessoasParaPublicar(null)).toEqual([])
    expect(pessoasParaPublicar(undefined)).toEqual([])
  })
})
