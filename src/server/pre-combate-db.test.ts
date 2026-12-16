import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { db } from '#/db'
import { modeloAntagonista } from '#/db/schema'
import { excluirPreCombateNoBanco, listarPreCombatesNoBanco, salvarPreCombateNoBanco } from './pre-combate-db'

async function semPersistir(executar: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<void>) {
  const reverter = new Error('Reverter os dados do teste de Pré-Combate')
  try {
    await db.transaction(async (tx) => { await executar(tx); throw reverter })
  } catch (erro) { if (erro !== reverter) throw erro }
}

describe('Pré-Combate persistido', () => {
  it('cria, edita, lista e exclui um Pré-Combate', async () => {
    await semPersistir(async (tx) => {
      const [modelo] = await tx.insert(modeloAntagonista).values({ nome: `Modelo ${randomUUID()}` }).returning()
      const criado = await salvarPreCombateNoBanco({
        nome: 'Emboscada no cais',
        inimigos: [{ id: 'a', modeloId: modelo.id, nome: 'Capanga #1' }],
      }, tx)
      expect(criado.id).toBeDefined()

      const editado = await salvarPreCombateNoBanco({ ...criado, nome: 'Emboscada no porto' }, tx)
      expect(editado.id).toBe(criado.id)
      expect((await listarPreCombatesNoBanco(tx)).find((p) => p.id === criado.id)?.nome).toBe('Emboscada no porto')

      await excluirPreCombateNoBanco(criado.id!, tx)
      expect((await listarPreCombatesNoBanco(tx)).some((p) => p.id === criado.id)).toBe(false)
    })
  })

  it('recusa Inimigos de Modelos inexistentes', async () => {
    await semPersistir(async (tx) => {
      await expect(salvarPreCombateNoBanco({
        nome: 'Quebrado',
        inimigos: [{ id: 'a', modeloId: randomUUID(), nome: 'Fantasma' }],
      }, tx)).rejects.toThrow('Modelo não encontrado para Fantasma')
    })
  })

  it('avisa ao excluir um Pré-Combate inexistente', async () => {
    await semPersistir(async (tx) => {
      await expect(excluirPreCombateNoBanco(randomUUID(), tx)).rejects.toThrow('Pré-Combate não encontrado')
    })
  })
})
