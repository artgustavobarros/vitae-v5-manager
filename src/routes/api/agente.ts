import { createFileRoute } from '@tanstack/react-router'

import { atenderGuia } from '#/server/agente/http'

export const Route = createFileRoute('/api/agente')({
  server: {
    handlers: {
      GET: ({ request }) => atenderGuia(request),
    },
  },
})
