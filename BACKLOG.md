# BACKLOG — escala-porteiros

> **O que falta fazer, em ordem.** Lugar único: item que não está aqui não existe como pendência.
> Documento **vivo** — item concluído sai daqui e vira registro no histórico.
>
> **Última atualização:** 30/12/2026
>
> **Cadeia de navegação, nesta ordem:**
> [`ESTADO.md`](ESTADO.md) → [`handoff mais recente`](docs/handoff/HANDOFF_2026-08-20.md) → **`BACKLOG.md` (você está aqui)**
>
> **Roteador do projeto:** [`AGENTS.md`](AGENTS.md) ·
> **Solicitações:** [`docs/solicitacoes/INDICE_DE_SOLICITACOES.md`](docs/solicitacoes/INDICE_DE_SOLICITACOES.md) ·
> **Histórico:** [`docs/historico/INDICE.md`](docs/historico/INDICE.md)

**Legenda:** 🔴 bloqueia o próximo marco · 🟠 defeito em produção · 🔵 método/infra · ⚪ produto
**Dono da decisão:** 👤 só o Flavio · 🤖 autônomo (o assistente executa sem perguntar)

---

## Acesso e cadastro · S-084 · SOL-20261229-147

A [área administrativa](https://porteiros.charmway.com.br/) tem [guia próprio](docs/GUIA_DO_ADMINISTRADOR.md).
O atalho antigo, mencionado no histórico da S-083, deixou de ser necessário. A revisão da lista
de pessoas está reservada ao responsável. Esta entrega não muda a escala nem o cadastro vigente.

## P0 — Decisões do dono 👤

### P0.A 🆕 30/12/2026 — gerar a nova escala e corrigir o Elson de abril a dezembro/2027 · SOL-20261230-50

O motor novo e a regra do Elson estão no ar ([Motor otimizado](docs/MOTOR_OTIMO.md)). Falta, nesta
ordem: (1) gerar 01/01–31/03/2027 pelo site sem publicar; (2) reavaliação por crítico independente;
(3) aprovação do Flavio e publicação. 🔴 A escala publicada de abril a dezembro/2027 ainda tem 22
escalas do Elson fora de domingo à noite e acima do teto de 2 por mês: gerar também esse trecho (ou os
12 meses) resolve. 👤 Decisão do Flavio, porque publicar avisa os irmãos afetados.

### P0.0 🆕 ABERTO 04/09/2026 — campanhas de WhatsApp aqui seguem o modelo de CARTEIRA DE ENVIO

**Nada a construir agora.** Esta entrada existe para que, no dia em que este projeto for fazer
publicidade por WhatsApp, **ninguém redecida nem repesquise** o que foi fechado em 04/09/2026.

**Doc-mestre** (vive no CHARMway, dono da VPS):
`D:\Antigravity\Meus-Projetos\charmway-erp\docs\CARTEIRAS_DE_ENVIO.md`
**Cofre:** `capacidades-reutilizaveis/Carteira-de-Envio-Numeros-Dedicados.md` ·
`erros/Numero-Sem-Dono-Aparece-em-Todo-Painel.md`
**Endereçável pela fala:** `node <padroes>/scripts/o-mesmo.mjs "a mesma carteira de envio do CHARMway"`.

O que já está decidido e **vale para este projeto sem nova conversa**:

- **Números próprios**, dedicados a este projeto. **Um chip = uma carteira**; chip sem dono declarado
  **não aparece em painel nenhum e não dispara**.
- 🔑 **Onde o número aparece não define de quem ele é**, e **quem conecta também não**. Conectar depende
  de posse física do aparelho e é aberto a qualquer usuário ativo; **destinar a carteira é ato
  reservado ao administrador dos projetos** — quem trabalha num projeto **não** manda chip para outro.
  A pergunta que decide é *"a serviço de que produto ele fala com quem?"*.
- **Chip recém-conectado nasce em `aguardando destinação`:** não dispara, mas **aparece na fila de quem
  destina** (com quem conectou, quando e qual número). *Invisível para operar ≠ invisível para
  administrar* — pedido que some em silêncio é defeito, não proteção.
- **Chama o MOTOR na VPS**, nunca o charmway.net. Reaproveita ritmo, rodízio, anti-banimento,
  conferência pós-envio e leitura de mídia; constrói aqui só a tela, os contatos e o texto.
- **Envio particular nunca passa por dormência, blacklist ou alto desconto** — em nenhum projeto.
- **Cadência por PESSOA**, somando todas as carteiras.
- **Atendimento mora no projeto dono do número.**
- **Motor de texto próprio** — porteiros e síndicos não são o público de cosméticos nem o de mercado
  financeiro. ⚠️ Criar motor de IA é **pare-e-pergunte**.

### P0.1 ✅ FECHADO 08/08/2026 — aprovado pelo fato
O desenho ([`a spec`](docs/superpowers/specs/2026-08-04-area-administrativa-escala-design.md))
pedia aprovação antes de construir. A construção foi dirigida por ele solicitação a solicitação
(S-001 → S-053), a escala foi gerada por ele (S-027), publicada pela tela (S-030, commits de
06/08 22:07 com autor dele via API) e **divulgada aos irmãos** (S-054). Produto em produção e em
uso é a forma mais forte de aprovação — o item ficou aberto no papel por registro, não por dúvida.

### P0.2 — era "colar as duas credenciais"; **metade está paga, e a metade aberta é opcional**
**O assistente nunca digita, lê ou transcreve o valor** — regra intacta.
- `GITHUB_PAT_ESCALA_PORTEIROS` ✅ **paga, provado em 06/08/2026**: publicar pela tela só existe
  com o token no navegador, e os commits de dados de 06/08 22:07 têm autor dele via API.
- `ANTHROPIC_API_KEY_ESCALA` ⏳ **aberta e opcional**: sem ela o algoritmo gera, valida e publica
  normalmente — o que não liga é a proposta paralela do **motor**, com explicação e placar.
  Cola quando (e se) quiser o motor. Nada trava sem ela.

### P0.3 · Envio geral ligado em 29/12/2026 · SOL-20261228-15 e SOL-20261229-124

O dono autorizou os envios às 17h31 (DEC-20261229-54). Às 17h33 o envio geral foi ligado.
O resumo semanal continua na segunda às 8h e o lembrete de véspera às 18h, no horário de São Paulo.
[Operação e reversão](docs/AVISOS_WHATSAPP.md) · [verificações da S-082](docs/historico/SOLICITACOES/2026-12-29.md).
Os dados de contato e a memória individual ficam exclusivamente no servidor privado.
O aviso de alteração está ligado. Às 19h34 a lista estável resultou em zero avisos novos.
A [S-083](docs/historico/SOLICITACOES/2026-12-29.md) cobre o retorno ao cadastro na mesma aba e o ícone local.

### P0.4 ✅ FECHADO 29/12/2026 — destino do teste privado confirmado (final 2614)

O Flavio confirmou o final 2614 às 09:11; os testes manuais chegaram às 09:12 e 09:16. A R5 transformou
isso em modo de teste travado nesse número (`disparo.py --teste`). Regras: teste só para o Flavio tem
aprovação implícita; terceiros exigem aprovação; antes definir horário, formato e número de saída.
Registro: [`diário de 29/12`](docs/historico/SOLICITACOES/2026-12-29.md).

---

## P1 — Defeitos conhecidos 🟠

### P1.1 ✅ FECHADO 08/08/2026 — pela divulgação do site novo
O código de `escala-irmaos-2026-mar` marca `2026-06-07` como Santa Ceia; a correta é **16/08/2026**
(domingo), e o site antigo exibiria 6 porteiros num dia em que ninguém deve ser escalado. A correção
decidida era o site novo entrar no ar e ser divulgado antes de 16/08. **Aconteceu**: *"o site já
foi divulgado, os irmãos já têm conhecimento, cada um através da sua escala, pelo site"* (o dono,
08/08/2026 — S-054). O site novo mostra 16/08 como SANTA CEIA com **zero** escalados, conferido ao
vivo pelas duas réguas (S-042).
⚠️ **Risco residual, declarado:** o site antigo continua no ar servindo a data errada **para quem
guardou o link antigo** — e fica assim por decisão dele (S-024: *"não faça alteração"*).

### P1.3 ✅ FECHADO 08/08/2026 — mesma razão
O site antigo não mostra o passado (medido 04/08). A condição de fechamento escrita aqui era
literal: *"some quando o link novo for divulgado"*. Foi divulgado (S-054); o site novo mostra o
passado como dado congelado.

### P1.2 ✅ FECHADO 08/08/2026 — mesma razão
Distanciamento não é regra no gerador do site antigo (Williams com 7 intervalos de 1 dia, 18 pares
≤3 dias). Resolvido por desenho no projeto novo (Q1) — e, com a divulgação, a escala que os irmãos
consultam **é** a do projeto novo.

### ✅ Itens FECHADOS (P1.4 a P1.7) — rotacionados para o histórico
Fechados entre 06 e 07/08/2026, com prova. Detalhe completo, imutável:
[`docs/historico/2026-08_BACKLOG_itens-fechados.md`](docs/historico/2026-08_BACKLOG_itens-fechados.md).


---

## P2 — Método e infraestrutura 🔵

| # | Item | Estado |
|---|---|---|
| P2.0 | 🔴 **`vivo:gerar` vermelho ANTES da mudança de 03/11/2026.** Trava em `scripts/validar-gerar-amigavel.mjs:216` esperando o botão "gerar outra combinação" (30 s). Medido no código SEM o campo de distância mínima (`git stash` + build): reprova igual — logo é dívida anterior, não regressão do `pisoMinimo`. Os outros 14 `vivo:*` locais passaram | ✅ **FECHADO 03/11/2026** — a causa era a RÉGUA: o teste gerava setembro de 2026 cravado, e quando o mês virou passado a trava de data retroativa (correta) recusou a geração; sem escala, não havia botão. As 16 datas cravadas viraram relativas a hoje em São Paulo; 36/36 checagens |
| P2.1 | `AGENTS.md` + `ESTADO.md` + `BACKLOG.md` na raiz | ✅ 04/08 |
| P2.2 | `docs/pre-voo.json` e `docs/regimes-documentos.json` | ✅ 04/08 |
| P2.3 | Pré-voo verde | ✅ 04/08 — exit 0 |
| P2.4 | Criar `flaviocom/escala-porteiros` + repositório local | ✅ 04/08 — conferido no remoto |
| P2.5 | `.gitignore` excluindo `.claude/` e `.agents/` (ERRO 26) | ✅ 04/08 |
| P2.6 | `AI_MASTER_LOG.md` + `DIARIO_DE_BORDO.md` | ✅ 04/08 |
| P2.7 | `docs/INVENTARIO_DE_FONTES.md` **gerado por script** | ✅ 04/08 — 2 hosts medidos, 3 declarados |
| P2.8 | GATE: typecheck + suíte completa + build | ✅ 04/08 — `npm run gate`, exit 0 |
| P2.9 | Portão de denominação provando as duas pontas | ✅ 04/08 — 9 acusações + 13 absolvições, 0 vazamentos |
| P2.10 | Auditoria adversarial **INDEPENDENTE** | ✅ 04/08 — **6 auditores em frentes disjuntas, 20 achados**. Ver [handoff](docs/handoff/HANDOFF_2026-08-04-i.md) |
| P2.11 | 🔴 **Disco `D:` a 0,8 s por arquivo** — build roda numa cópia em `C:` | 👤 contornado; a causa é do Flavio |
| P2.12 | Pré-voo vermelho em `D:` por ausência **proposital** de `node_modules` | ✅ 04/08 — o método ganhou `deps: {bloqueia, motivo}`, que **falha fechada** (sem motivo escrito, não isenta) e não desliga a checagem de instalação parcial. Autoteste de 8 casos; contra a versão anterior, reprova 4 |
| P2.13 | Portão `contagem` — documento vivo não declara número de regras que o catálogo desmente | ✅ 04/08 — achou 8 divergências de uma vez |
| P2.14 | Portão `cadeia` — a cadeia de navegação aponta para o handoff que **é** o mais recente | ✅ 04/08 — `AGENTS.md` apontava para a parte 4 de 7 |
| P2.15 | Servidor de teste único, que **recusa** porta ocupada | ✅ 04/08 — 3 scripts vazavam o vite no Windows e validavam servidor fantasma |
| P2.16 | **`subirServidor` devolvia sem esperar a porta abrir**, e a espera vivia COPIADA em parte dos consumidores: em máquina mais lenta que a de origem, `vivo:abas` e `vivo:caminho` levavam `ERR_CONNECTION_REFUSED` com o produto certo | ✅ 08/08 — a espera desceu para a fonte única (`scripts/lib/servidor-de-teste.mjs:135`): teto de 30 s, servidor morto é acusado pelo código de saída, estouro derruba. A rede de segurança da saída passou a valer **fora do Windows** (um órfão de vite VIVO neste contêiner foi a prova de que ela faltava) e o 4º consumidor fora da fonte única (`scripts/validar-seletor-de-meses.mjs:27` — nascera com o `spawn('npx'…, shell: true)` que o cabeçalho da própria fonte única denuncia) foi migrado. Prova: os dois scripts verdes no mesmo contêiner em que reprovavam |
| P2.17 | **Janela de estabilização curta para downloads múltiplos** no `vivo:seletor`: a checagem "gera SÓ os meses marcados" concluía `0 arquivo(s)` antes de o primeiro download chegar — reprovava o produto certo em máquina lenta | ✅ 08/08 — espera o número prometido pelo rótulo do botão (até 20 s) e mantém a sobra proposital que flagra um TERCEIRO arquivo indevido (`scripts/validar-seletor-de-meses.mjs:87`). Prova: 11 de 11 checagens no contêiner em que dava 10 de 11 |
| P2.18 | **`vivo:admin`, `vivo:celular` e `vivo:acessibilidade` estavam no grupo LOCAL do gate abrindo a URL PUBLICADA** — dentro do gate isso aprova a árvore que JÁ ESTÁ no ar, não a que se quer aprovar ("verde de outra árvore"), e onde a rede é fechada nem roda | ✅ 08/08 — os três servem o **build local** por padrão (`scripts/validar-admin.mjs:25`, `scripts/validar-celular.mjs:24`, `scripts/medir-acessibilidade.mjs:45`); a URL por argumento segue valendo para medir o site no ar depois do push. Prova: os três verdes num ambiente **sem** acesso ao site publicado |
| P2.19 | **A régua de foco reprovava o anel `outline: auto`** — o desenhado pelo PRÓPRIO navegador: um build do Chromium computa a largura dele como `0px`, e a exigência de largura > 0 acusou **19 elementos certos** | ✅ 08/08 — `outline-style: auto` conta como anel (`scripts/medir-acessibilidade.mjs:213`), com **prova por pixel** antes da correção: a captura do botão focado mostra o anel pintado. Depois: foco visível em 47 de 47 |

---

## P4 — FASE 2: requisitos e sugestões → documento próprio

Cresceu até virar assunto: **[`docs/FASE2.md`](docs/FASE2.md)** — malha parametrizável, vocabulário
neutro, logotipo, lembrete de véspera (3 rotas), pares proibidos, e as sugestões do assistente.
Nada de lá começa sem decisão do dono.

### P4.0 🆕 SEQUENCIAMENTO APROVADO 29/12/2026 — terminar esta escala antes do `escala-geral`

Às 09:08 SP, o Flavio decidiu concluir primeiro o Padrão Ouro de `escala-porteiros`. Somente depois,
na etapa seguinte, serão levadas ao `flaviocom/escala-geral` as melhorias genéricas de cadastro
privado, várias escalas, resumo semanal individual e geração automática para qualquer tipo de escala.
Não levar dados dos porteiros ao projeto geral nem portar do geral para a produção. O repositório
`escala-geral` fica sem alterações nesta rodada. **A etapa seguinte continua aberta** e só começa
depois de fechar e provar o Padrão Ouro desta escala. Ver [S-079](docs/solicitacoes/INDICE_DE_SOLICITACOES.md)
e [diário de 29/12](docs/historico/SOLICITACOES/2026-12-29.md).

### P4.1 ✅ FECHADO 30/12/2026 — malha editável na tela, exceções por data e rodízio por dia (S-085)

SOL-20261230-35 / DEC-20261230-17: a parte "malha parametrizável" da fase 2 que dependia de tela
(dias, turnos, recorrência, quantidade e exceções) foi entregue. Continuam em aberto o horário real de
início e fim no lugar de MANHÃ/TARDE/NOITE e o vocabulário dos turnos ([`docs/FASE2.md`](docs/FASE2.md)).
🟡 Declarado: aos domingos, 4 semanas seguidas são estruturais nesta malha. Reduzir isso depende de
decisão do dono sobre a quantidade aos domingos, o elenco ou o piso
([`docs/RODIZIO_E_EXCECOES.md`](docs/RODIZIO_E_EXCECOES.md)).

## P4 — Achados da auditoria independente, ainda abertos 🟠

### P4.20 🆕 ABERTO 03/11/2026 — validar por TURNO, não por bloco (A3) · 🟡 A4, A6, B2–B4 declarados

O bloco vigente tem 13 meses: mudar uma restrição sem regerar faria a aba Validação reprovar meses
já cumpridos dele. Não bloqueia hoje (veredito de 03/11 aprova). Detalhe, achados e o que foi
consertado: [`docs/historico/2026-11-03_AUDITORIA_PASSADO_E_ENSAIO.md`](docs/historico/2026-11-03_AUDITORIA_PASSADO_E_ENSAIO.md).

> 🔴 **Quatro itens deste bloco estavam marcados como ABERTOS com o defeito já corrigido no
> código** (medido em 06/08/2026). É a mesma classe do P7.7, ao contrário: lá o registro dizia
> "fechado" sobre o que não tinha sido feito; aqui dizia "aberto" sobre o que estava pronto. O P4.6
> chegava a afirmar que `npm run imagem` estava **fora do gate** — e ele é o passo 27.
>
> **Registro que mente para o lado do medo custa igual:** alguém refaz trabalho pronto, ou
> desconfia de um portão que funciona. Nasceu daí o passo 15 do gate (`citacoes`), que ao menos
> impede a forma de apodrecimento que este mesmo documento já tinha registrado duas vezes: a
> citação `arquivo:linha` que envelhece sozinha.


> Vieram da auditoria de 04/08/2026 ([handoff](docs/handoff/HANDOFF_2026-08-04-i.md)). **Nenhum
> bloqueia o uso.** Estão aqui com `arquivo:linha` e reprodução — não como lembrete vago. Foram
> separados por serem de risco baixo e escopo próprio; os graves já foram corrigidos.

### Achados das auditorias externas de agosto (P4.x, P5.x, P6.x, P7.x, P8.x) — documento próprio

A tabela completa (quase toda ✅ fechada; os abertos continuam valendo) foi rotacionada por assunto
em 28/12/2026: [`docs/BACKLOG_AUDITORIAS_EXTERNAS.md`](docs/BACKLOG_AUDITORIAS_EXTERNAS.md).

---

## P3 — Produto ⚪

| # | Item | Estado |
|---|---|---|
| P3.14 | Regra Mestra 3 — tooltips em 100% dos botões, com portão no GATE | ✅ 04/08 — era 17% |
| P3.15 | `README.md` — porta de entrada do repositório | ✅ 04/08 |
| P3.16 | Validação ao vivo em **celular** | ✅ 04/08 — achou alvo de toque de 16px, corrigido |
| P3.17 | **Arrastar-e-soltar** (Regra Mestra 3) | ⚖️ **NÃO implementado, por decisão declarada** — pioraria o ajuste manual, que mostra o motivo *antes* do clique. Ver [handoff](docs/handoff/HANDOFF_2026-08-04-d.md). 👤 o Flavio pode decidir o contrário |


| # | Item | Estado |
|---|---|---|
| P3.1 | Modelo de dados: `pessoas.json`, `blocos.json`, `config.json` | ✅ 04/08 |
| P3.2 | Catálogo de regras executável — **12 duras + 5 de qualidade**, cada uma com teste das duas pontas | ✅ 04/08 — 55 testes |
| P3.3 | Carga inicial: congelar 01/03 → 04/08, **contando as duas pontas** (ERRO 23) | ✅ 04/08 — 184/549/549 |
| P3.4 | Algoritmo com piso **descoberto** por busca | ✅ 04/08 — piso 6, tentou 9/8/7 |
| P3.5 | Site público lendo os JSON | ✅ 04/08 — validado ao vivo |
| P3.6 | Engrenagem discreta + login que **descriptografa** | ✅ 04/08 — cifragem provada no navegador |
| P3.7 | Telas administrativas: elenco, gerar, conferir | ✅ 04/08 |
| P3.8 | Publicação por commit via API do GitHub + baixar JSON | ✅ 04/08 — código pronto; **falta o Flavio colar o token** |
| P3.9 | **Motor**: proposta, placar, explicação, arbitragem e auditoria | ✅ 04/08 — portão entre a proposta e a publicação |
| P3.10 | Histórico de publicações com reversão pela tela | ✅ 04/08 — e ligou `historicoPublicacoes()`, que estava sem consumidor |
| P3.11 | Primeira geração real 05/08 → 30/12, com Santa Ceia em 16/08 | ✅ 04/08 — publicada |
| P3.12 | **Ajuste manual** turno a turno, com o motivo antes do clique | ✅ 04/08 |
| P3.13 | Mês lido em UTC (3 pontos) | ✅ 04/08 — portão de fuso provado nas duas pontas |

---

## Como usar este arquivo

- **Concluiu um item?** Tire daqui e registre no histórico com data e **evidência** (`arquivo:linha`,
  saída de teste, captura ao vivo). Item que sai sem prova volta.
- **Descobriu algo novo?** Entra aqui **no ato**, com prioridade.
- **Item de P0 nunca é decidido pelo assistente** — mesmo que a resposta pareça óbvia.
