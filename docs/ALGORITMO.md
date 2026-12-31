# O algoritmo — como a escala é montada

> **Cadeia:** [`AGENTS.md`](../AGENTS.md) → [`docs/RECONSTRUIR.md`](RECONSTRUIR.md) → **você está aqui**
>
> Vizinhos: [`CATALOGO_DE_REGRAS.md`](CATALOGO_DE_REGRAS.md) · [`MODELO_DE_DADOS.md`](MODELO_DE_DADOS.md)
>
> Código: `src/dominio/gerador.ts` · Testes: `src/dominio/gerador.test.ts`

---

## O problema, em uma frase

Distribuir ~16 pessoas por ~90 turnos ao longo de 5 meses, de modo que **cada uma fique o mais longe
possível da própria escala anterior**, respeitando as restrições individuais e sem que ninguém
carregue muito mais que os outros.

---

## 🔴 A decisão que define tudo: o piso é DESCOBERTO, não cravado

A instrução do dono foi explícita:

> *"não posso fixar um número mínimo de dias, porque senão eu posso não conseguir atender a escala.
> Cada irmão deve estar o mais distante possível da sua última escala. E quando não tiver a
> possibilidade de gerar a escala, você vai me dizer que não foi possível."*

Um número fixo tem dois modos de falhar, e os dois são ruins:

| Se o piso fixo for… | O que acontece |
|---|---|
| **alto demais** | a escala não fecha, e o sistema fica inútil justo quando o elenco encolhe |
| **baixo demais** | a escala fecha com gente escalada de novo dois dias depois — o defeito que originou o projeto |

Então o gerador **busca**:

```
teto = o maior espaçamento teoricamente possível
para piso de teto até 1:
    tenta montar a escala inteira exigindo esse piso
    se coube  → pronto. Informa o piso e os que tentou antes
    se travou → desce 1 e tenta de novo
se nem com piso 1 couber → DECLARA que não foi possível, e diz onde travou
```

Na escala real de 06/08 → 31/12: **piso 7 dias**, tendo tentado 9 e 8. Zero pares com 3 dias ou
menos — contra 18 pares no site anterior.

### A fórmula do teto inicial

```
vagas            = soma das capacidades de todos os turnos do período, EXCETO Santa Ceia
dias             = diferença em dias entre início e fim, INCLUSIVE  (fim − início + 1)
escalasPorPessoa = vagas / quantidade de pessoas no elenco

se vagas == 0 ou elenco vazio        → teto = 1
se escalasPorPessoa <= 1             → teto = dias      (cada um serve no máximo uma vez)
senão                                → teto = max(1, PISO(dias / escalasPorPessoa))
```

`PISO(...)` é arredondamento **para baixo** (`Math.floor`). A Santa Ceia sai da conta porque é dia
sem ninguém escalado: contá-la infla `vagas` e derruba o teto artificialmente.

> **Exemplo real** (06/08 → 31/12, 16 pessoas): 258 vagas / 16 = 16,1 escalas por pessoa;
> 148 dias / 16,1 = 9,18 → **teto 9**. A busca tentou 9, 8, e fechou em **7**.

---

## 🔴 A receita da escolha gulosa

Esta é a parte que faz duas implementações darem a **mesma** escala. Sem ela, tudo o que está acima
descreve a arquitetura da busca, não a busca.

> **30/12/2026 · SOL-20261230-35.** A primeira chave da ordenação passou a ser *total de turnos +
> carga do dia da semana*. Cada semana seguida no mesmo dia vale 2 (o peso) e o excesso daquele dia
> sobre a média da pessoa nas últimas 26 semanas vale meio ponto por escala. O histórico publicado
> antes do início entra na conta. Isso é preferência, não peneira: não barra ninguém. Medição e
> motivo em [`RODIZIO_E_EXCECOES.md`](RODIZIO_E_EXCECOES.md).

Para cada turno, em **ordem cronológica** (e, no mesmo dia, na ordem em que a malha emite):

### 1. Quem está fora, e por quê

Uma pessoa é **elegível** para este turno quando passa nas duas peneiras:

| Peneira | O que barra |
|---|---|
| `podeAssumir(...)` | as regras duras que dependem da pessoa: já está escalada neste **dia**, dia da semana proibido/não permitido, turno não permitido, ausência, teto mensal já batido, fora do elenco, inativa |
| **o piso** | `diferençaEmDias(últimaEscala, dataDoTurno) < piso` — quem serviu recentemente demais |

A "última escala" começa na **fronteira**: a última data de cada pessoa no bloco **anterior**,
considerando só turnos com data **antes** do início deste bloco. Ignorar esse filtro contamina tudo
— foi um defeito real aqui.

Se `elegíveis < capacidade`, este piso **falha inteiro**: o gerador não tenta outra combinação, desce
o piso e recomeça o período do zero.

### 2. A ordenação — quatro critérios, em cascata

```
1. MENOS turnos até aqui          (crescente)   → equilíbrio de carga
2. MAIS tempo desde a última      (decrescente) → maximiza o distanciamento
   (quem nunca serviu conta como 9999 dias — vai para a frente)
3. MAIOR folga no teto do mês     (decrescente) → a cota precisa caber no mês
   (folga = tetoMensal − escalas já feitas naquele mês; quem não tem teto conta 0)
4. o `id`, em ordem alfabética    (crescente)   → desempate ESTÁVEL
```

**O critério 4 não é detalhe.** Sem um desempate determinístico, duas execuções com a mesma entrada
podem divergir conforme a ordem em que o interpretador percorreu uma estrutura — e a promessa
"mesma entrada, mesma escala" cai por terra.

### 3. A escolha, com ou sem sorteio

```
k = max(1, min(candidatos, quantidade de elegíveis))
enquanto faltar gente no turno:
    lista = os k primeiros dos que ainda restam
    se k > 1 e há semente → sorteia um dentro da lista
    senão                 → pega o primeiro
    remove o escolhido dos restantes
```

`candidatos = 1` (o padrão sem semente) é **exatamente o guloso puro**. `candidatos = 3` é o GRASP.

⚠️ A lista restrita é recalculada **a cada vaga do mesmo turno**, sobre quem ainda não foi escolhido
para ele — não é sorteio de `capacidade` nomes de uma vez.

### ⚠️ O que esse número NÃO é

Cada piso é tentado **uma vez**, com escolha gulosa em ordem cronológica. No primeiro turno sem
gente suficiente, aquele piso é descartado inteiro. **Não há retrocesso.**

Logo: o piso alcançado é **o maior que esta busca conseguiu**, não *o maior que existe*. O algoritmo
não distingue "impossível de verdade" de "esta sequência de escolhas travou".

Isto está declarado no código, no `BACKLOG.md` (P4.9) e aqui. Dizer "o maior possível" seria afirmar
mais do que o código sustenta. Se um dia a folga apertar, troca-se a busca gulosa por uma com
retrocesso — e aí, sim, o número passa a ser um máximo demonstrado.

---

## 🔴 30/12/2026 — companhia, 24 versões, busca local e cascata de cinco critérios

Desde a SOL-20261230-50 (DEC-20261230-21) a ordenação ganhou um quinto ingrediente, somado à carga:
**a companhia**. Cada vez que o candidato já dividiu turno com quem já entrou vale 1 turno a mais, e
repetir a formação exata vale o dobro; os pares do último trimestre publicado entram com metade do
peso. A tela passou de 8 para **24 versões**, as 6 melhores de piso máximo passam por uma **busca
local** que só aceita movimentos válidos e melhores, e a escolha segue a cascata: regras duras → piso →
carga e Jain → Q3 → Q4. Tudo isso, com as medições antes e depois, está em
[`MOTOR_OTIMO.md`](MOTOR_OTIMO.md). As seções abaixo descrevem a base que continua valendo; onde dizem
"oito versões" ou "piso → Jain", leia como o histórico de antes desta mudança.

**Desde a SOL-20261230-51 (DEC-20261230-22, 30/12/2026),** a busca local é a versão 2. Ela roda só na
melhor versão, aceita piorar até um limiar que cai até zero e persegue um custo único. Esse custo
inclui o **equilíbrio de carga mensal**, as sequências de 3 semanas no mesmo dia, os intervalos de
exatamente 7 dias e a repetição de pares. Em 2027 inteiro, ela empata ou vence a referência CP-SAT do
crítico em todas as métricas. Ver a seção «Versão 2» de [`MOTOR_OTIMO.md`](MOTOR_OTIMO.md).

## Oito versões, e a melhor vai para a tela

O algoritmo guloso é **determinístico**: mesma entrada, mesma saída. Rodá-lo dez vezes devolve dez
cópias idênticas. Para gerar alternativas de verdade, é preciso mudar algo entre as execuções.

A técnica é **GRASP** (*Greedy Randomized Adaptive Search Procedure*): em vez de pegar sempre o
melhor candidato, monta-se uma **lista restrita** com os 3 melhores e sorteia-se dentro dela.

```
versão 1 → guloso puro, SEM sorteio        ← a rede de segurança
versão 2 → sorteio com semente 2
   …
versão 8 → sorteio com semente 8
```

**A primeira é sempre o guloso puro.** É isso que garante que o resultado nunca fica *pior* do que
era: se as sete sorteadas saírem piores, a escala de sempre continua na mesa.

### Como a melhor é escolhida — cascata, não soma

```
1. maior piso de distanciamento
2. empatou? maior índice de Jain (equilíbrio de carga)
```

**Cascata, e não uma nota ponderada, de propósito.** Somar "piso × peso + equilíbrio × peso" produz
um ótimo agregado que pode concentrar todo o sacrifício numa pessoa — a nota fica boa e alguém é
escalado toda semana. Cascata não tem peso para escolher errado: o distanciamento vem primeiro,
sempre.

### O índice de Jain

`(Σx)² / (n · Σx²)`, de 0 a 1 — 1 significa carga idêntica para todos.

Quem tem `tetoMensal` fica **fora** da conta: essa pessoa joga outro jogo, e incluí-la faria uma
escala justa parecer injusta só por respeitar a restrição de alguém.

Na escala real: **Jain 0,9994**, carga entre 16 e 17 turnos (diferença de 1).

---

## 🔴 Sorteio, mas nunca irreproduzível

O arquivo dizia, antes: *"sem sorteio — uma escala que muda a cada abertura seria impossível de
conferir"*. O GRASP exige aleatoriedade. A contradição foi resolvida assim:

- o sorteio é **semeado** (`mulberry32`, um gerador determinístico);
- a **semente fica gravada no bloco**.

Então a promessa ficou **mais forte**, não mais fraca: *não há sorteio **irreproduzível***. Mesma
entrada + mesma semente = mesma escala, byte a byte. Quem quiser conferir daqui a um ano consegue
regerar exatamente o mesmo resultado.

O botão **"gerar outra combinação"** muda a semente. Sem semente nova, oito versões seriam oito
cópias.

> 🔴 **E às vezes ele devolve a MESMA escala — de propósito, e a tela diz.** Medido pela quinta
> auditoria externa em 05/08/2026: numa varredura de 8 períodos × 4 capacidades × 3 sementes, a
> **versão gulosa venceu a cascata 67 de 96 vezes**. Nesses casos, dez sementes-base diferentes
> produzem uma escala só — porque o guloso já é o ótimo que esta busca alcança, e a cascata nunca
> escolhe pior que ele.
>
> Antes, a tela prometia *"pedir outra explora combinações diferentes"* e o Flavio ficava clicando
> num botão que já tinha feito tudo o que podia. Agora, quando a escala sai idêntica, aparece
> **"Saiu a mesma escala"** com o que mudar na ENTRADA (período, elenco ativo, restrições, pessoas
> por turno) para obter outra de verdade.
>
> ⚠️ E o botão estava **um clique atrasado**: `setTimeout(executar, 30)` guardava o objeto função do
> render anterior — e com ele a semente anterior. Medido ao vivo: o primeiro clique devolvia a escala
> idêntica, byte a byte. A semente passou a ir por **argumento**, o que tira o valor do closure e
> acaba com a classe inteira.

**A versão 0 é registrada com `semente: null`, e não `0`.** Ela é o guloso puro: foi gerada **sem**
semente e com `candidatos: 1`. Registrar `0` fazia a lista mentir sobre como reproduzi-la — quem
tentasse com `semente: 0` e `candidatos: 3` obteria outra escala, e concluiria que o gerador não é
determinístico.

---

## A concordância que não pode quebrar

Duas coisas precisam concordar, ou o sistema se contradiz:

| Quem | Pergunta |
|---|---|
| `podeAssumir()` | *"esta pessoa pode pegar este turno?"* — usada **ao montar** |
| Regras D2–D8 | *"esta escala está certa?"* — usadas **ao conferir** |

Se divergirem, o gerador produz uma escala que a própria validação reprova. **Foi exatamente esse
descompasso que quebrou o site anterior**: o gerador tratava `tetoMensal` como teto e a validação
cobrava como valor exato.

Há teste que gera uma escala de verdade e a valida, provando a concordância.

---

## O que o algoritmo NÃO faz

| Não faz | Quem faz |
|---|---|
| Escolher entre duas escalas válidas | A pessoa, na tela |
| Decidir quem "merece" mais turnos | Ninguém — o equilíbrio é medido, não julgado |
| Entregar escala pela metade | Ninguém. Se não fecha, **declara** e diz onde travou |
| Publicar | Só a pessoa, e só depois das 17 regras passarem |

## Casos-limite — a saída esperada, medida antes de escrita

O desenho (ERRO 10) lista três casos-limite e, até 08/08/2026, nenhum documento dizia qual é a
saída correta de cada um (era o P5.7). Medidos no código real e **travados** em
`src/dominio/casos-limite.test.ts` — a decisão D-03 ("quando não fecha, declara") cobre os três:

| Caso | Saída esperada |
|---|---|
| **Elenco vazio** | `ok: false`, motivo nomeando os três remédios (acrescentar gente, afrouxar restrição, reduzir capacidade) e o turno que travou |
| **Bloco de um dia com culto** | Gera normalmente: os turnos daquele dia, piso 1 |
| **Bloco de um dia sem culto** | `ok: false` — *"não existe turno a escalar"* (mesma recusa de qualquer período sem dia de culto) |
| **Todos ausentes no período** | `ok: false`, mesma recusa declarada do elenco vazio — **nunca** uma escala vazia com `ok: true`, que é a forma do defeito fundador |

---

## Como medir isto por fora

```bash
# gera e mede, sem escrever nada
node scripts/gerar-bloco.mjs --de 2026-08-06 --ate 2026-12-31

# quanto tempo leva (justifica não ter Web Worker)
npm run tempo
```

O log imprime as 8 versões comparadas, o piso alcançado, os pisos tentados, o distanciamento por
pessoa e o resultado das 17 regras.
