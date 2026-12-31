/**
 * O RASCUNHO — o que a área administrativa lembra entre uma visita e outra.
 *
 * 🔴 POR QUE ISTO EXISTE. 06/08/2026, palavras do dono:
 *
 *   > *"é necessário também salvar as informações. Hoje não salva: você altera e elas voltam. Por
 *   >  exemplo, o nome da escala e como chamar quem é escalado. Isso, quando eu salvar, tem que ficar
 *   >  fixo. Inclusive as datas que forem salvas, assim como todo o resto na tela."*
 *
 * Medido antes de escrever uma linha: ele muda De, Até, pessoas por turno e acrescenta uma Santa
 * Ceia; recarrega; **volta tudo ao padrão.** Nada daquela aba sobrevivia a um F5 — só o que fosse
 * PUBLICADO, e publicar é um gesto grande demais para guardar um ajuste em andamento.
 *
 * O efeito prático era pior do que perder digitação: ele mexia, era interrompido, voltava, e a tela
 * o recebia como se nada tivesse acontecido. Trabalho que some sem avisar ensina a não confiar na
 * ferramenta.
 *
 * ── O QUE ESTE RASCUNHO NÃO É ────────────────────────────────────────────────────────────────────
 *
 * **Não é publicação.** Ele vive no navegador deste aparelho. Nenhum irmão vê nada disto até o botão
 * Publicar — e é exatamente por isso que ele pode guardar qualquer coisa sem risco.
 *
 * ⚠️ E por isso ele precisa se DECLARAR na tela: um rascunho invisível é pior que nenhum, porque a
 * pessoa passa a ver números que não estão no ar sem saber disso. Quem chama esta função mostra a
 * data do rascunho e oferece descartá-lo.
 */
import type { Configuracao, Pessoa } from '../dominio/tipos'
import { hojeSaoPaulo } from '../dominio/datas'

const CHAVE = 'escala-porteiros:rascunho:v1'

let descartado: (Partial<Rascunho> & { dia: string }) | null = null
/**
 * O rascunho vencido que a última leitura descartou — com o dia —, para a tela decidir se avisa.
 * A tela grava o rascunho só de abrir; por isso quem chama compara com o publicado e só avisa quando
 * havia mudança de verdade (2ª auditoria de 03/11/2026: sem isso, o aviso aparecia toda manhã).
 */
export function rascunhoDescartado(): (Partial<Rascunho> & { dia: string }) | null {
  return descartado
}

/** O dia, em São Paulo, de um instante ISO — `Intl` com fuso explícito, nunca a data da máquina. */
function diaEmSaoPaulo(instante: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(instante))
  } catch {
    return ''
  }
}

function configMinimamenteValida(config: unknown): config is Configuracao {
  if (!config || typeof config !== 'object') return false
  const c = config as Partial<Configuracao>
  const turnosValidos = new Set(['MANHA', 'TARDE', 'NOITE'])
  const identidade = c.identidade
  const pessoa = identidade?.pessoa
  if (c.versao !== 1 || !Number.isInteger(c.capacidadePadrao) || (c.capacidadePadrao ?? 0) < 1 ||
    (c.pisoMinimo != null && (!Number.isInteger(c.pisoMinimo) || c.pisoMinimo < 1)) ||
    !Array.isArray(c.santaCeia) || !c.santaCeia.every((data) => typeof data === 'string') ||
    !identidade || typeof identidade.titulo !== 'string' || typeof identidade.subtitulo !== 'string' ||
    typeof identidade.logo !== 'string' || !pessoa || typeof pessoa.singular !== 'string' || typeof pessoa.plural !== 'string' ||
    !c.malhaPadrao || !Array.isArray(c.malhaPadrao.regras)) return false
  return c.malhaPadrao.regras.every((regra) => !!regra && Number.isInteger(regra.diaSemana) &&
      regra.diaSemana >= 0 && regra.diaSemana <= 6 && Array.isArray(regra.turnos) &&
      regra.turnos.length > 0 && regra.turnos.every((turno) => turnosValidos.has(turno)) &&
      (regra.capacidade == null || (Number.isInteger(regra.capacidade) && regra.capacidade > 0)) &&
      (regra.somenteOcorrencia == null || (Number.isInteger(regra.somenteOcorrencia) && regra.somenteOcorrencia > 0)) &&
      (regra.cadaNDias == null || (Number.isInteger(regra.cadaNDias) && regra.cadaNDias > 0)) &&
      (regra.ancora == null || typeof regra.ancora === 'string') &&
      (regra.rotulo == null || typeof regra.rotulo === 'string'))
}

export interface Rascunho {
  de: string
  ate: string
  config: Configuracao
  pessoas: Pessoa[]
  /** Quando foi guardado — é o que a tela mostra para ele decidir se ainda serve. */
  em: string
  /**
   * 🔴 A IMPRESSÃO DIGITAL DO PUBLICADO sobre o qual o rascunho nasceu — SOL-20261230-50, 30/12/2026.
   *
   * A tela grava o rascunho só de abrir, e ele vale o dia inteiro. Quando a configuração oficial muda
   * no meio do dia (a regra do Elson e o domingo de manhã com 2, publicados às 21h de 30/12), quem
   * tinha aberto o painel de manhã reabria à noite e via a configuração ANTIGA, vinda do rascunho —
   * e geraria com ela. Rascunho sem esta marca, ou com marca de outro publicado, é descartado.
   */
  base?: string
}

/** Impressão digital curta (FNV-1a 32 bits) da configuração e do elenco publicados. */
export function digitalDoPublicado(config: Configuracao, pessoas: Pessoa[]): string {
  const texto = JSON.stringify({ config, pessoas })
  let h = 0x811c9dc5
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/**
 * 🔴 AS TRÊS PORTAS DO `localStorage` PODEM LANÇAR, e nenhuma vale uma tela em branco.
 *
 * Com cookies bloqueados, o **mero acesso** lança `SecurityError`; com a cota cheia, escrever lança
 * `QuotaExceededError`. O `App.tsx` já aprendeu isso na quinta auditoria — aqui a lição vem de
 * fábrica, em vez de esperar o mesmo incidente do outro lado do produto.
 *
 * Falhar em silêncio aqui é a decisão certa: o pior caso é a tela abrir com o publicado, que é
 * exatamente o comportamento de antes deste arquivo existir.
 */
export function lerRascunho(publicado?: { config: Configuracao; pessoas: Pessoa[] }): Rascunho | null {
  try {
    const cru = localStorage.getItem(CHAVE)
    if (!cru) return null
    const r = JSON.parse(cru) as Partial<Rascunho>
    // Rascunho de uma versão anterior, ou corrompido, não derruba a tela: é ignorado.
    if (!r || typeof r.de !== 'string' || typeof r.ate !== 'string' || !configMinimamenteValida(r.config) || !Array.isArray(r.pessoas)) {
      return null
    }
    /*
      🔴 RASCUNHO SÓ VALE NO DIA EM QUE FOI FEITO — pedido do dono em 03/11/2026: *"tem escala no
      cache, no navegador (…) eu quero entrar e ter acesso a gerar a escala e pronto."* Um rascunho
      de 25/10 carregava mudanças antigas que ele não via e fazia a geração de hoje falhar. Interromper
      e voltar no mesmo dia continua preservado (o pedido de 06/08); em outro dia, vale o publicado.
    */
    if (typeof r.em !== 'string' || diaEmSaoPaulo(r.em) !== hojeSaoPaulo()) {
      // Descartar em silêncio era o mesmo defeito do outro lado: mudança que some sem aviso.
      descartado = { ...r, dia: typeof r.em === 'string' ? diaEmSaoPaulo(r.em) : '' }
      limparRascunho()
      return null
    }
    // O publicado mudou desde que o rascunho nasceu (ou o rascunho é de antes desta marca): vale o novo.
    if (publicado && r.base !== digitalDoPublicado(publicado.config, publicado.pessoas)) {
      descartado = { ...r, dia: diaEmSaoPaulo(r.em) }
      limparRascunho()
      return null
    }
    return r as Rascunho
  } catch {
    return null
  }
}

export function gravarRascunho(r: Omit<Rascunho, 'em'>): void {
  try {
    localStorage.setItem(CHAVE, JSON.stringify({ ...r, em: new Date().toISOString() }))
  } catch {
    /* preferência não guardada — a tela continua funcionando exatamente igual */
  }
}

export function limparRascunho(): void {
  try {
    localStorage.removeItem(CHAVE)
  } catch {
    /* idem */
  }
}
