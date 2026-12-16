import type { TipoAntagonista } from '../domain/classificacao-antagonistas'
import { boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'

import type { FichaAntagonistaCompleta } from '#/domain/ficha-antagonista'
import type { EspecialAntagonista, ParadaExcepcional } from '#/domain/bestiario'
import { STATUS_REVISAO_BESTIARIO } from '#/domain/revisao-bestiario'
import type { ParticipanteCombate } from '#/domain/combate'
import type { InimigoPreCombate } from '#/domain/pre-combate'
import type { EscolhaVantagem, Ficha } from '#/domain/ficha'
import type { ParadaPersonalizada } from '#/domain/paradas'
import type { EfeitoRelogio, Relogio, TendenciaRelogio } from '#/domain/relogios'
import { OPCOES_CRIACAO_CRONICA_PADRAO, type OpcoesCriacaoCronica } from '#/domain/cronica'
import { STATUS_PERSONAGEM, TIPOS_PERSONAGEM } from '#/domain/permissoes-ficha'
import type { AlteracaoMarcas, ResultadoMarcacao } from '#/domain/sincronizacao-marcas'

import { user } from './auth-schema.ts'

export * from './auth-schema.ts'
export type { OpcoesCriacaoCronica } from '#/domain/cronica'

export type RessonanciaAtualPersonagem = {
  tipo: string
  intensidade: string
  discrasia?: { nome: string; descricao: string } | null
  manifestacaoSangueFraco?: {
    disciplinaId?: string
    disciplinaNome: string
    nivel: number
    poderes: Array<{ id?: string; nome: string; nivel: number; descricao: string }>
  } | null
}

export type CompulsaoAtivaPersonagem = {
  tipo: 'geral' | 'cla'
  nome: string
  descricao: string
}

/** Configuração legada da Crônica, preservada somente para compatibilidade de criação. */
export const cronica = pgTable('cronica', {
  id: uuid().primaryKey().defaultRandom(),
  nome: text().notNull().default('Crônica'),
  opcoesCriacao: jsonb('opcoes_criacao')
    .$type<OpcoesCriacaoCronica>()
    .notNull()
    .default(OPCOES_CRIACAO_CRONICA_PADRAO),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})

/** Legado inativo: preservado sem permitir novos cadastros ou convites. */
export const conviteCronica = pgTable('convite_cronica', {
  id: uuid().primaryKey().defaultRandom(),
  token: text().notNull().unique(),
  criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  /** Preenchido quando o Narrador gera um link novo; o anterior para de valer. */
  substituidoEm: timestamp('substituido_em', { withTimezone: true }),
})

/** Um único link de exibição da Crônica. O token original só é entregue ao gerar. */
export const linkPublico = pgTable('link_publico', {
  id: text().primaryKey(),
  tokenHash: text('token_hash'),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Token de Agente: autoriza um Agente do Narrador na API /api/agente. Cada agente tem
 * nome próprio e token próprio; só o hash SHA-256 é guardado.
 */
export const tokenAgente = pgTable('token_agente', {
  id: text().primaryKey().$defaultFn(() => crypto.randomUUID()),
  nome: text().notNull().unique(),
  tokenHash: text('token_hash').notNull().unique(),
  criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  ultimoUsoEm: timestamp('ultimo_uso_em', { withTimezone: true }),
})

export const statusPersonagem = pgEnum('status_personagem', STATUS_PERSONAGEM)
export const tipoPersonagem = pgEnum('tipo_personagem', TIPOS_PERSONAGEM)

/**
 * Personagem da Crônica. O Narrador administra a Ficha; `donoId` preserva vínculos legados.
 * A Ficha fica em JSONB, validada por `fichaSchema` em `src/domain/ficha.ts`.
 */
export const personagem = pgTable(
  'personagem',
  {
    id: uuid().primaryKey().defaultRandom(),
    donoId: text('dono_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    status: statusPersonagem().notNull().default('rascunho'),
    /** Classificação narrativa; independente da Atividade do Personagem e de quem edita a Ficha. */
    tipo: tipoPersonagem().notNull().default('nao_jogador'),
    /** Campo legado de atribuição; novas classificações usam `tipo`. */
    atribuidoA: text('atribuido_a').references(() => user.id, { onDelete: 'set null' }),
    nome: text().notNull().default(''),
    /** Nome do Jogador quando ele não tem conta própria no app. */
    jogadorNome: text('jogador_nome'),
    ficha: jsonb().$type<Ficha>().notNull(),
    /** Incrementada pelo banco sempre que a Ficha muda, inclusive nas ações sem fila. */
    revisaoMarcas: integer('revisao_marcas').notNull().default(0),
    /** Legado inativo; a divulgação pública usa revelarCondicao no participante do Combate. */
    compartilhaCondicao: boolean('compartilha_condicao').notNull().default(false),
    /** Ressonância Atual aplicada pelo Narrador a partir de um Sorteio. */
    ressonanciaAtual: jsonb('ressonancia_atual').$type<RessonanciaAtualPersonagem | null>(),
    /** Compulsão Ativa aplicada pelo Narrador que vale até ele encerrar. */
    compulsaoAtiva: jsonb('compulsao_ativa').$type<CompulsaoAtivaPersonagem | null>(),
    /** PdN fixado no Painel do Narrador. */
    fixado: boolean().notNull().default(false),
    criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp('atualizado_em', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index('personagem_dono_id_idx').on(t.donoId)],
)

/** Recibo da marcação: uma operação só altera a Ficha uma vez. */
export const operacaoMarcacao = pgTable('operacao_marcacao', {
  usuarioId: text('usuario_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  operacaoId: uuid('operacao_id').notNull(),
  personagemId: uuid('personagem_id').notNull().references(() => personagem.id, { onDelete: 'cascade' }),
  entrada: jsonb().$type<AlteracaoMarcas>().notNull(),
  resultado: jsonb().$type<ResultadoMarcacao>().notNull(),
  criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.usuarioId, t.operacaoId] })])

/** Definições de Paradas compartilhadas, sem vínculo com valores de uma Ficha. */
export const paradaCompartilhada = pgTable('parada_compartilhada', {
  id: uuid().primaryKey().defaultRandom(),
  nome: text().notNull(),
  atributo: text().$type<ParadaPersonalizada['atributo']>().notNull(),
  habilidade: text().$type<ParadaPersonalizada['habilidade']>().notNull(),
  criadoPorId: text('criado_por_id').references(() => user.id, { onDelete: 'set null' }),
  criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => [index('parada_compartilhada_criado_por_id_idx').on(t.criadoPorId)])

/** Ordem pessoal do catálogo de Paradas, vinculada à conta do Narrador. */
export const preferenciaParadas = pgTable('preferencia_paradas', {
  usuarioId: text('usuario_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
  ordem: jsonb().$type<string[]>().notNull().default([]),
})

export const relogio = pgTable('relogio', {
  id: uuid().primaryKey().defaultRandom(),
  nome: text().notNull(),
  tituloPublico: text('titulo_publico').notNull().default(''),
  tipo: text().notNull(),
  descricao: text().notNull().default(''),
  total: integer().notNull(),
  atual: integer().notNull(),
  perigo: text().$type<Relogio['perigo']>().notNull(),
  visivel: boolean().notNull().default(true),
  efeitos: jsonb().$type<EfeitoRelogio[]>().notNull().default([]),
  revisao: integer().notNull().default(1),
  ultimaTendencia: text('ultima_tendencia').$type<TendenciaRelogio | null>(),
  criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Coterie legada: gestão retirada; tabela e vínculos preservados sem uso pela aplicação.
 * A marca de Coterie Padrão permanece apenas como dado histórico.
 * Domínio: Caça, Abrigo e Porte (0 a 5 cada). Tipo, Vantagens e Defeitos vêm do Catálogo, por id.
 */
export const coterie = pgTable('coterie', {
  id: uuid().primaryKey().defaultRandom(),
  nome: text().notNull(),
  conceito: text(),
  caca: integer().notNull().default(0),
  abrigo: integer().notNull().default(0),
  porte: integer().notNull().default(0),
  /** Tipo de Coterie (id do Catálogo), opcional e só descritivo. */
  tipo: text(),
  vantagens: jsonb().$type<EscolhaVantagem[]>().notNull().default([]),
  defeitos: jsonb().$type<EscolhaVantagem[]>().notNull().default([]),
  ehPadrao: boolean('eh_padrao').notNull().default(false),
  criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})

/** Associação legada entre Personagem e Coterie, sem uso nos fluxos atuais. */
export const membroCoterie = pgTable(
  'membro_coterie',
  {
    coterieId: uuid('coterie_id')
      .notNull()
      .references(() => coterie.id, { onDelete: 'cascade' }),
    personagemId: uuid('personagem_id')
      .notNull()
      .references(() => personagem.id, { onDelete: 'cascade' }),
    criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.coterieId, t.personagemId] }),
    index('membro_coterie_personagem_id_idx').on(t.personagemId),
  ],
)

/** Legado inativo: membros agora são adicionados diretamente pelo Narrador. */
export const conviteCoterie = pgTable(
  'convite_coterie',
  {
    id: uuid().primaryKey().defaultRandom(),
    coterieId: uuid('coterie_id')
      .notNull()
      .references(() => coterie.id, { onDelete: 'cascade' }),
    personagemId: uuid('personagem_id')
      .notNull()
      .references(() => personagem.id, { onDelete: 'cascade' }),
    criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('convite_coterie_coterie_id_idx').on(t.coterieId),
    index('convite_coterie_personagem_id_idx').on(t.personagemId),
  ],
)

export type DestinoNotificacao = {
  to: string
  params?: Record<string, string>
  search?: Record<string, string | number | boolean>
}

/** Histórico legado inativo; o aplicativo não gera nem consulta notificações. */
export const notificacao = pgTable(
  'notificacao',
  {
    id: uuid().primaryKey().defaultRandom(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    texto: text().notNull(),
    linkJson: jsonb('link_json').$type<DestinoNotificacao>(),
    lida: boolean().notNull().default(false),
    criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('notificacao_usuario_id_idx').on(t.usuarioId),
    index('notificacao_criado_em_idx').on(t.criadoEm),
  ],
)

export const statusRevisao = pgEnum('status_revisao', ['aprovado', 'sugerido'])

/**
 * Histórico da revisão de tradução do Catálogo, mantido para preservar decisões já gravadas.
 */
export const revisaoTraducao = pgTable(
  'revisao_traducao',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Id do item no Catálogo ou do termo da consulta rápida. */
    itemId: text('item_id').notNull(),
    status: statusRevisao().notNull(),
    sugestaoNome: text('sugestao_nome'),
    sugestaoDescricao: text('sugestao_descricao'),
    criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('revisao_traducao_item_id_idx').on(t.itemId)],
)

/**
 * Modelos de antagonistas do Bestiário privado do Narrador.
 * Ficha simplificada de V5: paradas, Vitalidade, Força de Vontade, paradas excepcionais, disciplinas e notas.
 */
export const statusRevisaoBestiario = pgEnum('status_revisao_bestiario', STATUS_REVISAO_BESTIARIO)

export const modeloAntagonista = pgTable('modelo_antagonista', {
  id: uuid().primaryKey().defaultRandom(),
  nome: text().notNull(),
  categoria: text().$type<TipoAntagonista>().notNull().default('Outros'),
  etiquetas: jsonb().$type<string[]>().notNull().default([]),
  paradaFisico: integer('parada_fisico').default(1),
  paradaSocial: integer('parada_social').default(1),
  paradaMental: integer('parada_mental').default(1),
  vitalidade: integer().notNull().default(3),
  vontade: integer().notNull().default(3),
  paradasExcepcionais: jsonb('paradas_excepcionais')
    .$type<ParadaExcepcional[]>()
    .notNull()
    .default([]),
  especiais: jsonb('especiais')
    .$type<EspecialAntagonista[]>()
    .notNull()
    .default([]),
  notas: text().notNull().default(''),
  fichaCompleta: jsonb('ficha_completa').$type<FichaAntagonistaCompleta>(),
  statusRevisao: statusRevisaoBestiario('status_revisao').notNull().default('pendente'),
  notaRevisao: text('nota_revisao').notNull().default(''),
  incluido: boolean().notNull().default(true),
  criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})

/**
 * Gerenciador de Combate: apenas 1 combate ativo por vez na Crônica.
 * Descartável ao encerrar (ou marcado inativo).
 */
export const combate = pgTable('combate', {
  id: uuid().primaryKey().defaultRandom(),
  rodada: integer().notNull().default(1),
  turnoAtual: integer('turno_atual').notNull().default(0),
  participantes: jsonb().$type<ParticipanteCombate[]>().notNull().default([]),
  ativo: boolean().notNull().default(true),
  criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})

/**
 * Pré-Combate: grupo de Inimigos salvo para reuso rápido ao iniciar um Combate.
 */
export const preCombate = pgTable('pre_combate', {
  id: uuid().primaryKey().defaultRandom(),
  nome: text().notNull(),
  inimigos: jsonb().$type<InimigoPreCombate[]>().notNull().default([]),
  criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})
