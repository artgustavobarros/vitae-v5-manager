import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { atenderAgente } from './http'

const TOKEN = `vitae_${'a'.repeat(43)}`
const validar = async (token: string) => token === TOKEN

function rpc(metodo: string, params: unknown = {}, token: string | null = TOKEN) {
  return new Request('http://localhost/api/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: metodo, params }),
  })
}

async function chamar(metodo: string, params?: unknown) {
  const resposta = await atenderAgente(rpc(metodo, params), validar)
  expect(resposta.status).toBe(200)
  return (await resposta.json()) as { result: Record<string, unknown> }
}

describe('Endpoint MCP do agente', () => {
  it('recusa requisições sem token ou com token inválido, sem revelar o motivo', async () => {
    for (const token of [null, `vitae_${'b'.repeat(43)}`]) {
      const resposta = await atenderAgente(rpc('tools/list', {}, token), validar)
      expect(resposta.status).toBe(401)
      expect(resposta.headers.get('www-authenticate')).toContain('Bearer')
    }
  })

  it('ignora o cookie de sessão: sem token não há acesso', async () => {
    const pedido = rpc('tools/list', {}, null)
    pedido.headers.set('cookie', 'better-auth.session_token=qualquer')
    expect((await atenderAgente(pedido, validar)).status).toBe(401)
  })

  it('aceita só POST depois de autenticar', async () => {
    const pedido = new Request('http://localhost/api/mcp', { headers: { authorization: `Bearer ${TOKEN}` } })
    expect((await atenderAgente(pedido, validar)).status).toBe(405)
  })

  it('inicializa e lista as ferramentas do Narrador', async () => {
    const inicio = await chamar('initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '1' },
    })
    expect(inicio.result).toMatchObject({ serverInfo: { name: 'vitae' } })
    expect(String(inicio.result.instructions)).toContain('Pré-Combate')

    const { result } = await chamar('tools/list')
    const nomes = (result.tools as { name: string }[]).map((t) => t.name)
    expect(nomes).toEqual(expect.arrayContaining([
      'guia_vitae', 'listar_antagonistas', 'ver_antagonista', 'salvar_antagonista',
      'listar_pre_combates', 'ver_pre_combate', 'salvar_pre_combate', 'excluir_pre_combate',
      'listar_personagens', 'ver_combate', 'iniciar_combate', 'adicionar_ao_combate', 'remover_do_combate',
      'aplicar_dano_inimigo', 'alternar_condicao', 'revelar_vitalidade', 'reordenar_combate', 'passar_turno',
      'encerrar_combate', 'listar_relogios', 'salvar_relogio', 'mover_relogio',
    ]))
    expect(nomes).not.toEqual(expect.arrayContaining(['excluir_antagonista']))
  })

  it('executa uma consulta e devolve erros do domínio como resultado de ferramenta', async () => {
    const lista = await chamar('tools/call', { name: 'listar_antagonistas', arguments: {} })
    expect(Array.isArray(JSON.parse((lista.result.content as { text: string }[])[0].text))).toBe(true)

    const ausente = await chamar('tools/call', { name: 'ver_antagonista', arguments: { id: randomUUID() } })
    expect(ausente.result.isError).toBe(true)
    expect((ausente.result.content as { text: string }[])[0].text).toContain('Modelo não encontrado')
  })
})
