/* eslint-disable */
/**
 * @hyzyn/dsh-codegraph — 浏览器半体（**源码**）。包根的 client.js 是它的构建产物：
 * `pnpm --filter @hyzyn/dsh-codegraph build` 经 scripts/build-client.mjs 产出
 * （去掉下面那行对 pure.js 的 import，再把 pure.js 的 `export` 前缀剥掉后内联进
 * factory），CI 的 artifact-diff 以逐字节一致为闸——以前是手写产物、与源码之间
 * 没有闸，漂移 CI 看不见（CG28）。
 *
 * 纯逻辑（无 DOM / React 依赖的判定）放 client-src/pure.js，因为那边能进 vitest；
 * 本文件里剩下的都是 React 组件与宿主交互，没有测试底座。新增纯判定请加到 pure.js，
 * 不要写回这里的闭包。
 * 设置面：0.2.0-rc.1 起挂 plugins.bundle.config（插件详情页「说明」下方内联），
 * 旧宿主回退到 0.1.6 线的 plugins.row.config / ≤0.1.5 的 settings.plugin.item，跨版本兼容。
 * 纯前端 React 卡片，宿主经 client-modules 的 combo 路由（/plugins/??<id>/client.js&rev=…）
 * 按 boot graph 下发的 URL 提供；单包直链 /plugins/@hyzyn/dsh-codegraph/client.js 在
 * 当前 DSH（0.1.5-rc.2）上不再直接可用。
 */

window.__ModuleLoader__.load({
  id: '@hyzyn/dsh-codegraph',
  factory: (require) => {
    const exports = {}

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
    const REL_LIMIT = 30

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

    function staleReasons(status, t = identityT) {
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
    function nextRetryDelayMs(current) {
      return current === 0 ? 1_000 : Math.min(current * 2, 30_000)
    }

    /**
     * CG17：关系列表的截断提示；未截断时返回 ''（调用方据此决定要不要渲染那一行）。
     * 以前是静默 slice(0, 30)——用户看到的是「就这么多」，真相是被截了。
     */
    function truncationNote(total, shown, t = identityT) {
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
    function adoptionText(summary, t = identityT) {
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
    function shortPath(path) {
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
    function buildQuery(params) {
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
    function positiveIntText(raw) {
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
    function queryOutputEmpty(route, output) {
      if (typeof output !== 'string') return true
      if (output.trim() === '') return true
      if (route === 'context') return !/^### (Entry Points|Related Symbols)$/m.test(output)
      // explore 的「没命中」整行就是**输出本身**（前面没有别的标题），所以锚在整串开头：
      // 加 m 旗号会让正文中间出现的同一句也算空（探到的源码里就可能有这句）。
      if (route === 'explore') return /^No relevant code found\b/.test(output.trim())
      return false
    }

    /** P2 项目列表：「多久之前见过」的人话（秒 / 分 / 小时 / 天）。 */
    function seenAgoText(ms, t = identityT) {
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
    function fmtNum(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString() : '—'
    }

    /**
     * 字节数 → B/kB/MB/GB/TB（十进制 1000 进制，与 CLI 的 dbSizeBytes 口径一致）。
     * 非法值（负数 / 非有限 / 非数字）→ 占位符。
     */
    function fmtBytes(value) {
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
    function fmtTime(value) {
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

    const SIDE_KINDS = ['thirdParty', 'tests', 'scripts', 'docs', 'assets', 'config', 'backup', 'scratch']

    /** 单个路径 → 旁支类别；是业务代码就返回 undefined。 */
    function sideKindOf(path) {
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

    function moduleKindEvidence(paths) {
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
    function moduleAnchorOf(paths) {
      return evidenceOf(paths).anchor
    }

    /** 只要类型时用这个（与 `moduleKindEvidence` 同一判据，避免两处规则各写一遍）。 */
    function moduleKindOf(paths) {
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
    function featureRuleOf(kind, path) {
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
    function moduleRootOf(path) {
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
    function buildFunctionTree(files) {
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

    const React = require('react')
    const { jsx, jsxs } = require('react/jsx-runtime')

    /* ================================ 国际化 ================================ */

    /*
     * 界面文案走宿主 `@deepseek-ai/dsh-client-locale` 的目录（方案见 docs/i18n.md）。
     * **文案里不许出现字面 `**`**（CG64）：浏览器半体没有 markdown 渲染器，用户看到的就是两个星号；
     * 强调用「」/ “” 或直接换行。
     * 目录**内联在 client-src/index.js**（不是单独一个模块）：本包的 scripts/build-client.mjs
     * 是文本变换脚本，产物必须是单文件，遇到任何残留 import 直接 exit(1)——为目录去改构建
     * 脚本得不偿失。下面这一对目录由 `scripts/check-i18n.mjs` 静态校验：zh/en 键集一致、
     * `{name}` 占位符两边一致、代码里 `t('…')` 用到的键必须在这里有定义。
     *
     * 本文件的界面是 React（jsx/jsxs）渲染，没有手拼 HTML 串，所以不需要 esc()：转义由
     * React 负责（mcp / prompt 那两个包是手拼 innerHTML，那边才必须 esc(t(…))）。
     *
     * **模块级常量里的 `t()` 必须走 getter**：`t()` 在模块加载时求值等于把当前语言冻住
     * （`installI18n(ctx)` 要等 apply 才跑，语言切换也不会重算）——`RESULT_TABS` 的 label
     * 因此写成 getter。
     */
    /* ==== dsh-i18n:begin ==== */
    const I18N_NS = 'codegraph'
    const I18N_ZH = {
      'card.desc': '代码图谱：索引状态、符号搜索、callers/callees/impact、一键 sync/index。',
      'card.summary': '代码图谱：索引状态、符号搜索、探索/上下文、一键 sync/index。',
      'panel.title': 'Codegraph 控制台',
      'panel.tabSearch': '搜索结果',
      'panel.tabDetail': '符号详情',
      'panel.cancelTitle': '终止正在跑的 codegraph CLI（SIGTERM，3s 后整组 SIGKILL）',
      'panel.groupTarget': '目标项目',
      'panel.groupStatus': '索引状态',
      'panel.groupMaintenance': '索引维护',
      'panel.groupDiagnostics': '诊断',
      'panel.groupSearch': '搜索与查询',
      'panel.groupResults': '结果',
      'panel.groupAgent': 'Agent 集成',
      'panel.movedTitle': '索引维护与符号查询已移到「项目汇总」',
      'panel.movedHint': '左栏「项目汇总」→ 选项目 → 维护 / 查询。这里保留接线、索引状态与诊断。',
      'panel.openSummary': '打开项目汇总',
      'panel.rowLifecycle': '生命周期',
      'panel.rowDiagnostics': '查看与诊断',
      'panel.rowOtherQueries': '其他查询',
      'panel.rowFollow': '跟随与提示词',
      'panel.rowMcp': 'MCP 挂载',
      'panel.setDefaultTitle': '把当前路径持久化为默认项目（同时关闭「跟随当前项目」，避免被会话切换顶掉），codegraph MCP 服务器的工作目录随之热切换',
      'panel.seenProjects': '已见项目',
      'panel.defaultProject': '(默认项目)',
      'panel.rawStatusJson': '原始 JSON（status --json）',
      'panel.refreshingAria': '正在读取索引状态',
      'panel.refreshAria': '刷新索引状态',
      'panel.refreshingTitle': '正在读取索引状态…',
      'panel.refreshTitle': '重新读取 `codegraph status --json`，刷新本组的索引状态（不会重建索引）',
      'panel.confirmInitTitle': '再点一次即在 {path} 里创建 .codegraph/ 并建立首次索引',
      'panel.initTitle': 'codegraph index / sync 都要求项目先初始化过（干净目录会报 “CodeGraph not initialized”）。这个按钮在该目录跑一次 `codegraph init`。',
      'panel.syncTitle': 'codegraph sync：增量同步索引（只更新改动的部分；全量重建用右边的「重建索引」）',
      'panel.unlockTitle': 'codegraph unlock：清掉挡住索引的陈旧锁文件（索引被强杀后常见）。没锁时什么也不做',
      'panel.confirmUninitTitle': '再点一次即删除 {path} 的 .codegraph/（索引数据全部丢失，源文件不动）',
      'panel.uninitTitle': 'codegraph uninit：删除该项目的 .codegraph/（索引数据全部丢失，源文件不动）。这是本卡片唯一的删除类动作',
      'panel.reprobeTitle': '重跑一次 `<command> --version`：CLI 是后装的、或 command 改成了绝对路径时，无需重启宿主即可恢复',
      'panel.diagnoseTitle': '收集一段可直接复制的诊断文本：CLI 探测实测原文、托管行与补丁区块（值已脱敏）、索引状态、codegraph daemon 与日志尾、最近一次 CLI 失败',
      'panel.reportSummary': '诊断包（可整段复制贴 issue）',
      'panel.telemetryOn': '匿名用量统计：已开启（init / 重建索引会上报）· 关闭：`codegraph telemetry off` 或 `CODEGRAPH_TELEMETRY=0`',
      'panel.telemetryOff': '匿名用量统计：已关闭',
      'panel.telemetryUnknown': '匿名用量统计：状态未知（CLI 输出未含可识别的状态行）',
      'panel.exploreTitle': 'codegraph explore：与 MCP 的 codegraph_explore 同输出（相关符号源码 + 调用路径）。用左侧搜索框里的关键词',
      'panel.contextTitle': 'codegraph context：为一个任务组装上下文（相关符号 + 关系 + 代码块）。用左侧搜索框里的关键词',
      'panel.kindTitle': 'codegraph query -k/--kind：按节点类型过滤（function / class / method / interface / type_alias / constant / variable / property / file / import）',
      'panel.limitTitle': 'codegraph query -l/--limit：返回条数上限（默认 20）。callers/callees 也吃这个值',
      'panel.filesTitle': 'codegraph files --json：列出索引里的文件结构（语言 / 符号数 / 大小）。不吃搜索框的关键词',
      'panel.symbolDetail': '符号详情：{name}',
      'panel.callers': '调用者 (callers)',
      'panel.callees': '被调用 (callees)',
      'panel.impactTitle': '影响面 (impact) · {nodes} 个节点 / {edges} 条边',
      'panel.affectedSymbols': '受影响符号',
      'panel.rawDetailJson': '原始 JSON（node / callers / callees / impact）',
      'panel.followTitle': '开启后：会话切到某个已索引项目时，MCP 托管行的 cwd 自动对齐它；会话目录没有索引时回落到默认项目。「设为默认项目」会关掉它（那是一次显式指定）',
      'panel.announceTitle': '向 agent 注入本插件的能力公告（一段中文提示，告诉模型有这张卡片）',
      'panel.announceDisabled': 'codegraph CLI 不可用，公告不会注入',
      'panel.guidanceTitle': '注入 CodeGraph 使用指引（CODEGRAPH_START 区块：何时优先用 codegraph、失败怎么兜底）',
      'panel.guidanceDisabled': 'codegraph CLI 不可用，使用指引不会注入',
      'panel.onlyWhenIndexedTitle': '默认开：只在会话目录（到 git 根为止）有有效 .codegraph/ 索引时才向该会话注入提示并在 per-agent 下提供工具；纯文档 / 日常对话工作区 0 占用。提示词与工具绑定在会话创建时锁定，改动对新会话生效',
      'panel.perAgentTitle': '每 agent 一个独立的 codegraph MCP 进程（cwd = 该 agent 会话的索引根）：多项目并行时不再共享一个全局 cwd，也不再需要写盘热切换。代价是每个 agent 一个子进程（约 40MB 内存 / 每个），且只有会话目录真的「有索引」时才挂。',
      'panel.perAgentReason': '前提不成立',
      'panel.perAgentTail': '（当前仍是单服务器按会话热切换，功能正常）',
      'panel.perAgentFallback': '⚠ per-agent 未生效，已退回 managed：{reason}{tail}',
      'panel.perAgentActiveTitle': '每个 agent 一个独立的 codegraph MCP 进程；会话目录没有可用索引的 agent 不会挂载（避免拿到别的项目上下文）',
      'panel.perAgentActive': 'per-agent 生效中：已挂载 {count} 个 agent 的独立 MCP 进程。全局托管行已挂起（disabled: true），切回 managed 会自动恢复。',
      'panel.adoptionTitle': '来自宿主的内存计数（session/event 的 tool/call），宿主重启即归零；项目按索引根归并。「文件探索」= grep/glob/read 这类本可交给 codegraph 的工具，bash 等不计入',
      'btn.cancel': '取消',
      'btn.setDefault': '设为默认项目',
      'btn.confirmInit': '确认初始化？',
      'btn.initIndex': '初始化索引',
      'btn.reindex': '重建索引',
      'btn.unlock': '解锁',
      'btn.confirmUninit': '确认撤销？',
      'btn.uninit': '撤销索引',
      'btn.reprobe': '重新探测',
      'btn.diagnose': '诊断包',
      'btn.copy': '复制',
      'btn.search': '搜索',
      'btn.explore': '探索',
      'btn.context': '上下文',
      'btn.files': '文件',
      'field.kind': '类型',
      'field.limit': '上限',
      'placeholder.projectPath': '项目路径（留空使用默认）',
      'placeholder.searchSymbol': '搜索符号，例如 definePlugin',
      'placeholder.kindAny': '任意（function…）',
      'check.followSession': '跟随当前项目',
      'check.announce': '向 agent 公告能力',
      'check.guidance': '注入使用指引',
      'check.onlyWhenIndexed': '仅在已索引工作区启用',
      'check.perAgent': 'per-agent MCP 隔离',
      'hint.queryButtons': '搜索 = 符号列表（可点进详情）· 探索 = 相关符号源码 + 调用链 · 上下文 = 为任务组装上下文 · 三者都用左侧关键词',
      'list.statusEmpty': '还没读取到索引状态。',
      'list.noIndexHint': '该目录还没有索引：点下方「初始化索引」即可在本目录跑一次 `codegraph init`（只创建 .codegraph/，源文件不动；可用 `codegraph uninit` 撤销）。',
      'list.noSymbols': '没有匹配的符号。换个关键词，或去掉「类型」过滤。',
      'list.noCallers': '没有调用者',
      'list.noCallees': '没有下游调用',
      'list.noAffected': '没有受影响的符号',
      'list.noResult': '（还没有结果）',
      'list.emptyJson': '（空）',
      'list.noOutput': '（无输出）',
      'list.outputTruncated': '输出较长：只显示了前 {shown} 字符（共 {total} 字符）',
      'list.loadingSymbol': '正在加载符号详情…',
      'list.separator': '；',
      'list.truncatedShown': '已显示前 {shown} 条，共 {total} 条',
      'status.reasonReindex': 'CLI 建议重建索引（reindexRecommended）',
      'status.reasonBuiltWith': '索引由 CLI {built} 构建，当前 CLI 是 {current}',
      'status.reasonExtraction': '索引的提取器版本 {built} 已落后于当前的 {current}',
      'status.reasonWorktree': '索引与当前 worktree 不匹配',
      'meta.adoptionNoRecords': '采纳率：本次宿主运行期间该项目还没有工具调用记录',
      'meta.adoptionNoDiscoveryCalls': '采纳率：还没有探索类调用（另 {other} 次其它工具，如 bash / edit）',
      'meta.adoptionNoDiscovery': '采纳率：还没有发现类调用（codegraph {codegraph} 次 / 读取 {file} 次；另 {other} 次其它工具）',
      'meta.adoptionUnindexed': '（该项目未索引，这个数字不代表提示词效果）',
      'meta.adoptionMain': '采纳率：codegraph {codegraph} 次 / 发现类 {discovery} 次 → {narrow}%',
      'meta.adoptionBroad': '（宽口径含读取 {broad}%）',
      'meta.adoptionOther': '（另 {other} 次其它工具）',
      'meta.seenJustNow': '刚刚',
      'meta.seenMinutes': '{count} 分钟前',
      'meta.seenHours': '{count} 小时前',
      'meta.seenDays': '{count} 天前',
      'badge.notIndexed': ' · 未索引',
      'status.mcpUnknown': 'MCP：状态未知',
      'status.mcpOwn': 'MCP：已托管（本插件维护工作目录）· cwd {cwd}{disabled}{deadCwd}{following}{note}',
      'status.mcpAligned': 'MCP：已对齐 MCP 卡片里的行 · cwd {cwd}{disabled}{deadCwd}{following}{note}',
      'status.mcpExternal': 'MCP：检测到手工配置行，插件不接管',
      'status.mcpUntracked': 'MCP：{note}',
      'status.mcpUnmanaged': '未托管',
      'status.mcpDisabled': ' · 已停用',
      'status.mcpCwdUnset': '(未设置)',
      'status.deadCwd': ' · ⚠ cwd 目录已不存在',
      'status.followingSession': ' · 跟随会话 {path}',
      'status.notAProjectWhy': '它的 .codegraph/ 里没有索引库，不是 codegraph 项目（家目录最常见：~/.codegraph 是 CLI 自身的安装目录）',
      'status.noIndexWhy': '它没有 .codegraph/ 索引',
      'status.fromSession': '（来自当前会话）',
      'status.fromDefault': '（来自默认项目）',
      'status.fixCurrent': '当前路径 {path} 已是有效索引，点「设为默认项目」即可修复。',
      'status.fixOther': '把默认项目切到已索引目录即可自动挂载（也可以直接在该目录里运行 `codegraph init` 建索引）。',
      'status.defaultWarning': '⚠ 托管行用的目录 {shown}{source} 不是有效索引：{why}。未加载项目的 codegraph_* 工具需要显式传 projectPath；{fix}',
      'status.cliMissing': '⚠ 探测不到可执行的 CLI 命令 {command}（`--version` 失败）：systemPrompt 的能力公告与使用指引都不会注入，卡片里的状态 / 搜索 / sync / 重建索引也会报错。',
      'status.cliFix': '\n修法二选一：① 把插件配置里的 command 写成该 CLI 的绝对路径（改 profile 补丁会触发热重载并重新探测）；② 从新开的终端重启宿主，让新的环境块生效。',
      'status.cliNote': '注意：宿主进程的 PATH 在它启动时就固定了，刷新页面 / 重开卡片都不会改变它——改完上面任一项后，点「重新探测」即可就地确认，不必重启宿主。',
      'status.cliTimeoutHint': '\n这次失败是「超时」而不是「命令不存在」：多半是宿主启动时机器繁忙（大量子进程并发 spawn，Windows 上常见；宿主会在超时后于 10s / 30s 各自动重试一次）。等机器空闲后点「重新探测」即可；若空闲时仍超时，再检查 command 路径与命令本身。',
      'status.probeReason': '实测原因：{error}',
      'status.probeAt': '\n上次探测：{time}',
      'status.staleWarning': '⚠ 索引可能过期：{reasons}。MCP 工具此刻给的是旧提取器产出的图——点「重建索引」修复（实测此时 Sync 会报 Already up to date 且不解决问题）。',
      'status.projectSeen': '{path}（{ago}见过，来自{via}）',
      'status.projectNotIndexed': '{path}：未索引，切换无效——先在该目录跑 codegraph init（{via}）',
      'meta.status': '状态',
      'meta.indexed': '● 已索引',
      'meta.uninitialized': '○ 未初始化',
      'meta.version': '版本',
      'meta.project': '项目',
      'meta.scale': '规模',
      'meta.scaleValue': '{files} 文件 · {nodes} 符号 · {edges} 边',
      'meta.lastIndexed': '最后索引',
      'meta.pending': '待同步',
      'meta.languages': '语言',
      'meta.db': '索引库',
      'msg.readingStatus': '读取索引状态…',
      'msg.searching': '搜索中…',
      'msg.loadingSymbol': '加载符号详情…',
      'msg.syncing': '同步中…',
      'msg.reindexing': '重建索引中…',
      'msg.rebuilding': '重建中…',
      'msg.unlocking': '解锁中…',
      'msg.working': '处理中…',
      'msg.uninitializing': '撤销索引中…',
      'msg.removingIndex': '撤销中…',
      'msg.initializingIndex': '初始化索引中…',
      'msg.initializing': '初始化中…',
      'msg.exploring': '探索中…',
      'msg.buildingContext': '组装上下文…',
      'msg.assembling': '组装中…',
      'msg.readingFiles': '读取文件结构…',
      'msg.reading': '读取中…',
      'msg.querying': '查询中…',
      'msg.reprobing': '重新探测 CLI…',
      'msg.collectingDiagnostics': '收集诊断信息…',
      'msg.probing': '探测中…',
      'msg.collecting': '收集中…',
      'msg.switching': '切换中…',
      'msg.synced': '已同步',
      'msg.reindexed': '已重建',
      'msg.unlocked': '解锁完成',
      'msg.done': '已完成',
      'msg.actionResult': '{label}：{output}',
      'msg.uninitDone': '已撤销 {path} 的索引（.codegraph/ 已删除，源文件未动）：{output}',
      'msg.noMatchingFiles': '索引里没有匹配的文件',
      'msg.cancelSent': '已发送取消请求：CLI 进程正在被终止（SIGTERM，3s 后强制）。',
      'msg.initDone': '已初始化并建立索引：{output}',
      'msg.defaultSet': '已把默认项目切到 {path}{session}，并关闭「跟随当前项目」；codegraph MCP 服务器将热切换。',
      'msg.sessionOnly': '（本次会话内生效）',
      'msg.switched': '已切换到 {path}，并关闭「跟随当前项目」；codegraph MCP 服务器将热切换。',
      'msg.announceUpdated': '能力公告已更新',
      'msg.guidanceUpdated': '使用指引已更新',
      'msg.followOn': '已开启跟随当前项目',
      'msg.followOff': '已关闭跟随，托管行使用默认项目',
      'msg.mcpScopePerAgent': '已切到 per-agent：新会话将各挂一个独立的 MCP 进程（已开的会话也会补挂）',
      'msg.mcpScopeManaged': '已切回 managed：全局托管行已恢复，per-agent 挂载已回收',
      'msg.settingUpdated': '设置已更新',
      'msg.reprobeOk': '重新探测成功：CLI 可用，systemPrompt 两段已注入。',
      'msg.reprobeFailed': '重新探测完成：CLI 仍不可用，原因见下方。',
      'msg.reportCopied': '诊断包已复制到剪贴板。',
      'msg.copyUnavailable': '自动复制不可用（{error}）：诊断包已展开在下方，手动全选复制即可。',
      'error.noClipboard': '当前环境没有 navigator.clipboard（非安全上下文？）',
      // —— PS1「项目汇总」：左栏项目名单 + 右栏六页签 ——
      'summary.title': '项目汇总',
      'summary.search': '搜索项目',
      'summary.empty': '还没有登记任何项目。在任意项目里用过 codegraph 之后，它会自动出现在这里。',
      'summary.loading': '正在读取项目列表…',
      'summary.loadFailed': '读取项目列表失败：{error}',
      'summary.indexed': '已索引',
      'summary.notIndexed': '未索引',
      'summary.selectHint': '从左侧选一个项目，这里会显示它的全部信息。',
      'summary.settings': '全局设置',
      'summary.visibilityToggle': '已显示 {shown} / 共 {total}，点击选择要显示的项目',
      'summary.visibilityPanelHint': '取消勾选即隐藏',
      'summary.showAll': '全部显示',
      'summary.visibilityEmpty': '没有匹配的项目',
      'summary.tabOverview': '概览',
      'summary.tabStructure': '结构',
      'summary.tabFeatures': '功能',
      'summary.tabComposition': '构成',
      'summary.tabQuery': '查询',
      'summary.tabMaintenance': '维护',
      'summary.files': '文件',
      'summary.definitions': '定义',
      'summary.relations': '关系',
      'summary.whatIsThis': '这个项目在做什么',
      'summary.whatTemplate': '这个项目有 {files} 个文件、{defs} 个代码定义，它们之间有 {rels} 条调用与引用关系，主要由 {langs} 写成。',
      'summary.regenerate': '重新生成描述',
      'summary.summaryMeta': '更新于 {time} · 由 {model} 生成',
      'summary.summaryPending': '还没有 AI 描述：这个项目下次有改动时会自动生成，也可以点「重新生成描述」。',
      'summary.summaryRunning': '正在生成…',
      'summary.processes': '进程情况',
      'summary.processesCount': '这个项目当前有 {n} 个 MCP 子进程在运行',
      'summary.processesNone': '这个项目当前没有常驻进程',
      'summary.processesHint': '关闭后，这些会话会立即失去 codegraph 工具；下次会话重新打开时会按当时的规则自动挂回来。',
      'summary.processesMeta': '{n} 个进程',
      'summary.closeProcesses': '关闭进程',
      'summary.closeConfirm': '确定关闭这 {n} 个进程？',
      'summary.closeYes': '确认关闭',
      'summary.closeNo': '取消',
      'summary.closeDone': '已关闭 {n} 个进程',
      'summary.mountAt': '{time} 挂载',
      'summary.closeOne': '关闭',
      'summary.closeOneConfirm': '确定关闭这个进程？',
      'summary.confirm': '确定',
      'summary.cancel': '取消',
      'summary.edit': '编辑',
      'summary.save': '保存',
      'summary.clear': '清除',
      'summary.manualTag': '手动编辑',
      'summary.rename': '项目名称',
      'summary.renameHint': '留空保存 = 恢复目录名。只改显示名，不影响索引、路径与会话匹配。',
      'summary.resetName': '恢复目录名',
      'summary.savedOk': '已保存',
      // —— 结构页 ——
      'summary.structure.tree': '树',
      'summary.structure.heat': '热力',
      'summary.structure.loading': '正在读取文件结构…',
      'summary.structure.loadFailed': '读取文件结构失败：{error}',
      'summary.structure.empty': '这个项目没有可展示的文件',
      'summary.structure.files': '{n} 个文件',
      'summary.structure.root': '顶层',
      'summary.structure.note': '按索引里的文件路径聚合，只统计代码文件，不含 node_modules 等排除项。',
      'summary.structure.view': '结构视图',
      'summary.structure.summary': '{dirs} 个顶层目录 · {files} 个文件 · {nodes} 个定义',
      // —— 功能树 ——
      'summary.features.loading': '正在归集功能…',
      'summary.tree.empty': '这个项目没有可归类的业务代码',
      'summary.tree.noProject': '先在左边选一个项目',
      'summary.tree.allModules': '全部模块',
      'summary.tree.rootDir': '项目根目录',
      'summary.tree.note': '按特征文件、目录和文件名推断，不是 AI 生成。第三方库、测试与脚本默认折叠，不参与功能统计。',
      'summary.tree.counts': '{files} 个文件 · {nodes} 个定义',
      'summary.tree.fileCount': '{n} 个文件',
      'summary.tree.defCount': '{n} 个定义',
      'summary.tree.fileListHead': '{n} 个文件（列出前 {shown} 个，按定义数排序）',
      'summary.tree.unclassified': '未归类 {n}',
      'summary.tree.side': '已折叠：第三方 {third} · 测试 {tests} · 脚本 {scripts} · 文档 {docs} · 资源 {assets} · 配置 {config} · 备份 {backup} · 临时与产物 {scratch}',
      // 模块类型
      'summary.module.miniapp': '小程序',
      'summary.module.server': '服务端',
      'summary.module.firmware': '设备固件',
      'summary.module.desktop': '后台程序',
      'summary.module.database': '数据库',
      'summary.module.library': '代码库',
      'summary.module.web': '网页前端',
      'summary.module.other': '其他',
      'summary.module.evidence': '类型判定依据：{evidence}',
      // 功能域
      'summary.group.comm': '通讯',
      'summary.group.ui': '界面显示',
      'summary.group.storage': '数据存储',
      'summary.group.model': '数据模型',
      'summary.group.request': '接口调用',
      'summary.group.route': '路由',
      'summary.group.api': '对外接口',
      'summary.group.task': '后台任务',
      'summary.group.ota': 'OTA 升级',
      'summary.group.config': '公共与配置',
      'summary.group.business': '业务逻辑',
      'summary.group.middleware': '中间件与协议',
      'summary.group.boot': '启动与主循环',
      'summary.group.entry': '程序入口',
      'summary.group.schema': '表结构',
      'summary.group.tests': '单元测试',
      'summary.group.other': '其他',
      // 子功能
      'summary.sub.deviceComm': '设备通讯',
      'summary.sub.serverComm': '服务器通讯',
      'summary.sub.mqttComm': 'MQTT 接入',
      'summary.sub.mq': 'MQ 消息',
      'summary.sub.timer': '定时任务',
      // —— 构成页 ——
      'summary.composition.kinds': '符号类型',
      'summary.composition.hot': '定义最多的文件',
      'summary.composition.loading': '正在统计…',
      'summary.composition.empty': '没有可统计的数据',
      'summary.composition.units': '{n} 个',
      'summary.composition.emptyHint': '这个项目还没有可统计的符号类型。',
      // —— 查询页 ——
      'summary.query.byName': '搜索符号',
      'summary.query.byText': '自然语言探索',
      'summary.query.placeholder': '符号名，例如 parseFrame',
      // 示例必须写成**英文标识符**：codegraph 只按符号名/路径做词法匹配，中文句子实测
      // 一条都命中不了（placeholder 里放中文示例 = 教用户做一件必然失败的事）。
      'summary.query.explorePlaceholder': '英文关键词或一句话，例如 where is the frame parser',
      'summary.query.searching': '搜索中…',
      'summary.query.empty': '没有匹配结果',
      'summary.query.hint': '搜到结果后点一行可以看它被谁调用。',
      'summary.query.exploreFailed': '探索失败：{error}',
      'summary.query.noHitsTitle': '没有命中',
      'summary.query.noHitsHint': '换代码里真实出现的英文类名或方法名试试，例如 StudentExamServiceImpl submitExam。',
      'summary.query.callers': '被谁调用',
      'summary.query.callersLoading': '正在查调用方…',
      'summary.query.noCallers': '没有调用方记录',
      'summary.query.context': '上下文',
      'summary.query.contextHint': '用英文标识符描述这块代码：返回入口符号 + 一跳关系 + 代码块。',
      'summary.query.mode': '查询方式',
      'summary.query.idleTitle': '输入关键词开始查询',
      'summary.query.explainHint': 'codegraph 只认代码里的英文标识符（类名 / 方法名 / 字段名），中文描述不会命中。',
      'summary.query.maxFiles': '文件上限',
      'summary.query.maxFilesTitle': 'explore 最多取几个文件的源码（空 = CLI 默认）',
      'summary.query.maxNodes': '符号上限',
      'summary.query.maxNodesTitle': 'context 最多包含几个符号（空 = CLI 默认）',
      // —— 维护页 ——
      'summary.maintenance.loading': '正在读取索引状态…',
      'summary.maintenance.failed': '读取失败：{error}',
      'summary.maintenance.sync': '同步',
      'summary.maintenance.reindex': '重建索引',
      'summary.maintenance.unlock': '清理锁',
      'summary.maintenance.uninit': '删除索引',
      'summary.maintenance.init': '初始化索引',
      'summary.maintenance.initConfirm': '确认初始化',
      'summary.maintenance.initHint': '这个项目还没有索引。初始化会往项目里写 .codegraph/，首次建索引可能要几分钟。',
      'summary.maintenance.rowDaily': '日常',
      'summary.maintenance.rowTrouble': '排障',
      'summary.maintenance.rowDanger': '危险',
      'summary.maintenance.syncHint': '增量更新，秒级',
      'summary.maintenance.reindexHint': '全量重建，可能数分钟（可取消）',
      'summary.maintenance.unlockHint': '清掉被强杀的索引留下的锁；没有锁时无副作用',
      'summary.maintenance.uninitHint': '删除 .codegraph/；之后要重新初始化才能用',
      'summary.maintenance.initTitle': '在这个项目里建 .codegraph/ 并做首次索引',
      'summary.maintenance.cancel': '取消执行',
      'summary.maintenance.cancelSent': '已发送取消请求',
      'summary.maintenance.running': '执行中…',
      'summary.maintenance.done': '完成',
      'summary.maintenance.noop': '执行完成（没有变化）',
      'summary.maintenance.error': '失败：{error}',
      'summary.maintenance.confirmUninit': '确定删除「{name}」的索引？删除后要重新建索引才能用。',
      'summary.maintenance.raw': '原始 JSON',
      'summary.maintenance.showRaw': '展开',
      'summary.maintenance.ops': '索引操作',
      // 抽屉头的右侧只是「展开 / 收起」这一对状态词：标题里已经有「原始 JSON」，
      // 再来一遍就是同义反复（用户要求「收起就行了」）。
      'summary.maintenance.hideRaw': '收起',
      'summary.maintenance.danger': '以下操作会改变索引，重建可能耗时数分钟。',
      'summary.structure.languagesShort': '语言',
      'summary.maintenance.pending': '待同步',
      'summary.maintenance.parseErrors': '解析失败',
      'summary.maintenance.state': '索引状态',
      'summary.maintenance.lastIndexed': '上次索引',
      'summary.languages': '语言构成',
      'summary.languagesMeta': '{n} 种',
      'summary.health': '健康状态',
      'summary.healthGood': '索引完好',
      'summary.healthPending': '有 {n} 个文件待同步',
      'summary.healthParseErrors': '有 {n} 个文件解析失败',
      'summary.healthIncomplete': '索引状态为「{state}」，建议重建',
      'summary.healthUnindexed': '尚未建立索引',
      'summary.indexedAt': '上次索引：{time}',
      'summary.placeholder': '这一页还在建设中。当前版本先做完了「概览」，其余五页会按同样的数据源逐步补上。',
      'summary.note': '数字来自 codegraph 索引，按文件与符号统计得到，不是 AI 生成的判断。',
      // —— 全局设置页 ——
      'summary.settingsTitle': '全局设置',
      'summary.settingsHint': '下面这些设置对所有项目生效，不跟着左栏选中的项目变。',
      'summary.backToProject': '返回项目',
      'summary.defaultProject': '默认项目',
      'summary.defaultProjectHint': 'MCP 托管用的目录。跟随关闭、或当前会话目录没有索引时，回落到这里。',
      'summary.setDefault': '把当前项目设为默认',
      'summary.defaultSet': '已设为默认项目',
      'summary.agentSection': 'Agent 集成',
      'summary.checkFollow': '跟随当前项目',
      'summary.checkFollowHint': '会话切到已索引项目时，MCP 托管行的目录自动对齐它；会话目录没有索引时回落到默认项目。',
      'summary.checkAnnounce': '向 agent 公告能力',
      'summary.checkAnnounceHint': '注入一段说明，告诉模型本机有 Codegraph 这套代码图谱能力。',
      'summary.checkGuidance': '注入使用指引',
      'summary.checkGuidanceHint': '注入 CodeGraph 使用指引：何时优先用它、失败时怎么兜底。',
      'summary.checkPerAgent': 'per-agent MCP 隔离',
      'summary.checkPerAgentHint': '每个 agent 一个独立 MCP 进程，多项目并行时不再共享目录。',
      'summary.maxProcs': 'MCP 常驻子进程上限',
      'summary.maxProcsHint': '常驻几个 MCP 子进程。填 0 = 按需：不常驻，工具每次调用临时启动、用完退出（空闲占 0 进程，单次调用慢约 1 秒）。调小只影响之后的挂载，已在跑的进程不会被强杀。',
      'summary.maxProcsRecommend': '你的电脑：{cpu} 核 / 可用 {mem} GB → 推荐最多 {rec} 个（默认 {def} 个）。',
      'summary.maxProcsEffective': '当前生效：{n} 个',
      'summary.maxProcsOnDemand': '当前：按需模式，不常驻进程',
      'summary.idleRecycle': '空闲回收时间（分钟）',
      'summary.idleRecycleHint': '超过这么久没用到 codegraph 工具，就释放该会话的 MCP 进程。默认 0（关闭）：开启后下次在那个会话里发消息时按当时的规则自动重挂，但那条消息里模型可能还看不到工具，下一条才恢复，也会改变会话的工具表。填 0 关闭回收，开启时最低 30 分钟。',
      'summary.idleRecycleValue': '当前：{n} 分钟',
      'summary.runtimeSection': '运行状况',
      'summary.cliOk': 'codegraph CLI 可用',
      'summary.cliBad': 'codegraph CLI 不可用',
      'summary.cliProbeAt': '上次探测：{time}',
      'summary.reprobe': '重新探测',
      'summary.probing': '探测中…',
      'summary.probeDone': '已重新探测',
      'summary.adoption': '采纳率',
      'summary.adoptionHint': '模型在「探索类调用」里选择 codegraph 的比例。只统计本次宿主运行。',
      'summary.adoptionValue': '{rate}（{used} / {total}）',
      'summary.adoptionNone': '本次运行还没有探索类调用',
      'summary.diagnose': '生成诊断包',
      'summary.diagnoseHide': '收起诊断包',
      'summary.saveFailed': '保存失败：{error}',
      'summary.saved': '已保存',
      'summary.hideProject': '从左栏隐藏',
    }
    const I18N_EN = {
      'card.desc': 'Code graph: index status, symbol search, callers/callees/impact, one-click sync/index.',
      'card.summary': 'Code graph: index status, symbol search, explore/context, impact analysis, one-click sync/index.',
      'panel.title': 'Codegraph console',
      'panel.tabSearch': 'Search results',
      'panel.tabDetail': 'Symbol detail',
      'panel.cancelTitle': 'Terminate the running codegraph CLI (SIGTERM, then SIGKILL the whole group after 3s)',
      'panel.groupTarget': 'Target project',
      'panel.groupStatus': 'Index status',
      'panel.groupMaintenance': 'Index maintenance',
      'panel.groupDiagnostics': 'Diagnostics',
      'panel.groupSearch': 'Search and queries',
      'panel.groupResults': 'Results',
      'panel.groupAgent': 'Agent integration',
      'panel.movedTitle': 'Index maintenance and symbol queries moved to Project summary',
      'panel.movedHint': 'Sidebar “Project summary” → pick a project → Maintenance / Query. Wiring, index status and diagnostics stay here.',
      'panel.openSummary': 'Open project summary',
      'panel.rowLifecycle': 'Lifecycle',
      'panel.rowDiagnostics': 'Inspect and diagnose',
      'panel.rowOtherQueries': 'Other queries',
      'panel.rowFollow': 'Following and prompts',
      'panel.rowMcp': 'MCP mounts',
      'panel.setDefaultTitle': 'Persist the current path as the default project (this also turns off “Follow the current project” so a session switch cannot override it); the codegraph MCP server’s working directory hot-switches with it',
      'panel.seenProjects': 'Projects seen',
      'panel.defaultProject': '(default project)',
      'panel.rawStatusJson': 'Raw JSON (status --json)',
      'panel.refreshingAria': 'Reading index status',
      'panel.refreshAria': 'Refresh index status',
      'panel.refreshingTitle': 'Reading index status…',
      'panel.refreshTitle': 'Re-read `codegraph status --json` to refresh this section’s index status (it does not rebuild the index)',
      'panel.confirmInitTitle': 'Click again to create .codegraph/ in {path} and build the first index',
      'panel.initTitle': 'codegraph index / sync both require an initialized project (a clean directory reports “CodeGraph not initialized”). This button runs `codegraph init` once in that directory.',
      'panel.syncTitle': 'codegraph sync: incrementally sync the index (only the changed parts; use “Reindex” on the right for a full rebuild)',
      'panel.unlockTitle': 'codegraph unlock: clear the stale lock file blocking indexing (common after an index run was killed). Does nothing when there is no lock',
      'panel.confirmUninitTitle': 'Click again to delete .codegraph/ in {path} (all index data is lost; source files are untouched)',
      'panel.uninitTitle': 'codegraph uninit: delete this project’s .codegraph/ (all index data is lost; source files are untouched). This is the only destructive action on this card',
      'panel.reprobeTitle': 'Re-run `<command> --version`: recovers without a host restart when the CLI was installed later or `command` was changed to an absolute path',
      'panel.diagnoseTitle': 'Collect a copy-pasteable diagnostic text: the raw CLI probe result, the managed row and patch block (values redacted), index status, the codegraph daemon and log tail, and the last CLI failure',
      'panel.reportSummary': 'Diagnostic bundle (copy the whole thing into an issue)',
      'panel.telemetryOn': 'Anonymous usage statistics: on (init / reindex report) · turn off: `codegraph telemetry off` or `CODEGRAPH_TELEMETRY=0`',
      'panel.telemetryOff': 'Anonymous usage statistics: off',
      'panel.telemetryUnknown': 'Anonymous usage statistics: status unknown (the CLI output had no recognizable status line)',
      'panel.exploreTitle': 'codegraph explore: same output as the MCP codegraph_explore (relevant symbol sources + call paths). Uses the keyword in the search box on the left',
      'panel.contextTitle': 'codegraph context: assemble context for a task (relevant symbols + relations + code blocks). Uses the keyword in the search box on the left',
      'panel.kindTitle': 'codegraph query -k/--kind: filter by node kind (function / class / method / interface / type_alias / constant / variable / property / file / import)',
      'panel.limitTitle': 'codegraph query -l/--limit: maximum number of results (default 20). callers/callees use it too',
      'panel.filesTitle': 'codegraph files --json: list the file structure in the index (language / symbol count / size). Does not use the search box keyword',
      'panel.symbolDetail': 'Symbol detail: {name}',
      'panel.callers': 'Callers',
      'panel.callees': 'Callees',
      'panel.impactTitle': 'Impact · {nodes} nodes / {edges} edges',
      'panel.affectedSymbols': 'Affected symbols',
      'panel.rawDetailJson': 'Raw JSON (node / callers / callees / impact)',
      'panel.followTitle': 'When on: switching to an indexed project aligns the MCP managed row’s cwd with it; when the session directory has no index it falls back to the default project. “Set as default project” turns it off (that is an explicit choice)',
      'panel.announceTitle': 'Inject this plugin’s capability announcement into the agent (a short note in Chinese telling the model this card exists)',
      'panel.announceDisabled': 'The codegraph CLI is unavailable, so the announcement is not injected',
      'panel.guidanceTitle': 'Inject the CodeGraph usage guidance (the CODEGRAPH_START block: when to prefer codegraph and how to fall back when it fails)',
      'panel.guidanceDisabled': 'The codegraph CLI is unavailable, so the usage guidance is not injected',
      'panel.onlyWhenIndexedTitle': 'On by default: inject prompts and (under per-agent) provide tools only when the session directory has a valid .codegraph/ index up to the git root; plain docs / chat workspaces cost 0 bytes. The prompt and tool binding are locked when the session is created, so changes apply to new sessions',
      'panel.perAgentTitle': 'One separate codegraph MCP process per agent (cwd = that agent session’s index root): parallel projects no longer share a single global cwd and no longer need an on-disk hot switch. The cost is one child process per agent (about 40 MB each), and it mounts only when the session directory really “has an index”.',
      'panel.perAgentReason': 'the precondition does not hold',
      'panel.perAgentTail': ' (still a single server hot-switching per session — everything works normally)',
      'panel.perAgentFallback': '⚠ per-agent is not in effect; fell back to managed: {reason}{tail}',
      'panel.perAgentActiveTitle': 'One separate codegraph MCP process per agent; agents whose session directory has no usable index do not mount one (so they cannot pick up another project’s context)',
      'panel.perAgentActive': 'per-agent is active: {count} agents have their own MCP process. The global managed row is suspended (disabled: true) and is restored when you switch back to managed.',
      'panel.adoptionTitle': 'In-memory counters from the host (session/event tool/call), reset when the host restarts; projects are merged by index root. “File exploration” = tools like grep/glob/read that codegraph could have handled; bash and friends are not counted',
      'btn.cancel': 'Cancel',
      'btn.setDefault': 'Set as default project',
      'btn.confirmInit': 'Initialize?',
      'btn.initIndex': 'Initialize index',
      'btn.reindex': 'Reindex',
      'btn.unlock': 'Unlock',
      'btn.confirmUninit': 'Remove index?',
      'btn.uninit': 'Remove index',
      'btn.reprobe': 'Reprobe',
      'btn.diagnose': 'Diagnostics',
      'btn.copy': 'Copy',
      'btn.search': 'Search',
      'btn.explore': 'Explore',
      'btn.context': 'Context',
      'btn.files': 'Files',
      'field.kind': 'Kind',
      'field.limit': 'Limit',
      'placeholder.projectPath': 'Project path (leave empty to use the default)',
      'placeholder.searchSymbol': 'Search symbols, e.g. definePlugin',
      'placeholder.kindAny': 'Any (function…)',
      'check.followSession': 'Follow the current project',
      'check.announce': 'Announce capabilities to the agent',
      'check.guidance': 'Inject usage guidance',
      'check.onlyWhenIndexed': 'Only in indexed workspaces',
      'check.perAgent': 'per-agent MCP isolation',
      'hint.queryButtons': 'Search = symbol list (click through to details) · Explore = relevant symbol sources + call chains · Context = assemble context for a task · all three use the keyword on the left',
      'list.statusEmpty': 'Index status has not been read yet.',
      'list.noIndexHint': 'This directory has no index yet: click “Initialize index” below to run `codegraph init` once here (it only creates .codegraph/ and leaves source files alone; `codegraph uninit` removes it).',
      'list.noSymbols': 'No matching symbols. Try another keyword, or drop the “Kind” filter.',
      'list.noCallers': 'No callers',
      'list.noCallees': 'No outgoing calls',
      'list.noAffected': 'No affected symbols',
      'list.noResult': '(no results yet)',
      'list.emptyJson': '(empty)',
      'list.noOutput': '(no output)',
      'list.outputTruncated': 'Long output: showing only the first {shown} characters (of {total})',
      'list.loadingSymbol': 'Loading symbol details…',
      'list.separator': '; ',
      'list.truncatedShown': 'Showing the first {shown} of {total}',
      'status.reasonReindex': 'CLI recommends rebuilding the index (reindexRecommended)',
      'status.reasonBuiltWith': 'The index was built by CLI {built}, while the current CLI is {current}',
      'status.reasonExtraction': 'The index extractor version {built} is behind the current {current}',
      'status.reasonWorktree': 'The index does not match the current worktree',
      'meta.adoptionNoRecords': 'Adoption: no tool calls recorded for this project during this host run',
      'meta.adoptionNoDiscoveryCalls': 'Adoption: no exploration calls yet ({other} other tool calls, e.g. bash / edit)',
      'meta.adoptionNoDiscovery': 'Adoption: no discovery calls yet (codegraph {codegraph} / reads {file}; {other} other tool calls)',
      'meta.adoptionUnindexed': ' (this project is not indexed, so the number does not reflect prompt effectiveness)',
      'meta.adoptionMain': 'Adoption: codegraph {codegraph} / discovery {discovery} → {narrow}%',
      'meta.adoptionBroad': ' (broad, reads included: {broad}%)',
      'meta.adoptionOther': ' ({other} other tool calls)',
      'meta.seenJustNow': 'just now',
      'meta.seenMinutes': '{count} minutes ago',
      'meta.seenHours': '{count} hours ago',
      'meta.seenDays': '{count} days ago',
      'badge.notIndexed': ' · not indexed',
      'status.mcpUnknown': 'MCP: status unknown',
      'status.mcpOwn': 'MCP: managed (this plugin maintains the working directory) · cwd {cwd}{disabled}{deadCwd}{following}{note}',
      'status.mcpAligned': 'MCP: aligned with the row in the MCP card · cwd {cwd}{disabled}{deadCwd}{following}{note}',
      'status.mcpExternal': 'MCP: a manually configured row was found; this plugin does not take it over',
      'status.mcpUntracked': 'MCP: {note}',
      'status.mcpUnmanaged': 'unmanaged',
      'status.mcpDisabled': ' · disabled',
      'status.mcpCwdUnset': '(not set)',
      'status.deadCwd': ' · ⚠ cwd directory no longer exists',
      'status.followingSession': ' · following session {path}',
      'status.notAProjectWhy': 'its .codegraph/ has no index database, so it is not a codegraph project (the home directory is the usual case: ~/.codegraph is the CLI’s own install directory)',
      'status.noIndexWhy': 'it has no .codegraph/ index',
      'status.fromSession': ' (from the current session)',
      'status.fromDefault': ' (from the default project)',
      'status.fixCurrent': 'The current path {path} already has a valid index — click “Set as default project” to fix it.',
      'status.fixOther': 'Switch the default project to an indexed directory to mount it automatically (or run `codegraph init` in that directory to build an index).',
      'status.defaultWarning': '⚠ The directory used by the managed row {shown}{source} is not a valid index: {why}. codegraph_* tools without a loaded project need an explicit projectPath; {fix}',
      'status.cliMissing': '⚠ No runnable CLI command found ({command}) (`--version` failed): neither the systemPrompt capability announcement nor the usage guidance will be injected, and status / search / sync / reindex on this card will fail too.',
      'status.cliFix': '\nTwo fixes, pick one: (1) set `command` in the plugin config to that CLI’s absolute path (editing the profile patch triggers a hot reload and a fresh probe); (2) restart the host from a newly opened terminal so the new environment block takes effect.',
      'status.cliNote': 'Note: the host process PATH is fixed when it starts — refreshing the page or reopening the card will not change it. After either fix above, click “Reprobe” to confirm in place; no host restart is needed.',
      'status.cliTimeoutHint': '\nThis failure is a timeout, not a missing command: most likely the machine was busy while the host was booting (dozens of concurrent child-process spawns, common on Windows; the host now retries automatically at 10s and 30s). Click “Reprobe” once the machine is idle; if it still times out on an idle machine, check the command path and the command itself.',
      'status.probeReason': 'Probe result: {error}',
      'status.probeAt': '\nLast probe: {time}',
      'status.staleWarning': '⚠ The index may be stale: {reasons}. MCP tools are currently serving a graph produced by an older extractor — click “Reindex” to fix it (in this state Sync reports Already up to date and does not solve it).',
      'status.projectSeen': '{path} ({ago} seen, via {via})',
      'status.projectNotIndexed': '{path}: not indexed, switching has no effect — run codegraph init in that directory first ({via})',
      'meta.status': 'Status',
      'meta.indexed': '● Indexed',
      'meta.uninitialized': '○ Not initialized',
      'meta.version': 'Version',
      'meta.project': 'Project',
      'meta.scale': 'Scale',
      'meta.scaleValue': '{files} files · {nodes} symbols · {edges} edges',
      'meta.lastIndexed': 'Last indexed',
      'meta.pending': 'Pending',
      'meta.languages': 'Languages',
      'meta.db': 'Index DB',
      'msg.readingStatus': 'Reading index status…',
      'msg.searching': 'Searching…',
      'msg.loadingSymbol': 'Loading symbol details…',
      'msg.syncing': 'Syncing…',
      'msg.reindexing': 'Reindexing…',
      'msg.rebuilding': 'Rebuilding…',
      'msg.unlocking': 'Unlocking…',
      'msg.working': 'Working…',
      'msg.uninitializing': 'Removing index…',
      'msg.removingIndex': 'Removing…',
      'msg.initializingIndex': 'Initializing index…',
      'msg.initializing': 'Initializing…',
      'msg.exploring': 'Exploring…',
      'msg.buildingContext': 'Assembling context…',
      'msg.assembling': 'Assembling…',
      'msg.readingFiles': 'Reading file structure…',
      'msg.reading': 'Reading…',
      'msg.querying': 'Querying…',
      'msg.reprobing': 'Reprobing the CLI…',
      'msg.collectingDiagnostics': 'Collecting diagnostics…',
      'msg.probing': 'Probing…',
      'msg.collecting': 'Collecting…',
      'msg.switching': 'Switching…',
      'msg.synced': 'Synced',
      'msg.reindexed': 'Rebuilt',
      'msg.unlocked': 'Unlocked',
      'msg.done': 'Done',
      'msg.actionResult': '{label}: {output}',
      'msg.uninitDone': 'Removed the index for {path} (.codegraph/ deleted, source files untouched): {output}',
      'msg.noMatchingFiles': 'No matching files in the index',
      'msg.cancelSent': 'Cancellation requested: the CLI process is being terminated (SIGTERM, forced after 3s).',
      'msg.initDone': 'Initialized and indexed: {output}',
      'msg.defaultSet': 'Default project switched to {path}{session}; “Follow the current project” was turned off and the codegraph MCP server will hot-switch.',
      'msg.sessionOnly': ' (effective for this session only)',
      'msg.switched': 'Switched to {path} and turned off “Follow the current project”; the codegraph MCP server will hot-switch.',
      'msg.announceUpdated': 'Capability announcement updated',
      'msg.guidanceUpdated': 'Usage guidance updated',
      'msg.followOn': 'Now following the current project',
      'msg.followOff': 'Following turned off; the managed row uses the default project',
      'msg.mcpScopePerAgent': 'Switched to per-agent: new sessions each mount a separate MCP process (open sessions are backfilled too)',
      'msg.mcpScopeManaged': 'Switched back to managed: the global managed row is restored and per-agent mounts are reclaimed',
      'msg.settingUpdated': 'Setting updated',
      'msg.reprobeOk': 'Reprobe succeeded: the CLI is available and both systemPrompt sections are injected.',
      'msg.reprobeFailed': 'Reprobe finished: the CLI is still unavailable — see the reason below.',
      'msg.reportCopied': 'Diagnostic bundle copied to the clipboard.',
      'msg.copyUnavailable': 'Auto-copy is unavailable ({error}): the diagnostic bundle is expanded below — select it all and copy manually.',
      'error.noClipboard': 'This environment has no navigator.clipboard (insecure context?)',
      // —— PS1 "Project summary": project rail + six tabs ——
      'summary.title': 'Projects',
      'summary.search': 'Search projects',
      'summary.empty': 'No projects registered yet. Any project that has used codegraph shows up here automatically.',
      'summary.loading': 'Reading the project list…',
      'summary.loadFailed': 'Could not read the project list: {error}',
      'summary.indexed': 'Indexed',
      'summary.notIndexed': 'Not indexed',
      'summary.selectHint': 'Pick a project on the left to see everything about it here.',
      'summary.settings': 'Global settings',
      'summary.visibilityToggle': 'Showing {shown} of {total}; click to choose',
      'summary.visibilityPanelHint': 'Uncheck to hide',
      'summary.showAll': 'Show all',
      'summary.visibilityEmpty': 'No matching projects',
      'summary.tabOverview': 'Overview',
      'summary.tabStructure': 'Structure',
      'summary.tabFeatures': 'Features',
      'summary.tabComposition': 'Composition',
      'summary.tabQuery': 'Query',
      'summary.tabMaintenance': 'Maintenance',
      'summary.files': 'Files',
      'summary.definitions': 'Definitions',
      'summary.relations': 'Relations',
      'summary.whatIsThis': 'What this project does',
      'summary.whatTemplate': 'This project has {files} files and {defs} code definitions, connected by {rels} call and reference relations, mostly written in {langs}.',
      'summary.regenerate': 'Regenerate description',
      'summary.summaryMeta': 'Updated {time} · generated by {model}',
      'summary.summaryPending': 'No AI description yet: it is generated automatically the next time this project changes, or press “Regenerate description”.',
      'summary.summaryRunning': 'Generating…',
      'summary.processes': 'Processes',
      'summary.processesCount': '{n} MCP subprocesses are running for this project',
      'summary.processesNone': 'No resident process for this project',
      'summary.processesHint': 'Closing them takes the codegraph tools away from those sessions immediately; the next time a session opens, they are mounted again under the rules in force then.',
      'summary.processesMeta': '{n} processes',
      'summary.closeProcesses': 'Close processes',
      'summary.closeConfirm': 'Close these {n} processes?',
      'summary.closeYes': 'Close them',
      'summary.closeNo': 'Cancel',
      'summary.closeDone': 'Closed {n} processes',
      'summary.mountAt': 'mounted {time}',
      'summary.closeOne': 'Close',
      'summary.closeOneConfirm': 'Close this process?',
      'summary.confirm': 'Close it',
      'summary.cancel': 'Cancel',
      'summary.edit': 'Edit',
      'summary.save': 'Save',
      'summary.clear': 'Clear',
      'summary.manualTag': 'edited by hand',
      'summary.rename': 'Project name',
      'summary.renameHint': 'Save an empty name to fall back to the directory name. Display only — index, path and session matching are unaffected.',
      'summary.resetName': 'Use directory name',
      'summary.savedOk': 'Saved',
      // —— Structure tab ——
      'summary.structure.tree': 'Tree',
      'summary.structure.heat': 'Heat',
      'summary.structure.loading': 'Reading the file structure…',
      'summary.structure.loadFailed': 'Could not read the file structure: {error}',
      'summary.structure.empty': 'No files to show for this project',
      'summary.structure.files': '{n} files',
      'summary.structure.root': 'top level',
      'summary.structure.note': 'Aggregated from indexed file paths; code files only, excluded directories omitted.',
      'summary.structure.view': 'Structure view',
      'summary.structure.summary': '{dirs} top-level dirs · {files} files · {nodes} defs',
      // —— Function tree ——
      'summary.features.loading': 'Grouping features…',
      'summary.tree.empty': 'No business code to classify in this project',
      'summary.tree.noProject': 'Pick a project on the left first',
      'summary.tree.allModules': 'All modules',
      'summary.tree.rootDir': 'project root',
      'summary.tree.note': 'Inferred from marker files, directories and file names — not AI generated. Third-party code, tests and scripts are folded and excluded from feature counts.',
      'summary.tree.counts': '{files} files · {nodes} definitions',
      'summary.tree.fileCount': '{n} files',
      'summary.tree.defCount': '{n} definitions',
      'summary.tree.fileListHead': '{n} files (first {shown} listed, sorted by definitions)',
      'summary.tree.unclassified': 'Unclassified {n}',
      'summary.tree.side': 'Folded: third-party {third} · tests {tests} · scripts {scripts} · docs {docs} · assets {assets} · config {config} · backups {backup} · scratch {scratch}',
      // Module kinds
      'summary.module.miniapp': 'Mini program',
      'summary.module.server': 'Server',
      'summary.module.firmware': 'Device firmware',
      'summary.module.desktop': 'Desktop app',
      'summary.module.database': 'Database',
      'summary.module.library': 'Library',
      'summary.module.web': 'Web frontend',
      'summary.module.other': 'Other',
      'summary.module.evidence': 'Type inferred from {evidence}',
      // Feature groups
      'summary.group.comm': 'Communication',
      'summary.group.ui': 'Interface',
      'summary.group.storage': 'Data storage',
      'summary.group.model': 'Data model',
      'summary.group.request': 'API calls',
      'summary.group.route': 'Routing',
      'summary.group.api': 'External API',
      'summary.group.task': 'Background jobs',
      'summary.group.ota': 'OTA update',
      'summary.group.config': 'Shared & config',
      'summary.group.business': 'Business logic',
      'summary.group.middleware': 'Middleware & protocol',
      'summary.group.boot': 'Startup & main loop',
      'summary.group.entry': 'Entry point',
      'summary.group.schema': 'Schema',
      'summary.group.tests': 'Unit tests',
      'summary.group.other': 'Other',
      // Sub-features
      'summary.sub.deviceComm': 'Device comms',
      'summary.sub.serverComm': 'Server comms',
      'summary.sub.mqttComm': 'MQTT intake',
      'summary.sub.mq': 'MQ messages',
      'summary.sub.timer': 'Scheduled jobs',
      // —— Composition tab ——
      'summary.composition.kinds': 'Symbol kinds',
      'summary.composition.hot': 'Files with the most definitions',
      'summary.composition.loading': 'Counting…',
      'summary.composition.empty': 'Nothing to count',
      'summary.composition.units': '{n}',
      'summary.composition.emptyHint': 'No symbol kinds to summarise yet.',
      // —— Query tab ——
      'summary.query.byName': 'Search symbols',
      'summary.query.byText': 'Natural-language explore',
      'summary.query.placeholder': 'Symbol name, e.g. parseFrame',
      'summary.query.explorePlaceholder': 'English keywords or a sentence, e.g. where is the frame parser',
      'summary.query.searching': 'Searching…',
      'summary.query.empty': 'No matches',
      'summary.query.hint': 'Click a row to see who calls it.',
      'summary.query.exploreFailed': 'Explore failed: {error}',
      'summary.query.noHitsTitle': 'Nothing matched',
      'summary.query.noHitsHint': 'Try an English class or method name that actually appears in the code, e.g. StudentExamServiceImpl submitExam.',
      'summary.query.callers': 'Called by',
      'summary.query.callersLoading': 'Looking up callers…',
      'summary.query.noCallers': 'No caller records',
      'summary.query.context': 'Context',
      'summary.query.contextHint': 'Describe the code with English identifiers: entry symbols + one-hop relations + code blocks.',
      'summary.query.mode': 'Query mode',
      'summary.query.idleTitle': 'Type a keyword to start',
      'summary.query.explainHint': 'codegraph only lexically matches English identifiers (class / method / field names); a Chinese description finds nothing.',
      'summary.query.maxFiles': 'Max files',
      'summary.query.maxFilesTitle': 'How many files of source explore may include (empty = CLI default)',
      'summary.query.maxNodes': 'Max symbols',
      'summary.query.maxNodesTitle': 'How many symbols context may include (empty = CLI default)',
      // —— Maintenance tab ——
      'summary.maintenance.loading': 'Reading index status…',
      'summary.maintenance.failed': 'Could not read: {error}',
      'summary.maintenance.sync': 'Sync',
      'summary.maintenance.reindex': 'Rebuild index',
      'summary.maintenance.unlock': 'Clear lock',
      'summary.maintenance.uninit': 'Delete index',
      'summary.maintenance.init': 'Initialize index',
      'summary.maintenance.initConfirm': 'Confirm initialize',
      'summary.maintenance.initHint': 'This project has no index yet. Initializing writes .codegraph/ into the project; the first index can take minutes.',
      'summary.maintenance.rowDaily': 'Routine',
      'summary.maintenance.rowTrouble': 'Troubleshoot',
      'summary.maintenance.rowDanger': 'Danger',
      'summary.maintenance.syncHint': 'incremental, seconds',
      'summary.maintenance.reindexHint': 'full rebuild, can take minutes (cancellable)',
      'summary.maintenance.unlockHint': 'clears a lock left by a killed index run; no-op when there is none',
      'summary.maintenance.uninitHint': 'deletes .codegraph/; initialise again to use it',
      'summary.maintenance.initTitle': 'Create .codegraph/ in this project and run the first index',
      'summary.maintenance.cancel': 'Cancel run',
      'summary.maintenance.cancelSent': 'Cancellation requested',
      'summary.maintenance.running': 'Running…',
      'summary.maintenance.done': 'Done',
      'summary.maintenance.noop': 'Finished (no changes)',
      'summary.maintenance.error': 'Failed: {error}',
      'summary.maintenance.confirmUninit': 'Delete the index for “{name}”? It must be rebuilt before codegraph works again.',
      'summary.maintenance.raw': 'Raw JSON',
      'summary.maintenance.showRaw': 'Show',
      'summary.maintenance.ops': 'Index actions',
      'summary.maintenance.hideRaw': 'Hide',
      'summary.maintenance.danger': 'These actions change the index; a rebuild can take minutes.',
      'summary.structure.languagesShort': 'Languages',
      'summary.maintenance.pending': 'Pending',
      'summary.maintenance.parseErrors': 'Parse errors',
      'summary.maintenance.state': 'Index state',
      'summary.maintenance.lastIndexed': 'Last indexed',
      'summary.languages': 'Languages',
      'summary.languagesMeta': '{n}',
      'summary.health': 'Health',
      'summary.healthGood': 'Index is healthy',
      'summary.healthPending': '{n} files pending sync',
      'summary.healthParseErrors': '{n} files failed to parse',
      'summary.healthIncomplete': 'Index state is "{state}" — a rebuild is recommended',
      'summary.healthUnindexed': 'No index built yet',
      'summary.indexedAt': 'Last indexed: {time}',
      'summary.placeholder': 'This tab is still under construction. The current build finishes "Overview"; the other five follow the same data sources.',
      'summary.note': 'Numbers come from the codegraph index, counted over files and symbols — not an AI judgement.',
      // —— Global settings page ——
      'summary.settingsTitle': 'Global settings',
      'summary.settingsHint': 'These settings apply to every project; they do not follow the project selected on the left.',
      'summary.backToProject': 'Back to project',
      'summary.defaultProject': 'Default project',
      'summary.defaultProjectHint': 'The directory the MCP managed row uses. It is the fallback when following is off, or when the session directory has no index.',
      'summary.setDefault': 'Set the current project as default',
      'summary.defaultSet': 'Default project updated',
      'summary.agentSection': 'Agent integration',
      'summary.checkFollow': 'Follow the current project',
      'summary.checkFollowHint': 'When a session switches to an indexed project, the MCP managed row aligns its directory with it; a session directory without an index falls back to the default project.',
      'summary.checkAnnounce': 'Announce capabilities to the agent',
      'summary.checkAnnounceHint': 'Injects a short note telling the model this machine has Codegraph.',
      'summary.checkGuidance': 'Inject usage guidance',
      'summary.checkGuidanceHint': 'Injects the CodeGraph usage guidance: when to prefer it and how to fall back when it fails.',
      'summary.checkPerAgent': 'per-agent MCP isolation',
      'summary.checkPerAgentHint': 'One separate MCP process per agent, so parallel projects no longer share a directory.',
      'summary.maxProcs': 'Max resident MCP processes',
      'summary.maxProcsHint': 'How many MCP subprocesses stay resident. 0 = on demand: nothing stays resident, the tool starts per call and exits afterwards (zero idle processes, about 1 second slower per call). Lowering it only affects future mounts — running processes are not killed.',
      'summary.maxProcsRecommend': 'Your machine: {cpu} cores / {mem} GB free → up to {rec} recommended ({def} by default).',
      'summary.maxProcsEffective': 'Effective now: {n}',
      'summary.maxProcsOnDemand': 'On demand: nothing stays resident',
      'summary.idleRecycle': 'Idle recycle (minutes)',
      'summary.idleRecycleHint': 'When the codegraph tools have not been used for this long, the session’s MCP process is released. Default 0 (off): when enabled, the next message in that session remounts it under the rules in force then — that message may still not see the tools, the following one will, and the session’s tool list changes. 0 disables recycling; minimum 30 when enabled.',
      'summary.idleRecycleValue': 'Current: {n} minutes',
      'summary.runtimeSection': 'Runtime',
      'summary.cliOk': 'codegraph CLI is available',
      'summary.cliBad': 'codegraph CLI is unavailable',
      'summary.cliProbeAt': 'Last probe: {time}',
      'summary.reprobe': 'Reprobe',
      'summary.probing': 'Probing…',
      'summary.probeDone': 'Probe finished',
      'summary.adoption': 'Adoption',
      'summary.adoptionHint': 'How often the model picks codegraph among exploratory calls. Counted for this host run only.',
      'summary.adoptionValue': '{rate} ({used} / {total})',
      'summary.adoptionNone': 'No exploratory calls yet in this run',
      'summary.diagnose': 'Build diagnostic bundle',
      'summary.diagnoseHide': 'Hide the diagnostic bundle',
      'summary.saveFailed': 'Save failed: {error}',
      'summary.saved': 'Saved',
      'summary.hideProject': 'Hide from the left rail',
    }
    /* ==== dsh-i18n:end ==== */

    /** 占位符替换：`{name}` → params.name（缺参留空，不抛错——文案不该打死界面）。 */
    function i18nFormat(text, params) {
      if (params === undefined) return text
      return String(text).replace(/\{(\w+)\}/g, (_match, name) => (params[name] === undefined ? '' : String(params[name])))
    }

    /** 中文兜底：老宿主（DSH ≤0.1.5）没有 locale 服务时，界面不能变成一串键名。 */
    function i18nFallback(key, params) {
      return i18nFormat(I18N_ZH[key] !== undefined ? I18N_ZH[key] : key, params)
    }

    let t = i18nFallback

    /**
     * 注册目录并绑定翻译函数。**动态 inject**：老宿主上回调永不触发、`t` 保持中文兜底；
     * 写成静态 `inject: ['locale']` 会让整张卡片在老宿主上根本不挂。
     */
    function installI18n(ctx) {
      ctx.inject(['locale'], (i18nCtx) => {
        const disposeZh = i18nCtx.locale.register(I18N_NS, 'zh', I18N_ZH)
        const disposeEn = i18nCtx.locale.register(I18N_NS, 'en', I18N_EN)
        t = i18nCtx.locale.bind(I18N_NS)
        return () => {
          disposeEn()
          disposeZh()
          t = i18nFallback
        }
      })
    }

    /* ================================ CSS ================================ */

    const CSS = [
      '.cg_pageHost{display:block}',
      '.cg_pluginCard{list-style:none;border:.5px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:var(--dsw-radius-xl);transition:border-color .16s,background .16s}',
      '.cg_pluginCard:hover{border-color:var(--dsw-alias-label-dimmed)}',
      '.cg_pluginCardOpen{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-label-dimmed)}',
      '.cg_cardHeader{appearance:none;width:100%;color:inherit;font:inherit;text-align:left;cursor:pointer;background:0 0;border:0;border-radius:var(--dsw-radius-xl);display:flex;align-items:center;gap:12px;padding:14px 16px}',
      '.cg_cardHeader:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}',
      '.cg_cardHeadText{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}',
      // 卡片标题 = 宿主 cardTitle 的角色（14 / 500 / 20）：600/700 会让插件卡片的标题比宿主
      // 自己那排卡片重一档；行高按官方成对值写（规范：font-size 必须配 line-height）。
      '.cg_cardName{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500;line-height:20px}',
      '.dshkit_badge{flex:none;margin-left:auto;padding:1px 8px;border-radius:999px;corner-shape:round;font-size:11px;font-weight:600;line-height:16px;letter-spacing:.02em;color:var(--dsw-alias-label-dimmed);background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1)}',
      '.cg_cardDescription{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}',
      '.cg_chevron{flex:none;color:var(--dsw-alias-label-tertiary);transition:transform .16s}',
      '.cg_pluginCardOpen .cg_chevron{transform:rotate(180deg)}',
      '.cg_cardBody{padding:2px 16px 16px}',
      '.cg_panel{display:flex;flex-direction:column;gap:12px;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);box-sizing:border-box}',
      // 面板头只剩标题（布局分组后工具栏自成分组，不再挤在标题旁边），包一层的
      // .cg_panelHeader 随之删除；.cg_panelTitle 原来的 flex:1 是给「标题 + 按钮组」
      // 那个 flex 行用的，单独成行后留着只会在列布局里引入无意义的伸缩。
      '.cg_panelTitle{margin:0;font-size:15px;font-weight:500;line-height:22px;white-space:nowrap}',
      // 面板标题行：标题 + 忙碌指示器（+ 取消）。忙碌指示器放在这里而不是正文中间，
      // 是因为索引操作可能跑十分钟——放正文里会随滚动移出视野，而且插入/移除会让
      // 下面整组控件上下跳动。标题行本来就在，挂在它右边是**零布局跳动**且常驻可见。
      '.cg_panelHeader{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      // 忙碌指示器：转圈 + 「在做什么」+（可取消时）取消按钮，三者挨着——
      // 「停」的对象就是左边那件事，不该分到另一行去。
      '.cg_busy{display:inline-flex;align-items:center;gap:7px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);min-width:0}',
      // 纯 CSS 转圈：不引图标、不加 DOM。用当前色描边 + 主题色顶边，跟着文字颜色走。
      '.cg_spinner{flex:none;width:12px;height:12px;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-state-business-primary);border-radius:50%;corner-shape:round;animation:cg_spin .7s linear infinite}',
      // 按钮内的忙碌内容（转圈 + 文案）。按钮本身是 inline 元素，包一层 inline-flex
      // 才能让转圈与文字基线对齐；不设固定宽度——忙碌文案比静止时略长，按钮会宽一点，
      // 这点局部位移远好过「点了没有任何反馈」。
      // gap 取 4px = 宿主 .button 的 gap：转圈与忙碌文案的间距跟按钮原语一致。
      '.cg_btnBusy{display:inline-flex;align-items:center;gap:4px}',
      '@keyframes cg_spin{to{transform:rotate(360deg)}}',
      // 尊重「减少动态效果」：关掉旋转，靠文案与取消按钮继续表达「正在进行」。
      // 组头里的图标按钮：紧凑、无边框，hover 才给底色——它是辅助动作，不抢视觉。
      // 尺寸与圆角不动（24×24/R8 本就合规），只统一状态：禁用 .4 + not-allowed、补 :active，
      // 焦点环换成宿主 51 处组件用的官方 outline（不自造私有环——那会顶掉宿主全局 :focus-visible）。
      '.cg_iconBtn{display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;padding:0;color:var(--dsw-alias-label-secondary);background:0 0;border:1px solid transparent;border-radius:var(--dsw-radius-sm);cursor:pointer}',
      '.cg_iconBtn:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}',
      '.cg_iconBtn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active)}',
      '.cg_iconBtn:disabled{opacity:.4;cursor:not-allowed}',
      '.cg_iconBtn:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}',
      // 刷新进行中：图标自转（复用 cg_spin）。只在**本动作**在跑时转（data-busy 由
      // busyAction 驱动），否则搜个符号也会让刷新图标转起来，等于报错信息。
      '.cg_iconBtn[data-busy="1"] svg{animation:cg_spin .7s linear infinite}',
      '@media (prefers-reduced-motion:reduce){.cg_spinner,.cg_iconBtn[data-busy="1"] svg{animation:none}}',
      // 采纳率那行**不截断**：它是卡片里唯一一行长度不可控的说明文案（数字随两个口径与
      // 工具种类变化），而 nowrap + ellipsis + max-width:360px 会把它切成半句——用户实测
      // 看到的是「…→ 50%（宽口径含」，后半句（宽口径的解释）永远读不到。数字说明宁可两行、
      // 不可半句：与同分区的 .cg_mcpMeta / .cg_warn 一致地换行，只保留等宽字体。
      '.cg_subtitle{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;font-family:var(--ds-font-family-code);min-width:0}',
      // 索引维护按钮组改成「可换行的行」而不是「整组 nowrap」：
      // 早先只有 5 个按钮，整组 nowrap + margin-left:auto 能让它们要么留在标题右边、
      // 要么整组换行；P2 加到 12 个之后这招失效——12 个按钮约 900px，而侧边栏只有
      // ~360px，整组不许断行就只能溢出被裁（实测截图里「撤销索引」被切掉）。
      // 布局分组后 margin-left:auto + 右对齐也一并去掉：按钮组不再和标题抢一行，
      // 右对齐只会让折行后的行尾参差（截图实证：「诊断包 / 撤销索引」孤零零悬在
      // 第二行右侧）。现在组自成分组、左对齐自然换行，阅读顺序 = 视觉顺序。
      '.cg_toolbarBtns{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      // 按钮族对齐宿主 ui-primitives 的 Button：本包按钮原本就是 H28 档，故统一取官方 size="sm"
      // （H28 / R8 / 12px + 18px / padding 0 10px）。填充与描边**逐项同尺寸**——否则同一枚按钮
      // 换变体时会跳一下。底色从 --dsw-alias-button-info-fill 换成 button-primary-fill：前者是
      // 宿主给图标/徽标/圆形发送键的**强调蓝**，后者才是 .primary 的填充；不设字重（宿主 Button
      // 不设，跟着容器继承）；字号必须配行高（官方规范硬性条款）。
      '.cg_btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:28px;padding:0 10px;border:none;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);font-family:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer}',
      '.cg_btn:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}',
      '.cg_btn:disabled{opacity:.4;cursor:not-allowed}',
      '.cg_btn:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}',
      // 描边档 = Button variant="outline" size="sm"：尺寸与主按钮逐项一致，只差描边与底色。
      // 描边取 border-l3（宿主 .outline 用的那一档，-l2 更淡）。
      // 同上：描边用「透明 border + inset 发丝线阴影」，与宿主 Button 的 _outline 一致，
      // 也与本卡片的实心主按钮（.cg_btn）几何等重。
      '.cg_btnGhost{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:28px;padding:0 10px;border:.5px solid transparent;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer}',
      '.cg_btnGhost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.cg_btnGhost:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active)}',
      '.cg_btnGhost:disabled{opacity:.4;cursor:not-allowed}',
      '.cg_btnGhost:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}',
      // 「初始化索引」的二次确认态：它会往用户项目里写 .codegraph/，用告警色区别于普通按钮。
      // 它与被替换掉的 Ghost 是**同一个按钮元素**（JSX 里二选一），所以几何必须逐项相同，
      // 只有 color / border / hover 是危险色——尺寸不同会让「确认」那一下按钮跳一格。
      '.cg_btnDanger{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:28px;padding:0 10px;border:.5px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 30%,transparent);border-radius:var(--dsw-radius-sm);background:0 0;color:var(--dsw-alias-state-error-primary);font-family:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer}',
      // danger 是独立类（不叠加 Ghost），必须自带 hover：否则悬停只吃到 Ghost 的中性灰底。
      // 两条同为 :not(:disabled) 形状、权重相同 (0,3,0)，靠源码顺序（本行在 Ghost 之后）取胜；
      // 底色 8% 红对齐官方 danger 的 interactive-bg-hover 重绑。
      '.cg_btnDanger:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent)}',
      // 输入档对齐宿主 settings-form 的 .input（H34 / R12 / border-l4 / bg-layer-3 / 13px）：
      // 显式 height 是关键——同一个类套到 <select> 上时 Chrome 不看继承的 line-height，
      // 没有它就会比同排的 <input> 矮 2px；圆角取 token 而非 8px 字面量，才看得出选的是哪一档。
      '.cg_input{box-sizing:border-box;width:100%;height:34px;padding:0 12px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-3);border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);outline:none;font-family:inherit;font-size:13px;line-height:1.5}',
      '.cg_input:focus{border-color:var(--dsw-alias-state-business-primary)}',
      '.cg_input::placeholder{color:var(--dsw-alias-label-tertiary)}',
      // 搜索行：原来固定 3 列 grid（路径输入 / 搜索输入 / 搜索按钮）。P2 把「探索」「上下文」
      // 也放进这一行（它们吃搜索框的关键词），4-5 列会把两个输入框挤到无法使用，
      // 所以改成 flex：输入框按 flex 比例伸缩，按钮按内容宽度、放不下就整行换行。
      '.cg_row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}',
      '.cg_row .cg_input{flex:1 1 160px;width:auto;min-width:120px}',
      '.cg_list{display:flex;flex-direction:column;gap:8px;max-height:360px;overflow-y:auto}',
      '.cg_item{background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);padding:8px 10px;cursor:pointer;font-size:12.5px;line-height:18px}',
      '.cg_item:hover{border-color:var(--dsw-alias-label-dimmed)}',
      '.cg_itemName{font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.cg_itemMeta{color:var(--dsw-alias-label-tertiary);font-family:var(--ds-font-family-code);font-size:12px;line-height:18px;margin-top:2px}',
      '.cg_pre{background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);border-radius:8px;padding:10px;max-height:320px;overflow:auto;font-family:var(--ds-font-family-code);font-size:12px;line-height:18px;white-space:pre-wrap;word-break:break-all;color:var(--dsw-alias-label-primary)}',
      // 空态文案（列表为空时的占位）。`.cg_loading` 已退役：忙碌态改成标题行里的
      // 内联指示器（见 .cg_busy / .cg_spinner）——原先它是**居中大块**
      // （padding:24px 12px），既不说在加载什么、又把下面整组控件推下去（布局跳动），
      // 而且 Sync 跑十分钟时它会随滚动移出视野。
      '.cg_empty{text-align:center;color:var(--dsw-alias-label-tertiary);padding:24px 12px;font-size:12.5px;line-height:18px}',
      // 反馈容器：面板统一 12px 间距，但「刚才那次操作的结果」这几条之间用 6px——
      // 收紧后它们读成一个整体，而不是几条互不相干的段落（用户反馈「这一块挺乱」）。
      '.cg_feedback{display:flex;flex-direction:column;gap:6px}',
      // 问题区（页面最前）：与反馈区同样收紧间距，让几条警告读成一个整体。
      '.cg_alerts{display:flex;flex-direction:column;gap:6px}',
      '.cg_error{color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px;margin:0;white-space:pre-wrap}',
      '.cg_ok{color:var(--dsw-alias-state-success-primary);font-size:12px;line-height:18px;margin:0}',
      '.cg_sectionTitle{margin:0;font-size:13px;font-weight:500;line-height:20px;color:var(--dsw-alias-label-secondary)}',
      // 面板分组（布局重构）：小标题 + 通栏细线。把原先「12 个按钮 + 5 类控件挤在一条
      // 无分层长列」的面板（截图实证：按钮换行后行尾参差、复选框和说明文字混排、
      // 「设为默认项目」孤悬在两组控件之间）按语义分组，每组内部仍是可换行的 flex 行。
      //
      // UX 重构后的自上而下顺序：目标项目 → 索引状态 → 索引维护 → 搜索与查询 →
      // Agent 集成。此前「索引状态」沉在最底部，打开卡片要先越过两行输入框和 9 个
      // 按钮才知道索引健不健康——状态先于操作，且「过期警告」与修它的「重建索引」
      // 按钮上下相邻。
      '.cg_section{display:flex;flex-direction:column;gap:8px}',
      '.cg_sectionHead{display:flex;align-items:center;gap:10px}',
      // 小号分区标签（11px + 字距）属于「小 tag」档：字号保留，只补官方成对行高 16，
      // 并把区块标题的 700 降回宿主标题用的 500。
      '.cg_sectionHeadText{font-size:11px;font-weight:500;line-height:16px;letter-spacing:.08em;color:var(--dsw-alias-label-tertiary);white-space:nowrap}',
      '.cg_sectionRule{flex:1;height:1px;background:var(--dsw-alias-border-l1)}',
      // 「索引维护 / 搜索与查询已搬到项目汇总」这条说明行（2026-12 分工调整）。
      // 只在**新宿主**（汇总页挂得上）出现，老宿主上卡片仍是全量。
      '.cg_movedRow{display:flex;align-items:center;gap:10px;padding:10px 12px;box-sizing:border-box;background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md)}',
      '.cg_movedText{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}',
      '.cg_movedTitle{font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.cg_movedHint{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.cg_grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px}',
      '.cg_cell{background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);padding:8px 10px;min-width:0}',
      '.cg_k{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;letter-spacing:.02em}',
      '.cg_v{color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500;line-height:20px;margin-top:3px;overflow-wrap:anywhere}',
      '.cg_vMono{font-family:var(--ds-font-family-code);font-size:12px;font-weight:500;line-height:18px}',
      '.cg_badgeOk{color:var(--dsw-alias-state-success-primary)}',
      '.cg_badgeWarn{color:var(--dsw-alias-state-warn-primary,var(--dsw-alias-state-error-primary))}',
      '.cg_details{border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-2)}',
      '.cg_details>summary{cursor:pointer;padding:7px 10px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);list-style:none}',
      '.cg_details>summary::-webkit-details-marker{display:none}',
      '.cg_details>summary::before{content:"▸ ";color:var(--dsw-alias-label-tertiary)}',
      '.cg_details[open]>summary::before{content:"▾ "}',
      '.cg_details .cg_pre{border:0;border-top:.5px solid var(--dsw-alias-border-l1);border-radius:0 0 9px 9px;max-height:260px;margin:0}',
      '.cg_rel{display:flex;flex-direction:column;gap:4px}',
      '.cg_relItem{display:flex;gap:8px;align-items:baseline;font-size:12px;line-height:18px;min-width:0}',
      '.cg_relName{color:var(--dsw-alias-label-primary);font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.cg_relMeta{color:var(--dsw-alias-label-tertiary);font-family:var(--ds-font-family-code);font-size:12px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.cg_mcpMeta{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;min-width:0}',
      '.cg_warn{color:var(--dsw-alias-state-warn-primary,var(--dsw-alias-state-error-primary));font-size:12px;line-height:18px;margin:0;white-space:pre-wrap}',
      // 探测失败的实测原文：用等宽 + 淡色和上面的指引分开，让「ENOENT / 非零退出 / 超时」
      // 一眼可辨，而不是混在说明文字里被当成人话略过去。
      '.cg_probeDetail{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-base);border-radius:var(--dsw-radius-sm);font-family:var(--ds-font-family-code);font-size:12px;line-height:18px;margin:0;padding:6px 8px;white-space:pre-wrap;word-break:break-all}',
      '.cg_checks{display:flex;align-items:center;gap:16px;flex-wrap:wrap;font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.cg_check{display:inline-flex;align-items:center;gap:6px;cursor:pointer}',
      '.cg_check input{cursor:pointer}',
      // 原生复选框的选中态走宿主的中性 brand（Checkbox.module.css 是唯一原语）：
      // brand-primary 浅色近黑，而 business-primary(#4176e6) 是状态与徽标用的强调蓝——
      // 用后者就是浏览器默认蓝勾那种错。尺寸也取宿主的 16×16。
      '.cg_check input[type=checkbox]{width:16px;height:16px;margin:0;flex:none;cursor:pointer;accent-color:var(--dsw-alias-brand-primary)}',
      '.cg_check input[type=checkbox]:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}',
      '.cg_check[data-off="1"]{opacity:.55;cursor:default}',
      // P2 项目列表：一行横向滚动的胶囊按钮。flex-wrap 而不是滚动条——项目一般
      // 个位数，换行比隐藏更利于发现；窄屏下自动堆成多行。
      '.cg_projects{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;line-height:18px}',
      '.cg_projectsLabel{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;white-space:nowrap}',
      // 胶囊按钮：形状保持不动（999px + corner-shape 是既有形状），排版改回按钮族的官方 sm 配方
      // （12px + 18px）——它此前是全包唯一漏网的 11.5/16，跟同族的 .cg_btn 不同档；
      // 禁用态跟族里其它按钮统一成 .4 + not-allowed。
      '.cg_projectBtn{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l2);border-radius:999px;corner-shape:round;padding:2px 10px;font-size:12px;line-height:18px;cursor:pointer;font-family:var(--ds-font-family-code);white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis}',
      '.cg_projectBtn:hover:not(:disabled){border-color:var(--dsw-alias-state-business-primary)}',
      '.cg_projectBtn:disabled{opacity:.4;cursor:not-allowed}',
      // P2 查询参数面板：小号输入 + 内联标签，跟搜索行区分开（搜索行是主操作）
      '.cg_queryOpts{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:12px;line-height:18px}',
      '.cg_opt{display:inline-flex;align-items:center;gap:6px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}',
      '.cg_optWide{flex:1;min-width:220px}',
      '.cg_optWide .cg_inputSm{flex:1}',
      '.cg_inputSm{width:150px;padding:4px 8px;font-size:12px;line-height:18px}',
      // 「上限」这类纯数字小输入用不着 150px，紧凑尺寸让参数行一行能多放一项
      '.cg_inputXs{width:64px;padding:4px 8px;font-size:12px;line-height:18px}',
      // 组内小标题（UX 重构）：比 .cg_sectionHeadText 更轻，用于一个分组内部的子层级——
      // 「生命周期 / 查看与诊断 / 危险」「符号查询 / 改动影响」「跟随与提示词 / MCP 挂载」。
      // 只留文字不带通栏线：组已经有自己的分隔线，组内再画一条就是噪音。
      '.cg_rowLabel{font-size:11px;font-weight:500;line-height:16px;letter-spacing:.06em;color:var(--dsw-alias-label-tertiary);white-space:nowrap}',
      // 删除类动作的行内槽位：与左侧常规按钮之间一道**竖向虚线**。
      // 为什么是行内槽而不是独立一行：独立成行会让「一个按钮 + 右侧大片空白」看起来
      // 像换行 bug（用户实证提问），而它本来就属于「生命周期」这一档。竖向虚线保留
      // 「这个与前面那几个不是一类」的标记，又不浪费一整行。
      // 换行时它可能落到行首，那时左边虚线正好当行首标记，仍然成立。
      '.cg_dangerSlot{display:inline-flex;align-items:center;padding-left:9px;margin-left:1px;border-left:1px dashed var(--dsw-alias-border-l2)}',
      // 结果区页签栏：下划线的页签（比按钮更像「视图切换」），底部一条细线把整栏连起来。
      '.cg_tabs{display:flex;align-items:center;gap:2px;flex-wrap:wrap;border-bottom:.5px solid var(--dsw-alias-border-l1)}',
      '.cg_tab{color:var(--dsw-alias-label-secondary);background:0 0;border:0;border-bottom:2px solid transparent;padding:5px 10px;font-size:12.5px;line-height:18px;font-family:inherit;cursor:pointer;white-space:nowrap}',
      '.cg_tab:hover{color:var(--dsw-alias-label-primary)}',
      '.cg_tabOn{color:var(--dsw-alias-label-primary);font-weight:600;border-bottom-color:var(--dsw-alias-state-business-primary)}',
      // 面板给个内边距，让内容与页签栏分开；min-height 避免空态时整块塌成一条线。
      '.cg_tabPanel{padding-top:2px;min-height:20px}',
      // ============ PS1「项目汇总」：两栏布局 ============
      // 左栏 264px 固定 + 右栏自适应。整页在 `main` 槽里占满，高度交给宿主，内部自滚动。
      //
      // 2026-12-09 视觉重构（用户要求「把项目汇总的几个页面美化一下」）：只改外观，
      // 数据与交互一条没动。动因是实测出来的四条——
      //   ① `.cgs_tabPanel` **没有任何规则** → 六页的卡片是 block 兄弟节点、上下边框直接
      //      贴在一起（overview 实测：metrics 底边 213px = 第一张 section 顶边 213px）；
      //   ② 指标条用 flex + flex:1 → 维护页 6 个格子折成「4 + 2 拉伸」的参差两行；
      //   ③ 结构 / 构成两页的占比条轨道与卡片同色 → 看起来是一条空行；
      //   ④ 维护页的「删除索引」与普通按钮长得一模一样，危险动作没有视觉区分。
      // 取值一律走官方档位（字重 400/500/600、六档圆角、0.5px 发丝线、成对行高），
      // 判据是 `scripts/client-style-spec.mjs`（client-lint 检查七 ~ 十六）。
      '.cgs_root{display:flex;align-items:stretch;height:100%;min-height:0;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);box-sizing:border-box}',
      // 左栏铺一层 bg-layer-1：与右侧内容区分开。原先两侧同色、只隔一条发丝线，
      // 视线要先找到那根线才知道有左栏。
      '.cgs_rail{flex:none;width:264px;display:flex;flex-direction:column;gap:12px;padding:16px 12px 12px;border-right:.5px solid var(--dsw-alias-border-l1);box-sizing:border-box;min-width:0;background:var(--dsw-alias-bg-layer-1)}',
      // 头部 + 浮层的定位容器：可见性面板是 position:absolute 的浮层，锚点必须是这里
      // （放在 head 上不行——面板是 head 的**兄弟**，最近的定位祖先会变成宿主的 frame）。
      '.cgs_railHeadWrap{position:relative;min-width:0}',
      '.cgs_railHead{display:flex;align-items:center;gap:8px;padding:0 4px;min-width:0}',
      '.cgs_railTitle{margin:0;font-size:13px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      // 项目数：与标题同一行右对齐的胶囊。等宽数字，筛选时不会左右跳。
      // 标题右侧的「显示/全部」开关：显示 12/14，点开在栏内展开一个可选项目的面板。
      // 它既是计数、也是「谁能出现在左栏」的入口（原先把恢复藏在设置第二层）。
      '.cgs_railCount{flex:none;margin-left:auto;display:inline-flex;align-items:center;gap:3px;height:20px;padding:0 7px;box-sizing:border-box;border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary);font-family:inherit;font-size:11px;line-height:16px;font-variant-numeric:tabular-nums;cursor:pointer}',
      '.cgs_railCount:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}',
      '.cgs_railCountArrow{flex:none;display:inline-flex;color:inherit;transition:transform .16s ease}',
      '.cgs_railCount[aria-expanded="true"] .cgs_railCountArrow{transform:rotate(180deg)}',
      '@media (prefers-reduced-motion:reduce){.cgs_railCountArrow{transition:none}}',
      // 展开的可见性面板：**浮层**（绝对定位，盖在搜索框与名单上），展开/收起都不改布局。
      // 高层级表面按官方 elevation 规范写：border:0 + elevation-panel（中性描边不许与投影配对，
      // 判据是 client-lint 检查八）。
      '.cgs_visPanel{position:absolute;top:calc(100% + 6px);right:0;left:0;z-index:30;display:flex;flex-direction:column;gap:6px;max-height:340px;overflow:hidden;padding:8px;box-sizing:border-box;background:var(--dsw-alias-bg-layer-2);border:0;border-radius:var(--dsw-radius-md);box-shadow:var(--dsw-elevation-panel)}',
      // 面板内搜索按宿主 md 输入档（36px / 14px 字），不再借左栏的 30px 小搜索框——
      // 用户实测指出「怎么这么小」。底色比面板浅一层，看得出是个能输入的框。
      '.cgs_visSearch{flex:none;width:100%;height:36px;box-sizing:border-box;padding:0 12px;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);outline:0;font-family:inherit}',
      '.cgs_visSearch:focus{border-color:var(--dsw-alias-state-business-primary)}',
      // 搜索框固定在面板顶部，只有列表滚动：50 个项目时滚起来还能改关键词
      '.cgs_visList{display:flex;flex-direction:column;gap:2px;min-height:0;overflow-y:auto}',
      '.cgs_visEmpty{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);padding:6px 2px}',
      '.cgs_visRow{display:flex;align-items:flex-start;gap:8px;padding:5px 6px;border-radius:var(--dsw-radius-sm);cursor:pointer;min-width:0}',
      '.cgs_visRow:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.cgs_visText{display:flex;flex-direction:column;gap:1px;min-width:0}',
      '.cgs_visName{font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.cgs_visPath{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code)}',
      '.cgs_visFoot{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 6px 2px}',
      '.cgs_visHint{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.cgs_visAll{flex:none;padding:0;background:0 0;border:0;color:var(--dsw-alias-state-business-primary);font-family:inherit;font-size:11px;line-height:16px;cursor:pointer}',
      // 搜索框走宿主输入档：显式 height + token 圆角（否则与同排控件上下沿差 2px）。
      '.cgs_search{width:100%;height:30px;box-sizing:border-box;padding:0 10px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);outline:0;font-family:inherit}',
      '.cgs_search:focus{border-color:var(--dsw-alias-state-business-primary)}',
      '.cgs_list{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:2px;padding-right:2px}',
      // 列表项：圆角升到 md（与卡片同档）。选中态不再画一圈蓝框——那看起来像焦点环，
      // 而「选中」是位置状态；改成底色 + 左侧 2px 强调条（内投影），层级一眼可辨。
      // flex:none 必须有：.cgs_list 是定高的列向 flex（overflow-y:auto），可见性面板展开后
      // 它只剩一百来像素，行作为 flex 子项会被压缩到相互重叠（真机实测：名单整段挤在一起）。
      '.cgs_item{flex:none;display:flex;align-items:center;gap:2px;width:100%;box-sizing:border-box;color:var(--dsw-alias-label-primary);background:0 0;border:.5px solid transparent;border-radius:var(--dsw-radius-md);overflow:hidden;transition:background .12s ease,border-color .12s ease}',
      '.cgs_item:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.cgs_itemOn{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2);box-shadow:inset 2px 0 0 var(--dsw-alias-state-business-primary)}',
      '.cgs_itemOn .cgs_itemName{font-weight:600}',
      '.cgs_itemText{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}',
      '.cgs_itemName{font-size:13px;line-height:20px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.cgs_itemPath{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code)}',
      // 状态圆点：正圆必须与 corner-shape 成对，否则宿主超椭圆会把它拉变形。
      '.cgs_dot{flex:none;width:6px;height:6px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-idle-primary)}',
      '.cgs_dotOn{background:var(--dsw-alias-state-success-primary)}',
      '.cgs_main{flex:1;min-width:0;display:flex;flex-direction:column;gap:16px;padding:18px 20px 24px;box-sizing:border-box;overflow-y:auto}',
      '.cgs_head{display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.cgs_headRow{display:flex;align-items:center;gap:8px;min-width:0}',
      // 页标题比卡片标题重一档（16/24 + 600）：主区标题与卡片标题同为 500 时整页没有焦点。
      '.cgs_headTitle{margin:0;font-size:16px;line-height:24px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      // 页头右侧的动作（未索引项目的「初始化索引」）：标题会被压缩，动作始终贴右。
      '.cgs_headAction{flex:none;margin-left:auto}',
      '.cgs_headPath{margin:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);font-family:var(--ds-font-family-code);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      // 页签栏：间距 2px 时相邻页签的点击区几乎贴住，补到 4px 并加悬停底。
      '.cgs_tabs{display:flex;align-items:center;gap:4px;flex-wrap:wrap;border-bottom:.5px solid var(--dsw-alias-border-l1)}',
      '.cgs_tab{color:var(--dsw-alias-label-secondary);background:0 0;border:0;border-bottom:2px solid transparent;padding:6px 12px;font-size:13px;line-height:20px;font-family:inherit;cursor:pointer;white-space:nowrap;border-radius:var(--dsw-radius-sm) var(--dsw-radius-sm) 0 0}',
      '.cgs_tab:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}',
      '.cgs_tabOn{color:var(--dsw-alias-label-primary);font-weight:600;border-bottom-color:var(--dsw-alias-state-business-primary)}',
      // 页签内容区：**这一条必须有**（此前 .cgs_tabPanel 没有任何规则，见块首注释 ①）。
      // flex:none 是**必须的**：.cgs_tabPanel 是 .cgs_main（列向 flex、定高、overflow-y:auto）
      // 的 flex 子项，默认 flex-shrink:1 会让整块页签内容被压缩到容器高度——真机实测
      // 「语言构成」的 chips 与「健康状态」的时间行被下一张卡片切掉（预览夹具的容器没有
      // 定高，所以预览一直是好的，只有真机才看得见）。
      '.cgs_tabPanel{padding-top:4px;min-height:20px;display:flex;flex-direction:column;gap:12px;flex:none}',
      // 指标条从 flex 换成 grid：flex 下 6 个格子会折成「4 + 2 拉伸」的两行（维护页实测），
      // grid 的列宽由容器均分，折行后每格仍然等宽。
      '.cgs_metrics{flex:none;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}',
      '@media (min-width:720px){.cgs_metrics{grid-template-columns:repeat(3,minmax(0,1fr))}}',
      '.cgs_metric{display:flex;flex-direction:column;gap:4px;padding:14px 16px;box-sizing:border-box;min-width:0;background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg)}',
      // 标签在上、数字在下：概览与维护两页统一（此前一个数字在前、一个在后）。
      '.cgs_metricLabel{font-size:11px;line-height:16px;letter-spacing:.02em;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.cgs_metricValue{font-size:20px;line-height:28px;font-weight:600;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family-brand);font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      // 概览的三个头牌数字用强调色（看板），维护页的数据格用中性色（明细表）：
      // 六个蓝数字会把层级抹平。
      '.cgs_metricsAccent .cgs_metricValue{color:var(--dsw-alias-state-business-primary)}',
      // 维护页的数据条：两组（规模 / 状态）各自 auto-fit。
      // 不用 .cgs_metrics 的固定列数：那两条断点是按**视口**宽度写的，而这个页面左边还有
      // 264px 的项目栏与侧栏，容器比视口窄 ~500px——固定 4 列时每格只有 167px，
      // 「上次索引」的日期会被省略号截成 "2026-12-09 09…"（真机实测）。
      '.cgs_stats{flex:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}',
      '.cgs_stats .cgs_metric{padding:10px 12px;gap:2px;border-radius:var(--dsw-radius-md)}',
      '.cgs_stats .cgs_metricValue{font-size:16px;line-height:24px}',
      // 卡片族：带标题的 section（头 + 一条发丝线 + 正文）与纯块状的 surface。
      '.cgs_surface{box-sizing:border-box;background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg)}',
      '.cgs_surfacePad{display:flex;flex-direction:column;gap:10px;padding:12px 14px;min-width:0}',
      '.cgs_section{display:flex;flex:none;flex-direction:column;box-sizing:border-box;background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);overflow:hidden}',
      // 卡片头：标题从次级色提到主色——它是全页唯一的层级锚点，用次级色会让人先读到正文。
      '.cgs_sectionHead{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:.5px solid var(--dsw-alias-border-l1);min-width:0}',
      '.cgs_sectionTitle{margin:0;font-size:13px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.cgs_sectionMeta{flex:none;margin-left:auto;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}',
      '.cgs_sectionBody{display:flex;flex-direction:column;gap:10px;padding:12px 14px;min-width:0}',
      '.cgs_text{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}',
      '.cgs_muted{margin:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.cgs_chain{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}',
      // 语言构成：等宽字体让 javascript / typescript 这类名字对齐，读起来像数据不像正文。
      '.cgs_chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.cgs_chip{display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;corner-shape:round;font-size:11px;line-height:16px;font-weight:500;font-family:var(--ds-font-family-code);color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1)}',
      // 空态：图标 + 标题 + 一句说明。此前只有一行灰字，整页大面积留白时像「没渲染出来」。
      '.cgs_empty{padding:24px 4px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.cgs_emptyState{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:44px 16px;text-align:center}',
      '.cgs_emptyIcon{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;margin-bottom:4px;border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary)}',
      '.cgs_emptyTitle{margin:0;font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-secondary)}',
      '.cgs_emptyHint{margin:0;max-width:420px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.cgs_foot{display:flex;align-items:center;gap:8px;padding-top:8px;border-top:.5px solid var(--dsw-alias-border-l1)}',
      // 描边档对齐宿主 Button variant="outline"：**border-l3**（控件描边档）+ 正文色文字。
      // 此前用的是 border-l1（那是**分隔线**档，真机实测计算值 rgba(0,0,0,0.04)，白底上
      // 几乎不可见）配 label-secondary，于是整排按钮看起来像禁用的——用户反馈
      // 「索引操作下的按钮不够清晰」的主因就是它。
      // outline 档**照抄宿主 Button 的 _outline 配方**（Button.module.css）：
      //   border:.5px solid transparent + box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3)
      // 为什么不直接写 border:.5px solid l3：浏览器会把 0.5px 边框取整成 1px 并抗锯齿，
      // 描边被"吃"进盒子、看起来又细又糊；而实心主按钮铺满整个 28px —— 两个同高（实测
      // 都是 28.00）的按钮并排时，实心的那个看起来更高一截（用户反馈的就是这个）。
      // 宿主用「透明 border 保住几何 + inset 阴影画发丝线」，正是为了让两种变体视觉等重。
      '.cgs_footBtn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;box-sizing:border-box;color:var(--dsw-alias-label-primary);background:0 0;border:.5px solid transparent;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);font-size:12px;line-height:18px;font-family:inherit;cursor:pointer}',
      '.cgs_footBtn:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}',
      '.cgs_footBtn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active)}',
      '.cgs_footBtn:disabled{opacity:.4;cursor:not-allowed}',
      // 主按钮（查询页的提交）：对齐宿主 Button 的填充变体。几何与 .cgs_btnDanger 逐项一致
      // （H28 / 0 10 / 12+18 / R8）——两者在 client-lint 的检查十二里属于同一族，尺寸必须相同。
      '.cgs_btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 10px;border:none;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);font-family:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer}',
      '.cgs_btn:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}',
      '.cgs_btn:disabled{opacity:.4;cursor:not-allowed}',
      // 按钮组：可换行的行。此前维护页用的是**未定义**的 .cgs_toolbarBtns（全包仅两处引用、
      // 零条规则），于是 4 枚按钮贴在一起、没有间距。
      '.cgs_toolbarBtns{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      // 危险动作（删除索引的「确定」）走宿主官方 danger 配方：透明底 + 红字 + 30% 红描边 +
      // 8% 红 hover。单独成类而不是往 cgs_footBtn 上叠——两个类都写 height/padding/border，
      // 叠加时按源码顺序后者赢，红色会被中性色盖掉。类名必须以 btnDanger 结尾：
      // client-lint 的检查十一按 /(?:^|[-_])btnDanger$/ 识别危险按钮，换个名字它就成了盲区。
      '.cgs_btnDanger{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;box-sizing:border-box;background:0 0;color:var(--dsw-alias-state-error-primary);border:.5px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 30%,transparent);border-radius:var(--dsw-radius-sm);font-size:12px;line-height:18px;font-family:inherit;cursor:pointer}',
      '.cgs_btnDanger:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent)}',
      '.cgs_btnDanger:disabled{opacity:.4;cursor:not-allowed}',
      // 索引操作的三行结构（日常 / 排障 / 危险）：标签 + 按钮 + 一句代价，横排自动折行。
      // 此前四个动作同处一排、等权，看不出「哪个是日常、哪个是大动作」。
      // 卡片正文里的竖排小分组（索引操作的三行、项目名称的输入行+说明）。
      // **必须显式给 gap**：卡片正文（.cgs_sectionBody）的 gap 只作用于它的直接子节点，
      // 而这里按语义把几行包了一层 —— 没有这个类，三行会直接贴在一起（真机实测行距 0px）。
      '.cgs_stack{display:flex;flex-direction:column;gap:10px;min-width:0}',
      '.cgs_opsGroup{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}',
      '.cgs_opsLabel{flex:none;min-width:32px;font-size:11px;line-height:16px;letter-spacing:.08em;color:var(--dsw-alias-label-tertiary)}',
      '.cgs_opsHint{margin:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);min-width:0}',
      // 危险区与上面两行之间一条通栏发丝线（不是行内虚线槽）：换行时也不会落到行首
      // 被读成「上一行的分隔」。
      // 分隔线**不许把行距撑成两倍**：它是一行 flex 子项，上下各吃一份 stack gap（10+10），
      // 于是「排障 → 危险」是 21px、而「日常 → 排障」只有 10px——真机实测行距明显不齐。
      // 负 margin 把这两份 gap 各收回到 6px：线上下各 6px，两行之间 13px，与 10px 同档。
      '.cgs_opsRule{height:0;border-top:.5px solid var(--dsw-alias-border-l1);margin:-4px 0}',
      '.cgs_dangerRow{display:flex;flex-direction:column;gap:6px;min-width:0}',
      // 状态徽标：已索引 = 绿（与左栏圆点同色），未索引 = 中性。
      '.cgs_badge{display:inline-flex;align-items:center;gap:5px;padding:1px 8px;border-radius:999px;corner-shape:round;font-size:11px;line-height:16px;font-weight:500;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);white-space:nowrap}',
      '.cgs_badgeOn{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 30%,transparent)}',
      // 健康状态：一个状态圆点 + 一句话。原先只有一句灰白底色的文字，扫不出「健康 / 待同步」。
      '.cgs_health{display:inline-flex;align-items:center;gap:8px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}',
      '.cgs_healthDot{flex:none;width:8px;height:8px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-label-tertiary)}',
      '.cgs_healthDotOk{background:var(--dsw-alias-state-success-primary)}',
      '.cgs_healthDotWarn{background:var(--dsw-alias-state-warn-primary)}',
      // 分段控件（结构页的树/热力、查询页的两档模式）：对齐宿主 SegmentedControl 的配方
      // （容器 28px + interactive-bg-hover；选中段 24px + bg-layer-2 + elevation-soft）。
      // 它比再排一行下划线页签清楚：下划线是「换页」，分段是「换视图」。
      '.cgs_seg{display:inline-flex;flex:none;align-items:center;gap:2px;height:28px;padding:2px;box-sizing:border-box;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover)}',
      '.cgs_segBtn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:24px;padding:0 12px;border:0;border-radius:var(--dsw-radius-sm);background:0 0;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer}',
      '.cgs_segBtn:hover:not(:disabled){color:var(--dsw-alias-label-primary)}',
      '.cgs_segBtn:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}',
      '.cgs_segBtnOn{background:var(--dsw-alias-bg-layer-2);box-shadow:var(--dsw-elevation-soft);color:var(--dsw-alias-label-primary);font-weight:500}',
      // 数字入场：只动透明度与位移，尊重「减少动态效果」。
      '@keyframes cgs_rise{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}',
      '.cgs_rise{animation:cgs_rise .22s ease-out both}',
      '@media (prefers-reduced-motion:reduce){.cgs_rise{animation:none}}',
      // ---- 全局设置页 ----
      '.cgs_settingRow{display:flex;align-items:flex-start;gap:8px;padding:8px 0;border-top:.5px solid var(--dsw-alias-border-l1)}',
      '.cgs_settingRow:first-child{border-top:0;padding-top:0}',
      // 数字设置行：标签与输入框同一行（输入框紧跟标签），说明文字在下面整行铺开。
      // 不用 .cgs_settingRow 那一套——它的文本区是 flex:1，会把输入框推到最右边。
      '.cgs_numberRow{display:flex;flex-direction:column;gap:3px;padding:8px 0;border-top:.5px solid var(--dsw-alias-border-l1)}',
      '.cgs_settingHead{display:flex;align-items:center;gap:10px;min-width:0;flex-wrap:wrap}',
      // 改名输入框在 flex 行里要能被压缩，否则 100% 宽会把按钮挤出去。
      '.cgs_settingHead .cgs_search{width:auto;flex:1;min-width:140px}',
      '.cgs_numberRow .cgs_numInput{margin-left:2px}',
      // 宿主 Checkbox 的配方：16×16 + 选中态走中性 brand（不是强调蓝）。
      // 类名必须含 "checkbox"：client-lint 检查十四按「选择器里出现 checkbox」识别复选框规则，
      // 叫 .cgs_checkInput 会被判成「这个复选框没有任何 accent-color 规则管到它」。
      '.cgs_checkboxInput{flex:none;width:16px;height:16px;margin:2px 0 0;accent-color:var(--dsw-alias-brand-primary);cursor:pointer}',
      '.cgs_checkText{display:flex;flex-direction:column;gap:1px;min-width:0;cursor:pointer}',
      '.cgs_checkLabel{font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.cgs_checkHint{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.cgs_kv{display:flex;align-items:baseline;gap:8px;font-size:12px;line-height:18px;min-width:0}',
      '.cgs_kvKey{flex:none;color:var(--dsw-alias-label-tertiary)}',
      '.cgs_kvValue{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code);color:var(--dsw-alias-label-primary)}',
      '.cgs_pre{max-height:260px;overflow:auto;margin:0;padding:10px 12px;font-size:11px;line-height:16px;font-family:var(--ds-font-family-code);color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);white-space:pre-wrap;word-break:break-all}',
      '.cgs_msgOk{margin:0;font-size:11px;line-height:16px;color:var(--dsw-alias-state-success-primary)}',
      '.cgs_msgErr{margin:0;font-size:11px;line-height:16px;color:var(--dsw-alias-state-error-primary)}',
      // 行内隐藏按钮：默认透明，悬停或键盘聚焦时出现（不抢走「点这一行切换项目」的主操作）。
      '.cgs_itemMain{flex:1;min-width:0;display:flex;align-items:center;gap:8px;padding:8px 10px;background:0 0;border:0;color:inherit;font-family:inherit;text-align:left;cursor:pointer}',
      '.cgs_itemHide{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;color:var(--dsw-alias-label-tertiary);background:0 0;border:0;border-radius:var(--dsw-radius-xs);cursor:pointer;opacity:0}',
      '.cgs_item:hover .cgs_itemHide,.cgs_itemHide:focus-visible{opacity:1}',
      '.cgs_itemHide:hover{color:var(--dsw-alias-label-primary)}',
      // 进程明细：会话名 + 工作目录 + 挂载时刻，一行一个；行间发丝线让「有几个」一眼可数。
      '.cgs_agentList{display:flex;flex-direction:column;margin-top:2px}',
      '.cgs_agentRow{display:flex;align-items:baseline;gap:8px;min-width:0;padding:6px 0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.cgs_agentRow+.cgs_agentRow{border-top:.5px solid var(--dsw-alias-border-l1)}',
      '.cgs_agentName{flex:none;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;color:var(--dsw-alias-label-secondary)}',
      '.cgs_agentPath{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code)}',
      '.cgs_agentTime{flex:none;white-space:nowrap}',
      '.cgs_agentActions{flex:none;display:flex;align-items:center;gap:6px}',
      '.cgs_agentBtn{flex:none;height:20px;padding:0 7px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);background:0 0;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-xs);font-family:inherit;cursor:pointer}',
      '.cgs_agentBtn:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}',
      // ---- 结构页 ----
      // 目录行：卡片内一行一个（行间发丝线 + 悬停底）。树视图给百分比，热力视图给占比条，
      // 两种视图都不再是「一层名字 + 右侧一串数字」的空白卡片。
      '.cgs_dirRow{display:flex;align-items:center;gap:10px;padding:9px 14px;min-width:0;font-size:12px;line-height:18px}',
      '.cgs_dirRow+.cgs_dirRow{border-top:.5px solid var(--dsw-alias-border-l1)}',
      '.cgs_dirRow:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.cgs_dirName{flex:none;width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code);font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}',
      // 占比条：轨道用 bg-layer-3（卡片是 bg-layer-1），此前两者同色 → 看起来是条空行。
      // 轨道用 interaction 的 alpha 底而不是 bg-layer-3：真机亮色主题里卡片本身已是近白，
      // 白底轨道等于没有轨道（实测「热力」页就是几条悬空蓝线）。alpha 底在任何卡片上都可见。
      '.cgs_bar{flex:1;min-width:40px;height:8px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-interactive-bg-hover);overflow:hidden}',
      '.cgs_barFill{height:100%;min-width:2px;background:var(--dsw-alias-state-business-primary);border-radius:999px;corner-shape:round}',
      // 树视图的百分比：与热力条占同一列宽，切换视图时行高与右边缘都不跳。
      // 树视图的百分比：吃掉热力条那一列（flex:1）并右对齐，于是「名字 …… 80%  10 个文件」
      // 读成一列数字；写成固定 52px 时它会悬在名字与计数之间，看起来像没对齐。
      '.cgs_dirPct{flex:1;min-width:40px;text-align:right;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.cgs_dirMeta{flex:none;width:130px;text-align:right;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;white-space:nowrap;font-variant-numeric:tabular-nums}',
      // 纯数字列（构成页的计数 / 占比）：等宽 + 右对齐，数字位数变化时不会左右抖。
      '.cgs_count{flex:none;min-width:48px;text-align:right;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;font-family:var(--ds-font-family-code);font-variant-numeric:tabular-nums;white-space:nowrap}',
      // ---- 功能页 ----
      // ---- 构成页 ----
      '.cgs_kindRow{display:flex;align-items:center;gap:10px;padding:6px 0;min-width:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
      '.cgs_kindName{flex:none;width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code);font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}',
      // 定义最多的文件：名次 + 路径 + 定义数，行间发丝线。
      '.cgs_hotRow{display:flex;align-items:baseline;gap:10px;padding:7px 0;min-width:0;font-size:12px;line-height:18px}',
      '.cgs_hotRow+.cgs_hotRow{border-top:.5px solid var(--dsw-alias-border-l1)}',
      '.cgs_rank{flex:none;width:20px;text-align:right;color:var(--dsw-alias-label-tertiary);font-family:var(--ds-font-family-code);font-size:11px;line-height:16px;font-variant-numeric:tabular-nums}',
      '.cgs_hotPath{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code);font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}',
      // ---- 查询页 ----
      // 命中行：卡片内一行一个（行间发丝线 + 悬停底），kind 退成右侧的小胶囊。
      '.cgs_hit{display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;padding:8px 14px;text-align:left;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);background:0 0;border:0;border-top:.5px solid var(--dsw-alias-border-l1);font-family:inherit;cursor:pointer}',
      '.cgs_hit:first-child{border-top:0}',
      '.cgs_hit:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.cgs_hitName{flex:none;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}',
      '.cgs_hitPath{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font-family:var(--ds-font-family-code);font-size:11px;line-height:16px}',
      '.cgs_hitKind{flex:none;padding:0 6px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}',
      // 数字输入走宿主输入档：显式 height + token 圆角。
      '.cgs_numInput{flex:none;width:76px;height:30px;box-sizing:border-box;padding:0 8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);outline:0;font-family:inherit}',
      '.cgs_numInput:focus{border-color:var(--dsw-alias-state-business-primary)}',
      // 查询输入行里的上限旋钮：一行小字 + 数字框，不抢主输入框的宽度（flex 里不收 flex）。
      '.cgs_knob{flex:none;display:inline-flex;align-items:center;gap:6px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;cursor:pointer}',
      '.cgs_textarea{width:100%;box-sizing:border-box;padding:8px 10px;min-height:60px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);outline:0;font-family:inherit;resize:vertical}',
      '.cgs_rowTop{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      // 「原始 JSON」的抽屉头：**整行可点**，右侧一个会转的箭头。此前是一枚描边小按钮
      // （「展开」），既像页签又跟标题分家——用户反馈「不好看」。抽屉语义用箭头最直白。
      '.cgs_disclosure{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:0;background:0 0;border:0;color:inherit;font-family:inherit;text-align:left;cursor:pointer}',
      '.cgs_disclosureLabel{margin-left:auto;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.cgs_disclosureArrow{flex:none;display:inline-flex;color:var(--dsw-alias-label-tertiary);transition:transform .16s ease}',
      '.cgs_disclosure[aria-expanded="true"] .cgs_disclosureArrow{transform:rotate(90deg)}',
      '@media (prefers-reduced-motion:reduce){.cgs_disclosureArrow{transition:none}}',
      // 侧栏页脚导航行（全局设置 / 返回项目）：整行可点、无描边，和上面的项目行同一套语言。
      // 此前是一枚 272px 栏里的描边小按钮，看着像一枚孤立的小标签。
      '.cgs_footNav{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:8px 10px;color:var(--dsw-alias-label-secondary);background:0 0;border:0;border-radius:var(--dsw-radius-md);font-family:inherit;font-size:12px;line-height:18px;text-align:left;cursor:pointer;transition:background .12s ease,color .12s ease}',
      '.cgs_footNav:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}',
      '.cgs_footNavIcon{flex:none;display:inline-flex;color:currentColor}',
      // 行内版的页脚导航行（设置页头的「‹ 返回项目」）：同样无描边，但按内容宽度、字号
      // 升到与页标题同一档，负边距把图标对齐到内容左沿。
      '.cgs_footNavInline{width:auto;margin-left:-8px;padding:4px 8px;font-size:13px;line-height:20px}',

      // ---- 功能树（模块 → 功能域 → 子功能 → 文件）----
      '.cgs_treeRoot{flex:none;display:flex;flex-direction:column;gap:12px}',
      '.cgs_crumbs{display:flex;align-items:center;flex-wrap:wrap;gap:2px}',
      '.cgs_crumb{padding:3px 8px;margin:0;border:0;background:0 0;font-family:inherit;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);border-radius:var(--dsw-radius-xs);cursor:pointer}',
      '.cgs_crumb:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.cgs_crumb:disabled{color:var(--dsw-alias-label-primary);font-weight:500;cursor:default}',
      '.cgs_crumb:disabled:hover{background:0 0}',
      '.cgs_crumbs .cgs_crumb+.cgs_crumb:before{content:"";display:inline-block;width:4px;height:4px;margin-right:2px;border-top:1px solid var(--dsw-alias-label-dimmed);border-right:1px solid var(--dsw-alias-label-dimmed);transform:rotate(45deg);opacity:.6}',
      // align-items:stretch（默认）而不是 start：同一行的功能卡高度一致，右侧卡片不会
      // 比左边的短一截（实测：有 hint 的模块卡比没有的高一行）。
      '.cgs_treeGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;align-items:stretch}',
      // 卡片是按钮（整张可点进下一层），所以按钮族的 reset 要自己写全。
      '.cgs_treeCard{display:flex;flex-direction:column;gap:2px;height:100%;width:100%;min-width:0;box-sizing:border-box;padding:12px 14px;text-align:left;font-family:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);cursor:pointer;transition:transform .16s ease,box-shadow .16s ease,border-color .16s ease,background .16s ease}',
      '.cgs_treeCard:hover{transform:translateY(-2px);border-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-bg-layer-2);box-shadow:0 6px 16px -10px var(--dsw-alias-state-business-primary)}',
      '.cgs_treeIcon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;margin-bottom:4px;border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-bg-layer-3)}',
      // 模块层给图标一点区分度（一眼看出这是「硬件」还是「网页」）
      '.cgs_treeIconModule{color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}',
      '.cgs_treeName{font-size:13px;line-height:20px;font-weight:500}',
      '.cgs_treePath{font-family:var(--ds-font-family-code);font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      // 计数 + 「进入」箭头同一行：卡片可点这件事此前没有任何视觉提示。
      '.cgs_treeMetaRow{display:flex;align-items:center;gap:6px;margin-top:4px;min-width:0}',
      '.cgs_treeMeta{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
      '.cgs_treeGo{flex:none;margin-left:auto;display:inline-flex;color:var(--dsw-alias-label-tertiary);transition:transform .16s ease,color .16s ease}',
      '.cgs_treeCard:hover .cgs_treeGo{color:var(--dsw-alias-state-business-primary);transform:translateX(2px)}',
      '.cgs_treeHint{margin-top:2px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.cgs_treeFiles{display:flex;flex-direction:column}',
      '.cgs_treeFileHead{margin-bottom:2px;padding:0 2px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.cgs_treeFileRow{display:flex;align-items:baseline;gap:10px;padding:7px 2px;border-top:.5px solid var(--dsw-alias-border-l1);min-width:0}',
      '.cgs_treeFileRow:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.cgs_treeFileName{flex:none;max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code);font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}',
      '.cgs_treeFileWhere{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code);font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.cgs_treeFileNodes{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
      '.cgs_treeSide{margin:2px 0 0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '@media (prefers-reduced-motion:reduce){.cgs_treeCard{transition:none}.cgs_treeCard:hover{transform:none}.cgs_treeCard:hover .cgs_treeGo{transform:none}}',
    ].join('\n')

    // CG08/CG37：样式引用计数。同一次挂载会把这张卡片注册进多个插槽（0.1.6 上
    // plugins.row.config 与 settings.kit.item 会同时命中），「任一实例卸载即 remove」
    // 会让另一张还在显示的卡片瞬间全裸。且**计数必须挂在元素上**（dataset）、不能
    // 挂在闭包里：同一份 client.js 可能被宿主再次执行（HMR / 重载不换 document 的
    // 场景），闭包计数是每一代各一份、节点却是文档共享的——闭包计数下旧一代卸载
    // 会摘掉新一代在用的节点，新一代也因 getElementById 早退而永远摘不掉。
    function ensureStyle() {
      let el = document.getElementById('dsh-codegraph-style')
      if (el === null) {
        el = document.createElement('style')
        el.id = 'dsh-codegraph-style'
        el.textContent = CSS
        document.head.appendChild(el)
      }
      el.dataset.cgRefs = String(Number(el.dataset.cgRefs ?? '0') + 1)
    }
    function releaseStyle() {
      const el = document.getElementById('dsh-codegraph-style')
      if (el === null) return
      const refs = Math.max(0, Number(el.dataset.cgRefs ?? '1') - 1)
      if (refs === 0) el.remove()
      else el.dataset.cgRefs = String(refs)
    }

    /* ================================ API ================================ */

    async function api(path, options) {
      const response = await fetch(path, options)
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || ('HTTP ' + response.status))
      }
      return data
    }

    // CG51：查询串拼装已抽到 client-src/pure.js 的 buildQuery（数组逐个 append，
    // 否则数组会被折成 "a,b" 一个值），构建时内联进本 factory。
    const qs = (params) => buildQuery(params)

    /* ======================== 运行时会话引用 ======================== */

    // apply 时注入的 sessions 服务（浏览器运行时全局 store，非 React 内部状态）。
    // 用于读取「当前活动会话的工作目录」，让 Codegraph 默认跟随当前项目，
    // 而不是钉死在宿主启动目录（process.cwd()）。
    let sessionsService = null

    /**
     * 当前活动会话的工作目录；没有活动会话（或它没有 cwd）时返回 ''。
     *
     * 会话列表快照（SessionListState）只有 ids / byId / phase / subagentsByParent /
     * jobsBySession —— **没有 current 字段**，所以旧实现读的 `snapshot.current` 恒为
     * undefined，`byId[undefined]` 取不到任何会话，cwd 永远是 ''：卡片不跟随会话，
     * 上报接口只会报到空路径，托管行 cwd 就永远停在默认项目上。
     *
     * 「主视图正在展示的那个会话」由 retainedBy.mainView > 0 标记，宿主自带的
     * layout / workspace / cordis / settings-general 等客户端插件都这么取。
     */
    const activeSessionCwd = () => {
      try {
        const snapshot = sessionsService?.list?.getSnapshot?.()
        const active = Object.values(snapshot?.byId ?? {}).find((row) => (row?.retainedBy?.mainView ?? 0) > 0)
        const cwd = active?.cwd
        return typeof cwd === 'string' && cwd !== '' ? cwd : ''
      } catch {
        return ''
      }
    }

    /* ==================== 「项目汇总」页：是否存在 / 怎么打开 ==================== */

    /**
     * 汇总页是否已经挂上（`main` 槽的 inject 回调跑过）。
     *
     * **为什么卡片要关心这个**：2026-12 的分工调整把「索引维护」「搜索与查询」两组搬到了
     * 汇总页——但汇总页挂的是两个**可选**槽位（`sidebar.panellist` + keyed `main`）。
     * 老宿主（没有这两个槽）上它根本不存在，那时卡片必须**原样**保留全部功能，否则用户
     * 连入口都没有。所以卡片的渲染按这个布尔分流：新宿主瘦身，老宿主不变。
     *
     * 用 useSyncExternalStore 而不是读普通变量：槽位是**异步**就绪的，卡片可能先渲染
     * （用户在设置页点开它时，main 槽的回调未必已经跑过）。
     */
    const summaryPage = { live: false, listeners: new Set() }

    const subscribeSummaryPage = (listener) => {
      summaryPage.listeners.add(listener)
      return () => { summaryPage.listeners.delete(listener) }
    }

    const summaryPageLive = () => summaryPage.live

    const markSummaryPageLive = () => {
      if (summaryPage.live) return
      summaryPage.live = true
      for (const listener of [...summaryPage.listeners]) {
        try {
          listener()
        } catch {
          /* 单个订阅者出错不该拖垮其余渲染 */
        }
      }
    }

    const useSummaryPageLive = () => React.useSyncExternalStore(subscribeSummaryPage, summaryPageLive)

    /**
     * 宿主布局服务（`ctx.get('layout')`，与 tty / docker 同一套）。
     *
     * 有它就能把「索引维护已搬走」这句话做成**可点的入口**；没有（老宿主 / 单测）就
     * 只显示说明文字，绝不编造一个点了没反应的按钮。
     */
    let layoutService = null

    /** 打开汇总页；返回是否真的调到了宿主布局服务。 */
    const openSummaryPage = () => {
      const layout = layoutService
      if (layout === null || layout === undefined || typeof layout.selectPanel !== 'function') return false
      try {
        layout.selectPanel(SUMMARY_PANEL_ID)
        return true
      } catch {
        return false
      }
    }

    /* ================================ 设置卡片 ================================ */

    /**
     * 刷新图标（Material「refresh」的路径，viewBox 24×24）。
     * 组头里的动作用图标而不是文字：它是「属于这一组」的辅助动作，不该和组内主控件
     * 抢视觉重量（用户建议改成图标）。语义靠 `title` + `aria-label` 补足——
     * 纯图标按钮对读屏与悬停都必须有话说。
     */
    const REFRESH_PATH = 'M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-8 8s3.58 8 8 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z'
    const CHEVRON_PATH = 'M11.8486 5.5L11.4238 5.92383L8.69727 8.65137C8.44157 8.90706 8.21562 9.13382 8.01172 9.29785C7.79912 9.46883 7.55595 9.61756 7.25 9.66602C7.08435 9.69222 6.91565 9.69222 6.75 9.66602C6.44405 9.61756 6.20088 9.46883 5.98828 9.29785C5.78438 9.13382 5.55843 9.13382 5.30273 8.65137L2.57617 5.92383L2.15137 5.5L3 4.65137L3.42383 5.07617L6.15137 7.80273C6.42595 8.07732 6.59876 8.24849 6.74023 8.3623C6.87291 8.46904 6.92272 8.47813 6.9375 8.48047C6.97895 8.48703 7.02105 8.48703 7.0625 8.48047C7.07728 8.47813 7.12709 8.46904 7.25977 8.3623C7.40124 8.24849 7.57405 8.07732 7.84863 7.80273L10.5762 5.07617L11 4.65137L11.8486 5.5Z'

    // P3：fmtNum / fmtBytes / fmtTime 已抽到 client-src/pure.js（可直接进 vitest），
    // 构建时内联进本 factory；此处只留调用点。

    /** 一个「标签 + 值」的单元格。 */
    const cell = (key, value, options) => jsxs('div', {
      className: 'cg_cell',
      children: [
        jsx('div', { className: 'cg_k', children: key }),
        jsx('div', {
          className: (options && options.mono ? 'cg_v cg_vMono' : 'cg_v') + (options && options.tone ? ' ' + options.tone : ''),
          title: options && options.title ? options.title : undefined,
          children: value,
        }),
      ],
    }, 'cell-' + key)

    /**
     * 索引状态：按 CLI `status --json` 的字段铺成紧凑网格。
     * 形状不符（JSON 解析失败时的 `{raw}`、或 CLI 报错文本）才回落到原始文本。
     */
    const statusCells = (status) => {
      const pending = status.pendingChanges && typeof status.pendingChanges === 'object' ? status.pendingChanges : {}
      return [
        cell(t('meta.status'), status.initialized ? t('meta.indexed') : t('meta.uninitialized'), { tone: status.initialized ? 'cg_badgeOk' : 'cg_badgeWarn' }),
        cell(t('meta.version'), String(status.version ?? '—'), { mono: true }),
        cell(t('meta.project'), String(status.projectPath ?? '—'), { mono: true, title: status.projectPath }),
        cell(t('meta.scale'), t('meta.scaleValue', { files: fmtNum(status.fileCount), nodes: fmtNum(status.nodeCount), edges: fmtNum(status.edgeCount) })),
        cell(t('meta.lastIndexed'), fmtTime(status.lastIndexed)),
        cell(t('meta.pending'), '+' + fmtNum(pending.added ?? 0) + ' ~' + fmtNum(pending.modified ?? 0) + ' -' + fmtNum(pending.removed ?? 0)),
        cell(t('meta.languages'), Array.isArray(status.languages) && status.languages.length > 0 ? status.languages.join(' / ') : '—'),
        cell(t('meta.db'), fmtBytes(status.dbSizeBytes), { mono: true }),
      ]
    }

    // CG11 的 staleReasons 已抽到 client-src/pure.js（可直接进 vitest），构建时内联进本
    // factory；此处只留调用点（面板警告行）。

    /** 关系列表（callers / callees 共用）；超过 REL_LIMIT 条给出截断计数（CG17）。 */
    const relList = (title, items, emptyText) => {
      const truncated = truncationNote(items.length, REL_LIMIT, t)
      return jsxs('div', {
        children: [
          jsx('p', { className: 'cg_sectionTitle', children: title }),
          items.length === 0
            ? jsx('div', { className: 'cg_itemMeta', children: emptyText })
            : jsxs('div', {
              className: 'cg_rel',
              children: [
                ...items.slice(0, REL_LIMIT).map((item, index) => jsxs('div', {
                  className: 'cg_relItem',
                  children: [
                    jsx('span', { className: 'cg_relName', children: item.name || '(unnamed)' }),
                    jsx('span', { className: 'cg_relMeta', children: (item.kind || '') + ' · ' + (item.filePath || '') + (item.startLine ? ':' + item.startLine : '') }),
                  ],
                }, 'rel-' + title + '-' + index)),
                ...(truncated === ''
                  ? []
                  : [jsx('div', { className: 'cg_itemMeta', children: truncated }, 'rel-truncated-' + title)]),
              ],
            }),
        ],
      })
    }

    /**
     * 面板分组（布局重构）：小标题 + 通栏细线的分组头，下面挂该组的具体控件行。
     * 为什么分组：控件涨到 P2 规模后（12 个工具按钮、4 个开关、3 类查询参数），
     * 一条无分层的长列在窄栏里就是「按钮换行行尾参差、开关和说明文字混排、
     * 「设为默认项目」孤悬两组之间」的乱（用户截图实证）；按「目标项目 / 搜索与
     * 查询 / 索引维护 / Agent 集成 / 索引状态」分组后，每组语义单一，扫一眼能定位。
     */
    /**
     * 结果区的页签（顺序 = 展示顺序）。触发按钮用同一批 key 调 setActiveTab，
     * 所以新增一种查询时只需在这里加一行、在按钮上接一次 busyOr/setActiveTab。
     *
     * label 写成 **getter**：这是模块级常量，直接 `t(...)` 会在模块加载时求值、把语言冻住
     * （mcp 的 STATUS_TEXT 踩过这个坑）。`文件` / `探索` / `上下文` 三个页签与
     * 同名按钮用的是同一批键——两处文案本来就是同一个词，共用一个键免得两边译文漂开。
     */
    const RESULT_TABS = [
      { key: 'search', get label() { return t('panel.tabSearch') } },
      { key: 'files', get label() { return t('btn.files') } },
      { key: 'explore', get label() { return t('btn.explore') } },
      { key: 'context', get label() { return t('btn.context') } },
      { key: 'detail', get label() { return t('panel.tabDetail') } },
    ]
    /** 会被「索引变化」弄陈旧的那几个页签（重建 / 撤销后要清掉）。 */
    const INDEX_RESULT_TABS = ['files', 'explore', 'context']

    /**
     * explore / context / files 这类输出的渲染上限（字符）。
     *
     * CG61：超限以前是**静默** `slice(0, 4000)`——与本包自己的 CG17 纪律（「不再静默丢」，
     * 关系列表截断要报计数）不一致：用户看到的是「输出就这么长」，真相是被截了，而
     * explore 的 markdown 恰恰是「相关符号 + 调用链」，末尾被吃掉会误导判断。
     * 现在超限时在下面补一行计数，并说明完整输出在宿主侧（`raw` 也在响应里）。
     */
    const OUTPUT_LIMIT = 4000

    /** 单个查询结果（files / explore / context）的正文。 */
    const renderOutputBody = (output) => {
      if (output.text !== '') {
        // 没命中不当成正文渲染：explore 只回一行 `No relevant code found …`、context 只回
        // 两行标题，原样塞进 <pre> 就是「一块空白」，与「卡片坏了」分不清。判据在 pure.js
        // （正反都有真机抓下来的原样输出做 fixture）。
        if (queryOutputEmpty(output.route, output.text)) {
          return jsxs('div', {
            children: [
              jsx('p', { className: 'cg_mcpMeta', children: t('summary.query.noHitsTitle') }),
              jsx('p', { className: 'cg_mcpMeta', children: t('summary.query.noHitsHint') }),
            ],
          })
        }
        // explore / context 的 markdown：原样按等宽显示（卡片不做 markdown 渲染，
        // 免得引一套 renderer；内容本身就是给模型读的源码 + 关系）
        // 截断计数自己拼而不是复用 truncationNote：那个函数的量词是「条」（给关系列表用），
        // 这里数的是字符，套上去会变成「已显示前 4000 条」。
        return jsxs('div', {
          children: [
            jsx('pre', { className: 'cg_pre', children: output.text.slice(0, OUTPUT_LIMIT) }),
            output.text.length > OUTPUT_LIMIT
              ? jsx('p', {
                className: 'cg_itemMeta',
                children: t('list.outputTruncated', { shown: OUTPUT_LIMIT, total: output.text.length }),
              })
              : null,
          ],
        })
      }
      return Array.isArray(output.json)
        ? (output.json.length === 0
          ? jsx('p', { className: 'cg_mcpMeta', children: t('list.emptyJson') })
          : jsx('pre', {
            className: 'cg_pre',
            children: output.json.map((item) => typeof item === 'string'
              ? item
              : (item.path ?? item.file ?? JSON.stringify(item))).join('\n'),
          }))
        : jsx('pre', { className: 'cg_pre', children: (output.raw || t('list.noOutput')).slice(0, OUTPUT_LIMIT) })
    }

    /**
     * 面板分组：小标题 + 通栏细线 +（可选）尾随动作。
     *
     * `action` 是「属于本组的**单个辅助动作**」——典型例子是「刷新」：它重新读取的正是
     * 「索引状态」这一组的数据，原先却放在「索引维护 → 查看与诊断」里，隔着一整屏
     * （用户直接问「这个状态和刷新状态有关系吗」）。放到组头右侧，关系一眼可见。
     *
     * **不要把主操作组放进这个槽**（被问过「生命周期那几个按钮要不要也放到头上」）：
     *
     *   - 组头是「标签 + 细线 + 一个紧凑控件」，细线靠 flex:1 占满剩余宽度；塞进 4 个
     *     文字按钮（约 390px）会把细线挤没，窄栏下还会折成两截，看起来像布局坏了；
     *   - 更要紧的是**视觉重量**：Sync 是这张卡片的主按钮（cg_btn 实心蓝），进组头就
     *     降级成与标签并排的小控件，主次颠倒；而「索引维护」这一节的**内容本来就是
     *     这些动作**，组头只负责给它命名，不该把内容搬到名字旁边。
     *
     * 判据：**一个**动作、且是辅助性的（图标 / 小按钮）→ 放组头；**一组**动作、
     * 或这组的主体就是它们 → 留在组内。
     *
     * 细线用显式元素而不是 `::after`：伪元素永远排在盒内最后，尾随按钮会跑到细线
     * **左边**（贴着标签），右对齐就失效了。
     */
    const group = (label, children, action) => jsxs('div', {
      className: 'cg_section',
      children: [
        jsxs('div', {
          className: 'cg_sectionHead',
          children: [
            jsx('span', { className: 'cg_sectionHeadText', children: label }),
            jsx('span', { className: 'cg_sectionRule' }),
            ...(action === undefined || action === null ? [] : [action]),
          ],
        }),
        ...children,
      ],
    }, 'cg-group-' + label)

    /**
     * 「索引维护与符号查询已搬到项目汇总」的说明行。
     *
     * 有宿主布局服务时给一个**真的能切过去**的按钮（tty / docker 用的是同一个
     * `layout.selectPanel`）；没有就只留文字——不放一个点了没反应的按钮。
     */
    const summaryMovedRow = () => jsxs('div', {
      className: 'cg_movedRow',
      children: [
        jsxs('span', {
          className: 'cg_movedText',
          children: [
            jsx('span', { className: 'cg_movedTitle', children: t('panel.movedTitle') }),
            jsx('span', { className: 'cg_movedHint', children: t('panel.movedHint') }),
          ],
        }),
        layoutService !== null && layoutService !== undefined && typeof layoutService.selectPanel === 'function'
          ? jsx('button', {
            type: 'button',
            className: 'cg_btnGhost',
            onClick: openSummaryPage,
            children: t('panel.openSummary'),
          })
          : null,
      ],
    })

    function CodegraphSettingsCard(props) {
      // DSH ≥0.1.6 的插件配置页把同一条目按 view 渲染两次：summary 一句话摘要、page 完整表单。
      // 旧版（≤0.1.5）的 settings.plugin.item 卡片不带 view，走原有可折叠卡片分支。
      const view = props && props.view
      const pageView = view === 'page'
      /*
       * 汇总页是否已经挂上（新宿主 / 老宿主的分水岭）。
       *
       * 为 true 时：卡片只留「接线 + 状态 + 诊断」，索引维护与符号查询让给汇总页，
       * 并在最上面给一行可点的说明；为 false 时（老宿主、汇总页挂不上）：**全量**照旧。
       */
      const summaryLive = useSummaryPageLive()
      // CG08：样式跟着卡片实例走（引用计数，见 ensureStyle/releaseStyle）
      React.useEffect(() => {
        ensureStyle()
        return releaseStyle
      }, [])
      const [open, setOpen] = React.useState(pageView)
      const [path, setPath] = React.useState('')
      const [manual, setManual] = React.useState(false)
      const [status, setStatus] = React.useState(null)
      const [query, setQuery] = React.useState('')
      // P2 查询参数面板：CLI 的 -k/--kind 与 -l/--limit 此前卡片够不着（limit 固定 20）。
      // kind 刻意用**自由文本**而不是下拉枚举：上游加新 kind 时插件不必跟着改，
      // 填错 CLI 自己会回空结果（与卡片上其它旋钮的取向一致）。
      const [queryKind, setQueryKind] = React.useState('')
      const [queryLimit, setQueryLimit] = React.useState('20')
      // explore 的 --max-files / context 的 --max-nodes：宿主两个都收，卡片此前从不传
      // （于是永远吃 CLI 默认）。空串 = 不传，非法值由 positiveIntText 归一成 undefined。
      const [queryMaxFiles, setQueryMaxFiles] = React.useState('')
      const [queryMaxNodes, setQueryMaxNodes] = React.useState('')
      const [results, setResults] = React.useState([])
      const [selected, setSelected] = React.useState(null)
      const [detail, setDetail] = React.useState(null)
      const [error, setError] = React.useState('')
      const [ok, setOk] = React.useState('')
      const [loading, setLoading] = React.useState(false)
      /**
       * 忙碌指示器上那句「在做什么」（`''` = 不显示）。
       *
       * 为什么不能只有一个布尔：索引重建可能跑十分钟，而一句笼统的「加载中…」既让
       * 用户不知道在等什么、也无法判断该不该按「取消」。各动作进入忙碌态时给一句
       * 具体文案（同步中 / 重建索引中 / 搜索中…），由 {@link beginBusy} 统一设置。
       */
      const [busy, setBusy] = React.useState('')
      /**
       * 正在跑的是**哪个动作**（`''` = 没有）。用于让被点的那个按钮自己显示忙碌态。
       *
       * 为什么不能只靠标题行的全局指示器（用户截图实证）：卡片很长，滚到下半部分
       * （搜索与查询 / Agent 集成）时标题行已经移出视野——在那里点「搜索」「探索」
       * 完全没有反馈。按钮就在手指底下，是唯一「无论滚到哪都看得见」的位置。
       */
      const [busyAction, setBusyAction] = React.useState('')
      const [mcp, setMcp] = React.useState(null)
      // T6：宿主侧给的「到底有没有工具」结论（`mcpTools`）。托管行在 ≠ 工具在——
      // CG69 现场（`- insert: []`）两份各自正确的字段被读成「已托管」，这里补一句原因。
      const [mcpTools, setMcpTools] = React.useState(null)
      // GET /default-path 的索引态：默认项目（= 托管 MCP 的 cwd）是否真是有效索引。
      // 只看 mcp.mode 会把「已对齐一个非项目目录」显示成一切正常。
      const [defaultInfo, setDefaultInfo] = React.useState(null)
      const [settingDefault, setSettingDefault] = React.useState(false)
      // CG21：「重新探测」和「设为默认项目」是两个动作，各自有忙态——共用一个布尔
      // 会把对方一起禁掉（点一个灰另一个）。
      const [reprobing, setReprobing] = React.useState(false)
      // P1-b：诊断包（GET /diagnose 回一段纯文本）。与其它忙态分开：它会读 daemon 日志，
      // 不该把「刷新状态 / 重新探测」一起灰掉。
      const [diagnosing, setDiagnosing] = React.useState(false)
      const [report, setReport] = React.useState('')
      // P1「采纳率仪表」：本会话/本项目里模型用 codegraph 还是用 grep/read。
      const [adoption, setAdoption] = React.useState(null)
      // P2 项目列表：一键切换的候选（宿主侧登记表，只含工作过的目录）。
      const [projects, setProjects] = React.useState([])
      // P2 CLI 面：explore / context 的文本输出（markdown），files 的结构化结果。
      /**
       * 查询结果按**路由分槽**保存（`files` / `explore` / `context` 各一格）。
       *
       * 为什么不再用单槽：结果区改成页签后，切回上一个页签必须还能看到那次的结果——
       * 单槽会让「点文件 → 点探索 → 切回文件」变成空白。
       */
      const [outputs, setOutputs] = React.useState({})
      /**
       * 结果区当前显示的页签：`'search'` / `'detail'` / 四个查询路由之一。
       * 由触发它的按钮设置，所以「点哪就跳到哪一页」。
       */
      const [activeTab, setActiveTab] = React.useState('')
      /** 结果区容器：查询完成后若它不在视野里就滚过去（否则「点了看不到」）。 */
      const resultRef = React.useRef(null)
      // P2 遥测提示：上游 CLI 会为 init / index 发匿名用量统计，用户该看得见这件事。
      const [telemetry, setTelemetry] = React.useState(null)
      // 撤销索引是破坏性动作（删 .codegraph/）：与「初始化索引」一样两步确认
      const [confirmUninit, setConfirmUninit] = React.useState(false)
      // CG05：sync / index / init 是可能跑 10 分钟的索引类操作，进行中给出「取消」。
      const [cancelable, setCancelable] = React.useState(false)
      // 「初始化索引」是两步确认：它会**往用户的项目里写 `.codegraph/`**，是本卡片唯一
      // 的写操作。第一次点只改成确认文案，第二次才真的发请求（比 window.confirm 可控，
      // 也不用为一次动作引一套弹窗组件）。
      const [confirmInit, setConfirmInit] = React.useState(false)

      // 当前活动会话的工作目录（随会话切换实时更新；无活动会话时为 ''）。
      const currentCwd = React.useSyncExternalStore(
        (subscribe) => sessionsService.list.subscribe(subscribe),
        activeSessionCwd,
      )

      // 有效路径：手动编辑过就用手动值（清空则回落后端默认）；
      // 未编辑过则跟随当前活动会话的工作目录。
      const effectivePath = path !== '' ? path : (manual ? '' : currentCwd)

      const loadMcpStatus = React.useCallback(async () => {
        try {
          const data = await api('/api/dsh-codegraph/default-path')
          setMcp(data.mcp || null)
          setMcpTools(data.mcpTools && typeof data.mcpTools.tools === 'number' ? data.mcpTools : null)
          setDefaultInfo({
            defaultPath: typeof data.defaultPath === 'string' ? data.defaultPath : '',
            indexed: data.indexed === true,
            indexState: typeof data.indexState === 'string' ? data.indexState : '',
            // 提示词注入开关（settings 命名空间里的真值）+ CLI 探测结果
            // （undefined = 宿主还没探测完，此时不提示不可用）。
            announceToAgent: data.announceToAgent === true,
            usageGuidance: data.usageGuidance === true,
            cliAvailable: data.cliAvailable,
            // 探测失败的实测原因（ENOENT / 非零退出 / 超时原文）与探测时刻。
            // 有它才能把「常见原因是…」这种猜测换成用户一眼能判断的原文。
            cliProbeError: typeof data.cliProbeError === 'string' ? data.cliProbeError : '',
            cliProbeAt: typeof data.cliProbeAt === 'number' ? data.cliProbeAt : 0,
            command: typeof data.command === 'string' ? data.command : '',
            followSession: data.followSession === true,
            effectivePath: typeof data.effectivePath === 'string' ? data.effectivePath : '',
            sessionPath: typeof data.sessionPath === 'string' ? data.sessionPath : '',
            // P0：MCP 挂载模式。requested = 用户选的，effective = 实际生效的；
            // 两者不等时说明前提不成立（宿主没有 agent 事件面 / 有区块外手工行），
            // 原因由宿主给出，卡片照原样显示——静默退回等于骗用户。
            mcpScope: typeof data.mcpScope === 'string' ? data.mcpScope : 'managed',
            effectiveMcpScope: typeof data.effectiveMcpScope === 'string' ? data.effectiveMcpScope : 'managed',
            mcpScopeReason: typeof data.mcpScopeReason === 'string' ? data.mcpScopeReason : '',
            agentMounts: typeof data.agentMounts === 'number' ? data.agentMounts : 0,
          })
        } catch {
          setMcp(null)
          setDefaultInfo(null)
        }
      }, [])

      /**
       * 进入 / 退出忙碌态。`loading` 管「禁用控件」，`busy` 管「在做什么」——
       * 两个一起动，避免出现「控件灰着但不知道在等什么」或「提示说在忙但按钮还能点」。
       * 文案一律具体到动作（不用笼统的「加载中」）。
       */
      const beginBusy = (label, action) => {
        setLoading(true)
        setBusy(label)
        setBusyAction(action)
      }
      const endBusy = () => {
        setLoading(false)
        setBusy('')
        setBusyAction('')
      }

      /**
       * 按钮内容的忙碌呈现：正在跑的那个动作显示「转圈 + 忙碌文案」，其余保持原样。
       * 局部反馈（这里）与全局指示器（标题行）**都要有**：前者保证「点哪看得见哪」，
       * 后者保证「滚到顶时一眼看到在忙什么」。
       */
      const busyOr = (action, idle, active) => (busyAction === action
        ? jsxs('span', { className: 'cg_btnBusy', children: [jsx('span', { className: 'cg_spinner' }), active] })
        : idle)

      const loadStatus = React.useCallback(async () => {
        beginBusy(t('msg.readingStatus'), 'status')
        setError('')
        setOk('')
        try {
          const data = await api('/api/dsh-codegraph/status' + qs({ path: effectivePath }))
          setStatus(data.status || data)
          if (!manual && !currentCwd) setPath(data.path || '')
        } catch (err) {
          setError(err.message)
        } finally {
          endBusy()
        }
      }, [effectivePath, manual, currentCwd])

      /**
       * 取采纳率（P1）。刻意**不**并入 loadStatus：采纳率是宿主侧内存里的累计值，
       * 与目标路径的索引状态是两件事——某个项目未索引也可能有数字（模型在这个目录里
       * 用不用 codegraph），失败不该影响状态面板。
       */
      const loadAdoption = React.useCallback(async () => {
        try {
          const data = await api('/api/dsh-codegraph/metrics' + qs({ path: effectivePath }))
          setAdoption(data && data.summary ? data.summary : null)
        } catch {
          // 采纳率是观测功能：拿不到就不显示，不打扰用户（也不覆盖已有的错误提示）
          setAdoption(null)
        }
      }, [effectivePath])

      /**
       * 拉项目列表（P2）。候选由宿主侧登记表给出——只含「用户真的在这里工作过」的目录
       * （活跃会话 / 跟随上报 / 查过状态的路径），每条现算索引态。
       */
      const loadTelemetry = React.useCallback(async () => {
        try {
          const data = await api('/api/dsh-codegraph/telemetry')
          setTelemetry({ enabled: data.enabled, output: typeof data.output === 'string' ? data.output : '' })
        } catch {
          // 旧版 CLI 没有 telemetry 子命令：不显示这一行，也不打扰用户
          setTelemetry(null)
        }
      }, [])

      const loadProjects = React.useCallback(async () => {
        try {
          const data = await api('/api/dsh-codegraph/projects')
          setProjects(Array.isArray(data.projects) ? data.projects : [])
        } catch {
          // 项目列表是便利功能：拿不到就不显示，不打扰用户
          setProjects([])
        }
      }, [])

      /**
       * 结果出来后，若结果区不在视野里就滚过去。
       *
       * 为什么需要：触发按钮与结果区隔着一段（「文件」在索引维护、结果区在搜索与查询
       * 下方），窄面板 + 展开的诊断包会把结果推到视野外——用户报的「点击文件看不到
       * 对应的列表」正是如此。`block:'nearest'` 的语义是**已经在视野里就不动**，
       * 所以手动切页签时页面不会无故跳动。
       */
      React.useEffect(() => {
        if (activeTab === '') return
        const el = resultRef.current
        // 预览的假 DOM 里 ref.current 恒为 null、节点也没有 scrollIntoView：静默跳过
        if (el === null || el === undefined || typeof el.scrollIntoView !== 'function') return
        try {
          el.scrollIntoView({ block: 'nearest' })
        } catch {
          /* 老浏览器不认参数对象：忽略（不滚也比抛错好） */
        }
      }, [activeTab])

      React.useEffect(() => {
        if (open) {
          loadStatus()
          loadMcpStatus()
          loadAdoption()
          loadProjects()
          loadTelemetry()
        }
      }, [open, loadStatus, loadMcpStatus, loadAdoption, loadProjects, loadTelemetry])

      // 跟随当前项目：打开卡片或切换会话时，若用户未手动编辑过路径，
      // 自动采用当前活动会话的工作目录；手动编辑后停止跟随。
      React.useEffect(() => {
        if (!open || manual) return
        setPath(currentCwd)
      }, [open, manual, currentCwd])

      // 目标路径一换，上一个目录的「确认初始化」就不该还挂着——否则很容易在 A 目录点上
      // 确认、切到 B 目录再点一次，把 B 给初始化了（那正是这个动作最该防的误伤）。
      React.useEffect(() => {
        setConfirmInit(false)
        setConfirmUninit(false)
      }, [effectivePath, open])

      const search = async () => {
        if (!query.trim()) return
        beginBusy(t('msg.searching'), 'search')
        setError('')
        setOk('')
        setSelected(null)
        setDetail(null)
        try {
          const limit = Number(queryLimit)
          const data = await api('/api/dsh-codegraph/query' + qs({
            q: query.trim(),
            path: effectivePath,
            limit: Number.isInteger(limit) && limit > 0 ? String(limit) : '20',
            ...(queryKind.trim() === '' ? {} : { kind: queryKind.trim() }),
          }))
          setResults(Array.isArray(data.results) ? data.results : [])
          setActiveTab('search')
        } catch (err) {
          setError(err.message)
        } finally {
          endBusy()
        }
      }

      const loadSymbol = async (name) => {
        beginBusy(t('msg.loadingSymbol'), 'symbol')
        setError('')
        setOk('')
        // CG16：先清掉上一个符号的详情——标题马上要换成新符号，面板还挂着旧的
        // callers/callees/impact，加载失败时就是张冠李戴（search() 清了，这里漏了）
        setDetail(null)
        setSelected(name)
        setActiveTab('detail')
        try {
          const [node, callers, callees, impact] = await Promise.all([
            api('/api/dsh-codegraph/node' + qs({ name, path: effectivePath })),
            api('/api/dsh-codegraph/callers' + qs({ symbol: name, path: effectivePath })),
            api('/api/dsh-codegraph/callees' + qs({ symbol: name, path: effectivePath })),
            api('/api/dsh-codegraph/impact' + qs({ symbol: name, path: effectivePath, depth: 2 })),
          ])
          setDetail({ node, callers, callees, impact })
        } catch (err) {
          setError(err.message)
        } finally {
          endBusy()
        }
      }

      /**
       * 索引被重建 / 撤销后，之前查的「文件 / 探索 / 上下文」结果就是陈旧的了
       * （它们描述的是旧索引），清掉并把页签退出去——留着会让用户照着旧文件列表做判断。
       * 搜索结果与符号详情不清：那是符号级查询，用户多半还要对照着看。
       */
      const clearIndexResults = () => {
        setOutputs({})
        setActiveTab((current) => (INDEX_RESULT_TABS.includes(current) ? '' : current))
      }

      const runAction = async (action) => {
        // 忙碌文案按动作分派：重建索引可能跑十分钟，用户需要知道在等的是哪件事，
        // 才能判断该不该按旁边的「取消」
        beginBusy({ sync: t('msg.syncing'), index: t('msg.reindexing'), unlock: t('msg.unlocking') }[action] || t('msg.working'), action)
        setError('')
        setOk('')
        // unlock 是秒级操作，不给取消按钮（给了一个点完就消失的「取消」只会让人困惑）
        setCancelable(action === 'sync' || action === 'index')
        // 文案按动作分派；`unlock` 的 CLI 输出在「本来就没锁」时是
        // "No stale lock files found"，原样带出来最诚实
        const successLabel = { sync: t('msg.synced'), index: t('msg.reindexed'), unlock: t('msg.unlocked') }[action] || t('msg.done')
        try {
          const data = await api('/api/dsh-codegraph/' + action, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: effectivePath }),
          })
          setOk(t('msg.actionResult', { label: successLabel, output: (data.output || '').slice(0, 200) }))
          await loadStatus()
        } catch (err) {
          setError(err.message)
        } finally {
          endBusy()
          setCancelable(false)
        }
      }

      /**
       * 撤销索引（P2）：删除 `.codegraph/`。与 init 反向，是本卡片第二个破坏性动作，
       * 所以同样两步确认；目标路径一换就重置确认态（同 init 的理由：避免在 A 目录
       * 点上确认、切到 B 再点一次，把 B 给删了）。
       */
      const runUninit = async () => {
        if (!confirmUninit) {
          setConfirmUninit(true)
          setError('')
          setOk('')
          clearIndexResults()
          return
        }
        setConfirmUninit(false)
        beginBusy(t('msg.uninitializing'), 'uninit')
        setError('')
        setOk('')
        setCancelable(true)
        try {
          const data = await api('/api/dsh-codegraph/uninit', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: effectivePath }),
          })
          setOk(t('msg.uninitDone', { path: data.path || effectivePath, output: (data.output || '').slice(0, 160) }))
          setStatus(null)
          clearIndexResults()
          await Promise.all([loadStatus(), loadMcpStatus(), loadProjects()])
        } catch (err) {
          setError(err.message)
        } finally {
          endBusy()
          setCancelable(false)
        }
      }

      /**
       * 跑一个只读文本/结构化命令（P2）：files / explore / context。
       * 与 runAction 分开是因为它们**不改状态**，只需展示输出，不该触发 loadStatus。
       *
       * 上限旋钮在这里按路由合并（而不是让每个调用点自己拼）：explore 吃 `maxFiles`、
       * context 吃 `maxNodes`，两条路由的参数名不同，放一起容易各拼各的拼错。
       */
      const runQuery = async (route, params = {}) => {
        beginBusy({ files: t('msg.readingFiles'), explore: t('msg.exploring'), context: t('msg.buildingContext') }[route] || t('msg.querying'), route)
        setError('')
        setOk('')
        const knobs = route === 'explore'
          ? { maxFiles: positiveIntText(queryMaxFiles) }
          : route === 'context'
            ? { maxNodes: positiveIntText(queryMaxNodes) }
            : {}
        try {
          const data = await api('/api/dsh-codegraph/' + route + qs({ path: effectivePath, ...knobs, ...params }))
          // explore / context 回 markdown 文本；files 回结构化数组。
          // 按路由分槽保存，切页签回来还在（见 outputs 的注释）。
          setOutputs((previous) => ({
            ...previous,
            [route]: {
              route,
              text: typeof data.output === 'string' ? data.output : '',
              json: data.files ?? null,
              raw: typeof data.raw === 'string' ? data.raw : '',
            },
          }))
          setActiveTab(route)
          if (data.files !== undefined && (!Array.isArray(data.files) || data.files.length === 0)) {
            setOk(t('msg.noMatchingFiles'))
          }
        } catch (err) {
          setError(err.message)
        } finally {
          endBusy()
        }
      }

      /** 取消进行中的 sync / index / init（CG05：以前关标签页都止不住 10 分钟的 index）。 */
      const cancelRun = async () => {
        setError('')
        try {
          await api('/api/dsh-codegraph/cancel', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: effectivePath }),
          })
          setOk(t('msg.cancelSent'))
        } catch (err) {
          setError(err.message)
        }
      }

      /**
       * 在未初始化的项目里跑 `codegraph init`（建 `.codegraph/` + 首次索引）。
       *
       * 为什么需要它：`codegraph index` / `sync` 都要求项目**已经** init 过——对干净目录
       * 直接报 `CodeGraph not initialized in <path>` / `Run "codegraph init" first`
       * （`index --help` 那句「same result as a fresh init」说的是全量重建的结果，不是
       * 「index 会替你初始化」）。没有这个按钮，本卡片是唯一还要把用户赶回终端的一步；
       * 而 MCP 托管行也只在目标已是有效索引时才写，新项目等于整块功能不可用。
       */
      const runInit = async () => {
        if (!confirmInit) {
          setConfirmInit(true)
          setError('')
          setOk('')
          return
        }
        setConfirmInit(false)
        beginBusy(t('msg.initializingIndex'), 'init')
        setError('')
        setOk('')
        setCancelable(true)
        try {
          const data = await api('/api/dsh-codegraph/init', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: effectivePath }),
          })
          setOk(t('msg.initDone', { output: (data.output || '').slice(0, 200) }))
          clearIndexResults()
          await loadStatus()
          // 索引态变了 → MCP 托管行的决策也跟着变，必须重新取一次
          await loadMcpStatus()
        } catch (err) {
          setError(err.message)
        } finally {
          endBusy()
          setCancelable(false)
        }
      }

      // 把当前有效路径设为默认项目：宿主会持久化并热切换 codegraph MCP 服务器
      const setDefaultProject = async () => {
        if (!effectivePath) return
        setSettingDefault(true)
        setError('')
        setOk('')
        try {
          const data = await api('/api/dsh-codegraph/default-path', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: effectivePath }),
          })
          setMcp(data.mcp || null)
          setMcpTools(data.mcpTools && typeof data.mcpTools.tools === 'number' ? data.mcpTools : null)
          setOk(t('msg.defaultSet', {
            path: data.defaultPath || effectivePath,
            session: data.persisted === false ? t('msg.sessionOnly') : '',
          }))
          await loadMcpStatus()
        } catch (err) {
          setError(err.message)
        } finally {
          setSettingDefault(false)
        }
      }

      /**
       * 切到某个项目：复用「设为默认项目」那条链路（它会持久化 defaultPath 并关掉跟随、
       * 热切换 MCP 服务器）。与点「设为默认项目」的区别只是路径来自列表而不是输入框。
       */
      const switchProject = async (target) => {
        if (!target) return
        setSettingDefault(true)
        setError('')
        setOk('')
        try {
          const data = await api('/api/dsh-codegraph/default-path', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: target }),
          })
          // 切完把输入框也同步过去，否则卡片上「正在看的路径」还是旧的那个
          setManual(true)
          setPath(target)
          setMcp(data.mcp || null)
          setMcpTools(data.mcpTools && typeof data.mcpTools.tools === 'number' ? data.mcpTools : null)
          setOk(t('msg.switched', { path: data.defaultPath || target }))
          await Promise.all([loadMcpStatus(), loadProjects()])
        } catch (err) {
          setError(err.message)
        } finally {
          setSettingDefault(false)
        }
      }

      // 提示词注入开关：写 settings 命名空间（宿主即时增删 systemPrompt section，
      // 不需要重启）；CLI 探测失败时禁用——那时候两段本来就不会注入。
      const toggleSetting = async (key, value) => {
        setError('')
        setOk('')
        try {
          await api('/api/dsh-codegraph/settings', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ [key]: value }),
          })
          await loadMcpStatus()
          // 切 MCP 模式后补挂 / 回收是**异步**的（每个会话要起 / 收一个子进程），刚切完
          // 那一次刷新很可能读到「还没有会话挂上」。只在这一支补一次延迟刷新，不轮询。
          if (key === 'mcpScope') setTimeout(() => { void loadMcpStatus() }, 3000)
          setOk({
            announceToAgent: t('msg.announceUpdated'),
            usageGuidance: t('msg.guidanceUpdated'),
            followSession: value ? t('msg.followOn') : t('msg.followOff'),
            mcpScope: value === 'per-agent'
              ? t('msg.mcpScopePerAgent')
              : t('msg.mcpScopeManaged'),
          }[key] || t('msg.settingUpdated'))
        } catch (err) {
          setError(err.message)
          await loadMcpStatus()
        }
      }

      /**
       * 重新探测 CLI。为什么必须是一个显式动作：探测结果原先是挂载时锁存的一个布尔，
       * 刷新卡片只是再读一次同一个缓存——那句「刷新本卡片重试」在服务端不可能生效。
       * 现在它真的会重跑 `<command> --version`，并把实测原因（含失败原文）取回来。
       * 忙态独立于「设为默认项目」（CG21：共用一个布尔会互相禁用）。
       */
      const reprobe = async () => {
        setReprobing(true)
        setError('')
        setOk('')
        try {
          const data = await api('/api/dsh-codegraph/reprobe', { method: 'POST' })
          await loadMcpStatus()
          setOk(data.cliAvailable === true
            ? t('msg.reprobeOk')
            : t('msg.reprobeFailed'))
        } catch (err) {
          setError(err.message)
          await loadMcpStatus()
        } finally {
          setReprobing(false)
        }
      }

      /**
       * 拉诊断包（P1-b）。为什么值得做成按钮：这个插件的故障几乎全是环境性的——
       * PATH 里没有 CLI、`~/.codegraph` 被当成项目索引、托管行 cwd 被删、一次被强杀的
       * index 留下坏锁、daemon 登记的是另一个版本。以前这些要用户从四五个地方凑原文，
       * 而排查者最需要的就是那几段原文。结果是一整段纯文本，直接复制即可。
       */
      const loadReport = async () => {
        setDiagnosing(true)
        setError('')
        setOk('')
        try {
          const data = await api('/api/dsh-codegraph/diagnose' + qs({ path: effectivePath }))
          setReport(typeof data.report === 'string' ? data.report : '')
        } catch (err) {
          setError(err.message)
        } finally {
          setDiagnosing(false)
        }
      }

      /** 复制诊断包到剪贴板：优先 Clipboard API，不可用（非安全上下文）时退回选中文本。 */
      const copyReport = async () => {
        setError('')
        try {
          const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
          if (clipboard && typeof clipboard.writeText === 'function') {
            await clipboard.writeText(report)
            setOk(t('msg.reportCopied'))
            return
          }
          throw new Error(t('error.noClipboard'))
        } catch (err) {
          // 退回「让用户自己按 Ctrl/Cmd+C」：把一个可展开的 pre 放在眼前，比一句
          // 「复制失败」有用——文本已经拿到了，差的只是一次系统级操作。
          setOk(t('msg.copyUnavailable', { error: err.message }))
        }
      }

      const mcpText = React.useMemo(() => {
        if (!mcp) return t('status.mcpUnknown')
        // 所有模式都带上宿主给的 note：未索引 / 手工行 / 联动关闭这些「没有托管」的
        // 情况必须说出来，否则「已对齐 cwd」看起来像一切正常。
        // 宿主给的 note 是**宿主侧正文**（不经 ctx.locale），原样透出。
        const note = mcp.note ? ' · ' + mcp.note : ''
        const following = defaultInfo && defaultInfo.followSession && defaultInfo.sessionPath && defaultInfo.sessionPath !== defaultInfo.defaultPath
          ? t('status.followingSession', { path: defaultInfo.sessionPath })
          : ''
        // CG12：项目被删 / uninit 后坏行会一直留在 cordis.patch.yml 里（没有 fs.watch），
        // 卡片至少要把「cwd 目录已经不在了」说出来。
        const deadCwd = mcp.cwdExists === false ? t('status.deadCwd') : ''
        // 可选片段一律走占位符：中英的语序与标点不同，拼接会把语序写死。
        const suffix = {
          disabled: mcp.disabled ? t('status.mcpDisabled') : '',
          deadCwd,
          following,
          note,
        }
        const cwd = mcp.cwd || t('status.mcpCwdUnset')
        if (mcp.mode === 'own') return t('status.mcpOwn', { cwd, ...suffix })
        if (mcp.mode === 'dsh-mcp') return t('status.mcpAligned', { cwd, ...suffix })
        if (mcp.mode === 'external') return t('status.mcpExternal')
        return t('status.mcpUntracked', { note: mcp.note || t('status.mcpUnmanaged') })
      }, [mcp, defaultInfo])

      // 托管行实际用的目录不是有效索引时必须点名：MCP 服务器以它为 cwd，未加载项目时
      // codegraph_* 工具会要求显式传 projectPath（家目录最常见——~/.codegraph 是
      // codegraph CLI 自己的安装目录，插件不认它之后这里就会报警）。
      const defaultWarning = React.useMemo(() => {
        if (!defaultInfo || defaultInfo.indexed) return ''
        const why = defaultInfo.indexState === 'not-a-project'
          ? t('status.notAProjectWhy')
          : t('status.noIndexWhy')
        const shown = defaultInfo.effectivePath || defaultInfo.defaultPath || t('status.mcpCwdUnset')
        const source = defaultInfo.followSession && defaultInfo.sessionPath === shown
          ? t('status.fromSession')
          : t('status.fromDefault')
        const fix = status && status.initialized === true && effectivePath && effectivePath !== shown
          ? t('status.fixCurrent', { path: effectivePath })
          // 注意这里谈的是**托管行用的那个目录**（shown），它未必等于下面你正在看的路径；
          // 所以只给不依赖「当前路径」的说法，别让人以为点卡片上的按钮就能修它。
          : t('status.fixOther')
        return t('status.defaultWarning', { shown, source, why, fix })
      }, [defaultInfo, status, effectivePath])

      // 修法建议按失败原因分流（CG65）：「命令不存在」才谈 PATH / 绝对路径；「超时」
      // 是机器忙——改 command 路径救不了它，指引应是等空闲重探。判定只认运行器写入
      // 报错原文的 `(timeout after …)` 字样，平台无关、不依赖 i18n。
      const cliProbeTimedOut = defaultInfo != null
        && typeof defaultInfo.cliProbeError === 'string'
        && defaultInfo.cliProbeError.includes('timeout after')
      const cliWarning = defaultInfo && defaultInfo.cliAvailable === false
        ? t('status.cliMissing', { command: defaultInfo.command || 'codegraph' })
          + (cliProbeTimedOut ? t('status.cliTimeoutHint') : t('status.cliFix') + t('status.cliNote'))
        : ''

      /** 某个页签有没有内容（决定它是否出现在页签栏里）。 */
      const hasResultTab = (key) => (key === 'search'
        ? results.length > 0
        : key === 'detail'
          ? selected !== null
          : outputs[key] !== undefined)

      /**
       * 结果区可见的页签 = **有内容的那些** + 当前活动那个。
       *
       * 为什么把 activeTab 也算进来：查询返回空结果时该页签没有内容，但用户刚点了
       * 它——这时候页签栏不能整个消失（否则「点了没反应」），要让他看到
       * 「没有匹配的符号」这种明确的空态。
       */
      const resultTabs = RESULT_TABS.filter((tab) => hasResultTab(tab.key) || tab.key === activeTab)

      /**
       * 忙碌指示器文案。`loading` 的文案由各动作经 beginBusy 给出；「重新探测」与
       * 「收集诊断包」有自己的忙态布尔（CG21：两个动作各有忙态，共用一个会把对方
       * 一起禁掉），文案在这里补上，好让标题行统一显示「在做什么」。
       */
      const busyText = loading
        ? (busy || t('msg.working'))
        : reprobing
          ? t('msg.reprobing')
          : diagnosing
            ? t('msg.collectingDiagnostics')
            : ''

      /** 探测失败的实测原文：ENOENT / 非零退出 / 超时三种情况靠它区分。 */
      const cliProbeDetail = defaultInfo && defaultInfo.cliAvailable === false && defaultInfo.cliProbeError
        ? t('status.probeReason', { error: defaultInfo.cliProbeError })
          + (defaultInfo.cliProbeAt ? t('status.probeAt', { time: new Date(defaultInfo.cliProbeAt).toLocaleTimeString() }) : '')
        : ''

      // 状态区：能识别的 status 形状就铺成网格，否则回落到原始文本（CLI 报错时 status 可能是 {raw}）
      const statusIsStructured = status !== null && typeof status === 'object' && typeof status.initialized === 'boolean'
      const statusRawText = status
        ? JSON.stringify(status, null, 2)
        : ''

      /** callers / callees / impact 取列表（形状随 CLI 版本可能稍有差异，取不到就当空）。 */
      const relItems = (value, key) => {
        const list = value && value[key]
        return Array.isArray(list) ? list : []
      }

      if (view === 'summary') {
        return t('card.summary')
      }

      // page 视图：新页面自己画标题/图标/面包屑，这里只交表单本体，不渲染卡片头。
      return jsxs(pageView ? 'div' : 'li', {
        className: pageView ? 'cg_pageHost' : (open ? 'cg_pluginCard cg_pluginCardOpen' : 'cg_pluginCard'),
        children: [
          pageView ? null : jsxs('button', {
            type: 'button',
            className: 'cg_cardHeader',
            'aria-expanded': open,
            onClick: () => setOpen((current) => !current),
            children: [
              jsxs('span', {
                className: 'cg_cardHeadText',
                children: [
                  jsx('span', { className: 'cg_cardName', children: 'Codegraph' }),
                  jsx('span', { className: 'cg_cardDescription', children: t('card.desc') }),
                ],
              }),
              jsx('span', { className: 'dshkit_badge', children: 'Kit' }),
              jsx('svg', {
                width: '14',
                height: '14',
                viewBox: '0 0 14 14',
                fill: 'none',
                xmlns: 'http://www.w3.org/2000/svg',
                className: 'cg_chevron',
                children: jsx('path', { d: CHEVRON_PATH, fill: 'currentColor' }),
              }),
            ],
          }),
          (pageView || open) ? jsx('div', {
            className: 'cg_cardBody',
            children: jsxs('div', {
              className: 'cg_panel',
              children: [
                // 面板标题行：标题 + 忙碌指示器（+ 取消）。这是**全局**指示器。
                //
                // 分工（两级反馈都要有）：
                //   - **按钮自己**（busyOr）负责「点哪看得见哪」——卡片很长，滚到下半部分
                //     时标题行已移出视野，那时点「搜索 / 探索」只有按钮上的反馈看得见；
                //   - **这里**负责「滚到顶时一眼看到在忙什么」，以及承载「取消」。
                //
                // 这里也替代了原先正文中间那句**居中大块**的「加载中…」（padding:24px 12px）：
                // 它既不说在加载什么、又把下面整组控件上下推（布局跳动，用户截图实证）。
                jsxs('div', {
                  className: 'cg_panelHeader',
                  children: [
                    jsx('span', { className: 'cg_panelTitle', children: t('panel.title') }),
                    busyText !== ''
                      ? jsxs('span', {
                        className: 'cg_busy',
                        // 屏幕阅读器：进度文案变化时播报（视觉上转圈，非视觉上靠这句）
                        'aria-live': 'polite',
                        children: [
                          jsx('span', { className: 'cg_spinner' }),
                          jsx('span', { children: busyText }),
                          // 「取消」紧挨着它要停的那件事。原先它在危险行里，与进度提示
                          // 之间隔着用量统计——真要取消时找不到。
                          cancelable && loading
                            ? jsx('button', {
                              type: 'button',
                              className: 'cg_btnGhost',
                              title: t('panel.cancelTitle'),
                              onClick: cancelRun,
                              children: t('btn.cancel'),
                            })
                            : null,
                        ],
                      })
                      : null,
                  ],
                }),
                // 新宿主上，索引维护与符号查询两组已经搬到「项目汇总」页。这条说明放在
                // **最上面**：找 Sync / 搜索的人第一眼就该知道它们去哪了，而不是滚到
                // 底部发现按钮没了。
                summaryLive ? summaryMovedRow() : null,
                // ── 目标项目 ──「在看哪个目录 / 设默认 / 托管行状态 / 见过哪些项目」
                // 收进同一组。此前路径输入框在面板第二行、「设为默认项目」孤悬在查询
                // 参数之后（截图实证：按钮和它作用的路径隔了两屏），托管行文案又挂在
                // 按钮后面——三件事散在三处，现在自上而下是一条「我在看哪个项目」的动线。
                group(t('panel.groupTarget'), [
                  jsxs('div', {
                    className: 'cg_row',
                    children: [
                      jsx('input', {
                        className: 'cg_input',
                        placeholder: t('placeholder.projectPath'),
                        value: path,
                        onChange: (event) => {
                          const value = event.target.value
                          setManual(value !== '')
                          setPath(value)
                        },
                      }),
                      jsx('button', {
                        type: 'button',
                        className: 'cg_btnGhost',
                        disabled: settingDefault || loading || !effectivePath,
                        title: t('panel.setDefaultTitle'),
                        onClick: setDefaultProject,
                        children: settingDefault ? t('msg.switching') : t('btn.setDefault'),
                      }),
                    ],
                  }),
                  jsx('span', { className: 'cg_mcpMeta', children: mcpText }),
                  // T6：托管行「看起来在」而工具是 0 个时，必须由状态行自己说清原因与
                  // 下一步（CG69 现场：`- insert: []` 的快照如实报 mode=none，卡片却像
                  // 「已托管」）。reason / nextStep 都是宿主侧正文，原样透出（同 mcp.note）。
                  mcpTools && mcpTools.tools === 0
                    ? jsx('p', {
                      className: 'cg_warn',
                      children: mcpTools.reason + (mcpTools.nextStep ? ' · ' + mcpTools.nextStep : ''),
                    })
                    : null,
                  // P2 项目列表：一台 MCP 服务器同一时刻只挂一个项目，所以「换项目」是
                  // 高频动作；以前只能手敲绝对路径。只列「用户真在这里工作过」的目录
                  // （活跃会话 / 跟随上报 / 查过状态），不做全盘扫描。
                  // 未索引的也列出来并标灰——用户会想知道「这个项目还没索引」，但它不能
                  // 作为切换目标（切换要求有效索引），所以按钮禁用而不是隐藏。
                  projects.length > 0
                    ? jsxs('div', {
                      className: 'cg_projects',
                      children: [
                        jsx('span', { className: 'cg_projectsLabel', children: t('panel.seenProjects') }),
                        ...projects.map((item) => jsx('button', {
                          type: 'button',
                          key: 'cg-project-' + item.path,
                          className: 'cg_projectBtn',
                          disabled: settingDefault || !item.indexed || item.path === effectivePath,
                          title: item.indexed
                            ? t('status.projectSeen', { path: item.path, ago: seenAgoText(item.seenAgoMs, t), via: item.via })
                            : t('status.projectNotIndexed', { path: item.path, via: item.via }),
                          onClick: () => switchProject(item.path),
                          children: shortPath(item.path) + (item.indexed ? '' : t('badge.notIndexed')),
                        })),
                      ],
                    })
                    : null,
                ]),
                // ── 索引状态（UX 重构：状态先于操作）── 原先这组在面板最底部：打开卡片要
                // 先越过两行输入框和 9 个按钮才知道「这个目录索引健不健康」。卡片回答的
                // 第一个问题应该是「现在状态如何」，所以它紧跟目标项目；紧接着的索引维护
                // 组就是「看到问题 → 修复它」的那一排按钮（过期警告与「重建索引」上下相邻）。
                // ── 问题（UX：只放**会让下面全部失效**的警告，且必须在最前面）──
                //
                // 这两条原先在「Agent 集成」里——那是卡片的**最后一个分区**，要滚到底才看得见。
                // 但它们的严重性是「什么都干不了」：
                //   - CLI 探测不到 → systemPrompt 不注入，状态 / 搜索 / sync / 重建索引**全部报错**；
                //   - 托管行指向的目录不是有效索引 → MCP 工具拿到的是错的/没有的项目上下文。
                // 有问题的东西必须排在数据与操作之前，否则用户会先看到一张「看着正常」的卡片，
                // 点下去才发现全失败。健康时这一块**完全不渲染**，不占位。
                (cliWarning || defaultWarning)
                  ? jsxs('div', {
                    className: 'cg_alerts',
                    children: [
                      cliWarning ? jsx('p', { className: 'cg_warn', children: cliWarning }) : null,
                      cliProbeDetail ? jsx('p', { className: 'cg_probeDetail', children: cliProbeDetail }) : null,
                      defaultWarning ? jsx('p', { className: 'cg_warn', children: defaultWarning }) : null,
                    ],
                  })
                  : null,
                // 本组**无条件渲染**（即使还没拿到数据）：「刷新」按钮挂在这个组的组头，
                // 若整组随 status 一起消失，读取失败时用户就没有就地重试的入口了。
                group(t('panel.groupStatus'), status === null
                  ? [jsx('p', { className: 'cg_mcpMeta', children: t('list.statusEmpty') })]
                  : statusIsStructured
                    ? [
                        jsx('div', { className: 'cg_grid', children: statusCells(status) }),
                        // CG11：CLI 明说「建议重建」时不能只报「● 已索引」——MCP 这时给的是旧图。
                        // 实测补一句「Sync 修不了它」：codegraph 1.6.0 的 `sync` 对「提取器版本
                        // 落后」这类过期返回 Already up to date 且不清除信号，只有「重建索引」能修。
                        // 以前文案只说「点重建索引可修复」，用户很可能先点 Sync 然后发现没用。
                        staleReasons(status, t).length > 0
                          ? jsx('p', {
                            className: 'cg_warn',
                            children: t('status.staleWarning', { reasons: staleReasons(status, t).join(t('list.separator')) }),
                          })
                          : null,
                        status.initialized === false
                          ? jsx('p', { className: 'cg_mcpMeta', children: t('list.noIndexHint') })
                          : null,
                        statusRawText !== ''
                          ? jsxs('details', {
                            className: 'cg_details',
                            children: [
                              jsx('summary', { children: t('panel.rawStatusJson') }),
                              jsx('pre', { className: 'cg_pre', children: statusRawText }),
                            ],
                          })
                          : null,
                      ]
                    : [jsx('pre', { className: 'cg_pre', children: statusRawText })], jsx('button', {
                  type: 'button',
                  className: 'cg_iconBtn',
                  disabled: loading,
                  // 只有**本动作**在跑时才转（busyAction），不是任何动作都转
                  'data-busy': busyAction === 'status' ? '1' : undefined,
                  'aria-label': busyAction === 'status' ? t('panel.refreshingAria') : t('panel.refreshAria'),
                  title: busyAction === 'status'
                    ? t('panel.refreshingTitle')
                    : t('panel.refreshTitle'),
                  onClick: loadStatus,
                  children: jsx('svg', {
                    width: '14',
                    height: '14',
                    viewBox: '0 0 24 24',
                    fill: 'none',
                    xmlns: 'http://www.w3.org/2000/svg',
                    'aria-hidden': 'true',
                    children: jsx('path', { d: REFRESH_PATH, fill: 'currentColor' }),
                  }),
                })),
                // ── 索引维护（UX 重构：贴着索引状态，按钮分三层）──
                // 原先把 9 个按钮无层级地铺在一行里：每天点的 Sync、排障用的诊断包、罕见的
                // 解锁、破坏性的撤销索引完全同样式混排（用户看到的「乱」主要在这里）。
                // 现在按「动作性质」分三行并给 Sync 主按钮样式：
                //   生命周期（会写索引）→ 查看与诊断（只读）→ 危险（删数据，视觉隔开）。
                // 新宿主上「索引维护」只剩诊断类动作，组名跟着改（否则一个标题下只剩
                // 「查看与诊断」一行，读起来像组没加载完）。
                group(summaryLive ? t('panel.groupDiagnostics') : t('panel.groupMaintenance'), [
                  // 生命周期：改索引的动作。Sync 是这张卡片最高频的安全操作，给主按钮样式
                  // 做视觉锚点；「初始化索引」在未索引时是唯一主操作，排在最前（判定见下）。
                  !summaryLive && jsx('div', { className: 'cg_rowLabel', children: t('panel.rowLifecycle') }),
                  // 按钮要包一层 .cg_toolbarBtns 行容器：group 本体是纵向 flex（分组头 +
                  // 内容自上而下），按钮直接塞进去会被拉成一条条通栏；包一行容器才能
                  // 左对齐横向排布、放不下再折行。
                  !summaryLive && jsxs('div', {
                    className: 'cg_toolbarBtns',
                    children: [
                      // 只有「用户正看着的这个目录还不是有效索引」时才出现。放在最前面：
                      // 那种情况下它就是这张卡片的主操作。
                      //
                      // 判定必须用 `status.initialized === false`（= /status?path=<本卡片路径>），
                      // **不能**用 `defaultInfo.indexed`：那个来自 /default-path，走的是后端的
                      // effectiveProjectPath——「跟随当前项目」开着、而会话目录未索引时，它会回落到
                      // **默认项目**，于是回一个 `indexed: true`（默认项目往往正是某个已索引的仓库），
                      // 按钮就永远不出现。两个口径在这个场景下必然分叉，这里跟底部那句文案
                      // （同一个条件）保持一致。
                      status && status.initialized === false
                        ? jsx('button', {
                          type: 'button',
                          className: confirmInit ? 'cg_btnDanger' : 'cg_btnGhost',
                          disabled: loading,
                          title: confirmInit
                            ? t('panel.confirmInitTitle', { path: effectivePath || t('panel.defaultProject') })
                            : t('panel.initTitle'),
                          onClick: runInit,
                          children: busyOr('init', confirmInit ? t('btn.confirmInit') : t('btn.initIndex'), t('msg.initializing')),
                        })
                        : null,
                      jsx('button', {
                        type: 'button',
                        className: 'cg_btn',
                        disabled: loading,
                        title: t('panel.syncTitle'),
                        onClick: () => runAction('sync'),
                        children: busyOr('sync', 'Sync', t('msg.syncing')),
                      }),
                      jsx('button', {
                        type: 'button',
                        className: 'cg_btnGhost',
                        disabled: loading,
                        onClick: () => runAction('index'),
                        children: busyOr('index', t('btn.reindex'), t('msg.rebuilding')),
                      }),
                      // 清陈旧锁：一次被强杀的 index 留下的 codegraph.lock 会挡住后续
                      // **所有**索引操作，而在此之前卡片没有任何入口（只能去终端）。
                      // CLI 侧幂等（没锁时 exit 0），所以不需要二次确认。
                      jsx('button', {
                        type: 'button',
                        className: 'cg_btnGhost',
                        disabled: loading,
                        title: t('panel.unlockTitle'),
                        onClick: () => runAction('unlock'),
                        children: busyOr('unlock', t('btn.unlock'), t('msg.unlocking')),
                      }),
                      // 撤销索引（唯一的删除类动作）接在生命周期行尾，用**竖向虚线**与
                      // 常规按钮隔开。
                      //
                      // 为什么不再单独占一行：上一版把它放进独立的 .cg_dangerRow，结果是
                      // 「一个按钮 + 上方虚线 + 右侧大片空白」——用户直接问「为什么单独换行」，
                      // 看起来像换行 bug 而不是有意的安全标记。而它**本来就是生命周期动作**
                      // （写索引，与 Sync/重建/解锁同一档），不该另起一档。
                      //
                      // 安全上真正的防线是**两步确认**（第一次点击只进入红色确认态，
                      // 单次误点删不掉任何东西）；视觉分隔只提供边际收益，不值得一整行。
                      status && status.initialized === true
                        ? jsx('span', {
                          className: 'cg_dangerSlot',
                          children: jsx('button', {
                            type: 'button',
                            className: confirmUninit ? 'cg_btnDanger' : 'cg_btnGhost',
                            disabled: loading,
                            title: confirmUninit
                              ? t('panel.confirmUninitTitle', { path: effectivePath || t('panel.defaultProject') })
                              : t('panel.uninitTitle'),
                            onClick: runUninit,
                            children: busyOr('uninit', confirmUninit ? t('btn.confirmUninit') : t('btn.uninit'), t('msg.removingIndex')),
                          }),
                        })
                        : null,
                    ],
                  }),
                  // 查看与诊断：只读动作（刷新卡片数据 / 重新探测 CLI / 看文件结构 / 收诊断包）。
                  // 与「会写索引」的按钮分开，扫一眼就知道这排不会改任何东西。
                  jsx('div', { className: 'cg_rowLabel', children: t('panel.rowDiagnostics') }),
                  jsxs('div', {
                    className: 'cg_toolbarBtns',
                    children: [
                      jsx('button', {
                        type: 'button',
                        className: 'cg_btnGhost',
                        disabled: reprobing,
                        title: t('panel.reprobeTitle'),
                        onClick: reprobe,
                        children: reprobing ? t('msg.probing') : t('btn.reprobe'),
                      }),
                      // 一键诊断包（P1-b）：把 PATH / 托管行 / 索引 / daemon / 最近失败
                      // 的原文一次收齐，供排障与贴 issue。它是**只读**动作，排在危险动作之前；
                      // 此前排在「撤销索引」之后、紧邻「取消」，语义上是错位的。
                      jsx('button', {
                        type: 'button',
                        className: 'cg_btnGhost',
                        disabled: diagnosing,
                        title: t('panel.diagnoseTitle'),
                        onClick: loadReport,
                        children: diagnosing ? t('msg.collecting') : t('btn.diagnose'),
                      }),
                    ],
                  }),
                ]),
                // 动作反馈（出错 / 成功 / 诊断包）：紧跟索引维护组——大部分按钮在这里，
                // 反馈落在按键下方最近的位置；来自搜索的报错也汇到同一条反馈区。
                //
                // 包一层 .cg_feedback 是为了**收紧内部间距**（面板统一 12px，这几条之间用
                // 6px）：它们读起来才是一个整体（「刚才那次操作的结果」），而不是几条互不
                // 相干的段落。
                error || ok || report !== ''
                  ? jsxs('div', {
                    className: 'cg_feedback',
                    children: [
                      error ? jsx('p', { className: 'cg_error', children: error }) : null,
                      ok ? jsx('p', { className: 'cg_ok', children: ok }) : null,
                      // 诊断包（P1-b）：**默认折叠** + 复制按钮。它很长（补丁区块 + daemon
                      // 日志尾，上限 260px），自动展开会把下方的「搜索与查询 / 结果区」整块
                      // 推远——用户反馈的「文件与结果太割裂」里，这一块正是中间那道墙。
                      // 摘要行本身（含「复制」）出现就是「已生成」的反馈，要看内容点一下即可。
                      report !== ''
                        ? jsxs('details', {
                          className: 'cg_details',
                          children: [
                            jsxs('summary', {
                              children: [
                                t('panel.reportSummary'),
                                jsx('button', {
                                  type: 'button',
                                  className: 'cg_btnGhost',
                                  style: { marginLeft: '8px' },
                                  onClick: (event) => {
                                    // details 的 summary 上放按钮：不拦住冒泡的话点「复制」
                                    // 会顺带把这块折叠起来
                                    event.preventDefault()
                                    event.stopPropagation()
                                    copyReport()
                                  },
                                  children: t('btn.copy'),
                                }),
                              ],
                            }),
                            jsx('pre', { className: 'cg_pre', children: report }),
                          ],
                        })
                        : null,
                    ],
                  })
                  : null,
                // 遥测脚注：放在**反馈之后**。它原先在「索引维护」组的末尾，于是正好插在
                // 「重新探测 / 诊断包」两个按钮与它们自己的结果之间——读起来是
                // 「按钮 → 一段无关的说明 → 按钮的结果」（用户截图里的乱）。脚注属于
                // 「背景说明」，就该排在结果之后。
                //
                // P2 遥测提示：`init` / `index` 会触发上游的匿名用量统计。只如实转达 CLI 的
                // 状态并指出关闭方式，**不给开关**——那是用户的全局偏好，存在
                // ~/.codegraph/telemetry.json，插件替他翻等于越权改别人的全局设置。
                telemetry !== null
                  ? jsx('p', {
                    className: 'cg_mcpMeta',
                    children: telemetry.enabled === true
                      ? t('panel.telemetryOn')
                      : telemetry.enabled === false
                        ? t('panel.telemetryOff')
                        : t('panel.telemetryUnknown'),
                  })
                  : null,
                // ── 搜索与查询（UX 重构：拆两个工作流）──
                // ── 搜索与查询 ──
                // 「搜索 / 探索 / 上下文」是符号查询（吃同一个关键词），「文件」是单独一个
                // 工作流（看索引里的文件结构），所以在下面单列一行小标题。原「改动文件 + 影响面」
                // 那块已整块下架（口径错配，见 ROADMAP）。
                // 老宿主没有汇总页，这里必须保持原样，否则符号查询彻底没入口。
                !summaryLive && group(t('panel.groupSearch'), [
                  jsx('div', {
                    className: 'cg_row',
                    children: [
                      jsx('input', {
                        className: 'cg_input',
                        placeholder: t('placeholder.searchSymbol'),
                        value: query,
                        onChange: (event) => setQuery(event.target.value),
                        onKeyDown: (event) => { if (event.key === 'Enter') search() },
                      }),
                      jsx('button', {
                        type: 'button',
                        className: 'cg_btn',
                        disabled: loading || !query.trim(),
                        onClick: search,
                        children: busyOr('search', t('btn.search'), t('msg.searching')),
                      }),
                      // explore / context 与「搜索」共用 query，语义上是一组（见上）。
                      jsx('button', {
                        type: 'button',
                        className: 'cg_btnGhost',
                        disabled: loading || !query.trim(),
                        title: t('panel.exploreTitle'),
                        onClick: () => runQuery('explore', { q: query.trim() }),
                        children: busyOr('explore', t('btn.explore'), t('msg.exploring')),
                      }),
                      jsx('button', {
                        type: 'button',
                        className: 'cg_btnGhost',
                        disabled: loading || !query.trim(),
                        title: t('panel.contextTitle'),
                        onClick: () => runQuery('context', { q: query.trim() }),
                        children: busyOr('context', t('btn.context'), t('msg.assembling')),
                      }),
                      // kind / limit 是 query 的 -k/-l：贴着它们作用的搜索，不另起一行。
                      jsx('label', {
                        className: 'cg_opt',
                        title: t('panel.kindTitle'),
                        children: [
                          t('field.kind'),
                          jsx('input', {
                            className: 'cg_input cg_inputSm',
                            placeholder: t('placeholder.kindAny'),
                            value: queryKind,
                            onChange: (event) => setQueryKind(event.target.value),
                            onKeyDown: (event) => { if (event.key === 'Enter') search() },
                          }),
                        ],
                      }),
                      jsx('label', {
                        className: 'cg_opt',
                        title: t('panel.limitTitle'),
                        children: [
                          t('field.limit'),
                          jsx('input', {
                            className: 'cg_input cg_inputXs',
                            value: queryLimit,
                            onChange: (event) => setQueryLimit(event.target.value),
                            onKeyDown: (event) => { if (event.key === 'Enter') search() },
                          }),
                        ],
                      }),
                      // explore / context 的上限（--max-files / --max-nodes）：宿主早就收，
                      // 卡片此前从不传。空 = 不传（CLI 默认），与上面 kind / limit 同一栏。
                      jsx('label', {
                        className: 'cg_opt',
                        title: t('summary.query.maxFilesTitle'),
                        children: [
                          t('summary.query.maxFiles'),
                          jsx('input', {
                            className: 'cg_input cg_inputXs',
                            type: 'number',
                            min: 1,
                            value: queryMaxFiles,
                            onChange: (event) => setQueryMaxFiles(event.target.value),
                            onKeyDown: (event) => { if (event.key === 'Enter') runQuery('explore', { q: query.trim() }) },
                          }),
                        ],
                      }),
                      jsx('label', {
                        className: 'cg_opt',
                        title: t('summary.query.maxNodesTitle'),
                        children: [
                          t('summary.query.maxNodes'),
                          jsx('input', {
                            className: 'cg_input cg_inputXs',
                            type: 'number',
                            min: 1,
                            value: queryMaxNodes,
                            onChange: (event) => setQueryMaxNodes(event.target.value),
                            onKeyDown: (event) => { if (event.key === 'Enter') runQuery('context', { q: query.trim() }) },
                          }),
                        ],
                      }),
                    ],
                  }),
                  // 三个查询按钮的说明行。
                  //
                  // 为什么需要：它们的信息原先只在 `title` 悬停提示里——用户直接问
                  // 「这两个按钮做啥的」。搜索/探索/上下文都是「拿同一个关键词查」，但**产物
                  // 不同**，光看标签分不出来（标签保持 CLI 子命令的对应关系，所以不改名）。
                  jsx('p', {
                    className: 'cg_mcpMeta',
                    children: t('hint.queryButtons'),
                  }),
                  // 其他查询：**不用搜索框关键词**的几种查询。与上面那行分开是因为它们的
                  // 心智不同（上面是「拿关键词查符号」），混在一起会让人以为「文件」也吃关键词。
                  //
                  // 「文件」原先在「查看与诊断」里，与它的结果分居两处——用户直接问
                  // 「上面的文件和下面的搜索是一个东西吗，现在太割裂了」。按钮和它产生的
                  // 结果必须挨着：结果区（页签）就在本组下方，所以它属于这一组。
                  //
                  // 这一行现在只剩「文件」：原「改动文件 + 影响面」已整块下架
                  // （它的口径是「受影响的测试」，与卡片用途不匹配，见 ROADMAP）。

                  jsx('div', { className: 'cg_rowLabel', children: t('panel.rowOtherQueries') }),
                  jsxs('div', {
                    className: 'cg_queryOpts',
                    children: [
                      jsx('button', {
                        type: 'button',
                        className: 'cg_btnGhost',
                        disabled: loading,
                        title: t('panel.filesTitle'),
                        onClick: () => runQuery('files'),
                        children: busyOr('files', t('btn.files'), t('msg.reading')),
                      }),
                    ],
                  }),
                ]),
                // ── 结果（UX 重构：页签 + 上移）──
                // 用户反馈：「点击文件看不到对应的列表」。根因是结果区原先在面板**最底部**
                // （Agent 集成之后），而触发它的按钮在「索引维护 / 搜索与查询」——点完要往下
                // 翻两屏，中间还可能横着一个展开的诊断包。
                //
                // 三处改动一起解决「看不到」：
                //   ① 结果区上移到「搜索与查询」正下方（离触发按钮最近的位置）；
                //   ② 各类结果做成**页签**，点哪个按钮就切到哪一页——位置固定，不用找；
                //   ③ outputs 按路由分槽，切页签不会丢上一次的结果。
                // 另有 useEffect 在结果出来且不在视野时滚过去（block:'nearest'，已在视野就不动）。
                !summaryLive && resultTabs.length > 0
                  ? group(t('panel.groupResults'), [
                      jsxs('div', {
                        className: 'cg_tabs',
                        children: resultTabs.map((tab) => jsx('button', {
                          type: 'button',
                          key: 'cg-tab-' + tab.key,
                          className: tab.key === activeTab ? 'cg_tab cg_tabOn' : 'cg_tab',
                          'aria-selected': tab.key === activeTab,
                          onClick: () => setActiveTab(tab.key),
                          children: tab.label,
                        })),
                      }),
                      jsx('div', {
                        className: 'cg_tabPanel',
                        ref: resultRef,
                        children: activeTab === 'search'
                          // 搜索结果：点一行下钻到符号详情（同时切到「符号详情」页签）
                          ? (results.length > 0
                            ? jsx('div', {
                              className: 'cg_list',
                              children: results.map((item, index) => {
                                const node = item && item.node ? item.node : item
                                return jsxs('div', {
                                  className: 'cg_item',
                                  key: 'cg-result-' + index,
                                  onClick: () => loadSymbol(node.qualifiedName || node.name),
                                  children: [
                                    jsx('div', { className: 'cg_itemName', children: node.qualifiedName || node.name || '(unnamed)' }),
                                    jsx('div', { className: 'cg_itemMeta', children: (node.kind || '') + ' · ' + (node.filePath || '') + ':' + (node.startLine || '') }),
                                  ],
                                })
                              }),
                            })
                            : jsx('p', { className: 'cg_mcpMeta', children: t('list.noSymbols') }))
                          : activeTab === 'detail'
                            ? (detail
                              ? jsxs('div', {
                                children: [
                                  jsx('p', { className: 'cg_sectionTitle', children: t('panel.symbolDetail', { name: selected }) }),
                                  // node 侧返回的是带行号的 markdown 源码/调用轨迹（不是 JSON），直接按文本显示
                                  typeof detail.node?.node === 'string' && detail.node.node.trim() !== ''
                                    ? jsx('pre', { className: 'cg_pre', children: detail.node.node })
                                    : null,
                                  relList(t('panel.callers'), relItems(detail.callers?.callers, 'callers'), t('list.noCallers')),
                                  relList(t('panel.callees'), relItems(detail.callees?.callees, 'callees'), t('list.noCallees')),
                                  jsxs('div', {
                                    children: [
                                      jsx('p', {
                                        className: 'cg_sectionTitle',
                                        children: t('panel.impactTitle', { nodes: fmtNum(detail.impact?.impact?.nodeCount), edges: fmtNum(detail.impact?.impact?.edgeCount) }),
                                      }),
                                      relList(t('panel.affectedSymbols'), relItems(detail.impact?.impact?.affected, 'affected'), t('list.noAffected')),
                                    ],
                                  }),
                                  jsxs('details', {
                                    className: 'cg_details',
                                    children: [
                                      jsx('summary', { children: t('panel.rawDetailJson') }),
                                      jsx('pre', { className: 'cg_pre', children: JSON.stringify(detail, null, 2) }),
                                    ],
                                  }),
                                ],
                              })
                              : jsx('p', { className: 'cg_mcpMeta', children: t('list.loadingSymbol') }))
                            : (outputs[activeTab] !== undefined
                              ? renderOutputBody(outputs[activeTab])
                              : jsx('p', { className: 'cg_mcpMeta', children: t('list.noResult') })),
                      }),
                    ])
                  : null,
                // ── Agent 集成 ── 提示词注入与 MCP 挂载的开关、相关警告收进一组。
                // UX 重构：四个开关拆两行——「跟随与提示词」是轻量行为开关，
                // 「per-agent MCP 隔离」是改 MCP 拓扑、有内存代价的决策，视觉同权正是
                // 「乱」的来源之一。各自一行小标题，代价与后果各归各位。
                group(t('panel.groupAgent'), [
                  // UX 重构：四个开关拆两行——「跟随与提示词」是轻量行为开关，
                  // 「per-agent MCP 隔离」是改 MCP 拓扑、有内存代价的决策，两者视觉同权
                  // 正是「乱」的来源之一。各自一行小标题，代价与后果各归各位。
                  jsx('div', { className: 'cg_rowLabel', children: t('panel.rowFollow') }),
                  jsxs('div', {
                    className: 'cg_checks',
                    children: [
                      jsx('label', {
                        className: 'cg_check',
                        title: t('panel.followTitle'),
                        children: [
                          jsx('input', {
                            type: 'checkbox',
                            checked: defaultInfo ? defaultInfo.followSession === true : false,
                            disabled: !defaultInfo,
                            onChange: (event) => toggleSetting('followSession', event.target.checked),
                          }),
                          t('check.followSession'),
                        ],
                      }),
                      jsx('label', {
                        className: 'cg_check',
                        'data-off': !defaultInfo || defaultInfo.cliAvailable !== true ? '1' : undefined,
                        title: defaultInfo && defaultInfo.cliAvailable === true
                          ? t('panel.announceTitle')
                          : t('panel.announceDisabled'),
                        children: [
                          jsx('input', {
                            type: 'checkbox',
                            checked: defaultInfo ? defaultInfo.announceToAgent === true : false,
                            disabled: !defaultInfo || defaultInfo.cliAvailable !== true,
                            onChange: (event) => toggleSetting('announceToAgent', event.target.checked),
                          }),
                          t('check.announce'),
                        ],
                      }),
                      jsx('label', {
                        className: 'cg_check',
                        'data-off': !defaultInfo || defaultInfo.cliAvailable !== true ? '1' : undefined,
                        title: defaultInfo && defaultInfo.cliAvailable === true
                          ? t('panel.guidanceTitle')
                          : t('panel.guidanceDisabled'),
                        children: [
                          jsx('input', {
                            type: 'checkbox',
                            checked: defaultInfo ? defaultInfo.usageGuidance === true : false,
                            disabled: !defaultInfo || defaultInfo.cliAvailable !== true,
                            onChange: (event) => toggleSetting('usageGuidance', event.target.checked),
                          }),
                          t('check.guidance'),
                        ],
                      }),
                      jsx('label', {
                        className: 'cg_check',
                        title: t('panel.onlyWhenIndexedTitle'),
                        children: [
                          jsx('input', {
                            type: 'checkbox',
                            checked: defaultInfo ? defaultInfo.onlyWhenIndexed === true : false,
                            disabled: !defaultInfo,
                            onChange: (event) => toggleSetting('onlyWhenIndexed', event.target.checked),
                          }),
                          t('check.onlyWhenIndexed'),
                        ],
                      }),
                    ],
                  }),
                  jsx('div', { className: 'cg_rowLabel', children: t('panel.rowMcp') }),
                  jsx('div', {
                    className: 'cg_checks',
                    children:
                      // P0：MCP 挂载模式。默认 managed（保持原行为），per-agent 是显式选择。
                      // 用户选了 per-agent 但前提不成立时，宿主会退回 managed 并给出原因——
                      // 卡片必须显示「已退回」，否则用户以为开了、实际没开。
                      // 与旧版一致，整个 label 仍以 defaultInfo 为前提（它直接读
                      // defaultInfo.mcpScope；探测结果没回来时无从渲染，preview-card 的
                      // null 探测用例盯的就是这条）。
                      defaultInfo
                        ? jsx('label', {
                          className: 'cg_check',
                          // 不给「未开启」挂 data-off 灰显：勾选框本身已经表达了
                          // 「没勾 = 关」，再叠 55% 透明度会被读成**禁用**（用户实测
                          // 截图：看起来点不了，实际能点）。它只在状态未加载时禁用
                          // （下面的 disabled）。data-off 语义保留给真正不可用的开关
                          // ——CLI 探测失败的那两个（灰 = 确实注不了入）。
                          title: t('panel.perAgentTitle'),
                          children: [
                            jsx('input', {
                              type: 'checkbox',
                              checked: defaultInfo.mcpScope === 'per-agent',
                              disabled: !defaultInfo,
                              onChange: (event) => toggleSetting('mcpScope', event.target.checked ? 'per-agent' : 'managed'),
                            }),
                            t('check.perAgent'),
                          ],
                        })
                        : null,
                  }),
                  // 退回提示：只在「用户要 per-agent、实际不是」时出现。
                  defaultInfo && defaultInfo.mcpScope === 'per-agent' && defaultInfo.effectiveMcpScope !== 'per-agent'
                    ? jsx('p', {
                      className: 'cg_warn',
                      children: t('panel.perAgentFallback', {
                        reason: defaultInfo.mcpScopeReason || t('panel.perAgentReason'),
                        tail: t('panel.perAgentTail'),
                      }),
                    })
                    : null,
                  defaultInfo && defaultInfo.effectiveMcpScope === 'per-agent'
                    ? jsx('p', {
                      className: 'cg_mcpMeta',
                      title: t('panel.perAgentActiveTitle'),
                      children: t('panel.perAgentActive', { count: String(defaultInfo.agentMounts) }),
                    })
                    : null,
                  // P1 采纳率：模型到底用不用 codegraph。放在开关下面——它是「配置对不对」
                  // 之后的第二个问题（「配好了，模型买账吗」）。
                  adoptionText(adoption, t) !== ''
                    ? jsx('p', {
                      className: 'cg_subtitle',
                      title: t('panel.adoptionTitle'),
                      children: adoptionText(adoption, t),
                    })
                    : null,
                ]),
              ],
            }),
          }) : null,
        ],
      })
    }

    /* ============================ 活动会话上报 ============================ */

    /**
     * 把当前活动会话的工作目录报给宿主，让宿主把 MCP 托管行的 cwd 对齐过去。
     *
     * 为什么放在 apply 而不是卡片里：卡片只在设置面板展开时挂载，而「跟着当前项目走」
     * 必须在这之前就成立。客户端半体在页面加载时就跑 apply，所以订阅会话列表放在这里。
     * 连续切换（打开会话 → 切项目）用 400ms 合并，只在取值变化时发一次请求。
     *
     * CG15：失败要能重试。旧实现把 lastSent 写在 fetch 之前、失败只 console.warn——
     * 一次网络抖动 / 宿主重启就把「跟随当前项目」永久关死，直到用户切换会话。现在
     * lastSent 只在成功（或服务端明确拒绝的 4xx）后落位；网络错误 / 5xx 走指数退避
     * 重试（1s 起、封顶 30s）；404（宿主启动期路由未挂上）与 5xx 同为瞬态，一并重试。
     */
    function installSessionReporter(ctx) {
      let lastSent = null
      let timer = null
      let retryTimer = null
      let retryDelayMs = 0
      let disposed = false

      const readCwd = () => activeSessionCwd()

      const report = async () => {
        const cwd = readCwd()
        if (disposed || cwd === lastSent) return
        try {
          const response = await fetch('/api/dsh-codegraph/follow', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: cwd }),
          })
          // 404 也要重试（评审追记）：宿主启动期路由还没挂上时 /follow 会 404，那是
          // 瞬态而不是拒绝；5xx 是服务端抖动。其余 4xx（400 目录不存在、403 越权）
          // 才是明确拒绝——记下这个值等下一次会话变化，不重试轰炸。
          if (!response.ok && (response.status === 404 || response.status >= 500)) {
            throw new Error('HTTP ' + response.status)
          }
          lastSent = cwd
          retryDelayMs = 0
        } catch (error) {
          console.warn('[dsh-codegraph] failed to report the active session directory; will retry: ' + (error instanceof Error ? error.message : String(error)))
          if (disposed) return
          retryDelayMs = nextRetryDelayMs(retryDelayMs)
          if (retryTimer !== null) clearTimeout(retryTimer)
          retryTimer = setTimeout(() => {
            retryTimer = null
            void report()
          }, retryDelayMs)
        }
      }

      const schedule = () => {
        if (disposed) return
        if (timer !== null) clearTimeout(timer)
        timer = setTimeout(() => {
          timer = null
          void report()
        }, 400)
      }

      ctx.effect(() => {
        const subscribe = sessionsService?.list?.subscribe
        // 首次进入先报一次：宿主重启后也能立刻对齐，不用等用户切会话
        schedule()
        const off = typeof subscribe === 'function' ? subscribe(schedule) : undefined
        return () => {
          disposed = true
          if (timer !== null) clearTimeout(timer)
          if (retryTimer !== null) clearTimeout(retryTimer)
          if (typeof off === 'function') off()
        }
      })
    }

    /* ================================ 插件入口 ================================ */

    exports.inject = ['slots', 'sessions']

    /**
     * DSH ≥0.1.6-alpha.2 的行配置 key：`<bundle 包名>#<行 id>`，行 id 取自 bundle 的
     * cordis.patch.yml。独立安装时 bundle 是本包，装全家桶时是 @hyzyn/dsh-all —— 两个都注册，
     * 未命中的那个只是躺在 ledger 里，不会渲染。
     */
    const ROW_CONFIG_KEYS = [
      '@hyzyn/dsh-codegraph#codegraph',
      '@hyzyn/dsh-all#codegraph',
    ]

    /* ================================ 项目汇总（PS1） ================================ */

    /**
     * 「项目汇总」面板的槽 id。
     *
     * 两处注册**必须用同一个字符串**：侧栏图标（`sidebar.panellist` 的 `id`）与主区页面
     * （keyed `main` 槽的 `key`）靠它配对——宿主按 id 把侧栏按钮派发到 main 槽，对不上
     * 就是「点得动、但右栏什么都不出现」。
     */
    const SUMMARY_PANEL_ID = 'codegraph-summary'

    /**
     * 六个页签。`label` 写成 getter 而不是直接 `t(...)`：模块级常量在加载时求值会把语言
     * 冻住（`installI18n` 要等 apply 才跑，切语言也不会重算）。
     */
    const SUMMARY_TABS = [
      { key: 'overview', label: () => t('summary.tabOverview') },
      { key: 'structure', label: () => t('summary.tabStructure') },
      { key: 'features', label: () => t('summary.tabFeatures') },
      { key: 'composition', label: () => t('summary.tabComposition') },
      { key: 'query', label: () => t('summary.tabQuery') },
      { key: 'maintenance', label: () => t('summary.tabMaintenance') },
    ]

    /** 把任意 catch 到的东西变成一行可读文案。 */
    const summaryErrorText = (error) => (error instanceof Error ? error.message : String(error))

    /** 侧栏图标：四宫格（「一堆项目」的语义，比列表图标更像汇总）。 */
    function SummaryPanelIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 20
      return jsx('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.8,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        children: [
          jsx('rect', { x: 3.5, y: 3.5, width: 7, height: 7, rx: 1.5 }, 'a'),
          jsx('rect', { x: 13.5, y: 3.5, width: 7, height: 7, rx: 1.5 }, 'b'),
          jsx('rect', { x: 3.5, y: 13.5, width: 7, height: 7, rx: 1.5 }, 'c'),
          jsx('rect', { x: 13.5, y: 13.5, width: 7, height: 7, rx: 1.5 }, 'd'),
        ],
      })
    }

    /**
     * 数字入场计数：0 → 目标值。
     *
     * 只在「没有要求减少动效」时跑，否则直接给终值——CSS 那边
     * `@media (prefers-reduced-motion)` 关掉了位移动画，两处口径必须一致，
     * 不能一个停、一个还在数。
     */
    function useCountUp(target, enabled) {
      const [value, setValue] = React.useState(enabled ? 0 : target)
      React.useEffect(() => {
        const reduce = typeof window !== 'undefined'
          && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        if (!enabled || reduce || typeof requestAnimationFrame !== 'function') {
          setValue(target)
          return undefined
        }
        let frame = 0
        const start = Date.now()
        const duration = 420
        const step = () => {
          const progress = Math.min(1, (Date.now() - start) / duration)
          // easeOutCubic：末段减速，收尾不突兀
          const eased = 1 - Math.pow(1 - progress, 3)
          setValue(Math.round(target * eased))
          if (progress < 1) frame = requestAnimationFrame(step)
        }
        frame = requestAnimationFrame(step)
        return () => cancelAnimationFrame(frame)
      }, [target, enabled])
      return value
    }

    /**
     * 一个带入场计数的大数字。
     *
     * 标签在上、数字在下（2026-12-09 统一）：维护页的数据格一直是这个顺序，
     * 概览页原先反着来，两页并排看像两套组件。
     */
    function SummaryMetric(props) {
      const shown = useCountUp(props.value, true)
      return jsxs('div', {
        className: 'cgs_metric cgs_rise',
        children: [
          jsx('div', { className: 'cgs_metricLabel', children: props.label }),
          jsx('div', { className: 'cgs_metricValue', children: fmtNum(shown) }),
        ],
      })
    }

    /**
     * 「卡片头 + 正文」的块。
     *
     * 2026-12-09：正文包一层 `.cgs_sectionBody`、标题单独成头（带一条发丝线）。原先标题
     * 与正文挤在同一个 padding 里，而卡片之间又完全没有间距（`.cgs_tabPanel` 此前
     * **没有任何规则**），六页读起来是一列焊死的方块，看不出「这张卡片讲到哪」。
     *
     * `meta` 是可选的右上角说明（条目数 / 统计口径），与标题同一行、靠右对齐。
     */
    const summarySection = (title, body, key, meta) => jsxs('section', {
      className: 'cgs_section',
      children: [
        jsxs('div', {
          className: 'cgs_sectionHead',
          children: [
            jsx('h3', { className: 'cgs_sectionTitle', children: title }),
            meta === undefined ? null : jsx('span', { className: 'cgs_sectionMeta', children: meta }),
          ],
        }),
        jsx('div', { className: 'cgs_sectionBody', children: body }),
      ],
    }, key)

    /**
     * 空态：图标 + 标题 + 一句说明。
     *
     * 原先只有一行 12px 灰字（`.cgs_empty`）——在整页大面积白底里，它看起来像
     * 「内容没渲染出来」而不是「这里本来就是空的」。图标是内联 SVG（不引第三方图库），
     * 描边走 currentColor，跟着主题变色。
     */
    const summaryEmpty = (title, hint, key) => jsxs('div', {
      className: 'cgs_emptyState',
      children: [
        jsx('span', {
          className: 'cgs_emptyIcon',
          children: jsx('svg', {
            width: 20,
            height: 20,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.6,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            'aria-hidden': 'true',
            children: [
              jsx('path', { d: 'M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z' }, 'a'),
              jsx('path', { d: 'M8 9.5h8M8 13h5' }, 'b'),
            ],
          }),
        }),
        jsx('p', { className: 'cgs_emptyTitle', children: title }),
        hint === undefined ? null : jsx('p', { className: 'cgs_emptyHint', children: hint }),
      ],
    }, key)

    /**
     * 概览页：三个大数字 + 「这个项目在做什么」+ 语言构成 + 健康状态。
     *
     * 全部数据来自 `/status`（codegraph CLI 的 `status --json`），**不读 git、不读会话、
     * 不调 AI**——本期只做「把已有数据渲染出来」。措辞是固定句式而不是生成内容：页面
     * 底部那行 `summary.note` 明确写了它不是 AI 判断。
     */
    function summaryOverview(detailState, project, actions) {
      if (detailState.kind === 'idle' || detailState.kind === 'loading') {
        return jsx('div', { className: 'cgs_empty', children: t('summary.loading') })
      }
      if (detailState.kind === 'failed') {
        return jsx('div', { className: 'cgs_empty', children: t('summary.loadFailed', { error: detailState.error }) })
      }
      const status = detailState.status ?? {}
      const pending = status.pendingChanges && typeof status.pendingChanges === 'object' ? status.pendingChanges : {}
      const languages = Array.isArray(status.languages) ? status.languages : []
      const pendingAdded = Number(pending.added ?? 0) + Number(pending.modified ?? 0)
      // `filesWithParseErrors` 在 CLI 1.6.0 的 `status --json` 里**根本不存在**（顶层与
      // index.* 都没有）。此前用 `Number(x ?? 0)` 读会得到 0，于是「解析失败」变成一条永远
      // 不触发的假指标——看起来一切正常、实际从来不报。只有真给了数字才当信号；
      // 没有就不渲染这一档（1.5.0 若平铺在顶层，读法照旧兼容）。
      const parseErrorsRaw = (status.index && status.index.filesWithParseErrors)
        ?? status.filesWithParseErrors
      const parseErrors = typeof parseErrorsRaw === 'number' && Number.isFinite(parseErrorsRaw)
        ? parseErrorsRaw
        : undefined
      const indexStateValue = typeof status.index?.state === 'string' ? status.index.state : ''
      // 索引「完整」与「没建过」是两件事：initialized=true 但 state=stale/building 时
      // 不能说健康，也不能说没索引。
      const indexIncomplete = indexStateValue !== '' && indexStateValue !== 'complete'
      // 「这个项目在做什么」优先用 AI 写的那句；没有时退回规则句，并提示怎么才
      // 会有——不拿规则句冒充「准确描述」。
      const summary = project?.summary
      const hasSummary = summary !== undefined
        && typeof summary.text === 'string' && summary.text !== ''

      // 健康状态：按「没索引 → 解析失败 → 索引不完整 → 有改动待同步 → 完好」的严重度降序取第一条。
      // 同时给出色档：一句话之外还要一个状态圆点，扫一眼就知道要不要动手（原先只有一个
      // 中性色句子，健康与「待同步」看起来一模一样）。
      let health = t('summary.healthGood')
      let healthTone = 'ok'
      if (status.initialized !== true) {
        health = t('summary.healthUnindexed')
        healthTone = 'idle'
      } else if (typeof parseErrors === 'number' && parseErrors > 0) {
        health = t('summary.healthParseErrors', { n: fmtNum(parseErrors) })
        healthTone = 'warn'
      } else if (indexIncomplete) {
        health = t('summary.healthIncomplete', { state: indexStateValue })
        healthTone = 'warn'
      } else if (pendingAdded > 0) {
        health = t('summary.healthPending', { n: fmtNum(pendingAdded) })
        healthTone = 'warn'
      }
      const healthDotClass = healthTone === 'ok'
        ? 'cgs_healthDotOk'
        : (healthTone === 'warn' ? 'cgs_healthDotWarn' : '')

      return jsxs(React.Fragment, {
        children: [
          jsx('div', {
            // Accent：这三个是「看板」数字，用强调色；维护页那一排数据格是「明细表」，
            // 用中性色——六个蓝数字会把层级抹平。
            className: 'cgs_metrics cgs_metricsAccent',
            children: [
              jsx(SummaryMetric, { label: t('summary.files'), value: Number(status.fileCount ?? 0) }, 'files'),
              jsx(SummaryMetric, { label: t('summary.definitions'), value: Number(status.nodeCount ?? 0) }, 'defs'),
              jsx(SummaryMetric, { label: t('summary.relations'), value: Number(status.edgeCount ?? 0) }, 'rels'),
            ],
          }),
          summarySection(t('summary.whatIsThis'), actions.editing === true
            ? jsxs('div', {
              children: [
                jsx('textarea', {
                  className: 'cgs_textarea',
                  value: actions.draft ?? '',
                  rows: 3,
                  maxLength: 500,
                  onChange: (event) => actions.onEditChange(event.target.value),
                }),
                jsxs('div', {
                  className: 'cgs_foot',
                  children: [
                    jsx('button', {
                      type: 'button',
                      className: 'cgs_footBtn',
                      onClick: actions.onEditSave,
                      children: t('summary.save'),
                    }),
                    jsx('button', {
                      type: 'button',
                      className: 'cgs_footBtn',
                      onClick: actions.onEditClear,
                      children: t('summary.clear'),
                    }),
                    jsx('button', {
                      type: 'button',
                      className: 'cgs_footBtn',
                      onClick: actions.onEditCancel,
                      children: t('summary.cancel'),
                    }),
                  ],
                }),
                actions.error === undefined
                  ? null
                  : jsx('p', { className: 'cgs_msgErr', children: t('summary.loadFailed', { error: actions.error }) }),
              ],
            })
            : jsxs('div', {
              children: [
                jsx('p', {
                  className: 'cgs_text',
                  children: hasSummary
                    ? String(summary.text)
                    : t('summary.whatTemplate', {
                      files: fmtNum(status.fileCount),
                      defs: fmtNum(status.nodeCount),
                      rels: fmtNum(status.edgeCount),
                      langs: languages.length > 0 ? languages.slice(0, 3).join(' / ') : '—',
                    }),
                }),
                jsx('p', {
                  className: 'cgs_checkHint',
                  children: hasSummary
                    ? t('summary.summaryMeta', {
                      time: fmtEpoch(summary.at),
                      model: String(summary.model ?? ''),
                    }) + (summary.source === 'manual' ? ' · ' + t('summary.manualTag') : '')
                    : t('summary.summaryPending'),
                }),
                jsxs('div', {
                  className: 'cgs_foot',
                  children: [
                    jsx('button', {
                      type: 'button',
                      className: 'cgs_footBtn',
                      disabled: actions.running === true,
                      onClick: actions.onRegenerate,
                      children: actions.running === true ? t('summary.summaryRunning') : t('summary.regenerate'),
                    }),
                    jsx('button', {
                      type: 'button',
                      className: 'cgs_footBtn',
                      onClick: actions.onEditStart,
                      children: t('summary.edit'),
                    }),
                  ],
                }),
                actions.error === undefined
                  ? null
                  : jsx('p', { className: 'cgs_msgErr', children: t('summary.loadFailed', { error: actions.error }) }),
              ],
            }), 'what'),
          summarySection(t('summary.languages'), jsx('div', {
            className: 'cgs_chips',
            children: languages.length === 0
              ? jsx('span', { className: 'cgs_muted', children: '—' })
              : languages.map((lang) => jsx('span', { className: 'cgs_chip', children: String(lang) }, String(lang))),
          }), 'langs', t('summary.languagesMeta', { n: fmtNum(languages.length) })),
          summarySection(t('summary.health'), jsxs('div', {
            children: [
              jsxs('div', {
                className: 'cgs_health',
                children: [
                  jsx('span', { className: healthDotClass === '' ? 'cgs_healthDot' : 'cgs_healthDot ' + healthDotClass }),
                  jsx('span', { children: health }),
                ],
              }),
              jsx('p', { className: 'cgs_muted', children: t('summary.indexedAt', { time: fmtTime(status.lastIndexed) }) }),
            ],
          }), 'health'),
          summarySection(t('summary.processes'), jsxs('div', {
            children: [
              jsx('p', {
                className: 'cgs_text',
                children: (actions.processes.kind === 'ready' && actions.processes.processes > 0)
                  ? t('summary.processesCount', { n: fmtNum(actions.processes.processes) })
                  : t('summary.processesNone'),
              }),
              // 每个进程对应哪个会话：名称 + 工作目录 + 挂载时刻。「有 2 个」这种数字
              // 单看没法判断是谁，必须能对上号。
              actions.processes.kind === 'ready'
                && Array.isArray(actions.processes.agents)
                && actions.processes.agents.length > 0
                ? jsx('div', {
                  className: 'cgs_agentList',
                  children: actions.processes.agents.map((agent) => {
                    const agentId = String(agent.id ?? '')
                    const title = sessionTitleOf(agentId)
                    // 行内二次确认：点「关闭」先变成「确定关闭这个进程？」，再点一次才真的发。
                    const pending = actions.pendingAgentId === agentId
                    return jsxs('div', {
                      className: 'cgs_agentRow',
                      // 悬停看完整会话 id，方便对照侧栏或日志。
                      title: agentId,
                      children: [
                        jsx('span', {
                          className: 'cgs_agentName',
                          children: title !== '' ? title : shortSessionId(agentId),
                        }),
                        jsx('span', { className: 'cgs_agentPath', children: String(agent.cwd ?? '') }),
                        pending
                          ? jsxs('span', {
                            className: 'cgs_agentActions',
                            children: [
                              jsx('span', { children: t('summary.closeOneConfirm') }),
                              jsx('button', {
                                type: 'button',
                                className: 'cgs_agentBtn',
                                onClick: actions.onConfirmCloseOne,
                                children: t('summary.confirm'),
                              }),
                              jsx('button', {
                                type: 'button',
                                className: 'cgs_agentBtn',
                                onClick: actions.onCancelCloseOne,
                                children: t('summary.cancel'),
                              }),
                            ],
                          })
                          : jsxs('span', {
                            className: 'cgs_agentActions',
                            children: [
                              jsx('span', {
                                className: 'cgs_agentTime',
                                children: t('summary.mountAt', { time: fmtEpoch(agent.at) }),
                              }),
                              jsx('button', {
                                type: 'button',
                                className: 'cgs_agentBtn',
                                onClick: () => actions.onRequestCloseOne(agentId),
                                children: t('summary.closeOne'),
                              }),
                            ],
                          }),
                      ],
                    }, agentId)
                  }),
                })
                : null,
              jsx('p', { className: 'cgs_checkHint', children: t('summary.processesHint') }),
              actions.confirmClose === true
                ? jsxs('div', {
                  children: [
                    jsx('p', {
                      className: 'cgs_msgErr',
                      children: t('summary.closeConfirm', { n: fmtNum(actions.processes.processes ?? 0) }),
                    }),
                    jsxs('div', {
                      className: 'cgs_foot',
                      children: [
                        jsx('button', {
                          type: 'button',
                          className: 'cgs_footBtn',
                          disabled: actions.closing === true,
                          onClick: actions.onConfirmClose,
                          children: t('summary.closeYes'),
                        }),
                        jsx('button', {
                          type: 'button',
                          className: 'cgs_footBtn',
                          onClick: actions.onCancelClose,
                          children: t('summary.closeNo'),
                        }),
                      ],
                    }),
                  ],
                })
                : jsx('div', {
                  className: 'cgs_foot',
                  children: jsx('button', {
                    type: 'button',
                    className: 'cgs_footBtn',
                    disabled: !(actions.processes.kind === 'ready' && actions.processes.processes > 0),
                    onClick: actions.onRequestClose,
                    children: t('summary.closeProcesses'),
                  }),
                }),
              actions.closeMessage === undefined
                ? null
                : jsx('p', {
                  className: actions.closeMessage.ok === true ? 'cgs_msgOk' : 'cgs_msgErr',
                  children: actions.closeMessage.text,
                }),
            ],
          }), 'processes', actions.processes.kind === 'ready'
            ? t('summary.processesMeta', { n: fmtNum(actions.processes.processes) })
            : undefined),
          jsx('p', { className: 'cgs_muted', children: t('summary.note') }),
        ],
      })
    }

    /* ============== 结构 / 功能 / 构成 / 查询 / 维护 ============== */

    /** 顶层目录聚合：结构页的树与热力图共用。 */
    function aggregateTopDirs(files) {
      const map = new Map()
      for (const file of files) {
        const raw = String(file?.path ?? '')
        if (raw === '') continue
        const parts = raw.split(/[\\/]/)
        const top = parts.length > 1 ? parts[0] : t('summary.structure.root')
        const entry = map.get(top) ?? { files: 0, nodes: 0 }
        entry.files += 1
        entry.nodes += Number(file?.nodeCount ?? 0) || 0
        map.set(top, entry)
      }
      return [...map.entries()]
        .map(([name, value]) => ({ name, files: value.files, nodes: value.nodes }))
        .sort((a, b) => b.files - a.files)
    }

    // 功能归类（关键词表 + 分桶）已抽到 client-src/pure.js 的 FEATURE_RULES /
    // classifyFiles：那里能进 vitest，`test` 优先于 `protocol` 这类顺序决策才有守卫。

    /** 统一的「拉文件列表」钩子：结构 / 功能 / 构成 三页都要它。 */
    function useProjectFiles(projectPath) {
      const [state, setState] = React.useState({ kind: 'loading' })
      React.useEffect(() => {
        if (projectPath === '') {
          setState({ kind: 'empty' })
          return undefined
        }
        let cancelled = false
        setState({ kind: 'loading' })
        api('/api/dsh-codegraph/files' + qs({ path: projectPath }))
          .then((data) => {
            if (cancelled) return
            setState({ kind: 'ready', files: Array.isArray(data.files) ? data.files : [] })
          })
          .catch((error) => {
            if (!cancelled) setState({ kind: 'failed', error: summaryErrorText(error) })
          })
        return () => { cancelled = true }
      }, [projectPath])
      return state
    }

    /**
     * 结构页：目录树 / 热力占比。
     *
     * 2026-12-09 重构：视图切换从「第二行下划线页签」换成宿主 Segmented（下划线是换页、
     * 分段是换视图，两行下划线并排会让人以为是两级页签）；列表包进卡片（行间发丝线 +
     * 悬停底）；两种视图**都有占比或百分比**——原先树视图只剩「名字 + 一串数字」，
     * 右侧半屏空白，看起来像数据没加载。
     */
    function SummaryStructure(props) {
      const files = useProjectFiles(props.projectPath)
      const [view, setView] = React.useState('tree')
      if (files.kind === 'loading') return jsx('div', { className: 'cgs_empty', children: t('summary.structure.loading') })
      if (files.kind === 'failed') return jsx('div', { className: 'cgs_empty', children: t('summary.structure.loadFailed', { error: files.error }) })
      const dirs = aggregateTopDirs(files.kind === 'ready' ? files.files : [])
      if (dirs.length === 0) return summaryEmpty(t('summary.structure.empty'), t('summary.structure.note'))
      const totalFiles = dirs.reduce((sum, dir) => sum + dir.files, 0)
      const totalNodes = dirs.reduce((sum, dir) => sum + dir.nodes, 0)
      return jsxs('div', {
        className: 'cgs_treeRoot',
        children: [
          jsxs('div', {
            className: 'cgs_rowTop',
            children: [
              jsxs('div', {
                className: 'cgs_seg',
                role: 'group',
                'aria-label': t('summary.structure.view'),
                children: [
                  jsx('button', {
                    type: 'button',
                    className: view === 'tree' ? 'cgs_segBtn cgs_segBtnOn' : 'cgs_segBtn',
                    'aria-pressed': view === 'tree',
                    onClick: () => setView('tree'),
                    children: t('summary.structure.tree'),
                  }, 'tree'),
                  jsx('button', {
                    type: 'button',
                    className: view === 'heat' ? 'cgs_segBtn cgs_segBtnOn' : 'cgs_segBtn',
                    'aria-pressed': view === 'heat',
                    onClick: () => setView('heat'),
                    children: t('summary.structure.heat'),
                  }, 'heat'),
                ],
              }),
              jsx('span', {
                className: 'cgs_sectionMeta',
                children: t('summary.structure.summary', {
                  dirs: fmtNum(dirs.length),
                  files: fmtNum(totalFiles),
                  nodes: fmtNum(totalNodes),
                }),
              }),
            ],
          }),
          jsx('div', {
            className: 'cgs_surface',
            children: dirs.map((dir) => {
              // 百分比与占比条都按**占总文件数**算：写成「最大目录 = 100%」时，旁边那个
              // 100% 会被读成「占了全部文件」——真机实测第一行就是 packages 100%。
              const share = (dir.files / Math.max(1, totalFiles)) * 100
              return jsxs('div', {
                className: 'cgs_dirRow',
                children: [
                  jsx('span', { className: 'cgs_dirName', title: dir.name, children: dir.name }),
                  view === 'heat'
                    ? jsx('div', {
                      className: 'cgs_bar',
                      children: jsx('div', {
                        className: 'cgs_barFill',
                        style: { width: share.toFixed(1) + '%' },
                      }),
                    })
                    // 树视图给同一个比例的百分比数字：与热力条占同一列宽，
                    // 切换视图时行高与右边缘都不跳。
                    : jsx('span', { className: 'cgs_dirPct', children: Math.round(share) + '%' }),
                  jsx('span', {
                    className: 'cgs_dirMeta',
                    children: t('summary.structure.files', { n: fmtNum(dir.files) }) + ' · ' + fmtNum(dir.nodes),
                  }),
                ],
              }, dir.name)
            }),
          }),
          jsx('p', { className: 'cgs_muted', children: t('summary.structure.note') }),
        ],
      })
    }

    /** 功能页：按用途归类（关键词表推断，保留「未归类」）。 */
    /* ---------------------------- 功能树 ---------------------------- */

    /**
     * 功能树里的图标：内联 SVG（交接文档的视觉规范「不引第三方图库」），描边走
     * `currentColor`，所以卡片悬停/选中换色时图标自动跟随主题。
     *
     * 模块用「它是什么」的形状（手机/服务器/芯片/显示器/数据库），功能域用「它干什么」
     * 的形状（波形=通讯、画板=界面、插头=接口、齿轮=任务）。对入门者来说，形状比
     * 文字更快认出「这块是硬件、那块是网页」。
     */
    function SummaryFuncIcon(props) {
      const size = props.size ?? 16
      const shapes = {
        // 模块
        miniapp: 'M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM10 18h4',
        server: 'M4 4h16v6H4zM4 14h16v6H4zM7.5 7h.01M7.5 17h.01',
        firmware: 'M8 8h8v8H8zM5 5v3M8 5v3M16 5v3M19 5v3M5 16v3M8 16v3M16 16v3M19 16v3M5 8h3M5 13h3M16 8h3M16 13h3',
        desktop: 'M3 4h18v12H3zM9 20h6M12 16v4',
        database: 'M4 6.5C4 4.8 7.6 3.5 12 3.5s8 1.3 8 3v11c0 1.7-3.6 3-8 3s-8-1.3-8-3zM4 6.5c0 1.7 3.6 3 8 3s8-1.3 8-3',
        library: 'M4 6l8-3 8 3-8 3zM4 6v12l8 3 8-3V6',
        web: 'M3 5h18v13H3zM3 9h18M6.5 7h.01M9.2 7h.01',
        model: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
        request: 'M4 12h13M12 6l6 6-6 6M21 4v16',
        route: 'M5 20V9a4 4 0 0 1 4-4h9M14 1l4 4-4 4',
        other: 'M12 16.5h.01M9.2 9.2a2.9 2.9 0 1 1 4 2.7c-.8.5-1.2 1.2-1.2 2.1',
        // 功能域
        comm: 'M3 12h3l2.5-6 3.5 12 3-9 2 3h4',
        ui: 'M3 5h18v14H3zM3 15l5-4.5 4 3.5 3-2.5 6 5',
        storage: 'M4 6.5C4 4.8 7.6 3.5 12 3.5s8 1.3 8 3v11c0 1.7-3.6 3-8 3s-8-1.3-8-3zM4 6.5c0 1.7 3.6 3 8 3s8-1.3 8-3',
        api: 'M9 3.5v5.5M15 3.5v5.5M7 9h10v3.5a5 5 0 0 1-10 0zM12 17.5V21',
        task: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6',
        ota: 'M12 3v11M8 11l4 4 4-4M4 19h16',
        config: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM9 15.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z',
        business: 'M4 7h16v13H4zM9 7V4h6v3M4 12h16',
        middleware: 'M12 3l8 4.5-8 4.5-8-4.5zM4 12l8 4.5 8-4.5M4 16.5L12 21l8-4.5',
        boot: 'M9 5.5v13l10-6.5z',
        entry: 'M14 4h5v16h-5M10 8l4 4-4 4M3 12h11',
        schema: 'M4 5h16M4 12h16M4 19h16M8 5v14',
        tests: 'M4 7h6M4 12h8M4 17h5M14 15l2.5 3L21 12',
      }
      return jsx('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        children: jsx('path', { d: shapes[props.name] ?? shapes.other }),
      })
    }

    /** 功能卡右下角的「进去」箭头（卡片可点这件事此前没有任何视觉提示）。 */
    const treeGoIcon = () => jsx('span', {
      className: 'cgs_treeGo',
      children: jsx('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        children: jsx('path', { d: 'M9 6l6 6-6 6' }),
      }),
    })

    /**
     * 模块卡片的提示行：前 4 个功能域 + 「未归类 N」。
     *
     * 「其他」以前在渲染时被 filter 掉，于是 41% 的文件没归类也看不出来——卡片是
     * 用户判断这套规则准不准的唯一入口，未归类数必须可见，哪怕它很难看。
     */
    function moduleHintText(module) {
      const names = module.groups
        .filter((item) => item.key !== 'other')
        .slice(0, 4)
        .map((item) => t('summary.group.' + item.key))
      const other = module.groups.find((item) => item.key === 'other')
      if (other !== undefined && other.files > 0) {
        names.push(t('summary.tree.unclassified', { n: fmtNum(other.files) }))
      }
      return names.join(' · ')
    }

    /** 功能卡里的「计数 + 进去箭头」行。 */
    const treeMetaRow = (text) => jsxs('span', {
      className: 'cgs_treeMetaRow',
      children: [
        jsx('span', { className: 'cgs_treeMeta', children: text }),
        treeGoIcon(),
      ],
    })

    /** 面包屑里的一节：可点回退到那一层。 */
    function SummaryCrumb(props) {
      return jsx('button', {
        type: 'button',
        className: props.last ? 'cgs_crumb cgs_crumbLast' : 'cgs_crumb',
        onClick: props.onClick,
        disabled: props.last ? true : undefined,
        children: props.children,
      })
    }

    /**
     * 功能树：模块 → 功能域 → 子功能 → 文件。
     *
     * 用户要的东西是「眼疗仪 → 小程序 → 通讯 → 服务器通讯 / 设备通讯」，所以这里
     * 同一时刻只画**一层**，靠 `view` 状态下钻、靠面包屑回退。一次画全部层级的树
     * 会让 140 个业务文件同时出现，反而回到「一行一行看不懂的路径」。
     */
    function SummaryFeatures(props) {
      const files = useProjectFiles(props.projectPath)
      const tree = React.useMemo(
        () => buildFunctionTree(files.kind === 'ready' ? files.files : []),
        [files.kind, files.kind === 'ready' ? files.files : null],
      )
      /*
       * 当前下钻位置：module 是模块根，group 是功能域 key，sub 是子功能 key。
       *
       * **必须用 null 表示「还没选」**，不能用空字符串：散落在项目根目录的文件会聚成
       * 一个 root 为 `''` 的模块（default-workspace 实测 121 个文件），空字符串一旦
       * 兼作「未选」的哨兵，那个模块就永远点不进去（点了还是模块列表）。
       */
      const [view, setView] = React.useState({ module: null, group: null, sub: null })

      if (files.kind === 'empty') return jsx('div', { className: 'cgs_empty', children: t('summary.tree.noProject') })
      if (files.kind === 'loading') return jsx('div', { className: 'cgs_empty', children: t('summary.features.loading') })
      if (files.kind === 'failed') return jsx('div', { className: 'cgs_empty', children: t('summary.structure.loadFailed', { error: files.error }) })
      if (tree.modules.length === 0) return jsx('div', { className: 'cgs_empty', children: t('summary.tree.empty') })

      const current = tree.modules.find((module) => module.root === view.module)
      const group = current?.groups.find((item) => item.key === view.group)
      const subs = group?.subs.filter((item) => item.key !== '') ?? []
      const sub = subs.find((item) => item.key === view.sub)
      const flat = group?.subs.find((item) => item.key === '') ?? (subs.length === 0 ? group?.subs[0] : undefined)

      /** 面包屑：每一节都能点回去。 */
      const crumbs = [jsx(SummaryCrumb, {
        last: view.module === null,
        onClick: () => setView({ module: null, group: null, sub: null }),
        children: t('summary.tree.allModules'),
      }, 'root')]
      if (current !== undefined) {
        crumbs.push(jsx(SummaryCrumb, {
          last: view.group === null,
          onClick: () => setView({ module: current.root, group: null, sub: null }),
          children: t('summary.module.' + current.kind),
        }, 'module'))
      }
      if (group !== undefined) {
        crumbs.push(jsx(SummaryCrumb, {
          last: view.sub === null,
          onClick: () => setView({ module: current.root, group: group.key, sub: null }),
          children: t('summary.group.' + group.key),
        }, 'group'))
      }
      if (sub !== undefined) {
        crumbs.push(jsx(SummaryCrumb, {
          last: true,
          onClick: () => {},
          children: t('summary.sub.' + sub.key),
        }, 'sub'))
      }

      // ---- 各层内容 ----
      let body
      if (current === undefined) {
        body = jsx('div', {
          className: 'cgs_treeGrid',
          children: tree.modules.map((module) => jsxs('button', {
            type: 'button',
            className: 'cgs_treeCard',
            // 一排「服务端」卡片里，「凭什么」是用户判断归类可信度的唯一线索
            title: module.evidence ? t('summary.module.evidence', { evidence: module.evidence }) : undefined,
            onClick: () => setView({ module: module.root, group: null, sub: null }),
            children: [
              jsx('span', { className: 'cgs_treeIcon cgs_treeIconModule', children: jsx(SummaryFuncIcon, { name: module.kind, size: 18 }) }),
              jsx('span', { className: 'cgs_treeName', children: t('summary.module.' + module.kind) }),
              jsx('span', { className: 'cgs_treePath', children: module.root === '' ? t('summary.tree.rootDir') : module.root }),
              treeMetaRow(t('summary.tree.counts', { files: fmtNum(module.files), nodes: fmtNum(module.nodes) })),
              jsx('span', {
                className: 'cgs_treeHint',
                children: moduleHintText(module),
              }),
            ],
          }, module.root)),
        })
      } else if (group === undefined) {
        body = jsx('div', {
          className: 'cgs_treeGrid',
          children: current.groups.map((item) => jsxs('button', {
            type: 'button',
            className: 'cgs_treeCard',
            onClick: () => setView({ module: current.root, group: item.key, sub: null }),
            children: [
              jsx('span', { className: 'cgs_treeIcon', children: jsx(SummaryFuncIcon, { name: item.key, size: 18 }) }),
              jsx('span', { className: 'cgs_treeName', children: t('summary.group.' + item.key) }),
              treeMetaRow(t('summary.tree.fileCount', { n: fmtNum(item.files) })),
              jsx('span', {
                className: 'cgs_treeHint',
                children: item.subs.filter((s) => s.key !== '').map((s) => t('summary.sub.' + s.key) + ' ' + fmtNum(s.files)).join(' · '),
              }),
            ],
          }, item.key)),
        })
      } else if (subs.length > 0 && sub === undefined) {
        // 功能域下还有子功能（通讯 → 设备通讯 / 服务器通讯）
        body = jsx('div', {
          className: 'cgs_treeGrid',
          children: subs.map((item) => jsxs('button', {
            type: 'button',
            className: 'cgs_treeCard',
            onClick: () => setView({ module: current.root, group: group.key, sub: item.key }),
            children: [
              jsx('span', { className: 'cgs_treeIcon', children: jsx(SummaryFuncIcon, { name: 'middleware', size: 18 }) }),
              jsx('span', { className: 'cgs_treeName', children: t('summary.sub.' + item.key) }),
              treeMetaRow(t('summary.tree.fileCount', { n: fmtNum(item.files) })),
              jsx('span', {
                className: 'cgs_treeHint',
                children: item.items.slice(0, 3).map((row) => String(row.path).split('/').pop()).join(' · '),
              }),
            ],
          }, item.key)),
        })
      } else {
        // 叶子层：文件清单（没有子功能时就是功能域的文件；否则是那个子功能的文件）
        const target = sub ?? flat ?? group.subs[0]
        body = jsxs('div', {
          className: 'cgs_surface cgs_surfacePad',
          children: [
            jsx('div', {
              className: 'cgs_treeFileHead',
              children: t('summary.tree.fileListHead', { n: fmtNum(target?.files ?? 0), shown: fmtNum(target?.items.length ?? 0) }),
            }),
            jsx('div', {
              className: 'cgs_treeFiles',
              children: (target?.items ?? []).map((row) => jsxs('div', {
                className: 'cgs_treeFileRow',
                children: [
                  jsx('span', { className: 'cgs_treeFileName', children: String(row.path).split('/').pop() }),
                  jsx('span', { className: 'cgs_treeFileWhere', title: row.path, children: shortPath(row.path) }),
                  jsx('span', { className: 'cgs_treeFileNodes', children: t('summary.tree.defCount', { n: fmtNum(row.nodes) }) }),
                ],
              }, row.path)),
            }),
          ],
        })
      }

      return jsxs('div', {
        className: 'cgs_treeRoot',
        children: [
          // 面包屑在前、统计口径的说明在后：说明是「怎么算的」，不该挡在导航上面。
          jsx('div', { className: 'cgs_crumbs', children: crumbs }),
          body,
          jsx('p', {
            className: 'cgs_treeSide',
            children: t('summary.tree.side', {
              third: fmtNum(tree.side.thirdParty),
              tests: fmtNum(tree.side.tests),
              scripts: fmtNum(tree.side.scripts),
              docs: fmtNum(tree.side.docs),
              assets: fmtNum(tree.side.assets),
              config: fmtNum(tree.side.config),
              backup: fmtNum(tree.side.backup),
              scratch: fmtNum(tree.side.scratch),
            }),
          }),
          jsx('p', { className: 'cgs_muted', children: t('summary.tree.note') }),
        ],
      })
    }

    /**
     * 构成页：符号类型色带 + 定义最多的文件。
     *
     * 2026-12-09 重构：占比条补一条可辨的轨道（原先轨道与卡片同色，实测看起来是空行），
     * 每种符号补「占总数的百分比」，热点文件补名次——一串路径右对齐一个数字，
     * 扫不出「谁第一、差多少」。
     */
    function SummaryComposition(props) {
      const status = props.status ?? {}
      const kindsRaw = status.nodesByKind && typeof status.nodesByKind === 'object' ? status.nodesByKind : {}
      const kinds = Object.entries(kindsRaw)
        .map(([name, count]) => ({ name, count: Number(count) || 0 }))
        .filter((item) => item.count > 0)
        .sort((a, b) => b.count - a.count)
      const kindTotal = kinds.reduce((sum, item) => sum + item.count, 0)
      const files = useProjectFiles(props.projectPath)
      const hot = (files.kind === 'ready' ? files.files : [])
        .map((file) => ({ path: String(file?.path ?? ''), nodes: Number(file?.nodeCount ?? 0) || 0 }))
        .filter((file) => file.nodes > 0)
        .sort((a, b) => b.nodes - a.nodes)
        .slice(0, 10)
      const hotMax = Math.max(1, ...hot.map((file) => file.nodes))
      return jsxs('div', {
        className: 'cgs_treeRoot',
        children: [
          summarySection(t('summary.composition.kinds'), kinds.length === 0
            ? summaryEmpty(t('summary.composition.empty'), t('summary.composition.emptyHint'))
            : jsx('div', {
              children: kinds.map((item) => jsxs('div', {
                className: 'cgs_kindRow',
                children: [
                  jsx('span', { className: 'cgs_kindName', children: item.name }),
                  jsx('div', {
                    // 条长 = 占总数的比例，与右边那个百分比是**同一个数**；按最大值归一
                    // 会让 45% 的那一行画满整条，两个数字自相矛盾。
                    className: 'cgs_bar',
                    children: jsx('div', {
                      className: 'cgs_barFill',
                      style: { width: ((item.count / Math.max(1, kindTotal)) * 100).toFixed(1) + '%' },
                    }),
                  }),
                  jsx('span', {
                    className: 'cgs_count',
                    children: kindTotal > 0 ? Math.round((item.count / kindTotal) * 100) + '%' : '—',
                  }),
                  jsx('span', { className: 'cgs_count', children: fmtNum(item.count) }),
                ],
              }, item.name)),
            }), 'kinds', t('summary.composition.units', { n: fmtNum(kindTotal) })),
          summarySection(t('summary.composition.hot'), hot.length === 0
            ? jsx('p', { className: 'cgs_muted', children: t('summary.composition.loading') })
            : jsx('div', {
              children: hot.map((file, index) => jsxs('div', {
                className: 'cgs_hotRow',
                children: [
                  jsx('span', { className: 'cgs_rank', children: String(index + 1).padStart(2, '0') }),
                  jsx('span', { className: 'cgs_hotPath', title: file.path, children: file.path }),
                  jsx('div', {
                    className: 'cgs_bar',
                    children: jsx('div', {
                      className: 'cgs_barFill',
                      style: { width: ((file.nodes / hotMax) * 100).toFixed(1) + '%' },
                    }),
                  }),
                  jsx('span', { className: 'cgs_count', children: fmtNum(file.nodes) }),
                ],
              }, file.path)),
            }), 'hot', t('summary.composition.units', { n: fmtNum(hot.length) })),
        ],
      })
    }

    /** 查询页：符号搜索 / 自然语言探索；搜到结果可以看调用方。 */
    function SummaryQuery(props) {
      const [mode, setMode] = React.useState('name')
      const [text, setText] = React.useState('')
      const [hits, setHits] = React.useState({ kind: 'idle' })
      const [callers, setCallers] = React.useState({ kind: 'idle' })
      const [explore, setExplore] = React.useState({ kind: 'idle' })
      // 2026-12：卡片那边的「上下文」搬到这里；结果自己存一份，切回来还在
      // （与卡片按路由分槽同一个取向）。
      const [context, setContext] = React.useState({ kind: 'idle' })
      /*
       * 两个上限旋钮（CLI 的 `--max-files` / `--max-nodes`）：宿主早就支持，此前客户端
       * 从不传，于是永远用 CLI 默认——实测同一句查询默认能到「7 个文件 / 八百来行」，
       * 塞在一个 260px 高的 <pre> 里滚不动。空串 = 不传（走 CLI 默认），非法值走
       * positiveIntText() 归一成 undefined，不把用户改到一半的中间态发下去。
       */
      const [maxFiles, setMaxFiles] = React.useState('')
      const [maxNodes, setMaxNodes] = React.useState('')
      /*
       * 竞态守卫：连按两次回车、或切项目后旧请求才回来时，**旧响应不能覆盖新结果**。
       * 用递增序号而不是布尔 cancelled——同一类请求会连发多次，布尔标志救不了第二次。
       */
      const searchSeq = React.useRef(0)
      const exploreSeq = React.useRef(0)
      const callersSeq = React.useRef(0)
      const contextSeq = React.useRef(0)
      /*
       * 切项目时清空结果。这个组件以固定 key 挂载（只换 props），不清的话在新项目的
       * 页面上仍显示上一个项目的命中与 explore 输出——数据是对的，对象已换人了。
       */
      React.useEffect(() => {
        searchSeq.current += 1
        exploreSeq.current += 1
        callersSeq.current += 1
        contextSeq.current += 1
        setHits({ kind: 'idle' })
        setCallers({ kind: 'idle' })
        setExplore({ kind: 'idle' })
        setContext({ kind: 'idle' })
      }, [props.projectPath])

      const runSearch = () => {
        const q = text.trim()
        if (q === '') return
        const seq = searchSeq.current += 1
        setHits({ kind: 'loading' })
        setCallers({ kind: 'idle' })
        api('/api/dsh-codegraph/query' + qs({ path: props.projectPath, q, limit: 30 }))
          .then((data) => {
            if (searchSeq.current !== seq) return
            setHits({ kind: 'ready', items: Array.isArray(data.results) ? data.results : [] })
          })
          .catch((error) => {
            if (searchSeq.current !== seq) return
            setHits({ kind: 'failed', error: summaryErrorText(error) })
          })
      }

      const runExplore = () => {
        const q = text.trim()
        if (q === '') return
        const seq = exploreSeq.current += 1
        setExplore({ kind: 'loading' })
        api('/api/dsh-codegraph/explore' + qs({ path: props.projectPath, q, maxFiles: positiveIntText(maxFiles) }))
          .then((data) => {
            if (exploreSeq.current !== seq) return
            setExplore({ kind: 'ready', output: String(data.output ?? '') })
          })
          .catch((error) => {
            if (exploreSeq.current !== seq) return
            setExplore({ kind: 'failed', error: summaryErrorText(error) })
          })
      }

      /**
       * 上下文：吃同一个关键词，返回这块代码周围的原文 + 关系（markdown 文本）。
       * 与 explore 的区别只在产物形态，请求形状一样，所以两条分支几乎对称。
       */
      const runContext = () => {
        const q = text.trim()
        if (q === '') return
        const seq = contextSeq.current += 1
        setContext({ kind: 'loading' })
        api('/api/dsh-codegraph/context' + qs({ path: props.projectPath, q, maxNodes: positiveIntText(maxNodes) }))
          .then((data) => {
            if (contextSeq.current !== seq) return
            setContext({ kind: 'ready', output: String(data.output ?? '') })
          })
          .catch((error) => {
            if (contextSeq.current !== seq) return
            setContext({ kind: 'failed', error: summaryErrorText(error) })
          })
      }

      const showCallers = (hit) => {
        const node = hit?.node ?? {}
        const symbol = String(node.qualifiedName ?? node.name ?? '')
        if (symbol === '') return
        const seq = callersSeq.current += 1
        setCallers({ kind: 'loading', name: String(node.name ?? symbol) })
        api('/api/dsh-codegraph/callers' + qs({ path: props.projectPath, symbol, limit: 20 }))
          .then((data) => {
            if (callersSeq.current !== seq) return
            const raw = data.callers
            const items = Array.isArray(raw) ? raw : (Array.isArray(raw?.callers) ? raw.callers : [])
            setCallers({ kind: 'ready', name: String(node.name ?? symbol), items })
          })
          .catch((error) => {
            if (callersSeq.current !== seq) return
            setCallers({ kind: 'failed', error: summaryErrorText(error) })
          })
      }

      const submit = () => {
        if (mode === 'name') runSearch()
        else if (mode === 'text') runExplore()
        else runContext()
      }

      // 提交按钮跟着模式走：原先两档都写「搜索符号」，在「自然语言探索」模式下
      // 那四个字等于告诉用户「点它会按符号搜」。四档现在是同一个按钮的四种动词。
      const submitLabel = mode === 'name'
        ? t('summary.query.byName')
        : mode === 'text'
          ? t('summary.query.byText')
          : t('summary.query.context')
      // 三档都吃同一份关键词/句子，输入框共用一个 state。
      const inputValue = text
      const setInput = setText
      const canSubmit = inputValue.trim() !== ''
      const inputPlaceholder = mode === 'name'
        ? t('summary.query.placeholder')
        : t('summary.query.explorePlaceholder')

      return jsxs('div', {
        className: 'cgs_treeRoot',
        children: [
          // 两档「搜索符号 / 自然语言探索」是换**视图**、不是换页：用宿主 Segmented 的配方，
          // 与外层页签（下划线）区分开——两行下划线并排会被读成两级页签。
          jsx('div', {
            className: 'cgs_rowTop',
            children: jsxs('div', {
              className: 'cgs_seg',
              role: 'group',
              'aria-label': t('summary.query.mode'),
              children: [
                // 三档：搜索符号 / 自然语言探索 / 上下文。顺序按「从最常用到最专用」。
                ['name', t('summary.query.byName')],
                ['text', t('summary.query.byText')],
                ['context', t('summary.query.context')],
              ].map(([key, label]) => jsx('button', {
                type: 'button',
                className: mode === key ? 'cgs_segBtn cgs_segBtnOn' : 'cgs_segBtn',
                'aria-pressed': mode === key,
                onClick: () => setMode(key),
                children: label,
              }, key)),
            }),
          }),
          // 输入行包进卡片：输入框 + 主按钮 + 一句口径说明（说明原先没有，
          // 用户看不出两种模式的数据来源不同）。
          jsxs('div', {
            className: 'cgs_surface cgs_surfacePad',
            children: [
              jsxs('div', {
                className: 'cgs_settingHead',
                children: [
                  jsx('input', {
                    className: 'cgs_search',
                    type: 'search',
                    value: inputValue,
                    placeholder: inputPlaceholder,
                    onChange: (event) => setInput(event.target.value),
                    onKeyDown: (event) => {
                      if (event.key === 'Enter') submit()
                    },
                  }),
                  jsx('button', {
                    type: 'button',
                    className: 'cgs_btn',
                    disabled: !canSubmit,
                    onClick: submit,
                    children: submitLabel,
                  }),
                  /*
                   * 上限旋钮：CLI 的 `--max-files`（explore）/ `--max-nodes`（context）。
                   * 宿主两个都收，客户端此前从不传——于是永远吃 CLI 默认（实测能到
                   * 7 个文件 / 八百来行，塞进一个 260px 的 <pre> 里滚不动）。只在吃
                   * 它们的这两档出现；空串 = 不传（走默认），非法值由 positiveIntText
                   * 归一成 undefined，不把改到一半的中间态发下去。
                   */
                  mode === 'name' ? null : jsxs('label', {
                    className: 'cgs_knob',
                    title: mode === 'text' ? t('summary.query.maxFilesTitle') : t('summary.query.maxNodesTitle'),
                    children: [
                      jsx('span', { children: mode === 'text' ? t('summary.query.maxFiles') : t('summary.query.maxNodes') }),
                      jsx('input', {
                        className: 'cgs_numInput',
                        type: 'number',
                        min: 1,
                        value: mode === 'text' ? maxFiles : maxNodes,
                        'aria-label': mode === 'text' ? t('summary.query.maxFiles') : t('summary.query.maxNodes'),
                        onChange: mode === 'text'
                          ? (event) => setMaxFiles(event.target.value)
                          : (event) => setMaxNodes(event.target.value),
                      }),
                    ],
                  }),
                ],
              }),
              // 「上下文」从卡片搬过来，光看标签分不出它吃什么输入，所以带一行说明；
              // 前两档的说明在结果区下面，不重复。
              mode === 'context'
                ? jsx('span', {
                  className: 'cgs_checkHint',
                  children: t('summary.query.contextHint'),
                })
                : null,
            ],
          }),
          mode === 'name' ? jsxs('div', {
            className: 'cgs_treeRoot',
            children: [
              hits.kind === 'loading'
                ? jsx('div', { className: 'cgs_empty', children: t('summary.query.searching') })
                : null,
              hits.kind === 'failed'
                ? jsx('div', { className: 'cgs_empty', children: t('summary.structure.loadFailed', { error: hits.error }) })
                : null,
              // 首屏 / 无结果都给带图标与说明的空态。此前首屏只有输入框 + 一行灰字，
              // 整页大面积留白，看起来像「面板没渲染出来」。
              hits.kind === 'idle'
                ? summaryEmpty(t('summary.query.idleTitle'), t('summary.query.placeholder'))
                : null,
              hits.kind === 'ready' && hits.items.length === 0
                ? summaryEmpty(t('summary.query.empty'), t('summary.query.hint'))
                : null,
              hits.kind === 'ready' && hits.items.length > 0
                ? jsx('div', {
                  className: 'cgs_surface',
                  children: hits.items.map((hit) => {
                    const node = hit?.node ?? {}
                    const name = String(node.name ?? '')
                    return jsxs('button', {
                      type: 'button',
                      className: 'cgs_hit',
                      title: String(node.filePath ?? ''),
                      onClick: () => showCallers(hit),
                      children: [
                        jsx('span', { className: 'cgs_hitName', children: name === '' ? '?' : name }),
                        jsx('span', {
                          className: 'cgs_hitPath',
                          children: String(node.filePath ?? '') + (node.startLine === undefined ? '' : ':' + String(node.startLine)),
                        }),
                        jsx('span', { className: 'cgs_hitKind', children: String(node.kind ?? '') }),
                      ],
                    }, String(node.id ?? name))
                  }),
                })
                : null,
              hits.kind === 'ready' && hits.items.length > 0
                ? jsx('p', { className: 'cgs_muted', children: t('summary.query.hint') })
                : null,
              callers.kind === 'loading'
                ? jsx('div', { className: 'cgs_empty', children: t('summary.query.callersLoading') })
                : null,
              callers.kind === 'failed'
                ? jsx('div', { className: 'cgs_empty', children: t('summary.structure.loadFailed', { error: callers.error }) })
                : null,
              callers.kind === 'ready'
                ? summarySection(t('summary.query.callers') + ' · ' + callers.name, callers.items.length === 0
                  ? jsx('p', { className: 'cgs_muted', children: t('summary.query.noCallers') })
                  : jsx('div', {
                    children: callers.items.slice(0, 20).map((item, index) => {
                      const node = item?.node ?? item ?? {}
                      const name = String(node.name ?? '')
                      const file = String(node.filePath ?? '')
                      return jsxs('div', {
                        className: 'cgs_hotRow',
                        children: [
                          jsx('span', { className: 'cgs_agentName', children: name === '' ? '?' : name }),
                          jsx('span', { className: 'cgs_agentPath', title: file, children: file }),
                        ],
                      }, String(node.id ?? name + '-' + String(index)))
                    }),
                  }), 'callers', t('summary.composition.units', { n: fmtNum(callers.items.length) }))
                : null,
            ],
          }) : mode === 'text' ? jsxs('div', {
            className: 'cgs_treeRoot',
            children: [
              explore.kind === 'loading'
                ? jsx('div', { className: 'cgs_empty', children: t('summary.query.searching') })
                : null,
              explore.kind === 'failed'
                ? jsx('div', { className: 'cgs_empty', children: t('summary.query.exploreFailed', { error: explore.error }) })
                : null,
              // 没命中时 CLI 只回一行 `No relevant code found …`：原样塞进 <pre> 就是
              // 「一个空框」，和面板坏了分不清。判据在 pure.js，正反都有真机输出兜着。
              explore.kind === 'ready'
                ? (queryOutputEmpty('explore', explore.output)
                  ? summaryEmpty(t('summary.query.noHitsTitle'), t('summary.query.noHitsHint'))
                  : jsx('pre', { className: 'cgs_pre', children: explore.output }))
                : summaryEmpty(t('summary.query.idleTitle'), t('summary.query.explainHint')),
            ],
          }) : mode === 'context' ? jsxs('div', {
            className: 'cgs_treeRoot',
            children: [
              context.kind === 'loading'
                ? jsx('div', { className: 'cgs_empty', children: t('summary.query.searching') })
                : null,
              context.kind === 'failed'
                ? jsx('div', { className: 'cgs_empty', children: t('summary.structure.loadFailed', { error: context.error }) })
                : null,
              // context 回的是 markdown 原文，与 explore 一样按等宽原样显示（不引 markdown
              // 渲染器）。没命中时只有 `## Code Context` + `**Query:** …` 两行，同样换成
              // 空态提示，避免「看起来像坏了」。
              context.kind === 'ready'
                ? (queryOutputEmpty('context', context.output)
                  ? summaryEmpty(t('summary.query.noHitsTitle'), t('summary.query.noHitsHint'))
                  : jsx('pre', { className: 'cgs_pre', children: context.output }))
                : summaryEmpty(t('summary.query.idleTitle'), t('summary.query.contextHint')),
            ],
          }) : null
        ],
      })
    }

    /** 维护页：索引健康 + 同步/重建/解锁/删除 + 原始 JSON。 */
    function SummaryMaintenance(props) {
      const [busy, setBusy] = React.useState('')
      const [result, setResult] = React.useState({ kind: 'idle' })
      const [showRaw, setShowRaw] = React.useState(false)
      const [confirming, setConfirming] = React.useState(false)
      // 「初始化索引」也是破坏性写入（会往用户项目里建 .codegraph/），同样两步确认。
      const [confirmInit, setConfirmInit] = React.useState(false)
      // 二次确认必须绑在「当时那个项目」上：左栏切项目不会卸载这个组件（固定 key），
      // 不清掉的话确认条会留在新项目的页面上，点下去删的就成了新项目的索引。
      React.useEffect(() => {
        setConfirming(false)
        setConfirmInit(false)
      }, [props.projectPath])
      // 项目名与描述都可以手改；这里管名字的草稿。
      const [nameDraft, setNameDraft] = React.useState(String(props.name ?? ''))
      React.useEffect(() => { setNameDraft(String(props.name ?? '')) }, [props.name])
      const status = props.status ?? {}
      const pending = status.pendingChanges && typeof status.pendingChanges === 'object' ? status.pendingChanges : {}
      const index = status.index && typeof status.index === 'object' ? status.index : {}
      /**
       * 未索引的项目：这里是**唯一**的「起点」动作。
       *
       * 判据与卡片一致：用 `/status?path=<本项目>` 的 `initialized === false`，
       * 不能用项目列表里的 indexed（那个是祖先口径，monorepo 子目录会误判）。
       */
      const unindexed = status.initialized === false
      /*
       * 主按钮**由索引状态决定**——这才是「现在该点哪个」的答案：
       *   - state 为空或 'complete' → 「同步」（增量、秒级，日常动作）；
       *   - 其它（stale / building / 未知中间态）→ 「重建索引」（CLI 明说只有它能修好过期）。
       * 此前四个按钮等权，用户只能自己判断。
       */
      const indexState = String(index.state ?? '')
      const primaryAction = indexState === '' || indexState === 'complete' ? 'sync' : 'reindex'

      /** 取消进行中的 sync / index / init（长任务在汇总页也不能只有「关掉页面」一条退路）。 */
      const cancelRun = () => {
        if (props.projectPath === '') return
        api('/api/dsh-codegraph/cancel', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: props.projectPath }),
        })
          .then(() => setResult({ kind: 'ok', text: t('summary.maintenance.cancelSent') }))
          .catch((error) => setResult({
            kind: 'failed',
            text: t('summary.maintenance.error', { error: summaryErrorText(error) }),
          }))
      }

      /** 初始化索引：第一次点击只进入红色确认态，第二次才真的写盘（与卡片同一步径）。 */
      const runInit = () => {
        if (!confirmInit) {
          setConfirmInit(true)
          setResult({ kind: 'idle' })
          return
        }
        setConfirmInit(false)
        run('init', props.projectPath)
      }

      const run = (action, path) => {
        setBusy(action)
        setResult({ kind: 'idle' })
        api('/api/dsh-codegraph/' + action, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path }),
        })
          .then(() => {
            setResult({ kind: 'ok', text: t('summary.maintenance.done') })
            if (typeof props.onRefresh === 'function') props.onRefresh()
          })
          .catch((error) => setResult({
            kind: 'failed',
            text: t('summary.maintenance.error', { error: summaryErrorText(error) }),
          }))
          .finally(() => setBusy(''))
      }

      /*
       * 维护页的日期只到分钟（YYYY-MM-DD HH:mm）。`toLocaleString()` 会给出
       * "9/15/2026, 10:21:26 AM"——在 4 列的数据格里被省略号截成 "9/15/2026, 10:21:2…"，
       * 秒和 AM/PM 本来也没人看。概览页的「上次索引」仍用完整时间（那里空间够）。
       */
      const stamp = (value) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
        const date = new Date(value)
        const pad = (n) => String(n).padStart(2, '0')
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
          + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
      }

      /*
       * 两组数据分开排：**规模**（文件 / 定义 / 关系 / 语言）一行，**状态**（待同步 / 解析失败 /
       * 索引状态 / 上次索引）一行。8 个格子塞进同一张网格时，最后一行的 1~2 张卡会孤零零地
       * 占一行（实测：上次索引单独一行）；分组后两行各自 auto-fit，行数固定、宽度自适应。
       */
      const sizeCells = [
        [t('summary.files'), fmtNum(status.fileCount)],
        [t('summary.definitions'), fmtNum(status.nodeCount)],
        [t('summary.relations'), fmtNum(status.edgeCount)],
        [t('summary.structure.languagesShort'), String(Array.isArray(status.languages) ? status.languages.length : 0)],
      ]
      const stateCells = [
        // 未索引的项目没有 pendingChanges：拼出来会是「+— ~— —」，读起来像坏数据。
        [t('summary.maintenance.pending'), unindexed
          ? '—'
          : '+' + fmtNum(pending.added) + ' ~' + fmtNum(pending.modified) + ' -' + fmtNum(pending.removed)],
        // 与概览同一判据：CLI 不给这个字段时整格不渲染，避免「永远显示 0」的假指标。
        ...(typeof index.filesWithParseErrors === 'number'
          ? [[t('summary.maintenance.parseErrors'), fmtNum(index.filesWithParseErrors)]]
          : []),
        [t('summary.maintenance.state'), String(index.state ?? '—')],
        [t('summary.maintenance.lastIndexed'), stamp(Date.parse(String(status.lastIndexed ?? '')))],
      ]
      const statCards = (cells) => jsx('div', {
        className: 'cgs_stats',
        children: cells.map(([label, value]) => jsxs('div', {
          className: 'cgs_metric',
          children: [
            jsx('div', { className: 'cgs_metricLabel', children: label }),
            jsx('div', { className: 'cgs_metricValue', children: value }),
          ],
        }, label)),
      })

      return jsxs('div', {
        className: 'cgs_treeRoot',
        children: [
          // 指标条：8 个格子走同一套 .cgs_metric（标签在上、数字在下、等宽数字）。
          // 原先用 .cgs_featureGrid + .cgs_featureCard（flex + flex:1），6 个格子会折成
          // 「4 + 2 拉伸」的两行，最后那格比上面宽一倍。
          statCards(sizeCells),
          statCards(stateCells),
          // 项目名：只改显示名，不动路径与索引。包成一张带标题的卡片，
          // 与下面的「索引操作」分开——前者改的是展示，后者动的是索引文件。
          summarySection(t('summary.rename'), jsxs('div', {
            className: 'cgs_stack',
            children: [
              jsxs('div', {
                className: 'cgs_settingHead',
                children: [
                  jsx('input', {
                    className: 'cgs_search',
                    type: 'text',
                    value: nameDraft,
                    maxLength: 60,
                    'aria-label': t('summary.rename'),
                    onChange: (event) => setNameDraft(event.target.value),
                    onKeyDown: (event) => {
                      if (event.key === 'Enter') props.onRename(nameDraft)
                    },
                  }),
                  jsx('button', {
                    type: 'button',
                    className: 'cgs_footBtn',
                    onClick: () => props.onRename(nameDraft),
                    children: t('summary.save'),
                  }),
                  jsx('button', {
                    type: 'button',
                    className: 'cgs_footBtn',
                    onClick: () => {
                      setNameDraft('')
                      props.onRename('')
                    },
                    children: t('summary.resetName'),
                  }),
                ],
              }),
              jsx('span', { className: 'cgs_checkHint', children: t('summary.renameHint') }),
            ],
          }), 'rename'),
          // 索引操作：三枚中性按钮 + 右侧危险槽（删除索引）。
          // 删除索引在**确认之前**就该是红色：原先它和「同步」长得一样，点下去才发现是不可逆的。
          summarySection(t('summary.maintenance.ops'), jsxs('div', {
            className: 'cgs_stack',
            children: [
              // ── 未索引：只留一条路 ──
              // 未索引时 sync / 重建 / 清理锁全是死路（CLI 回 "Run codegraph init first"），
              // 一起摆出来只会让人以为「点哪个都能试试」。这里只给初始化，并说清代价。
              unindexed
                ? jsxs(React.Fragment, {
                  children: [
                    jsx('p', { className: 'cgs_muted', children: t('summary.maintenance.initHint') }),
                    jsxs('div', {
                      className: 'cgs_opsGroup',
                      children: [
                        jsx('span', { className: 'cgs_opsLabel', children: t('summary.maintenance.rowDaily') }),
                        jsx('button', {
                          type: 'button',
                          className: confirmInit ? 'cgs_btnDanger' : 'cgs_btn',
                          disabled: busy !== '',
                          title: t('summary.maintenance.initTitle'),
                          onClick: runInit,
                          children: busy === 'init'
                            ? t('summary.maintenance.running')
                            : (confirmInit ? t('summary.maintenance.initConfirm') : t('summary.maintenance.init')),
                        }),
                        busy === 'init'
                          ? jsx('button', {
                            type: 'button',
                            className: 'cgs_footBtn',
                            onClick: cancelRun,
                            children: t('summary.maintenance.cancel'),
                          })
                          : null,
                      ],
                    }),
                  ],
                })
                : jsxs(React.Fragment, {
                  children: [
                    // ── 日常：同步 / 重建索引 ──
                    // 主按钮由状态决定（见 primaryAction）：complete → 同步；stale / building → 重建。
                    jsxs('div', {
                      className: 'cgs_opsGroup',
                      children: [
                        jsx('span', { className: 'cgs_opsLabel', children: t('summary.maintenance.rowDaily') }),
                        jsx('button', {
                          type: 'button',
                          className: primaryAction === 'sync' ? 'cgs_btn' : 'cgs_footBtn',
                          disabled: busy !== '',
                          onClick: () => run('sync', props.projectPath),
                          children: busy === 'sync' ? t('summary.maintenance.running') : t('summary.maintenance.sync'),
                        }),
                        jsx('button', {
                          type: 'button',
                          className: primaryAction === 'reindex' ? 'cgs_btn' : 'cgs_footBtn',
                          disabled: busy !== '',
                          onClick: () => run('index', props.projectPath),
                          children: busy === 'index' ? t('summary.maintenance.running') : t('summary.maintenance.reindex'),
                        }),
                        // 取消：重建可能跑十分钟，这条退路必须挨着它要停的那个按钮。
                        (busy === 'sync' || busy === 'index')
                          ? jsx('button', {
                            type: 'button',
                            className: 'cgs_footBtn',
                            onClick: cancelRun,
                            children: t('summary.maintenance.cancel'),
                          })
                          : null,
                        jsx('span', {
                          className: 'cgs_opsHint',
                          children: primaryAction === 'sync'
                            ? t('summary.maintenance.syncHint')
                            : t('summary.maintenance.reindexHint'),
                        }),
                      ],
                    }),
                    // ── 排障：清理锁 ──
                    jsxs('div', {
                      className: 'cgs_opsGroup',
                      children: [
                        jsx('span', { className: 'cgs_opsLabel', children: t('summary.maintenance.rowTrouble') }),
                        jsx('button', {
                          type: 'button',
                          className: 'cgs_footBtn',
                          disabled: busy !== '',
                          onClick: () => run('unlock', props.projectPath),
                          children: busy === 'unlock' ? t('summary.maintenance.running') : t('summary.maintenance.unlock'),
                        }),
                        jsx('span', { className: 'cgs_opsHint', children: t('summary.maintenance.unlockHint') }),
                      ],
                    }),
                    // ── 危险：删除索引（单独一行，与上面两行之间一条通栏发丝线）──
                    jsx('div', { className: 'cgs_opsRule' }),
                    jsxs('div', {
                      className: 'cgs_dangerRow',
                      children: [
                        confirming
                          ? jsx('p', {
                            className: 'cgs_msgErr',
                            // 文案必须点名具体项目：只说「这个项目」时，用户看不出确认的是哪一个。
                            children: t('summary.maintenance.confirmUninit', {
                              name: String(props.name || props.projectPath || ''),
                            }),
                          })
                          : null,
                        jsxs('div', {
                          className: 'cgs_opsGroup',
                          children: [
                            jsx('span', { className: 'cgs_opsLabel', children: t('summary.maintenance.rowDanger') }),
                            confirming
                              ? jsx('button', {
                                type: 'button',
                                className: 'cgs_btnDanger',
                                disabled: busy !== '',
                                onClick: () => {
                                  setConfirming(false)
                                  run('uninit', props.projectPath)
                                },
                                children: t('summary.confirm'),
                              })
                              : jsx('button', {
                                type: 'button',
                                className: 'cgs_btnDanger',
                                disabled: busy !== '',
                                onClick: () => setConfirming(true),
                                children: t('summary.maintenance.uninit'),
                              }),
                            confirming
                              ? jsx('button', {
                                type: 'button',
                                className: 'cgs_footBtn',
                                onClick: () => setConfirming(false),
                                children: t('summary.cancel'),
                              })
                              : jsx('span', { className: 'cgs_opsHint', children: t('summary.maintenance.uninitHint') }),
                          ],
                        }),
                      ],
                    }),
                  ],
                }),
              result.kind === 'idle'
                ? null
                : jsx('p', {
                  className: result.kind === 'ok' ? 'cgs_msgOk' : 'cgs_msgErr',
                  children: result.text,
                }),
            ],
          }), 'ops'),
          // 原始 JSON：**整行可点的抽屉头** + 会转的箭头，展开后是等宽代码块。
          // 此前是「标题 + 一枚描边按钮（展开）」：按钮既像页签、又和标题分家，
          // 在窄栏里还会被挤到第二行（用户反馈「这个按钮不好看」）。
          jsxs('div', {
            className: 'cgs_surface cgs_surfacePad',
            children: [
              jsxs('button', {
                type: 'button',
                className: 'cgs_disclosure',
                'aria-expanded': showRaw,
                onClick: () => setShowRaw((value) => !value),
                children: [
                  jsx('span', { className: 'cgs_sectionTitle', children: t('summary.maintenance.raw') }),
                  jsx('span', {
                    className: 'cgs_disclosureLabel',
                    children: showRaw ? t('summary.maintenance.hideRaw') : t('summary.maintenance.showRaw'),
                  }),
                  jsx('span', {
                    className: 'cgs_disclosureArrow',
                    children: jsx('svg', {
                      width: 14,
                      height: 14,
                      viewBox: '0 0 24 24',
                      fill: 'none',
                      stroke: 'currentColor',
                      strokeWidth: 1.8,
                      strokeLinecap: 'round',
                      strokeLinejoin: 'round',
                      'aria-hidden': 'true',
                      children: jsx('path', { d: 'M9 6l6 6-6 6' }),
                    }),
                  }),
                ],
              }),
              showRaw
                ? jsx('pre', { className: 'cgs_pre', children: JSON.stringify(status, null, 2) })
                : null,
            ],
          }),
        ],
      })
    }

    /** 全局设置里的一行：复选框 + 标签 + 一句说明。 */
    function summaryCheck(id, label, hint, checked, disabled, onToggle) {
      return jsxs('div', {
        className: 'cgs_settingRow',
        children: [
          jsx('input', {
            id,
            className: 'cgs_checkboxInput',
            type: 'checkbox',
            checked: checked === true,
            disabled: disabled === true,
            onChange: (event) => onToggle(event.target.checked),
          }),
          jsxs('label', {
            className: 'cgs_checkText',
            htmlFor: id,
            children: [
              jsx('span', { className: 'cgs_checkLabel', children: label }),
              jsx('span', { className: 'cgs_checkHint', children: hint }),
            ],
          }),
        ],
      }, id)
    }

    /**
     * 「MCP 常驻子进程上限」的输入控件。
     *
     * 用本地 draft 而不是受控直连：每敲一个数字就发一次 POST 会把设置写成中间值
     * （想输 12，先写了 1）。失焦 / 回车时才提交。
     */
    function SummaryMaxProcs(props) {
      // 未设置（-1）时框里显示**具体数字**（本机推荐值的一半）——这不是占位符：
      // 用户看到的 8 就是当前真正生效的值，不需要理解「自动 / 负数」这回事。
      const shown = props.configured >= 0 ? props.configured : props.effective
      const [draft, setDraft] = React.useState(String(shown))
      // 外部值变了（保存后刷新、别处改过）要同步回来，否则输入框停在旧数字。
      React.useEffect(() => { setDraft(String(shown)) }, [shown])
      const commit = () => {
        const parsed = Number(draft)
        if (Number.isInteger(parsed) && parsed >= 0) {
          if (parsed !== shown) props.onCommit(parsed)
          return
        }
        // 非法输入（空 / 小数 / 负数）直接回到当前值，不把垃圾写进配置。
        setDraft(String(shown))
      }
      return jsxs('div', {
        className: 'cgs_numberRow',
        children: [
          // 标签与输入框同一行——输入框紧跟标签，不推到行尾。
          jsxs('div', {
            className: 'cgs_settingHead',
            children: [
              jsx('span', { className: 'cgs_checkLabel', children: t('summary.maxProcs') }),
              jsx('input', {
                className: 'cgs_numInput',
                type: 'number',
                min: 0,
                max: 16,
                value: draft,
                'aria-label': t('summary.maxProcs'),
                onChange: (event) => setDraft(event.target.value),
                onBlur: commit,
                onKeyDown: (event) => {
                  if (event.key === 'Enter') commit()
                },
              }),
            ],
          }),
          jsx('span', { className: 'cgs_checkHint', children: t('summary.maxProcsHint') }),
          jsx('span', {
            className: 'cgs_checkHint',
            children: t('summary.maxProcsRecommend', {
              cpu: fmtNum(props.cpuCount),
              // MB → GB，保留 1 位小数
              mem: (Math.round(props.freeMemMB / 102.4) / 10).toFixed(1),
              rec: fmtNum(props.recommended),
              def: fmtNum(props.defaultValue),
            }),
          }),
          jsx('span', {
            className: 'cgs_checkHint',
            // 这里只报**上限**。运行中的进程数属于「项目」视角，放在概览页的
            // 「进程情况」里按项目显示——全局设置里报合计会让人以为插件自己占了几个。
            children: props.effective === 0
              ? t('summary.maxProcsOnDemand')
              : t('summary.maxProcsEffective', { n: fmtNum(props.effective) }),
          }),
        ],
      }, 'maxProcs')
    }

    /**
     * 「空闲回收时间」输入控件。
     *
     * 0 = 关闭回收；否则不低于 30 分钟。低于 30 时反复 spawn + 握手比常驻更费时间，
     * 所以下限是硬约束而不是建议。
     */
    function SummaryIdleRecycle(props) {
      const shown = props.value
      const [draft, setDraft] = React.useState(String(shown))
      React.useEffect(() => { setDraft(String(shown)) }, [shown])
      const commit = () => {
        const parsed = Number(draft)
        if (Number.isInteger(parsed) && (parsed === 0 || parsed >= 30)) {
          if (parsed !== shown) props.onCommit(parsed)
          return
        }
        // 非法值（空 / 小数 / 1~29）回到当前值，不把坏数字写进配置。
        setDraft(String(shown))
      }
      return jsxs('div', {
        className: 'cgs_numberRow',
        children: [
          jsxs('div', {
            className: 'cgs_settingHead',
            children: [
              jsx('span', { className: 'cgs_checkLabel', children: t('summary.idleRecycle') }),
              jsx('input', {
                className: 'cgs_numInput',
                type: 'number',
                min: 0,
                step: 30,
                value: draft,
                'aria-label': t('summary.idleRecycle'),
                onChange: (event) => setDraft(event.target.value),
                onBlur: commit,
                onKeyDown: (event) => {
                  if (event.key === 'Enter') commit()
                },
              }),
            ],
          }),
          jsx('span', { className: 'cgs_checkHint', children: t('summary.idleRecycleHint') }),
          jsx('span', {
            className: 'cgs_checkHint',
            children: t('summary.idleRecycleValue', { n: fmtNum(shown) }),
          }),
        ],
      }, 'idleRecycle')
    }

    /**
     * 会话显示名。
     *
     * 会话标题**不在 SessionHeader 里**（那里只有 id / cwd / createdAt），侧栏显示的名字
     * 来自客户端 sessions store 的列表行。所以这里按 id 去快照里查；查不到就退回 id 的
     * 短号——宁可显示 `7fb4579a…` 也不要空着或显示「未命名」。
     */
    const sessionTitleOf = (id) => {
      try {
        const snapshot = sessionsService?.list?.getSnapshot?.()
        const row = snapshot?.byId?.[id]
        const title = row?.title ?? row?.name
        return typeof title === 'string' && title.trim() !== '' ? title.trim() : ''
      } catch {
        return ''
      }
    }

    /** 会话 id 的短号（标题拿不到时的兜底）。 */
    const shortSessionId = (id) => {
      const text = String(id ?? '')
      return text.startsWith('session-') ? text.slice(8, 16) : text.slice(0, 8)
    }

    /**
     * 毫秒时间戳 → 本地时间字符串。
     *
     * 不能直接用 `fmtTime`：它的入参约定是 **ISO 字符串**，遇到 number 会原样回
     * `'—'`（见 pure.js 的注释——那是为「CLI 换了日期格式要原样透出」设计的）。
     * `cliProbeAt` 恰好是毫秒数，早先直接喂给 fmtTime 的结果就是「上次探测：—」
     * 永远不更新，看起来像按钮没反应。
     */
    const fmtEpoch = (value) => (typeof value === 'number' && Number.isFinite(value)
      ? new Date(value).toLocaleString()
      : '—')

    /**
     * 全局设置页：默认项目 / Agent 集成（4 项）/ 运行状况（CLI + 采纳率 + 诊断包）。
     *
     * 只放**跨项目**的东西。按项目生效的能力（同步 / 重建 / 解锁 / 撤销、搜索、探索、上下文）
     * 属于「维护」「查询」页签——放进这里会让人误以为改一次就作用于所有项目。
     */
    function summarySettings(state, diagnoseState, handlers) {
      if (state.kind === 'idle' || state.kind === 'loading') {
        return jsx('div', { className: 'cgs_empty', children: t('summary.loading') })
      }
      if (state.kind === 'failed') {
        return jsx('div', { className: 'cgs_empty', children: t('summary.loadFailed', { error: state.error }) })
      }
      const data = state.data ?? {}
      const perAgent = data.effectiveMcpScope === 'per-agent'
      // 采纳率：取「已索引项目」那一组的窄口径（discoveryRate 才是该看的数，见
      // AdoptionSummary 的注释；宽口径被 read 调用稀释到 2% 量级，没有参考价值）。
      const indexedGroup = (state.metrics && state.metrics.grouped && state.metrics.grouped.indexed) || {}
      const rateText = typeof indexedGroup.discoveryRate === 'number'
        ? t('summary.adoptionValue', {
          rate: Math.round(indexedGroup.discoveryRate * 100) + '%',
          used: fmtNum(indexedGroup.codegraph ?? 0),
          total: fmtNum(indexedGroup.discoveryTotal ?? 0),
        })
        : t('summary.adoptionNone')

      return jsxs(React.Fragment, {
        children: [
          jsx('p', { className: 'cgs_muted', children: t('summary.settingsHint') }),
          summarySection(t('summary.defaultProject'), jsxs('div', {
            children: [
              jsx('p', {
                className: 'cgs_kv',
                children: jsx('span', {
                  className: 'cgs_kvValue',
                  title: String(data.defaultPath ?? ''),
                  children: String(data.defaultPath ?? '—'),
                }),
              }),
              jsx('p', { className: 'cgs_checkHint', children: t('summary.defaultProjectHint') }),
              jsx('div', {
                className: 'cgs_foot',
                children: jsx('button', {
                  type: 'button',
                  className: 'cgs_footBtn',
                  onClick: handlers.setDefault,
                  children: t('summary.setDefault'),
                }),
              }),
            ],
          }), 'defaultProject'),
          summarySection(t('summary.agentSection'), jsxs('div', {
            children: [
              summaryCheck('cgs-follow', t('summary.checkFollow'), t('summary.checkFollowHint'),
                data.followSession, false, (value) => handlers.patch({ followSession: value })),
              summaryCheck('cgs-announce', t('summary.checkAnnounce'), t('summary.checkAnnounceHint'),
                data.announceToAgent, false, (value) => handlers.patch({ announceToAgent: value })),
              summaryCheck('cgs-guidance', t('summary.checkGuidance'), t('summary.checkGuidanceHint'),
                data.usageGuidance, false, (value) => handlers.patch({ usageGuidance: value })),
              summaryCheck('cgs-peragent', t('summary.checkPerAgent'), t('summary.checkPerAgentHint'),
                perAgent, false, (value) => handlers.patch({ mcpScope: value ? 'per-agent' : 'managed' })),
              jsx(SummaryMaxProcs, {
                configured: typeof data.maxMcpProcessesConfigured === 'number' ? data.maxMcpProcessesConfigured : 0,
                effective: Number(data.maxMcpProcesses ?? 0),
                recommended: Number(data.recommendedMaxMcpProcesses ?? 1),
                defaultValue: Math.max(1, Math.floor(Number(data.recommendedMaxMcpProcesses ?? 1) / 2)),
                cpuCount: Number(data.hostCpuCount ?? 0),
                freeMemMB: Number(data.hostFreeMemMB ?? 0),
                onCommit: (value) => handlers.patch({ maxMcpProcesses: value }),
              }, 'maxProcs'),
              jsx(SummaryIdleRecycle, {
                value: typeof data.idleRecycleMinutes === 'number' ? data.idleRecycleMinutes : 0,
                onCommit: (value) => handlers.patch({ idleRecycleMinutes: value }),
              }, 'idleRecycle'),
            ],
          }), 'agent'),
          summarySection(t('summary.runtimeSection'), jsxs('div', {
            children: [
              jsx('p', {
                className: data.cliAvailable === true ? 'cgs_msgOk' : 'cgs_msgErr',
                children: data.cliAvailable === true ? t('summary.cliOk') : t('summary.cliBad'),
              }),
              data.cliAvailable !== true && data.cliProbeError !== undefined
                ? jsx('p', { className: 'cgs_checkHint', children: String(data.cliProbeError) })
                : null,
              jsx('p', { className: 'cgs_checkHint', children: t('summary.cliProbeAt', { time: fmtEpoch(data.cliProbeAt) }) }),
              jsxs('div', {
                className: 'cgs_foot',
                children: [
                  jsx('button', {
                    type: 'button',
                    className: 'cgs_footBtn',
                    disabled: handlers.probing === true,
                    onClick: handlers.reprobe,
                    children: handlers.probing === true ? t('summary.probing') : t('summary.reprobe'),
                  }),
                  // 探测结果就地显示在这一行——它属于这个动作，摆到整页底部没人看得见。
                  handlers.probeMessage === undefined
                    ? null
                    : jsx('span', {
                      className: handlers.probeMessage.ok === true ? 'cgs_msgOk' : 'cgs_msgErr',
                      children: handlers.probeMessage.text,
                    }),
                ],
              }),
            ],
          }), 'runtime'),
          summarySection(t('summary.adoption'), jsxs('div', {
            children: [
              jsx('p', { className: 'cgs_text', children: rateText }),
              jsx('p', { className: 'cgs_checkHint', children: t('summary.adoptionHint') }),
            ],
          }), 'adoption'),
          summarySection(t('summary.diagnose'), jsxs('div', {
            children: [
              jsx('div', {
                className: 'cgs_foot',
                children: jsx('button', {
                  type: 'button',
                  className: 'cgs_footBtn',
                  onClick: handlers.diagnose,
                  children: diagnoseState.kind === 'ready' ? t('summary.diagnoseHide') : t('summary.diagnose'),
                }),
              }),
              diagnoseState.kind === 'loading'
                ? jsx('p', { className: 'cgs_muted', children: t('summary.loading') })
                : null,
              diagnoseState.kind === 'failed'
                ? jsx('p', { className: 'cgs_msgErr', children: t('summary.loadFailed', { error: diagnoseState.error }) })
                : null,
              diagnoseState.kind === 'ready'
                ? jsx('pre', { className: 'cgs_pre', children: String(diagnoseState.report ?? '') })
                : null,
            ],
          }), 'diagnose'),
          handlers.message === undefined
            ? null
            : jsx('p', { className: handlers.message.ok === true ? 'cgs_msgOk' : 'cgs_msgErr', children: handlers.message.text }),
        ],
      })
    }

    /**
     * 「项目汇总」整页：左栏项目名单 + 右栏六页签。
     *
     * 本期只实现「概览」：其余五页给「还在建」占位，而不是假数据——定稿的原则是
     * 「不假装全懂」，宁可显式留白，也不拿估算值糊上去。
     */
    function CodegraphSummaryPage() {
      const [listState, setListState] = React.useState({ kind: 'loading' })
      const [selectedPath, setSelectedPath] = React.useState('')
      const [query, setQuery] = React.useState('')
      // 标题右侧「显示/全部」面板是否展开（浮层，不参与布局）。
      const [showVisibility, setShowVisibility] = React.useState(false)
      // 可见性面板里的搜索词：50 个项目逐个勾太费眼，按名字/路径过一遍再勾。
      const [visQuery, setVisQuery] = React.useState('')
      const visibilityChipRef = React.useRef(null)
      const visibilityPanelRef = React.useRef(null)
      // 点面板外面就收起（作用域判定写在同一处理器里——client-lint 检查三的口径）。
      React.useEffect(() => {
        if (!showVisibility) return undefined
        const onDocumentClick = (event) => {
          const target = event.target
          if (target === null || target === undefined) return
          if (visibilityPanelRef.current !== null && visibilityPanelRef.current.contains(target)) return
          if (visibilityChipRef.current !== null && visibilityChipRef.current.contains(target)) return
          setShowVisibility(false)
        }
        document.addEventListener('click', onDocumentClick)
        return () => document.removeEventListener('click', onDocumentClick)
      }, [showVisibility])
      const [tab, setTab] = React.useState('overview')
      const [detailState, setDetailState] = React.useState({ kind: 'idle' })
      // 维护页做完 sync/index 之后要重拉一次 status。
      const [statusReload, setStatusReload] = React.useState(0)
      // 「重新生成描述」的进行态：按钮禁用 + 失败原因就地显示。
      const [regenerateState, setRegenerateState] = React.useState({ kind: 'idle' })
      // 手动编辑「这个项目在做什么」。
      const [editingSummary, setEditingSummary] = React.useState(false)
      const [summaryDraft, setSummaryDraft] = React.useState('')
      // 进程情况：本项目有几个常驻 MCP 子进程 + 关闭前的二次确认。
      const [processState, setProcessState] = React.useState({ kind: 'idle' })
      const [confirmClose, setConfirmClose] = React.useState(false)
      const [closeMessage, setCloseMessage] = React.useState(undefined)
      const [closing, setClosing] = React.useState(false)
      const [processReload, setProcessReload] = React.useState(0)
      // 页头「初始化索引」的三态：idle → confirm（红色确认态）→ running。
      const [initState, setInitState] = React.useState('idle')
      const [initMessage, setInitMessage] = React.useState(undefined)
      // 正在等待二次确认的单个进程（会话 id）；'' = 没有。
      const [pendingAgentId, setPendingAgentId] = React.useState('')
      // CLI 探测的进行态与结果：就地显示在「运行状况」卡里，不共用页面底部的全局消息。
      const [probeMessage, setProbeMessage] = React.useState(undefined)
      const [probing, setProbing] = React.useState(false)
      // 全局设置页与它自己的数据（一处 GET 拿全量开关状态，见 /default-path 的注释）。
      const [showSettings, setShowSettings] = React.useState(false)
      // 全局设置内部的两级：'root' 是设置首页，'visibility' 是单独的项目可见性页。
      const [globalState, setGlobalState] = React.useState({ kind: 'idle' })
      const [diagnoseState, setDiagnoseState] = React.useState({ kind: 'idle' })
      const [message, setMessage] = React.useState(undefined)

      /*
       * 切项目时清掉「绑在上一个项目上」的临时态。
       *
       * 这些是**页面级** state（选项目只换 props、不卸载组件），所以不清的话：
       *   - A 上点了「删除索引」（进入二次确认）→ 切到 B → 确认条还在，点下去删的是 B；
       *   - A 上点了「编辑描述」→ 切到 B → textarea 仍是 A 的文本，保存写进 B；
       *   - A 上等着关某个进程 → 切到 B → 确认关的是 B 的进程。
       * 复位点是「选中的项目变了」，与渲染时机无关。
       */
      React.useEffect(() => {
        setEditingSummary(false)
        setSummaryDraft('')
        setRegenerateState({ kind: 'idle' })
        setConfirmClose(false)
        setPendingAgentId('')
        setCloseMessage(undefined)
        // 「确认初始化」也跟着项目走：在 A 上点成确认态、切到 B，那一下不能建到 B 上。
        setInitState('idle')
        setInitMessage(undefined)
      }, [selectedPath])

      React.useEffect(() => {
        ensureStyle()
        return () => releaseStyle()
      }, [])

      const loadList = React.useCallback(() => {
        // 刷新时别先卸成 loading：可见性面板挂在 ready 上，卸掉重挂滚动位置就归零了
        // （勾选完「抖动滚回顶部」实测）。已有数据就留着原样，只补第一次加载的 loading。
        setListState((prev) => (prev.kind === 'ready' ? prev : { kind: 'loading' }))
        api('/api/dsh-codegraph/summary/list')
          .then((data) => setListState({
            kind: 'ready',
            projects: Array.isArray(data.projects) ? data.projects : [],
            effectivePath: String(data.effectivePath ?? ''),
          }))
          .catch((error) => setListState({ kind: 'failed', error: summaryErrorText(error) }))
      }, [])

      React.useEffect(() => { loadList() }, [loadList])

      /**
       * 页头「初始化索引」的快捷入口（2026-12：用户反馈「对没初始化的项目做初始化不够快捷」）。
       *
       * 之前只能：左栏选项目 → 切到「维护」页签 → 点初始化 → 再点确认。可**未索引的项目
       * 在维护页里其它动作全是死路**（sync / index 都要求先 init），那个页签本身对
       * 「只是想把项目跑起来」的人是多余的一步。
       *
       * 现在按钮在页头：**任何页签**都看得见，选完项目就能点。仍然是两步——第一步只把
       * 按钮变成红色确认态（这一步不写盘），第二步才真的跑 `codegraph init`。
       */
      const quickInit = () => {
        if (selectedPath === '') return
        if (initState === 'idle') {
          setInitMessage(undefined)
          setInitState('confirm')
          return
        }
        if (initState !== 'confirm') return
        setInitState('running')
        setInitMessage(undefined)
        api('/api/dsh-codegraph/init', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: selectedPath }),
        })
          .then(() => {
            setInitState('idle')
            setInitMessage({ ok: true, text: t('summary.maintenance.done') })
            // 列表里的圆点/徽标要跟着变绿，状态卡也要从「未索引」翻成「已索引」。
            loadList()
            setStatusReload((count) => count + 1)
          })
          .catch((error) => {
            setInitState('idle')
            setInitMessage({ ok: false, text: t('summary.maintenance.error', { error: summaryErrorText(error) }) })
          })
      }

      /** 手动让 AI 重写当前项目的描述（绕过「正在开发」与 24 小时间隔两道闸）。 */      const regenerateSummary = () => {
        if (selectedPath === '') return
        setRegenerateState({ kind: 'running' })
        api('/api/dsh-codegraph/summary/generate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: selectedPath }),
        })
          .then(() => {
            setRegenerateState({ kind: 'idle' })
            loadList()
          })
          .catch((error) => setRegenerateState({ kind: 'failed', error: summaryErrorText(error) }))
      }

      /**
       * 全局设置页的数据：`/default-path` 一处给全量开关状态，`/metrics` 给采纳率。
       * 两个都是只读，并行取。
       */
      const loadGlobal = React.useCallback(() => {
        setGlobalState({ kind: 'loading' })
        Promise.all([
          api('/api/dsh-codegraph/default-path'),
          api('/api/dsh-codegraph/metrics'),
        ])
          .then(([data, metrics]) => setGlobalState({
            kind: 'ready',
            data,
            metrics,
          }))
          .catch((error) => setGlobalState({ kind: 'failed', error: summaryErrorText(error) }))
      }, [])

      /**
       * 列表项级显示/隐藏。隐藏当前选中的项目时顺手清掉选中——否则右栏会停在一个
       * 已经从名单里消失的项目上，用户想切走都不知道点哪。
       */
      const toggleVisibility = (path, hidden) => {
        setMessage(undefined)
        api('/api/dsh-codegraph/summary/visibility', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path, hidden }),
        })
          .then((data) => {
            if (hidden === true && selectedPath === path) setSelectedPath('')
            // 接口已回整张名单，直接用它：不再二次拉取，也就没有「loading → 重挂 → 滚动归零」那一下抖动
            if (Array.isArray(data.projects)) {
              setListState((prev) => (prev.kind === 'ready'
                ? { kind: 'ready', projects: data.projects, effectivePath: prev.effectivePath }
                : { kind: 'ready', projects: data.projects, effectivePath: '' }))
            } else {
              loadList()
            }
            if (showSettings) loadGlobal()
          })
          .catch((error) => setMessage({ ok: false, text: t('summary.saveFailed', { error: summaryErrorText(error) }) }))
      }

      const openSettings = () => {
        setShowSettings(true)
        setMessage(undefined)
        setDiagnoseState({ kind: 'idle' })
        loadGlobal()
      }

      /** 写操作的统一收口：成功刷新全局数据并给一句反馈，失败把原因原样显示。 */
      const postGlobal = (path, body, okText) => {
        setMessage(undefined)
        api(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
          .then(() => {
            setMessage({ ok: true, text: okText })
            loadGlobal()
          })
          .catch((error) => setMessage({ ok: false, text: t('summary.saveFailed', { error: summaryErrorText(error) }) }))
      }

      const settingsHandlers = {
        patch: (patch) => postGlobal('/api/dsh-codegraph/settings', patch, t('summary.saved')),
        setDefault: () => {
          // 默认项目就是「当前选中的那个」——设置页里没有第二个选择器，避免两处不同步。
          if (selectedPath === '') return
          postGlobal('/api/dsh-codegraph/default-path', { path: selectedPath }, t('summary.defaultSet'))
        },
        // 箭头包裹而不是直接引用：`reprobeCli` 定义在本对象之后，直接写 `reprobe: reprobeCli`
        // 会在对象求值时触发 TDZ（Cannot access 'reprobeCli' before initialization），
        // 整个页面渲染抛错 → 面板打不开。
        reprobe: () => reprobeCli(),
        probing,
        probeMessage,
        toggleVisibility,
        diagnose: () => {
          if (diagnoseState.kind === 'ready') {
            setDiagnoseState({ kind: 'idle' })
            return
          }
          setDiagnoseState({ kind: 'loading' })
          api('/api/dsh-codegraph/diagnose' + qs(selectedPath === '' ? {} : { path: selectedPath }))
            .then((data) => setDiagnoseState({ kind: 'ready', report: data.report ?? '' }))
            .catch((error) => setDiagnoseState({ kind: 'failed', error: summaryErrorText(error) }))
        },
        message,
      }

      // 首次拿到列表时自动选中一个项目——优先「当前生效且已索引」，其次任意已索引，
      // 最后才退回生效路径 / 第一个。为什么不直接用 effectivePath：宿主把默认项目
      // （常见是 profile 目录）报成生效路径，而它多半没索引，打开就是一片空数字。
      React.useEffect(() => {
        if (listState.kind !== 'ready' || selectedPath !== '') return
        const entries = listState.projects
        const preferred = entries.find((entry) => entry.path === listState.effectivePath && entry.indexed === true)
          ?? entries.find((entry) => entry.indexed === true)
          ?? entries.find((entry) => entry.path === listState.effectivePath)
          ?? entries[0]
        if (preferred !== undefined) setSelectedPath(String(preferred.path ?? ''))
      }, [listState, selectedPath])

      // 选中项目 → 拉 status。三个大数字只有这一个来源，不在前端二次推算。
      React.useEffect(() => {
        if (selectedPath === '') {
          setDetailState({ kind: 'idle' })
          return undefined
        }
        let cancelled = false
        setDetailState({ kind: 'loading' })
        api('/api/dsh-codegraph/status' + qs({ path: selectedPath }))
          .then((data) => {
            if (!cancelled) setDetailState({ kind: 'ready', status: data.status ?? {} })
          })
          .catch((error) => {
            if (!cancelled) setDetailState({ kind: 'failed', error: summaryErrorText(error) })
          })
        return () => { cancelled = true }
      }, [selectedPath, statusReload])

      // 「进程情况」：本项目当前有几个常驻 MCP 子进程。关闭后靠 processReload 重新拉。
      React.useEffect(() => {
        if (selectedPath === '') {
          setProcessState({ kind: 'idle' })
          return undefined
        }
        let cancelled = false
        setProcessState({ kind: 'loading' })
        api('/api/dsh-codegraph/summary/processes' + qs({ path: selectedPath }))
          .then((data) => {
            if (!cancelled) {
              setProcessState({
                kind: 'ready',
                processes: Number(data.processes ?? 0),
                agents: Array.isArray(data.agents) ? data.agents : [],
              })
            }
          })
          .catch((error) => {
            if (!cancelled) setProcessState({ kind: 'failed', error: summaryErrorText(error) })
          })
        return () => { cancelled = true }
      }, [selectedPath, processReload])

      /** 手动保存描述：空字符串 = 清除，交回自动校准。 */
      const saveSummaryText = (text) => {
        if (selectedPath === '') return
        setRegenerateState({ kind: 'idle' })
        api('/api/dsh-codegraph/summary/describe', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: selectedPath, text }),
        })
          .then(() => {
            setEditingSummary(false)
            loadList()
          })
          .catch((error) => setRegenerateState({ kind: 'failed', error: summaryErrorText(error) }))
      }

      /** 重命名当前项目（维护页用）。空名字 = 恢复目录名。 */
      const renameProject = (name) => {
        if (selectedPath === '') return
        api('/api/dsh-codegraph/summary/rename', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: selectedPath, name }),
        })
          .then(() => loadList())
          .catch((error) => setRegenerateState({ kind: 'failed', error: summaryErrorText(error) }))
      }

      /**
       * 重新探测 CLI，结果就地显示在「运行状况」卡里。
       *
       * 刻意不走 `postGlobal`：那条消息会落在整页最底部（诊断包下面），而这条结果
       * 属于「运行状况」这个动作，必须挨着按钮才能被看见。
       */
      const reprobeCli = () => {
        setProbeMessage(undefined)
        setProbing(true)
        api('/api/dsh-codegraph/reprobe', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
          .then(() => {
            setProbeMessage({ ok: true, text: t('summary.probeDone') })
            loadGlobal()
          })
          .catch((error) => setProbeMessage({
            ok: false,
            text: t('summary.saveFailed', { error: summaryErrorText(error) }),
          }))
          .finally(() => setProbing(false))
      }

      /** 关闭单个会话的进程（行内二次确认后调用）。只影响这一个会话。 */
      const closeOneProcess = (agentId) => {
        if (agentId === '') return
        setCloseMessage(undefined)
        api('/api/dsh-codegraph/summary/processes/close', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ agentId }),
        })
          .then((data) => {
            setPendingAgentId('')
            setCloseMessage({ ok: true, text: t('summary.closeDone', { n: fmtNum(data.closed ?? 0) }) })
            setProcessReload((count) => count + 1)
          })
          .catch((error) => setCloseMessage({
            ok: false,
            text: t('summary.saveFailed', { error: summaryErrorText(error) }),
          }))
      }

      /** 关闭本项目进程：先弹确认，确认后才真的 POST。 */
      const closeProcesses = () => {
        if (selectedPath === '') return
        setClosing(true)
        setCloseMessage(undefined)
        api('/api/dsh-codegraph/summary/processes/close', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: selectedPath }),
        })
          .then((data) => {
            setConfirmClose(false)
            setCloseMessage({ ok: true, text: t('summary.closeDone', { n: fmtNum(data.closed ?? 0) }) })
            setProcessReload((count) => count + 1)
          })
          .catch((error) => setCloseMessage({
            ok: false,
            text: t('summary.saveFailed', { error: summaryErrorText(error) }),
          }))
          .finally(() => setClosing(false))
      }

      const projects = listState.kind === 'ready' ? listState.projects : []
      // 被隐藏的项目：左栏列表里看不到，但登记还在——所以标题右侧的「显示/全部」
      // 开关既是计数、也是把它们勾回来的入口。
      const hiddenCount = projects.filter((entry) => entry.hidden === true).length

      /** 面板里的「全部显示」：把被隐藏的项目一次性勾回来（并发写，最后统一刷新）。 */
      const restoreAll = () => {
        const hiddenProjects = projects.filter((entry) => entry.hidden === true)
        if (hiddenProjects.length === 0) return
        Promise.all(hiddenProjects.map((entry) => api('/api/dsh-codegraph/summary/visibility', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: String(entry.path ?? ''), hidden: false }),
        }).catch(() => undefined))).then(() => loadList())
      }
      const keyword = query.trim().toLowerCase()
      // 左栏只列未隐藏的项目；全局设置页用的 state.projects 才是完整列表（那里要能勾回来）。
      const visible = (keyword === ''
        ? projects
        : projects.filter((entry) => String(entry.name ?? '').toLowerCase().includes(keyword)
          || String(entry.path ?? '').toLowerCase().includes(keyword))
      ).filter((entry) => entry.hidden !== true)
      // 可见性面板的过滤：与左栏搜索同一口径（名字或路径包含），空串就全量。
      const visKeyword = visQuery.trim().toLowerCase()
      const visMatches = visKeyword === ''
        ? projects
        : projects.filter((entry) => String(entry.name ?? '').toLowerCase().includes(visKeyword)
          || String(entry.path ?? '').toLowerCase().includes(visKeyword))
      const selected = projects.find((entry) => entry.path === selectedPath)
      /*
       * 选中的项目要不要「初始化」：判据与卡片、与维护页是**同一个**——
       * `/status?path=<本项目>` 的 `initialized === false`（不是列表里的 `indexed`：
       * 那个是祖先口径，monorepo 子目录会误判成「已索引」）。
       */
      const needsInit = detailState.kind === 'ready' && (detailState.status ?? {}).initialized === false

      return jsxs('div', {
        className: 'cgs_root',
        children: [
          jsxs('div', {
            className: 'cgs_rail',
            children: [
              // 标题 + 「显示/全部」开关：12/14 既是计数，点开就在栏内列出**全部**项目
              // （含已隐藏的），勾选即可显示/隐藏——隐藏后找回来的路就在这里，不用进设置。
              // 标题 + 「显示/全部」开关：12/14 既是计数，点开就在栏内列出**全部**项目
              // （含已隐藏的），勾选即可显示/隐藏——隐藏后找回来的路就在这里，不用进设置。
              //
              // 外面这层 position:relative 是**浮层的锚点**：面板 position:absolute，
              // 锚点必须是「头部这一块」。少了它，最近的定位祖先会变成宿主的 frame，
              // 面板跑到页面底部（真机实测 top:726、宽 1280）。
              jsxs('div', {
                className: 'cgs_railHeadWrap',
                children: [
                  jsxs('div', {
                    className: 'cgs_railHead',
                    children: [
                      jsx('h2', { className: 'cgs_railTitle', children: t('summary.title') }),
                      listState.kind === 'ready'
                        ? jsxs('button', {
                          type: 'button',
                          className: 'cgs_railCount',
                          ref: visibilityChipRef,
                          'aria-expanded': showVisibility,
                          title: t('summary.visibilityToggle', {
                            shown: fmtNum(visible.length),
                            total: fmtNum(projects.length),
                          }),
                          onClick: () => {
                            setShowVisibility((value) => !value)
                            setVisQuery('')
                          },
                          children: [
                            jsx('span', { children: fmtNum(visible.length) + '/' + fmtNum(projects.length) }),
                            jsx('span', {
                              className: 'cgs_railCountArrow',
                              children: jsx('svg', {
                                width: 10,
                                height: 10,
                                viewBox: '0 0 24 24',
                                fill: 'none',
                                stroke: 'currentColor',
                                strokeWidth: 2.2,
                                strokeLinecap: 'round',
                                strokeLinejoin: 'round',
                                'aria-hidden': 'true',
                                children: jsx('path', { d: 'M6 9l6 6 6-6' }),
                              }),
                            }),
                          ],
                        })
                        : null,
                    ],
                  }),
                  // 展开的可见性面板：全部项目（含已隐藏）逐个勾选，勾掉即从名单里隐藏。
                  showVisibility && listState.kind === 'ready'
                    ? jsxs('div', {
                      className: 'cgs_visPanel',
                      ref: visibilityPanelRef,
                      children: [
                        jsxs('div', {
                          className: 'cgs_visFoot',
                          children: [
                            jsx('span', { className: 'cgs_visHint', children: t('summary.visibilityPanelHint') }),
                            hiddenCount > 0
                              ? jsx('button', {
                                type: 'button',
                                className: 'cgs_visAll',
                                onClick: restoreAll,
                                children: t('summary.showAll'),
                              })
                              : null,
                          ],
                        }),
                        jsx('input', {
                          className: 'cgs_visSearch',
                          type: 'search',
                          value: visQuery,
                          placeholder: t('summary.search'),
                          'aria-label': t('summary.search'),
                          autoFocus: true,
                          onChange: (event) => setVisQuery(event.target.value),
                        }),
                        jsx('div', {
                          className: 'cgs_visList',
                          children: visMatches.length === 0
                            ? jsx('div', { className: 'cgs_visEmpty', children: t('summary.visibilityEmpty') })
                            : visMatches.map((entry) => {
                              const path = String(entry.path ?? '')
                          const shown = entry.hidden !== true
                          return jsxs('label', {
                            className: 'cgs_visRow',
                            title: path,
                            children: [
                              jsx('input', {
                                type: 'checkbox',
                                className: 'cgs_checkboxInput',
                                checked: shown,
                                onChange: (event) => toggleVisibility(path, !event.target.checked),
                              }),
                              jsxs('span', {
                                className: 'cgs_visText',
                                children: [
                                  jsx('span', { className: 'cgs_visName', children: String(entry.name ?? path) }),
                                  jsx('span', { className: 'cgs_visPath', children: path }),
                                ],
                              }),
                            ],
                              }, path)
                            }),
                        }),
                      ],
                    })
                    : null,
                ],
              }),
              jsx('input', {
                className: 'cgs_search',
                type: 'search',
                value: query,
                placeholder: t('summary.search'),
                'aria-label': t('summary.search'),
                onChange: (event) => setQuery(event.target.value),
              }),
              listState.kind === 'loading'
                ? jsx('div', { className: 'cgs_empty', children: t('summary.loading') })
                : null,
              listState.kind === 'failed'
                ? jsx('div', { className: 'cgs_empty', children: t('summary.loadFailed', { error: listState.error }) })
                : null,
              listState.kind === 'ready' && visible.length === 0
                ? jsx('div', { className: 'cgs_empty', children: t('summary.empty') })
                : null,
              jsx('div', {
                className: 'cgs_list',
                children: visible.map((project) => jsxs('div', {
                  // 外层必须是 div 而不是 button：里面还要放一个「隐藏」按钮，button 嵌套
                  // button 是非法 HTML（浏览器会把内层拆出去，点击行为随之错乱）。
                  className: project.path === selectedPath ? 'cgs_item cgs_itemOn' : 'cgs_item',
                  children: [
                    jsxs('button', {
                      type: 'button',
                      className: 'cgs_itemMain',
                      onClick: () => {
                        setSelectedPath(String(project.path ?? ''))
                        // 点项目 = 直接回到它的详情：设置页正盖着右栏，不切回去的话
                        // 用户会以为「点了没反应」。
                        setShowSettings(false)
                      },
                      title: String(project.path ?? ''),
                      children: [
                        jsx('span', { className: project.indexed === true ? 'cgs_dot cgs_dotOn' : 'cgs_dot' }),
                        jsxs('span', {
                          className: 'cgs_itemText',
                          children: [
                            jsx('span', { className: 'cgs_itemName', children: String(project.name ?? project.path ?? '') }),
                            jsx('span', { className: 'cgs_itemPath', children: String(project.path ?? '') }),
                          ],
                        }),
                      ],
                    }),
                    jsx('button', {
                      type: 'button',
                      className: 'cgs_itemHide',
                      title: t('summary.hideProject'),
                      'aria-label': t('summary.hideProject'),
                      onClick: () => toggleVisibility(String(project.path ?? ''), true),
                      children: jsx('svg', {
                        width: 14,
                        height: 14,
                        viewBox: '0 0 24 24',
                        fill: 'none',
                        stroke: 'currentColor',
                        'stroke-width': 1.8,
                        'stroke-linecap': 'round',
                        'stroke-linejoin': 'round',
                        'aria-hidden': 'true',
                        children: [
                          jsx('path', { d: 'M3 3l18 18' }, 'a'),
                          jsx('path', { d: 'M10.6 5.2A9.7 9.7 0 0 1 12 5c5 0 9 4.5 9 7a11 11 0 0 1-2.3 3.4' }, 'b'),
                          jsx('path', { d: 'M6.4 6.5A12 12 0 0 0 3 12c0 2.5 4 7 9 7a9.6 9.6 0 0 0 4.4-1.1' }, 'c'),
                          jsx('path', { d: 'M9.9 9.9a3 3 0 0 0 4.2 4.2' }, 'd'),
                        ],
                      }),
                    }),
                  ],
                }, String(project.path ?? ''))),
              }),
              jsx('div', {
                className: 'cgs_foot',
                children: jsxs('button', {
                  type: 'button',
                  className: 'cgs_footNav',
                  onClick: showSettings
                    ? () => setShowSettings(false)
                    : openSettings,
                  children: [
                    // 图标用内联 SVG（本包不引第三方图库）：设置=滑杆，返回=左箭头。
                    jsx('span', {
                      className: 'cgs_footNavIcon',
                      children: jsx('svg', {
                        width: 15,
                        height: 15,
                        viewBox: '0 0 24 24',
                        fill: 'none',
                        stroke: 'currentColor',
                        strokeWidth: 1.6,
                        strokeLinecap: 'round',
                        strokeLinejoin: 'round',
                        'aria-hidden': 'true',
                        children: showSettings
                          ? jsx('path', { d: 'M15 6l-6 6 6 6' })
                          : jsx('path', { d: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM9 15.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z' }),
                      }),
                    }),
                    jsx('span', { children: showSettings ? t('summary.backToProject') : t('summary.settings') }),
                  ],
                }),
              }),
            ],
          }),
          jsxs('div', {
            className: 'cgs_main',
            children: showSettings
              ? [
                jsx('div', {
                  className: 'cgs_head',
                  children: jsxs('div', {
                    className: 'cgs_headRow',
                    children: [
                      // 给一个直接回项目详情的出口。左栏点项目也能回去，但设置页把
                      // 内容盖住了，留个显式按钮更清楚。
                      //
                      // 与左栏页脚那个「‹ 返回项目」**用同一套壳**（无描边 + 左箭头）：
                      // 同一动作在同一页出现两次，形状却一个是描边按钮、一个是导航行，
                      // 用户会以为是两件事（用户原话「返回项目的按钮保持一致 都用 <返回项目」）。
                      jsxs('button', {
                        type: 'button',
                        className: 'cgs_footNav cgs_footNavInline',
                        onClick: () => setShowSettings(false),
                        children: [
                          jsx('span', {
                            className: 'cgs_footNavIcon',
                            children: jsx('svg', {
                              width: 15,
                              height: 15,
                              viewBox: '0 0 24 24',
                              fill: 'none',
                              stroke: 'currentColor',
                              strokeWidth: 1.6,
                              strokeLinecap: 'round',
                              strokeLinejoin: 'round',
                              'aria-hidden': 'true',
                              children: jsx('path', { d: 'M15 6l-6 6 6 6' }),
                            }),
                          }),
                          jsx('span', { children: t('summary.backToProject') }),
                        ],
                      }, 'back'),
                      jsx('h2', { className: 'cgs_headTitle', children: t('summary.settingsTitle') }),
                    ],
                  }),
                }, 'shead'),
                summarySettings(globalState, diagnoseState, settingsHandlers),
              ]
              : selected === undefined
              ? [summaryEmpty(t('summary.selectHint'), undefined, 'hint')]
              : [
                jsxs('div', {
                  className: 'cgs_head',
                  children: [
                    jsxs('div', {
                      className: 'cgs_headRow',
                      children: [
                        jsx('h2', { className: 'cgs_headTitle', children: String(selected.name ?? selected.path ?? '') }),
                        jsx('span', {
                          className: selected.indexed === true ? 'cgs_badge cgs_badgeOn' : 'cgs_badge',
                          children: selected.indexed === true ? t('summary.indexed') : t('summary.notIndexed'),
                        }),
                        // 未索引时页头直接给「初始化」：不用先切到维护页（那是**唯一**能让
                        // 这个项目跑起来的动作，其余动作在此之前都是死路）。两步确认。
                        needsInit
                          ? jsx('button', {
                            type: 'button',
                            className: initState === 'confirm' ? 'cgs_btnDanger cgs_headAction' : 'cgs_btn cgs_headAction',
                            disabled: initState === 'running',
                            title: t('summary.maintenance.initTitle'),
                            onClick: quickInit,
                            children: initState === 'running'
                              ? t('summary.maintenance.running')
                              : (initState === 'confirm' ? t('summary.maintenance.initConfirm') : t('summary.maintenance.init')),
                          })
                          : null,
                      ],
                    }),
                    jsx('p', { className: 'cgs_headPath', children: String(selected.path ?? '') }),
                    initMessage === undefined
                      ? null
                      : jsx('p', {
                        className: initMessage.ok === true ? 'cgs_msgOk' : 'cgs_msgErr',
                        children: initMessage.text,
                      }),
                  ],
                }, 'head'),
                jsx('div', {
                  className: 'cgs_tabs',
                  children: SUMMARY_TABS.map((item) => jsx('button', {
                    type: 'button',
                    className: item.key === tab ? 'cgs_tab cgs_tabOn' : 'cgs_tab',
                    onClick: () => setTab(item.key),
                    children: item.label(),
                  }, item.key)),
                }, 'tabs'),
                jsx('div', {
                  className: 'cgs_tabPanel',
                  children: tab === 'overview'
                    ? summaryOverview(detailState, selected, {
                      running: regenerateState.kind === 'running',
                      error: regenerateState.kind === 'failed' ? regenerateState.error : undefined,
                      onRegenerate: regenerateSummary,
                      processes: processState,
                      confirmClose,
                      closing,
                      closeMessage,
                      onRequestClose: () => {
                        setCloseMessage(undefined)
                        setConfirmClose(true)
                      },
                      onCancelClose: () => setConfirmClose(false),
                      onConfirmClose: closeProcesses,
                      // 单个进程：行内二次确认，只关那一个会话。
                      pendingAgentId,
                      onRequestCloseOne: (agentId) => setPendingAgentId(agentId),
                      onCancelCloseOne: () => setPendingAgentId(''),
                      onConfirmCloseOne: () => closeOneProcess(pendingAgentId),
                      // 手动编辑描述。
                      editing: editingSummary,
                      draft: summaryDraft,
                      onEditStart: () => {
                        setSummaryDraft(String(selected?.summary?.text ?? ''))
                        setEditingSummary(true)
                      },
                      onEditChange: setSummaryDraft,
                      onEditSave: () => saveSummaryText(summaryDraft),
                      onEditClear: () => saveSummaryText(''),
                      onEditCancel: () => {
                        setEditingSummary(false)
                        setRegenerateState({ kind: 'idle' })
                      },
                    })
                    : tab === 'structure'
                      ? jsx(SummaryStructure, { projectPath: String(selected.path ?? '') }, 'structure')
                      : tab === 'features'
                        ? jsx(SummaryFeatures, { projectPath: String(selected.path ?? '') }, 'features')
                        : tab === 'composition'
                          ? jsx(SummaryComposition, {
                            projectPath: String(selected.path ?? ''),
                            status: detailState.kind === 'ready' ? detailState.status : {},
                          }, 'composition')
                          : tab === 'query'
                            ? jsx(SummaryQuery, { projectPath: String(selected.path ?? '') }, 'query')
                            : jsx(SummaryMaintenance, {
                              projectPath: String(selected.path ?? ''),
                              name: String(selected.name ?? ''),
                              onRename: renameProject,
                              status: detailState.kind === 'ready' ? detailState.status : {},
                              onRefresh: () => setStatusReload((count) => count + 1),
                            }, 'maintenance'),
                }, 'body'),
              ],
          }),
        ],
      })
    }

    exports.apply = (ctx) => {
      installI18n(ctx)
      sessionsService = ctx.sessions
      // 布局服务：卡片上「去项目汇总」的入口要用它切主区页（老宿主没有就退化成说明文字）。
      try {
        layoutService = typeof ctx.get === 'function' ? ctx.get('layout') ?? null : null
      } catch {
        layoutService = null
      }
      installSessionReporter(ctx)
      // 样式由卡片实例自管（ensureStyle/releaseStyle 引用计数，CG08）——这里不再全局
      // 注入一次又随插件卸载摘掉，那会让另一张还在显示的卡片全裸。
      /*
       * 设置面：0.2.0-rc.1 起挂 `plugins.bundle.config`——key 是 **bundle 包名**，管理器的插件
       * 详情页把它渲染在「说明」正下方；`plugins.row.config` 是 per-row 的「>」子页。
       *
       * 两条硬约束（第一条踩过坑，见下）：
       *   ① `plugins.bundle.config` 的 key 是**共享命名空间**：同一个 key 只能有一个注册者，
       *      重复注册**直接抛错**（`keyed slot ... already has an entry`），而客户端 `apply`
       *      抛错 = 整个插件起不来（实测：把 `@hyzyn/dsh-all` 也挂上时，八个插件抢同一个 key，
       *      启动页直接变「Failed to load plugins」）（D158）。聚合包 `@hyzyn/dsh-all` 是所有插件共用的
       *      bundle，**不能**挂 bundle.config —— 它没有内联位，设置面走它自己的 row 入口。
       *   ② 内联位可用时，**本包自己的** bundle 不再注册 row 槽（同一份表单两个入口会让人以为
       *      有两套设置）；聚合包那份 row 入口**保留**（那是它在聚合安装下的唯一入口）。旧宿主
       *      （bundle 槽不存在，0.1.6 线）回退注册全部 row 槽，功能一点不减。
       * 就绪顺序不敏感：任一侧先到都收敛到「内联优先」（后到的本包 row 注册会被撤掉）。
       */
      const AGGREGATE_BUNDLE = '@hyzyn/dsh-all'
      const BUNDLE_NAMES = [...new Set(ROW_CONFIG_KEYS.map((key) => key.split('#')[0]))]
      const OWN_BUNDLE = BUNDLE_NAMES.find((name) => name !== AGGREGATE_BUNDLE)
      let bundleConfigLive = false
      const disposeOwnRowConfigs = []
      if (OWN_BUNDLE !== undefined) {
        ctx.slots.inject('plugins.bundle.config', () => {
          bundleConfigLive = true
          while (disposeOwnRowConfigs.length > 0) {
            const disposeRow = disposeOwnRowConfigs.pop()
            if (typeof disposeRow === 'function') disposeRow()
          }
          return ctx.slots.register({
            name: 'plugins.bundle.config',
            key: OWN_BUNDLE,
          }, CodegraphSettingsCard)
        })
      }
      for (const key of ROW_CONFIG_KEYS) {
        ctx.slots.inject('plugins.row.config', () => {
          const own = key.split('#')[0] === OWN_BUNDLE
          if (own && bundleConfigLive) return undefined
          const disposeRow = ctx.slots.register({
            name: 'plugins.row.config',
            key,
          }, CodegraphSettingsCard)
          if (own) disposeOwnRowConfigs.push(disposeRow)
          return disposeRow
        })
      }
      // DSH ≥0.1.6：设置里与「通用设置」平级的「插件配置」页（子 slot 由
      // @hyzyn/dsh-kit-settings 声明）。不传 view，卡片走各自原有的可折叠形态。
      ctx.slots.inject('settings.kit.item', () => ctx.slots.register({
        name: 'settings.kit.item',
        id: 'codegraph',
        order: 60,
        label: () => "Codegraph",
      }, CodegraphSettingsCard))
      // DSH ≤0.1.5：设置 → 插件 的「插件配置」标签页，keyed 插槽按 settings 命名空间派发。
      ctx.slots.inject('settings.plugin.item', () => ctx.slots.register({
        name: 'settings.plugin.item',
        // settings.plugin.item 是 keyed 插槽：key 必须是该卡片所编辑的 settings 命名空间
        key: 'codegraph',
        order: 104,
      }, CodegraphSettingsCard))
      // PS1「项目汇总」：左侧栏入口（与「上下文洞察」「记忆系统」并列）+ 主区整页。
      // 两处用同一个 id/key 配对——`sidebar.panellist` 的 id 决定按钮，keyed `main` 的 key
      // 决定页面；宿主按 id 把按钮派发到 main。order 40 排在上下文洞察(20)与记忆系统(30)之后。
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: SUMMARY_PANEL_ID,
        order: 40,
        label: () => t('summary.title'),
      }, SummaryPanelIcon))
      // 这里**必须**先标记「汇总页已挂上」再注册：卡片按这个布尔决定要不要把
      // 「索引维护 / 搜索与查询」两组让给汇总页（老宿主上它永远为 false，卡片保持全量）。
      ctx.slots.inject('main', () => {
        markSummaryPageLive()
        return ctx.slots.register({
          name: 'main',
          key: SUMMARY_PANEL_ID,
        }, CodegraphSummaryPage)
      })
    }

    return exports
  },
})
