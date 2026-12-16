import { createServerFn } from '@tanstack/react-start'

import { gerarTokenAgenteNoBanco, revogarTokenAgenteNoBanco } from './token-agente-db'
import { exigirNarrador } from './sessao'

export const gerarTokenAgente = createServerFn({ method: 'POST' }).middleware([exigirNarrador])
  .handler(async ({ context }) => ({ token: await gerarTokenAgenteNoBanco(context.usuario.papel) }))

export const revogarTokenAgente = createServerFn({ method: 'POST' }).middleware([exigirNarrador])
  .handler(async ({ context }) => {
    await revogarTokenAgenteNoBanco(context.usuario.papel)
    return { ok: true }
  })
