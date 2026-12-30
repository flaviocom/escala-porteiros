type RespostaApi = { erro?: unknown }

async function pedir<T>(rota: string, metodo = 'GET', corpo?: unknown): Promise<T> {
  let resposta: Response
  try {
    resposta = await fetch(rota, {
      method: metodo,
      cache: 'no-store',
      redirect: 'error',
      credentials: 'same-origin',
      headers: corpo === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    })
  } catch {
    throw new Error('Não foi possível conectar à área administrativa. Confira a conexão e tente de novo.')
  }

  let resultado: unknown
  try { resultado = await resposta.json() } catch { resultado = null }
  if (!resposta.ok) {
    const erro = resultado && typeof resultado === 'object' && 'erro' in resultado && typeof (resultado as RespostaApi).erro === 'string'
      ? (resultado as { erro: string }).erro
      : resposta.status === 401 ? 'Sua sessão terminou. Entre novamente para continuar.' : 'A operação não foi concluída.'
    throw new Error(erro)
  }
  return resultado as T
}

export async function consultarSessaoAdmin(): Promise<boolean> {
  const resultado = await pedir<{ authenticated?: unknown }>('/api/auth/session')
  return resultado.authenticated === true
}

export async function pedirCodigoAdmin(): Promise<void> {
  await pedir('/api/auth/request-code', 'POST', {})
}

export async function entrarAdmin(code: string): Promise<void> {
  const resultado = await pedir<{ authenticated?: unknown }>('/api/auth/verify-code', 'POST', { code })
  if (resultado.authenticated !== true) throw new Error('O código não foi confirmado. Confira e tente de novo.')
}

export async function sairAdmin(): Promise<void> {
  await pedir('/api/auth/logout', 'POST', {})
}

export type ResultadoPublicacaoRemota = {
  ok: boolean
  commits: { caminho: string; sha: string }[]
  erro?: string
  incerto?: boolean
}

export async function consultarPublicadorRemoto(): Promise<{ ok: boolean; podePublicar: boolean; erro?: string }> {
  return pedir('/api/admin/publish/status')
}

export async function publicarArquivoRemoto(
  nome: string,
  conteudo: unknown,
  descricao: string,
  dryRun: boolean,
): Promise<ResultadoPublicacaoRemota> {
  const resposta = await pedir<ResultadoPublicacaoRemota & { dryRun?: boolean; arquivosConferidos?: number }>(
    '/api/admin/publish', 'POST', { nome, conteudo, descricao, dryRun },
  )
  if (!resposta?.ok || !Array.isArray(resposta.commits)) throw new Error(resposta?.erro || 'O servidor não confirmou a operação.')
  if (dryRun && (resposta.dryRun !== true || resposta.arquivosConferidos !== 2 || resposta.commits.length !== 0)) {
    throw new Error('Não foi possível confirmar a simulação. Confira o site antes de continuar.')
  }
  if (!dryRun && resposta.dryRun) throw new Error('O servidor apenas simulou a publicação. Confira antes de repetir.')
  return resposta
}
