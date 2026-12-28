import type { Pessoa } from './tipos'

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
  return (pessoas || []).map((p) => ({ id: p.id, nome: p.nome, ativo: p.ativo, restricoes: p.restricoes }))
}
