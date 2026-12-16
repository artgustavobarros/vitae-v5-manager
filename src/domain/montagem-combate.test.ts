import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { criarModeloAntagonistaPadrao, modeloAntagonistaSchema } from './bestiario'
import { montarParticipantes, type PersonagemDisponivel } from './montagem-combate'

const carnical = modeloAntagonistaSchema.parse({ ...criarModeloAntagonistaPadrao(), id: randomUUID(), nome: 'Carniçal', categoria: 'Carniçal' })
const pcId = randomUUID()
const helena: PersonagemDisponivel = { id: randomUUID(), nome: 'Helena', jogadorNome: 'Ana', ehPdN: false }

describe('montarParticipantes', () => {
  it('junta Personagens, Pré-Combate e Inimigos avulsos numerados', () => {
    const participantes = montarParticipantes(
      { personagemIds: [helena.id], inimigos: [{ modeloId: carnical.id!, quantidade: 2 }], preCombateId: pcId },
      {
        personagens: [helena],
        modelos: [carnical],
        preCombate: { id: pcId, nome: 'Cais', inimigos: [{ id: 'x', modeloId: carnical.id!, nome: 'Carniçal chefe' }] },
      },
    )

    expect(participantes.map((p) => p.nome)).toEqual(['Helena', 'Carniçal chefe', 'Carniçal #1', 'Carniçal #2'])
    expect(participantes[0]).toMatchObject({ tipo: 'personagem', personagemId: helena.id, jogadorNome: 'Ana', revelarCondicao: true })
    expect(new Set(participantes.map((p) => p.id)).size).toBe(4)
  })

  it('usa o nome escolhido e evita repetir nomes já presentes no Combate', () => {
    const participantes = montarParticipantes(
      { inimigos: [{ modeloId: carnical.id!, quantidade: 1, nome: 'Guarda' }, { modeloId: carnical.id!, quantidade: 1 }] },
      { personagens: [], modelos: [carnical], preCombate: null },
      ['Carniçal #1'],
    )
    expect(participantes.map((p) => p.nome)).toEqual(['Guarda', 'Carniçal #2'])
  })

  it('recusa Personagem inativo ou inexistente e Modelo inexistente', () => {
    expect(() => montarParticipantes({ personagemIds: [randomUUID()] }, { personagens: [], modelos: [], preCombate: null }))
      .toThrow('Personagem ativo não encontrado')
    expect(() => montarParticipantes({ inimigos: [{ modeloId: randomUUID(), quantidade: 1 }] }, { personagens: [], modelos: [], preCombate: null }))
      .toThrow('Modelo não encontrado')
    expect(() => montarParticipantes({ preCombateId: randomUUID() }, { personagens: [], modelos: [], preCombate: null }))
      .toThrow('Pré-Combate não encontrado')
  })

  it('exige pelo menos um participante', () => {
    expect(() => montarParticipantes({}, { personagens: [], modelos: [], preCombate: null }))
      .toThrow('Informe pelo menos um participante')
  })

  it('não repete o mesmo Personagem', () => {
    const participantes = montarParticipantes(
      { personagemIds: [helena.id, helena.id] },
      { personagens: [helena], modelos: [], preCombate: null },
    )
    expect(participantes).toHaveLength(1)
  })
})
