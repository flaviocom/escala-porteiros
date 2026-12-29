import { describe, expect, it } from 'vitest'
import { mapearColunasMensais } from '../../scripts/lib/mapear-colunas-mensais.mjs'

describe('conferência independente das colunas públicas mensais', () => {
  it('associa cada coluna ao ano correspondente quando o rótulo do mês se repete', () => {
    expect(
      mapearColunasMensais(['2026-03', '2026-04', '2027-03'], ['Mar/26', 'Abr', 'Mar/27']),
    ).toEqual(['2026-03', '2026-04', '2027-03'])
  })

  it('reprova uma coluna ausente em vez de ignorá-la', () => {
    expect(() => mapearColunasMensais(['2026-03', '2027-03'], ['Mar/26'])).toThrow(
      /quantidade de colunas/i,
    )
  })

  it('reprova meses fora de ordem ou com ano trocado', () => {
    expect(() => mapearColunasMensais(['2026-03', '2027-03'], ['Mar/27', 'Mar/26'])).toThrow(
      /coluna 1/i,
    )
  })
})
