/**
 * 🔴 PORTÃO — a documentação do motor não pode divergir dos números gerados (SOL-20261231-10, filha da
 * SOL-20261230-51; lição do quarto crítico, que achou "Luis Henrique" onde a escala tem Lucas).
 *
 * Gera 2027 pelo caminho do botão (semente 1) e confere `docs/MOTOR_OTIMO.md`:
 * o bloco entre AUTO-INICIO/AUTO-FIM tem de ser exatamente o gerado, e o texto livre fora dele não pode
 * citar nomes junto de "herdada / de dezembro / Q3".
 *
 * Atualizar o bloco depois de mudar o motor: `npm run doc:motor` (ATUALIZAR_DOC_MOTOR=1).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { conferirDocDoMotor, medirFatosDoMotor, renderizarBlocoDoMotor, substituirBloco } from './fatos-do-motor'
import type { Bloco, Configuracao, Pessoa } from './tipos'

const ler = <T,>(nome: string): T => JSON.parse(readFileSync(new URL(`../../docs/dados/${nome}`, import.meta.url), 'utf8')) as T
const config = ler<Configuracao>('config.json')
const pessoas = ler<{ pessoas: Pessoa[] }>('pessoas.json').pessoas
const publicados = ler<{ blocos: Bloco[] }>('blocos.json').blocos
const turnosVersao2 = (JSON.parse(readFileSync(new URL('./fixtures/escala-2027-motor-00ef5ef.json', import.meta.url), 'utf8')) as { turnos: { data: string; tipo: string; pessoas: string[] }[] }).turnos
const DOC = new URL('../../docs/MOTOR_OTIMO.md', import.meta.url)

describe('🔴 MOTOR_OTIMO.md bate com a escala de referência (SOL-20261231-10)', () => {
  const fatos = medirFatosDoMotor({ config, pessoas, publicados, turnosVersao2 })
  if (process.env.ATUALIZAR_DOC_MOTOR === '1') {
    writeFileSync(DOC, substituirBloco(readFileSync(DOC, 'utf8'), renderizarBlocoDoMotor(fatos)))
  }
  const doc = readFileSync(DOC, 'utf8').replace(/\r\n/g, '\n') // checkout com CRLF no Windows
  const bloco = renderizarBlocoDoMotor(fatos)

  it('CONTROLE: o documento atual passa (bloco igual ao gerado, nenhum nome solto fora dele)', () => {
    expect(conferirDocDoMotor(doc, fatos, pessoas)).toEqual([])
  })

  it('os fatos que o quarto crítico conferiu: herdadas = Lucas e Luíz Cezar, nenhuma criada, publicado = referência', () => {
    expect(fatos.referencia.herdadas.map((s) => s.nome).sort()).toEqual(['Lucas', 'Luíz Cezar'])
    expect(fatos.referencia.criadas).toEqual([])
    expect(fatos.versao2?.criadas).toHaveLength(5)
    expect(fatos.publicadaIgual).toBe(true)
  })

  it('INFRATOR 1: a frase antiga (Luis Henrique no lugar de Lucas) fora do bloco REPROVA', () => {
    const antigo = doc + '\n- **2 avisos de Q3**, os dois herdados de dezembro: Luis Henrique e Luíz Cezar.\n'
    const p = conferirDocDoMotor(antigo, fatos, pessoas)
    expect(p).toHaveLength(1)
    expect(p[0]).toMatch(/Luis Henrique/)
  })

  it('INFRATOR 2: o nome errado DENTRO do bloco REPROVA (bloco desatualizado)', () => {
    const errado = doc.replace(bloco, bloco.replace('Lucas (', 'Luis Henrique ('))
    expect(errado).not.toBe(doc)
    expect(conferirDocDoMotor(errado, fatos, pessoas).join('\n')).toMatch(/bloco AUTO desatualizado/)
  })

  it('INFRATOR 3: um número da tabela trocado à mão REPROVA', () => {
    expect((bloco.match(/\| Par mais repetido \|/g) || []).length).toBe(1) // âncora única
    expect(doc.split(bloco).length - 1).toBe(1)
    const errado = doc.replace(bloco, bloco.replace(/\| Par mais repetido \| (.*) \*\*(\d+)\*\* \|/, (_l, meio, n) => `| Par mais repetido | ${meio} **${Number(n) + 1}** |`))
    expect(errado).not.toBe(doc)
    expect(conferirDocDoMotor(errado, fatos, pessoas).join('\n')).toMatch(/bloco AUTO desatualizado/)
  })

  it('INFRATOR 4: tabela «Versão 3» copiada à mão fora do bloco REPROVA; sem marcadores REPROVA', () => {
    expect(conferirDocDoMotor(doc + '\n| Métrica | **Versão 3** |\n', fatos, pessoas).join('\n')).toMatch(/Versão 3/)
    expect(conferirDocDoMotor(doc.replace(/<!-- AUTO-FIM[^>]*-->/, ''), fatos, pessoas).join('\n')).toMatch(/marcadores/)
  })

  it('CONTROLE 2: nome de pessoa fora do bloco em outro assunto (sem herdada/dezembro/Q3) passa', () => {
    expect(conferirDocDoMotor(doc + '\n- Lucas: 23/05 a 13/06 (versão 2).\n', fatos, pessoas)).toEqual([])
  })
})
