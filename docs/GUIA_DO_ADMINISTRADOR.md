# Guia do administrador da escala

Abra [porteiros.charmway.com.br](https://porteiros.charmway.com.br/) no PC ou no celular.
No computador, o ícone **Escala dos porteiros** da área de trabalho leva ao mesmo lugar. O link
antigo do github.io com `#/admin` também leva para lá sozinho. Na própria tela, abra **Ajuda rápida**.

## Entrar

1. Toque em **Enviar código pelo WhatsApp**. O código vai apenas ao WhatsApp do responsável.
2. Digite os seis números em **Código recebido** e toque em **Entrar**. O código vale cinco minutos e só funciona uma vez.
3. Nesse navegador, a entrada vale por até 30 dias. Use **Sair** (canto de cima) em aparelho compartilhado. Em outro aparelho, peça um novo código.
4. Se o código não chegar, toque em **Enviar outro código**. Depois de três pedidos em 15 minutos, aguarde um pouco.

## Cadastrar ou editar um irmão

Toque em **Cadastro e telefones**, no alto da tela (computador e celular). A lista **Cadastro dos irmãos**
é a primeira coisa da aba **Irmãos e lembretes** e mostra, de cada um, **ID** (gerado automaticamente),
**Nome na escala**, **Nome completo**, **Como gostaria de ser chamado** e **Telefone**.

1. Procure a pessoa na lista antes de incluir alguém.
2. Para incluir: toque em **Cadastrar irmão** e preencha **Nome na escala** (o que aparece no site), **Nome completo**, **Como gostaria de ser chamado** e **Telefone** com DDD.
   Se a pessoa já aparece na escala publicada mas ainda não tem ficha, escolha o nome em **Vincular pessoa já cadastrada**.
3. Para corrigir o telefone ou o nome, edite a própria ficha.
4. **Desativar** tira a pessoa das próximas escalas e conserva o histórico. Quem ainda não tem telefone pode ficar desativado até você ter o número. **Bloquear avisos** impede mensagens sem tirar a pessoa da escala.
5. Toque em **Salvar cadastro** e aguarde «Alterações salvas na VPS». O telefone fica só no cadastro protegido, nunca no site.
6. Os dias e turnos em que cada um pode servir ficam logo abaixo, em **Dias e turnos de cada um**.
7. Nome novo, nome corrigido ou desativação só aparecem no site depois de **Publicar** (veja abaixo). Mudar só telefone ou lembretes termina no **Salvar cadastro**.

## Trocar alguém num dia

1. Em **Gerar escala**, gere a proposta do período (veja abaixo).
2. Abra **Ajustar**. Filtre pela data ou pelo nome, toque em quem sai e escolha o substituto disponível. Se o nome estiver desabilitado, leia o motivo. **Desfazer tudo** desfaz as trocas.
3. Confira em **Conferir por fora** e publique.

**Cuidado com um dia já divulgado.** Gerar outra distribuição para um intervalo já publicado pode
mudar outras pessoas. Confira o período inteiro antes de publicar.

## Gerar e publicar uma nova escala

1. Em **Gerar escala**, a faixa azul explica a data sugerida: o dia seguinte ao fim do último período publicado (hoje, 01/01/2028). Confira **De** e **Até**; se quiser outro intervalo, mude as datas.
2. Toque em **Gerar escala** e confira o resultado. **Ajustar** troca pessoas; **Conferir por fora** refaz a conferência de forma independente.
3. Abra **Publicar** e confira datas e nomes.
4. **Testar publicação** confere tudo e a permissão de gravar, sem mudar o site e sem enviar avisos.
5. **Publicar** pede confirmação. Ao confirmar, o site é atualizado em cerca de um minuto e os irmãos afetados podem receber o aviso de alteração. Confira depois em **Ver o site**.

### Como o sistema escolhe a escala (desde 30/12/2026)

A cada **Gerar escala**, o sistema monta 24 versões, melhora a melhor delas com trocas que respeitam
todas as regras e mostra a melhor nesta ordem: regras obrigatórias, maior distância entre escalas,
carga equilibrada, menos repetição de dia da semana e menos repetição de dupla ou trio. Para
01/01 a 31/03/2027 leva menos de 1 segundo; o ano inteiro de 2027, cerca de 2 segundos, com a carga equilibrada também mês a mês (no máximo 1 turno de diferença). **Não gostei** traz outra combinação pela mesma ordem.
Se aparecer o aviso de rascunho descartado, a configuração oficial mudou e o painel já está com a
nova. Detalhe e medições em [Motor otimizado](MOTOR_OTIMO.md).

## Dias, turnos e exceções

Em **Gerar escala**, a seção **Dias, turnos e pessoas por turno** reúne tudo:

1. Cada linha tem **Dia da semana**, **Turno**, **Repete** (toda semana, só uma vez no mês ou a cada N
   dias), **Rótulo** e **Pessoas**. **Adicionar dia e turno** cria uma linha; **Remover** tira.
2. Em **Exceções por data**, **Mover uma data** leva uma ocorrência para outro dia (mesmo turno e
   quantidade), **Cancelar uma data** tira os turnos daquele dia e **Adicionar dia extra** cria um
   turno avulso com a quantidade que você quiser. A repetição segue normal nas outras datas.
3. Tudo vale na próxima geração e fica gravado ao **Publicar**. A escala publicada não muda sozinha.

O gerador evita deixar a mesma pessoa várias semanas seguidas no mesmo dia, mas completa a escala se
faltar gente. Em **Validação** (Q3) e na distribuição (coluna **Seguidas**) aparecem as repetições.
Detalhes em [Rodízio e exceções](RODIZIO_E_EXCECOES.md).

## Divulgação da escala no grupo

Em **Irmãos e lembretes**, o cartão **Divulgação no grupo** mostra até que mês a escala já foi
divulgada e quando sai a próxima. A imagem do mês vai ao grupo da portaria no último dia do mês
anterior, às 18h. Na véspera, às 18h, a prévia chega ao seu WhatsApp. Se você não fizer nada, ela sai.

- Para segurar um mês, toque em **Não enviar este mês** ou responda **CANCELAR** à prévia. Para
  voltar atrás, use **Reativar envio**.
- Se você mesmo postou a escala, escolha o mês em **Marcar divulgado até** e toque em **Gravar
  marcador**.
- Depois do envio, fixe a mensagem no grupo: toque e segure a imagem e escolha **Fixar**.
- Mudança num mês já divulgado avisa só quem foi afetado. Num mês ainda não divulgado, ninguém recebe
  aviso. Se a Santa Ceia mudar ou mais de 5 datas mudarem, o mês volta ao grupo como **ATUALIZADA**,
  com prévia antes.

Detalhes em [Avisos no WhatsApp § R8](AVISOS_WHATSAPP.md).

## Mexer nos lembretes

Em **Irmãos e lembretes**, procure **Mensagens e lembretes**. Escolha **Resumo semanal**,
**Lembrete de véspera** ou **Aviso de alteração**. Confira **Ligado** ou **Desligado**, o
**Horário** quando disponível e o **Modelo da mensagem**. Veja a prévia e toque em
**Salvar cadastro**. Em **Prévia individual de todos**, **Gerar prévias** mostra a mensagem de cada
um sem enviar nada. O horário segue São Paulo.

[Detalhes de operação](telas/ESCALAS_PRIVADAS.md) · [Como funcionam os avisos](AVISOS_WHATSAPP.md)
