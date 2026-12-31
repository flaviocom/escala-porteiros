# Motor otimizado, regra do Elson e novas quantidades por slot

> **SOL-20261230-50** · decisão **DEC-20261230-21** (aprovada pelo Flavio às 21:03 de 30/12/2026, em
> São Paulo), que complementa a DEC-20261230-17 ([rodízio e exceções](RODIZIO_E_EXCECOES.md)).
> Registrado em 30/12/2026. Fuso: America/São_Paulo.

## Em uma frase

A escala que o Flavio vai gerar de 01/01 a 31/03/2027 passa a evitar a mesma dupla junta e o mesmo dia
da semana repetido, sem perder distanciamento nem equilíbrio. Nos mesmos dados, os avisos de dia da
semana caíram de 7 para 2, os de companhia de 2 para 0, a maior sequência no mesmo dia de 8 para 4
semanas, e a dupla mais repetida de 8 para 2 vezes.

## 🔴 Versão 3 — todas as sequências contam (SOL-20261230-51, R1/R2 do terceiro crítico)

> Registrado em 31/12/2026 (SP). Substitui a versão 2 na conta das sequências. Está no ar. Nada foi
> publicado na escala e nenhum WhatsApp foi enviado.

**O que estava errado (R1).** O terceiro crítico independente conferiu 2027 com um script próprio, sem
usar o nosso código, e deu *aprovada com ressalvas, 7/10*. Regras duras: zero violações. Mas a versão 2
tinha **5 sequências novas de 4 domingos seguidos dentro de 2027**:

- Lucas: 23/05 a 13/06 e 31/10 a 21/11;
- Luíz Cezar: 18/07 a 08/08, 10/10 a 31/10 e 21/11 a 12/12.

Ninguém via, porque a regra Q3 (`regras.ts`), a métrica da tabela e o custo da busca local contavam só a
**pior** sequência de cada pessoa. Os dois já tinham uma de 4 vinda do fim de 2026 (nomes e datas no bloco
gerado abaixo), então mais quatro domingos seguidos para eles não custavam nada a mais. A busca descobriu isso e concentrou neles
as repetições que o placar não via.

**O que mudou.**

| Onde | Antes | Agora |
|---|---|---|
| Régua ([`estatisticas.ts`](../src/dominio/estatisticas.ts)) | `maiorSequenciaNoDia` devolvia só a maior | `sequenciasNoDia` devolve **todas**; a maior é um resumo dela |
| Regra Q3 ([`regras.ts`](../src/dominio/regras.ts)) | 1 aviso por pessoa (a pior sequência) | **1 aviso por sequência de 4+**, marcando a que começou antes do período; a medida mostra o total de 4+ (criadas e herdadas) e de 3 |
| Busca local ([`otimizador.ts`](../src/dominio/otimizador.ts), versão 3) | custo de Q3 = 1 aviso por pessoa + semanas além de 4 da pior | **cada sequência de 4+** paga o aviso inteiro e as semanas além de 4; peso do par de 60 para 150 |
| Métrica anual ([`metricas-anuais.ts`](../src/dominio/metricas-anuais.ts)) | `sequencias4mais` sem separar | `sequencias4maisCriadas` e `sequencias4maisHerdadas` |
| Aba Distribuição (área do administrador) | coluna «Seguidas» (a maior) | mais «4+ sem.» e «3 sem.», contando todas as vezes de cada pessoa |
| Placar de comparação | maior sequência | mais «sequências de 4+ (todas)» e «de 3 (todas)» |

Continua sendo **preferência, não trava dura**: o motor evita, mas completa a escala se faltar gente.

**Prova de mordida** ([`motor-anual.test.ts`](../src/dominio/motor-anual.test.ts)):

- **INFRATOR** — a escala exata da versão 2 (guardada em
  [`fixtures/escala-2027-motor-00ef5ef.json`](../src/dominio/fixtures/escala-2027-motor-00ef5ef.json)):
  a régua nova vê as 5 sequências criadas, e a Q3 dá 7 avisos (5 criadas + 2 herdadas). A régua antiga
  dizia "2 pessoas".
- **CONTROLE** — o motor atual, pelo caminho do botão: 0 sequências de 4+ criadas em 2027.
- Mutante medido: voltando o custo da busca a "só a pior", o CONTROLE reprova com **5** criadas — as
  mesmas 5 do crítico.

<!-- AUTO-INICIO: fatos-do-motor (gerado por `npm run doc:motor`; não edite à mão) -->

**Resultado — 01/01 a 31/12/2027, pelo botão «Gerar escala» (24 versões, semente 1, juiz = aba Conferir).**
Este bloco é GERADO pela escala de referência; o teste `fatos-do-motor.test.ts` reprova no CI se ele
ficar diferente do que o motor produz. As duas colunas CP-SAT são a única parte citada (fonte externa,
o script dos críticos); as colunas «Versão 2» e «Versão 3» são medidas.

- **Sequências de 4+ semanas herdadas de dezembro (versão 3):** Lucas (4 semanas, 13/12 a 03/01); Luíz Cezar (4 semanas, 13/12 a 03/01).
- **Sequências de 4+ semanas criadas em 2027 (versão 3):** nenhuma.
- **Sequências de 4+ semanas criadas em 2027 pela versão 2 (00ef5ef):** Lucas (4 semanas, 23/05 a 13/06); Lucas (4 semanas, 31/10 a 21/11); Luíz Cezar (4 semanas, 18/07 a 08/08); Luíz Cezar (4 semanas, 10/10 a 31/10); Luíz Cezar (4 semanas, 21/11 a 12/12).
- **A escala de 2027 publicada em `blocos.json`** é, turno a turno, esta escala de referência.

| Métrica | CP-SAT crítico 2 | CP-SAT crítico 3 | Versão 2 (00ef5ef) | **Versão 3** |
|---|---|---|---|---|
| Violações de regra dura | 0 | 0 | 0 | **0** |
| Piso de dias entre turnos (com dezembro) | 7 | 7 | 7 | **7** |
| Carga anual sem teto · Jain | 38–39 · 0,9999 | 38–39 · 0,9999 | 38–39 · 0,9999 | **38–39 · 0,9999** |
| Meses com diferença de carga 2+ | 0 | 0 | 0 | **0** |
| Sequências de 4+ semanas **criadas em 2027** | 0 | 0 | 5 | **0** |
| Sequências de 4+ herdadas de dezembro | 2 | 2 | 2 | **2** |
| Sequências de 3 semanas (todas) | 1 | 4 | 1 | **1** |
| Avisos Q3 / Q4 (régua nova) | 2 / 10 | 2 / 10 | 7 / 10 | **2 / 10** |
| Par mais repetido | 5 | 4 | 5 | **4** |
| Pares juntos 5+ vezes | 3 | 0 | 1 | **0** |
| Dupla exata / trio exato mais repetidos | 3 / 2 | 3 / 2 | 3 / 2 | **3 / 2** |
| Formações exatas repetidas 3+ vezes | 38 | 40 | 37 | **37** |
| Elson junto com Adilson | 4 | 3 | 4 | **3** |
| Intervalos de exatamente 7 dias | 117 | 120 | 117 | **103** |
| Média de dias entre turnos | 10,37 | 10,35 | 10,35 | **10,34** |
| Maior intervalo sem teto · Elson · Adilson | 20 · 21 · 56 | 17 · 21 · 56 | 18 · 28 · 56 | **18 · 28 · 49** |
| Elson | 24 | 24 | 24, 2 por mês, só domingo à noite | **24, 2 por mês, só domingo à noite** |

<!-- AUTO-FIM: fatos-do-motor -->

**Onde a versão 3 NÃO vence o CP-SAT do terceiro crítico** (dito sem enfeite): maior intervalo sem teto
18 contra 17 dias, maior intervalo do Elson 28 contra 21, média 10,34 contra 10,35. Nas demais, empata
ou vence. De 01/01 a 31/03/2027: Q3 com os 2 avisos herdados, Q4 0, par máximo 3, piso 7.

**Calibração do peso do par** (2027, semente 1; o resto igual):

| Peso | Intervalos de 7 dias | Pares 5+ | Par máximo | Meses 2+ |
|---|---|---|---|---|
| 60 (versão 2) | 104 | 2 | 5 | 0 |
| 120 | 108 | 1 | 5 | 0 |
| **150 (escolhido)** | **103** | **0** | **4** | **0** |
| `par5` 60 mil (em vez de subir o quadrado) | 122 | 1 | 5 | **1** |
| `intervalo7` 15 mil | 132 | 0 | 4 | 0 |

⚠️ **Variação entre sementes** — «Não gostei / gerar outra» troca a semente da busca. Com o peso 150, as
sementes 1 a 4 deram **0 sequências de 4+ criadas em todas** e 0 meses desequilibrados, mas os pares
5+ variaram de 0 a 3 (sementes 1 a 4: 0, 1, 3, 1). A trava de pares do teste vale para a semente 1,
que é a do primeiro clique.

**Tempo.** Mesma máquina, mesma hora: main 00ef5ef 1,64–1,75 s, versão 3 1,83–1,93 s (no Node,
isolado, como no navegador). Os ~150 ms a mais estão todos na busca local. Cortar sorteios para
compensar piorou os pares (1.800 por vaga: 2 pares 5+), então ficou a qualidade. Na suíte inteira em
paralelo o ano leva 2,7 s; o limite desse teste foi de 2,5 para 3 s, com o motivo escrito no teste.

## 🔴 Versão 2 — o ano inteiro de 2027 (SOL-20261230-51 · DEC-20261230-22)

> Registrado em 30/12/2026, 23:50 SP. Substitui, na busca local, a versão 1 descrita mais abaixo. Construção
> gulosa, peso de companhia, 24 versões e regras duras continuam como estavam.

**O que o Flavio pediu.** Liberar a escala de 01/01 a 31/12/2027 no mesmo dia, no padrão internacional.
O crítico independente gerou o ano com a versão 1 e comparou com uma escala de referência que ele fez
num solver CP-SAT (OR-Tools 9.15). Regras duras: zero violações nas duas. Nas preferências, a versão 1
perdia em tudo — em 9 dos 12 meses alguém fazia 2 turnos e outro 4.

**Por que perdia (medido).**

1. A carga só era equilibrada no **ano**. Nada impedia 2 turnos num mês e 4 no seguinte.
2. A descida lexicográfica parava no primeiro ótimo local. Uma troca que reduzia pares mas criava uma
   sequência de 3 semanas nunca era aceita, nem como passo intermediário.
3. O teto de avaliações (vagas × 400) acabava antes de terminar uma passada inteira em 12 meses.

**O que mudou no código.**

| Onde | Versão 1 | Versão 2 |
|---|---|---|
| Critério ([`otimizador.ts`](../src/dominio/otimizador.ts)) | lexicográfico: carga → Q3 → Q4 → desempate | carga **anual** primeiro (nunca piora); depois um **custo único** inteiro, com pesos em ordem de prioridade (`PESOS`) |
| Carga mensal | não existia | **objetivo explícito**: cada turno de diferença além de 1 num mês custa 1.000.000, mais o quadrado da carga mensal |
| Sequências | só o aviso de 4+ semanas | também cada sequência de **3** semanas no mesmo dia (80.000) e cada intervalo de **exatamente 7 dias** (22.000) |
| Companhia | maior par e maior formação | quadrado dos encontros de cada par, mais pena a partir do 5º encontro; formação exata a partir da 3ª e da 4ª repetição |
| Busca | descida por primeira melhora | **aceitação por limiar** (*threshold accepting*, Dueck e Scheuer, 1990): sorteia trocas válidas e aceita piorar até um limiar que cai em linha reta de 60.000 a zero; depois, a mesma descida da versão 1 termina o polimento |
| Sorteio das trocas | — | **dirigido**: o outro turno é sorteado só entre as datas em que a pessoa cabe, respeitando o piso. O sorteio cego acertava 4% das vezes |
| Movimentos | até vagas × 400 avaliações | 2.000 por vaga, com mínimo de 500 mil sorteios |
| Versões otimizadas | as 6 melhores | **a melhor**, com a semente do clique. Uma busca longa vence seis curtas |
| Estado interno | chaves em texto | índices inteiros, 30 µs para cerca de 1,4 µs por avaliação |
| Datas ([`datas.ts`](../src/dominio/datas.ts)) | `diferencaEmDias` e `diaDaSemana` desmontavam o texto a cada chamada | cache com o **mesmo valor**: 24 construções de 12 meses caíram de 0,8 s para 0,2 s |

**O que não mudou.** As regras duras continuam garantidas por construção. Uma troca só acontece se
quem entra pode assumir o turno: dia, turno, ausência, teto mensal com o que já está publicado e mesmo
dia. O espaçamento também precisa continuar no piso ou acima, contando dezembro e a fronteira da frente.
Cada vaga mantém sua quantidade, e o elenco e a Santa Ceia ficam iguais.

O resultado continua **determinístico** em qualquer navegador. O sorteio é semeado com `mulberry32`, que
usa só `Math.imul`, e todo custo é inteiro. O limiar usa só soma e divisão. Nada depende de
`Math.exp`/`Math.log`, cujo último bit pode variar entre motores. O bloco grava `iteracoes`, `semente`
e `limiarInicial` em `otimizacao` (versão 2) para o `npm run refazer`. Nenhum bloco publicado foi feito
pela versão 1, então nada no ar deixa de ser reproduzível.

### Provas — 01/01 a 31/12/2027, pelo caminho do botão «Gerar escala»

Mesma chamada da tela (`gerarVariasVersoes`, 24 versões, semente 1, juiz = aba Conferir), histórico
real de dezembro/2026. As quatro colunas usam a **mesma régua**
([`metricas-anuais.ts`](../src/dominio/metricas-anuais.ts)), que reproduz os números do conferidor do
crítico.

| Métrica | Antigo (37df4ce) | Versão 1 (b192154) | CP-SAT do crítico | **Versão 2** |
|---|---|---|---|---|
| Violações de regra dura | 0 | 0 | 0 | **0** |
| Piso de dias entre turnos (com dezembro) | 7 | 7 | 7 | **7** |
| Carga anual sem teto | 38–39 | 38–39 | 38–39 | **38–39** |
| Índice de Jain (sem teto) | 0,9999 | 0,9999 | 0,9999 | **0,9999** |
| Meses com diferença de carga 2+ | 0 | 9 | 0 | **0** |
| Pessoas com 3 semanas seguidas no mesmo dia | 4 | 10 | 1 | **1** |
| Pessoas cuja PIOR sequência tem 4+ semanas ⚠️ ver R1 abaixo | 2 | 2 | 2 | **2** |
| Pares juntos 5+ vezes | 31 | 25 | 3 | **1** |
| Par mais repetido | 12 | 7 | 5 | **5** |
| Dupla exata mais repetida | 8 | 6 | 3 | **3** |
| Elson junto com Adilson | 12 | 7 | 4 | **4** |
| Intervalos de exatamente 7 dias | 113 | 169 | 117 | **117** |
| Maior intervalo (sem teto) | 14 | 21 | 20 | **18** |
| Elson | 24, domingo à noite | 24 | 24 | **24, 2 por mês, só domingo à noite** |
| Tempo (Node, esta máquina) | — | 1,8 s | — | **1,6 s** |

> 🔴 **Correção de 31/12/2026 (R2 do terceiro crítico).** Esta tabela dizia que a versão 2 "empata ou
> vence a referência em todas as métricas" e que as pessoas com 4+ semanas eram "todas vindas de
> dezembro". **As duas frases eram falsas.** O número 2 estava certo, mas contava PESSOAS pela pior
> sequência de cada uma: além das 2 sequências herdadas de dezembro, a versão 2 criava **5 sequências
> novas de 4 domingos seguidos dentro de 2027** (Lucas: 23/05–13/06 e 31/10–21/11; Luíz Cezar:
> 18/07–08/08, 10/10–31/10 e 21/11–12/12), que nem esta tabela, nem a Q3, nem a busca enxergavam. O
> CP-SAT não tinha nenhuma. Ver a seção **Versão 3** abaixo — é a que está no ar.

Nas métricas desta tabela, a versão 2 empata ou vence a referência, e fica abaixo dela em pares 5+ e
no maior intervalo; mas não vence na métrica que a tabela não tinha (sequências de 4+ criadas no ano). A janela de 01/01 a 31/03/2027 continua dentro das travas da versão 1: 2 avisos
de Q3, ambos herdados de dezembro, 0 de Q4, par máximo 3 e piso 7. O ano leva 1,6 s, e o trimestre,
0,5 s.

**Prova de mordida.** O teste [`motor-anual.test.ts`](../src/dominio/motor-anual.test.ts) roda as
mesmas 24 versões **sem** a busca local, e a trava REPROVA (meses desequilibrados > 0). Com a busca,
passa em todas as métricas. Para conferir os pesos, zerei cada um no código e medi:

- sem o peso mensal: **7 meses** com diferença 2+;
- sem o peso de 7 dias: **155 intervalos** de exatamente 7 dias.

Com cada peso de volta, os números voltaram a 0 e 117.

**Calibração.** Os pesos foram medidos em 6 sementes, cada uma com 1 milhão de sorteios. Com os pesos
finais, todas as 6 ficaram dentro das 7 travas do CP-SAT. Cada combinação anterior testada deixava
pelo menos uma trava aberta em alguma semente. Com 246 mil sorteios no trimestre, sobrava um 3º aviso
de Q3, e daí vem o mínimo de 500 mil.

**O que segue com aviso.** No ano, a regra Q4 mostra 10 avisos (o teto de mensagens), igual nas quatro
colunas. Num ano há 168 turnos de dupla para 91 pares possíveis, e o limiar de 3 repetições não muda
com o período. Os 2 avisos de Q3 vêm de dezembro: duas pessoas que serviram nos domingos 13, 20 e
27/12 voltam no domingo 03/01, a 4ª semana seguida (quem são, na escala no ar, está no bloco gerado da
seção Versão 3). Esse domingo pede 5 pessoas, e o piso de 7 dias limita
quem pode; o CP-SAT do crítico também ficou com 2.

## O que mudou

| Onde | Antes | Agora |
|---|---|---|
| Elson ([`pessoas.json`](dados/pessoas.json)) | qualquer dia menos quarta | **só domingo, só à noite, no máximo 2 por mês** |
| Domingo de manhã ([`config.json`](dados/config.json)) | 3 pessoas | **2 pessoas** |
| Domingo à noite · quarta · sábado à noite · Ensaio Local | 3 · 2 · 2 · 2 | sem mudança (já estavam assim) |
| Ensaio Local de janeiro/2027 | movido de 02/01 para 16/01 | sem mudança. Nos outros meses continua no 1º sábado |
| Companhia na geração | só medida (regra Q4), nunca perseguida | **peso de preferência** em pares e formações, com o histórico real do último trimestre |
| Versões por clique | 8 | **24**, com três tamanhos de lista de sorteio (3, 4 e 2) |
| Depois de construir | nada | **busca local**: trocas válidas entre turnos e substituições que estreitam a carga |
| Escolha da melhor versão | piso → índice de Jain | **regras duras → piso → carga e Jain → Q3 → Q4** (cascata) |
| Rascunho do painel | valia o dia inteiro | descartado quando a configuração oficial muda |
| Conferência da escala publicada (aba Validação do site, auditoria, `refazer`) | com o cadastro de hoje | com as restrições que valiam quando o bloco foi gerado: a regra anterior do Elson fica em `restricoes.anteriores` com a data `2026-12-30` |
| Aviso interno do painel sobre números e tratamento | mandava abrir a aba antiga «Escalas privadas» | aponta o botão **Cadastro e telefones**, no alto da tela |
| Bloco gerado | sem as restrições usadas | grava as restrições, a companhia e a busca local, para ser refeito byte a byte |

**A escala publicada não mudou.** O arquivo [`blocos.json`](dados/blocos.json) é o mesmo, byte a byte,
no repositório e no site. A nova configuração vale para as próximas gerações.

## Por que mudou

O diagnóstico da simulação de 30/12/2026 (01/01 a 31/03/2027, com o Elson e os novos slots):

- todas as regras duras aprovadas, 55 turnos, 123 vagas, piso de 7 dias, carga entre 9 e 10;
- mas a variedade de companhia só existia no relatório. Carlos Henrique e Leandro caíram juntos 5 vezes
  como dupla exata e 8 contando trios;
- o painel gerava 8 versões e escolhia só pelo piso e pela carga. A escolhida tinha 7 avisos de Q3 e
  2 de Q4, enquanto havia alternativas com o mesmo piso e a mesma carga com 3 avisos de Q3 e 1 de Q4.

O Flavio pediu um motor no padrão internacional de *rostering* (montagem de escalas de plantão):
construção gulosa com sorteio (GRASP), seguida de busca local que nunca quebra uma regra dura, e uma
escolha em cascata, sem notas ponderadas, para que nenhum critério compense outro mais importante.

## Como o motor funciona agora

1. **Construção** ([`gerador.ts`](../src/dominio/gerador.ts)). Para cada turno, em ordem de data, os
   elegíveis são ordenados pela carga, pelo rodízio do dia da semana e, desde agora, pela
   **companhia**: cada vez que o candidato já dividiu turno com quem já entrou vale 1 turno a mais de
   carga, e repetir a formação exata vale o dobro. Os pares do último trimestre publicado entram com
   metade do peso (`companhiaPublicadaAntes`, em [`blocos.ts`](../src/dominio/blocos.ts)). É
   preferência, nunca trava: ninguém sai da lista de elegíveis por causa dela.
2. **24 versões.** A primeira é o guloso puro; as outras sorteiam entre os 3, 4 ou 2 melhores, com
   semente gravada.
3. **Busca local** ([`otimizador.ts`](../src/dominio/otimizador.ts)) — *versão 1; desde a SOL-20261230-51
   é a versão 2 descrita acima, na melhor versão de piso máximo* —, nas 6 versões de piso máximo
   que já saem na frente. Duas vizinhanças:
   - **troca** (2-opt) de duas pessoas entre turnos a até 35 dias: a carga de todos fica igual;
   - **substituição** entre duas pessoas sem teto, de quem tem mais para quem tem menos.
   Cada movimento só acontece se quem entra pode assumir o turno (dia, turno, ausência, teto mensal
   somando o que já está publicado, mesmo dia) e se o seu espaçamento continua igual ou maior que o
   piso, contando as fronteiras de trás e da frente. Quantidade, elenco e Santa Ceia não mudam. Ela
   aceita só o que melhora a régua e para sozinha quando nada mais melhora.
4. **Escolha em cascata** (`gerarVariasVersoes`): (1) todas as regras duras aprovadas, com o mesmo
   juiz da aba Conferir; (2) maior piso; (3) menor diferença de carga e maior índice de Jain; (4) menos
   avisos de Q3 e menor sequência no mesmo dia da semana; (5) menos avisos de Q4 e menor repetição de
   dupla e de trio.

Tudo é **determinístico**: o teto da busca é uma contagem de movimentos, nunca o relógio. A mesma
entrada e a mesma semente dão a mesma escala em qualquer máquina, e `npm run refazer` confere isso
contra o que está publicado.

## Provas — antes e depois

Mesmas condições nos dois motores: Elson e novos slots, histórico real de dezembro/2026 lido de
`blocos.json`, a escala de abril/2027 em diante como fronteira da frente. O motor antigo é o de
`origin/main` em 37df4ce (8 versões, sem companhia, sem busca local, escolha por piso e Jain).
Reproduzível por `src/dominio/motor-otimo.test.ts`.

| Métrica (01/01 a 31/03/2027) | Motor antigo | Motor novo |
|---|---|---|
| Violações de D1 a D12 | 0 (12 de 12 aprovadas) | 0 (12 de 12 aprovadas) |
| Elson | 03/01, 24/01, 07/02, 14/02, 14/03 e 28/03, todos domingo à noite | 03/01, 10/01, 07/02, 14/02, 07/03 e 14/03, todos domingo à noite (2 por mês, a cota inteira) |
| Turnos e vagas | 55 turnos, 123 vagas | 55 turnos, 123 vagas |
| Avisos de Q3 (dia da semana) | **7** | **2** |
| Maior sequência no mesmo dia da semana | 8 semanas (Luiz Felipe, domingos) | 4 semanas |
| Avisos de Q4 (formação repetida 3+ vezes) | **2** | **0** |
| Mesmo par em qualquer turno, no máximo | **8** (Carlos Henrique + Leandro) | **2** (Leandro + Williams) |
| Mesma dupla exata, no máximo | 5 (Carlos Henrique + Leandro) | 1 |
| Mesmo trio exato, no máximo | 2 (Carlos Henrique + Isac + Leandro) | 1 |
| Piso mínimo, contando dezembro | 7 dias | 7 dias |
| Distância média entre escalas | 10,2 dias | 10,3 dias |
| Carga dos 11 sem teto | 9 a 10 (diferença 1) | 9 a 10 (diferença 1) |
| Índice de Jain | 0,9973 | 0,9973 (o máximo possível para esse total de vagas) |
| Carga de quem tem teto | Adilson 3, Elson 6, Williams 9 | Adilson 3, Elson 6, Williams 9 |
| Tempo de geração (Node, esta máquina) | 0,2 s | 0,8 s |

**Prévia pelo caminho do botão (30/12/2026, 22:20 SP).** A mesma chamada que o botão «Gerar escala» faz
(`gerarVariasVersoes`, 24 versões, semente 1, juiz = validação da aba Conferir), contra o código REAL de
37df4ce extraído do git (não uma imitação), deu os mesmos números da tabela acima: antigo 7 Q3, 2 Q4,
par 8, dupla 5; novo 2 Q3, 0 Q4, par 2, dupla 1; piso 7 e zero violação dura nos dois. A prévia não
foi publicada.

**Comparação com a simulação anterior.** Entre as 530 versões distintas que a simulação de 30/12 gerou,
a melhor com piso 7 e diferença de carga 1 tinha 3 avisos de Q3, 1 de Q4, sequência de 5 semanas e par
repetido 4 vezes; as que chegavam a 2 avisos de Q3 tinham diferença de carga 3. O motor novo, numa
única geração, chega a 2 avisos de Q3, 0 de Q4, sequência de 4 e par repetido 2 vezes, com diferença 1.

**Tempo por período** (mesma máquina, com a validação completa da escolhida): 1 mês 0,2 s · 3 meses
0,8 s · 6 meses 1,5 s · 12 meses 1,7 s. O primeiro rascunho do motor novo levava 12 s em 12 meses; o
corte nas 6 melhores versões, os contadores incrementais e o cache de datas trouxeram para 1,7 s.

**Prova de mordida.** O teste reproduz o diagnóstico com o motor antigo (7, 2, dupla 5, par 8) e
REPROVA esse resultado; o motor novo passa nas mesmas travas. Com o peso de companhia e a busca local
desligados no código, o teste de controle fica vermelho (3 casos falham), e volta a verde ao religar.

### Três calibrações medidas durante a construção

1. **Quem tem teto fica fora do peso de companhia**, como já ficava fora do rodízio. Sem isso, o
   `npm run ensaio` reprovava a promessa de aproveitar ao menos 80% da cota (Elson 6 de 8).
2. **Q3 pesa o tamanho do pior caso.** Cada semana além de 4 conta como um aviso a mais. Contar só os
   avisos trocava três sequências de 4 semanas por duas, uma delas com o Luiz Felipe em 8 domingos.
3. **O equilíbrio é medido em relação ao melhor possível** para o total de vagas. O índice de Jain cru
   muda quando quem tem teto absorve uma vaga a mais ou a menos, o que não é injustiça entre os
   outros. Com o cru, 0,9975 contra 0,9973 escolhia a escala dos 8 domingos.

### Crítico independente (30/12/2026, 21:59 SP)

Um revisor independente, mandado refutar, rodou cerca de 500 instâncias de estresse (capacidade 1,
tetos, dias e turnos restritos, ausência invertida, fronteiras, cota mensal) e 9 janelas reais: nenhuma
regra dura quebrada pela busca local, estado incremental igual ao recálculo, nunca piora, piso com
fronteiras não cai, determinístico, e Q3/Q4 da régua rápida iguais às de `regras.ts`. Achados:

| Id | Severidade | O quê | Destino |
|---|---|---|---|
| C1 | 🔴 latente | o refazer usava o `ativo` de hoje: quem sair do elenco depois quebraria a reprodução | **corrigido**: o refazer trata como ativo quem estava no elenco do bloco |
| C3 | 🟠 | nenhuma tela gravava `restricoes.anteriores`: a próxima mudança de restrição pela tela reprovaria a escala já publicada na aba Validação | **corrigido**: publicar o elenco registra sozinho a regra anterior com a data do dia (`comRestricoesAnteriores`), com teste |
| C2 | 🟠 já existia | bloco gerado sem vizinho anterior não grava `fronteiraDeTras` vazia, e o refazer deriva a fronteira depois | declarado (anterior a esta entrega; não afeta os blocos no ar) |
| C4 | 🟡 | o bloco no ar é do motor anterior; a reprodução do motor novo está provada por teste, não por bloco publicado | declarado; vira prova real quando a escala nova for publicada |
| C5 | 🟡 | a régua rápida e a Q3 divergem se o chamador omitir `historicoAnterior` | declarado; a tela e o refazer sempre passam o campo |
| C6 | Santa Ceia | não exercitada no estresse | coberta pelos testes de geração existentes |

## O que continua com aviso, e por quê

- **2 avisos de Q3**, os dois herdados de dezembro. Três pessoas serviram nos domingos 13, 20 e
  27/12/2026, e o domingo 03/01 põe duas delas na 4ª semana seguida. Quais duas depende da escala: na
  versão 3 (publicada em 31/12/2026 para o ano inteiro de 2027), os nomes e as datas estão no **bloco
  gerado** da seção Versão 3, que o teste `fatos-do-motor.test.ts` confere contra o motor. O nome não
  é mais escrito à mão aqui: o texto anterior trazia um nome errado, achado pelo quarto crítico em
  31/12/2026 (SOL-20261231-10). Esse domingo pede 5 pessoas e
  o piso de 7 dias limita quem pode. A busca não achou combinação sem eles com piso 7 e carga
  equilibrada. Isso é o que a busca alcançou, não prova de que seja impossível.
- **Em 12 meses a Q4 continua com aviso.** Num ano há 220 turnos para 14 pessoas, e o limiar da Q4
  (3 repetições) não muda com o tamanho do período. O par Adilson + Elson aparece 7 vezes, porque os
  dois só podem no domingo à noite.

## Como o administrador usa

1. Abra [porteiros.charmway.com.br](https://porteiros.charmway.com.br/) e entre com o código.
2. Na aba **Gerar**, escolha De 01/01/2027 e Até 31/03/2027 e clique em **Gerar**. Leva menos de 1
   segundo. A tela compara 24 versões e mostra a melhor.
3. Confira em **Validação**: Q3 e Q4 mostram os avisos que sobraram, com nomes e datas.
4. **Não gostei** gera outra combinação diferente da que está na tela, sempre pela mesma cascata.
5. Publique só depois da conferência. Gerar não publica nada.

Se o painel avisar que um rascunho foi descartado, é esperado: a configuração oficial mudou e o painel
passou a usar a nova.

### Por que a regra anterior do Elson ficou registrada

Com o cadastro novo, a aba pública **Validação** reprovaria a escala de 2027 já publicada nas regras
D3, D5 e D7, porque ela foi feita quando o Elson podia qualquer dia menos quarta. O pedido é que a nova
configuração valha para as próximas gerações. Por isso o cadastro guarda a regra de antes com a data
até quando valeu, e `pessoasDaGeracao` (em [`tipos.ts`](../src/dominio/tipos.ts)) confere cada bloco
publicado com as restrições do dia em que ele foi gerado. O gerador nunca usa a regra antiga. Teste:
a escala de 2027 reprova D3, D5 e D7 com a regra de hoje e passa com a da época.

## Pendências

- 🔴 **A escala de 2027 já publicada tem o Elson fora da regra nova.** São 42 escalas dele em 2027, 28
  fora de domingo à noite, e o teto de 2 é ultrapassado em todos os meses. Gerando só de 01/01 a
  31/03, continuam 22 escalas fora da regra de abril a dezembro. Para corrigir, gere também esse
  trecho (ou os 12 meses) depois da reavaliação. Decisão do Flavio.
- A nova escala depende da aprovação do Flavio antes de publicar. Com a versão 3, a prévia de **12 meses**
  (`thetalens-cmds/escala-previa-2027.md`) não cria nenhuma sequência de 4+ semanas em 2027 e empata ou
  vence os dois CP-SAT na maior parte das métricas; perde para o do terceiro crítico no maior intervalo
  (18 contra 17 dias) e no maior intervalo do Elson (28 contra 21) — ver a seção Versão 3. Gerar os 12 meses pelo
  botão também corrige o Elson de abril a dezembro (SOL-20261230-51). Publicar não foi feito, porque é
  decisão do Flavio.
- O tempo foi medido no Node desta máquina. No celular a geração pode ser mais lenta; não foi medida lá.

## Onde está cada coisa

| O quê | Onde |
|---|---|
| Busca local e régua de qualidade | [`src/dominio/otimizador.ts`](../src/dominio/otimizador.ts) |
| Peso de companhia, cascata, 24 versões | [`src/dominio/gerador.ts`](../src/dominio/gerador.ts) |
| Pares do histórico | `companhiaPublicadaAntes` em [`src/dominio/blocos.ts`](../src/dominio/blocos.ts) |
| Placar do motor de IA com dupla e sequência | [`src/admin/motor.ts`](../src/admin/motor.ts) |
| Portão de tela do descarte do rascunho, que agora lê o valor publicado do `config.json` em vez do número fixo antigo (3) | [`scripts/validar-gerar-amigavel.mjs`](../scripts/validar-gerar-amigavel.mjs) |
| Rascunho com impressão digital do publicado | [`src/admin/rascunho.ts`](../src/admin/rascunho.ts) |
| Prova de mordida e testes | [`src/dominio/motor-otimo.test.ts`](../src/dominio/motor-otimo.test.ts) |
| Régua do ano inteiro (as métricas do crítico em código) | [`src/dominio/metricas-anuais.ts`](../src/dominio/metricas-anuais.ts) |
| Teste do ano inteiro contra o CP-SAT, com equilíbrio mensal | [`src/dominio/motor-anual.test.ts`](../src/dominio/motor-anual.test.ts) |
| Bloco gerado da seção Versão 3 e o portão que reprova este documento se ele divergir do motor (SOL-20261231-10) | [`src/dominio/fatos-do-motor.ts`](../src/dominio/fatos-do-motor.ts) · [`fatos-do-motor.test.ts`](../src/dominio/fatos-do-motor.test.ts) · regravar: `npm run doc:motor` |
| Refazer com o cadastro da época | [`scripts/refazer-o-publicado.mjs`](../scripts/refazer-o-publicado.mjs) |
