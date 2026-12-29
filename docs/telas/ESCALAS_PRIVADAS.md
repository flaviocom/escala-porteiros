# Escalas privadas · S-078 · R5 (S-080)

[Operação e reversão](../AVISOS_WHATSAPP.md) · [Pesquisa](../superpowers/specs/PESQUISA_2026-12-28-escalas-independentes.md) · [Dados](../MODELO_DE_DADOS.md)

## Entrar em um clique (SOL-20261229-28)

Na estação autorizada, dê dois cliques no atalho `Abrir-Escalas.cmd` (apoio privado). O navegador
abre o administrador **já conectado** ao cadastro privado — não há chave para colar. Mantenha a
janela do atalho aberta; ao terminar, use **Desconectar** no site e pressione Enter na janela.

Como funciona: o atalho abre o túnel SSH, pede à VPS um **código de um uso** (vale 2 minutos) e abre
`#/admin?conectar=<código>`. Antes de desenhar a tela, a página tira o código do endereço e o troca
pela chave da sessão direto com a API local. O código que fica no histórico do navegador já morreu;
cinco tentativas erradas fecham a troca. A chave não passa por endereço, histórico, área de
transferência nem log, e nenhuma porta é aberta para fora. O campo de chave manual continua como
alternativa. A chave de publicação do site tem outra finalidade.

## Fluxo do administrador

Escolha uma equipe ou crie uma. Defina nome, tipo, turnos e funções. Cadastre nome completo, forma
de tratamento e telefone. Desative quem saiu e bloqueie quem não deve receber avisos. Um bloqueio
global vale inclusive em testes. Alterar a equipe não remove essa proteção.

Em equipe manual, associe pessoa, dia, turno e função. A primeira equipe consulta os turnos já
publicados e não permite reescrever essas alocações; para incluir um contato nela, selecione a
pessoa do elenco publicado. Se duas janelas editarem a mesma revisão, a gravação atrasada é recusada.

## Mensagens e lembretes (SOL-20261229-30)

Inspirada na aba «Mensagem + Mídia» do painel de campanhas: à esquerda o que a mensagem deve fazer,
à direita a prévia real.

| Parte da tela | O que faz |
|---|---|
| Lista de lembretes | Cada escala tem os seus (porteiros: *Resumo semanal* e *Lembrete de véspera*). **Novo lembrete** cria um desligado |
| Ligado/Desligado | Liga o lembrete na agenda. O envio aos irmãos ainda depende do **envio geral** na VPS |
| Tipo | *Resumo da semana* (turnos do dia do envio até domingo) ou *Antes de cada turno* |
| Quando enviar | Dias, horário (São Paulo) e antecedência em dias (1 = véspera) |
| Objetivo + Tamanho | Orientação ao motor; **Gerar modelo com o motor** sugere um texto. Nada é salvo nem enviado |
| Modelo da mensagem | Texto editável; as variáveis entram por clique. Variável desconhecida aparece em vermelho |
| Voltar / Restaurar | *Voltar ao modelo anterior* usa o histórico; *Restaurar modelo aprovado* volta ao texto da igreja |
| Horários dos turnos | Só o que é fixo. Sem horário, a mensagem não mostra horário |
| Prévia | Mensagem real de uma pessoa escalada na data simulada, com quantas pessoas receberiam |

Tudo vale depois de **Salvar cadastro**. Trocar o modelo aprovado pede confirmação; o texto anterior
fica guardado. A **Prévia individual de todos**, no fim da tela, mostra a mensagem de cada pessoa para
o lembrete escolhido. Nada desta tela envia mensagem.

## Limites de acesso

A API escuta apenas na interface local da VPS; o navegador usa a porta local 18763, encaminhada pelo
SSH. A chave temporária vai no cabeçalho de autorização. O servidor restringe a origem, recusa
credencial ausente ou inválida e responde sem cache. Rotas: `GET/PUT /escalas`, `POST /previa`,
`GET /modelos`, `POST /modelo/previa`, `POST /modelo/gerar`, `POST /sessao/par` (com chave) e
`POST /sessao/trocar` (código de um uso). Nenhuma delas publica a escala ou envia mensagem.

Para acompanhar as entregas, abra **Estado atual das entregas**, **Próximas etapas e pendências** e
**Histórico das solicitações** na tela administrativa. O guia operacional privado fica no repositório
de apoio e exige a sessão já autenticada do GitHub.
