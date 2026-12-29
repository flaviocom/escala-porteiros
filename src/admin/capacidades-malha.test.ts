import { describe, expect, it } from 'vitest'
import { aplicarCapacidadesPorTurno, capacidadesDaMalha, mesclarCapacidadesDaMalha } from './capacidades-malha'
import type { Configuracao } from '../dominio/tipos'

const config = {
  versao: 1,
  capacidadePadrao: 3,
  malhaPadrao: {
    regras: [
      { diaSemana: 0, turnos: ['MANHA', 'NOITE'] },
      { diaSemana: 6, turnos: ['TARDE'], somenteOcorrencia: 1, rotulo: 'ENSAIO' },
    ],
  },
  santaCeia: [],
} as unknown as Configuracao

describe('capacidades por combinação de dia e turno', () => {
  it('✅ CONTROLE: mantém valores diferentes para manhã e noite do domingo', () => {
    const [manha, noite, ensaio] = capacidadesDaMalha(config)
    const editada = aplicarCapacidadesPorTurno(config, [
      { chave: manha.chave, capacidade: 2 },
      { chave: noite.chave, capacidade: 3 },
      { chave: ensaio.chave, capacidade: 2 },
    ])
    expect(capacidadesDaMalha(editada).map((item) => item.capacidade)).toEqual([2, 3, 2])
  })

  it('mantém rótulo, ocorrência, ordem e outras propriedades ao separar cada turno', () => {
    const [manha, noite, ensaio] = capacidadesDaMalha(config)
    const editada = aplicarCapacidadesPorTurno(config, [
      { chave: manha.chave, capacidade: 2 },
      { chave: noite.chave, capacidade: 3 },
      { chave: ensaio.chave, capacidade: 2 },
    ])
    expect(editada.malhaPadrao.regras.map((r) => [r.diaSemana, r.turnos[0], r.rotulo])).toEqual([
      [0, 'MANHA', undefined], [0, 'NOITE', undefined], [6, 'TARDE', 'ENSAIO'],
    ])
    expect(editada.malhaPadrao.regras[2].somenteOcorrencia).toBe(1)
  })

  it('rascunho legado sem capacidade explícita mantém os novos padrões publicados', () => {
    const publicado = aplicarCapacidadesPorTurno(config, [
      { ...capacidadesDaMalha(config)[0], capacidade: 2 },
      { ...capacidadesDaMalha(config)[1], capacidade: 3 },
      { ...capacidadesDaMalha(config)[2], capacidade: 2 },
    ])
    const legado = {
      ...config,
      capacidadePadrao: 3,
      malhaPadrao: { regras: [{ diaSemana: 0, turnos: ['MANHA', 'NOITE'] as const }] },
    } as Configuracao
    expect(capacidadesDaMalha(mesclarCapacidadesDaMalha(publicado, legado)).map((item) => item.capacidade)).toEqual([2, 3, 2])
  })

  it('rascunho com dias antigos não troca a estrutura publicada da malha', () => {
    const legado = {
      ...config,
      malhaPadrao: { regras: [{ diaSemana: 2, turnos: ['NOITE'] as const, rotulo: 'ANTIGO' }] },
    } as Configuracao
    const resultado = mesclarCapacidadesDaMalha(config, legado)
    expect(resultado.malhaPadrao.regras.map((regra) => [regra.diaSemana, regra.turnos[0], regra.rotulo])).toEqual([
      [0, 'MANHA', undefined], [0, 'NOITE', undefined], [6, 'TARDE', 'ENSAIO'],
    ])
  })
})
