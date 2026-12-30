/**
 * EDITOR DA MALHA — a lógica pura da tela única de dias, recorrências, turnos, quantidade de pessoas
 * e exceções por data. SOL-20261230-35 / DEC-20261230-17 (30/12/2026).
 *
 * Antes desta tela, só a quantidade de pessoas era editável (SOL-20261229-131); dias, turnos e
 * recorrências exigiam editar `config.json` à mão. Agora tudo é dado editado aqui, e a configuração
 * salva é a MESMA que alimenta gerador, validação, estatísticas e publicação — não há cópia paralela.
 *
 * Cada linha do editor é UMA regra com UM turno: assim a quantidade de pessoas é sempre por slot e
 * dois turnos no mesmo dia são duas linhas. Regras antigas com vários turnos são expandidas na
 * entrada (`linhasDaMalha`), preservando a quantidade de cada uma.
 */
import { ehDataValida, formatarBR, NOMES_DIA, type DataISO } from '../dominio/datas'
import { ROTULO_TURNO, type ExcecaoMalha, type Malha, type RegraMalha, type TipoTurno } from '../dominio/tipos'

export type Recorrencia = 'semanal' | 'ocorrencia' | 'cadaNDias'

export function recorrenciaDe(r: RegraMalha): Recorrencia {
  if (r.cadaNDias != null) return 'cadaNDias'
  if (r.somenteOcorrencia != null) return 'ocorrencia'
  return 'semanal'
}

/** As regras como o editor as mostra: uma por turno, com a quantidade explícita. */
export function linhasDaMalha(malha: Malha, capacidadePadrao: number): RegraMalha[] {
  return malha.regras.flatMap((r) => r.turnos.map((turno) => ({ ...r, turnos: [turno], capacidade: r.capacidade ?? capacidadePadrao })))
}

export function normalizarMalha(malha: Malha, capacidadePadrao: number): Malha {
  return { regras: linhasDaMalha(malha, capacidadePadrao), excecoes: [...(malha.excecoes ?? [])] }
}

export function adicionarRegra(malha: Malha, capacidadePadrao: number): Malha {
  const m = normalizarMalha(malha, capacidadePadrao)
  return { ...m, regras: [...m.regras, { diaSemana: 0, turnos: ['NOITE'], capacidade: capacidadePadrao }] }
}

export function removerRegra(malha: Malha, indice: number, capacidadePadrao: number): Malha {
  const m = normalizarMalha(malha, capacidadePadrao)
  return { ...m, regras: m.regras.filter((_, i) => i !== indice) }
}

/** Atualiza uma linha. Trocar a recorrência limpa os campos da recorrência anterior. */
export function atualizarRegra(
  malha: Malha, indice: number, capacidadePadrao: number,
  mudanca: { diaSemana?: number; turno?: TipoTurno; rotulo?: string; capacidade?: number; recorrencia?: Recorrencia; ocorrencia?: number; cadaNDias?: number; ancora?: DataISO },
): Malha {
  const m = normalizarMalha(malha, capacidadePadrao)
  const regras = m.regras.map((r, i) => {
    if (i !== indice) return r
    const nova: RegraMalha = { ...r }
    if (mudanca.diaSemana != null) nova.diaSemana = mudanca.diaSemana
    if (mudanca.turno) nova.turnos = [mudanca.turno]
    if (mudanca.capacidade != null) nova.capacidade = mudanca.capacidade
    if (mudanca.rotulo !== undefined) {
      const t = mudanca.rotulo.trim()
      if (t) nova.rotulo = t.toLocaleUpperCase('pt-BR')
      else delete nova.rotulo
    }
    const rec = mudanca.recorrencia ?? recorrenciaDe(nova)
    if (rec === 'semanal') { delete nova.somenteOcorrencia; delete nova.cadaNDias; delete nova.ancora }
    if (rec === 'ocorrencia') {
      delete nova.cadaNDias; delete nova.ancora
      nova.somenteOcorrencia = mudanca.ocorrencia ?? nova.somenteOcorrencia ?? 1
    }
    if (rec === 'cadaNDias') {
      delete nova.somenteOcorrencia
      nova.cadaNDias = mudanca.cadaNDias ?? nova.cadaNDias ?? 14
      if (mudanca.ancora !== undefined) nova.ancora = mudanca.ancora
    }
    return nova
  })
  return { ...m, regras }
}

export function adicionarExcecao(malha: Malha, tipo: ExcecaoMalha['tipo'], data: DataISO, capacidadePadrao: number): Malha {
  const m = normalizarMalha(malha, capacidadePadrao)
  const nova: ExcecaoMalha = tipo === 'extra'
    ? { tipo, data, turno: 'NOITE', capacidade: capacidadePadrao }
    : tipo === 'mover' ? { tipo, data, para: data } : { tipo, data }
  return { ...m, excecoes: [...(m.excecoes ?? []), nova] }
}

export function removerExcecao(malha: Malha, indice: number, capacidadePadrao: number): Malha {
  const m = normalizarMalha(malha, capacidadePadrao)
  return { ...m, excecoes: (m.excecoes ?? []).filter((_, i) => i !== indice) }
}

export function atualizarExcecao(malha: Malha, indice: number, capacidadePadrao: number, mudanca: Partial<{
  data: DataISO; para: DataISO; turno: TipoTurno | ''; rotulo: string; capacidade: number; motivo: string
}>): Malha {
  const m = normalizarMalha(malha, capacidadePadrao)
  const excecoes = (m.excecoes ?? []).map((e, i) => {
    if (i !== indice) return e
    const n = { ...e } as ExcecaoMalha & Record<string, unknown>
    if (mudanca.data !== undefined) n.data = mudanca.data
    if (mudanca.para !== undefined && n.tipo === 'mover') n.para = mudanca.para
    if (mudanca.capacidade != null && n.tipo === 'extra') n.capacidade = mudanca.capacidade
    if (mudanca.turno !== undefined) {
      if (n.tipo === 'extra') n.turno = mudanca.turno || 'NOITE'
      else if (mudanca.turno) n.turno = mudanca.turno
      else delete n.turno
    }
    if (mudanca.rotulo !== undefined) {
      const t = mudanca.rotulo.trim()
      if (t) n.rotulo = t.toLocaleUpperCase('pt-BR')
      else delete n.rotulo
    }
    if (mudanca.motivo !== undefined) {
      if (mudanca.motivo.trim()) n.motivo = mudanca.motivo
      else delete n.motivo
    }
    return n as ExcecaoMalha
  })
  return { ...m, excecoes }
}

/** Frase da regra em linguagem comum: "1º sábado do mês · Tarde · ENSAIO · 2 pessoas". */
export function descreverRegra(r: RegraMalha, capacidadePadrao: number): string {
  const dia = NOMES_DIA[r.diaSemana] ?? `dia ${r.diaSemana}`
  const quando = r.cadaNDias != null
    ? `${dia}, a cada ${r.cadaNDias} dia(s)${r.ancora ? ` desde ${formatarBR(r.ancora)}` : ''}`
    : r.somenteOcorrencia != null
      ? `${r.somenteOcorrencia}${r.diaSemana === 0 || r.diaSemana === 6 ? 'º' : 'ª'} ${dia} do mês`
      : `${r.diaSemana === 0 || r.diaSemana === 6 ? 'todo' : 'toda'} ${dia}`
  const turno = r.turnos.map((t) => ROTULO_TURNO[t] ?? t).join(', ')
  const n = r.capacidade ?? capacidadePadrao
  return `${quando} · ${turno}${r.rotulo ? ` · ${r.rotulo}` : ''} · ${n} pessoa${n === 1 ? '' : 's'}`
}

/**
 * Problemas que impedem a geração ou indicam engano. A tela mostra todos; a geração recusa os que
 * `construirGrade` recusaria (data inexistente), com a mesma frase.
 */
export function problemasDaMalha(malha: Malha, capacidadePadrao: number): string[] {
  const p: string[] = []
  const linhas = linhasDaMalha(malha, capacidadePadrao)
  if (linhas.length === 0) p.push('Nenhum dia de escala cadastrado: cadastre pelo menos um dia e turno.')
  const vistos = new Set<string>()
  linhas.forEach((r, i) => {
    const desc = `Linha ${i + 1} (${descreverRegra(r, capacidadePadrao)})`
    if (!Number.isInteger(r.capacidade) || (r.capacidade ?? 0) < 1) p.push(`${desc}: informe pelo menos 1 pessoa.`)
    if (r.cadaNDias != null && (!r.ancora || !ehDataValida(r.ancora))) p.push(`${desc}: informe a data de início da repetição.`)
    if (r.somenteOcorrencia != null && (r.somenteOcorrencia < 1 || r.somenteOcorrencia > 5)) p.push(`${desc}: a ocorrência do mês vai de 1 a 5.`)
    const chave = JSON.stringify([r.diaSemana, r.turnos[0], r.somenteOcorrencia ?? null, r.cadaNDias ?? null, r.ancora ?? null, r.rotulo ?? ''])
    if (vistos.has(chave)) p.push(`${desc}: está repetida — os dois turnos iguais seriam criados no mesmo dia.`)
    vistos.add(chave)
  })
  ;(malha.excecoes ?? []).forEach((e, i) => {
    const desc = `Exceção ${i + 1}`
    if (!ehDataValida(e.data)) p.push(`${desc}: a data não existe no calendário.`)
    if (e.tipo === 'mover' && !ehDataValida(e.para)) p.push(`${desc}: a nova data não existe no calendário.`)
    if (e.tipo === 'mover' && e.para === e.data) p.push(`${desc}: a nova data é igual à original.`)
    if (e.tipo === 'extra' && (!Number.isInteger(e.capacidade) || e.capacidade < 1)) p.push(`${desc}: informe pelo menos 1 pessoa.`)
  })
  return p
}
