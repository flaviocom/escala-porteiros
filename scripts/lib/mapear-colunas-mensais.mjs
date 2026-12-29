const MES_POR_ROTULO = new Map([
  ['Jan', '01'], ['Fev', '02'], ['Mar', '03'], ['Abr', '04'],
  ['Mai', '05'], ['Jun', '06'], ['Jul', '07'], ['Ago', '08'],
  ['Set', '09'], ['Out', '10'], ['Nov', '11'], ['Dez', '12'],
])

/**
 * Confronta cada cabeçalho visível com a chave AAAA-MM da mesma posição.
 * Esta régua mantém sua própria interpretação para não confirmar a tela com o código da tela.
 *
 * @param {readonly string[]} meses Chaves AAAA-MM, únicas e em ordem cronológica.
 * @param {readonly string[]} cabecalhos Texto dos cabeçalhos da tabela, na ordem da tela.
 * @returns {string[]} Chave AAAA-MM para cada coluna conferida.
 */
export function mapearColunasMensais(meses, cabecalhos) {
  if (meses.length !== cabecalhos.length) {
    throw new Error(`quantidade de colunas mensais diverge: esperadas ${meses.length}, recebidas ${cabecalhos.length}`)
  }

  if (new Set(meses).size !== meses.length || meses.some((mes, i) => i > 0 && meses[i - 1] >= mes)) {
    throw new Error('meses publicados repetidos ou fora da ordem cronológica')
  }

  const contagemPorMes = new Map()
  const partes = meses.map((mes) => {
    const achado = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(mes)
    if (!achado) throw new Error(`chave mensal inválida: ${mes}`)
    const [, ano, numero] = achado
    const rotulo = [...MES_POR_ROTULO].find(([, m]) => m === numero)?.[0]
    if (!rotulo) throw new Error(`mês fora do catálogo: ${mes}`)
    contagemPorMes.set(numero, (contagemPorMes.get(numero) ?? 0) + 1)
    return { ano, numero, rotulo }
  })

  for (let i = 0; i < partes.length; i++) {
    const { ano, numero, rotulo } = partes[i]
    const esperado = contagemPorMes.get(numero) > 1 ? `${rotulo}/${ano.slice(-2)}` : rotulo
    if (cabecalhos[i] !== esperado) {
      throw new Error(`coluna ${i + 1} divergente: esperada "${esperado}", recebida "${cabecalhos[i] ?? '(ausente)'}"`)
    }
  }
  return [...meses]
}
