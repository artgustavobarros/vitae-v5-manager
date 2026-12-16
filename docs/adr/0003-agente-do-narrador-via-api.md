# 0003 — Agente do Narrador via API REST com guia

O Narrador conecta um agente próprio, criado no OpenBot, a produção para montar Modelos, Pré-Combates, Combates e Relógios mais rápido do que pela interface ou por cargas de seed.

A API fica no monólito (ADR 0001), em `/api/agente`:

- `GET /api/agente`: índice do guia em Markdown, com termos, fluxo e operações.
- `GET /api/agente/<operacao>`: detalhe da operação, com JSON Schema gerado do schema Zod que valida a chamada, e um exemplo.
- `POST /api/agente/<operacao>`: executa com corpo JSON.

O guia sai da mesma lista de operações (`src/server/agente/operacoes.ts`) que valida e executa as chamadas, então não se desatualiza. O prompt do Bot fica com uma linha: ler o guia e segui-lo. O índice é curto, e o detalhe é lido só quando necessário, para manter pequeno o contexto fixo de cada execução.

As operações chamam as mesmas funções de banco (`*-db.ts`) e regras de `src/domain/` que as server functions do site, e emitem os mesmos eventos de tempo real. A lógica que estava dentro dos handlers de Combate e Pré-Combate foi extraída para `combate-db.ts` e `pre-combate-db.ts`.

A autorização é por Token de Agente, um por agente, cada um com nome escolhido pelo Narrador, para saber qual agente está chamando e revogar só um. O token tem 256 bits aleatórios e prefixo `vitae_`; o banco guarda só o hash SHA-256, e o token aparece uma única vez, no modal de criação em `/conta`. O Narrador o guarda nos segredos do OpenBot, e o prompt cita só o nome (`VITAE_TOKEN`). O token não abre sessão no site, e a API ignora cookies.

Operações que descartam algo (`excluir_pre_combate`, `encerrar_combate` e `iniciar_combate` com Combate ativo) respondem 409 sem `"confirmar": true`, e o guia manda perguntar ao Narrador antes.

Fora do alcance do agente, por decisão do Narrador: Fichas de Personagem, exclusão de Modelos, retirada de Relógios, Rolagens e o link público. Ampliar esse conjunto é uma decisão explícita, registrada aqui.

Rejeitados:
- MCP: o OpenBot o suporta, mas o Narrador já guarda segredos no OpenBot. Sem a necessidade do cofre de conexões, o MCP acrescentaria uma dependência e definições de ferramentas carregadas em toda execução, sem ganho.
- Acesso direto ao banco de produção: pularia validação, eventos e permissões.
- Continuar com seed: exige deploy para cada luta.
