/**
 * @hyzyn/dsh-tty — 配置往返（/api/dsh-tty/config）的回归测试：DEFECTS **D91**。
 *
 * 用户现场（2026-10-01）：设置卡片里勾上「AI 辅助 → 失败即解释」，点保存，**勾自己又弹回去了**。
 *
 * 根因不是一处，而是**同一个根因的两个实例**——「新增 volatile 字段要记得回来补一行」的显式清单：
 *   ① 客户端 `toPayload` 的**肯定清单**没带 `assistEnabled`：POST 的 body 里**压根没有它**；
 *   ② 宿主 `applyPatch` 的字段清单也没带它：就算带到了，`live` 也不会变，
 *      `snapshot()` 回给卡片的还是旧值（客户端保存成功后就拿这份响应重置表单）。
 * 两处都**静默**：保存返回 ok、界面提示「已保存」，而字段退回原样。
 *
 * 所以这里钉的是**往返不变量**：POST 一份补丁 → 响应（以及随后的 GET）里的 config 必须反映新值。
 * 这是唯一能抓住 ② 的地方：preview 夹具自己扮演宿主，没有 `applyPatch`/`live` 这一层，
 * 它只能验客户端那一半。
 */
import './isolated-home.js'
import { readFileSync } from 'node:fs'
import net from 'node:net'
import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.js'

/* ----------------------------- 最小假宿主 ----------------------------- */

interface FakeRoute {
  kind: string
  path: string
  handler: (req: unknown, res: unknown) => Promise<void>
}

interface FakeRes {
  status: number
  endBody: string | undefined
  writeHead(status: number, headers?: Record<string, string>): void
  end(body?: string): void
}

function makeRes(): FakeRes {
  const res: FakeRes = {
    status: 0,
    endBody: undefined,
    writeHead(status) { res.status = status },
    end(body) { if (body !== undefined) res.endBody = body },
  }
  return res
}

function makeReq(url: string, method: string, body?: unknown): unknown {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const chunks = payload === '' ? [] : [Buffer.from(payload)]
  return {
    method,
    url,
    headers: { host: '127.0.0.1:3092', 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
}

interface Harness {
  callPath(path: string, method: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }>
}

/** 挂载一个假宿主。`settingsValue` 给了就装作宿主有新版 settings 服务（resolved 值 = 它）。 */
function mount(config: Record<string, unknown> = {}, settingsValue?: Record<string, unknown>): Harness {
  const routes: FakeRoute[] = []
  const makeChild = (names: string[]): Record<string, unknown> => {
    const child: Record<string, unknown> = {
      logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      effect: (callback: () => unknown) => { callback(); return () => {} },
      inject: (childNames: string[], cb: (ctx: unknown) => void) => { cb(makeChild(childNames)); return () => {} },
      on: () => () => {},
      events: { on: () => () => {} },
      get: () => undefined,
    }
    if (names.includes('webServer')) {
      child.webServer = {
        register: (route: FakeRoute) => { routes.push(route); return () => {} },
        registerUpgrade: () => () => {},
      }
    }
    if (names.includes('systemPrompt')) child.systemPrompt = { section: () => () => {}, context: () => () => {} }
    /*
     * 新版 settings 服务的最小面（`settingsEntryScope` 认的是 describe + update）：
     * describe 回**resolved** 值——与真宿主一致（默认值 ← profile 基础层 ← 用户层），
     * 启动合并那条路径才能被验到（它读的就是 resolved）。
     */
    if (names.includes('settings') && settingsValue !== undefined) {
      child.settings = {
        describe: () => [{ ns: 'tty', value: settingsValue }],
        update: async () => {},
        configure: () => () => {},
      }
    }
    return child
  }
  const root = makeChild([])
  root.inject = (names: string[], cb: (ctx: unknown) => void) => { cb(makeChild(names)); return () => {} }
  ;(apply as unknown as (ctx: unknown, config: unknown) => void)(root, config)
  return {
    async callPath(path, method, body) {
      const target = routes.find((item) => item.kind === 'exact' && item.path === path)
      if (target === undefined) throw new Error('未注册路由: ' + path)
      const res = makeRes()
      await target.handler(makeReq(path, method, body), res)
      return { status: res.status, json: res.endBody === undefined ? {} : (JSON.parse(res.endBody) as Record<string, unknown>) }
    },
  }
}

const CONFIG_PATH = '/api/dsh-tty/config'
const configOf = (json: Record<string, unknown>): Record<string, unknown> =>
  (json.config ?? {}) as Record<string, unknown>

/* ----------------------------- 往返 ----------------------------- */

describe('/config 往返：POST 的字段必须反映在响应快照里（D91）', () => {
  it('AI 辅助三件套：开着保存后**仍然是开着的**（用户现场就是这一条）', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'POST', { assistEnabled: true, assistProvider: 'acme', assistModel: 'big-1' })
    expect(res.status).toBe(200)
    // 客户端保存成功后就拿这份 config 重置表单（见 save()）——它回旧值，勾就弹回去
    expect(configOf(res.json)).toMatchObject({ assistEnabled: true, assistProvider: 'acme', assistModel: 'big-1' })
    const again = await h.callPath(CONFIG_PATH, 'GET')
    expect(configOf(again.json)).toMatchObject({ assistEnabled: true, assistProvider: 'acme', assistModel: 'big-1' })
  })

  it('关掉再打开、打开再关掉，来回都跟着走（不是「只能开不能关」的半截状态）', async () => {
    const h = mount()
    await h.callPath(CONFIG_PATH, 'POST', { assistEnabled: true })
    expect(configOf((await h.callPath(CONFIG_PATH, 'GET')).json).assistEnabled).toBe(true)
    await h.callPath(CONFIG_PATH, 'POST', { assistEnabled: false })
    expect(configOf((await h.callPath(CONFIG_PATH, 'GET')).json).assistEnabled).toBe(false)
  })

  it('清空模型路由：空串是「清空」这个真实意图，必须真的落到快照上', async () => {
    const h = mount()
    await h.callPath(CONFIG_PATH, 'POST', { assistProvider: 'acme', assistModel: 'big-1' })
    await h.callPath(CONFIG_PATH, 'POST', { assistProvider: '', assistModel: '' })
    expect(configOf((await h.callPath(CONFIG_PATH, 'GET')).json)).toMatchObject({ assistProvider: '', assistModel: '' })
  })

  it('对照组：其它 volatile 字段同样往返（说明这不是「只有 assist 特判」）', async () => {
    const h = mount()
    await h.callPath(CONFIG_PATH, 'POST', { statsEnabled: false, shellIntegration: false, endOnPageClose: true })
    expect(configOf((await h.callPath(CONFIG_PATH, 'GET')).json)).toMatchObject({
      statsEnabled: false,
      shellIntegration: false,
      endOnPageClose: true,
    })
  })

  it('成对规则不在这里拦：只填一个也存得下去（卡片是逐字段保存的，中间态必须能保存）', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'POST', { assistProvider: 'acme' })
    expect(res.status).toBe(200)
    expect(configOf(res.json).assistProvider).toBe('acme')
  })
})

describe('/config 的拒绝面：客户端「否定清单」的另一半', () => {
  /*
   * 客户端 0.24.0 起把 payload 从**肯定清单**改成**否定清单**（除了几个派生键，其余默认提交）。
   * 这条不变量是那个改动的前提：**快照里的派生键确实会被明确拒绝**——否则它们会跟着 payload
   * 一起提交，把每一次保存都变成 400。
   */
  it('快照里的派生键不是配置项，提交它们会被点名拒绝', async () => {
    const h = mount()
    const derived: Array<[string, unknown]> = [
      ['toolsRegistered', true],
      ['platform', 'linux'],
      ['shellIntegrationSupported', true],
      ['allowProxyCommandGranted', true],
      ['allowProxyCommandGrantSource', 'file'],
      ['allowProxyCommandGrantedAt', 1],
    ]
    for (const [key, value] of derived) {
      const res = await h.callPath(CONFIG_PATH, 'POST', { [key]: value })
      expect(res.status).toBe(400)
      expect(String(res.json.error)).toContain('未知配置项: ' + key)
    }
  })
})

/* ------------- 快照 ↔ 客户端否定清单的现算不变量（D91 同族第三次） ------------- */

describe('/config 不变量：整份快照按客户端否定清单回提交必须成功', () => {
  /*
   * 现场（2026-10-12 评审 PR#9）：给 `ConfigSnapshot` 加了派生字段 `shellIntegrationSupported`
   * 却没登记进客户端那份否定清单——于是它跟着**整表提交**走，宿主对未知键点名拒绝，卡片
   * **每一次保存**都红字 400（`未知配置项: shellIntegrationSupported`）。而单测与 CI 全绿，
   * 因为它们只提交零散补丁、从不提交整份快照。这就是 D91「显式清单漏一行」的同族实例。
   *
   * 判据必须**直接读客户端那份清单**：守卫里再抄一份「派生键清单」，抄漏的正是同一件事，
   * 守卫自己会跟着一起漂。这里读 `client-src/index.js` 的 `NON_CONFIG_KEYS`，与宿主 GET 到的
   * 快照现算对齐——加字段的人只要改客户端一处，两条方向都被钉住。
   */
  const listSource = /NON_CONFIG_KEYS = new Set\(\[([^\]]*)\]\)/.exec(
    readFileSync(new URL('../client-src/index.js', import.meta.url), 'utf8'),
  )?.[1]
  const clientDerived = (listSource ?? '')
    .split(',')
    .map((item) => item.trim().replace(/^'|'$/g, ''))
    .filter((item) => item !== '')

  it('读得到客户端那份否定清单（改名 / 换形态时这条先红，守卫不许静默空转）', () => {
    expect(clientDerived.length).toBeGreaterThan(0)
  })

  it('整份快照扣掉它之后提交 → 200（漏登记一个派生字段就会变成 400）', async () => {
    const h = mount()
    const snap = configOf((await h.callPath(CONFIG_PATH, 'GET')).json)
    const body: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(snap)) {
      if (clientDerived.includes(key) || value === undefined) continue
      body[key] = value
    }
    body.sshHosts = Array.isArray(snap.sshHosts) ? snap.sshHosts : []
    body.tunnels = Array.isArray(snap.tunnels) ? snap.tunnels : []
    const res = await h.callPath(CONFIG_PATH, 'POST', body)
    // 报错文案里带着是哪个键：守卫红的时候直接告诉你该往否定清单里补什么
    expect(res.status, String(res.json.error ?? '')).toBe(200)
  })

  it('清单里的每个键都不是配置项（多写一个 = 那个字段再也存不下去，且是静默的）', async () => {
    const h = mount()
    for (const key of clientDerived) {
      const res = await h.callPath(CONFIG_PATH, 'POST', { [key]: true })
      expect(res.status, key).toBe(400)
      expect(String(res.json.error), key).toContain('未知配置项: ' + key)
    }
  })
})

/* ------------------- 保存前端口探测（tty D60 前半） ------------------- */

describe('/config 的端口探测：**只警告、不拒绝**（tty D60 前半）', () => {
  /*
   * 判据的核心不是「能探到占用」，而是**探测结果不许变成拒绝面**：这条路由是整表提交，
   * 配置里已经躺着一条冲突隧道时硬拒 = 用户任何一项都保存不了，而修它恰恰要先能保存。
   * 所以下面第一条断言盯的是 200 + warnings 同时出现——**两者必须并存**。
   */
  const book = { name: 'pg', host: '127.0.0.1', username: 'root' }
  const tunnel = (name: string, localPort: number, enabled = true): Record<string, unknown> => ({
    name,
    bookName: 'pg',
    direction: 'local',
    localPort,
    remoteHost: 'db',
    remotePort: 5432,
    enabled,
  })

  it('配置内部撞端口：200（不是 400）+ 响应里点名两条隧道', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'POST', { sshHosts: [book], tunnels: [tunnel('a', 15432), tunnel('b', 15432)] })
    expect(res.status).toBe(200)
    const warnings = res.json.warnings as string[]
    expect(Array.isArray(warnings)).toBe(true)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('a')
    expect(warnings[0]).toContain('b')
    expect(warnings[0]).toContain('15432')
    // 配置照常落盘：探测是提示，不是校验
    expect((configOf(res.json).tunnels as unknown[]).length).toBe(2)
  })

  it('没有 tunnels 的保存**不带** warnings 字段（其余字段的保存不该白探一轮）', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'POST', { shell: '/bin/zsh' })
    expect(res.status).toBe(200)
    expect('warnings' in res.json).toBe(false)
  })

  it('remote 方向不参与本机端口探测（remotePort 在服务端监听）', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'POST', {
      sshHosts: [book],
      tunnels: [
        { name: 'r1', bookName: 'pg', direction: 'remote', remotePort: 8080, localTargetPort: 3000, enabled: true },
        { name: 'r2', bookName: 'pg', direction: 'remote', remotePort: 8080, localTargetPort: 3001, enabled: true },
      ],
    })
    expect(res.status).toBe(200)
    expect('warnings' in res.json).toBe(false)
  })

  /*
   * **探测必须在 applyPatch 之前**（这条是实测抓出来的真缺陷，不是推演）：
   * applyPatch 会立刻 reconcile，本进程自己刚起来的隧道就占住了那个端口——探测于是把
   * 「自己占的」报成冲突。现场形状：往一个**空闲**端口新增一条隧道，回一句「已被占用」。
   * 这是**最常见**的那条路径（每次新增/编辑都会走），假警告会让警告本身退化成没人看的东西。
   */
  it('新增一条**空闲端口**的隧道不得报 in-use（探测早于 applyPatch，否则会和自己打架）', async () => {
    const h = mount()
    const port = await new Promise<number>((resolve) => {
      const srv = net.createServer()
      srv.listen(0, '127.0.0.1', () => {
        const p = (srv.address() as net.AddressInfo).port
        srv.close(() => { resolve(p) })
      })
    })
    const res = await h.callPath(CONFIG_PATH, 'POST', {
      sshHosts: [book],
      tunnels: [tunnel('fresh', port)],
    })
    expect(res.status).toBe(200)
    expect('warnings' in res.json).toBe(false)
    // 配置照常落盘（顺带证明这条确实走到了「应用」那一步）
    expect(configOf(res.json).tunnels).toHaveLength(1)
  })
})

/* ------------------- 终端外观：字体 / 光标 / 行高（issue #17） ------------------- */

describe('/config 的终端外观：字体栈 / 光标 / 行高', () => {
  /*
   * 现场：这几项此前只有 client.js 的硬编码值，用户改不了；想改只能改构建产物，插件一升级
   * 就被 npm 包整包替换。做成配置后的不变量与 D91 同一条——**POST 的值必须原样出现在快照里**，
   * 否则卡片保存成功、外观却没变（静默）。
   */
  it('往返：字体栈 / 光标形态 / 行高 / 字号 / 闪烁都落到快照里', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'POST', {
      terminalFontFamily: 'MesloLGL Nerd Font Mono, Sarasa Term SC Nerd',
      terminalFontSize: 15,
      terminalCursorStyle: 'block',
      terminalCursorBlink: false,
      terminalLineHeight: 1,
    })
    expect(res.status, String(res.json.error ?? '')).toBe(200)
    expect(configOf(res.json)).toMatchObject({
      terminalFontFamily: '"MesloLGL Nerd Font Mono", "Sarasa Term SC Nerd"',
      terminalFontSize: 15,
      terminalCursorStyle: 'block',
      terminalCursorBlink: false,
      terminalLineHeight: 1,
    })
    const again = await h.callPath(CONFIG_PATH, 'GET')
    expect(configOf(again.json)).toMatchObject({ terminalCursorStyle: 'block', terminalLineHeight: 1 })
  })

  it('字体名逐个补双引号：数字开头 / 带空格的名字不会让整条 font-family 失效', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'POST', { terminalFontFamily: '3270 Nerd Font, monospace' })
    expect(res.status, String(res.json.error ?? '')).toBe(200)
    // monospace 是 CSS 通用族，不能加引号
    expect(configOf(res.json).terminalFontFamily).toBe('"3270 Nerd Font", monospace')
  })

  it('字体栈允许清空：空串 = 回到内置栈（不能「填上就删不掉」）', async () => {
    const h = mount({ terminalFontFamily: 'Meslo' })
    const res = await h.callPath(CONFIG_PATH, 'POST', { terminalFontFamily: '' })
    expect(res.status, String(res.json.error ?? '')).toBe(200)
    expect(configOf(res.json).terminalFontFamily).toBe('')
  })

  it('越界或未知值被点名拒绝（不是静默夹回边界）', async () => {
    const h = mount()
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ terminalFontSize: 64 }, 'terminalFontSize'],
      [{ terminalFontSize: 4 }, 'terminalFontSize'],
      [{ terminalCursorStyle: 'blink' }, 'terminalCursorStyle'],
      [{ terminalLineHeight: 3 }, 'terminalLineHeight'],
      [{ terminalCursorBlink: 'yes' }, 'terminalCursorBlink'],
      [{ sidebarHostAlign: 'yes' }, 'sidebarHostAlign'],
      [{ terminalFontFamily: 42 }, 'terminalFontFamily'],
    ]
    for (const [patch, key] of cases) {
      const res = await h.callPath(CONFIG_PATH, 'POST', patch)
      expect(res.status, key).toBe(400)
      expect(String(res.json.error), key).toContain(key)
    }
  })

  it('侧栏对齐开关往返（默认关，开着保存后仍是开着）', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'POST', { sidebarHostAlign: true })
    expect(res.status, String(res.json.error ?? '')).toBe(200)
    expect(configOf(res.json).sidebarHostAlign).toBe(true)
  })
})

/* ---------------- 启动行为（0.40.0 / issue #29） ---------------- */

describe('/config 的下载通道（0.41.4）：downloadMode / downloadDir', () => {
  /*
   * 这两项决定「大文件下到哪」：`downloadMode` 显式选浏览器通道时要真的生效，`downloadDir`
   * 是宿主直传的落点覆盖。判错一次的后果是用户以为改了、文件却下到别处（静默）。
   */
  it('默认：auto + 空覆盖，解析后是宿主 ~/Downloads', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'GET')
    const cfg = configOf(res.json)
    expect(cfg.downloadMode).toBe('auto')
    expect(cfg.downloadDir).toBe('')
    expect(String(cfg.downloadDirResolved)).toMatch(/[\\/]Downloads$/)
  })

  it('往返：mode=browser 与目录覆盖都落到快照（且解析值是绝对路径）', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'POST', { downloadMode: 'browser', downloadDir: '~/dsh-downloads' })
    expect(res.status, String(res.json.error ?? '')).toBe(200)
    const cfg = configOf(res.json)
    expect(cfg.downloadMode).toBe('browser')
    expect(cfg.downloadDir).toBe('~/dsh-downloads')
    expect(String(cfg.downloadDirResolved)).toMatch(/[\\/]dsh-downloads$/)
    expect(String(cfg.downloadDirResolved).startsWith('~')).toBe(false)
  })

  it('清空目录覆盖 = 回到宿主默认（空串是真实意图，不是「不修改」）', async () => {
    const h = mount({ downloadDir: '/tmp/custom-downloads' })
    const res = await h.callPath(CONFIG_PATH, 'POST', { downloadDir: '' })
    expect(res.status, String(res.json.error ?? '')).toBe(200)
    const cfg = configOf(res.json)
    expect(cfg.downloadDir).toBe('')
    expect(String(cfg.downloadDirResolved)).toMatch(/[\\/]Downloads$/)
  })

  it('传输完成提醒（0.41.6）：默认开，关掉后真的关掉', async () => {
    const on = mount()
    const first = await on.callPath(CONFIG_PATH, 'GET')
    expect(configOf(first.json).notifyOnTransferDone).toBe(true)
    const off = await on.callPath(CONFIG_PATH, 'POST', { notifyOnTransferDone: false })
    expect(off.status, String(off.json.error ?? '')).toBe(200)
    expect(configOf(off.json).notifyOnTransferDone).toBe(false)
    const back = await on.callPath(CONFIG_PATH, 'POST', { notifyOnTransferDone: true })
    expect(configOf(back.json).notifyOnTransferDone).toBe(true)
  })

  it('未知 mode / 相对目录被点名拒绝（不是静默夹回去）', async () => {
    const h = mount()
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ downloadMode: 'host' }, 'downloadMode'],
      [{ downloadDir: 'relative/path' }, 'downloadDir'],
      [{ downloadDir: 42 }, 'downloadDir'],
    ]
    for (const [patch, key] of cases) {
      const res = await h.callPath(CONFIG_PATH, 'POST', patch)
      expect(res.status, key).toBe(400)
      expect(String(res.json.error), key).toContain(key)
    }
  })
})

describe('/config 的 startup：默认 local，三档都原样往返', () => {
  /*
   * 宿主**只存不解析**：`book:` 前缀 / 裸条目名 / 条目是否存在都由客户端判
   * （`client-src/startup-intent.js`）。所以这里钉的是「原值存得下、读得回、清得掉」，
   * 以及默认值必须还是 local——老用户升级后不许静默变行为。
   */
  it('缺省就是 local（升级后行为不变）', async () => {
    const h = mount()
    expect(configOf((await h.callPath(CONFIG_PATH, 'GET')).json).startup).toBe('local')
  })

  it('ask / book:<条目名> / 裸条目名 三种写法都能存下来并读回', async () => {
    const h = mount()
    for (const value of ['ask', 'book:kb-target', 'kb-target']) {
      const res = await h.callPath(CONFIG_PATH, 'POST', { startup: value })
      expect(res.status, value).toBe(200)
      expect(configOf(res.json).startup, value).toBe(value)
      expect(configOf((await h.callPath(CONFIG_PATH, 'GET')).json).startup, value).toBe(value)
    }
  })

  it('空串 = 回到默认 local（「清空」是真实意图，不是静默不修改）', async () => {
    const h = mount({ startup: 'ask' })
    expect(configOf((await h.callPath(CONFIG_PATH, 'GET')).json).startup).toBe('ask')
    const res = await h.callPath(CONFIG_PATH, 'POST', { startup: '   ' })
    expect(res.status, String(res.json.error ?? '')).toBe(200)
    expect(configOf(res.json).startup).toBe('local')
  })

  it('非字符串被点名拒绝（不是静默回落）', async () => {
    const h = mount()
    const res = await h.callPath(CONFIG_PATH, 'POST', { startup: 42 })
    expect(res.status).toBe(400)
    expect(String(res.json.error)).toContain('startup')
  })

  /*
   * 启动合并那条路径（`stored.startup` → `stateRef`）：它**刻意不套「非默认值才覆盖」**的启发式。
   * `local` 是用户会显式选回来的值——基础层写着 ask、卡片改回「本机终端」时，若把它当成
   * 「没存过」跳过，用户就会卡在 ask 上（本仓最忌讳的「配了没反应」）。
   */
  it('设置层的 local 压过基础层的 ask（不能把显式 local 当成「没存过」）', async () => {
    const h = mount({ startup: 'ask' }, { startup: 'local' })
    expect(configOf((await h.callPath(CONFIG_PATH, 'GET')).json).startup).toBe('local')
  })

  it('反向：基础层缺省 + 设置层 ask 就是 ask', async () => {
    const h = mount({}, { startup: 'ask' })
    expect(configOf((await h.callPath(CONFIG_PATH, 'GET')).json).startup).toBe('ask')
  })
})
