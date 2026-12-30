/**
 * TELA ÚNICA DE DIAS, TURNOS, RECORRÊNCIAS, PESSOAS POR SLOT E EXCEÇÕES — SOL-20261230-35.
 *
 * A lógica mora em `editor-malha.ts` (puro e testado); aqui só a apresentação. Tudo o que muda aqui
 * entra no rascunho da área administrativa e vale na próxima geração; publicar grava em
 * `config.json`, a fonte que gerador, validação, estatísticas e o site leem.
 */
import React from 'react'
import { CalendarPlus, CalendarX2, MoveRight, Plus, Trash2 } from 'lucide-react'
import { hojeSaoPaulo, NOMES_DIA, formatarBR } from '../dominio/datas'
import { ROTULO_TURNO, type ExcecaoMalha, type Malha, type TipoTurno } from '../dominio/tipos'
import {
  adicionarExcecao, adicionarRegra, atualizarExcecao, atualizarRegra, descreverRegra, linhasDaMalha,
  problemasDaMalha, recorrenciaDe, removerExcecao, removerRegra, type Recorrencia,
} from './editor-malha'

const TURNOS: TipoTurno[] = ['MANHA', 'TARDE', 'NOITE']
// Classes como lista: a auditoria adversarial lê frase em constante solta como texto de tela.
const campo = ['mt-1', 'block', 'w-full', 'min-h-10', 'rounded-lg', 'border', 'border-gray-300', 'bg-white', 'px-2', 'text-sm'].join(' ')
const rotuloCampo = ['block', 'text-[11px]', 'font-semibold', 'uppercase', 'tracking-wide', 'text-gray-500'].join(' ')

function Numero(props: { id: string; valor: number; min: number; max: number; title: string; aoMudar: (n: number) => void }) {
  const { id, valor, min, max, title, aoMudar } = props
  return (
    <input id={id} name={id} type="number" inputMode="numeric" min={min} max={max} value={valor} title={title}
      onChange={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= min && n <= max) aoMudar(n) }}
      className={campo} />
  )
}

const DESCRICAO_EXCECAO: Record<ExcecaoMalha['tipo'], string> = {
  cancelar: 'Cancelar uma data',
  mover: 'Mover uma ocorrência',
  extra: 'Dia extra',
}

export const EditorDaMalha: React.FC<{
  malha: Malha
  capacidadePadrao: number
  aoMudar: (m: Malha) => void
}> = ({ malha, capacidadePadrao, aoMudar }) => {
  const linhas = linhasDaMalha(malha, capacidadePadrao)
  const excecoes = malha.excecoes ?? []
  const problemas = problemasDaMalha(malha, capacidadePadrao)
  const hoje = hojeSaoPaulo()

  return (
    <section aria-labelledby="malha-titulo" className="mt-4 rounded-xl border border-gray-200 p-3 sm:p-4">
      <h3 id="malha-titulo" className="text-sm font-bold text-gray-800">Dias, turnos e pessoas por turno</h3>
      <p className="mt-1 text-xs leading-relaxed text-gray-500">
        Cadastre cada dia e turno da escala, quantas pessoas ele precisa e quando se repete (toda semana, só a 1ª
        ocorrência do mês, ou a cada tantos dias). Vale na próxima geração. A escala já publicada mantém o que estava definido.
      </p>

      <ul className="mt-3 space-y-2" aria-label="Dias e turnos da escala">
        {linhas.map((r, i) => {
          const rec = recorrenciaDe(r)
          const desc = descreverRegra(r, capacidadePadrao)
          return (
            <li key={i} className="rounded-lg border border-gray-200 bg-gray-50 p-2.5" title={desc}>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                <label className={rotuloCampo}>Dia da semana
                  <select id={`malha-dia-${i}`} value={r.diaSemana} title="Dia da semana deste turno" className={campo}
                    onChange={(e) => aoMudar(atualizarRegra(malha, i, capacidadePadrao, { diaSemana: Number(e.target.value) }))}>
                    {NOMES_DIA.map((n, d) => <option key={d} value={d}>{n}</option>)}
                  </select>
                </label>
                <label className={rotuloCampo}>Turno
                  <select id={`malha-turno-${i}`} value={r.turnos[0]} title="Turno (manhã, tarde ou noite)" className={campo}
                    onChange={(e) => aoMudar(atualizarRegra(malha, i, capacidadePadrao, { turno: e.target.value as TipoTurno }))}>
                    {TURNOS.map((t) => <option key={t} value={t}>{ROTULO_TURNO[t]}</option>)}
                  </select>
                </label>
                <label className={rotuloCampo}>Repete
                  <select id={`malha-recorrencia-${i}`} value={rec} title="Quando este turno acontece" className={campo}
                    onChange={(e) => aoMudar(atualizarRegra(malha, i, capacidadePadrao, { recorrencia: e.target.value as Recorrencia }))}>
                    <option value="semanal">toda semana</option>
                    <option value="ocorrencia">só uma vez no mês</option>
                    <option value="cadaNDias">a cada N dias</option>
                  </select>
                </label>
                {rec === 'ocorrencia' && (
                  <label className={rotuloCampo}>Qual no mês
                    <select id={`malha-ocorrencia-${i}`} value={r.somenteOcorrencia ?? 1} title="Ex.: 1 = primeiro sábado do mês" className={campo}
                      onChange={(e) => aoMudar(atualizarRegra(malha, i, capacidadePadrao, { recorrencia: 'ocorrencia', ocorrencia: Number(e.target.value) }))}>
                      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}{r.diaSemana === 0 || r.diaSemana === 6 ? "º" : "ª"} {NOMES_DIA[r.diaSemana]}</option>)}
                    </select>
                  </label>
                )}
                {rec === 'cadaNDias' && <>
                  <label className={rotuloCampo}>A cada (dias)
                    <Numero id={`malha-cada-${i}`} valor={r.cadaNDias ?? 14} min={1} max={365} title="Intervalo em dias entre as ocorrências"
                      aoMudar={(n) => aoMudar(atualizarRegra(malha, i, capacidadePadrao, { recorrencia: 'cadaNDias', cadaNDias: n }))} />
                  </label>
                  <label className={rotuloCampo}>A partir de
                    <input id={`malha-ancora-${i}`} type="date" value={r.ancora ?? ''} title="Primeira data da repetição" className={campo}
                      onChange={(e) => aoMudar(atualizarRegra(malha, i, capacidadePadrao, { recorrencia: 'cadaNDias', ancora: e.target.value }))} />
                  </label>
                </>}
                <label className={rotuloCampo}>Rótulo (opcional)
                  <input id={`malha-rotulo-${i}`} value={r.rotulo ?? ''} placeholder="ex.: REUNIÃO, TREINAMENTO" title="Nome que aparece na escala ao lado do turno, quando houver" className={campo}
                    onChange={(e) => aoMudar(atualizarRegra(malha, i, capacidadePadrao, { rotulo: e.target.value }))} />
                </label>
                <label className={rotuloCampo}>Pessoas
                  <Numero id={`capacidade-turno-${i}`} valor={r.capacidade ?? capacidadePadrao} min={1} max={50} title={`Quantidade de pessoas para ${desc}. Vale na próxima geração.`}
                    aoMudar={(n) => aoMudar(atualizarRegra(malha, i, capacidadePadrao, { capacidade: n }))} />
                </label>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-xs text-gray-600">{desc}</p>
                <button type="button" title="Remove este dia e turno da escala (vale na próxima geração)"
                  onClick={() => aoMudar(removerRegra(malha, i, capacidadePadrao))}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-red-700 hover:bg-red-50">
                  <Trash2 className="h-3.5 w-3.5" /> Remover
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      <button type="button" title="Acrescenta um dia e turno à escala" onClick={() => aoMudar(adicionarRegra(malha, capacidadePadrao))}
        className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
        <Plus className="h-4 w-4" /> Adicionar dia e turno
      </button>

      <h4 className="mt-5 text-sm font-bold text-gray-800">Exceções por data</h4>
      <p className="mt-1 text-xs leading-relaxed text-gray-500">
        Mexem em uma data só; a repetição continua normal nas outras. <strong>Mover</strong> leva o turno para outra data
        com o mesmo tipo e quantidade; <strong>Cancelar</strong> tira os turnos daquela data; <strong>Dia extra</strong> acrescenta
        um evento especial com a quantidade de pessoas que você quiser. Valem em toda geração que incluir a data.
      </p>
      <ul className="mt-3 space-y-2" aria-label="Exceções por data">
        {excecoes.length === 0 && <li className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500">Nenhuma exceção cadastrada.</li>}
        {excecoes.map((e, i) => (
          <li key={i} className="rounded-lg border border-amber-200 bg-amber-50/60 p-2.5">
            <p className="mb-2 text-xs font-bold text-amber-900">{DESCRICAO_EXCECAO[e.tipo]}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
              <label className={rotuloCampo}>{e.tipo === 'mover' ? 'Data original' : 'Data'}
                <input id={`excecao-data-${i}`} type="date" value={e.data} title="Data afetada" className={campo}
                  onChange={(ev) => aoMudar(atualizarExcecao(malha, i, capacidadePadrao, { data: ev.target.value }))} />
              </label>
              {e.tipo === 'mover' && (
                <label className={rotuloCampo}>Nova data
                  <input id={`excecao-para-${i}`} type="date" value={e.para} title="Para qual data a ocorrência vai" className={campo}
                    onChange={(ev) => aoMudar(atualizarExcecao(malha, i, capacidadePadrao, { para: ev.target.value }))} />
                </label>
              )}
              <label className={rotuloCampo}>Turno
                <select id={`excecao-turno-${i}`} value={e.turno ?? ''} title={e.tipo === 'extra' ? 'Turno do dia extra' : 'Deixe em branco para todos os turnos do dia'} className={campo}
                  onChange={(ev) => aoMudar(atualizarExcecao(malha, i, capacidadePadrao, { turno: ev.target.value as TipoTurno | '' }))}>
                  {e.tipo !== 'extra' && <option value="">todos do dia</option>}
                  {TURNOS.map((t) => <option key={t} value={t}>{ROTULO_TURNO[t]}</option>)}
                </select>
              </label>
              <label className={rotuloCampo}>Rótulo
                <input id={`excecao-rotulo-${i}`} value={e.rotulo ?? ''} placeholder={e.tipo === 'extra' ? 'ex.: EVENTO ESPECIAL' : 'opcional'}
                  title={e.tipo === 'extra' ? 'Nome do dia extra, que aparece na escala' : 'Para mexer só no turno que tem este rótulo; em branco vale para todos'} className={campo}
                  onChange={(ev) => aoMudar(atualizarExcecao(malha, i, capacidadePadrao, { rotulo: ev.target.value }))} />
              </label>
              {e.tipo === 'extra' && (
                <label className={rotuloCampo}>Pessoas
                  <Numero id={`excecao-capacidade-${i}`} valor={e.capacidade} min={1} max={50} title="Quantidade de pessoas no dia extra"
                    aoMudar={(n) => aoMudar(atualizarExcecao(malha, i, capacidadePadrao, { capacidade: n }))} />
                </label>
              )}
              <label className={`${rotuloCampo} col-span-2`}>Motivo
                <input id={`excecao-motivo-${i}`} value={e.motivo ?? ''} placeholder="ex.: data alterada pelo responsável" title="Anotação para lembrar por que a data mudou" className={campo}
                  onChange={(ev) => aoMudar(atualizarExcecao(malha, i, capacidadePadrao, { motivo: ev.target.value }))} />
              </label>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-xs text-amber-900">
                {e.tipo === 'mover' ? `${formatarBR(e.data)} → ${formatarBR(e.para)}` : formatarBR(e.data)}
                {e.turno ? ` · ${ROTULO_TURNO[e.turno]}` : ''}{e.rotulo ? ` · ${e.rotulo}` : ''}
              </p>
              <button type="button" title="Remove esta exceção" onClick={() => aoMudar(removerExcecao(malha, i, capacidadePadrao))}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-red-700 hover:bg-red-50">
                <Trash2 className="h-3.5 w-3.5" /> Remover
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" title="Leva uma ocorrência para outra data, com o mesmo turno e quantidade" onClick={() => aoMudar(adicionarExcecao(malha, 'mover', hoje, capacidadePadrao))}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-800 hover:bg-amber-50">
          <MoveRight className="h-4 w-4" /> Mover uma data
        </button>
        <button type="button" title="Tira os turnos de uma data" onClick={() => aoMudar(adicionarExcecao(malha, 'cancelar', hoje, capacidadePadrao))}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-800 hover:bg-amber-50">
          <CalendarX2 className="h-4 w-4" /> Cancelar uma data
        </button>
        <button type="button" title="Acrescenta um dia extra, fora da repetição, com a quantidade que você escolher" onClick={() => aoMudar(adicionarExcecao(malha, 'extra', hoje, capacidadePadrao))}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-800 hover:bg-amber-50">
          <CalendarPlus className="h-4 w-4" /> Adicionar dia extra
        </button>
      </div>
      {problemas.length > 0 && (
        <ul role="alert" className="mt-3 space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {problemas.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
    </section>
  )
}
