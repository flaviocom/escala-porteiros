import { describe, expect, it, vi } from 'vitest'
import { assinarSessaoLocal, definirSessaoLocal, lerSessaoLocal } from './sessao-local'

describe('ponte da sessão privada até o publicador local', () => {
  it('mantém a chave só em memória e notifica montagem do editor de publicação', () => {
    const ouvinte = vi.fn()
    const cancelar = assinarSessaoLocal(ouvinte)
    definirSessaoLocal('sessao-temporaria')
    expect(lerSessaoLocal()).toBe('sessao-temporaria')
    expect(ouvinte).toHaveBeenCalledOnce()
    cancelar()
    definirSessaoLocal(null)
    expect(lerSessaoLocal()).toBeNull()
    expect(ouvinte).toHaveBeenCalledOnce()
  })
})
