import { createFileRoute } from '@tanstack/react-router'

import { atenderOperacao } from '#/server/agente/http'

export const Route = createFileRoute('/api/agente/$operacao')({
  server: {
    handlers: {
      GET: ({ request, params }) => atenderOperacao(request, params.operacao),
      POST: ({ request, params }) => atenderOperacao(request, params.operacao),
    },
  },
})
