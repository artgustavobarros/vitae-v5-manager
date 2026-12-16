import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { eq } from 'drizzle-orm'

import { db } from '#/db'
import { tokenAgente } from '#/db/schema'
import type { Papel } from '#/domain/acesso'

type Banco = Pick<typeof db, 'select' | 'insert' | 'update'>
const ID = 'narrador'
const PREFIXO = 'vitae_'
const FORMATO = /^vitae_[A-Za-z0-9_-]{43}$/
const hash = (token: string) => createHash('sha256').update(token).digest('hex')

function exigirNarrador(papel: Papel) {
  if (papel !== 'narrador') throw new Error('Acesso negado')
}

/** Gera um novo Token de Agente e invalida o anterior. O token só existe na resposta. */
export async function gerarTokenAgenteNoBanco(papel: Papel, banco: Banco = db) {
  exigirNarrador(papel)
  const token = PREFIXO + randomBytes(32).toString('base64url')
  await banco.insert(tokenAgente).values({ id: ID, tokenHash: hash(token) })
    .onConflictDoUpdate({ target: tokenAgente.id, set: { tokenHash: hash(token), atualizadoEm: new Date() } })
  return token
}

export async function revogarTokenAgenteNoBanco(papel: Papel, banco: Banco = db) {
  exigirNarrador(papel)
  await banco.update(tokenAgente).set({ tokenHash: null, atualizadoEm: new Date() }).where(eq(tokenAgente.id, ID))
}

export async function validarTokenAgenteNoBanco(token: string, banco: Pick<Banco, 'select'> = db) {
  if (!FORMATO.test(token)) return false
  const [linha] = await banco.select({ tokenHash: tokenAgente.tokenHash }).from(tokenAgente).where(eq(tokenAgente.id, ID))
  if (!linha?.tokenHash) return false
  return timingSafeEqual(Buffer.from(linha.tokenHash), Buffer.from(hash(token)))
}

export async function existeTokenAgenteNoBanco(banco: Pick<Banco, 'select'> = db) {
  const [linha] = await banco.select({ tokenHash: tokenAgente.tokenHash }).from(tokenAgente).where(eq(tokenAgente.id, ID))
  return Boolean(linha?.tokenHash)
}

export function lerTokenBearer(headers: Headers): string | null {
  const valor = headers.get('authorization')?.trim() ?? ''
  const encontrado = /^bearer\s+(\S+)$/i.exec(valor)
  return encontrado ? encontrado[1] : null
}
