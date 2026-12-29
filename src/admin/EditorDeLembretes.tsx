import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BellRing, Clock3, History, Plus, RotateCcw, Sparkles, Trash2, Undo2, Wand2 } from 'lucide-react'
import {
  DIAS_SEMANA, descreverAgenda, errosDoTexto, inserirVariavel, novoLembrete, proximoDisparo, situacaoDoModelo, textoAnterior,
  type CatalogoModelos, type Cobertura, type Lembrete, type Tamanho,
} from './lembretes'

/**
 * Editor de mensagens e lembretes por escala (SOL-20261229-30), no arranjo da aba «Mensagem + Mídia»
 * do painel de campanhas: objetivo e tamanho à esquerda, modelo editável com as variáveis, prévia
 * real ao lado. O motor só SUGERE o modelo; quem salva é o administrador, no botão do cadastro.
 */
export type ChamadaApi = <T>(rota: string, metodo?: string, corpo?: unknown, signal?: AbortSignal) => Promise<T>
type Previa = { erros: string[]; exemplos: { pessoaId: string; mensagem: string }[]; total?: number; periodo: [string, string] | null }

const estilo = {
  campo: 'mt-1 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200 disabled:bg-gray-50',
  rotulo: 'block text-xs font-semibold text-gray-600',
  secundario: 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50',
}
const { campo, rotulo, secundario } = estilo
const TAMANHOS: { id: Tamanho; texto: string; dica: string }[] = [
  { id: 'curto', texto: 'Curto', dica: 'Até cerca de 350 caracteres' },
  { id: 'medio', texto: 'Médio', dica: 'Até cerca de 700 caracteres' },
  { id: 'longo', texto: 'Longo', dica: 'Até cerca de 1.200 caracteres' },
]

function hojeSaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

/** *negrito* do WhatsApp na prévia, sem HTML vindo do texto. */
// O marcador de negrito do WhatsApp é o caractere 42; montado por código para não parecer markdown.
const MARCA = String.fromCharCode(42)
const TRECHO_NEGRITO = new RegExp(`(\\${MARCA}[^${MARCA}\\n]+\\${MARCA})`, 'g')
function comNegrito(texto: string): ReactNode[] {
  return texto.split(TRECHO_NEGRITO).map((parte, i) => (parte.length > 2 && parte.startsWith(MARCA) && parte.endsWith(MARCA) && !parte.slice(1, -1).includes('\n')
    ? <strong key={i}>{parte.slice(1, -1)}</strong> : <span key={i}>{parte}</span>))
}

export function EditorDeLembretes({ escalaId, escalaNome, salva, idsSalvos, lembretes, horarios, turnos, catalogo, ocupado, api, nomeDe, aoMudar }: {
  escalaId: string
  escalaNome: string
  salva: boolean
  idsSalvos: string[]
  lembretes: Lembrete[]
  horarios: Record<string, string>
  turnos: string[]
  catalogo: CatalogoModelos | null
  ocupado: boolean
  api: ChamadaApi
  nomeDe: (pessoaId: string) => string
  aoMudar: (mudanca: { lembretes?: Lembrete[]; horarios?: Record<string, string> }) => void
}) {
  const [selecionado, setSelecionado] = useState(lembretes[0]?.id ?? '')
  const lem = lembretes.find((l) => l.id === selecionado) ?? lembretes[0]
  const [gerando, setGerando] = useState(false)
  const [avisoMotor, setAvisoMotor] = useState<{ antes: string; erros: string[] } | null>(null)
  const [erroMotor, setErroMotor] = useState('')
  const [dataSimulada, setDataSimulada] = useState('')
  const [previa, setPrevia] = useState<Previa | null>(null)
  const [carregandoPrevia, setCarregandoPrevia] = useState(false)
  const [erroPrevia, setErroPrevia] = useState('')
  const [exemplo, setExemplo] = useState(0)
  const [novoRotulo, setNovoRotulo] = useState('')
  const areaTexto = useRef<HTMLTextAreaElement | null>(null)
  const variaveis = catalogo?.variaveis ?? {}
  const errosLocais = useMemo(() => (lem && catalogo ? errosDoTexto(lem.modelo.texto, lem.cobertura, variaveis) : []), [lem, catalogo, variaveis])
  const referencia = dataSimulada || (lem ? proximoDisparo(lem, hojeSaoPaulo()) : '')

  useEffect(() => { setAvisoMotor(null); setErroMotor(''); setExemplo(0); setDataSimulada('') }, [selecionado, escalaId])

  useEffect(() => {
    if (!lem || !salva || !catalogo) { setPrevia(null); return }
    const controle = new AbortController()
    const espera = window.setTimeout(() => {
      setCarregandoPrevia(true); setErroPrevia('')
      api<Previa>('/modelo/previa', 'POST', { id: escalaId, lembrete: { cobertura: lem.cobertura, antecedencia: lem.antecedencia, dias: lem.dias },
        texto: lem.modelo.texto, data: referencia, horarios }, controle.signal)
        .then((r) => { setPrevia(r); setExemplo(0) })
        .catch((falha: unknown) => { if (!controle.signal.aborted) setErroPrevia(falha instanceof Error ? falha.message : 'Prévia indisponível.') })
        .finally(() => { if (!controle.signal.aborted) setCarregandoPrevia(false) })
    }, 500)
    return () => { controle.abort(); window.clearTimeout(espera) }
  }, [api, escalaId, salva, catalogo, lem?.modelo.texto, lem?.cobertura, lem?.antecedencia, lem?.dias.join(','), referencia, JSON.stringify(horarios)]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!lem) {
    return <section className="rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-center">
      <p className="text-sm text-gray-600">Esta escala ainda não tem lembretes.</p>
      <button type="button" className={`${secundario} mt-3`} disabled={ocupado} title="Cria um lembrete desligado para configurar" onClick={() => { const n = novoLembrete(catalogo, []); aoMudar({ lembretes: [n] }); setSelecionado(n.id) }}><Plus className="h-4 w-4" /> Novo lembrete</button>
    </section>
  }

  const mudar = (mudanca: Partial<Lembrete>) => aoMudar({ lembretes: lembretes.map((l) => (l.id === lem.id ? { ...l, ...mudanca } : l)) })
  const mudarModelo = (mudanca: Partial<Lembrete['modelo']>) => mudar({ modelo: { ...lem.modelo, ...mudanca } })
  const alternarDia = (d: number) => mudar({ dias: lem.dias.includes(d) ? lem.dias.filter((x) => x !== d) : [...lem.dias, d].sort((a, b) => a - b) })
  const anterior = textoAnterior(lem)
  const aprovado = lem.modelo.padrao ? catalogo?.aprovados[lem.modelo.padrao] : undefined

  const gerar = async () => {
    if (!lem.modelo.objetivo.trim()) { setErroMotor('Descreva o objetivo da mensagem antes de pedir a sugestão.'); return }
    setGerando(true); setErroMotor('')
    try {
      const r = await api<{ texto: string; erros: string[] }>('/modelo/gerar', 'POST', {
        objetivo: lem.modelo.objetivo, tamanho: lem.modelo.tamanho, cobertura: lem.cobertura, escala: escalaNome, atual: lem.modelo.texto })
      setAvisoMotor({ antes: lem.modelo.texto, erros: r.erros })
      mudarModelo({ texto: r.texto })
    } catch (falha) {
      setErroMotor(falha instanceof Error ? falha.message : 'O motor não respondeu.')
    } finally { setGerando(false) }
  }

  const inserir = (nome: string) => {
    const area = areaTexto.current
    const inicio = area?.selectionStart ?? lem.modelo.texto.length
    const fim = area?.selectionEnd ?? inicio
    const r = inserirVariavel(lem.modelo.texto, inicio, fim, nome)
    mudarModelo({ texto: r.texto })
    window.requestAnimationFrame(() => { area?.focus(); area?.setSelectionRange(r.cursor, r.cursor) })
  }

  const chavesHorario = [...new Set([...turnos, ...Object.keys(horarios)])]
  const mensagemExemplo = previa?.exemplos[exemplo]

  return (
    <section className="rounded-2xl border border-gray-200 bg-white shadow-sm" aria-labelledby="titulo-mensagens">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 p-5">
        <div>
          <div className="flex items-center gap-2"><BellRing className="h-5 w-5 text-indigo-700" /><h3 id="titulo-mensagens" className="text-base font-bold text-gray-900">Mensagens e lembretes</h3></div>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-gray-500">Cada lembrete tem seu dia, horário e modelo. No envio, o sistema só preenche as variáveis com os dados da escala — o motor não é chamado. Alterações valem depois de <strong>Salvar cadastro</strong>.</p>
        </div>
        <button type="button" className={secundario} disabled={ocupado} title="Cria um novo tipo de lembrete, desligado, para você configurar" onClick={() => { const n = novoLembrete(catalogo, lembretes); aoMudar({ lembretes: [...lembretes, n] }); setSelecionado(n.id) }}><Plus className="h-4 w-4" /> Novo lembrete</button>
      </div>

      <div role="tablist" aria-label="Lembretes desta escala" className="flex flex-wrap gap-2 border-b border-gray-100 px-5 py-3">
        {lembretes.map((l) => (
          <button key={l.id} type="button" role="tab" aria-selected={l.id === lem.id} title={`${descreverAgenda(l)} · ${l.ativo ? 'ligado' : 'desligado'}`} onClick={() => setSelecionado(l.id)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition ${l.id === lem.id ? 'border-indigo-300 bg-indigo-50 text-indigo-900' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}>
            <span aria-hidden className={`h-2 w-2 rounded-full ${l.ativo ? 'bg-emerald-500' : 'bg-gray-300'}`} />{l.nome || 'Sem nome'}
          </button>
        ))}
      </div>

      <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <div className="space-y-5 p-5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <label className={rotulo}>Nome do lembrete<input className={campo} value={lem.nome} maxLength={80} disabled={ocupado} onChange={(e) => mudar({ nome: e.target.value })} title="Como este lembrete aparece na lista" /></label>
            <button type="button" role="switch" aria-checked={lem.ativo} disabled={ocupado} onClick={() => mudar({ ativo: !lem.ativo })}
              title={lem.ativo ? 'Desliga este lembrete. O envio geral continua controlado na VPS' : 'Liga este lembrete. O envio às pessoas da escala ainda depende do envio geral na VPS'}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition ${lem.ativo ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100' : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50'}`}>
              <span aria-hidden className={`relative inline-block h-5 w-9 rounded-full transition ${lem.ativo ? 'bg-emerald-500' : 'bg-gray-300'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${lem.ativo ? 'left-[18px]' : 'left-0.5'}`} /></span>
              {lem.ativo ? 'Ligado' : 'Desligado'}
            </button>
          </div>

          <fieldset>
            <legend className={rotulo}>Tipo</legend>
            <div className="mt-1 grid gap-2 sm:grid-cols-3">
              {([['semana', 'Resumo da semana', 'Uma mensagem com todos os turnos da pessoa, do dia do envio até domingo'], ['turno', 'Antes de cada turno', 'Uma mensagem para cada dia em que a pessoa está escalada'], ['alteracao', 'Aviso de alteração', 'Depois que a escala publicada mudar, avisa somente as pessoas afetadas']] as [Cobertura, string, string][]).map(([id, texto, dica]) => (
                <button key={id} type="button" disabled={ocupado} title={dica} aria-pressed={lem.cobertura === id} onClick={() => mudar({ cobertura: id, dias: id === 'semana' && !lem.dias.length ? [1] : lem.dias, antecedencia: id === 'semana' || id === 'alteracao' ? 0 : Math.max(lem.antecedencia, 1),
                  ...(id === 'alteracao' && !lem.modelo.texto.includes('{mudancas}') ? { modelo: { ...lem.modelo, padrao: null, texto: 'Olá, {nome}! Houve uma alteração na escala.\n{mudancas}' } } : {}) })}
                  className={`min-h-11 rounded-xl border px-3 text-sm font-semibold transition ${lem.cobertura === id ? 'border-indigo-400 bg-indigo-600 text-white shadow-sm' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}>{texto}</button>
              ))}
            </div>
          </fieldset>

          {lem.cobertura === 'alteracao' ? <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-950">
            Acompanhe as publicações da escala. O aviso junta alterações feitas em sequência e aguarda a janela de envio. A mensagem continua sujeita ao envio geral e aos bloqueios da VPS.
          </div> : <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-600"><Clock3 className="h-4 w-4" /> Quando enviar · horário de São Paulo</div>
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={lem.cobertura === 'semana' ? 'Dias de envio' : 'Somente para turnos nestes dias'}>
              {DIAS_SEMANA.map((nome, i) => (
                <button key={nome} type="button" disabled={ocupado} aria-pressed={lem.dias.includes(i + 1)} onClick={() => alternarDia(i + 1)}
                  title={lem.cobertura === 'semana' ? `Enviar o resumo na ${nome.toLowerCase()}` : `Avisar só turnos de ${nome.toLowerCase()} (nenhum marcado = todos os dias)`}
                  className={`min-h-10 min-w-12 rounded-lg border px-2 text-xs font-bold transition ${lem.dias.includes(i + 1) ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-100'}`}>{nome}</button>
              ))}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className={rotulo}>Horário<input type="time" className={campo} value={lem.hora} disabled={ocupado} onChange={(e) => e.target.value && mudar({ hora: e.target.value })} title="Horário do envio no fuso de São Paulo" /></label>
              {lem.cobertura === 'turno' && <label className={rotulo}>Antecedência (dias antes do turno)<input type="number" min={0} max={14} className={campo} value={lem.antecedencia} disabled={ocupado} onChange={(e) => mudar({ antecedencia: Math.min(14, Math.max(0, Number(e.target.value) || 0)) })} title="1 = véspera; 0 = no próprio dia" /></label>}
            </div>
            <p className="mt-2 text-xs font-medium text-indigo-900">{descreverAgenda(lem)}</p>
          </div>}

          <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
            <label className={rotulo}>Objetivo da mensagem · orientação ao motor
              <textarea className={`${campo} min-h-20`} maxLength={1000} disabled={ocupado || gerando} value={lem.modelo.objetivo} onChange={(e) => mudarModelo({ objetivo: e.target.value })}
                placeholder="Ex.: lembrete fraterno na véspera, pedindo para chegar 15 minutos antes" title="Descreva o tom e o que a mensagem precisa dizer. O motor sugere um modelo; você revisa e salva" />
            </label>
            <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
              <div role="group" aria-label="Tamanho do texto" className="flex gap-1.5">
                {TAMANHOS.map((t) => <button key={t.id} type="button" disabled={ocupado || gerando} aria-pressed={lem.modelo.tamanho === t.id} title={t.dica} onClick={() => mudarModelo({ tamanho: t.id })}
                  className={`min-h-10 rounded-lg border px-3 text-xs font-bold transition ${lem.modelo.tamanho === t.id ? 'border-indigo-500 bg-white text-indigo-800 ring-2 ring-indigo-200' : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50'}`}>{t.texto}</button>)}
              </div>
              <button type="button" disabled={ocupado || gerando || !catalogo} onClick={() => void gerar()} title="Pede ao motor uma sugestão de modelo. Nada é salvo nem enviado"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                {gerando ? <Sparkles className="h-4 w-4 animate-pulse" /> : <Wand2 className="h-4 w-4" />}{gerando ? 'Gerando sugestão…' : 'Gerar modelo com o motor'}
              </button>
            </div>
            {erroMotor && <p role="alert" className="mt-2 text-xs font-semibold text-red-700">{erroMotor}</p>}
          </div>

          {avisoMotor && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <span><strong>Sugestão do motor.</strong> Revise o texto e a prévia; só vale depois de salvar.{avisoMotor.erros.length ? ' Corrija os avisos abaixo.' : ''}</span>
            <button type="button" className={secundario} onClick={() => { mudarModelo({ texto: avisoMotor.antes }); setAvisoMotor(null) }} title="Volta ao texto que estava antes da sugestão"><Undo2 className="h-3.5 w-3.5" /> Desfazer sugestão</button>
          </div>}

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`modelo-${lem.id}`} className={rotulo}>Modelo da mensagem</label>
              <span className="text-xs text-gray-500" title="Origem e versão do texto salvo">{situacaoDoModelo(lem, catalogo)}</span>
            </div>
            <textarea id={`modelo-${lem.id}`} ref={areaTexto} className={`${campo} min-h-64 font-mono text-[13px] leading-relaxed`} disabled={ocupado || gerando} value={lem.modelo.texto} maxLength={2000}
              onChange={(e) => mudarModelo({ texto: e.target.value })} title="Texto com variáveis entre chaves. A linha com {horario} some quando o turno não tem horário cadastrado" spellCheck />
            <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Variáveis disponíveis">
              {Object.entries(variaveis).map(([nome, dica]) => <button key={nome} type="button" disabled={ocupado} title={`${dica} — clique para inserir`} onClick={() => inserir(nome)}
                className="min-h-9 rounded-lg border border-gray-200 bg-gray-50 px-2 font-mono text-xs text-gray-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800">{`{${nome}}`}</button>)}
            </div>
            {!!errosLocais.length && <ul role="alert" className="mt-2 space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">{errosLocais.map((e) => <li key={e}>{e}</li>)}</ul>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={secundario} disabled={ocupado || !anterior || anterior === lem.modelo.texto} onClick={() => anterior && mudarModelo({ texto: anterior })}
                title={anterior ? 'Coloca de volta o texto da versão anterior salva' : 'Ainda não há versão anterior salva'}><History className="h-3.5 w-3.5" /> Voltar ao modelo anterior</button>
              {aprovado && <button type="button" className={secundario} disabled={ocupado || aprovado.texto === lem.modelo.texto} onClick={() => mudarModelo({ texto: aprovado.texto })}
                title={`Restaura o texto aprovado: ${aprovado.nome}`}><RotateCcw className="h-3.5 w-3.5" /> Restaurar modelo aprovado</button>}
              <button type="button" className={`${secundario} text-red-700 hover:bg-red-50`} disabled={ocupado || lembretes.length <= 1 || idsSalvos.includes(lem.id)}
                onClick={() => { if (window.confirm(`Excluir o lembrete «${lem.nome}»? A exclusão vale depois de salvar.`)) { const resto = lembretes.filter((l) => l.id !== lem.id); aoMudar({ lembretes: resto }); setSelecionado(resto[0]?.id ?? '') } }}
                title={idsSalvos.includes(lem.id) ? "Lembrete já salvo não é excluído, para não perder o histórico: desligue-o" : lembretes.length <= 1 ? 'A escala precisa de ao menos um lembrete; desligue em vez de excluir' : 'Remove este lembrete (vale depois de salvar)'}><Trash2 className="h-3.5 w-3.5" /> Excluir lembrete</button>
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 p-4">
            <h4 className="text-xs font-semibold text-gray-600">Horários dos turnos</h4>
            <p className="mt-1 text-xs text-gray-500">Preencha só o que é fixo. Sem horário, a mensagem não mostra horário — o sistema não inventa.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {chavesHorario.map((t) => <label key={t} className={rotulo}>{t}<input type="time" className={campo} value={horarios[t] ?? ''} disabled={ocupado} title={`Horário do turno ${t}. Deixe vazio se varia`}
                onChange={(e) => { const novo = { ...horarios }; if (e.target.value) novo[t] = e.target.value; else delete novo[t]; aoMudar({ horarios: novo }) }} /></label>)}
            </div>
            <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const k = novoRotulo.trim(); if (k && !(k in horarios)) aoMudar({ horarios: { ...horarios, [k]: '' } }); setNovoRotulo('') }}>
              <label className={`${rotulo} flex-1`}>Rótulo especial (ex.: o nome próprio de um turno)<input className={campo} value={novoRotulo} maxLength={40} disabled={ocupado} onChange={(e) => setNovoRotulo(e.target.value)} title="Turno com nome próprio na escala publicada; o horário dele vence o do turno comum" /></label>
              <button type="submit" className={secundario} disabled={ocupado || !novoRotulo.trim()} title="Acrescenta um campo de horário para este rótulo"><Plus className="h-3.5 w-3.5" /> Acrescentar</button>
            </form>
          </div>
        </div>

        <aside className="border-t border-gray-100 bg-gradient-to-b from-emerald-50/60 to-white p-5 lg:border-l lg:border-t-0" aria-label="Prévia da mensagem">
          <div className="lg:sticky lg:top-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><h4 className="text-sm font-bold text-gray-900">Prévia</h4><p className="text-xs text-gray-500">Com os dados reais da escala</p></div>
              <label className={rotulo}>Simular envio em<input type="date" className={campo} value={referencia} onChange={(e) => setDataSimulada(e.target.value)} title="Data em que o lembrete dispararia" /></label>
            </div>
            {!salva && <p className="mt-4 rounded-xl border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-600">Salve a escala nova uma vez para ver a prévia com as pessoas e os turnos.</p>}
            {salva && erroPrevia && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">{erroPrevia}</p>}
            {salva && previa && !!previa.erros.length && <p className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">A prévia aparece quando o modelo estiver sem avisos.</p>}
            {salva && previa && !previa.erros.length && !previa.exemplos.length && <p className="mt-4 rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-600">Ninguém escalado no período desta data. Escolha outro dia.</p>}
            {mensagemExemplo && !previa?.erros.length && <>
              <div className={`mt-4 rounded-2xl rounded-tl-sm bg-white p-4 text-sm leading-relaxed text-gray-800 shadow-sm ring-1 ring-emerald-100 transition ${carregandoPrevia ? 'opacity-60' : ''}`}>
                <p className="whitespace-pre-wrap break-words">{comNegrito(mensagemExemplo.mensagem)}</p>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                <span>Para <strong>{nomeDe(mensagemExemplo.pessoaId)}</strong> · {previa?.total ?? previa?.exemplos.length} pessoa(s) receberiam</span>
                {(previa?.exemplos.length ?? 0) > 1 && <span className="flex gap-1">
                  <button type="button" className={secundario} disabled={exemplo === 0} onClick={() => setExemplo(exemplo - 1)} title="Exemplo anterior">‹</button>
                  <button type="button" className={secundario} disabled={exemplo >= (previa?.exemplos.length ?? 1) - 1} onClick={() => setExemplo(exemplo + 1)} title="Próximo exemplo">›</button>
                </span>}
              </div>
            </>}
            {carregandoPrevia && <p className="mt-2 text-xs text-gray-500" aria-live="polite">Atualizando a prévia…</p>}
            <p className="mt-4 text-xs leading-relaxed text-gray-500">Prévia apenas · nada é enviado daqui. O envio às pessoas da escala só acontece com o envio geral ligado na VPS.</p>
          </div>
        </aside>
      </div>
    </section>
  )
}
