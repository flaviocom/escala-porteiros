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

  it('remove telefones em campos aninhados e texto livre antes de publicar', () => {
    const telefoneSintetico = `55${'1'.repeat(2)}${'9'.repeat(8)}`
    const pessoa = {
      id: 'sintetico',
      nome: 'Pessoa de Teste',
      ativo: true,
      restricoes: {
        observacao: `Contato: ${telefoneSintetico}`,
        detalhe: { telefone: telefoneSintetico, nota: 'sem telefone' },
      },
    } as unknown as Pessoa

    const saida = JSON.stringify(pessoasParaPublicar([pessoa]))
    expect(saida).not.toContain(telefoneSintetico)
    expect(saida).toContain('sem telefone')
  })

  it('remove aliases de nome e contato com chave normalizada e preserva o controle legítimo', () => {
    const aliases = ['fullName', 'preferredName', 'callingName', 'phoneNumber', 'mobileNumber', 'whatsappNumber', 'fone', 'celular', 'whatsapp']
    const restricoes = Object.fromEntries(aliases.map((chave) => [chave, `VALOR-SINTETICO-${chave}`]))
    restricoes.observacao = 'CONTROLE-PUBLICAVEL'
    const pessoa = { ...comContato, restricoes }

    const saida = JSON.stringify(pessoasParaPublicar([pessoa]))
    for (const chave of aliases) expect(saida).not.toContain(`VALOR-SINTETICO-${chave}`)
    expect(saida).toContain('CONTROLE-PUBLICAVEL')
  })

  it('recusa telefone colocado no campo de nome sem apagar o vínculo da pessoa', () => {
    const telefoneSintetico = `55${'1'.repeat(2)}${'9'.repeat(8)}`
    const pessoa = { ...comContato, nome: telefoneSintetico }

    expect(() => pessoasParaPublicar([pessoa])).toThrow(/corrija o elenco/i)
  })
})
