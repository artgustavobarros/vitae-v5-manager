import { useRouter } from '@tanstack/react-router'
import { Bot, Copy } from 'lucide-react'
import { useOptimistic, useState, useTransition } from 'react'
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Textarea } from '#/components/ui/textarea'
import { criarTokenAgente, revogarTokenAgente } from '#/server/token-agente'

export type AgenteDaConta = { id: string; nome: string; criadoEm: Date; ultimoUsoEm: Date | null }

// Fuso fixo: a mesma data no servidor e no navegador, sem divergência na hidratação.
const formatarData = (data: Date) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(data))

const mensagemErro = (erro: unknown) => (erro instanceof Error ? erro.message : 'Não foi possível alterar os agentes.')

/** Agentes do Narrador conectados à API, cada um com nome e Token de Agente próprios. */
export function AgentesConectados({ agentes: confirmados }: { agentes: AgenteDaConta[] }) {
  const router = useRouter()
  const [agentes, removerAgente] = useOptimistic(confirmados, (atuais, id: string) => atuais.filter((a) => a.id !== id))
  const [, iniciar] = useTransition()

  // O agente some da lista na hora; se o servidor recusar, ele volta e o erro aparece.
  function desconectar(agente: AgenteDaConta) {
    iniciar(async () => {
      removerAgente(agente.id)
      try {
        await revogarTokenAgente({ data: { id: agente.id } })
        toast.success(`${agente.nome} desconectado`)
      } catch (erro) {
        toast.error(mensagemErro(erro))
      }
      await router.invalidate()
    })
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="font-serif text-2xl">Agentes</h2>
        <p className="text-sm text-muted-foreground">
          Conecte seus agentes do OpenBot para criar Modelos, Pré-Combates, Combates e Relógios por você.
          Cada agente tem nome e token próprios e age como o Narrador, com as mesmas regras do site.
          Fichas de Personagem ficam fora do alcance deles.
        </p>
      </div>
      {agentes.length === 0
        ? <p className="text-sm">Nenhum agente conectado.</p>
        : (
          <ul className="flex flex-col divide-y rounded-md border">
            {agentes.map((agente) => <ItemAgente key={agente.id} agente={agente} onDesconectar={() => desconectar(agente)} />)}
          </ul>
        )}
      <div>
        <ConectarAgente />
      </div>
    </section>
  )
}

function ItemAgente({ agente, onDesconectar }: { agente: AgenteDaConta; onDesconectar: () => void }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="break-words text-sm">{agente.nome}</span>
        <span className="text-xs text-muted-foreground">
          Conectado em {formatarData(agente.criadoEm)} · {agente.ultimoUsoEm ? `Último uso em ${formatarData(agente.ultimoUsoEm)}` : 'Ainda não usado'}
        </span>
      </div>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" size="sm" aria-label={`Desconectar ${agente.nome}`}>Desconectar</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar {agente.nome}?</AlertDialogTitle>
            <AlertDialogDescription>O token deste agente deixa de funcionar na hora. Os outros agentes continuam conectados.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDesconectar}>Desconectar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}

/** Cria o agente e mostra o token uma única vez; ao fechar o modal, ele é descartado da tela. */
function ConectarAgente() {
  const router = useRouter()
  const [aberto, setAberto] = useState(false)
  const [nome, setNome] = useState('')
  const [criado, setCriado] = useState<{ nome: string; token: string } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const endereco = typeof window === 'undefined' ? '/api/agente' : `${window.location.origin}/api/agente`
  const instrucao = `Para mexer no Vitae (Antagonistas, Pré-Combates, Combate e Relógios), leia antes GET ${endereco} com o cabeçalho Authorization: Bearer $VITAE_TOKEN e siga o guia.`

  function alterarAberto(proximo: boolean) {
    setAberto(proximo)
    if (!proximo) {
      setCriado(null)
      setNome('')
    }
  }

  async function criar() {
    setOcupado(true)
    try {
      setCriado(await criarTokenAgente({ data: { nome } }))
      await router.invalidate()
    } catch (erro) {
      toast.error(mensagemErro(erro))
    } finally {
      setOcupado(false)
    }
  }

  async function copiar(texto: string, mensagem: string) {
    try {
      await navigator.clipboard.writeText(texto)
      toast.success(mensagem)
    } catch {
      toast.error('Não foi possível copiar. Selecione o texto e copie manualmente.')
    }
  }

  return (
    <>
      <Button onClick={() => alterarAberto(true)}><Bot className="size-4" />Conectar agente</Button>
      <Dialog open={aberto} onOpenChange={alterarAberto}>
        <DialogContent>
          {criado ? (
            <>
              <DialogHeader>
                <DialogTitle className="font-serif">{criado.nome} conectado</DialogTitle>
                <DialogDescription>Copie o token agora. Depois de fechar esta janela, ele não pode ser visto de novo.</DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="token-agente">Token de Agente</Label>
                  <div className="flex gap-2">
                    <Input id="token-agente" value={criado.token} readOnly onFocus={(e) => e.currentTarget.select()} />
                    <Button variant="outline" size="icon" aria-label="Copiar token" onClick={() => void copiar(criado.token, 'Token copiado')}><Copy className="size-4" /></Button>
                  </div>
                  <p className="text-xs text-muted-foreground">Guarde nos segredos do OpenBot com o nome VITAE_TOKEN.</p>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="instrucao-agente">Instrução para o Bot</Label>
                  <Textarea id="instrucao-agente" value={instrucao} readOnly onFocus={(e) => e.currentTarget.select()} />
                  <div>
                    <Button variant="outline" onClick={() => void copiar(instrucao, 'Instrução copiada')}><Copy className="size-4" />Copiar instrução</Button>
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button onClick={() => alterarAberto(false)}>Já copiei, fechar</Button>
              </DialogFooter>
            </>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                void criar()
              }}
            >
              <DialogHeader>
                <DialogTitle className="font-serif">Conectar agente</DialogTitle>
                <DialogDescription>O nome identifica o agente na lista e no guia da API, para você saber quem está mexendo.</DialogDescription>
              </DialogHeader>
              <div className="grid gap-2">
                <Label htmlFor="nome-agente">Nome do agente</Label>
                <Input id="nome-agente" required maxLength={60} placeholder="Ex.: Forja de lutas" value={nome} onChange={(e) => setNome(e.target.value)} />
              </div>
              <DialogFooter>
                <Button type="submit" disabled={ocupado || nome.trim() === ''}>{ocupado ? 'Gerando…' : 'Gerar token'}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
