/**
 * Tipos de lembrete e modelos de mensagem — a parte pura do editor (SOL-20261229-30).
 *
 * A autoridade é o servidor (`scripts/vps/mensagens.py`): ele recusa variável desconhecida e
 * troca de modelo sem histórico. Aqui só se antecipa o aviso na tela e se monta, ao salvar, a
 * versão nova com o texto anterior guardado — é isso que permite "voltar ao modelo anterior".
 */
export type Cobertura = 'semana' | 'turno' | 'alteracao'
export type Tamanho = 'curto' | 'medio' | 'longo'
export type VersaoModelo = { texto: string; versao: number; atualizadoEm?: string }
export type ModeloLembrete = {
  texto: string
  objetivo: string
  tamanho: Tamanho
  padrao: string | null
  versao: number
  historico: VersaoModelo[]
  atualizadoEm?: string
}
export type Lembrete = {
  id: string
  nome: string
  ativo: boolean
  cobertura: Cobertura
  dias: number[]
  antecedencia: number
  hora: string
  modelo: ModeloLembrete
}
export type CatalogoModelos = {
  variaveis: Record<string, string>
  opcionais: string[]
  aprovados: Record<string, { nome: string; texto: string }>
}

export const LIMITE_HISTORICO = 20
export const DIAS_SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'] as const
const DIAS_EXTENSO = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo']
const TOKEN = /\{([^{}]*)\}/g

export function variaveisDoTexto(texto: string): string[] {
  return [...texto.matchAll(TOKEN)].map((m) => m[1])
}

/** Mesmas regras do servidor, em linguagem simples. Lista vazia = modelo válido. */
export function errosDoTexto(texto: string, cobertura: Cobertura, variaveis: Record<string, string>): string[] {
  if (!texto.trim()) return ['o modelo está vazio']
  const erros: string[] = []
  if (texto.length > 2000) erros.push('o modelo passa de 2000 caracteres')
  const usadas = variaveisDoTexto(texto)
  const desconhecidas = [...new Set(usadas.filter((v) => !(v in variaveis)))].sort()
  if (desconhecidas.length) erros.push(`variável desconhecida: ${desconhecidas.map((v) => `{${v}}`).join(', ')}`)
  if (/[{}]/.test(texto.replace(TOKEN, ''))) erros.push('há chave { ou } sem par')
  if (cobertura === 'semana' && !usadas.includes('turnos')) erros.push('o resumo semanal precisa de {turnos}')
  if (cobertura === 'turno' && !usadas.includes('data') && !usadas.includes('turnos')) erros.push('o lembrete precisa de {data} ou {turnos}')
  if (cobertura === 'alteracao' && !usadas.includes('mudancas')) erros.push('o aviso de alteração precisa de {mudancas}')
  return erros
}

export function inserirVariavel(texto: string, inicio: number, fim: number, nome: string): { texto: string; cursor: number } {
  const trecho = `{${nome}}`
  return { texto: texto.slice(0, inicio) + trecho + texto.slice(fim), cursor: inicio + trecho.length }
}

export function descreverAgenda(l: Lembrete): string {
  if (l.cobertura === 'alteracao') return 'Depois de uma alteração publicada, após alguns minutos de estabilidade'
  if (l.cobertura === 'semana') {
    const dias = [...l.dias].sort((a, b) => a - b).map((d) => DIAS_EXTENSO[d - 1])
    return dias.length ? `Toda ${dias.join(', ')} às ${l.hora}, com os turnos até domingo` : 'Escolha ao menos um dia'
  }
  const quando = l.antecedencia === 0 ? 'No dia do turno' : l.antecedencia === 1 ? 'Na véspera do turno' : `${l.antecedencia} dias antes do turno`
  return `${quando}, às ${l.hora}`
}

export function novoLembrete(catalogo: CatalogoModelos | null, existentes: Lembrete[], cobertura: Cobertura = 'turno'): Lembrete {
  let n = existentes.length + 1
  while (existentes.some((l) => l.id === `${cobertura === 'alteracao' ? 'alteracao' : 'lembrete'}-${n}`)) n += 1
  const padrao = cobertura === 'semana' ? 'neutro-semanal-v1' : cobertura === 'alteracao' ? 'neutro-alteracao-v1' : 'neutro-vespera-v1'
  const nome = cobertura === 'semana' ? 'Novo resumo' : cobertura === 'alteracao' ? 'Novo aviso de alteração' : 'Novo lembrete'
  const id = cobertura === 'alteracao' ? `alteracao-${n}` : `lembrete-${n}`
  return {
    id, nome, ativo: false, cobertura,
    dias: cobertura === 'semana' ? [1] : [], antecedencia: cobertura === 'semana' ? 0 : 1, hora: cobertura === 'semana' ? '08:00' : '18:00',
    modelo: { texto: catalogo?.aprovados[padrao]?.texto ?? (cobertura === 'semana' ? 'Olá, {nome}!\n{turnos}' : cobertura === 'alteracao' ? 'Olá, {nome}! Houve uma alteração na escala.\n{mudancas}' : 'Olá, {nome}! {dia}, {data}: {turno}'),
      objetivo: '', tamanho: 'medio', padrao: catalogo?.aprovados[padrao] ? padrao : null, versao: 1, historico: [] },
  }
}

export function lembretesIniciais(catalogo: CatalogoModelos | null): Lembrete[] {
  const semanal = { ...novoLembrete(catalogo, [], 'semana'), id: 'semanal', nome: 'Resumo semanal', ativo: true }
  const vespera = { ...novoLembrete(catalogo, [semanal], 'turno'), id: 'vespera', nome: 'Lembrete de véspera', ativo: true }
  const alteracao = { ...novoLembrete(catalogo, [semanal, vespera], 'alteracao'), id: 'alteracao', nome: 'Aviso de alteração', ativo: false,
    dias: [1], antecedencia: 0, hora: '09:00', modelo: { ...novoLembrete(catalogo, [semanal, vespera], 'alteracao').modelo,
      objetivo: 'Avisar somente o que mudou nos próximos turnos da pessoa, incluindo dispensa quando aplicável.' } }
  return [semanal, vespera, alteracao]
}

/** Ao salvar: todo lembrete cujo TEXTO mudou ganha versão nova e guarda o texto anterior. */
export function versionarModelos(salvos: Lembrete[], atuais: Lembrete[], agoraIso: string): Lembrete[] {
  return atuais.map((l) => {
    const antes = salvos.find((s) => s.id === l.id)
    if (!antes || antes.modelo.texto === l.modelo.texto) return antes ? { ...l, modelo: { ...l.modelo, versao: antes.modelo.versao, historico: antes.modelo.historico } } : l
    const anterior: VersaoModelo = { texto: antes.modelo.texto, versao: antes.modelo.versao, ...(antes.modelo.atualizadoEm ? { atualizadoEm: antes.modelo.atualizadoEm } : {}) }
    return { ...l, modelo: { ...l.modelo, versao: antes.modelo.versao + 1, atualizadoEm: agoraIso,
      historico: [...antes.modelo.historico, anterior].slice(-LIMITE_HISTORICO) } }
  })
}

export function textoAnterior(l: Lembrete): string | null {
  return l.modelo.historico.length ? l.modelo.historico[l.modelo.historico.length - 1].texto : null
}

export function situacaoDoModelo(l: Lembrete, catalogo: CatalogoModelos | null): string {
  const aprovado = l.modelo.padrao ? catalogo?.aprovados[l.modelo.padrao] : undefined
  if (aprovado && aprovado.texto === l.modelo.texto) return `Modelo aprovado · ${aprovado.nome}`
  return `Modelo personalizado · versão ${l.modelo.versao}`
}

/** Dia em que o lembrete dispararia a seguir (base da prévia), no calendário de São Paulo. */
export function proximoDisparo(l: Lembrete, hojeIso: string): string {
  const [a, m, d] = hojeIso.split('-').map(Number)
  const base = new Date(a, m - 1, d)
  for (let n = 0; n < 14; n += 1) {
    const dia = new Date(a, m - 1, d + n)
    const iso = dia.getDay() || 7
    if (l.cobertura === 'turno' || l.dias.includes(iso)) {
      return `${dia.getFullYear()}-${String(dia.getMonth() + 1).padStart(2, '0')}-${String(dia.getDate()).padStart(2, '0')}`
    }
  }
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`
}

export function validarLembrete(l: unknown): l is Lembrete {
  if (!l || typeof l !== 'object') return false
  const x = l as Lembrete
  return typeof x.id === 'string' && typeof x.nome === 'string' && typeof x.ativo === 'boolean'
    && (x.cobertura === 'semana' || x.cobertura === 'turno' || x.cobertura === 'alteracao') && Array.isArray(x.dias) && x.dias.every((d) => Number.isInteger(d))
    && Number.isInteger(x.antecedencia) && typeof x.hora === 'string' && !!x.modelo && typeof x.modelo.texto === 'string'
    && typeof x.modelo.objetivo === 'string' && ['curto', 'medio', 'longo'].includes(x.modelo.tamanho)
    && Number.isInteger(x.modelo.versao) && Array.isArray(x.modelo.historico)
}
