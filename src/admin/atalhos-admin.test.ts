import { describe, expect, it } from 'vitest'
import { ATALHOS_ADMIN } from './atalhos-admin'

describe('atalhos de orientação da área administrativa', () => {
  it('explica como abrir o cadastro privado e aponta para o estado e histórico oficiais', () => {
    expect(ATALHOS_ADMIN.cadastroPrivado.orientacao).toMatch(/Abrir-Escalas\.cmd/)
    expect(ATALHOS_ADMIN.cadastroPrivado.orientacao).toMatch(/janela.*aberta/i)
    expect(ATALHOS_ADMIN.cadastroPrivado.operacao).toBe('https://github.com/flaviocom/escalas-apoio/blob/main/escala-porteiros/AVISOS_WHATSAPP_OPERACAO.md')
    expect(ATALHOS_ADMIN.estado.href).toBe('https://github.com/flaviocom/escala-porteiros/blob/main/ESTADO.md')
    expect(ATALHOS_ADMIN.pendencias.href).toBe('https://github.com/flaviocom/escala-porteiros/blob/main/BACKLOG.md')
    expect(ATALHOS_ADMIN.historico.href).toBe('https://github.com/flaviocom/escala-porteiros/blob/main/docs/historico/SOLICITACOES/INDICE.md')
  })
})
