#!/usr/bin/env node
/**
 * 真宿主验收（仓库级）：能力开关的授权阶梯 + 代理命令文案 + 真浏览器渲染。
 *
 * **两种用法**：本地手工跑（`pnpm live-smoke`，本机没装 DSH 时 SKIP），以及 CI / 发布闸里的
 * **挂载车道**（`ci.yml` 的 `mount-smoke` job，形态 `--bootstrap --strict --render
 * --chrome-arg --no-sandbox`）。2026-10-03 之前它只是本地门槛；政策变更的理由见
 * [docs/conventions.md § 挂载车道](../docs/conventions.md#真机脚本与-ci-接线)。
 *
 * ## 为什么要有这个脚本
 *
 * `pnpm test` 用的是**假 ctx + 假 settings**，`preview.mjs` 用的是**没有宿主的静态夹具**。
 * 两者都测不到下面这一类：
 *   - 真 DSH 的 settings 存储 / loader 有没有按我们以为的方式把值交下来；
 *   - profile 组合后插件**到底挂没挂上**、HTTP 路由是不是真的在；
 *   - 真 spawn 的时序（tty D66 就是这么被挖出来的：探针结算后被后到的事件覆写结果）；
 *   - 浏览器真正加载的那份 `client.js` 里有没有新键。
 *
 * 2026-09-26 第一次真机验收（手工）就是靠它抓到 **tty D66**——所以把它固化成脚本，让
 * [RELEASING.md](../RELEASING.md) 的发布门槛 #3「动了运行行为的改动，真实装进 DSH 跑一遍」
 * 变成一条命令，而不是一段记忆。
 *
 * ## 它怎么保证不动你的东西
 *
 * - **不碰你的 profile**：从你已有的某个「link 到本仓」的 profile 复制两份到
 *   `~/.dsh/profiles/live-smoke-<pid>-{a,b}`（每个实例一份——共用会让 A 的降权写盘污染 B
 *   的断言，第一次跑就撞上），跑完删掉。**不能换 `DSH_HOME` 来隔离**：profile 里的
 *   node_modules 是指向本仓的**相对**符号链接，挪到别处就全断、插件被整批跳过（实测过）；
 * - 起的是**独立端口**的宿主实例（`--port` 现选空闲口），不碰你正在用的那些；
 * - 复制来的 profile 里，docker 的 `allowMutations` / `allowExec` 会被**改成 true**——
 *   这正是要验的东西：「配置里写着 true，但宿主没授权 → 有效值仍是 false」；
 * - **授权落点也隔离**（kit D12）：带外授权（就地提权那两个按钮写下的记录）是**持久**的，
 *   落在 `<DSH home>/dsh-kit/`。不隔离时，「无授权实例」在**用过提权卡片**的机器上会继承那份
 *   授权——2026-09-27 实测：A 段 9 条断言全红，而红的理由是「它其实已授权」，与产品行为无关。
 *   所以两个实例都用一次性 profile 里的 `.kit-home` 当 `DSH_KIT_HOME`，与你的 `dsh-kit/`
 *   完全两个目录（你那份只被读一眼用来打印条数，不被写）；
 * - 需要本机装了 DSH（`dsh` 在 PATH 上，或 `--dsh <path>`）。没装就 **SKIP**（退出 0），
 *   加 `--strict` 则视为失败（CI/发布流水里想强制时用）；
 * - 机器上**没有**「link 到本仓」的 profile 时（干净 CI 腿 / VM / 新克隆都是这样），默认 SKIP；
 *   加 `--bootstrap` 会**现场造一个**一次性模板 profile 再来跑（[live-profile.mjs](./live-profile.mjs)：
 *   从 dsh 自带的 `web` 模板初始化 + link 本仓的 docker/tty + 自证插件真进了阵容），跑完连它
 *   一起删。所以干净环境上一条命令就能连宿主一起验：`node scripts/live-host-smoke.mjs --bootstrap --strict`。
 *
 * ## 断言什么（两个实例：A 无授权 / B 带授权环境变量）
 *
 * | # | 场景 | 期望 |
 * |---|---|---|
 * | A1 | 配置里 `allowMutations/allowExec: true`、无授权 | 快照 `false` / `*Granted: false` |
 * | A2 | `POST /config {allowMutations:true}` | 400，文案点名 `DSH_DOCKER_ALLOW_MUTATIONS` 与「重启宿主」 |
 * | A3 | `POST /config {allowExec:true}` | 400，点名 `DSH_DOCKER_ALLOW_EXEC` |
 * | A4 | 降权 `POST {allowMutations:false}` | 200（紧急刹车不依赖授权） |
 * | A1b | 播种的本地目标（`live-smoke-local`） | 出现在快照里（验收只碰本机） |
 * | A5 | agent 工具清单 | 只有只读工具，没有 `docker_action` / `docker_exec` |
 * | A5b/A5c | 绕开工具直接打 `/action`、`/exec` | 403，文案点名对应环境变量 |
 * | A6 | tty：`POST {allowProxyCommand:true}` | 400，点名 `DSH_TTY_ALLOW_PROXY_COMMAND` |
 * | A7 | 试连带 `proxyCommand`（显式 password 认证） | `proxy.active:false` + 「未获宿主授权」，且**不拨号** |
 * | A7b | 缺省认证（agent）+ 本机无 ssh-agent | 仍报**闸门**，不是「需要 SSH_AUTH_SOCK」（顺序缺陷回归） |
 * | B1 | 带授权启动 | `*Granted: true`；`allowExec` 按配置生效为 true |
 * | B2 | `POST {allowMutations:true}` | 200，有效值 true |
 * | B3 | agent 工具清单 | 多出 `docker_action` / `docker_image_*` / `docker_exec` |
 * | B3b | 授权后打 `/action` | 受控 CLI 替身收到精确 argv，返回本实例标记，不访问 daemon |
 * | B4 | tty：打开 `allowProxyCommand` | 200 |
 * | B5 | 真跑一条必然失败的代理命令 | 文案带子进程 stderr（tty D66 的回归） |
 * | B6 | 浏览器加载的那份 client.js | 含 `allowProxyCommandGranted` / `hint.proxyCommandNotGranted` / `allowMutationsGranted` |
 *
 * 加 `--render` 还会在 B 实例上叠一层**真浏览器**验收（C 段）：
 *
 * | # | 场景 | 期望 |
 * |---|---|---|
 * | C1 | 无头浏览器带 token 打开宿主 | 界面真的渲染出内容（有可见文本 + 有插件请求） |
 * | C2 | 本仓插件的 `client.js` | 在真浏览器里**被请求**（`performance` 现算，抠出所有 @hyzyn 段） |
 * | C3 | 加载期间 | 无未捕获异常（模块解析失败 / 引用不存在的 API 在这里现形） |
 * | C4 | 插件自己的子请求 | 无 4xx/5xx（宿主自身的失败请求是环境噪音，忽略） |
 * | C5 | 控制台 | 无插件相关的 error 级输出 |
 *
 * **为什么 C 段不可省**：B6 取的是宿主送出的**字节**、断言的是字符串在里面——那证明不了
 * 「浏览器能把它跑起来」。而用户遇到的失败恰恰是「字节对、界面白屏」。
 *
 * 用法：
 *   node scripts/live-host-smoke.mjs [--dsh <path>] [--from <profile>] [--bootstrap] [--strict]
 *                                    [--keep] [--restart] [--expect-kit <逗号分隔的包名后缀>]
 *                                    [--render] [--chrome <path>] [--chrome-arg <arg>…]
 *   （等价入口：`pnpm live-smoke`；带渲染的 CI 形态见 ci.yml 的 `mount-smoke` job）
 *
 * `--chrome-arg --no-sandbox`：受限环境（DSH 文件沙箱 / CI 容器）里 Chrome **自己的** sandbox
 * 起不来，必须显式关掉，否则 CDP 只会报超时（说不清是 sandbox 还是别的）。
 *
 * 退出码：全 PASS → 0；任一 FAIL → 1；没装 DSH / 没扫到 link profile → 0（打印 SKIP），
 * 加 `--strict` 则算失败；**显式 `--from <name>` 却不合格 → 1**（用户点名了它，跳过等于假装验过）；
 * **显式 `--render` 却找不到浏览器 → 1**（同上）。
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Chrome } from './chrome-cdp.mjs'
import { describeChromeSearch, findChrome } from './chrome-path.mjs'
import { findDsh } from './dsh-exec.mjs'
import { bootstrapLinkProfile, copyProfileTree, dumpSmokeProfile, seedSmokePatch, smokeParsers } from './live-profile.mjs'
import {
  CONTAINER, checkLayer, deniedBeforeExecution, dockerStateMatches, executedAction, hasLocalTarget,
  makeDockerFixture, toolsMatch, uniqueRow,
} from './live-smoke-checks.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dshHome = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
const profilesDir = path.join(dshHome, 'profiles')
/**
 * 拿来当代理命令的桥（`ssh -W %h:%p` 的原语）。
 *
 * 用它而不是系统 ssh / nc：CI 与本机都不保证有那两个，而这是本仓自带的、十几行的等价物；
 * 也让「真 spawn 一个子进程、它的 stdio 就是 SSH 传输」这件事在验收里被真的跑一遍。
 */
const bridgePath = path.join(repoRoot, 'packages', 'tty', 'scripts', 'lib', 'proxy-bridge.mjs')
/**
 * 播种进 profile 的**本地** docker 目标名（kind: local）。
 *
 * 为什么必须自己播一个：源 profile 里的目标可能全是 SSH 主机——`/action` 会先解析目标、再判能力门，
 * 拿一个不存在的名字去试只会得到「未知目标」（而不是我们要验的 403）；而拿 SSH 目标去试，
 * 授权那一半会**真的去连别人的机器**（慢，而且不该在验收里发生）。
 */
const LIVE_TARGET = 'live-smoke-local'

/* ------------------------------- 参数 ------------------------------- */

const argv = process.argv.slice(2)
const flag = (name) => argv.includes(name)
const value = (name) => {
  const i = argv.indexOf(name)
  return i === -1 ? undefined : argv[i + 1]
}
const strict = flag('--strict')
const keep = flag('--keep')
const bootstrap = flag('--bootstrap')
const expectedKit = value('--expect-kit')?.split(',')
if ((flag('--from') && !/^[\w][\w.-]*$/.test(value('--from') ?? ''))
  || (flag('--expect-kit') && (!flag('--from') || bootstrap || !expectedKit?.every((id) => /^[a-z][a-z-]*$/.test(id))))) {
  throw new Error('--from 需要明确的模板名；--expect-kit 必须与 --from 单独使用，禁止 bootstrap 回退')
}
// 外层决定隔离根目录。包括模板准备阶段在内，禁止继承活动 profile 或能力授权。
for (const key of Object.keys(process.env)) {
  if (/^DSH_(?:PROFILE(?:_DIR)?|KIT_HOME|(?:DOCKER|TTY)_ALLOW_.*)$/i.test(key)) delete process.env[key]
}
/**
 * `--render`：在 B 段（带授权实例）上再叠一层**无头浏览器渲染**验收。
 *
 * 为什么复用 B 而不是另起一个宿主：B 已经起好、已经换好了 cookie——渲染要的正是这两样。
 * 另起一个实例只会多一份启动开销与一处失败点。
 *
 * 为什么需要它：本脚本原有的 18 条断言全是**打 HTTP 接口**（B6 也只是把宿主送出的
 * `client.js` 字节取回来看字符串包含）。那能证明「字节对」，证明不了「浏览器能把它跑起来」
 * ——模块解析失败 / 引用不存在的 API / 挂载即抛错这些，只有真浏览器打开界面才看得见。
 */
const render = flag('--render')
/** 额外传给 Chrome 的参数（可重复；受限环境需要 `--chrome-arg --no-sandbox`）。 */
const chromeArgs = []
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--chrome-arg' && argv[i + 1] !== undefined) chromeArgs.push(argv[i + 1])
}

/* ------------------------------ 断言框架 ------------------------------ */

const results = []
function pass(name) {
  results.push(['PASS', name])
  console.log(`  ✔ PASS  ${name}`)
}
function fail(name, detail) {
  results.push(['FAIL', name, detail])
  console.log(`  ✘ FAIL  ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
function check(name, ok, detail) {
  if (ok) pass(name)
  else fail(name, detail)
}

/* ------------------------------ 工具函数 ------------------------------ */

/** 让 OS 给一个空闲端口（拿完就关，紧接着被宿主占用）。 */
async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
  })
}

/**
 * 找一个「link 到本仓」的 profile 当模板。
 *
 * 判据是**它的 package.json 里至少一个 @hyzyn/* 是指向本仓 packages/ 的 link:**——否则复制
 * 出来验的是 npm 上的旧版本，本脚本的结论会假绿（这正是最容易骗过自己的地方）。
 *
 * **没有 profiles/ 目录本身不是错误**（DSH 装了但从没起过任何 profile 的干净机器就是这样；
 * 隔离的 DSH_HOME 更是必然如此）——那只是「扫不到模板」，由调用方决定 SKIP 还是 `--bootstrap`。
 */
function pickSourceProfile(preferred) {
  const wanted = preferred ?? value('--from')
  let names
  if (wanted === undefined) {
    if (!fs.existsSync(profilesDir)) return null
    names = ['test', ...fs.readdirSync(profilesDir).filter((n) => n !== 'test')]
  } else {
    names = [wanted]
  }
  for (const name of names) {
    const pkgPath = path.join(profilesDir, name, 'package.json')
    if (!fs.existsSync(pkgPath)) continue
    let deps = {}
    try {
      deps = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).dependencies ?? {}
    } catch {
      continue
    }
    const linked = Object.entries(deps).filter(([dep, spec]) =>
      /^@hyzyn\/dsh-[a-z-]+$/.test(dep) && typeof spec === 'string' && spec.startsWith('link:'))
    if (linked.length === 0) continue
    const repoLinked = linked.filter(([dep, spec]) =>
      path.resolve(path.dirname(pkgPath), spec.slice('link:'.length)) === path.join(repoRoot, 'packages', dep.slice('@hyzyn/dsh-'.length)))
    if (repoLinked.length === 0) continue
    return { name, deps, repoLinked: repoLinked.map(([dep]) => dep) }
  }
  return null
}

/**
 * 复制 profile（保留相对符号链接——它们靠「与源 profile 同深度」成立）。
 *
 * 走 `copyProfileTree` 而不是 `fs.cpSync`，原因见那个函数的注释（Windows 上 cpSync 会把
 * junction 展开成 124MB 的真副本，插件随即 import 失败）。
 */
function copyProfile(sourceName, destName) {
  const from = path.join(profilesDir, sourceName)
  const to = path.join(profilesDir, destName)
  if (fs.existsSync(to)) throw new Error(`临时 profile 已存在，拒绝覆盖：${to}（换个 PID 或先手动删掉）`)
  if (!fs.lstatSync(from).isDirectory()) throw new Error('拒绝通过链接复制 profile 根目录')
  for (const name of ['profile.runtime.json', 'package.json', 'cordis.patch.yml', 'cordis.yml']) {
    const stat = fs.lstatSync(path.join(from, name), { throwIfNoEntry: false })
    if (stat && !stat.isFile()) throw new Error(`拒绝非普通配置文件：${name}`)
  }
  copyProfileTree(from, to)
  return to
}

/**
 * 给复制出来的 profile 播种：
 *   - `profile.runtime.json` 的端口改成现选的空闲口（宿主也显式传 `--port`，这里只是不留旧值）；
 *   - `package.json` 改个名（免得日志里看起来像在动源 profile）；
 *   - **把 docker 的 `allowMutations` / `allowExec` 改成 true**——本脚本要验的正是
 *     「配置里写着 true，但宿主没授权时有效值仍是 false」。
 */
function seedProfile(profileDir, port, fixture) {
  const patchPath = path.join(profileDir, 'cordis.patch.yml')
  const { changed } = seedSmokePatch(patchPath, {
    target: LIVE_TARGET, dockerBin: fixture.dockerBin, loadPatches: smokeParsers(dsh).loadPatches,
  })
  console.log(`[${path.basename(profileDir)}] profile 播种回读通过 changed=${changed}`)
  const runtime = path.join(profileDir, 'profile.runtime.json')
  if (fs.existsSync(runtime)) fs.writeFileSync(runtime, JSON.stringify({ port }, null, 2))
  const pkgPath = path.join(profileDir, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  pkg.name = 'dsh-profile-live-smoke'
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2))
}

/** 起一个宿主实例（独立端口、可选环境变量授权），返回句柄。 */
async function startHost({ profileName, grants, dropEnv = [], restart = false }) {
  const port = await freePort()
  const base = `http://127.0.0.1:${String(port)}`
  let output = ''
  /*
   * `dropEnv`：让某些环境在前置条件上**可复现**。目前只为一个用途——宿主 A 不带
   * `SSH_AUTH_SOCK` 起，于是「本机没有 ssh-agent」在任何机器上都成立（macOS 开发机本机有
   * agent，A7b 那条顺序断言在它上面永远走不到要验的分支）。
   */
  const env = { ...process.env, ...grants }
  for (const key of dropEnv) delete env[key]
  /*
   * 授权落点隔离（kit D12）：带外授权是**持久**的，落在 `<DSH home>/dsh-kit/`。不隔离的话，
   * 「无授权实例」在**用过提权卡片**的机器上会继承那份授权——2026-09-27 实测：A 段 9 条断言
   * 全红，红的理由却是「它其实已授权」，与产品行为无关。那正是最坏的一类闸门：恒红且理由错。
   *
   * 放在 profile 目录里（`.kit-home`）：它随一次性 profile 一起被删，不引入第二处清理路径；
   * 也**不动** `DSH_HOME`（profile 里的 node_modules 是相对符号链接，换 DSH_HOME 会整批失联）。
   */
  const kitHome = path.join(profilesDir, profileName, '.kit-home')
  if (!restart) fs.mkdirSync(kitHome, { mode: 0o700 })
  env.DSH_KIT_HOME = kitHome
  const fixture = fixtures.get(profileName)
  const granted = grants.DSH_DOCKER_ALLOW_MUTATIONS === '1'
  const expected = { target: LIVE_TARGET, dockerBin: fixture.dockerBin, mutations: !restart || granted, proxy: restart && granted }
  const phase = `${profileName}/${restart ? 'restart' : 'initial'}`
  const patch = path.join(profilesDir, profileName, 'cordis.patch.yml')
  const rows = smokeParsers(dsh).loadPatches(patch)
  const composed = dumpSmokeProfile(dsh, profileName, fixture.cwd, env)
  const kit = composed.filter((row) => row.name?.startsWith('@hyzyn/dsh-') && !row.disabled).map((row) => row.name).sort()
  if (expectedKit && kit.join() !== requiredPackages.join()) throw new Error(`${phase}：宿主组合的插件清单与指定模板不符`)
  for (const [label, layer] of [['patch', rows], ['dump', composed]]) {
    const docker = uniqueRow(layer, 'id', 'docker')
    const tty = uniqueRow(layer, 'id', 'tty')
    if (layer === composed && (docker.name !== '@hyzyn/dsh-docker' || tty.name !== '@hyzyn/dsh-tty')) {
      throw new Error(`${phase}：Docker/TTY 组合入口不符`)
    }
    console.log(`[${phase}] ${label}`, JSON.stringify(checkLayer(label, docker.config, tty.config, expected)))
  }
  console.log(`[${phase}] kit=${kit.join(',')} cwd=${fixture.cwd} grants=${kitHome}`)
  const child = spawn(dsh.binary, [...dsh.argv0, '--profile', profileName, '--no-open', '--port', String(port)], {
    cwd: fixture.cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', (chunk) => { output += chunk.toString('utf8') })
  child.stderr.on('data', (chunk) => { output += chunk.toString('utf8') })
  const handle = { child, port, base, log: () => output, cookie: '', kitHome, token: '', phase, granted, expected, fixture, patch }
  hosts.push(handle) // 就绪超时或握手失败也必须能回收，只管自己 spawn 的孩子。
  handle.closed = new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal })))
  child.once('error', (error) => { handle.startError = error })

  // 就绪：日志里出现带 token 的 URL（DSH 的浏览器信任需要它换 cookie）
  const tokenUrl = await waitFor(() => {
    if (handle.startError) throw handle.startError
    if (child.exitCode !== null) throw new Error(`${phase}：宿主提前退出 ${child.exitCode}`)
    const m = /http:\/\/127\.0\.0\.1:\d+\/\?token=([A-Za-z0-9_-]+)/.exec(handle.log())
    return m === null || !m[0].startsWith(`${base}/`) ? null : { url: m[0], token: m[1] }
  }, 30_000, '宿主未在 30s 内打印带 token 的 URL（启动失败？日志见下）')
  /*
   * 把 token 留在句柄上：`--render` 那一段要**用带 token 的 URL 打开**（那就是用户在浏览器里
   * 点开的地址，cookie 由这一跳种下），而不是拿 B 段换来的 cookie 手工注入——手工注入会绕开
   * 「带 token 首访」这条真实路径。
   */
  handle.token = tokenUrl.token
  // 换 cookie：DSH 把「浏览器信任」绑在一次带 token 的访问上
  const authRes = await fetch(tokenUrl.url, { redirect: 'manual' })
  const setCookie = authRes.headers.getSetCookie?.() ?? []
  handle.cookie = setCookie.map((line) => line.split(';')[0]).join('; ')
  await waitFor(async () => {
    const res = await request(handle, '/', { raw: true })
    return res.status === 200 ? true : null
  }, 20_000, '宿主已起但页面不返回 200（启动未完成？）')
  return handle
}

async function waitFor(probe, timeoutMs, errorMessage) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await probe()
    if (value) return value
    if (Date.now() > deadline) throw new Error(errorMessage)
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
}

/** 打宿主的一次请求（自动带上 cookie 与同源证明头）。 */
async function request(host, pathname, options = {}) {
  const headers = {
    cookie: host.cookie,
    'sec-fetch-site': 'same-origin',
    origin: host.base,
    ...(options.headers ?? {}),
  }
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(host.base + pathname, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  })
  if (options.raw === true) return res
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    json = undefined
  }
  return { status: res.status, text, json }
}

async function stopHost(host) {
  if (host.stopped) return
  host.child.kill('SIGTERM')
  const timer = setTimeout(() => host.child.kill('SIGKILL'), 10_000)
  const { code, signal } = await host.closed
  clearTimeout(timer)
  host.stopped = true
  console.log(`[${host.phase}] exit=${code} signal=${signal}`)
  if (signal === 'SIGKILL' || (code !== 0 && signal !== 'SIGTERM')) fail(`${host.phase} 宿主异常退出`)
}

/* ------------------------------- 主流程 ------------------------------- */

/**
 * 本次运行**自己建的** profile 目录（模板 profile + 两份拷贝）——删除只走这个列表，
 * 绝不按前缀扫 `profiles/`（那会把别人的 `live-smoke-*` 一起删掉）。
 */
const profileDirs = []
const hosts = []
const fixtures = new Map()

const dsh = findDsh({ explicit: value('--dsh') })
if (dsh === null) {
  console.log('[live-host-smoke] SKIP：本机 PATH 上没有 dsh（本脚本验的是真宿主，只在装了 DSH 的机器上有意义）。')
  console.log('                  装了之后重跑；想让它在这种情况下也失败，加 --strict。')
  process.exit(strict ? 1 : 0)
}

let source = pickSourceProfile()
if (source === null && bootstrap && value('--from') === undefined) {
  /*
   * `--bootstrap`：干净机器（CI 腿 / VM / 新克隆）上唯一缺的就是「link 到本仓」的 profile。
   * 现场造一个当模板——它和两份拷贝一样属于本次运行，跑完一起删。
   */
  console.log('[live-host-smoke] --bootstrap：本机没有「link 到本仓」的 profile，现场造一个模板 profile。')
  try {
    const made = bootstrapLinkProfile({
      dsh,
      profilesDir,
      repoRoot,
      target: LIVE_TARGET,
      log: (line) => console.log(`[live-host-smoke] ${line}`),
    })
    profileDirs.push(made.dir)
    source = { name: made.name, repoLinked: made.mounted.map((pkg) => `@hyzyn/dsh-${pkg}`) }
  } catch (error) {
    console.log(`[live-host-smoke] FAIL：--bootstrap 失败 —— ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
if (source === null) {
  const asked = value('--from')
  /*
   * 显式 `--from <name>` 却不合格 → **失败**（不是跳过）：用户明确点名了一个 profile，
   * 这时「静默跳过」会让人以为验过了。默认扫描（没点名）才只 SKIP。
   */
  if (asked !== undefined) {
    console.log(`[live-host-smoke] FAIL：--from ${asked} 不是「link 到本仓」的 profile。`)
    console.log(`                  它的 package.json 里需要至少一个 @hyzyn/* 依赖写成 link:${path.join(repoRoot, 'packages')}/<pkg>`)
    console.log('                  否则验的是 npm 上的旧版本，结论会假绿。')
    process.exit(1)
  }
  console.log('[live-host-smoke] SKIP：没找到「link 到本仓」的 profile（本仓 packages/ 至少一个 @hyzyn/* 用 link: 指过来）。')
  console.log(`                  看过的目录：${profilesDir}`)
  console.log('                  建一个：dsh plugin --profile <name> add link:' + path.join(repoRoot, 'packages/tty'))
  console.log('                  或者加 --bootstrap 让本脚本自己造一个（干净 CI 腿 / VM 上就是这么跑的）。')
  process.exit(strict ? 1 : 0)
}

const requiredPackages = (expectedKit ?? ['docker', 'tty']).map((id) => `@hyzyn/dsh-${id}`).sort()
if (!requiredPackages.every((name) => source.repoLinked.includes(name))
  || (expectedKit && [...source.repoLinked].sort().join() !== requiredPackages.join())) {
  throw new Error('指定模板与实际 link 插件不符，拒绝回退')
}
const profileName = `live-smoke-${String(process.pid)}`
/**
 * **每个实例一份 profile 拷贝**。
 *
 * 为什么不能共用一份：验收里 A 那一半会 `POST {allowMutations:false}`（降权）与
 * `{allowProxyCommand:true}`——这些是**真写盘**的，共用 profile 时 B 启动读到的就是 A 改过的值，
 * B 的断言会莫名其妙地失败（第一次跑就撞上：B 的启动注册里没有 `docker_action`）。
 */
const grants = {
  DSH_DOCKER_ALLOW_MUTATIONS: '1',
  DSH_DOCKER_ALLOW_EXEC: '1',
  DSH_TTY_ALLOW_PROXY_COMMAND: '1',
}

console.log(`[live-host-smoke] dsh=${dsh.label}`)
console.log(`[live-host-smoke] 模板 profile=${source.name}（link 到本仓：${source.repoLinked.join(', ')}）`)
console.log(`[live-host-smoke] 一次性 profile=${profileName}（${keep ? '--keep 已指定，保留' : '跑完删除，不碰你的 profile'}）`)
/*
 * 把你的授权文件**念一遍**再跑（只读）。这一行是给「A 段为什么能是无授权实例」留的现场：
 * 你机器上明明有 N 条持久授权，而 A 依然报 `*Granted: false` —— 那句话本身就证明了
 * 隔离生效（kit D12）。
 */
{
  const yours = path.join(dshHome, 'dsh-kit', 'capability-grants.json')
  let count = '读不到（还没授权过）'
  try {
    const parsed = JSON.parse(fs.readFileSync(yours, 'utf8'))
    count = `${String(Object.keys(parsed.grants ?? {}).length)} 条记录`
  } catch {
    /* 不存在 / 坏文件都按「读不到」打印：这条只是日志 */
  }
  console.log(`[live-host-smoke] 外层授权文件（${count}）——两实例各自使用 profile 里的 .kit-home`)
}

/** 建一份一次性 profile 拷贝（各自独立，跑完统一删）。 */
async function makeProfile(suffix) {
  const name = `${profileName}-${suffix}`
  const dir = copyProfile(source.name, name)
  profileDirs.push(dir)
  for (const pkg of requiredPackages) {
    const installed = fs.realpathSync(path.join(dir, 'node_modules', pkg))
    const local = fs.realpathSync(path.join(repoRoot, 'packages', pkg.slice('@hyzyn/dsh-'.length)))
    if (installed !== local) throw new Error(`${pkg} 实际链接未指向本仓`)
  }
  const fixture = makeDockerFixture(dir)
  fixtures.set(name, fixture)
  seedProfile(dir, await freePort(), fixture)
  return name
}
try {
  const nameA = await makeProfile('a')
  const nameB = await makeProfile('b')
  const hostA = await startHost({ profileName: nameA, grants: {}, dropEnv: ['SSH_AUTH_SOCK'] })
  const hostB = await startHost({ profileName: nameB, grants })
  // 两份启动快照必须先封存。settings/describe 是只读 RPC；任何配置写入都在此屏障之后。
  await captureStartup(hostA)
  await captureStartup(hostB)
  console.log('[live-host-smoke] A/B 初始快照就绪，开始配置写入')
  await assertUngranted(hostA)
  await assertGranted(hostB)

  // ---- 实例 B 上的无头渲染（--render）：证明界面真能在浏览器里跑起来 ----
  if (render) await assertRendered(hostB)
  if (flag('--restart')) {
    await Promise.all([stopHost(hostA), stopHost(hostB)])
    const patches = [hostA, hostB].map((host) => fs.readFileSync(host.patch))
    // 不再拷贝、播种或调用配置写接口。
    const againA = await startHost({ profileName: nameA, grants: {}, dropEnv: ['SSH_AUTH_SOCK'], restart: true })
    const againB = await startHost({ profileName: nameB, grants, restart: true })
    for (const [index, host] of [againA, againB].entries()) {
      await captureStartup(host)
      await stopHost(host)
      if (!fs.readFileSync(host.patch).equals(patches[index])) throw new Error(`${host.phase} 重启前后补丁字节不同`)
      console.log(`[${host.phase}] 重启回读及补丁字节核对通过`)
    }
  }
} catch (error) {
  fail('脚本自身执行', error instanceof Error ? error.message : String(error))
} finally {
  await Promise.all(hosts.map(stopHost))
  for (const dir of profileDirs) {
    if (keep) {
      console.log(`\n[live-host-smoke] --keep：保留 ${dir}`)
      continue
    }
    fs.rmSync(dir, { recursive: true, force: true })
    console.log(`\n[live-host-smoke] 已删除一次性 profile：${path.basename(dir)}`)
  }
}

const failed = results.filter(([kind]) => kind === 'FAIL').length
/*
 * 有 FAIL 就把两个宿主的日志尾部打出来。
 *
 * 「路由 404 / 工具没注册 / client.js 是空的」这类失败，**全部线索都在宿主日志里**
 * （插件是 import 失败、被兼容性闸门跳过、还是 apply 抛错），而断言本身只会说「404」。
 * Windows 真机第一次跑就是这么白跑一轮的——补上之后同一轮就能看出原因。日志在进程被杀之后
 * 仍留在 `host.log()` 里（是我们在管道上累积的字符串），所以这一步放在 finally 之后。
 */
if (failed > 0) {
  for (const host of hosts) {
    const text = host.log()
    console.log(`\n---- ${host.base} 宿主日志（${String(text.length)}B）尾部 ----`)
    console.log(text.split('\n').filter((line) => !/token|cookie|authorization|password|api[_-]?key/i.test(line)).slice(-30).join('\n'))
  }
}
console.log(failed === 0
  ? `\nlive-host-smoke: 全部 PASS（${String(results.length)} 条断言）`
  : `\nlive-host-smoke: ${String(failed)} 个 FAIL（共 ${String(results.length)} 条断言）`)
process.exit(failed === 0 ? 0 : 1)

/* ------------------------------ 断言实现 ------------------------------ */

/** 读宿主 Settings.describe 的 resolved value，而非从插件快照反推配置。 */
async function readSettings(host) {
  const rpcId = randomUUID()
  const method = 'settings/describe'
  const response = await request(host, `/api/${method}`, {
    method: 'POST', body: { type: 'client-request', rpcId, method, payload: { args: {} } },
  })
  const result = response.json?.result
  if (response.status !== 200 || response.json?.rpcId !== rpcId || !result?.ok || !Array.isArray(result.value?.namespaces)) {
    throw new Error(`${host.phase} settings.describe 失败 HTTP ${response.status} (${result?.error?.code ?? '响应格式不符'})`)
  }
  const entries = result.value.namespaces
  return checkLayer('settings', uniqueRow(entries, 'ns', 'docker').value, uniqueRow(entries, 'ns', 'tty').value, host.expected)
}

function dockerSummary(dc) {
  return {
    targets: dc.targets?.length, local: hasLocalTarget(dc, LIVE_TARGET),
    allowMutationsConfigured: dc.allowMutationsConfigured, allowMutationsGranted: dc.allowMutationsGranted,
    allowMutationsGrantSource: dc.allowMutationsGrantSource, allowMutations: dc.allowMutations,
    allowExecConfigured: dc.allowExecConfigured, allowExecGranted: dc.allowExecGranted,
    allowExecGrantSource: dc.allowExecGrantSource, allowExec: dc.allowExec,
    tools: dc.toolsRegistered,
  }
}

async function captureStartup(host) {
  const { phase, granted, expected } = host
  const docker = await request(host, '/api/dsh-docker/config')
  const tty = await request(host, '/api/dsh-tty/config')
  const dc = docker.json?.config ?? {}
  const tc = tty.json?.config ?? {}
  const tools = await waitForTools(host, (list) => toolsMatch(list, granted))
  console.log(`[${phase}] HTTP ${docker.status}/${tty.status}`, JSON.stringify({ ...dockerSummary(dc),
    allowProxyCommand: tc.allowProxyCommand, allowProxyCommandGranted: tc.allowProxyCommandGranted,
    allowProxyCommandGrantSource: tc.allowProxyCommandGrantSource, startupTools: tools }))
  console.log(`[${phase}] settings`, JSON.stringify(await readSettings(host)))
  if (docker.status !== 200 || tty.status !== 200 || dc.enabled !== true || dc.dockerBin !== expected.dockerBin
    || !hasLocalTarget(dc, LIVE_TARGET) || !dockerStateMatches(dc, granted, expected.mutations)
    || tc.allowProxyCommand !== expected.proxy || tc.allowProxyCommandGranted !== granted
    || tc.allowProxyCommandGrantSource !== (granted ? 'env' : null)
    || !toolsMatch(tools, granted) || !toolsMatch(dc.toolsRegistered, granted)) {
    throw new Error(`${phase}：运行时能力、目标、工具或授权来源不符，拒绝继续写配置`)
  }
  host.initial = { dc, tc, tools }
}

/** A：无授权。配置里写着 true，但一切都必须打不开、且文案要说清怎么授权。 */
async function assertUngranted(host) {
  const { dc, tc, tools } = host.initial
  check('A1 配置里 true 但无授权 → 有效值仍 false 且 *Granted=false',
    dockerStateMatches(dc, false), JSON.stringify(dockerSummary(dc)))

  check('A1b 播种的本地目标出现在快照里（否则后面的门控断言会落到「未知目标」上）',
    hasLocalTarget(dc, LIVE_TARGET), JSON.stringify(dockerSummary(dc)))

  const postMutations = await request(host, '/api/dsh-docker/config', { method: 'POST', body: { allowMutations: true } })
  check('A2 无授权时 HTTP 提权 allowMutations → 400 且点名环境变量与「重启宿主」',
    postMutations.status === 400
      && String(postMutations.json?.error).includes('DSH_DOCKER_ALLOW_MUTATIONS')
      && String(postMutations.json?.error).includes('重启宿主'),
    `${String(postMutations.status)} ${String(postMutations.json?.error).slice(0, 120)}`)

  const postExec = await request(host, '/api/dsh-docker/config', { method: 'POST', body: { allowExec: true } })
  check('A3 无授权时 HTTP 提权 allowExec → 400 且点名 DSH_DOCKER_ALLOW_EXEC',
    postExec.status === 400 && String(postExec.json?.error).includes('DSH_DOCKER_ALLOW_EXEC'),
    `${String(postExec.status)} ${String(postExec.json?.error).slice(0, 120)}`)

  const lower = await request(host, '/api/dsh-docker/config', { method: 'POST', body: { allowMutations: false } })
  const lowered = lower.json?.config ?? {}
  console.log(`[A4] HTTP ${lower.status}`, JSON.stringify(dockerSummary(lowered)))
  check('A4 降权不需要授权 → 200', lower.status === 200 && dockerStateMatches(lowered, false, false),
    `${String(lower.status)} ${String(lower.json?.error ?? '')}`)

  check('A5 无授权时启动及降权后均为完整只读工具集',
    toolsMatch(tools, false) && toolsMatch(lowered.toolsRegistered, false) && toolsMatch(registeredDockerTools(host), false),
    tools.join(', '))
  if (lowered.dockerBin !== host.fixture.dockerBin || !hasLocalTarget(lowered, LIVE_TARGET)) throw new Error('A4 后执行目标不安全')

  /*
   * A5b/A5c：**行为**断言（不依赖日志）。日志只能说明「注册了什么」，而这里要证明的是
   * 「即使有人绕开工具直接打路由，门也拦得住」。容器名用不存在的，动作本身无害。
   */
  const action = await request(host, '/api/dsh-docker/action', {
    method: 'POST',
    body: { target: LIVE_TARGET, action: 'start', id: CONTAINER },
  })
  check('A5b 无授权时直接打 /action → 403 且点名环境变量',
    deniedBeforeExecution(action, 'DSH_DOCKER_ALLOW_MUTATIONS', host.fixture.calls()),
    `${String(action.status)} ${String(action.json?.error).slice(0, 120)}`)

  const exec = await request(host, '/api/dsh-docker/exec', {
    method: 'POST',
    body: { target: LIVE_TARGET, id: CONTAINER, command: 'true' },
  })
  check('A5c 无授权时直接打 /exec → 403 且点名 DSH_DOCKER_ALLOW_EXEC',
    deniedBeforeExecution(exec, 'DSH_DOCKER_ALLOW_EXEC', host.fixture.calls()),
    `${String(exec.status)} ${String(exec.json?.error).slice(0, 120)}`)

  console.log(`[A5b/A5c] /action=${action.status} /exec=${exec.status} CLI=${host.fixture.calls().length}`)
  const postProxy = await request(host, '/api/dsh-tty/config', { method: 'POST', body: { allowProxyCommand: true } })
  check('A6 tty：无授权时 HTTP 提权 allowProxyCommand → 400 且点名 DSH_TTY_ALLOW_PROXY_COMMAND',
    tc.allowProxyCommandGranted === false && postProxy.status === 400
      && String(postProxy.json?.error).includes('DSH_TTY_ALLOW_PROXY_COMMAND'),
    `${String(postProxy.status)} ${String(postProxy.json?.error).slice(0, 120)}`)

  const proxyCommand = '"' + process.execPath + '" "' + bridgePath + '" %h %p'
  /*
   * A7：认证方式**显式写成 password**。
   *
   * 不写的话路由会把 `auth` 缺省成 `agent`（`index.ts` 的探针分支），而 agent 预检在本机没有
   * ssh-agent 时会**先**返回——那样这条断言在 macOS（本机有 agent）是绿的、在 Windows / 干净
   * CI 上是红的，测的东西也悄悄变成了「agent 预检」。显式 password 让它只测代理命令闸门。
   */
  const probe = await request(host, '/api/dsh-tty/probe', {
    method: 'POST',
    body: { host: '203.0.113.7', username: 'u', auth: 'password', password: 'x', proxyCommand },
  })
  const pr = probe.json?.result ?? {}
  check('A7 试连带代理命令 → 阶段 0 返回「未获宿主授权」（且 tcp 预检没跑）',
    probe.status === 200 && pr.proxy?.active === false && String(pr.proxy?.error).includes('未获宿主授权')
      && pr.tcp?.ok === false && pr.tcp.ms === 0 && pr.tcp.error === pr.proxy.error
      && String(pr.auth?.error).includes('未获宿主授权'),
    JSON.stringify({ status: probe.status, proxy: pr.proxy, auth: pr.auth, tcp: pr.tcp }))

  /*
   * A7b：**不写 auth**（路由缺省成 agent）+ 本机没有 ssh-agent（宿主 A 就是不带 SSH_AUTH_SOCK 起的）。
   *
   * 这一条钉的是 Windows 真机挖出来的顺序缺陷：原来 agent 预检排在代理命令闸门**之前**，于是
   * 三件事同时成立时（配了代理命令 + 没授权 + 本机没 agent）用户只看到「需要 SSH_AUTH_SOCK」——
   * 去把 agent 修好再点一次，才看到真正挡路的那道门。macOS 开发机看不出来：本机有 agent。
   */
  const probeAgent = await request(host, '/api/dsh-tty/probe', {
    method: 'POST',
    body: { host: '203.0.113.7', username: 'u', proxyCommand },
  })
  const pa = probeAgent.json?.result ?? {}
  check('A7b 缺省认证（agent）+ 本机无 ssh-agent → 仍报闸门，而不是「需要 SSH_AUTH_SOCK」',
    probeAgent.status === 200 && pa.proxy?.active === false && String(pa.proxy?.error).includes('未获宿主授权')
      && pa.auth?.error === pa.proxy.error && !String(pa.auth?.error).includes('SSH_AUTH_SOCK'),
    JSON.stringify({ status: probeAgent.status, proxy: pa.proxy, auth: pa.auth, tcp: pa.tcp }))
}

/** B：带宿主侧授权。开关能开、工具会注册、真跑起来的命令失败时文案要带 stderr。 */
async function assertGranted(host) {
  const { dc, tools } = host.initial
  check('B1 授权后 *Granted=true，且配置里的 allowMutations/allowExec:true 都按原样生效',
    dockerStateMatches(dc, true) && hasLocalTarget(dc, LIVE_TARGET), JSON.stringify(dockerSummary(dc)))

  const postMutations = await request(host, '/api/dsh-docker/config', { method: 'POST', body: { allowMutations: true } })
  const updated = postMutations.json?.config ?? {}
  console.log(`[B2] HTTP ${postMutations.status}`, JSON.stringify(dockerSummary(updated)))
  check('B2 授权后 HTTP 打开 allowMutations → 200 且有效值 true',
    postMutations.status === 200 && dockerStateMatches(updated, true),
    `${String(postMutations.status)} ${JSON.stringify(postMutations.json?.config?.allowMutations)}`)

  check('B3 启动及 B2 写后均有完整工具集（含 docker_action / docker_exec / 镜像三件套）',
    toolsMatch(tools, true) && toolsMatch(updated.toolsRegistered, true) && toolsMatch(registeredDockerTools(host), true),
    tools.join(', '))

  if (updated.dockerBin !== host.fixture.dockerBin || !hasLocalTarget(updated, LIVE_TARGET)
    || host.fixture.calls().length !== 0) throw new Error('B2 后目标、CLI 或调用记录异常，停止执行')
  const action = await request(host, '/api/dsh-docker/action', {
    method: 'POST',
    body: { target: LIVE_TARGET, action: 'start', id: CONTAINER },
  })
  console.log(`[B3b] HTTP ${action.status} CLI=${JSON.stringify(host.fixture.calls())}`)
  check('B3b 授权后 /action → 200，CLI 精确执行一次且响应标记匹配',
    executedAction(action, host.fixture.marker, host.fixture.calls()),
    `${String(action.status)} ${String(action.json?.error ?? '').slice(0, 120)}`)

  const postProxy = await request(host, '/api/dsh-tty/config', { method: 'POST', body: { allowProxyCommand: true } })
  check('B4 授权后 HTTP 打开 allowProxyCommand → 200',
    postProxy.status === 200 && postProxy.json?.config?.allowProxyCommand === true,
    `${String(postProxy.status)} ${String(postProxy.json?.error ?? '')}`)

  /*
   * B5：真跑一条**必然失败**的代理命令（桥指向没人监听的端口）。
   * 这一条是 tty D66 的回归：真机上 ssh2 会连报两条错，若不守住「第一次结算即定稿」，
   * 用户看到的会是「连接已关闭（服务端主动断开）」——而真相（ECONNREFUSED）就在子进程 stderr 里。
   */
  const probe = await request(host, '/api/dsh-tty/probe', {
    method: 'POST',
    body: {
      host: '127.0.0.1',
      port: 9,
      username: 'u',
      auth: 'password',
      password: 'x',
      proxyCommand: '"' + process.execPath + '" "' + bridgePath + '" %h %p',
    },
  })
  const pr = probe.json?.result ?? {}
  const authError = String(pr.auth?.error ?? '')
  check('B5 真跑失败的代理命令 → 文案带子进程 stderr（tty D66 回归）',
    pr.proxy?.active === true && pr.tcp?.skipped === true && authError.includes('ECONNREFUSED'),
    authError.slice(0, 160))

  // B6：浏览器真正加载的那份 client.js（不是本仓产物，是宿主正在服务的字节）
  const bundle = await fetchClientBundle(host)
  check('B6 宿主服务的 client.js 含新键（授权状态 / 未授权提示）',
    bundle.includes('allowProxyCommandGranted')
      && bundle.includes('hint.proxyCommandNotGranted')
      && bundle.includes('allowMutationsGranted'),
    bundle === null ? '没能取到 bundle' : 'bundle=' + String(bundle.length) + 'B')
}

/**
 * 等「docker 的工具注册清单」满足条件，返回最后一次读到的清单。
 *
 * 两处必须等：① 启动早期注册日志还没打印；② **重注册**的日志行与触发它的 HTTP 响应走不同
 * 通道（响应先到是常态）。等不到时把最后读到的清单交回去——由调用方断言并给出可读的详情，
 * 而不是在这里抛错。
 */
async function waitForTools(host, predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs
  let last = registeredDockerTools(host)
  for (;;) {
    last = registeredDockerTools(host)
    if (predicate(last)) return last
    if (Date.now() > deadline) return last
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

/**
 * 从启动日志里读 agent 工具注册清单（docker 那一条）——**取最后一条**。
 *
 * 为什么不能取第一条：docker 会注册两次（settings 还没解析时先按默认值注册一次只读工具，
 * settings 就绪 / 配置变更后再按有效值注册一次）。取第一条的话，「授权后变更工具会注册」
 * 会被那条**默认值**的注册判成失败——第一次跑这个脚本就踩了（B3）。
 */
function registeredDockerTools(host) {
  const matches = [...host.log().matchAll(/\[dsh-docker\] agent tools registered \(([^)]*)\)/g)]
  const last = matches.at(-1)
  return last === undefined ? [] : last[1].split(',').map((s) => s.trim()).filter((s) => s !== '')
}

/**
 * 取宿主**正在服务**的 tty client.js 字节（验证客户端半体真被送达浏览器）。
 */
async function fetchClientBundle(host) {
  const page = await request(host, '/', { raw: true })
  const html = await page.text()
  const href = /href="(plugins\/\?\?[^"]*dsh-tty\/client\.js[^"]*)"/.exec(html)
  if (href === null) return ''
  const url = href[1].replaceAll('&amp;', '&')
  const res = await fetch(`${host.base}/${url}`, { headers: { cookie: host.cookie, 'sec-fetch-site': 'same-origin', origin: host.base } })
  return res.ok ? await res.text() : ''
}

/**
 * C 段：**真浏览器**里的启动断言（`--render`）。
 *
 * 为什么不能只靠 B6：B6 取的是宿主送出的**字节**，断言的是「字符串在里面」。而用户遇到的
 * 失败恰恰是「字节对、浏览器跑不起来」——模块解析失败（import 路径错）、引用了不存在的 API、
 * 挂载即抛错、插件 bundle 根本没被请求。这些只有真浏览器打开界面才看得见。
 *
 * 断言刻意分成「界面起来了」与「**我们的 bundle 真被加载了**」两层：前者任何宿主都能过，
 * 只有后者能证明本仓构建的 client.js 在浏览器里是可执行的。第二层用
 * `performance.getEntriesByType('resource')` 现算，不是看宿主日志。
 *
 * 找不到浏览器时**不是跳过**：渲染是显式 `--render` 要求的，这时静默退 0 就成了
 * 「假装验过」（与 `--from` 点名却不合格同一条规矩）。
 */
async function assertRendered(host) {
  const chromePath = findChrome({ explicit: value('--chrome') })
  if (chromePath === null) {
    fail('C0 无头渲染：本机没有可用的 Chrome / Chromium', describeChromeSearch())
    return
  }

  let chrome
  try {
    chrome = await Chrome.launch({ path: chromePath, extraArgs: chromeArgs })
  } catch (error) {
    fail('C0 无头渲染：Chrome 起不来（CDP 端点没响应）', error instanceof Error ? error.message : String(error))
    return
  }

  console.log(`\n[C] 无头渲染 ${chromePath}（CDP :${String(chrome.port)}）\n`)
  try {
    await chrome.attachToPage()
    await chrome.send('Runtime.enable')
    await chrome.send('Log.enable')
    await chrome.send('Network.enable')
    await chrome.send('Page.enable')

    const exceptions = []
    const consoleErrors = []
    const failedRequests = []
    chrome.on('Runtime.exceptionThrown', (params) => {
      exceptions.push(params.exceptionDetails?.exception?.description ?? JSON.stringify(params.exceptionDetails))
    })
    chrome.on('Runtime.consoleAPICalled', (params) => {
      if (params.type !== 'error' && params.type !== 'assert') return
      consoleErrors.push((params.args ?? []).map((arg) => arg.description ?? arg.value ?? arg.type).join(' '))
    })
    chrome.on('Log.entryAdded', (params) => {
      if (params.entry?.level === 'error') consoleErrors.push(`[log] ${String(params.entry.text)}`)
    })
    chrome.on('Network.responseReceived', (params) => {
      if ((params.response?.status ?? 0) >= 400) failedRequests.push(`${String(params.response?.status)} ${String(params.response?.url)}`)
    })

    /*
     * 直接用带 token 的 URL 打开：那就是用户在浏览器里点开的那个地址，cookie 由这一跳种下。
     * 不走 `host.cookie` 手工注入——那会绕开「带 token 的首访」这条真实路径（B 段已经用它
     * 换过 cookie，说明宿主确实会给）。
     */
    await chrome.send('Page.navigate', { url: `${host.base}/?token=${String(host.token)}` })

    // 就绪 = **真的渲染出内容**（只看 bodyChildren 会在页面还没画出来时就往下走）
    const deadline = Date.now() + 45_000
    let state = {}
    let ready = false
    while (Date.now() < deadline) {
      state = await chrome.evaluate(`(() => {
        const body = document.body
        const resources = performance.getEntriesByType('resource').map((entry) => entry.name)
        return {
          title: document.title,
          bodyChildren: body === null ? 0 : body.children.length,
          textLength: body === null ? 0 : (body.innerText ?? '').length,
          pluginRequests: resources.filter((name) => name.includes('/plugins/')).length,
        }
      })()`)
      if (state.bodyChildren > 0 && state.pluginRequests > 0 && state.textLength > 80) {
        ready = true
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    check(
      'C1 无头浏览器打开宿主页面：界面真的渲染出内容',
      ready,
      `title=${JSON.stringify(state.title)} bodyChildren=${String(state.bodyChildren)} 可见文本 ${String(state.textLength)} 字符 插件请求 ${String(state.pluginRequests)} 条`,
    )

    /*
     * 第二层（**这条才是 --render 的存在理由**）：本仓插件的 client.js 在真浏览器里被请求
     * 且**执行完成**。请求数由 performance 现算；`__dshRenderLoaded` 由 bundle 自己注册时写入，
     * 所以它同时证明了「网络取到了」与「代码跑到了」。
     */
    const bundleState = await chrome.evaluate(`(() => {
      const names = performance.getEntriesByType('resource').map((entry) => entry.name)
      const ours = new Set()
      for (const name of names) {
        // client 模块是合并请求送来的：/plugins/??a/client.js,b/client.js —— 要抠出**所有**段
        for (const match of name.matchAll(/@hyzyn(?:%2F|\\/)([a-z-]+)/g)) ours.add(match[1])
      }
      return {
        ours: [...ours].sort(),
        pluginRequests: names.filter((name) => name.includes('/plugins/')).length,
        totalRequests: names.length,
      }
    })()`)
    check(
      'C2 本仓插件的客户端 bundle 在真浏览器里被真的加载了',
      bundleState.ours.length > 0,
      `${String(bundleState.ours.length)} 个 @hyzyn bundle：${JSON.stringify(bundleState.ours)}（${String(bundleState.pluginRequests)} 条 /plugins/ 请求 / 共 ${String(bundleState.totalRequests)} 条资源）`,
    )

    check(
      'C3 加载期间没有未捕获异常（模块解析 / 引用不存在的 API 会在这里现形）',
      exceptions.length === 0,
      exceptions.length === 0 ? '0 条' : exceptions.slice(0, 3).join('\n      '),
    )

    /*
     * 只把**插件自己**发起的失败请求算进门禁：宿主自身的接口（如 /api/changes.summary）在
     * 会话跨版本时会 404，那是环境噪音，不该让插件回归变红（与 verify-client-ui 同一口径）。
     */
    const isPluginRequest = (url) => url.includes('/plugins/') || url.includes('/api/dsh-')
    const pluginFailures = failedRequests.filter((item) => isPluginRequest(item))
    const foreignFailures = failedRequests.filter((item) => !isPluginRequest(item))
    check(
      'C4 插件自己的子请求没有 4xx/5xx',
      pluginFailures.length === 0,
      pluginFailures.length === 0
        ? `0 条（宿主自身 ${String(foreignFailures.length)} 条失败请求已忽略）`
        : pluginFailures.slice(0, 6).join('\n      '),
    )

    const pluginConsoleErrors = consoleErrors.filter(
      (text) => !/Failed to load resource/.test(text) || pluginFailures.length > 0,
    )
    check(
      'C5 控制台没有插件相关的 error 级输出',
      pluginConsoleErrors.length === 0,
      pluginConsoleErrors.length === 0 ? '0 条' : pluginConsoleErrors.slice(0, 5).join('\n      '),
    )
  } catch (error) {
    fail('C6 渲染断言自身执行', error instanceof Error ? error.message : String(error))
  } finally {
    chrome.close()
  }
}
