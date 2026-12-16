import { describe, expect, it } from 'vitest'

import { db } from '#/db'
import { tokenAgente } from '#/db/schema'
import {
  criarTokenAgenteNoBanco,
  lerTokenBearer,
  listarAgentesNoBanco,
  revogarTokenAgenteNoBanco,
  validarTokenAgenteNoBanco,
} from './token-agente-db'

async function semPersistir(executar: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<void>) {
  const reverter = new Error('Reverter os dados do teste de Token de Agente')
  try {
    await db.transaction(async (tx) => { await executar(tx); throw reverter })
  } catch (erro) { if (erro !== reverter) throw erro }
}

describe('Tokens de Agente persistidos', () => {
  it('cria agentes com nome e token próprios, guardando só o hash', async () => {
    await semPersistir(async (tx) => {
      const forja = await criarTokenAgenteNoBanco('narrador', 'Forja de lutas', tx)
      const relogios = await criarTokenAgenteNoBanco('narrador', 'Relojoeiro', tx)
      expect(forja.token).toMatch(/^vitae_[A-Za-z0-9_-]{43}$/)
      expect(forja.token).not.toBe(relogios.token)

      const linhas = await tx.select().from(tokenAgente)
      expect(linhas.every((l) => /^[a-f0-9]{64}$/.test(l.tokenHash))).toBe(true)
      expect(JSON.stringify(linhas)).not.toContain(forja.token.slice(6))

      expect(await validarTokenAgenteNoBanco(forja.token, tx)).toEqual({ id: forja.id, nome: 'Forja de lutas' })
      expect(await validarTokenAgenteNoBanco(relogios.token, tx)).toEqual({ id: relogios.id, nome: 'Relojoeiro' })
    })
  })

  it('lista os agentes sem expor tokens e registra o último uso', async () => {
    await semPersistir(async (tx) => {
      const { token } = await criarTokenAgenteNoBanco('narrador', 'Forja de lutas', tx)
      expect((await listarAgentesNoBanco(tx)).find((a) => a.nome === 'Forja de lutas')?.ultimoUsoEm).toBeNull()
      await validarTokenAgenteNoBanco(token, tx)
      const [agente] = (await listarAgentesNoBanco(tx)).filter((a) => a.nome === 'Forja de lutas')
      expect(agente.ultimoUsoEm).toBeInstanceOf(Date)
      expect(Object.keys(agente).sort()).toEqual(['criadoEm', 'id', 'nome', 'ultimoUsoEm'])
    })
  })

  it('revoga um agente sem afetar os outros', async () => {
    await semPersistir(async (tx) => {
      const forja = await criarTokenAgenteNoBanco('narrador', 'Forja de lutas', tx)
      const relogios = await criarTokenAgenteNoBanco('narrador', 'Relojoeiro', tx)
      await revogarTokenAgenteNoBanco('narrador', forja.id, tx)
      expect(await validarTokenAgenteNoBanco(forja.token, tx)).toBeNull()
      expect(await validarTokenAgenteNoBanco(relogios.token, tx)).not.toBeNull()
      expect((await listarAgentesNoBanco(tx)).map((a) => a.nome)).not.toContain('Forja de lutas')
      await expect(revogarTokenAgenteNoBanco('narrador', forja.id, tx)).rejects.toThrow('Agente não encontrado')
    })
  })

  it('exige nome válido e único, sem diferenciar maiúsculas', async () => {
    await semPersistir(async (tx) => {
      await criarTokenAgenteNoBanco('narrador', 'Forja de lutas', tx)
      await expect(criarTokenAgenteNoBanco('narrador', '  forja DE lutas ', tx)).rejects.toThrow('Já existe um agente com esse nome')
      await expect(criarTokenAgenteNoBanco('narrador', '   ', tx)).rejects.toThrow('Dê um nome ao agente')
      await expect(criarTokenAgenteNoBanco('narrador', 'x'.repeat(61), tx)).rejects.toThrow('até 60 caracteres')
    })
  })

  it('recusa formatos inválidos e outros papéis', async () => {
    await semPersistir(async (tx) => {
      const { id } = await criarTokenAgenteNoBanco('narrador', 'Forja de lutas', tx)
      for (const invalido of ['', 'vitae_', 'vitae_curto', `vitae_${'a'.repeat(43)}!`]) {
        expect(await validarTokenAgenteNoBanco(invalido, tx)).toBeNull()
      }
      await expect(criarTokenAgenteNoBanco('jogador', 'Intruso', tx)).rejects.toThrow('Acesso negado')
      await expect(revogarTokenAgenteNoBanco('jogador', id, tx)).rejects.toThrow('Acesso negado')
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
