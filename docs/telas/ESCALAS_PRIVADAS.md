# Escalas privadas · S-078 · R5 (S-080)

[Operação e reversão](../AVISOS_WHATSAPP.md) · [Pesquisa](../superpowers/specs/PESQUISA_2026-12-28-escalas-independentes.md) · [Dados](../MODELO_DE_DADOS.md)

## Entrar em um clique (SOL-20261229-28 · SOL-20261229-72)

Na estação autorizada, dê dois cliques no atalho `Abrir-Escalas.cmd` (apoio privado). O navegador
padrão abre o administrador **já conectado** ao cadastro privado: não há chave para colar, janela para
manter aberta, Enter para apertar nem pedido de permissão. Ao terminar, use **Desconectar** no site,
que também encerra o túnel; sem isso, a sessão expira sozinha em 1 hora. Um clique novo substitui a
sessão anterior. Para abrir no Chrome logado, use `Abrir-Escalas.cmd chrome`.

**Mesma origem (SOL-20261229-72).** O túnel serve, em `http://127.0.0.1:18763/escala-porteiros/`, a
própria página do administrador. A VPS busca essa página no GitHub Pages; ela é o mesmo site público.
Como página e API ficam na mesma origem local, o Chrome e o Edge não pedem "acesso à rede local". Na
R5, a página vinha de `flaviocom.github.io` e chamava `127.0.0.1`, o que disparava esse pedido. A R5
também tinha um defeito no atalho: sem console, a espera pelo Enter quebrava e derrubava o túnel em
segundos. A página então mostrava "Não foi possível conectar pelo atalho". A API recusa outro `Host`,
qualquer `Origin` estranho e GET sem `Origin` que não seja `same-origin`. Também recusa caminhos fora
de `/escala-porteiros/` ou com `..`. Testes: `scripts/vps/test_api_escalas.py` (casos SOL-20261229-72).

Como funciona: o atalho abre o túnel SSH, pede à VPS um **código de um uso** (vale 2 minutos) e abre
`http://127.0.0.1:18763/escala-porteiros/#/admin?conectar=<código>`. Antes de desenhar a tela, a página tira o código do endereço e o troca
pela chave da sessão direto com a API local. O código que fica no histórico do navegador já morreu;
cinco tentativas erradas fecham a troca. A chave não passa por endereço, histórico, área de
transferência nem log, e nenhuma porta é aberta para fora. O campo de chave manual continua como
alternativa. A chave de publicação do site tem outra finalidade.

## Gerar e publicar pelo atalho · S-082

No cadastro conectado, use **Voltar ao gerador**. Escolha o período, gere as opções e confira a
lista. Na aba de publicação, espere a verificação de acesso. Antes de confirmar, confira o período
e as pessoas. Uma confirmação real atualiza o site e pode gerar avisos. Para apenas testar a
geração, pare antes da confirmação e descarte somente o rascunho de teste.

O endereço local e o site público têm armazenamentos separados. O atalho usa a sessão do GitHub
já autorizada no computador, por um serviço temporário em `127.0.0.1:18764`. A chave de publicação
não vai para o navegador ou a VPS. O serviço confere a sessão do cadastro, a origem, o repositório
e a permissão de escrita. Só aceita os três arquivos de dados e suas duas pastas de publicação.
Se a sessão expirar, reabra o atalho. Se uma gravação for interrompida, confira o histórico antes de
tentar novamente.

## Conferir mudanças de turno · S-082

Em **Mensagens e lembretes**, selecione **Aviso de alteração**. Edite a saudação e o encerramento,
mantendo `{mudancas}` no texto. Essa variável recebe as inclusões, trocas e dispensas da pessoa.
Confira a prévia e use **Salvar cadastro** para aplicar o texto e o interruptor. O teste do modelo
não altera a escala divulgada. Uma mensagem de dispensa informa o turno que deixou de valer.

Confira também as pessoas dos próximos dias sem WhatsApp no cadastro privado. Se alguém estiver
bloqueado, a falta do telefone não autoriza contato. O bloqueio continua valendo mesmo com número
cadastrado. A relação fica restrita à sessão privada.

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
| Lista de lembretes | Cada escala tem os seus (porteiros: *Resumo semanal*, *Lembrete de véspera* e *Aviso de alteração*). **Novo lembrete** cria um desligado |
| Ligado/Desligado | Liga o lembrete na agenda. O envio aos irmãos ainda depende do **envio geral** na VPS |
| Tipo | *Resumo da semana* (turnos do dia do envio até domingo), *Antes de cada turno* ou *Aviso de alteração* |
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
credencial ausente ou inválida e responde sem cache. Rotas: `GET/PUT /escalas`, `POST /escalas/pendencias-contato`, `POST /previa`,
`GET /modelos`, `POST /modelo/previa`, `POST /modelo/gerar`, `POST /sessao/par` (com chave) e
`POST /sessao/trocar` (código de um uso). Nenhuma delas publica a escala ou envia mensagem.

Para acompanhar as entregas, abra **Estado atual das entregas**, **Próximas etapas e pendências** e
**Histórico das solicitações** na tela administrativa. O guia operacional privado fica no repositório
de apoio e exige a sessão já autenticada do GitHub.
