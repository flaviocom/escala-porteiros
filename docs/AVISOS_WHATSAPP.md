# Avisos da escala no WhatsApp — pelo número dedicado, para cada irmão escalado

> **Cadeia:** [`AGENTS.md`](../AGENTS.md) → **você está aqui** · Vizinhos:
> [`LEMBRETE_WHATSAPP.md`](LEMBRETE_WHATSAPP.md) (a história de agosto) ·
> [`COMUNICACOES.md`](COMUNICACOES.md) (o modelo de mensagem da casa)
> Nasceu da **S-075 / SOL-20261228-15** (28/12/2026). Substitui o `lembrete_individual.py` de
> 19/08/2026, que nunca chegou a ser instalado.
>
> ⚠️ **Este repositório é PÚBLICO.** Aqui ficam só o código, os nomes das variáveis e o
> procedimento. Telefones, nome da instância, dígitos do número e chaves vivem **só na VPS**; o
> espelho operacional está no repositório privado de apoio (`escalas-apoio`).

## O pedido

*"Eu quero enviar mensagens via WhatsApp do meu número 4950 para os irmãos quando eles estão
escalados. Nós temos quase pronto esse formato, mas eu preciso implementar no padrão ouro."*
(Flavio, 28/12/2026)

## O que já existia e o que mudou

| Peça | Em 19/08/2026 (S-064–S-066) | Agora (S-075) |
|---|---|---|
| Cadências | semanal (segunda de manhã) + véspera — pesquisadas na S-065 | **mantidas** |
| Janela da semana | dois defeitos achados e consertados na S-066 | **mantidos**, com teste de regressão |
| Onde ficava o telefone | `pessoas.json`, **publicado no site público** | 🔴 arquivo **privado** na VPS; o admin não publica mais telefone nem nome completo (lista branca `pessoasParaPublicar`) |
| Chave da Evolution | procurava `AUTHENTICATION_API_KEY` | 🔴 o nome real na VPS é outro (medido: HTTP 401 com o antigo). Agora variáveis de ambiente declaradas, com a chave **apontada** para o arquivo onde já vive |
| Padrão de execução | enviava se não houvesse `--dry-run` | **dry-run é o padrão**; envio só com `--enviar` |
| Duplicidade | nenhuma proteção | registro idempotente por **modo + data + irmão** |
| Falha de rede | uma tentativa, erro sem tratamento | retentativa **só no que é seguro** + relatório + código de saída |
| Remetente | qualquer instância configurada | confere **conectada** e **número dono** antes do primeiro envio |
| Testes | 32 casos Python fora do gate | suíte própria (`npm run whatsapp:teste`) no `npm run gate` **e** no CI de cada PR |

## Como funciona

```
cron (VPS) ─► avisos_whatsapp.py ─► lê a escala PUBLICADA (pessoas, blocos, título)
                                  ─► cruza com contatos.json (PRIVADO, na VPS)
                                  ─► monta as mensagens (modelo da casa)
                                  ─► sem --enviar: PRÉVIA e fim
                                  ─► com --enviar: STOP? configuração? remetente certo?
                                                   └─► para cada aviso: registro diz "já foi"? pula
                                                       reserva → envia → confirma (ritmo 8–12 s)
```

| Regra | Comportamento |
|---|---|
| Quem recebe | quem está **ativo** no site, tem contato no arquivo privado **e** está escalado no período |
| Santa Ceia | nunca gera aviso (ninguém é escalado) |
| `--modo diario` | véspera: turnos de amanhã |
| `--modo semanal` | de hoje até o domingo seguinte (o filtro "Esta Semana" da tela), nunca turno que já passou |
| Ninguém escalado | sai em silêncio, código 0 |
| Telefone no dado público | ignorado e denunciado no relatório (`🔴 … telefone(s) no dado PÚBLICO`) |
| Telefone no relatório e no registro | sempre mascarado (`+55 11 *****-0001`) |

### A identidade do aviso, e por que um aviso nunca sai duas vezes

A chave é `modo:data-de-referência:id-do-irmão` (ex.: `diario:2026-12-30:donizete`). O registro
(`registro-envios.jsonl`, só acréscimo) anota **reservado** antes de chamar a Evolution e o
desfecho depois:

| Desfecho | O que significa | Na próxima execução |
|---|---|---|
| `enviado` | a Evolution aceitou | **pula** (duplicado) |
| `falhou` | certeza de que não saiu (ex.: HTTP 400, conexão recusada) | tenta de novo |
| `incerto` / `reservado` sem desfecho | pode ter saído (timeout, reset, HTTP 502/504 de gateway, queda no meio) | **pula** — só com `--reenviar-incertos`, depois de conferir no WhatsApp que não chegou |

Trocar o texto da mensagem **não** gera aviso novo para a mesma pessoa e data, de propósito.

### Retentativa e ritmo

Repete com espera de 2 s e depois 4 s apenas em HTTP **429 e 503** ou conexão **recusada** / nome
não resolvido, que são os casos em que é certo que a mensagem não foi aceita. **Timeout, reset, resposta
cortada e 500/502/504** (o servidor ou o gateway pode responder isso depois de a Evolution aceitar) viram `incerto`:
não repetem nem na mesma execução nem na seguinte. Essa regra corrigiu os achados A2–A4 da auditoria
de 28/12/2026, quando a primeira versão repetia 502/504 e liberava o aviso como "falhou". Entre
dois envios há uma espera de 8 s mais até 4 s aleatórios, e o teto é de 50 envios por execução
(`--intervalo`, `--variacao`, `--max-envios`). A escala tem 14 irmãos ativos, então uma semana gera no
máximo 14 mensagens.

### Códigos de saída

`0` ok (inclusive "nada a enviar") · `1` algum envio falhou ou ficou incerto — inclusive incerto PENDENTE de execução anterior, até alguém conferir · `2` recusado antes
de enviar (falta configuração, `STOP`, remetente errado, outra execução em andamento, data inválida).

## Configuração — só nomes de variável

Arquivo `.env` ao lado do script, **na VPS**, permissão 600 (modelo:
[`scripts/vps/env.exemplo`](../scripts/vps/env.exemplo)):

| Variável | Para quê |
|---|---|
| `EVOLUTION_API_URL` | endereço da Evolution. Na VPS, `http://127.0.0.1:8080` (ela não é exposta para fora) |
| `EVOLUTION_INSTANCE` | nome da instância do número dedicado |
| `EVOLUTION_API_KEY_ARQUIVO` | `caminho#NOME`: lê a chave do arquivo onde ela **já vive**, sem cópia |
| `EVOLUTION_API_KEY` | alternativa ao apontador (evite: duplica o segredo) |
| `EVOLUTION_NUMERO_SUFIXO` | últimos 8–9 dígitos do número dono da instância. **Não use 4**: o apelido do chip pode estar no meio do número e vários chips da VPS têm os mesmos 4 finais (medido em 28/12/2026, quando a trava recusou com 4 dígitos) |
| `ESCALA_SITE_URL` | opcional: de onde ler a escala publicada |

Sem essas variáveis o **dry-run funciona normalmente**, e o `--enviar` é recusado com código 2.

Contatos: arquivo `contatos.json` ao lado do script, **na VPS**, permissão 600 (modelo com números
fictícios: [`scripts/vps/contatos.exemplo.json`](../scripts/vps/contatos.exemplo.json)). O `id` é o
mesmo do `pessoas.json` publicado. Telefone em qualquer formatação, normalizado para DDI 55.
`"ativo": false` suspende o aviso sem apagar a linha. O `.gitignore` bloqueia `contatos.json`,
o registro e o `STOP` caso alguém rode o script dentro do repositório.

## Operação

```sh
cd /root/escala_lembrete
python3 avisos_whatsapp.py --verificar                         # instância conectada e remetente certo (leitura)
python3 avisos_whatsapp.py --modo diario                       # prévia de amanhã
python3 avisos_whatsapp.py --modo semanal --data 2027-01-04    # prévia da semana de uma segunda
python3 avisos_whatsapp.py --modo diario --json                # relatório estruturado
rm STOP && python3 avisos_whatsapp.py --modo diario --enviar   # ENVIO REAL — só com aprovação do dono
touch STOP                                                     # desliga tudo, sem mexer no cron
```

Cron proposto (horário de São Paulo; a VPS roda em UTC), **instalado só depois do primeiro envio
real aprovado**:

```
0 21 * * *  cd /root/escala_lembrete && /usr/bin/python3 avisos_whatsapp.py --modo diario  --enviar >> avisos.log 2>&1
0 11 * * 1  cd /root/escala_lembrete && /usr/bin/python3 avisos_whatsapp.py --modo semanal --enviar >> avisos.log 2>&1
```

## Testes e portões

- `npm run whatsapp:teste`: 54 casos, dado fabricado, Evolution simulada, **nenhuma chamada de
  rede**. Roda no `npm run gate` (logo depois do `npm run test`) e no workflow
  [`testes.yml`](../.github/workflows/testes.yml) de cada PR.
- Prova de mordida (28/12/2026): 8 defeitos injetados, um por vez, todos **reprovaram** a suíte:
  idempotência desligada, timeout repetindo, dry-run deixando de ser padrão, Santa Ceia entrando,
  remetente não conferido e telefone sem máscara. No TypeScript, desligar a lista branca do
  `pessoasParaPublicar` reprova `src/dominio/pessoas-publicas.test.ts`.

## O que falta para o primeiro envio real

Ver [`BACKLOG.md`](../BACKLOG.md) §P0.3. Em resumo: a **lista de telefones** dos irmãos que querem
receber, a **aprovação** do primeiro envio de teste (de preferência para o próprio dono) e a
confirmação dos **horários**.
