import { describe, expect, it } from 'vitest'
import {
  criarEscalaLocal,
  formatarDataEscala,
  proximaDataDoDia,
  separarOpcoes,
  validarBancoEscalas,
  validarParaSalvar,
  type BancoEscalas,
} from './EscalasPrivadas'

const banco = (teste: boolean): BancoEscalas => ({
  versao: 2,
  revisao: 2,
  escalas: [{
    ...criarEscalaLocal('equipe-teste', teste),
    nome: 'Equipe fictícia',
    pessoas: [{ id: 'pessoa-ficticia', nomeCompleto: 'Pessoa Fictícia', comoChamar: 'Pessoa', telefone: '', ativo: true, bloqueado: false }],
  }],
})

describe('cadastro privado de escalas', () => {
  it('exige o nome que aparece no site para incluir alguém na escala publicada', () => {
    const dados = banco(false)
    dados.escalas[0] = { ...dados.escalas[0], origem: 'publicada', pessoas: [{ ...dados.escalas[0].pessoas[0], telefone: '11 90000-0000', nomePublico: '' }] }
    expect(validarParaSalvar(dados)).toContain('nome que aparece no site')
    dados.escalas[0].pessoas[0].nomePublico = 'Pessoa'
    expect(validarParaSalvar(dados)).toBeNull()
  })

  it('valida a estrutura completa e recusa dados incompletos da API', () => {
    expect(validarBancoEscalas(banco(false))).toBe(true)
    expect(validarBancoEscalas({ versao: 2, revisao: 0, escalas: [{ id: 'quebrada' }] })).toBe(false)
    expect(validarBancoEscalas({ versao: 2, revisao: -1, escalas: [] })).toBe(false)
    // Cadastro sem lembretes (formato R3) não é aceito pela tela: a API já devolve normalizado.
    const semLembretes = banco(false)
    expect(validarBancoEscalas({ ...semLembretes, escalas: [{ ...semLembretes.escalas[0], lembretes: undefined }] })).toBe(false)
    expect(validarBancoEscalas({ ...semLembretes, versao: 1 })).toBe(false)
  })

  it('cria escala manual e escala de teste com modos explícitos', () => {
    expect(criarEscalaLocal('manual').origem).toBe('manual')
    expect(criarEscalaLocal('manual').teste).toBe(false)
    expect(criarEscalaLocal('teste', true).teste).toBe(true)
    expect(validarParaSalvar(banco(false))).toContain('telefone')
    expect(validarParaSalvar(banco(true))).toBeNull()
  })

  it('permite apagar o telefone de quem saiu, mas exige o número ao reativar', () => {
    const dados = banco(false)
    const pessoa = dados.escalas[0].pessoas[0]
    pessoa.ativo = false
    expect(validarParaSalvar(dados)).toBeNull()
    pessoa.ativo = true
    expect(validarParaSalvar(dados)).toContain('telefone')
  })

  it('mantém as opções digitadas e separa vírgulas só ao confirmar o campo', () => {
    expect(separarOpcoes('manhã, tarde, noite')).toEqual(['manhã', 'tarde', 'noite'])
    expect(separarOpcoes('recepção, áudio')).toEqual(['recepção', 'áudio'])
    expect(separarOpcoes('  ')).toEqual([])
  })

  it('calcula o dia de referência no fuso de São Paulo', () => {
    const instante = new Date('2026-01-05T01:30:00.000Z') // domingo à noite em São Paulo
    expect(proximaDataDoDia(1, instante)).toBe('2026-01-05')
    expect(() => proximaDataDoDia(8, instante)).toThrow(RangeError)
    expect(formatarDataEscala('2026-01-05')).toBe('05/01/2026')
    expect(formatarDataEscala('invalida')).toBe('invalida')
  })
})
