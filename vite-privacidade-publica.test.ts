import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { exigirArvoresPublicasSemDadosPrivados, encontrarDadosPrivadosPublicaveis } from './vite-privacidade-publica'

const temporarios: string[] = []

function arvore(): string {
  const raiz = mkdtempSync(join(tmpdir(), 'escala-publica-'))
  temporarios.push(raiz)
  return raiz
}

function gravar(raiz: string, relativo: string, conteudo: string): string {
  const caminho = join(raiz, relativo)
  mkdirSync(dirname(caminho), { recursive: true })
  writeFileSync(caminho, conteudo, 'utf8')
  return caminho
}

afterEach(() => {
  for (const raiz of temporarios.splice(0)) rmSync(raiz, { recursive: true, force: true })
})

describe('trava de privacidade das árvores públicas', () => {
  it('permite JSON público com datas e campos da escala', () => {
    const publicos = arvore()
    gravar(publicos, 'dados/blocos.json', JSON.stringify({ data: '2026-12-30', tipo: 'NOITE' }))
    expect(encontrarDadosPrivadosPublicaveis([publicos])).toEqual([])
    expect(() => exigirArvoresPublicasSemDadosPrivados([publicos])).not.toThrow()
  })

  it('recusa a base de escalas privadas mesmo vazia ou numa cópia de segurança', () => {
    const publicos = arvore()
    const nomes = ['escalas.json', 'escalas.json.bak', 'escalas.json.tmp', '.escalas-aleatorio.tmp']
    for (const nome of nomes) {
      const privado = gravar(publicos, nome, JSON.stringify({ versao: 1, revisao: 0, escalas: [] }))
      expect(encontrarDadosPrivadosPublicaveis([publicos])).toContain(privado)
    }
  })

  it('recusa exportação privada mesmo quando o nome do arquivo varia', () => {
    const publicos = arvore()
    const privado = gravar(publicos, 'dados/contacts-export.json', JSON.stringify({ versao: 1, contatos: [] }))
    expect(encontrarDadosPrivadosPublicaveis([publicos])).toContain(privado)
    expect(() => exigirArvoresPublicasSemDadosPrivados([publicos])).toThrow(/Build recusado/)
  })

  it('recusa chaves privadas e telefone escondido em outro campo', () => {
    const publicos = arvore()
    const telefone = `55${'1'.repeat(2)}${'9'.repeat(8)}`
    const privado = gravar(publicos, 'dados/pessoas.json', JSON.stringify({
      pessoas: [{ id: 'teste', telefone }, { id: 'outro', observacao: `ligar ${telefone}` },
        { id: 'terceiro', nome_completo: 'Nome de exemplo' },
        { id: 'quarto', telefoneNumerico: Number(telefone) }],
    }))
    expect(encontrarDadosPrivadosPublicaveis([publicos])).toContain(privado)
  })

  it('recusa os mesmos aliases privados normalizados usados pelo publicador', () => {
    const publicos = arvore()
    const aliases = ['fullName', 'full_name', 'preferredName', 'callingName', 'phoneNumber', 'PHONE_NUMBER', 'mobileNumber', 'whatsappNumber', 'fone', 'celular', 'whatsapp']
    const restricoes = Object.fromEntries(aliases.map((chave) => [chave, `VALOR-SINTETICO-${chave}`]))
    restricoes.observacao = 'CONTROLE-PUBLICAVEL'
    const privado = gravar(publicos, 'dados/pessoas.json', JSON.stringify({ pessoas: [{ id: 'sintetico', nome: 'Pessoa Sintética', restricoes }] }))

    expect(encontrarDadosPrivadosPublicaveis([publicos])).toContain(privado)
    expect(() => exigirArvoresPublicasSemDadosPrivados([publicos])).toThrow(/Build recusado/)
  })

  it('varre public, public-generico e docs quando todas as árvores são fornecidas', () => {
    const raiz = arvore()
    const privado = gravar(raiz, 'docs/generico/bloqueios-backup.json', JSON.stringify({ versao: 1 }))
    expect(encontrarDadosPrivadosPublicaveis([
      join(raiz, 'public'), join(raiz, 'public-generico'), join(raiz, 'docs'),
    ])).toContain(privado)
  })
})
