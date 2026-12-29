export const PUBLICADOR_LOCAL = 'http://127.0.0.1:18764'

export interface ResultadoPublicadorLocal {
  ok: boolean
  commits: { caminho: string; sha: string }[]
  erro?: string
  incerto?: boolean
}

export interface EstadoPublicadorLocal {
  ok: boolean
  podePublicar: boolean
  erro?: string
}

/** Confere a sessão privada e a permissão de gravação do gh na estação. */
export async function conferirPublicadorLocal(sessao: string, fetcher: typeof fetch = fetch): Promise<EstadoPublicadorLocal> {
  if (!sessao) return { ok: false, podePublicar: false, erro: 'Abra o cadastro privado pelo atalho.' }
  try {
    const resposta = await fetcher(`${PUBLICADOR_LOCAL}/estado`, {
      method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
      headers: { 'X-Escala-Sessao': sessao },
    })
    const corpo: unknown = await resposta.json()
    if (!resposta.ok || !corpo || typeof corpo !== 'object' || !('podePublicar' in corpo)) {
      const erro = corpo && typeof corpo === 'object' && 'erro' in corpo && typeof corpo.erro === 'string'
        ? corpo.erro : 'A estação não confirmou a permissão de publicação.'
      return { ok: false, podePublicar: false, erro }
    }
    return { ok: 'ok' in corpo && corpo.ok === true, podePublicar: corpo.podePublicar === true }
  } catch {
    return { ok: false, podePublicar: false, erro: 'O atalho local não está conectado. Abra Abrir-Escalas de novo.' }
  }
}

/** Publica pela estação usando a sessão efêmera da API privada. O token do GitHub não entra nesta página. */
export async function publicarPelaEstacao(
  sessao: string,
  nome: string,
  conteudo: unknown,
  descricao: string,
  fetcher: typeof fetch = fetch,
): Promise<ResultadoPublicadorLocal> {
  if (!sessao) return { ok: false, commits: [], erro: 'Abra o cadastro privado pelo atalho para liberar a publicação nesta estação.' }
  let resposta: Response
  try {
    resposta = await fetcher(`${PUBLICADOR_LOCAL}/publicar`, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'X-Escala-Sessao': sessao },
      body: JSON.stringify({ nome, conteudo, descricao }),
    })
  } catch {
    return { ok: false, commits: [], erro: 'A conexão caiu durante a publicação. Confira o histórico do GitHub antes de tentar de novo.', incerto: true }
  }
  let corpo: unknown
  try { corpo = await resposta.json() } catch { return { ok: false, commits: [], erro: 'O publicador local devolveu uma resposta inválida.' } }
  if (!resposta.ok) {
    const erro = corpo && typeof corpo === 'object' && 'erro' in corpo && typeof corpo.erro === 'string'
      ? corpo.erro : 'A publicação não foi concluída.'
    const commits = corpo && typeof corpo === 'object' && 'commits' in corpo && Array.isArray(corpo.commits)
      ? corpo.commits as ResultadoPublicadorLocal['commits'] : []
    const incerto = Boolean(corpo && typeof corpo === 'object' && 'incerto' in corpo && corpo.incerto === true)
    return { ok: false, commits, erro, incerto }
  }
  if (!corpo || typeof corpo !== 'object' || !('ok' in corpo) || !Array.isArray((corpo as ResultadoPublicadorLocal).commits)) {
    return { ok: false, commits: [], erro: 'O publicador local devolveu uma resposta inesperada.' }
  }
  return corpo as ResultadoPublicadorLocal
}
