import { createRoot, type Root } from 'react-dom/client'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'

vi.mock('#/server/conta', () => ({ buscarConta: vi.fn() }))
vi.mock('#/server/token-agente', () => ({ criarTokenAgente: vi.fn(), revogarTokenAgente: vi.fn() }))
vi.mock('#/components/barra-app', () => ({ BarraApp: () => null }))
vi.mock('#/lib/auth-client', () => ({ authClient: { signIn: { social: vi.fn() } } }))

import { authClient } from '#/lib/auth-client'
import type { AgenteDaConta } from '#/components/conta/agentes-conectados'
import { criarTokenAgente, revogarTokenAgente } from '#/server/token-agente'
import { Route as Entrar } from '#/routes/entrar'
import { Route as Conta } from '#/routes/conta'
import '#/styles.css'

let root: Root | undefined
let recipiente: HTMLDivElement | undefined

async function montar(caminho: string, agentes: AgenteDaConta[] = []) {
  const raiz = createRootRoute({ component: Outlet })
  const entrar = createRoute({ getParentRoute: () => raiz, path: '/entrar', component: Entrar.options.component })
  const conta = createRoute({
    getParentRoute: () => raiz, path: '/conta', component: Conta.options.component,
    loader: () => ({ nome: 'Ana da Silva', agentes }),
  })
  const router = createRouter({
    routeTree: raiz.addChildren([entrar, conta]),
    history: createMemoryHistory({ initialEntries: [caminho] }),
  })
  await router.load()
  recipiente = document.createElement('div')
  document.body.append(recipiente)
  root = createRoot(recipiente)
  root.render(<RouterProvider router={router} />)
}

afterEach(() => {
  root?.unmount()
  recipiente?.remove()
  vi.resetAllMocks()
})

describe('Telas de acesso pelo Google', () => {
  it('oferece somente Google na entrada, inclusive em desenvolvimento', async () => {
    await montar('/entrar')
    await expect.element(page.getByRole('button', { name: 'Entrar com Google' })).toBeVisible()
    expect(document.querySelectorAll('input')).toHaveLength(0)
    expect(document.querySelectorAll('form')).toHaveLength(0)
    expect(document.body.textContent).not.toContain('Área exclusiva do Narrador.')
    expect(document.body.textContent).not.toContain('Jogadores acompanham pelo link público da mesa.')
  })

  it('mostra erro da autorização e libera uma nova tentativa na entrada', async () => {
    vi.mocked(authClient.signIn.social).mockResolvedValue({
      data: null, error: { code: 'ACCESS_DENIED', message: 'access_denied', status: 403, statusText: 'Forbidden' },
    })
    await montar('/entrar')
    await page.getByRole('button', { name: 'Entrar com Google' }).click()
    await expect.element(page.getByRole('alert')).toHaveTextContent('A conexão com o Google foi cancelada.')
    await expect.element(page.getByRole('button', { name: 'Entrar com Google' })).toBeEnabled()
    expect(authClient.signIn.social).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/', errorCallbackURL: '/entrar' })
  })

  it('mantém o nome editável sem oferecer senha ou desconexão do Google', async () => {
    await montar('/conta')
    await expect.element(page.getByRole('textbox', { name: 'Nome na Crônica' })).toHaveValue('Ana da Silva')
    expect(document.querySelector('input[type="password"]')).toBeNull()
    expect(document.body.textContent).not.toContain('Desconectar')
    expect(document.body.textContent).not.toContain('Nome de usuário')
  })

  it('cria um agente com nome e mostra o token só no modal, sumindo ao fechar', async () => {
    const token = `vitae_${'a'.repeat(43)}`
    vi.mocked(criarTokenAgente).mockResolvedValue({ nome: 'Forja de lutas', token })
    await montar('/conta')
    await page.getByRole('button', { name: 'Conectar agente' }).click()
    const modal = page.getByRole('dialog')
    await expect.element(modal.getByRole('button', { name: 'Gerar token' })).toBeDisabled()
    await modal.getByRole('textbox', { name: 'Nome do agente' }).fill('Forja de lutas')
    await modal.getByRole('button', { name: 'Gerar token' }).click()
    expect(criarTokenAgente).toHaveBeenCalledWith({ data: { nome: 'Forja de lutas' } })

    await expect.element(modal.getByRole('heading', { name: 'Forja de lutas conectado' })).toBeVisible()
    await expect.element(modal.getByRole('textbox', { name: 'Token de Agente' })).toHaveValue(token)
    await expect.element(modal.getByRole('textbox', { name: 'Instrução para o Bot' }))
      .toHaveValue(expect.stringContaining(`GET ${window.location.origin}/api/agente com o cabeçalho Authorization: Bearer $VITAE_TOKEN`))

    await modal.getByRole('button', { name: 'Já copiei, fechar' }).click()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain(token)

    await page.getByRole('button', { name: 'Conectar agente' }).click()
    await expect.element(page.getByRole('textbox', { name: 'Nome do agente' })).toHaveValue('')
    expect(document.body.innerHTML).not.toContain(token)
  })

  it('lista vários agentes pelo nome e desconecta um de cada vez, com confirmação', async () => {
    vi.mocked(revogarTokenAgente).mockResolvedValue({ ok: true })
    await montar('/conta', [
      { id: 'a1', nome: 'Forja de lutas', criadoEm: new Date('2026-12-16T15:00:00Z'), ultimoUsoEm: new Date('2026-12-16T18:30:00Z') },
      { id: 'a2', nome: 'Relojoeiro', criadoEm: new Date('2026-12-16T16:00:00Z'), ultimoUsoEm: null },
    ])
    await expect.element(page.getByText('Forja de lutas')).toBeVisible()
    await expect.element(page.getByText(/Último uso em 16\/12\/2026/)).toBeVisible()
    await expect.element(page.getByText(/Ainda não usado/)).toBeVisible()
    expect(document.body.textContent).not.toContain('vitae_')

    await page.getByRole('button', { name: 'Desconectar Relojoeiro' }).click()
    const confirmacao = page.getByRole('alertdialog', { name: 'Desconectar Relojoeiro?' })
    await expect.element(confirmacao).toBeVisible()
    await confirmacao.getByRole('button', { name: 'Desconectar' }).click()
    expect(revogarTokenAgente).toHaveBeenCalledWith({ data: { id: 'a2' } })
  })
})
