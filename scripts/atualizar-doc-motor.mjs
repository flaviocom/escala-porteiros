/**
 * Regrava o bloco AUTO-INICIO/AUTO-FIM de `docs/MOTOR_OTIMO.md` com os fatos medidos da escala de
 * referência (SOL-20261231-10). Roda o próprio teste-portão com ATUALIZAR_DOC_MOTOR=1, para que gerar e
 * conferir usem o MESMO código (`src/dominio/fatos-do-motor.ts`) — sem cópia paralela.
 *
 * Uso: npm run doc:motor   (depois de mudar o motor, os dados ou o fixture da versão 2)
 */
import { spawnSync } from 'node:child_process'

const r = spawnSync('npx', ['vitest', 'run', 'src/dominio/fatos-do-motor.test.ts'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, ATUALIZAR_DOC_MOTOR: '1' },
})
process.exit(r.status ?? 1)
