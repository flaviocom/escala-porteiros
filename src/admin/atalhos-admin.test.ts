import { describe, expect, it } from 'vitest'
import { ATALHOS_ADMIN } from './atalhos-admin'

describe('atalhos de orientação da área administrativa', () => {
  it('explica como abrir o cadastro privado e aponta para o estado e histórico oficiais', () => {
    expect(ATALHOS_ADMIN.cadastroPrivado.orientacao).toMatch(/Abrir-Escalas\.cmd/)
    // SOL-20261229-72: não exige mais manter janela aberta nem permitir rede local.
    expect(ATALHOS_ADMIN.cadastroPrivado.orientacao).toMatch(/sem janela para manter aberta/i)
    expect(ATALHOS_ADMIN.cadastroPrivado.orientacao).not.toMatch(/Mantenha a janela|rede local/i)
    expect(ATALHOS_ADMIN.cadastroPrivado.operacao).toBe('https://github.com/flaviocom/escalas-apoio/blob/main/escala-porteiros/AVISOS_WHATSAPP_OPERACAO.md')
    expect(ATALHOS_ADMIN.estado.href).toBe('https://github.com/flaviocom/escala-porteiros/blob/main/ESTADO.md')
    expect(ATALHOS_ADMIN.pendencias.href).toBe('https://github.com/flaviocom/escala-porteiros/blob/main/BACKLOG.md')
    expect(ATALHOS_ADMIN.historico.href).toBe('https://github.com/flaviocom/escala-porteiros/blob/main/docs/historico/SOLICITACOES/INDICE.md')
  })
})
