import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'

import { limitarUsuario, respostaLimite } from '#/server/limites'
import { lerTokenBearer, validarTokenAgenteNoBanco } from '#/server/token-agente-db'
import { criarServidorAgente } from './ferramentas'

const CHAVE_LIMITE = 'agente-do-narrador'

function naoAutorizado() {
  return new Response(JSON.stringify({ erro: 'Token de Agente ausente, inválido ou revogado.' }), {
    status: 401,
    headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer realm="vitae"' },
  })
}

/**
 * Endpoint MCP sem sessão (stateless): cada POST cria servidor e transporte, responde em JSON
 * e encerra. A autorização é só o Token de Agente; cookies de sessão são ignorados.
 */
export async function atenderAgente(
  request: Request,
  validar: (token: string) => Promise<boolean> = validarTokenAgenteNoBanco,
): Promise<Response> {
  const token = lerTokenBearer(request.headers)
  if (!token || !(await validar(token))) return naoAutorizado()

  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { allow: 'POST' } })
  }

  const espera = limitarUsuario(CHAVE_LIMITE)
  if (espera) return respostaLimite(espera)

  const servidor = criarServidorAgente()
  const transporte = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await servidor.connect(transporte)
  try {
    return await transporte.handleRequest(request)
  } finally {
    await servidor.close()
  }
}
