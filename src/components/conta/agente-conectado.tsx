import { useRouter } from '@tanstack/react-router'
import { Bot, Copy } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '#/components/ui/alert-dialog'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Textarea } from '#/components/ui/textarea'
import { gerarTokenAgente, revogarTokenAgente } from '#/server/token-agente'

/** Conexão de um agente do Narrador ao endpoint MCP, autorizada por Token de Agente. */
export function AgenteConectado({ conectado }: { conectado: boolean }) {
  const router = useRouter()
  const [token, setToken] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const endereco = typeof window === 'undefined' ? '/api/mcp' : `${window.location.origin}/api/mcp`
  const comando = `claude mcp add --transport http vitae ${endereco} --header "Authorization: Bearer ${token}"`

  async function executar(acao: () => Promise<void>) {
    setOcupado(true)
    try { await acao() }
    catch (erro) { toast.error(erro instanceof Error ? erro.message : 'Não foi possível alterar o Token de Agente.') }
    finally { setOcupado(false) }
  }

  function copiar(texto: string, mensagem: string) {
    void executar(async () => { await navigator.clipboard.writeText(texto); toast.success(mensagem) })
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="font-serif text-2xl">Agente</h2>
        <p className="text-sm text-muted-foreground">
          Conecte seu agente (Claude Code, Codex, Cursor) para criar Modelos, Pré-Combates, Combates e Relógios por você.
          O agente age como o Narrador, com as mesmas regras do site. Fichas de Personagem ficam fora do alcance dele.
        </p>
        <p className="text-sm">{conectado ? 'Há um Token de Agente ativo.' : 'Nenhum agente conectado.'}</p>
      </div>

      {token && (
        <div className="flex flex-col gap-4 rounded-md border p-4">
          <p className="text-sm text-muted-foreground">
            Copie agora: o token não aparece de novo. Ao recarregar a página, só gerando outro.
          </p>
          <div className="grid gap-2">
            <Label htmlFor="token-agente">Token de Agente</Label>
            <Input id="token-agente" value={token} readOnly onFocus={(e) => e.currentTarget.select()} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="comando-agente">Comando para o Claude Code</Label>
            <Textarea id="comando-agente" value={comando} readOnly className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <p className="text-xs text-muted-foreground">
              Em outros agentes, use o endereço {endereco} (MCP via HTTP) com o cabeçalho Authorization: Bearer e o token.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={ocupado} onClick={() => copiar(token, 'Token copiado')}><Copy className="size-4" />Copiar token</Button>
            <Button variant="outline" disabled={ocupado} onClick={() => copiar(comando, 'Comando copiado')}><Copy className="size-4" />Copiar comando</Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button disabled={ocupado} onClick={() => {
          void executar(async () => {
            const gerado = await gerarTokenAgente()
            setToken(gerado.token)
            await router.invalidate()
          })
        }}><Bot className="size-4" />{conectado ? 'Gerar novo token' : 'Conectar agente'}</Button>
        {conectado && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" disabled={ocupado}>Desconectar agente</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Desconectar agente?</AlertDialogTitle>
                <AlertDialogDescription>O token atual deixa de funcionar na hora. Para conectar de novo, gere outro token.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => {
                  void executar(async () => {
                    await revogarTokenAgente()
                    setToken('')
                    toast.success('Agente desconectado')
                    await router.invalidate()
                  })
                }}>Desconectar</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
      {conectado && !token && (
        <p className="text-xs text-muted-foreground">Gerar outro token desconecta o agente que usa o anterior.</p>
      )}
    </section>
  )
}
