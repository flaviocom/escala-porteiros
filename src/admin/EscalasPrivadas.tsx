import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, LockKeyhole, LogOut, Plus, RefreshCw, Save, ShieldCheck, Users } from 'lucide-react'
import { consumirCodigoDeAcesso } from './acesso-um-clique'
import { EditorDeLembretes } from './EditorDeLembretes'
import { lembretesIniciais, validarLembrete, versionarModelos, type CatalogoModelos, type Lembrete } from './lembretes'
import { definirSessaoLocal, lerSessaoLocal } from './sessao-local'

export type PessoaEscala = {
  id: string
  nomeCompleto: string
  comoChamar: string
  telefone: string
  ativo: boolean
  bloqueado: boolean
}

export type AlocacaoEscala = { pessoaId: string; data: string; turno: string; funcao: string }
export type EscalaPrivada = {
  id: string
  nome: string
  tipo: string
  origem: 'publicada' | 'manual'
  teste: boolean
  turnos: string[]
  funcoes: string[]
  lembretes: Lembrete[]
  horarios: Record<string, string>
  pessoas: PessoaEscala[]
  alocacoes: AlocacaoEscala[]
}
export type BancoEscalas = { versao: 2; revisao: number; escalas: EscalaPrivada[] }
export type PreviaEscala = { pessoaId: string; mensagem: string }
type PendenciaContato = { pessoaId: string; nome: string; status: string; bloqueado: boolean }

export const ESCALAS_API = 'http://127.0.0.1:18763'

export function escolherCredencialDeRetomada(codigo: string | null, sessao: string | null): { tipo: 'codigo' | 'sessao'; valor: string } | null {
  if (codigo) return { tipo: 'codigo', valor: codigo }
  if (sessao) return { tipo: 'sessao', valor: sessao }
  return null
}

export function criarEscalaLocal(id: string, teste = false, catalogo: CatalogoModelos | null = null): EscalaPrivada {
  return {
    id, nome: teste ? 'Escala de teste' : 'Nova escala', tipo: 'Equipe', origem: 'manual', teste,
    turnos: ['Turno 1'], funcoes: ['Responsabilidade 1'], lembretes: lembretesIniciais(catalogo),
    horarios: {}, pessoas: [], alocacoes: [],
  }
}

export function separarOpcoes(texto: string): string[] {
  return texto.split(',').map((item) => item.trim()).filter(Boolean)
}

export function formatarDataEscala(data: string): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data)
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : data
}

export function validarParaSalvar(banco: BancoEscalas): string | null {
  const incompleto = banco.escalas.some((e) => !e.nome.trim() || !e.tipo.trim() || e.pessoas.some((p) => p.ativo && (!p.nomeCompleto.trim() || !p.comoChamar.trim() || (!e.teste && !p.telefone.trim()))))
  return incompleto
    ? 'Preencha nome e tipo das escalas e nome completo e forma de tratamento das pessoas ativas. Nas escalas de operação, informe também o telefone. Escalas de teste podem usar telefone vazio.'
    : null
}

export function validarBancoEscalas(valor: unknown): valor is BancoEscalas {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return false
  const banco = valor as Partial<BancoEscalas>
  if (banco.versao !== 2 || !Number.isInteger(banco.revisao) || (banco.revisao ?? -1) < 0 || !Array.isArray(banco.escalas)) return false
  return banco.escalas.every((e) => {
    if (!e || typeof e !== 'object' || !Array.isArray(e.turnos) || !Array.isArray(e.funcoes) || !Array.isArray(e.pessoas) || !Array.isArray(e.alocacoes)) return false
    if (typeof e.id !== 'string' || typeof e.nome !== 'string' || typeof e.tipo !== 'string' || !['publicada', 'manual'].includes(e.origem) || typeof e.teste !== 'boolean') return false
    if (!Array.isArray(e.lembretes) || !e.lembretes.every(validarLembrete)) return false
    if (!e.horarios || typeof e.horarios !== 'object' || Array.isArray(e.horarios) || !Object.values(e.horarios).every((h) => typeof h === 'string')) return false
    if (!e.turnos.every((t) => typeof t === 'string') || !e.funcoes.every((f) => typeof f === 'string')) return false
    if (!e.pessoas.every((p) => p && typeof p.id === 'string' && typeof p.nomeCompleto === 'string' && typeof p.comoChamar === 'string' && typeof p.telefone === 'string' && typeof p.ativo === 'boolean' && typeof p.bloqueado === 'boolean')) return false
    return e.alocacoes.every((a) => a && typeof a.pessoaId === 'string' && typeof a.data === 'string' && typeof a.turno === 'string' && typeof a.funcao === 'string')
  })
}

export function proximaDataDoDia(dia: number, agora = new Date()): string {
  if (!Number.isInteger(dia) || dia < 1 || dia > 7) throw new RangeError('O dia precisa estar entre segunda-feira (1) e domingo (7).')
  const pecasSP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(agora)
  const valor = (tipo: Intl.DateTimeFormatPartTypes) => pecasSP.find((p) => p.type === tipo)?.value ?? ''
  const hoje = new Date(Number(valor('year')), Number(valor('month')) - 1, Number(valor('day')))
  const hojeIso = hoje.getDay() || 7
  const diferenca = (dia - hojeIso + 7) % 7
  hoje.setDate(hoje.getDate() + diferenca)
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`
}

const estilos = {
  campo: 'mt-1 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200',
  botao: 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50',
  label: 'block text-xs font-semibold text-gray-600',
}

async function requisicao<T>(chave: string, rota: string, metodo = 'GET', corpo?: unknown, signal?: AbortSignal): Promise<T> {
  let resposta: Response
  try {
    resposta = await fetch(`${ESCALAS_API}${rota}`, {
      method: metodo,
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      headers: { Authorization: `Bearer ${chave}`, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
      ...(corpo ? { body: JSON.stringify(corpo) } : {}),
      signal,
    })
  } catch {
    throw new Error('Não foi possível acessar a API local. Confira o túnel seguro e tente novamente.')
  }
  let resultado: unknown
  try { resultado = await resposta.json() } catch { throw new Error('A API respondeu em um formato inesperado.') }
  if (!resposta.ok) {
    const mensagem = resultado && typeof resultado === 'object' && 'erro' in resultado && typeof resultado.erro === 'string'
      ? resultado.erro : 'A operação não foi concluída.'
    throw new Error(mensagem)
  }
  return resultado as T
}

export function EscalasPrivadas({ publicadas, aoVoltarParaGeracao }: { publicadas: { id: string; nome: string; ativo: boolean }[]; aoVoltarParaGeracao?: () => void }) {
  const geracao = useRef(0)
  const controlador = useRef<AbortController | null>(null)
  const [chaveDigitada, setChaveDigitada] = useState('')
  const [chave, setChave] = useState('')
  const [banco, setBanco] = useState<BancoEscalas | null>(null)
  const [salvo, setSalvo] = useState<BancoEscalas | null>(null)
  const [catalogo, setCatalogo] = useState<CatalogoModelos | null>(null)
  const [lembretePrevia, setLembretePrevia] = useState('semanal')
  const [alterado, setAlterado] = useState(false)
  const [selecionada, setSelecionada] = useState('')
  const [mensagem, setMensagem] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [dataPrevia, setDataPrevia] = useState(() => proximaDataDoDia(1))
  const [previas, setPrevias] = useState<PreviaEscala[]>([])
  const [pendenciasContato, setPendenciasContato] = useState<PendenciaContato[]>([])
  const [erroPendencias, setErroPendencias] = useState('')
  const [carregandoPendencias, setCarregandoPendencias] = useState(false)
  const escala = banco?.escalas.find((e) => e.id === selecionada) ?? banco?.escalas[0]
  const turnosAtuais = escala?.turnos.join(', ') ?? ''
  const funcoesAtuais = escala?.funcoes.join(', ') ?? ''
  const [turnosTexto, setTurnosTexto] = useState('')
  const [funcoesTexto, setFuncoesTexto] = useState('')
  const [alocacaoPessoa, setAlocacaoPessoa] = useState('')
  const [alocacaoData, setAlocacaoData] = useState('')
  const [alocacaoTurno, setAlocacaoTurno] = useState('')
  const [alocacaoFuncao, setAlocacaoFuncao] = useState('')

  useEffect(() => { setTurnosTexto(turnosAtuais); setFuncoesTexto(funcoesAtuais) }, [escala?.id, turnosAtuais, funcoesAtuais])

  useEffect(() => {
    setAlocacaoPessoa(''); setAlocacaoData(''); setAlocacaoTurno(''); setAlocacaoFuncao('')
  }, [escala?.id])

  const carregarComChave = async (credencial: string, origemTexto: string) => {
    const idGeracao = ++geracao.current
    controlador.current?.abort()
    controlador.current = new AbortController()
    setErro(''); setMensagem(''); setOcupado(true)
    try {
      const carregado = await requisicao<unknown>(credencial, '/escalas', 'GET', undefined, controlador.current.signal)
      if (idGeracao !== geracao.current) return
      if (!validarBancoEscalas(carregado)) throw new Error('O cadastro recebido está em formato inválido.')
      const modelos = await requisicao<CatalogoModelos>(credencial, '/modelos', 'GET', undefined, controlador.current.signal).catch(() => null)
      if (idGeracao !== geracao.current) return
      setCatalogo(modelos)
      definirSessaoLocal(credencial)
      setBanco(carregado); setSalvo(carregado); setAlterado(false); setChave(credencial); setSelecionada(carregado.escalas[0]?.id ?? ''); setChaveDigitada('')
      setMensagem(origemTexto)
    } catch (falha) { if (idGeracao === geracao.current) setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar o cadastro.') }
    finally { if (idGeracao === geracao.current) setOcupado(false) }
  }

  const conectar = async () => {
    const credencial = chaveDigitada.trim()
    if (!credencial) { setErro('Informe a chave temporária da API.'); return }
    await carregarComChave(credencial, 'Cadastro privado carregado nesta sessão.')
  }

  // Atalho de um clique (SOL-20261229-28): troca o código de um uso pela chave da sessão.
  useEffect(() => {
    const retomada = escolherCredencialDeRetomada(consumirCodigoDeAcesso(), lerSessaoLocal())
    if (!retomada) return
    if (retomada.tipo === 'sessao') {
      void carregarComChave(retomada.valor, 'Cadastro privado retomado nesta aba.')
      return
    }
    const codigo = retomada.valor
    setOcupado(true); setMensagem('Conectando pelo atalho da estação…')
    fetch(`${ESCALAS_API}/sessao/trocar`, { method: 'POST', cache: 'no-store', redirect: 'error', credentials: 'omit',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo }) })
      .then(async (r) => {
        const corpo: unknown = await r.json().catch(() => null)
        const chaveRecebida = corpo && typeof corpo === 'object' && 'chave' in corpo && typeof corpo.chave === 'string' ? corpo.chave : ''
        if (!r.ok || !chaveRecebida) throw new Error('O código do atalho expirou ou já foi usado. Abra o atalho de novo.')
        await carregarComChave(chaveRecebida, 'Conectado pelo atalho. O cadastro fica só na memória desta página.')
      })
      .catch((falha: unknown) => { setOcupado(false); setMensagem(''); setErro(falha instanceof Error && falha.message.startsWith('O código') ? falha.message : 'Não foi possível conectar pelo atalho. Abra o atalho Abrir-Escalas de novo.') })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const desconectar = () => {
    // SOL-20261229-72: desconectar também encerra o túnel da estação (melhor esforço; ele expira sozinho em 1 h).
    if (chave) fetch(`${ESCALAS_API}/sessao/encerrar`, { method: 'POST', cache: 'no-store', redirect: 'error', credentials: 'omit',
      headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' }, body: '{}' }).catch(() => undefined)
    geracao.current += 1
    controlador.current?.abort(); controlador.current = null
    definirSessaoLocal(null)
    setChave(''); setChaveDigitada(''); setBanco(null); setSalvo(null); setCatalogo(null); setAlterado(false); setSelecionada(''); setPrevias([]); setPendenciasContato([]); setErroPendencias(''); setErro(''); setOcupado(false); setMensagem('Cadastro removido da memória desta página.')
  }

  const api = useCallback(<T,>(rota: string, metodo = 'GET', corpo?: unknown, signal?: AbortSignal) => requisicao<T>(chave, rota, metodo, corpo, signal), [chave])

  useEffect(() => {
    if (!chave || !escala || escala.origem !== 'publicada') { setPendenciasContato([]); setErroPendencias(''); setCarregandoPendencias(false); return }
    const controle = new AbortController()
    setErroPendencias(''); setCarregandoPendencias(true)
    api<{ pendenciasContato: PendenciaContato[] }>('/escalas/pendencias-contato', 'POST', { id: escala.id }, controle.signal)
      .then((r) => { setPendenciasContato(Array.isArray(r.pendenciasContato) ? r.pendenciasContato : []) })
      .catch((falha: unknown) => { if (!controle.signal.aborted) setErroPendencias(falha instanceof Error ? falha.message : 'Não foi possível conferir os contatos dos próximos dias.') })
      .finally(() => { if (!controle.signal.aborted) setCarregandoPendencias(false) })
    return () => controle.abort()
  }, [api, chave, escala?.id, escala?.origem, salvo?.revisao])

  const salvar = async () => {
    if (!banco || !chave || ocupado) return
    const motivo = validarParaSalvar(banco)
    if (motivo) { setErro(motivo); return }
    // Carimbo da versão no relógio de São Paulo (registro, não decide dia de turno).
    const agoraIso = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()).replace(' ', 'T')
    const rascunho: BancoEscalas = { ...banco, escalas: banco.escalas.map((e) => ({
      ...e, lembretes: versionarModelos(salvo?.escalas.find((s) => s.id === e.id)?.lembretes ?? [], e.lembretes, agoraIso) })) }
    const aprovadosAlterados = rascunho.escalas.flatMap((e) => e.lembretes.filter((l) => {
      const antes = salvo?.escalas.find((s) => s.id === e.id)?.lembretes.find((x) => x.id === l.id)
      const aprovado = antes?.modelo.padrao ? catalogo?.aprovados[antes.modelo.padrao] : undefined
      return !!antes && !!aprovado && antes.modelo.texto === aprovado.texto && l.modelo.texto !== antes.modelo.texto
    }).map((l) => `«${l.nome}» (${e.nome})`))
    if (aprovadosAlterados.length && !window.confirm(`Você está trocando o modelo APROVADO de ${aprovadosAlterados.join(', ')}. O texto anterior fica guardado e pode ser restaurado. Confirmar a troca?`)) return
    const idGeracao = geracao.current
    controlador.current?.abort()
    controlador.current = new AbortController()
    setErro(''); setMensagem(''); setOcupado(true)
    try {
      const gravado = await requisicao<unknown>(chave, '/escalas', 'PUT', rascunho, controlador.current.signal)
      if (idGeracao !== geracao.current) return
      if (!validarBancoEscalas(gravado)) throw new Error('A API salvou, mas devolveu um cadastro em formato inválido.')
      setBanco(gravado); setSalvo(gravado); setAlterado(false); setMensagem('Alterações salvas na VPS.')
    } catch (falha) { if (idGeracao === geracao.current) setErro(falha instanceof Error ? falha.message : 'Não foi possível salvar as alterações.') }
    finally { if (idGeracao === geracao.current) setOcupado(false) }
  }

  const atualizarEscala = (mudanca: Partial<EscalaPrivada>) => {
    if (!banco || !escala || ocupado) return
    setBanco({ ...banco, escalas: banco.escalas.map((e) => e.id === escala.id ? { ...e, ...mudanca } : e) })
    setAlterado(true); setPrevias([]); setMensagem(''); setErro('')
  }

  const criarEscala = (teste = false) => {
    if (!banco) return
    const nova = criarEscalaLocal(crypto.randomUUID(), teste, catalogo)
    setBanco({ ...banco, escalas: [...banco.escalas, nova] }); setAlterado(true); setSelecionada(nova.id); setPrevias([]); setMensagem('')
  }

  const atualizarPessoa = (id: string, mudanca: Partial<PessoaEscala>) => {
    if (!escala) return
    atualizarEscala({ pessoas: escala.pessoas.map((p) => p.id === id ? { ...p, ...mudanca } : p) })
  }

  const criarPessoa = (publicada?: { id: string; nome: string }) => {
    if (!escala) return
    const pessoa: PessoaEscala = { id: publicada?.id ?? crypto.randomUUID(), nomeCompleto: '', comoChamar: publicada?.nome ?? '', telefone: '', ativo: true, bloqueado: false }
    atualizarEscala({ pessoas: [...escala.pessoas, pessoa] })
  }

  const gerarPrevia = async () => {
    if (!escala || !banco) return
    const idGeracao = geracao.current
    setErro(''); setMensagem(''); setOcupado(true); setPrevias([])
    try {
      controlador.current?.abort()
      controlador.current = new AbortController()
      const r = await requisicao<{ previas: PreviaEscala[] }>(chave, '/previa', 'POST', { id: escala.id, data: dataPrevia, revisao: banco.revisao, lembrete: lembretePrevia }, controlador.current.signal)
      if (idGeracao !== geracao.current) return
      setPrevias(r.previas); setMensagem(`${r.previas.length} prévia(s) individual(is) para a semana selecionada.`)
    } catch (falha) { if (idGeracao === geracao.current) setErro(falha instanceof Error ? falha.message : 'Não foi possível gerar as prévias.') }
    finally { if (idGeracao === geracao.current) setOcupado(false) }
  }

  return (
    <section className="space-y-5" aria-labelledby="titulo-escalas-privadas">
      <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-white p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 shadow-sm ring-1 ring-indigo-100"><ShieldCheck className="h-4 w-4" /> Cadastro privado na VPS</div>
            <h2 id="titulo-escalas-privadas" className="text-2xl font-bold tracking-tight text-gray-900">Escalas e equipes</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">Cada equipe tem seus turnos, funções, pessoas e mensagem. O cadastro só aparece depois da conexão segura e é apagado desta página ao desconectar.</p>
          </div>
          {banco && <div className="flex flex-wrap gap-2">
            {aoVoltarParaGeracao && <button type="button" title="Volta ao gerador mantendo a sessão privada na memória desta aba" onClick={aoVoltarParaGeracao} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 text-sm font-semibold text-indigo-800 transition hover:bg-indigo-50">Voltar ao gerador</button>}
            <button type="button" title="Apaga os dados privados desta sessão e fecha o acesso" onClick={desconectar} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"><LogOut className="h-4 w-4" /> Desconectar</button>
          </div>}
        </div>
        {!banco && <form className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); void conectar() }}>
          <label className={`${estilos.label} flex-1`}>Chave temporária da API
            <input type="password" autoComplete="off" spellCheck={false} value={chaveDigitada} onChange={(e) => setChaveDigitada(e.target.value)} className={estilos.campo} placeholder="Cole a chave somente neste aparelho" title="A chave fica apenas na memória desta sessão" />
          </label>
          <button type="submit" disabled={ocupado || !chaveDigitada.trim()} title="Confere a chave temporária e carrega o cadastro privado" className={estilos.botao}><LockKeyhole className="h-4 w-4" /> {ocupado ? 'Conectando…' : 'Conectar à VPS'}</button>
        </form>}
      </div>

      {erro && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">{erro}</div>}
      {mensagem && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{mensagem}</div>}

      {banco && <>
        <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <label className={`${estilos.label} min-w-56 flex-1`}>Escala selecionada
            <select className={estilos.campo} value={escala?.id ?? ''} disabled={ocupado} onChange={(e) => { geracao.current += 1; controlador.current?.abort(); setOcupado(false); setSelecionada(e.target.value); setPrevias([]); setMensagem(''); setAlocacaoPessoa(''); setAlocacaoData(''); setAlocacaoTurno(''); setAlocacaoFuncao('') }} title="Escolhe qual equipe administrar">
              {banco.escalas.map((e) => <option key={e.id} value={e.id}>{e.nome} · {e.tipo}</option>)}
            </select>
          </label>
          <button type="button" disabled={ocupado} onClick={() => criarEscala()} title="Cria uma equipe de operação com telefones obrigatórios" className={estilos.botao}><Plus className="h-4 w-4" /> Criar escala</button>
          <button type="button" disabled={ocupado} onClick={() => criarEscala(true)} title="Cria uma escala marcada para teste, sem exigir telefones reais" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-2 text-sm font-semibold text-indigo-800 transition hover:bg-indigo-50 disabled:opacity-50"><Plus className="h-4 w-4" /> Criar escala de teste</button>
          <button type="button" disabled={ocupado || !alterado} onClick={() => void salvar()} title="Grava as alterações privadas na VPS" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-2 text-sm font-semibold text-indigo-800 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"><Save className="h-4 w-4" /> {ocupado ? 'Salvando…' : alterado ? 'Salvar cadastro' : 'Cadastro salvo'}</button>
          <span className="text-xs text-gray-500">{alterado ? 'Há alterações ainda não salvas' : `Versão ${banco.revisao}`}</span>
        </div>

        {!escala ? <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center"><Users className="mx-auto h-7 w-7 text-gray-400" /><p className="mt-2 text-sm font-semibold text-gray-800">Nenhuma escala cadastrada</p><p className="mt-1 text-sm text-gray-500">Crie uma equipe para configurar as pessoas e as funções.</p></div> : <>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <h3 className="text-base font-bold text-gray-900">Identificação</h3>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className={estilos.label}>Nome da escala<input className={estilos.campo} value={escala.nome} onChange={(e) => atualizarEscala({ nome: e.target.value })} title="Nome que identifica esta equipe" /></label>
                <label className={estilos.label}>Tipo de equipe<input className={estilos.campo} value={escala.tipo} onChange={(e) => atualizarEscala({ tipo: e.target.value })} title="Ex.: limpeza, som ou recepção" /></label>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-gray-500">Mensagens, dias e horários dos avisos ficam em <strong>Mensagens e lembretes</strong>, logo abaixo. O envio às pessoas da escala só acontece com o envio geral ligado na VPS.</p>
            </section>

            <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <h3 className="text-base font-bold text-gray-900">Turnos e funções</h3>
              <p className="mt-1 text-xs text-gray-500">Separe os nomes por vírgula. A equipe define seus próprios rótulos.</p>
              <label className={`${estilos.label} mt-4`}>Turnos<input className={estilos.campo} value={turnosTexto} onChange={(e) => setTurnosTexto(e.target.value)} onBlur={() => atualizarEscala({ turnos: separarOpcoes(turnosTexto) })} title="Digite turnos separados por vírgula. As alterações só são salvas ao escolher Salvar cadastro." placeholder="Ex.: manhã, tarde, noite" /></label>
              <label className={`${estilos.label} mt-4`}>Funções ou responsabilidades<input className={estilos.campo} value={funcoesTexto} onChange={(e) => setFuncoesTexto(e.target.value)} onBlur={() => atualizarEscala({ funcoes: separarOpcoes(funcoesTexto) })} title="Digite funções separadas por vírgula. As alterações só são salvas ao escolher Salvar cadastro." placeholder="Ex.: recepção, áudio, apoio" /></label>
            </section>
          </div>

          <EditorDeLembretes key={escala.id} escalaId={escala.id} escalaNome={escala.nome}
            salva={!!salvo?.escalas.some((s) => s.id === escala.id)} idsSalvos={salvo?.escalas.find((s) => s.id === escala.id)?.lembretes.map((l) => l.id) ?? []} lembretes={escala.lembretes} horarios={escala.horarios}
            turnos={escala.turnos} catalogo={catalogo} ocupado={ocupado} api={api}
            nomeDe={(id) => { const p = escala.pessoas.find((x) => x.id === id); return p?.comoChamar || p?.nomeCompleto || 'Pessoa da escala' }}
            aoMudar={(mudanca) => atualizarEscala(mudanca)} />

          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            {escala.origem === 'publicada' && <aside className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4" aria-labelledby="titulo-pendencias-contato">
              <h3 id="titulo-pendencias-contato" className="text-sm font-bold text-amber-950">Pessoas escaladas sem WhatsApp nos próximos dias</h3>
              <p className="mt-1 text-xs text-amber-900">A conferência considera os próximos 7 dias e os bloqueios atuais. Bloqueio impede o aviso e não deve ser removido para contornar a pendência.</p>
              {erroPendencias && <p role="alert" className="mt-2 text-xs font-semibold text-red-800">{erroPendencias}</p>}
              {carregandoPendencias && <p className="mt-2 text-xs text-amber-900" aria-live="polite">Conferindo os próximos dias…</p>}
              {!carregandoPendencias && !erroPendencias && !pendenciasContato.length && <p className="mt-2 text-xs text-amber-900">Nenhuma pendência de contato encontrada.</p>}
              {!!pendenciasContato.length && <ul className="mt-2 space-y-1 text-sm text-amber-950">{pendenciasContato.map((p) => <li key={p.pessoaId} className="flex flex-wrap items-center gap-2"><strong>{p.nome}</strong><span>· sem WhatsApp ({p.status})</span>{p.bloqueado && <span className="rounded-full border border-red-300 bg-red-100 px-2 py-0.5 text-xs font-bold text-red-900">Bloqueado · não recebe avisos</span>}</li>)}</ul>}
            </aside>}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h3 className="text-base font-bold text-gray-900">Pessoas desta escala</h3><p className="mt-1 text-xs text-gray-500">Dados privados. Desativar conserva o histórico; bloquear impede avisos.</p></div>
              {escala.origem === 'publicada' ? (
                <label className={estilos.label}>Vincular pessoa da escala publicada
                  <select className={estilos.campo} value="" disabled={ocupado} title="Vincula o contato aos turnos publicados pelo identificador da pessoa" onChange={(evento) => {
                    const pessoa = publicadas.find((p) => p.id === evento.target.value && p.ativo)
                    if (pessoa) criarPessoa(pessoa)
                  }}>
                    <option value="">Escolha uma pessoa ainda sem cadastro</option>
                    {publicadas.filter((p) => p.ativo && !escala.pessoas.some((x) => x.id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                  </select>
                </label>
              ) : <button type="button" disabled={ocupado} onClick={() => criarPessoa()} title="Acrescenta uma pessoa nesta equipe. O cadastro só vai à VPS ao salvar" className={estilos.botao}><Plus className="h-4 w-4" /> Acrescentar pessoa</button>}
            </div>
            <div className="mt-4 space-y-3">
              {escala.pessoas.map((p) => <article key={p.id} className="grid gap-3 rounded-xl border border-gray-200 bg-gray-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className={estilos.label}>Nome completo<input autoComplete="off" className={estilos.campo} value={p.nomeCompleto} onChange={(e) => atualizarPessoa(p.id, { nomeCompleto: e.target.value })} title="Nome privado da pessoa. Salve o cadastro para enviar à VPS" /></label>
                <label className={estilos.label}>Como gostaria de ser chamado<input autoComplete="off" className={estilos.campo} value={p.comoChamar} onChange={(e) => atualizarPessoa(p.id, { comoChamar: e.target.value })} title="Forma de tratamento usada na mensagem" /></label>
                <label className={estilos.label}>Telefone<input type="tel" autoComplete="off" className={estilos.campo} value={p.telefone} onChange={(e) => atualizarPessoa(p.id, { telefone: e.target.value })} title="Número privado para o aviso individual. Salve o cadastro para enviar à VPS" /></label>
                <div className="flex flex-wrap items-end gap-2">
                  <button type="button" disabled={ocupado} onClick={() => atualizarPessoa(p.id, { ativo: !p.ativo })} title={p.ativo ? 'Desativa esta pessoa sem apagar o cadastro' : 'Ativa esta pessoa'} className={`min-h-11 rounded-xl border px-3 text-xs font-semibold ${p.ativo ? 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>{p.ativo ? 'Ativa' : 'Desativada'}</button>
                  <button type="button" disabled={ocupado} onClick={() => atualizarPessoa(p.id, { bloqueado: !p.bloqueado })} title={p.bloqueado ? 'Retira o bloqueio desta pessoa' : 'Bloqueia avisos para esta pessoa'} className={`min-h-11 rounded-xl border px-3 text-xs font-semibold ${p.bloqueado ? 'border-red-300 bg-red-50 text-red-800' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'}`}>{p.bloqueado ? 'Bloqueada' : 'Sem bloqueio'}</button>
                </div>
              </article>)}
              {!escala.pessoas.length && <p className="rounded-xl border border-dashed border-gray-300 p-5 text-center text-sm text-gray-500">Acrescente as pessoas que fazem parte desta escala.</p>}
            </div>
          </section>

          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            {escala.origem === 'manual' ? <>
            <h3 className="text-base font-bold text-gray-900">Alocações</h3>
            <p className="mt-1 text-sm text-gray-600">Adicione as datas, turnos e funções de cada pessoa desta equipe.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className={estilos.label}>Pessoa<select className={estilos.campo} value={alocacaoPessoa} onChange={(e) => setAlocacaoPessoa(e.target.value)}><option value="">Escolha</option>{escala.pessoas.map((p) => <option key={p.id} value={p.id}>{p.comoChamar || p.nomeCompleto || 'Cadastro pendente'}</option>)}</select></label>
              <label className={estilos.label}>Data<input className={estilos.campo} type="date" value={alocacaoData} onChange={(e) => setAlocacaoData(e.target.value)} /></label>
              <label className={estilos.label}>Turno<select className={estilos.campo} value={alocacaoTurno} onChange={(e) => setAlocacaoTurno(e.target.value)}><option value="">Escolha</option>{escala.turnos.map((t) => <option key={t}>{t}</option>)}</select></label>
              <label className={estilos.label}>Função<select className={estilos.campo} value={alocacaoFuncao} onChange={(e) => setAlocacaoFuncao(e.target.value)}><option value="">Escolha</option>{escala.funcoes.map((f) => <option key={f}>{f}</option>)}</select></label>
              <button type="button" disabled={ocupado} className={`${estilos.botao} self-end`} title="Inclui esta alocação no cadastro ainda não salvo" onClick={() => {
                const pessoaId = alocacaoPessoa
                const data = alocacaoData
                const turno = alocacaoTurno
                const funcao = alocacaoFuncao
                if (!pessoaId || !data || !turno || !funcao) { setErro('Escolha pessoa, data, turno e função antes de acrescentar.'); return }
                atualizarEscala({ alocacoes: [...escala.alocacoes, { pessoaId, data, turno, funcao }] })
                setAlocacaoPessoa(''); setAlocacaoData(''); setAlocacaoTurno(''); setAlocacaoFuncao('')
              }}><Plus className="h-4 w-4" /> Acrescentar</button>
            </div>
            <div className="mt-4 space-y-2">{escala.alocacoes.map((a, i) => <div key={`${a.pessoaId}-${a.data}-${a.turno}-${i}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700"><span>{formatarDataEscala(a.data)} · {escala.pessoas.find((p) => p.id === a.pessoaId)?.comoChamar || escala.pessoas.find((p) => p.id === a.pessoaId)?.nomeCompleto || 'Pessoa'} · {a.turno} · {a.funcao}</span><button type="button" disabled={ocupado} title="Remove esta alocação ainda não salva" aria-label={`Remover alocação de ${formatarDataEscala(a.data)}`} onClick={() => atualizarEscala({ alocacoes: escala.alocacoes.filter((_, indice) => indice !== i) })} className="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-100">Remover</button></div>)}{!escala.alocacoes.length && <p className="text-sm text-gray-500">Nenhuma alocação adicionada.</p>}</div>
            </> : <>
              <h3 className="text-base font-bold text-gray-900">Alocações publicadas</h3><p className="mt-1 text-sm text-gray-600">A escala publicada é exibida como referência somente leitura.</p>
              <div className="mt-4 space-y-2">{escala.alocacoes.map((a, i) => <div key={`${a.pessoaId}-${a.data}-${a.turno}-${i}`} className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">{formatarDataEscala(a.data)} · {escala.pessoas.find((p) => p.id === a.pessoaId)?.comoChamar || escala.pessoas.find((p) => p.id === a.pessoaId)?.nomeCompleto || 'Pessoa'} · {a.turno} · {a.funcao}</div>)}{!escala.alocacoes.length && <p className="text-sm text-gray-500">Nenhuma alocação recebida para exibição.</p>}</div>
            </>}
          </section>

          <section className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-5">
            <div className="flex items-center gap-2"><CalendarDays className="h-5 w-5 text-indigo-700" /><h3 className="text-base font-bold text-gray-900">Prévia individual de todos</h3></div>
            <p className="mt-1 text-sm text-gray-600">A VPS prepara, com o modelo salvo, a mensagem de cada pessoa ativa escalada no período do lembrete escolhido.</p>
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <label className={`${estilos.label} min-w-48`}>Lembrete<select className={estilos.campo} value={lembretePrevia} disabled={ocupado} onChange={(e) => { setLembretePrevia(e.target.value); setPrevias([]) }} title="Escolhe qual lembrete simular">
                {escala.lembretes.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
              </select></label>
              <label className={`${estilos.label} min-w-48`}>Data de referência<input type="date" className={estilos.campo} value={dataPrevia} disabled={ocupado} onChange={(e) => { geracao.current += 1; controlador.current?.abort(); setOcupado(false); setDataPrevia(e.target.value); setPrevias([]); setMensagem('') }} title="Escolhe uma data dentro da semana que deseja conferir" /></label>
              <button type="button" disabled={ocupado || alterado || !dataPrevia} onClick={() => void gerarPrevia()} title={alterado ? 'Salve as alterações antes de preparar as prévias' : 'Gera apenas prévias. Não envia mensagens'} className={estilos.botao}><RefreshCw className="h-4 w-4" /> {ocupado ? 'Preparando…' : 'Gerar prévias'}</button>
              <span className="text-xs text-gray-500">Prévia apenas · nenhum envio</span>
            </div>
            {!!previas.length && <div className="mt-4 grid gap-3 md:grid-cols-2">{previas.map((p) => {
              const pessoa = escala.pessoas.find((x) => x.id === p.pessoaId)
              return <article key={p.pessoaId} className="rounded-xl border border-indigo-100 bg-white p-4"><h4 className="text-sm font-bold text-gray-900">{pessoa?.comoChamar || pessoa?.nomeCompleto || 'Pessoa da escala'}</h4><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-gray-700">{p.mensagem}</p></article>
            })}</div>}
          </section>
        </>}
      </>}
    </section>
  )
}
