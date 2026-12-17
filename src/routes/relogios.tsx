import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { Clock3, Plus } from 'lucide-react'
import { useOptimistic, useState, useTransition } from 'react'
import { toast } from 'sonner'

import { BarraApp } from '#/components/barra-app'
import { LinkExibicaoPublica } from '#/components/exibicao-publica/link-exibicao-publica'
import { CardRelogio } from '#/components/relogios/card-relogio'
import { FormularioRelogio } from '#/components/relogios/formulario-relogio'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '#/components/ui/alert-dialog'
import { Button } from '#/components/ui/button'
import { Card, CardContent } from '#/components/ui/card'
import type { ConfiguracaoRelogio, RelogioSalvo } from '#/domain/relogios'
import { carregarRelogios, moverRelogio, retirarRelogio, salvarRelogio } from '#/server/relogios'

export const Route = createFileRoute('/relogios')({
  beforeLoad: ({ context }) => {
    if (!context.usuario) throw redirect({ to: '/entrar' })
    if (context.usuario.papel !== 'narrador') throw redirect({ to: '/entrar' })
  },
  loader: () => carregarRelogios(),
  head: () => ({ meta: [{ title: 'Relógios — Vitae' }] }),
  component: PaginaRelogios,
})

function PaginaRelogios() {
  return <TelaRelogios relogios={Route.useLoaderData()} />
}

type AlteracaoOtimista = { tipo: 'mover'; id: string; delta: -1 | 1 } | { tipo: 'retirar'; id: string }

function aplicarAlteracao(relogios: RelogioSalvo[], alteracao: AlteracaoOtimista) {
  if (alteracao.tipo === 'retirar') return relogios.filter((r) => r.id !== alteracao.id)
  return relogios.map((r) => r.id === alteracao.id
    ? { ...r, atual: Math.max(0, Math.min(r.total, r.atual + alteracao.delta)) }
    : r)
}

export function TelaRelogios({ relogios: confirmados }: { relogios: RelogioSalvo[] }) {
  const router = useRouter()
  const [relogios, alterarOtimista] = useOptimistic(confirmados, aplicarAlteracao)
  const [pendente, iniciar] = useTransition()
  const [edicao, setEdicao] = useState<{ relogio: ConfiguracaoRelogio; revisao: number | null } | null>(null)
  const [retirada, setRetirada] = useState<Pick<RelogioSalvo, 'id' | 'nome'> | null>(null)
  const [ocupado, setOcupado] = useState(false)

  function criar() {
    setEdicao({ revisao: null, relogio: {
      id: crypto.randomUUID(), nome: '', tituloPublico: '', total: 6, atual: 0, visivel: true,
    } })
  }

  async function executar(acao: () => Promise<void>) {
    setOcupado(true)
    try {
      await acao()
      await router.invalidate()
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : 'Não foi possível alterar o Relógio.')
    } finally { setOcupado(false) }
  }

  // Aplica a alteração na tela na hora; ao fim da transição vale o estado confirmado (reverte se falhar).
  function executarOtimista(alteracao: AlteracaoOtimista, acao: () => Promise<void>) {
    iniciar(async () => {
      alterarOtimista(alteracao)
      try {
        await acao()
        await router.invalidate()
      } catch (erro) {
        toast.error(erro instanceof Error ? erro.message : 'Não foi possível alterar o Relógio.')
      }
    })
  }

  async function salvar(dados: ConfiguracaoRelogio) {
    if (!edicao) return
    await executar(async () => {
      await salvarRelogio({ data: { relogio: dados, revisao: edicao.revisao } })
      setEdicao(null)
      toast.success('Relógio salvo')
    })
  }

  return (
    <main className="container-app mx-auto min-h-dvh">
      <BarraApp />
      <div className="space-y-6 pb-12 pt-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h1 className="font-serif text-4xl">Relógios</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <LinkExibicaoPublica recurso="relogios" />
            <Button disabled={ocupado} onClick={criar}><Plus className="size-4" />Novo Relógio</Button>
          </div>
        </div>
        {relogios.length === 0 ? (
          <Card>
            <CardContent className="space-y-3 py-8 text-center">
              <Clock3 className="mx-auto size-12 text-muted-foreground" />
              <h2 className="font-serif text-xl">Nenhum Relógio por aqui</h2>
              <p className="text-sm text-muted-foreground">Crie um Relógio e escolha em qual etapa a história começa.</p>
              <Button variant="outline" onClick={criar}><Plus className="size-4" />Criar primeiro Relógio</Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid items-start gap-6 md:grid-cols-2 xl:grid-cols-3" aria-busy={pendente || ocupado}>
            {relogios.map((relogio) => (
              <CardRelogio key={relogio.id} relogio={relogio} narrador ocupado={ocupado}
                onEditar={() => setEdicao({ relogio, revisao: relogio.revisao })} onRetirar={() => setRetirada(relogio)}
                onMover={(delta) => executarOtimista({ tipo: 'mover', id: relogio.id, delta },
                  async () => { await moverRelogio({ data: { id: relogio.id, delta } }) })} />
            ))}
          </div>
        )}
      </div>
      {edicao && <FormularioRelogio dados={edicao.relogio} novo={edicao.revisao === null}
        onChange={(relogio) => setEdicao({ ...edicao, relogio })}
        ocupado={ocupado} onSalvar={salvar} onFechar={() => setEdicao(null)} />}
      <AlertDialog open={Boolean(retirada)} onOpenChange={(aberto) => { if (!aberto && !ocupado) setRetirada(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retirar Relógio?</AlertDialogTitle>
            <AlertDialogDescription>“{retirada?.nome}” sairá da página para todos. Esta ação não pode ser desfeita.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={ocupado}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={ocupado} onClick={(event) => {
              event.preventDefault()
              if (retirada) {
                const { id } = retirada
                setRetirada(null)
                executarOtimista({ tipo: 'retirar', id }, async () => {
                  await retirarRelogio({ data: { id } })
                  toast.success('Relógio retirado')
                })
              }
            }}>Retirar Relógio</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}
