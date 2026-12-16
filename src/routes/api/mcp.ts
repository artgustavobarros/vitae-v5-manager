import { createFileRoute } from '@tanstack/react-router'

import { atenderAgente } from '#/server/agente/http'

export const Route = createFileRoute('/api/mcp')({
  server: {
    handlers: {
      POST: ({ request }) => atenderAgente(request),
      GET: ({ request }) => atenderAgente(request),
      DELETE: ({ request }) => atenderAgente(request),
    },
  },
})
