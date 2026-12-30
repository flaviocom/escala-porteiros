import { afterEach, describe, expect, it, vi } from 'vitest'
import { consultarSessaoAdmin, pedirCodigoAdmin, sairAdmin } from './api-admin'

afterEach(() => vi.unstubAllGlobals())

describe('acesso do administrador pela sessão segura', () => {
  it('consulta a sessão sem expor chave e usa cookie da própria origem', async () => {
    const requisicao = vi.fn().mockResolvedValue(new Response(JSON.stringify({ authenticated: true }), { status: 200 }))
    vi.stubGlobal('fetch', requisicao)
    await expect(consultarSessaoAdmin()).resolves.toBe(true)
    expect(requisicao).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }))
  })

  it('pede código sem aceitar telefone informado pelo navegador', async () => {
    const requisicao = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    vi.stubGlobal('fetch', requisicao)
    await expect(pedirCodigoAdmin()).resolves.toBeUndefined()
    expect(requisicao).toHaveBeenCalledWith('/api/auth/request-code', expect.objectContaining({ method: 'POST', body: '{}' }))
  })

  it('encerra a sessão na API', async () => {
    const requisicao = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    vi.stubGlobal('fetch', requisicao)
    await sairAdmin()
    expect(requisicao).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }))
  })
})
