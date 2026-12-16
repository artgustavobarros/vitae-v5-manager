import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { preCombateSchema, type PreCombate } from '#/domain/pre-combate'
import { excluirPreCombateNoBanco, listarPreCombatesNoBanco, salvarPreCombateNoBanco } from '#/server/pre-combate-db'
import { exigirNarrador } from '#/server/sessao'

export const listarPreCombates = createServerFn({ method: 'GET' })
  .middleware([exigirNarrador])
  .handler((): Promise<PreCombate[]> => listarPreCombatesNoBanco())

export const salvarPreCombate = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(preCombateSchema)
  .handler(({ data }: { data: PreCombate }): Promise<PreCombate> => salvarPreCombateNoBanco(data))

export const excluirPreCombate = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }: { data: { id: string } }) => {
    await excluirPreCombateNoBanco(data.id)
    return { ok: true }
  })
