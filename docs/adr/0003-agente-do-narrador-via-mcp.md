# 0003 — Agente do Narrador via MCP no próprio app

O Narrador conecta um agente (Claude Code, Codex, Cursor) a produção para montar Modelos, Pré-Combates, Combates e Relógios mais rápido do que pela interface ou por cargas de seed. O endpoint `POST /api/mcp` fica no monólito (ADR 0001), em modo sem sessão: cada requisição cria o servidor MCP, responde em JSON e encerra, sem estado entre réplicas ou reinícios.

As ferramentas chamam as mesmas funções de banco (`*-db.ts`) e regras de `src/domain/` que as server functions do site, e emitem os mesmos eventos de tempo real. A lógica que estava dentro dos handlers de Combate e Pré-Combate foi extraída para `combate-db.ts` e `pre-combate-db.ts`; o site e o agente não têm caminhos de regra separados.

A autorização é um Token de Agente único, gerado e revogado em `/conta`, com o mesmo desenho do link público: 256 bits aleatórios, prefixo `vitae_`, só o hash SHA-256 no banco e exibição única. O token não abre sessão no site, e o endpoint ignora cookies. Gerar outro invalida o anterior.

Fora do alcance do agente, por decisão do Narrador: Fichas de Personagem, exclusão de Modelos, retirada de Relógios, Rolagens e o link público. Ampliar esse conjunto é uma decisão explícita, registrada aqui.

Rejeitados: API REST própria (cada agente precisaria de instruções ad hoc; MCP já é suportado pelos agentes do Narrador); acesso direto ao banco de produção (pularia validação, eventos e permissões); continuar com seed (exige deploy para cada luta).
