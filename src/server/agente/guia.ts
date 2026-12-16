import { z } from 'zod'

import { OPERACOES, type GrupoOperacao, type Operacao } from './operacoes'

/**
 * Guia da API do Agente, em Markdown, gerado a partir das operações e de seus schemas.
 * O índice é curto; o detalhe de cada operação é lido só quando o agente precisar.
 */

const GRUPOS: GrupoOperacao[] = ['Antagonistas', 'Pré-Combates', 'Combate', 'Relógios']

export function gerarIndiceGuia(base: string, nomeAgente: string): string {
  const linhas = [
    '# API do Agente do Vitae',
    '',
    'Vitae gerencia a Crônica de Vampiro: A Máscara 5ª Edição. Você age como o Narrador, com as mesmas regras do site. Escreva em PT-BR.',
    '',
    `Você está conectado como o agente **${nomeAgente.replace(/[*_`\\[\]]/g, '')}**.`,
    '',
    '## Como chamar',
    '',
    `- Toda chamada leva o cabeçalho \`Authorization: Bearer <token>\`.`,
    `- Detalhes de uma operação (campos e exemplo): \`GET ${base}/<operacao>\`. Leia antes de usar uma operação pela primeira vez.`,
    `- Executar: \`POST ${base}/<operacao>\` com corpo JSON (\`{}\` quando não há campos).`,
    '- Sucesso: `200 { "ok": true, "resultado": ... }`. Erro: `{ "ok": false, "erro": "..." }`, com 400 (dados inválidos), 404 (operação inexistente), 409 (precisa confirmar) ou 422 (regra da Crônica).',
    '- 409: a operação descarta algo. Pergunte ao Narrador e repita com `"confirmar": true`.',
    '',
    '## Termos',
    '',
    '- **Modelo**: entrada da lista de Antagonistas (Ficha Simplificada ou Completa).',
    '- **Pré-Combate**: grupo salvo de Inimigos, cada um apontando para um Modelo.',
    '- **Combate**: só um ativo por vez. **Inimigo** é um participante criado de um Modelo.',
    '- **Relógio**: marcador de etapas da Crônica.',
    '',
    '## Fluxo para montar uma luta',
    '',
    '1. `listar_antagonistas` para achar os Modelos.',
    '2. `salvar_antagonista` para criar os que faltarem.',
    '3. `salvar_pre_combate` com os Inimigos.',
    '4. Quando o Narrador pedir, `iniciar_combate` com o `preCombateId`.',
    '',
    'Para editar, leia o item com `ver_*` e envie o objeto completo com o `id`.',
    '',
    '## Operações',
  ]
  for (const grupo of GRUPOS) {
    linhas.push('', `### ${grupo}`, '')
    for (const op of OPERACOES.filter((o) => o.grupo === grupo)) linhas.push(`- \`${op.nome}\`: ${op.descricao}`)
  }
  return linhas.join('\n') + '\n'
}

export function gerarDetalheOperacao(op: Operacao, base: string): string {
  const schema = z.toJSONSchema(op.entrada, { io: 'input', unrepresentable: 'any' })
  delete (schema as { $schema?: string }).$schema
  return [
    `# ${op.nome}`,
    '',
    op.descricao,
    '',
    `\`POST ${base}/${op.nome}\``,
    '',
    '## Corpo (JSON Schema)',
    '',
    '```json',
    JSON.stringify(schema),
    '```',
    ...(op.exemplo ? ['', '## Exemplo', '', '```json', JSON.stringify(op.exemplo, null, 2), '```'] : []),
    '',
  ].join('\n')
}
