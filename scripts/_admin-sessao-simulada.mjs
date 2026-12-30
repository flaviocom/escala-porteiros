/**
 * SESSÃO SIMULADA DA ÁREA ADMINISTRATIVA — para os `vivo:*` que medem o painel, não o login.
 *
 * Desde o PR #18 o administrador entra por código enviado ao WhatsApp, e a página só abre o painel
 * quando `GET /api/auth/session` responde `{"authenticated":true}`. Os scripts de navegador rodam
 * contra o build LOCAL (`docs/`), que não tem API: sem este helper, o painel nunca abriria e cada
 * script reprovaria antes de medir a tela.
 *
 * O helper intercepta SÓ as rotas da API admin com `route()` do Playwright. O restante da página
 * (HTML, JS, CSS) continua vindo do servidor de teste. Nada aqui fala com a internet, com o servidor
 * de produção nem com o GitHub: os dados são FICTÍCIOS e os telefones são vazios.
 *
 * Uso:
 *   import { simularSessaoAdmin } from './_admin-sessao-simulada.mjs'
 *   await simularSessaoAdmin(pagina)                       // com sessão: abre o painel
 *   await simularSessaoAdmin(pagina, { autenticado: false }) // sem sessão: tela «Área administrativa»
 *
 * Chame ANTES do `goto` do endereço do administrador — a rota precisa estar pronta na primeira
 * requisição da página.
 */

/** Pessoas FICTÍCIAS com ids reais de `public/dados/pessoas.json`. `ativo: false` = sem telefone exigido. */
const IDS_PESSOAS = ['adilson', 'carlos_henrique', 'donizete', 'eduardo', 'elson']

/** Catálogo mínimo que cobre as variáveis usadas nos modelos padrão (`scripts/vps/mensagens.py`). */
const CATALOGO_MODELOS = {
  variaveis: {
    nome: 'como a pessoa gosta de ser chamada',
    escala: 'título da escala',
    dia: 'dia da semana do turno',
    data: 'data do turno (DD/MM/AAAA)',
    turno: 'nome do turno',
    turnos: 'lista de turnos da semana',
    mudancas: 'lista de mudanças nos próximos turnos',
    horario: 'horário do turno, quando cadastrado',
    funcao: 'função, quando cadastrada',
  },
  opcionais: ['horario', 'funcao'],
  aprovados: {},
}

/** Um BancoEscalas versão 2 fictício, no formato que `validarBancoEscalas` aceita. */
export function bancoEscalasFicticio() {
  const pessoas = IDS_PESSOAS.map((id, i) => ({
    id,
    nomePublico: `Irmão Exemplo ${i + 1}`,
    nomeCompleto: `Nome Fictício ${i + 1}`,
    comoChamar: `Exemplo ${i + 1}`,
    telefone: '',
    ativo: false,
    bloqueado: false,
  }))
  const lembrete = (id, nome, cobertura, extras) => ({
    id, nome, ativo: false, cobertura, dias: [], antecedencia: 1, hora: '18:00',
    modelo: {
      texto: cobertura === 'semana' ? 'Olá, {nome}!\n{turnos}' : cobertura === 'alteracao' ? 'Olá, {nome}! Houve uma alteração.\n{mudancas}' : 'Olá, {nome}! {dia}, {data}: {turno}',
      objetivo: '', tamanho: 'medio', padrao: null, versao: 1, historico: [],
    },
    ...extras,
  })
  return {
    versao: 2,
    revisao: 1,
    escalas: [{
      id: 'escala-ficticia',
      nome: 'Escala fictícia',
      tipo: 'Equipe',
      origem: 'publicada',
      teste: false,
      turnos: ['Turno 1'],
      funcoes: ['Responsabilidade 1'],
      lembretes: [
        lembrete('semanal', 'Resumo semanal', 'semana', { ativo: true, dias: [1], antecedencia: 0, hora: '08:00' }),
        lembrete('vespera', 'Lembrete de véspera', 'turno', { ativo: true, dias: [], antecedencia: 1 }),
        lembrete('alteracao', 'Aviso de alteração', 'alteracao', { ativo: false, dias: [1], antecedencia: 0, hora: '09:00' }),
      ],
      horarios: { 'Turno 1': '19:00' },
      pessoas,
      alocacoes: [],
    }],
  }
}

/**
 * Responde as rotas da API admin. `contextoOuPagina` pode ser um `BrowserContext` ou uma `Page`
 * (ambos têm `route()`).
 */
export async function simularSessaoAdmin(contextoOuPagina, { autenticado = true } = {}) {
  const json = (corpo, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(corpo) })

  await contextoOuPagina.route('**/api/auth/session', (rota) => rota.fulfill(json({ authenticated: autenticado })))
  await contextoOuPagina.route('**/api/auth/logout', (rota) => rota.fulfill(json({ ok: true })))
  await contextoOuPagina.route('**/api/admin/escalas/pendencias-contato', (rota) => rota.fulfill(json({ pendenciasContato: [] })))
  await contextoOuPagina.route('**/api/admin/escalas', (rota) => {
    if (rota.request().method() === 'GET') return rota.fulfill(json(bancoEscalasFicticio()))
    // Gravação: devolve o que foi enviado, com a revisão avançada — o painel espera o banco de volta.
    const enviado = rota.request().postDataJSON?.() ?? {}
    return rota.fulfill(json({ ...enviado, revisao: (enviado.revisao ?? 1) + 1 }))
  })
  await contextoOuPagina.route('**/api/admin/catalogo-modelos', (rota) => rota.fulfill(json(CATALOGO_MODELOS)))
  // SOL-20261230-11: a prévia do lembrete (EditorDeLembretes) chama esta rota ao abrir a aba; sem ela o
  // servidor de teste responde 404 e o caminho reprova por "erro do console". Resposta fictícia, no formato
  // `Previa` de src/admin/EditorDeLembretes.tsx. A rota de GERAR mensagens NÃO é simulada aqui: ela existe
  // para mandar avisos de verdade, e nada disso pode sair do teste.
  await contextoOuPagina.route('**/api/admin/modelo/previa', (rota) => rota.fulfill(json({
    erros: [],
    exemplos: [{ pessoaId: 'adilson', mensagem: 'Olá, Exemplo 1! (prévia fictícia, nada é enviado)' }],
    total: 1,
    periodo: null,
  })))
  await contextoOuPagina.route('**/api/admin/publish/status', (rota) => rota.fulfill(json({ ok: true, podePublicar: false })))
}

/**
 * Entra no painel: simula a sessão (se ainda não simulou) e espera o botão «Sair».
 * Se a página já está no admin SEM sessão (ex.: depois de medir a tela de entrada), recarrega
 * para a nova rota valer. Chame DEPOIS do `goto` quando vier da tela de entrada; ANTES quando for
 * a primeira visita (nesse caso use `simularSessaoAdmin` + `goto` + `esperarPainel`).
 */
export async function esperarPainel(pagina, { timeout = 20_000 } = {}) {
  await pagina.getByRole('button', { name: /^Sair$/ }).first().waitFor({ timeout })
  await pagina.waitForTimeout(600)
}

/** Da tela de entrada (sem sessão) para o painel: registra a sessão simulada, recarrega e espera. */
export async function entrarNoPainel(pagina) {
  await simularSessaoAdmin(pagina, { autenticado: true })
  await pagina.reload({ waitUntil: 'networkidle' })
  await esperarPainel(pagina)
}
