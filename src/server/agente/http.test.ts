import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { atenderGuia, atenderOperacao } from './http'
import { OPERACOES } from './operacoes'

const TOKEN = `vitae_${'a'.repeat(43)}`
const validar = async (token: string) => (token === TOKEN ? { id: 'agente-1', nome: 'Forja de lutas' } : null)
const BASE = 'http://localhost/api/agente'

function pedido(caminho: string, opcoes: { metodo?: string; corpo?: string; token?: string | null } = {}) {
  const { metodo = 'GET', corpo, token = TOKEN } = opcoes
  return new Request(`${BASE}${caminho}`, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: corpo,
  })
}

async function executar(nome: string, dados: unknown) {
  const resposta = await atenderOperacao(pedido(`/${nome}`, { metodo: 'POST', corpo: JSON.stringify(dados) }), nome, validar)
  return { status: resposta.status, corpo: await resposta.json() as { ok: boolean; resultado?: unknown; erro?: string } }
}

describe('API REST do Agente', () => {
  it('recusa sem token ou com token inválido, inclusive com cookie de sessão', async () => {
    for (const token of [null, `vitae_${'b'.repeat(43)}`]) {
      expect((await atenderGuia(pedido('', { token }), validar)).status).toBe(401)
      expect((await atenderOperacao(pedido('/ver_combate', { metodo: 'POST', corpo: '{}', token }), 'ver_combate', validar)).status).toBe(401)
    }
    const comCookie = pedido('', { token: null })
    comCookie.headers.set('cookie', 'better-auth.session_token=qualquer')
    expect((await atenderGuia(comCookie, validar)).status).toBe(401)
  })

  it('entrega o índice do guia com todas as operações e o endereço da API', async () => {
    const resposta = await atenderGuia(pedido(''), validar)
    expect(resposta.headers.get('content-type')).toContain('text/markdown')
    const guia = await resposta.text()
    expect(guia).toContain(`POST ${BASE}/<operacao>`)
    expect(guia).toContain('conectado como o agente **Forja de lutas**')
    for (const op of OPERACOES) expect(guia).toContain(`\`${op.nome}\``)
    expect(guia).not.toContain('excluir_antagonista')
  })

  it('gera o detalhe de toda operação com JSON Schema válido', async () => {
    for (const op of OPERACOES) {
      const resposta = await atenderOperacao(pedido(`/${op.nome}`), op.nome, validar)
      expect(resposta.status, op.nome).toBe(200)
      const texto = await resposta.text()
      const schema = JSON.parse(/```json\n(.+)\n```/.exec(texto)![1])
      expect(schema.type, op.nome).toBe('object')
    }
  })

  it('os exemplos do guia passam na validação de cada operação', () => {
    for (const op of OPERACOES.filter((o) => o.exemplo)) {
      expect(op.entrada.safeParse(op.exemplo).success, op.nome).toBe(true)
    }
  })

  it('responde 404 para operação inexistente, 400 para JSON ou dados inválidos', async () => {
    expect((await atenderOperacao(pedido('/apagar_tudo', { metodo: 'POST', corpo: '{}' }), 'apagar_tudo', validar)).status).toBe(404)
    expect((await atenderOperacao(pedido('/ver_antagonista', { metodo: 'POST', corpo: '{' }), 'ver_antagonista', validar)).status).toBe(400)
    const invalido = await executar('ver_antagonista', { id: 'nao-e-uuid' })
    expect(invalido.status).toBe(400)
    expect(invalido.corpo.erro).toContain('id')
  })

  it('executa consultas e devolve regras da Crônica como 422', async () => {
    const lista = await executar('listar_antagonistas', {})
    expect(lista.status).toBe(200)
    expect(Array.isArray(lista.corpo.resultado)).toBe(true)

    const ausente = await executar('ver_antagonista', { id: randomUUID() })
    expect(ausente).toEqual({ status: 422, corpo: { ok: false, erro: 'Modelo não encontrado.' } })
  })

  it('exige confirmação antes de descartar, sem alterar nada', async () => {
    const id = randomUUID()
    const semConfirmar = await executar('excluir_pre_combate', { id })
    expect(semConfirmar.status).toBe(409)
    expect(semConfirmar.corpo.erro).toContain('"confirmar": true')

    const confirmado = await executar('excluir_pre_combate', { id, confirmar: true })
    expect(confirmado).toEqual({ status: 422, corpo: { ok: false, erro: 'Pré-Combate não encontrado.' } })
  })

  it('recusa editar um Pré-Combate inexistente em vez de criar outro', async () => {
    const resposta = await executar('salvar_pre_combate', { preCombate: { id: randomUUID(), nome: 'Fantasma', inimigos: [] } })
    expect(resposta).toEqual({ status: 422, corpo: { ok: false, erro: 'Pré-Combate não encontrado.' } })
  })
})
