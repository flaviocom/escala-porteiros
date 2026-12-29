import { describe, expect, it, vi } from 'vitest'
import { PUBLICADOR_LOCAL, conferirPublicadorLocal, publicarPelaEstacao } from './publicador-local'
import { pessoasParaPublicar } from '../dominio/pessoas-publicas'
import type { Pessoa } from '../dominio/tipos'
import arquivoPessoas from '../../public/dados/pessoas.json'

describe('publicador local do atalho', () => {
  it('confere sessão e permissão antes de liberar a publicação', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ ok: true, podePublicar: true }), { status: 200 }))
    await expect(conferirPublicadorLocal('sessao-privada', fetcher)).resolves.toEqual({ ok: true, podePublicar: true })
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe(`${PUBLICADOR_LOCAL}/estado`)
    expect(init?.method).toBe('GET')
    expect(new Headers(init?.headers).get('X-Escala-Sessao')).toBe('sessao-privada')
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, podePublicar: false }), { status: 200 }))
    await expect(conferirPublicadorLocal('sessao-sem-escrita', fetcher)).resolves.toEqual({ ok: true, podePublicar: false })
  })

  it('manda somente a sessão curta e o arquivo de dados para a origem local fixa', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ ok: true, commits: [] }), { status: 200 }))
    await expect(publicarPelaEstacao('sessao-privada', 'blocos.json', { blocos: [] }, 'ensaio', fetcher))
      .resolves.toMatchObject({ ok: true })
    expect(fetcher).toHaveBeenCalledOnce()
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe(`${PUBLICADOR_LOCAL}/publicar`)
    expect(new Headers(init?.headers).get('X-Escala-Sessao')).toBe('sessao-privada')
    expect(init?.credentials).toBe('omit')
    expect(init?.redirect).toBe('error')
    expect(String(init?.body)).toContain('blocos.json')
    expect(String(init?.body)).not.toMatch(/tokenGitHub|Authorization|ghp_/i)
  })

  it('falha fechado sem sessão e converte indisponibilidade em mensagem visível', async () => {
    const fetcher = vi.fn<typeof fetch>()
    await expect(publicarPelaEstacao('', 'blocos.json', {}, 'ensaio', fetcher)).resolves.toMatchObject({ ok: false })
    expect(fetcher).not.toHaveBeenCalled()
    fetcher.mockRejectedValueOnce(new Error('rede'))
    await expect(publicarPelaEstacao('sessao-privada', 'blocos.json', {}, 'ensaio', fetcher))
      .resolves.toMatchObject({ ok: false, incerto: true, erro: expect.stringContaining('histórico') })
  })

  it('preserva os caminhos já gravados quando a resposta relata falha parcial', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      ok: false, erro: 'segunda pasta recusada', commits: [{ caminho: 'public/dados/blocos.json', sha: 'sha-1' }],
    }), { status: 400 }))
    await expect(publicarPelaEstacao('sessao-privada', 'blocos.json', { blocos: [] }, 'ensaio', fetcher))
      .resolves.toMatchObject({ ok: false, commits: [{ caminho: 'public/dados/blocos.json', sha: 'sha-1' }] })
  })

  it('transmite o resultado do filtro público atual de pessoas sem alterar seus campos', async () => {
    let pedido = ''
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      pedido = String(init?.body)
      return new Response(JSON.stringify({ ok: true, commits: [] }), { status: 200 })
    })
    const preparado = { versao: 1, pessoas: pessoasParaPublicar(arquivoPessoas.pessoas as unknown as Pessoa[]) }
    await publicarPelaEstacao('sessao-privada', 'pessoas.json', preparado, 'ensaio', fetcher)
    expect(JSON.parse(pedido).conteudo).toEqual(preparado)
  })
})
