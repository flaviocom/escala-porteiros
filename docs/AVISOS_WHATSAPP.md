# Avisos da escala no WhatsApp — pelo número dedicado, para cada irmão escalado

> **Cadeia:** [`AGENTS.md`](../AGENTS.md) → **você está aqui** · Vizinhos:
> [`LEMBRETE_WHATSAPP.md`](LEMBRETE_WHATSAPP.md) (a história de agosto) ·
> [`COMUNICACOES.md`](COMUNICACOES.md) (o modelo de mensagem da casa)
> Nasceu da **S-075 / SOL-20261228-15** (28/12/2026) e foi complementado pela **S-076**. Substitui o `lembrete_individual.py` de
> 19/08/2026, que nunca chegou a ser instalado.
>
> ⚠️ **Este repositório é PÚBLICO.** Aqui ficam só o código, os nomes das variáveis e o
> procedimento. Telefones, nome da instância, dígitos do número e chaves vivem **só na VPS**; o
> espelho operacional está no repositório privado de apoio (`escalas-apoio`).

## R8 · Divulgação mensal no grupo e aviso só em mês divulgado · S-089 · SOL-20261231-02

Decisões do dono de 31/12/2026, às 00:57. Código em
[`scripts/vps/divulgacao.py`](../scripts/vps/divulgacao.py), chamado pelo `disparo.py --agendado`
(cron a cada 2 min). Testes em [`scripts/vps/test_divulgacao.py`](../scripts/vps/test_divulgacao.py).

- **O que sai.** Uma IMAGEM da escala do mês (1080 px, um cartão por dia, turno e rótulo, nome pelo
  campo "como gosta de ser chamado") com a legenda `Escala geral de Porteiros - *Mês*`, no grupo da
  portaria, pelo número final 4950. O JID do grupo fica só no `.env` da VPS (`ESCALA_GRUPO_JID`). O
  nome do grupo (`ESCALA_GRUPO_NOME`) é conferido pela Evolution antes de cada envio. Outro destino
  não existe no código.
- **Quando.** No último dia do mês anterior, às 18h (São Paulo). A prévia, com imagem e legenda, chega
  ao final 2614 no penúltimo dia, às 18h. Entre a prévia e o grupo há pelo menos 30 minutos. Se a VPS
  voltar tarde, a divulgação ainda sai até o dia 2 do mês, às 22h, sempre com a prévia antes.
- **Cancelar.** Use **Não enviar este mês** no administrador ou responda **CANCELAR** (ou STOP / NÃO
  ENVIAR) no chat do 2614 com o 4950. O sistema confirma no 2614. Frases maiores não cancelam.
- **Alteração.** A R6 só avisa quando a data é futura e o mês já foi divulgado (`divulgadoAte`). Em
  mês não divulgado não há aviso. A divulgação grava o mês inteiro como conhecido por todos, e a
  versão nova passa a contar a partir dali. Sem `divulgacao.json`, a R6 funciona como antes.
- **Mudança grande.** Se a Santa Ceia mudou ou mais de 5 datas futuras diferem da imagem divulgada, o
  mês volta ao grupo como `(ATUALIZADA)`. Antes disso há 5 minutos de estabilidade, a prévia no 2614 e
  mais 30 minutos. As datas passadas ficam como foram divulgadas. Os afetados também recebem o aviso
  individual da R6. A contagem é acumulada contra a última imagem enviada.
- **Sem repetição.** O registro privado `registro-divulgacao.jsonl` usa as chaves `previa:AAAA-MM:vX`,
  `mensal:AAAA-MM` e `mensal:AAAA-MM:vX` (ATUALIZADA). Um envio incerto não é repetido sozinho.
- **Fixar a mensagem.** Medido em 31/12/2026: a Evolution 2.3.7 da VPS não tem rota para fixar. Depois
  do envio, o 2614 recebe o lembrete para fixar à mão.
- **Marcador.** O arquivo privado `divulgacao.json` guarda `divulgadoAte`, `naoEnviar`, `travas`, as
  prévias pendentes e o histórico, com a versão de cada mês enviado. O envio mensal marca sozinho e o
  administrador ajusta no cartão **Divulgação no grupo**.
- **Trava do motor.** `travas["AAAA-MM"] = aguardando-motor-final` segura a prévia e o grupo daquele
  mês. Só a linha de comando libera:

```sh
cd /root/escala_lembrete
python3 disparo.py --divulgacao estado                                      # mostra marcador, próximo envio e travas
python3 disparo.py --divulgacao liberar --mes 2027-01 --confirmo LIBERAR    # libera janeiro: prévia já, grupo ≥30 min depois
python3 disparo.py --divulgacao travar --mes 2027-02                        # trava um mês (motivo padrão aguardando-motor-final)
python3 disparo.py --divulgacao nao-enviar --mes 2027-02                    # o mesmo que o botão do administrador
python3 disparo.py --divulgacao marcar --ate 2027-01                        # ajuste manual do marcador
python3 disparo.py --teste-divulgacao previa --mes 2027-01 --rotulo SOL-X --enviar   # 1 imagem TESTE ao 2614
```

## R7 · Dono como porteiro, testes marcados e publicação sem aviso · S-085 · SOL-20261230-35

- **O Flavio também é porteiro.** A ficha `flavio` tem o telefone final 2614 no cadastro privado e
  recebe véspera (18h), resumo de segunda (8h) e avisos de alteração, como os demais. Não há cópia
  das mensagens de outros irmãos.
- **Testes.** Toda mensagem de `--teste` começa com *"TESTE — esta é uma mensagem de teste. Você pode
  desconsiderar."* (`AVISO_TESTE`). Com `TESTE_DESTINO_PESSOA_ID=flavio` no `.env` privado, véspera e
  resumo usam a escala do próprio Flavio. Coincidir com o telefone de qualquer outra pessoa continua
  sendo recusado. Cenários de alteração: `entrada`, `troca`, `dispensa` e `cancelamento`. Cada
  cenário tem uma chave própria no registro de testes, e a retomada não reenvia.
- **Cancelamento real.** Turno que deixou de existir (data cancelada ou movida) aparece como
  *"Este turno foi cancelado"*. A conferência de cobertura aceita as exceções da malha.
- **Publicar sem avisar.** `python3 disparo.py --absorver-publicacao --rotulo <SOL> --confirmo ABSORVER`
  grava a escala publicada como já conhecida, sem enviar. Sem `--confirmo` é só prévia. Use com o
  envio geral desligado e religue depois de uma passada de ensaio sem alteração. Ver
  [`RODIZIO_E_EXCECOES.md`](RODIZIO_E_EXCECOES.md).

## Acesso atual · S-084 · SOL-20261229-147

Use o [administrador](https://porteiros.charmway.com.br/) e o [guia](GUIA_DO_ADMINISTRADOR.md).
O código de entrada é enviado exclusivamente ao responsável. O login não executa o agendador.
As prévias não enviam mensagens. Salvar altera a configuração privada usada nos próximos envios.
Uma publicação confirmada pode gerar um aviso de alteração conforme as regras da R6.
Os procedimentos por atalho abaixo documentam o caminho anterior.

## R6 · Envio geral ligado em 29/12/2026 · S-082

A DEC-20261229-54 autorizou os avisos às 17h31. O envio geral foi ligado às 17h33.
A [tela de escalas privadas](telas/ESCALAS_PRIVADAS.md) contém o cadastro e os modelos.
O [diário](historico/SOLICITACOES/2026-12-29.md) registra a conferência do primeiro envio.
O aviso de alteração foi ligado depois dos testes de troca e dispensa. Os dois lembretes já
entregues foram associados aos turnos originais após conferência dos recibos. Às 19h34, após
a espera de estabilidade, o serviço não encontrou mudança e não repetiu os lembretes.

**O que dispara o aviso.** Só uma mudança publicada em um período já informado por resumo ou
lembrete de véspera. Gerar, ajustar ou salvar um rascunho não avisa ninguém. A pessoa recebe em
uma mensagem os turnos em que entrou, as trocas com antes e depois e os turnos de que foi
dispensada. Quem continua igual não recebe aviso. O resumo de segunda às 8h e a véspera às 18h
continuam no horário de São Paulo.

**Histórico privado.** O agendador registra identificadores internos, o intervalo e os turnos
comunicados junto ao resultado de sucesso. A véspera atualiza apenas o dia correspondente e
preserva o restante da semana. Testes têm registro separado. Em caso de retorno incerto, conferir a
mensagem no canal de saída antes de qualquer nova tentativa. Se o site não responder ou a escala
estiver incompleta, investigar a leitura antes de considerar uma ausência como dispensa.

**Quando chega.** O agendador verifica a publicação a cada dois minutos. A mesma versão precisa
permanecer estável por pelo menos cinco minutos. Uma nova versão reinicia a espera. O envio de
mudanças ocorre das 6h até antes das 22h. À noite o sistema preserva a alteração e volta a conferir
pela manhã. Um turno de hoje só entra antes do início configurado. Quando o horário está em branco,
os limites locais de manhã, tarde e noite são 9h, 12h e 18h. Para outro período, cadastre o horário
para que seja possível distingui-lo de um turno passado no próprio dia. Os limites de referência
não aparecem na mensagem. Cadastre o horário real sempre que ele for conhecido.

**Evitar repetição.** A véspera verifica se os turnos da pessoa já foram informados em uma mudança
nos 30 minutos anteriores ao horário programado ou na própria janela de envio. Isso também vale para as novas tentativas dentro da janela do lembrete.
Uma edição que devolve a escala ao estado anterior durante a espera não gera mensagem.
Se uma pessoa nunca recebeu o lembrete, a comparação com a lista original distingue uma entrada
nova de uma falha de entrega.

**Operação.** Para suspender os avisos de mudança, desligue apenas esse modelo e salve o cadastro.
A parada de emergência de todos os envios continua disponível por `python3 disparo.py --envio-geral desligar`.
Preserve os registros ao restaurar o código. Não remova a lista de bloqueios nem refaça a migração
da base. O roteiro privado contém a conferência de entrega, a recuperação e a localização dos arquivos.

## R5 · Histórico anterior à ativação de 29/12/2026 (S-080 · SOL-20261229-28, 29 e 30)

**Formato.** Volta o formato aprovado da igreja (*"A paz de Deus, irmão…"*), que a R3 tinha trocado
por um modelo genérico. Vale para o **resumo semanal** (segunda, 08:00) e para o **lembrete de
véspera** (18:00), no fuso de São Paulo, saindo pelo número final **4950**. Ajustes aceitos: tipo de
culto sem caixa alta ("Ensaio"), linha em branco antes de "Peço que confira", "seu dia" no lembrete e
horário do turno **só quando cadastrado** — sem horário, a linha some. O texto vive em
[`scripts/vps/modelos-aprovados.json`](../scripts/vps/modelos-aprovados.json) (dado, não código) e é
travado pelo teste de regressão `TestMensagens` de `scripts/vps/test_avisos_whatsapp.py`.

**Editor de mensagens.** Na tela [Escalas privadas](telas/ESCALAS_PRIVADAS.md), cada escala tem seus
tipos de lembrete: ligar/desligar, resumo da semana ou antes de cada turno, dias, horário e
antecedência. O **motor** (LiteLLM da VPS, chave só no servidor) sugere o MODELO a partir do objetivo
e do tamanho; o dono revisa e salva. **No envio o sistema só preenche variáveis** — o motor nunca é
chamado. Variáveis: `{nome}` `{escala}` `{dia}` `{data}` `{turno}` `{horario}` `{periodo}` `{turnos}`
`{funcao}` `{link}`; variável desconhecida é recusada na tela e no servidor. Trocar um texto salvo
exige versão nova com o anterior no histórico (botão *Voltar ao modelo anterior*); o modelo aprovado
da igreja só muda por ação do dono, com confirmação, e pode ser restaurado.

**Disparo.** Um caminho só: [`scripts/vps/disparo.py`](../scripts/vps/disparo.py), chamado pelo cron a
cada 15 minutos. Ele lê o cadastro, acha os lembretes que vencem (janela de 3 h depois do horário) e
**só envia com o envio geral ligado**. Desligado, registra apenas a contagem em `agenda.jsonl`, sem
nome nem telefone. Mantém STOP, bloqueios, conferência do remetente, trava de execução e registro
idempotente (`registro-escalas.jsonl`, uma chave por escala + lembrete + data + pessoa).
O `escalas.py` só faz prévia; o `avisos_whatsapp.py --enviar` recusa desde a migração do cadastro.

```sh
cd /root/escala_lembrete
python3 disparo.py --envio-geral estado                       # mostra ligado/desligado
python3 disparo.py --envio-geral ligar --confirmo LIGAR       # SÓ com aprovação do dono (SOL-20261228-15)
python3 disparo.py --envio-geral desligar                     # recoloca o STOP
python3 disparo.py --agendado --ensaio --exemplo --agora 2027-01-04T08:00   # ensaio, nada sai
python3 disparo.py --teste --lembrete vespera --rotulo SOL-X --enviar       # 1 mensagem [TESTE] ao final 2614
```

Cron da R5, substituído na R6 (VPS em UTC; o script calcula a hora de São Paulo):
`*/15 * * * * cd /root/escala_lembrete && /usr/bin/python3 disparo.py --agendado >> disparo.log 2>&1`

**Modo de teste.** Manda **uma** mensagem marcada `[TESTE]` só para o número dono da instância
`TESTE_INSTANCIA_DESTINO`, conferido contra `TESTE_DESTINO_SUFIXO` (privado, no `.env` da VPS) e o
final 2614. Sai do 4950, funciona com o envio geral desligado e recusa destino que seja de alguém da
escala ou do próprio remetente. Cada teste tem chave no `registro-testes.jsonl`: numa retomada, não
reenvia.

**Regras de teste (29/12/2026).** O destino 2614 foi confirmado pelo dono às **09:11**; os testes
manuais chegaram às **09:12** (formato genérico) e **09:16** (resumo e lembrete no formato da igreja).
Teste só para o Flavio tem aprovação implícita; mensagem a terceiros exige aprovação dele; antes de
testar, definem-se horário, formato e número de saída. *(A nota de 29/12 abaixo, "teste bloqueado",
descreve a tentativa anterior a essa confirmação.)*

**Atalho de um clique.** `Abrir-Escalas.cmd` (apoio privado) abre o administrador já conectado: o
atalho pede um código de um uso (2 min) e a página o troca pela chave no túnel local. Sem colar
chave, sem porta externa, sem chave em log ou histórico. Desde a SOL-20261229-72, o túnel também
serve a página (`http://127.0.0.1:18763/escala-porteiros/`), na mesma origem da API. Assim, o
navegador não pede "acesso à rede local". O atalho roda escondido, sem janela nem Enter. **Desconectar**
encerra o túnel, que de qualquer forma expira em 1 h. Detalhes em [Escalas privadas](telas/ESCALAS_PRIVADAS.md).

## R3 · Procedimento de resumos semanais (S-078) — substituído pela R5 nos itens 3 e 4

1. Na estação autorizada, usar o atalho do guia privado. Em [Escalas privadas](telas/ESCALAS_PRIVADAS.md),
   conectar, escolher a equipe e conferir o modelo, os participantes e a data de referência.
2. Salvar e gerar a prévia. Conferir separadamente cada destinatário e cada dia. A API não tem rota de envio.
3. Manter STOP presente e sem cron. A agenda só informa o horário pretendido. O primeiro envio
   depende de autorização expressa. Não disparar pela rotina anterior após migrar a base.
4. Para reprodução, usar Python 3.12, o módulo de transporte da R2 e os dois módulos da R3 na mesma
   pasta privada. Conservar os arquivos de origem e os bloqueios separados. Gerar a base uma única vez
   com a migração do motor. Testar com `npm run whatsapp:teste` na raiz do projeto.
5. Em caso de falha, fechar o túnel, preservar a base e sua revisão, manter STOP e restaurar o conjunto
   anterior de scripts a partir da cópia privada. Reconciliar edições posteriores antes de voltar à R2.

## Histórico de 29/12/2026 · Acesso e teste antes da aprovação

Abra o [administrador](https://flaviocom.github.io/escala-porteiros/#/admin) na estação autorizada.
O cartão inicial dá acesso ao [cadastro privado](telas/ESCALAS_PRIVADAS.md) e às instruções de uso.
O teste foi bloqueado pela proteção contra envio ao próprio remetente. Não houve envio.
Preservar STOP, bloqueios e ausência de agendamento. Ver [pendências P0.3 e P0.4](../BACKLOG.md).

## Histórico das rodadas 1 e 2

As instruções abaixo descrevem a implementação anterior. A troca manual de arquivo foi substituída pela sessão privada.

## O pedido

*"Eu quero enviar mensagens via WhatsApp do meu número […] para os irmãos quando eles estão
escalados. Nós temos quase pronto esse formato, mas eu preciso implementar no padrão ouro."*
(Flavio, 28/12/2026)

## O que já existia e o que mudou

| Peça | Em 19/08/2026 (S-064–S-066) | S-075 e complemento S-076 |
|---|---|---|
| Cadências | semanal (segunda de manhã) + véspera — pesquisadas na S-065 | **mantidas** |
| Janela da semana | dois defeitos achados e consertados na S-066 | **mantidos**, com teste de regressão |
| Onde fica o cadastro | `pessoas.json`, **publicado no site público** | arquivo **privado** separado; a interface administrativa mantém os campos apenas na memória e baixa `contatos.json` para transferência privada |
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
| Telefone no relatório e no registro | mascarado; só os **quatro últimos dígitos** aparecem |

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
mesmo do `pessoas.json` publicado. Cada linha usa `id`, `telefone`, `nomeCompleto`, `comoChamar` e
`ativo`. Telefone em qualquer formatação é normalizado para DDI 55. `"ativo": false` suspende o aviso
sem apagar a linha. A saudação usa `comoChamar`; quando o campo está vazio, usa o nome público da escala.
Esse nome individual de saudação segue o tom da casa em [`COMUNICACOES.md`](COMUNICACOES.md) e a
estrutura da mensagem estudada em [`LEMBRETE_WHATSAPP.md`](LEMBRETE_WHATSAPP.md).

O arquivo privado `bloqueios.json` é **obrigatório e separado** de `contatos.json`. Seu formato é
`{"versao":1,"ids":[...],"telefones":[...]}`. Ele guarda somente identificadores e telefones
normalizados, sem nomes. O conteúdo é cumulativo e a exportação de contatos não o substitui. Se o
arquivo estiver ausente ou inválido, a montagem da lista de destinatários é recusada, inclusive no
dry-run. Os dois arquivos ficam na VPS, nunca no repositório público.

Na tela administrativa, importar o `contatos.json` existente substitui as alterações em memória. O
download inclui os campos conhecidos e mantém contatos inativos. O telefone e os nomes ficam somente
na memória da página até o download, não entram no rascunho da escala nem nos JSONs públicos. O
arquivo baixado deve ser transferido ao local privado da VPS. O filtro público também recusa
nome/identificador com formato de telefone e limpa campos privados aninhados antes do download ou da
publicação. Em 28/12/2026, o dry-run semanal de 28/12/2026 a 03/01/2027 casou os 13 destinatários com a
escala (13/13), em 14 alocações, sem faltantes, duplicações, ambiguidades ou problemas. As três
exclusões e o remetente ficaram fora da fila. `STOP` permaneceu ligado antes e depois; não havia cron e
nenhuma mensagem foi enviada. Nomes, telefones e cruzamento individual permanecem somente na VPS. O
apoio privado contém o guia e provas agregadas, sem dados individuais.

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

Cron da R2 (histórico; **não instalar** — a R5 usa o `disparo.py` acima, com o envio geral desligado):

```
0 21 * * *  cd /root/escala_lembrete && /usr/bin/python3 avisos_whatsapp.py --modo diario  --enviar >> avisos.log 2>&1
0 11 * * 1  cd /root/escala_lembrete && /usr/bin/python3 avisos_whatsapp.py --modo semanal --enviar >> avisos.log 2>&1
```

## Testes e portões

- `npm run whatsapp:teste`: 105 casos (R5), dado fabricado, Evolution simulada, **nenhuma chamada de
  rede**. Roda no `npm run gate` (logo depois do `npm run test`) e no workflow
  [`testes.yml`](../.github/workflows/testes.yml) de cada PR.
- Prova de mordida (28/12/2026): 8 defeitos injetados, um por vez, todos **reprovaram** a suíte:
  idempotência desligada, timeout repetindo, dry-run deixando de ser padrão, Santa Ceia entrando,
  remetente não conferido e telefone sem máscara. No TypeScript, desligar a lista branca do
  `pessoasParaPublicar` reprova `src/dominio/pessoas-publicas.test.ts`.
