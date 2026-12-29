import { describe, expect, it } from 'vitest'
import { parseContatosPrivados, serializarContatosPrivados } from './contatos-privados'
import { pessoasParaPublicar } from '../dominio/pessoas-publicas'

describe('cadastro privado de contatos', () => {
  it('importa e exporta os três campos sem perder contato inativo', () => {
    const telefoneSintetico = `55${'1'.repeat(2)}${'9'.repeat(8)}`
    const entrada = JSON.stringify({
      versao: 1,
      contatos: [{ id: 'pessoa-sintetica', telefone: telefoneSintetico, nomeCompleto: 'Nome Completo Sintético', comoChamar: 'Nome Curto Sintético', ativo: false }],
    })

    const contatos = parseContatosPrivados(entrada)
    const exportado = JSON.parse(serializarContatosPrivados(contatos))
    expect(exportado).toEqual({
      versao: 1,
      contatos: [{ id: 'pessoa-sintetica', telefone: telefoneSintetico, nomeCompleto: 'Nome Completo Sintético', comoChamar: 'Nome Curto Sintético', ativo: false }],
    })
  })

  it('recusa número inválido sem devolver o valor recebido na mensagem', () => {
    const entrada = JSON.stringify({ versao: 1, contatos: [{ id: 'pessoa-sintetica', telefone: '12-34' }] })
    let mensagem = ''
    try {
      parseContatosPrivados(entrada)
    } catch (erro) {
      mensagem = erro instanceof Error ? erro.message : String(erro)
    }
    expect(mensagem).toMatch(/número/i)
    expect(mensagem).toMatch(/inválido/i)
    expect(mensagem).not.toContain('12-34')
  })

  it('aceita número nos formatos da VPS e recusa estado inválido ou saudação com quebra de linha', () => {
    const telefoneSintetico = `55${'1'.repeat(2)}${'9'.repeat(8)}`
    const valido = { versao: 1, contatos: [{ id: 'pessoa-sintetica', telefone: telefoneSintetico, comoChamar: 'Nome Curto Sintético' }] }
    expect(parseContatosPrivados(JSON.stringify(valido))[0]).toMatchObject({ comoChamar: 'Nome Curto Sintético', ativo: true })
    expect(() => parseContatosPrivados(JSON.stringify({ versao: 1, contatos: [{ ...valido.contatos[0], ativo: 'sim' }] }))).toThrow(/formato incorreto/i)
    expect(() => parseContatosPrivados(JSON.stringify({ versao: 1, contatos: [{ ...valido.contatos[0], comoChamar: 'Nome\nIntruso' }] }))).toThrow(/formato incorreto/i)
  })

  it('nunca propaga telefone, nome completo nem nome curto para pessoas.json', () => {
    const telefoneSintetico = `55${'1'.repeat(2)}${'9'.repeat(8)}`
    const pessoa = {
      id: 'pessoa-sintetica', nome: 'Nome Curto Público', ativo: true, restricoes: {},
      telefone: telefoneSintetico, nomeCompleto: 'Nome Completo Sintético', comoChamar: 'Nome Curto Sintético',
    }
    const saida = JSON.stringify(pessoasParaPublicar([pessoa as never]))
    expect(saida).not.toContain(telefoneSintetico)
    expect(saida).not.toContain('Nome Completo Sintético')
    expect(saida).not.toContain('Nome Curto Sintético')
    expect(saida).toContain('Nome Curto Público')
  })
})
