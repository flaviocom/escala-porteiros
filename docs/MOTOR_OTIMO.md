# Motor otimizado, regra do Elson e novas quantidades por slot

> **SOL-20261230-50** · decisão **DEC-20261230-21** (aprovada pelo Flavio às 21:03 de 30/12/2026, em
> São Paulo), que complementa a DEC-20261230-17 ([rodízio e exceções](RODIZIO_E_EXCECOES.md)).
> Registrado em 30/12/2026. Fuso: America/São_Paulo.

## Em uma frase

A escala que o Flavio vai gerar de 01/01 a 31/03/2027 passa a evitar a mesma dupla junta e o mesmo dia
da semana repetido, sem perder distanciamento nem equilíbrio. Nos mesmos dados, os avisos de dia da
semana caíram de 7 para 2, os de companhia de 2 para 0, a maior sequência no mesmo dia de 8 para 4
semanas, e a dupla mais repetida de 8 para 2 vezes.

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
3. **Busca local** ([`otimizador.ts`](../src/dominio/otimizador.ts)), nas 6 versões de piso máximo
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

- **2 avisos de Q3**, os dois herdados de dezembro: Luis Henrique e Luíz Cezar serviram nos domingos
  13, 20 e 27/12/2026, e o domingo 03/01 os põe na 4ª semana seguida. Esse domingo pede 5 pessoas e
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
- A nova escala de 3 meses depende do crítico independente e da aprovação do Flavio antes de publicar.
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
| Refazer com o cadastro da época | [`scripts/refazer-o-publicado.mjs`](../scripts/refazer-o-publicado.mjs) |
