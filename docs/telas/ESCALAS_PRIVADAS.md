# Escalas privadas · S-078

[Operação e reversão](../AVISOS_WHATSAPP.md) · [Pesquisa](../superpowers/specs/PESQUISA_2026-12-28-escalas-independentes.md) · [Dados](../MODELO_DE_DADOS.md)

## Fluxo do administrador

Na estação autorizada, abra o atalho `Abrir-Escalas.cmd` e mantenha a janela aberta. Na área
administrativa, use **Abrir cadastro privado de escalas** na tela inicial ou selecione **Escalas
privadas** após entrar. A orientação e os links de estado, pendências e histórico também ficam nessa
tela. Cole a chave temporária com **Ctrl+V** no campo protegido e clique em **Conectar à VPS**. A conexão só começa após
esse clique e usa o túnel local já iniciado pelo atalho. A chave de publicação do site tem outra
finalidade.

Escolha uma equipe ou crie uma. Defina nome, tipo, turnos, funções, dia, hora e mensagem.
Use `{tratamento}`, `{escala}` e `{turnos}` para personalizar o resumo. Cadastre nome completo,
forma de tratamento e telefone. Desative quem saiu e bloqueie quem não deve receber avisos.
Um bloqueio global vale inclusive em testes. Alterar a equipe não remove essa proteção.

Em equipe manual, associe pessoa, dia, turno e função. Salve antes de conferir a prévia.
A primeira equipe consulta os turnos já publicados e não permite reescrever essas alocações.
Para incluir um contato nela, selecione a pessoa do elenco publicado. A ligação usa o identificador
da pessoa e preserva o histórico mesmo após mudar seu tratamento.
Escolha a segunda-feira para ver a semana completa. Uma data posterior omite os dias passados.
Se duas janelas editarem a mesma revisão, a gravação atrasada será recusada. Recarregue e confira
as diferenças antes de refazer a alteração. Desconecte e feche o túnel quando terminar.

Para acompanhar as entregas, abra **Estado atual das entregas** e **Próximas etapas e pendências**
na tela administrativa. O **Histórico das solicitações** abre o índice do diário, com links para os
registros por data. O guia operacional privado fica no repositório de apoio e exige a sessão já
autenticada do GitHub.

Para acompanhar as entregas, abra **Estado atual das entregas** e **Próximas etapas e pendências**
na tela administrativa. O **Histórico das solicitações** abre o índice do diário, com links para os
registros por data. O guia operacional privado fica no repositório de apoio e exige a sessão já
autenticada do GitHub.

## Limites de acesso

A conexão é iniciada sob demanda na estação autorizada. A API escuta apenas na interface local
da VPS. O navegador usa a porta local 18763, encaminhada pelo SSH. A chave temporária vai no
cabeçalho de autorização. Não a salve em favoritos ou arquivos. O servidor restringe a origem,
recusa credencial ausente ou inválida e responde sem cache. As rotas são GET e PUT em
`/escalas` e POST em `/previa`. Nenhuma delas publica a escala ou envia mensagem.
