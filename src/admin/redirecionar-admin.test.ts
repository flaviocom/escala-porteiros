import { describe, expect, it } from 'vitest'
import { destinoDoAdminAntigo, estaNoEnderecoAdmin } from './redirecionar-admin'

const NOVO = 'https://admin.exemplo.com.br/'
const antigo = (hash: string, pathname = '/escala-porteiros/') => ({ hostname: 'usuario.github.io', pathname, hash })

describe('link antigo do administrador (SOL-20261229-147)', () => {
  it('leva o administrador do github.io ao endereço novo, com ou sem parâmetros', () => {
    expect(destinoDoAdminAntigo(antigo('#/admin'), NOVO)).toBe(NOVO)
    expect(destinoDoAdminAntigo(antigo('#admin'), NOVO)).toBe(NOVO)
    expect(destinoDoAdminAntigo(antigo('#/admin?conectar=velho'), NOVO)).toBe(NOVO)
    expect(destinoDoAdminAntigo(antigo('#/admin', '/escala-porteiros/index.html'), NOVO)).toBe(NOVO)
    expect(destinoDoAdminAntigo(antigo('#/admin', '/escala-porteiros'), NOVO)).toBe(NOVO)
  })

  it('não mexe na escala pública que as pessoas abrem', () => {
    expect(destinoDoAdminAntigo(antigo(''), NOVO)).toBeNull()
    expect(destinoDoAdminAntigo(antigo('#/'), NOVO)).toBeNull()
    expect(destinoDoAdminAntigo(antigo('#/administrativo'), NOVO)).toBeNull()
  })

  it('não redireciona no endereço novo (evita laço), na trilha genérica, sem endereço configurado ou com entrada vazia', () => {
    expect(destinoDoAdminAntigo({ hostname: 'admin.exemplo.com.br', pathname: '/escala-porteiros/', hash: '#/admin' }, NOVO)).toBeNull()
    expect(destinoDoAdminAntigo({ hostname: '127.0.0.1', pathname: '/escala-porteiros/', hash: '#/admin' }, NOVO)).toBeNull()
    expect(destinoDoAdminAntigo(antigo('#/admin', '/escala-porteiros/generico/'), NOVO)).toBeNull()
    expect(destinoDoAdminAntigo(antigo('#/admin'), '')).toBeNull()
    expect(destinoDoAdminAntigo(null, NOVO)).toBeNull()
  })

  it('reconhece quando a página já está no endereço novo', () => {
    expect(estaNoEnderecoAdmin('https://admin.exemplo.com.br', NOVO)).toBe(true)
    expect(estaNoEnderecoAdmin('https://usuario.github.io', NOVO)).toBe(false)
    expect(estaNoEnderecoAdmin('https://admin.exemplo.com.br', '')).toBe(false)
    expect(estaNoEnderecoAdmin('https://admin.exemplo.com.br', 'não é endereço')).toBe(false)
  })
})
