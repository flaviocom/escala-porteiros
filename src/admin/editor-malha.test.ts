/** SOL-20261230-35 — a tela única da malha, pela lógica pura que ela usa. */
import { describe, expect, it } from 'vitest'
import {
  adicionarExcecao, adicionarRegra, atualizarExcecao, atualizarRegra, descreverRegra, linhasDaMalha,
  problemasDaMalha, removerExcecao, removerRegra,
} from './editor-malha'
import { malhaDoRascunho } from './capacidades-malha'
import { novoIdDePessoa } from './EscalasPrivadas'
import { construirGrade } from '../dominio/malha'
import type { Configuracao, Malha } from '../dominio/tipos'

const PUBLICADA: Malha = {
  regras: [
    { diaSemana: 0, turnos: ['MANHA', 'NOITE'], capacidade: 3 },
    { diaSemana: 3, turnos: ['NOITE'], capacidade: 2 },
    { diaSemana: 6, turnos: ['TARDE'], somenteOcorrencia: 1, rotulo: 'ENSAIO', capacidade: 2 },
  ],
}

describe('tela única da malha', () => {
  it('migra preservando os valores: uma linha por turno, com a quantidade de cada uma', () => {
    expect(linhasDaMalha(PUBLICADA, 3).map((r) => descreverRegra(r, 3))).toEqual([
      'todo domingo · Manhã · 3 pessoas',
      'todo domingo · Noite · 3 pessoas',
      'toda quarta · Noite · 2 pessoas',
      '1º sábado do mês · Tarde · ENSAIO · 2 pessoas',
    ])
  })

  it('cria a 1ª quinta-feira do mês com culto de jovens e 4 pessoas, e a grade obedece', () => {
    let m = adicionarRegra(PUBLICADA, 3)
    const i = linhasDaMalha(m, 3).length - 1
    m = atualizarRegra(m, i, 3, { diaSemana: 4, turno: 'NOITE', recorrencia: 'ocorrencia', ocorrencia: 1, rotulo: 'jovens', capacidade: 4 })
    const grade = construirGrade({ inicio: '2027-02-01', fim: '2027-02-28', malha: m, capacidadePadrao: 3 })
    expect(grade.filter((t) => t.rotulo === 'JOVENS').map((t) => [t.data, t.capacidade])).toEqual([['2027-02-04', 4]])
  })

  it('edita a quantidade de um slot sem mexer nos outros, e remove uma linha', () => {
    const m = atualizarRegra(PUBLICADA, 1, 3, { capacidade: 5 })
    expect(linhasDaMalha(m, 3).map((r) => r.capacidade)).toEqual([3, 5, 2, 2])
    expect(linhasDaMalha(removerRegra(m, 0, 3), 3).map((r) => r.turnos[0])).toEqual(['NOITE', 'NOITE', 'TARDE'])
  })

  it('trocar a recorrência limpa os campos da anterior', () => {
    const m = atualizarRegra(PUBLICADA, 3, 3, { recorrencia: 'semanal' })
    expect(linhasDaMalha(m, 3)[3]).not.toHaveProperty('somenteOcorrencia')
    const c = atualizarRegra(m, 3, 3, { recorrencia: 'cadaNDias', cadaNDias: 14, ancora: '2027-01-02' })
    expect(linhasDaMalha(c, 3)[3]).toMatchObject({ cadaNDias: 14, ancora: '2027-01-02' })
  })

  it('cadastra a exceção do Ensaio de janeiro/2027 e ela vale na grade', () => {
    let m = adicionarExcecao(PUBLICADA, 'mover', '2027-01-02', 3)
    m = atualizarExcecao(m, 0, 3, { para: '2027-01-16', turno: 'TARDE', rotulo: 'ensaio', motivo: 'comunicado do cooperador' })
    expect(m.excecoes).toEqual([{ tipo: 'mover', data: '2027-01-02', para: '2027-01-16', turno: 'TARDE', rotulo: 'ENSAIO', motivo: 'comunicado do cooperador' }])
    const g = construirGrade({ inicio: '2027-01-01', fim: '2027-02-28', malha: m, capacidadePadrao: 3 })
    expect(g.filter((t) => t.rotulo === 'ENSAIO').map((t) => t.data)).toEqual(['2027-01-16', '2027-02-06'])
    expect(removerExcecao(m, 0, 3).excecoes).toEqual([])
  })

  it('dia extra com quantidade livre', () => {
    let m = adicionarExcecao(PUBLICADA, 'extra', '2027-03-20', 3)
    m = atualizarExcecao(m, 0, 3, { turno: 'MANHA', rotulo: 'Batismo', capacidade: 6 })
    const g = construirGrade({ inicio: '2027-03-20', fim: '2027-03-20', malha: m, capacidadePadrao: 3 })
    expect(g.map((t) => [t.tipo, t.capacidade, t.rotulo])).toEqual([['MANHA', 6, 'BATISMO']])
  })

  it('aponta problemas em linguagem comum', () => {
    expect(problemasDaMalha({ regras: [] }, 3)[0]).toMatch(/Nenhum dia/)
    const ruim: Malha = { regras: [{ diaSemana: 0, turnos: ['MANHA'], capacidade: 3 }, { diaSemana: 0, turnos: ['MANHA'], capacidade: 3 }],
      excecoes: [{ tipo: 'mover', data: '2027-01-02', para: '2027-01-02' }] }
    const p = problemasDaMalha(ruim, 3)
    expect(p.some((x) => x.includes('repetida'))).toBe(true)
    expect(p.some((x) => x.includes('igual à original'))).toBe(true)
    expect(problemasDaMalha(PUBLICADA, 3)).toEqual([])
  })
})

describe('rascunho com a malha inteira', () => {
  const config = (malha: Malha): Configuracao => ({ versao: 1, capacidadePadrao: 3, malhaPadrao: malha, santaCeia: [],
    identidade: { titulo: '', subtitulo: '', logo: '', pessoa: { singular: 'P', plural: 'Ps' } } })
  it('rascunho novo (com exceções) vale inteiro; o antigo só traz quantidades', () => {
    const nova: Malha = { regras: [{ diaSemana: 4, turnos: ['NOITE'], capacidade: 7 }], excecoes: [] }
    expect(malhaDoRascunho(config(PUBLICADA), config(nova))).toBe(nova)
    const antigo: Malha = { regras: [{ diaSemana: 3, turnos: ['NOITE'], capacidade: 9 }] }
    const m = malhaDoRascunho(config(PUBLICADA), config(antigo))
    expect(m.regras.map((r) => [r.diaSemana, r.capacidade])).toEqual([[0, 3], [0, 3], [3, 9], [6, 2]])
  })
})

describe('ID automático de pessoa nova', () => {
  it('é curto, legível e não repete um existente', () => {
    const seq = ['aaaaaaaa-1', 'aaaaaaaa-2', 'bbbbbbbb-3']
    let i = 0
    expect(novoIdDePessoa(['pessoa-aaaaaaaa'], () => seq[i++])).toBe('pessoa-bbbbbbbb')
    expect(novoIdDePessoa([])).toMatch(/^pessoa-[a-z0-9]{8}$/)
  })
})
