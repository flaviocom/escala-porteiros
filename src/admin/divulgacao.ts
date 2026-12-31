/**
 * 📣 DIVULGAÇÃO MENSAL NO GRUPO — o que o administrador mostra e pode ajustar (SOL-20261231-02).
 *
 * A VPS decide e envia (scripts/vps/divulgacao.py). A tela só mostra o estado e permite três ajustes:
 * "Não enviar este mês", reativar e marcar à mão até que mês a escala já foi divulgada.
 * Liberar a trava "aguardando-motor-final" NÃO é da tela: é um comando na VPS.
 */

export interface HistoricoDivulgacao {
  mes: string
  tipo: string
  origem: string
  em: string
  versao?: string
}

export interface EstadoDivulgacao {
  ativo: boolean
  grupoConfigurado: boolean
  divulgadoAte: string | null
  proximo: {
    mes: string
    previaEm: string
    envioEm: string
    limite: string
    trava: string | null
    naoEnviar: boolean
    previaEnviadaEm: string | null
  }
  naoEnviar: string[]
  travas: Record<string, string>
  historico: HistoricoDivulgacao[]
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** "2027-01" → "janeiro/2027". Valor fora do formato volta como veio (nunca inventa). */
export function mesPorExtenso(mes: string | null | undefined): string {
  if (!mes) return 'nenhum mês'
  const m = /^(\d{4})-(\d{2})$/.exec(mes)
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return mes
  return `${MESES[Number(m[2]) - 1]}/${m[1]}`
}

/** "2026-12-31T18:00-03:00" → "31/12/2026 às 18:00", lendo o relógio que a VPS já mandou em São Paulo. */
export function dataHoraBr(iso: string | null | undefined): string {
  if (!iso) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]} às ${m[4]}:${m[5]}` : iso
}

/** Frase única de situação do próximo envio — a primeira coisa que o dono lê no cartão. */
export function situacaoDoProximo(e: EstadoDivulgacao): { texto: string; tom: 'ok' | 'alerta' | 'parado' } {
  const p = e.proximo
  const mes = mesPorExtenso(p.mes)
  if (!e.ativo) return { texto: 'Divulgação automática ainda não instalada na VPS.', tom: 'parado' }
  if (!e.grupoConfigurado) return { texto: 'Grupo não configurado na VPS: nada vai ao grupo.', tom: 'parado' }
  if (p.naoEnviar) return { texto: `A escala de ${mes} NÃO será enviada (decisão sua). Reative para enviar.`, tom: 'parado' }
  if (p.trava) return { texto: `Envio de ${mes} travado: ${p.trava === 'aguardando-motor-final' ? 'aguardando a escala final ser publicada' : p.trava}.`, tom: 'alerta' }
  if (p.previaEnviadaEm) return { texto: `Prévia de ${mes} enviada ao seu WhatsApp em ${dataHoraBr(p.previaEnviadaEm)}. Sai no grupo em ${dataHoraBr(p.envioEm)}.`, tom: 'ok' }
  return { texto: `${mes[0].toUpperCase()}${mes.slice(1)}: prévia em ${dataHoraBr(p.previaEm)}, grupo em ${dataHoraBr(p.envioEm)}.`, tom: 'ok' }
}

const ROTULOS: Record<string, string> = {
  mensal: 'Enviada ao grupo', atualizada: 'ATUALIZADA enviada ao grupo', marcado: 'Marcada à mão',
  'nao-enviar': 'Não enviar', reativado: 'Reativada', travado: 'Travada', liberado: 'Liberada',
  'foto-inicial': 'Versão conhecida gravada',
}

export function rotuloDoHistorico(h: HistoricoDivulgacao): string {
  return `${ROTULOS[h.tipo] ?? h.tipo} · ${mesPorExtenso(h.mes === '-' ? null : h.mes)} · ${dataHoraBr(h.em)}`
}

/** Próximos 12 meses a partir do mês informado, para o seletor "Divulgado até". */
export function mesesParaMarcar(base: string, quantidade = 12): string[] {
  const m = /^(\d{4})-(\d{2})$/.exec(base)
  if (!m) return []
  let ano = Number(m[1])
  let mes = Number(m[2]) - 2 // começa no mês anterior ao informado
  const saida: string[] = []
  for (let i = 0; i < quantidade; i++) {
    mes += 1
    if (mes > 12) { mes = 1; ano += 1 }
    if (mes < 1) { mes = 12; ano -= 1 }
    saida.push(`${ano}-${String(mes).padStart(2, '0')}`)
  }
  return saida
}
