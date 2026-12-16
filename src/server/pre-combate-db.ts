import { asc, eq, inArray } from 'drizzle-orm'

import { db } from '#/db'
import { modeloAntagonista, preCombate } from '#/db/schema'
import { preCombateSchema, type PreCombate } from '#/domain/pre-combate'

type Banco = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>

const paraPreCombate = (l: typeof preCombate.$inferSelect): PreCombate => ({ id: l.id, nome: l.nome, inimigos: l.inimigos })

export async function listarPreCombatesNoBanco(banco: Pick<Banco, 'select'> = db): Promise<PreCombate[]> {
  const linhas = await banco.select().from(preCombate).orderBy(asc(preCombate.nome))
  return linhas.map(paraPreCombate)
}

export async function carregarPreCombateNoBanco(id: string, banco: Pick<Banco, 'select'> = db): Promise<PreCombate | null> {
  const [linha] = await banco.select().from(preCombate).where(eq(preCombate.id, id))
  return linha ? paraPreCombate(linha) : null
}

/** Cria ou atualiza; todo Inimigo precisa apontar para um Modelo existente. */
export async function salvarPreCombateNoBanco(entrada: PreCombate, banco: Banco = db): Promise<PreCombate> {
  const dados = preCombateSchema.parse(entrada)
  const ids = [...new Set(dados.inimigos.map((i) => i.modeloId))]
  const existentes = ids.length
    ? new Set((await banco.select({ id: modeloAntagonista.id }).from(modeloAntagonista)
        .where(inArray(modeloAntagonista.id, ids))).map((m) => m.id))
    : new Set<string>()
  const ausente = dados.inimigos.find((i) => !existentes.has(i.modeloId))
  if (ausente) throw new Error(`Modelo não encontrado para ${ausente.nome}.`)

  if (dados.id) {
    const [salvo] = await banco.update(preCombate)
      .set({ nome: dados.nome, inimigos: dados.inimigos })
      .where(eq(preCombate.id, dados.id))
      .returning()
    if (salvo) return paraPreCombate(salvo)
  }
  const [salvo] = await banco.insert(preCombate).values({ nome: dados.nome, inimigos: dados.inimigos }).returning()
  return paraPreCombate(salvo)
}

export async function excluirPreCombateNoBanco(id: string, banco: Banco = db) {
  const [excluido] = await banco.delete(preCombate).where(eq(preCombate.id, id)).returning({ id: preCombate.id })
  if (!excluido) throw new Error('Pré-Combate não encontrado.')
}
