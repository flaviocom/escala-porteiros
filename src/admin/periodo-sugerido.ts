import type { DataISO } from '../dominio/datas'
import { diferencaEmDias, formatarBR, somarDias } from '../dominio/datas'

export function sugerirInicioEscala(blocos: { fim: DataISO }[], hoje: DataISO): { inicio: DataISO; motivo: string } {
  const amanha = somarDias(hoje, 1)
  const ultimoFim = blocos.map((bloco) => bloco.fim).sort().at(-1)
  if (ultimoFim && diferencaEmDias(ultimoFim, amanha) < 0) {
    const inicio = somarDias(ultimoFim, 1)
    return { inicio, motivo: `O último bloco publicado termina em ${formatarBR(ultimoFim)}. A sugestão começa no dia seguinte, ${formatarBR(inicio)}.` }
  }
  return {
    inicio: amanha,
    motivo: ultimoFim
      ? `O bloco publicado já terminou em ${formatarBR(ultimoFim)}. A sugestão começa amanhã, ${formatarBR(amanha)}.`
      : `A sugestão começa amanhã, ${formatarBR(amanha)}.`,
  }
}
