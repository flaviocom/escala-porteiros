# Quantidade de pessoas por dia e turno

**SOL-20261229-131** — configuração para a próxima geração da escala.

## Como funciona

Na área **Gerar escala**, o campo **Pessoas necessárias por dia e turno** mostra cada linha da
malha com dia, turno, rótulo quando houver e quantidade de pessoas. Turnos no mesmo dia são editados
separadamente. O rascunho guarda as escolhas até o fim do dia em São Paulo e a publicação as
escreve em `config.json`, na capacidade da regra correspondente.

Atualização de 30/12/2026 (SOL-20261230-35): dias, turnos, recorrência e exceções por data também
passaram a ser editados na tela, na mesma seção. Ver [`RODIZIO_E_EXCECOES.md`](RODIZIO_E_EXCECOES.md).

## Valores preparados

| Combinação | Pessoas |
|---|---:|
| Domingo de manhã | 2 (era 3 até 30/12/2026 — [SOL-20261230-50](MOTOR_OTIMO.md)) |
| Domingo à noite | 3 |
| Quarta à noite | 2 |
| Sábado à noite | 2 |
| Ensaio no primeiro sábado à tarde | 2 |

## Simulação isolada de 2027

Foi simulada a geração de 01/01/2027 a 31/12/2027 usando a configuração local, 14 pessoas ativas,
o modo da área de gerar com oito versões e três candidatos, semente-base 2912, e as fronteiras
publicadas até dezembro de 2026.

O resultado coube em **220 turnos e 544 vagas**, alcançou piso de **7 dias** e a menor distância
observada, incluindo a fronteira de dezembro, também foi **7 dias**. O catálogo avaliou 17 regras,
sem falhas obrigatórias e com um aviso de qualidade Q4 por repetição de grupos. Das 75 formações
distintas, 32 apareceram três ou mais vezes. A conferência independente avaliou oito promessas e
não encontrou furos.
O bloco existente que cobre 2027 foi apenas lido. Esta simulação não o alterou nem publicou escala.

Na cobertura automatizada da alteração, **36/36 casos de geração** passaram. A prova de publicação
interceptada passou em **12/12 casos** após a integração com a confirmação de publicação, com cópias de configuração iguais, sem publicar uma escala.

## WhatsApp

O verificador de avisos usa as pessoas registradas em cada turno publicado. Ele não calcula
destinatários a partir de uma quantidade fixa por turno. A implantação já existente na VPS foi
comparada por leitura e os cinco arquivos de avisos relacionados conferiram com as versões
inspecionadas. Nenhum código de envio foi alterado nesta solicitação.
