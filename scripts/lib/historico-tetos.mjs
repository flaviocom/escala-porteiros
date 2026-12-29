/**
 * @typedef {{ id: string, restricoes?: { tetoMensal?: number | null } }} PessoaHistorica
 * @typedef {{ mes: string, pessoas: readonly PessoaHistorica[] }} VersaoCadastro
 */

/**
 * Retorna o teto mensal que estava no cadastro versionado durante o mês consultado.
 * A ausência de histórico é erro de auditoria, nunca autorização para ignorar o teto.
 *
 * @param {readonly VersaoCadastro[]} historico Versões cronológicas do cadastro público.
 * @param {string} pessoaId Identificador estável da pessoa.
 * @param {string} mes Mês consultado no formato AAAA-MM.
 * @returns {number | null} Teto vigente ou null quando ainda não existia teto.
 */
export function tetoVigenteNoMes(historico, pessoaId, mes) {
  if (!Array.isArray(historico) || historico.length === 0) {
    throw new Error('histórico versionado do cadastro está indisponível')
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new Error(`mês inválido: ${mes}`)

  let anterior = ''
  for (const versao of historico) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(versao.mes) || versao.mes < anterior) {
      throw new Error('histórico do cadastro incompleto ou fora de ordem')
    }
    if (!Array.isArray(versao.pessoas)) throw new Error('versão do cadastro sem lista de pessoas')
    anterior = versao.mes
  }

  const vigente = [...historico].reverse().find((versao) => versao.mes <= mes)
  if (!vigente) return null
  const pessoa = vigente.pessoas.find((item) => item.id === pessoaId)
  const teto = pessoa?.restricoes?.tetoMensal
  return typeof teto === 'number' ? teto : null
}

export function excedeTetoMensal(quantidade, teto) {
  return teto != null && quantidade > teto
}
