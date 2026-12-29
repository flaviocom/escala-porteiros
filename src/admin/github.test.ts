/**
 * 🔒 A RECUSA DO TOKEN PRECISA DIZER O QUE CONSERTAR.
 *
 * 🔴 Por que estes testes existem: as mensagens eram genéricas — *"O GitHub recusou o token
 * (HTTP 404)"*. E 404 é a resposta mais confusa que aparece aqui: num token *fine-grained*, o
 * **repositório não marcado** volta como *não encontrado*, não como *sem permissão*. Quem lê "404"
 * procura erro de digitação, e o problema está numa caixa de seleção da outra página.
 *
 * O Flavio ficou travado exatamente aqui: *"não houve uma maneira concreta de preparar o login"*.
 * Publicar pela tela é a funcionalidade principal — a mensagem que barra o caminho tem de nomear o
 * campo a corrigir, não o código HTTP.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { baixarJSON, COMO_CRIAR_O_TOKEN, conferirToken, prepararParaPublicar, publicarDados } from './github'

const respostaFalsa = (status: number, corpo: unknown = {}) =>
  vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => corpo,
  } as unknown as Response)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('conferirToken — cada recusa nomeia o campo a corrigir', () => {
  it('🔴 401 → manda conferir se o valor foi copiado inteiro', async () => {
    vi.stubGlobal('fetch', respostaFalsa(401))
    const r = await conferirToken('token-qualquer')
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/INTEIRO/i)
    expect(r.detalhe).not.toMatch(/^O GitHub recusou o token \(HTTP/)
  })

  it('🔴 404 → explica que é o REPOSITÓRIO não marcado, não erro de digitação', async () => {
    vi.stubGlobal('fetch', respostaFalsa(404))
    const r = await conferirToken('token-qualquer')
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/Only select repositories/)
    expect(r.detalhe).toMatch(/escala-porteiros/)
  })

  it('🔴 sem escrita → nomeia "Contents: Read and write"', async () => {
    vi.stubGlobal('fetch', respostaFalsa(200, { full_name: 'x/y', permissions: { push: false } }))
    const r = await conferirToken('token-qualquer')
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/Contents/)
    expect(r.detalhe).toMatch(/Read and write/)
  })

  it('rede fora → diz que não falou com o GitHub, e manda conferir a conexão', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('failed to fetch')))
    const r = await conferirToken('token-qualquer')
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/conexão/i)
  })

  it('e a outra ponta: token bom é ACEITO, com o repositório na mensagem', async () => {
    vi.stubGlobal('fetch', respostaFalsa(200, { full_name: 'flaviocom/escala-porteiros', permissions: { push: true } }))
    const r = await conferirToken('token-qualquer')
    expect(r.ok).toBe(true)
    expect(r.detalhe).toContain('flaviocom/escala-porteiros')
  })
})

describe('COMO_CRIAR_O_TOKEN — o guia e o verificador não podem divergir', () => {
  it('aponta para a página de token fine-grained do GitHub', () => {
    expect(COMO_CRIAR_O_TOKEN.url).toBe('https://github.com/settings/personal-access-tokens/new')
  })

  it('🔴 manda marcar EXATAMENTE o que o verificador exige', () => {
    const tudo = COMO_CRIAR_O_TOKEN.passos.map((p) => `${p.campo}: ${p.valor}`).join(' | ')
    // O que `conferirToken` cobra quando falta: o repositório na lista e Contents com escrita.
    expect(tudo).toMatch(/Only select repositories/)
    expect(tudo).toMatch(/escala-porteiros/)
    expect(tudo).toMatch(/Contents.*Read and write/)
  })
})

describe('prepararParaPublicar — TODO caminho que grava pessoas.json passa pela lista branca', () => {
  // Achado A1 da auditoria de 28/12/2026 (S-075): "reverter para versão antiga" gravava o
  // pessoas.json do histórico direto, sem `pessoasParaPublicar`. A trava agora mora em
  // `publicarDados`, por onde passam a publicação, a reversão e qualquer caminho futuro.
  const antigo = {
    versao: 1,
    pessoas: [{ id: 'ana', nome: 'Ana', ativo: true, restricoes: {}, telefone: '5511900000001', nomeCompleto: 'Ana Maria' }],
  }

  it('pessoas.json perde telefone e nome completo', () => {
    const saida = JSON.stringify(prepararParaPublicar('pessoas.json', antigo))
    expect(saida).not.toContain('5511900000001')
    expect(saida).not.toContain('Ana Maria')
    expect(saida).toContain('"versao":1')
  })

  it('chave extra no topo do pessoas.json também não passa (achado B4 da REVISA)', () => {
    const saida = prepararParaPublicar('pessoas.json', { ...antigo, telefones: ['5511900000001'] })
    expect(JSON.stringify(saida)).not.toContain('5511900000001')
  })

  it('outros arquivos passam intactos', () => {
    const blocos = { versao: 1, blocos: [{ id: 'b', telefone: 'x' }] }
    expect(prepararParaPublicar('blocos.json', blocos)).toBe(blocos)
  })

  it('pessoas.json sem lista não quebra', () => {
    expect(() => prepararParaPublicar('pessoas.json', null)).toThrow(/lista de pessoas/i)
  })

  it('baixarJSON de pessoas.json aplica a lista branca e remove campos aninhados', async () => {
    const telefoneSintetico = `55${'1'.repeat(2)}${'9'.repeat(8)}`
    let blobBaixado: Blob | null = null
    vi.stubGlobal('document', { createElement: () => ({ click: vi.fn() }) })
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn((blob: Blob) => {
        blobBaixado = blob
        return 'blob:sintetico'
      }),
      revokeObjectURL: vi.fn(),
    })
    baixarJSON('pessoas.json', {
      versao: 1,
      pessoas: [{ id: 'sintetico', nome: 'Pessoa de Teste', ativo: true, restricoes: { nota: telefoneSintetico } }],
      extra: telefoneSintetico,
    })
    const textoBaixado = await blobBaixado!.text()
    expect(textoBaixado).not.toContain(telefoneSintetico)
    expect(textoBaixado).toContain('Pessoa de Teste')
  })
})

describe('publicarDados — a porta de gravação aplica a lista branca', () => {
  it('o que vai no PUT para o GitHub não tem telefone, nas duas pastas', async () => {
    const corpos: string[] = []
    const telefoneSintetico = `55${'1'.repeat(2)}${'9'.repeat(8)}`
    const nomeCompletoSintetico = 'Nome Completo Sintético'
    const nomeCurtoSintetico = 'Nome Curto Sintético'
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') {
          corpos.push(Buffer.from(JSON.parse(String(init.body)).content, 'base64').toString('utf8'))
          return { ok: true, status: 201, json: async () => ({ commit: { sha: 'abc' } }), text: async () => JSON.stringify({ commit: { sha: 'abc' } }) } as unknown as Response
        }
        return { ok: false, status: 404, json: async () => ({}), text: async () => '' } as unknown as Response
      }),
    )
    const r = await publicarDados(
      't',
      'pessoas.json',
      { versao: 1, pessoas: [{ id: 'ana', nome: 'Ana', ativo: true, restricoes: { observacao: telefoneSintetico }, telefone: telefoneSintetico, nomeCompleto: nomeCompletoSintetico, comoChamar: nomeCurtoSintetico }] },
      'teste',
    )
    expect(r.ok).toBe(true)
    expect(corpos.length).toBe(2)
    for (const c of corpos) {
      expect(c).not.toContain(telefoneSintetico)
      expect(c).not.toContain(nomeCompletoSintetico)
      expect(c).not.toContain(nomeCurtoSintetico)
      expect(c).toContain('"id": "ana"')
    }
  })
})
