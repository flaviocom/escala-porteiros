import { describe, expect, it } from 'vitest'
import { rotulosDosMeses } from './rotulos-meses'

describe('rótulos dos meses em mais de um ano', () => {
  it('mantém o rótulo curto quando o mês aparece uma vez', () => {
    expect(rotulosDosMeses(['2026-03', '2026-04'])).toEqual(['Mar', 'Abr'])
  })

  it('inclui o ano em todas as ocorrências de meses repetidos', () => {
    expect(rotulosDosMeses(['2026-03', '2026-04', '2027-03'])).toEqual([
      'Mar/26',
      'Abr',
      'Mar/27',
    ])
  })

})
