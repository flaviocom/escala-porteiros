import type { Configuracao, RegraMalha, TipoTurno } from '../dominio/tipos'

export interface CapacidadeTurno {
  chave: string
  capacidade: number
  diaSemana: number
  turno: TipoTurno
  rotulo?: string
  somenteOcorrencia?: number
  cadaNDias?: number
  ancora?: string
}

function chaveRegra(regra: RegraMalha, turno: TipoTurno): string {
  return JSON.stringify([
    regra.diaSemana,
    turno,
    regra.somenteOcorrencia ?? null,
    regra.cadaNDias ?? null,
    regra.ancora ?? null,
    regra.rotulo ?? null,
  ])
}

export function capacidadesDaMalha(config: Configuracao): CapacidadeTurno[] {
  return config.malhaPadrao.regras.flatMap((regra) => regra.turnos.map((turno) => ({
    chave: chaveRegra(regra, turno),
    capacidade: regra.capacidade ?? config.capacidadePadrao,
    diaSemana: regra.diaSemana,
    turno,
    rotulo: regra.rotulo,
    somenteOcorrencia: regra.somenteOcorrencia,
    cadaNDias: regra.cadaNDias,
    ancora: regra.ancora,
  })))
}

/** Mantém a estrutura publicada da malha e expande somente regras com capacidades editadas. */
export function aplicarCapacidadesPorTurno(
  config: Configuracao,
  capacidades: ReadonlyArray<Pick<CapacidadeTurno, 'chave' | 'capacidade'>>,
): Configuracao {
  const escolhidas = new Map(capacidades.map(({ chave, capacidade }) => [chave, capacidade]))
  return {
    ...config,
    malhaPadrao: {
      ...config.malhaPadrao,
      regras: config.malhaPadrao.regras.flatMap((regra) => regra.turnos.map((turno) => ({
        ...regra,
        turnos: [turno],
        capacidade: escolhidas.get(chaveRegra(regra, turno)) ?? regra.capacidade ?? config.capacidadePadrao,
      }))),
    },
  }
}

/**
 * A malha que a tela abre a partir de um rascunho do dia (SOL-20261230-35).
 *
 * Rascunho gravado pela tela única já traz `excecoes` (mesmo vazio): é a malha editada, e vale
 * inteira. Rascunho do formato anterior não tem: só as quantidades dele valem, sobre a malha publicada.
 */
export function malhaDoRascunho(publicada: Configuracao, rascunho: Configuracao): Configuracao['malhaPadrao'] {
  if (Array.isArray(rascunho.malhaPadrao.excecoes)) return rascunho.malhaPadrao
  return { ...mesclarCapacidadesDaMalha(publicada, rascunho).malhaPadrao, excecoes: [...(publicada.malhaPadrao.excecoes ?? [])] }
}

/** Migra capacidades de um rascunho sem permitir que ele substitua dias/turnos publicados. */
export function mesclarCapacidadesDaMalha(publicada: Configuracao, rascunho: Configuracao): Configuracao {
  // Rascunhos anteriores não tinham capacidade por regra. Não transforme o antigo valor global
  // (por exemplo, 3) em uma substituição das capacidades novas (2/3) já publicadas na configuração.
  const capacidadesRascunho = new Map<string, number>()
  for (const regra of rascunho.malhaPadrao.regras) {
    if (regra.capacidade == null) continue
    for (const turno of regra.turnos) capacidadesRascunho.set(chaveRegra(regra, turno), regra.capacidade)
  }
  return aplicarCapacidadesPorTurno(publicada, capacidadesDaMalha(publicada).map(({ chave, capacidade }) => ({
    chave,
    capacidade: capacidadesRascunho.get(chave) ?? capacidade,
  })))
}
