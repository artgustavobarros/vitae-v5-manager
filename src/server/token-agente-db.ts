import { createHash, randomBytes } from 'node:crypto'
import { and, asc, eq, isNull, lt, or, sql } from 'drizzle-orm'

import { db } from '#/db'
import { tokenAgente } from '#/db/schema'
import type { Papel } from '#/domain/acesso'

type Banco = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>

export type AgenteAutorizado = { id: string; nome: string }
export type AgenteListado = AgenteAutorizado & { criadoEm: Date; ultimoUsoEm: Date | null }

const FORMATO = /^vitae_[A-Za-z0-9_-]{43}$/
const LIMITE_NOME = 60
// O último uso é gravado no máximo uma vez por minuto por agente.
const INTERVALO_ULTIMO_USO_MS = 60_000
const hash = (token: string) => createHash('sha256').update(token).digest('hex')

function exigirNarrador(papel: Papel) {
  if (papel !== 'narrador') throw new Error('Acesso negado')
}

function validarNome(entrada: string) {
  const nome = entrada.trim().replace(/\s+/g, ' ')
  if (!nome) throw new Error('Dê um nome ao agente.')
  if (nome.length > LIMITE_NOME) throw new Error(`Use até ${LIMITE_NOME} caracteres no nome do agente.`)
  return nome
}

/** Cria um agente com token próprio. O token só existe nesta resposta. */
export async function criarTokenAgenteNoBanco(papel: Papel, nomeEntrada: string, banco: Banco = db) {
  exigirNarrador(papel)
  const nome = validarNome(nomeEntrada)
  const [repetido] = await banco.select({ id: tokenAgente.id }).from(tokenAgente)
    .where(sql`lower(${tokenAgente.nome}) = lower(${nome})`)
  if (repetido) throw new Error('Já existe um agente com esse nome.')
  const token = `vitae_${randomBytes(32).toString('base64url')}`
  const [criado] = await banco.insert(tokenAgente).values({ nome, tokenHash: hash(token) })
    .returning({ id: tokenAgente.id, nome: tokenAgente.nome })
  return { ...criado, token }
}

export async function listarAgentesNoBanco(banco: Pick<Banco, 'select'> = db): Promise<AgenteListado[]> {
  return banco.select({
    id: tokenAgente.id, nome: tokenAgente.nome, criadoEm: tokenAgente.criadoEm, ultimoUsoEm: tokenAgente.ultimoUsoEm,
  }).from(tokenAgente).orderBy(asc(tokenAgente.criadoEm), asc(tokenAgente.nome))
}

export async function revogarTokenAgenteNoBanco(papel: Papel, id: string, banco: Banco = db) {
  exigirNarrador(papel)
  const [revogado] = await banco.delete(tokenAgente).where(eq(tokenAgente.id, id)).returning({ id: tokenAgente.id })
  if (!revogado) throw new Error('Agente não encontrado.')
}

/** Identifica o agente pelo token e registra o último uso. Busca pelo hash; o token nunca é guardado. */
export async function validarTokenAgenteNoBanco(token: string, banco: Banco = db): Promise<AgenteAutorizado | null> {
  if (!FORMATO.test(token)) return null
  const [agente] = await banco.select({ id: tokenAgente.id, nome: tokenAgente.nome })
    .from(tokenAgente).where(eq(tokenAgente.tokenHash, hash(token)))
  if (!agente) return null
  await banco.update(tokenAgente).set({ ultimoUsoEm: new Date() }).where(and(
    eq(tokenAgente.id, agente.id),
    or(isNull(tokenAgente.ultimoUsoEm), lt(tokenAgente.ultimoUsoEm, new Date(Date.now() - INTERVALO_ULTIMO_USO_MS))),
  ))
  return agente
}

export function lerTokenBearer(headers: Headers): string | null {
  const valor = headers.get('authorization')?.trim() ?? ''
  const encontrado = /^bearer\s+(\S+)$/i.exec(valor)
  return encontrado ? encontrado[1] : null
}
