import { describe, expect, it } from 'vitest'
import {
  descreverAgenda, errosDoTexto, inserirVariavel, lembretesIniciais, novoLembrete, proximoDisparo, situacaoDoModelo,
  textoAnterior, versionarModelos, type CatalogoModelos,
} from './lembretes'
import { capturarCodigoDeAcesso, consumirCodigoDeAcesso } from './acesso-um-clique'

const catalogo: CatalogoModelos = {
  variaveis: { nome: '', escala: '', dia: '', data: '', turno: '', horario: '', periodo: '', turnos: '', funcao: '', link: '' },
  opcionais: ['horario', 'funcao'],
  aprovados: {
    'neutro-semanal-v1': { nome: 'Resumo semanal (neutro)', texto: 'Olá, {nome}!\n{turnos}' },
    'neutro-vespera-v1': { nome: 'Lembrete (neutro)', texto: 'Olá, {nome}! {data}' },
  },
}

describe('editor de lembretes', () => {
  it('aponta variável desconhecida, chave solta e variável obrigatória — como o servidor', () => {
    expect(errosDoTexto('Oi {nme} {turnos}', 'semana', catalogo.variaveis)).toEqual(['variável desconhecida: {nme}'])
    expect(errosDoTexto('Oi {nome', 'turno', catalogo.variaveis)).toContain('há chave { ou } sem par')
    expect(errosDoTexto('Oi {nome}', 'semana', catalogo.variaveis)).toEqual(['o resumo semanal precisa de {turnos}'])
    expect(errosDoTexto('Oi {nome} {data}', 'turno', catalogo.variaveis)).toEqual([])
  })

  it('insere a variável no cursor', () => {
    expect(inserirVariavel('Olá !', 4, 4, 'nome')).toEqual({ texto: 'Olá {nome}!', cursor: 10 })
  })

  it('ao salvar, texto alterado ganha versão nova e guarda o anterior; sem mudança nada muda', () => {
    const salvos = lembretesIniciais(catalogo)
    const atuais = salvos.map((l) => (l.id === 'semanal' ? { ...l, modelo: { ...l.modelo, texto: 'Novo {turnos}' } } : l))
    const r = versionarModelos(salvos, atuais, '2026-12-29T13:00:00.000Z')
    expect(r[0].modelo.versao).toBe(2)
    expect(r[0].modelo.historico).toEqual([{ texto: 'Olá, {nome}!\n{turnos}', versao: 1 }])
    expect(textoAnterior(r[0])).toBe('Olá, {nome}!\n{turnos}')
    expect(r[1]).toEqual(salvos[1])
    expect(situacaoDoModelo(salvos[0], catalogo)).toContain('Modelo aprovado')
    expect(situacaoDoModelo(r[0], catalogo)).toBe('Modelo personalizado · versão 2')
  })

  it('lembrete novo nasce desligado e com identificador livre', () => {
    const iniciais = lembretesIniciais(catalogo)
    const novo = novoLembrete(catalogo, iniciais)
    expect(novo.ativo).toBe(false)
    expect(iniciais.map((l) => l.id)).not.toContain(novo.id)
  })

  it('cria aviso de alteração desligado e exige a lista de mudanças', () => {
    const alteracao = lembretesIniciais(catalogo)[2]
    expect(alteracao).toMatchObject({ id: 'alteracao', cobertura: 'alteracao', ativo: false })
    expect(errosDoTexto(alteracao.modelo.texto, 'alteracao', { ...catalogo.variaveis, mudancas: 'lista das mudanças' })).toEqual([])
    expect(errosDoTexto('A paz, {nome}', 'alteracao', { ...catalogo.variaveis, mudancas: 'lista das mudanças' })).toContain('o aviso de alteração precisa de {mudancas}')
    const outro = novoLembrete(catalogo, [alteracao], 'alteracao')
    expect(outro.id).not.toBe(alteracao.id)
    expect(outro.modelo.texto).toContain('{mudancas}')
  })

  it('descreve a agenda e acha o próximo disparo', () => {
    const [semanal, vespera] = lembretesIniciais(catalogo)
    expect(descreverAgenda(semanal)).toBe('Toda segunda às 08:00, com os turnos até domingo')
    expect(descreverAgenda(vespera)).toBe('Na véspera do turno, às 18:00')
    expect(proximoDisparo(semanal, '2026-12-29')).toBe('2027-01-04') // terça → próxima segunda
    expect(proximoDisparo(vespera, '2026-12-29')).toBe('2026-12-29')
  })
})

describe('acesso em um clique', () => {
  it('tira o código do endereço antes de tudo e o entrega uma única vez', () => {
    const trocas: string[] = []
    const codigo = 'A'.repeat(43)
    expect(capturarCodigoDeAcesso({ hash: `#/admin?conectar=${codigo}`, pathname: '/escala-porteiros/', search: '' },
      { replaceState: (_d: unknown, _t: string, url?: string | URL | null) => { trocas.push(String(url)) } })).toBe(codigo)
    expect(trocas).toEqual(['/escala-porteiros/#/admin'])
    expect(consumirCodigoDeAcesso()).toBe(codigo)
    expect(consumirCodigoDeAcesso()).toBeNull()
    expect(capturarCodigoDeAcesso({ hash: '#/admin', pathname: '/', search: '' }, { replaceState: () => { throw new Error('não deveria') } })).toBeNull()
    expect(capturarCodigoDeAcesso({ hash: '#/admin?conectar=<script>', pathname: '/', search: '' }, { replaceState: () => undefined })).toBeNull()
  })
})
