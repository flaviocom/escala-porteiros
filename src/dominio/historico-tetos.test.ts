import { describe, expect, it } from 'vitest'
import { excedeTetoMensal, tetoVigenteNoMes } from '../../scripts/lib/historico-tetos.mjs'

const historico = [
  { mes: '2026-08', pessoas: [{ id: 'exemplo', restricoes: {} }] },
  { mes: '2026-11', pessoas: [{ id: 'exemplo', restricoes: { tetoMensal: 1 } }] },
]

describe('teto mensal segundo a versão histórica do cadastro', () => {
  it('não aplica em outubro o teto que só surgiu em novembro', () => {
    expect(tetoVigenteNoMes(historico, 'exemplo', '2026-10')).toBeNull()
  })

  it('aplica o teto no mês de transição e acusa uma violação nova', () => {
    const teto = tetoVigenteNoMes(historico, 'exemplo', '2026-11')
    expect(teto).toBe(1)
    expect(excedeTetoMensal(2, teto)).toBe(true)
  })

  it('falha fechada quando não há histórico para provar a vigência', () => {
    expect(() => tetoVigenteNoMes([], 'exemplo', '2026-11')).toThrow(/histórico.*indisponível/i)
  })

  it('reprova histórico fora de ordem', () => {
    expect(() => tetoVigenteNoMes([...historico].reverse(), 'exemplo', '2026-11')).toThrow(
      /fora de ordem/i,
    )
  })
})
