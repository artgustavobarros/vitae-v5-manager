import { beforeEach, describe, expect, it, vi } from 'vitest'

import { iniciarCombate, type Combate } from '#/domain/combate'

// Combate em memória; as regras do domínio rodam de verdade.
const memoria = vi.hoisted(() => ({ combate: null as Combate | null }))

vi.mock('#/server/combate-db', () => ({
  carregarCombateNoBanco: async () => memoria.combate,
  alterarCombateAtivoNoBanco: async (alterar: (c: Combate) => Combate) => {
    if (!memoria.combate) throw new Error('Nenhum combate ativo')
    memoria.combate = alterar(memoria.combate)
    return memoria.combate
  },
  encerrarCombateNoBanco: async () => { memoria.combate = null },
  iniciarCombateNoBanco: async () => {},
  listarPersonagensParaCombateNoBanco: async () => [],
}))

import { OPERACOES_POR_NOME } from './operacoes'

const executar = (nome: string, dados: unknown) => {
  const op = OPERACOES_POR_NOME.get(nome)!
  return op.executar(op.entrada.parse(dados) as never)
}

const inimigo = {
  id: 'guarda', tipo: 'inimigo' as const, nome: 'Guarda', vitalidadeMax: 5,
  danoVitalidade: { superficial: 0, agravado: 0 }, vontadeMax: 3, danoVontade: { superficial: 0, agravado: 0 },
  revelarVitalidade: false, paradas: { fisico: 3, social: 2, mental: 2, excepcionais: [] }, especiais: [], notas: '', condicoes: [],
}
const personagem = { id: 'lucas', tipo: 'personagem' as const, nome: 'Lucas', personagemId: '123e4567-e89b-12d3-a456-426614174000', ehPdn: false, condicoes: [] }

beforeEach(() => { memoria.combate = iniciarCombate([personagem, structuredClone(inimigo)]) })

describe('Operações de Combate do agente', () => {
  it('aplica dano em Inimigo e recusa Personagem ou id desconhecido, sem alterar nada', async () => {
    await executar('aplicar_dano_inimigo', { participanteId: 'guarda', trilha: 'vitalidade', superficial: 2, agravado: 1 })
    expect(memoria.combate!.participantes[1]).toMatchObject({ danoVitalidade: { superficial: 2, agravado: 1 } })

    const antes = structuredClone(memoria.combate)
    await expect(executar('aplicar_dano_inimigo', { participanteId: 'lucas', trilha: 'vitalidade', superficial: 1, agravado: 0 }))
      .rejects.toThrow('Lucas não é um Inimigo')
    await expect(executar('revelar_vitalidade', { participanteId: 'lucas', revelar: true })).rejects.toThrow('não é um Inimigo')
    await expect(executar('remover_do_combate', { participanteId: 'ninguem' })).rejects.toThrow('Participante não encontrado')
    await expect(executar('alternar_condicao', { participanteId: 'ninguem', condicao: 'agarrado' })).rejects.toThrow('Participante não encontrado')
    expect(memoria.combate).toEqual(antes)
  })

  it('reordena só com a lista completa', async () => {
    await expect(executar('reordenar_combate', { ordemIds: ['guarda'] })).rejects.toThrow('Informe todos os participantes')
    await executar('reordenar_combate', { ordemIds: ['guarda', 'lucas'] })
    expect(memoria.combate!.participantes.map((p) => p.id)).toEqual(['guarda', 'lucas'])
  })

  it('pede confirmação para encerrar ou substituir o Combate ativo', async () => {
    await expect(executar('encerrar_combate', {})).rejects.toThrow('"confirmar": true')
    await expect(executar('iniciar_combate', { personagemIds: [] })).rejects.toThrow('"confirmar": true')
    expect(memoria.combate).not.toBeNull()
    await executar('encerrar_combate', { confirmar: true })
    expect(memoria.combate).toBeNull()
  })
})
