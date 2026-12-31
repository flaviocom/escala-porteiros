import type { Pessoa } from './tipos'
import { ehChavePrivada } from './chaves-privadas'

/** Reconhece um número de contato mesmo quando aparece dentro de um texto livre. */
function contemTelefone(valor: string): boolean {
  const semDatas = valor.replace(/\b(?:\d{4}[-/]\d{2}[-/]\d{2}|\d{2}[-/]\d{2}[-/]\d{4})\b/g, '')
  return /\+?\d(?:[\s().-]*\d){7,14}/.test(semDatas)
}

/** Remove recursivamente chaves privadas e valores que tenham formato de telefone. */
function limparDadoPublico(valor: unknown): unknown {
  if (typeof valor === 'string') return contemTelefone(valor) ? undefined : valor
  if (typeof valor === 'number') return Number.isFinite(valor) && Math.abs(valor) < 10_000_000 ? valor : undefined
  if (Array.isArray(valor)) return valor.map(limparDadoPublico).filter((item) => item !== undefined)
  if (!valor || typeof valor !== 'object') return valor
  return Object.fromEntries(
    Object.entries(valor)
      .filter(([chave]) => !ehChavePrivada(chave))
      .map(([chave, item]) => [chave, limparDadoPublico(item)])
      .filter(([, item]) => item !== undefined),
  )
}

/**
 * O que de uma pessoa pode ir para o `pessoas.json` PUBLICADO — e nada além disso.
 *
 * 🔴 POR QUE EXISTE (SOL-20261228-15, 28/12/2026). O `pessoas.json` é servido pelo GitHub Pages de
 * um repositório PÚBLICO. O desenho de 19/08/2026 (S-064) guardava telefone e nome completo dentro
 * dele, e o admin publicava o arquivo inteiro: o primeiro telefone digitado iria para a internet.
 * Nenhum chegou a ser digitado — o defeito foi achado antes do uso. Os contatos agora vivem num
 * arquivo PRIVADO na VPS (`docs/AVISOS_WHATSAPP.md`).
 *
 * É uma LISTA BRANCA, não uma lista negra: campo novo que alguém acrescente à pessoa amanhã não
 * vaza por esquecimento — ele simplesmente não é publicado até alguém decidir que pode.
 */
export function pessoasParaPublicar(pessoas: readonly Pessoa[] | null | undefined): Pessoa[] {
  return (pessoas || []).map((p) => {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || typeof p.nome !== 'string') {
      throw new Error('Cada pessoa precisa de identificador e nome válidos. Corrija o elenco antes de baixar ou publicar.')
    }
    if (contemTelefone(p.id) || contemTelefone(p.nome)) {
      throw new Error('O nome ou identificador de uma pessoa parece conter um número de telefone. Corrija o elenco antes de baixar ou publicar.')
    }
    return {
      id: p.id,
      nome: p.nome,
      ativo: p.ativo,
      restricoes: limparDadoPublico(p.restricoes) ?? {},
    }
  })
}

/**
 * 🔴 A REGRA ANTERIOR VAI JUNTO, SOZINHA — SOL-20261230-50 (achado C3 do crítico independente).
 *
 * Restrição nova vale para as próximas gerações; a escala publicada antes dela é conferida com a de
 * antes (`pessoasDaGeracao`). Em 30/12/2026 a regra antiga do Elson foi registrada à mão em
 * `restricoes.anteriores`. Sem isto, a próxima mudança de restrição feita pela TELA reprovaria na aba
 * Validação do site a parte da escala que já estava publicada. Quem tem a restrição mudada em relação
 * ao publicado ganha `{ ate: hoje, restricoes: as publicadas }` no fim da lista; o resto não muda.
 */
export function comRestricoesAnteriores(publicadas: readonly Pessoa[], novas: readonly Pessoa[], hoje: string): Pessoa[] {
  const vigentes = (r: Pessoa['restricoes'] | undefined) => {
    const { anteriores: _historico, ...resto } = r ?? {}
    return resto
  }
  const antes = new Map((publicadas || []).map((p) => [p.id, p]))
  return (novas || []).map((p) => {
    const publicada = antes.get(p.id)
    if (!publicada) return p
    const velha = vigentes(publicada.restricoes)
    if (JSON.stringify(velha) === JSON.stringify(vigentes(p.restricoes))) return p
    const historico = [...(p.restricoes.anteriores ?? publicada.restricoes.anteriores ?? [])]
    // Segunda mudança no mesmo dia: vale a regra de ANTES da primeira, que já está registrada.
    const registro = historico.some((r) => r.ate === hoje) ? historico : [...historico, { ate: hoje, restricoes: velha }]
    return { ...p, restricoes: { ...vigentes(p.restricoes), anteriores: registro } }
  })
}
