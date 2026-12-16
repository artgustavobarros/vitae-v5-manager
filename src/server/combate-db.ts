import { asc, eq, inArray } from 'drizzle-orm'

import { db } from '#/db'
import { combate, personagem, user } from '#/db/schema'
import type { Papel } from '#/domain/acesso'
import { iniciarCombate, type Combate, type ParticipanteCombate } from '#/domain/combate'
import { vitalidadeMax, vontadeMax } from '#/domain/ficha'
import { ehPdN } from '#/domain/permissoes-ficha'
import type { Dano } from '#/domain/trilhas'

/**
 * Operações de Combate no banco, compartilhadas pelas server functions do site
 * e pelas ferramentas do agente. Quem chama confere a permissão e emite o evento.
 */

export type EstadoCombateNarrador = {
  id: string
  rodada: number
  turnoAtual: number
  participantes: (ParticipanteCombate & {
    condicaoPersonagem?: {
      vitalidadeMax: number
      vontadeMax: number
      danoVitalidade: Dano
      danoVontade: Dano
      fome: number
    }
  })[]
  ativo: boolean
}

export type PersonagemCombateOpcao = {
  id: string
  nome: string
  cla: string | null
  status: 'rascunho' | 'ativo' | 'arquivado'
  jogadorNome: string | null
  ehPdN: boolean
  ehPdn: boolean
  donoNome: string
}

export async function listarPersonagensParaCombateNoBanco(): Promise<PersonagemCombateOpcao[]> {
  const linhas = await db
    .select({
      id: personagem.id,
      nome: personagem.nome,
      status: personagem.status,
      tipo: personagem.tipo,
      jogadorNome: personagem.jogadorNome,
      ficha: personagem.ficha,
      donoNome: user.name,
      donoPapel: user.papel,
    })
    .from(personagem)
    .innerJoin(user, eq(personagem.donoId, user.id))
    .where(eq(personagem.status, 'ativo'))
    .orderBy(asc(personagem.nome), asc(personagem.criadoEm))

  return linhas.map((l) => {
    const pdn = ehPdN({
      papelDono: l.donoPapel as Papel, status: l.status, jogadorNome: l.jogadorNome, tipo: l.tipo,
    })
    return {
      id: l.id,
      nome: l.nome,
      cla: l.ficha.cla,
      status: l.status,
      jogadorNome: l.jogadorNome,
      donoNome: l.donoNome,
      ehPdN: pdn,
      ehPdn: pdn,
    }
  })
}

export async function carregarCombateNoBanco(): Promise<EstadoCombateNarrador | null> {
  const [combateAtivo] = await db.select().from(combate).where(eq(combate.ativo, true)).limit(1)
  if (!combateAtivo) return null

  const idsPersonagens = combateAtivo.participantes
    .filter((p) => p.tipo === 'personagem')
    .map((p) => (p as { personagemId: string }).personagemId)

  const personagensNoBanco = idsPersonagens.length > 0
    ? await db
        .select({ id: personagem.id, jogadorNome: personagem.jogadorNome, ficha: personagem.ficha })
        .from(personagem)
        .where(inArray(personagem.id, idsPersonagens))
    : []

  const mapaPersonagens = new Map(personagensNoBanco.map((p) => [p.id, p]))

  return {
    id: combateAtivo.id,
    rodada: combateAtivo.rodada,
    turnoAtual: combateAtivo.turnoAtual,
    ativo: combateAtivo.ativo,
    participantes: combateAtivo.participantes.map((part) => {
      if (part.tipo !== 'personagem') return part
      const p = mapaPersonagens.get(part.personagemId)
      if (!p) return part
      return {
        ...part,
        jogadorNome: part.jogadorNome ?? p.jogadorNome ?? null,
        condicaoPersonagem: {
          vitalidadeMax: vitalidadeMax(p.ficha),
          vontadeMax: vontadeMax(p.ficha),
          danoVitalidade: p.ficha.danoVitalidade,
          danoVontade: p.ficha.danoVontade,
          fome: p.ficha.fome,
        },
      }
    }),
  }
}

/** Desativa o Combate anterior e inicia outro; só existe um ativo por vez. */
export async function iniciarCombateNoBanco(participantes: ParticipanteCombate[]) {
  return db.transaction(async (tx) => {
    await tx.update(combate).set({ ativo: false }).where(eq(combate.ativo, true))
    const novo = iniciarCombate(participantes)
    const [salvo] = await tx
      .insert(combate)
      .values({
        id: novo.id,
        rodada: novo.rodada,
        turnoAtual: novo.turnoAtual,
        participantes: novo.participantes,
        ativo: true,
      })
      .returning()
    return salvo
  })
}

export async function encerrarCombateNoBanco() {
  await db.update(combate).set({ ativo: false }).where(eq(combate.ativo, true))
}

/**
 * Aplica uma regra do domínio ao Combate ativo, com a linha travada durante a alteração.
 * Grava rodada, turno e participantes calculados a partir do estado atual.
 */
export async function alterarCombateAtivoNoBanco(alterar: (atual: Combate) => Combate): Promise<Combate> {
  return db.transaction(async (tx) => {
    const [ativo] = await tx.select().from(combate).where(eq(combate.ativo, true)).for('update').limit(1)
    if (!ativo) throw new Error('Nenhum combate ativo')
    const atualizado = alterar({
      id: ativo.id,
      rodada: ativo.rodada,
      turnoAtual: ativo.turnoAtual,
      participantes: ativo.participantes,
      ativo: ativo.ativo,
    })
    await tx
      .update(combate)
      .set({ rodada: atualizado.rodada, turnoAtual: atualizado.turnoAtual, participantes: atualizado.participantes })
      .where(eq(combate.id, ativo.id))
    return atualizado
  })
}
