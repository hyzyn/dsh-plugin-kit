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
 * `{ files: ['a.ts', 'b.ts'] }` 被折成 `files=a.ts%2Cb.ts` 一个值——而按重复参数
 * 收的地方（`getAll`）只会看到一个名叫 `a.ts,b.ts` 的东西，多值查询静默返回空
 * （单值才碰巧对）。抽到这里是因为它在 factory 闭包里测不到（见本文件头注释的取舍）。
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

/**
 * 数字框 → 正整数（空 / 小数 / 负数 → undefined，交给 CLI 用默认值）。
 *
 * 为什么不在客户端就报错：卡片上的 `limit` 一直是「非法就回默认」，用户改到一半的
 * 中间态（空串）不该立刻弹红字；而**真的传了**非正整数给宿主会拿到 400——宿主侧
 * `positiveIntParam` 会挡（CLI 对 `-1` 回 exit 0 + 空结果，静默失败，必须挡在进
 * CLI 之前）。所以「非法就传 undefined」和「非法的数字传下去」是两件事，前者是 UX。
 */
export function positiveIntText(raw) {
  const text = String(raw ?? '').trim()
  if (text === '') return undefined
  const value = Number(text)
  return Number.isInteger(value) && value > 0 ? value : undefined
}

/**
 * explore / context 的输出是不是「没命中」。
 *
 * 为什么要判：两者都把 CLI 的 markdown 原样塞进 `<pre>`，没命中时
 *   - context 只回 `## Code Context` + `**Query:** …` 两行；
 *   - explore 回一行 `No relevant code found for "…"`。
 * 用户看到的是个空框，与「面板坏了」无法区分。判据取 CLI 输出的**结构标记**
 * （context 的 `### Entry Points` / `### Related Symbols`、explore 的整行提示），
 * 而不是猜「内容够不够长」——空/非空各有一份**真机抓下来的原样输出**做 fixture
 * （见 test/client-pure.test.ts），所以输出格式一变这里会红，而不是静默失效。
 */
export function queryOutputEmpty(route, output) {
  if (typeof output !== 'string') return true
  if (output.trim() === '') return true
  if (route === 'context') return !/^### (Entry Points|Related Symbols)$/m.test(output)
  // explore 的「没命中」整行就是**输出本身**（前面没有别的标题），所以锚在整串开头：
  // 加 m 旗号会让正文中间出现的同一句也算空（探到的源码里就可能有这句）。
  if (route === 'explore') return /^No relevant code found\b/.test(output.trim())
  return false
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
  // 文件因此混进业务代码，把一个 480 文件的工程说成 630）；`.umi` 是框架生成的临时目录，
  // `.umi-production` 与 `pack.<env>` 是同类构建产物（实测一份 umi 工程光 pack.* 就有
  // 374 个文件、`.umi-production` 44 个，全被当业务代码）；`docs-dist` 是文档站构建输出。
  thirdParty: /(^|\/)(node_modules|miniprogram_npm|bower_components|jspm_packages|vendor|third[_-]?party|Drivers|FreeRTOS|\.pnpm|\.umi([-_.][^/]+)?|pack\.[A-Za-z0-9_-]+|[a-z0-9_-]*[-_]dist([-_.][^/]+)?|dist([-_.][^/]+)?|build|out)\//,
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
  // 压缩/打包产物（*.min.js、*.bundle.js）与 pdf.js 发行目录（pdfjs/）是第三方库原样落地：
  // 不管放在 public/ 还是 resources/static/，都不算项目功能代码——实测 pdfjs 的
  // viewer.js 能在功能组文件列表里排第一（定义数最高），用户一眼就看出识别错了
  if (/\.(min|bundle)\.(js|css)$/i.test(value)) return 'thirdParty'
  if (/(^|\/)pdfjs\//.test(value)) return 'thirdParty'
  if (SIDE_RE.scratch.test(value)) return 'scratch'
  if (SIDE_RE.hiddenDir.test(value)) return 'scratch'
  // 工具链配置（eslint / vite / tsconfig…）是工程脚手架，不是功能代码
  if (SIDE_RE.tooling.test(value)) return 'config'
  if (SIDE_RE.scripts.test(value)) return 'scripts'
  if (SIDE_RE.tests.test(value)) return 'tests'
  if (SIDE_RE.docs.test(value)) return 'docs'
  // 服务端工程打包进 resources/static 的静态页与前端库（RuoYi 式 ajax/libs）不是功能代码；
  // resources/script(s) 下的 .js 是嵌进后端的计算脚本，同样折叠
  if (/(^|\/)resources\/static\//.test(value)) return 'assets'
  if (/(^|\/)resources\/scripts?\//.test(value)) return 'scripts'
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
 * 「源码布局目录」：与上面的容器目录同形，但语义不同——`src/`、`lib/`、
 * `components/` 是**某个模块内部**的源码摆放，不是装模块的容器；`packages/`、
 * `apps/`、`modules/`、`services/` 才是真容器，它的下一级就是模块边界。
 *
 * 这个区分只用在 `buildFunctionTree` 的并回判定上（见 `absorbableInto`）：
 * 容器下钻切出来的子模块若自己没有任何判定证据，且祖先已被证据判定为某种模块，
 * 布局目录下的子模块并回祖先，真容器下的不并。
 */
const SOURCE_LAYOUT_DIRS = new Set([
  'src', 'source', 'lib', 'libs', 'components', 'includes', 'internal', 'pkg', 'cmd',
])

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
 *
 * 每个证据同时带**锚点**（`moduleAnchorOf`）：标记文件坐落在模块根的第几档，
 * 锚点就回退到哪一级——`src/App.*` 的锚点是 `src` 的父目录而不是 `src` 本身。
 * 锚点不进模块对象，只用来在 `buildFunctionTree` 里把容器下钻切碎的子模块并回去。
 */
function evidenceOf(paths) {
  const hit = (re) => paths.find((p) => re.test(p))
  const dirOf = (p) => {
    const i = p.lastIndexOf('/')
    return i < 0 ? '' : p.slice(0, i)
  }
  // 证据文件相对模块根的档数是写死的（src/App.* 在第 2 档），锚点就是把
  // 这几档（目录名 + 文件名）剥掉之后剩下的前缀。
  const dropLast = (p, n) => p.split('/').slice(0, -n).join('/')
  // 目录型标记（miniprogram_npm/、Core/、migrations/）的锚点是该段之前的部分；
  // 文件可以嵌在标记目录任意深处，所以按段找位置，不数档数。
  const beforeSegment = (p, names) => {
    const parts = p.split('/')
    const idx = parts.findIndex((s) => names.includes(s))
    return idx < 0 ? undefined : parts.slice(0, idx).join('/')
  }
  /*
   * 小程序只认 **WeChat 专有标记**。旧规则「app.js + pages/」太松：Web 工程里
   * `src/utils/app.js` + `src/pages/` 到处都是——实测把一个 React 中台
   * 判成了小程序。带 app.js 的项目要同时有 wxml / app.wxss / project.config.json
   * 才算，否则往下走 Web 判定。
   */
  let m = hit(/(^|\/)app\.json$/i)
  if (m) return { kind: 'miniapp', evidence: 'app.json', anchor: dirOf(m) }
  m = hit(/(^|\/)miniprogram_npm\//)
  if (m) return { kind: 'miniapp', evidence: 'miniprogram_npm/', anchor: beforeSegment(m, ['miniprogram_npm']) }
  if (
    hit(/(^|\/)app\.js$/) && hit(/(^|\/)pages\//)
    && (hit(/\.wxml$/) || hit(/(^|\/)app\.wxss$/) || hit(/(^|\/)project\.config\.json$/))
  ) {
    return { kind: 'miniapp', evidence: 'app.js + pages/ + wxml', anchor: dirOf(hit(/(^|\/)app\.js$/)) }
  }
  /*
   * Web 前端。**只能用索引里真能看到的标记**：`package.json` / `index.html`
   * 这类清单与静态文件不进代码索引（实测 950 个文件的 React 工程里一个都没有），
   * 拿它们当判据等于永远判不出来。构建配置与框架入口都是 .ts/.js，索引里有。
   * umi / Ant Design Pro 既没有 index.html 也没有 src/App.*，靠
   * `config/config.ts` 与 `src/pages/` 同时存在才认得出（实测 React 中台的形状）。
   */
  m = hit(/(^|\/)(vite|vue|next|nuxt|svelte|astro)\.config\.[a-z]+$/i)
  if (m) return { kind: 'web', evidence: '*.config.*', anchor: dirOf(m) }
  m = hit(/(^|\/)\.umirc\.(ts|js)$/)
  if (m) return { kind: 'web', evidence: '.umirc', anchor: dirOf(m) }
  if (hit(/(^|\/)config\/config\.[a-z]+$/) && hit(/(^|\/)src\/pages\//)) {
    return { kind: 'web', evidence: 'config/config.* + src/pages/', anchor: dropLast(hit(/(^|\/)config\/config\.[a-z]+$/), 2) }
  }
  m = hit(/(^|\/)src\/App\.(vue|jsx|tsx|svelte)$/)
  if (m) return { kind: 'web', evidence: 'src/App.*', anchor: dropLast(m, 2) }
  m = hit(/(^|\/)pom\.xml$/)
  if (m) return { kind: 'server', evidence: 'pom.xml', anchor: dirOf(m) }
  m = hit(/(^|\/)build\.gradle(\.kts)?$/)
  if (m) return { kind: 'server', evidence: 'build.gradle', anchor: dirOf(m) }
  m = hit(/(^|\/)src\/main\/java\//)
  if (m) {
    const parts = m.split('/')
    let idx = -1
    for (let i = 0; i + 2 < parts.length; i += 1) {
      if (parts[i] === 'src' && parts[i + 1] === 'main' && parts[i + 2] === 'java') { idx = i; break }
    }
    return { kind: 'server', evidence: 'src/main/java/', anchor: idx < 0 ? undefined : parts.slice(0, idx).join('/') }
  }
  // 固件：单看 CMakeLists.txt 不够——眼疗仪是 Keil/MDK 工程，没有 CMakeLists.txt，
  // 但 `APP/` + `Drivers/`（ST HAL）+ `FreeRTOS/` + `Core/` 的组合只会是嵌入式固件。
  const coreHit = hit(/(^|\/)(Core|APP|Middleware)\//)
  if (coreHit && hit(/(^|\/)(Drivers|FreeRTOS|Board|Libraries|CMSIS)\//)) {
    return { kind: 'firmware', evidence: 'Core/ + Drivers/', anchor: beforeSegment(coreHit, ['Core', 'APP', 'Middleware']) }
  }
  m = hit(/(^|\/)(stm32|gd32|nrf5?|cmsis)[^/]*\.(h|c)$/i)
  if (m) return { kind: 'firmware', evidence: 'stm32/gd32/nrf*.c', anchor: dirOf(m) }
  // 一堆 .c/.h 且没有 C++ 特征：多半是嵌入式固件（demo 里 `src/firmware/` 就是这种，
  // 没有 Drivers/FreeRTOS 可供识别——厂商库被折叠后看不见，只能看代码构成）。
  const cFiles = paths.filter((p) => /\.(c|h|s)$/i.test(p)).length
  const cppFiles = paths.filter((p) => /\.(cpp|cc|cxx|hpp)$/i.test(p)).length
  if (cFiles >= 3 && cppFiles === 0 && cFiles / Math.max(1, paths.length) > 0.6) {
    // 比例型证据没有定位到哪一级：锚点留空，由调用方按候选根自身处理
    return { kind: 'firmware', evidence: '.c/.h > 60%', anchor: undefined }
  }
  m = hit(/\.(pro|pri|ui|qrc)$/i) || hit(/(^|\/)mainwindow\.(cpp|h)$/i)
  if (m) return { kind: 'desktop', evidence: '.pro/.ui/mainwindow', anchor: dirOf(m) }
  m = hit(/\.sql$/i)
  if (m) return { kind: 'database', evidence: '.sql/migrations', anchor: dirOf(m) }
  m = hit(/(^|\/)migrations?\//i)
  if (m) return { kind: 'database', evidence: '.sql/migrations', anchor: beforeSegment(m, ['migrations', 'migration']) }
  // 组件库的构建工具链（father / dumi 都是 umi 生态的库构建器）：这类工程没有
  // vite.config 也没有 src/App.*，就用工具配置文件认（实测一份 React 组件库全仓无标记）
  m = hit(/(^|\/)\.(fatherrc|dumirc)\.[a-z]+$/)
  if (m) {
    const base = m.split('/').pop().replace(/\.[a-z]+$/, '')
    return { kind: 'library', evidence: base, anchor: dirOf(m) }
  }
  m = hit(/(^|\/)package\.json$/)
  if (m) return { kind: 'library', evidence: 'package.json', anchor: dirOf(m) }
  return { kind: 'other', evidence: '', anchor: undefined }
}

export function moduleKindEvidence(paths) {
  const { kind, evidence } = evidenceOf(paths)
  return { kind, evidence }
}

/**
 * 判定证据所在的目录。标记文件在模块根的第几档，锚点就回退到哪一级：
 * `proj/src/App.tsx` 的锚点是 `proj`（不是 `proj/src`）、`mod/src/main/java/`
 * 的锚点是 `mod`、项目根的 `vite.config.ts` 的锚点是 ''（空串是合法根）。
 *
 * 返回 undefined 的两种：根本认不出（other），以及证据是比例型的（固件
 * `.c/.h > 60%`——没有哪一个文件能指认模块从哪一级开始）。
 */
export function moduleAnchorOf(paths) {
  return evidenceOf(paths).anchor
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
    { group: 'entry', re: /(^|\/)src\/(main|index|app)\.(js|jsx|ts|tsx|vue)$|(^|\/)main\.(js|jsx|ts|tsx)$|(^|\/)entrys?\//i },
    { group: 'ui', re: /(^|\/)(pages|views|components|containers|layouts|widgets)\//i },
    /*
     * 前端**没有「对外接口」**：`services/` 是调后端的入口，不是暴露给别人。
     * 服务端语义照搬过来会在卡片上出现「对外接口」——实测被用户直接指出来。
     * 所以 web 用自己的三个组：接口调用 / 数据模型 / 路由。
     * `http/` 目录同理：axios 封装常住在那里，也是调后端的一层。
     */
    { group: 'request', re: /(^|\/)(services?|apis?|requests?|interceptors?|http)\//i },
    // 单文件分层（小工程的 src/api.js）：目录规则认不出文件名的那一层，单列一条
    { group: 'request', re: /(^|\/)src\/(apis?|services?)\.[a-z]+$/i },
    // `models/`（Redux / dva 的 state）是数据模型，不是「数据存储」
    { group: 'model', re: /(^|\/)(models?|stores?|redux|reducers?|state)\//i },
    { group: 'model', re: /(^|\/)src\/(stores?|models?)\.[a-z]+$/i },
    // 路由是前端自己的一层，塞进「中间件与协议」等于没名字
    { group: 'route', re: /(^|\/)(routers?|routes|guards?)\//i },
    { group: 'route', re: /(^|\/)src\/(routers?|routes)\.[a-z]+$/i },
    /*
     * 前端**没有「后台任务」**：浏览器里跑的不是定时任务/批处理（那是服务端的语义）。
     * `service-worker.js` 是 PWA 运行时，`public/` 的静态资源也不是业务代码——
     * 把它算成「后台任务」实测被用户指出。这里统一归「公共与配置」。
     */
    { group: 'config', re: /(^|\/)(service-worker|sw)\.[a-z]+$/i },
    { group: 'config', re: /(^|\/)(service-?workers?|serviceWork)\//i },
    { group: 'config', re: /(^|\/)(mocks?)\//i },
    { group: 'config', re: /(^|\/)[^/]*\.d\.ts$/i },
    { group: 'comm', re: /(^|\/)(socket|sockets|websocket|ws|mqtt)\//i },
    { group: 'business', re: /(^|\/)(modules?|features?|domain)\//i },
    // common/ 是前端的杂物间：hooks、字典、打印等都在里面，归公共层（其中的 http/
    // 已在上面归接口调用）；lang/ 是多语言字典，types/ 里全是共享类型，public/ 是静态运行时文件。
    { group: 'config', re: /(^|\/)(utils?|helpers?|hooks?|composables?|common|config|configs|constants?|locales?|lang|langs|i18n|typings?|types?|assets?|public)\//i },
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
    // Param/Response/Request/Return/Result 同样是 DTO 的尾巴（生成客户端与手写接口类共用）
    { group: 'model', re: /(^|\/)[A-Z][A-Za-z0-9]*(Vo|VO|Dto|DTO|DO|PO|BO|Pojo|Param|Response|Request|Return|Result)\.java$/ },
    { group: 'business', re: /(^|\/)[A-Z][A-Za-z0-9]*(Service|ServiceImpl|Manager|Biz)\.java$/ },
    { group: 'storage', re: /(^|\/)[A-Z][A-Za-z0-9]*(Dao|Mapper|Repository|Store|Entity)\.java$/ },
    { group: 'task', sub: 'timer', re: /(^|\/)[A-Z][A-Za-z0-9]*(Job|Task|Scheduler)\.java$/ },
    // Mq 前缀类名不管住在哪个目录（stream/ 等）都是消息侧
    { group: 'task', sub: 'mq', re: /(^|\/)Mq[A-Z][A-Za-z0-9]*\.java$/ },
    // 第三段：**分层目录**（角色）
    { group: 'api', re: /(^|\/)(controller|controllers|starter|rest|web)\//i },
    { group: 'storage', re: /(^|\/)(dao|mapper|repository|entity|entities|domain|persistence)\//i },
    { group: 'storage', re: /(^|\/)(cache|caches|redis)\//i },
    /*
     * 数据模型必须排在 business 前面：`service/vo/` 是模型，不是业务逻辑。
     * `service/` 曾经和 dao/mapper 一起算「数据存储」——实测一份 Java 索引里有
     * 889 个文件住在 service/ 下，卡片上的「数据存储」87% 其实是业务代码。
     */
    { group: 'model', re: /(^|\/)(vo|dto|model|models|po|bo|object|record|enums?|excel)\//i },
    /*
     * 配置类是**弱后缀**，只能排在分层目录之后。一份真实 Java 工程（3809 个索引文件）
     * 里 `*Config` 有 16 个其实是业务模型（`model/TrainPlanExamConfig`、
     * `object/AutoTaskConfig`）——放进角色段会把它们从「数据模型」抢进配置。
     * 排在 model/ 之后：模型仍是模型；`service/config/*`（旧规则被 service/ 抢成业务）
     * 与 `consumer/ConsumerConfig`（截图里混进「后台任务」的那个）归配置。
     */
    { group: 'config', re: /(^|\/)[A-Z][A-Za-z0-9]*(Config|Configuration|Properties|Constants?)\.java$/ },
    // package-info.java 是空文件（只有包注解），归公共层而不是跟着所在目录跑
    { group: 'config', re: /(^|\/)package-info\.java$/ },
    // listener/ 是事件处理入口（业务侧消费自己发的事件），归业务逻辑不归 MQ——流程监听器同理；
    // assembler/ 是 DDD 应用层的组装器。application/ 目录名不收：它也常当顶级模块名
    // （application/ems/…），收了会把整个模块的 common/config 文件吸进业务逻辑（电池实测）
    { group: 'business', re: /(^|\/)(service|services|biz|impl|manager|logic|listener|listeners|assemblers?)\//i },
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
    // 横切件（拦截器 / 过滤器 / 切面 / 处理器）：按 Spring 的分层归中间件；
    // 类名以 Aspect/Interceptor/Filter 结尾的同样是横切件，不依赖目录名。
    // 目录规则带守卫：子包已经是 utils/constants 等公共层时按分层归配置，
    // 不被上层包名（如 security/）吸进中间件——security/utils 下的工具类、
    // security/constants 下的枚举常量不是横切件（用户当场抓到）
    { group: 'middleware', re: /(^|\/)[A-Z][A-Za-z0-9]*(Aspect|Interceptor|Filter)\.java$/ },
    { group: 'middleware', re: /(^|\/)(interceptor|interceptors|filter|filters|aspect|aop|handler|handlers|processor|processors|validator|validators|security|annotation|annotations|serializer|serializers|converter|converters)\/(?!.*\b(?:utils?|constants?|common|config|helpers?|exceptions?)\/)/i },
    // exception/（异常类）、properties/（配置属性对象）、support/（支撑类）、
    // runner/（启动运行器）、generator/（编号生成器）是各工程的公共层杂物间
    { group: 'config', re: /(^|\/)(common|utils|util|config|configs|constant|constants|helper|helpers|exception|exceptions|properties|support|runner|runners|generators?)\//i },
    /*
     * 第四段：**接口 / 通道**（对外的东西，弱于分层）。
     * 走到这里说明路径里既没有角色类名、也没有分层目录，剩下的才是「这是哪条通道」；
     * 通知渠道（短信 / 邮件 / 推送）属于这一层，不能压在上面的分类依据之上。
     */
    { group: 'api', re: /(^|\/)(client|clients|feign|remote|rpc|sdk|facade|outbound|proxy|webservice|webservices)\//i },
    { group: 'comm', sub: 'mqttComm', re: /(^|\/)(mqtt|ingest|interfaces|net|socket)\//i },
    { group: 'comm', re: /(^|\/)(sms|email|mail|push|notice|notify|wechat)\//i },
    { group: 'comm', re: /(^|\/)[A-Z][A-Za-z0-9]*(Decoder|Encoder|Codec|Protocol)\.java$/ },
    { group: 'ota', re: /(^|\/)ota\//i },
    // 生成的客户端桩（Axis/JAX-WS 的 *Stub / *PortType / *ServiceLocator）是对下游系统的调用面
    { group: 'api', re: /(^|\/)[A-Z][A-Za-z0-9]*(Stub|PortType|ServiceLocator)\.java$/ },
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
  library: [
    { group: 'entry', re: /(^|\/)src\/(index|main)\.(ts|tsx|js|jsx)$|^index\.(ts|tsx|js|jsx)$/i },
    { group: 'ui', re: /(^|\/)(components?|widgets?)\//i },
    { group: 'config', re: /(^|\/)(lib|utils?|helpers?|common|config|constants?)\//i },
    { group: 'config', re: /(^|\/)[^/]*\.d\.ts$/i },
  ],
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
 * 无证据的子模块能不能并回祖先模块（buildFunctionTree 第二趟用）。
 *
 * 祖先已被证据判定、且子模块走的是源码布局目录时才并：单 app 工程的
 * 「src/views」是页面层不是模块，并回祖先；多包工程的「packages/foo」
 * 自己没被索引到标记时仍是独立模块——它是真边界，并进根模块清单就塌了。
 * 「pages/」「app/」「public/」是框架强制的根目录，只在祖先已判定为
 * Web 前端时才并（Next 的 app router 就是这种形状）；「config/」是应用级配置目录，
 * 祖先已判定类型时直接并回（umi 老工程的 config/config.*.js 就住在这种目录里）。
 */
function absorbableInto(root, ancestor, ancestorKind) {
  const below = ancestor === '' ? root : root.slice(ancestor.length + 1)
  const seg = below.split('/')[0].toLowerCase()
  if (SOURCE_LAYOUT_DIRS.has(seg)) return true
  if (ancestor !== '' && ancestor.split('/').every((s) => SOURCE_LAYOUT_DIRS.has(s.toLowerCase()))) return true
  if (seg === 'config') return true
  return ancestorKind === 'web' && (seg === 'pages' || seg === 'app' || seg === 'public')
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
  /*
   * 第一趟：每个候选模块按旧口径判类型 + 锚点（作用域排除更深候选，与从前一致）。
   * 模块类型要拿**全部**路径判（含第三方）：固件正是靠 Drivers/FreeRTOS 认出来的。
   * 但要**排除更深模块的路径**：容器目录会让浅模块与深模块并存（`src/index.js`
   * 归 `src`，`src/api/a.js` 归 `src/api`），不排除的话 `src` 的类型判定会被
   * `src/api/` 里的 pom.xml / Drivers 污染，一个文件的小模块会显示成「服务端」。
   * 锚点给出「证据眼里的模块起点」：候选 `src` 的证据是 src/App.*，锚点在其上一级。
   */
  const infos = new Map()
  for (const root of roots) {
    const deeper = roots.filter((other) => other !== root && root !== '' && other.startsWith(root + '/'))
    const scope = root === ''
      ? allPaths.filter((p) => !p.includes('/'))
      : allPaths.filter((p) => p.startsWith(root + '/') && !deeper.some((d) => p.startsWith(d + '/')))
    const { kind, evidence, anchor } = evidenceOf(scope)
    // 锚点必须站在候选根这一支上（祖先或自身）：证据文件在候选内部更深处时
    // 锚点会落到候选之下（如 sql/sub/x.sql 的锚点是 sql/sub），那不是模块起点。
    const anchorOk = anchor !== undefined && (anchor === '' || root === anchor || root.startsWith(anchor + '/'))
    infos.set(root, {
      kind,
      evidence,
      implied: kind === 'other' ? undefined : anchorOk ? anchor : root,
    })
  }

  /*
   * 第二趟：把候选根换成有效根。
   * - 有证据的候选以锚点为准（`src` → 项目根、`demo/src/main` → `demo`）；
   * - 没证据的候选并回最近的有证据祖先（条件见 `absorbableInto`）：`src/views`
   *   这类源码层自己没有任何标记，留在原地只会得到一屏「其他」模块、且全员未归类；
   * - 两者都不沾的保持原样（多包工程的无标记子包、纯下钻的散目录）。
   */
  /*
   * 虚拟祖先（不是候选根的路径前缀）：老 umi 工程没有项目根文件、
   * 「src」下面也没有直属文件，候选只剩 src/pages、config 这类细条，
   * 任何单个候选的作用域都凑不齐 config/config.* + src/pages 的证据对，
   * 但项目根前缀的全局作用域可以。所以无证据候选除了找候选祖先，
   * 还要按路径前缀往上找（从近到远），前缀的证据拿全部子树算。
   * 锚点必须站在前缀这一支上：证据若只来自更深的兄弟模块（锚点在其下），
   * 前缀本身不算被判定——那份证据不许把祖先冒充成已判定模块。
   */
  const virtualCache = new Map()
  const virtualInfo = (prefix) => {
    if (virtualCache.has(prefix)) return virtualCache.get(prefix)
    const scope = prefix === '' ? allPaths : allPaths.filter((p) => p.startsWith(prefix + '/'))
    const { kind, anchor } = evidenceOf(scope)
    const anchorOk = anchor !== undefined && (anchor === '' || prefix === anchor || prefix.startsWith(anchor + '/'))
    const result = kind === 'other' || !anchorOk ? undefined : { kind, implied: anchor }
    virtualCache.set(prefix, result)
    return result
  }

  const effectiveRootOf = (root) => {
    const info = infos.get(root)
    if (info.implied !== undefined) return info.implied
    const parts = root.split('/')
    const prefixes = []
    for (let i = parts.length - 1; i >= 1; i -= 1) prefixes.push(parts.slice(0, i).join('/'))
    prefixes.push('')
    for (const prefix of prefixes) {
      const cand = infos.get(prefix)
      if (cand !== undefined && cand.implied !== undefined && absorbableInto(root, prefix, cand.kind)) return cand.implied
      // 候选存在但没证据（或证据不许并）时再看虚拟祖先：候选的作用域比子树窄，
      // 老 umi 工程的证据对正是被候选作用域拆开的（config 候选与 src/pages 候选各缺一半）
      const virt = virtualInfo(prefix)
      if (virt === undefined) continue
      if (!absorbableInto(root, prefix, virt.kind)) continue
      return virt.implied
    }
    return root
  }

  const effGroups = new Map()
  for (const item of business) {
    const root = effectiveRootOf(moduleRootOf(item.path))
    const arr = effGroups.get(root) ?? []
    arr.push(item)
    effGroups.set(root, arr)
  }

  const effRoots = [...effGroups.keys()]
  const modules = []
  for (const [root, items] of effGroups) {
    /*
     * 合并后的模块按有效根重新判一次类型。根模块的作用域随之放宽：被并进来的
     * `src/` 不再是深根，`src/App.*` 与根上的构建配置落在同一份作用域里；
     * 仍要排除其它有效根（多包工程里兄弟包的标记不许污染根模块）。
     */
    const deeper = effRoots.filter((other) => other !== root && root !== '' && other.startsWith(root + '/'))
    const scope = root === ''
      ? allPaths.filter((p) => !effRoots.some((d) => d !== '' && p.startsWith(d + '/')))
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
