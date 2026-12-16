import { randomUUID } from 'node:crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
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
 * Ferramentas do agente do Narrador. Cada uma chama as mesmas funções de banco e
 * regras do domínio usadas pelo site e emite os mesmos eventos de tempo real.
 * O token já foi validado antes de chegar aqui; o agente age como o Narrador.
 */

const INSTRUCOES = `Vitae: gerenciador da Crônica de Vampiro: A Máscara 5ª Edição. Você age como o Narrador.
Termos: Modelo (entrada da lista de Antagonistas), Pré-Combate (grupo salvo de Inimigos), Combate (só um ativo),
Inimigo (participante criado de um Modelo), Relógio (marcador de etapas). Responda e escreva em PT-BR.
Fluxo para montar uma luta: listar_antagonistas → criar Modelos que faltarem com salvar_antagonista →
salvar_pre_combate com os Inimigos → iniciar_combate com o preCombateId quando o Narrador pedir.
Para editar, leia o item primeiro (ver_*) e envie o objeto completo com o id.`

const ok = (dados: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(dados, null, 2) }] })

const emitirCombate = () => barramento.emitir({ tipo: 'mudanca', escopo: 'combate' })
const emitirRelogios = () => barramento.emitir({ tipo: 'mudanca', escopo: 'relogios' })

const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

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

const preCombateEntradaSchema = preCombateSchema.extend({
  inimigos: z.array(inimigoPreCombateSchema.extend({ id: identificadorSchema.optional() })).max(LIMITE_ITENS),
})

// A regra "atual ≤ total" é validada de novo em salvarRelogioNoBanco.
const relogioEntradaSchema = z.object({ ...configuracaoRelogioSchema.shape, id: z.string().uuid().optional() })

const idsCondicoes = CONDICOES_COMBATE_V5.map((c) => c.id) as [string, ...string[]]

export function criarServidorAgente() {
  const servidor = new McpServer({ name: 'vitae', version: '1.0.0' }, { instructions: INSTRUCOES })

  // Nem todo cliente repassa as instruções do servidor ao modelo; a ferramenta garante o acesso.
  servidor.registerTool('guia_vitae', {
    title: 'Guia do Vitae',
    description: 'Leia primeiro: termos da Crônica e o fluxo para montar Modelos, Pré-Combates e Combates.',
    annotations: { readOnlyHint: true },
  }, async () => ({ content: [{ type: 'text' as const, text: INSTRUCOES }] }))

  // ── Antagonistas ──────────────────────────────────────────────
  servidor.registerTool('listar_antagonistas', {
    title: 'Listar Antagonistas',
    description: 'Lista os Modelos de Antagonistas (resumo). Filtra por texto no nome/etiquetas e por Tipo.',
    inputSchema: { busca: z.string().max(120).optional(), tipo: z.enum(TIPOS_ANTAGONISTA).optional() },
    annotations: { readOnlyHint: true },
  }, async ({ busca, tipo }) => {
    const termo = busca ? normalizar(busca) : null
    const modelos = (await listarModelosBestiarioNoBanco())
      .filter((m) => !tipo || m.categoria === tipo)
      .filter((m) => !termo || normalizar([m.nome, ...(m.etiquetas ?? [])].join(' ')).includes(termo))
    return ok(modelos.map((m) => ({
      id: m.id, nome: m.nome, tipo: m.categoria, etiquetas: m.etiquetas ?? [],
      formato: m.fichaCompleta ? 'completa' : 'simplificada', vitalidade: m.vitalidade, vontade: m.vontade,
    })))
  })

  servidor.registerTool('ver_antagonista', {
    title: 'Ver Modelo de Antagonista',
    description: 'Devolve o Modelo completo, pronto para editar e reenviar em salvar_antagonista.',
    inputSchema: { id: z.string().uuid() },
    annotations: { readOnlyHint: true },
  }, async ({ id }) => {
    const modelo = await carregarModeloBestiarioNoBanco(id)
    if (!modelo) throw new Error('Modelo não encontrado.')
    return ok(modelo)
  })

  servidor.registerTool('salvar_antagonista', {
    title: 'Criar ou editar Modelo de Antagonista',
    description: 'Sem id cria um Modelo; com id substitui o Modelo inteiro. Ficha Simplificada: paradaFisico/Social/Mental numéricas e fichaCompleta ausente. Ficha Completa: as três paradas null e fichaCompleta preenchida. Para duplicar, leia com ver_antagonista e envie sem id.',
    inputSchema: { modelo: modeloAntagonistaSchema },
  }, async ({ modelo }) => ok(await salvarModeloBestiarioNoBanco(modelo)))

  // ── Pré-Combates ──────────────────────────────────────────────
  servidor.registerTool('listar_pre_combates', {
    title: 'Listar Pré-Combates',
    description: 'Lista os Pré-Combates salvos com seus Inimigos (nome e modeloId).',
    annotations: { readOnlyHint: true },
  }, async () => ok((await listarPreCombatesNoBanco()).map((p) => ({
    id: p.id, nome: p.nome, inimigos: p.inimigos.map((i) => ({ id: i.id, nome: i.nome, modeloId: i.modeloId })),
  }))))

  servidor.registerTool('ver_pre_combate', {
    title: 'Ver Pré-Combate',
    description: 'Devolve o Pré-Combate completo, incluindo customizações dos Inimigos.',
    inputSchema: { id: z.string().uuid() },
    annotations: { readOnlyHint: true },
  }, async ({ id }) => {
    const preCombate = await carregarPreCombateNoBanco(id)
    if (!preCombate) throw new Error('Pré-Combate não encontrado.')
    return ok(preCombate)
  })

  servidor.registerTool('salvar_pre_combate', {
    title: 'Criar ou editar Pré-Combate',
    description: 'Sem id cria; com id substitui o Pré-Combate inteiro. Cada Inimigo aponta para um modeloId existente e pode sobrescrever vitalidadeMax, vontadeMax, paradas, fichaCompleta, especiais e notas sem alterar o Modelo. Poderes não escolhidos são sorteados ao iniciar o Combate.',
    inputSchema: { preCombate: preCombateEntradaSchema },
  }, async ({ preCombate }) => ok(await salvarPreCombateNoBanco({
    ...preCombate,
    inimigos: preCombate.inimigos.map((i) => ({ ...i, id: i.id ?? randomUUID() })),
  })))

  servidor.registerTool('excluir_pre_combate', {
    title: 'Excluir Pré-Combate',
    description: 'Exclui um Pré-Combate salvo. Não afeta Modelos nem o Combate ativo.',
    inputSchema: { id: z.string().uuid() },
    annotations: { destructiveHint: true },
  }, async ({ id }) => {
    await excluirPreCombateNoBanco(id)
    return ok({ ok: true })
  })

  // ── Combate ───────────────────────────────────────────────────
  servidor.registerTool('listar_personagens', {
    title: 'Listar Personagens ativos',
    description: 'Personagens ativos da Crônica que podem entrar em Combate.',
    annotations: { readOnlyHint: true },
  }, async () => ok((await listarPersonagensParaCombateNoBanco()).map((p) => ({
    id: p.id, nome: p.nome, cla: p.cla, jogadorNome: p.jogadorNome, ehPdN: p.ehPdN,
  }))))

  servidor.registerTool('ver_combate', {
    title: 'Ver Combate ativo',
    description: 'Rodada, turno e participantes do Combate ativo. Dano no formato superficial/agravado.',
    annotations: { readOnlyHint: true },
  }, async () => ok(await resumoCombate()))

  servidor.registerTool('iniciar_combate', {
    title: 'Iniciar Combate',
    description: 'Encerra o Combate ativo, se houver, e inicia outro com Personagens, um Pré-Combate e/ou Inimigos avulsos (modeloId + quantidade). Ordem: Personagens, Pré-Combate, avulsos; reordene depois se preciso.',
    inputSchema: entradaParticipantesSchema.shape,
  }, async (entrada) => {
    await iniciarCombateNoBanco(await prepararParticipantes(entrada))
    emitirCombate()
    return ok(await resumoCombate())
  })

  servidor.registerTool('adicionar_ao_combate', {
    title: 'Adicionar ao Combate',
    description: 'Adiciona Personagens, os Inimigos de um Pré-Combate e/ou Inimigos avulsos ao fim da ordem do Combate ativo.',
    inputSchema: entradaParticipantesSchema.shape,
  }, async (entrada) => {
    const atual = await carregarCombateNoBanco()
    if (!atual) throw new Error('Nenhum combate ativo')
    const novos = await prepararParticipantes(entrada, atual.participantes.map((p) => p.nome))
    await alterarCombateAtivoNoBanco((c) => novos.reduce(adicionarParticipante, c))
    emitirCombate()
    return ok(await resumoCombate())
  })

  servidor.registerTool('remover_do_combate', {
    title: 'Remover participante',
    description: 'Retira um participante do Combate ativo.',
    inputSchema: { participanteId: identificadorSchema },
    annotations: { destructiveHint: true },
  }, async ({ participanteId }) => {
    await alterarCombateAtivoNoBanco((c) => removerParticipante(c, participanteId))
    emitirCombate()
    return ok(await resumoCombate())
  })

  servidor.registerTool('aplicar_dano_inimigo', {
    title: 'Aplicar dano a Inimigo',
    description: 'Define o dano total (não soma) da trilha de um Inimigo: superficial e agravado. Pode adicionar uma condição junto.',
    inputSchema: {
      participanteId: identificadorSchema,
      trilha: z.enum(['vitalidade', 'vontade']),
      superficial: z.int().min(0),
      agravado: z.int().min(0),
      condicao: z.enum(idsCondicoes).optional(),
    },
  }, async ({ participanteId, trilha, superficial, agravado, condicao }) => {
    await alterarCombateAtivoNoBanco((c) => aplicarDanoInimigo(c, participanteId, trilha, { superficial, agravado }, condicao))
    emitirCombate()
    return ok(await resumoCombate())
  })

  servidor.registerTool('alternar_condicao', {
    title: 'Alternar condição',
    description: `Liga ou desliga uma condição de um participante. Condições: ${CONDICOES_COMBATE_V5.map((c) => `${c.id} (${c.nome})`).join(', ')}.`,
    inputSchema: { participanteId: identificadorSchema, condicao: z.enum(idsCondicoes) },
  }, async ({ participanteId, condicao }) => {
    await alterarCombateAtivoNoBanco((c) => {
      if (!c.participantes.some((p) => p.id === participanteId)) throw new Error('Participante não encontrado no combate')
      return alternarCondicaoParticipante(c, participanteId, condicao)
    })
    emitirCombate()
    return ok(await resumoCombate())
  })

  servidor.registerTool('revelar_vitalidade', {
    title: 'Revelar Vitalidade de Inimigo',
    description: 'Mostra ou oculta a Vitalidade de um Inimigo na exibição pública.',
    inputSchema: { participanteId: identificadorSchema, revelar: z.boolean() },
  }, async ({ participanteId, revelar }) => {
    await alterarCombateAtivoNoBanco((c) => alternarRevelarVitalidade(c, participanteId, revelar))
    emitirCombate()
    return ok(await resumoCombate())
  })

  servidor.registerTool('reordenar_combate', {
    title: 'Reordenar participantes',
    description: 'Define a ordem de turnos com todos os ids de participantes, na nova ordem.',
    inputSchema: { ordemIds: z.array(identificadorSchema).max(LIMITE_ITENS) },
  }, async ({ ordemIds }) => {
    await alterarCombateAtivoNoBanco((c) => reordenarParticipantes(c, ordemIds))
    emitirCombate()
    return ok(await resumoCombate())
  })

  servidor.registerTool('passar_turno', {
    title: 'Passar ou voltar turno',
    description: 'Avança ou volta o turno do Combate ativo; a Rodada muda ao dar a volta na ordem.',
    inputSchema: { direcao: z.enum(['avancar', 'voltar']).default('avancar') },
  }, async ({ direcao }) => {
    await alterarCombateAtivoNoBanco(direcao === 'voltar' ? voltarTurno : avancarTurno)
    emitirCombate()
    return ok(await resumoCombate())
  })

  servidor.registerTool('encerrar_combate', {
    title: 'Encerrar Combate',
    description: 'Encerra o Combate ativo.',
    annotations: { destructiveHint: true },
  }, async () => {
    await encerrarCombateNoBanco()
    emitirCombate()
    return ok({ ok: true })
  })

  // ── Relógios ──────────────────────────────────────────────────
  servidor.registerTool('listar_relogios', {
    title: 'Listar Relógios',
    description: 'Lista os Relógios em uso, com etapas atuais, total e visibilidade pública.',
    annotations: { readOnlyHint: true },
  }, async () => ok((await listarRelogiosNoBanco('narrador')).map((r) => ({
    id: r.id, nome: r.nome, tituloPublico: r.tituloPublico ?? null, atual: r.atual, total: r.total, visivel: r.visivel,
  }))))

  servidor.registerTool('salvar_relogio', {
    title: 'Criar ou editar Relógio',
    description: 'Sem id cria um Relógio; com id substitui nome, título público, total, valor atual e visibilidade.',
    inputSchema: { relogio: relogioEntradaSchema },
  }, async ({ relogio }) => {
    const atuais = await listarRelogiosNoBanco('narrador')
    const anterior = relogio.id ? atuais.find((r) => r.id === relogio.id) : undefined
    if (relogio.id && !anterior) throw new Error('Relógio não encontrado.')
    const salvo = await salvarRelogioNoBanco('narrador', { ...relogio, id: relogio.id ?? randomUUID() }, anterior?.revisao ?? null)
    emitirRelogios()
    return ok(salvo.relogio)
  })

  servidor.registerTool('mover_relogio', {
    title: 'Mover Relógio',
    description: 'Aumenta (passos positivos) ou diminui (negativos) as etapas de um Relógio, sem passar de zero nem do total.',
    inputSchema: { id: z.string().uuid(), passos: z.int().min(-100).max(100).refine((n) => n !== 0, 'Use um número diferente de zero.') },
  }, async ({ id, passos }) => {
    let resultado
    for (let i = 0; i < Math.abs(passos); i++) {
      resultado = await moverRelogioNoBanco('narrador', id, passos > 0 ? 1 : -1)
    }
    emitirRelogios()
    return ok(resultado?.relogio)
  })

  return servidor
}
