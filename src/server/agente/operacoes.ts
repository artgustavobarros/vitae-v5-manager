import { randomUUID } from 'node:crypto'
import { z } from 'zod'

import { modeloAntagonistaSchema } from '#/domain/bestiario'
import { TIPOS_ANTAGONISTA } from '#/domain/classificacao-antagonistas'
import {
  adicionarParticipante,
  alternarCondicaoParticipante,
  alternarRevelarVitalidade,
  aplicarDanoInimigo,
  avancarTurno,
  CONDICOES_COMBATE_V5,
  exigirOrdemCompleta,
  exigirParticipanteNoCombate,
  removerParticipante,
  reordenarParticipantes,
  voltarTurno,
} from '#/domain/combate'
import { identificadorSchema, LIMITE_ITENS } from '#/domain/limites-entrada'
import { entradaParticipantesSchema, montarParticipantes, type EntradaParticipantes } from '#/domain/montagem-combate'
import { inimigoPreCombateSchema, preCombateSchema } from '#/domain/pre-combate'
import { configuracaoRelogioSchema } from '#/domain/relogios'
import {
  alterarCombateAtivoNoBanco,
  carregarCombateNoBanco,
  encerrarCombateNoBanco,
  iniciarCombateNoBanco,
  listarPersonagensParaCombateNoBanco,
} from '#/server/combate-db'
import { barramento } from '#/server/eventos'
import {
  carregarPreCombateNoBanco,
  excluirPreCombateNoBanco,
  listarPreCombatesNoBanco,
  salvarPreCombateNoBanco,
} from '#/server/pre-combate-db'
import { listarRelogiosNoBanco, moverRelogioNoBanco, salvarRelogioNoBanco } from '#/server/relogios-db'
import {
  carregarModeloBestiarioNoBanco,
  listarModelosBestiarioNoBanco,
  salvarModeloBestiarioNoBanco,
} from '#/server/revisao-bestiario-db'

/**
 * Operações do Agente do Narrador. Cada uma chama as mesmas funções de banco e regras
 * do domínio usadas pelo site e emite os mesmos eventos de tempo real. O guia da API
 * é gerado a partir desta lista; o token já foi validado antes de chegar aqui.
 */

export type GrupoOperacao = 'Antagonistas' | 'Pré-Combates' | 'Combate' | 'Relógios'

export type Operacao = {
  nome: string
  grupo: GrupoOperacao
  descricao: string
  entrada: z.ZodObject
  exemplo?: Record<string, unknown>
  executar: (dados: never) => Promise<unknown>
}

function operacao<S extends z.ZodObject>(definicao: {
  nome: string
  grupo: GrupoOperacao
  descricao: string
  entrada: S
  exemplo?: z.input<S>
  executar: (dados: z.output<S>) => Promise<unknown>
}): Operacao {
  return definicao as unknown as Operacao
}

export class ConfirmacaoNecessaria extends Error {}

function exigirConfirmacao(confirmar: boolean | undefined, aviso: string) {
  if (!confirmar) throw new ConfirmacaoNecessaria(`${aviso} Pergunte ao Narrador e repita com "confirmar": true.`)
}

const semEntrada = z.object({})
const confirmarSchema = z.boolean().optional()
const emitirCombate = () => barramento.emitir({ tipo: 'mudanca', escopo: 'combate' })
const emitirRelogios = () => barramento.emitir({ tipo: 'mudanca', escopo: 'relogios' })
const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const idsCondicoes = CONDICOES_COMBATE_V5.map((c) => c.id) as [string, ...string[]]

async function prepararParticipantes(entrada: EntradaParticipantes, nomesExistentes: string[] = []) {
  const [personagens, modelos, preCombate] = await Promise.all([
    listarPersonagensParaCombateNoBanco(),
    listarModelosBestiarioNoBanco(),
    entrada.preCombateId ? carregarPreCombateNoBanco(entrada.preCombateId) : Promise.resolve(null),
  ])
  return montarParticipantes(entrada, { personagens, modelos, preCombate }, nomesExistentes)
}

async function resumoCombate() {
  const combate = await carregarCombateNoBanco()
  if (!combate) return { ativo: false }
  return {
    ativo: true,
    rodada: combate.rodada,
    turnoAtual: combate.turnoAtual,
    participantes: combate.participantes.map((p, indice) => ({
      indice,
      id: p.id,
      tipo: p.tipo,
      nome: p.nome,
      agindo: indice === combate.turnoAtual,
      condicoes: p.condicoes,
      ...(p.tipo === 'inimigo'
        ? { vitalidade: `${p.danoVitalidade.superficial}/${p.danoVitalidade.agravado} de ${p.vitalidadeMax}`,
            vontade: `${p.danoVontade.superficial}/${p.danoVontade.agravado} de ${p.vontadeMax}`,
            vitalidadeRevelada: p.revelarVitalidade, modeloId: p.modeloId ?? null }
        : { personagemId: p.personagemId, condicaoPersonagem: p.condicaoPersonagem ?? null }),
    })),
  }
}

async function alterarCombate(alterar: Parameters<typeof alterarCombateAtivoNoBanco>[0]) {
  await alterarCombateAtivoNoBanco(alterar)
  emitirCombate()
  return resumoCombate()
}

const preCombateEntradaSchema = preCombateSchema.extend({
  inimigos: z.array(inimigoPreCombateSchema.extend({ id: identificadorSchema.optional() })).max(LIMITE_ITENS),
})

// A regra "atual ≤ total" é validada de novo em salvarRelogioNoBanco.
const relogioEntradaSchema = z.object({ ...configuracaoRelogioSchema.shape, id: z.string().uuid().optional() })

const UUID_EXEMPLO = '00000000-0000-4000-8000-000000000000'

export const OPERACOES: Operacao[] = [
  // ── Antagonistas ──────────────────────────────────────────────
  operacao({
    nome: 'listar_antagonistas', grupo: 'Antagonistas',
    descricao: 'Lista os Modelos (resumo), com filtro opcional por texto no nome/etiquetas e por Tipo.',
    entrada: z.object({ busca: z.string().max(120).optional(), tipo: z.enum(TIPOS_ANTAGONISTA).optional() }),
    exemplo: { busca: 'sabá' },
    executar: async ({ busca, tipo }) => {
      const termo = busca ? normalizar(busca) : null
      return (await listarModelosBestiarioNoBanco())
        .filter((m) => !tipo || m.categoria === tipo)
        .filter((m) => !termo || normalizar([m.nome, ...(m.etiquetas ?? [])].join(' ')).includes(termo))
        .map((m) => ({
          id: m.id, nome: m.nome, tipo: m.categoria, etiquetas: m.etiquetas ?? [],
          formato: m.fichaCompleta ? 'completa' : 'simplificada', vitalidade: m.vitalidade, vontade: m.vontade,
        }))
    },
  }),
  operacao({
    nome: 'ver_antagonista', grupo: 'Antagonistas',
    descricao: 'Devolve o Modelo completo, pronto para editar e reenviar em salvar_antagonista.',
    entrada: z.object({ id: z.string().uuid() }),
    executar: async ({ id }) => {
      const modelo = await carregarModeloBestiarioNoBanco(id)
      if (!modelo) throw new Error('Modelo não encontrado.')
      return modelo
    },
  }),
  operacao({
    nome: 'salvar_antagonista', grupo: 'Antagonistas',
    descricao: 'Sem id cria um Modelo; com id substitui o Modelo inteiro. Ficha Simplificada: paradaFisico/Social/Mental numéricas, sem fichaCompleta. Ficha Completa: as três paradas null e fichaCompleta preenchida. Para duplicar, leia com ver_antagonista e envie sem id.',
    entrada: z.object({ modelo: modeloAntagonistaSchema }),
    exemplo: { modelo: {
      nome: 'Capanga armado', categoria: 'Mortal', etiquetas: ['Ataque'],
      paradaFisico: 4, paradaSocial: 2, paradaMental: 2, vitalidade: 5, vontade: 3,
      paradasExcepcionais: [{ nome: 'Armas de Fogo', valor: 5 }],
      especiais: [{ nome: 'Colete', descricao: 'Armadura 2 contra balas.' }],
      notas: 'Dificuldade 3/2',
    } },
    executar: ({ modelo }) => salvarModeloBestiarioNoBanco(modelo),
  }),

  // ── Pré-Combates ──────────────────────────────────────────────
  operacao({
    nome: 'listar_pre_combates', grupo: 'Pré-Combates',
    descricao: 'Lista os Pré-Combates salvos com seus Inimigos (nome e modeloId).',
    entrada: semEntrada,
    executar: async () => (await listarPreCombatesNoBanco()).map((p) => ({
      id: p.id, nome: p.nome, inimigos: p.inimigos.map((i) => ({ id: i.id, nome: i.nome, modeloId: i.modeloId })),
    })),
  }),
  operacao({
    nome: 'ver_pre_combate', grupo: 'Pré-Combates',
    descricao: 'Devolve o Pré-Combate completo, incluindo as customizações dos Inimigos.',
    entrada: z.object({ id: z.string().uuid() }),
    executar: async ({ id }) => {
      const preCombate = await carregarPreCombateNoBanco(id)
      if (!preCombate) throw new Error('Pré-Combate não encontrado.')
      return preCombate
    },
  }),
  operacao({
    nome: 'salvar_pre_combate', grupo: 'Pré-Combates',
    descricao: 'Sem id cria; com id substitui o Pré-Combate inteiro. Cada Inimigo aponta para um modeloId existente e pode sobrescrever vitalidadeMax, vontadeMax, paradas, fichaCompleta, especiais e notas sem alterar o Modelo. Poderes não escolhidos são sorteados ao iniciar o Combate.',
    entrada: z.object({ preCombate: preCombateEntradaSchema }),
    exemplo: { preCombate: { nome: 'Emboscada no cais', inimigos: [
      { modeloId: UUID_EXEMPLO, nome: 'Capanga #1' },
      { modeloId: UUID_EXEMPLO, nome: 'Chefe dos capangas', vitalidadeMax: 8 },
    ] } },
    executar: async ({ preCombate }) => {
      if (preCombate.id && !(await carregarPreCombateNoBanco(preCombate.id))) throw new Error('Pré-Combate não encontrado.')
      return salvarPreCombateNoBanco({
      ...preCombate,
        inimigos: preCombate.inimigos.map((i) => ({ ...i, id: i.id ?? randomUUID() })),
      })
    },
  }),
  operacao({
    nome: 'excluir_pre_combate', grupo: 'Pré-Combates',
    descricao: 'Exclui um Pré-Combate salvo. Exige "confirmar": true. Não afeta Modelos nem o Combate ativo.',
    entrada: z.object({ id: z.string().uuid(), confirmar: confirmarSchema }),
    executar: async ({ id, confirmar }) => {
      exigirConfirmacao(confirmar, 'Excluir um Pré-Combate não pode ser desfeito.')
      await excluirPreCombateNoBanco(id)
      return { ok: true }
    },
  }),

  // ── Combate ───────────────────────────────────────────────────
  operacao({
    nome: 'listar_personagens', grupo: 'Combate',
    descricao: 'Personagens ativos da Crônica que podem entrar em Combate.',
    entrada: semEntrada,
    executar: async () => (await listarPersonagensParaCombateNoBanco()).map((p) => ({
      id: p.id, nome: p.nome, cla: p.cla, jogadorNome: p.jogadorNome, ehPdN: p.ehPdN,
    })),
  }),
  operacao({
    nome: 'ver_combate', grupo: 'Combate',
    descricao: 'Rodada, turno e participantes do Combate ativo. Dano no formato superficial/agravado.',
    entrada: semEntrada,
    executar: () => resumoCombate(),
  }),
  operacao({
    nome: 'iniciar_combate', grupo: 'Combate',
    descricao: 'Inicia um Combate com Personagens, um Pré-Combate e/ou Inimigos avulsos (modeloId + quantidade). Ordem: Personagens, Pré-Combate, avulsos. Se já houver Combate ativo, ele é encerrado e é preciso "confirmar": true.',
    entrada: entradaParticipantesSchema.extend({ confirmar: confirmarSchema }),
    exemplo: { preCombateId: UUID_EXEMPLO, personagemIds: [UUID_EXEMPLO], inimigos: [{ modeloId: UUID_EXEMPLO, quantidade: 2 }] },
    executar: async ({ confirmar, ...entrada }) => {
      if (await carregarCombateNoBanco()) exigirConfirmacao(confirmar, 'Já existe um Combate ativo, que será encerrado.')
      await iniciarCombateNoBanco(await prepararParticipantes(entrada))
      emitirCombate()
      return resumoCombate()
    },
  }),
  operacao({
    nome: 'adicionar_ao_combate', grupo: 'Combate',
    descricao: 'Adiciona Personagens, os Inimigos de um Pré-Combate e/ou Inimigos avulsos ao fim da ordem do Combate ativo.',
    entrada: entradaParticipantesSchema,
    exemplo: { inimigos: [{ modeloId: UUID_EXEMPLO, quantidade: 1, nome: 'Reforço' }] },
    executar: async (entrada) => {
      const atual = await carregarCombateNoBanco()
      if (!atual) throw new Error('Nenhum combate ativo')
      const novos = await prepararParticipantes(entrada, atual.participantes.map((p) => p.nome))
      return alterarCombate((c) => novos.reduce(adicionarParticipante, c))
    },
  }),
  operacao({
    nome: 'remover_do_combate', grupo: 'Combate',
    descricao: 'Retira um participante do Combate ativo.',
    entrada: z.object({ participanteId: identificadorSchema }),
    executar: ({ participanteId }) => alterarCombate((c) => {
      exigirParticipanteNoCombate(c, participanteId)
      return removerParticipante(c, participanteId)
    }),
  }),
  operacao({
    nome: 'aplicar_dano_inimigo', grupo: 'Combate',
    descricao: 'Define o dano TOTAL (não soma) da trilha de um Inimigo: superficial e agravado. Pode adicionar uma condição junto. Dano de Personagem fica na Ficha, fora desta API.',
    entrada: z.object({
      participanteId: identificadorSchema,
      trilha: z.enum(['vitalidade', 'vontade']),
      superficial: z.int().min(0),
      agravado: z.int().min(0),
      condicao: z.enum(idsCondicoes).optional(),
    }),
    exemplo: { participanteId: 'id-do-participante', trilha: 'vitalidade', superficial: 2, agravado: 1 },
    executar: ({ participanteId, trilha, superficial, agravado, condicao }) => alterarCombate((c) => {
      exigirParticipanteNoCombate(c, participanteId, 'inimigo')
      return aplicarDanoInimigo(c, participanteId, trilha, { superficial, agravado }, condicao)
    }),
  }),
  operacao({
    nome: 'alternar_condicao', grupo: 'Combate',
    descricao: `Liga ou desliga uma condição de um participante. Condições: ${CONDICOES_COMBATE_V5.map((c) => `${c.id} (${c.nome})`).join(', ')}.`,
    entrada: z.object({ participanteId: identificadorSchema, condicao: z.enum(idsCondicoes) }),
    executar: ({ participanteId, condicao }) => alterarCombate((c) => {
      exigirParticipanteNoCombate(c, participanteId)
      return alternarCondicaoParticipante(c, participanteId, condicao)
    }),
  }),
  operacao({
    nome: 'revelar_vitalidade', grupo: 'Combate',
    descricao: 'Mostra ou oculta a Vitalidade de um Inimigo na exibição pública.',
    entrada: z.object({ participanteId: identificadorSchema, revelar: z.boolean() }),
    executar: ({ participanteId, revelar }) => alterarCombate((c) => {
      exigirParticipanteNoCombate(c, participanteId, 'inimigo')
      return alternarRevelarVitalidade(c, participanteId, revelar)
    }),
  }),
  operacao({
    nome: 'reordenar_combate', grupo: 'Combate',
    descricao: 'Define a ordem de turnos com todos os ids de participantes, na nova ordem.',
    entrada: z.object({ ordemIds: z.array(identificadorSchema).max(LIMITE_ITENS) }),
    executar: ({ ordemIds }) => alterarCombate((c) => {
      exigirOrdemCompleta(c, ordemIds)
      return reordenarParticipantes(c, ordemIds)
    }),
  }),
  operacao({
    nome: 'passar_turno', grupo: 'Combate',
    descricao: 'Avança ou volta o turno do Combate ativo; a Rodada muda ao dar a volta na ordem.',
    entrada: z.object({ direcao: z.enum(['avancar', 'voltar']).default('avancar') }),
    executar: ({ direcao }) => alterarCombate(direcao === 'voltar' ? voltarTurno : avancarTurno),
  }),
  operacao({
    nome: 'encerrar_combate', grupo: 'Combate',
    descricao: 'Encerra o Combate ativo. Exige "confirmar": true.',
    entrada: z.object({ confirmar: confirmarSchema }),
    executar: async ({ confirmar }) => {
      exigirConfirmacao(confirmar, 'Encerrar o Combate tira a cena da mesa.')
      await encerrarCombateNoBanco()
      emitirCombate()
      return { ok: true }
    },
  }),

  // ── Relógios ──────────────────────────────────────────────────
  operacao({
    nome: 'listar_relogios', grupo: 'Relógios',
    descricao: 'Lista os Relógios em uso, com etapas atuais, total e visibilidade pública.',
    entrada: semEntrada,
    executar: async () => (await listarRelogiosNoBanco('narrador')).map((r) => ({
      id: r.id, nome: r.nome, tituloPublico: r.tituloPublico ?? null, atual: r.atual, total: r.total, visivel: r.visivel,
    })),
  }),
  operacao({
    nome: 'salvar_relogio', grupo: 'Relógios',
    descricao: 'Sem id cria um Relógio; com id substitui nome, título público, total, valor atual e visibilidade.',
    entrada: z.object({ relogio: relogioEntradaSchema }),
    exemplo: { relogio: { nome: 'Caçada da Segunda Inquisição', tituloPublico: 'Sirenes ao longe', total: 6, atual: 0, visivel: true } },
    executar: async ({ relogio }) => {
      // O agente edita o estado atual: usa a revisão vigente em vez de detectar edição concorrente.
      const anterior = relogio.id ? (await listarRelogiosNoBanco('narrador')).find((r) => r.id === relogio.id) : undefined
      if (relogio.id && !anterior) throw new Error('Relógio não encontrado.')
      const salvo = await salvarRelogioNoBanco('narrador', { ...relogio, id: relogio.id ?? randomUUID() }, anterior?.revisao ?? null)
      emitirRelogios()
      return salvo.relogio
    },
  }),
  operacao({
    nome: 'mover_relogio', grupo: 'Relógios',
    descricao: 'Aumenta (passos positivos) ou diminui (negativos) as etapas de um Relógio, sem passar de zero nem do total.',
    entrada: z.object({ id: z.string().uuid(), passos: z.int().min(-100).max(100).refine((n) => n !== 0, 'Use um número diferente de zero.') }),
    exemplo: { id: UUID_EXEMPLO, passos: 1 },
    executar: async ({ id, passos }) => {
      let resultado
      for (let i = 0; i < Math.abs(passos); i++) resultado = await moverRelogioNoBanco('narrador', id, passos > 0 ? 1 : -1)
      emitirRelogios()
      return resultado?.relogio
    },
  }),
]

export const OPERACOES_POR_NOME = new Map(OPERACOES.map((o) => [o.nome, o]))
