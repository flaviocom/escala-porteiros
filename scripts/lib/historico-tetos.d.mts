export interface PessoaHistorica {
  id: string
  restricoes?: { tetoMensal?: number | null }
}

export interface VersaoCadastro {
  mes: string
  pessoas: readonly PessoaHistorica[]
}

export declare function tetoVigenteNoMes(
  historico: readonly VersaoCadastro[],
  pessoaId: string,
  mes: string,
): number | null

export declare function excedeTetoMensal(quantidade: number, teto: number | null): boolean
