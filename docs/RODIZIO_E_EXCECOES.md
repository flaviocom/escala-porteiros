# Rodízio por dia da semana, tela única da malha e exceções por data

> **Cadeia:** [`AGENTS.md`](../AGENTS.md) → [`ALGORITMO.md`](ALGORITMO.md) → **você está aqui** ·
> Vizinhos: [`VAGAS_POR_TURNO.md`](VAGAS_POR_TURNO.md) (a etapa anterior, só quantidades) ·
> [`GUIA_DO_ADMINISTRADOR.md`](GUIA_DO_ADMINISTRADOR.md) (como usar) ·
> [`AVISOS_WHATSAPP.md`](AVISOS_WHATSAPP.md) (avisos e testes)

**SOL-20261230-35 · DEC-20261230-17 (substitui a DEC-20261230-16) · S-085 · 30/12/2026.**

## O que foi medido antes

Na escala publicada de 2027, gerada antes desta entrega, `node scripts/medir-rodizio.mjs` mediu:

| Medida | Antes | Depois |
|---|---:|---:|
| Maior sequência de semanas seguidas do mesmo participante no mesmo dia da semana, contando dezembro/2026 | **27** (sábados) | **4** (domingos) |
| Participantes com 3 ou mais semanas seguidas no mesmo dia | 12 | 13 (todos com 3 ou 4) |
| Pessoas por turno: domingo manhã · domingo noite · quarta · sábado noite · Ensaio | 3 · 3 · 3 · 3 · 3 | 3 · 3 · 2 · 2 · 2 |
| Turnos e vagas de 01/01 a 31/12/2027 | 220 · 660 | 220 · 544 |
| Ensaio Local em 02/01/2027 · 16/01/2027 · 06/02/2027 | sim · não · sim | não · sim · sim |
| Piso de distância alcançado | 4 | 7 |
| Passado até 31/12/2026 comparado ao backup | — | idêntico, 183 turnos |

O Flavio tinha medido 7 quartas seguidas (16/12/2026 a 27/01/2027) e, de 23/08 a 06/12/2026, 15 das
suas 16 escalas em domingos. O gerador escolhia pelo total de turnos e pela distância desde a última
escala, e nunca olhava o dia da semana.

O piso de 4 semanas que restou vem da própria malha. O domingo tem 6 das cerca de 10 vagas da semana,
três pessoas não podem na quarta e o piso de 7 dias limita cada pessoa a uma escala por semana. Com
pesos 1, 2, 3, 4 e 6 o resultado foi o mesmo (4). Com peso 0, o gerador antigo, foi 5. O peso
escolhido é 2.

## O que mudou

1. **Tela única** em *Gerar escala* → **Dias, turnos e pessoas por turno**. Cada linha tem dia da
   semana, turno, repetição (toda semana, uma vez no mês na N-ésima ocorrência, ou a cada N dias desde
   uma data), rótulo e quantidade de pessoas. Dá para acrescentar e remover linhas. A configuração
   antiga foi migrada com os mesmos valores. Código em `src/admin/editor-malha.ts` e
   `src/admin/EditorDaMalha.tsx`.
2. **Exceções por data** na mesma tela: *Mover uma data*, *Cancelar uma data* e *Adicionar dia extra*.
   Elas ficam em `config.malhaPadrao.excecoes` e viajam gravadas em cada bloco, junto com a malha. Por
   isso valem em qualquer geração que inclua a data e o bloco pode ser refeito (`npm run refazer`). A
   aplicação está em `turnosDaData`, de `src/dominio/malha.ts`. Já vem cadastrada: Ensaio Local de
   janeiro/2027 movido de 02/01 para 16/01. Fevereiro em diante continua no 1º sábado.
3. **Continuidade pelo histórico**. `historicoPublicadoAntes` (`src/dominio/blocos.ts`) lê as datas
   publicadas das 26 semanas anteriores ao início, atravessando bloco, mês e ano. O gerador recebe essas
   datas em `historicoAnterior` e grava o que usou em `bloco.rodizio`.
4. **Rodízio por dia da semana como peso, sem trava** (`src/dominio/gerador.ts`, `PESO_RODIZIO_PADRAO`).
   Cada semana seguida no mesmo dia vale 2 turnos a mais de carga na escolha. Servir aquele dia acima
   da própria média soma meio ponto por escala. Ninguém sai da lista de elegíveis por causa disso: se
   faltar gente, a pessoa entra como antes e a Q3 mostra o aviso. Quem tem teto mensal fica fora do
   peso, pelo mesmo motivo que fica fora do índice de Jain. Com o peso, o ensaio de troca de elenco
   (`npm run ensaio`) mediu que a cota dessa pessoa deixava de ser aproveitada (6 de 8).
5. **Q3** passou a avisar sequências de 4 semanas seguidas ou mais no mesmo dia da semana, incluindo a
   transição do bloco anterior, além da regra de 70%. Continua sendo aviso, nunca reprovação.
6. **Estatísticas por dia da semana**. A aba pública *Estatísticas* ganhou a tabela *Por dia da semana*
   com período De/Até. A distribuição do administrador ganhou colunas por dia e a coluna *Seguidas*. As
   duas usam `distribuir` e `maiorSequenciaNoDia` de `src/dominio/estatisticas.ts`, a mesma régua da Q3.
7. **Cadastro de telefones à vista**. O botão **Cadastro e telefones** fica fixo no cabeçalho do
   administrador. Ele leva à lista **Cadastro dos irmãos**, agora a primeira seção da aba, com ID
   (automático), nome na escala, nome completo, como gostaria de ser chamado e telefone. Os telefones
   continuam só no cadastro privado da VPS.
8. **O Flavio também é porteiro**. A ficha `flavio` recebeu o telefone final 2614 no cadastro privado
   e recebe véspera, resumo semanal e avisos de alteração como os demais. O modo de teste continua
   recusando qualquer destino que seja telefone de outra pessoa da escala. Só a ficha declarada em
   `TESTE_DESTINO_PESSOA_ID`, no `.env` privado, pode coincidir com o número de teste.
9. **Avisos na VPS** (`scripts/vps/disparo.py`). Toda mensagem de teste começa com
   *"TESTE — esta é uma mensagem de teste. Você pode desconsiderar."*. Existe o cenário de teste
   `cancelamento`. No fluxo real, um turno que deixa de existir (data cancelada ou movida) é anunciado
   como *"Este turno foi cancelado"*, e a conferência de cobertura aceita as exceções da malha. Também
   existe o comando `--absorver-publicacao --confirmo ABSORVER`, explicado abaixo.

## Por que a publicação não avisou os outros porteiros

A regeneração muda 01 a 03/01/2027, dentro da semana já informada no resumo de segunda. O aviso de
alteração mandaria mensagem a quem mudou. A ordem do dono foi que, nesta entrega, o único destinatário
seria o 2614. O caminho seguido foi este:

1. envio geral desligado antes do merge;
2. publicação;
3. `disparo.py --absorver-publicacao --rotulo SOL-20261230-35 --confirmo ABSORVER`, que grava a escala
   nova como já conhecida, sem enviar. O evento `absorvido` não leva telefone, nome nem texto;
4. passada de ensaio sem nenhum aviso de alteração;
5. os quatro testes ao 2614;
6. envio geral religado.

Véspera e resumo semanal seguem nos horários de sempre e já trazem a escala nova.

## Como o administrador usa

Ver [`GUIA_DO_ADMINISTRADOR.md`](GUIA_DO_ADMINISTRADOR.md), seções *Cadastrar ou editar um irmão* e
*Dias, turnos e exceções*.

## Provas

- Testes novos: `src/dominio/rodizio-e-excecoes.test.ts` (quantidade em qualquer slot; mover,
  cancelar e dia extra; continuidade entre blocos; redução de sequências; geração com poucos
  participantes; Q3 com sequência vinda do bloco anterior; estatística por dia),
  `src/admin/editor-malha.test.ts` (tela única, migração, rascunho, ID automático) e
  `scripts/vps/test_sol35.py` (Flávio recebendo véspera e resumo semanal; os quatro testes só ao 2614
  com o aviso explícito e sem repetir na retomada; cancelamento; absorção; exceção na cobertura).
- Medição antes e depois: `node scripts/medir-rodizio.mjs --backup <blocos-antes.json>`.
- Backup da escala anterior: commit `8e0bd98` (`public/dados/blocos.json`) e cópia no repositório
  privado de apoio.
- Provas ao vivo (merge, deploy, envios de teste e fila): [diário de 30/12](historico/SOLICITACOES/2026-12-30.md)
  e, com os identificadores das mensagens, o repositório privado de apoio.

## Pendências declaradas

- O piso de 4 semanas seguidas aos domingos é estrutural nesta malha (ver acima). Para reduzir mais,
  seria preciso mudar a quantidade aos domingos, o elenco ou o piso. Essa decisão é do dono e não foi
  tomada aqui.
- A repetição de grupos (Q4) continua só medida, como antes.
