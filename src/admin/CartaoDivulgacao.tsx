import { useCallback, useEffect, useState } from 'react'
import { BellOff, BellRing, Megaphone, RefreshCw } from 'lucide-react'
import { mesesParaMarcar, mesPorExtenso, rotuloDoHistorico, situacaoDoProximo, type EstadoDivulgacao } from './divulgacao'

type Api = <T>(rota: string, metodo?: string, corpo?: unknown, signal?: AbortSignal) => Promise<T>

const TOM = {
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  alerta: 'border-amber-200 bg-amber-50 text-amber-950',
  parado: 'border-red-200 bg-red-50 text-red-900',
}

/**
 * Cartão «Divulgação no grupo» (SOL-20261231-02). A VPS envia a imagem do mês no último dia do mês
 * anterior, às 18h, depois de uma prévia no WhatsApp do dono. Aqui o dono vê o estado e ajusta.
 */
export function CartaoDivulgacao({ api }: { api: Api }) {
  const [estado, setEstado] = useState<EstadoDivulgacao | null>(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [marcarAte, setMarcarAte] = useState('')

  const carregar = useCallback(async (signal?: AbortSignal) => {
    setErro('')
    try {
      const r = await api<EstadoDivulgacao>('/divulgacao', 'GET', undefined, signal)
      setEstado(r); setMarcarAte(r.divulgadoAte ?? '')
    } catch (falha) {
      if (!signal?.aborted) setErro(falha instanceof Error ? falha.message : 'Não foi possível ler a divulgação.')
    }
  }, [api])

  useEffect(() => {
    const controle = new AbortController()
    void carregar(controle.signal)
    return () => controle.abort()
  }, [carregar])

  const agir = async (corpo: Record<string, unknown>, confirmar?: string) => {
    if (ocupado || (confirmar && !window.confirm(confirmar))) return
    setOcupado(true); setErro('')
    try {
      const r = await api<EstadoDivulgacao>('/divulgacao', 'POST', corpo)
      setEstado(r); setMarcarAte(r.divulgadoAte ?? '')
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'A alteração não foi gravada.')
    } finally { setOcupado(false) }
  }

  const situacao = estado ? situacaoDoProximo(estado) : null
  const proximo = estado?.proximo.mes ?? ''

  return (
    <section aria-labelledby="titulo-divulgacao" className="rounded-2xl border-2 border-sky-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2"><Megaphone className="h-5 w-5 text-sky-700" aria-hidden /><h3 id="titulo-divulgacao" className="text-lg font-bold text-gray-900">Divulgação no grupo</h3></div>
          <p className="mt-1 text-xs text-gray-500">A imagem da escala do mês sai no grupo da portaria no último dia do mês anterior, às 18h, com a legenda «Escala geral de Porteiros - Mês». Na véspera, a prévia chega ao seu WhatsApp; se você não cancelar, ela sai. Fixar a mensagem no grupo continua sendo à mão.</p>
        </div>
        <button type="button" onClick={() => void carregar()} disabled={ocupado} title="Lê de novo o estado da divulgação na VPS" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-sky-200 bg-white px-3 text-sm font-semibold text-sky-800 transition hover:bg-sky-50 disabled:opacity-50"><RefreshCw className="h-4 w-4" aria-hidden /> Atualizar</button>
      </div>

      {erro && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
      {!estado && !erro && <p role="status" className="mt-3 text-sm text-gray-500">Lendo a divulgação…</p>}

      {estado && situacao && <>
        <p role="status" className={`mt-4 rounded-xl border px-3 py-2 text-sm font-medium ${TOM[situacao.tom]}`}>{situacao.texto}</p>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-xl bg-gray-50 p-3"><dt className="text-xs font-semibold text-gray-500">Divulgado até</dt><dd className="mt-1 font-bold text-gray-900">{mesPorExtenso(estado.divulgadoAte)}</dd></div>
          <div className="rounded-xl bg-gray-50 p-3"><dt className="text-xs font-semibold text-gray-500">Próximo envio</dt><dd className="mt-1 font-bold text-gray-900">{mesPorExtenso(proximo)}</dd></div>
        </dl>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          {estado.proximo.naoEnviar
            ? <button type="button" disabled={ocupado} onClick={() => void agir({ acao: 'reativar', mes: proximo })} title="Volta a enviar a escala deste mês no horário programado" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-50"><BellRing className="h-4 w-4" aria-hidden /> Reativar envio de {mesPorExtenso(proximo)}</button>
            : <button type="button" disabled={ocupado} onClick={() => void agir({ acao: 'nao-enviar', mes: proximo }, `Não enviar a escala de ${mesPorExtenso(proximo)} ao grupo?`)} title="Segura o envio automático deste mês (prévia e grupo)" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-800 transition hover:bg-red-50 disabled:opacity-50"><BellOff className="h-4 w-4" aria-hidden /> Não enviar este mês</button>}
          <label className="block text-xs font-semibold text-gray-600">Marcar divulgado até
            <select value={marcarAte} disabled={ocupado} onChange={(e) => setMarcarAte(e.target.value)} title="Use quando você mesmo postou a escala no grupo" className="mt-1 block min-h-11 rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200">
              <option value="">nenhum mês</option>
              {mesesParaMarcar(estado.divulgadoAte ?? proximo).map((m) => <option key={m} value={m}>{mesPorExtenso(m)}</option>)}
            </select>
          </label>
          <button type="button" disabled={ocupado || marcarAte === (estado.divulgadoAte ?? '')} onClick={() => void agir({ acao: 'marcar', ate: marcarAte || null }, `Marcar a escala como divulgada até ${mesPorExtenso(marcarAte || null)}? Alterações nesse período passam a avisar os afetados.`)} title="Grava o novo marcador na VPS" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-sky-200 bg-white px-4 text-sm font-semibold text-sky-800 transition hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-50">Gravar marcador</button>
        </div>

        {!!estado.historico.length && <details className="mt-4 text-sm"><summary className="cursor-pointer font-semibold text-gray-700" title="Últimas ações da divulgação">Histórico</summary>
          <ul className="mt-2 space-y-1 text-gray-600">{[...estado.historico].reverse().map((h, i) => <li key={`${h.em}-${i}`}>{rotuloDoHistorico(h)}</li>)}</ul>
        </details>}
      </>}
    </section>
  )
}
