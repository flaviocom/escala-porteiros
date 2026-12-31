/**
 * Modelo de dados da escala.
 *
 * A mudança de fundo em relação ao site anterior: lá **não existia "a escala"** — existia uma função
 * que reconstruía tudo a cada abertura do navegador. É por isso que não havia como editar: não havia
 * o que editar. Aqui a escala é **dado publicado**, e por isso passa a ser editável, versionável e
 * reversível.
 */
import type { DataISO } from './datas'

export type TipoTurno = 'MANHA' | 'TARDE' | 'NOITE'

/** Rótulo que a tela mostra. `MANHA` sem acento no código, "Manhã" na tela. */
export const ROTULO_TURNO: Record<TipoTurno, string> = {
  MANHA: 'Manhã',
  TARDE: 'Tarde',
  NOITE: 'Noite',
}

// ---------------------------------------------------------------------------
// PESSOAS
// ---------------------------------------------------------------------------

/** Intervalo de ausência: férias, viagem, compromisso. Inclusivo nas duas pontas. */
export interface Ausencia {
  inicio: DataISO
  fim: DataISO
  motivo?: string
}

/**
 * As cinco famílias de restrição que o Flavio pediu (as quatro de 04/08/2026 mais as ausências,
 * que entraram em 05/08 quando ele pediu para marcar férias antes de gerar).
 *
 * Toda lista ausente significa "sem restrição". Lista **vazia** significa "não pode nenhum" — e é
 * por isso que a validação precisa distinguir `undefined` de `[]`: são coisas diferentes, e tratá-las
 * igual é como um `null` que liga um modo especial (ERRO 22 do catálogo de anteparos).
 */
export interface Restricoes {
  /** Dias da semana em que PODE (0=dom … 6=sáb). Ausente = todos. */
  diasPermitidos?: number[]
  /** Dias da semana em que NUNCA pode. Vence `diasPermitidos` em caso de conflito. */
  diasProibidos?: number[]
  /** Turnos em que PODE. Ausente = todos. */
  turnosPermitidos?: TipoTurno[]
  /**
   * Máximo de escalas por mês. É **teto**, não meta.
   *
   * O site anterior tinha uma contradição ativa: o gerador tratava como teto e a validação cobrava
   * como exato — quem ficasse abaixo era acusado de falha inexistente. Aqui o teto barra, e ficar
   * abaixo vira **aviso** (regra Q5), nunca reprovação.
   */
  tetoMensal?: number
  /** Intervalos de ausência. */
  ausencias?: Ausencia[]
  /**
   * 🔴 AS RESTRIÇÕES DE ANTES, com a data até quando valeram (SOL-20261230-50, 30/12/2026).
   *
   * Restrição nova vale para as PRÓXIMAS gerações. A escala já publicada foi feita com a regra que
   * valia no dia: conferi-la com a de hoje reprovaria um bloco que estava certo quando foi gerado (o
   * Elson, até 30/12/2026, podia qualquer dia menos quarta). Um bloco gerado em `geradoEm ≤ ate`, e
   * que não gravou `restricoesDaGeracao`, é conferido e refeito com estas. O gerador nunca as usa.
   */
  anteriores?: { ate: DataISO; restricoes: Omit<Restricoes, 'anteriores'> }[]
}

export interface Pessoa {
  id: string
  nome: string
  /**
   * Sair da escala é `ativo: false`, **nunca** apagar o registro: os blocos passados referenciam a
   * pessoa por `id`, e apagá-la deixaria o histórico com nomes órfãos.
   */
  ativo: boolean
  restricoes: Restricoes
  /*
    Telefone e nome completo NÃO moram aqui (SOL-20261228-15, 28/12/2026): este registro é publicado
    no site público. Eles vivem no arquivo PRIVADO de contatos da VPS — `docs/AVISOS_WHATSAPP.md`.
    A publicação passa por `pessoasParaPublicar` (lista branca), então campo a mais nunca vaza.
  */
}

export interface ArquivoPessoas {
  versao: 1
  pessoas: Pessoa[]
}

// ---------------------------------------------------------------------------
// MALHA — quais dias têm culto, e com que turnos
// ---------------------------------------------------------------------------

/**
 * Uma regra da malha. Precisa cobrir, no mínimo, as duas variantes que a congregação já usou:
 *
 *   • atual   — dom manhã+noite · qua noite · sáb noite · 1º sáb tarde (Ensaio)
 *   • reforma — ter noite · sex noite · dom manhã a cada 14 dias
 *
 * É por isso que a malha é DADO e não código: ela já mudou uma vez.
 */
export interface RegraMalha {
  /** 0=dom … 6=sáb */
  diaSemana: number
  turnos: TipoTurno[]
  /** Só na N-ésima ocorrência do mês (1 = primeiro sábado do mês). Ausente = toda semana. */
  somenteOcorrencia?: number
  /** A cada N dias a partir de `ancora`. Para a malha alternada da reforma. */
  cadaNDias?: number
  ancora?: DataISO
  /** Etiqueta extra na tela, ex.: "ENSAIO". */
  rotulo?: string
  /** Capacidade específica desta regra. Ausente = `capacidadePadrao` da configuração. */
  capacidade?: number
}

/**
 * 🔴 EXCEÇÃO PONTUAL POR DATA — SOL-20261230-35 / DEC-20261230-17 (30/12/2026).
 *
 * A recorrência (`regras`) diz o que acontece TODA semana ou todo mês. A exceção mexe numa ocorrência
 * só, e a recorrência segue normal nas outras:
 *
 *   • `cancelar` — tira os turnos daquela data (todos, ou só o turno/rótulo indicado);
 *   • `mover`    — leva a ocorrência de `data` para `para`, com o mesmo tipo, rótulo e quantidade.
 *                  No rodízio e nas estatísticas vale o dia da semana da data NOVA;
 *   • `extra`    — acrescenta um turno avulso (ensaio, batismo, culto extra) com quantidade livre.
 *
 * Mora DENTRO da malha, e não ao lado dela, de propósito: a malha viaja gravada em cada bloco, e é
 * isso que permite refazer um bloco byte a byte (`npm run refazer`) e conferir a grade (D10/D11).
 * Exemplo real: o Ensaio Local de janeiro/2027 foi movido de 02/01 para 16/01 pelo cooperador.
 */
export type ExcecaoMalha =
  | { tipo: 'cancelar'; data: DataISO; turno?: TipoTurno; rotulo?: string; motivo?: string }
  | { tipo: 'mover'; data: DataISO; para: DataISO; turno?: TipoTurno; rotulo?: string; motivo?: string }
  | { tipo: 'extra'; data: DataISO; turno: TipoTurno; capacidade: number; rotulo?: string; motivo?: string }

export interface Malha {
  regras: RegraMalha[]
  /** Exceções por data. Ausente ou vazio = só a recorrência. */
  excecoes?: ExcecaoMalha[]
}

// ---------------------------------------------------------------------------
// TURNOS E BLOCOS
// ---------------------------------------------------------------------------

export interface Turno {
  data: DataISO
  tipo: TipoTurno
  /** IDs das pessoas escaladas. */
  pessoas: string[]
  /** Quantas vagas este turno tem. */
  capacidade: number
  rotulo?: string
  /** Santa Ceia: dia marcado, sem porteiros, e que não consome cota de ninguém. */
  santaCeia?: true
}

export type OrigemBloco = 'importado' | 'algoritmo' | 'motor' | 'manual'

/**
 * Um bloco é um trecho da escala com um elenco e uma malha vigentes.
 *
 * **Bloco publicado é imutável no trecho que permanece.** Ele só pode ser **truncado** numa data —
 * gerar `01/09 → 30/12` corta o bloco anterior em 31/08 e março–agosto continua byte a byte.
 * Truncar é permitido; reescrever o que ficou, não. O passado já foi divulgado aos irmãos.
 */
export interface Bloco {
  id: string
  inicio: DataISO
  fim: DataISO
  geradoEm: string
  origem: OrigemBloco
  /** Maior piso de distanciamento que coube. `null` quando desconhecido (bloco importado). */
  pisoAlcancado: number | null
  /**
   * A distância mínima que estava EXIGIDA quando este bloco foi gerado (`Configuracao.pisoMinimo`).
   * Gravada no bloco, e não lida da configuração na hora de conferir, para que mudar o mínimo hoje
   * não reprove blocos que já foram publicados com outro. Ausente = nenhuma exigência além do piso.
   * Auditoria independente de 03/11/2026: sem isto, uma proposta do motor abaixo do mínimo passava.
   */
  pisoMinimo?: number
  /**
   * A FRONTEIRA DA FRENTE que valia quando o bloco foi gerado (03/11/2026): a próxima escala
   * publicada de cada pessoa depois do fim, e quantas escalas cada uma já tinha nos meses que
   * continuam no ar. Gravada porque, ao contrário da de trás, ela MUDA quando alguém publica outro
   * período à frente — e sem ela o bloco deixaria de ser reproduzível (`npm run refazer`).
   */
  fronteiraDaFrente?: { proxima: Record<string, string>; porMes: Record<string, Record<string, number>> }
  /**
   * E a de TRÁS, pelo mesmo motivo (2ª auditoria de 03/11/2026): com períodos gerados em qualquer
   * ordem, publicar depois um período ANTERIOR a este muda o "antes" dele. Gravada, o refazer usa a
   * que valeu; ausente (blocos de antes disto), deriva dos outros blocos como sempre fez.
   */
  fronteiraDeTras?: { ultima: Record<string, string>; porMes: Record<string, Record<string, number>> }
  /**
   * O RODÍZIO POR DIA DA SEMANA que valeu nesta geração (SOL-20261230-35): o peso e o histórico real
   * lido antes do início. Gravado pelo mesmo motivo das fronteiras: refazer o bloco byte a byte.
   * Ausente = bloco anterior ao rodízio (peso 0, o gerador antigo).
   */
  rodizio?: { peso: number; historico?: Record<string, string[]> }
  /**
   * A VARIEDADE DE COMPANHIA que valeu nesta geração (SOL-20261230-50): o peso e os pares do histórico
   * real (`"a|b"` → vezes juntos). Ausente = bloco anterior a ela (peso 0).
   */
  companhia?: { peso: number; historico?: Record<string, number> }
  /**
   * A BUSCA LOCAL que rodou depois da construção (SOL-20261230-50). Gravada para o refazer repetir os
   * mesmos movimentos. Ausente = escala saída direto do guloso/GRASP.
   */
  otimizacao?: {
    versao: number; passadas: number; janelaDias: number; maxAvaliacoes: number; piso: number
    /** Versão 2 em diante (SOL-20261230-51): a fase de aceitação por limiar. Ausente = versão 1. */
    iteracoes?: number; semente?: number; limiarInicial?: number
  }
  /** Tamanho da lista restrita do GRASP, quando diferente de 3 (o padrão de sempre). */
  candidatos?: number
  /**
   * 🔴 AS RESTRIÇÕES QUE VALERAM NA GERAÇÃO, por pessoa do elenco (SOL-20261230-50).
   *
   * O refazer lia o cadastro ATUAL: quando a regra do Elson mudou em 30/12/2026, o bloco de 2027 deixou
   * de ser reproduzível sem que o algoritmo tivesse mudado. Gravadas, a reprodução volta a depender só
   * do que o bloco registra. Ausente = bloco anterior a isto (o refazer usa o cadastro declarado).
   */
  restricoesDaGeracao?: Record<string, Pessoa['restricoes']>
  /**
   * Pedaço de um bloco cortado por uma geração posterior (cabeça ou cauda). Os turnos são os
   * publicados, intocados — mas já não são o resultado INTEIRO de uma geração, então não se refazem.
   */
  recortado?: true
  elenco: string[]
  malha: Malha
  turnos: Turno[]
  /**
   * ⚠️ ESCRITO E NUNCA LIDO — declarado em 05/08/2026 por auditoria externa, e mantido de propósito.
   *
   * `carga-inicial.mjs` grava aqui a proveniência do bloco congelado — inclusive a explicação da
   * Santa Ceia de 07/06 estar errada no site antigo. **Nenhuma tela mostra.**
   *
   * Fica porque o dado publicado é o registro de longo prazo do projeto, e quem abrir o
   * `blocos.json` daqui a dois anos vai querer saber de onde aquele bloco veio. Não é código morto:
   * é nota de rodapé no dado. Se um dia virar tela, ela lê daqui.
   */
  observacao?: string
  /**
   * A semente que produziu esta escala, quando ela veio de uma busca com sorteio (GRASP).
   *
   * 🔴 É ela que mantém a promessa de conferência viva depois de 05/08/2026: com a mesma entrada e
   * esta semente, qualquer pessoa reproduz esta escala byte a byte. Sem gravá-la, "gerar várias
   * versões e escolher a melhor" produziria uma escala que ninguém consegue refazer — e escala
   * irreproduzível é escala que ninguém audita.
   *
   * Ausente nos blocos anteriores a essa data e nos importados: eles vieram do guloso puro, que não
   * precisa de semente para ser reproduzido.
   */
  semente?: number
}

/**
 * As pessoas com as restrições que valiam quando o bloco foi GERADO — para conferir e refazer uma
 * escala publicada como ela foi feita (SOL-20261230-50). Ordem: as gravadas no bloco; senão a mais
 * antiga de `restricoes.anteriores` cujo `ate` cobre `geradoEm`; senão as de hoje.
 */
export function pessoasDaGeracao(pessoas: Pessoa[], bloco: Pick<Bloco, 'restricoesDaGeracao' | 'geradoEm'>): Pessoa[] {
  return pessoas.map((p) => {
    const gravada = bloco.restricoesDaGeracao?.[p.id]
    if (gravada) return { ...p, restricoes: gravada }
    const anterior = (p.restricoes.anteriores ?? [])
      .filter((r) => bloco.geradoEm <= r.ate)
      .sort((a, b) => (a.ate < b.ate ? -1 : 1))[0]
    return anterior ? { ...p, restricoes: anterior.restricoes } : p
  })
}

export interface ArquivoBlocos {
  versao: 1
  blocos: Bloco[]
}

// ---------------------------------------------------------------------------
// CONFIGURAÇÃO
// ---------------------------------------------------------------------------

export interface Configuracao {
  versao: 1
  capacidadePadrao: number
  /**
   * Menor distância, em dias, que se aceita entre duas escalas da mesma pessoa. Ausente = 1, o
   * comportamento de sempre: o gerador desce o piso até caber.
   *
   * Pedido do Flavio em 03/11/2026, depois de gerar várias vezes e ver escalas a 1 dia de distância:
   * *"1 dia de distância é muito pouco (…) como que eu faço para ajustar o piso para 2 dias?"*. Com
   * ele em 2, o gerador continua buscando o maior piso possível, mas para em 2 — e, se não couber,
   * **declara que não foi possível** em vez de aceitar 1 em silêncio (regra 5 do `AGENTS.md`).
   */
  pisoMinimo?: number
  malhaPadrao: Malha
  /**
   * Datas de Santa Ceia. **Uma por ano**, decidida no início do ano, e pode estar vazia enquanto
   * não for marcada. No dia marcado não se escala ninguém: irmãos de outra igreja atendem, e os
   * daqui participam.
   */
  santaCeia: DataISO[]
  /**
   * ⏱️ QUEM É O DONO DESTA ESCALA — e por que isto existe antes de existir um segundo cliente.
   *
   * O produto atende **uma** congregação hoje (fase 1 — `docs/FINALIDADE_E_FASES.md`). Vender é
   * plano futuro. Este campo não ajuda o cliente de hoje em nada: ele existe para que instalar a
   * escala numa segunda comum seja **trocar dado**, e não reescrever o produto.
   *
   * Quando ele foi criado, ficou aqui **sem nunca ser lido** — e o nome do cliente seguiu cravado em
   * nove lugares da tela. Configuração morta é pior que configuração ausente: parece que resolve.
   * Hoje `npm run generico` reprova o *build* se algum voltar.
   */
  identidade: {
    titulo: string
    subtitulo: string
    /**
     * 🔴 COMO ESTE CLIENTE CHAMA QUEM É ESCALADO — 05/08/2026, regra máxima de escopo (§0).
     *
     * A tela dizia "Irmão", "irmãos por turno", "Buscar dia ou Irmão" em 24 lugares. É o vocabulário
     * de uma congregação — correto aqui, errado em toda parte que o Flavio queira vender. O exemplo
     * que ele próprio deu foi *"uma portaria de prédio"*: lá são funcionários, não irmãos.
     *
     * O modelo de domínio sempre chamou de `Pessoa`. Era só a TELA que falava outra língua.
     */
    /**
     * 🔴 O EMBLEMA — achado da auditoria externa, 05/08/2026, e o mais visível de todos.
     *
     * O logotipo desta congregação estava cravado por `import` em `App.tsx`, renderizado no
     * cabeçalho do site em desktop E celular, com `alt="Logo CCB"` — texto que um leitor de tela
     * lê em voz alta. Não estava na lista dos oito lugares corrigidos, e o portão de escopo não o
     * alcançava: ele varre TEXTO, e um `import` de imagem não tem texto de cliente nenhum.
     *
     * Agora é um arquivo em `dados/`, como os outros. **Vazio significa sem emblema** — e um
     * produto genérico tem de abrir bonito sem emblema nenhum, porque a maioria dos compradores
     * não terá um no primeiro dia.
     */
    logo: string
    pessoa: {
      /** Como aparece sozinho, com maiúscula: "Irmão", "Funcionário", "Plantonista". */
      singular: string
      /** Como aparece em contagem, minúsculo: "irmãos", "funcionários". */
      plural: string
    }
  }
}

/**
 * O mínimo vem de `config.json`, que pode ser editado à mão. Texto, `NaN` ou `Infinity` (um `1e999`
 * no JSON) faziam o laço do piso não rodar ou nunca terminar — auditoria independente, 03/11/2026.
 * Fora de [1, 365], ou não numérico, vira 1: o comportamento de quando o campo não existe.
 */
export function normalizarPisoMinimo(valor: unknown): number {
  const n = Math.floor(Number(valor))
  return Number.isFinite(n) && n >= 1 && n <= 365 ? n : 1
}
