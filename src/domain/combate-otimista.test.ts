import { describe, expect, it } from 'vitest'

import type { Combate, ParticipanteCombate } from './combate'
import { preverCombate } from './combate-otimista'

const inimigo = {
  id: 'i1', tipo: 'inimigo', nome: 'Carniçal', vitalidadeMax: 5, vontadeMax: 4,
  danoVitalidade: { superficial: 0, agravado: 0 }, danoVontade: { superficial: 0, agravado: 0 },
  paradas: { fisico: 4, social: 2, mental: 2, excepcionais: [] }, especiais: [], notas: '',
  revelarVitalidade: false, condicoes: [], etiquetas: [],
} as unknown as ParticipanteCombate
const personagem = {
  id: 'p1', tipo: 'personagem', nome: 'Lucas', personagemId: '11111111-1111-4111-8111-111111111111', ehPdn: false, condicoes: [],
  condicaoPersonagem: { vitalidadeMax: 5, vontadeMax: 4, danoVitalidade: { superficial: 0, agravado: 0 }, danoVontade: { superficial: 0, agravado: 0 }, fome: 1 },
} as unknown as ParticipanteCombate
const combate = { id: 'c', rodada: 1, turnoAtual: 0, ativo: true, participantes: [personagem, inimigo] } as Combate

describe('preverCombate', () => {
  it('não faz nada sem Combate', () => expect(preverCombate(null, { tipo: 'avancar-turno' })).toBeNull())

  it('avança o turno', () => expect(preverCombate(combate, { tipo: 'avancar-turno' })?.turnoAtual).toBe(1))

  it('aplica dano ao inimigo', () => {
    const novo = preverCombate(combate, { tipo: 'dano-inimigo', participanteId: 'i1', trilha: 'vitalidade', dano: { superficial: 2, agravado: 0 } })
    expect(novo?.participantes[1]).toMatchObject({ danoVitalidade: { superficial: 2, agravado: 0 } })
  })

  it('mantém o estado se a regra recusar (Torpor em quem não é vampiro)', () => {
    expect(preverCombate(combate, { tipo: 'condicao', participanteId: 'i1', condicaoId: 'torpor' })).toBe(combate)
  })

  it('alterna condição e visibilidade', () => {
    const c1 = preverCombate(combate, { tipo: 'condicao', participanteId: 'i1', condicaoId: 'cego' })
    expect(c1?.participantes[1]).toMatchObject({ condicoes: ['cego'] })
    expect(preverCombate(combate, { tipo: 'revelar-inimigo', participanteId: 'i1' })?.participantes[1]).toMatchObject({ revelarVitalidade: true })
    expect(preverCombate(combate, { tipo: 'revelar-personagem', participanteId: 'p1', revelar: true })?.participantes[0]).toMatchObject({ revelarCondicao: true })
  })

  it('remove participante e acerta o turno', () => {
    const novo = preverCombate({ ...combate, turnoAtual: 1 }, { tipo: 'remover', participanteId: 'p1' })
    expect(novo).toMatchObject({ turnoAtual: 0 })
    expect(novo?.participantes).toHaveLength(1)
  })

  it('altera dano e Fome do Personagem na condição lida da Ficha', () => {
    const dano = preverCombate(combate, { tipo: 'dano-personagem', personagemId: '11111111-1111-4111-8111-111111111111', trilha: 'vontade', dano: { superficial: 1, agravado: 1 } })
    expect(dano?.participantes[0]).toMatchObject({ condicaoPersonagem: { danoVontade: { superficial: 1, agravado: 1 } } })
    const fome = preverCombate(combate, { tipo: 'fome-personagem', personagemId: '11111111-1111-4111-8111-111111111111', fome: 3 })
    expect(fome?.participantes[0]).toMatchObject({ condicaoPersonagem: { fome: 3 } })
  })
})
