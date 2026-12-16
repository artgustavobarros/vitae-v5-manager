import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { criarModeloAntagonistaPadrao, modeloAntagonistaSchema, type ModeloAntagonista } from './bestiario'
import { montarInimigosDoPreCombate, type PreCombate } from './pre-combate'

const modelo = (dados: Partial<ModeloAntagonista>): ModeloAntagonista =>
  modeloAntagonistaSchema.parse({ ...criarModeloAntagonistaPadrao(), id: randomUUID(), ...dados })

describe('montarInimigosDoPreCombate', () => {
  it('cria um Inimigo por entrada, com a customização sobre o Modelo', () => {
    const carnical = modelo({ nome: 'Carniçal', categoria: 'Carniçal', vitalidade: 6, notas: 'Original' })
    const preCombate: PreCombate = {
      nome: 'Emboscada',
      inimigos: [
        { id: 'a', modeloId: carnical.id!, nome: 'Carniçal #1' },
        { id: 'b', modeloId: carnical.id!, nome: 'Carniçal chefe', vitalidadeMax: 9, notas: 'Lidera' },
      ],
    }

    const inimigos = montarInimigosDoPreCombate(preCombate, [carnical])

    expect(inimigos).toHaveLength(2)
    expect(inimigos[0]).toMatchObject({ id: 'a', tipo: 'inimigo', nome: 'Carniçal #1', vitalidadeMax: 6, modeloId: carnical.id })
    expect(inimigos[1]).toMatchObject({ id: 'b', nome: 'Carniçal chefe', vitalidadeMax: 9, notas: 'Lidera' })
    expect(inimigos.every((i) => i.danoVitalidade.superficial === 0 && i.revelarVitalidade === false)).toBe(true)
  })

  it('recusa um Pré-Combate que aponta para Modelo inexistente', () => {
    const preCombate: PreCombate = { nome: 'Quebrado', inimigos: [{ id: 'a', modeloId: randomUUID(), nome: 'Fantasma' }] }
    expect(() => montarInimigosDoPreCombate(preCombate, [])).toThrow('Modelo não encontrado para Fantasma')
  })
})
