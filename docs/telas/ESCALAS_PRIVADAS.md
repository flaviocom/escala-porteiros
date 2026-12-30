# Administrar a escala · S-084 · SOL-20261229-147

[Guia passo a passo](../GUIA_DO_ADMINISTRADOR.md) · [Avisos](../AVISOS_WHATSAPP.md) · [Dados](../MODELO_DE_DADOS.md)

## Entrar pelo PC ou celular

Abra [porteiros.charmway.com.br](https://porteiros.charmway.com.br/). O site público encaminha o administrador ao mesmo endereço.
A página solicita o código para o único contato autorizado no servidor. Digite os seis números em
**Código recebido** e toque em **Entrar**. Um código dura cinco minutos, é de uso único e expira após
cinco erros. **Sair** revoga a sessão deste aparelho. Não há chave de publicação para copiar.

## Cadastro e geração

Em **Irmãos e lembretes**, o identificador da pessoa liga o nome da escala às informações privadas.
O nome completo, a forma de tratamento e o telefone ficam no cadastro protegido. **Desativar**
conserva o histórico e **Bloquear avisos** impede as mensagens. Um bloqueio global continua valendo.
A gravação confere a revisão carregada para que duas abas não sobrescrevam a mesma mudança.

**Gerar escala** sugere o dia seguinte ao fim do último bloco, no mínimo amanhã em São Paulo.
Por exemplo, o turno de 29/12/2027 pertence ao bloco que termina em 31/12/2027. A próxima sugestão
começa em 01/01/2028. Os campos de data permitem outro intervalo. **Ajustar** modifica a proposta.
Confira o resultado em **Conferir por fora** antes de **Publicar**.

## Conferir mudanças de turno · S-082

Em **Mensagens e lembretes**, selecione **Aviso de alteração**. Edite a saudação e o encerramento,
mantendo `{mudancas}` no texto. Essa variável recebe as inclusões, trocas e dispensas da pessoa.
Confira a prévia e use **Salvar cadastro** para aplicar o texto e o interruptor. O teste do modelo
não altera a escala divulgada. Uma mensagem de dispensa informa o turno que deixou de valer.

Confira também as pessoas dos próximos dias sem WhatsApp no cadastro privado. Se alguém estiver
bloqueado, a falta do telefone não autoriza contato. O bloqueio continua valendo mesmo com número
cadastrado. A relação fica restrita à sessão privada.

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

## Operação e prova sem gravação

A origem HTTPS entrega a página e atende as rotas de acesso em /api/auth/ e de cadastro em /api/admin/.
O navegador recebe um cookie seguro de 30 dias, inacessível ao código da página. A sessão pode ser
revogada. Os pedidos de código têm limite e o navegador não escolhe o destinatário. A API verifica a
origem antes de ler dados. Os nomes dos arquivos públicos são limitados a pessoas.json, config.json e
blocos.json nas duas pastas públicas. A chave de publicação na VPS pertence só a este repositório.

A simulação da publicação exige dryRun verdadeiro e não envia o commit. A confirmação normal exige
decisão explícita do administrador. Nunca use uma publicação real para testar. Para restaurar a rota
e o serviço, consulte o procedimento no repositório privado escalas-apoio. O acesso antigo com túnel
é histórico, documentado no diário da S-081. O agendador dos avisos roda separadamente.
