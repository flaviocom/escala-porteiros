import { describe, expect, it } from 'vitest'
import { dataHoraBr, mesesParaMarcar, mesPorExtenso, rotuloDoHistorico, situacaoDoProximo, type EstadoDivulgacao } from './divulgacao'

const base: EstadoDivulgacao = {
  ativo: true, grupoConfigurado: true, divulgadoAte: '2026-12',
  proximo: { mes: '2027-01', previaEm: '2026-12-30T18:00-03:00', envioEm: '2026-12-31T18:00-03:00', limite: '2027-01-02T22:00-03:00', trava: null, naoEnviar: false, previaEnviadaEm: null },
  naoEnviar: [], travas: {}, historico: [],
}

describe('divulgação mensal no admin (SOL-20261231-02)', () => {
  it('formata mês e data no padrão brasileiro', () => {
    expect(mesPorExtenso('2027-01')).toBe('janeiro/2027')
    expect(mesPorExtenso(null)).toBe('nenhum mês')
    expect(mesPorExtenso('2027-13')).toBe('2027-13')
    expect(dataHoraBr('2026-12-31T18:00-03:00')).toBe('31/12/2026 às 18:00')
  })

  it('a situação diz primeiro o que impede o envio', () => {
    expect(situacaoDoProximo(base).texto).toContain('grupo em 31/12/2026 às 18:00')
    expect(situacaoDoProximo({ ...base, proximo: { ...base.proximo, trava: 'aguardando-motor-final' } }).texto).toContain('aguardando a escala final')
    expect(situacaoDoProximo({ ...base, proximo: { ...base.proximo, naoEnviar: true, trava: 'x' } }).tom).toBe('parado')
    expect(situacaoDoProximo({ ...base, grupoConfigurado: false }).texto).toContain('Grupo não configurado')
    expect(situacaoDoProximo({ ...base, ativo: false }).tom).toBe('parado')
  })

  it('histórico legível e meses para marcar', () => {
    expect(rotuloDoHistorico({ mes: '2027-01', tipo: 'mensal', origem: 'sistema', em: '2026-12-31T18:00:04-03:00' }))
      .toBe('Enviada ao grupo · janeiro/2027 · 31/12/2026 às 18:00')
    expect(mesesParaMarcar('2027-01', 3)).toEqual(['2026-12', '2027-01', '2027-02'])
    expect(mesesParaMarcar('2027-12', 3)).toEqual(['2027-11', '2027-12', '2028-01'])
  })
})
