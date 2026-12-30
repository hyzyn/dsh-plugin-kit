/**
 * 按需原生工具 `codegraph_explore`（`maxMcpProcesses = 0`）生命周期与会话隔离回归测试。
 *
 * 根因背景：
 *   1. 真实宿主 `dsh-tools` 的 `register(definition)` 只接受单参数，旧实现把
 *      `{ when: () => isOnDemandMcp(...) }` 作为第二参传入会被静默忽略，导致默认常驻档
 *      （`maxMcpProcesses = -1`）也会把 `codegraph_explore` 泄漏到每个会话；
 *   2. 旧实现只在 `ctx.effect` 里一次性调用 `ctx.get('tools')`，会漏掉后加载的 `tools` 服务；
 *   3. 旧实现 `execute` 忽略 `exec.agent`，未传 `path` 时固定落回全局 `effectiveProjectPath`，
 *      并行多仓库会话会查到错误的仓库。
 *
 * 隔离：将 `DSH_HOME` 指向本文件专用临时目录，绝不触碰用户真实 `~/.dsh`。
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest'

import { apply, inject, name } from '../src/index.js'
import { rmStubDir, writeStubCli } from './stub-cli.js'

const sandbox = mkdtempSync(join(tmpdir(), 'dsh-cg-ondemand-'))
const dshHome = join(sandbox, 'dsh-home')
const originalDshHome = process.env.DSH_HOME

beforeAll(() => {
  mkdirSync(dshHome, { recursive: true })
  process.env.DSH_HOME = dshHome
})

afterAll(() => {
  if (originalDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalDshHome
  rmStubDir(sandbox)
})

/** 回显实际工作目录与 argv，用来验证 `execute` 落到的 cwd 与 `--path`。 */
const exploreCli = writeStubCli(
  sandbox,
  'ondemand-cli',
  'if (process.argv[2] === "--version") { console.log("1.6.0") } else { console.log(JSON.stringify({ cwd: process.cwd(), argv: process.argv.slice(2) })) }',
)

function indexedDir(prefix: string): string {
  const dir = mkdtempSync(join(sandbox, prefix))
  mkdirSync(join(dir, '.codegraph'), { recursive: true })
  writeFileSync(join(dir, '.codegraph', 'codegraph.db'), '')
  return dir
}

interface ToolDefinitionLike {
  name: string
  execute: (args: unknown, exec: { signal: AbortSignal; agent?: unknown }) => Promise<string>
}

interface CapturedRoute {
  path: string
  handler: (req: unknown, res: unknown) => Promise<void>
}

async function postSettings(routes: Map<string, CapturedRoute>, body: Record<string, unknown>): Promise<number> {
  const route = routes.get('/api/dsh-codegraph/settings')
  expect(route, '未注册 /settings 路由').toBeDefined()
  let status = 0
  await route!.handler(
    {
      method: 'POST',
      url: '/api/dsh-codegraph/settings',
      headers: { host: '127.0.0.1:3082' },
      socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(JSON.stringify(body))
      },
    },
    {
      writeHead(code: number) { status = code },
      end() {},
      on() {},
      get writableEnded() { return true },
    },
  )
  return status
}

function makeSpyTools() {
  const active = new Map<string, ToolDefinitionLike>()
  const registerCalls: unknown[][] = []
  let disposeCount = 0
  const api = {
    register(...args: unknown[]) {
      registerCalls.push(args)
      const def = args[0] as ToolDefinitionLike
      if (active.has(def.name)) throw new Error(`tool "${def.name}" is already registered`)
      active.set(def.name, def)
      let done = false
      return () => {
        if (done) return
        done = true
        disposeCount += 1
        if (active.get(def.name) === def) active.delete(def.name)
      }
    },
  }
  return { api, active, registerCalls, get disposeCount() { return disposeCount } }
}

function mountSettingsHarness(options: {
  defaultPath: string
  maxMcpProcesses?: number
  toolsAtApply?: boolean
  routeToolsInInject?: boolean
}) {
  const routes = new Map<string, CapturedRoute>()
  const spyTools = makeSpyTools()
  const settingsStore: Record<string, unknown> = {}
  const volatileListeners: Array<() => void> = []
  const cleanups: Array<() => unknown> = []
  const workingDirs = new WeakMap<object, string>()
  let toolsInjectCleanup: unknown
  const toolsProvided = options.toolsAtApply ?? true

  const on = (eventName: string, listener: (...args: unknown[]) => unknown): (() => void) => {
    if (eventName !== 'loader/volatile-update') return () => {}
    const fn = listener as () => void
    volatileListeners.push(fn)
    return () => {
      const idx = volatileListeners.indexOf(fn)
      if (idx !== -1) volatileListeners.splice(idx, 1)
    }
  }
  const settings = {
    describe: () => [{ ns: 'codegraph', value: { ...settingsStore } }],
    update: async (ns: string, patch: Record<string, unknown>) => {
      if (ns !== 'codegraph') throw new Error('未知的 entry: ' + ns)
      Object.assign(settingsStore, patch)
      for (const fn of [...volatileListeners]) fn()
    },
    configure: () => () => {},
  }
  const workingDirectory = {
    get(session: unknown): string | undefined {
      return session !== null && session !== undefined && typeof session === 'object'
        ? workingDirs.get(session)
        : undefined
    },
  }
  const get = (serviceName: string): unknown => {
    if (serviceName === 'tools') return toolsProvided ? spyTools.api : undefined
    if (serviceName === 'settings') return settings
    if (serviceName === 'workingDirectory') return workingDirectory
    return undefined
  }
  const effect = (fn: () => unknown): (() => void) => {
    const dispose = fn()
    if (typeof dispose === 'function') cleanups.push(dispose as () => unknown)
    return () => { if (typeof dispose === 'function') (dispose as () => unknown)() }
  }

  const ctx = {
    on,
    get,
    effect,
    inject(names: string[], cb: (sub: unknown) => unknown) {
      if (names.includes('webServer')) {
        cb({
          effect,
          webServer: {
            register(route: CapturedRoute) {
              routes.set(route.path, route)
              return () => routes.delete(route.path)
            },
          },
        })
      }
      if (names.includes('settings')) cb({ effect, on, get, settings })
      if (names.includes('tools') && options.routeToolsInInject !== false) {
        if (toolsProvided) toolsInjectCleanup = cb({ tools: spyTools.api, get })
      }
    },
  }

  apply(ctx as never, {
    command: exploreCli,
    defaultPath: options.defaultPath,
    mcpIntegration: false,
    announceToAgent: false,
    usageGuidance: false,
    ...(options.maxMcpProcesses === undefined ? {} : { maxMcpProcesses: options.maxMcpProcesses }),
  } as never)

  return {
    routes,
    spyTools,
    setWorkingDir(session: object, cwd: string | undefined) {
      if (cwd === undefined) workingDirs.delete(session)
      else workingDirs.set(session, cwd)
    },
    async unload() {
      for (const dispose of [...cleanups].reverse()) await dispose()
      if (typeof toolsInjectCleanup === 'function') {
        await (toolsInjectCleanup as () => unknown)()
        toolsInjectCleanup = undefined
      }
    },
  }
}

describe('按需原生工具 codegraph_explore 动态注册与会话隔离', () => {
  it('默认常驻档（maxMcpProcesses = -1）绝不注册 codegraph_explore', async () => {
    const repo = indexedDir('ondemand-resident-')
    const harness = mountSettingsHarness({ defaultPath: repo })
    onTestFinished(() => harness.unload())

    expect(harness.spyTools.registerCalls).toHaveLength(0)
    expect(harness.spyTools.active.has('codegraph_explore')).toBe(false)
  })

  it('切换 maxMcpProcesses 为 0 时单参注册（无 { when }），切回 -1 时立即注销', async () => {
    const repo = indexedDir('ondemand-toggle-')
    const harness = mountSettingsHarness({ defaultPath: repo })
    onTestFinished(() => harness.unload())

    expect(harness.spyTools.active.has('codegraph_explore')).toBe(false)

    // 切到按需档：必须只传 1 个参数（真实 dsh-tools.register(definition) 忽略第 2 参）
    expect(await postSettings(harness.routes, { maxMcpProcesses: 0 })).toBe(200)
    expect(harness.spyTools.active.has('codegraph_explore')).toBe(true)
    expect(harness.spyTools.registerCalls).toHaveLength(1)
    expect(harness.spyTools.registerCalls[0]).toHaveLength(1)

    // 再次写 0 保持幂等（不重复注册）
    expect(await postSettings(harness.routes, { maxMcpProcesses: 0 })).toBe(200)
    expect(harness.spyTools.registerCalls).toHaveLength(1)

    // 切回常驻档（-1）：立刻撤销
    expect(await postSettings(harness.routes, { maxMcpProcesses: -1 })).toBe(200)
    expect(harness.spyTools.active.has('codegraph_explore')).toBe(false)
    expect(harness.spyTools.disposeCount).toBe(1)

    // 再切回 0，然后插件卸载：卸载同样清理干净
    expect(await postSettings(harness.routes, { maxMcpProcesses: 0 })).toBe(200)
    expect(harness.spyTools.active.has('codegraph_explore')).toBe(true)
    await harness.unload()
    expect(harness.spyTools.active.has('codegraph_explore')).toBe(false)
    expect(harness.spyTools.disposeCount).toBe(2)
  })

  it('真实 Cordis：tools 服务晚于插件加载时，按需档自动注册、常驻档不泄漏，tools/插件卸载均回收', async () => {
    const repo = indexedDir('ondemand-cordis-')

    // 1) 常驻档：即使 tools 晚加载也不注册
    {
      const root = new Context()
      const spyTools = makeSpyTools()
      const pluginFiber = await root.plugin({ name, inject, apply }, {
        command: exploreCli,
        defaultPath: repo,
        mcpIntegration: false,
        announceToAgent: false,
        usageGuidance: false,
      })
      const detachTools = root.provide('tools', spyTools.api as never)
      await new Promise((resolve) => setTimeout(resolve, 60))
      expect(spyTools.registerCalls).toHaveLength(0)
      expect(spyTools.active.has('codegraph_explore')).toBe(false)
      await pluginFiber.dispose()
      await detachTools()
      await root.fiber.dispose()
    }

    // 2) 按需档：tools 晚加载 → 自动单参注册；tools 卸载 → 注销；tools 重启 → 重挂；插件卸载 → 回收
    {
      const root = new Context()
      const spyTools = makeSpyTools()
      const pluginFiber = await root.plugin({ name, inject, apply }, {
        command: exploreCli,
        defaultPath: repo,
        mcpIntegration: false,
        announceToAgent: false,
        usageGuidance: false,
        maxMcpProcesses: 0,
      })
      expect(spyTools.active.has('codegraph_explore')).toBe(false)

      const detachTools = root.provide('tools', spyTools.api as never)
      await new Promise((resolve) => setTimeout(resolve, 60))
      expect(spyTools.active.has('codegraph_explore')).toBe(true)
      expect(spyTools.registerCalls).toHaveLength(1)
      expect(spyTools.registerCalls[0]).toHaveLength(1)

      await detachTools()
      await new Promise((resolve) => setTimeout(resolve, 40))
      expect(spyTools.active.has('codegraph_explore')).toBe(false)

      const detachTools2 = root.provide('tools', spyTools.api as never)
      await new Promise((resolve) => setTimeout(resolve, 60))
      expect(spyTools.active.has('codegraph_explore')).toBe(true)

      await pluginFiber.dispose()
      expect(spyTools.active.has('codegraph_explore')).toBe(false)
      await detachTools2()
      await root.fiber.dispose()
    }
  })

  it('不路由 tools 的最小宿主（仅 ctx.get("tools")）仍能按需注册并在卸载时释放', async () => {
    const repo = indexedDir('ondemand-minimal-')
    const harness = mountSettingsHarness({
      defaultPath: repo,
      maxMcpProcesses: 0,
      toolsAtApply: true,
      routeToolsInInject: false,
    })
    onTestFinished(() => harness.unload())

    expect(harness.spyTools.active.has('codegraph_explore')).toBe(true)
    expect(harness.spyTools.registerCalls).toHaveLength(1)
    expect(harness.spyTools.registerCalls[0]).toHaveLength(1)

    await harness.unload()
    expect(harness.spyTools.active.has('codegraph_explore')).toBe(false)
  })

  it('execute 省略 path 时按 exec.agent 实时 cwd 的索引根查询，而不是全局 defaultPath', async () => {
    const repoA = indexedDir('ondemand-exec-a-')
    const subA = join(repoA, 'packages', 'sub')
    mkdirSync(subA, { recursive: true })
    const repoB = indexedDir('ondemand-exec-b-')
    const repoC = indexedDir('ondemand-exec-c-')
    const plainD = mkdtempSync(join(sandbox, 'ondemand-exec-plain-'))

    const harness = mountSettingsHarness({ defaultPath: repoB, maxMcpProcesses: 0 })
    onTestFinished(() => harness.unload())

    const tool = harness.spyTools.active.get('codegraph_explore')
    expect(tool).toBeDefined()
    const signal = new AbortController().signal

    // 1) agent 在 repoA 的子目录 → 向上解析到 repoA 索引根，不查全局 repoB
    const sessionA = { id: 's-a', header: { cwd: subA } }
    const outA = JSON.parse(await tool!.execute({ query: 'findAuth' }, { signal, agent: { id: 's-a', session: sessionA } })) as { cwd: string; argv: string[] }
    expect(outA.cwd).toBe(repoA)
    expect(outA.argv).toEqual(['explore', '--path', repoA, '--', 'findAuth'])

    // 2) workingDirectory.get(session) 优先于陈旧的 session.header.cwd
    harness.setWorkingDir(sessionA, repoC)
    const outC = JSON.parse(await tool!.execute({ query: 'findRoute' }, { signal, agent: { id: 's-a', session: sessionA } })) as { cwd: string; argv: string[] }
    expect(outC.cwd).toBe(repoC)
    expect(outC.argv).toEqual(['explore', '--path', repoC, '--', 'findRoute'])

    // 3) agent 在未索引目录 → 用它自己的 cwd，绝不静默串到全局 repoB
    const sessionD = { id: 's-d', header: { cwd: plainD } }
    const outD = JSON.parse(await tool!.execute({ query: 'findNone' }, { signal, agent: { id: 's-d', session: sessionD } })) as { cwd: string; argv: string[] }
    expect(outD.cwd).toBe(plainD)
    expect(outD.argv).toEqual(['explore', '--path', plainD, '--', 'findNone'])

    // 4) 无 agent cwd → 才回落全局 effectiveProjectPath（repoB）
    const outFallback = JSON.parse(await tool!.execute({ query: 'findDefault' }, { signal })) as { cwd: string; argv: string[] }
    expect(outFallback.cwd).toBe(repoB)
    expect(outFallback.argv).toEqual(['explore', '--path', repoB, '--', 'findDefault'])

    // 5) 显式 path 参数优先级最高
    const outExplicit = JSON.parse(await tool!.execute({ query: 'findExplicit', path: repoA }, { signal, agent: { id: 's-d', session: sessionD } })) as { cwd: string; argv: string[] }
    expect(outExplicit.cwd).toBe(repoA)
    expect(outExplicit.argv).toEqual(['explore', '--path', repoA, '--', 'findExplicit'])
  })
})
