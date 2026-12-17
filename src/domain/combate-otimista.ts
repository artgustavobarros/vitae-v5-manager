import {
  alternarCondicaoParticipante,
  alternarRevelarVitalidade,
  aplicarDanoInimigo,
  avancarTurno,
  definirRevelarCondicao,
  removerParticipante,
  voltarTurno,
  type Combate,
} from './combate'
import type { Dano } from './trilhas'

/** Estado do Combate como o Narrador o vê: o Combate mais a condição lida da Ficha dos Personagens. */
type EstadoComFicha = Combate & {
  participantes: Array<Combate['participantes'][number] & { condicaoPersonagem?: CondicaoPersonagem }>
}
type CondicaoPersonagem = {
  vitalidadeMax: number
  vontadeMax: number
  danoVitalidade: Dano
  danoVontade: Dano
  fome: number
}

export type AlteracaoOtimistaCombate =
  | { tipo: 'avancar-turno' }
  | { tipo: 'voltar-turno' }
  | { tipo: 'remover'; participanteId: string }
  | { tipo: 'dano-inimigo'; participanteId: string; trilha: 'vitalidade' | 'vontade'; dano: Dano; condicaoAdicionar?: string }
  | { tipo: 'revelar-inimigo'; participanteId: string }
  | { tipo: 'revelar-personagem'; participanteId: string; revelar: boolean }
  | { tipo: 'condicao'; participanteId: string; condicaoId: string }
  | { tipo: 'dano-personagem'; personagemId: string; trilha: 'vitalidade' | 'vontade'; dano: Dano }
  | { tipo: 'fome-personagem'; personagemId: string; fome: number }

function alterarPersonagem<T extends EstadoComFicha>(estado: T, personagemId: string, alterar: (c: CondicaoPersonagem) => CondicaoPersonagem): T {
  return {
    ...estado,
    participantes: estado.participantes.map((p) => {
      const condicao = (p as { condicaoPersonagem?: CondicaoPersonagem }).condicaoPersonagem
      return p.tipo === 'personagem' && p.personagemId === personagemId && condicao
        ? { ...p, condicaoPersonagem: alterar(condicao) }
        : p
    }),
  }
}

function aplicar<T extends EstadoComFicha>(estado: T, alteracao: AlteracaoOtimistaCombate): T {
  switch (alteracao.tipo) {
    case 'avancar-turno': return avancarTurno(estado) as T
    case 'voltar-turno': return voltarTurno(estado) as T
    case 'remover': return removerParticipante(estado, alteracao.participanteId) as T
    case 'dano-inimigo':
      return aplicarDanoInimigo(estado, alteracao.participanteId, alteracao.trilha, alteracao.dano, alteracao.condicaoAdicionar) as T
    case 'revelar-inimigo': return alternarRevelarVitalidade(estado, alteracao.participanteId) as T
    case 'revelar-personagem': return definirRevelarCondicao(estado, alteracao.participanteId, alteracao.revelar) as T
    case 'condicao': return alternarCondicaoParticipante(estado, alteracao.participanteId, alteracao.condicaoId) as T
    case 'dano-personagem':
      return alterarPersonagem(estado, alteracao.personagemId, (c) =>
        alteracao.trilha === 'vitalidade' ? { ...c, danoVitalidade: alteracao.dano } : { ...c, danoVontade: alteracao.dano })
    case 'fome-personagem':
      return alterarPersonagem(estado, alteracao.personagemId, (c) => ({ ...c, fome: alteracao.fome }))
  }
}

/**
 * Prevê o Combate depois de uma alteração, com as mesmas regras do servidor.
 * Se a regra recusar a alteração, mantém o estado atual: o servidor devolve o erro de verdade.
 */
export function preverCombate<T extends EstadoComFicha>(estado: T | null, alteracao: AlteracaoOtimistaCombate): T | null {
  if (!estado) return estado
  try {
    return aplicar(estado, alteracao)
  } catch {
    return estado
  }
}
