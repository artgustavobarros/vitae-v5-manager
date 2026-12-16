-- Vários agentes, cada um com nome. O token ativo atual vira o agente "Agente";
-- a linha de um token revogado (hash nulo) é descartada.
DELETE FROM "token_agente" WHERE "token_hash" IS NULL;--> statement-breakpoint
ALTER TABLE "token_agente" ALTER COLUMN "token_hash" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "token_agente" ADD COLUMN "nome" text;--> statement-breakpoint
UPDATE "token_agente" SET "nome" = 'Agente' WHERE "nome" IS NULL;--> statement-breakpoint
ALTER TABLE "token_agente" ALTER COLUMN "nome" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "token_agente" ADD COLUMN "criado_em" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "token_agente" SET "criado_em" = "atualizado_em";--> statement-breakpoint
ALTER TABLE "token_agente" ADD COLUMN "ultimo_uso_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "token_agente" DROP COLUMN "atualizado_em";--> statement-breakpoint
ALTER TABLE "token_agente" ADD CONSTRAINT "token_agente_nome_unique" UNIQUE("nome");--> statement-breakpoint
ALTER TABLE "token_agente" ADD CONSTRAINT "token_agente_token_hash_unique" UNIQUE("token_hash");
