import { describe, expect, it } from 'vitest'
import { sugerirInicioEscala } from './periodo-sugerido'

describe('período sugerido para gerar escala', () => {
  it('continua no dia seguinte ao fim do bloco publicado, mesmo que não haja turno no último dia', () => {
    expect(sugerirInicioEscala([{ fim: '2027-12-31' }], '2026-12-29').inicio).toBe('2028-01-01')
  })

  it('sugere amanhã quando o bloco publicado já terminou', () => {
    expect(sugerirInicioEscala([{ fim: '2026-12-01' }], '2026-12-29').inicio).toBe('2026-12-30')
  })
})
