import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { criarTokenAgenteNoBanco, revogarTokenAgenteNoBanco } from './token-agente-db'
import { exigirNarrador } from './sessao'

/** Devolve o token uma única vez; depois só o nome do agente fica visível. */
export const criarTokenAgente = createServerFn({ method: 'POST' }).middleware([exigirNarrador])
  .validator(z.object({ nome: z.string().max(200) }))
  .handler(async ({ data, context }) => {
    const { nome, token } = await criarTokenAgenteNoBanco(context.usuario.papel, data.nome)
    return { nome, token }
  })

export const revogarTokenAgente = createServerFn({ method: 'POST' }).middleware([exigirNarrador])
  .validator(z.object({ id: z.string().min(1).max(100) }))
  .handler(async ({ data, context }) => {
    await revogarTokenAgenteNoBanco(context.usuario.papel, data.id)
    return { ok: true }
  })
