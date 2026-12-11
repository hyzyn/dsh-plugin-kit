/* eslint-disable */
/**
 * @hyzyn/dsh-codegraph — 浏览器半体里**与 DOM / React 无关**的纯逻辑。
 *
 * 为什么单独成文件：这几段判定（CG11 索引可信度、CG15 重试退避、CG17 截断计数）
 * 原先都是 React 组件闭包里的私有实现，只能靠「真渲染到那条分支」才发现写错；
 * 而仓库的测试底座（vitest.config.ts）刻意只收宿主半体，浏览器半体一个测试都没有
 * （codegraph/DEFECTS.md「验收记录」里点名的最大覆盖空洞）。抽到这里之后它们是
 * 可直接 import 的纯函数，进 vitest（test/client-pure.test.ts）。
 *
 * **不进 package.json 的 files、也不是运行时依赖**：scripts/build-client.mjs 去掉本
 * 文件的 `export` 前缀后，把整段内联进 client-src/index.js 的 factory 体内（放 factory
 * 里而不是文件顶层，是为了页面重载 / HMR 再次执行同一份 client.js 时不重声明报错）。
 * 产物仍是单文件、无 import 的 client.js，CG28 的「产物 = 源码」artifact-diff 闸不变。
 */

/** 关系列表一次最多渲染多少条（CG17：超出时给截断计数，不再静默丢）。 */
export const REL_LIMIT = 30

/**
 * CG11：索引「可信吗」的判定。CLI 的 status --json 里躺着四个可用性字段
 * （本机 1.6.0 实测）：index.reindexRecommended、index.builtWithVersion（对
 * version）、builtWithExtractionVersion（对 currentExtractionVersion）、
 * worktreeMismatch。CLI 明说「建议重建」时，卡片只报「● 已索引」而 MCP 继续给
 * 旧提取器产出的图——这是最容易被当成「codegraph 结果不准」的那类状态。字段
 * 位置随 CLI 版本可能有顶层 / 嵌套差异，两处都读。
 */
/* ------------------------------------------------------------------ *
 * 文案：交给调用方（本文件不 import 目录）
 * ------------------------------------------------------------------ */

/**
 * 缺省翻译函数：**原样回键**。
 *
 * 本文件是纯判定模块（被 vitest 直接 import，node 环境、没有宿主 locale 服务），
 * 而目录住在 index.js 的 factory 里——在这里 import 目录会成环，也不该让纯模块
 * 依赖 React 侧的绑定时机。所以下面四个函数把「可翻译文案」用**最后一个参数**
 * 交给调用方（index.js 传它绑定的 `t`）；缺省值让单测可以断言「抛哪个键、带哪些
 * 参数」，而文案的唯一归宿仍是目录（由 scripts/check-i18n.mjs 管键集与占位符）。
 */
const identityT = (key, params) => (params === undefined ? key : key)

export function staleReasons(status, t = identityT) {
  if (!status || typeof status !== 'object') return []
  const meta = status.index && typeof status.index === 'object' ? status.index : {}
  const reasons = []
  if (status.reindexRecommended === true || meta.reindexRecommended === true) {
    reasons.push(t('status.reasonReindex'))
  }
  const builtWith = meta.builtWithVersion ?? status.builtWithVersion
  if (typeof builtWith === 'string' && builtWith !== '' && typeof status.version === 'string' && builtWith !== status.version) {
    reasons.push(t('status.reasonBuiltWith', { built: builtWith, current: status.version }))
  }
  const builtExtraction = meta.builtWithExtractionVersion ?? status.builtWithExtractionVersion
  const currentExtraction = meta.currentExtractionVersion ?? status.currentExtractionVersion
  if (typeof builtExtraction === 'number' && typeof currentExtraction === 'number' && builtExtraction < currentExtraction) {
    reasons.push(t('status.reasonExtraction', { built: builtExtraction, current: currentExtraction }))
  }
  if (status.worktreeMismatch === true || meta.worktreeMismatch === true) {
    reasons.push(t('status.reasonWorktree'))
  }
  return reasons
}

/**
 * CG15：会话上报失败后**下一次**退避间隔（毫秒）。1s 起、每次翻倍、封顶 30s；
 * 传 0（上一次成功 / 首次失败）得到首档 1s。
 *
 * 抽出来的意义：这段是「退避」这条修复的全部判定，写错方向（比如忘了封顶或首档
 * 不是 1s）不会报错，只会让失败重试变成打爆宿主或永不重试。
 */
export function nextRetryDelayMs(current) {
  return current === 0 ? 1_000 : Math.min(current * 2, 30_000)
}

/**
 * CG17：关系列表的截断提示；未截断时返回 ''（调用方据此决定要不要渲染那一行）。
 * 以前是静默 slice(0, 30)——用户看到的是「就这么多」，真相是被截了。
 */
export function truncationNote(total, shown, t = identityT) {
  return total > shown ? t('list.truncatedShown', { shown, total }) : ''
}

/**
 * P1 采纳率仪表：把 `/metrics` 的 summary 翻成一行卡片文案（无数据时返回 ''）。
 *
 * 三个刻意的取舍：
 *   - **主口径是「发现类」**（grep/glob/search/find/list）：`read` 占宽口径分母的
 *     绝大多数，而它多半是「打开已知道要改的文件」——codegraph 替代的是「找东西」。
 *     实测宽口径 2.2% / 窄口径 28.8%，只报宽口径会让读者得出「codegraph 没用」的
 *     错误结论。宽口径仍然报出来，但明确标注「含读取」。
 *   - **分母为 0 不显示 0%**，而是明说「还没有发现类调用」——「一次都没探索」与
 *     「探索了但全用 grep」是两回事。
 *   - **未索引项目的数字要标明**：那种项目里模型本来就不该用 codegraph，拿它的
 *     采纳率去评价提示词是错的。
 */
export function adoptionText(summary, t = identityT) {
  if (!summary || typeof summary !== 'object') return ''
  const codegraph = Number(summary.codegraph ?? 0)
  const discovery = Number(summary.discovery ?? 0)
  const file = Number(summary.file ?? 0)
  const other = Number(summary.other ?? 0)
  const discoveryTotal = Number(summary.discoveryTotal ?? discovery + codegraph)
  const indexedNote = summary.indexed === false ? t('meta.adoptionUnindexed') : ''
  // 完全没有记录（连其它工具都没有）才说「没有工具调用记录」；否则要区分
  // 「只有 bash/edit 这类」与「有读取但没有发现类」——两者含义不同。
  if (discoveryTotal === 0 && file === 0) {
    return other === 0
      ? t('meta.adoptionNoRecords')
      : t('meta.adoptionNoDiscoveryCalls', { other })
  }
  if (discoveryTotal === 0) {
    return t('meta.adoptionNoDiscovery', { codegraph, file, other }) + indexedNote
  }
  const narrow = Math.round((codegraph / discoveryTotal) * 100)
  const broad = Math.round((codegraph / (codegraph + file)) * 100)
  const broadNote = file === 0 ? '' : t('meta.adoptionBroad', { broad })
  const otherNote = other === 0 ? '' : t('meta.adoptionOther', { other })
  return t('meta.adoptionMain', { codegraph, discovery, narrow }) + broadNote + otherNote + indexedNote
}

/**
 * P2 项目列表：把绝对路径缩短到「读者还能分辨」的程度。
 *
 * 为什么不全显示：项目路径动辄 60+ 字符，而卡片一行要放好几个按钮——全显示会挤成
 * 一坨省略号，反而谁也认不出。保留**最后两段**（通常是 `仓库/子目录` 或 `父/仓库`），
 * 这是实测最容易区分的粒度；完整路径仍在按钮的 title 里，鼠标一悬停就能确认。
 *
 * CG59：分隔符要认 `\`。以前只按 `/` 切，于是 `C:\Users\me\proj\repo` 整串是**一段**，
 * `parts.length <= 2` 直接原样返回——Windows 上这一列从不缩短，60+ 字符把按钮撑满，
 * 恰好是这条函数要解决的问题（而本包三平台都在 CI 里）。显示统一用 `/`，与卡片上
 * 其它路径文案（都是 POSIX 风格）一致。
 */
export function shortPath(path) {
  if (typeof path !== 'string' || path === '') return ''
  const parts = path.split(/[\\/]/).filter((p) => p !== '')
  if (parts.length <= 2) return path
  return '…/' + parts.slice(-2).join('/')
}

/**
 * 查询串拼装（带前导 `?`，没有参数时返回 ''）。
 *
 * CG51：**数组要逐个 append**。以前统一走 `set(key, String(value))`，于是
 * `{ files: ['a.ts', 'b.ts'] }` 被折成 `files=a.ts%2Cb.ts` 一个值——而宿主侧的
 * `/affected` 是按**重复参数**收的（`getAll('files')`），CLI 于是收到一个名叫
 * `a.ts,b.ts` 的、不存在的文件，多文件「影响面」静默返回空结果（单文件才碰巧对）。
 * 抽到这里是因为它在 factory 闭包里测不到（见本文件头注释的取舍）。
 */
export function buildQuery(params) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item === undefined || item === null || item === '') continue
        search.append(key, String(item))
      }
      continue
    }
    search.set(key, String(value))
  }
  const text = search.toString()
  return text ? '?' + text : ''
}

/** P2 项目列表：「多久之前见过」的人话（秒 / 分 / 小时 / 天）。 */
export function seenAgoText(ms, t = identityT) {
  const value = Number(ms)
  if (!Number.isFinite(value) || value < 0) return ''
  const seconds = Math.floor(value / 1000)
  if (seconds < 60) return t('meta.seenJustNow')
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return t('meta.seenMinutes', { count: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('meta.seenHours', { count: hours })
  return t('meta.seenDays', { count: Math.floor(hours / 24) })
}

/**
 * P3：把状态面板里三个**纯格式化**函数从组件闭包搬到此处——它们此前只能靠「真渲染到
 * 那条分支」才发现写错，而每个都有真实的边界：
 *
 *   - `fmtBytes` 的单位阈值（999 B → 1 kB 还是 999 B？）与小数位切换（`size >= 100`
 *     时不留小数）；
 *   - `fmtNum` 对 `NaN` / `Infinity` / 字符串的处理（状态里出现 `null` 是常态）；
 *   - `fmtTime` 对无法解析的时间串**原样返回**（CLI 换格式时不该显示 `Invalid Date`）。
 *
 * 抽出来之后这些边界进了 vitest（test/client-pure.test.ts）。留在闭包里的只有
 * 「怎么摆 DOM」，那部分由卡片预览夹具（scripts/preview-card.mjs）走真渲染。
 */

/** 本地化数字；非有限值回落占位符（状态里字段缺失是常态，不能显示 NaN）。 */
export function fmtNum(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString() : '—'
}

/**
 * 字节数 → B/kB/MB/GB/TB（十进制 1000 进制，与 CLI 的 dbSizeBytes 口径一致）。
 * 非法值（负数 / 非有限 / 非数字）→ 占位符。
 */
export function fmtBytes(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—'
  const units = ['B', 'kB', 'MB', 'GB', 'TB']
  let size = value
  let unit = 0
  while (size >= 1000 && unit < units.length - 1) {
    size /= 1000
    unit += 1
  }
  // 字节数本身取整；带单位的量值在 >= 100 时不留小数（`451 MB` 比 `451.0 MB` 好读）
  return (unit === 0 ? String(Math.round(size)) : size.toFixed(size >= 100 ? 0 : 1)) + ' ' + units[unit]
}

/**
 * ISO 时间 → 本地时间；**解析不出来就原样返回**。
 *
 * 为什么不是统一显示「—」或「Invalid Date」：这一列的语义是「CLI 说它何时被索引」，
 * 原样透出才能让用户看出「CLI 换了格式」这件事；吞掉它会让人以为索引从未建立。
 */
export function fmtTime(value) {
  if (typeof value !== 'string' || value === '') return '—'
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleString() : value
}

/* ------------------------------------------------------------------ *
 * 功能页：可下钻的「功能树」
 *
 * 用户原话（2026-12-06）：「打开功能界面后，显示的是这个项目的总功能，分别是
 * 小程序、服务器、数据库、后台程序。我点击小程序后，就会显示小程序里的功能，
 * 有通讯、界面显示，点击通讯后分为服务器通讯与设备通讯。像这样的，而不是一行
 * 一行我看不懂的路径。」
 *
 * 所以这一页不是「按几个横切类别列符号」，而是**模块 → 功能域 → 子功能 → 文件**
 * 的下钻。判定全部是规则（特征文件 + 目录 + 文件名），不调模型——交接文档里用户
 * 拍板过「功能页由插件规则统计，不是 AI 生成」。
 *
 * 设计上有一条硬边界：**第三方库和一次性脚本必须先摘出去**。眼疗仪实测 1726 个
 * 文件里 1382 个是 miniprogram_npm / ST 的 Drivers / FreeRTOS，不收起来的话
 * 「通讯」这一类会被厂商库塞满，树就没法看了。
 * ------------------------------------------------------------------ */

/**
 * 旁支类别：从「这个项目有哪些功能」的视角看，这些不是功能。
 *
 * 判定**按顺序**（见 `sideKindOf`），顺序本身是决策：
 * - `backup` 最先：备份目录里的测试文件也算备份，不该让它们污染「测试」统计；
 * - `ide` 次之：`.idea/workspace.xml` 是 IDE 缓存，不是配置也不是功能；
 * - `thirdParty` 在 `tests` 之前：`node_modules/**\/test/**` 是别人的测试。
 */
const SIDE_RE = {
  // `\.?backup`：`.backup/` 也曾被漏掉（实测 default-workspace 有 358 个文件躺在
  // `.backup/` 里，被当成业务模块，占全部业务文件的 1/3）
  backup: /(^|\/)(\.?backup)[-_0-9a-z.]*\//i,
  ide: /(^|\/)(\.idea|\.vscode|\.git|\.gradle|\.settings|\.cache|\.next|\.nuxt|\.tmp)\//i,
  // `dist` 要带后缀一起认：Web 工程常见 `dist-dm` / `dist-test`（实测 150 个产物
  // 文件因此混进业务代码，把一个 480 文件的工程说成 630）；`.umi` 是框架生成的临时目录。
  thirdParty: /(^|\/)(node_modules|miniprogram_npm|bower_components|jspm_packages|vendor|third[_-]?party|Drivers|FreeRTOS|\.pnpm|\.umi|dist([-_.][^/]+)?|build|out)\//,
  // 顶层的临时/分析/产物目录：`_box_analysis`、`_s1test`、`asar-out`…
  // 只认**顶层**（`^`）：`packages/_internal/` 里可能是真业务，不能一刀切。
  scratch: /^(?:_[^/]+|asar-out|out|obj|target|release|coverage)\//i,
  // 顶层的隐藏目录（`.graphflow`、`.cache`）。`.idea/.vscode/.git` 已被上面的 ide 规则
  // 先捕获，这里只兜「认不出来的隐藏目录」。
  hiddenDir: /^\.[^/]+\//,
  scripts: /^(scripts|tools)\//,
  tests: /(^|\/)(__tests__|test|tests|spec|specs|e2e|UTest)\/|(test|spec)\.[a-z]+$|_test\.[a-z]+$|\.test\.[a-z]+$/i,
  docs: /(^|\/)(docs?|documentation)\//i,
  assets: /\.(png|jpe?g|gif|svg|ico|webp|bmp|woff2?|ttf|eot|otf|mp3|mp4|wav|avi|zip|gz|7z|pdf)$/i,
  config: /\.(xml|json|yml|yaml|toml|ini|properties|conf|md|txt|ioc|ld|dict)$/i,
  tooling: /(^|\/)(eslint|prettier|babel|tsconfig|jsconfig|vite|rollup|webpack|postcss|tailwind|jest|vitest|playwright)\.config\.[a-z]+$|(^|\/)\.(eslintrc|prettierrc|babelrc|editorconfig)(\.[a-z]+)?$/i,
}

export const SIDE_KINDS = ['thirdParty', 'tests', 'scripts', 'docs', 'assets', 'config', 'backup', 'scratch']

/** 单个路径 → 旁支类别；是业务代码就返回 undefined。 */
export function sideKindOf(path) {
  const value = String(path ?? '')
  if (value === '') return 'config'
  if (SIDE_RE.backup.test(value)) return 'backup'
  if (SIDE_RE.ide.test(value)) return 'config'
  if (SIDE_RE.thirdParty.test(value)) return 'thirdParty'
  if (SIDE_RE.scratch.test(value)) return 'scratch'
  if (SIDE_RE.hiddenDir.test(value)) return 'scratch'
  // 工具链配置（eslint / vite / tsconfig…）是工程脚手架，不是功能代码
  if (SIDE_RE.tooling.test(value)) return 'config'
  if (SIDE_RE.scripts.test(value)) return 'scripts'
  if (SIDE_RE.tests.test(value)) return 'tests'
  if (SIDE_RE.docs.test(value)) return 'docs'
  if (SIDE_RE.assets.test(value)) return 'assets'
  if (SIDE_RE.config.test(value)) return 'config'
  return undefined
}

/**
 * 「容器目录」：单仓库项目常见的 `src/` `packages/` 这类，它本身不是模块，
 * 需要再下钻一层才看得见模块（`src/api`、`src/ui`、`packages/foo`）。
 *
 * 不把它们下钻的话，`src/a.js` 和 `src/b/c.js` 会全挤进一个叫 `src` 的模块。
 */
const CONTAINER_DIRS = new Set([
  'src', 'source', 'lib', 'libs', 'packages', 'apps', 'modules', 'services',
  'components', 'includes', 'internal', 'pkg', 'cmd',
])
// 注意：**不要**把 `app` / `main` / `code` 这类放进来。它们太常见了，`app/utils/x.js`
// 这种路径一被当容器，模块就碎成 `app/utils`、`app/pages/index`——实测踩过，
// 结果是「小程序」模块找不到了。

/**
 * 模块类型 + **判定依据**：类型决定图标与默认显示名（文案在 i18n 的
 * `summary.module.<kind>`），依据用来在卡片上解释「为什么判成服务端」。
 *
 * 判定看**特征文件**而不是目录名——`bust-app-master`、`bustionTJ2-new` 这类目录
 * 名对人不说明任何事，但 `miniprogram_npm/` + `app.js` 能确定是小程序，
 * `pom.xml` + `src/main/java` 能确定是 Java 服务端。
 *
 * `evidence` 是**技术词**（命中的那个文件名/目录名），不是句子：措辞归 i18n
 * （`summary.module.evidence`），纯函数里出现自然语言就再也翻译不走了。
 */
export function moduleKindEvidence(paths) {
  const has = (re) => paths.some((p) => re.test(p))
  /*
   * 小程序只认 **WeChat 专有标记**。旧规则「app.js + pages/」太松：Web 工程里
   * `src/utils/app.js` + `src/pages/` 到处都是——实测把一个 React 中台
   * 判成了小程序。带 app.js 的项目要同时有 wxml / app.wxss / project.config.json
   * 才算，否则往下走 Web 判定。
   */
  if (has(/(^|\/)app\.json$/i)) return { kind: 'miniapp', evidence: 'app.json' }
  if (has(/(^|\/)miniprogram_npm\//)) return { kind: 'miniapp', evidence: 'miniprogram_npm/' }
  if (
    has(/(^|\/)app\.js$/) && has(/(^|\/)pages\//)
    && (has(/\.wxml$/) || has(/(^|\/)app\.wxss$/) || has(/(^|\/)project\.config\.json$/))
  ) {
    return { kind: 'miniapp', evidence: 'app.js + pages/ + wxml' }
  }
  /*
   * Web 前端。**只能用索引里真能看到的标记**：`package.json` / `index.html`
   * 这类清单与静态文件不进代码索引（实测 950 个文件的 React 工程里一个都没有），
   * 拿它们当判据等于永远判不出来。构建配置与框架入口都是 .ts/.js，索引里有。
   * umi / Ant Design Pro 既没有 index.html 也没有 src/App.*，靠
   * `config/config.ts` 与 `src/pages/` 同时存在才认得出（实测 React 中台的形状）。
   */
  if (has(/(^|\/)(vite|vue|next|nuxt|svelte|astro)\.config\.[a-z]+$/i)) {
    return { kind: 'web', evidence: '*.config.*' }
  }
  if (has(/(^|\/)\.umirc\.(ts|js)$/)) return { kind: 'web', evidence: '.umirc' }
  if (has(/(^|\/)config\/config\.[a-z]+$/) && has(/(^|\/)src\/pages\//)) {
    return { kind: 'web', evidence: 'config/config.* + src/pages/' }
  }
  if (has(/(^|\/)src\/App\.(vue|jsx|tsx|svelte)$/)) return { kind: 'web', evidence: 'src/App.*' }
  if (has(/(^|\/)pom\.xml$/)) return { kind: 'server', evidence: 'pom.xml' }
  if (has(/(^|\/)build\.gradle(\.kts)?$/)) return { kind: 'server', evidence: 'build.gradle' }
  if (has(/(^|\/)src\/main\/java\//)) return { kind: 'server', evidence: 'src/main/java/' }
  // 固件：单看 CMakeLists.txt 不够——眼疗仪是 Keil/MDK 工程，没有 CMakeLists.txt，
  // 但 `APP/` + `Drivers/`（ST HAL）+ `FreeRTOS/` + `Core/` 的组合只会是嵌入式固件。
  if (has(/(^|\/)(Core|APP|Middleware)\//) && has(/(^|\/)(Drivers|FreeRTOS|Board|Libraries|CMSIS)\//)) {
    return { kind: 'firmware', evidence: 'Core/ + Drivers/' }
  }
  if (has(/(^|\/)(stm32|gd32|nrf5?|cmsis)[^/]*\.(h|c)$/i)) {
    return { kind: 'firmware', evidence: 'stm32/gd32/nrf*.c' }
  }
  // 一堆 .c/.h 且没有 C++ 特征：多半是嵌入式固件（demo 里 `src/firmware/` 就是这种，
  // 没有 Drivers/FreeRTOS 可供识别——厂商库被折叠后看不见，只能看代码构成）。
  const cFiles = paths.filter((p) => /\.(c|h|s)$/i.test(p)).length
  const cppFiles = paths.filter((p) => /\.(cpp|cc|cxx|hpp)$/i.test(p)).length
  if (cFiles >= 3 && cppFiles === 0 && cFiles / Math.max(1, paths.length) > 0.6) {
    return { kind: 'firmware', evidence: '.c/.h > 60%' }
  }
  if (has(/\.(pro|pri|ui|qrc)$/i) || has(/(^|\/)mainwindow\.(cpp|h)$/i)) {
    return { kind: 'desktop', evidence: '.pro/.ui/mainwindow' }
  }
  if (has(/\.sql$/i) || has(/(^|\/)migrations?\//i)) {
    return { kind: 'database', evidence: '.sql/migrations' }
  }
  if (has(/(^|\/)package\.json$/)) return { kind: 'library', evidence: 'package.json' }
  return { kind: 'other', evidence: '' }
}

/** 只要类型时用这个（与 `moduleKindEvidence` 同一判据，避免两处规则各写一遍）。 */
export function moduleKindOf(paths) {
  return moduleKindEvidence(paths).kind
}

/**
 * 每个模块类型的功能域规则。`group` 是功能域，`sub` 是可选子功能，
 * 规则**按顺序**匹配——第一条命中为准，所以越具体的放越前。
 *
 * 为什么按目录而不是按文件名：文件名里的 `service` 会把 `ServiceException.java`
 * 误判成「数据存储」（实测踩过），而 `/service/` 目录名几乎不会错。
 */
const FEATURE_SPEC = {
  web: [
    // 入口只认 src 根下的 main/index/app：pages/index.tsx 是页面，不是入口
    { group: 'entry', re: /(^|\/)src\/(main|index|app)\.(js|jsx|ts|tsx|vue)$|(^|\/)main\.(js|jsx|ts|tsx)$/i },
    { group: 'ui', re: /(^|\/)(pages|views|components|containers|layouts|widgets)\//i },
    /*
     * 前端**没有「对外接口」**：`services/` 是调后端的入口，不是暴露给别人。
     * 服务端语义照搬过来会在卡片上出现「对外接口」——实测被用户直接指出来。
     * 所以 web 用自己的三个组：接口调用 / 数据模型 / 路由。
     */
    { group: 'request', re: /(^|\/)(services?|apis?|requests?|interceptors?)\//i },
    // `models/`（Redux / dva 的 state）是数据模型，不是「数据存储」
    { group: 'model', re: /(^|\/)(models?|stores?|redux|reducers?|state)\//i },
    // 路由是前端自己的一层，塞进「中间件与协议」等于没名字
    { group: 'route', re: /(^|\/)(routers?|routes|guards?)\//i },
    /*
     * 前端**没有「后台任务」**：浏览器里跑的不是定时任务/批处理（那是服务端的语义）。
     * `service-worker.js` 是 PWA 运行时，`public/` 的静态资源也不是业务代码——
     * 把它算成「后台任务」实测被用户指出。这里统一归「公共与配置」。
     */
    { group: 'config', re: /(^|\/)(service-worker|sw)\.[a-z]+$/i },
    { group: 'config', re: /(^|\/)(mocks?)\//i },
    { group: 'config', re: /(^|\/)[^/]*\.d\.ts$/i },
    { group: 'comm', re: /(^|\/)(socket|sockets|websocket|ws|mqtt)\//i },
    { group: 'business', re: /(^|\/)(modules?|features?|domain)\//i },
    { group: 'config', re: /(^|\/)(utils?|helpers?|config|configs|constants?|locales?|i18n|typings?|assets?)\//i },
    { group: 'config', re: /(^|\/)global\.(less|css|scss|tsx?|js)$/i },
  ],
  miniapp: [
    { group: 'comm', sub: 'deviceComm', re: /(ble|bluetooth|handshake|deviceprotocol|firmwaretask|wifiscan|wifiprefs|ota)/i },
    { group: 'comm', sub: 'serverComm', re: /(^|\/)(api|apis)\/|http|apihost|trendfetch|request/i },
    { group: 'ui', re: /(^|\/)(pages|components|ec-canvas|canvas|views?)\/|chart|render/i },
    { group: 'storage', re: /(trendstore|globaldata|wifiremember|storage|store|database)/i },
    { group: 'config', re: /(^|\/)app\.js$|(^|\/)config\/|(^|\/)utils\/(tool|logger|helper)/i },
  ],
  server: [
    /*
     * 入口排**第一**：`XxxApplication.java` 常住在根包，但也会被放进业务目录——
     * 实测某个多模块工程里，入口类就住在 `.../service/` 下，排在
     * storage / business 后面就被抢走，入口组凭空少一个。
     */
    { group: 'entry', re: /(^|\/)[A-Z][A-Za-z0-9]*Application\.java$|(^|\/)main\.java$/ },
    /*
     * **类名角色优先于目录暗示**：`notice/OssNoticeInfoController.java` 这类路径里，
     * 目录名说的是「通知渠道」、类名说的是「接口」，目录先命中就会把 controller 算成
     * 「通讯」——实测被用户当场抓到（`全部模块 → 服务端 → 通讯` 里挂着 4 个 Controller）。
     * `*Controller` / `*Endpoint` 是不含糊的角色，排在所有目录规则之前。
     */
    { group: 'api', re: /(^|\/)[A-Z][A-Za-z0-9]*(Controller|Endpoint)\.java$/ },
    /*
     * **顺序的总原则：角色 > 分层目录 > 领域/通道名。**
     * 一个路径里同时出现「这是什么层」与「做什么业务」时，说的是层：
     * `notice/dto/` 是数据模型、`notice/dao/` 是存储、`notice/service/impl/` 是业务逻辑。
     * 旧顺序把「通知渠道」目录排在前面，实测整个 notice 包的 24 个文件
     * （dao / model / service / impl）全被算成「通讯」——用户当场抓到第二例。
     *
     * 第二段：**类名角色**（扁平包结构也认；强到能压过目录）。
     */
    { group: 'model', re: /(^|\/)[A-Z][A-Za-z0-9]*(Vo|VO|Dto|DTO|DO|PO|BO|Pojo)\.java$/ },
    { group: 'business', re: /(^|\/)[A-Z][A-Za-z0-9]*(Service|ServiceImpl|Manager|Biz)\.java$/ },
    { group: 'storage', re: /(^|\/)[A-Z][A-Za-z0-9]*(Dao|Mapper|Repository|Store|Entity)\.java$/ },
    { group: 'task', sub: 'timer', re: /(^|\/)[A-Z][A-Za-z0-9]*(Job|Task|Scheduler)\.java$/ },
    // 第三段：**分层目录**（角色）
    { group: 'api', re: /(^|\/)(controller|controllers|starter|rest|web)\//i },
    { group: 'storage', re: /(^|\/)(dao|mapper|repository|entity|entities|domain)\//i },
    { group: 'storage', re: /(^|\/)(cache|caches|redis)\//i },
    /*
     * 数据模型必须排在 business 前面：`service/vo/` 是模型，不是业务逻辑。
     * `service/` 曾经和 dao/mapper 一起算「数据存储」——实测一份 Java 索引里有
     * 889 个文件住在 service/ 下，卡片上的「数据存储」87% 其实是业务代码。
     */
    { group: 'model', re: /(^|\/)(vo|dto|model|models|po|bo|object|record|enums?)\//i },
    /*
     * 配置类是**弱后缀**，只能排在分层目录之后。一份真实 Java 工程（3809 个索引文件）
     * 里 `*Config` 有 16 个其实是业务模型（`model/TrainPlanExamConfig`、
     * `object/AutoTaskConfig`）——放进角色段会把它们从「数据模型」抢进配置。
     * 排在 model/ 之后：模型仍是模型；`service/config/*`（旧规则被 service/ 抢成业务）
     * 与 `consumer/ConsumerConfig`（截图里混进「后台任务」的那个）归配置。
     */
    { group: 'config', re: /(^|\/)[A-Z][A-Za-z0-9]*(Config|Configuration|Properties)\.java$/ },
    { group: 'business', re: /(^|\/)(service|services|biz|impl|manager|logic)\//i },
    /*
     * 「后台任务」一个桶里其实混着三种东西：定时作业（时间驱动）、MQ 消费（事件驱动）、
     * MQ 发送（常在请求线程里被业务同步调用）。合在一起时卡片只有一句「后台任务」，
     * 用户看不出「有哪些定时作业」和「消费 / 发送哪些消息」——真机截图里 14 个文件
     * （consumer / timer / producer / task）全挤在一页，用户当场问「消费算后台任务吗」。
     * 拆成 mq / timer 两个子功能：分组键与图标不动，只多一层下钻。
     *
     * **`listener/` 不收**：真实工程里 `common/<模块>/listener/` 全是 Flowable 流程事件监听
     * （`FlowFinishedListener` 之类），不是 MQ 消费者——按目录收进来等于把流程引擎的
     * 监听器全标成「MQ 消息」（一份真实工程实测 23 个）。MQ 监听器照旧按 consumer/ 目录认。
     */
    { group: 'task', sub: 'mq', re: /(^|\/)(consumer|consumers|producer|producers|mq|queue)\//i },
    { group: 'task', sub: 'timer', re: /(^|\/)(task|tasks|job|jobs|monitor|schedule|scheduler|timer|timers)\//i },
    // 横切件（拦截器 / 过滤器 / 切面 / 处理器）：按 Spring 的分层归中间件
    { group: 'middleware', re: /(^|\/)(interceptor|interceptors|filter|filters|aspect|aop|handler|handlers|processor|processors)\//i },
    { group: 'config', re: /(^|\/)(common|utils|util|config|configs|constant|constants|helper|helpers)\//i },
    /*
     * 第四段：**接口 / 通道**（对外的东西，弱于分层）。
     * 走到这里说明路径里既没有角色类名、也没有分层目录，剩下的才是「这是哪条通道」；
     * 通知渠道（短信 / 邮件 / 推送）属于这一层，不能压在上面的分类依据之上。
     */
    { group: 'api', re: /(^|\/)(client|clients|feign|remote|rpc|sdk)\//i },
    { group: 'comm', sub: 'mqttComm', re: /(^|\/)(mqtt|ingest|interfaces|net|socket)\//i },
    { group: 'comm', re: /(^|\/)(sms|email|mail|push|notice|notify|wechat)\//i },
    { group: 'comm', re: /(^|\/)[A-Z][A-Za-z0-9]*(Decoder|Encoder|Codec|Protocol)\.java$/ },
    { group: 'ota', re: /(^|\/)ota\//i },
    // `handler/` 目录已归中间件；只有不在该目录下的 `*Handler` 才兜到接口
    { group: 'api', re: /(^|\/)[A-Z][A-Za-z0-9]*Handler\.java$/ },
  ],
  firmware: [
    { group: 'comm', sub: 'deviceComm', re: /(^|\/)(comm|protocol|net|usart|uart|can|ble|wifi|mqtt)/i },
    { group: 'business', re: /(^|\/)(APP|app|tasks?|logic)\// },
    { group: 'middleware', re: /(^|\/)Middleware\//i },
    { group: 'boot', re: /(^|\/)(Core|core)\// },
    { group: 'ui', re: /(^|\/)(ui|display|screen|lcd|oled|gui)\//i },
    { group: 'storage', re: /(^|\/)(storage|flash|fs|eeprom|nvm)\//i },
    { group: 'tests', re: /(^|\/)UTest\//i },
  ],
  desktop: [
    { group: 'entry', re: /(^|\/)main\.(cpp|c|cc)$/i },
    { group: 'comm', sub: 'serverComm', re: /(client|net|socket|http|mqtt|tcp)/i },
    { group: 'ui', re: /(mainwindow|dialog|widget|view|form|panel)/i },
    { group: 'storage', re: /(db|store|config|settings|pref)/i },
  ],
  database: [
    { group: 'schema', re: /(^|\/)(migrations?|schema|tables?)\//i },
  ],
  library: [],
  other: [],
}

/** 某条路径 → 规则命中；没命中返回 undefined（前端归到「其他」）。 */
export function featureRuleOf(kind, path) {
  const rules = FEATURE_SPEC[kind] ?? []
  return rules.find((rule) => rule.re.test(String(path)))
}

/**
 * 一个路径属于哪个模块。
 *
 * 规则按**顶层目录逐个**判断，而不是「整个项目只有一个顶层目录时才下钻」：
 * `src/firmware/x.c` 与 `miniapp/pages/index.js` 并列时，前者该是 `src/firmware`，
 * 后者该是 `miniapp`——一旦按全局判断，`src/` 会被整块当成一个模块，firmware
 * 就被埋进「其他」里了（实测踩过）。
 */
export function moduleRootOf(path) {
  const parts = String(path).split('/')
  if (parts.length <= 1) return ''
  const first = parts[0]
  if (CONTAINER_DIRS.has(first.toLowerCase()) && parts.length > 2) {
    return parts.slice(0, 2).join('/')
  }
  return first
}

/**
 * 文件列表 → 功能树。纯函数，不碰网络。
 *
 * 返回：
 * ```
 * {
 *   modules: [{ root, kind, files, nodes, groups: [{ key, files, nodes, subs: [{ key, files, nodes, items: [{ path, nodes }] }] }] }],
 *   side: { thirdParty, tests, scripts, docs, config, backup },
 *   total,       // 业务文件数
 * }
 * ```
 * `items` 有上限（每个子功能最多 40 个文件）：功能页只看「有哪些文件」，
 * 不列全部——真实项目一个功能域可能有几百个文件。
 */
export function buildFunctionTree(files) {
  const list = Array.isArray(files) ? files : []
  const side = { thirdParty: 0, tests: 0, scripts: 0, docs: 0, assets: 0, config: 0, backup: 0, scratch: 0 }
  const business = []
  const allPaths = []
  for (const file of list) {
    const path = String(file?.path ?? '')
    if (path === '') continue
    allPaths.push(path)
    const kind = sideKindOf(path)
    if (kind !== undefined) { side[kind] += 1; continue }
    business.push({ path, nodes: Number(file?.nodeCount) || 0 })
  }

  const groups = new Map()
  for (const item of business) {
    const root = moduleRootOf(item.path)
    const arr = groups.get(root) ?? []
    arr.push(item)
    groups.set(root, arr)
  }

  const roots = [...groups.keys()]
  const modules = []
  for (const [root, items] of groups) {
    /*
     * 模块类型要拿**全部**路径判（含第三方）：固件正是靠 Drivers/FreeRTOS 认出来的。
     *
     * 但要**排除更深模块的路径**：容器目录会让浅模块与深模块并存（`src/index.js`
     * 归 `src`，`src/api/a.js` 归 `src/api`），不排除的话 `src` 的类型判定会被
     * `src/api/` 里的 pom.xml / Drivers 污染，一个文件的小模块会显示成「服务端」。
     */
    const deeper = roots.filter((other) => other !== root && root !== '' && other.startsWith(root + '/'))
    const scope = root === ''
      ? allPaths.filter((p) => !p.includes('/'))
      : allPaths.filter((p) => p.startsWith(root + '/') && !deeper.some((d) => p.startsWith(d + '/')))
    const { kind, evidence } = moduleKindEvidence(scope)
    modules.push({
      root,
      kind,
      evidence,
      files: items.length,
      nodes: items.reduce((sum, item) => sum + item.nodes, 0),
      groups: buildGroupTree(kind, items),
    })
  }
  modules.sort((a, b) => b.files - a.files)
  return { modules, side, total: business.length }
}

const ITEMS_PER_SUB = 40

function buildGroupTree(kind, items) {
  const buckets = new Map()
  for (const item of items) {
    const rule = featureRuleOf(kind, item.path)
    const groupKey = rule === undefined ? 'other' : rule.group
    const subKey = rule?.sub ?? ''
    const bySub = buckets.get(groupKey) ?? new Map()
    const arr = bySub.get(subKey) ?? []
    arr.push(item)
    bySub.set(subKey, arr)
    buckets.set(groupKey, bySub)
  }

  const out = []
  for (const [key, bySub] of buckets) {
    const subs = []
    for (const [subKey, arr] of bySub) {
      subs.push({
        key: subKey,
        files: arr.length,
        nodes: arr.reduce((sum, item) => sum + item.nodes, 0),
        items: [...arr].sort((a, b) => b.nodes - a.nodes).slice(0, ITEMS_PER_SUB),
      })
    }
    // 子功能多的排前面，同数量按文件数
    subs.sort((a, b) => b.files - a.files)
    out.push({
      key,
      files: subs.reduce((sum, sub) => sum + sub.files, 0),
      nodes: subs.reduce((sum, sub) => sum + sub.nodes, 0),
      subs,
    })
  }
  // 「其他」永远最后；其余按文件数降序
  out.sort((a, b) => {
    if (a.key === 'other') return 1
    if (b.key === 'other') return -1
    return b.files - a.files
  })
  return out
}
