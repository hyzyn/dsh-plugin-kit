/**
 * 卡片预览渲染器：把 client.js 的**真实标记与 CSS** 渲染成独立 HTML（可选再截图）。
 *
 * 为什么不用真实 GUI 截图：卡片要展开、面板要滚到位置，脚本化成本高；而 client.js 的
 * CSS 与 React 元素树是可以离线渲染的——用一个最小 fake React 跑一遍组件（真实 hook
 * 顺序、真实样式），把元素树序列化成 HTML，颜色用 @deepseek-ai/dsh-client-ui-theme 的
 * 亮色 token 补齐，得到的就是卡片本身，而不是手写的近似 mock。
 *
 * 用法：
 *   node packages/codegraph/scripts/preview-card.mjs            # 写 .preview/codegraph-card.html
 *   node packages/codegraph/scripts/preview-card.mjs --png      # 再调本机 Chrome 渲染成 PNG
 *   node packages/codegraph/scripts/preview-card.mjs --per-agent # 预览 P0 per-agent 生效态的卡片
 *   node packages/codegraph/scripts/preview-card.mjs --fallback  # 预览 P0「要 per-agent 但退回 managed」的卡片
 *   node packages/codegraph/scripts/preview-card.mjs --busy      # 预览忙碌态（/status 挂住 → 标题行指示器）
 *   node packages/codegraph/scripts/preview-card.mjs --png --tall # 截更高的图（860×1500），看折叠线以下的按钮分组
 *   node packages/codegraph/scripts/preview-card.mjs --result    # 点一次「文件」，看结果区（页签）带内容的样子
 *   node packages/codegraph/scripts/preview-card.mjs --feedback  # 点「重新探测」「诊断包」，看反馈区与脚注的顺序
 *   node packages/codegraph/scripts/preview-card.mjs --alert     # 让 CLI 探测失败，看页面最前的「问题区」
 *   node packages/codegraph/scripts/preview-card.mjs --adoption  # 给采纳率一份真实数据，看那行会不会被截断
 *   node packages/codegraph/scripts/preview-card.mjs --summary   # 「项目汇总」整页（默认功能页签）
 *   node packages/codegraph/scripts/preview-card.mjs --summary --tab structure --png  # 其它页签 + 截图
 *   DSH_PREVIEW_LOCALE=en node packages/codegraph/scripts/preview-card.mjs  # 预览英文界面（i18n）
 *
 * 注意：无头 Chrome 在 DSH 文件沙箱里起不来（它要初始化自己的 sandbox），--png 需要在
 * 普通终端里跑；也可以直接打开 HTML 手动截图。产物目录 .preview/ 已在 .gitignore 里。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describeChromeSearch, findChrome, playwrightChromeCandidates } from '../../../scripts/chrome-path.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const pkgRoot = resolve(here, '..')
const clientPath = join(pkgRoot, 'client.js')
const outDir = join(pkgRoot, '.preview')

/**
 * 预览模式。**必须在 htmlPath 之前声明**（TDZ）：第一版把这两个 const 放在
 * htmlPath 之后，`--fallback` 直接 `ReferenceError: Cannot access 'perAgent' before
 * initialization` —— 与 `client-lint.mjs` 存在的理由（TS2448「块级变量先用后声明」）
 * 是同一类错误，只是这个脚本不在客户端半体的检查范围内，所以没被闸门拦住。
 */
const perAgent = process.argv.includes('--per-agent')
const fallback = process.argv.includes('--fallback')
/**
 * --busy：把 `/status` 的响应**永远挂住**，于是组件的 `loading` 保持为 true，
 * 好把标题行上的忙碌指示器（转圈 + 文案 + 取消）截出来看。
 * 这是唯一能在无头环境里离线看到忙碌态的办法（真机上它一闪而过）。
 */
const busy = process.argv.includes('--busy')
/**
 * --tall：截图用更高的视口（860×1500）。
 *
 * 默认 860×600 只够看到卡片上半部分——而「索引维护 / 搜索与查询 / Agent 集成」这些
 * 分组都在折叠线以下，改它们时截出来看不到（实测：验证「撤销索引」并入生命周期行时，
 * 默认视口正好把那一行切掉）。只影响截图，不影响 HTML。
 */
const tall = process.argv.includes('--tall')
/**
 * --result：点一次「文件」，让结果区带着真实内容出现。
 *
 * 为什么需要：结果区默认不渲染（没有查询结果就没有页签），于是「结果区上移到
 * 搜索与查询下方」这条改动在预览里看不到——而它正是用户反馈「点击文件看不到列表」
 * 的修复点。这里在渲染流程里真的去调一次那个按钮的 onClick，走完整条链路。
 */
const result = process.argv.includes('--result')
/**
 * --feedback：依次点「重新探测」与「诊断包」，把**反馈区**（成功提示 + 诊断包行）
 * 连同它后面的遥测脚注一起渲染出来。
 *
 * 为什么要单独一档：用户反馈「这一块交互 ui 挺乱的」，而乱在**顺序**——遥测脚注原先
 * 夹在按钮与它们自己的结果之间。这条顺序只有在「有反馈」时才看得见，默认预览里
 * 反馈区是空的。
 */
const feedback = process.argv.includes('--feedback')
/**
 * --alert：把 CLI 探测结果改成「不可用」，渲染出**问题区**（页面最前的那两条警告）。
 *
 * 为什么要单独一档：问题区健康时**完全不渲染**，默认预览里看不到——而它正是本次
 * 改动的对象（把「什么都干不了」的警告从卡片最底部挪到最前面）。
 */
const alert = process.argv.includes('--alert')
/**
 * --adoption：给 `/metrics` 一份真实的 summary，把「采纳率」那行渲染出来。
 *
 * 为什么需要单独一个模式：那行的长度随两个口径的数字变化（空态 / 只有读取 / 正常三档），
 * 而它承担的信息比一行 360px 能放下的多——不给它数据，预览里这一行根本不出现，
 * 「整句被截成半句」就只有真机截图能发现（实测就是这么来的）。
 */
const adoption = process.argv.includes('--adoption')
/**
 * --summary：不收设置卡片，收「项目汇总」整页（`main` 槽的 keyed 页面），渲染成
 * 可以打开的 HTML。
 *
 * 为什么需要：这张页面是「左侧项目列表 + 右侧六页签」，它一直只有首屏冒烟测试
 * （`summary-page-render.test.ts` 的 fake React 不跑 effect），而真正的排版问题
 * ——卡片挤成一条、展开后内容溢出、图标对不齐——只有看着图才发现。这个模式复用
 * 同一套 fake React / 真实 CSS，跑多轮渲染把 effect 里的数据喂进去，再点一下页签，
 * 得到的就是页面本身。
 *
 * `--tab features|structure|composition|overview` 选页签，默认 features。
 */
const summary = process.argv.includes('--summary')
const tabFlag = process.argv.indexOf('--tab')
const summaryTab = tabFlag === -1 ? 'features' : (process.argv[tabFlag + 1] ?? 'features')
/** --drill <n>：功能页下钻几层（0 模块 / 1 功能域 / 2 子功能或文件）。 */
const drillFlag = process.argv.indexOf('--drill')
const drillLevel = drillFlag === -1 ? 0 : Math.max(0, Number(process.argv[drillFlag + 1] ?? '0') || 0)
/**
 * `--summary-host`：把设置卡片按**新宿主**预演（模拟 `main` 槽可用）。
 *
 * 默认是**老宿主**形态（卡片全量）——那条兜底路径在新宿主上走不到，只有夹具能守住它；
 * 而新宿主形态（卡片只剩接线/状态/诊断 + 一行跳转说明）才是绝大多数用户看到的。
 * 两种都要能单独看，所以做成开关而不是二选一。
 */
const summaryHost = process.argv.includes('--summary-host')
/** `--unindexed`：把 /status 改成「未索引」，用来验「初始化索引」这个只在该状态下出现的按钮。 */
const unindexed = process.argv.includes('--unindexed')
const htmlName = (ext) => (perAgent
  ? 'codegraph-card-per-agent.' + ext
  : fallback
    ? 'codegraph-card-fallback.' + ext
    : busy
      ? 'codegraph-card-busy.' + ext
      : result
        ? 'codegraph-card-result.' + ext
        : feedback
          ? 'codegraph-card-feedback.' + ext
          : alert
            ? 'codegraph-card-alert.' + ext
            : adoption
              ? 'codegraph-card-adoption.' + ext
              : summaryHost
                ? 'codegraph-card-summary-host.' + ext
                : 'codegraph-card.' + ext)
const htmlPath = join(outDir, summary
  ? `codegraph-summary-${summaryTab}${drillLevel === 0 ? '' : '-d' + String(drillLevel)}${unindexed ? '-unindexed' : ''}.html`
  : htmlName('html'))
const pngPath = join(outDir, summary
  ? `codegraph-summary-${summaryTab}${drillLevel === 0 ? '' : '-d' + String(drillLevel)}${unindexed ? '-unindexed' : ''}.png`
  : htmlName('png'))

/**
 * 「项目汇总」预览用的演示项目：一个多端监测工程（小程序 + 服务端 + 固件）。
 *
 * 为什么自带数据而不是打真接口：预览脚本要在**没有宿主、没有 codegraph 索引**的
 * 环境里也能跑（CI、别人的机器），而功能页的全部信息都来自 `/files` + `/query`。
 * 这份假数据的形状与真接口逐字段一致，所以渲染路径完全相同。
 */
const DEMO_ROOT = '/Users/zz/code/smart-monitor'
const DEMO_FILES = [
  // 项目根下的散文件：会聚成一个 root 为空串的模块（审查发现的 P0-1）
  ['bootstrap.js', 4],
  ['src/firmware/uart/usart.c', 41],
  ['src/firmware/uart/can_bus.c', 28],
  ['src/firmware/ble/ble_link.c', 33],
  ['src/firmware/net/mqtt_client.c', 25],
  ['src/firmware/protocol/frame_parse.c', 19],
  ['src/firmware/protocol/crc16.c', 7],
  ['src/firmware/app/main.c', 12],
  ['src/firmware/app/startup.c', 9],
  ['src/firmware/ui/screen_draw.c', 22],
  ['src/firmware/storage/flash_store.c', 16],
  ['server/src/main/java/RouteTable.java', 31],
  ['server/src/main/java/ApiController.java', 26],
  ['server/src/main/java/FrameDecoder.java', 18],
  ['server/src/main/java/DeviceHandler.java', 24],
  ['server/src/main/java/RecordStore.java', 15],
  ['server/src/main/java/PersistJob.java', 11],
  ['server/src/test/java/FrameDecoderTest.java', 20],
  ['server/src/test/java/RouteTableTest.java', 14],
  ['miniapp/app.js', 6],
  ['miniapp/app.json', 0],
  ['miniapp/pages/chart/plot.js', 9],
  ['miniapp/pages/chart/render_chart.js', 13],
  ['miniapp/pages/device/connect.js', 17],
  ['miniapp/utils/request.js', 8],
  ['miniapp/utils/store.js', 6],
  ['tools/init_env.py', 10],
  ['tools/spec_check.py', 12],
  ['tools/mock_server.py', 7],
  ['docs/protocol.md', 0],
  ['README.md', 0],
  ['scripts/release.sh', 0],
  ['assets/logo.png', 0],
]
const DEMO_SYMBOLS = {
  uart: [
    { name: 'uart_init', filePath: 'src/firmware/uart/usart.c', startLine: 29, kind: 'function' },
    { name: 'Uart_Msg_TypeDef', filePath: 'src/firmware/uart/usart.c', startLine: 12, kind: 'type' },
    { name: 'uart_send_frame', filePath: 'src/firmware/uart/usart.c', startLine: 88, kind: 'function' },
    { name: 'can_bus_init', filePath: 'src/firmware/uart/can_bus.c', startLine: 17, kind: 'function' },
    { name: 'can_bus_filter', filePath: 'src/firmware/uart/can_bus.c', startLine: 44, kind: 'function' },
    { name: 'ble_link_open', filePath: 'src/firmware/ble/ble_link.c', startLine: 21, kind: 'function' },
  ],
  init: [
    { name: 'main', filePath: 'src/firmware/app/main.c', startLine: 41, kind: 'function' },
    { name: 'SystemInit', filePath: 'src/firmware/app/startup.c', startLine: 8, kind: 'function' },
    { name: 'init_env', filePath: 'tools/init_env.py', startLine: 6, kind: 'function' },
    { name: 'startup_screen', filePath: 'src/firmware/ui/screen_draw.c', startLine: 12, kind: 'function' },
    { name: 'openStore', filePath: 'miniapp/utils/store.js', startLine: 4, kind: 'function' },
  ],
  parse: [
    { name: 'frame_parse', filePath: 'src/firmware/protocol/frame_parse.c', startLine: 22, kind: 'function' },
    { name: 'decode_header', filePath: 'src/firmware/protocol/frame_parse.c', startLine: 57, kind: 'function' },
    { name: 'crc16_modbus', filePath: 'src/firmware/protocol/crc16.c', startLine: 9, kind: 'function' },
    { name: 'FrameDecoder', filePath: 'server/src/main/java/FrameDecoder.java', startLine: 14, kind: 'class' },
    { name: 'parseFrame', filePath: 'server/src/main/java/FrameDecoder.java', startLine: 41, kind: 'method' },
  ],
  render: [
    { name: 'render_chart', filePath: 'miniapp/pages/chart/render_chart.js', startLine: 11, kind: 'function' },
    { name: 'plotSeries', filePath: 'miniapp/pages/chart/plot.js', startLine: 20, kind: 'function' },
    { name: 'screen_draw', filePath: 'src/firmware/ui/screen_draw.c', startLine: 30, kind: 'function' },
    { name: 'drawFrame', filePath: 'src/firmware/ui/screen_draw.c', startLine: 61, kind: 'function' },
  ],
  persist: [
    { name: 'RecordStore', filePath: 'server/src/main/java/RecordStore.java', startLine: 12, kind: 'class' },
    { name: 'persistBatch', filePath: 'server/src/main/java/PersistJob.java', startLine: 22, kind: 'method' },
    { name: 'flash_store_write', filePath: 'src/firmware/storage/flash_store.c', startLine: 31, kind: 'function' },
    { name: 'saveDraft', filePath: 'miniapp/utils/store.js', startLine: 15, kind: 'function' },
  ],
  route: [
    { name: 'RouteTable', filePath: 'server/src/main/java/RouteTable.java', startLine: 11, kind: 'class' },
    { name: 'registerRoute', filePath: 'server/src/main/java/RouteTable.java', startLine: 37, kind: 'method' },
    { name: 'ApiController', filePath: 'server/src/main/java/ApiController.java', startLine: 9, kind: 'class' },
    { name: 'handleRequest', filePath: 'server/src/main/java/DeviceHandler.java', startLine: 28, kind: 'method' },
    { name: 'request', filePath: 'miniapp/utils/request.js', startLine: 5, kind: 'function' },
  ],
  spec: [
    { name: 'FrameDecoderTest', filePath: 'server/src/test/java/FrameDecoderTest.java', startLine: 10, kind: 'class' },
    { name: 'spec_check', filePath: 'tools/spec_check.py', startLine: 8, kind: 'function' },
    { name: 'mock_server', filePath: 'tools/mock_server.py', startLine: 12, kind: 'function' },
    { name: 'testDecodeCrcError', filePath: 'server/src/test/java/FrameDecoderTest.java', startLine: 44, kind: 'method' },
  ],
}


/** 预览用的假数据：跟随开启、会话目录与绑定路径不同，好让「跟随会话」这一行有内容。 */
const RESPONSES = {
  '/api/dsh-codegraph/default-path': {
    ok: true,
    defaultPath: '/Users/zz/code/pinned-app',
    effectivePath: '/Users/zz/code/my-app',
    sessionPath: '/Users/zz/code/my-app',
    followSession: true,
    manageEnabled: true,
    announceToAgent: true,
    usageGuidance: true,
    cliAvailable: true,
    command: 'codegraph',
    indexed: true,
    indexState: 'indexed',
    mcp: { mode: 'own', cwd: '/Users/zz/code/my-app', note: '' },
    // --alert：CLI 探测失败（问题区第一条）+ 托管行指向非索引目录（第二条）
    cliAvailable: alert ? false : true,
    ...(alert
      ? {
          cliProbeError: 'spawn codegraph ENOENT（宿主进程的 PATH 在启动时就固定了）',
          cliProbeAt: 1789000000000,
          indexed: false,
          indexState: 'not-a-project',
          effectivePath: '/Users/zz',
        }
      : {}),
    // 默认档画的是**显式回滚到 managed** 的形态（本插件默认已是 per-agent，见 src/scope.ts
    // 的 DEFAULT_MCP_SCOPE）；--per-agent / --fallback 各画一档，好把状态文案与勾选态都看一遍
    // （卡片上新增的 UI 必须有办法离线看）。
    mcpScope: perAgent || fallback ? 'per-agent' : 'managed',
    effectiveMcpScope: perAgent ? 'per-agent' : 'managed',
    mcpScopeReason: fallback
      ? '要 per-agent 但宿主没有 agent 事件面（拿不到 agent/created），已退回 managed'
      : perAgent
        ? 'per-agent（每个 agent 一个 scoped MCP 进程）'
        : 'managed（托管行 + 按会话热切换）',
    agentMounts: perAgent ? 2 : 0,
    // T6：卡片要能离线看到「托管行在 ≠ 工具在」那句话。--fallback 画 0 工具那档
    // （reason + nextStep 都渲染），其余两档画有工具那档（卡片上不出这一行）。
    mcpTools: fallback
      ? {
          tools: 0,
          reason: '没有已启用的托管行，mcp__codegraph__* 不会注册：目标路径不是有效索引，未托管',
          nextStep: '先把一个项目设为默认项目（需已有 .codegraph/ 索引），托管行才会写出来',
        }
      : {
          tools: 1,
          reason: perAgent
            ? 'per-agent 生效中：已为 2 个会话各挂一个 MCP 进程（没有 .codegraph/ 索引的会话按设计不挂）'
            : '托管行已启用（own，cwd=/Users/zz/code/my-app），mcp__codegraph__codegraph_explore 可用',
        },
  },
  // --result 用：点「文件」后结果区要有真实内容，否则只能看到「（无输出）」，
  // 而这一档正是要验证「结果看得见」。
  '/api/dsh-codegraph/files': {
    ok: true,
    path: '/Users/zz/code/my-app',
    raw: '',
    files: [
      { path: 'src/index.ts', language: 'typescript', symbolCount: 42, sizeBytes: 18422 },
      { path: 'src/router.ts', language: 'typescript', symbolCount: 18, sizeBytes: 6110 },
      { path: 'src/store.ts', language: 'typescript', symbolCount: 27, sizeBytes: 9034 },
      { path: 'src/components/App.tsx', language: 'typescript', symbolCount: 12, sizeBytes: 4210 },
      { path: 'src/components/Header.tsx', language: 'typescript', symbolCount: 7, sizeBytes: 2380 },
      { path: 'src/components/Sidebar.tsx', language: 'typescript', symbolCount: 9, sizeBytes: 3105 },
      { path: 'src/utils/format.ts', language: 'typescript', symbolCount: 15, sizeBytes: 4022 },
      { path: 'src/utils/request.ts', language: 'typescript', symbolCount: 11, sizeBytes: 3711 },
      { path: 'src/styles/global.css', language: 'css', symbolCount: 0, sizeBytes: 1840 },
      { path: 'package.json', language: 'json', symbolCount: 0, sizeBytes: 902 },
      { path: 'tsconfig.json', language: 'json', symbolCount: 0, sizeBytes: 610 },
      { path: 'README.md', language: 'markdown', symbolCount: 0, sizeBytes: 5240 },
    ],
  },
  // --feedback 用
  '/api/dsh-codegraph/reprobe': { ok: true, cliAvailable: true },
  '/api/dsh-codegraph/diagnose': {
    ok: true,
    report: '@hyzyn/dsh-codegraph 0.4.2 · node v22.23.2 · darwin arm64\n时间：2026-09-22T13:00:00.000Z\n\ncommand：codegraph\nCLI 探测：可用\n\n托管行生效路径：/Users/zz/code/my-app\n  索引状态：indexed\n（预览夹具：真实诊断包会含补丁区块与 daemon 日志尾，此处截断）',
  },
  '/api/dsh-codegraph/status': {
    ok: true,
    path: '/Users/zz/code/my-app',
    status: {
      initialized: true,
      version: '1.5.0',
      projectPath: '/Users/zz/code/my-app',
      lastIndexed: '2026-09-15T02:21:26.167Z',
      fileCount: 173,
      nodeCount: 4553,
      edgeCount: 21414,
      dbSizeBytes: 32694272,
      pendingChanges: { added: 2, modified: 5, removed: 0 },
      languages: ['javascript', 'typescript', 'yaml'],
    },
  },
  // --adoption 用：真机实测那一档（1 次 codegraph / 1 次发现类 → 50%，另含 1 次读取）。
  // 特意取**真实数字**而不是 `0/0`：0 分母那档文案更短，短文案本来就放得下，
  // 用它会恰好绕开「截断」这个要验的问题。
  ...(adoption
    ? {
        '/api/dsh-codegraph/metrics': {
          ok: true,
          path: '/Users/zz/code/my-app',
          project: '/Users/zz/code/my-app',
          summary: {
            project: '/Users/zz/code/my-app',
            indexed: true,
            codegraph: 1,
            file: 1,
            discovery: 1,
            other: 0,
            exploratory: 2,
            discoveryTotal: 2,
            rate: 0.5,
            discoveryRate: 0.5,
          },
          text: '采纳率：codegraph 1 次 / 发现类 1 次 → 50%（宽口径含读取共 1 次，50%）',
          since: 1789000000000,
        },
      }
    : {}),
}
const SESSION = { byId: { s1: { cwd: '/Users/zz/code/my-app' } }, current: 's1' }

/*
 * 「项目汇总」页要的接口（`--summary`）。与真接口逐字段一致：`/summary/list` 给
 * `{ projects, effectivePath }`，`/files` 给 `{ files: [{ path, nodeCount, language }] }`。
 * 项目里放一个**已索引 + 有 AI 描述**的演示工程和一个次项目，左栏列表才不是只有一项。
 */
Object.assign(RESPONSES, {
  '/api/dsh-codegraph/summary/list': {
    ok: true,
    effectivePath: DEMO_ROOT,
    projects: [
      {
        path: DEMO_ROOT,
        name: 'smart-monitor',
        indexed: true,
        seenAgoMs: 120_000,
        via: 'session',
        hidden: false,
        summary: {
          text: '这是一个多端监测工程：小程序前端画曲线、Java 服务端收数据、嵌入式固件读传感器，三者靠自定义帧协议通信。',
          at: 1789000000000,
          source: 'ai',
        },
      },
      {
        // 第三个项目**故意隐藏**：左栏底部「N 个项目已隐藏 · 恢复」只在有隐藏项时出现，
        // 夹具里没有隐藏项就永远验不到那条找回入口（用户反馈「隐藏没有找回的途径了吗」）。
        path: '/Users/zz/code/legacy-portal',
        name: 'legacy-portal',
        indexed: false,
        seenAgoMs: 86_400_000,
        via: 'session',
        hidden: true,
        summary: { text: '', at: 0, source: 'manual' },
      },
      {
        path: '/Users/zz/code/eye-therapy',
        name: 'eye-therapy',
        indexed: true,
        seenAgoMs: 3_600_000,
        via: 'session',
        hidden: false,
        summary: { text: '小程序 + 服务端 + 监测端三件套。', at: 1788900000000, source: 'manual' },
      },
    ],
  },
  '/api/dsh-codegraph/files': {
    ok: true,
    path: DEMO_ROOT,
    files: DEMO_FILES.map(([path, nodeCount]) => ({ path, nodeCount, language: 'c' })),
  },
  '/api/dsh-codegraph/summary/processes': { ok: true, path: DEMO_ROOT, agents: [] },
})

/**
 * 亮色主题 token 子集（值取自 @deepseek-ai/dsh-client-ui-theme）。
 *
 * **名字必须与真主题逐字一致**：这张表是预览脚本自己造的假主题，写错一个名字的代价是
 * 「预览里颜色/框都对、装进真宿主就变样」——`state-warning` 那一族就是这么漏过去的
 * （真名是 `--dsw-alias-state-warn-primary`；见 `scripts/client-lint.mjs` 的检查四）。
 *
 * **基础层（圆角阶梯 / 卡片材质 / 焦点环 / 全局超椭圆）也必须在这里**：它们住在宿主的
 * `base.css` / `focus.css` / `corner-shape.css` 里，不在「皮肤」那份 token 表里。缺了它们的
 * 后果同样是「预览是对的、只有真机是错的」——卡片改走 `--dsw-radius-xl` 后，夹具里没有这个
 * 名字 → 圆角算成 0，而真机是 20px。
 */
const TOKENS = `:root{
  --dsw-font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  /* 基础层：圆角阶梯与卡片材质（宿主 base.css） */
  --dsw-radius-xs:4px; --dsw-radius-sm:8px; --dsw-radius-md:12px; --dsw-radius-lg:16px; --dsw-radius-xl:20px;
  --dsw-alias-settings-card-fill:var(--dsw-alias-bg-layer-2); --dsw-alias-settings-card-stroke:var(--dsw-alias-border-l4);
  /* 焦点环（宿主 focus.css） */
  --dsw-focus-ring-width:2px;
  /* bg-base：探针详情块（.cg_probeDetail）读它。2026-10-06 起客户端半体去掉了那里的
     字面量兜底（检查十六），夹具必须自己给值——否则预览里那一块的 background 整条作废。 */
  --dsw-alias-bg-base:#fff;
  --dsw-alias-bg-layer-1:#f6f7f9; --dsw-alias-bg-layer-2:#fff; --dsw-alias-bg-layer-3:#fff;
  --dsw-alias-border-l1:#0000000a; --dsw-alias-border-l2:#0000001a; --dsw-alias-border-l3:#0000001f; --dsw-alias-border-l4:#00000029;
  --dsw-alias-label-primary:#0f1115; --dsw-alias-label-secondary:#61666b; --dsw-alias-label-tertiary:#81858c;
  --dsw-alias-label-dimmed:#e1e5ee; --dsw-alias-label-primary-foreground:#fff;
  --dsw-alias-brand-primary:#0f1115; --dsw-alias-button-info-fill:#4176e6; --dsw-alias-button-info-hover:#5686fe;
  /* 按钮族（宿主 Button.module.css）：填充变体用的是 brand 系，不是上面那组强调蓝。
     少了这两行，主按钮 background 简写里的无效 var() 会让**整条声明作废**，预览里就是「白字没底」。 */
  --dsw-alias-button-primary-fill:var(--dsw-alias-brand-primary); --dsw-alias-button-primary-hover:#43454a;
  --dsw-specific-input-major:#fff; --dsw-alias-interactive-bg-hover:#2631480f; --dsw-alias-interactive-bg-active:#2631481a;
  --dsw-alias-state-success-primary:#22c55e; --dsw-alias-state-error-primary:#ec1313;
  --dsw-alias-state-warn-primary:#f59e0b; --dsw-alias-state-business-primary:#4176e6;
  /* 分段控件的选中段（宿主 SegmentedControl）：选中底走 elevation-soft。 */
  --dsw-elevation-soft:0 1px 2px #00000014;
  /* 未索引的状态圆点（列表项左侧那个 6px 点）。 */
  --dsw-alias-state-idle-primary:#b0b5bd;
  /* 等宽字体：客户端半体读的是宿主契约变量 --ds-font-family-code（--ds-* 前缀归宿主，
     client-lint 检查五豁免）。夹具里不给值，所有 mono 文字在预览里会退回正文字体。 */
  --dsh-font-family-code-default:"SF Mono",ui-monospace,SFMono-Regular,Menlo,monospace;
  --ds-font-family-code:var(--dsh-font-family-code-default);
}
/* 宿主 corner-shape.css：全局超椭圆（不带这一条，预览就看不到「胶囊被拉变形」这件事，
   也就验不出补上的 corner-shape:round 到底有没有用） */
@supports (corner-shape:superellipse(1.5)){:root{--dsw-corner-shape:superellipse(1.5)}*,:before,:after{corner-shape:var(--dsw-corner-shape)}}
body{margin:0;padding:26px 30px 30px;background:#f5f6f7;font-family:var(--dsw-font-family);-webkit-font-smoothing:antialiased}
.panel{max-width:820px;margin:0 auto}
.panelTitle{color:#0f1115;font-size:18px;font-weight:700;margin:0 0 14px}
ul{margin:0;padding:0}
/* 「项目汇总」整页：左栏固定 260px + 右栏自适应，所以外面要有一个足够宽的容器 */
body.summaryBody{padding:18px}
.summaryPanel{width:1140px;margin:0 auto;background:#fff;border:1px solid #e6e8ec;border-radius:12px;overflow:hidden}
`

/**
 * 最小 fake React：够跑卡片用到的几个 hook，hook 顺序与真实一致。
 *
 * **状态按「组件 + 槽位号」存，不是只按槽位号**（2026-12-09）。原先只按槽位号，而整页
 * 预览在**切换页签**时组件树会换一批：查询页的 `mode`、维护页的 `showRaw` 会读到上一个
 * 页签里别的组件留下的值——预览图于是显示出一个「两档分段都没选中」「原始 JSON 默认展开」
 * 的假状态（真实宿主里不会发生，因为那是各自组件自己的 useState）。
 * owner 由 `expandAll` 在调用每个组件前注入（见它的注释）。
 */
function makeReact() {
  let hookIndex = 0
  let owner = null
  const ownerIds = new WeakMap()
  let ownerSeq = 0
  const idOf = (fn) => {
    if (fn === null || typeof fn !== 'function') return 0
    let id = ownerIds.get(fn)
    if (id === undefined) {
      id = ++ownerSeq
      ownerIds.set(fn, id)
    }
    return id
  }
  const states = new Map()
  let effects = []
  return {
    /** 由 expandAll 在调组件函数之前调用：之后的 useState 都记在这个组件名下。 */
    setOwner(fn) { owner = fn },
    React: {
      // Fragment 必须给：客户端有三处 `jsxs(React.Fragment, …)`，缺了它就是
      // `jsx(undefined, …)`——元素 type 为 undefined，expandAll 会当成普通节点跳过，
      // Fragment 里的**函数组件**（概览页三个大数字 SummaryMetric 等）整块渲染成空。
      // 真宿主里 Fragment 由 React 提供，所以这只是预览夹具的缺口，不是产品 bug。
      Fragment: Symbol.for('react.fragment'),
      useState(init) {
        const i = hookIndex++
        const key = String(idOf(owner)) + ':' + String(i)
        if (!states.has(key)) states.set(key, typeof init === 'function' ? init() : init)
        return [states.get(key), (v) => { states.set(key, typeof v === 'function' ? v(states.get(key)) : v) }]
      },
      useMemo(fn) { hookIndex++; return fn() },
      useCallback(fn) { hookIndex++; return fn },
      useEffect(fn) { hookIndex++; effects.push(fn) },
      // 结果区自动滚到可见处用到它。假 DOM 里 ref.current 恒为 null（没有真实节点），
      // 客户端的滚动调用有 typeof 守卫，所以预览下它是安全的空操作。
      useRef(init) { hookIndex++; return { current: init } },
      useSyncExternalStore(_subscribe, get) { hookIndex++; return get() },
    },
    /** 开始一次渲染：重置 hook 游标与本次收集到的 effect。 */
    start() { hookIndex = 0; effects = [] },
    /** 取出并清空本次渲染收集到的 effect。 */
    takeEffects() { const taken = effects; effects = []; return taken },
  }
}

const VOID_TAGS = new Set(['input', 'br', 'img'])
const escapeHtml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 把元素树拍平成节点数组（两个入口都要拿它找按钮）。 */
function flatten(node, acc = []) {
  if (node === null || node === undefined || typeof node !== 'object') return acc
  if (Array.isArray(node)) { for (const child of node) flatten(child, acc); return acc }
  if (node.type !== undefined) acc.push(node)
  flatten(node.props?.children, acc)
  return acc
}

/**
 * 把函数组件就地展开（预览专用）。
 *
 * `jsx(SummaryFeatures, {...})` 只是**元素**，不是 DOM——`toHtml` 遇到函数 type 只能
 * 原样跳过 children（空），于是页签内容整块渲染成空白。真实的调度器不在这里，所以
 * 用深度优先顺序手动展开：与 React「父组件 render 完、再按 children 顺序渲染子组件」
 * 一致，从而 mock 的 hook 索引也按同样顺序推进，状态不会错位。
 */
function expandAll(node, onComponent) {
  if (node === null || node === undefined || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map((child) => expandAll(child, onComponent))
  const { type, props = {} } = node
  if (typeof type === 'function') {
    // 调用前先告诉假 React「现在渲染的是哪个组件」：状态要按组件存，不能只按槽位号
    // （见 makeReact 的 owner 注释）。
    if (onComponent !== undefined) onComponent(type)
    return expandAll(type(props ?? {}), onComponent)
  }
  // type === undefined 不是「没有子节点」：假 React 的 Fragment 会走到这里（见下方
  // Fragment 注释）。只跳过它、不递归，等于把 Fragment 里的内容整块丢掉——那正是
  // 「页签切了、内容空白」的来源。
  return { ...node, props: { ...props, children: expandAll(props.children, onComponent) } }
}

function toHtml(node) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return escapeHtml(node)
  if (Array.isArray(node)) return node.map(toHtml).join('')
  if (typeof node !== 'object') return ''
  const { type, props = {} } = node
  if (typeof type !== 'string') return toHtml(props.children)
  const attrs = Object.entries(props)
    .filter(([key, value]) => key !== 'children' && value !== undefined && value !== null && typeof value !== 'function' && typeof value !== 'object')
    .map(([key, value]) => (key === 'className' ? ` class="${escapeHtml(value)}"` : ` ${key}="${escapeHtml(value)}"`))
    .join('')
  const inner = toHtml(props.children)
  return VOID_TAGS.has(type) ? `<${type}${attrs}>` : `<${type}${attrs}>${inner}</${type}>`
}

/**
 * 离线渲染要的全局桩：`fetch`（按 URL 前缀发假响应）、`document`、`window`。
 *
 * 抽出来是因为「设置卡片」与「项目汇总整页」两个入口都要它，而早前每个入口各抄一份
 * ——两份 fetch 桩很容易漂移（一处加了 `--busy` 分支、另一处忘了，症状只是预览图不对，
 * 不会有任何闸门红）。`onCss` 把 `ensureStyle()` 写进去的真实样式捞回来。
 */
function installGlobals(onCss = () => {}) {
  globalThis.fetch = async (url) => {
    const text = String(url)
    /*
     * 功能页的符号证据：每个功能归类用**不同的 q** 查一次 `/query`，所以这条不能走
     * RESPONSES 的「按键名取固定对象」——必须按 q 分派，否则七张卡会拿到同一份符号。
     */
    if (text.includes('/api/dsh-codegraph/query')) {
      const q = new URLSearchParams(text.slice(text.indexOf('?') + 1)).get('q') ?? ''
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, results: (DEMO_SYMBOLS[q] ?? []).map((node) => ({ node })) }),
      }
    }
    const key = Object.keys(RESPONSES).find((k) => text.includes(k))
    // --busy：让 /status 挂住不返回 → 组件停在 loading 态（见 busy 的注释）
    if (busy && key === '/api/dsh-codegraph/status') return new Promise(() => {})
    // --unindexed：模拟「这个项目还没建索引」。演示项目默认是已索引的，而
    // 「初始化索引」只在未索引时出现——不改这份响应就永远验不到那个按钮。
    if (unindexed && key === '/api/dsh-codegraph/status') {
      // 载荷是 { ok, path, status: <CLI status --json> }：改的是里面那层 status，
      // 外面那层盖一遍等于没改（首版就是这么写错的，预览里按钮照样不出现）。
      const base = RESPONSES[key]
      const inner = base.status ?? {}
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ...base,
          status: {
            ...inner,
            initialized: false,
            lastIndexed: null,
            index: { ...(inner.index ?? {}), state: 'uninitialized' },
            fileCount: 0,
            nodeCount: 0,
            edgeCount: 0,
            languages: [],
          },
        }),
      }
    }
    return { ok: true, status: 200, json: async () => (key === undefined ? {} : RESPONSES[key]) }
  }
  globalThis.document = {
    getElementById: () => null,
    createElement: () => {
      // CG37 之后 ensureStyle/releaseStyle 的引用计数挂在**元素 dataset** 上
      // （跨代共享的节点要配跨代共享的计数），所以这个假元素必须带 dataset——
      // 早前只有 { id, textContent, remove }，脚本会在这里 TypeError 直接崩。
      const el = { id: '', textContent: '', dataset: /** @type {Record<string,string>} */ ({}), remove() {} }
      // ensureStyle() 会把真实 CSS 写进这个 style 元素——顺路把它捞出来
      queueMicrotask(() => { onCss(el.textContent) })
      return el
    },
    head: { appendChild() {} },
  }
  globalThis.window = {
    // 界面语言：`DSH_PREVIEW_LOCALE=en node scripts/preview-card.mjs` 预览英文卡片
    // （默认 zh = 老宿主上的中文兜底，也是既有中文断言的来源）
    __previewLocale: process.env.DSH_PREVIEW_LOCALE,
    __ModuleLoader__: { load: (mod) => { globalThis.__codegraphModule = mod } },
    matchMedia: () => ({ matches: false }),
  }
}

async function renderCardHtml() {
  const source = readFileSync(clientPath, 'utf8')
  let capturedCss = ''
  let Card = null
  const fake = makeReact()

  installGlobals((css) => { capturedCss = css })
  const requireShim = (name) => {
    if (name === 'react') return fake.React
    if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props: props ?? {} }), jsxs: (type, props) => ({ type, props: props ?? {} }) }
    throw new Error('unexpected require: ' + name)
  }

  eval(source)
  const exports = globalThis.__codegraphModule.factory(requireShim)
  /**
   * 假 locale 服务（`@deepseek-ai/dsh-client-locale`）：插件用 `ctx.inject(['locale'], cb)`
   * **动态**取它（老宿主上取不到就保持中文兜底）。没有这个桩，`exports.apply` 第一句
   * `installI18n(ctx)` 会直接抛 `ctx.inject is not a function`（search 的 mock-host 踩过，
   * 见 docs/i18n.md § 预览与 smoke 夹具）。boot 前把 `window.__previewLocale` 设成 `'en'`
   * 就能预览英文界面；不设时走 zh，本脚本里既有的中文断言因此不用改。
   */
  const localeDicts = new Map()
  const localeStub = {
    register: (ns, locale, dict) => {
      const entry = localeDicts.get(ns) || {}
      entry[locale] = dict
      localeDicts.set(ns, entry)
      return () => {}
    },
    bind: (ns) => (key, params) => {
      const active = globalThis.window.__previewLocale === 'en' ? 'en' : 'zh'
      const text = ((localeDicts.get(ns) || {})[active] || {})[key] || key
      if (params === undefined) return text
      return String(text).replace(/\{(\w+)\}/g, (_match, name) => (params[name] === undefined ? '' : String(params[name])))
    },
  }
  exports.apply({
    sessions: { list: { subscribe: () => () => {}, getSnapshot: () => SESSION } },
    slots: {
      /*
       * 槽位注入：默认按**老宿主**预演——不触发 `main`，于是卡片的「汇总页是否挂上」
       * 为 false，渲染**全量**卡片（索引维护 + 搜索查询都还在）。这条兜底路径同样需要
       * 守卫：新宿主上它们搬走了，老宿主上必须原样保留。
       *
       * `--summary-host` 时模拟新宿主（main 槽可用 → 卡片瘦身，只剩接线 / 状态 / 诊断）：
       * 那是绝大多数用户实际看到的形态，改它之前要能一眼看到。
       */
      inject: (ns, cb) => (summaryHost === true || ns !== 'main' ? cb() : () => {}),
      /*
       * 只把「设置卡片」那几个槽的注册当作 Card。
       *
       * 原先无条件 `Card = component`，靠「设置卡片恰好是 apply 里最后一个注册」这条
       * **偶然顺序**成立；PS1 加上左侧栏入口（sidebar.panellist）与主区整页（main）之后，
       * 最后注册者变成了整页组件，本脚本渲染它自然找不到 cg_cardHeader，10 个用例全炸。
       * 按槽名白名单取，夹具就不再依赖注册顺序。
       */
      register: (config, component) => {
        const cardSlots = ['settings.kit.item', 'settings.plugin.item', 'plugins.bundle.config', 'plugins.row.config']
        if (cardSlots.includes(config?.name)) Card = component
        return () => {}
      },
    },
    effect: (fn) => fn(),
    inject: (_deps, cb) => {
      const dispose = cb({ locale: localeStub })
      return () => { if (typeof dispose === 'function') dispose() }
    },
  })
  if (Card === null) throw new Error('卡片组件未注册')

  /**
   * 按可见文案找按钮。按钮文案已进 i18n 目录（docs/i18n.md），所以中英各给一份：
   * 默认（zh）走兜底文案，`DSH_PREVIEW_LOCALE=en` 时走英文——只认一种会让另一种语言下的
   * 预览直接抛「找不到按钮」。
   */
  const findButtonByText = (node, texts) => flatten(node).find((n) => n.type === 'button' && texts.includes(n.props?.children))

  // 第一次渲染：卡片折叠
  fake.start()
  const collapsed = Card()
  // 展开卡片（点表头）后再渲染一次，让 body 出现并收集它的 effect
  flatten(collapsed).find((n) => n.props?.className === 'cg_cardHeader').props.onClick()
  fake.start()
  let tree = Card()
  for (const fn of fake.takeEffects()) {
    const dispose = fn()
    if (typeof dispose === 'function') dispose()
  }
  // 等 effect 里的 fetch 落地，再渲染出有数据的版本
  await new Promise((r) => setTimeout(r, 30))
  fake.start()
  tree = Card()

  if (result) {
    // 真的去点一次「文件」：走完整链路（busy → fetch → 写 outputs → 切页签 → 结果区出现）
    const fileButton = findButtonByText(tree, ['文件', 'Files'])
    if (fileButton === undefined) throw new Error('预览：找不到「文件」按钮，--result 失效')
    fileButton.props.onClick()
    fake.start()
    tree = Card()
    for (const fn of fake.takeEffects()) {
      const dispose = fn()
      if (typeof dispose === 'function') dispose()
    }
    await new Promise((r) => setTimeout(r, 30))
    fake.start()
    tree = Card()
  }

  if (feedback) {
    // 点一次「诊断包」：走完整链路（busy → fetch → setReport）。
    //
    // 只点一个而不是连点两个：`loadReport` 开头就 `setOk('')`（新动作清掉上一次结果，
    // 这是既有设计），连点的话成功提示会被清掉，看不到「成功 + 诊断包行」并存的样子。
    // 诊断包行是反馈区里最高的一块，也最能看出脚注有没有被夹在中间。
    const button = findButtonByText(tree, ['诊断包', 'Diagnostics'])
    if (button === undefined) throw new Error('预览：找不到「诊断包」按钮，--feedback 失效')
    button.props.onClick()
    await new Promise((r) => setTimeout(r, 30))
    fake.start()
    tree = Card()
  }

  return `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><style>${TOKENS}${capturedCss}</style></head>
<body><div class="panel"><h1 class="panelTitle">设置 · 插件</h1><ul>${toHtml(tree)}</ul></div></body></html>`
}

/* ------------------------- 「项目汇总」整页（--summary） ------------------------- */

/** 页签可见文案（中/英各一份，理由同 findButtonByText）。 */
const SUMMARY_TABS = {
  overview: ['概览', 'Overview'],
  structure: ['结构', 'Structure'],
  features: ['功能', 'Features'],
  composition: ['构成', 'Composition'],
  query: ['查询', 'Query'],
  maintenance: ['维护', 'Maintenance'],
}

/*
 * 白名单校验必须放在 SUMMARY_TABS 之后（TDZ：写在文件头会 ReferenceError，本脚本
 * 的注释里记着同型事故）：summaryTab 会直接拼进输出文件名（join(outDir, ...)），
 * `--tab ../../evil` 这类输入能写到 .preview/ 之外；拼错的 tab 也会静默渲染成
 * features、只把文件名写歪。两种都该当场报错。
 */
if (!Object.hasOwn(SUMMARY_TABS, summaryTab)) {
  throw new Error('未知页签 --tab ' + summaryTab + '（可选：' + Object.keys(SUMMARY_TABS).join(' / ') + '）')
}

/**
 * 渲染「项目汇总」整页，可选切到某个页签。
 *
 * 与卡片入口的差别：那张页面有**数据链**（/summary/list → 自动选项目 → /status →
 * 页签内容再拉 /files、/query），所以不能只渲染一次——要按轮次渲染并执行 effect，
 * 等 fetch 落地后重渲染，直到数据到齐。这是最小可用的 React 提交循环，够用就好。
 */
async function renderSummaryHtml() {
  const source = readFileSync(clientPath, 'utf8')
  let capturedCss = ''
  let Page = null
  const fake = makeReact()
  installGlobals((css) => { capturedCss = css })
  const requireShim = (name) => {
    if (name === 'react') return fake.React
    if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props: props ?? {} }), jsxs: (type, props) => ({ type, props: props ?? {} }) }
    throw new Error('unexpected require: ' + name)
  }

  eval(source)
  const exports = globalThis.__codegraphModule.factory(requireShim)
  const localeDicts = new Map()
  const localeStub = {
    register: (ns, locale, dict) => {
      const entry = localeDicts.get(ns) || {}
      entry[locale] = dict
      localeDicts.set(ns, entry)
      return () => {}
    },
    bind: (ns) => (key, params) => {
      const active = globalThis.window.__previewLocale === 'en' ? 'en' : 'zh'
      const text = ((localeDicts.get(ns) || {})[active] || {})[key] || key
      if (params === undefined) return text
      return String(text).replace(/\{(\w+)\}/g, (_match, name) => (params[name] === undefined ? '' : String(params[name])))
    },
  }
  exports.apply({
    sessions: { list: { subscribe: () => () => {}, getSnapshot: () => SESSION } },
    slots: {
      inject: (_ns, cb) => cb(),
      register: (config, component) => {
        // 主区整页（keyed 槽）：这才是「项目汇总」，不是设置卡片。
        if (config?.name === 'main' && config?.key === 'codegraph-summary') Page = component
        return () => {}
      },
    },
    effect: (fn) => fn(),
    inject: (_deps, cb) => {
      const dispose = cb({ locale: localeStub })
      return () => { if (typeof dispose === 'function') dispose() }
    },
  })
  if (Page === null) throw new Error('「项目汇总」页未注册（main/codegraph-summary）')

  const flush = async (rounds) => {
    let tree = null
    for (let i = 0; i < rounds; i++) {
      fake.start()
      // expandAll 顺带把各页签子组件的 hooks 跑一遍（它们自己的 effect 也进队列），
      // 所以下面一次 takeEffects 就能拿到整棵树的 effect。
      // 根组件自己先渲染一次，之后每次 expandAll 都要把「当前是哪个组件」注入假 React，
      // 否则状态会按槽位号串到别的页签上（见 makeReact 的 owner 注释）。
      fake.setOwner(Page)
      tree = expandAll(Page({}), (fn) => fake.setOwner(fn))
      for (const fn of fake.takeEffects()) {
        // effect 里的滚动/清理在假 DOM 下可能抛；渲染结果不受影响，不该让预览失败
        try { fn() } catch { /* 忽略 */ }
      }
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    return tree
  }

  let tree = await flush(5)
  const labels = SUMMARY_TABS[summaryTab] ?? SUMMARY_TABS.features
  const tabButtons = flatten(tree).filter((n) => n.type === 'button').map((n) => n.props?.children)
  if (process.env.DSH_PREVIEW_DEBUG) console.log('buttons:', JSON.stringify(tabButtons))
  const tabButton = flatten(tree).find((n) => n.type === 'button' && labels.includes(n.props?.children))
  if (tabButton === undefined) throw new Error('预览：找不到「' + labels[0] + '」页签，--summary 失效')
  tabButton.props.onClick()
  tree = await flush(6)
  if (process.env.DSH_PREVIEW_DEBUG) {
    const html = toHtml(tree)
    const active = flatten(tree).find((n) => n.type === 'button' && String(n.props?.className).includes('cgs_tabOn'))
    console.log('after tab: active=', active?.props?.children, 'len=', html.length, 'featRoot:', html.includes('cgs_featRoot'), 'empty:', html.includes('cgs_empty'))
    console.log('panel text:', html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 300))
  }

  // 功能页是**逐层下钻**的，一屏只画一层。`--drill <n>` 决定点进去几层：
  // 0 = 模块列表，1 = 某模块的功能域，2 = 某功能域的子功能/文件。
  if (summaryTab === 'features') {
    for (let level = 0; level < drillLevel; level += 1) {
      const cards = flatten(tree).filter((n) => n.type === 'button' && n.props?.className === 'cgs_treeCard')
      const target = cards[0]
      if (target === undefined) break
      target.props.onClick()
      tree = await flush(2)
    }
  }

  return `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><style>${TOKENS}${capturedCss}</style></head>
<body class="summaryBody"><div class="summaryPanel">${toHtml(tree)}</div></body></html>`
}

const html = summary ? await renderSummaryHtml() : await renderCardHtml()
mkdirSync(outDir, { recursive: true })
writeFileSync(htmlPath, html)
console.log('预览 HTML:', htmlPath)

if (process.argv.includes('--png')) {
  /*
   * 浏览器发现走仓库根的共享模块（`scripts/chrome-path.mjs`）。此前这里写死一条
   * **只对 macOS 成立**的 Chrome 路径——任何非 macOS 调用方都命中不了它，而症状是
   * 「未找到 Google Chrome，跳过 PNG」这句**听起来像环境没装浏览器**的话，
   * 真正的原因（路径写死了平台）被这句话盖掉了。
   */
  const chrome = findChrome({ extraCandidates: playwrightChromeCandidates })
  if (chrome === null) {
    console.log('未找到 Chrome/Chromium，跳过 PNG；HTML 已生成，可在浏览器里打开截图。')
    console.log(describeChromeSearch())
  } else {
    // 老版 headless + virtual-time-budget 是这里唯一能稳定退出的组合；
    // --no-sandbox 是因为在受限环境里 Chrome 自己的 sandbox 起不来。
    execFileSync(chrome, [
      '--headless', '--disable-gpu', '--no-sandbox', '--disable-breakpad',
      `--user-data-dir=${join(outDir, 'chrome-profile')}`,
      '--virtual-time-budget=3000', `--window-size=${summary ? '1180,1500' : `860,${tall ? '1500' : '600'}`}`,
      `--screenshot=${pngPath}`, `file://${htmlPath}`,
    ], { stdio: 'inherit' })
    console.log('截图 PNG:', pngPath)
  }
}
