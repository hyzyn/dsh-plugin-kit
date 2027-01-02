import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest'
import { apply, inject, name } from '../src/index.js'
import { rmStubDir, writeStubCli } from './stub-cli.js'

const sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-cg-ondemand-')))
const dshHome = join(sandbox, 'dsh-home')
const originalDshHome = process.env.DSH_HOME

beforeAll(() => {
  mkdirSync(dshHome)
  process.env.DSH_HOME = dshHome
})

afterAll(() => {
  if (originalDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalDshHome
  rmStubDir(sandbox)
})

function indexedDir() {
  const dir = mkdtempSync(join(sandbox, 'repo-'))
  mkdirSync(join(dir, '.codegraph'))
  writeFileSync(join(dir, '.codegraph', 'codegraph.db'), '')
  return dir
}

const command = writeStubCli(sandbox, 'explore', 'console.log(JSON.stringify({ cwd: process.cwd(), argv: process.argv.slice(2) }))')
const config = { command, defaultPath: indexedDir(), mcpIntegration: false, maxMcpProcesses: 0 }

interface Tool {
  name: string
  execute(args: unknown, exec: { signal: AbortSignal; agent?: unknown }): Promise<string>
}

function registry() {
  const remove = vi.fn()
  const register = vi.fn((_tool: Tool) => remove)
  return { register, remove }
}

function host() {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  const tools = registry()
  const provide = () => ctx.provide('tools', tools as never)
  return { ctx, tools, provide }
}

function settings(ctx: Context) {
  const value = { maxMcpProcesses: -1 }
  ctx.provide('settings', {
    describe: () => [{ ns: 'codegraph', value }],
    update: async () => {},
    configure: () => () => {},
  } as never)
  const events = ctx as unknown as { emit(name: 'loader/volatile-update'): void }
  return (limit: number) => {
    value.maxMcpProcesses = limit
    events.emit('loader/volatile-update')
  }
}

it('tools 先就绪时以 settings 的常驻档为准，不短暂注册按需工具', async () => {
  const { ctx, tools, provide } = host()
  provide()
  settings(ctx)
  await ctx.plugin({ name, inject, apply }, config)
  expect(tools.register).not.toHaveBeenCalled()
})

it('onlyWhenIndexed 默认开：未索引的默认项目不注册按需工具', async () => {
  const { ctx, tools, provide } = host()
  provide()
  await ctx.plugin({ name, inject, apply }, { ...config, defaultPath: sandbox })
  expect(tools.register).not.toHaveBeenCalled()
})

it('迟到的 tools 仅在按需档单参注册，服务重启和插件卸载均回收', async () => {
  const { ctx, tools, provide } = host()
  const mode = settings(ctx)
  const plugin = await ctx.plugin({ name, inject, apply }, { command, defaultPath: indexedDir(), mcpIntegration: false })
  const detach = provide()
  await ctx.inject(['tools'], () => {})
  expect(tools.register).not.toHaveBeenCalled()
  mode(0)
  mode(0)
  expect(tools.register.mock.calls).toEqual([[expect.objectContaining({ name: 'codegraph_explore' })]])
  mode(-1)
  expect(tools.remove).toHaveBeenCalledTimes(1)
  mode(0)
  await detach()
  expect(tools.remove).toHaveBeenCalledTimes(2)
  provide()
  await vi.waitFor(() => expect(tools.register).toHaveBeenCalledTimes(3))
  await plugin.dispose()
  expect(tools.remove).toHaveBeenCalledTimes(3)
})

it('仅有 get 的精简宿主也能注册和回收', async () => {
  const tools = registry()
  const stops: Array<() => unknown> = []
  apply({
    get: (key: string) => key === 'tools' ? tools : undefined,
    inject() {},
    on: () => () => {},
    effect: (start: () => () => unknown) => stops.push(start()),
  } as never, config)
  expect(tools.register.mock.calls).toEqual([[expect.objectContaining({ name: 'codegraph_explore' })]])
  for (const stop of stops.reverse()) await stop()
  expect(tools.remove).toHaveBeenCalledOnce()
})

it('按需档支持迟到的 tools，执行时按显式 path、实时会话目录、默认项目依次选址', async () => {
  const { ctx, tools, provide } = host()
  const live = new Map<object, string>()
  ctx.provide('workingDirectory', { get: (s: object) => live.get(s) } as never)
  await ctx.plugin({ name, inject, apply }, config)
  provide()
  await vi.waitFor(() => expect(tools.register).toHaveBeenCalledOnce())
  const [[tool]] = tools.register.mock.calls
  const repo = indexedDir()
  const sub = join(repo, 'sub')
  mkdirSync(sub)
  const session = { header: { cwd: sub } }
  const signal = new AbortController().signal
  const check = async (cwd: string, agent?: object, path?: string) => {
    const output = await tool.execute({ query: 'auth', path }, { signal, agent })
    expect(JSON.parse(output)).toEqual({ cwd, argv: ['explore', '--path', cwd, '--', 'auth'] })
  }
  await check(repo, { session })
  const other = indexedDir()
  live.set(session, other)
  await check(other, { session }, '   ')
  live.set(session, sandbox)
  await check(sandbox, { session })
  await check(config.defaultPath)
  await check(repo, { session }, repo)
})

it('有 agent 面时按会话索引注册按需工具：非索引会话不注册，索引会话注册并在销毁时回收', async () => {
  const { ctx, tools, provide } = host()
  ctx.provide('agents', { list: () => [] } as never)
  provide()
  await ctx.plugin({ name, inject, apply }, { ...config, defaultPath: indexedDir() })
  // 有 agent 面时不再全局注册（否则非索引工作区也会继承 codegraph_explore）
  expect(tools.register).not.toHaveBeenCalled()
  const section = () => { return () => {} }
  const agentCtx = () => ({ systemPrompt: { section }, get: (key: string) => key === 'tools' ? tools : undefined })
  const events = ctx as unknown as {
    serial(name: 'agent/created', payload: { agent: unknown }): Promise<unknown>
    emit(name: 'agent/disposed', payload: { agent: unknown }): void
  }
  const plain = { id: 'plain', session: { id: 'plain', header: { cwd: sandbox } }, ctx: agentCtx() }
  await events.serial('agent/created', { agent: plain })
  expect(tools.register).not.toHaveBeenCalled()
  const indexedAgent = { id: 'idx', session: { id: 'idx', header: { cwd: config.defaultPath } }, ctx: agentCtx() }
  await events.serial('agent/created', { agent: indexedAgent })
  expect(tools.register.mock.calls).toEqual([[expect.objectContaining({ name: 'codegraph_explore' })]])
  events.emit('agent/disposed', { agent: indexedAgent })
  expect(tools.remove).toHaveBeenCalledTimes(1)
})
