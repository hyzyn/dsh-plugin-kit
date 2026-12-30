# @hyzyn/dsh-codegraph

中文 | [English](README.en.md)

> DSH 的「Codegraph」卡片：把代码图谱的状态、符号搜索、调用链搬进 GUI，并替你把 codegraph MCP 服务器的项目目录对齐好。

## 特性

- **`status --json` 字段分区呈现**：`initialized` / `version` / `projectPath` / `fileCount` / `nodeCount` / `edgeCount` / `lastIndexed` / `pendingChanges` / `languages` / `dbSizeBytes` 分区铺开，原始 JSON 收进 `<details>`；符号下钻输出带行号的 verbatim 源码 + `callers` / `callees` / `impact` 三段关系。CLI 的过期信号（`reindexRecommended` / `builtWithVersion` / 提取器版本差 / `worktreeMismatch`）会在面板上给出一行警告并把「重建索引」标成建议动作。
- **索引两条路径、超时分两档**：`sync -- <path>` 增量、`index [--force] -- <path>` 全量重建走 `indexTimeoutMs`（默认 600s，`0` = 不限时）；`status` / `query` / `callers` / `callees` / `impact` / `node` 走 `cliTimeoutMs`（默认 60s，`0` = 不限时）。超时与取消都走「SIGTERM → 3s 清理窗口 → SIGKILL」的进程组升级链，POSIX 与 Windows 同一套语义；索引类操作进行中卡片有「取消」按钮，关闭页面也会中止 CLI。
- **托管 MCP 服务器行**：dsh-mcp-client 不声明 MCP roots，`codegraph serve --mcp` 只从 `process.cwd()` 向上解析 `.codegraph/`；插件在 `~/.dsh/cordis.patch.yml` 维护 `@deepseek-ai/dsh-mcp-client` 行并写 `config.cwd`，改写经 watchUserPatches 热加载重建 MCP 连接。同一台服务器同一时刻只挂一个项目，其余项目用 `projectPath` 查询。
- **索引判定取 `.codegraph/*.db` 且与 CLI 同口径向上解析**：从目标目录向上（到 git 根为止）找第一个带索引库的 `.codegraph/`，命中根即项目根——monorepo 子目录里的会话不再被误判「未索引」。只看目录存在会把 codegraph CLI 自身的安装目录 `~/.codegraph` 判成项目索引，托管行随之落在未索引 cwd 上——实测该状态下 `codegraph_explore` 的 required 由 `["query"]` 变为 `["query","projectPath"]`。非真索引时不改写现有 cwd，卡片给出 `indexState` 与原因。
- **写入纪律**：对 `~/.dsh/cordis.patch.yml` 的每次写都带 mtime+size 盖章复核（dsh-mcp 同款 CAS，≤3 次重读）；复用 dsh-mcp 区块时只定点改 codegraph 行自己的 `cwd:` 一行，区块里的注释、其它服务器行、loader 合法的 override 条目逐字节保留；区块损坏时拒绝追加第二个区块（serverName 撞名会让 codegraph MCP 整体加载失败），把原因报给卡片。
- **托管行 cwd 跟随活动会话**：`followSession`（默认开）在会话切到有效索引项目时对齐托管行，否则回落到绑定路径；绑定路径由「设为默认项目」写入 settings 命名空间 `codegraph` 并把 `followSession` 置 false（显式指定优先于会话跟随）。会话上报失败会退避重试，不再一次抖动就永久失效。
- **默认 per-agent MCP 隔离**（`mcpScope` 默认 `'per-agent'`；显式写 `'managed'` 即回滚到旧行为）：每个 agent 在自己的 Cordis scope 里挂一份独立的 `dsh-mcp-client`，`cwd` 固定为它会话目录解析出的索引根——多项目并行不再共享一个全局 cwd，也不再需要「写盘 → 热加载 → 重建连接」那条链；全局托管行会被**挂起**（`disabled: true`，切回 managed 自动恢复）。代价是每个已索引会话一个子进程（实测空 Node 基线约 40MB）。**会话目录没有可用索引时该 agent 不挂**（不回落默认项目）：家目录 / 无索引仓库里开的会话拿不到 `mcp__codegraph__*`，而不是拿到「某个别的项目」的上下文。
  前提不成立时（宿主没有 agent 事件面 / 区块外有手工 codegraph 行 / MCP 总开关关闭）仍**退回 managed 并在卡片上说明原因**，退回后行为与旧版一致。**per-agent 挂载会等 env 的就绪服务**（`dshEnvReady`）：子进程继承宿主的 `scrubbedParentEnv()`，所以要等 env 的同步预注入完成；宿主没装 env 时不等（见 `src/env-gate.ts`）。挂载模式以**持续生效**为准：`agents` 服务迟到时插件会在服务到货时重新裁决并补挂（codegraph CG69）。机制实测与取舍见 [docs/p0-plan.md](./docs/p0-plan.md)。
- **一键初始化**：未初始化的目录有三个入口，都是两步确认——设置卡片、**「项目汇总」页头**（选中项目后**任何页签**都看得见，选完点两下即可）、汇总的「维护」页。跑的都是 `codegraph init`；`index` / `sync` 都要求项目先 init 过。
- **systemPrompt 分两段，门禁刻意不对等**：`plugin:dsh-codegraph`（order 150，≤70 字符：只说「本机有这个插件、提到就引导用户去开卡片」）留在根 scope，**只看** `announceToAgent` 开关（卡片路由无条件注册，CLI 探测没落地或失败时照常注入）；`plugin:dsh-codegraph:usage`（order 151，≤600 字符：何时用 / 两个入口 / 失败怎么办）需满足 `CLI 探测可用 && usageGuidance && 已索引`。宿主具备 agent 作用域（提供 `agents` 服务或派发 `agent/created`）时，usage 段按 agent 实例独立挂载到各自的 `agent.ctx`，以该会话的实时工作目录（优先 `workingDirectory.get(session)`，回落 `session.header.cwd`，并响应 `workspace-root/change`）判定索引态；无 agent 面的最小宿主保留根 scope 兜底。按需档（`maxMcpProcesses = 0`）仅在该档位下以单参 `tools.register(definition)` 动态注册原生工具 `codegraph_explore`（支持迟到的 `tools` 服务、省略 `path` 时优先查该 `exec.agent` 的会话索引根，切回常驻档或卸载时立即撤销），usage 文案也随模式对齐真实可见工具名（常驻 MCP 档 `mcp__codegraph__codegraph_explore` / `run_code` 中 `tools.mcp__codegraph__codegraph_explore`，按需档 `codegraph_explore` / `run_code` 中 `tools.codegraph_explore`）。两个开关写 settings 命名空间后即时增删 section。

- **「项目汇总」面板（左栏入口）**：左侧栏「新会话」下方与「上下文洞察」「记忆系统」并列，把已索引的项目汇成一页可读摘要。右栏六个页签：概览（文件/定义/关系 + 「这个项目在做什么」+ 进程情况）、结构（目录聚合：树 / 热力）、**功能（可下钻的功能树：模块 → 功能域 → 子功能 → 文件）**（左栏候选 = 宿主侧栏的**工作区** + 有会话的目录 + 默认项目，打开时现并、不需要再手动加一次）、构成（符号类型色带）、查询（符号搜索 / 自然语言探索 / 上下文）、维护（初始化索引、同步、重建、解锁、删除、项目改名、原始 JSON；重建与同步可取消）。
  功能归类**全部是写死的规则**（特征文件 + 目录 + 文件名，见 `client-src/pure.js` 的 `moduleKindOf` / `FEATURE_SPEC` / `sideKindOf`），不调模型。第三方库、测试、一次性脚本、备份与临时目录默认折叠且不计入功能统计——实测 1726 个文件的项目里有 1382 个是 `miniprogram_npm` / 厂商 `Drivers` / `FreeRTOS`，不折叠的话「通讯」会被厂商库塞满。模块类型看**特征文件**而不是目录名（`app.json` / `pom.xml` / `APP/`+`Drivers/` / `mainwindow.cpp`），Keil 工程没有 `CMakeLists.txt` 也认得出固件。网页前端单独一类：构建配置（`vite.config.*` / `next.config.*` / `.umirc.ts`）或 umi 的 `config/config.ts` + `src/pages/` / `src/App.*`——注意判据只用**代码索引里看得到的文件**，`package.json`、`index.html` 这类不进索引，不能当依据。归类漏掉的文件不会被藏起来：模块卡片上直接写「未归类 N」，悬停卡片还能看到类型判定依据（命中的那个特征文件，见 `moduleKindEvidence`）。模块切分按**证据锚点**定起点（`src/App.*` 的模块是项目根而不是 `src`），容器下钻切出却没有任何证据的源码层子目录（典型是单个前端应用的 `src/views`、`src/api`）会并回已被判定类型的祖先模块；`packages/` 这类真容器下的子包不并。构建产物目录（`pack.*`、`.umi-production`、`docs-dist`）与服务端工程打包的 `resources/static` 静态资源同样折叠，不计入功能统计。
  「这个项目在做什么」是面板里唯一的 AI 内容（`summaryAi`，默认开），24 小时内最多校准一次，可手改且手改后不再被自动校准覆盖；关掉它其余页签照常可用。

**设置卡片与项目汇总是两个入口、各管一摊**（2026-12）：卡片只留**接线与诊断**——目标项目（含「设为默认项目」与 MCP 托管行）、索引状态（组头刷新）、诊断（重新探测 / 诊断包）、Agent 集成（跟随 / 公告 / 指引 / per-agent）；索引维护与符号查询搬到了「项目汇总」，卡片顶部留一行可点的说明。老宿主（没有 `sidebar.panellist` / `main` 槽）上汇总页挂不上，**卡片自动回到全量形态**，功能一点不少。

![Codegraph 控制台（设置卡片）：目标项目、8 格索引状态（组头刷新）、诊断、Agent 集成](https://cdn.jsdelivr.net/gh/hyzyn/dsh-plugin-kit@main/docs/dsh-plugin-kit-codegraph.png)

## 为什么要托管 MCP 的工作目录

DSH 的 MCP 客户端不声明 MCP roots，`codegraph serve --mcp` 只能从**进程工作目录**向上找 `.codegraph/`；
`dsh web` 常从家目录启动，这时 `mcp__codegraph__*` 一律回 `No CodeGraph project is loaded for this session.`。
本插件因此托管一行 codegraph MCP 服务器（`~/.dsh/cordis.patch.yml`，`codegraph serve --mcp`，cwd = 默认项目
路径）：默认项目变化即重写该行，watchUserPatches 热加载后挂到新项目。细则：

- 优先复用 `@hyzyn/dsh-mcp` 区块里已有的 codegraph 行（只补 cwd，其余字段含禁用状态不动），没有才写本插件自己的区块以避免 serverName 撞名；区块外的手工行只检测不碰。目标路径必须有**真索引**（`.codegraph/` 里有 `.db`）才托管：只看目录存在会把 CLI 安装数据 `~/.codegraph` 当项目索引，命中时**不改写现有 cwd、不凭空建行**，卡片提示「默认项目 X 不是有效索引」+ 一键修复。
- 多项目：一台服务器同时挂一个默认项目，其余用 `projectPath` 查询或回卡片切换。跟随语义：cwd = 跟随开启且会话目录是有效索引时取会话目录，否则取绑定路径；跟随由**浏览器半体**上报，故只在有 GUI 页面时生效。关闭用 `mcpIntegration: false`（撤销托管行）。完整机制见 [docs/p0-plan.md](./docs/p0-plan.md)。

## CLI 面

卡片覆盖 `status` / `query` / `callers` / `callees` / `impact` / `node` / `sync` / `index` / `init`，并补齐：

- **`explore`**（与 MCP 的 `codegraph_explore` 同输出）、**`context`**（为一个**任务**组装上下文，与 explore 面向「区域」相对）、**`files`**（索引里的文件结构：语言 / 符号数 / 大小）。explore / context 的上限旋钮（`--max-files` / `--max-nodes`）在卡片与汇总面板上都能直接调，留空 = 用 CLI 默认。
- **`uninit`**：删除 `.codegraph/`（与 `init` 反向，本卡片第二个破坏性动作，两步确认）。**必须带 `-f`**：不带时 CLI 问 `Continue? (y/N)`，而运行器没有 TTY、读到 EOF 就中止且不删除。
- **`telemetry`**：只读转达上游匿名用量统计状态；**刻意不给开关**（那是用户的全局偏好，由 CLI 自己的 `telemetry on|off` 管）。
- **查询参数面板**：`query -k/--kind`（类型过滤）、`callers|callees -l/--limit`（CLI 默认 20，会截断大符号）。

`kind` 用**自由文本**而不是下拉枚举：上游加新 kind 时插件不必跟着改，填错 CLI 自己回空结果。

## 项目列表（一键切换）

一台 codegraph MCP 服务器同一时刻只挂一个项目，所以「换项目」是高频动作：`GET /projects` + 卡片上一排胶囊按钮解决它。
项目列表和项目汇总共用最多 **200 条**候选（`REGISTRY_LIMIT`）。同一索引根只占一条，未索引的按归一化目录去重。刷新时先保留生效路径、默认项目和当前会话目录，再按宿主顺序加入工作区主目录（DSH 0.4 从默认环境读取，旧版用 `Workspace.path`）。剩余位置按最近见过的顺序补入历史目录，包括挂载时从 `sessions.list()` 读取的活跃会话 `header.cwd`、`/follow` 上报和查过 `/status` 的目录。**不读 `~/.dsh/sessions/`**。项目因容量限制暂时离开列表，重新出现时仍保留自定义名称、隐藏状态和手写描述。

每个候选现算 `locateIndex`：只有**真索引**才可切换，未索引的列出但**禁用**。切换复用「设为默认项目」链路（持久化 `defaultPath` → 关闭跟随 → 热切换 MCP）。

## API

| 路由 | 方法 | 说明 |
| --- | --- | --- |
| `/api/dsh-codegraph/status?path=` | GET | 索引状态（JSON） |
| `/api/dsh-codegraph/query?q=&path=&limit=` | GET | 搜索符号 |
| `/api/dsh-codegraph/callers?symbol=&path=` | GET | 查调用者 |
| `/api/dsh-codegraph/callees?symbol=&path=` | GET | 查被调用者 |
| `/api/dsh-codegraph/impact?symbol=&path=&depth=` | GET | 查影响面 |
| `/api/dsh-codegraph/node?name=&path=` | GET | 查符号/文件详情 |
| `/api/dsh-codegraph/sync` | POST | 增量同步 `{ path }` |
| `/api/dsh-codegraph/index` | POST | 全量重建 `{ path }`（要求项目**已经初始化过**，见下） |
| `/api/dsh-codegraph/init` | POST | 在**未初始化**的目录跑一次 `codegraph init`（建 `.codegraph/` + 首次索引），成功后重算 MCP 托管行；已索引目录回 409 |
| `/api/dsh-codegraph/default-path` | GET | 绑定路径 `defaultPath` + 生效路径 `effectivePath` + `sessionPath` + `followSession` + 提示词开关 + `cliAvailable` / `cliProbeError` / `cliProbeAt` + MCP 托管状态 `mcp` + **`mcpTools`**（`{ tools, reason, nextStep? }`：这个会话到底有没有 `mcp__codegraph__*`——托管行在 ≠ 工具在，空占位 `- insert: []` 时给原因与下一步）（`indexState` 针对**生效路径**） |
| `/api/dsh-codegraph/follow` | POST | 上报活动会话目录 `{ path }`（空 = 无活动会话）；宿主据此对齐托管行 cwd，非索引目录自动回落 |
| `/api/dsh-codegraph/settings` | POST | 写开关 `{ announceToAgent?, usageGuidance?, mcpIntegration?, followSession? }`（布尔）与 `{ mcpScope? }`（`'managed'` / `'per-agent'`，非法值 400），即时生效 |
| `/api/dsh-codegraph/default-path` | POST | 设为默认项目 `{ path }`（需 `.codegraph/` 里有索引库），同步热切换 MCP |
| `/api/dsh-codegraph/reprobe` | POST | 重跑一次 `<command> --version` 探测，回 `{ cliAvailable, cliProbeError, cliProbeAt }` 并同步 systemPrompt 门禁 |
| `/api/dsh-codegraph/files` | GET | 文件结构 `{ path, files, raw }`（`codegraph files --json`）；旋钮 `filter` / `pattern` / `maxDepth` |
| `/api/dsh-codegraph/explore` | GET | 探索 `{ path, query, output }`（`codegraph explore`，与 MCP 的 `codegraph_explore` 同输出，markdown）；旋钮 `maxFiles` |
| `/api/dsh-codegraph/context` | GET | 任务上下文 `{ path, task, output }`（`codegraph context`，markdown）；旋钮 `maxNodes` |
| `/api/dsh-codegraph/uninit` | POST | **删除 `.codegraph/`** `{ path }`（`codegraph uninit -f`）；未索引目录回 409；撤销的是索引所在的**根** |
| `/api/dsh-codegraph/telemetry` | GET | 只读转达上游匿名用量统计状态 `{ enabled, output }` |
| `/api/dsh-codegraph/projects` | GET | 已见项目列表 `{ projects, indexedCount, effectivePath }`——候选来自活跃会话与插件观察到的 cwd（`/follow` 上报、查过 status 的路径、默认项目），每条现算索引态；monorepo 子目录归并到索引根 |
| `/api/dsh-codegraph/agents` | GET | per-agent MCP 挂载台账 `{ mode, requested, effective, reason, fallback, mounted, live, agents }`——每个 agent 挂没挂上、挂在哪个索引根、没挂的原因（只读） |
| `/api/dsh-codegraph/unlock` | POST | 清挡住索引的陈旧锁 `{ path }`（`codegraph unlock`，幂等：没锁时 exit 0） |
| `/api/dsh-codegraph/cancel` | POST | 取消进行中的 CLI 调用 `{ path? }`（合法 JSON body：`{}` = 全部；畸形 body 回 400，不会升级成「取消全部」）；关标签页的断连也会自动中止对应调用 |
| `/api/dsh-codegraph/diagnose` | GET | 收集诊断包 `{ path?, report }`：`report` 是一段纯文本，含版本/平台、CLI 探测实测原文、索引状态、托管行与**脱敏后**的补丁区块原文、`~/.codegraph` 的 daemon 登记与日志尾、最近一次 CLI 失败、以及采纳率 |
| `/api/dsh-codegraph/metrics` | GET | 采纳率 `{ path? }`：不带 `path` 回全部项目 `{ summaries, since }`；带 `path` 回该项目 `{ project, summary, text, since }` |

`mcp` 是**盘上快照**（不推测下次写入）：`mode` / `cwd` / `disabled` / `indexed` / `cwdExists` + `note`。托管行为空的两种已知空态由 `note` 自证——空占位 `- insert: []` 且默认项目未索引时是「没有已索引的默认项目…设为默认项目后会自动写入」，per-agent 生效时是「托管行已挂起（工具按 agent 挂载）」；真有行在托管时不写 `note`（卡片上 cwd / disabled 已经说清状态，不让它每刷一次重复一遍）。

所有路由的准入 = 本机回环围栏 ∪ 非本机宿主会话（反代 / `--trusted-host` 凭 DSH 会话放行：未登录 401、外部 Host 403）；旧宿主没有 `connection` 服务时退回 loopback-only。`reprobe` 只认 POST：它会真的起一个子进程，不该由 GET 顺带触发。`diagnose` 只认 GET（只读），但它可能补跑一次探测，所以不会在写路径上被顺手调用。

诊断包的脱敏口径（`diagnose`）：`~/.dsh/cordis.patch.yml` 是所有 MCP 服务器共用的文件，别家的行里可能有 `headers` / `env` 这类凭据，所以**只摘 codegraph 相关的两个区块**（本插件区块 + dsh-mcp 卡片区块），并按**键名**处理——`id` / `name` / `serverName` / `transport` / `command` / `args` / `cwd` / `disabled` 留值（这些正是排查要看的东西），其余键一律 `<redacted>`，且 `headers:` / `env:` 这类敏感键会污染整棵子树（连 `authorization:` 的值一起抹掉，但键名保留）。新增字段默认脱敏（fail-closed）。

## 采纳率仪表

卡片上那行「采纳率」回答的是**配置之外**的问题：配好了之后，模型到底买不买账。

- **数据来源**：宿主既有的 `session/event` 事件流（只数 `tool/call`，与 `dsh-agent-instructions` / `dsh-acp` 同一个公开订阅面）。不数 `tool/result`——采纳率问的是「模型想不想用」，失败了也是想用（那是另一个问题，由诊断包回答）。
- **分子/分母（窄口径是主口径）**：命中 `mcp__codegraph__*`；**窄口径**分母是「发现类」调用（`grep` / `glob` / `search` / `find` / `list_dir`），**宽口径**还含 `read` / `view` / `open`。两个都报：`read` 多半是「打开已知道要改的文件」，而 codegraph 替代的是「找东西」——把 `read` 算进主口径会把数字永久压在个位数。
- **`bash` / 媒体 / 网络类不计入分母**：跑测试、装依赖、git 与代码探索无关；`read_image` / `read_pdf` / `web_search` 同理。**实测数字、两个口径的取舍与对路线图的影响见 [docs/adoption-audit.md](./docs/adoption-audit.md)**。
- **分母为 0 显示「还没有探索类调用」而不是 0%**（「一次都没探索」与「探索了但全用 grep」是两回事）；**项目键 = 索引根**（`resolveIndexedRoot`，与托管行 cwd、注入门禁同一口径），所以同一仓库的多个会话归并成一条。未索引项目也会记，但文案标明「这个数字不代表提示词效果」，`/metrics` 另给 `grouped.indexed` / `grouped.unindexed` 合计。
- **只在内存里，宿主重启即归零**，`since` 如实给出起点（观测值，不是审计日志；落盘会把工具名与项目路径长期留在磁盘上）。同一份数据也进诊断包（`/diagnose`）：报告「codegraph 好像没效果」时，第一个要分清的就是「模型根本没用」还是「用了但结果不对」。

请求语义（v0.4.2 起）：

- **POST 路由对畸形 / 超限 / 非对象的 body 一律 400**——不会把「请求体没读出来」当成「没指定路径」而在默认项目上执行写操作。`/cancel` 也在这道门禁内：`{}`（合法 JSON、未指定 path）才是「取消全部」，畸形 body 不会顺带把别的项目正在跑的索引杀掉。
- **路径必须真实存在且是目录**：`status` / `query` / `callers` / `callees` / `impact` / `node` 对不存在的路径回 400（CLI 对不存在的路径会 exit 0 + 空结果，静默得像「没有匹配」）；`--limit` / `--depth` 只收正整数（`limit` 上限 10000，`depth` 的上限由 CLI 自己钳到 10）。
- **祖先口径**：`/default-path` 的 POST 在 monorepo 子目录上会绑定**索引所在的仓库根**；对子目录调 `/init` 回 409（祖先已有索引，避免建出嵌套索引）；`/follow` 拒绝不存在目录的路径上报。

## 兼容性（DSH / codegraph CLI）

- **DSH**：支持二十七档——`0.1.7-rc.2`、`0.2.0-rc.1`、`0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.1-alpha.5`、`0.2.1-rc.1`、`0.2.1-rc.2`、`0.2.1-rc.3`、`0.2.1-rc.4`、`0.2.1-rc.5`、`0.2.2-alpha.3`、`0.2.2-rc.1`、`0.2.2-rc.2`、`0.2.2-rc.3`、`0.2.2-rc.4`、`0.2.2-rc.5`、`0.3.0-alpha.1`、`0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-alpha.2`、`0.4.0-rc.1`、`0.4.0-rc.2`、`0.4.1-alpha.1`。
  - **`0.4.0-rc.1`**：0.4.0 线内的显式声明。旧 `^0.4.0-alpha.2` 已覆盖它（同一 0.4.0 元组，预发布之间不比大小），按本仓规则仍写明。升级指南最新条目仍停在 `v0.4.0-alpha.3`（LLM 映射声明，本仓零引用），主题令牌 453 条不变；调用面与 `0.4.0-alpha.2` 相同。
  - **`0.4.0-rc.2`**：0.4.0 线内的显式声明、引用面零差异。升级指南最新条目仍停在 `v0.4.0-alpha.3`（本仓零引用），主题令牌 453 条不变；宿主新增的布局 CSS 变量 / 属性（`--dsh-frame-leading-clearance`、`data-windows-sidebar-collapsed`、`data-sidebar-right-split` 等）在本仓零命中，`writeText` / `writeBytes` 的新建权限（0644 / 0600）与替换 / 移动保留权限改动也不影响本仓（插件配置写入走自有 `node:fs` 原子写，不调用宿主写文件接口）；调用面与 `0.4.0-rc.1` 相同。
  - **`0.4.1-alpha.1`**：0.4.1 线的首个显式声明档、引用面零差异。升级指南新增 17 条，涉及 Cordis 监听器 `false` 返回语义、fiber 存活 / 错误类、文件写入选项与若干宿主服务接口，均未命中本仓调用面；主题令牌 453 → 455 条（新增 `--dsw-alias-markdown-quote-bar`、`--dsw-corner-radius-scale`），调用面与 `0.4.0-rc.2` 相同。
  - **`0.4.0-alpha.2`**：旧范围不包含 0.4。项目列表和项目汇总按工作区的 `defaultEnvironmentId` 获取主目录，无需先在该目录创建会话。
  - 此前影响本仓行为的版本包括 **`0.2.1-alpha.5`、`0.2.2-alpha.3` 与 `0.3.0-alpha.1`**（`0.2.1-alpha.5`：判定器字段名、`engines.dsh` 的读法、凭据层级、macOS picker 四处；`0.2.2-alpha.3`：**移除一个主题令牌**，三处侧栏 hover 已随档适配；`0.3.0-alpha.1`：`ctx.tools.schemas()` 删为 `getAll()`、执行器拆出 root registry、主题令牌 450 → 453、客户端槽 116 → 149、宿主 Node 下限抬高，详见下），`0.2.0-rc.1` 与 `0.3.0-alpha.1` 也都需要补**范围边界**（`0.3.0-rc.5` 是本仓适配的最后一档 0.3；`0.2.2-rc.5` 是 0.2.2 线的最后一档：17963 个文件逐字节/归一化比对后，本仓 import 的宿主包 `lib/`、`dsh` CLI 的 `lib/`、槽目录、官方 bundle 清单与主题令牌 450 条全部相同；真实改动集中在**网页搜索的 provider 选择**（`dsh-web` 的 `WebSearchRequest` 多一个可选 `llmProvider`），而本仓对 `ctx.web` / `searchProvider` 全仓零引用，同样属**引用面零差异**；`0.2.2-rc.4` 则是本仓 import 的宿主包 `lib/` 逐字节相同、主题令牌 450 → 450 无需重建，唯一真实改动（`dsh-llm` 新增 `CONTENT_REFUSED` 错误码）落在本仓零导入的包上，也是**引用面零差异**；`0.2.2-rc.3` 则是本仓 import 的宿主包 `lib/` 逐字节相同、主题令牌 450 → 450 无需重建、新增的两条客户端槽本仓零注册，同样**零差异**；`0.2.2-rc.2` 则是宿主 API 面零改动但主题令牌 +36 的那档；`0.2.2-rc.1` 是逐文件比对的零差异）。
  - **逐档证据不在这里**：每档的验证方式、实测记录、API 面比对与「未跑」清单在 [ROADMAP § 已完成](./ROADMAP.md#已完成042-之后的工作树) 的「host cohort 逐档实测证据」——README 只留声明；同一事实两处全文是债（[docs/conventions.md](../../docs/conventions.md#文档分层)）。
  - **`0.1.6-alpha.2` / `0.1.5-rc.2` / `0.1.0-rc.7`（历史基线，已不支持）**：那些档位的 `settings` 服务还是旧的 `register(ns, schema)` API，0.1.7 线已换成 `SettingsForms`；本包 `peerDependencies` 下限 `^0.1.7-rc.2` 也会让新宿主拒绝加载到旧宿主上。旧档位的证据保留在 git 历史里，仅作参考。
  - 本包 `peerDependencies` 中的 `@deepseek-ai/dsh` 和 `@deepseek-ai/dsh-mcp-client` 使用相同范围：`^0.1.7-rc.2 || ^0.2.0-rc.1 || ^0.2.0-rc.2 || ^0.2.1-alpha.1 || ^0.2.1-alpha.2 || ^0.2.1-alpha.5 || ^0.2.1-rc.1 || ^0.2.1-rc.2 || ^0.2.1-rc.3 || ^0.2.1-rc.4 || ^0.2.1-rc.5 || ^0.2.2-alpha.3 || ^0.2.2-rc.1 || ^0.2.2-rc.2 || ^0.2.2-rc.3 || ^0.2.2-rc.4 || ^0.2.2-rc.5 || ^0.3.0-alpha.1 || ^0.3.0-rc.1 || ^0.3.0-rc.2 || ^0.3.0-rc.3 || ^0.3.0-rc.4 || ^0.3.0-rc.5 || ^0.4.0-alpha.2 || ^0.4.0-rc.1 || ^0.4.0-rc.2 || ^0.4.1-alpha.1`。两项在 `peerDependenciesMeta` 中均标为 `optional`，只为消除 pnpm 的 unmet-peer 提示，不影响宿主校验。
  - **安装与启动**：DSH 自 `0.1.7-rc.1` 起校验兼容性。本包未设顶层 `engines.dsh`，因此在 `0.3.0-rc.5`、`0.4.0-alpha.2`、`0.4.0-rc.1`、`0.4.0-rc.2` 和 `0.4.1-alpha.1` 上，宿主版本必须同时满足这两项 peer。嵌套的 `dsh.engines.dsh: ">=0.1.7-rc.2"` 仅展示本仓支持的最低档，不参与该判定。不兼容且未豁免时，安装报 `incompatible-version`，启动时插件行被标为 `disabled`（bundle 则整包跳过）。详见[发布门槛第 5 条](../../RELEASING.md#发布门槛每次-tag-前过一遍)。
  - **为什么范围是多段**：预发布参与匹配，`^0.1.7-rc.2` = `>=0.1.7-rc.2 <0.2.0-0`——单段会把整条 0.2 线判死；后续段把适配过的档位逐档显式写出（本仓规则是「适配到哪一档就把哪一档写进范围，并留下实测证据」，`RELEASING.md` 的加档规则据此写明「零差异不是显式化的定义、只是常态」）。第十二段 `^0.2.2-alpha.3` 已被 `^0.2.1-rc.5` 覆盖（显式声明），但**不是零差异**——0.2.2 线首档新增 25 个宿主包、依赖集合 86 → 90，并移除了 `--dsw-specific-sidebar-nav-item-hover`（rss / search 的侧栏 hover 底色在 alpha.3 上会整条失效，三处已改用宿主侧栏自己用的 `--dsw-alias-interactive-bg-hover`；主题令牌快照 403 → 414）。命中任一段即放行，各档的 API 变化与实测范围见 ROADMAP。第十八段 `^0.3.0-alpha.1` 是**修边界**（`^0.2.2-rc.5` 展开为 `>=0.2.2-rc.5 <0.3.0-0`，不含它），而且**是一次真换档**：宿主 `dsh-tools` 把 `schemas()` 整个删掉、换成 `getAll()`，本仓 4 处消费已收敛到 `@hyzyn/dsh-kit` 的 `tools-compat` 双名回退（否则只读档工具裁剪 / MCP 按需加载 / 全局搜索的 MCP 通道会**静默失效**，单测还照样全绿）；执行器同时拆成 root registry（`dsh-tool-executor-native` → `dsh-tool-registry-native`）；主题令牌 450 → 453（+3 / 0 删除）、客户端槽 116 → 149（+35 / −2 / 0 改名，本仓注册的 6 条全部存活）；宿主自带的 Node 下限抬到 `^24.22.3 || >=26.13.1`（本仓开发下限仍是 22.19）。逐条证据见 `scripts/check-dsh-peers.mjs` 头部的第十八档条目与 ROADMAP 的同档条目。第十九段 `^0.3.0-rc.1` 是同一 0.3.0 线内的**显式声明、引用面零差异**档：alpha.1 → rc.1 逐文件比对后包集合一致、本仓 import 的宿主包 `lib/` 全部逐字节相同，唯一真实变化是客户端槽 149 → 150（新增 `conversation.session.panel.activity.item.actions`，本仓零注册）与官方 bundle 清单里 `dsh-cua-bundle` 的位置；主题令牌仍是 453，快照只换了版本元数据；第二十段 `^0.3.0-rc.2` 是同一 0.3.0 线内的**显式声明、引用面零差异**档：rc.1 → rc.2 逐文件比对后宿主包集合只少了随 CUA 内置化退休的 `dsh-cua-bundle`，本仓 import 的宿主运行代码 `lib/` 全部逐字节相同（`dsh-tools` / `dsh-session-projection` / `dsh-client-modules` / `dsh-base` 只改文档链接注释，`dsh-app-boot` 仅新增 CUA bundle 迁移且判定器逐字节相同，`dsh-client-ui-theme` 逐字节相同），客户端槽 150 → 151（新增 `plugins.item.control`，本仓注册的 6 条全存活），主题令牌仍是 453，CUA 内置化本仓零引用。第二十一段 `^0.3.0-rc.3` 是同一 0.3.0 线内的**显式声明、引用面零差异**档：rc.2 → rc.3 逐文件比对后宿主包集合一致（389 → 389）、`dsh` 依赖集合 98 → 98、`engines.node` 不变，`cordis` / `cordis-plugin-loader` / `schemastery` / `cosmokit` 等运行时依赖只抬补丁位且代码逐字节相同；本仓 import 的宿主包 `lib/`（含判定器 `dsh-app-boot`、`dsh-tools`、`dsh-mcp-client`、`dsh-user-approval`、`dsh-client-ui-theme`）全部逐字节相同，主题令牌仍 453；客户端槽 151 → 152（仅新增 `app-cast.overlay`，0 删除 / 0 改名，本仓注册的 6 条宿主槽全存活）。真实变化是 CUA（`ui-cua` 在 macOS / Windows 默认开启、内置 `computer-use` 技能默认提供、`app-cast` 覆盖层）、用户提问 / 审批倒计时（`dsh-user-questions` 新增 `watchTimeout` / `holdTimeout`、`autoReject`）与聊天预设（`dsh-tool-registry-native` 新增可选 `allow`、`dsh-working-directory-context` 新增 `required: false`，chat 预设只保留 `web_search` / `web_fetch` 并省略工作目录提示），本仓对这些接口与预设零引用。`0.3.0-rc.4` 同样是**显式声明、引用面零差异**档——rc.3 → rc.4 逐文件比对：389 个宿主包集合一致、`dsh` 依赖集合 98 → 98、`engines.node` 不变；378 个 `dsh-*` 宿主包统一从 `0.3.0-rc.3` 升到 `0.3.0-rc.4`，`cordis` / `cordis-plugin-loader` / `cordis-plugin-include` / `cordis-plugin-timer` / `schemastery` / `cosmokit` 保持原位，`cordis-plugin-group` 仅 npm 树（1.2.1）与 pnpm 树（1.2.0）解析差异、源码逐字节相同；本仓 import 的宿主包 `lib/`（含判定器 `dsh-app-boot`、`dsh-tools`、`dsh-mcp-client`、`dsh-user-approval`、`dsh-client-ui-theme`）全部逐字节相同，主题令牌仍 453；客户端槽声明无增删（165 → 165，本仓注册的 6 条宿主槽全存活）。真实 `lib/` 差异仅落在 2 个本仓引用面之外的包：`dsh-tool-bash` 把内置 `bash` 工具 `description` 从执行 / 回放 schema 的必填位移到模型参数包装层（执行与 `presentBashCall` 容忍省略），`dsh-client-ui-tool` 的 `terminal-card-model` 配合按 `meta.cwd` 识别无 description 的一次性 bash；本仓不注册 `bash` 工具、不 import `dsh-client-ui-tool`、不消费 `presentCall` / 工具参数 `required`，零引用，无需改插件代码。`0.3.0-rc.5` 同样是**显式声明、引用面零差异**档——rc.4 → rc.5 逐文件比对：389 个宿主包集合一致、`dsh` 依赖集合 98 → 98、`engines.node` 不变；378 个 `dsh-*` 宿主包统一从 `0.3.0-rc.4` 升到 `0.3.0-rc.5`，`cordis` / `cordis-plugin-loader` / `cordis-plugin-include` / `cordis-plugin-timer` / `cordis-plugin-group` / `schemastery` / `cosmokit` 保持原位；本仓 import 的宿主包 `lib/`（含判定器 `dsh-app-boot`、`dsh-tools`、`dsh-mcp-client`、`dsh-user-approval`、`dsh-client-ui-theme`）全部逐字节相同，主题令牌仍 453，客户端槽声明无增删（164 → 164，本仓注册的 6 条宿主槽全存活）。原始字节比对中另 5 个包（`dsh-exec-host` / `dsh-timeline` / `dsh-client-ui-connectors` / `dsh-client-ui-settings-account` / `dsh-client-ui-settings-general`）只差版本串；有非版本串差异的 5 个包全部在本仓引用面之外——`dsh-tool-pwsh` 把内置 `pwsh` 工具的 `description` 在执行 / 回放 schema 中可选化（模型参数层仍必填，与 rc.4 的 `dsh-tool-bash` 同形态）、`dsh-client-ui-tool` 的 `terminal-card-model` 按 `meta.cwd` 识别一次性 `pwsh` 并把超时转后台任务的标记按无退出码路径处理、`dsh-cua-macos` 换原生 helper 的 bundle hash、`dsh-client-modules` 仅内嵌 commit 串（`63fc956` → `2166715`）、`dsh-client-ui-sidebar` 仅内嵌版本与 commit 串（`0.3.0-rc.4-63fc956` → `0.3.0-rc.5-2166715`）；本仓不注册 `bash` / `pwsh` 工具、不 import `dsh-client-ui-tool` / `dsh-cua-macos` / `dsh-client-modules` / `dsh-client-ui-sidebar`，不消费 `presentCall` / 工具参数 `required`，零引用，无需改插件代码。要临时放行别的组合，把豁免写进 profile 自己的 `compatibility.json`（`dsh plugin --profile <p> allow-version <pkg@ver> --dsh-version <ver> --accept-risk`），而不是随手往范围里加段——每加一段都必须是实测过、且 API 面比对过的 cohort。第十三段 `^0.2.2-rc.1` 是**零差异的显式声明**：宿主包集合与依赖集合（90 → 90）都不变，本仓 import 的 26 个宿主包、`dsh` CLI 的 `lib/`、槽目录全部逐字节相同，`lib/` 有差异的 4 个客户端包里只有版本串（`cordis` 4.0.6-alpha.2 → 4.1.0、`schemastery` 3.18.6-alpha.2 → 3.19.0 这类预发布转正的包 `lib/` 也逐字节相同）。第十四段 `^0.2.2-rc.2` 同样是**显式声明**（`>=0.2.2-rc.1 <0.3.0-0` 本来就含它），但它**不是零差异**：宿主 API 面确实一处未改——判定器 `plugin-compatibility.ts`、`defineTool`（`core/tools/src/schema.ts`）、`dsh-host-webserver` 的 `src/` 在两档之间 **diff 为空**，工具错误分类只是**纯增量**（新增 `ToolContextUnavailableError` 与审批拒绝的 `ApprovalError` 三元码，`errorInfo()` 的判据一字未动，`throw new Error` 的旧写法照旧被接受）；真正变的是**主题令牌表 414 → 450（+36 / 0 删除 / 0 改名）**，本仓在用的 45 个 `--dsw-*` 全部存活，快照已用 `0.2.2-rc.2` 宿主重新生成。另有一条**行为变化要记着**：`0.2.2-rc.2` 起插件客户端 bundle 加载失败**不再中止宿主启动**（`boot-client.ts` 的 `requiredClientEntryNames` 白名单只含内置包，插件侧降级为一次 `console.warn`），所以「页面能打开」不再能证明插件加载了——验收要看控制台与 `error` / `entryId`。第十五段 `^0.2.2-rc.3` 是**零差异的显式声明**（`>=0.2.2-rc.2 <0.3.0-0` 本来就含它，预发布之间不比大小）：逐文件比对 rc.2（桌面版 `app.asar` 里的 dsh 载荷）与本机 rc.3，**本仓 import 的宿主包 `lib/` 全部逐字节相同**（`cordis` / `dsh-app-boot` 判定器 / `dsh-tools` / `dsh-host-webserver` / `dsh-mcp-client` / `dsh-subprocess` / `dsh-subprocess-local` / `dsh-settings` / `dsh-storage` / `schemastery`）；真正有改动的只有 8 个包的 `src/`，且一处都不落在本仓引用面内——`dsh-client-ui-sidebar` / `-workspace` 的槽面**只增**（新增 `sidebar.session.action`（`hoc`）与 `workspace.picker` Factory + `workspace.picker.directoryFlow`，本仓只注册 `settings.kit.item` / `settings.plugin.item` / `sidebar.right.pane.tab` 三条，两档逐字节相同）、`dsh-client-ui-directory-picker-browse` / `-native` 把选择器补进第三个 directoryFlow 洞、`dsh-cordis-client-runner` 的槽目录同步新增两条（仍 0 删 0 改名）、`dsh-official-bundles` 新增官方 bundle `@deepseek-ai/dsh-deepseek-chat-import`、`dsh-session-log-export` 让不可读附件不再整体失败、`dsh-tool-cordis` 的 API 目录补文档；其余约 36 个 `client-ui-*` 的 `lib/client.js` 差异**只有 CSS Module 类名前缀**（构建期哈希换了种子，归一化后为空）。主题令牌 **450 → 450**，快照**不需要重建**（`--check` 逐字一致）。第十六段 `^0.2.2-rc.4` 是**引用面零差异的显式声明**（`>=0.2.2-rc.3 <0.3.0-0` 本来就含它，预发布之间不比大小）：逐文件比对 rc.3（桌面版 `app.asar` 载荷）与本机 rc.4，本仓 import 的宿主包 `lib/`、槽目录（`dsh-cordis-client-runner`）、`dsh-client-ui-slots` 与官方 bundle 清单全部逐字节相同；真实改动只有三处且都在引用面外——`dsh-llm` 错误码表新增 `CONTENT_REFUSED`（纯增量）与 `dsh-llm-deepseek` 的 `refusal(details)` 分支、`dsh-experimental-liveshare` 多注入一个 `workerNodeModeEnv`、`dsh-experimental-inspector` 的 DevTools 分块换版；其余差异归一化后只剩 CSS Module 类名前缀与 commit 串。主题令牌仍是 **450**。第十七段 `^0.2.2-rc.5` 同样是**引用面零差异的显式声明**（`>=0.2.2-rc.4 <0.3.0-0` 本来就含它，预发布之间不比大小）：两边都用 npm 装（rc.4 装到一次性临时目录、rc.5 取本机全局），各 339 个宿主包且集合完全一致，17963 个文件逐一比对（先归一化版本串、CSS Module 类名哈希与 `dsh-client-modules` 的 commit 串），有实质差异的只有 55 个文件、全在 6 个包的 web 搜索面上：`dsh-web` 的 `WebSearchRequest` 多一个可选 `llmProvider`（未显式配置搜索 provider 时按模型请求的路由选——DeepSeek 路由用旧版 Messages 搜索、其余用 Search API），`dsh-tool-web` / `dsh-web-search-deepseek` / `dsh-web-deepseek-api` / `dsh-client-ui-settings-web-search` 随之改文案与 `searchAutoHint`，`dsh-base/cordis.patch.yml` 删掉写死的 `searchProvider: deepseek-search-api`；`dsh-api-remotes/lib/client.js` 只差一处内嵌的 `sourceLocation` 行号（`152` → `174`），`dsh-tool-cordis` 的 API 目录差的是同一条 `WebSearchRequest` 声明。这些**一处都不在本仓引用面上**：`ctx.web` / `searchProvider` / `fetchProvider` / `dsh-web` 的搜索接缝全仓零引用。
- **codegraph CLI**：版本矩阵——`1.5.0`（macOS）与 `1.6.0`（Windows / macOS）实测过全链路；用到的子命令是 `status` / `query` / `callers` / `callees` / `impact` / `node` / `sync` / `index`，旗标逐个核对过。`codegraph serve --mcp` 仍可用（顶层 help 不列，`codegraph serve --help` 在），托管行无需改动。升级 CLI 后请重验：`-y` 这类旗标恰好是版本相关的（本插件刻意不带它，见下）。
- **浏览器半体的 URL 形态**：当前 DSH 走 client-modules 的 combo 路由，单包直链 `/plugins/@hyzyn/dsh-codegraph/client.js` 已不再直接可用；浏览器只用 boot graph（`window.__DSH_BOOT__`）下发的 `/plugins/??<id>/client.js&rev=…`，插件侧无需改动。
- **操作系统**：Windows / macOS / Linux 都按同一份代码走，CI 已是三平台矩阵（`pnpm -r build` + `typecheck` + `test`）。
  - **Windows**：CLI 走 `%COMSPEC% /d /s /c` + cmd 转义（npm / pnpm 全局安装只给 `.cmd` shim，`execFile` 直连会 `ENOENT`）；超时用 `taskkill /pid <pid> /T /F` **连 shim 里的孙进程一起收**（只杀 cmd.exe 的话大仓库 `index` 会继续跑完）；补丁文件重写沿用原文件行尾（CRLF 文件不会被写成混合行尾，重写也不改变行数）。
  - **`index` 不会替你初始化**：`codegraph index --help` 写着「same result as a fresh init」，但那说的是**全量重建的结果**等同于刚 init 完，不是「index 会初始化」。对没有 `.codegraph/` 的目录，`index` / `sync` 都会直接报 `CodeGraph not initialized in <path>` + `Run "codegraph init" first`。故卡片的「初始化索引」按钮走的是 `init`。
    - 参数固定为 `init -- <path>`：**不带 `-y`**（那是 CLI 1.6.0 才有的旗标，1.5.0 会 `error: unknown option '-y'`；不带也不会挂起，运行器无 TTY，两版实测都自己取默认值跑完）。**也不带 `-f`**（CLI 用它兜住「家目录 / 文件系统根」这类误伤，不该由插件替用户绕过）。这是本插件**唯一往用户项目里写东西**的动作：只在 `.codegraph/` 下建 `codegraph.db` 与一个自忽略的 `.gitignore`（内容 `*` + `!.gitignore`），**不碰任何源文件、也不改项目根的 `.gitignore`**；`uninit` 可整体撤销。卡片上是两步确认，且**绝不会自动触发**。
    - `init` / `index` 会触发 codegraph CLI 自己的匿名用量统计（`codegraph telemetry off` 或 `CODEGRAPH_TELEMETRY=0` 可关）。插件不改这个开关——那是用户的偏好。
  - **PATH**：探测与调用都用插件配置的 `command`（默认 `codegraph`，走 PATH）。从 Dock / 开始菜单这类不继承 shell 环境的入口启动宿主时，PATH 里可能没有 CLI——此时 usage 段不注入（公告段照常）、卡片点不出可用命令。**PATH 在宿主进程启动时读取**，所以两条修法：把 `command` 写成绝对路径（改 profile 补丁触发热重载并重新探测），或从新开的终端重启宿主；改完点卡片上的**重新探测**（`POST /reprobe`）即可就地确认，卡片会把探测失败的**实测原文**（`spawn codegraph ENOENT`、非零退出的 stderr、超时）显示出来，用来区分「没装 / 装错 / 命令不在 PATH」。
    - 中文（及其它非 UTF-8 代码页）Windows 上 stderr 按控制台代码页输出；插件用 `@hyzyn/dsh-kit` 的容错解码器（UTF-8 优先，遇非法字节整体回落代码页）解，卡片上的报错是中文原文而不是 `���`。
    - **MCP 行**：`dsh-mcp-client` 用官方 SDK 的 `StdioClientTransport`（SDK 依赖 `cross-spawn`），Windows 上 `.cmd` shim 由它自己解析，托管行无需平台分支。上游 CLI 本身三平台 × x64/arm64 官方支持（自带 Node 运行时）；本插件侧的索引判定只看 `.codegraph/` 下的 `*.db`，不写死库文件名。

## 开发

```bash
pnpm --filter @hyzyn/dsh-codegraph build
pnpm --filter @hyzyn/dsh-codegraph typecheck
pnpm test                                   # 仓库级 vitest（也可 vitest run packages/codegraph）
pnpm --filter @hyzyn/dsh-codegraph test     # 只跑本包（托管行决策矩阵 + CLI 旋钮 + 路由回归）
node packages/codegraph/scripts/preview-card.mjs        # 卡片预览 HTML → .preview/（--png 需普通终端）
node scripts/verify-codegraph-indexforce.mjs --profile test --port 3086    # 真机：indexForce 真的带 --force
node scripts/verify-codegraph-host-contract.mjs --profile test --port 3087 # 真机：宿主契约全绿（项数以输出为准）
#   旧宿主需加 --dsh-bin / --runtime-store；DSH 要写 ~/.dsh/profiles/…，沙箱只读时会被 EPERM 拦住
```

### per-agent 的三层验收

三层各测一件事，**缺一层就有一个真问题测不到**：

| 脚本 | 层次 | 测什么 |
| --- | --- | --- |
| `verify-codegraph-agent-scope.mjs` | 机制 | 最小 Cordis 根：scope 能挂 mcp-client、同名跨 scope 不冲突、全局层干净、释放只回收自己 |
| `verify-codegraph-host-contract.mjs` | 路由/开关 | 起真宿主：全部路由、`mcpScope` 切换、全局托管行挂起/恢复、真实补丁逐字节未变 |
| `verify-codegraph-agent-integration.mjs` | **集成** | 挂**真插件**，用真 `AgentRegistry` 驱动一次真 `agent/created` → 断言工具落到**那个 agent**、无索引的 agent 不挂、`agent/disposed` 回收 |

第三层是补出来的：前两层全绿也**证明不了**「用户开会话时 MCP 真的挂上了」——机制脚本用假 agent，宿主脚本那个宿主里没有 agent 被创建。三个脚本都自造临时项目、自收子进程，并断言真实 `~/.dsh/cordis.patch.yml` 逐字节未变；后两个还给被测对象隔离 `DSH_HOME`（不隔离时插件当场去写用户真实配置，CG45）。

浏览器半体的源码在 `client-src/index.js`；`build` 经 `scripts/build-client.mjs` 产出包根的 `client.js`——删掉 index.js 对 `client-src/pure.js` 的 import、把 pure.js（纯逻辑，可在 vitest 里直接测，见 `test/client-pure.test.ts`）剥掉 `export` 后内联进 factory，产物仍是单文件无 import。CI 的 artifact-diff 以逐字节一致为闸，改源码后忘了重新 build 会直接红。

升级本机 DSH 之后，先重链再 typecheck——否则 `packages/*/node_modules/@deepseek-ai/*` 还是仓库
`.pnpm` 里那份旧副本，插件与宿主各持一份不同版本的库，兼容性问题会被掩盖：

```bash
node scripts/link-dsh-runtime.mjs     # 把 packages/* 的 @deepseek-ai/* 与 @hyzyn/dsh-kit 链到 dsh 运行时 / 本仓库 workspace
```

规划与缺陷记录（都不随包分发，只在仓库里，因此用绝对链接）：

- [DEFECTS.md](https://github.com/hyzyn/dsh-plugin-kit/blob/main/packages/codegraph/DEFECTS.md)：缺陷编号字典——`CG01`–`CG73` 的索引（症状 + 修复/设计意图）；逐条原文、验收记录与原始待办冻结在 git 历史里（见其 §4）。
- [ROADMAP.md](https://github.com/hyzyn/dsh-plugin-kit/blob/main/packages/codegraph/ROADMAP.md)：增强路线图——P0–P3 分档、代价、架构项（per-agent 挂载 / 采纳率仪表 / 诊断包）与开工顺序。
- [docs/p0-plan.md](https://github.com/hyzyn/dsh-plugin-kit/blob/main/packages/codegraph/docs/p0-plan.md)：per-agent scoped MCP 挂载的完整方案与实测（已完成项的设计文档，**移入包内 `docs/`**）。
- [docs/adoption-audit.md](https://github.com/hyzyn/dsh-plugin-kit/blob/main/packages/codegraph/docs/adoption-audit.md)：采纳率实测——从 177 个真实历史会话算出的数字、两个口径的取舍、以及对路线图的影响（**移入包内 `docs/`**）。

## 安装到 DSH

```bash
dsh plugin --profile web add link:$(pwd)
```

## 配置

设置面在宿主里的位置随 DSH 版本变，但**始终是同一份表单**——各代际的落点与四条注册契约的唯一归宿在
[conventions.md § 客户端设置面](../../docs/conventions.md#客户端设置面内联优先)。

```ts
export interface Config {
  /** 关闭整个插件。默认开。 */
  enabled?: boolean
  /** 是否向 agent 注入插件能力公告。默认开。 */
  announceToAgent?: boolean
  /** 是否向 systemPrompt 注入 CodeGraph 使用指引（CODEGRAPH_START 区块）。默认开。 */
  usageGuidance?: boolean
  /** codegraph CLI 命令，默认 `codegraph`。 */
  command?: string
  /** 默认项目路径，默认 `process.cwd()`。 */
  defaultPath?: string
  /** 是否托管 codegraph MCP 服务器行。默认开；关闭时撤销本插件写入的托管行。 */
  mcpIntegration?: boolean
  /** 托管行 cwd 是否跟随活动会话。默认开；「设为默认项目」会把它关掉。per-agent 生效时本项无意义。 */
  followSession?: boolean
  /**
   * MCP 挂载模式，默认 `'per-agent'`。
   * - `'managed'`：一行托管 + 按会话热切换；那行建在根 scope 上，没有索引的会话也会继承它。
   * - `'per-agent'`：每个 agent 在自己的 scope 里挂一份 dsh-mcp-client，cwd = 它会话的索引根；
   *   **没有可用索引的会话不挂**（不回落）。
   * 前提不成立时退回 managed 并在卡片上说明原因（无 agent 事件面 / 区块外手工 codegraph 行 /
   * MCP 总开关关闭），不会静默退回。回滚就是显式写 `'managed'`。代价：每个已索引会话约 40MB。
   */
  mcpScope?: 'managed' | 'per-agent'
  /** 查询类命令（status/query/callers/callees/impact/node）超时毫秒数，默认 60000；0 = 不限时。 */
  cliTimeoutMs?: number
  /** 索引类命令（sync/index）超时毫秒数，默认 600000；0 = 不限时。 */
  indexTimeoutMs?: number
  /** 给 `codegraph index` 追加 `--force`（CLI 拒绝索引家目录/文件系统根时会用到）。默认关。 */
  indexForce?: boolean
  /**
   * 检测到索引过期时**自动重建**（`session/event` 首次 `user/message` 时检查，每项目每次宿主运行
   * 最多一次）。默认关。语义是重建而不是同步：实测 `codegraph sync` 对「提取器版本落后」会返回
   * `Already up to date` 且不清除信号。
   */
  autoReindex?: boolean
}
```

settings 命名空间 `codegraph` 里保存过的 `defaultPath` / `mcpIntegration` / `followSession` / `mcpScope` / `announceToAgent` / `usageGuidance` 优先于插件配置：「设为默认项目」写 `defaultPath` 并把 `followSession` 关掉，其余复选框与模式开关写其余项（`POST /api/dsh-codegraph/settings`）。

`command` / `cliTimeoutMs` / `indexTimeoutMs` / `indexForce` 是**安装级旋钮**，只读插件配置、不进 settings 命名空间。在 profile 的补丁里按 id 覆盖即可，例如：

```yaml
- id: codegraph
  config:
    indexTimeoutMs: 1800000
    indexForce: true
```

超时命中时卡片上的报错会直接点名对应配置项（`cliTimeoutMs` / `indexTimeoutMs`），不必去翻日志。

## 系统提示词

安装后自动向 systemPrompt 注入两段提示（合计最多约 220 token）：

- `plugin:dsh-codegraph`（order 150）：插件能力公告（中文，≤70 字符），只说「本机有这个插件、用户提到代码图谱/索引/调用链就引导他打开卡片」；卡片内部有哪些按钮是 UI 细节，不占模型上下文。
- `plugin:dsh-codegraph:usage`（order 151）：CodeGraph 使用指引（CODEGRAPH_START 区块，≤600 字符）。**DSH 的 MCP 客户端不读 `instructions`**，所以这块补的是上游 `CODEGRAPH_INSTRUCTIONS_BLOCK` 的定位，外加三条：**何时用它**（`.codegraph/` 里要有索引库）、**两个入口**（常驻 MCP 档给 `mcp__codegraph__codegraph_explore` 与 `run_code` 中的 `tools.mcp__codegraph__codegraph_explore`，按需档 `maxMcpProcesses = 0` 给本插件动态单参注册的原生 `codegraph_explore` 与 `run_code` 中的 `tools.codegraph_explore`；外加 shell 兜底，命令名按 `command` 配置渲染、`--path` 换项目）、**失败怎么办**（没索引就用常规搜索，别替用户跑 `codegraph init`）。

两段门禁**刻意不对等**：

1. **开关**：卡片上的两个复选框写 settings 命名空间（`POST /api/dsh-codegraph/settings`），改完即时增删 section；也可以用安装级配置关掉（`announceToAgent: false` / `usageGuidance: false`）。两段都受它管；切换 `maxMcpProcesses`（常驻档与按需档 `0` 之间）也会同步增删原生 `codegraph_explore` 工具并即时重注册对应文案。
2. **CLI 探测（仅 usage 段）**：挂载时跑一次 `<command> --version`，未落地或失败时 usage 段不注入（并 `console.warn`，带上失败原文）。**公告段不跟它走**：卡片路由无条件注册，探测没落地时把公告也吞掉，等于「卡片明明能用，模型却不知道它存在」。探测结果不是锁死的：卡片「重新探测」或 `POST /reprobe` 会重跑一次并即时刷新两段 section。
3. **索引门禁与作用域（仅 usage 段）**：当宿主提供 `agents` 服务或派发 `agent/created` 时，usage 段按 agent 对象身份独立挂载到每个 `agent.ctx` 的 `systemPrompt` scope 上，以该 agent 会话的实时工作目录（优先 `workingDirectory.get(session)`，回落 `session.header.cwd`，并订阅 `workspace-root/change`）按 `indexState` 判定——已索引会话与未索引会话互不串台，切换活动会话不会撤销其它已索引会话的指引，插件卸载时通过根 `ctx.effect` 统一回收全部 agent fiber；仅在没有 agent 面的最小宿主上回落到根 scope（按 `effectivePath` 判定），并在 `agents` 服务迟到或首个 `agent/created` 到来时撤销根兜底。**公告段不设这道门禁**。
