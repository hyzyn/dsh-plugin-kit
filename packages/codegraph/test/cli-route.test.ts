/**
 * @hyzyn/dsh-codegraph — 宿主路由的集成测试（无网络、无真实 codegraph CLI）。
 *
 * 用临时 stub 脚本冒充 `codegraph`：它把收到的 argv 原样打成 JSON 行，于是可以
 * 断言路由真的把 `--force` 放在 `--` 之前、sync/index 走的是索引档超时、查询类
 * 走查询档超时。超时用例用「睡 10 秒的 stub + 300ms 超时」触发，断言报错点名了
 * 对应的配置项——这条链路（execFile timeout → killed/SIGTERM → 文案）以前完全没
 * 有覆盖，而它正是「大仓库重建索引」唯一会撞上的失败路径。
 *
 * 隔离：apply() 的兜底 effect 会读写 `$DSH_HOME/cordis.patch.yml`，因此整个文件把
 * DSH_HOME 指到临时目录，并且默认项目路径指向一个没有 `.codegraph/` 的目录——
 * 决策矩阵在这种输入下 changed=false，不会写任何文件。
 *
 * 平台：stub 在 POSIX 上是带 shebang 的可执行脚本；Windows 上没有可执行位、
 * 也不能直接 exec 脚本，所以复刻 npm / pnpm 的 `.cmd` shim 形状（node + %*），
 * 顺带覆盖 runCodegraph 的 cmd.exe 分支——此前整个文件在 Windows 上跳过，
 * 而 Windows 恰好是这条链路唯一出过 ENOENT 的平台。
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Context, CordisError } from '@deepseek-ai/cordis'
import * as kit from '@hyzyn/dsh-kit'
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

// 只取 rmStubDir：本文件**自己**有 writeStubCli（带按名缓存与 writeStubCliAt），
// 从 helper 再导一个同名函数会把它覆盖掉（实测：52 条用例全红）。
import { rmStubDir } from './stub-cli.js'
import { apply, codegraphUsageGuidance, describeMcpToolState, inject, isWeakEdge, name, staleReasonsFromStatus } from '../src/index.js'
import type { McpSyncStatus, ProbeTuning, ProjectEntry } from '../src/index.js'

const POSIX = process.platform !== 'win32'
const sandbox = mkdtempSync(join(tmpdir(), 'dsh-cg-route-'))
const dshHome = join(sandbox, 'dsh-home')
const project = join(sandbox, 'project')
const originalDshHome = process.env.DSH_HOME

// init 路由的夹具只剩一个普通文件（用来撞「路径不是目录」）：init 的目标目录一律
// 由用例自己现造——stub init 会真的写 `.codegraph/`，共享目录会让用例之间互相污染
// （详见「init：只走 init -- <path>」那条的注释）。sandbox 随 afterAll 一起回收。
const someFile = join(sandbox, 'a-file.txt')

/**
 * 造一个**已索引**项目目录（`.codegraph/` 里有索引库）。
 *
 * P1-a 之后 usage 段还受「生效路径是否真是有效索引」这道门禁，所以凡是要断言
 * 「两段都注入」的用例，生效路径都必须落在这样的目录上；反过来，未索引目录
 * 只该拿到公告段——那正是新增的门禁用例要钉的行为。
 */
function indexedProject(name: string): string {
  const dir = mkdtempSync(join(sandbox, name))
  mkdirSync(join(dir, '.codegraph'), { recursive: true })
  writeFileSync(join(dir, '.codegraph', 'codegraph.db'), '')
  return dir
}

beforeAll(() => {
  mkdirSync(dshHome, { recursive: true })
  mkdirSync(project, { recursive: true })
  writeFileSync(someFile, 'not a directory\n')
  process.env.DSH_HOME = dshHome
})

afterAll(() => {
  if (originalDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalDshHome
  try {
    rmStubDir(sandbox)
  } catch (error) {
    // Windows：execFile 的超时只能杀掉直接子进程（cmd.exe），shim 里那个被挂住的
    // node 孙进程会多活几秒，并且在超时期间把本目录当 cwd——Windows 不允许删除
    // 正在被进程用作 cwd 的目录。临时目录留给系统回收，别让清理失败掩盖测试结果。
    if (POSIX) throw error
  }
})

/**
 * 写一个可执行的 stub CLI：把 argv 回显成 JSON 行，或挂住等到被杀。
 *
 * 同名的 stub 只写一次（按名字缓存路径）：每个用例 mount 时都会异步起一次
 * `<command> --version` 探测，而 Windows 上正在被 cmd.exe 打开的文件无法重写——
 * 反复重写同一个 `.cmd` 会偶发 `EBUSY: resource busy or locked`（三平台矩阵上实测到）。
 * 同名 stub 的内容本来就是固定的，缓存路径即可，顺带少写盘。
 */
const stubPaths = new Map<string, string>()

function stubCli(name: string, body: string): string {
  const cached = stubPaths.get(name)
  if (cached !== undefined) return cached
  const built = writeStubCli(name, body)
  stubPaths.set(name, built)
  return built
}

function writeStubCli(name: string, body: string): string {
  if (!POSIX) {
    // Windows：.cmd shim 的形状与 npm / pnpm 全局 bin 一致（node + %*），
    // 正是 runCodegraph 需要经 cmd.exe 才能跑起来的那种命令。
    writeFileSync(join(sandbox, `${name}.js`), `${body}\n`)
    const shim = join(sandbox, `${name}.cmd`)
    writeFileSync(shim, `@echo off\r\nnode "%~dp0${name}.js" %*\r\n`)
    return shim
  }
  const file = join(sandbox, `${name}.mjs`)
  writeFileSync(file, `#!/usr/bin/env node\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}

/**
 * 把 stub CLI 写到**指定的**路径（不按名字推导，也不进按名缓存）。
 *
 * 用于「CLI 在插件挂载之后才出现」的用例：那个路径必须先不存在、之后才被创建，
 * 所以不能走 `stubCli` 的按名缓存。平台差异与 `writeStubCli` 保持一致。
 */
function writeStubCliAt(file: string, body: string): void {
  if (!POSIX) {
    // Windows：`.cmd` shim 与 npm / pnpm 全局 bin 同形（node + %*）
    const base = file.replace(/\.cmd$/i, '')
    writeFileSync(`${base}.js`, `${body}\n`)
    writeFileSync(file, `@echo off\r\nnode "%~dp0${base.split(/[\\/]/).pop()}.js" %*\r\n`)
    return
  }
  writeFileSync(file, `#!/usr/bin/env node\n${body}\n`)
  chmodSync(file, 0o755)
}

const echoCli = () => stubCli('echo-cli', 'console.log(JSON.stringify(process.argv.slice(2)))')
/**
 * 冒充 `codegraph init`：真的把 `<target>/.codegraph/codegraph.db` 建出来。
 *
 * 需要它是因为「init 之后 MCP 托管行该出现」这条断言依赖 indexState 真的翻转，而 indexState
 * 判定的是 `.codegraph/` 里有没有索引库——光回显 argv 的 stub 翻不过去。
 *
 * 两种模块形态各来一份：POSIX 上 stub 是 `.mjs`（ESM，没有 `require`），Windows 上是不带
 * `type: module` 的 `.js`（CJS，没有顶层 `import`）。这是 `writeStubCli` 的平台差异决定的。
 */
const INIT_STUB_BODY = [
  'const args = process.argv.slice(2)',
  "if (args[0] === 'init') {",
  '  const target = args[args.length - 1]',
  "  fs.mkdirSync(path.join(target, '.codegraph'), { recursive: true })",
  "  fs.writeFileSync(path.join(target, '.codegraph', 'codegraph.db'), '')",
  '}',
  'console.log(JSON.stringify(args))',
]
const initCli = () =>
  stubCli('init-cli', POSIX
    ? ["import fs from 'node:fs'", "import path from 'node:path'", ...INIT_STUB_BODY].join('\n')
    : ["const fs = require('node:fs')", "const path = require('node:path')", ...INIT_STUB_BODY].join('\n'))
const sleepCli = () => stubCli('sleep-cli', 'setTimeout(() => {}, 3_000)')

/**
 * 冒充「启动争抢下的 codegraph」（CG65）：被调起的前 `succeedOnAttempt - 1` 次都
 * 挂住（探到超时、被运行器收树），到第 `succeedOnAttempt` 次立刻成功——模拟
 * 「机器忙完之后命令本来就能跑」。尝试次数落进计数文件，测试据此断言**梯子真的
 * 补探了几次**，而不是只看最终成败。
 *
 * 计数文件按 stub 名隔离：`stubCli` 按名缓存、同名内容固定，而计数路径嵌在内容里，
 * 所以每个新场景都要起一个新名字。
 */
function flakyCli(name: string, succeedOnAttempt: number): string {
  const counter = JSON.stringify(join(sandbox, `${name}.attempts`))
  const body = [
    POSIX ? "import fs from 'node:fs'" : "const fs = require('node:fs')",
    `const counter = ${counter}`,
    'let n = 0',
    'try { n = Number.parseInt(fs.readFileSync(counter, "utf8"), 10) || 0 } catch {}',
    'n += 1',
    'fs.writeFileSync(counter, String(n))',
    `if (n < ${succeedOnAttempt}) setTimeout(() => {}, 9_000)`,
    'else console.log("1.0.0")',
  ]
  return stubCli(name, body.join('\n'))
}

interface CapturedRoute {
  kind: string
  path: string
  handler: (req: unknown, res: unknown) => unknown
}

interface FakeReqInit {
  method?: string
  url?: string
  body?: unknown
  /** 原样发送的请求体（用于畸形 / 非 JSON 对象的 body，CG01）。 */
  rawBody?: string
  remoteAddress?: string
  host?: string
}

function fakeReq(init: FakeReqInit = {}): unknown {
  const payload = init.rawBody !== undefined
    ? Buffer.from(init.rawBody)
    : init.body === undefined ? undefined : Buffer.from(JSON.stringify(init.body))
  return {
    method: init.method ?? 'GET',
    url: init.url ?? '/',
    headers: { host: init.host ?? '127.0.0.1:3082' },
    socket: { remoteAddress: init.remoteAddress ?? '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (payload !== undefined) yield payload
    },
  }
}

function fakeRes(onEvent?: (event: string, listener: () => void) => void): { readonly status: number | undefined; readonly body: Record<string, unknown> | undefined; res: unknown } {
  const state: { status?: number; body?: Record<string, unknown> } = {}
  return {
    get status() {
      return state.status
    },
    get body() {
      return state.body
    },
    res: {
      writeHead(status: number) {
        state.status = status
      },
      end(body?: string) {
        state.body = body === undefined ? undefined : (JSON.parse(body) as Record<string, unknown>)
        // 真实 ServerResponse 在 end() 后置位；CG30 的断连判定读的就是它
        ;(state as { writableEnded?: boolean }).writableEnded = true
      },
      on(event: string, listener: () => void) {
        onEvent?.(event, listener)
      },
      get writableEnded() {
        return (state as { writableEnded?: boolean }).writableEnded === true
      },
    },
  }
}

/** 用真实 fiber 接住 inject 和 effect 的释放函数；重挂时复用同一个路由表，不能靠覆盖掩盖重复注册。 */
function routeHost() {
  const ctx = new Context()
  const routes = new Map<string, CapturedRoute>()
  ctx.provide('webServer', {
    register(route: CapturedRoute) {
      if (routes.has(route.path)) throw new Error(`重复注册 ${route.path}`)
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  } as never)
  return { ctx, routes, detachWorkspace: async () => {}, unmount: async () => {} }
}

async function mountRoutes(
  command: string,
  extra: Record<string, unknown> = {},
  workspaceRegistry: { list(): unknown[]; environments?: { mainDirectory(id: string): string } } = { list: () => [] },
  host = routeHost(),
): Promise<Map<string, CapturedRoute>> {
  const { ctx, routes } = host
  const detach = ctx.provide('workspaceRegistry', workspaceRegistry as never)
  host.detachWorkspace = async () => { await detach() }
  const fiber = await ctx.plugin({ name, inject, apply }, {
    command,
    defaultPath: project,
    announceToAgent: false,
    usageGuidance: false,
    ...extra,
  })
  let mounted = true
  host.unmount = async () => {
    if (!mounted) return
    mounted = false
    await fiber.dispose()
    await detach()
    expect(routes.size).toBe(0)
  }
  onTestFinished(host.unmount)
  return routes
}

async function call(
  routes: Map<string, CapturedRoute>,
  path: string,
  init: FakeReqInit = {},
): Promise<{ readonly status: number | undefined; readonly body: Record<string, unknown> | undefined }> {
  const route = routes.get(path)
  expect(route, `未注册路由 ${path}`).toBeDefined()
  const capture = fakeRes()
  await route?.handler(fakeReq(init), capture.res)
  /*
   * 500 一律把响应体打出来——**判据一字不变**，只是失败时多一行 stderr。
   *
   * 为什么放在这里而不是逐条用例：本文件在 Windows CI 上有一条**未定性**的间歇红
   * （见 ROADMAP.md §「cli-route.test.ts 在 Windows 上的负载敏感」）——干净 stub 的正常路径
   * 偶发拿到 500（约 148ms，**不是超时**），而 500 的成因只有两种可能，**两者的区别只写在
   * 响应体里**：spawn 的 `error` 事件，或子进程非零退出（`settleCliRun` 会把 stderr 原文拼进
   * error）。此前只有 unlock 那一条用例加了这行诊断，所以 2026-10-17  CG27 再红时日志里
   * 什么都没留下、仍然定不了性。放进 `call()` 等于**每条走路由的断言都自带现场**。
   *
   * 预期内的 7 处 500 断言也会各多打一行（它们紧接着自己断言 body，冗余但无害）。
   */
  if (capture.status === 500) console.error(`${path} 500 响应体：` + JSON.stringify(capture.body))
  return capture
}

describe('宿主路由（stub CLI）', () => {
  it('index：indexForce 打开时 --force 排在 -- 之前并透传到 CLI', async () => {
    const routes = await mountRoutes(echoCli(), { indexForce: true })
    const capture = await call(routes, '/api/dsh-codegraph/index', { method: 'POST', body: { path: project } })
    expect(capture.status).toBe(200)
    expect(String(capture.body?.output)).toContain(JSON.stringify(['index', '--force', '--', project]))
  })

  it('index：indexForce 关闭时不带 --force', async () => {
    const routes = await mountRoutes(echoCli())
    const capture = await call(routes, '/api/dsh-codegraph/index', { method: 'POST', body: { path: project } })
    expect(String(capture.body?.output)).toContain(JSON.stringify(['index', '--', project]))
  })

  it('sync：走 `sync -- <path>`', async () => {
    const routes = await mountRoutes(echoCli())
    const capture = await call(routes, '/api/dsh-codegraph/sync', { method: 'POST', body: { path: project } })
    expect(String(capture.body?.output)).toContain(JSON.stringify(['sync', '--', project]))
  })

  it('init：只走 `init -- <path>`，既不带 -y 也不带 -f', async () => {
    // `-y` 是 CLI **1.6.0 才有的**旗标，1.5.0 上会 `error: unknown option '-y'` ——
    // 无条件带上它，等于把 init 按钮在旧版 CLI 上做废（本机 Mac 装的正是 1.5.0）。
    // 不带也不会挂起：运行器没有 TTY，两版实测都会自己取默认值跑完。
    // `-f` 不能加：它绕开 CLI 对「家目录 / 文件系统根」的误伤保护，那是用户自己的事。
    //
    // 目标目录**每次现造**，不用共享的 emptyDir：stub init 会真的写下
    // `.codegraph/codegraph.db`（那条副作用正是「init 之后托管行该出现」用例要的），
    // 于是 emptyDir 在第一次 init 之后就不再是空目录——任何复用它跑第二遍的路径
    // （重跑本文件、或另一个进程在这个临时树里跑过同样的用例）都会拿到 409，
    // 表现为「偶发失败」。自造目录让这条用例不再依赖执行顺序与残留状态。
    const fresh = mkdtempSync(join(sandbox, 'init-fresh-'))
    const routes = await mountRoutes(echoCli())
    const capture = await call(routes, '/api/dsh-codegraph/init', { method: 'POST', body: { path: fresh } })
    expect(capture.status).toBe(200)
    expect(String(capture.body?.output)).toContain(JSON.stringify(['init', '--', fresh]))
    // 断言要**解析 argv 再逐项比对**，不能在整串输出上做子串否定：
    // `mkdtempSync` 的后缀是随机的，`argv.not.toContain('-y')` 会被路径里偶然出现的
    // `-y`（实测撞到 `…/dsh-cg-route-yoKvfJ/…`）判红——一个「十次里红一次」的假失败，
    // 每次红在不同机器/不同运行上，看起来像产品 bug。同理 `-f` 会被 `-force` 之类命中。
    const argv = JSON.parse(String(capture.body?.output)) as string[]
    expect(argv[0]).toBe('init')
    expect(argv.at(-1)).toBe(fresh)
    // `--` 是位置参数终止符，不是选项；要排除的是 `-y` / `-f` / `--force` 这类真选项
    expect(argv.filter((a) => a.startsWith('-') && a !== '--')).toEqual([])
    expect(argv).toEqual(['init', '--', fresh])
  })

  it('init：已初始化过的目录不重复 init（409），提示改用重建索引', async () => {
    // 同样自造：409 的判定读的是目标目录的索引态，用共享夹具会与上一条互相污染
    const already = mkdtempSync(join(sandbox, 'init-already-'))
    mkdirSync(join(already, '.codegraph'), { recursive: true })
    writeFileSync(join(already, '.codegraph', 'codegraph.db'), '')
    const routes = await mountRoutes(echoCli())
    const capture = await call(routes, '/api/dsh-codegraph/init', { method: 'POST', body: { path: already } })
    expect(capture.status).toBe(409)
    expect(String(capture.body?.error)).toContain('重建索引')
  })

  it('init：路径不存在/不是目录时 400，不把字符串直接丢给 CLI', async () => {
    // 这是本插件唯一往用户项目里写东西的入口，不能凭一个字符串就开工
    const routes = await mountRoutes(echoCli())
    const missing = await call(routes, '/api/dsh-codegraph/init', { method: 'POST', body: { path: join(sandbox, 'no-such-dir') } })
    expect(missing.status).toBe(400)
    expect(String(missing.body?.error)).toContain('路径不存在')

    const notDir = await call(routes, '/api/dsh-codegraph/init', { method: 'POST', body: { path: someFile } })
    expect(notDir.status).toBe(400)
    expect(String(notDir.body?.error)).toContain('路径不是目录')
  })

  it('init：只认 POST + 回环来源', async () => {
    const routes = await mountRoutes(echoCli())
    expect((await call(routes, '/api/dsh-codegraph/init')).status).toBe(405)
    expect((await call(routes, '/api/dsh-codegraph/init', { method: 'POST', remoteAddress: '10.0.0.9' })).status).toBe(403)
  })

  it('init 成功后重算 MCP 托管行：新项目从「未托管」变成「已托管」', async () => {
    // 这是最容易漏掉的那一半：托管行决策读的是 indexState，未索引的目录**不写行**。
    // 如果 init 路由不主动重算，用户初始化完仍然看不到 codegraph MCP 行，得再去动一次
    // 设置才生效——缺口只补了一半。这里用一个「真的会建 .codegraph/codegraph.db」的
    // stub 冒充 CLI，把这条链路整个跑一遍。
    const target = join(sandbox, 'fresh-project')
    mkdirSync(target, { recursive: true })
    const patchFile = join(dshHome, 'cordis.patch.yml')
    try {
      rmSync(patchFile, { force: true })
    } catch {
      /* 不存在就算了 */
    }

    const mount = mountFull(initCli(), { defaultPath: target })
    // 挂载时目录还没索引 → 托管行不该出现
    expect(existsSync(patchFile) ? readFileSync(patchFile, 'utf8') : '').not.toContain('serverName: codegraph')

    const capture = await call(mount.routes, '/api/dsh-codegraph/init', { method: 'POST', body: { path: target } })
    expect(capture.status).toBe(200)
    expect(capture.body?.indexed).toBe(true)

    // 重算之后托管行应当落盘（stub 已把 .codegraph/codegraph.db 建出来）
    const written = readFileSync(patchFile, 'utf8')
    expect(written).toContain('serverName: codegraph')
    expect(written).toContain('serve')
  })

  it('查询类超时：报错点名 cliTimeoutMs', async () => {
    const routes = await mountRoutes(sleepCli(), { cliTimeoutMs: 300 })
    const capture = await call(routes, '/api/dsh-codegraph/status', {
      url: `/api/dsh-codegraph/status?path=${encodeURIComponent(project)}`,
    })
    expect(capture.status).toBe(500)
    expect(String(capture.body?.error)).toContain('cliTimeoutMs')
  })

  it('索引类超时：报错点名 indexTimeoutMs（查询档不影响它）', async () => {
    const routes = await mountRoutes(sleepCli(), { cliTimeoutMs: 300, indexTimeoutMs: 300 })
    const capture = await call(routes, '/api/dsh-codegraph/index', { method: 'POST', body: { path: project } })
    expect(capture.status).toBe(500)
    expect(String(capture.body?.error)).toContain('indexTimeoutMs')
  })

  it('非回环来源 / 非本机 Host 一律 403', async () => {
    const routes = await mountRoutes(echoCli())
    const byAddress = await call(routes, '/api/dsh-codegraph/status', { remoteAddress: '10.0.0.7' })
    expect(byAddress.status).toBe(403)
    const byHost = await call(routes, '/api/dsh-codegraph/status', { host: 'evil.example.com' })
    expect(byHost.status).toBe(403)
  })

  it('方法不符 405', async () => {
    const routes = await mountRoutes(echoCli())
    const wrongMethod = await call(routes, '/api/dsh-codegraph/status', { method: 'POST', body: {} })
    expect(wrongMethod.status).toBe(405)
  })
})

/* ------------------------------------------------------------------ *
 * 提示词注入门禁的测试脚手架
 *
 * 假上下文照抄真实 cordis 的形状：`on` 挂在 ctx 自身。DSH ≥0.1.7 的 settings 是
 * `SettingsForms`（describe / update / configure），插件经 kit 的 settingsEntryScope
 * 订阅 `loader/volatile-update`（loader 检出 volatile-only 变更后发的事件）；这里把
 * 这个服务与事件一起假掉，`dispatch` 模拟「外部改了本 entry 的 profile 配置」。
 * ------------------------------------------------------------------ */

interface FakeSection {
  name: string
  order?: number
  text: string
}

interface FullMount {
  routes: Map<string, CapturedRoute>
  sections: Map<string, FakeSection>
  settingsStore: Record<string, unknown>
  updates: Record<string, unknown>[]
  /** 子 fiber 里被吞掉的异常（真实 cordis 也会吞，但要能断言「没有异常」）。 */
  errors: unknown[]
  /** 模拟「外部改了本 entry 的 profile 配置」：写进 store 再发 volatile 事件。 */
  dispatch: (ns: string, next: Record<string, unknown>) => void
}

function mountFull(command: string, extra: Record<string, unknown> = {}, tuning?: ProbeTuning): FullMount {
  const routes = new Map<string, CapturedRoute>()
  const sections = new Map<string, FakeSection>()
  const settingsStore: Record<string, unknown> = {}
  const updates: Record<string, unknown>[] = []
  const listeners: Array<() => void> = []
  const errors: unknown[] = []

  const on = (name: string, listener: (...args: unknown[]) => void): (() => void) => {
    if (name !== 'loader/volatile-update') return () => {}
    const entry = listener as () => void
    listeners.push(entry)
    return () => {
      const index = listeners.indexOf(entry)
      if (index !== -1) listeners.splice(index, 1)
    }
  }
  /** loader 检出 volatile-only 变更后发的事件；测试里同步发，省掉真实 loader 的异步。 */
  const emitVolatile = (): void => {
    for (const listener of [...listeners]) listener()
  }
  const settings = {
    describe: () => [{ ns: 'codegraph', value: { ...settingsStore } }],
    update: async (ns: string, patch: Record<string, unknown>) => {
      if (ns !== 'codegraph') throw new Error('未知的 entry: ' + ns)
      updates.push(patch)
      Object.assign(settingsStore, patch)
      emitVolatile()
    },
    configure: () => () => {},
  }
  const systemPrompt = {
    section(section: FakeSection) {
      sections.set(section.name, section)
      return () => sections.delete(section.name)
    },
  }

  const base = { events: { on }, on, effect: (fn: () => unknown) => fn() }
  const ctx = {
    ...base,
    inject(names: string[], callback: (sub: unknown) => void) {
      const sub: Record<string, unknown> = { ...base }
      if (names.includes('webServer')) {
        sub.webServer = {
          register(route: CapturedRoute) {
            routes.set(route.path, route)
            return () => {}
          },
        }
      }
      if (names.includes('settings')) sub.settings = settings
      if (names.includes('systemPrompt')) sub.systemPrompt = systemPrompt
      try {
        callback(sub)
      } catch (error) {
        // 真实 cordis：插件体抛错只让该子 fiber 失败（并写日志），父插件继续。
        errors.push(error)
      }
    },
  }

  type ApplyArgs = Parameters<typeof apply>
  // definePlugin 对外只声明两个参数；第三个是此夹具专用的探测调时入口。
  const applyWithTuning: (...args: [...ApplyArgs, ProbeTuning?]) => void = apply
  applyWithTuning(ctx as unknown as ApplyArgs[0], { command, defaultPath: project, ...extra } as ApplyArgs[1], tuning)
  return {
    routes,
    sections,
    settingsStore,
    updates,
    errors,
    dispatch: (_ns, next) => {
      Object.assign(settingsStore, next)
      emitVolatile()
    },
  }
}

/** 等异步 CLI 探测落地（探测是 execFile，几十毫秒量级）。 */
async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 8_000): Promise<void> {
  const start = Date.now()
  while (!(await predicate())) {
    if (Date.now() - start > timeoutMs) throw new Error('等待条件超时')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

const missingCli = () => join(sandbox, 'no-such-codegraph-cli')

describe('systemPrompt 注入门禁（CLI 探测 + settings 开关 + 索引门禁）', () => {
  /** 生效路径落在已索引项目上：两段都该注入。 */
  const indexedDefault = () => indexedProject('gate-indexed-')

  it('CLI 可用且生效路径已索引：注入公告与使用指引两段，且没有子 fiber 异常', async () => {
    const mount = mountFull(echoCli(), { defaultPath: indexedDefault() })
    await waitFor(() => mount.sections.size === 2)
    expect(mount.errors).toEqual([])
    expect([...mount.sections.keys()].sort()).toEqual(['plugin:dsh-codegraph', 'plugin:dsh-codegraph:usage'])
    expect(mount.sections.get('plugin:dsh-codegraph')?.order).toBe(150)
    expect(mount.sections.get('plugin:dsh-codegraph:usage')?.order).toBe(151)
  })

  it('使用指引的触发条件与宿主同口径，shell 兜底用配置里的命令名', async () => {
    const command = echoCli()
    const mount = mountFull(command, { defaultPath: indexedDefault() })
    await waitFor(() => mount.sections.size === 2)
    const usage = mount.sections.get('plugin:dsh-codegraph:usage')?.text ?? ''
    // 触发条件必须落下「有索引库」这层（上游原话只写 directory exists at the repo
    // root，与 indexState 的判定不一致，会把家目录里 CLI 自己的安装目录算成项目索引）。
    expect(usage).toContain('index database')
    expect(usage).not.toContain('directory exists at the repo root')
    // 家目录陷阱要在文案里点破：~/.codegraph 是 CLI 自己的安装目录
    expect(usage).toContain('install dir does not count')
    // 两个 surface 与两条路径的参数名都要在：MCP projectPath / CLI --path
    expect(usage).toContain(`${command} explore`)
    expect(usage).toContain('projectPath')
    expect(usage).toContain('--path')
    expect(usage).toContain('codegraph init')
    expect(usage).not.toContain('(always works)')
  })

  it('P1-a 索引门禁：未索引目录只注入公告段，usage 段不注入', async () => {
    // 判据是「生效路径真是有效索引」：project（harness 的 defaultPath）刻意没有
    // `.codegraph/`。以前只判 CLI 探测 + 开关，于是在没有索引的仓库里也照注入约
    // 300 token 的用法指引——而那段话讲的正是「这个仓库有索引时该怎么做」。
    const mount = mountFull(echoCli())
    await waitFor(() => mount.sections.size === 1)
    expect([...mount.sections.keys()]).toEqual(['plugin:dsh-codegraph'])
    // 公告段讲的是「有这张卡片」，与索引无关，不该跟着一起消失
    expect(mount.sections.get('plugin:dsh-codegraph')?.order).toBe(150)
  })

  it('P1-a 索引门禁：init 之后门禁立刻打开（同一实例，无需重启宿主）', async () => {
    const target = mkdtempSync(join(sandbox, 'gate-init-'))
    const mount = mountFull(initCli(), { defaultPath: target })
    await waitFor(() => mount.sections.size === 1)
    expect([...mount.sections.keys()]).toEqual(['plugin:dsh-codegraph'])

    const created = await call(mount.routes, '/api/dsh-codegraph/init', { method: 'POST', body: { path: target } })
    expect(created.status).toBe(200)

    // init 路由里那次 rt.sync() 会带上 refreshGuidance，门禁应当立刻打开
    await waitFor(() => mount.sections.size === 2)
    expect([...mount.sections.keys()].sort()).toEqual(['plugin:dsh-codegraph', 'plugin:dsh-codegraph:usage'])
  })

  it('P1-a 索引门禁：跟随会话切进/切出已索引项目时 usage 段跟着增删', async () => {
    // 判据是**生效路径**（effectiveProjectPath）：这里默认项目刻意未索引，
    // 于是「跟随到一个已索引的会话目录」= 生效路径变已索引 → usage 出现；
    // 会话切回未索引目录 → 生效路径回落 → usage 撤回。
    const plainDefault = mkdtempSync(join(sandbox, 'gate-follow-plain-'))
    const indexed = indexedProject('gate-follow-indexed-')
    const mount = mountFull(echoCli(), { defaultPath: plainDefault })
    await waitFor(() => mount.sections.size === 1)
    expect([...mount.sections.keys()]).toEqual(['plugin:dsh-codegraph'])

    const followed = await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: indexed } })
    expect(followed.body?.effectivePath).toBe(indexed)
    await waitFor(() => mount.sections.size === 2)
    expect([...mount.sections.keys()].sort()).toEqual(['plugin:dsh-codegraph', 'plugin:dsh-codegraph:usage'])

    // 切回未索引目录：生效路径回落到未索引的默认项目 → usage 段撤回
    const back = await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: plainDefault } })
    expect(back.body?.effectivePath).toBe(plainDefault)
    await waitFor(() => mount.sections.size === 1)
    expect([...mount.sections.keys()]).toEqual(['plugin:dsh-codegraph'])
  })

  it('CLI 不可用：公告段照常注入（它讲的是卡片），usage 段不注入', async () => {
    const mount = mountFull(missingCli())
    // 探测未落地时 JSON 里没有 cliAvailable（区分「还没探测完」与「确认不可用」）
    const first = await call(mount.routes, '/api/dsh-codegraph/default-path')
    expect(first.body?.cliAvailable).toBeUndefined()
    let cliAvailable: unknown
    await waitFor(async () => {
      cliAvailable = (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable
      return cliAvailable === false
    })
    expect(cliAvailable).toBe(false)
    // 探测失败时卡片要报出被探测的命令名，便于让用户把 command 改成绝对路径
    const withCommand = await call(mount.routes, '/api/dsh-codegraph/default-path')
    expect(withCommand.body?.command).toBe(missingCli())
    // T2：公告段**不跟** CLI 探测走——卡片路由是无条件注册的（插件装着、卡片就能用），
    // 模型必须知道它存在；usage 段才需要「CLI 跑得起来」这个前提。
    expect([...mount.sections.keys()]).toEqual(['plugin:dsh-codegraph'])
  })

  it('探测失败带出实测原因：命令不存在时是「找不到命令」的实测原文，不是泛泛一句「探测不到」', async () => {
    // 报告 #3（外部真机缺陷报告的序号，**不是本包台账的编号**）：probeCli 原先把 error 直接丢掉，于是卡片只能猜原因，
    // 用户与作者都分不清「没装 / 装错 / 超时」。
    //
    // 「命令不存在」的实测原文是**平台相关**的（真机实测，见脚本
    // scripts/windows/verify-windows-e2e.mjs 的 D3 段）：
    //   - POSIX：execFile 直接给 `spawn … ENOENT`；
    //   - Windows：命令经 cmd.exe（见 runViaWindowsShim），找不到命令是 **cmd.exe
    //     自己的报错**——中文区「不是内部或外部命令」，英文区「is not recognized as
    //     an internal or external command」，两者都不含 ENOENT。
    // 所以不能硬编码 ENOENT；两边共同的可断言点是「原因里带出了被探测的命令名」。
    const mount = mountFull(missingCli())
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === false)
    const capture = await call(mount.routes, '/api/dsh-codegraph/default-path')
    const detail = String(capture.body?.cliProbeError ?? '')
    expect(detail).not.toBe('')
    expect(detail).toContain('no-such-codegraph-cli')
    if (POSIX) expect(detail).toContain('ENOENT')
    else expect(detail).toMatch(/不是内部或外部命令|is not recognized as an internal or external command/)
    // 实测时刻要带出去：卡片据此显示「上次探测」，也让「重新探测」有可见反馈
    expect(typeof capture.body?.cliProbeAt).toBe('number')
  })

  it('非零退出的失败原因与 ENOENT 可区分（不是同一句文案）', async () => {
    const failing = stubCli('exit-cli', 'console.error("boom: not a codegraph CLI"); process.exit(3)')
    const mount = mountFull(failing)
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === false)
    const capture = await call(mount.routes, '/api/dsh-codegraph/default-path')
    const detail = String(capture.body?.cliProbeError ?? '')
    expect(detail).toContain('boom: not a codegraph CLI')
    expect(detail).not.toContain('ENOENT')
  })

  it('重新探测：CLI 在挂载之后才出现时，无需重启宿主即可恢复（报告 #1 的复现步骤）', async () => {
    // 报告 #1 的确定性复现：挂载时 command 指向一个还不存在的绝对路径，
    // 之后把 CLI 补上——原实现里 cliAvailable 是挂载时锁存的布尔，任何刷新都读同一个
    // 缓存，用户会陷在「按提示刷新 → 永远不恢复」里。POST /reprobe 是那个出口。
    const late = join(sandbox, POSIX ? 'late-cli.mjs' : 'late-cli.cmd')
    const indexed = indexedProject('gate-late-')
    const mount = mountFull(late, { defaultPath: indexed })
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === false)
    // T2：CLI 还没装好时公告段照样在（它讲卡片），usage 段才被 CLI 门禁挡住。
    expect([...mount.sections.keys()]).toEqual(['plugin:dsh-codegraph'])

    // 只把 CLI 文件补上：不动补丁、不重启宿主
    writeStubCliAt(late, 'console.log("9.9.9")')

    const reprobed = await call(mount.routes, '/api/dsh-codegraph/reprobe', { method: 'POST' })
    expect(reprobed.status).toBe(200)
    expect(reprobed.body?.cliAvailable).toBe(true)
    expect(reprobed.body?.cliProbeError).toBeUndefined()

    // 探测结果要真的推到 systemPrompt 门禁上，而不是只回给卡片。
    // 生效路径是已索引目录，所以两段都该出现。
    const after = await call(mount.routes, '/api/dsh-codegraph/default-path')
    expect(after.body?.cliAvailable).toBe(true)
    await waitFor(() => mount.sections.size === 2)
    expect([...mount.sections.keys()].sort()).toEqual(['plugin:dsh-codegraph', 'plugin:dsh-codegraph:usage'])
  })

  it('重新探测：仍然不可用时如实回报，且 GET 不允许触发（有副作用）', async () => {
    const mount = mountFull(missingCli())
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === false)
    const again = await call(mount.routes, '/api/dsh-codegraph/reprobe', { method: 'POST' })
    expect(again.body?.cliAvailable).toBe(false)
    // 同样不能硬编码 ENOENT：Windows 上走 cmd.exe，「找不到命令」是 cmd 自己的原文
    expect(String(again.body?.cliProbeError ?? '')).toContain('no-such-codegraph-cli')
    // 重探会真的起一个子进程，所以只认 POST
    const viaGet = await call(mount.routes, '/api/dsh-codegraph/reprobe')
    expect(viaGet.status).toBe(405)
    // 非回环来源一律拒绝
    const remote = await call(mount.routes, '/api/dsh-codegraph/reprobe', { method: 'POST', remoteAddress: '10.0.0.9' })
    expect(remote.status).toBe(403)
  })

  it('CG65：探测超时不再判死——按重试梯子自动补探，成功后公告照常注入（外部 issue 的启动争抢场景）', async () => {
    // 外部 issue：空闲 ~200ms 的命令在宿主启动争抢（60–80 个并发 spawn）下打穿 5s，
    // 原实现把超时当「不可用」判死 → 公告与使用指引整个会话不注入、只能手动重探。
    // stub 复刻该场景：前两次挂住（探到超时）、第三次立刻成功——梯子 [80,80]ms 应在
    // 无人工干预的情况下把公告救回来。
    //
    // ## `probeTimeoutMs` 为什么从 600 提到 3000（2026-10-03 修间歇红）
    //
    // 600ms 是在赌一条**墙钟**性质：「第 3 次那个『立刻成功』的子进程能在 600ms 内起来」。
    // 实测（本机，6 份全量套件并发 + 2 个忙循环）第 3 次尝试的耗时 **54ms（空载）→ 559ms
    // （重负载）**，已经贴到 600ms 的判定线上：一旦它超时，梯子就按「连续 3 次超时」收敛成
    // `available = false`，公告**永远不注入**，下面那条 `waitFor(… true, 15_000)` 便必然耗尽
    // 预算（实测 6 份里 3 份红、每次 15s 超时，栈指向本用例）。
    //
    // 提到 3000ms 之后，「成功那一次」有 5 倍余量，而**被验的语义一字未变**：
    // 前两次仍会挂满 9s 必然超时（`flakyCli` 里 `setTimeout(()=>{}, 9000)`），梯子照样要补探两次；
    // 3000 只放宽「单次探测允许多慢」，不放宽「超时了该怎么走」。
    // 另一条同族用例（梯子穷尽 → 收敛成 false，第 736 行断言 `timeout after 600ms` 文案）
    // **保持 600 不动**——它刻意要三次都超时，正是要验那个数字进文案。
    const cli = flakyCli('flaky-recover-cli', 3)
    const mount = mountFull(cli, {}, { probeTimeoutMs: 3000, probeRetryDelaysMs: [80, 80] })
    // 首次探测必然还在路上（单次超时 3000ms）：JSON 里不得出现 cliAvailable=false——
    // 超时只是「还没探明白」，不是「确认不可用」（复用 undefined=未落地的既有契约）
    const pending = await call(mount.routes, '/api/dsh-codegraph/default-path')
    expect(pending.body?.cliAvailable).toBeUndefined()
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === true, 15_000)
    // 计数 = 3：证明前两次真的超时了、是梯子补探成功的，而不是首探就过
    expect(readFileSync(join(sandbox, 'flaky-recover-cli.attempts'), 'utf8')).toBe('3')
    // 成功后 error 清空、公告段注入（默认路径未索引 → 只有公告段，usage 被索引门禁挡住）
    const done = await call(mount.routes, '/api/dsh-codegraph/default-path')
    expect(done.body?.cliProbeError).toBeUndefined()
    await waitFor(() => mount.sections.size === 1)
    expect([...mount.sections.keys()]).toEqual(['plugin:dsh-codegraph'])
  })

  it('CG65：确定性失败（命令不存在）不进梯子——判死后不再起子进程', async () => {
    // 梯子只救「没探明白」的超时；ENOENT 是确定的答案，重试只会空转、徒增 spawn。
    const mount = mountFull(missingCli(), {}, { probeRetryDelaysMs: [80, 80] })
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === false)
    const first = await call(mount.routes, '/api/dsh-codegraph/default-path')
    // 等过整个梯子窗口（2 次 × 80ms 加裕量）：at 不变 = 没有任何重试跑过
    await new Promise((resolve) => setTimeout(resolve, 400))
    const second = await call(mount.routes, '/api/dsh-codegraph/default-path')
    expect(second.body?.cliAvailable).toBe(false)
    expect(second.body?.cliProbeAt).toBe(first.body?.cliProbeAt)
  })

  it('CG65：梯子穷尽仍超时 → 按不可用收敛，原因点明 timeout 而不是含糊的「不可用」', async () => {
    // 三次（首探 + 2 次补探）全是超时死：收敛成 false 是必须的——卡片不能永远
    // 停在「探测中」；但原因要能和「命令不存在」区分开，排障方向才不会带偏。
    const mount = mountFull(sleepCli(), {}, { probeTimeoutMs: 600, probeRetryDelaysMs: [80, 80] })
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === false, 15_000)
    const done = await call(mount.routes, '/api/dsh-codegraph/default-path')
    expect(String(done.body?.cliProbeError ?? '')).toContain('timeout after 600ms')
    // T2：探测判死只撤 usage 段；公告段与 CLI 无关，仍然注入。
    expect([...mount.sections.keys()]).toEqual(['plugin:dsh-codegraph'])
  })

  it('安装级开关关闭：对应段落不注入', async () => {
    const indexed = indexedDefault()
    const onlyUsage = mountFull(echoCli(), { defaultPath: indexed, announceToAgent: false })
    await waitFor(() => onlyUsage.sections.size === 1)
    expect([...onlyUsage.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])

    const onlyAnnounce = mountFull(echoCli(), { defaultPath: indexed, usageGuidance: false })
    await waitFor(() => onlyAnnounce.sections.size === 1)
    expect([...onlyAnnounce.sections.keys()]).toEqual(['plugin:dsh-codegraph'])

    const none = mountFull(echoCli(), { defaultPath: indexed, announceToAgent: false, usageGuidance: false })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(none.sections.size).toBe(0)
  })

  it('settings/updated 订阅真的生效：外部写入收紧开关即撤销段落', async () => {
    const mount = mountFull(echoCli(), { defaultPath: indexedDefault() })
    await waitFor(() => mount.sections.size === 2)
    mount.dispatch('codegraph', { usageGuidance: false })
    await waitFor(() => mount.sections.size === 1)
    expect([...mount.sections.keys()]).toEqual(['plugin:dsh-codegraph'])
  })

  it('卡片改开关：POST /settings 持久化并即时生效', async () => {
    const mount = mountFull(echoCli(), { defaultPath: indexedDefault() })
    await waitFor(() => mount.sections.size === 2)
    const capture = await call(mount.routes, '/api/dsh-codegraph/settings', {
      method: 'POST',
      body: { announceToAgent: false, usageGuidance: true },
    })
    expect(capture.status).toBe(200)
    expect(capture.body?.announceToAgent).toBe(false)
    expect(mount.updates).toEqual([{ announceToAgent: false, usageGuidance: true }])
    await waitFor(() => mount.sections.size === 1)
    expect([...mount.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])
  })

  it('POST /settings 只收布尔字段', async () => {
    const mount = mountFull(echoCli())
    const bad = await call(mount.routes, '/api/dsh-codegraph/settings', { method: 'POST', body: { announceToAgent: 'yes' } })
    expect(bad.status).toBe(400)
    const empty = await call(mount.routes, '/api/dsh-codegraph/settings', { method: 'POST', body: { defaultPath: '/tmp' } })
    expect(empty.status).toBe(400)
    expect(empty.body?.error).toContain('缺少可写字段')
  })
})

/**
 * 披露面收口（T3 / T4）的长度与内容守卫。
 *
 * 为什么要有守卫：这两段是**每一步请求都带**的上下文，长了就是长期摊在 token 账上的
 * 成本，短了又不能丢掉模型真要执行的信息。没有守卫的话下一次「顺手补一句」就会漂回去
 * ——上一版公告段就是这么从 327 字涨到 157 字还留着一串按钮名的。
 *
 * 数字口径：`text.length` 是**组装后**的真实字符数（含 HTML 注释标记与换行，中文按 1
 * 个字符算），与任务里「874 → ≤600」的测量口径一致。
 */
describe('披露面守卫：公告段 ≤70 / 使用指引段 ≤600，且不背卡片按钮名', () => {
  const indexed = () => indexedProject('guard-disclosure-')

  it('公告段 ≤70 字符，且不含「sync / 重建索引 / 设为默认项目」这类按钮名', async () => {
    const mount = mountFull(echoCli(), { defaultPath: indexed() })
    await waitFor(() => mount.sections.size === 2)
    const announce = mount.sections.get('plugin:dsh-codegraph')?.text ?? ''
    expect(announce.length, `公告段 ${announce.length} 字符（上限 70）`).toBeLessThanOrEqual(70)
    // 可执行信息只剩「引导用户打开卡片」，其余都是 UI 细节
    expect(announce).toContain('dsh-codegraph')
    expect(announce).toContain('Codegraph')
    for (const button of ['sync', '重建索引', '设为默认项目', '搜索符号', '索引状态']) {
      expect(announce, `公告段不该背卡片按钮名：${button}`).not.toContain(button)
    }
  })

  it('使用指引段 ≤600 字符，三条独有信息都在（索引判据 / --path / 别 init）', async () => {
    const mount = mountFull(echoCli(), { defaultPath: indexed() })
    await waitFor(() => mount.sections.size === 2)
    const usage = mount.sections.get('plugin:dsh-codegraph:usage')?.text ?? ''
    expect(usage.length, `使用指引段 ${usage.length} 字符（上限 600）`).toBeLessThanOrEqual(600)
    // ① 何时用它：`.codegraph/` 里要有索引库（CLI 自己的安装目录不算）
    expect(usage).toContain('.codegraph/')
    // ② 两个入口：MCP 工具（含 run_code 精确绑定名）+ shell 兜底，`--path` 换项目
    expect(usage).toContain('mcp__codegraph__codegraph_explore')
    expect(usage).toContain('tools.mcp__codegraph__codegraph_explore')
    expect(usage).not.toContain('tools.codegraph_explore')
    expect(usage).toContain('--path')
    // ③ 失败怎么办：没有索引就用常规搜索，且**别**替用户跑 init
    expect(usage).toContain("don't run")
  })

  it('常驻 MCP 档与按需档（maxMcpProcesses=0）文案各对齐真实工具名且均守住长度预算', async () => {
    const cmd82 = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\codegraph\\versions\\v1.6.0\\cg.cmd'.padEnd(82, 'x')
    const residentDefault = codegraphUsageGuidance('codegraph', false)
    const onDemandDefault = codegraphUsageGuidance('codegraph', true)
    expect(residentDefault.length).toBeLessThanOrEqual(520)
    expect(onDemandDefault.length).toBeLessThanOrEqual(520)
    expect(codegraphUsageGuidance(cmd82, false).length).toBeLessThanOrEqual(600)
    expect(codegraphUsageGuidance(cmd82, true).length).toBeLessThanOrEqual(600)

    expect(residentDefault).toContain('mcp__codegraph__codegraph_explore')
    expect(residentDefault).toContain('tools.mcp__codegraph__codegraph_explore')
    expect(residentDefault).toContain('projectPath')
    expect(residentDefault).not.toContain('tools.codegraph_explore')

    expect(onDemandDefault).toContain('codegraph_explore')
    expect(onDemandDefault).toContain('tools.codegraph_explore')
    expect(onDemandDefault).not.toContain('mcp__codegraph__codegraph_explore')

    // 最小宿主根兜底上实时切换 maxMcpProcesses：0 <-> -1 时段落文本随之更新
    const mount = mountFull(echoCli(), { defaultPath: indexed() })
    await waitFor(() => mount.sections.size === 2)
    expect(mount.sections.get('plugin:dsh-codegraph:usage')?.text).toContain('tools.mcp__codegraph__codegraph_explore')

    const toOnDemand = await call(mount.routes, '/api/dsh-codegraph/settings', { method: 'POST', body: { maxMcpProcesses: 0 } })
    expect(toOnDemand.status).toBe(200)
    expect(mount.sections.get('plugin:dsh-codegraph:usage')?.text).toContain('tools.codegraph_explore')
    expect(mount.sections.get('plugin:dsh-codegraph:usage')?.text).not.toContain('mcp__codegraph__codegraph_explore')

    const backResident = await call(mount.routes, '/api/dsh-codegraph/settings', { method: 'POST', body: { maxMcpProcesses: -1 } })
    expect(backResident.status).toBe(200)
    expect(mount.sections.get('plugin:dsh-codegraph:usage')?.text).toContain('tools.mcp__codegraph__codegraph_explore')
  })
})

describe('T6：状态接口如实回答「有没有工具」（托管行在 ≠ 工具在）', () => {
  const rowStatus = (over: Partial<McpSyncStatus> = {}): McpSyncStatus => ({
    mode: 'own',
    cwd: '/tmp/some-project',
    indexed: true,
    indexState: 'indexed',
    ...over,
  })

  it('空占位 `- insert: []` + 未索引默认项目：mcp.mode=none 且 mcpTools 给出原因与下一步', async () => {
    // CG69 现场的形状：文件里有本插件的区块，但区块体是空占位 → 一个 codegraph MCP
    // 行都没有 → `mcp__codegraph__*` 一个都不注册。字段各自正确、合起来读成「已托管」
    // 正是这条缺陷的要害，所以状态接口必须自己给结论。
    writeFileSync(join(dshHome, 'cordis.patch.yml'), [
      '# --- dsh-codegraph mcp managed (auto-generated; do not edit) ---',
      '- insert: []',
      '# --- end dsh-codegraph mcp managed ---',
      '',
    ].join('\n'))
    const mount = mountFull(echoCli()) // 默认项目刻意未索引
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === true)
    const capture = await call(mount.routes, '/api/dsh-codegraph/default-path')
    expect((capture.body?.mcp as { mode?: string })?.mode).toBe('none')
    const tools = capture.body?.mcpTools as { tools?: number; reason?: string; nextStep?: string } | undefined
    expect(tools?.tools).toBe(0)
    // 原因与下一步都要能独立读懂（卡片直接渲染这两句，不再自己拼）
    expect(String(tools?.reason)).toContain('托管行')
    expect(String(tools?.nextStep)).toContain('默认项目')
  })

  it('空占位 + 未索引默认项目：`mcp.note` 自证「设为默认项目」（空态自证走真出口）', async () => {
    // 与上一条同一个现场，但断言的是**卡片直接渲染的那句 note**：`snapshotMcpStatus`
    // 必须把空态自证接上（判据在 `withEmptyStateNote`，这条钉的是「真出口有没有接线」）。
    writeFileSync(join(dshHome, 'cordis.patch.yml'), [
      '# --- dsh-codegraph mcp managed (auto-generated; do not edit) ---',
      '- insert: []',
      '# --- end dsh-codegraph mcp managed ---',
      '',
    ].join('\n'))
    const mount = mountFull(echoCli()) // 默认项目刻意未索引
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === true)
    const capture = await call(mount.routes, '/api/dsh-codegraph/default-path')
    const mcp = capture.body?.mcp as { mode?: string; note?: string } | undefined
    expect(mcp?.mode).toBe('none')
    expect(String(mcp?.note)).toContain('设为默认项目')
  })

  it('已索引默认项目 + 已托管：tools=1，不给多余的 nextStep', async () => {
    writeFileSync(join(dshHome, 'cordis.patch.yml'), '\n')
    const mount = mountFull(echoCli(), { defaultPath: indexedProject('t6-indexed-') })
    await waitFor(() => mount.sections.size === 2)
    const capture = await call(mount.routes, '/api/dsh-codegraph/default-path')
    const tools = capture.body?.mcpTools as { tools?: number; reason?: string; nextStep?: string } | undefined
    expect(tools?.tools).toBe(1)
    expect(tools?.nextStep).toBeUndefined()
    expect(String(tools?.reason)).toContain('codegraph_explore')
  })

  it('行被停用（disabled: true）：tools=0，下一步点明「切回 managed / 重新启用」', () => {
    const state = describeMcpToolState({ status: rowStatus({ mode: 'dsh-mcp', disabled: true, cwd: '/tmp/p' }), mode: 'managed', mounts: 0 })
    expect(state.tools).toBe(0)
    expect(state.reason).toContain('disabled')
    expect(String(state.nextStep)).toContain('managed')
  })

  it('per-agent：已挂载数进原因；0 个挂载时给下一步而不是说「已托管」', () => {
    const mounted = describeMcpToolState({ status: rowStatus({ mode: 'none' }), mode: 'per-agent', mounts: 2 })
    expect(mounted.tools).toBe(1)
    expect(mounted.reason).toContain('2 个会话')
    const idle = describeMcpToolState({ status: rowStatus({ mode: 'none' }), mode: 'per-agent', mounts: 0 })
    expect(idle.tools).toBe(0)
    expect(String(idle.nextStep)).toContain('已索引')
  })
})

describe('跟随活动会话（POST /follow）', () => {
  /** harness 里的默认项目路径（插件配置 defaultPath）。 */
  const project_original = project

  it('会话切到已索引项目：托管行 cwd 对齐它，默认项目保持不变', async () => {
    const project = indexedProject('follow-a')
    const mount = mountFull(echoCli())
    const capture = await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: project } })
    expect(capture.status).toBe(200)
    expect(capture.body?.sessionPath).toBe(project)
    expect(capture.body?.effectivePath).toBe(project)
    expect(capture.body?.followSession).toBe(true)
    expect(capture.body?.indexed).toBe(true)
    // defaultPath 仍是插件配置里那个（未被跟随改写）
    expect(capture.body?.defaultPath).toBe(project_original)
  })

  it('会话目录没有索引：回落到默认项目并给出 note', async () => {
    const plain = mkdtempSync(join(sandbox, 'follow-plain-'))
    const mount = mountFull(echoCli())
    const capture = await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: plain } })
    expect(capture.status).toBe(200)
    expect(capture.body?.effectivePath).toBe(project_original)
    expect(capture.body?.sessionPath).toBe(plain)
    expect(capture.body?.sessionPathState).toBe('missing')
    expect(String(capture.body?.note)).toContain('回落到默认项目')
  })

  it('默认路径已索引、会话目录未索引：仍然要给回落提示（判定看上报路径，不是生效路径）', async () => {
    const indexed = indexedProject('follow-default-indexed')
    const plain = mkdtempSync(join(sandbox, 'follow-session-plain-'))
    const mount = mountFull(echoCli(), { defaultPath: indexed })
    const capture = await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: plain } })
    // 生效路径回落到已索引的默认项目 → indexed=true，但这次上报确实被回落了，必须说清楚
    expect(capture.body?.effectivePath).toBe(indexed)
    expect(capture.body?.indexed).toBe(true)
    expect(capture.body?.sessionPathState).toBe('missing')
    expect(String(capture.body?.note)).toContain('回落到默认项目')
  })

  it('跟随关闭时：/follow 只记录，不改生效路径', async () => {
    const project = indexedProject('follow-off')
    const mount = mountFull(echoCli(), { followSession: false })
    const capture = await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: project } })
    expect(capture.body?.followSession).toBe(false)
    expect(capture.body?.effectivePath).toBe(project_original)
    expect(String(capture.body?.note)).toContain('跟随已关闭')
  })

  it('空 path（无活动会话）：清掉上报值并回落', async () => {
    const project = indexedProject('follow-clear')
    const mount = mountFull(echoCli())
    await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: project } })
    const cleared = await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: '' } })
    expect(cleared.body?.sessionPath).toBeNull()
    expect(cleared.body?.effectivePath).toBe(project_original)
  })

  it('「设为默认项目」会关掉跟随（显式指定不被会话顶掉）', async () => {
    const project = indexedProject('follow-pin')
    const mount = mountFull(echoCli())
    await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: project } })
    const pinned = await call(mount.routes, '/api/dsh-codegraph/default-path', { method: 'POST', body: { path: project } })
    expect(pinned.status).toBe(200)
    expect(pinned.body?.followSession).toBe(false)
    expect(mount.updates.at(-1)).toMatchObject({ defaultPath: project, followSession: false })
  })

  it('settings 里可以开关 followSession', async () => {
    const mount = mountFull(echoCli())
    const capture = await call(mount.routes, '/api/dsh-codegraph/settings', { method: 'POST', body: { followSession: false } })
    expect(capture.status).toBe(200)
    expect(capture.body?.followSession).toBe(false)
    expect(mount.settingsStore).toMatchObject({ followSession: false })
  })

  it('CG62：/default-path 只改 defaultPath 与跟随，不重置其它 settings 键', async () => {
    // 旧实现把 `{ defaultPath, followSession:false }` 这个**部分对象**喂给 sync()，
    // 而 resolveStored 的语义是「传进来的对象里没有的键 → 回落插件配置默认值」——
    // 于是 mcpScope / mcpIntegration / announceToAgent / usageGuidance 四个键会在内存里
    // 被静默重置（文件没丢 → 重启又「好了」，表现为时好时坏）。
    // 实测复现：勾上 per-agent 后点一次项目胶囊，mcpScope 当场退回 managed 并把全局托管行写回。
    const indexed = indexedProject('cg62-')
    const mount = mountFull(echoCli())
    const set = await call(mount.routes, '/api/dsh-codegraph/settings', {
      method: 'POST',
      body: { mcpScope: 'per-agent', mcpIntegration: false, announceToAgent: false, usageGuidance: false },
    })
    expect(set.status).toBe(200)
    expect(set.body?.mcpScope).toBe('per-agent')

    // 点一次「设为默认项目」/ 项目胶囊
    const pinned = await call(mount.routes, '/api/dsh-codegraph/default-path', { method: 'POST', body: { path: indexed } })
    expect(pinned.status).toBe(200)
    expect(pinned.body?.defaultPath).toBe(indexed)
    expect(pinned.body?.followSession).toBe(false)

    // 四个键都必须还在（旧实现全被打回插件配置默认值：managed / true / true / true）
    const after = await call(mount.routes, '/api/dsh-codegraph/default-path', { method: 'GET' })
    expect(after.body?.mcpScope, 'mcpScope 不该被 /default-path 重置').toBe('per-agent')
    expect(after.body?.manageEnabled, 'mcpIntegration 不该被重置').toBe(false)
    expect(after.body?.announceToAgent, 'announceToAgent 不该被重置').toBe(false)
    expect(after.body?.usageGuidance, 'usageGuidance 不该被重置').toBe(false)
    // 生效路径仍然按本次绑定走
    expect(after.body?.defaultPath).toBe(indexed)
  })
})

/* ------------------------------------------------------------------ *
 * 0.4.2 修复回归（CG01 / CG02 / CG05 / CG07 / CG09 / CG10 / CG25 / CG27）
 * ------------------------------------------------------------------ */

describe('CG01：POST body 畸形/非对象一律 400，不再静默改用默认项目', () => {
  it('sync / index / init / follow / default-path / settings 都拒收', async () => {
    const routes = await mountRoutes(echoCli())
    for (const route of ['sync', 'index', 'init', 'follow', 'default-path', 'settings']) {
      const malformed = await call(routes, `/api/dsh-codegraph/${route}`, { method: 'POST', rawBody: '{oops' })
      expect(malformed.status, route).toBe(400)
      expect(String(malformed.body?.error)).toContain('invalid JSON body')
      const array = await call(routes, `/api/dsh-codegraph/${route}`, { method: 'POST', rawBody: '[1,2]' })
      expect(array.status, route).toBe(400)
    }
  })

  it('空对象仍是合法的「用户没指定路径」——走默认项目', async () => {
    const routes = await mountRoutes(echoCli())
    const capture = await call(routes, '/api/dsh-codegraph/sync', { method: 'POST', body: {} })
    expect(capture.status).toBe(200)
    expect(String(capture.body?.output)).toContain(JSON.stringify(['sync', '--', project]))
  })
})

describe('CG02：路由层的祖先口径', () => {
  /** 造一个已索引的「仓库」与其子目录。 */
  function repoWithSub(): { root: string; sub: string } {
    const root = mkdtempSync(join(sandbox, 'cg02-root-'))
    mkdirSync(join(root, '.codegraph'), { recursive: true })
    writeFileSync(join(root, '.codegraph', 'codegraph.db'), '')
    const sub = join(root, 'packages', 'app')
    mkdirSync(sub, { recursive: true })
    return { root, sub }
  }

  it('「设为默认项目」绑定的是索引所在的仓库根', async () => {
    const { root, sub } = repoWithSub()
    const mount = mountFull(echoCli(), { defaultPath: project })
    const capture = await call(mount.routes, '/api/dsh-codegraph/default-path', { method: 'POST', body: { path: sub } })
    expect(capture.status).toBe(200)
    expect(capture.body?.defaultPath).toBe(root)
    expect(mount.updates.at(-1)).toMatchObject({ defaultPath: root, followSession: false })
  })

  it('跟随命中子目录时托管行 cwd 对齐仓库根，且不再误报回落', async () => {
    const { root, sub } = repoWithSub()
    const mount = mountFull(echoCli())
    const capture = await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: sub } })
    expect(capture.status).toBe(200)
    expect(capture.body?.effectivePath).toBe(root)
    expect(capture.body?.sessionPathState).toBe('indexed')
    expect(capture.body?.note).toBeUndefined()
  })

  it('子目录里点「初始化索引」→ 409（祖先已有索引，不再诱导嵌套 init）', async () => {
    const { sub } = repoWithSub()
    const routes = await mountRoutes(echoCli())
    const capture = await call(routes, '/api/dsh-codegraph/init', { method: 'POST', body: { path: sub } })
    expect(capture.status).toBe(409)
    expect(String(capture.body?.error)).toContain('祖先')
  })
})

describe('CG05：超时/取消的兜底', () => {
  it('请求断连（res close 且未写完）会中止正在跑的索引命令（CG30）', async () => {
    const routes = await mountRoutes(sleepCli(), { indexTimeoutMs: 10_000 })
    let fireClose: (() => void) | undefined
    const capture = fakeRes((event, listener) => {
      if (event === 'close') fireClose = listener
    })
    const pending = routes.get('/api/dsh-codegraph/index')!.handler(
      fakeReq({ method: 'POST', body: { path: project } }),
      capture.res,
    )
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(fireClose, '路由应在 res 上注册 close 监听').toBeTypeOf('function')
    fireClose?.()
    await pending
    expect(capture.status).toBe(500)
    expect(String(capture.body?.error)).toContain('已取消')
  })

  it('POST /cancel 能取消登记中的索引命令；空表时 cancelled=0', async () => {
    const routes = await mountRoutes(sleepCli(), { indexTimeoutMs: 10_000 })
    const capture = fakeRes()
    const pending = routes.get('/api/dsh-codegraph/index')!.handler(fakeReq({ method: 'POST', body: { path: project } }), capture.res)
    await new Promise((resolve) => setTimeout(resolve, 80))
    const cancel = await call(routes, '/api/dsh-codegraph/cancel', { method: 'POST', body: { path: project } })
    expect(cancel.status).toBe(200)
    expect(cancel.body?.cancelled).toBe(1)
    await pending
    expect(capture.status).toBe(500)
    expect(String(capture.body?.error)).toContain('已取消')
    const again = await call(routes, '/api/dsh-codegraph/cancel', { method: 'POST', body: { path: project } })
    expect(again.body?.cancelled).toBe(0)
  })

  it('CG52：uninit 在子目录发起时，按「卡片发的那个路径」也能取消（且只算一次）', async () => {
    // uninit 的 CLI cwd 用**索引根**（CG02），但卡片「取消」发的是它输入框里的路径——
    // 只登记根的话，用户在 monorepo 子目录上点取消会拿到 cancelled=0，界面却照样说
    // 「已发送取消请求」。所以两个键都登记；`cancelled` 再按 controller 去重。
    const root = indexedProject('cg52-root-')
    const sub = join(root, 'packages', 'sub')
    mkdirSync(sub, { recursive: true })
    const routes = await mountRoutes(sleepCli(), { indexTimeoutMs: 10_000 })

    const capture = fakeRes()
    const pending = routes.get('/api/dsh-codegraph/uninit')!.handler(fakeReq({ method: 'POST', body: { path: sub } }), capture.res)
    await new Promise((resolve) => setTimeout(resolve, 80))
    const bySubdir = await call(routes, '/api/dsh-codegraph/cancel', { method: 'POST', body: { path: sub } })
    expect(bySubdir.status).toBe(200)
    expect(bySubdir.body?.cancelled).toBe(1)
    await pending
    expect(String(capture.body?.error)).toContain('已取消')

    // 不带 path（= 全部）：同一次运行登记在两个键下，只能算 1 次
    const capture2 = fakeRes()
    const pending2 = routes.get('/api/dsh-codegraph/uninit')!.handler(fakeReq({ method: 'POST', body: { path: sub } }), capture2.res)
    await new Promise((resolve) => setTimeout(resolve, 80))
    const all = await call(routes, '/api/dsh-codegraph/cancel', { method: 'POST', body: {} })
    expect(all.body?.cancelled).toBe(1)
    await pending2
  })

  it('CG53：/cancel 的畸形 body 回 400，且**没有**顺手取消任何运行', async () => {
    // 以前 /cancel 用裸 readBody，把「body 没读出来」当成「没指定 path」→ 一个被截断的
    // `{path:"x"}` 会**升级**成「取消全部」，把别的项目正在跑的索引一起杀掉。
    const routes = await mountRoutes(sleepCli(), { indexTimeoutMs: 10_000 })
    const capture = fakeRes()
    const pending = routes.get('/api/dsh-codegraph/index')!.handler(fakeReq({ method: 'POST', body: { path: project } }), capture.res)
    await new Promise((resolve) => setTimeout(resolve, 80))
    const bad = await call(routes, '/api/dsh-codegraph/cancel', { method: 'POST', rawBody: '{"path":' })
    expect(bad.status).toBe(400)
    expect(String(bad.body?.error)).toContain('invalid JSON body')
    // 运行还在（证明 400 那一步没有把全部杀掉）：合法 body 才取消
    const ok = await call(routes, '/api/dsh-codegraph/cancel', { method: 'POST', body: { path: project } })
    expect(ok.body?.cancelled).toBe(1)
    await pending
    expect(String(capture.body?.error)).toContain('已取消')
  })

  it('CG53：`{}`（合法 JSON、未指定 path）仍然 = 取消全部', async () => {
    const routes = await mountRoutes(sleepCli(), { indexTimeoutMs: 10_000 })
    const capture = fakeRes()
    const pending = routes.get('/api/dsh-codegraph/index')!.handler(fakeReq({ method: 'POST', body: { path: project } }), capture.res)
    await new Promise((resolve) => setTimeout(resolve, 80))
    const all = await call(routes, '/api/dsh-codegraph/cancel', { method: 'POST', body: {} })
    expect(all.status).toBe(200)
    expect(all.body?.cancelled).toBe(1)
    await pending
  })

  it('CG54：探测尚未落地时 /diagnose 会补一次探测，报告给出确定结论', async () => {
    // `--version` 故意慢：让「挂载期探测仍在途」这个窗口稳定可复现。
    // 补探测之前，报告里会是 `CLI 探测：尚未探测`——正是注释说「给一个空字段等于让
    // 提问者再猜一轮」要避免的那种状态（README 也一直写着「它可能补跑一次探测」）。
    const slowProbe = stubCli('cg54-slow-cli', 'setTimeout(() => { console.log("1.6.0") }, 700)')
    const routes = await mountRoutes(slowProbe, { announceToAgent: false, usageGuidance: false })
    const capture = await call(routes, '/api/dsh-codegraph/diagnose', {
      method: 'GET',
      url: '/api/dsh-codegraph/diagnose?path=' + encodeURIComponent(project),
    })
    expect(capture.status).toBe(200)
    const report = String(capture.body?.report)
    expect(report, '补探测之后不该再是「尚未探测」').not.toContain('尚未探测')
    expect(report).toContain('CLI 探测：可用')
  })
})

describe('CG07：/follow 不再零校验落盘', () => {
  it('路径不存在 → 400，sessionPath 不被污染', async () => {
    const mount = mountFull(echoCli())
    const missing = await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: join(sandbox, 'no-such-dir-cg07') } })
    expect(missing.status).toBe(400)
    expect(String(missing.body?.error)).toContain('路径不存在')
    // 合法但未索引的目录仍然接受（回落语义在 effectiveProjectPath 里）
    const plain = mkdtempSync(join(sandbox, 'cg07-plain-'))
    const ok = await call(mount.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: plain } })
    expect(ok.status).toBe(200)
  })
})

describe('CG09/CG10：查询族路由的 argv 与参数校验', () => {
  it('位置参数前带 -- 终止符；node 刻意不带 --json（CG27 钉住）', async () => {
    const routes = await mountRoutes(echoCli())
    const pathParam = `path=${encodeURIComponent(project)}`
    const query = await call(routes, '/api/dsh-codegraph/query', { url: `/api/dsh-codegraph/query?q=-abc&${pathParam}` })
    expect(query.status).toBe(200)
    expect(String(query.body?.raw)).toContain(JSON.stringify(['query', '--json', '--path', project, '--limit', '10', '--', '-abc']))
    const callers = await call(routes, '/api/dsh-codegraph/callers', { url: `/api/dsh-codegraph/callers?symbol=-h&${pathParam}` })
    expect(String(callers.body?.raw)).toContain(JSON.stringify(['callers', '--json', '--path', project, '--', '-h']))
    const callees = await call(routes, '/api/dsh-codegraph/callees', { url: `/api/dsh-codegraph/callees?symbol=-h&${pathParam}` })
    expect(String(callees.body?.raw)).toContain(JSON.stringify(['callees', '--json', '--path', project, '--', '-h']))
    const impact = await call(routes, '/api/dsh-codegraph/impact', { url: `/api/dsh-codegraph/impact?symbol=x&depth=3&${pathParam}` })
    expect(String(impact.body?.raw)).toContain(JSON.stringify(['impact', '--json', '--path', project, '--depth', '3', '--', 'x']))
    const node = await call(routes, '/api/dsh-codegraph/node', { url: `/api/dsh-codegraph/node?name=y&${pathParam}` })
    expect(String(node.body?.raw)).toContain(JSON.stringify(['node', '--path', project, '--', 'y']))
    expect(String(node.body?.raw)).not.toContain('--json')
  })

  it('limit/depth 非法值 400；limit 上限钳到 10000', async () => {
    const routes = await mountRoutes(echoCli())
    const pathParam = `path=${encodeURIComponent(project)}`
    for (const bad of ['-1', '0', 'abc']) {
      expect((await call(routes, '/api/dsh-codegraph/query', { url: `/api/dsh-codegraph/query?q=x&limit=${bad}&${pathParam}` })).status).toBe(400)
      expect((await call(routes, '/api/dsh-codegraph/impact', { url: `/api/dsh-codegraph/impact?symbol=x&depth=${bad}&${pathParam}` })).status).toBe(400)
    }
    // depth 不做上限钳制（CLI 自己夹到 10，实测）；limit 钳住，避免 99999999999 的静默空结果
    const huge = await call(routes, '/api/dsh-codegraph/query', { url: `/api/dsh-codegraph/query?q=x&limit=99999999999&${pathParam}` })
    expect(huge.status).toBe(200)
    expect(String(huge.body?.raw)).toContain('"--limit","10000"')
  })

  it('路径不存在 → 400（CLI 对不存在的路径会静默回空结果）', async () => {
    const routes = await mountRoutes(echoCli())
    const missing = `path=${encodeURIComponent(join(sandbox, 'no-such-dir-cg10'))}`
    for (const route of ['status', 'query?q=x', 'callers?symbol=x', 'callees?symbol=x', 'impact?symbol=x', 'node?name=x']) {
      const sep = route.includes('?') ? '&' : '?'
      const capture = await call(routes, `/api/dsh-codegraph/${route.split('?')[0]}`, { url: `/api/dsh-codegraph/${route}${sep}${missing}` })
      expect(capture.status, route).toBe(400)
      expect(String(capture.body?.error)).toContain('路径不存在')
    }
  })
})

describe('CG25：并存实例（同名不同 id）的设置互不串台', () => {
  it('第二份实例写 settings，第一份实例的路由读到的是自己的值', async () => {
    const first = mountFull(echoCli())
    const second = mountFull(echoCli())
    await call(second.routes, '/api/dsh-codegraph/settings', { method: 'POST', body: { usageGuidance: false } })
    const firstState = await call(first.routes, '/api/dsh-codegraph/default-path')
    expect(firstState.body?.usageGuidance).toBe(true)
    const secondState = await call(second.routes, '/api/dsh-codegraph/default-path')
    expect(secondState.body?.usageGuidance).toBe(false)
  })
})

describe('CG27：query/callers/callees/impact/node 的三态覆盖', () => {
  it('缺参 400 / 正常 200', async () => {
    const routes = await mountRoutes(echoCli())
    expect((await call(routes, '/api/dsh-codegraph/query')).status).toBe(400)
    expect((await call(routes, '/api/dsh-codegraph/callers')).status).toBe(400)
    expect((await call(routes, '/api/dsh-codegraph/callees')).status).toBe(400)
    expect((await call(routes, '/api/dsh-codegraph/impact')).status).toBe(400)
    expect((await call(routes, '/api/dsh-codegraph/node')).status).toBe(400)
    const pathParam = `path=${encodeURIComponent(project)}`
    for (const route of ['query?q=ok', 'callers?symbol=ok', 'callees?symbol=ok', 'impact?symbol=ok', 'node?name=ok']) {
      const capture = await call(routes, `/api/dsh-codegraph/${route.split('?')[0]}`, { url: `/api/dsh-codegraph/${route}&${pathParam}` })
      expect(capture.status, route).toBe(200)
    }
  })

  it('CLI 非零退出 → 500 且 stderr 原文可见', async () => {
    const failing = stubCli('exit-cli-cg27', 'console.error("boom-cg27"); process.exit(3)')
    const routes = await mountRoutes(failing)
    const capture = await call(routes, '/api/dsh-codegraph/query', { url: `/api/dsh-codegraph/query?q=x&path=${encodeURIComponent(project)}` })
    expect(capture.status).toBe(500)
    expect(String(capture.body?.error)).toContain('boom-cg27')
  })

  it('node 的 file 参数以 - 开头 → 400（commander 会把它当值吃掉）', async () => {
    const routes = await mountRoutes(echoCli())
    const capture = await call(routes, '/api/dsh-codegraph/node', { url: `/api/dsh-codegraph/node?name=x&file=-weird&path=${encodeURIComponent(project)}` })
    expect(capture.status).toBe(400)
    expect(String(capture.body?.error)).toContain('file 不能以 - 开头')
  })
})

/* ------------------------------------------------------------------ *
 * P1-b：诊断包（GET /diagnose）
 *
 * 这个路由的价值全在「原文」上——CLI 探测失败的实测原因、补丁区块的形状、
 * daemon 登记的 pid 与版本、最近一次 CLI 失败。所以测的重点是「该有的段落都在、
 * 该带的原因都带出来了」，外加两条纪律：**只认 GET + 回环**，以及**补丁值必须脱敏**
 * （它会被贴进 issue，而同一份文件里还有别的 MCP 服务器的 token）。
 * ------------------------------------------------------------------ */

describe('P1-b：诊断包（GET /diagnose）', () => {
  it('汇总各段落：版本/平台、探测原文、索引状态、托管行、daemon、最近失败', async () => {
    const indexed = indexedProject('diagnose-indexed-')
    const mount = mountFull(echoCli(), { defaultPath: indexed })
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === true)

    const capture = await call(mount.routes, '/api/dsh-codegraph/diagnose', {
      url: `/api/dsh-codegraph/diagnose?path=${encodeURIComponent(indexed)}`,
    })
    expect(capture.status).toBe(200)
    const report = String(capture.body?.report ?? '')
    expect(report).not.toBe('')
    // 首行要能回答「你装的是哪个版本 / 什么平台」
    expect(report).toContain('@hyzyn/dsh-codegraph')
    expect(report).toContain(process.platform)
    // CLI 与索引
    expect(report).toContain('CLI 探测：可用')
    expect(report).toContain(echoCli())
    expect(report).toContain(`索引状态：indexed`)
    // 托管行段落与补丁区块
    expect(report).toContain('托管行')
    expect(report).toContain('cordis.patch.yml')
    // daemon 段落：本机 sandbox 里没有 ~/.codegraph，要如实说「不存在」而不是省略
    expect(report).toContain('daemon')
    // 没有失败记录时也要给出这句，而不是空着（空着会被读成「没这一项」）
    expect(report).toContain('没有失败记录')
    // 路径是原文，不做「友好化」裁剪
    expect(report).toContain(indexed)
  })

  it('探测不可用时带出实测原文（含被探测的命令名）', async () => {
    const mount = mountFull(missingCli())
    await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === false)
    const capture = await call(mount.routes, '/api/dsh-codegraph/diagnose')
    const report = String(capture.body?.report ?? '')
    expect(report).toContain('CLI 探测：不可用')
    expect(report).toContain('实测原因：')
    expect(report).toContain('no-such-codegraph-cli')
  })

  it('最近一次 CLI 失败被记进诊断包（含 kind 与路径）', async () => {
    const failing = stubCli('exit-cli-diagnose', 'console.error("diag-boom"); process.exit(4)')
    const mount = mountFull(failing)
    const failed = await call(mount.routes, '/api/dsh-codegraph/query', {
      url: `/api/dsh-codegraph/query?q=x&path=${encodeURIComponent(project)}`,
    })
    expect(failed.status).toBe(500)

    const capture = await call(mount.routes, '/api/dsh-codegraph/diagnose')
    const report = String(capture.body?.report ?? '')
    expect(report).toContain('最近一次 CLI 失败')
    expect(report).toContain('diag-boom')
    expect(report).toContain('[cli]')
    expect(report).toContain(project)
  })

  it('补丁区块按【键名】脱敏：要看的键留值，凭据键的值连子树一起抹掉', async () => {
    // 写一份带别家服务器凭据的补丁。诊断包会被贴进 issue，同一份文件里的 token
    // 绝不能跟着出去；但 serverName / cwd / command 这些**正是排查要看的东西**，
    // 一并不许糊掉（第一版按「值一律替换」写，真机跑一遍才发现没法排障）。
    const secret = 'sk-live-DO-NOT-LEAK-abcdef'
    const envSecret = 'top-secret-env-value'
    writeFileSync(join(dshHome, 'cordis.patch.yml'), [
      '# --- dsh-mcp-config managed (auto-generated; do not edit) ---',
      '- insert:',
      '    - id: other-mcp',
      "      name: '@deepseek-ai/dsh-mcp-client'",
      '      config:',
      '        serverName: other',
      '        transport: stdio',
      '        command: /usr/local/bin/other',
      '        cwd: /Users/someone/project',
      '        url: https://example.test/mcp?token=' + secret,
      '        headers:',
      `          authorization: Bearer ${secret}`,
      '          x-trace: plain-value',
      '        env:',
      `          OTHER_API_KEY: ${envSecret}`,
      '        args:',
      '          - serve',
      '          - --mcp',
      '# --- end dsh-mcp-config managed ---',
      '',
    ].join('\n'))
    try {
      const mount = mountFull(echoCli())
      await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === true)
      const capture = await call(mount.routes, '/api/dsh-codegraph/diagnose')
      const report = String(capture.body?.report ?? '')

      // 形状与可排查的键：看得到
      expect(report).toContain('dsh-mcp 卡片区块')
      expect(report).toContain('serverName: other')
      expect(report).toContain('command: /usr/local/bin/other')
      expect(report).toContain('cwd: /Users/someone/project')
      expect(report).toContain('- serve')
      // 凭据：一个字节都不能漏——含 url 的查询串、headers 值、env 值
      expect(report).not.toContain(secret)
      expect(report).not.toContain(envSecret)
      expect(report).not.toContain('plain-value')
      expect(report).toContain('<redacted>')
      // 键名本身不是凭据，且「配了哪些 header / 哪些环境变量」正是排查要看的，
      // 所以名字留下、值抹掉（与 `env` dump 的惯例一致）
      expect(report).toContain('headers:')
      expect(report).toContain('authorization:')
      expect(report).toContain('env:')
      expect(report).toContain('OTHER_API_KEY:')
    } finally {
      rmSync(join(dshHome, 'cordis.patch.yml'), { force: true })
    }
  })

  it('daemon 段落：登记、陈旧 pid 判定、日志只取尾部', async () => {
    // 真机实测的形状（本机 ~/.codegraph）：`daemon.pid` 记的 pid 早已 ESRCH，而
    // `daemons/<hash>.json` 里还留着按项目的第二个实例——「一次被强杀的 index
    // 留下的坏锁」就长这样，所以这两条都要能看见。
    //
    // 日志用 5 万行：确认读的是**尾部**（只取最后 N 行），而不是把整份读进来。
    const fakeHome = mkdtempSync(join(sandbox, 'fake-home-'))
    const codegraphHome = join(fakeHome, '.codegraph')
    mkdirSync(join(codegraphHome, 'daemons'), { recursive: true })
    const deadPid = 2147483646 // 不可能存在的 pid
    writeFileSync(join(codegraphHome, 'daemon.pid'), JSON.stringify({ pid: deadPid, version: '1.5.0', socketPath: join(codegraphHome, 'daemon.sock') }))
    writeFileSync(join(codegraphHome, 'daemons', 'aaa.json'), JSON.stringify({ root: '/repo-x', pid: process.pid, version: '1.6.0' }))
    writeFileSync(join(codegraphHome, 'daemons', 'bbb.json'), JSON.stringify({ root: '/repo-y', pid: deadPid, version: '1.6.0' }))
    const logLines = Array.from({ length: 50000 }, (_, i) => `log line ${i}`)
    writeFileSync(join(codegraphHome, 'daemon.log'), logLines.join('\n'))

    const originalHome = process.env.HOME
    const originalUserProfile = process.env.USERPROFILE
    process.env.HOME = fakeHome
    // Windows：`os.homedir()` 读 **USERPROFILE**，根本不看 HOME。只设 HOME 的话这条
    // 用例在 windows-latest 上会去读**真实**的 ~/.codegraph，于是「daemon.pid: 存在」
    // 之类的断言全错（v0.1.41 的 CI 实测：本文件唯一一条 Windows 失败）。
    process.env.USERPROFILE = fakeHome
    try {
      const mount = mountFull(echoCli())
      await waitFor(async () => (await call(mount.routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === true)
      const capture = await call(mount.routes, '/api/dsh-codegraph/diagnose')
      const report = String(capture.body?.report ?? '')
      expect(report).toContain('daemon.pid: 存在')
      expect(report).toContain(`pid ${deadPid} 现在已不存在`)
      expect(report).toContain('daemons/: 2 个登记项')
      expect(report).toContain('root=/repo-x')
      expect(report).toContain('root=/repo-y')
      // 尾部 40 行：最后一行在、第一行不在
      expect(report).toContain('log line 49999')
      expect(report).not.toContain('log line 0\n')
      expect(report).not.toContain('log line 10000')
    } finally {
      if (originalHome === undefined) delete process.env.HOME
      else process.env.HOME = originalHome
      if (originalUserProfile === undefined) delete process.env.USERPROFILE
      else process.env.USERPROFILE = originalUserProfile
    }
  })

  it('只认 GET + 回环来源', async () => {
    const routes = await mountRoutes(echoCli())
    expect((await call(routes, '/api/dsh-codegraph/diagnose', { method: 'POST' })).status).toBe(405)
    const remote = await call(routes, '/api/dsh-codegraph/diagnose', { remoteAddress: '10.0.0.9' })
    expect(remote.status).toBe(403)
  })
})

/* ------------------------------------------------------------------ *
 * 项目注册表：宿主工作区自动同步
 *
 * 侧栏的「工作区」是用户已经加过的目录，项目列表不该再让他加第二次。判据一条：
 * 工作区里没有会话的目录，打开列表时也要在，来源标「宿主工作区」。
 * ------------------------------------------------------------------ */

describe('项目列表：宿主工作区自动同步', () => {
  it('工作区目录即使没有会话，也直接出现在列表里', async () => {
    const workspace = join(sandbox, 'workspace-a')
    mkdirSync(workspace, { recursive: true })
    const routes = await mountRoutes(echoCli(), {}, { list: () => [{ path: workspace }] })
    const capture = await call(routes, '/api/dsh-codegraph/summary/list')
    expect(capture.status).toBe(200)
    const list = (capture.body?.projects as Array<{ path: string, via: string }> | undefined) ?? []
    expect(list.find((item) => item.path === workspace)?.via).toBe('宿主工作区')
  })

  it.each(['projects', 'summary/list'])('%s：按默认环境现读主目录；坏环境不影响其余工作区', async (endpoint) => {
    const directory = mkdtempSync(join(sandbox, 'workspace-env-'))
    const legacy = mkdtempSync(join(sandbox, 'workspace-legacy-'))
    const stale = join(sandbox, 'workspace-stale')
    const entries: unknown[] = [{ defaultEnvironmentId: 'missing' }, null, { path: legacy }]
    const routes = await mountRoutes(echoCli(), {}, {
      list: () => entries,
      environments: {
        mainDirectory(id) {
          if (id !== 'active') throw new Error('unknown environment')
          return directory
        },
      },
    })
    // 启动后才加入；过渡形状中两种字段同时存在时，以环境为准。
    entries.push({ defaultEnvironmentId: 'active', path: stale }, { defaultEnvironmentId: 'active' })
    const capture = await call(routes, `/api/dsh-codegraph/${endpoint}`)
    expect(capture.status).toBe(200)
    const list = capture.body?.projects as Array<{ path: string; via: string }>
    expect(list.filter((item) => item.path === directory)).toEqual([expect.objectContaining({ via: '宿主工作区' })])
    expect(list.some((item) => item.path === legacy)).toBe(true)
    expect(list.some((item) => item.path === stale)).toBe(false)
  })

  it('工作区列表暂时不可用不影响项目路由，服务恢复后重新同步', async () => {
    const directory = mkdtempSync(join(sandbox, 'workspace-retry-'))
    let ready = false
    const routes = await mountRoutes(echoCli(), {}, {
      list() {
        if (!ready) throw new Error('registry offline')
        return [{ defaultEnvironmentId: 'restored' }]
      },
      environments: { mainDirectory: () => directory },
    })
    expect((await call(routes, '/api/dsh-codegraph/projects')).status).toBe(200)
    ready = true
    const capture = await call(routes, '/api/dsh-codegraph/summary/list')
    expect(capture.body?.projects).toContainEqual(expect.objectContaining({ path: directory, via: '宿主工作区' }))
  })
})

describe('项目列表：容量与用户偏好', () => {
  beforeEach(() => {
    process.env.DSH_HOME = mkdtempSync(join(sandbox, 'registry-'))
    onTestFinished(() => { process.env.DSH_HOME = dshHome })
  })

  const directories = (count: number) => Array.from({ length: count }, (_, i) => join(sandbox, `repo-${i}`))
  const registry = (paths: string[]) => ({ list: () => paths.map((path) => ({ path })) })
  const preference = { name: '保留我的名字', hidden: true, summary: { text: '人工维护的项目描述', source: 'manual' } }

  async function request(routes: Map<string, CapturedRoute>, endpoint: string, body?: object) {
    const capture = await call(routes, `/api/dsh-codegraph/${endpoint}`, body ? { method: 'POST', body } : {})
    expect(capture.status).toBe(200)
    return capture.body?.projects as ProjectEntry[]
  }

  async function customize(routes: Map<string, CapturedRoute>, path: string) {
    await request(routes, 'summary/rename', { path, name: preference.name })
    await request(routes, 'summary/visibility', { path, hidden: true })
    const rows = await request(routes, 'summary/describe', { path, text: preference.summary.text })
    expect(rows.find((row) => row.path === path)).toMatchObject(preference)
  }

  it.each([199, 200, 201])('%i 个工作区 + 独立默认项目：交替刷新不丢三项偏好', async (count) => {
    const paths = directories(count)
    const routes = await mountRoutes(echoCli(), {}, registry(paths))
    const target = paths[100]!
    await request(routes, 'projects')
    await customize(routes, target)
    for (const endpoint of ['summary/list', 'projects', 'summary/list']) {
      const rows = await request(routes, endpoint)
      expect(rows.find((row) => row.path === target)).toMatchObject(preference)
      expect(rows.map((row) => row.path)).toEqual([project, ...paths.slice(0, 199)])
    }
  })

  const store = () => join(process.env.DSH_HOME!, 'storages', 'codegraph-projects.json')
  const readProjects = () => JSON.parse(readFileSync(store(), 'utf8')).projects as ProjectEntry[]

  it('工作区服务撤销后不再读取旧服务；重挂期间只调用新服务', async () => {
    const host = routeHost()
    const old = vi.fn(() => [{ path: project }])
    const routes = await mountRoutes(echoCli(), {}, { list: old }, host)
    await request(routes, 'projects')
    await host.detachWorkspace()
    old.mockClear()
    await request(routes, 'summary/list')
    await host.unmount()
    const fresh = vi.fn(() => [])
    const next = await mountRoutes(echoCli(), {}, { list: fresh }, host)
    fresh.mockClear()
    await request(next, 'projects')
    expect(fresh).toHaveBeenCalledTimes(1)
    expect(old).not.toHaveBeenCalled()
  })

  it('刷新后马上卸载：写回三项偏好；原宿主换服务重挂只留一组路由', async () => {
    const host = routeHost()
    const paths = directories(200)
    const target = paths[100]!
    let calls = 0
    const routes = await mountRoutes(echoCli(), {}, {
      list() { calls++; return registry(paths).list() },
    }, host)
    const keys = [...routes.keys()]
    await request(routes, 'projects')
    await customize(routes, target)
    await request(routes, 'summary/list')
    await host.unmount()
    const before = calls
    expect(before).toBeGreaterThan(0)
    expect(readProjects().find((row) => row.path === target)).toMatchObject({
      displayName: preference.name, hidden: true, summary: preference.summary,
    })
    const next = await mountRoutes(echoCli(), {}, registry([target]), host)
    expect([...next.keys()]).toEqual(keys)
    const rows = await request(next, 'summary/list')
    expect(rows.find((row) => row.path === target)).toMatchObject(preference)
    expect(rows.some((row) => row.path === paths[50])).toBe(true) // 仍有空间时历史候选保留
    expect(calls).toBe(before)
  })

  it('实际被挤出后跨卸载恢复，清空三项偏好后再淘汰不会复活', async () => {
    const host = routeHost()
    const target = join(sandbox, 'customized')
    const paths = [target]
    const mount = () => mountRoutes(echoCli(), {}, registry(paths), host)
    const routes = await mount()
    await request(routes, 'projects')
    await customize(routes, target)
    paths.splice(0, 1, ...directories(201))
    expect((await request(routes, 'summary/list')).some((row) => row.path === target)).toBe(false)
    await host.unmount()
    expect(readProjects()).toHaveLength(200)
    expect(readProjects().some((row) => row.path === target)).toBe(false)
    expect(JSON.parse(readFileSync(store(), 'utf8')).preferences).toEqual([
      expect.objectContaining({ path: target, displayName: preference.name, hidden: true, summary: expect.objectContaining(preference.summary) }),
    ])
    const next = await mount()
    expect((await call(next, '/api/dsh-codegraph/summary/rename', {
      method: 'POST', body: { path: target, name: '不应凭空登记' },
    })).status).toBe(404)
    paths.unshift(target)
    const restored = await request(next, 'projects')
    expect(restored.find((row) => row.path === target)).toMatchObject(preference)
    await request(next, 'summary/rename', { path: target, name: '' })
    await request(next, 'summary/visibility', { path: target, hidden: false })
    await request(next, 'summary/describe', { path: target, text: '' })
    paths.shift()
    await request(next, 'projects')
    await host.unmount()
    expect(JSON.parse(readFileSync(store(), 'utf8')).preferences).toBeUndefined()
    paths.unshift(target)
    const reset = (await request(await mount(), 'summary/list')).find((row) => row.path === target)
    expect(reset).toMatchObject({ name: 'customized', hidden: false })
    expect(reset?.summary).toBeUndefined()
  })

  it('当前生效根、默认项目优先；工作区按宿主顺序归根去重后再截断', async () => {
    const root = indexedProject('active-')
    const sub = join(root, 'src')
    mkdirSync(sub)
    const paths = directories(201)
    const routes = await mountRoutes(echoCli(), { followSession: true, mcpIntegration: false },
      registry([paths[0]!, `${paths[0]}/.`, sub, root, ...paths, project]))
    const follow = await call(routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: sub } })
    expect(follow.body?.effectivePath).toBe(root)
    for (const endpoint of ['projects', 'summary/list']) {
      const rows = await request(routes, endpoint)
      expect(rows.map((row) => row.path)).toEqual([root, project, ...paths.slice(0, 198)])
      expect(rows[0]).toMatchObject({ indexed: true, via: '宿主工作区' })
    }
    const fallback = await call(routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: sandbox } })
    expect(fallback.body?.effectivePath).toBe(project)
    const rows = await request(routes, 'projects')
    expect(rows.slice(0, 2).map((row) => row.path)).toEqual([project, sandbox])
  })

  it('读旧版内联偏好，归并重复根；淘汰只保留用户设置，不保存自动描述或普通访问', async () => {
    const root = indexedProject('legacy-')
    const target = join(root, 'src')
    const paths = directories(201)
    mkdirSync(dirname(store()), { recursive: true })
    writeFileSync(store(), JSON.stringify({ version: 1, projects: [
      null, { path: ' ' }, { path: target, hidden: true, summary: preference.summary, lastSeenAt: 1 },
      { path: root, displayName: preference.name, lastSeenAt: 2 },
      ...paths.map((path, i) => ({ path, lastSeenAt: i + 3, summary: { text: '自动描述' } })),
    ] }))
    const host = routeHost()
    const routes = await mountRoutes(echoCli(), {}, registry(paths), host)
    await request(routes, 'projects')
    await host.unmount()
    expect(JSON.parse(readFileSync(store(), 'utf8')).preferences).toHaveLength(1)
    paths.unshift(target, root)
    const rows = await request(await mountRoutes(echoCli(), {}, registry(paths)), 'summary/list')
    expect(rows.filter((row) => row.path === root || row.path === target)).toHaveLength(1)
    expect(rows.find((row) => row.path === root)).toMatchObject(preference)
  })

  it('新建索引后，历史子目录归并到根，偏好跟随且不重复占位', async () => {
    const root = mkdtempSync(join(sandbox, 'new-index-'))
    const sub = join(root, 'src')
    mkdirSync(sub)
    const routes = await mountRoutes(echoCli(), {}, registry([sub]))
    await request(routes, 'projects')
    await customize(routes, sub)
    mkdirSync(join(root, '.codegraph'))
    writeFileSync(join(root, '.codegraph', 'index.db'), '')
    const rows = await request(routes, 'summary/list')
    expect(rows.map((row) => row.path)).toEqual([project, root])
    expect(rows[1]).toMatchObject(preference)
  })

  it('单项偏好独立保留，表外建索引后也能从子目录恢复', async () => {
    const host = routeHost()
    const root = mkdtempSync(join(sandbox, 'off-list-'))
    const sub = join(root, 'src')
    const paths = [sub, ...directories(2)]
    const routes = await mountRoutes(echoCli(), {}, registry(paths), host)
    await request(routes, 'summary/describe', { path: sub, text: preference.summary.text })
    await request(routes, 'summary/visibility', { path: paths[1], hidden: true })
    await request(routes, 'summary/rename', { path: paths[2], name: preference.name })
    const previous = paths.splice(0, 3, ...directories(202).slice(2))
    await request(routes, 'projects')
    mkdirSync(join(root, '.codegraph'))
    writeFileSync(join(root, '.codegraph', 'index.db'), '')
    paths.unshift(root, ...previous)
    const rows = await request(routes, 'summary/list')
    expect(rows[1]).toMatchObject({ path: root, summary: preference.summary })
    expect(rows[2]).toMatchObject({ path: previous[1], hidden: true })
    expect(rows[3]).toMatchObject({ path: previous[2], name: preference.name })
  })

  it.each([
    ['{', true],
    ['{"projects":null}', true],
    ['{"version":1,"projects":[],"concurrent":true}', false],
  ] as const)('登记表写后校验异常告警，回滚损坏文件但不覆盖其他有效写入：%s', async (written, rollback) => {
    const before = '{"version":1,"projects":[]}\n'
    mkdirSync(dirname(store()), { recursive: true })
    writeFileSync(store(), before)
    const host = routeHost()
    await mountRoutes(echoCli(), {}, registry([project]), host)
    const write = vi.spyOn(kit, 'writeFileAtomic').mockImplementationOnce((file) => writeFileSync(file, written))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await host.unmount()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('登记表保存失败'), expect.any(Error))
      expect(readFileSync(store(), 'utf8')).toBe(rollback ? before : written)
    } finally {
      write.mockRestore()
      warn.mockRestore()
    }
  })
})

/* ------------------------------------------------------------------ *
 * P1「索引生命周期」：解锁 + 过期信号（含自动重建的判定核心）
 * ------------------------------------------------------------------ */

describe('P1 索引生命周期：unlock 与过期信号', () => {
  it('unlock：走 `unlock -- <path>`，且目标必须真是目录', async () => {
    const routes = await mountRoutes(echoCli())
    const ok = await call(routes, '/api/dsh-codegraph/unlock', { method: 'POST', body: { path: project } })
    expect(ok.status).toBe(200)
    expect(String(ok.body?.output)).toContain(JSON.stringify(['unlock', '--', project]))

    const missing = await call(routes, '/api/dsh-codegraph/unlock', { method: 'POST', body: { path: join(sandbox, 'no-such-unlock') } })
    expect(missing.status).toBe(400)
    expect(String(missing.body?.error)).toContain('路径不存在')
  })

  it('unlock：只认 POST + 回环，CLI 失败如实回报', async () => {
    const routes = await mountRoutes(echoCli())
    expect((await call(routes, '/api/dsh-codegraph/unlock')).status).toBe(405)
    expect((await call(routes, '/api/dsh-codegraph/unlock', { method: 'POST', remoteAddress: '10.0.0.9' })).status).toBe(403)

    const failing = stubCli('unlock-fail-cli', 'console.error("lock is held by pid 123"); process.exit(2)')
    const bad = await mountRoutes(failing)
    const capture = await call(bad, '/api/dsh-codegraph/unlock', { method: 'POST', body: { path: project } })
    expect(capture.status).toBe(500)
    expect(String(capture.body?.error)).toContain('lock is held by pid 123')
  })

  it('unlock：也接受不存在的锁（CLI 幂等，exit 0）', async () => {
    // 实测 codegraph 1.6.0：没锁时输出 "No stale lock files found" 且 exit 0
    const idle = stubCli('unlock-idle-cli', 'console.log("No stale lock files found — nothing to do")')
    const routes = await mountRoutes(idle)
    const capture = await call(routes, '/api/dsh-codegraph/unlock', { method: 'POST', body: { path: project } })
    // 只在失败时打响应体（ROADMAP「测试稳定性：cli-route.test.ts 在 Windows 上的负载敏感」那条）：
    // 500 是 `run()` 失败的统称，原因（spawn 的 error 还是子进程非零退出）全在这一行体里，
    // 不打印的话下次再红还是只有「expected 500 to be 200」——
    // 这条用例的 stub 只 console.log、必然 exit 0，出现 500 就一定有话说。
    if (capture.status !== 200) console.error('unlock-idle 非 200，响应体：' + JSON.stringify(capture.body))
    expect(capture.status).toBe(200)
    expect(String(capture.body?.output)).toContain('No stale lock files')
  })
})

describe('P1 索引生命周期：staleReasonsFromStatus（自动重建的判定核心）', () => {
  it('四种过期信号都能读出来（顶层与 index.* 嵌套两种位置）', () => {
    // 真实 status --json 的形状（本机 codegraph 1.6.0 实测）
    expect(staleReasonsFromStatus({
      initialized: true,
      version: '1.6.0',
      reindexRecommended: true,
      worktreeMismatch: true,
      index: {
        builtWithVersion: '1.1.1',
        builtWithExtractionVersion: 24,
        currentExtractionVersion: 25,
        reindexRecommended: true,
      },
    })).toEqual([
      'CLI 建议重建索引（reindexRecommended）',
      '索引由 CLI 1.1.1 构建，当前 CLI 是 1.6.0',
      '索引的提取器版本 24 已落后于当前的 25',
      '索引与当前 worktree 不匹配',
    ])
    // 嵌套在 index.* 下（CLI 版本间字段位置有差异）同样要读到
    expect(staleReasonsFromStatus({
      version: '1.6.0',
      index: { reindexRecommended: true, builtWithVersion: '1.1.1' },
    })).toHaveLength(2)
  })

  it('新鲜的索引：零信号（重建完的真实形状）', () => {
    // 这也是自动重建「做完就不再触发」的判据——写完重建后 status 长这样
    expect(staleReasonsFromStatus({
      initialized: true,
      version: '1.6.0',
      lastIndexed: '2026-09-22T05:28:00.708Z',
      index: {
        builtWithVersion: '1.6.0',
        builtWithExtractionVersion: 25,
        currentExtractionVersion: 25,
        reindexRecommended: false,
        state: 'complete',
      },
    })).toEqual([])
  })

  it('畸形 / 缺字段输入不抛错', () => {
    for (const bad of [null, undefined, 'nope', 42, {}, { index: 'not-an-object' }, { version: '1.6.0' }]) {
      expect(() => staleReasonsFromStatus(bad)).not.toThrow()
    }
    expect(staleReasonsFromStatus({})).toEqual([])
    // 版本相同不算过期（避免把「同版本」误报成需要重建）
    expect(staleReasonsFromStatus({ version: '1.6.0', index: { builtWithVersion: '1.6.0' } })).toEqual([])
    // 提取器版本相等也不算
    expect(staleReasonsFromStatus({ index: { builtWithExtractionVersion: 25, currentExtractionVersion: 25 } })).toEqual([])
  })
})

/** 边的 metadata 形态（取自真实索引：解析器把置信度与解析策略写进 edges.metadata） */
const EDGE_STRONG = '{"confidence":0.9,"resolvedBy":"import"}'
const EDGE_WEAK_UPDATE = '{"confidence":0.65,"resolvedBy":"instance-method"}'
const EDGE_WEAK_GET = '{"confidence":0.7,"resolvedBy":"exact-match"}'

describe('弱边判定（isWeakEdge）：看边的解析置信度，不看方法名', () => {
  it('instance-method / exact-match ≤0.7 与 fuzzy 算猜测；结构边、精确解析、framework 放行', () => {
    // 没有 confidence 的是结构边（接口→实现、implements、合成边）——图能连起来靠它，不是猜测
    expect(isWeakEdge(null)).toBe(false)
    expect(isWeakEdge('')).toBe(false)
    expect(isWeakEdge('{"synthesizedBy":"jsx-render","via":"X"}')).toBe(false)
    // 精确解析：按接收者类型/导入解析，方法真的在仓库里
    expect(isWeakEdge('{"confidence":0.9,"resolvedBy":"instance-method"}')).toBe(false)
    expect(isWeakEdge('{"confidence":0.85,"resolvedBy":"qualified-name"}')).toBe(false)
    expect(isWeakEdge('{"confidence":0.8,"resolvedBy":"instance-method"}')).toBe(false)
    // 按名字猜：全仓同名打分 0.65 / 唯一同名直接绑 0.7 / 裸名满仓匹配 0.7、0.4 / 模糊 0.5
    expect(isWeakEdge(EDGE_WEAK_UPDATE)).toBe(true)
    expect(isWeakEdge('{"confidence":0.7,"resolvedBy":"instance-method"}')).toBe(true)
    expect(isWeakEdge(EDGE_WEAK_GET)).toBe(true)
    expect(isWeakEdge('{"confidence":0.4,"resolvedBy":"exact-match"}')).toBe(true)
    expect(isWeakEdge('{"confidence":0.5,"resolvedBy":"fuzzy"}')).toBe(true)
    // framework 是框架约定推导（误报形态与按名打分不同）：刻意放行，收紧它属于另一件事
    expect(isWeakEdge('{"confidence":0.7,"resolvedBy":"framework"}')).toBe(false)
    // 脏数据不炸、也不误伤：解析不出来一律当强边（宁可漏标，不把真依赖说成猜的）
    expect(isWeakEdge('not json')).toBe(false)
    expect(isWeakEdge('null')).toBe(false)
    expect(isWeakEdge('{"confidence":"0.4"}')).toBe(false)
  })
})

/* ------------------------------------------------------------------ *
 * per-agent systemPrompt 使用指引生命周期（多会话隔离、动态 cwd、异常与卸载边界）
 * ------------------------------------------------------------------ */

describe('per-agent systemPrompt 使用指引生命周期', () => {
  interface ScopedHarness {
    routes: Map<string, CapturedRoute>
    globalSections: Map<string, FakeSection>
    emit(eventName: string, ...args: unknown[]): unknown[]
    deliverAgents(list: () => unknown[]): void
    restartRootSystemPrompt(): void
    unload(): Promise<void>
    setWorkingDir(session: object, cwd: string | undefined): void
  }

  function mountScopedHost(options: {
    defaultPath: string
    command?: string
    withAgentsService?: boolean
    agentsList?: () => unknown[]
    maxMcpProcesses?: number
  }): ScopedHarness {
    const routes = new Map<string, CapturedRoute>()
    const globalSections = new Map<string, FakeSection>()
    const listeners = new Map<string, Array<(...args: unknown[]) => unknown>>()
    const cleanups: Array<() => unknown> = []
    const settingsStore: Record<string, unknown> = {}
    const workingDirs = new WeakMap<object, string>()
    let agentsService: { list(): unknown[] } | undefined = options.withAgentsService === true
      ? { list: options.agentsList ?? (() => []) }
      : undefined
    let agentsInjectCb: ((sub: unknown) => unknown) | undefined
    let rootPromptCb: ((sub: unknown) => unknown) | undefined
    let rootPromptCleanup: unknown

    const on = (eventName: string, listener: (...args: unknown[]) => unknown): (() => void) => {
      const list = listeners.get(eventName) ?? []
      list.push(listener)
      listeners.set(eventName, list)
      return () => {
        const idx = list.indexOf(listener)
        if (idx !== -1) list.splice(idx, 1)
      }
    }
    const emit = (eventName: string, ...args: unknown[]): unknown[] =>
      [...(listeners.get(eventName) ?? [])].map((fn) => fn(...args))

    const workingDirectory = {
      get(session: unknown): string | undefined {
        return session !== null && session !== undefined && typeof session === 'object'
          ? workingDirs.get(session)
          : undefined
      },
    }
    const settings = {
      describe: () => [{ ns: 'codegraph', value: { ...settingsStore } }],
      update: async (ns: string, patch: Record<string, unknown>) => {
        if (ns !== 'codegraph') throw new Error('未知的 entry: ' + ns)
        Object.assign(settingsStore, patch)
        emit('loader/volatile-update')
      },
      configure: () => () => {},
    }
    const makeRootPrompt = () => ({
      section(section: FakeSection) {
        globalSections.set(section.name, section)
        return () => globalSections.delete(section.name)
      },
    })
    const get = (serviceName: string): unknown => {
      if (serviceName === 'agents') return agentsService
      if (serviceName === 'workingDirectory') return workingDirectory
      if (serviceName === 'settings') return settings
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
        if (names.includes('systemPrompt')) {
          rootPromptCb = cb
          rootPromptCleanup = cb({ systemPrompt: makeRootPrompt() })
        }
        if (names.includes('agents')) {
          agentsInjectCb = cb
          if (agentsService !== undefined) cb({ get, agents: agentsService })
        }
      },
    }

    apply(ctx as never, {
      command: options.command ?? echoCli(),
      defaultPath: options.defaultPath,
      mcpIntegration: false,
      ...(options.maxMcpProcesses === undefined ? {} : { maxMcpProcesses: options.maxMcpProcesses }),
    } as never)

    return {
      routes,
      globalSections,
      emit,
      deliverAgents(list) {
        agentsService = { list }
        agentsInjectCb?.({ get, agents: agentsService })
      },
      restartRootSystemPrompt() {
        if (typeof rootPromptCleanup === 'function') (rootPromptCleanup as () => void)()
        rootPromptCleanup = rootPromptCb?.({ systemPrompt: makeRootPrompt() })
      },
      async unload() {
        for (const dispose of [...cleanups].reverse()) {
          await dispose()
        }
        if (typeof rootPromptCleanup === 'function') {
          await (rootPromptCleanup as () => unknown)()
          rootPromptCleanup = undefined
        }
      },
      setWorkingDir(session, cwd) {
        if (cwd === undefined) workingDirs.delete(session)
        else workingDirs.set(session, cwd)
      },
    }
  }

  function makeScopedAgent(id: string, cwd: string) {
    const sections = new Map<string, FakeSection>()
    const session = { id, header: { cwd } }
    const agent = {
      id,
      session,
      ctx: {
        inject(_names: string[], cb: (sub: unknown) => unknown) {
          const disposers: Array<() => void> = []
          const returned = cb({
            systemPrompt: {
              section(section: FakeSection) {
                sections.set(section.name, section)
                const undo = () => sections.delete(section.name)
                disposers.push(undo)
                return undo
              },
            },
          })
          return {
            dispose() {
              if (typeof returned === 'function') (returned as () => void)()
              for (const undo of disposers) undo()
            },
          }
        },
      },
    }
    return { agent, session, sections }
  }

  async function waitCliReady(routes: Map<string, CapturedRoute>): Promise<void> {
    await waitFor(async () => (await call(routes, '/api/dsh-codegraph/default-path')).body?.cliAvailable === true)
  }

  it('已索引与未索引 agent 互不串台，且 /follow 切到未索引目录不撤销已索引 agent 指引', async () => {
    const repoA = indexedProject('pa-iso-a-')
    const plainB = mkdtempSync(join(sandbox, 'pa-iso-b-'))
    const liveAgents: unknown[] = []
    const host = mountScopedHost({ defaultPath: repoA, withAgentsService: true, agentsList: () => liveAgents })
    onTestFinished(() => host.unload())
    await waitCliReady(host.routes)

    const a = makeScopedAgent('agent-a', repoA)
    const b = makeScopedAgent('agent-b', plainB)
    liveAgents.push(a.agent, b.agent)
    host.emit('agent/created', { agent: a.agent })
    host.emit('agent/created', { agent: b.agent })

    expect([...host.globalSections.keys()]).toEqual(['plugin:dsh-codegraph'])
    expect([...a.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])
    expect([...b.sections.keys()]).toEqual([])

    const followed = await call(host.routes, '/api/dsh-codegraph/follow', { method: 'POST', body: { path: plainB } })
    expect(followed.status).toBe(200)
    expect([...a.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])
    expect([...b.sections.keys()]).toEqual([])
  })

  it('agents 服务迟到时撤销根 scope 兜底，改由各 agent scope 独立托管', async () => {
    const repoA = indexedProject('pa-late-a-')
    const plainB = mkdtempSync(join(sandbox, 'pa-late-b-'))
    const host = mountScopedHost({ defaultPath: repoA, withAgentsService: false })
    onTestFinished(() => host.unload())
    await waitCliReady(host.routes)

    // 无 agents 服务时保留根 scope 兜底
    expect([...host.globalSections.keys()].sort()).toEqual(['plugin:dsh-codegraph', 'plugin:dsh-codegraph:usage'])

    const a = makeScopedAgent('late-a', repoA)
    const b = makeScopedAgent('late-b', plainB)
    host.deliverAgents(() => [a.agent, b.agent])

    expect([...host.globalSections.keys()]).toEqual(['plugin:dsh-codegraph'])
    expect([...a.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])
    expect([...b.sections.keys()]).toEqual([])
  })

  it('workspace-root/change 按实时 workingDirectory 增删指引，且 maxMcpProcesses 切换实时更新文案', async () => {
    const repoA = indexedProject('pa-wrc-a-')
    const plainB = mkdtempSync(join(sandbox, 'pa-wrc-b-'))
    const host = mountScopedHost({ defaultPath: plainB, withAgentsService: true })
    onTestFinished(() => host.unload())
    await waitCliReady(host.routes)

    const a = makeScopedAgent('wrc-a', plainB)
    host.emit('agent/created', { agent: a.agent })
    expect([...a.sections.keys()]).toEqual([])

    // workingDirectory 指向已索引仓库（session.header.cwd 仍是旧目录）+ 触发 workspace-root/change
    host.setWorkingDir(a.session, repoA)
    host.emit('session/event', a.session, { type: 'workspace-root/change' })
    expect([...a.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])
    expect(a.sections.get('plugin:dsh-codegraph:usage')?.text).toContain('tools.mcp__codegraph__codegraph_explore')

    // 切到按需档 → 段落正文重注册为 codegraph_explore
    const onDemand = await call(host.routes, '/api/dsh-codegraph/settings', { method: 'POST', body: { maxMcpProcesses: 0 } })
    expect(onDemand.status).toBe(200)
    expect(a.sections.get('plugin:dsh-codegraph:usage')?.text).toContain('tools.codegraph_explore')
    expect(a.sections.get('plugin:dsh-codegraph:usage')?.text).not.toContain('mcp__codegraph__codegraph_explore')

    // 切回未索引工作目录 → 撤销指引
    host.setWorkingDir(a.session, plainB)
    host.emit('session/event', a.session, { type: 'workspace-root/change' })
    expect([...a.sections.keys()]).toEqual([])
  })

  it('agent/disposed 清理旧实例，且迟到的同名 agent/disposed 不撤销新替换实例', async () => {
    const repoA = indexedProject('pa-disp-a-')
    const host = mountScopedHost({ defaultPath: repoA, withAgentsService: false })
    onTestFinished(() => host.unload())
    await waitCliReady(host.routes)

    const a1 = makeScopedAgent('same-id', repoA)
    const a2 = makeScopedAgent('same-id', repoA)
    host.emit('agent/created', { agent: a1.agent })
    host.emit('agent/created', { agent: a2.agent })
    expect([...a1.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])
    expect([...a2.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])

    // 迟到的旧实例 dispose 只撤销 a1，不能伤及同名替换的 a2
    host.emit('agent/disposed', { agent: a1.agent })
    expect([...a1.sections.keys()]).toEqual([])
    expect([...a2.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])

    host.emit('agent/disposed', { agent: a2.agent })
    expect([...a2.sections.keys()]).toEqual([])
  })

  it('纯事件宿主在根 systemPrompt 重启时不丢失已活着的 agent 使用指引', async () => {
    const repoA = indexedProject('pa-restart-a-')
    const host = mountScopedHost({ defaultPath: repoA, withAgentsService: false })
    onTestFinished(() => host.unload())
    await waitCliReady(host.routes)

    const a = makeScopedAgent('evt-only', repoA)
    host.emit('agent/created', { agent: a.agent })
    expect([...a.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])

    host.restartRootSystemPrompt()
    expect([...a.sections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])
    expect([...host.globalSections.keys()]).toEqual(['plugin:dsh-codegraph'])
  })

  it('根 systemPrompt 尚未就绪时卸载插件：pending Cordis fiber 被彻底释放，重载零冲突', async () => {
    const repoA = indexedProject('pa-unload-a-')
    const root = new Context()
    const routes = new Map<string, CapturedRoute>()
    root.provide('webServer', {
      register(route: CapturedRoute) {
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    } as never)
    const liveAgents: unknown[] = []
    root.provide('agents', { list: () => liveAgents } as never)

    const agentFiber = await root.plugin(() => {})
    const agent = { id: 'pending-unload', session: { id: 'pending-unload', header: { cwd: repoA } }, ctx: agentFiber.ctx }
    liveAgents.push(agent)

    const pluginFiber = await root.plugin({ name, inject, apply }, {
      command: echoCli(),
      defaultPath: repoA,
      mcpIntegration: false,
    })
    onTestFinished(async () => {
      await agentFiber.dispose()
      await root.fiber.dispose()
    })

    await root.serial('agent/created' as never, { agent } as never)
    await waitCliReady(routes)

    // 在根 systemPrompt 仍未提供前卸载插件：挂在 agent.ctx 上的 pending fiber 必须随卸载释放
    await pluginFiber.dispose()

    const registeredSections = new Map<string, FakeSection>()
    const dupErrors: string[] = []
    root.provide('systemPrompt', {
      section(section: FakeSection) {
        if (registeredSections.has(section.name)) {
          dupErrors.push(section.name)
          throw new Error(`prompt section "${section.name}" is already registered in this scope`)
        }
        registeredSections.set(section.name, section)
        return () => registeredSections.delete(section.name)
      },
    } as never)
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect([...registeredSections.keys()]).toEqual([])

    // 重载后应顺利挂载且零重名冲突
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const pluginFiber2 = await root.plugin({ name, inject, apply }, {
        command: echoCli(),
        defaultPath: repoA,
        mcpIntegration: false,
      })
      await waitFor(() => registeredSections.has('plugin:dsh-codegraph:usage'))
      expect(dupErrors).toEqual([])
      expect(warnSpy.mock.calls.map((c) => c.join(' ')).filter((m) => m.includes('already registered'))).toEqual([])
      await pluginFiber2.dispose()
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('非 fiber 形态的 agent.ctx.inject 垫片（返回裸函数或 undefined）不重复注册且销毁无残留', async () => {
    const repoA = indexedProject('pa-shim-a-')
    const host = mountScopedHost({ defaultPath: repoA, withAgentsService: false })
    onTestFinished(() => host.unload())
    await waitCliReady(host.routes)

    for (const returnValue of [() => {}, undefined] as const) {
      const regs: Array<{ name: string; active: boolean }> = []
      const scopedPrompt = {
        section(section: FakeSection) {
          const rec = { name: section.name, active: true }
          regs.push(rec)
          return () => { rec.active = false }
        },
      }
      const agent = {
        id: 'shim-' + String(typeof returnValue),
        session: { id: 'shim-' + String(typeof returnValue), header: { cwd: repoA } },
        ctx: {
          systemPrompt: scopedPrompt,
          inject(_names: string[], cb: (sub: unknown) => unknown) {
            cb({ systemPrompt: scopedPrompt })
            return returnValue
          },
        },
      }
      host.emit('agent/created', { agent })
      expect(regs).toHaveLength(1)
      expect(regs.filter((r) => r.active)).toHaveLength(1)

      host.emit('agent/disposed', { agent })
      expect(regs.filter((r) => r.active)).toHaveLength(0)
    }
  })

  it('错误处理对称：INACTIVE_EFFECT 隔离不再刷屏重试，瞬态回调异常回收空 fiber 后可重试成功', async () => {
    const repoA = indexedProject('pa-err-a-')
    const host = mountScopedHost({ defaultPath: repoA, withAgentsService: false })
    onTestFinished(() => host.unload())
    await waitCliReady(host.routes)

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      let failFirst = true
      let wedgeCalls = 0
      let wedgeDisposed = 0
      const wedgeSections = new Map<string, FakeSection>()
      const agentWedge = {
        id: 'err-wedge',
        session: { id: 'err-wedge', header: { cwd: repoA } },
        ctx: {
          inject(_names: string[], cb: (sub: unknown) => unknown) {
            wedgeCalls += 1
            const ds: Array<() => void> = []
            cb({
              systemPrompt: {
                section(section: FakeSection) {
                  if (failFirst) {
                    failFirst = false
                    throw new Error('transient boom')
                  }
                  wedgeSections.set(section.name, section)
                  const undo = () => wedgeSections.delete(section.name)
                  ds.push(undo)
                  return undo
                },
              },
            })
            return {
              dispose() {
                wedgeDisposed += 1
                for (const undo of ds) undo()
              },
            }
          },
        },
      }

      let inactiveCalls = 0
      const agentInactive = {
        id: 'err-inactive',
        session: { id: 'err-inactive', header: { cwd: repoA } },
        ctx: {
          inject() {
            inactiveCalls += 1
            throw new CordisError('INACTIVE_EFFECT')
          },
        },
      }

      // 同时验证 agent/created 收到 reject 的 thenable fiber 时吞错不破坏会话创建
      const agentRejecting = {
        id: 'err-reject',
        session: { id: 'err-reject', header: { cwd: repoA } },
        ctx: {
          inject() {
            const p = Promise.reject(new Error('async fiber fail'))
            return {
              dispose() {},
              then: p.then.bind(p),
            }
          },
        },
      }

      const returned = host.emit('agent/created', { agent: agentRejecting })
      await expect(Promise.all(returned)).resolves.toBeDefined()

      host.emit('agent/created', { agent: agentWedge })
      host.emit('agent/created', { agent: agentInactive })
      expect(wedgeCalls).toBe(1)
      expect(wedgeDisposed).toBe(1)
      expect(wedgeSections.size).toBe(0)
      expect(inactiveCalls).toBe(1)

      // 连续两次 reprobe：瞬态异常在第 1 次重探即恢复，第 2 次幂等不再重调；inactive agent 已被隔离不再重试
      await call(host.routes, '/api/dsh-codegraph/reprobe', { method: 'POST' })
      await call(host.routes, '/api/dsh-codegraph/reprobe', { method: 'POST' })

      expect(wedgeCalls).toBe(2)
      expect([...wedgeSections.keys()]).toEqual(['plugin:dsh-codegraph:usage'])
      expect(inactiveCalls).toBe(1)
      const inactiveWarns = warnSpy.mock.calls.map((c) => c.join(' ')).filter((m) => m.includes('inactive'))
      expect(inactiveWarns).toHaveLength(1)
    } finally {
      warnSpy.mockRestore()
    }
  })
})
