/**
 * 客户端半体（浏览器 UI）验证：用**已装的 Chrome + CDP** 驱动，零新增依赖。
 *
 * > ✅ **2026-09-30 已按当前宿主形状修好**（当日「分诊 → 复跑 → 修复」，`--mode full` 实测
 * > **18 PASS / 1 WARN / 0 FAIL**）。断言链的四处旧口径换成了 DOM dump 出来的新形状：
 * >   ① 行按**短名或全包名**（`@hyzyn/dsh-<id>`）找——行文案现在是 `@hyzyn/dsh-codegraph`；
 * >   ② 配置卡片认**内联**的 `[data-plugin-config="true"]`（包详情页内），不再找早已消失的
 * >      `button[aria-label="配置 <行 id>"]` 与 `[data-plugin-row-detail]`；控件数 / 文本长度
 * >      两个下限**沿用原来的 `> 0` / `> 40`**（实测最小是 prompt：5 控件 / 64 字符）；
 * >   ③ 行注册改用 `[data-plugin-row="include:<行 id>"]` 核（8/8 命中）；
 * >   ④ 侧边栏项同时认 `<button>` 与 `[role=button]`（「终端」现在是后者）；
 * >   ⑤ UI12 不再假设设置面板是文档里第一个 `[role=dialog]`（引导弹窗会抢），并在开设置前
 * >      关掉「添加一个 API Key」引导弹窗。
 * > UI11 现在是 **WARN 而不是 FAIL**：沙箱里 `posix_openpt` 被拒（见
 * > [docs/agent-real-test.md § 三条硬约束 ②](../docs/agent-real-test.md)），而 xterm 本身已初始化
 * > ——环境限制不该记成代码回归，原文照抄进详情。
 *
 * 为什么不需要 Windows 真机：客户端半体是纯浏览器 JS，与宿主平台无关；它消费的
 * `/api/dsh-*` 契约已经在真 Windows 上验过（131 PASS）。所以这里对着本机 macOS 的
 * `test` profile（link 到仓库、端口 3082）驱动即可 —— 验的是同一份客户端代码。
 *
 * 驱动方式：Node 22 自带 `fetch` 与全局 `WebSocket`，直接讲 DevTools 协议，
 * 不引入 puppeteer / playwright。Chrome 用系统已装的那份。
 *
 * 模式：
 *   --mode boot   启动 → 带 token 导航 → 收控制台错误/异常 → 断言「宿主下发的每个本仓 client bundle
 *                 （期望集取自 boot graph 的 entries，现算，不写死个数）都真的被加载了」
 *                 → 截图（默认）
 *   --mode eval   在页面里跑一段 JS 并打印结果（探索 UI 结构用）
 *   --mode shot   只截一张图
 *
 * 用法：
 *   node scripts/verify-client-ui.mjs --url http://127.0.0.1:3082 --token <t> \
 *        --report /tmp/ui.json --shot-dir /tmp/ui-shots
 *   node scripts/verify-client-ui.mjs --mode eval --expr "document.title"
 *
 * 受限环境（文件沙箱 / CI 容器）加 `--chrome-arg --no-sandbox`，否则 Chrome 起不来、
 * `Runtime.enable` 只会报超时。
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Chrome } from './chrome-cdp.mjs'
import { describeChromeSearch, findChrome } from './chrome-path.mjs'

const argv = process.argv.slice(2)
const flag = (name) => {
  const index = argv.indexOf(name)
  return index === -1 ? undefined : argv[index + 1]
}
const baseUrl = flag('--url') ?? 'http://127.0.0.1:3082'
const token = flag('--token')
const mode = flag('--mode') ?? 'boot'
const expr = flag('--expr')
const reportPath = flag('--report')
const shotDir = flag('--shot-dir')
/*
 * 浏览器路径：显式 `--chrome` > `CHROME_PATH` / `CHROME_BIN` > 平台候选表（见 chrome-path.mjs）。
 * 2026-10-03 之前这里写死 macOS 的 App 路径，Linux / Windows 上必然指不到可执行文件。
 */
const chromePath = findChrome({ explicit: flag('--chrome') })
if (chromePath === null) {
  console.error(`找不到 Chrome / Chromium。${describeChromeSearch()}`)
  process.exit(1)
}
const debugPort = Number(flag('--debug-port') ?? 9222 + Math.floor(Math.random() * 500))
/**
 * 额外传给 Chrome 的参数（可重复）。
 *
 * 为什么需要：受限环境（DSH 文件沙箱、多数 CI 容器）里 Chrome **自己的** sandbox 起不来，
 * 必须 `--no-sandbox` 才连得上 CDP——否则 `Runtime.enable` 会一直挂到 30s 超时，
 * 而报错只说「超时」，完全指不到「是 sandbox 起不来」。
 * 刻意**不做成默认**：那会削弱所有调用方的浏览器隔离；需要的人显式传。
 */
const chromeArgs = []
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--chrome-arg' && argv[i + 1] !== undefined) chromeArgs.push(argv[i + 1])
}

const results = []
const record = (name, ok, detail) => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '\n      ' + detail : ''}`)
}
const warn = (name, detail) => {
  results.push({ name, ok: true, detail, warned: true })
  console.log(`WARN  ${name}\n      ${detail}`)
}

/* ------------------------------------------------------------------ *
 * 启动
 * ------------------------------------------------------------------ */

const chrome = await Chrome.launch({ path: chromePath, port: debugPort, extraArgs: chromeArgs })
console.log(`# Chrome ${String(chrome.version.Browser)} / CDP :${String(chrome.port)}`)

const consoleErrors = []
const exceptions = []
const failedRequests = []
let crashed
try {
  await chrome.attachToPage()
  await chrome.send('Runtime.enable')
  await chrome.send('Log.enable')
  await chrome.send('Network.enable')
  await chrome.send('Page.enable')
  chrome.on('Runtime.consoleAPICalled', (params) => {
    if (params.type !== 'error' && params.type !== 'assert') return
    const text = (params.args ?? []).map((arg) => arg.description ?? arg.value ?? arg.type).join(' ')
    consoleErrors.push(text)
  })
  chrome.on('Runtime.exceptionThrown', (params) => {
    exceptions.push(params.exceptionDetails?.exception?.description ?? JSON.stringify(params.exceptionDetails))
  })
  chrome.on('Log.entryAdded', (params) => {
    if (params.entry?.level === 'error') consoleErrors.push(`[log] ${String(params.entry.text)}`)
  })
  chrome.on('Network.responseReceived', (params) => {
    if ((params.response?.status ?? 0) >= 400) failedRequests.push(`${String(params.response?.status)} ${String(params.response?.url)}`)
  })

  if (mode === 'eval') {
    if (expr === undefined) throw new Error('--mode eval 需要 --expr')
    await chrome.send('Page.navigate', { url: `${baseUrl}/?token=${String(token)}` })
    await new Promise((resolve) => setTimeout(resolve, 4000))
    const value = await chrome.evaluate(expr)
    console.log(JSON.stringify(value, null, 2))
  } else if (mode === 'shot') {
    await chrome.send('Page.navigate', { url: `${baseUrl}/?token=${String(token)}` })
    await new Promise((resolve) => setTimeout(resolve, 5000))
    const file = join(shotDir ?? tmpdir(), `shell-${String(Date.now())}.png`)
    mkdirSync(shotDir ?? tmpdir(), { recursive: true })
    console.log(`# 截图：${await chrome.screenshot(file)}`)
  } else {
    /* ---------------- mode = boot ---------------- */
    await chrome.send('Page.navigate', { url: `${baseUrl}/?token=${String(token)}` })

    // 等应用壳起来：DSH 的入口会挂一个根节点并预载 client 模块
    const deadline = Date.now() + 45_000
    let ready = false
    let bootState = {}
    while (Date.now() < deadline) {
      bootState = await chrome.evaluate(`(() => {
        const resources = performance.getEntriesByType('resource').map((entry) => entry.name)
        const plugins = resources.filter((name) => name.includes('/plugins/'))
        const body = document.body
        return {
          title: document.title,
          bodyChildren: body === null ? 0 : body.children.length,
          textLength: body === null ? 0 : (body.innerText ?? '').length,
          pluginRequests: plugins.length,
          hasBoot: typeof window.__DSH_BOOT__ !== 'undefined',
        }
      })()`)
      // 就绪 = **真的渲染出内容**（早先只看 bodyChildren>0，页面还没画出来就往下走，
      // 于是 UI1 报「可见文本 0 字符」、UI2 数出 0 个 bundle）
      if (bootState.bodyChildren > 0 && bootState.pluginRequests > 0 && bootState.textLength > 80) {
        ready = true
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
    }

    record(
      'UI1 应用壳加载：带 token 打开后页面真的渲染出内容',
      ready && bootState.textLength > 20,
      `title=${JSON.stringify(bootState.title)} bodyChildren=${String(bootState.bodyChildren)} 可见文本 ${String(bootState.textLength)} 字符 插件请求 ${String(bootState.pluginRequests)} 条`,
    )

    /*
     * UI2 的期望集**现算**，不写死数字。
     *
     * 旧版判据是 `ours.length >= 9`，而 2026-11-18 时本仓有 **11 个**客户端半体——阈值
     * 落后于实际，于是「某两个包的 bundle 根本没被宿主下发」也能过。反过来把 11 写死也不行：
     * 这个脚本要对**任意 profile** 跑（老 profile 可能只装 9 个），写死会让「装得少」变成红。
     *
     * 正确的来源是宿主自己：`globalThis.__DSH_BOOT__.entries` 就是它下发给浏览器、**要求加载**的
     * 全部模块（本仓的与官方的都在里头）。拿它的 `@hyzyn/*` 子集当期望集，与实际加载到的比对
     * ——「宿主说要加载的，浏览器真的加载了」，两边都现算。
     */
    const bundleReport = await chrome.evaluate(`(() => {
      const names = performance.getEntriesByType('resource').map((entry) => entry.name)
      // client 模块是**一个合并请求**送来的：/plugins/??a/client.js,b/client.js&rev=…
      // 所以要从每条 URL 里把**所有** @hyzyn 段都抠出来（早先只 exec 第一个匹配，
      // 于是 9 个只数出 1 个）。
      const ours = new Set()
      for (const name of names) {
        // 取成 dsh-<短名>：URL 里是 @hyzyn/dsh-codegraph/client.js，与 boot graph 的 id 同形，
        // 直接可比（早先只取第二段 codegraph，与 @hyzyn/dsh-codegraph 对不上）。
        // 注意：这段是模板字符串里的代码，注释里**不能出现反引号**，会把外层模板截断。
        for (const match of name.matchAll(/@hyzyn(?:%2F|\\/)(dsh-[a-z-]+)/g)) ours.add(match[1])
      }
      // 宿主要求加载的（boot graph），只看本仓那一段
      const boot = globalThis.__DSH_BOOT__
      const entries = Array.isArray(boot?.entries) ? boot.entries : []
      // 统一成 dsh-<短名>：URL 侧抠出来的是 dsh-codegraph（包名第二段），而 boot graph 的 id
      // 是 @hyzyn/dsh-codegraph。两边都取「短名」再比——踩过一次：一边切前缀得 codegraph、
      // 另一边是 dsh-codegraph，于是 11 个全报「未加载」。（同理：注释里不许出现反引号。）
      const expected = [...new Set(entries
        .map((entry) => String(entry?.id ?? ''))
        .filter((id) => id.startsWith('@hyzyn/dsh-')))]
      const pluginUrls = names.filter((name) => name.includes('/plugins/'))
      return { ours: [...ours], expected, pluginUrls, total: names.length, bootEntries: entries.length }
    })()`)
    // 两侧都归一成 `dsh-<短名>`（boot graph 的 id 去掉 `@hyzyn/` 前缀即同形）
    const expectedSet = (Array.isArray(bundleReport.expected) ? bundleReport.expected : [])
      .map((id) => String(id).replace(/^@hyzyn\//, ''))
    const loadedSet = new Set(bundleReport.ours)
    const missingBundles = expectedSet.filter((id) => !loadedSet.has(id))
    const sortedList = (list) => (Array.isArray(list) ? [...list].sort() : [])
    record(
      'UI2 宿主下发的每个本仓客户端 bundle 都在真浏览器里被真的加载了（期望集来自 boot graph，现算）',
      // 期望集为空说明连 boot graph 都没读到——那是判据本身失效，不能当成「0 个缺失」放行
      expectedSet.length > 0 && missingBundles.length === 0,
      `宿主下发 ${String(expectedSet.length)} 个本仓 bundle，加载到 ${String(bundleReport.ours.length)} 个` +
        (sortedList(expectedSet).length === 0 ? '（⚠ 没读到 boot graph 的 entries——判据失效）' : '') +
        (missingBundles.length === 0 ? '' : `；**未加载**：${JSON.stringify(missingBundles.sort())}`) +
        `（${String(bundleReport.pluginUrls.length)} 条 /plugins/ 请求，boot entries ${String(bundleReport.bootEntries)} 条）：${JSON.stringify(sortedList(bundleReport.ours))}`,
    )

    if (shotDir !== undefined) {
      mkdirSync(shotDir, { recursive: true })
      const file = join(shotDir, 'shell.png')
      record('UI3 截图留证', true, `已写出 ${await chrome.screenshot(file)}`)
    }

    record(
      'UI4 加载期间没有未捕获异常',
      exceptions.length === 0,
      exceptions.length === 0 ? '0 条' : exceptions.slice(0, 3).join('\n      '),
    )
    // 只把**插件自己**发起的失败请求算进门禁：宿主自身的接口（如 /api/changes.summary）在
    // 会话跨版本时会 404，那是环境噪音，不该让插件回归变红。
    const isPluginRequest = (url) => url.includes('/plugins/') || url.includes('/api/dsh-')
    const pluginFailures = failedRequests.filter((item) => isPluginRequest(item))
    const foreignFailures = failedRequests.filter((item) => !isPluginRequest(item))
    // 「Failed to load resource」这类控制台噪音不带 URL，只有在本轮确有插件请求失败时才算数
    const pluginConsoleErrors = consoleErrors.filter(
      (text) => !/Failed to load resource/.test(text) || pluginFailures.length > 0,
    )
    record(
      'UI5 加载期间控制台没有 error 级输出',
      pluginConsoleErrors.length === 0,
      pluginConsoleErrors.length === 0
        ? foreignFailures.length === 0
          ? '0 条'
          : `0 条插件相关（忽略宿主自身 ${String(foreignFailures.length)} 条失败请求）`
        : pluginConsoleErrors.slice(0, 5).join('\n      '),
    )
    if (pluginFailures.length > 0) {
      record('UI6 插件的子请求全部成功（无 4xx/5xx）', false, pluginFailures.slice(0, 6).join('\n      '))
    } else if (foreignFailures.length > 0) {
      warn('UI6 插件子请求全部成功；宿主自身有失败请求（与插件无关）', foreignFailures.slice(0, 6).join('\n      '))
    } else {
      record('UI6 所有子请求都成功（无 4xx/5xx）', true, '0 条失败请求')
    }

    if (mode === 'cards' || mode === 'full') {
      /* ---------------- 点击级：侧边栏「插件」→ 逐个插件卡片 ----------------
       * DSH ≥0.1.6-alpha.2 起，插件配置从「设置 → 插件 → 插件配置」搬到了侧边栏的「插件」页
       * （ui-plugin-manager）：每个插件是一条 bundle 行。
       *
       * ⚠️ 2026-09-30 起断言链按**当前**宿主形状（DSH 0.2.0-rc.2，DOM dump 实测 8/8）重写：
       *   · 行文案是**全包名**（`@hyzyn/dsh-codegraph`），不再是插件短名；
       *   · 配置卡片由 `plugins.bundle.config` **内联渲染在包详情页**（`[data-plugin-config="true"]`）——
       *     旧的 `button[aria-label="配置 <行 id>"]` 与 `[data-plugin-row-detail]` 两级入口**已不存在**；
       *   · 该 bundle 注册的每一行以 `[data-plugin-row="include:<行 id>"]` 标在详情页上。
       * 断言链因此是：打开插件页 → 按（短名或全包名）进包详情页 → 内联卡片有控件且有文本
       * → 期望的行标记在 → 本轮无新增错误。这是**跟着界面改判据**，不是放宽：控件数与文本长度
       * 两个下限沿用原来的 `> 0` / `> 40`（实测最小值 prompt 也有 5 控件 / 64 字符）。
       */

      // 页面里注入 DOM 助手：按精确文案点按钮 + 在插件列表 / 包详情之间来回。
      await chrome.evaluate(`(() => {
        const exact = (t) => [...document.querySelectorAll('*')].filter((el) => (el.innerText ?? '').trim() === t)
        const clickExact = (t) => { const el = exact(t).pop(); if (el === undefined) return false; el.click(); return true }
        /**
         * 按精确文案点一个**可点元素**。
         *
         * 候选同时收 <button> 与 [role=button]：这一版宿主的侧边栏项（例：「终端」）是
         * div[role=button]，只查 <button> 永远点不到它（2026-09-30 实测：exact-text 候选 =
         * DIV[role=button] + SPAN，button 元素数 0 —— UI11 就是这么恒红的）。
         */
        const clickText = (t) => {
          const h = [...document.querySelectorAll('button, [role=button]')].filter((el) => (el.innerText ?? '').trim() === t)
          if (h.length === 0) return false
          h[h.length - 1].click()
          return true
        }
        const dialogText = () => {
          const dialog = document.querySelector('[role=dialog], [class*=settings]') ?? document.body
          return (dialog.innerText ?? '').replace(/\\s+/g, ' ')
        }
        const onList = () => (document.body.innerText ?? '').includes('添加插件')
        const back = () => {
          // 面包屑：列表页那层 aria-label 是「返回插件列表」，详情页那层是「返回 <包短名>」，
          // 唯一稳定的是 class 里的 crumb。两者都要认，否则会卡在详情里出不去。
          const b = document.querySelector('button[class*="crumb"]')
            ?? [...document.querySelectorAll('button')].find((el) => (el.getAttribute('aria-label') ?? '').startsWith('返回'))
          if (b === undefined || b === null) return false
          b.click()
          return true
        }
        window.__dshUi = {
          exact, clickExact, clickText, dialogText, onList, back,
          /**
           * 从已安装列表打开某个插件的**包详情页**。
           *
           * 行文案是全包名，所以短名与 @hyzyn/dsh-&lt;短名&gt; 都试。
           * @returns { opened, by }：by 是实际点中的行文案（写进断言详情，便于排查）。
           */
          openPlugin: async (id) => {
            for (let i = 0; i < 4; i += 1) {
              if (document.querySelector('[data-plugin-detail]') === null) break
              back()
              await new Promise((r) => setTimeout(r, 900))
            }
            const names = [id, '@hyzyn/dsh-' + id]
            // 0.4.1-alpha.1 起插件页的已安装列表默认只显示前 10 项，其余折叠在
            // 「展开其余 N 项」后面；找不到目标行时先点开所有折叠组再找（tty 藏在折叠里）。
            const findHits = () => [...document.querySelectorAll('button, [role=button]')]
              .filter((el) => names.includes((el.innerText ?? '').trim()))
            let hits = findHits()
            if (hits.length === 0) {
              const expands = [...document.querySelectorAll('button, [role=button]')]
                .filter((el) => (el.innerText ?? '').trim().startsWith('展开其余'))
              for (const el of expands) el.click()
              if (expands.length > 0) await new Promise((r) => setTimeout(r, 500))
              hits = findHits()
            }
            if (hits.length === 0) return { opened: false, by: null }
            const by = (hits[hits.length - 1].innerText ?? '').trim()
            hits[hits.length - 1].click()
            await new Promise((r) => setTimeout(r, 2500))
            return { opened: true, by }
          },
          /**
           * 包详情页上的**内联配置卡片**与行标记（当前宿主形状，见上面的注释）。
           *
           * **先展开折叠态的卡片再量**（2026-11-18 补）：有的卡片（loglens）默认收起，
           * 收起时只有标题与说明 —— 21 字符、2 个控件，会撞上「文本 > 40 且有控件」那条判据。
           * 那不是缺陷，是形态差异。展开一次既让判据测得到真内容，也顺带验了
           * 「这张卡片点得开」——比只量收起态的标题信息量大。
           */
          readBundleConfig: () => {
            const cfg = document.querySelector('[data-plugin-config="true"]')
            let expanded = false
            if (cfg !== null) {
              const collapsed = [...cfg.querySelectorAll('button[aria-expanded]')]
                .filter((el) => el.getAttribute('aria-expanded') === 'false')
              for (const toggle of collapsed) {
                toggle.click()
                expanded = true
              }
            }
            return {
              hasDetail: document.querySelector('[data-plugin-detail]') !== null,
              hasConfig: cfg !== null,
              expanded,
              controls: cfg === null ? 0 : cfg.querySelectorAll('input, select, textarea, button').length,
              textLength: cfg === null ? 0 : (cfg.innerText ?? '').length,
              rowMarks: [...document.querySelectorAll('[data-plugin-row]')].map((el) => el.getAttribute('data-plugin-row')),
            }
          },
        }
        return true
      })()`)

      const onPlugins = await chrome.evaluate(`(async () => {
        for (let i = 0; i < 4; i += 1) {
          if (window.__dshUi.onList()) return true
          window.__dshUi.clickText('插件')
          await new Promise((r) => setTimeout(r, 2200))
        }
        return window.__dshUi.onList()
      })()`)
      record(
        'UI7 侧边栏「插件」页可打开（DSH ≥0.1.6 的新版插件管理页）',
        onPlugins === true,
        onPlugins === true ? '已进入插件页' : '打不开插件页',
      )

      // 插件短名 → 该 bundle 行的 plugins.row.config key（= `<bundle 包名>#<行 id>`）
      //
      // **覆盖面按「谁注册了插件行」定，不按包数定**（2026-11-18 补）：此前这里只有 8 个，
      // 漏了 loglens——它 `plugins.row.config` 与 `plugins.bundle.config` 都注册
      // （`ROW_CONFIG_KEYS` 里两条），和这 8 个同形，能验、且必须验。
      // 另两个包**不该**加进来，理由不同：
      //   · `search` 不注册任何插件行（它的设置面就是侧栏入口 + 命令面板），加进来会
      //     在 `openPlugin()` 处必然返回 `opened: false` —— 那不是缺陷，是它在别的槽上；
      //   · `kit-settings` 注册的是 `settings.section`（「插件配置」页本身），
      //     由 UI12 覆盖，重复验没有新信息。
      const PLUGIN_ROWS = [
        ['codegraph', '@hyzyn/dsh-codegraph#codegraph'],
        ['docker', '@hyzyn/dsh-docker#docker'],
        ['env', '@hyzyn/dsh-env#env-manager'],
        ['loglens', '@hyzyn/dsh-loglens#loglens'],
        ['mcp', '@hyzyn/dsh-mcp#mcp-config'],
        ['profile', '@hyzyn/dsh-profile#profile-manager'],
        ['prompt', '@hyzyn/dsh-prompt#prompt-manager'],
        ['rss', '@hyzyn/dsh-rss#rss-digest'],
        ['tty', '@hyzyn/dsh-tty#tty'],
      ]
      const beforeErrors = consoleErrors.length + exceptions.length
      let configured = 0
      for (const [id, expectedKey] of PLUGIN_ROWS) {
        const before = consoleErrors.length + exceptions.length
        const opened = await chrome.evaluate(`window.__dshUi.openPlugin(${JSON.stringify(id)})`)
        if (opened?.opened !== true) {
          record(
            `UI8 插件「${id}」：包详情页可达、内联配置卡片渲染且有控件、本行注册生效、不报错`,
            false,
            '已安装列表里找不到该插件的行（短名与全包名都试过）',
          )
          continue
        }
        // 先量一遍（点开会触发 React 状态更新），再等一帧后重量——展开后的内容才是判据要看的东西
        const firstView = await chrome.evaluate('window.__dshUi.readBundleConfig()')
        let view = firstView
        if (firstView.expanded === true) {
          // 点开折叠态卡片后等重渲染一帧，再量展开后的内容
          await new Promise((resolve) => setTimeout(resolve, 400))
          view = await chrome.evaluate('window.__dshUi.readBundleConfig()')
        }
        // 行 id 沿用既有映射（`<bundle>#<行 id>`），详情页上的 `[data-plugin-row="include:<行 id>"]` 是它的现算标记
        const rowId = expectedKey.split('#')[1]
        const wantMark = `include:${rowId}`
        const newErrors = consoleErrors.length + exceptions.length - before
        const ok =
          view.hasDetail === true &&
          view.hasConfig === true &&
          view.controls > 0 &&
          view.textLength > 40 &&
          view.rowMarks.includes(wantMark) &&
          newErrors === 0
        if (ok) configured += 1
        record(
          `UI8 插件「${id}」：包详情页可达、内联配置卡片渲染且有控件、本行注册生效、不报错`,
          ok,
          `入口=${String(opened.by)} 内联卡片=${String(view.hasConfig)} 控件 ${String(view.controls)} 个 文本 ${String(view.textLength)} 字符 行标记 ${wantMark}=${String(view.rowMarks.includes(wantMark))}（实际 ${JSON.stringify(view.rowMarks)}）本次新增错误 ${String(newErrors)}`,
        )
        if (shotDir !== undefined && ok) {
          mkdirSync(shotDir, { recursive: true })
          await chrome.screenshot(join(shotDir, `plugin-${id}.png`))
        }
      }
      record(
        `UI9 全部 ${String(PLUGIN_ROWS.length)} 个注册了插件行的包，内联配置卡片都渲染出来了（plugins.bundle.config 注册生效 + 行标记都在）`,
        configured === PLUGIN_ROWS.length,
        `${String(configured)}/${String(PLUGIN_ROWS.length)} 个配置卡片可用；整轮新增错误 ${String(consoleErrors.length + exceptions.length - beforeErrors)} 条`,
      )

      /* ---------------- 侧边栏：全局搜索（search 的客户端半体） ---------------- */

      await chrome.evaluate("window.__dshUi.clickExact('关闭')")
      await new Promise((resolve) => setTimeout(resolve, 800))
      /*
       * 侧边栏入口的形状**换过一次**：早先是 `placeholder="全局搜索…"` 的只读输入框，`6f92d23af`
       * （kit 家族入口落进宿主面板导航、统一面板行规格）之后是与邻居同形的 `<button>`，
       * 带稳定标记 `data-dsh-global-search-entry`。
       *
       * 本脚本当时没跟上，于是在**任何**新宿主上都会停在 `stage: 'trigger'`——那条断言已经
       * 恒红过一轮（2026-11-18 适配 rc.4 时发现：它与宿主换版本无关，只是选择器过期）。
       * 现在**先按稳定标记找按钮**，找不到才退回老输入框口径：两种形状都真的点一下，
       * 「入口在不在、点了会不会弹面板」这条断言才继续测得住东西。
       */
      const searchResult = await chrome.evaluate(`(async () => {
        // 入口点下去才会出现 gs_palette —— 它不是就地搜索框（早先直接往里打字，什么都不会发生）。
        // 0.4.1-alpha.1 的入口按钮不再带 data-dsh-global-search-entry，改以 aria-label 暴露。
        const entry = document.querySelector('[data-dsh-global-search-entry]')
          ?? document.querySelector('button[aria-label="全局搜索"]')
        const legacyInput = [...document.querySelectorAll('input')].find((el) => (el.placeholder ?? '').includes('全局搜索') && el.offsetParent !== null)
        const trigger = entry ?? legacyInput
        if (trigger === undefined || trigger === null) return { found: false, stage: 'trigger' }
        trigger.click()
        await new Promise((resolve) => setTimeout(resolve, 1800))
        const paletteInput = document.querySelector('input.gs_input') ?? [...document.querySelectorAll('input')].find((el) => (el.placeholder ?? '').includes('搜索会话、设置与工具'))
        if (paletteInput === undefined) return { found: false, stage: 'palette' }
        paletteInput.focus()
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
        setter.call(paletteInput, 'Docker')
        paletteInput.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise((resolve) => setTimeout(resolve, 2500))
        const palette = document.querySelector('.gs_palette')
        const text = (palette?.innerText ?? '').replace(/\s+/g, ' ')
        return { found: true, stage: 'typed', text: text.slice(0, 300), hitDocker: text.includes('Docker') }
      })()`)
      record(
        'UI10 侧边栏「全局搜索」→ 命令面板：输入 Docker 后真的出结果（search 客户端半体 + /query 往返）',
        searchResult.found === true && searchResult.hitDocker === true,
        searchResult.found === false ? `没走到「${String(searchResult.stage)}」这一步` : `面板结果片段=${JSON.stringify(String(searchResult.text).slice(0, 180))}`,
      )
      if (shotDir !== undefined) await chrome.screenshot(join(shotDir, 'search-open.png'))

      /* ---------------- 侧边栏：终端面板（tty 的客户端半体 + WS + xterm） ---------------- */

      // 关掉搜索浮层再开终端
      await chrome.evaluate("window.__dshUi.clickExact('关闭') ?? document.body.click()")
      await new Promise((resolve) => setTimeout(resolve, 600))
      const terminalOpened = await chrome.evaluate(`(() => {
        // 0.4.1-alpha.1 起插件页的「内置 → 终端」也是同名可点元素；按文案取最后一个会点到
        // 内置插件行（进的是插件详情页，不是终端面板）。侧边栏入口永远在最左侧，按 left 取最左。
        const hits = [...document.querySelectorAll('button, [role=button]')]
          .filter((el) => (el.innerText ?? '').trim() === '终端' && el.offsetParent !== null)
        if (hits.length === 0) return false
        const row = hits.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0]
        row.click()
        return true
      })()`)
      /*
       * 轮询等 xterm 挂上来，而不是固定 sleep：这一版宿主先建标签页、再连 PTY，慢机器上 4s 不够
       * （2026-09-30 实测：等 9s 时 `.xterm` / `.xterm-screen` / `.xterm-helper-textarea` 全部就位）。
       */
      let terminalState = {}
      for (let i = 0; i < 12; i += 1) {
        terminalState = await chrome.evaluate(`(() => {
          const xterm = document.querySelector('.xterm')
          const text = (document.querySelector('.xterm-rows')?.innerText ?? '').replace(/\\s+/g, ' ').trim()
          return {
            xterm: xterm !== null,
            screen: document.querySelector('.xterm-screen') !== null,
            textarea: document.querySelector('.xterm-helper-textarea') !== null,
            text: text.slice(0, 200),
            // 面板自己的正文（div.tt_term 就是终端区）：PTY 被拒时错误原文在这里，而不是在 xterm 里
            panelText: (document.querySelector('.tt_term')?.innerText ?? '').replace(/\\s+/g, ' ').trim().slice(0, 200),
          }
        })()`)
        if (terminalState.xterm === true && terminalState.textarea === true) break
        await new Promise((resolve) => setTimeout(resolve, 1000))
      }
      /*
       * 沙箱里 `posix_openpt` 会被拒（见 docs/agent-real-test.md「三条硬约束 ②」），此时**前端仍然
       * 正常**：xterm 挂上来了、面板把错误原文显示给用户。这种「环境限制」记 WARN 而不是 FAIL,
       * 也不假装通过——原文照抄进详情，免得下次有人以为终端功能坏了。
       */
      const ptyBlocked = /posix_openpt|Operation not permitted/.test(terminalState.panelText ?? '')
      if (terminalOpened === true && terminalState.xterm === true && terminalState.textarea === true && ptyBlocked) {
        warn(
          'UI11 侧边栏「终端」：xterm 已初始化；PTY 被环境拒绝（沙箱限制，不是回归）',
          `xterm=${String(terminalState.xterm)} textarea=${String(terminalState.textarea)} 面板原文=${JSON.stringify(terminalState.panelText)}`,
        )
      } else {
        record(
          'UI11 侧边栏「终端」：xterm 在真浏览器里初始化完成',
          terminalOpened === true && terminalState.xterm === true && terminalState.textarea === true,
          `xterm=${String(terminalState.xterm)} screen=${String(terminalState.screen)} textarea=${String(terminalState.textarea)} 屏幕文本=${JSON.stringify(String(terminalState.text).slice(0, 80))} 面板文本=${JSON.stringify(String(terminalState.panelText).slice(0, 80))}`,
        )
      }
      if (shotDir !== undefined) await chrome.screenshot(join(shotDir, 'terminal.png'))

      /* ---------------- 设置里的一行「插件配置」（@hyzyn/dsh-kit-settings） ---------------- */

      /*
       * 先把「添加一个 API Key」引导弹窗关掉。
       *
       * 为什么要这一步：全新 profile（没有凭据）会弹这个引导，它**自己就是** `[role=dialog]`；
       * 不关它时 `document.querySelector('[role=dialog]')` 拿到的是它、不是设置弹窗 → 导航读成
       * `[]`、卡片数 0（2026-09-30 实测：那时弹窗里的按钮只有「稍后配置 / 保存并继续」）。
       * 关掉之后实测导航 5 项（含「插件配置」）、`li button` 卡片 8 张——就是这条断言要的数字。
       */
      /*
       * 引导弹窗的形态随宿主版本变过：≤0.2.1 是「添加一个 API Key」（按钮「稍后配置 /
       * 保存并继续」），0.2.2 线起全新 profile 上还会先弹一个欢迎 / 关于窗，按钮只有「继续」
       * ——它同样是 [role=dialog]，不关掉就会一直抢在设置面板前面（2026-11-05 实测：
       * 导航读成 []、卡片 0 张，而手工点掉「继续」后一切正常）。
       * 判据只认「没有设置面板导航标签的 dialog 里的那几个文案」，不碰设置面板本身。
       */
      const dismissedDialogs = await chrome.evaluate(`(async () => {
        const labels = ['稍后配置', '保存并继续', '继续', '开始使用', '知道了', '跳过', '关闭']
        let clicks = 0
        for (let round = 0; round < 4; round += 1) {
          const dialog = [...document.querySelectorAll('[role=dialog]')]
            .find((el) => el.querySelector('[class*=navLabel]') === null)
          if (dialog === undefined) break
          // 0.2.2 线起的首启窗只有「添加 API Key / 登录」两个动作，关它靠右上角 ✕ 的 aria-label。
          const hit = dialog.querySelector('button[aria-label="关闭"], button[aria-label="Close"], button[title="关闭"]')
            ?? [...dialog.querySelectorAll('button, [role=button]')]
              .find((el) => labels.includes((el.innerText ?? '').trim()))
          if (hit === undefined || hit === null) break
          hit.click()
          clicks += 1
          await new Promise((r) => setTimeout(r, 700))
        }
        return clicks
      })()`)
      if (dismissedDialogs > 0) console.log(`[verify-client-ui] 关掉 ${String(dismissedDialogs)} 层首启引导弹窗`)
      await new Promise((resolve) => setTimeout(resolve, 1200))

      const kitRow = await chrome.evaluate(`(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
        /**
         * 设置面板的定位方式**不能**假设它是文档里第一个 [role=dialog]（引导弹窗、搜索结果浮层
         * 都可能是 dialog）。改为：导航标签（[class*=navLabel]，设置面板专有）→ 它所在的
         * panel / dialog 容器。实测该类名链是
         * SPAN.navLabel → BUTTON.navCell → DIV.navList → NAV.nav → DIV.panel。
         */
        const readNav = () => [...document.querySelectorAll('[class*=navLabel]')]
          .map((el) => (el.innerText ?? '').trim())
          .filter(Boolean)
        const settingsRoot = () => {
          const label = [...document.querySelectorAll('[class*=navLabel]')].find((el) => (el.innerText ?? '').trim() === '插件配置')
          return label?.closest('[class*=panel], [role=dialog], [class*=overlay]') ?? document.querySelector('[role=dialog]') ?? document.body
        }
        const waitForSettings = async () => {
          for (let i = 0; i < 12; i += 1) {
            if (readNav().length > 0) return true
            await sleep(400)
          }
          return false
        }
        /*
         * 开设置窗：入口形态随宿主版本变过三代（与 packages/search/client.js 的
         * findSettingsDialogTrigger / findAccountMenuTrigger 同一条判据，2026-10-20 实测）：
         *   · ≤0.2.0：侧边栏底部是设置自己的触发器 button[aria-haspopup="dialog"]；
         *   · ≥0.2.1：那个单值槽被 ui-settings-account 的账号菜单占住，按钮变成
         *     aria-haspopup="menu"（可访问名「账号菜单」），设置窗是菜单里的第一项
         *     [role=menuitem]「设置 ⌥⌘,」。只查 button / [role=button] 的 clickText
         *     在这一代一个都命中不了 —— UI12 就是这么恒红的（2026-10-20 实测：
         *     导航=[] 卡片 0 张，而手工点账号菜单 →「设置」后 9 张卡片全在）。
         * 所以这里三代都试：直连触发器 → 账号菜单里的「设置」项 → 纯文本兜底。
         */
        const findMenuItem = (texts) => [...document.querySelectorAll('[role=menuitem], [role=menuitemradio]')]
          .find((el) => {
            const text = (el.textContent ?? '').replace(/\\s+/g, ' ').trim()
            return text !== '' && texts.some((label) => text.startsWith(label) || text.includes(label))
          }) ?? null
        const openSettings = async () => {
          if (readNav().length > 0) return true
          // ① 老宿主：直连触发器（也可能是菜单按钮，点开后再找菜单项）
          const direct = document.querySelector('button[aria-haspopup="dialog"]')
          if (direct !== null) {
            direct.click()
            if (await waitForSettings()) return true
          }
          // ② 新宿主（≥0.2.1）：账号菜单 →「设置」。⚠️ 菜单是**开关式**的，点两次会收起来。
          const trigger = [...document.querySelectorAll('button[aria-haspopup="menu"]')]
            .find((btn) => ['账号菜单', 'Account menu', '账户菜单'].includes((btn.getAttribute('aria-label') ?? '').trim()))
            ?? null
          if (trigger !== null) {
            const wasOpen = trigger.getAttribute('aria-expanded') === 'true'
            if (!wasOpen) trigger.click()
            const entry = await (async () => {
              for (let i = 0; i < 12; i += 1) {
                const hit = findMenuItem(['设置', 'Settings'])
                if (hit !== null) return hit
                await sleep(300)
              }
              return null
            })()
            if (entry !== null) {
              entry.click()
              if (await waitForSettings()) return true
            } else if (!wasOpen) {
              try { trigger.click() } catch { /* 收不起来不阻塞 */ }
            }
          }
          // ③ 纯文本兜底（≤0.1.5 的「设置」按钮就是普通 button）
          window.__dshUi.clickText('设置')
          return waitForSettings()
        }
        let ready = await openSettings()
        if (!ready) ready = await openSettings()
        const nav = readNav()
        const clicked = window.__dshUi.clickText('插件配置')
        await sleep(1800)
        const heads = [...settingsRoot().querySelectorAll('li button')]
          .map((el) => (el.innerText ?? '').replace(/\\s+/g, ' ').trim())
          .filter(Boolean)
        /*
         * 卡片是不是真的带上了样式（2026-12-13 补）：只数张数会漏掉「卡片在、但没样式」那一档——
         * tty 的 li.tt_card 一度整张裸掉（UA 项目符号 + 无描边 + 标题描述挤成一行），
         * 而张数、文案、按钮全都是对的，UI12 照样绿。判据取两条 CSS 事实：
         *   ① listStyleType 不是 disc（裸 li 一定有符号）；
         *   ② 上边框宽度不为 0（卡片材质是 .5px/1px 发丝描边）。
         * 只认 ul.kit_list 的直接条目：卡片内层列表（连接簿、渠道…）也是 li，
         * 不能拿它们的样式当卡片判据。
         */
        const kitList = settingsRoot().querySelector('ul.kit_list')
        const naked = kitList === null ? [] : [...kitList.querySelectorAll('li')]
          .filter((li) => li.closest('ul') === kitList && (li.innerText ?? '').trim() !== '')
          .map((li) => {
            const style = getComputedStyle(li)
            return {
              text: (li.innerText ?? '').replace(/\\s+/g, ' ').trim().slice(0, 10),
              bullet: style.listStyleType,
              border: style.borderTopWidth,
            }
          })
          .filter((card) => card.bullet === 'disc' || card.border === '0px')
        window.__dshUi.clickText('关闭')
        return { opened: readNav().length > 0, nav, clicked, heads, hasList: kitList !== null, naked }
      })()`)
      /*
       * 裸卡片判据与成因见上面 evaluate 块里的注释：张数对 ≠ 渲染对。`hasList === false`
       * （设置页没渲染出 ul.kit_list）已由张数那一条兜住，这里不重复判红。
       */
      const nakedCards = Array.isArray(kitRow.naked) ? kitRow.naked : []
      record(
        'UI12 设置里有与「通用设置」平级的「插件配置」行，并列出 kit 插件卡片（且都真的带样式）',
        kitRow.opened === true && kitRow.nav.includes('插件配置') && kitRow.clicked === true && kitRow.heads.length >= 8 && nakedCards.length === 0,
        `设置面板=${String(kitRow.opened)} 导航=${JSON.stringify(kitRow.nav)} 卡片 ${String(kitRow.heads.length)} 张：${kitRow.heads.map((h) => h.slice(0, 12)).join(' / ')}；裸渲染 ${String(nakedCards.length)} 张${nakedCards.length === 0 ? '' : `：${nakedCards.map((c) => `${c.text}(bullet=${c.bullet},border=${c.border})`).join(' / ')}`}`,
      )
      if (shotDir !== undefined) await chrome.screenshot(join(shotDir, 'kit-settings-row.png'))
    }
  }
} catch (error) {
  // 别把异常吞进 finally 的 process.exit(0) 里
  crashed = error
  console.error(`崩溃：${String(error?.stack ?? error?.message ?? error)}`)
} finally {
  const failed = results.filter((item) => item.ok !== true)
  if (results.length > 0) {
    console.log(`\n# 汇总：PASS ${results.filter((r) => r.ok === true && r.warned !== true).length} / WARN ${results.filter((r) => r.warned === true).length} / FAIL ${failed.length}`)
  }
  if (reportPath !== undefined) {
    writeFileSync(reportPath, `${JSON.stringify({ baseUrl, mode, consoleErrors, exceptions, failedRequests, results }, null, 2)}\n`)
    console.log(`# 报告：${reportPath}`)
  }
  chrome.close()
  process.exit(crashed === undefined && failed.length === 0 ? 0 : 1)
}
