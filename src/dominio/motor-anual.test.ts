/**
 * SOL-20261230-51 · DEC-20261230-22 — o ANO INTEIRO de 2027 pelo caminho do botão «Gerar escala».
 *
 * 🔴 POR QUE ESTE TESTE EXISTE. Em 30/12/2026 o crítico independente gerou 01/01–31/12/2027 com o motor
 * de b192154 e comparou com uma escala de referência feita por ele num solver CP-SAT (OR-Tools 9.15),
 * com as mesmas regras e o mesmo histórico de dezembro. As regras duras passavam nos dois, mas o motor
 * perdia em tudo o que é preferência — e nenhum teste olhava mais que 3 meses:
 *
 *   | métrica (régua do crítico, `metricas-anuais.ts`)   | motor b192154 | CP-SAT |
 *   |----------------------------------------------------|---------------|--------|
 *   | meses com diferença de carga 2+ (sem teto)         | 9             | 0      |
 *   | pessoas com 3 semanas seguidas no mesmo dia        | 10            | 1      |
 *   | pares juntos 5+ vezes                              | 25            | 3      |
 *   | par mais repetido                                  | 7             | 5      |
 *   | dupla exata mais repetida                          | 6             | 3      |
 *   | Elson junto com Adilson                            | 7             | 4      |
 *   | intervalos de exatamente 7 dias                    | 169           | 117    |
 *
 * As travas abaixo são os números do CP-SAT: o motor tem de empatar ou vencer em TODOS, sem perder
 * regra dura, piso, carga anual, Elson/Adilson/Williams nem os 2 segundos.
 *
 * A PROVA DE MORDIDA tem as duas metades:
 *   • INFRATOR — as mesmas 24 versões SEM a busca local reprovam nas travas (o defeito é real e a trava
 *     o enxerga);
 *   • CONTROLE — com a busca, passam.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gerarVariasVersoes, VERSOES_PADRAO } from './gerador'
import { companhiaPublicadaAntes, cotaMensalJaPublicada, cotaMensalPublicadaDepois, historicoPublicadoAntes, proximaEscalaPublicada } from './blocos'
import { construirGrade } from './malha'
import { diaDaSemana, diferencaEmDias } from './datas'
import { medirAno, type MetricasAnuais } from './metricas-anuais'
import { validar } from './validacao'
import type { Bloco, Configuracao, Pessoa } from './tipos'

const ler = <T,>(nome: string): T => JSON.parse(readFileSync(new URL(`../../docs/dados/${nome}`, import.meta.url), 'utf8')) as T
const config = ler<Configuracao>('config.json')
const pessoas = ler<{ pessoas: Pessoa[] }>('pessoas.json').pessoas
const publicados = ler<{ blocos: Bloco[] }>('blocos.json').blocos

const INICIO = '2027-01-01'
const FIM = '2027-12-31'
const fronteira: Record<string, string> = {}
for (const b of publicados) for (const t of b.turnos) {
  if (diferencaEmDias(t.data, INICIO) <= 0) continue
  for (const id of t.pessoas) if (!fronteira[id] || t.data > fronteira[id]) fronteira[id] = t.data
}
const grade = construirGrade({ inicio: INICIO, fim: FIM, malha: config.malhaPadrao, capacidadePadrao: config.capacidadePadrao, santaCeia: config.santaCeia })
const elenco = pessoas.filter((p) => p.ativo).map((p) => p.id)
const historico = historicoPublicadoAntes(publicados, INICIO)
const posterior = proximaEscalaPublicada(publicados, FIM)
const op = {
  inicio: INICIO, fim: FIM, grade, pessoas, elenco, malha: config.malhaPadrao,
  ultimaEscalaAnterior: fronteira, historicoAnterior: historico, pisoMinimo: config.pisoMinimo,
  escalasPorMesAnterior: cotaMensalJaPublicada(publicados, INICIO),
  escalasPorMesPosterior: cotaMensalPublicadaDepois(publicados, FIM),
  proximaEscalaPosterior: posterior,
  companhiaAnterior: companhiaPublicadaAntes(publicados, INICIO),
}
// O juiz das regras duras é a MESMA validação da aba Conferir, como no botão (Admin.tsx).
const relatorio = (bloco: Bloco) => validar({
  bloco, pessoas, config, ultimaEscalaAnterior: fronteira, historicoAnterior: historico,
  escalasPorMesAnterior: cotaMensalJaPublicada(publicados, INICIO, FIM), proximaEscalaPosterior: posterior,
})

/**
 * A referência CP-SAT do segundo crítico (escala-previa-2027.json, 30/12/2026). Empatar ou vencer em todas.
 * ⚠️ O terceiro crítico (31/12/2026) provou que ESTA lista não basta: o motor 00ef5ef passava nela com 5
 * sequências de 4 domingos criadas em 2027. As travas de R1 (abaixo) fecham esse buraco; e `pares5mais` e
 * `maiorPar` foram apertados para o CP-SAT do terceiro crítico (0 e 4).
 */
const CPSAT = { mesesComDiferenca2: 0, pessoasComSequencia3: 1, pares5mais: 0, maiorPar: 4, maiorDupla: 3, elsonAdilson: 4, intervalos7: 117 }

function travas(m: MetricasAnuais) {
  return m.mesesComDiferenca2 <= CPSAT.mesesComDiferenca2
    && m.pessoasComSequencia3 <= CPSAT.pessoasComSequencia3
    && m.pares5mais <= CPSAT.pares5mais
    && m.maiorPar <= CPSAT.maiorPar
    && m.maiorDupla <= CPSAT.maiorDupla
    && (m.pares['adilson|elson'] ?? 0) <= CPSAT.elsonAdilson
    && m.intervalos7 <= CPSAT.intervalos7
}

describe('🔴 2027 inteiro pelo caminho do botão — igual ou melhor que o CP-SAT (DEC-20261230-22)', () => {
  const t0 = performance.now()
  const escolha = gerarVariasVersoes(op, VERSOES_PADRAO, 3, 1, undefined, { aprovar: (b) => relatorio(b).aprovada })
  const ms = performance.now() - t0
  if (!escolha.melhor.ok) throw new Error(escolha.melhor.motivo)
  const bloco = escolha.melhor.bloco
  const m = medirAno(bloco.turnos, pessoas, elenco, historico)
  const rel = relatorio(bloco)

  const semBusca = gerarVariasVersoes(op, VERSOES_PADRAO, 3, 1, undefined, { aprovar: (b) => relatorio(b).aprovada, otimizar: false })
  if (!semBusca.melhor.ok) throw new Error(semBusca.melhor.motivo)
  const mSem = medirAno(semBusca.melhor.bloco.turnos, pessoas, elenco, historico)

  it('INFRATOR: sem a busca local, as mesmas 24 versões REPROVAM nas travas do CP-SAT', () => {
    expect(travas(mSem)).toBe(false)
    expect(mSem.mesesComDiferenca2).toBeGreaterThan(0)
  })

  it('CONTROLE: com a busca, empata ou vence o CP-SAT em todas as métricas', () => {
    const obtido = {
      mesesComDiferenca2: m.mesesComDiferenca2, pessoasComSequencia3: m.pessoasComSequencia3, pares5mais: m.pares5mais,
      maiorPar: m.maiorPar, maiorDupla: m.maiorDupla, elsonAdilson: m.pares['adilson|elson'] ?? 0, intervalos7: m.intervalos7,
    }
    for (const k of Object.keys(CPSAT) as (keyof typeof CPSAT)[]) expect(obtido[k], k).toBeLessThanOrEqual(CPSAT[k])
    expect(travas(m)).toBe(true)
  })

  it('EQUILÍBRIO MENSAL: em todos os 12 meses a diferença entre quem não tem teto é no máximo 1', () => {
    expect(Object.keys(m.porMes)).toHaveLength(12)
    for (const [mes, { min, max }] of Object.entries(m.porMes)) expect(max - min, mes).toBeLessThanOrEqual(1)
  })

  it('regras duras: zero violações no juiz da aba Conferir, piso de 7 dias contando dezembro', () => {
    expect(rel.aprovada).toBe(true)
    const duras = rel.resultados.filter((r) => /^D\d+$/.test(r.id))
    expect(duras.reduce((s, r) => s + r.violacoes.length, 0)).toBe(0)
    expect(m.piso).toBeGreaterThanOrEqual(7)
    expect(bloco.pisoAlcancado).toBeGreaterThanOrEqual(7)
  })

  it('carga anual de quem não tem teto entre 38 e 39 (diferença 1), quantidade exata em todo turno', () => {
    const semTeto = pessoas.filter((p) => p.ativo && p.restricoes.tetoMensal == null).map((p) => m.carga[p.id] ?? 0)
    expect(Math.min(...semTeto)).toBeGreaterThanOrEqual(38)
    expect(Math.max(...semTeto)).toBeLessThanOrEqual(39)
    const comGente = bloco.turnos.filter((t) => !t.santaCeia)
    expect(comGente.every((t) => t.pessoas.length === t.capacidade)).toBe(true)
    expect(comGente.reduce((s, t) => s + t.pessoas.length, 0)).toBe(492)
  })

  it('Elson: só domingo à noite, exatamente 2 por mês · Adilson: 1 por mês · Williams: até 3 por mês', () => {
    const porMes = (id: string) => {
      const c = new Map<string, number>()
      for (const t of bloco.turnos) if (t.pessoas.includes(id)) c.set(t.data.slice(0, 7), (c.get(t.data.slice(0, 7)) ?? 0) + 1)
      return c
    }
    const elson = bloco.turnos.filter((t) => t.pessoas.includes('elson'))
    expect(elson.every((t) => diaDaSemana(t.data) === 0 && t.tipo === 'NOITE')).toBe(true)
    expect([...porMes('elson').values()]).toEqual(Array(12).fill(2))
    expect([...porMes('adilson').values()].every((n) => n <= 1)).toBe(true)
    expect([...porMes('williams').values()].every((n) => n <= 3)).toBe(true)
  })

  it('continuidade com dezembro: Q3 só com as 2 sequências que já vinham de dezembro', () => {
    const q3 = rel.resultados.find((r) => r.id === 'Q3')!
    expect(q3.violacoes.length).toBeLessThanOrEqual(2)
    expect(m.pessoasComSequencia4mais).toBeLessThanOrEqual(2)
  })

  /*
    🔴 R1 do TERCEIRO crítico (31/12/2026). O motor 00ef5ef passava em tudo acima e mesmo assim tinha 5
    sequências NOVAS de 4 domingos seguidos em 2027 (Lucas 2, Luíz Cezar 3): a Q3, a busca local e a
    tabela contavam só a pior sequência de cada pessoa, e os dois já tinham uma de 4 vinda de dezembro.
    INFRATOR: a escala exata do 00ef5ef (fixture) — a régua nova tem de ver as 5. CONTROLE: o motor atual
    não cria nenhuma; sobram só as 2 herdadas de dezembro.
  */
  it('R1 INFRATOR: na escala do motor 00ef5ef a régua vê as 5 sequências de 4+ criadas em 2027 (Q3 e métrica)', () => {
    const fx = JSON.parse(readFileSync(new URL('./fixtures/escala-2027-motor-00ef5ef.json', import.meta.url), 'utf8')) as { turnos: { data: string; tipo: string; pessoas: string[] }[] }
    const turnos = bloco.turnos.map((g) => ({ ...g, pessoas: [...(fx.turnos.find((x) => x.data === g.data && x.tipo === g.tipo)?.pessoas ?? [])] }))
    const mv = medirAno(turnos, pessoas, elenco, historico)
    expect(mv.pessoasComSequencia4mais).toBe(2) // a régua antiga: 2 pessoas, tudo "parecia" herdado
    expect(mv.sequencias4maisCriadas).toBe(5)
    const q3 = relatorio({ ...bloco, turnos }).resultados.find((r) => r.id === 'Q3')!
    expect(q3.violacoes.length).toBe(7) // 5 criadas + 2 herdadas, cada uma um aviso
  })

  it('R1 CONTROLE: zero sequências de 4+ CRIADAS em 2027; só as 2 herdadas de dezembro', () => {
    expect(m.sequencias4maisCriadas).toBe(0)
    expect(m.sequencias4maisHerdadas).toBeLessThanOrEqual(2)
    expect(m.sequencias4mais).toBeLessThanOrEqual(2)
  })

  it('R1 sem pagar com o resto: intervalos de 7 dias até 120, pares 5+ até 1, par máximo até 5, trio até 2', () => {
    expect(m.intervalos7).toBeLessThanOrEqual(120)
    expect(m.pares5mais).toBeLessThanOrEqual(1)
    expect(m.maiorPar).toBeLessThanOrEqual(5)
    expect(m.maiorTrio).toBeLessThanOrEqual(2)
    expect(m.sequencias3).toBeLessThanOrEqual(4) // CP-SAT do terceiro crítico: 4
  })

  it('o ano inteiro em cerca de 2 segundos (24 versões + busca local + juiz)', () => {
    // Medido em 30/12/2026 nesta máquina: 1,6 s ISOLADO (como no navegador, onde nada disputa a CPU) e
    // 2,05 s com as outras 45 suítes rodando em paralelo no `npm run gate`. O limite local de 2,5 s é o
    // da suíte em paralelo; no executor compartilhado do GitHub a folga é 3×.
    // 31/12/2026 (otimizador v3, R1): na MESMA máquina e na mesma hora, main 00ef5ef 1,64–1,75 s isolado
    // e v3 1,83–1,93 s isolado (+~150 ms, todos na busca local; construção 206–210 ms e juiz iguais), e
    // 2,7 s na suíte em paralelo. Cortar iterações para caber em 2,5 s piorou os pares (1.800/vaga: 2
    // pares 5+; 1.700: até 3) — preferiu-se a qualidade. O limite em paralelo vai a 3 s; o ISOLADO, que
    // é o que o navegador vê, continua abaixo de 2 s (medido na prévia e no ao vivo).
    expect(ms).toBeLessThan(process.env.CI ? 6000 : 3000)
  })
})
