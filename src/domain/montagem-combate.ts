import { z } from 'zod'

import type { ModeloAntagonista } from './bestiario'
import { criarInimigoDeModelo, type ParticipanteCombate } from './combate'
import { LIMITE_ITENS, nomeSchema } from './limites-entrada'
import { sortearRecursosSobrenaturais } from './poderes-antagonista'
import { montarInimigosDoPreCombate, type PreCombate } from './pre-combate'

/**
 * Montagem dos participantes de um Combate a partir de Personagens, de um Pré-Combate
 * e de Modelos avulsos, com as mesmas regras da preparação na tela.
 */
export const entradaParticipantesSchema = z.object({
  preCombateId: z.string().uuid().optional(),
  personagemIds: z.array(z.string().uuid()).max(LIMITE_ITENS).optional(),
  inimigos: z.array(z.object({
    modeloId: z.string().uuid(),
    quantidade: z.int().min(1).max(20).default(1),
    nome: nomeSchema.min(1).optional(),
  })).max(LIMITE_ITENS).optional(),
})

export type EntradaParticipantes = z.input<typeof entradaParticipantesSchema>

export type PersonagemDisponivel = { id: string; nome: string; jogadorNome: string | null; ehPdN: boolean }

export function montarParticipantes(
  entrada: EntradaParticipantes,
  fontes: { personagens: PersonagemDisponivel[]; modelos: ModeloAntagonista[]; preCombate: PreCombate | null },
  nomesExistentes: string[] = [],
  aleatorio: () => number = Math.random,
): ParticipanteCombate[] {
  const dados = entradaParticipantesSchema.parse(entrada)
  const nomes = new Set(nomesExistentes)
  const participantes: ParticipanteCombate[] = []

  for (const id of new Set(dados.personagemIds ?? [])) {
    const p = fontes.personagens.find((x) => x.id === id)
    if (!p) throw new Error(`Personagem ativo não encontrado: ${id}.`)
    participantes.push({
      id: crypto.randomUUID(), tipo: 'personagem', personagemId: p.id, nome: p.nome || '(Sem nome)',
      jogadorNome: p.jogadorNome, ehPdN: p.ehPdN, ehPdn: p.ehPdN, revelarCondicao: true, condicoes: [],
    })
  }

  if (dados.preCombateId) {
    if (fontes.preCombate?.id !== dados.preCombateId) throw new Error('Pré-Combate não encontrado.')
    for (const inimigo of montarInimigosDoPreCombate(fontes.preCombate, fontes.modelos, aleatorio)) {
      participantes.push({ ...inimigo, id: crypto.randomUUID() })
    }
  }

  for (const p of participantes) nomes.add(p.nome)

  for (const pedido of dados.inimigos ?? []) {
    const modelo = fontes.modelos.find((m) => m.id === pedido.modeloId)
    if (!modelo) throw new Error(`Modelo não encontrado: ${pedido.modeloId}.`)
    for (let i = 0; i < pedido.quantidade; i++) {
      const nome = proximoNome(pedido.quantidade === 1 ? pedido.nome : undefined, pedido.nome ?? modelo.nome, nomes)
      nomes.add(nome)
      participantes.push(criarInimigoDeModelo(modelo, { id: crypto.randomUUID(), nome }, sortearRecursosSobrenaturais(modelo, {}, aleatorio)))
    }
  }

  if (participantes.length === 0) throw new Error('Informe pelo menos um participante.')
  return participantes
}

function proximoNome(exato: string | undefined, prefixo: string, usados: Set<string>) {
  if (exato && !usados.has(exato)) return exato
  let numero = 1
  while (usados.has(`${prefixo} #${numero}`)) numero++
  return `${prefixo} #${numero}`
}
