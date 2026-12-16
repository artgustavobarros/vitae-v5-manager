import { describe, expect, it } from 'vitest'

import { db } from '#/db'
import { tokenAgente } from '#/db/schema'
import {
  existeTokenAgenteNoBanco,
  gerarTokenAgenteNoBanco,
  lerTokenBearer,
  revogarTokenAgenteNoBanco,
  validarTokenAgenteNoBanco,
} from './token-agente-db'

async function semPersistir(executar: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<void>) {
  const reverter = new Error('Reverter os dados do teste de Token de Agente')
  try {
    await db.transaction(async (tx) => { await executar(tx); throw reverter })
  } catch (erro) { if (erro !== reverter) throw erro }
}

describe('Token de Agente persistido', () => {
  it('gera um token imprevisível, guarda só o hash, substitui o anterior e permite revogação', async () => {
    await semPersistir(async (tx) => {
      const primeiro = await gerarTokenAgenteNoBanco('narrador', tx)
      expect(primeiro).toMatch(/^vitae_[A-Za-z0-9_-]{43}$/)
      const [armazenado] = await tx.select().from(tokenAgente)
      expect(armazenado.tokenHash).toMatch(/^[a-f0-9]{64}$/)
      expect(armazenado.tokenHash).not.toContain(primeiro.slice(6))
      expect(await existeTokenAgenteNoBanco(tx)).toBe(true)
      expect(await validarTokenAgenteNoBanco(primeiro, tx)).toBe(true)

      const segundo = await gerarTokenAgenteNoBanco('narrador', tx)
      expect(segundo).not.toBe(primeiro)
      expect(await validarTokenAgenteNoBanco(primeiro, tx)).toBe(false)
      expect(await validarTokenAgenteNoBanco(segundo, tx)).toBe(true)

      await revogarTokenAgenteNoBanco('narrador', tx)
      expect(await validarTokenAgenteNoBanco(segundo, tx)).toBe(false)
      expect(await existeTokenAgenteNoBanco(tx)).toBe(false)
    })
  })

  it('recusa formatos inválidos sem consultar outro segredo', async () => {
    await semPersistir(async (tx) => {
      await gerarTokenAgenteNoBanco('narrador', tx)
      for (const invalido of ['', 'vitae_', 'vitae_curto', 'x'.repeat(49), `vitae_${'a'.repeat(43)}!`]) {
        expect(await validarTokenAgenteNoBanco(invalido, tx)).toBe(false)
      }
    })
  })

  it('não deixa outro papel gerar ou revogar o token', async () => {
    await semPersistir(async (tx) => {
      const token = await gerarTokenAgenteNoBanco('narrador', tx)
      await expect(gerarTokenAgenteNoBanco('jogador', tx)).rejects.toThrow('Acesso negado')
      await expect(revogarTokenAgenteNoBanco('jogador', tx)).rejects.toThrow('Acesso negado')
      expect(await validarTokenAgenteNoBanco(token, tx)).toBe(true)
    })
  })
})

describe('lerTokenBearer', () => {
  it('extrai o token do cabeçalho Authorization', () => {
    expect(lerTokenBearer(new Headers({ authorization: 'Bearer vitae_abc' }))).toBe('vitae_abc')
    expect(lerTokenBearer(new Headers({ authorization: 'bearer   vitae_abc ' }))).toBe('vitae_abc')
    expect(lerTokenBearer(new Headers({ authorization: 'Basic abc' }))).toBeNull()
    expect(lerTokenBearer(new Headers())).toBeNull()
  })
})
