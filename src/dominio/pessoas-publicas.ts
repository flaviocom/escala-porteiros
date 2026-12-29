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
