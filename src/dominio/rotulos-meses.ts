import { ROTULO_MES } from './datas'

export function rotulosDosMeses(meses: readonly string[]): string[] {
  const numeros = meses.map((mes) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new Error(`Mês inválido: ${mes}`)
    return mes.slice(5, 7)
  })
  const contagem = new Map<string, number>()
  for (const numero of numeros) contagem.set(numero, (contagem.get(numero) ?? 0) + 1)

  return meses.map((mes, indice) => {
    const rotulo = ROTULO_MES[Number(numeros[indice]) - 1]
    return contagem.get(numeros[indice])! > 1 ? `${rotulo}/${mes.slice(2, 4)}` : rotulo
  })
}
