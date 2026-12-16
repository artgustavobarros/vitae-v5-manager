import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import {
  adicionarParticipante,
  alternarCondicaoParticipante,
  alternarRevelarVitalidade,
  aplicarDanoInimigo,
  atualizarParticipanteInimigo,
  atualizacaoInimigoSchema,
  avancarTurno,
  definirRevelarCondicao,
  participanteCombateSchema,
  removerParticipante,
  reordenarParticipantes,
  voltarTurno,
  type Combate,
  type ParticipanteCombate,
} from '#/domain/combate'
import { identificadorSchema, LIMITE_ITENS } from '#/domain/limites-entrada'
import {
  alterarCombateAtivoNoBanco,
  carregarCombateNoBanco,
  encerrarCombateNoBanco,
  iniciarCombateNoBanco,
  listarPersonagensParaCombateNoBanco,
  type EstadoCombateNarrador,
  type PersonagemCombateOpcao,
} from '#/server/combate-db'
import { barramento } from '#/server/eventos'
import { exigirNarrador } from '#/server/sessao'

export type { EstadoCombateNarrador, PersonagemCombateOpcao }

export type RespostaCarregarCombate =
  | { papel: 'narrador'; combate: EstadoCombateNarrador | null }

async function alterarCombate(alterar: (atual: Combate) => Combate) {
  const atualizado = await alterarCombateAtivoNoBanco(alterar)
  barramento.emitir({ tipo: 'mudanca', escopo: 'combate' })
  return atualizado
}

export const listarPersonagensParaCombate = createServerFn({ method: 'GET' })
  .middleware([exigirNarrador])
  .handler(() => listarPersonagensParaCombateNoBanco())

export const carregarCombate = createServerFn({ method: 'GET' })
  .middleware([exigirNarrador])
  .handler(async (): Promise<RespostaCarregarCombate> => ({
    papel: 'narrador',
    combate: await carregarCombateNoBanco(),
  }))

export const iniciarCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(z.object({ participantes: z.array(participanteCombateSchema).max(LIMITE_ITENS) }))
  .handler(async ({ data }: { data: { participantes: ParticipanteCombate[] } }) => {
    const salvo = await iniciarCombateNoBanco(data.participantes)
    barramento.emitir({ tipo: 'mudanca', escopo: 'combate' })
    return salvo
  })

export const encerrarCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .handler(async () => {
    await encerrarCombateNoBanco()
    barramento.emitir({ tipo: 'mudanca', escopo: 'combate' })
    return { ok: true }
  })

export const avancarTurnoCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .handler(async () => {
    await alterarCombate(avancarTurno)
    return { ok: true }
  })

export const voltarTurnoCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .handler(() => alterarCombate(voltarTurno))

export const reordenarParticipantesCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(z.object({ ordemIds: z.array(identificadorSchema).max(LIMITE_ITENS) }))
  .handler(({ data }: { data: { ordemIds: string[] } }) =>
    alterarCombate((atual) => reordenarParticipantes(atual, data.ordemIds)))

export const adicionarParticipanteCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(z.object({ participante: participanteCombateSchema }))
  .handler(({ data }: { data: { participante: ParticipanteCombate } }) =>
    alterarCombate((atual) => adicionarParticipante(atual, data.participante)))

export const removerParticipanteCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(z.object({ participanteId: identificadorSchema }))
  .handler(({ data }: { data: { participanteId: string } }) =>
    alterarCombate((atual) => removerParticipante(atual, data.participanteId)))

export const aplicarDanoInimigoCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(
    z.object({
      participanteId: identificadorSchema,
      tipoTrilha: z.enum(['vitalidade', 'vontade']),
      dano: z.object({
        superficial: z.number().int().min(0),
        agravado: z.number().int().min(0),
      }),
      condicaoAdicionar: identificadorSchema.optional(),
    }),
  )
  .handler(({ data }) =>
    alterarCombate((atual) =>
      aplicarDanoInimigo(atual, data.participanteId, data.tipoTrilha, data.dano, data.condicaoAdicionar)))

export const alternarRevelarVitalidadeCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(z.object({ participanteId: identificadorSchema, revelar: z.boolean().optional() }))
  .handler(({ data }) =>
    alterarCombate((atual) => alternarRevelarVitalidade(atual, data.participanteId, data.revelar)))

export const definirRevelarCondicaoCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(z.object({ participanteId: identificadorSchema, revelar: z.boolean() }))
  .handler(async ({ data }) => {
    await alterarCombate((atual) => definirRevelarCondicao(atual, data.participanteId, data.revelar))
    return { ok: true }
  })

export const atualizarParticipanteInimigoServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(z.object({ participanteId: identificadorSchema, atualizacao: atualizacaoInimigoSchema }))
  .handler(({ data }) =>
    alterarCombate((atual) => atualizarParticipanteInimigo(atual, data.participanteId, data.atualizacao)))

export const alternarCondicaoParticipanteCombateServer = createServerFn({ method: 'POST' })
  .middleware([exigirNarrador])
  .validator(z.object({ participanteId: identificadorSchema, condicaoId: identificadorSchema }))
  .handler(async ({ data }) => {
    await alterarCombate((atual) => {
      if (!atual.participantes.some((p) => p.id === data.participanteId)) {
        throw new Error('Participante não encontrado no combate')
      }
      return alternarCondicaoParticipante(atual, data.participanteId, data.condicaoId)
    })
    return { ok: true }
  })
