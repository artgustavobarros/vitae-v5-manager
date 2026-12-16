import { z } from 'zod'

import { limitarUsuario, respostaLimite } from '#/server/limites'
import { lerTokenBearer, validarTokenAgenteNoBanco, type AgenteAutorizado } from '#/server/token-agente-db'
import { gerarDetalheOperacao, gerarIndiceGuia } from './guia'
import { ConfirmacaoNecessaria, OPERACOES_POR_NOME } from './operacoes'

/**
 * API REST do Agente do Narrador. A autorização é só o Token de Agente; cookies de sessão
 * são ignorados. GET devolve o guia em Markdown; POST executa uma operação.
 */

type Validar = (token: string) => Promise<AgenteAutorizado | null>

const json = (status: number, corpo: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } })

const markdown = (texto: string) =>
  new Response(texto, { status: 200, headers: { 'content-type': 'text/markdown; charset=utf-8' } })

async function autorizar(request: Request, validar: Validar): Promise<{ agente: AgenteAutorizado } | { recusa: Response }> {
  const token = lerTokenBearer(request.headers)
  const agente = token ? await validar(token) : null
  if (!agente) {
    return { recusa: json(401, { ok: false, erro: 'Token de Agente ausente, inválido ou revogado.' }, { 'www-authenticate': 'Bearer realm="vitae"' }) }
  }
  // Cada agente tem o próprio limite por minuto, separado do Narrador no site.
  const espera = limitarUsuario(`agente:${agente.id}`)
  return espera ? { recusa: respostaLimite(espera) } : { agente }
}

const baseDaApi = (request: Request) => `${new URL(request.url).origin}/api/agente`

/** `GET /api/agente`: índice do guia. */
export async function atenderGuia(request: Request, validar: Validar = validarTokenAgenteNoBanco) {
  const acesso = await autorizar(request, validar)
  return 'recusa' in acesso ? acesso.recusa : markdown(gerarIndiceGuia(baseDaApi(request), acesso.agente.nome))
}

/** `GET /api/agente/<operacao>` devolve o detalhe; `POST` executa. */
export async function atenderOperacao(request: Request, nome: string, validar: Validar = validarTokenAgenteNoBanco) {
  const acesso = await autorizar(request, validar)
  if ('recusa' in acesso) return acesso.recusa

  const op = OPERACOES_POR_NOME.get(nome)
  if (!op) return json(404, { ok: false, erro: `Operação desconhecida: ${nome}. Veja a lista em GET ${baseDaApi(request)}.` })

  if (request.method === 'GET') return markdown(gerarDetalheOperacao(op, baseDaApi(request)))
  if (request.method !== 'POST') return json(405, { ok: false, erro: 'Use GET para ler ou POST para executar.' }, { allow: 'GET, POST' })

  let corpo: unknown
  try {
    const texto = await request.text()
    corpo = texto.trim() ? JSON.parse(texto) : {}
  } catch {
    return json(400, { ok: false, erro: 'O corpo precisa ser JSON.' })
  }

  const dados = op.entrada.safeParse(corpo)
  if (!dados.success) return json(400, { ok: false, erro: `Dados inválidos.\n${z.prettifyError(dados.error)}` })

  try {
    const resultado = await op.executar(dados.data as never)
    return json(200, { ok: true, resultado: resultado ?? null })
  } catch (erro) {
    if (erro instanceof ConfirmacaoNecessaria) return json(409, { ok: false, erro: erro.message })
    if (erro instanceof z.ZodError) return json(400, { ok: false, erro: `Dados inválidos.\n${z.prettifyError(erro)}` })
    return json(422, { ok: false, erro: erro instanceof Error ? erro.message : 'Não foi possível executar a operação.' })
  }
}
