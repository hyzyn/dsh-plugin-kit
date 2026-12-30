# @hyzyn/dsh-codegraph 增强路线图

> 2026-09-22，基于 0.4.2 工作树的一次静态复核 + 本机实跑 + 与 per-agent 隔离模型
> （`dsh-simple-codegraph`：每个 Agent 各自一个 scope 内挂 `dsh-mcp-client`）的对照分析产出。
>
> 本文放**前瞻规划 + 尚未开工的待办**；**缺陷**仍按 `CGxx` 编号记在 [DEFECTS.md](./DEFECTS.md)。
> 本文每一项在动手前先转成可验收条目（做完回填「落点 + 门槛」），不要只停留在规划里。
> 2026-09-25 起，DEFECTS.md 的「待办 / 路线图」一节已并入本文（见下方同名小节）。
>
> 已被排除的候选：**跨包 `dshHome()` 归一**（CG35）在 0.4.2 已修完——`packages/*` 全部改走
> `@hyzyn/dsh-kit`，走 `node scripts/check-dsh-home.mjs` 实测通过（「DSH_HOME 推导只存在于
> @hyzyn/dsh-kit」），不要再当作待办开工。

## 基线（本次实测）

| 项 | 结果 |
| --- | --- |
| 包版本 | 0.4.2；registry `dist-tags.latest` = **0.4.2**（2026-09-19 发布）——DEFECTS.md §4「冻结记录」里那份「验收记录」中「0.4.2 仅存在于工作树」那句已过期 |
| `npx vitest run packages/codegraph` | **202 passed / 10 files** |
| `npx vitest run`（全仓） | **779 passed / 48 files** |
| `npx tsc --noEmit -p packages/codegraph/tsconfig.json` | 干净 |
| 本包可用的运行时依赖 | `packages/codegraph/node_modules/@deepseek-ai/` 目前只有 `cordis` + `schemastery`（其余靠 `scripts/link-dsh-runtime.mjs` 链接） |
| 宿主事件面（本机 DSH 实测存在） | `agent/created`、`agent/disposed`、`agent/inbox/inserted`、`tool/call`、`tool/result`、`system-prompt/assemble` |

**2026-09-25 复测**（只列与上表**不同**的项；上表是 2026-09-22 的时点快照，**原值保留不改**）：

| 项 | 2026-09-22（上表） | 2026-09-25（复测） |
| --- | --- | --- |
| 包版本 | `0.4.2` | **`0.5.2`**（本机 `package.json`）。⚠️ **registry 的 `dist-tags.latest` 本次未能复核**——`npm view` 在本机因 `~/.npm` 缓存 EPERM 失败，上表那句「= 0.4.2」未经验证、也未改动 |
| `npx vitest run packages/codegraph` | 202 passed / 10 files | **14 files / 317 tests**（该时点输出）<br>`npx vitest run packages/codegraph --reporter=dot` |
| `npx vitest run`（全仓） | 779 passed / 48 files | **56 files / 965 tests**（该时点输出）<br>`pnpm test` |
| 本包可用的运行时依赖 | `cordis` + `schemastery` | **`cordis` + `dsh-mcp-client` + `schemastery`**（`dsh-mcp-client` 是 optional peer，pnpm 已装） |
| 宿主基线 | 本机 `0.1.6-alpha.2`；`engines` 下限 `0.1.2-rc.1` | 本机 **`0.1.7-rc.2` + `0.2.0-rc.1` + `0.2.0-rc.2` + `0.2.1-alpha.1` + `0.2.1-alpha.2`**；peer `^0.1.7-rc.2 \|\| ^0.2.0-rc.1 \|\| ^0.2.0-rc.2 \|\| ^0.2.1-alpha.1 \|\| ^0.2.1-alpha.2`；`dsh.engines.dsh` `>=0.1.7-rc.2`（最低档） |
| host-contract 真机 | P3-a 记 25/25、P2-b 记 31/31（均 `0.1.6-alpha.2`） | **42/42**（`0.1.7-rc.1`、`0.1.7-rc.2`、`0.2.0-rc.2` 与 `0.2.1-alpha.1` 各一次，见本文「host cohort 逐档实测证据」） |
| 路由条数 | P3-a 时点记 18 条 | **25**（该时点输出）<br>`grep -oE "/api/dsh-codegraph/[a-z-]+" packages/codegraph/src/index.ts \| sort -u \| wc -l` |

> 下文的 P2-b / P3-a 两节是**当时的落点记录**，其中的 31 / 25 / 18 是历史值，按维护规则**保留不改**。
>
> **本表只留「必须真机才有」的值**（`42/42`、包版本、本机宿主版本、依赖面）；可现算的项一律写成
> **命令 + 该时点输出**——写死成数字就一定会漂，而本文件已经有三份快照了（09-22 表、本表、
> P2-b / P3-a 正文）。**下次复测请重跑上面这些命令，不要再新增一张对照表。**

## 判断

这个插件**不缺功能**，缺的是三层上的东西：

1. **上限在架构**：一台 MCP 服务器同一时刻只挂一个项目，多项目是**时分复用**；`followSession`
   每次会话切换都要重写 `~/.dsh/cordis.patch.yml` 并触发 `watchUserPatches` 重建连接。
2. **体验在测量**：插件**不知道**模型有没有真的用上 CodeGraph —— 它 `inject: []`，一个工具/事件面
   都没接，「采纳率」目前只能靠感觉，也就无从判断提示词该收紧还是放松。
3. **成熟度在环境健壮性**：坏锁、常驻 daemon、PATH / HOME / 控制台编码——这类故障占了实际问题的
   绝大多数，而卡片对它们几乎没有入口。

功能面（CLI 子命令覆盖率）反而是最不缺的，且维护者已在审计时点列全——那批原始待办现由本文的
「缺陷审计时点列出的原始待办」一节承接（自 DEFECTS.md 迁入，见该节的 ⚠️ 标注）。

## 缺陷审计时点列出的原始待办（自 DEFECTS.md 迁入）

> 2026-09-25 从 `DEFECTS.md` 的「待办 / 路线图」一节**逐字迁入**，一条未删——原文在那里与
> 本文件的「已完成」一节并存、口径不一致，现在合并到一处，两边内容都保留。
> **缺陷**仍按 `CGxx` 编号记在 [DEFECTS.md](./DEFECTS.md)，本文只放「还没做的事」。

> ⚠️ **标注（本次未擅改）——下面 8 条与上文「已完成 / 优先级总表」存在口径冲突**：
> 上文已把 **CLI 面补全**（`explore`/`context`/`files`/`affected`/`uninit`/`unlock`/`telemetry`）、
> **查询参数面板**、**已索引项目列表 + 一键切换**、**遥测提示** 标为 ✅ 已完成（仅 `daemon` 仍缺），
> 而下面这几条是**审计时点**的原始措辞、没有跟着更新。按维护规则「只标注、不擅自改」，
> 原文照录，请以上文「已完成」一节的落点与用例为准。

> 新发现的缺陷接着 `CG63` 往后编号记在 [DEFECTS.md](./DEFECTS.md) 的索引表，不要只留在对话里。
>
> **分档（P0–P3）、代价、架构项与开工顺序见本文的 [「优先级总表」](#优先级总表) 与
> [「建议开工顺序」](#建议开工顺序)**——本节保留缺陷审计时点列出的原始待办
> （CLI 面 / 查询参数 / 多项目列表 / 遥测 / daemon / i18n / E2E），与那两节不重复。

- **CLI 还有一多半没进 GUI**（实测 `codegraph --help`）：`explore`（旗舰，且 usage guidance
  正是让模型用它）、`context`、`files`、`affected`、`uninit`、`unlock`、`daemon`。
  README 把 `codegraph uninit` 写成「初始化按钮的撤销路径」，GUI 里却做不到 —— 要么补按钮，
  要么改 README。`unlock` 尤其值得做：实测项目里确实有 `codegraph.lock` 与常驻 daemon
  （`.codegraph/daemon.pid` + `daemon.sock` + `daemon.log`，`~/.codegraph/daemons/` 两个实例），
  一次被强杀的 index 留下的坏锁会挡住后续索引，而卡片没有任何入口。
- **查询参数面板**：`query -k/--kind`、`callers|callees -l/--limit`（CLI 默认 20）、
  `node --offset/--limit/--symbols-only`、`impact --depth`（卡片固定 2）都是透传就能用的旋钮。
- **多项目**：一台 codegraph MCP 服务器同一时刻只挂一个项目是既成事实，卡片却没有
  「已索引项目列表 + 一键切换」；`files`/`status` 配合 `.codegraph` 扫描能做出这个列表。
- **遥测**：`init`/`index` 会触发 CLI 自己的匿名用量统计，README 提了 `codegraph telemetry off`，
  卡片既不提示也不给开关。（上游 CLI 的 1.6.0 输出里也带这句提示。）
- **daemon 可见性**：`daemon.pid`/`daemon.log` 是排障第一现场，卡片可以显示「有没有常驻 daemon、
  日志尾 N 行」，把「MCP 拿不到结果」这类问题从猜变成看。
- **卡片 i18n**：全中文（含 `label: () => "Codegraph"` 旁边的所有文案），而包同时维护英文 README。
- **端到端脚本**：`packages/codegraph` 仍没有 tty 那类 `integration.mjs` / `*-smoke.mjs`
  （路由的 HTTP 层行为——并发、断连、body 超限——只有 vitest 里的 fake req/res）。
  `verify-codegraph-indexforce.mjs` 是唯一真机端到端，需要本机装 DSH，跑不了 CI。

## 优先级总表

代价口径：**S** < 半天｜**M** 1–2 天｜**L** > 3 天。

| 级别 | 事项 | 影响 | 代价 | 落点 |
| --- | --- | --- | --- | --- |
| **P0** | ~~agent 侧改 **per-agent scoped MCP 挂载**~~ **✅ 已实现**（**默认 `per-agent`**——2026-10-24 从 managed 翻过来，`mcpScope: 'managed'` 显式回滚；托管行保留为回落） | 多项目真并行；删掉写盘 + 热加载 + 竞态整条链；跟随不再依赖 GUI 页面；**默认就没有索引的会话拿不到工具**（披露面收口） | M–L | `src/scope.ts`（新）+ `apply()` 接线 + `/agents` + 卡片开关；见 [docs/p0-plan.md](./docs/p0-plan.md) |
| **P1** | ~~**注入加索引门禁**~~ **✅ 已完成**（见下） | 无索引仓库里省掉约 310 token/轮，也不再诱导模型调必然失败的工具 | S | `refreshGuidance()` + 5 条门禁用例 |
| **P1** | ~~**一键诊断包**~~ **✅ 已完成**（见下） | 环境性故障的排查路径固化成一个按钮 | S | `GET /diagnose` + 卡片按钮 + 6 条用例 |
| **P1** | ~~**采纳率仪表**~~ **✅ 已完成**（见下） | 把「提示词有没有用」从感觉变成数字；有数据才谈得上调提示词或做预注入 | S–M | `createMetricsCollector()` + `/api/dsh-codegraph/metrics` + 卡片一行 |
| **P1** | ~~**索引生命周期**：`unlock` + 自动重建~~ **✅ 已完成**（见下；daemon 日志尾与陈旧 pid 判定随 `/diagnose` 已可见） | 把「模型拿到陈旧结果 / 被坏锁挡住」在发生前化解 | M | `unlockArgs()` / `staleReasonsFromStatus()` / `maybeAutoReindex()` + 卡片「解锁」按钮 |
| **P2** | ~~CLI 面补全~~ **✅ 已完成**（`explore`/`context`/`files`/`affected`/`uninit`/`unlock`/`telemetry` + 查询参数面板；`daemon` 仍缺） | 功能完整度 | M | `makeRoutes` + 卡片 |
| **P2** | ~~已索引项目列表 + 一键切换 / 查询参数面板 / 遥测提示~~ **✅ 已完成**；其余（卡片 i18n）未做 | 体验与工程面 | M | `/projects` + 卡片胶囊按钮 |
| **P3** | ~~CG32–CG34 销号~~ **✅ 已关闭**（无原文，改为门禁矩阵复核）、~~宿主版本基线对齐~~ **✅ 已完成**（CG42）、~~browser 半体纯逻辑抽测~~ **✅ 已完成**（P3-b） | 可信度与工程债 | S–M | `DEFECTS.md` / `README.md` / CI |

## 已完成（0.4.2 之后的工作树）

### per-agent 使用指引生命周期与按需原生 `codegraph_explore` 动态注册 ✅

**问题**：① 原生按需工具 `codegraph_explore`（`maxMcpProcesses = 0`）原先只在 `ctx.effect` 里一次性读 `ctx.get('tools')`（漏掉后加载的 `tools` 服务）并向 `tools.register(tool, { when })` 传第二参；真实宿主 `dsh-tools` 的 `register(definition)` 只接单参并忽略第二参，导致默认常驻档（`maxMcpProcesses = -1`）也会把 `codegraph_explore` 泄漏到每个会话，且 `execute` 忽略 `exec.agent` 固定查询全局 `effectiveProjectPath`。② `plugin:dsh-codegraph:usage` 此前只挂在根 `systemPrompt` scope 上并按全局 `effectiveProjectPath` 判定，并行多会话时未索引会话会继承指引或活动会话切换会撤掉已索引会话的指引；此外指引正文未区分常驻 MCP 档与按需档在 `run_code`（PTC）中的实际工具绑定名。

**做法**：
1. **按需工具显式对账**：通过 `ctx.inject(['tools'])` 与初始 `ctx.get('tools')` 同时跟踪 `tools` 服务，由幂等的 `syncOnDemandTool()` 维护单个 `onDemandToolDisposer`——仅在 `maxMcpProcesses === 0` 时以单参 `tools.register(definition)` 注册，切回常驻档、`tools` 停用或插件卸载时立即撤销；`execute` 省略 `path` 时经共享 `sessionCwdOf(exec?.agent?.session)`（优先 `workingDirectory.get(session)`，回落 `session.header.cwd`）向上解析索引根，仅无会话目录时才回落 `effectiveProjectPath`。
2. **per-agent `plugin:dsh-codegraph:usage` 控制器**：按 agent 对象身份（`Map<AgentLike, UsageAgentEntry>`）独立挂载到各 `agent.ctx`，监听 `session/event` 的 `workspace-root/change` 按实时目录同步，在 `agent/created` 中安全等待 Cordis fiber（失败不破坏会话创建），并在无条件根 `ctx.effect` 卸载时等待并释放全部 per-agent fiber；根 `systemPrompt` 重启不清空 `usageAgents`；兼容无 agent 面的最小宿主根 scope 兜底，在 `agents` 到货或首个 `agent/created` 触发时撤销根兜底；对称处理非 fiber `inject` 垫片、`INACTIVE_EFFECT` 隔离与瞬态回调错误重试。
3. **分模式 `codegraphUsageGuidance(command, onDemand)`**：常驻 MCP 档写明 `mcp__codegraph__codegraph_explore` 与 `run_code` 中的 `tools.mcp__codegraph__codegraph_explore`，按需档写明 `codegraph_explore` 与 `tools.codegraph_explore`，两档默认命令名均 ≤520 字符（82 字符绝对路径命令 ≤600 字符），且切换 `maxMcpProcesses` 时实时重注册对应正文。

**落点**：`src/index.ts`、`test/cli-route.test.ts`、`test/on-demand-tool.test.ts`、`README.md`、`README.en.md`。

### 功能页归类扩容：未归类可见 + 判定依据 ✅

**问题**：拿一份真实 Java 工程的索引跑覆盖率，`application` 模块 2374 个业务文件里有 **979 个（41%）** 落进「其他」——其中 vo 337 + dto 287 + model 142 是数据模型；而「数据存储」1026 个里 **889 个其实是 `service/` 业务代码**（真 dao/mapper/repository 只有 235）。更糟的是卡片渲染时把 `other` 直接 `filter` 掉，最大的那个桶在界面上根本不存在，用户没有任何线索判断归类准不准。

**做法**：

1. **功能域扩表**（`FEATURE_SPEC.server`）：`service/` 从「数据存储」拆到「业务逻辑」，新增「数据模型」（`vo|dto|model|po|bo|object|record|enum`）；下游客户端（`client|feign|remote|rpc|sdk`）归对外接口，`cache|redis` 归存储，`timer|consumer|producer|mq|queue|scheduler` 归后台任务，`interceptor|filter|aspect|handler|processor` 归中间件，`sms|email|push|notice|wechat` 归通讯。
2. **入口规则提到最前**：入口类常被放进 `.../service/`，排在存储/业务规则后面就被抢走（入口组从 9 恢复成 10）。
3. **强类名后缀兜底**：扁平包结构（类全在 java 包根下）光靠目录会整块落进「其他」，补 `*Controller|Endpoint|Handler`、`*Dao|Mapper|Repository|Store`、`*Job|Task|Scheduler`、`*Decoder|Encoder|Codec|Protocol`；**只认强后缀**，`service` 这类弱词不进来（`ServiceException.java` 踩过）。
4. **未归类可见**：卡片提示行不再 `filter` 掉 `other`，改为追加「未归类 N」。
5. **判定依据**：`moduleKindOf` 拆出 `moduleKindEvidence` 回 `{ kind, evidence }`（技术词，措辞归 i18n），卡片 `title` 显示「类型判定依据：pom.xml」。

**回修（真机当场抓到三例）**：

1. 通知目录规则排在 api 前面，`.../web/notice/OssNoticeInfoController.java` 被目录名压成「通讯」。`*Controller` / `*Endpoint` 提到所有目录规则之前；同仓复跑 16 个 `OssNotice*Controller` 全部回到「对外接口」。
2. 同类问题的更根本一版：**领域目录压过分层目录**——`notice/dao`、`notice/model`、`notice/service/impl` 全被判成「通讯」（整个 notice 包 24 个文件）。规则顺序改成「**角色 > 分层目录 > 领域/通道名**」：类名后缀 → 分层目录（controller/dao/model/service/…）→ 通道目录（sms/email/push/notice…）。同仓复跑该包回到 storage 6 / model 6 / business 12。
3. 模块类型误判：React/umi 中台因 `src/utils/app.js` + `src/pages/` 被判成小程序。小程序收紧到 WeChat 专有标记（`wxml` / `app.wxss` / `project.config.json`），并新增**「网页前端」类型**（`vite/vue/next` 配置、`.umirc`、umi 的 `config/config.ts` + `src/pages/`、`src/App.*`）；判据只用**索引里看得到的文件**——`package.json` / `index.html` 不进索引，一开始靠它们判、结果判不出来。同仓复跑：该模块 630 → 441 个业务文件（`dist-*` / `.umi` / `e2e` 一并折叠），未归类 7 个。

4. 前端分组语义：web 不复用服务端的「对外接口 / 数据存储 / 后台任务」——`services/` → **接口调用**（前端调后端，不是暴露给别人）、`models/` → **数据模型**、`routes/` → **路由**（新增两个 i18n 组 + 图标）；`service-worker` / `mock` / `*.d.ts` 归**公共与配置**（浏览器里没有定时任务/批处理）。实测这两种错位都被用户当场指出。

**门槛（同一份索引复跑）**：`application` 未归类 **979（41%）→ 14（0.6%）**，「数据存储」1026 → 245；`common` 未归类 0。全仓 `pnpm test` 4467 条通过、`typecheck`（含 client-lint 十六条）通过、`i18n:check` 通过。

**用例（新增 6 条 + 收紧 1 条）**：`client-pure.test.ts` 新增「服务端功能域归属」与「Web 前端」两组——service/业务 vs dao/存储、vo/dto 优先于 business、下游/缓存/任务/横切/通知归属、入口类住在 service/ 下仍是入口、notice 包四层归属、强后缀兜底且 `ServiceException` 不误判、Web 的页面/服务/模型/工具/入口分组；另有类型判定依据、`buildFunctionTree` 透传、Web 识别三条；原「app.js + pages/」用例收紧为必须带 wxml 等小程序专有标记。

**落点**：`client-src/pure.js`（`moduleKindEvidence` / `FEATURE_SPEC.server` / `FEATURE_SPEC.web` / `sideKindOf` / `buildFunctionTree`）、`client-src/index.js`（`moduleHintText`、卡片 `title`、i18n 四键、`web` 图标）、`test/client-pure.test.ts`、README 中英两份。

### 后台任务拆子功能：MQ 消息 / 定时任务 ✅

**问题**：`FEATURE_SPEC.server` 把 `consumer / producer / mq / queue / timer / task` 全塞进 `task` 一个组，只靠目录命中、没有子功能。真机截图上「全部模块 → 服务端 → 后台任务」14 个文件挤一页，consumer 4 / timer 7 / producer 2 / task 1 混在一起，用户当场问「MQ 消费代码被识别为后台任务是否合理」。归类的三个问题：①定时（时间驱动）、MQ 消费（事件驱动）、MQ 发送（常在请求线程里被业务同步调用）是三种角色；②`producer/sender` 说成「后台任务」最勉强；③目录驱动把 `consumer/ConsumerConfig.java` 这种配置类也吸进任务桶。

**做法**：分组键与图标不动，在 `task` 下加**两个子功能**——`sub: 'mq'`（`consumer|consumers|producer|producers|mq|queue`）与 `sub: 'timer'`（`task|tasks|job|jobs|monitor|schedule|scheduler|timer|timers`，类名兜底 `*Job|*Task|*Scheduler` 同属 timer）。卡片提示行变成「MQ 消息 8 · 定时任务 12」，点进去才是文件清单。另补一条配置判据 `*Config|*Configuration|*Properties → config`，但**排在 `model/` 之后、`business/` 之前**——见下面的真机回修。

**真机回修（两处都被真实数据当场打进）**：

1. **`listener/` 不能收进 mq**。第一版把 `listener|listeners` 也当成消息侧，在一份真实 Java 工程上次性把 `common/<模块>/listener/` 的 **23 个 Flowable 流程事件监听器**（`FlowFinishedListener` / `FlowTaskRejectBackListener` …）从「公共与配置」挪进「MQ 消息」——那不是 MQ。删掉该词，MQ 监听器照旧靠 `consumer/` 目录认。
2. **`*Config` 是弱后缀，不能进类名角色段**。第一版把配置规则放在角色段，同一份索引里 **16 个业务模型**（`service/model/TrainPlanExamConfig`、`common/flow/object/AutoTaskConfig` 等，全是 `@TableName` 实体/业务对象）被从「数据模型」抢进配置。改成排在 `model/object` 目录规则之后：模型仍是模型，`service/config/*`（旧规则被 `service/` 抢成业务）与 `consumer/ConsumerConfig` 归配置。

**门槛（一份真实 Java 工程，3809 个索引文件 / 3266 个业务文件）**：只有 4 个组变化——business 593→588、config 212→220、task 18→17、other 41→39；**model 组一个不动**（16 个 `*Config` 仍在模型里）。「后台任务」21→20，拆成 mq 8（application 7 + application-consumer 1）与 timer 12（application 10 + common 2）。

**用例（新增 2 条）**：`client-pure.test.ts`——「后台任务分 MQ 消息与定时任务两个子功能」（消费/发送/队列 vs timer/task/schedule，分组键仍是 `task`，`listener/` 明确不被当成 mq）、「*Config / *Properties 排在分层目录之后」（`consumer/ConsumerConfig` 归配置，`model/`、`object/`、`cache/` 下的 `*Config` 反向用例，`*ConfigService` 仍归业务）。

**落点**：`client-src/pure.js`（`FEATURE_SPEC.server` 的 task 两条子功能规则与配置规则）、`client-src/index.js`（`summary.sub.mq` / `summary.sub.timer` 中英四键）、`test/client-pure.test.ts`。

### 项目列表并入宿主工作区 ✅

**问题**：左栏候选只能**被动**登记（默认项目 / 活动会话 / 生效路径 / 查过状态的 cwd）。而宿主侧栏的「工作区」里躺着用户**已经加过**的目录——同一个目录要在两个地方各加一次（先加工作区，再到 codegraph 选目录），用户原话「又要加工作区，又要加 codegraph 目录，多麻烦」。中间试过两版手动入口（粘贴路径、面板内目录浏览），都被否掉：浏览主机目录本身就是多余的。

**做法**：把宿主工作区并进注册表——`ctx.inject(['workspaceRegistry'])` 读 `list()`（同步、内存缓存），每条 `path` 按来源「宿主工作区」登记；`/projects` 与 `/summary/list` 每次打开前都重新同步一次，所以新加的工作区不用重启就能看到。手动添加那套（路由 / 输入框 / 目录浏览器 / 六条 i18n）整组删掉。登记表上限同时 50 → 200：工作区整列并进来后，50 条会把久没打开的会话目录挤出去、看起来像项目凭空消失。顺带给右上的「显示/全部」面板加了搜索（50 个项目逐个勾太费眼）：搜索框固定在面板顶部、只有列表滚动，按名字/路径过滤，与左栏搜索同一口径。

**用例（1 条）**：工作区里**没有会话**的目录，打开 `/summary/list` 时也在列表里，来源标「宿主工作区」（测试 harness 的假 ctx 补了 `workspaceRegistry`）。

**落点**：`src/index.ts`（`syncWorkspaces` 闭包 + 两处路由调用 + `makeRoutes` 新依赖）、`test/cli-route.test.ts`、README 中英两份。

### 功能树：单 app 前端工程不再被切成一屏「其他」模块 ✅

**问题**：工程根本身就是单个前端应用时，容器下钻把 `src/views`、`src/api`、`src/types`… 各切成一个模块，而它们的作用域里没有任何判定标记，于是整屏卡片都是「其他」且文件全落进「未归类」——某份真实工程 15 个模块、425/432 个业务文件未归类，另一个同形态工程 1501/1504 个文件全员未归类，用户截图直接指出这批前端目录没有被正常识别。

**做法**：模块切分改两趟。第一趟仍按容器下钻出候选并逐个判类型，但证据同时带**锚点**：标记文件坐落在模块根的第几档，模块起点就回退到哪一级（`src/App.*` 的锚点是 `src` 的父目录、`src/main/java/` 的锚点是其父目录、根上的构建配置锚点是项目根）。第二趟：有证据的候选以锚点为有效根；没证据的候选只有在「走的是源码布局目录（`src`/`lib`/`components`…）且祖先已被判定」时才并回祖先——`packages/`/`apps/` 等真容器下的子包不并，普通顶级散目录也不并。顺带补 web 分组：`http/` 目录与 `common/http` 的请求封装归「接口调用」，`common/`、`hooks/`、`composables/`、`lang/`、`types/`、`public/` 归「公共与配置」。

**门槛（本机 21 份真实索引新旧对比）**：零回归；同形态的两个前端工程未归类 425→1 与 1501→4，模块数 15→1 与 13→2；其余 Java 后端与多模块工程逐项不变。

**用例（新增 6 条）**：`moduleAnchorOf` 各档位与无锚点出口（认不出 / 比例型固件）；单 app 前端夹具整树合并且每组文件数钉死；`packages/` 真容器子包不并、有标记子包独立；普通顶级目录不因根上有 pom 被并走；框架根目录 `pages/`、`components/` 并回根；根上单模块 Java 工程锚点回项目根。web 分组另补 7 条断言（http/common/hooks/lang/types/public）。

**落点**：`client-src/pure.js`（`evidenceOf` / `moduleAnchorOf` / `absorbableInto` / `buildFunctionTree` 两趟 / `FEATURE_SPEC.web`）、`test/client-pure.test.ts`、README 中英两份。

### 功能树全量审计兜底：老 umi 前端、构建产物、服务端长尾目录 ✅

**问题**：单 app 前端修好后把本机 21 份索引全量扫了一遍，剩下的异常分三类：①老 umi 工程全员「其他」——证据对（config/config.*.js + src/pages）被容器下钻拆到两个候选里，任何单个候选都凑不齐；②构建产物没折叠——pack.<env>、.umi-production、docs-dist 与后端 resources/static 混进来三四百个文件；③服务端长尾未归类——exception/support/properties/persistence/excel/facade/security/validator/listener 等目录和 Param/Response/Stub/Mq 前缀等类名没有规则，个别模块大面积落空（生成客户端桩模块 100/122、某服务端模块的静态资源 270/316 未归类）。

**做法**：并回逻辑加「虚拟祖先」：候选无证据时按路径前缀往上找，前缀的证据拿全子树算（锚点必须站在前缀这一支上，防止深层子包标记冒充祖先已判定）。折叠规则补 pack.*（含大写环境名）、.umi-production、docs-dist 与 resources/static、resources/script，另补原样落地的第三方库：*.min.js/*.bundle.js 压缩产物与 pdfjs/ 发行目录（曾把 pdfjs 的 viewer.js 顶到功能组文件列表第一位，用户当场指出 public/ 识别错了）。服务端规则按「角色 > 分层目录 > 通道」扩表：DTO 后缀加 Param/Response/Request/Return/Result，Mq 前缀类名归 MQ 子功能，persistence 归存储、excel 归数据模型、listener/assembler 归业务逻辑、validator/security/annotation/serializer 与 Aspect/Interceptor/Filter 后缀归中间件（security/ 只认非分层子包，后续出现 utils/constants 子包时按分层归配置——用户抓到 security/utils 工具类与 security/constants 常量被吸进中间件后加守卫：中间件目录规则带负向预查，后续路径再出现 utils/constants/common/config 等分层段时不命中）、exception/properties/support/runner/generator 与 *Constant/package-info 归公共与配置、facade/outbound/proxy/webservice 与 *Stub/*PortType 归接口。father/dumi 工具链工程判为 library 并给 library 基础分组。application/ 目录名**不收**——电池实测它与顶级模块名相撞，会把整个模块吸进业务逻辑（cdc 系四个工程各被吸走两百多个文件后回滚）。

**门槛（21 份真实索引新旧对比）**：未归类零回归；三个老 umi 工程从全员「其他」变为单个网页前端模块（未归类 1033→2、925→6、663→6）；两个生成桩密集工程的未归类 210→16、115→43；cdc 系工程未归类清零或降到个位数。残留长尾（扁平包结构、starter 的 openapi 包、context/ 目录）保持诚实未归类，不硬塞。

**用例（新增 8 条 + web 断言 5 条）**：老 umi 形状与虚拟项目根并回、father/dumi→library、深层标记不冒充祖先（P1 守卫虚拟版）、构建产物与 resources/static 折叠、服务端四个目录/后缀扩表组。

**落点**：`client-src/pure.js`（SIDE_RE.thirdParty、sideKindOf、evidenceOf 的 father 分支、FEATURE_SPEC.web/server/library、absorbableInto 的 config 段、effectiveRootOf 的虚拟前缀）、`test/client-pure.test.ts`、README 中英两份。

### 影响面（`affected`）下架：口径错配，留着比砍掉贵 ❌ 已移除

**问题**：`codegraph affected` 的定义是「由改动文件反查**受影响的测试**」（按路径正则筛 `*.spec.*` / `*/test/*` 一类），不是「谁依赖我」。实测在 hcckc-backend 上：`StudentExamService`（两个模块的接口）有 **15 个直接引用者、55 个强边可达文件**，但全仓只有 2 个测试文件，页签给出的唯一一条是登录测试——靠两跳按名字猜出来的边（`updateById` 0.65 / `getById` 0.70）从另一个业务模块跨过来的假阳性。结论：这个页签答的问题与日常「改这个接口要动谁」不是同一个；而「该跑哪些测试」是 CI 的活，不该由人在面板上点。之前两轮修的都是它的判据与文案（同名方法名表 → 边置信度 → 可信/猜测分组），成本真实、收益趋零。

**做法**：整块下架——宿主路由 `/api/dsh-codegraph/affected`、卡片「改动文件 + 影响面」查询入口与结果页签、汇总页「影响面」子页签、`affectedArgs` 与依赖链推导（`computeAffectedChains` / `AffectedChainHop` / `AffectedChainResult` / `edgeConfidence`）、纯函数 `resolveChangedFiles` / `groupAffectedByTrust` 全部删除；README 中英两处描述与 `scripts/verify-codegraph-host-contract.mjs` 的路由契约同步。

**保留** `isWeakEdge`：它只读 `edges.metadata` 的 `confidence` / `resolvedBy` 判断「这条边是不是按名字猜的」，与具体功能解耦，后续接 `impact`（按符号查依赖、带深度旋钮）时还要用它区分可信跳与猜测跳。

**验证**：路由 404、卡片与汇总页入口消失（真机刷新页签数与按钮）、全仓闸门绿；`isWeakEdge` 的判定矩阵用例保留。

### 查询页的三处可用性补丁：中文示例、空结果、上限旋钮 ✅

**问题**（真机逐条量的，不是推测）：① 探索的 placeholder 写的是「一句话，例如『串口帧解析的入口在哪』」，而 codegraph 只按符号名/路径做**词法**匹配——在 hcckc-backend（2165 个文件）上纯中文句子 `考生提交考试答案` / `考试` 一律返回 `No relevant code found`，`context` 则只回两行标题；等于把**必然失败**的示范印在引导位上。② 没命中时两者都把 CLI 的 markdown 原样塞进 `<pre>`，用户看到一块空白，与「面板坏了」分不清。③ `--max-files` / `--max-nodes` 宿主早就收（`positiveIntParam` 挡非正整数），客户端**从不传**，于是永远吃 CLI 默认（实测同一句查询默认到 117 符号 / 7 文件，塞进 260px 高的 `<pre>` 里滚不动）。

**做法**：① placeholder 与两句说明改成英文标识符示例（中英），`client-pure.test.ts` 加守卫——这两处必须含 ASCII 单词、旧中文示例不许回来；② 纯函数 `queryOutputEmpty(route, output)` 判「没命中」（context 认 `### Entry Points` / `### Related Symbols`、explore 认整串开头的 `No relevant code found`，不做子串匹配），汇总页与卡片的 `renderOutputBody` 都换成「没有命中 + 换成英文类名/方法名」的空态，fixture 用真机抓下来的原样输出（空/非空各两条）；③ 纯函数 `positiveIntText` 把数字框归一成「正整数或 undefined」，explore 带 `maxFiles`、context 带 `maxNodes`，留空即不传；卡片与汇总页各加一个数字框。顺手修掉 README 中英两份里「查询页含影响面」的过期描述与 `runQuery` 上方「改动文件」的残留注释。

**验证**：真机（3082）——placeholder 与说明已是英文示例；`考生提交考试答案` → 「没有命中」而不是空框；`文件上限 = 2` 时同一句 `StudentExamServiceImpl submitExam` 从「117 符号 / 7 文件」降到 **63 符号 / 2 文件**（页面里数到 2 个文件段）。用例侧：`queryOutputEmpty` 正反 + 锚点不被中间句误判、`positiveIntText` 的非法集合、路由 `maxNodes=0 → 400`、以及「stub 回显 argv 里真的出现 `--max-files 2` / `--max-nodes 7`」。全仓 4493 用例绿。

### 卡片与项目汇总的分工：索引维护 / 符号查询搬家 ✅

**问题**：PS1 落地「项目汇总」之后，**同一组能力有了两个入口**：设置卡片里有「索引维护」（Sync / 重建 / 清理锁 / 撤销索引）和「搜索与查询 + 结果区」（搜索 / 探索 / 上下文 / 文件 / 影响面），汇总页的维护页与查询页又各来一套。这与 [docs/conventions.md](../../docs/conventions.md) § 客户端设置面「内联优先」批评过的「同一份表单两个入口会让人以为有两套设置」是同一类病，只是从「表单」换成了「操作」。反过来也不能直接砍掉卡片：汇总页挂的是两个**可选**槽位（`sidebar.panellist` + keyed `main`），老宿主上它根本不存在。

**做法**：

1. **卡片按「汇总页是否挂上」分流**。`apply()` 在 `slots.inject('main')` 的回调里 `markSummaryPageLive()`，卡片用 `useSyncExternalStore` 订阅（槽位是异步就绪的，普通变量接不住）。新宿主：索引维护只留「查看与诊断（重新探测 / 诊断包）」，组名改成「诊断」；「搜索与查询 + 结果区」整组不渲染；顶部给一行「索引维护与符号查询已移到『项目汇总』」+ 一个**真的能切过去**的按钮（`ctx.get('layout').selectPanel(SUMMARY_PANEL_ID)`，与 tty / docker 同一套服务；宿主没给就只显示文字）。老宿主：**全量照旧**。
2. **汇总页补上搬过来的东西**：维护页加「初始化索引」（只在 `/status` 的 `initialized === false` 时出现，两步确认，成功后就地刷新）+「取消执行」（sync / index / init 在跑时出现，走 `/cancel`）；未索引时危险槽（删除索引）隐藏——那时没有索引可删。查询页从两档扩到四档：符号搜索 / 自然语言探索 / 上下文 / 影响面（影响面吃**改动文件列表**，按逗号或换行切分后逐个 append，与卡片 `manualFiles()` 同口径）。
3. **预览夹具**：`--summary-host` 模拟新宿主（卡片瘦身形态）、`--unindexed` 把 `/status` 改成未索引（「初始化索引」只在该状态下出现，否则永远验不到）。默认仍是**老宿主**形态，那条兜底路径只有夹具能守。
4. **初始化提到页头**（用户反馈「对没有初始化的项目进行初始化不够快捷」）：未索引的项目在维护页里其它动作全是死路（`index` / `sync` 都要求先 init），所以入口放到**页头**——选中项目后任何页签都看得见，选完点两下即可（仍然是两步确认：第一次只变红色确认态、不写盘）。闩据与卡片/维护页同一个：`/status` 的 `initialized === false`（不是列表里的 `indexed`，那是祖先口径）。成功后就地刷新列表与状态——左栏圆点与徽标跟着变绿。
5. **索引操作重排（用户反馈「按钮不够清晰」）**：真机取计算样式定位到三条原因——`同步/重建索引/清理锁` 用的是 `.cgs_footBtn`，描边取的是 `--dsw-alias-border-l1`（**分隔线档**，计算值 `rgba(0,0,0,0.04)`，白底上几乎不可见）配 `label-secondary` 文字，视觉上等于「禁用」；四个动作等权、没有主次；按钮与索引状态不联动。改法：`.cgs_footBtn` 对齐宿主 outline（`border-l3` + `label-primary`）；**主按钮由状态决定**（`complete` → 同步；stale/building → 重建）；分「日常 / 排障 / 危险」三行小标签，每行带一句代价（秒级 / 可能数分钟·可取消 / 无副作用 / 删了要重建）；危险区改成**通栏发丝线 + 独立一行**（不再用行内虚线槽，窄宽度换行时那截虚线会被读成行分隔）；未索引时**只留初始化**——其余动作在那种状态下全是死路。收尾：「原始 JSON」改成整行可点的抽屉头（右侧箭头随展开旋转 90°），左栏页脚的「全局设置 / 返回项目」改成整行导航（图标 + 文字、无描边）——这两枚描边小按钮此前看着像孤立的标签。隐藏项目的恢复入口也搬到了**左栏标题右侧的「显示/全部」开关**（形如 11/14 加箭头，点开展开面板逐个勾选，含「全部显示」）：此前唯一入口在「全局设置 › 项目可见性」，项目一隐藏就找不回来（用户原话「隐藏没有找回的途径了吗」）；先加的「左栏底部一行恢复」被否掉（布局丑），改成了头部开关。设置页里那行重复的「项目可见性」入口连同子页一起删掉（同一能力只留头部开关，省 4 个 i18n 键与一整套 settingsView 子页状态）。

**用例（7 条）**：老宿主卡片仍含 Sync 与符号搜索、且不出现「已移走」；新宿主卡片含说明与诊断包、且不含 Sync / 符号搜索、接线与索引状态不被裁掉；查询页四档都在；维护页已索引时**没有**初始化按钮、未索引时有且**没有**删除索引；页头「初始化」只在未索引时出现、已索引时页头没有任何动作（断言的是标记不是内联样式表——首版查类名把 `.cgs_headAction` 的 CSS 规则数进去了）。结构顺序守卫（`client-pure.test.ts`）的锚点从 `group(t('panel.groupX')` 退到 `t('panel.groupX')`——组标题现在是条件表达式，调用点不再以那个字面量开头。

**落点**：`client-src/index.js`（`summaryPage` 存储 + `useSummaryPageLive` / `summaryMovedRow` / `openSummaryPage`；`SummaryQuery` 四档、`SummaryMaintenance` 的 init / cancel）；`scripts/preview-card.mjs`（两个新开关）；`test/preview-card.test.ts`、`test/client-pure.test.ts`；README 中英两份。

### P1-a：systemPrompt 注入加索引门禁 ✅

**问题**：README 早就写着「触发条件与宿主 `indexState` 同口径」，但实现只判了「CLI 探测可用 + settings 开关」——在没有 `.codegraph/` 的仓库里也照样注入约 300 token 的 usage 指引，而那段话本身讲的正是「本仓库有索引时该怎么做」。

**做法**：`refreshGuidance()` 里补第三道判据 `indexState(effectiveProjectPath(runtimeRef)) === 'indexed'`，只作用于 usage 段（order 151）；公告段（order 150）讲的是「有这张卡片」，与索引无关，不设这道门禁。判据与 `effectiveProjectPath` 同源，所以跟随会话切换、「设为默认项目」、`init` 成功、项目被 `uninit` 都会立刻反映到注入与否上。

**用例（5 条）**：已索引时两段都在；未索引目录只有公告段；`init` 之后同一实例内门禁立刻打开；跟随会话切进/切出已索引项目时 usage 段跟着增删；安装级开关仍能关掉任一段。

### P1-b：一键诊断包 ✅

**问题**：这个插件的故障几乎全是**环境性**的——PATH 里没有 CLI、`~/.codegraph` 被当成项目索引、托管行 cwd 被删、一次被强杀的 index 留下坏锁、daemon 登记的是另一个版本。这些原文散在四五个地方，而排查者最需要的恰恰是它们。

**做法**：`GET /api/dsh-codegraph/diagnose`（只认 GET + 回环）返回 `{ path, report }`，`report` 是一段可直接复制的纯文本，含：版本/平台、CLI 探测实测原文、超时与 `indexForce`、目标路径的索引状态与 `.codegraph/` 条目、生效/上报/默认路径与两个开关、托管行状态、**脱敏后**的补丁区块原文、`~/.codegraph` 的 daemon 登记（pid / root / version / 存活）与日志尾 40 行、最近一次 CLI 失败。卡片工具栏加「诊断包」按钮（独立忙态），结果用 `<details>` 展开 + 「复制」（Clipboard API 不可用时如实说明并让用户手抄）。另外把 `failCli` / `failIndex` 接上「最近一次失败」的记录。

**脱敏纪律**（真机跑过一轮才定型）：`cordis.patch.yml` 是所有 MCP 服务器共用的文件，别家的行里可能有 `headers` / `env` 凭据。所以**只摘 codegraph 相关的两个区块**，且**按键名**处理——`id` / `name` / `serverName` / `transport` / `command` / `args` / `cwd` / `disabled` 留值（这些正是排查要看的东西），其余键 `<redacted>`，`headers:` / `env:` 这类敏感键污染整棵子树（值抹掉、键名保留）。新增字段默认脱敏（fail-closed）。第一版写的「值一律替换」真机跑出来把 `serverName` 也糊了，等于没法排障——这也是为什么这条要有用例 + 变异验证。

**用例（6 条）**：段落齐全；探测失败带出原文；最近失败被记录；脱敏（含变异验证：拿掉脱敏必须红）；daemon 段落（假家目录 + 5 万行日志，钉住「只读尾部」与陈旧 pid 判定）；只认 GET + 回环。

**真机实测**（本机 `codegraph 1.6.0`）立即抓到一个真实形态：`~/.codegraph/daemon.pid` 记着 pid 76609 / version **1.5.0**，而该进程早已 ESRCH、`current -> versions/v1.6.0`——diagnose 会把这行原文摆出来。

### CG72：没有可写条目时不写盘，别把合法的 `[]` 摘成纯注释 ✅

**问题**：CG67 的「只摘空根也算变化」（`repaired = !dryRun && strippedRoot && !outcome.changed`）
没有区分「摘完还剩条目」与「摘完什么都不剩」。后者写出的是**纯注释**文件——宿主 `parsePatchList`
要求顶层是数组，而纯注释连 `yaml.load` 都只返回 `undefined`（**不抛**），于是整层补丁加载失败。
`[]` 本身就是合法的空数组根，这一步等于把合法文件改成非法文件。

**触发面是「每个全新 profile 的第一次」**：宿主模板就是「三行注释 + `[]`」。首次同步若默认项目
未索引（没有可写区块）、或 `manageEnabled=false`、或 per-agent 且没有区块可挂，三条路径都只摘根
不写别的 → 写盘 → 下次启动 `dsh: ... must be a top-level YAML array of loader patch entries`、
退出码 1。0.6.9–0.6.14 全部携带；0.6.8 及以前是另一种坏法（把托管块追加在 `[]` 之后）。

**复测自身的教训**：第一轮复测从仓库目录起宿主，`process.cwd()` 恰好已索引、当场写了托管块，
于是绕开了空路径。「干净环境」之外还得控制**启动 cwd**——换成非索引目录才必现。

**做法**：只在真有东西可写时才声明变化——`strippedHasEntry` 判「摘根后还存在至少一条非空、
非注释行」，`repaired` 追加该条件；无可写内容时把**原数组**原样返回（`changed=false`，`[]`
保持不动）。顺带收口 `applyReplacements` 在无 replacement 时返回「摘过根的行数组」的问题：
那与文档承诺的「无变化时返回原数组引用」不符，且会被下游当成修好后的内容写出去。

**用例（7 条）**：模板+未索引 / 只有 `[]` / per-agent 无区块 / `manageEnabled=false` 四种「不写盘」，
索引对照（证明不是把功能关掉），CG67 自愈不退化，以及一条矩阵不变量「只要 `changed=true`，
写回内容必须能被宿主当顶层数组读回」——断言用 `Array.isArray(yaml.load(...))` 而不是「不抛」，
因为纯注释文件 `yaml.load` 不抛。**变异**：撤掉 `strippedHasEntry` → **恰好 5 条红**、其余 48 条绿。

**真机（2026-10-22，发布级）**：干净 `DSH_HOME` + `--from-default-profile` 官方模板 profile +
`dsh plugin add @hyzyn/dsh-codegraph` 从 npm 装，从**非索引目录**启动——修复前补丁 217→214 字节
只剩注释、重启 exit=1；修复后不写盘、补丁保持 217 字节、重启正常。

### CG73：验收脚本预置托管块时重踩「追加到 `[]` 之后」✅

**问题**：`verify-codegraph-host-contract.mjs` 的 `seedPreseededMcpRow()` 是 `existing + [区块]`。
它只在 `test` / `desktop` 这类**早已有真实条目**的 profile 上跑过；换成全新 profile 时，
模板末尾正是 `[]`，追加后整份文件非法，宿主在 `loadProfileDirectory` 就抛、exit=1。
脚本只报「宿主没在端口上就绪」，看不出根因——**验证工具复现了它要验的 CG67**。

**影响**：`--profile` 的「换模板」能力实际只剩「换一个已有条目的成熟 profile」，
「干净 profile 验收」这一档静默缺失。

**做法**：`appendManagedBlock(existing, block)`（`scripts/lib/live-harness.mjs`）——
追加前复用 kit 的 `stripEmptyFlowSequenceRoot` 摘掉根位置的 `[]`，注释与已有条目逐字节保留；
预置改用它。

**用例（4 条）**：全新模板 + 块 / 已有条目 / 空文件与纯注释 / **反例**（旧写法必须写出
`document separator`）。**变异**：把先摘空根去掉 → 恰好 2 条红，还原后全绿。
**真机**：全新 `DSH_HOME` + 官方模板 profile（patch 原样 `[]`）+ 工作区构建，契约脚本 **42/42**；
修前同场景 1/2。


### CG71：挂起留下的空占位在恢复时被清掉，文件回到原样 ✅

**问题**：`per-agent → managed` 切回来之后，自有区块里残留一条 `- insert: []`（真机上还跟一个空行）。
挂起分支用 `renderBlockBody([])` 写出这个占位，而恢复分支只「插入新行」、从不清理区块体——两条路径的
「写什么」与「读什么」不对称。功能不受影响（空 insert 是合法空操作，`mode=own`、工具与调用都正常），
也不累积（再挂起时整块重写会清掉），但它是**用户点一下卡片就产生**的脏写，文件回不到挂起前的样子。

**为什么现有用例抓不到**：`agent-scope.test.ts` 那条只断言 `serverName: codegraph` 回来了；
`verify-codegraph-host-contract.mjs` 42/42 预置的是 **dsh-mcp 区块**（走 `disabled: true`，可逆、无占位），
根本走不到这条分支。

**做法**：恢复分支改成「先算清掉占位后的区块体真实内容，再整块重写」。**不用行编辑**是实测出来的：
删 + 插混在一个 replacement 里必然错位（删除让行号前移，插入点算的是原文件位置），拆成两个也不行
（共享同一个 `range.start`，排序不稳定）——两版都把整块内容打乱并挪到了结束标记之外。整块重写没有这个问题，
且能保留用户注释（只滤占位行；只有区块里没有别的内容时才连带收掉紧随的空行）。
顺带给 `LineEdit` 加 `remove`、给 `applyReplacements` 加稳定排序（组内按最大编辑行号降序）。

**用例**：`agent-scope.test.ts` 那条补「不留占位 + 二次 sync 零改动」；`profile-layer-patch.test.ts` 新增
「往返后 profile 层逐行回到挂起前」。**变异**：退回「只插入不替换块体」→ **恰好这 2 条红**、其余 41 条绿。
第一版变异打在 `.filter()` 上时用例没红 → 查出来整块重写本身就清掉了占位、那段 filter 冗余，已简化。

**真机（2026-10-22，test 3082 + test-logs 3085 同时起，只切 test）**：挂起后只剩占位 → 切回 managed 后
**sha 回到基线 `66b24ed75acf17ab`**；`test-logs` 与 home 层全程逐字节未变；新建真实会话首轮
`nTools=153` 含 `mcp__codegraph__codegraph_explore`，模型真调用成功（返回 69 个符号）。

### CG70：托管行写本 profile 的层，不再跨 profile 互改 ✅

**问题**：托管行一直写 `$DSH_HOME/cordis.patch.yml`（**机器级** home 层，DSH 对每个 profile 都加载、
且**压过** profile 自己的层）。同一台机器开两个宿主（web + desktop 是典型组合）时，两个插件实例抢同一份
文件：desktop 是 per-agent → 写 `insert: []`，web 是 managed → 写启用行，**谁后写谁赢**，而且三处可观测面
都在骗人——`/default-path` 报的是本实例内存里的 `mcpScope`、托管行快照读的是 home 层并报「本插件区块里还
没有托管行（下次同步会写入）」这句**假话**。用户只能归因成玄学。

**做法**：设定与效果**同层**。新增 `patchPath(ctx)` 优先用 `profileContext.patchPath`（宿主本来就
`provide` 了它），拿不到回落 home 层（最小宿主 / 单测 / 老版本不能丢托管能力）。**迁移是前置条件**：
实测同 id 出现在两层时 loader **不去重**、实际只挂一条且**后加载者胜 = home 层**，所以不清旧块会让旧值
静默盖住新值。新增 `stripOwnBlockFromHomeLayer()`：只认自己的标记、整段摘除、别人的内容一个字节不碰、幂等、
沿用写前复核；三条 sync 路径都跑一次。顺带把三个读写函数的 `patchFile` **去掉默认值**——现场踩到的正是
「默认值静默回落到 home 层」（快照没传参 → MCP 挂上了却报「还没有托管行」）。

**用例（5 条，`test/profile-layer-patch.test.ts`）**：写进 profileContext.patchPath 而不是 home 层；
home 层的旧块被整段清掉而**别人的块与用户注释原样保留**；迁移幂等（第二次内容与 mtime 都不变）；
拿不到 profileContext 时回落 home 层；per-agent 下两层都不存在启用中的托管行。
**变异验证**：禁用迁移 → 3 条红；把 `patchPath` 改回永远返回 home → 4 条红。

**真机（2026-10-21，隔离 home + 真宿主）**：造「home 层有旧块、profile 层没有」的升级形态 →
home 层本插件块 0、旧 cwd 0、**别人的块 2 条原样保留**；profile 层新块 1 条、cwd 为新值；
`/default-path` 报 `mode=own`（不再误报「还没有托管行」）；该宿主挂的 MCP 子进程 1 个；
启动日志 0 条 duplicate / fatal / did not activate。**不崩、不报错**——两条同 id 的后果是「后加载者胜」，
不是启动失败（这一点也实测确认过）。

### CG69：agent 服务迟到时不再永久退回 managed ✅

**问题**：`apply()` 里 `ctx.get('agents')` **只抽样一次**，而 cordis 4 的 `ctx.get` 是 strict 的（只认提供者
fiber 已 ACTIVE），loader 又用 `Promise.all` 并发创建 entry、行序不构成加载顺序。抽样落到 LOADING 窗口就得到
`agentEventsAvailable = false` → `resolveScopeMode` 把 per-agent 永久退回 managed；而 managed 的托管行在没有
已索引默认项目时是空的（`insert: []`），**两条挂载路径同时不存在**。真机事故（2026-10-21，桌面端 0.2.1-rc.1）：
插件重载后同一进程里新建的会话全都没有 `mcp__codegraph__codegraph_explore`，`/agents` 台账 `mounted:0/live:0`。
根因与修法见 [DEFECTS.md](./DEFECTS.md) 的 CG69 行。

**做法**：探测降级成「此刻能不能用」（`readAgentSurface()`，三处共用），服务迟到由一节
`ctx.inject(['agents'])` 兜住——到货置 `agentEventsAvailable = true` 并跑 `refreshAgentSurface()`，按最近一次
settings 快照（`lastStored`）重跑 sync，由 `applyScopeMode` 的「模式变了才动手」判据收敛。**顶层
`inject: []` 不变**：本包在 agent 服务缺席的宿主里照样要能挂。顺带把当年那段「为什么不用 inject」的注释
改写成「顶层为什么仍是 `[]` + 迟到为什么用 inject 兜」，避免下一个人照旧注释把兜底删掉。

**用例（4 条，`test/agent-late-service.test.ts`）**：apply 期读不到服务 → 退回 managed（这是正确行为，对照组）；
服务到货后同一实例重新裁决成 per-agent 且之后新建的 agent 真挂上；重算沿用卡片设置、不退回安装级默认值；
迟到重跑**只变一次并稳定下来**（补丁是热重载面：切 per-agent 时删成 `insert: []` 那一次是必须的，
之后同值重算必须零改动，否则会形成「写盘 → 热重载 → 再 sync」的自激回环）。
夹具与 `agent-created-mode.test.ts` 的关键差异：那份的 `get('agents')` **恒返回服务**，竞态窗口根本不存在——
这正是 CG69 长期没被盖住的原因。

**真机（2026-10-21，test profile @3082）**：per-agent 下新建真实会话，首轮 `request/header` 即含 `mcp__codegraph__codegraph_explore`（`nTools=167`），模型实际调用成功。另有 `scripts/verify-cg69-real-cordis.mjs` 在**真 cordis** 上把「服务迟到」真实演一遍（先不装 AgentRegistry → apply 期严格读不到 → 后装真服务 → inject 回调触发 → 裁决自己翻回 per-agent → 新建 agent 拿到工具），摘掉修复即红。

**变异验证**（三个方向，各自只打到它该打的那条）：摘掉那节 `inject(['agents'])` → 第 2、3 条红；
只把 `sync(lastStored)` 改成 `sync(undefined)` → 第 3 条红、前两条仍绿；把 `syncMcpRowOnDisk` 的
`if (!outcome.changed) return` 短路掉（无变化也落盘）→ 第 4 条红（mtime 变了）。
第四条最初写成「任何情况下都不该写」，被变异跑出来是**空断言**——`deliverAgents()` 第二次会撞上
`if (agentEventsAvailable) return`，根本走不到 sync；改成「先等它变一次、再用同值设置写触发真正的
重算、断言零改动」才有牙齿。

### per-agent 挂载等 env 的 `dshEnvReady` 门（2026-10-24 真机复核）

**为什么加**：env 在 `apply()` 开头**同步**把值写进 `process.env`，而插件按加载器并发 create 挂载
（`Promise.all` + 动态 `import()`），**配置行序不保证 apply 顺序**。per-agent 挂载会 spawn 一个 MCP
子进程，子进程的环境 = 宿主 `scrubbedParentEnv()` + `config.env`，理论上 env 晚到就会少掉它注入的变量。
于是让 env 在注入完成后 `ctx.provide('dshEnvReady', …)`，codegraph 用 `whenEnvReady()` 等它（已就绪 /
宿主没装 / 装了还没到，三条分支），实现在 [src/env-gate.ts](./src/env-gate.ts)。

**本次复核纠正了一条写错的因果**（原表述散在 `env-gate.ts`、两份 README、`architecture.md` §2/§5、
`packages/all/README.md` 与 `scripts/aggregate-order.mjs` 头部，**均已改**）：那些地方说 per-agent 会
「import `dsh-mcp-client` 并求值 `!!js` 认证头」。**实测与读代码都不成立**——

- per-agent 传给 mcp-client 的 config 只有 `serverName` / `transport: 'stdio'` / `command` / `args` /
  `cwd` / `failOnStartupError`（`scope.ts` 里那份），**没有 `headers`**，也就没有求值这回事；
- 它也**不传 `config.env`**，所以子进程拿到的就是「宿主环境 − 凭据形状名字 − `DSH_*`」；
- 最该防的**凭据形状变量本来就进不去子进程**：`scrubbedParentEnv()` 剔除命中
  `/KEY|PASSWORD|SECRET|TOKEN/i` 的名字，**门不开也漏不了**——那是宿主在兜底，与这道门无关。

真正受影响的是「子进程继承到的**普通**环境变量」。这仍是真实的时序面，只是射程比原表述小得多。

**真机验证（隔离 `DSH_HOME` + `dsh --from-default-profile headless` 新建 profile，`link:` 装本仓
env/codegraph，真 `agent/created` → 真 session → 真 MCP 子进程；真实 `~/.dsh/cordis.patch.yml` 与
`env.yml` 收尾哈希不变）**：

- **整条链路通**：`per-agent MCP 已挂载：agent=session-…`，子进程里能读到 env 注入的普通变量；
- **门的机制在真 cordis 上成立**（变异对照：只改 `ctx.get('loader').entries()` 里有没有 env 那一行，
  判据取**子进程自己写出的 env 快照**）：有 env 行 → 工具出现在 1942ms、env apply 于 1511ms、子进程
  **有**标记变量；没有 env 行（= 改动前）→ 工具出现在 256ms、env apply 于 1504ms、子进程**没有**。
  两条方向相反，所以不是恒真；
- **三条退化路径都对**：没装 env 直接挂（304ms）、env 被 loader 禁用也直接挂（304ms）、env 装了但
  `apply` 从不 provide 时**确实停等**（fail-visible，与文件头边界声明一致）；
- **但那个窗口在真宿主上没复现出来**：把 env 的**模块装载**人为推迟（`await` 在模块顶层——这是
  「fiber 晚 active」的真实成因，不是伪造 apply 期）700ms / 6s / 15s 三档，**带门与不带门两版都拿到了**
  注入值。时间戳给出原因：挂载自身有 `loadClient()` 动态 import + spawn 的异步跨度（实测 ~350ms），
  env 几乎总在这段里就装完了；真宿主里 `agent/created` 又发生在启动完成之后。
  **所以这道门目前是防御性时序保险，不是已证实的修复。**

**边界（别再写大）**：env 装了但它的模块 import/apply 抛错时服务不出现，per-agent 挂载会停在「等待
就绪」——刻意不设超时兜底，让 env 的错误在启动日志里可见，比静默降级更符合本仓口径。热重载同理：
已 spawn 的子进程不会重新同步一份环境，那次同步只在启动时发生一次。

**用例（`test/env-gate.test.ts` 8 条 + `packages/env/test/ready-service.test.ts` 2 条）**：就绪即跑、
缺席即跑、装了才等、重复触发只跑一次，以及禁用 / 无 `inject` / `inject` 抛错三条退化路径；env 侧钉
「正常配置 provide 且 `keys` 不含值」与「禁用时也 provide `{enabled:false}`」。这些是**机制钉守**，
不是回归复现——上面那条真机结论写在这里，就是为了将来有人问「这扇门为什么在」时有据可查。

**变异时踩到的两个坑**（下次照抄省一轮）：

- `ps eww -p <child>` 读别人进程的 environ 在这个沙箱里**被拒**（返回空串）。第一版拿它当判据，
  结果对照组那条「子进程没有标记变量」**假绿通过**——观测不到被当成结论，正是
  [docs/agent-real-test.md](../../docs/agent-real-test.md) 警告的那种。改成让被测子进程自己
  `env > dump` 再 exec 真 CLI，并且「dump 写不出来」算 FAIL 而不是 PASS。
- 真宿主里那个 `mcp-client(codegraph): initial connection or tool synchronization failed` **不是本改动
  引起的**（HEAD 版同样失败）：隔离宿主没有 API key → `MISSING_CREDENTIAL`（比失败早 15ms）→ agent 被
  回收，connection 在 pending 中途被 dispose。塞一个占位 `DEEPSEEK_API_KEY` 后挂载即成功。

### host cohort 逐档实测证据（DSH 0.1.7-rc.1 → 0.4.1-alpha.1）

> 从 [README § 兼容性](./README.md#兼容性dsh--codegraph-cli) 搬入（2026-10-23）：README 只留「支持哪些档 + 为什么这么声明」，
> 逐轮实测的落点 / 门槛 / 「未跑」清单归这里。原文保留，只把「见上条」补成明确指向。

  - **`0.4.0-rc.2`（第 26 档，2026-12-29，已实测）**：14 份清单 18 个 DSH peer 追加 ` || ^0.4.0-rc.2`；CI / release 的 dsh pin 与主题快照同步到 rc.2（453 token 仅 `dshVersion` / `generatedAt` 变）。升级指南最新条目仍是 `v0.4.0-alpha.3`；rc.2 与 rc.1 的实质差异只在布局 CSS 变量 / 属性与 `writeText` / `writeBytes` 的新建权限（0644 / 0600）及替换 / 移动保留权限，本仓对二者都零引用，属引用面零差异档。
    - **回归**：官方判定器（自报 `0.4.0-rc.2`）核对本仓 14 个可安装包在 **26 档**上均无 `incompatible peer`；`live-host-smoke --dsh <rc.2 bin.js> --bootstrap --strict` **18/18 PASS**；搜索 `route-smoke` **18/18**；docker `smoke`（含 `client-smoke` **130/130**）通过。隔离 `DSH_HOME` 从 `web` 模板新建 profile，`dsh plugin --profile probe-rc2 add` 链接 11 个插件**无需任何豁免**，启动后 **11/11 加载（10 行 `mounted` + `dsh-tty` 的 `agent tools registered`）、0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**。`pnpm typecheck` / `build` / `test` / `aggregate` 全绿，`pnpm test` **252 个测试文件 / 4662 项通过**；`kit-pins:check` 为 **0.8.5 / 10 处**，`package-contents:check` 65 个入口通过。未做浏览器渲染实测；`aggregate:check` 要等这批改动提交后才与 HEAD 一致，`doc-links:check` 仅报未跟踪评审草稿 `PRE_COMMIT_REVIEW.md` 的旧绝对路径。
  - **`0.4.1-alpha.1`（第 27 档，2026-12-29，已实测）**：14 份清单 18 个 DSH peer 追加 ` || ^0.4.1-alpha.1`；CI / release 的 dsh pin 与主题快照同步到 alpha.1（令牌 **453 → 455**，+2 / 0 删除：`--dsw-alias-markdown-quote-bar`、`--dsw-corner-radius-scale`）。升级指南新增 17 条（Cordis 监听器返回 `false` 的 bail 语义、fiber 存活 / 错误类 `CordisError` → `FiberError`、`writeText` / `writeBytes` 必填 `FsWriteOptions`、SSH 协议 4 与 exec-host 2.0 daemon 等），本仓引用面零差异：真正注册在 `ctx` 上的监听器只有 `session/event`、`tools/pre-execute` 与 `loader/volatile-update`，均不受 `false` 提前终止语义影响；插件配置写入走自有 `node:fs` 原子写，不调用宿主写文件接口。
    - **回归**：官方判定器（自报 `0.4.1-alpha.1`）核对 14 个可安装包在 **27 档**上均无 `incompatible peer`；`live-host-smoke --dsh <alpha.1 bin.js> --bootstrap --strict` **18/18 PASS**；搜索 `route-smoke` **18/18**；docker `smoke` **44/44** + `route-smoke` **86/86** + `client-smoke` **130/130**。隔离 `DSH_HOME` 从 `web` 模板新建 profile，`dsh plugin --profile probe-alpha1 add` 链接 11 个插件**无需任何豁免**，启动后 **11/11 加载（10 行 `mounted` + `dsh-tty` 的 `agent tools registered`）、0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**。`pnpm typecheck` / `build` / `test` / `aggregate` 全绿，`pnpm test` **252 个测试文件 / 4662 项通过**；`kit-pins:check` 为 **0.8.5 / 10 处**，`package-contents:check` 65 个入口通过。本机 `test` profile（链接本仓、端口 3082，宿主 `0.4.1-alpha.1`）真浏览器验收：`verify-client-ui --mode boot` **6/6**、`--mode full` **20 PASS / 0 WARN / 0 FAIL**（11 个 `@hyzyn` 客户端 bundle 全部加载、9/9 内联配置卡片、全局搜索 `Docker` 往返出结果、终端面板 xterm 初始化并连上、9 张设置卡片带样式；0 console error / 未捕获异常 / 失败请求）；宿主侧 **11/11 加载（10 行 `mounted` + `dsh-tty` 的 `agent tools registered`）**，唯一跳过是外部插件 `dsh-our-free-model@2.5.3` 自身的 peer 不兼容。该轮修正 `scripts/verify-client-ui.mjs` 的三处 alpha.1 UI 形状假设：已安装列表折叠在「展开其余 N 项」后（先展开再找行）、全局搜索入口不再带 `data-dsh-global-search-entry`（改用 `button[aria-label="全局搜索"]`）、插件页「内置 → 终端」与侧边栏同名（按最左侧选取终端面板入口）。本轮未 bump 发版（待确认）；`aggregate:check` 待这批改动提交后才与 HEAD 一致，`doc-links:check` 仅报未跟踪评审草稿 `PRE_COMMIT_REVIEW.md`。
  - **`0.4.0-alpha.2`（第 24 档，2026-12-26）**：从 `0.3.0-rc.5` 跨到 0.4，旧 peer 不覆盖。按 `workspace-environment` 与 `session-search-service` 迁移宿主调用；插件没有实现 `workspace/follow`，也不调用已移除的 `session/search` Remote，客户端无需换协议。
    - **加载与重启**：Node 24.24.0，独立安装指定版本并让插件镜像共用该宿主运行时。全新 `DSH_HOME`、空的未索引工作目录，`dsh plugin add` 链接 11 个插件，无豁免、无跳过或禁用。写入工作区及合法用户消息，先用持久化服务回读，再去掉造数补丁重启。两轮 `/projects` 和 `/summary/list` 均将无会话的工作区主目录标为「宿主工作区」；旧索引 `openAt: never` 下，全局搜索仍命中另一目录的持久化消息并返回摘要。真实 profile 和补丁哈希未变。
    - **回归**：官方判定器检查 14 份清单 × 24 档，目标主题快照 453 项一致。`live-smoke --bootstrap --strict` 18/18、搜索路由烟测 17/17，工作区与搜索重点测试 93/93，全仓 250 个测试文件、4511 项通过、14 项跳过。覆盖旧接口、失效环境、索引未完成、归档变化、断连重试及不同挂载间的缓存隔离。未做浏览器渲染或外部 codegraph CLI 索引实测；旧档是声明及回退分支检查，不是逐版本重启。
  - **`0.4.0-rc.1`（第 25 档，2026-12-27）**：14 份清单 18 个 DSH peer 在 alpha.2 段后追加 ` || ^0.4.0-rc.1`；CI / release 的 dsh pin 从 `0.4.0-alpha.2` 改到 `0.4.0-rc.1`，`scripts/check-dsh-peers.mjs` 的 `DSH_COHORTS` 增至 25 档，`packages/search/scripts/verify-session-engines.mjs` 校验 `0.3.0-rc.5` 与 `0.4.0-rc.1` 两档。rc.1 升级指南最新一节仍是 v0.4.0-alpha.3（只改 `declare module '@deepseek-ai/dsh-llm'` 到 `@deepseek-ai/dsh-llm/types`，全仓零命中）。
    - **宿主接口**：`dsh-client-connection` 在 `0.3.0-rc.4` / `rc.5` / `0.4.0-rc.1` 已移除 `connection.requestRejection`，改用 `connection.admit(request)` 返回 `{ peer } | { rejection: 401 | 403 | 503 }`；WebServer 把已准入的 `PeerScope` 作为路由 `handler(req, res, peer?)` 第三参传入。kit 0.8.4 的 `admitRoute(ctx, req, peer?)` 本机回环照旧不读宿主，非本机只认 `peer.principal.kind === 'owner'`（受限会话 403）；未传 peer 时调 `connection.admit`（401/403/503 原样映射），旧宿主回退 `connection.requestRejection`，残缺宿主仍 403 `forbidden: loopback-only`。`search` / `codegraph` / `env` / `profile` / `prompt` / `rss` 六个消费者 handler 接第三参并透传；加固档四包（`docker` / `tty` / `dsh-mcp` / `loglens`）仍只认回环。
    - **守卫与文档**：`scripts/test/route-admission.test.ts` 的 L0 判据改为六包必须 `admitRoute(ctx, req, peer)` 且声明 `peer?: RoutePeer`（两参旧形状配反例判违规），加固档四包判据放宽为「不许出现任何 `admitRoute(` 调用」并配 `admitRoute(ctx, req, peer)` 反例；`docs/architecture.md § 7`、`packages/kit/README.md`、`env` / `profile` / `prompt` / `search` 中英 README 准入段同步；`packages/search/scripts/route-smoke.mjs` 新增 b2b（admit / owner / 受限 / 401·403·503 / 抛错 / 本机不调 admit），保留旧口 b2 与残缺宿主 b3。
    - **回归**：官方判定器（自报 `0.4.0-rc.1`）**二十五档 × 14 条目全放行**；主题快照 453 项一致，仅 `dshVersion` / `generatedAt` 变；`live-host-smoke --dsh <rc.1 bin.js> --bootstrap --strict` **18/18 PASS**；`route-smoke` **18/18**；docker `smoke`（client-smoke）**130/130**；tty `windows-smoke` 在 macOS 上按设计跳过；`pnpm typecheck` / `build` / `test` 全绿，`pnpm test` **252 个测试文件 / 4662 项通过**；`kit-pins:check` 为 **0.8.4 / 10 处**。未做浏览器渲染实测；`aggregate:check` / `artifacts:check` 要等这批改动提交后才与 HEAD 一致，`doc-links:check` 仅报未跟踪评审草稿 `PRE_COMMIT_REVIEW.md` 的旧绝对路径。

  - **`0.1.7-rc.1`（上一轮适配基线，2026-09-23 实测）**：`node scripts/verify-codegraph-host-contract.mjs --profile test --port 3087 --dsh-bin <独立安装的 rc.1 dsh> --runtime-store <该安装的 .pnpm/node_modules/@deepseek-ai>` **42/42 通过**——25 条路由全在（含 `/projects`、`/metrics`、`/diagnose`、`/unlock`、`/files`、`/affected`、`/explore`、`/context`、`/uninit`、`/telemetry`、`/agents`）、POST 门禁与 loopback 门禁成立、`/diagnose` 输出分段完整、浏览器半体产物可供给且含最新 UI、MCP 托管行按真索引写入 home 补丁、`mcpScope` 开关「切 per-agent → 全局行被挂起 → 切回 managed 恢复」全程可逆且真实 `~/.dsh/cordis.patch.yml` 逐字节未变。**新增的两项**专门验 0.1.7 的 settings 迁移：启动后经插件自己的写路径把 `mcpScope` 切回 managed 基线、并把默认项目切到临时项目，两项都要求 HTTP 200（旧 API 下这两步只会 500）。
    - 验证方式说明：本机全局 dsh 若不是 rc.1，可用 `--dsh-bin` 指向一份独立安装的 rc.1，并用 `--runtime-store` 把**复制出来**的临时 profile 的 `node_modules/@deepseek-ai/*` 重指到该安装的运行时——否则那些链接仍指向全局旧安装，新 cohort 的兼容性 preflight 会把整套旧运行时行判成 incompatible 而全部禁用（宿主根本起不来，与本插件无关）。
    - 另一条已跑过的真机证据：隔离 `DSH_HOME` 启动 test profile（同样做运行时重指）→ 10 个插件全部 mounted、0 行 `disabling profile plugin row`，`POST /api/dsh-codegraph/settings` 在 `per-agent` / `managed` 之间往返都是 200。
  - **`0.1.7-rc.2`（当前适配基线，2026-09-25 实测）**：cohort 从 rc.1 提到 rc.2，`peerDependencies` 与 `dsh.engines.dsh` 的下限同步提升。`node scripts/verify-codegraph-host-contract.mjs --profile test --port 3087`（本机全局就是 rc.2，无需 `--dsh-bin` / `--runtime-store`）**42/42 通过**——25 条路由、POST / loopback 门禁、`/diagnose` 分段、浏览器半体可供给、MCP 托管行写入隔离 home 补丁、`mcpScope` 在 `per-agent` / `managed` 间往返可逆且真实 `~/.dsh/cordis.patch.yml` 逐字节未变。另两项：真宿主加载 test profile 时 **10 个插件全部 mounted、0 行 `disabling profile plugin row`**；工作区 `pnpm -r typecheck` 全绿、`vitest` **960/960**、`pnpm -r build` 绿。本轮未改任何插件运行行为（只有兼容性声明、文档与 lockfile）。rc.1 → rc.2 的 lib 产物逐文件比对：`dsh-tools` 仅新增可选 `PreToolDecision.displayReason`（本仓不构造该决策）、`dsh-session-query` 仅 JSDoc、`dsh-client-ui-theme` 仅设计 token 增补，`dsh-mcp-client` / `dsh-host-webserver` / `dsh-subprocess-local` / `dsh-credentials` / `dsh-base` / `dsh-settings` / `dsh-web-app` / `dsh-headless` 逐字节相同；`dsh-app-boot` 删除了 `skippedProfileBundles` 并改了 `generateConfigSchema` 签名（去掉首参 `binName`），但那是 DSH 自己的 CLI 与 app-boot 之间的内部面，本仓无任何引用。

    > ⚠️ **标注（本次未擅改）——两个测试总数不是同一次运行的产物**：本条写的是 **rc.2 那一轮验证
    > 时点**的用例数（`960/960`）；本轮项目级文档改造之后，当前值为全仓 **56 files / 965 tests**
    > （`packages/codegraph` 本包 14 files / 317 tests）。**两个数都不改**——当前值以
    > [ROADMAP.md 的「2026-09-25 复测」表](./ROADMAP.md#基线本次实测)为准。
    >
    > 本条的「25 条路由」同理：**以命令现算为准**，别把它当契约（现算命令见 ROADMAP 复测表）。
  - **`0.2.0-rc.1`（同轮新增的第二档基线，2026-09-28 实测）**：不改任何运行代码，只把兼容范围写成两段（见下两条）。证据：① 用 0.2.0-rc.1 自己的判定器（`dsh-app-boot` 的 `evaluatePluginCompatibility`）对本仓 13 个可安装包逐一核对：单段 `^0.1.7-rc.2` 时 **12/12 全被拒**（`^0.1.7-rc.2` 展开是 `>=0.1.7-rc.2 <0.2.0-0`，`0.2.0-rc.1` 恰好卡在 `-0` 上，`includePrerelease: true` 也救不回来），改成两段后逐 cohort 全部放行。② 隔离 `DSH_HOME` 在真 0.2.0-rc.1 宿主上：`dsh plugin add` **不需要任何豁免**就装上 10 个插件，启动后 10 个全部 mounted、无 `skipping profile bundle`；`verify-client-ui` **5/5 PASS**、`verify-rss-opml` **9/9 PASS**（真实下载 + 回环）。③ 同一批包在 0.1.7-rc.2 宿主上回归同样全绿（client-ui 5/5、rss-opml 9/9）。④ 两档的插件 API 面逐文件比对：`dsh-tools` / `dsh-client-ui-slots` / `dsh-client-locale` / `dsh-host-webserver` / `dsh-subprocess-local` / `dsh-client-modules` / `dsh-package-manifest` 的 `.d.ts` **逐字节相同**，`plugins.row.config` 槽契约相同，`cordis` 4.0.4 与 `schemastery` 3.18.4 同版本。
  - **`0.2.0-rc.2`（同轮追加的第三档基线，2026-09-29 实测）**：不改任何运行代码，只把兼容范围追加第三段（见下两条）。注意这一段与前两档不同：`0.2.0-rc.2` **本来就被 `^0.2.0-rc.1` 覆盖**（`>=0.2.0-rc.1 <0.3.0-0`，`includePrerelease: true` 下 `semver.satisfies('0.2.0-rc.2', …)` 为真），所以它是**显式声明**而不是修边界——但照样走完「每加一档都必须实测」的全部动作。证据：① 三档各自的判定器（`dsh-app-boot` 的 `evaluatePluginCompatibility`，0.1.7-rc.2 与 0.2.0-rc.1 从 registry 装出带依赖的副本）对本仓 13 个可安装包逐包 × 逐 cohort 核对，**3 档判定器 × 3 个 cohort 全部放行**（`node scripts/check-dsh-peers.mjs --app-boot <该档的 dsh-app-boot 目录>`）。② 隔离 `DSH_HOME` 在真 0.2.0-rc.2 宿主上：`dsh plugin add` **不需要任何豁免**就装上 10 个插件；`--dump-config` 的 stderr **0 行**、10 条 `@hyzyn` bundle 全在组合结果里；启动后 **10/10 mounted、无 `skipping profile bundle`**。③ 同一宿主上的三层真机验收：`verify-client-ui` **6/6 PASS**（10 个 `@hyzyn` 客户端 bundle 真在 Chrome 里被加载、0 未捕获异常、0 error 级控制台输出、0 失败子请求）、`verify-rss-opml` **9/9 PASS**（真实下载 + 导入回环 + 收尾复原）、`verify-codegraph-host-contract` **42/42 PASS**（25 条路由、POST / loopback 门禁、`/diagnose` 分段、浏览器半体可供给、MCP 托管行写入隔离 home 补丁、`mcpScope` 在 `per-agent` / `managed` 间往返可逆，真实 home 的 `cordis.patch.yml` 逐字节未变）。④ rc.1 → rc.2 的插件 API 面逐文件比对：cli + web-app 的全部依赖包 **166 个里只有 40 个有真实改动**，本仓 import 的宿主包（`dsh-base` / `dsh-tools` / `dsh-client-ui-slots` / `dsh-web-app` / `dsh-plugin-manager` / `dsh-mcp-client` / `dsh-settings` / `dsh-system-prompt` / `dsh-credentials` / `dsh-scope` / `dsh-session-query` / `dsh-launch-environment` / `dsh-agent` / `dsh-hmr` 等）**零代码变化**；唯一与本仓相关的是 `dsh-cordis-client-runner` 的 slot 目录 **97 → 98 条、只增不减**（新增 `sidebar.right.tab.files.actions`），本仓注册的 4 个槽（`plugins.row.config` / `settings.kit.item` / `settings.plugin.item` / `sidebar.right.pane.tab`）逐字节相同。⑤ 工作区回归：`pnpm -r build` / `pnpm -r typecheck` 绿、`pnpm test` **92 files / 1484 tests** 全过；本轮只动兼容性声明与文档，未动任何插件运行行为。
  - **`0.2.1-alpha.1`（第四档基线，2026-10-03 实测）**：不改任何运行代码，只把兼容范围追加第四段（见下两条）。这一段与第三档同类，也是**显式声明**而不是修边界：`0.2.1-alpha.1` **本来就被 `^0.2.0-rc.2` 覆盖**（`>=0.2.0-rc.2 <0.3.0-0`，`includePrerelease: true` 下 `semver.satisfies('0.2.1-alpha.1', …)` 为真），但照样走完「每加一档都必须实测」的全部动作。证据：① 用 **0.2.1-alpha.1 自带的判定器**（本机全局安装里的 `dsh-app-boot`，同一次安装的 `getDshRuntimeVersion()` 报 `0.2.1-alpha.1`）对本仓 13 个条目（12 个可安装包 + `templates/hello`）逐一核对：**13/13 放行**；`node scripts/check-dsh-peers.mjs --app-boot <该安装的 @deepseek-ai/dsh-app-boot 目录>` **四档 × 13 条目全部放行**。② 隔离 `DSH_HOME` 起真宿主（复制本机 `test2` profile，`--patch` 固定端口）：**10/10 个 `@hyzyn` 插件 mounted、0 行 `disabling profile plugin row`、0 行 `skipping profile bundle`**；本机真实 `test2` profile 上再跑一遍安装期判定：`dsh plugin --profile test2 add link:<每个包>`（10 个）**全部返回 `Already up to date`、无 `incompatible-version`、不需要任何豁免**（安装前与启动时各过一次）。③ 同一宿主上的四层验收：`verify-client-ui --mode boot` **5 PASS / 0 WARN / 0 FAIL**、`--mode full` **17 PASS / 1 WARN / 0 FAIL**（10 个 `@hyzyn` 客户端 bundle 真在 Chrome 里被加载、0 未捕获异常、0 error 级控制台输出、0 失败子请求；`--mode full` 另证 **8/8 个插件的内联配置卡片都渲染出来**（`plugins.bundle.config` + 行标记 `plugins.row.config`）与设置里「插件配置」行的 8 张 kit 卡片，唯一 WARN 是沙箱里 PTY 被拒 `posix_openpt failed`，不是回归）、`verify-mcp-http` **7 PASS / 0 FAIL**（三种 streamable-http 响应模式 + 打不通时可读失败）、`verify-rss-opml` **9 PASS / 0 FAIL**（真实下载 + 导入回环 + 收尾复原）、`verify-codegraph-host-contract` **42/42 PASS**（25 条路由、POST / loopback 门禁、`/diagnose` 分段、浏览器半体可供给、MCP 托管行写入隔离 home 补丁、`mcpScope` 在 `per-agent` / `managed` 间往返可逆，且真实 `~/.dsh/cordis.patch.yml` 逐字节未变）。④ 0.2.0-rc.2 → 0.2.1-alpha.1 的插件 API 面逐文件比对：CLI 包 20 个文件里只有 `package.json` 变；本仓 import 的宿主包（`dsh-base` / `dsh-host-webserver` / `dsh-subprocess-local` / `dsh-client-locale` / `dsh-client-ui-slots` / `dsh-settings` / `dsh-session-query` / `dsh-mcp-client` / `dsh-system-prompt` / `dsh-launch-environment` / `dsh-client-ui-theme` / `dsh-headless` 等）**零代码变化**；`dsh-tools` 只改 `run_code` 的参数顺序与文案、并删掉 `./invariant` 子路径导出（本仓零引用，`index.d.ts` 逐字节相同），`evaluatePluginCompatibility` 语义等价；`dsh-cordis-client-runner` 的 slot 目录 **98 → 100 条、只增不减**（新增 `plugins.add.actions` / `shell.bottom`），本仓注册的槽全在。⑤ 运行时依赖版本漂移：这一档的宿主带 `cordis` 4.0.5-alpha.1 与 `schemastery` 3.18.5-alpha.1（前三档都是 4.0.4 / 3.18.4），但两份 tarball 除 `package.json` 外**逐字节相同**，且 app-boot 用 `Symbol.for('schemastery')` 判定原生 schema（不是 `instanceof`）；本仓的 `pnpm -r typecheck` 正是**重链到这两个新版本之后**跑的，绿。⑥ 工作区回归：`pnpm -r build` / `pnpm -r typecheck` 绿、`pnpm test` **106 files / 1644 tests** 全过、`pnpm aggregate` 无 diff；本轮只动兼容性声明、守卫与文档，未动任何插件运行行为。**未跑**：`pnpm live-smoke`（它把一次性 profile 复制到 `~/.dsh/profiles/live-smoke-*`，本轮执行环境只允许写工作区，`~/.dsh` 写入被拒；需要时在本机普通终端补跑）。
  - **`0.2.1-alpha.2`（第五档基线，2026-10-09 实测）**：不改任何运行代码，只把兼容范围追加第五段（见下两条）。这一段与第三、四档同类，也是**显式声明**而不是修边界：`0.2.1-alpha.2` **本来就被 `^0.2.1-alpha.1` 覆盖**（同一个 `0.2.1` 版本元组，预发布之间不比大小），但照样走完「每加一档都必须实测」的全部动作。证据：① 用 **0.2.1-alpha.2 自带的判定器**（本机全局安装里的 `dsh-app-boot`，同一次安装的 `getDshRuntimeVersion()` 报 `0.2.1-alpha.2`）对本仓 13 个条目（12 个可安装包 + `templates/hello`）逐一核对：**13/13 放行**；`node scripts/check-dsh-peers.mjs --with-app-boot`（自动定位到那份判定器）**五档 × 13 条目全部放行**。② 本机真实 `test` profile 上跑安装期判定：`dsh plugin --profile test add link:<每个包>`（10 个）**全部返回 `Already up to date`、无 `incompatible-version`、不需要任何豁免**；随后 `dsh --profile test --patch <端口层>` 起真宿主（runtime `0.2.1-alpha.2`）：**10/10 个 `@hyzyn` 插件 mounted、0 行 `disabling profile plugin row`、0 行 `skipping profile bundle`**。③ 同一宿主上的验收：`verify-client-ui --mode full` **18 PASS / 0 WARN / 0 FAIL**（10 个 `@hyzyn` 客户端 bundle 真在 Chrome 里被加载、**8/8 个插件的内联配置卡片都渲染出来**（`plugins.bundle.config` + 行标记 `plugins.row.config`）、设置里「插件配置」行的 8 张 kit 卡片、全局搜索命令面板往返真的有结果、终端面板 xterm 初始化完成、0 未捕获异常、0 error 级控制台输出、0 失败子请求；这一轮 PTY 没被拒，所以第四档那条 WARN 也不在）、`pnpm live-smoke`（= `live-host-smoke --bootstrap --strict`）**18/18 PASS**（两个宿主实例的授权阶梯、路由门控、工具清单、试连文案、宿主正服务的 `client.js`）——**第四档那条「未跑」在这里补上了**。④ 0.2.1-alpha.1 → 0.2.1-alpha.2 的插件 API 面逐文件比对：本仓 import 的宿主包里 `dsh-mcp-client`（MCP 托管行）/ `dsh-settings` / `dsh-credentials` / `dsh-launch-environment` / `dsh-sandbox` / `dsh-scope` / `dsh-user-approval` / `dsh-agent` / `dsh-client-locale` / `dsh-subprocess` **除 `package.json` 外逐字节相同**；`dsh-tools` 里本仓用的 `defineTool` 导出行逐字节相同，改动只有 `ToolPresentationMode` 去掉 `'both'`（本仓零使用）与 PTC 内部桥 `RunCodeBridgeOptions` 多一个必填的 `resolveWorkingDirectory`（本仓没有实现方）；客户端槽面**只增不减**（新增 `conversation.chat.flow` / `conversation.chat.reasoning.body`，零删除零改名，本仓注册的槽一个没被拿掉）；`dsh-host-webserver` 与 `dsh-web-app` 的改动都在**宿主配置面**（监听地址只收环回或具体网卡、新增 TLS 配置、`webRuntime` → `webStartup`），本仓对这些名字零引用。⑤ 运行时依赖：这一档的宿主带的仍是 `cordis` 4.0.5-alpha.1 与 `schemastery` 3.18.5-alpha.1（与第四档同一对）。⑥ 工作区回归：`pnpm -r build` / `pnpm -r typecheck` 绿——**且是在 `node scripts/link-dsh-runtime.mjs` 把本仓 `node_modules/@deepseek-ai/*` 指到 alpha.2 那套之后跑的**（即类型面就是 alpha.2 的 `dsh-tools`，不是仓里 devDeps 钉的旧档），`pnpm test` **139 files / 2420 tests** 全过、`pnpm aggregate` 无 diff。⑦ 同轮还按宿主的**升级绊线**复核了 `docs/os-consent-plan.md` §2.1 的三条事实与 picker 口径：宿主这一档**真的换了口径**（环回判定改用 `dsh-host-webserver` 的 `isLoopbackHost()`、新增 `allowsRemoteAuthorities` 一条），绊线按设计报红、复核记录写进该文 §2.1 末与 §4 第 2 条。
  - **`0.2.1-alpha.5`（第六档基线，2026-10-17 实测）**：**加档本身只改 `peerDependencies` 的范围串与文档**（本包运行代码未动）。与第三~五档同属**显式声明**：`0.2.1-alpha.5` **本来就被 `^0.2.1-alpha.2` 覆盖**（同一个 `0.2.1` 版本元组，预发布之间不比大小）。⚠️ **但它与前面几档不同——这一档带着真实的宿主行为变化进来**，「对宿主行为零差异」那句话在这里**不成立**，所以证据里多了「本仓引用面」这一项（`RELEASING.md` 的加档规则也据此补了警告）。证据：① 用 **0.2.1-alpha.5 自带的判定器**（本机全局安装里的 `dsh-app-boot`，`getDshRuntimeVersion()` 报 `0.2.1-alpha.5`）对本仓 13 个条目（12 个可安装包 + `templates/hello`）逐一核对：**13/13 放行**；`node scripts/check-dsh-peers.mjs --app-boot <该安装的 @deepseek-ai/dsh-app-boot 目录>` **六档 × 13 条目全部放行**。② 真宿主组合：`dsh --profile test --dump-config` 里 10 个 `@hyzyn` bundle 全在，**0 行 `disabling profile plugin row`、0 行 `skipping profile bundle`**（stderr 另有 2 行是该 profile 自己 `cordis.patch.yml` 里两个不存在的 entry——`devfront` / `devenv`，与本轮无关、也不是禁用行）。③ **真宿主加载**（本轮动了 preflight 会读的范围串，所以这条最要紧）：`pnpm live-smoke`（= `live-host-smoke --strict`）**18/18 PASS**——两个一次性宿主实例都跑在 `0.2.1-alpha.5` 上，授权阶梯、路由门控、agent 工具清单、宿主正服务的 `client.js` 全过。④ 本仓引用面（`0.2.1-alpha.2` → `0.2.1-alpha.5`：18 个内联包的 130 个 d.ts 里 115 个逐字节相同）：`dsh-mcp-client` / `dsh-base` / `dsh-settings` / `dsh-client-locale` / `dsh-session-query` / `dsh-sandbox` / `dsh-launch-environment` / `dsh-headless` / `dsh-user-approval` / `dsh-subprocess` 的 `lib/` **逐字节相同**；`dsh-tools` 里本仓用的 `defineTool` 未变；被删除或改签名的 `HARNESS_SOURCE_SECTION` / `addHarnessSourceSection` / `createRunCodeTool` 新增必填参 / `probeLinuxScope` 一族 / `dsh-host-webserver` 的 `get port(): number | undefined` / `dsh-credentials-local` 的 `ignoredKeys`——本仓**全部零引用或零影响**。⑤ **四条行为变化都已落进本仓**（这才是这一档真正的内容）：判定器字段名 `peers` → `requirements`（alpha.4）、顶层 `engines.dsh` 开始短路 peer（alpha.4）、凭据层级翻面（**alpha.3**）、macOS 原生 picker 换 JXA + 取消改由空 stdout 表达（alpha.5）——对应改动见 `scripts/check-dsh-peers.mjs` 头部、`packages/env` 的启动期预注入、`docs/os-consent-plan.md` §2.1。⑥ 工作区回归：`pnpm typecheck` / `pnpm build` / `pnpm aggregate` 绿、`pnpm test` **149 files / 2554 tests** 全过（该数字**含同轮另一条并行工作线**的用例；本包自己此刻是 **14 files / 328 tests**）。
    - **未跑**：本轮的 `verify-codegraph-host-contract` / `verify-client-ui` / `verify-rss-opml`——第六档的 host-contract 仍以第五档那次 **42/42** 为准，**未在 alpha.5 上重跑**。
  - **`0.2.1-rc.2`（第八档基线，2026-10-19 实测）**：**纯显式声明，本包运行代码未动**（`lib/` 产物零 diff）。`0.2.1-rc.2` **本来就被 `^0.2.1-rc.1` 覆盖**（同一 `0.2.1` 版本元组，预发布之间不比大小），官方判定器实测放行。逐文件比对（rc.1 装临时树 + rc.2，304 个宿主包逐个 `lib/`）：**有差异的只有 9 个文件**，且逐个查清后**没有一处影响本仓**——纯版本串 4 处（`dsh-client-modules` 的 commit hash、`settings-account` / `settings-general` / `sidebar` 的 `0.2.1-rc.1` → `rc.2`）；`dsh-web` 把 `searchProvider` / `fetchProvider` 改成 `.volatile()`（设置页可热改，本仓零引用这两个字段）；`dsh-web-search-deepseek` 请求多带 `thinking: {type:'disabled'}` 且报错文案改指向新设置页；`client-ui-settings-web-search` 新增「Use the new Web Search API」开关（本仓不碰 `dsh-client-store`）；`dsh-cordis-client-runner` 的 slot 占用表新增官方 `deepseek-model-label` 一条（本仓注册的槽未被动）。`cordis` / `schemastery` 仍是 4.0.5 / 3.18.5（与第六、七档同一对）；包集合只多两个宿主自带包（`dsh-client-ui-deepseek-model-label-1017` / `dsh-web-deepseek-api`），不改变本仓 import 的任何包。证据：① `node scripts/check-dsh-peers.mjs --app-boot <宿主 dsh-app-boot>` —— **八档 × 13 条目全部放行**（判定器自报运行时 `0.2.1-rc.2`）；② 真机：`live-smoke` 18/18、`verify-issue-13-14`（logs-test）16/16，均无回归。
  - **`0.2.1-rc.1`（第七档基线，2026-10-17 实测）**：**纯显式声明，本包运行代码未动**（`pnpm build` 之后 `lib/` 产物零 diff）。`0.2.1-rc.1` **本来就被 `^0.2.1-alpha.5` 覆盖**（同一个 `0.2.1` 版本元组，预发布之间不比大小），官方判定器实测放行。它与第六档**性质相反**：不是「有变化但没影响」，而是逐文件比对下来**根本没有变化**——两档各装一份完整依赖树（各 304 个包）逐 `lib/` 比对，本仓 import 的 14 个宿主包（`dsh-tools` / `dsh-mcp-client` / `dsh-credentials` / `dsh-credentials-local` / `dsh-client-locale` / `dsh-base` / `dsh-web-app` / `dsh-user-approval` / `dsh-settings` / `dsh-session-query` / `dsh-sandbox` / `dsh-launch-environment` / `dsh-headless` / `dsh`）**逐字节相同**，判定器 `dsh-app-boot` 的 `lib/` 同样逐字节相同；整套里只有 5 个客户端产物不同，且**差异只有版本字符串**（`settings-general` / `sidebar` / `settings-account` 里的 `0.2.1-alpha.5` → `0.2.1-rc.1`、`dsh-client-modules` 里的 commit 哈希、`dsh-web-frontend` 只有 `.map`）。`cordis` / `schemastery` 仍是 4.0.5 / 3.18.5（与第六档同一对）。证据：① 用 **0.2.1-rc.1 自带的判定器**（`dsh-app-boot`，`getDshRuntimeVersion()` 报 `0.2.1-rc.1`）对本仓 13 个条目逐一核对：**13/13 放行**；`node scripts/check-dsh-peers.mjs --app-boot <该判定器目录>` **七档 × 13 条目全部放行**。② **真宿主加载**（本轮改了 preflight 会读的范围串，所以这条最要紧）：在**隔离的 `DSH_HOME`**（临时目录，真实 `~/.dsh` 全程只读）上从自带 `web` 模板新建 profile、`dsh plugin --profile probe add link:<10 个包>` 全部装上且**无需任何豁免、无 `incompatible-version`**，随后 `dsh --profile probe --no-open --port <空闲口>` 起真宿主（runtime `0.2.1-rc.1`）：**10/10 插件 mounted、0 行 `disabling profile plugin row`、0 行 `skipping profile bundle`**（`dsh-tty` 的挂载证据是 `agent tools registered` 一行，19 个工具）。③ 主题令牌快照按纪律用 rc.1 宿主重新生成：`--check` 与宿主**逐字一致（403 个 token）**，重新生成后快照里只有 `dshVersion` / `generatedAt` 两个字段变化。④ 工作区回归：`pnpm typecheck`（在把本仓 `node_modules/@deepseek-ai/*` 指到 rc.1 那套之后跑的）、`pnpm build`、`pnpm aggregate` 绿，`pnpm test` **152 files / 2580 tests** 全过（含 os-consent 的升级绊线与两条 picker 反例——它们现在跑在真 rc.1 宿主上）。
    - **未跑**：本轮的 `verify-client-ui` / `verify-rss-opml` / `verify-codegraph-host-contract` 与 `pnpm live-smoke`——host-contract 仍以第五档那次 **42/42** 为准。

  - **`0.2.1-rc.3`（第九档基线，2026-10-24 实测）**：**纯显式声明，本包运行代码未动**（`lib/` 零 diff）。`^0.2.1-rc.2` 展开是 `>=0.2.1-rc.2 <0.3.0-0`，官方判定器实测放行。逐文件比对（rc.2 装一份完整依赖树，306 个宿主包逐个 `lib/`）：**本仓 import 的 22 个宿主包 `lib/` 全部逐字节相同**，17 个有差异的包全部落在本仓零引用面内；`cordis` / `schemastery` 仍是 4.0.5 / 3.18.5；包集合 306 → 306（只多一个宿主自带包 `dsh-client-ui-entry-customization`，少掉的 `dsh` 是打包形状差异，不是删除）。⇒ 对宿主行为零影响，加档只是把「适配到哪一档就写到哪一档」落全。逐条证据另见 `scripts/check-dsh-peers.mjs` 头部 cohort 说明（本条此前只落在那里，而 README 指向本文件——2026-10-27 补入）。
  - **`0.2.1-rc.4`（第十档基线，2026-10-27 实测）**：**纯显式声明，本包运行代码未动**（`pnpm -r build` 之后 `lib/` 与 `client.js` 产物零 diff）。`^0.2.1-rc.3` 展开是 `>=0.2.1-rc.3 <0.3.0-0`，官方判定器实测放行；把**九段**范围直接喂给 rc.4 的判定器也判 compatible——**新段没有移动任何接受/拒绝边界**。逐文件比对（rc.3 装完整依赖树 + 本机 rc.4，307 个宿主包逐个 `lib/`）：本仓引用的 27 个宿主包里 **26 个 `lib/` 逐字节相同**；唯一有改动的 `dsh-mcp-client`（`lib/index.js` +148 B）是 MCP **resources** 处理器新增 `getServerCapabilities()?.resources !== undefined` 守卫，而本仓只用 `mcp__*` 的 tools、对 `resources/*` 全仓零引用。客户端槽目录 **103 → 103**、顺序一致、0 增 0 删 0 改名（本仓注册的槽全在）。`cordis` / `schemastery` 仍是 4.0.5 / 3.18.5，且两个包**整个目录逐字节相同**；包集合 307 → 307。⇒ 对宿主行为零影响。真机：本机 `test` profile / 端口 3082 起宿主，**10/10 个 `@hyzyn` 插件 mounted、0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**；主题令牌快照重新生成后 403 个令牌与 rc.4 逐字一致（只有 `dshVersion` / `generatedAt` 两个元数据位变化）。另有 `pnpm live-smoke`（模板 profile 就是本机 `test`）**18/18 全部 PASS**——两实例（无授权 / 带授权）各起在一次性端口上，授权阶梯、路由门控、agent 工具清单与宿主正在服务的 `client.js` 全打了一遍。**未跑**：`verify-client-ui` / `verify-rss-opml` / `verify-codegraph-host-contract`（本轮无任何代码改动，沿用既有记录）。
  - **`0.2.1-rc.5`（第十一档基线，2026-10-30 实测）**：**纯显式声明，本包运行代码未动**（`pnpm -r build` 之后 `lib/` 与 `client.js` 产物零 diff）。`^0.2.1-rc.4` 展开是 `>=0.2.1-rc.4 <0.3.0-0`，rc.5 的官方判定器（`--app-boot`，自报运行时 rc.5）逐包 × 逐档核对通过。逐文件比对：`@deepseek-ai/dsh` 的依赖集合 **86 → 86（0 增 0 删）**；`dsh-tools`（28 文件）、`dsh-mcp-client`（11 文件）除 `package.json` 外**逐字节相同**；`dsh-cordis-client-runner/lib/client.js` 槽定义 **104 → 104**、`name` 集合 **368 → 368** 一致，归一化 `source` 行号后唯一语义差异是 `ReasoningBodyOwnerProps` 新增 `rawText`——本包不注册该槽（本仓注册的是 `plugins.bundle.config` / `plugins.row.config` / `sessions` / `settings.kit.item` / `settings.plugin.item` / `sidebar.right.pane.tab`），零引用。真机：本机 `test` profile / 端口 3082 起来后**10/10 `@hyzyn` 插件 mounted、0 行 `skipping profile bundle`**；`pnpm live-smoke --bootstrap --strict` **18/18 PASS**；主题令牌快照重新生成后 403 个令牌与 rc.4 逐字一致（只有 `dshVersion` / `generatedAt` 两个元数据位变化）。**未跑**：`verify-client-ui` / `verify-rss-opml` / `verify-codegraph-host-contract`（本轮无任何代码改动，沿用既有记录）。
  - **`0.2.2-alpha.3`（第十二档基线，2026-11-04 实测）**：**不是零差异**——这是 0.2.2 线首档，宿主新增 **25** 个包、移除 1 个（`dsh-client-ui-deepseek-model-label-1017`），`@deepseek-ai/dsh` 的依赖集合 **86 → 90**；运行时 `cordis` 4.0.5 → 4.0.6-alpha.2、`schemastery` 3.18.5 → 3.18.6-alpha.2（两个包的 `lib/` 仍**逐字节相同**）。本仓引用面 26 个宿主包里 **12 个 `lib/` 逐字节相同、14 个有改动**；逐条核对后只有两处真实影响：① `dsh-client-ui-theme` 移除了 `--dsw-specific-sidebar-nav-item-hover`——rss / search 的侧栏 hover 底色在 alpha.3 上会**整条失效**（tty 有 `--tt-hover` fallback，未现形）；三处已改用宿主侧栏自己在用的 `--dsw-alias-interactive-bg-hover`（十二档都存在），主题令牌快照 **403 → 414**（移除 1、新增 12；新增的 12 个本仓零引用）；② 同意方案的确认框判据被新包 `dsh-client-ui-user-questions` 的 CSS 变量 `--question-copy` 误命中，核对后确认它是**页内提问卡片**（`ctx.userQuestions` + `dsh-tool-ask-user`），不是 OS 级确认框，判据收窄为 `--question(?![\w-])`（详见 `docs/os-consent-plan.md` 的 2026-11-04 升级复核）。其余改动均为内部实现或类型面：`dsh-tools` 改 29 个文件，但 `defineTool` / `DefineToolOptions` 的形状未变（只新增 `projectToolSchema` 导出）；`dsh-mcp-client` / `dsh-subprocess(-local)` / `dsh-credentials(-local)` / `dsh-launch-environment` / `dsh-web-app` / `dsh-session-query` / `dsh-base` / `dsh-scope` 的 `lib/` 逐字节相同；`dsh-settings.configure()` 的所有者形态由 fiber 改成 `owner.ctx.fiber`，本仓传 fiber 时 `fiber.ctx.fiber === fiber`，实测注册正常；客户端槽定义**只增不减**（字符串面 95 → 99，新增 `conversation.chat.text-interaction` / `conversation.chat.user.before` / `settings.section.icon` / `sidebar.session.row.trailing`，本仓注册的 6 个槽全在）。证据：① `node scripts/check-dsh-peers.mjs --app-boot <alpha.3 的 dsh-app-boot>` —— **十二档 × 14 条目全部放行**（判定器自报运行时 `0.2.2-alpha.3`）。② **真宿主加载**：`pnpm live-smoke --bootstrap --strict --render --chrome-arg --no-sandbox` **23/23 PASS**（18 条 HTTP 断言 + 5 条真浏览器断言；两个一次性 profile 都起在 alpha.3 上）；另建全量 profile、`dsh plugin add link:<11 个可安装包>` **无需任何豁免、无 `incompatible-version`**，启动后 **11/11 个可安装包全部加载（10 行 `mounted` + `dsh-tty` 的 `agent tools registered`）、0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**；`verify-client-ui --mode boot` **6/6 PASS**（11 个 `@hyzyn` bundle 真加载、0 未捕获异常、0 error 级控制台输出、0 失败子请求）。③ 工作区回归（`node_modules/@deepseek-ai/*` 已指到 alpha.3 那套）：`pnpm -r typecheck` / `pnpm -r build` / `pnpm test` **219 files / 4043 tests（4042 passed / 1 skipped）**、`pnpm aggregate` 无 diff；`pnpm dsh-peers:check` / `pnpm toolchain:check` / `pnpm engines:check` 绿。④ 视觉证据：本轮 PR 正文附 rss / search 侧栏 hover 的 before/after 截图，计算值从 `rgba(0,0,0,0)` 变为 `rgba(38,49,72,0.06)`（tty 的 fallback 本来就是后者）。**未跑**：`verify-rss-opml` / `verify-codegraph-host-contract`（本轮无这两条的运行代码改动，沿用既有记录）。
  - **`0.2.2-rc.1`（第十三档基线，2026-11-05 实测）**：**纯显式声明、零差异**（`pnpm -r build` 之后 `lib/` 与 `client.js` 产物零 diff）。`0.2.2-rc.1` 本来就被 `^0.2.2-alpha.3` 覆盖（同一个 `0.2.2` 版本元组，预发布之间不比大小），官方判定器实测放行。逐文件比对（alpha.3 装一份完整依赖树 + 本机 rc.1，各 331 / 330 个宿主包逐个 `lib/`）：**有差异的只有 4 个包、且差异只有版本串**——`dsh-client-modules`（commit 哈希）与 `dsh-client-ui-settings-account` / `-settings-general` / `-sidebar`（`0.2.2-alpha.3` → `0.2.2-rc.1`，各 2 行）；其余 **327 个逐字节相同**，含本仓 import 的全部 26 个宿主包、`dsh` CLI 自己的 `lib/` 与 `dsh-cordis-client-runner/lib/client.js`（435100 字节逐字节相同，槽目录字符串面 99 → 99、0 增 0 删 0 改名，本仓注册的槽全在）。`@deepseek-ai/dsh` 的依赖集合 **90 → 90（0 增 0 删）**，宿主包集合不变；运行时 `cordis` 4.0.6-alpha.2 → **4.1.0**、`schemastery` 3.18.6-alpha.2 → **3.19.0**、`cosmokit` 1.8.7-alpha.2 → 1.9.0、`cordis-plugin-loader` 1.0.7-alpha.2 → 1.1.0——这四个的 `lib/` 也**逐字节相同**（预发布转正），`engines.node` 仍是 `>=24.9.0`。证据：① `node scripts/check-dsh-peers.mjs --app-boot <rc.1 的 dsh-app-boot>` —— **十三档 × 14 条目全部放行**（判定器自报运行时 `0.2.2-rc.1`）。② **真宿主加载**（隔离 `DSH_HOME`、node24 的 rc.1）：从自带 `web` 模板新建 profile、`dsh plugin add link:<11 个可安装包>` **无需任何豁免、无 `incompatible-version`**；启动后 **11/11 个可安装包全部加载（10 行 `mounted` + `dsh-tty` 的 `agent tools registered`）、0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**，`GET /` **200（42208 B）**、`GET /api/dsh-docker/targets` **200**，且 `tty_books` 出现在 `dsh-tty` 注册的工具清单里（D104 的新工具在 rc.1 上可见）。③ 主题令牌快照用 rc.1 宿主重新生成：**414 个令牌与快照逐字一致**（只有 `dshVersion` / `generatedAt` 两个元数据位变化）。④ **全面测试（2026-11-05，发版前）**：`pnpm live-smoke --bootstrap --strict --render --chrome-arg --no-sandbox --dsh <rc.1>` **23/23 PASS**（18 条 HTTP + 5 条真浏览器）；`verify-client-ui --mode full` **17 PASS / 1 WARN / 0 FAIL**、`verify-rss-opml` **9/9**、`verify-mcp-http` **7 PASS / 0 FAIL**、`verify-mcp-tools` **7 PASS / 1 WARN / 0 FAIL**、`verify-codegraph-host-contract` **42/42**、`verify-issue-13-14 --from test` **15 PASS / 2 WARN / 0 FAIL**；五个进程内真机脚本（kit `tier-smoke` **11/11**、codegraph `agent-scope` **10/10** / `agent-integration` **9/9** / `cg69-real-cordis` **3/3**、mcp `on-demand` **10/10**）也全绿。两条 WARN 都是环境或覆盖缺口（沙箱 `posix_openpt` 被拒、模板 profile 没装 loglens），不是回归。
    - ⚠️ **补正：这一轮才发现「零差异」只对宿主**包**成立，对宿主的**使用面**不成立。** 五个进程内脚本从 0.2.2 线起在真宿主上就是红的，当时被当成「环境漂移」记下没再追（2026-11-04 的记录里就写着 `$.mode expected nullable but got native`）。逐条查清后是三处宿主 API 变化：① `dsh-tools` 的 `ToolRuntime` 配置项 `mode` 被删成 `z.never()`，要原生执行得**单独 mount** `@deepseek-ai/dsh-tool-executor-native`；② `tools.execute()` 从「单条调用」改成**批**（`{ calls, agent, signal }` → `{ results, additionalContexts, concluded }`，`calls[].arguments` 是模型产物的**原始 JSON 字符串**）；③ `AgentRegistry` 新增 `static inject = ["sessionProjections"]`，不提供这个服务 `agents` 整个不发布。
      连带修掉的四处夹具缺陷（都不是产品行为）：`tier-smoke` 的「workspace-write 不裁」判据自相矛盾（负向断言里仍要求 exec 类不可见，改完只断言工具面数量）；`verify-client-ui` / `verify-rss-opml` 按**第一代**「点设置」入口找控件（0.2.1 起设置搬进账号菜单），且首启弹窗这一代只有「添加 API Key / 登录」两个动作 + 右上角 ✕（`aria-label=关闭`），按旧文案「继续 / 稍后配置」永远找不到；`verify-issue-13-14` 的 13E 段对着已经 `stopHost` 掉的主宿主发请求（`FATAL: fetch failed`），改成自起一个。**判据**：真机脚本红在「宿主 API 变了」与「夹具假设过期」之间必须先分诊——这次两条都占了。

  - **`0.2.2-rc.2`（第十四档基线，2026-11-11 实测）**：**显式声明，但不是零差异**。`0.2.2-rc.2` 本来就被
    `^0.2.2-rc.1` 覆盖（`>=0.2.2-rc.1 <0.3.0-0`，plain 与 `includePrerelease` 下 `semver.satisfies` 都为真），
    所以加档不改任何插件运行代码。**取证口径要特别说明**：这一档发布时 **npm 上还没有 `0.2.2-rc.2`**
    （`latest` 与 `next` 都仍是 `0.2.2-rc.1`，GitHub release 也没有附件），逐字节比对与真机验收都无法靠
    「装两份 npm 包」完成，于是改为**从 tag 源码自建宿主**：`git checkout dsh-v0.2.2-rc.2` →
    `pnpm install --frozen-lockfile`（pnpm 11.28.5，经 `COREPACK_HOME` 重定向）→ `pnpm build:lib` +
    `pnpm build:web`，再用 `--app-boot` / `--store` / `--dsh` 三个入口把自建产物喂给本仓脚本。
    证据：① **宿主 API 面逐处取证**（源码级 diff，两 tag 线性、rc.1 是 rc.2 的祖先）：判定器
    `packages/boot/app-boot/src/plugin-compatibility.ts`、`dsh-tools` 的 `src/schema.ts`（`defineTool`
    签名与 `DefineToolOptions`）、`dsh-host-webserver` 的整个 `src/` —— **三处 diff 均为空**；
    `defineTool` 仍是 `defineTool<const S, const O>(options): ToolDefinition`，本仓 48 个调用点零适配；
    工具错误分类是**纯增量**（新增 `ToolContextUnavailableError`、审批拒绝的 `ApprovalError` 三元码
    `APPROVAL_REJECTED` / `APPROVAL_CANCELLED` / `APPROVAL_UNAVAILABLE`、取消后的 `AbortError` 归类；
    `errorInfo()` 与 `toolErrorResult()` 的判据一字未动，旧 `throw new Error` 照旧被接受），本仓 107 处
    `throw new Error`、0 处自定义错误类、0 处解析宿主错误分类 ⇒ 行为不变。② **「浮层定位改接口」不命中**：
    上游移除的是 `@deepseek-ai/dsh-client-ui-primitives` 的 `useAnchoredPosition` / `AnchoredPositionOptions`
    与 `Menu.getAnchorRect`（改 `anchorRef` / `anchorPoint` + CSS Anchor Positioning）；本仓 4 个客户端
    bundle 的 `require()` 全量只有 react 三兄弟、零宿主包 import，`useAnchoredPosition` / `getAnchorRect` /
    `anchor-name` / `position-anchor` / `anchorPoint` 在 `client-src` **零命中**（15 处浮层全部自绘定位：
    tty `placePopoverAt`、docker `placeFloating`、loglens `panelPlacement` 三个共用算法 + 12 处就地坐标）。
    ③ **主题令牌 414 → 450**（+36 / 0 删除 / 0 改名；新增的是 `alias-card-*`、`alias-chart-*`、
    `alias-hovercard-bg`、`alias-border-selected` 这类通知/卡片/图表色板），本仓在用的 **45 个 `--dsw-*`
    （587 次引用）全部存活**；快照用 rc.2 宿主重新生成，`--check` 与之逐字一致。⚠️ 这里纠一个易错判据：
    `--check` 是 **`missing` 与 `added` 双向差集都必须为空**才 `exit 0`（`scripts/client-theme-tokens.mjs`
    的 `diffThemeTokens`），**不是子集校验**——不重建快照就会因为 36 个 `added` 而红。
    ④ **真宿主加载**（隔离 `DSH_HOME`，自建 rc.2 宿主）：`dsh plugin add link:<12 个包>` **无需任何豁免、
    无 `incompatible-version`**；启动后 **12 个包全部加载（10 行 `mounted` + `dsh-tty` / `dsh-docker`
    各一行 `agent tools registered`）、0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**；
    `dsh web: http://127.0.0.1:3789/?token=…` 起来后根页面 **200（43270 B）**、
    `GET /api/dsh-docker/targets` **200**、`GET /api/dsh-tty/config` **200**。
    ⑤ **自动化验收**：`live-smoke --bootstrap --strict --render --chrome-arg --no-sandbox --dsh <自建宿主>`
    **23/23 PASS**（18 条 HTTP：授权阶梯 A1–A7b / B1–B6；5 条真浏览器：C1 页面真渲染、C2 本仓 bundle 真加载、
    C3 无未捕获异常、C4 子请求无 4xx/5xx、C5 控制台无插件 error）。⑥ 官方判定器（`getDshRuntimeVersion()`
    自报 `0.2.2-rc.2`）**十四档 × 14 条目全部放行**。
    - ⚠️ **这一档最该带走的不是「零差异」，而是一条会改变验收方式的宿主变更**：rc.2 起可选插件客户端
      bundle 加载失败**不再中止宿主启动**——`packages/client/web/src/boot-client.ts` 新增
      `requiredClientEntryNames` 白名单（只含 7 个内置包），白名单外的 bundle 失活只打一次 `console.warn`，
      应用照常挂载；同时「已启用但未加载」在插件管理里显示为「未运行」。后果是**「页面能打开」不再能
      证明插件加载了**：以后排查「插件没出现」要先看控制台与 `error` / `entryId`，别从「宿主起来了」倒推。
      本轮的 `live-smoke --render` C2/C3/C5 三条正好是这条变更的护栏，已确认本次未踩。
    - **未跑**：`verify-client-ui` / `verify-rss-opml` / `verify-mcp-http` / `verify-mcp-tools` /
      `verify-codegraph-host-contract` / `verify-issue-13-14` 与五个进程内真机脚本（`tier-smoke`、
      `agent-scope`、`agent-integration`、`cg69-real-cordis`、mcp `on-demand`）——本轮改动只涉及兼容性
      声明、主题令牌快照与文档，未动任何插件运行代码；但按第十三档「零差异只对包成立、对使用面不成立」
      的教训，这五条**必须在发版前补跑**，不能沿用旧记录。

  - **`0.2.2-rc.3`（第十五档基线，2026-11-13 实测）**：**纯显式声明、零差异**（`pnpm -r build` 之后
    `lib/` 与 `client.js` 产物零 diff）。`0.2.2-rc.3` 本来就被 `^0.2.2-rc.2` 覆盖（同一个 `0.2.2`
    版本元组，预发布之间不比大小；`semver.satisfies` 在 plain 与 `includePrerelease` 下都为真），
    加档只是把「适配到哪一档就写到哪一档」落全。**取证口径**：这一档 npm 上已经发出（`next` tag，
    2026-11-13T08:05Z），所以 rc.2 直接取**桌面版 `app.asar` 里的 dsh 载荷**（桌面版仍停在 rc.2）、
    rc.3 取本机 npm 全局安装，两边各 339 个宿主包、其中 **337 个两边都有**，逐个比对时先把版本串
    与构建产物里的 CSS Module 类名哈希归一化；rc.3 只多两个包（新增的官方 bundle
    `dsh-deepseek-chat-import` 与 `libreoffice-kit-wasm`，均本仓零引用），rc.2 侧多出的
    `dsh` / `dsh-desktop-host` 是桌面版载荷的打包形状差异。结果：**本仓 import 的宿主包 `lib/` 全部逐字节相同**——`cordis`（含
    `cordis-plugin-loader` / `cosmokit`）/ `dsh-app-boot`（判定器）/ `dsh-tools`（`defineTool`）/
    `dsh-host-webserver` / `dsh-mcp-client` / `dsh-subprocess` / `dsh-subprocess-local` /
    `dsh-settings` / `dsh-storage` / `schemastery`。有真实 `src/` 改动的只有 8 个包，且**一处都不在
    本仓引用面内**：`dsh-client-ui-sidebar` / `-workspace`（槽面**只增**——新增
    `sidebar.session.action`（`hoc`）与 `workspace.picker` Factory + `workspace.picker.directoryFlow`）、
    `dsh-client-ui-directory-picker-browse` / `-native`（把选择器补进第三个 directoryFlow 洞）、
    `dsh-cordis-client-runner`（槽目录同步新增两条，仍 0 删 0 改名）、`dsh-official-bundles`
    （官方 bundle 清单新增 `@deepseek-ai/dsh-deepseek-chat-import`）、`dsh-session-log-export`
    （归档时附件不可读不再整体失败，改为记进 `missing`）、`dsh-tool-cordis`（API 目录补文档）。
    本仓注册的槽只有 `settings.kit.item` / `settings.plugin.item` / `sidebar.right.pane.tab` 三条，
    两档之间逐字节相同；其余约 36 个 `client-ui-*` 的 `lib/client.js` 差异**只有 CSS Module 类名
    前缀**（构建期哈希换了种子，如 `._0K0vAa_cards` → `.k74WwW_cards`，归一化后为空）。
    证据：① `node scripts/check-dsh-peers.mjs --with-app-boot` —— **十五档 × 14 条目全部放行**
    （判定器自报运行时 `0.2.2-rc.3`）。② **真宿主加载**（隔离 `DSH_HOME`，真实 `~/.dsh` 全程只读）：
    从自带 `web` 模板新建 profile、`dsh plugin add link:<11 个可安装包>` **无需任何豁免、无
    `incompatible-version`**；启动后 **11/11 个包全部加载（10 行 `mounted` + `dsh-tty` 的
    `agent tools registered`）、0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**，
    根页面 **200（43290 B；须带 `dsh web` 打印的 `?token=`，裸访问时 401 并提示重开那个 URL）**，
    `GET /api/dsh-docker/targets` 与 `GET /api/dsh-tty/config` 均 **200**，页面模块注册表里列出
    全部 11 个 `@hyzyn/*` bundle。③ 主题令牌 **450 → 450**，`sync-dsh-theme-tokens --check` 与 rc.3
    宿主**逐字一致**——这一档**不需要重建**快照。④ `docs/os-consent-plan.md` 的升级绊线按设计报红，
    逐条复核三条事实后基准更新到 rc.3（五处载体文件里四处与 rc.2 逐字节相同，唯一非逐字节的
    `dsh-client-ui-approval/lib/client.js` 只差 CSS Module 类名前缀），`os-consent-scope.test.ts`
    **27/27 绿**。⑤ 真宿主 + 真浏览器：`node scripts/live-host-smoke.mjs --bootstrap --strict --render --chrome-arg
    --no-sandbox`（一次性 `DSH_HOME` 在 /tmp）**23/23 PASS**——18 条 HTTP（授权阶梯 A/B 两实例、
    路由门控、agent 工具清单、宿主服务的 `client.js`）+ 5 条真浏览器（界面渲染、本仓客户端 bundle
    真加载、无未捕获异常、无 4xx/5xx 子请求、控制台无插件 error）。⑥ 工作区回归：
    `pnpm -r typecheck`（含 client-lint，`--dsw-*` 全部命中 450 个真实令牌）、`pnpm -r build`
    （产物零 diff）、`pnpm test` **229 files / 4188 tests 全过**、`pnpm dsh-peers:check` /
    `pnpm toolchain:check`（15 档 / pin 2 处）/ `aggregate`（幂等）及其余静态闸门全绿。
    ⑦ **十三条真机脚本本轮全跑了一遍（rc.3 宿主，2026-11-13）**，没有 FAIL：进程内五条
    `tier-smoke` **11/11**、`agent-scope` **10/10**、`agent-integration` **9/9**、
    `cg69-real-cordis` **3/3**、mcp `on-demand` **10/10**；自起宿主的四条 `host-contract`
    **42/42**、`indexforce` **5/5**、codegraph `client-ui` **17 PASS / 1 WARN / 0 FAIL**、
    `verify-client-ui --mode full` **17 PASS / 1 WARN / 0 FAIL**；打在线宿主的四条 `rss-opml`
    **9/9**、`mcp-http` **7 PASS / 0 FAIL**、`mcp-tools` **7 PASS / 1 WARN / 0 FAIL**、
    `verify-issue-13-14 --from test` **15 PASS / 2 WARN / 0 FAIL**。五条 WARN 全是环境或脚本分工，
    不是回归：沙箱里 PTY `posix_openpt` 被拒（两条 UI 脚本各计 1 条）、`mcp-tools` 的夹具服务器
    尚未被 agent 回合真调用（该脚本只负责 L1，L2 由那次回合的 `--log` 举证）、`verify-issue-13-14` 的两条
    环境缺口（沿用历次口径）。
    ⚠️ `verify-issue-13-14 --from test` 用的是**真实 `test` profile 的副本**（隔离 `DSH_HOME`，
    真实 `~/.dsh` 五个关键文件逐字节未变），所以它顺带证明了「`test` profile 在 rc.3 上能组合、
    能起、六条插件路由（docker / tty / codegraph / mcp / env / prompt）都能答」。
    ⑧ **在真实的 `test` profile（127.0.0.1:3082，未重启）上补跑**：`verify-client-ui --mode full`
    **18 PASS / 0 WARN / 0 FAIL**（9 个插件的配置卡片全渲染、命令面板往返、终端 xterm 起来且无
    `posix_openpt` 限制——隔离宿主上那条 WARN 在真机上不存在）；`verify-rss-opml` 暴露了脚本自己的
    一个前置假设——它要求宿主**有存储的订阅源**，而 3082 的 `sources: []`（digest 走内置源）让 O1
    **无从核对**，旧判据记 FAIL。已改成 WARN（「点了导出却没有文件下来」仍是 FAIL），复跑
    **7 PASS / 1 WARN / 0 FAIL**，并在 `docs/agent-real-test.md` 第 6 条补上这条例；缺陷本身入 `rss` 台账（`rss D01`，2026-11-14 建台账）。
    - **仍未跑**：`mcp-tool-budget` 与 `disclosure-report` 这两条**只读报告**（不是回归闸门；
    本轮在一次性空 profile 上跑过，前者报 0 条已启用行——空 profile 本来就没有 MCP 服务器配置，
    与「55 个工具」那条历史记录的差别是配置而非回归）。

  - **`0.2.2-rc.4`（第十六档基线，2026-11-18 实测）**：**引用面零差异的显式声明**（`pnpm -r build`
    之后 `lib/` 与 `client.js` 产物零 diff）。`0.2.2-rc.4` 本来就被 `^0.2.2-rc.3` 覆盖（同一个
    `0.2.2` 版本元组，预发布之间不比大小；`semver.satisfies` 在 plain 与 `includePrerelease`
    下都为真），加档只是把「适配到哪一档就写到哪一档」落全。**取证口径**：rc.3 取**桌面版自带
    的那份 `app.asar` 载荷**（桌面版仍停在 rc.3），rc.4 取本机 npm 全局安装；两边各 338 / 339 个
    宿主包、其中 **336 个两边都有**，逐文件比对时先把版本串、构建期 CSS Module 类名哈希
    （含 `.\34 ` 这类转义前缀）与 `dsh-client-modules` 里的 commit 串归一化；rc.3 侧多出的
    `dsh` / `dsh-desktop-host` 是桌面版载荷的打包形状差异，rc.4 侧多出的
    `libreoffice-kit` / `-darwin-arm64` / `-wasm` 是 npm 发布面的平台包（桌面版没带），均本仓零引用。
    结果：**本仓 import 的宿主包 `lib/` 全部逐字节相同**——`cordis`（含 `cordis-plugin-loader` /
    `cosmokit`）/ `dsh-app-boot`（判定器，227100 B）/ `dsh-tools`（`defineTool`）/
    `dsh-host-webserver` / `dsh-mcp-client` / `dsh-subprocess` / `dsh-subprocess-local` /
    `dsh-settings` / `dsh-storage` / `schemastery`；**槽面与官方 bundle 清单这一档一条都没动**——
    `dsh-cordis-client-runner`（槽目录）、`dsh-client-ui-slots`、`dsh-official-bundles`、
    `dsh-web-frontend` 的 `lib/` 同样逐字节相同，本仓注册的三条槽
    （`settings.kit.item` / `settings.plugin.item` / `sidebar.right.pane.tab`）不受影响。
    真实改动只有三处，**一处都不落在本仓引用面内**：① `dsh-llm` 的错误码表新增
    `CONTENT_REFUSED`（纯增量），`dsh-llm-deepseek` 随之给 `refusal` 停止原因加了
    `refusal(details)` 分支（把提供方给的 explanation 透出）——`dsh-llm` 在本仓 `src` 里**零导入**，
    只在注释里被引用；② `dsh-experimental-liveshare` 起子进程时多注入 `workerNodeModeEnv`；
    ③ `dsh-experimental-inspector` 的 DevTools 分块整包换版。其余约 93 个 `client-ui-*` 与少数内联包
    （`dsh-tmux-context` / `dsh-repeat-tool-reminder` / `dsh-session-persistence-jsonl` 等把
    `dsh-llm` 错误码表打进产物的包）的差异，归一化后**只剩上面 ① 那一行枚举与 CSS Module
    类名前缀**；`dsh-client-modules` 只差 commit 串（`6b729fe` → `70005a5`）。`@deepseek-ai/dsh` 的
    依赖集合 **91 → 91**（0 增 0 删），运行时依赖 `cordis` 4.1.0 / `schemastery` 3.19.0 /
    `cosmokit` 1.9.0 与上一档同版本且 `lib/` 逐字节相同，`engines.node` 仍是 `>=24.9.0`。
    主题令牌 **450 → 450**，`sync-dsh-theme-tokens --check` 与 rc.4 宿主**逐字一致**——这一档
    **不需要重建**快照。
    证据：① `node scripts/check-dsh-peers.mjs --with-app-boot` —— **十六档 × 14 条目全部放行**
    （判定器自报运行时 `0.2.2-rc.4`）。② **真宿主加载**（隔离 `DSH_HOME` = 一次性 `/tmp` 目录，
    真实 `~/.dsh` 全程只读、三个关键文件 mtime 未变）：从自带 `web` 模板新建 profile、
    `dsh plugin add link:<11 个可安装包>` **无需任何豁免、无 `incompatible-version`**；启动后
    **11/11 个包全部加载（10 行 `mounted` + `dsh-tty` / `dsh-docker` 各一行
    `agent tools registered`）、0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**，
    根页面 **200（43290 B；须带 `dsh web` 打印的 `?token=`，裸访问 401）**，boot graph 里列出
    **全部 11 个 `@hyzyn/*` bundle**，`GET /api/dsh-docker/targets`（72 B）与
    `GET /api/dsh-tty/config`（914 B）、`/api/dsh-rss/config`（1906 B）、`/api/dsh-codegraph/status`
    均 **200**（其余四条路由在该空 profile 上要授权，401 是预期——`verify-client-ui` 与
    `verify-rss-opml` 在真 token 会话里把它们逐条验过）。③ `docs/os-consent-plan.md` 的升级绊线
    按设计报红，逐条复核三条事实后基准更新到 rc.4（五处载体文件里四处与 rc.3 逐字节相同，
    唯一非逐字节的 `dsh-client-ui-approval/lib/client.js` 仍只差 CSS Module 类名前缀，归一化后相等），
    `os-consent-scope.test.ts` **27/27 绿**。④ 真宿主 + 真浏览器：`live-host-smoke --bootstrap
    --strict --render --chrome-arg --no-sandbox`（`DSH_HOME` 指向仓内 `.smoke/`，不碰 `~/.dsh`）
    **23/23 PASS**——18 条 HTTP（授权阶梯 A/B 两实例、路由门控、agent 工具清单、宿主服务的
    `client.js`）+ 5 条真浏览器（界面渲染、本仓客户端 bundle 真加载、无未捕获异常、无 4xx/5xx
    子请求、控制台无插件 error）。⑤ **十二条真机脚本本轮全跑（rc.4 宿主，2026-11-18），0 FAIL**：
    进程内五条 `tier-smoke` **11/11**、`agent-scope` **10/10**、`agent-integration` **9/9**、
    `cg69-real-cordis` **3/3**、mcp `on-demand` **10/10**；自起宿主四条 `host-contract` **42/42**、
    `indexforce` **5/5**、codegraph `client-ui` **18 PASS / 1 WARN / 0 FAIL**；在线宿主五条
    （自起一次性隔离宿主，端口 63448 现选）`verify-client-ui --mode full` **17 PASS / 1 WARN /
    0 FAIL**、`rss-opml` **9/9**、`mcp-http` **7/7**、`mcp-tools` **7 PASS / 1 WARN / 0 FAIL**、
    `mcp-tool-budget` 与 `disclosure-report` 两条只读报告正常出数（0 条 MCP 行 / 公告 8 段
    1181 字符 0 段超预算）。WARN 全是环境或脚本分工，不是回归：沙箱里 PTY `posix_openpt` 被拒
    （两条 UI 脚本各计 1 条）、`mcp-tools` 的夹具服务器尚未被 agent 回合真调用（该脚本只负责 L1）。
    ⑥ 工作区回归：`pnpm -r typecheck`（含 client-lint，`--dsw-*` 全部命中 450 个真实令牌）、
    `pnpm -r build`（产物零 diff）、`pnpm test` **235 files / 4270 passed / 1 skipped 全过**（这一档收尾时的
    最终数字；此前记的 233 / 4242 是中间态，后续两笔修复各带了自己的用例）、
    `pnpm dsh-peers:check` / `pnpm toolchain:check`（16 档 / pin 2 处）/ `aggregate` 幂等
    （两次产出逐字节相同；`aggregate:check` 在「聚合层已入库」的基线上 exit=0）及其余 16 道
    静态闸门（artifacts / publishable / package-contents / flake / dsh-home / prompt-sections /
    kit-pins / doc-links / test-collection / engines / issue-forms / i18n / no-public-ip /
    internal-ids / readme-facts / readme-structure）全绿。
    ⑦ **本轮修掉一条与本档无关的既有脚本缺陷**：`verify-client-ui` 的 UI10 仍按老口径找
    `placeholder` 含「全局搜索」的输入框，而 search 的侧栏入口在 `6f92d23af`（2026-11-14，
    kit 家族入口落进宿主面板导航）已改成 `<button data-dsh-global-search-entry>`——**那条断言
    从 11-14 起在任何新宿主上都恒红**（rc.3 档的那次验收早于它，所以当时没暴露）。现改为
    「先按稳定标记找按钮、找不到才退回老输入框口径」，两种形状都真的点一下。变异验证：
    把选择器改回过期形式，UI10 立刻变红且在 `stage: 'trigger'`，报出的信息与现象一致。
    ⑧ **补跑此前因环境限制跳过的 `verify-issue-13-14`**（2026-11-18 晚）：上一轮它因沙箱
    不允许在 `$HOME` 下建目录而跳过，本轮权限放开后重跑 `--from test`，**15 PASS / 2 WARN /
    0 FAIL**（脚本自证「隔离 home 已删、真实 `~/.dsh` 关键文件逐字节未变」）。两条 WARN 是
    13.9a / 13.9b（loglens 的 `/config` 不回传 URL 里的 `user:pass`）——该 profile 没装
    loglens，脚本按设计记 WARN 并写明「用装了 loglens 的 profile 重跑可覆盖」，不是回归。
    - **仍未跑**：本期没有新增「已知会红」的项。
    ⑨ **发布前的两笔修复**（都与本档适配无关，但同一次真机验收里挖出来的，各自带守卫）：
    · `fix(real-test)` 6716c8298 —— `verify-mcp-tools` 收尾写回**丢掉了 `disabled` 行状态**，
      会把宿主上一行「已停用」的 MCP 服务器静默重新启用。三处都不报（写回 200 / 条数分毫不差 /
      宿主照常启动），抓到它的是「真实配置逐字节未变」这条自证：真实 `~/.dsh/cordis.patch.yml`
      少了正好 **21 字节** = 一行 `      disabled: true`（6 空格 + 14 字符 + 换行）。判据抽成
      `scripts/lib/mcp-restore.mjs` 的纯函数，收尾判定改成**逐条同形**（id / serverName /
      disabled）而不是数条数；`scripts/test/mcp-restore.test.ts` **9/9**，含两组反例。
    · `test(real-test)` 591a562e6 —— UI2 / UI8 / UI9 的覆盖面。UI2 原判据是
      `ours.length >= 9`，而本仓当时有 **11 个**客户端半体（阈值落后于实际，两个包没加载也能过）；
      现在期望集取自宿主自己下发的 `globalThis.__DSH_BOOT__.entries`（现算，不写死个数），
      两边归一成 `dsh-<短名>` 再比。UI8 补上此前漏掉的 **loglens**（它 `plugins.row.config` /
      `plugins.bundle.config` 都注册），并在量之前**先展开折叠态卡片**——loglens 的卡片默认
      收起时只有 21 字符 / 2 个控件，会撞上「文本 > 40 且有控件」那条判据，那不是缺陷、是形态差异。
      明确**不加** `search`（不注册任何插件行）与 `kit-settings`（注册的是 `settings.section`，
      由 UI12 覆盖）。真机 **19 PASS / 0 WARN / 0 FAIL**（比改前多 1 条 = 新增的 loglens）；
      变异验证两条：期望集里塞一个不存在的包 → UI2 立刻红；去掉「展开卡片」→ loglens 红在
      「21 字符 / 2 个控件」、UI9 同时红在 8/9。
    ⑩ **发版落地**（`v0.1.87`，2026-11-18 22:35Z 起）：12 个插件 patch + `@hyzyn/dsh-all` 0.1.87 +
    根 `@hyzyn/dsh-plugin-kit` 0.1.81；`@hyzyn/dsh-kit` **不 bump**（本轮没改它的 `src` / `lib`）。
    **发布前发现并修掉一个会退功能的坑**：分支从 `ba7c8f569` 分出、不含 `main` 上的 `817dd9ba6`
    （mcp「重连」按钮），直接从它发版会把那 284 行功能从 registry 退回——`pnpm release:preflight`
    **查不出来**，因为它比的是本 worktree 而非 `main`。先 `git rebase main` 再发，产物核验
    100923 字节（含重连）。回查：**13/13 个包在 registry 上**（`latest` / `next` 均指向新版本，
    peer 尾部一律 `^0.2.2-rc.4`）。CI 的 Release job 有两条 `::warning::` 说 rss / codegraph /
    dsh-all「窗口内未核实」——按 `RELEASING.md` § 高频症状**没有删 tag 重跑**，直查权威源后三条
    全部已发布，属回查窗口读到陈旧副本。

  - **`0.2.2-rc.5`（第十七档基线，2026-11-24 实测）**：**引用面零差异的显式声明**（`pnpm -r build`
    之后 `lib/` 与 `client.js` 产物零 diff）。`0.2.2-rc.5` 本来就被 `^0.2.2-rc.4` 覆盖（同一个
    `0.2.2` 版本元组，预发布之间不比大小；`semver.satisfies` 在 plain 与 `includePrerelease`
    下都为真），加档只是把「适配到哪一档就写到哪一档」落全。**取证口径**：两边**都用 npm 装**
    ——rc.4 用 `--registry=https://registry.npmjs.org` 装到一次性临时目录（公司私服对个别
    tarball 返 500，换公网源才装全），rc.5 取本机全局安装。两边各 **339** 个宿主包、集合
    **完全一致**；逐文件比对 **17963 个文件**（先归一化版本串、构建期 CSS Module 类名哈希与
    `dsh-client-modules` 里的 commit 串），有实质差异的**只有 55 个文件、全在 6 个包的 web 搜索面上**。
    结果：**本仓 import 的宿主包 `lib/` 全部逐字节相同**——`cordis`（含 `cordis-plugin-loader` /
    `cosmokit`）/ `dsh-app-boot`（判定器）/ `dsh-tools`（`defineTool`）/ `dsh-host-webserver` /
    `dsh-mcp-client` / `dsh-subprocess` / `dsh-subprocess-local` / `dsh-settings` / `dsh-storage` /
    `schemastery`；`dsh` CLI 自己的 `lib/`（26 个文件）同样逐字节相同；**槽面与官方 bundle 清单
    这一档一条都没动**——`dsh-cordis-client-runner` 的 `lib/client.js`（385543 B）逐字节相同、
    点分槽名 122 → 122（0 增 0 删 0 改名），`dsh-official-bundles`、`dsh-client-ui-theme`
    （450 个令牌）的 `lib/` 同样逐字节相同，本仓注册的三条槽（`settings.kit.item` /
    `settings.plugin.item` / `sidebar.right.pane.tab`）不受影响。
    真实改动集中在**网页搜索的 provider 选择**：`dsh-web` 的 `WebSearchRequest` 多一个可选的
    `llmProvider`（未显式配置搜索 provider 时按模型请求的路由选——DeepSeek 路由用旧版
    Messages 搜索 `deepseek-official`、其余用 `deepseek-search-api`），`dsh-tool-web` /
    `dsh-web-search-deepseek`（请求带 `llmProvider`，`web_search_result` 自身带 `snippet` 时优先用它）/
    `dsh-web-deepseek-api` / `dsh-client-ui-settings-web-search`（新增 `searchAutoHint` 文案）随之调整，
    `dsh-base/cordis.patch.yml` 删掉写死的 `searchProvider: deepseek-search-api`。**这些一处都不落在
    本仓引用面内**：`ctx.web` / `searchProvider` / `fetchProvider` / `dsh-web` 的搜索接缝在全仓
    `src` 与 `client-src` 里**零引用**（`tty` 的 `listProviders` 是 `dsh-llm` 的 provider 目录，
    与 `dsh-web` 的检索 provider 是两回事）。`dsh-api-remotes/lib/client.js` 只差一处内嵌的
    `sourceLocation` **行号**（`152` → `174`，token 级比对 221007 个 token 里仅此 1 处），
    `dsh-tool-cordis` 的 API 目录差的是同一条 `WebSearchRequest` 声明；其余差异全部是这些包的
    `.map` / `src/` 同步产物与 README 文案。`@deepseek-ai/dsh` 的依赖集合 **91 → 91**（0 增 0 删），
    运行时依赖 `cordis` 4.1.0 / `schemastery` 3.19.0 / `cosmokit` 1.9.0 / `cordis-plugin-loader` 1.1.0
    与上一档同版本且 `lib/` 逐字节相同，`engines.node` 仍是 `>=24.9.0`。主题令牌 **450 → 450**，
    `sync-dsh-theme-tokens --check` 与 rc.5 宿主**逐字一致**——这一档**不需要重建**快照。
    证据：① `node scripts/check-dsh-peers.mjs --with-app-boot` —— **十七档 × 14 条目全部放行**
    （判定器自报运行时 `0.2.2-rc.5`）。② **真宿主加载**（隔离 `DSH_HOME` = 一次性 `/tmp` 目录，
    真实 `~/.dsh` 的两个补丁文件 md5 全程未变）：从自带 `web` 模板新建 profile、
    `dsh plugin add link:<11 个可安装包>` **无需任何豁免、无 `incompatible-version`**；启动后
    **11/11 个包全部加载（10 行 `mounted`——`dsh-tty` 走的是下一类——+ `dsh-tty` / `dsh-docker` 各一行 `agent tools registered`）、
    0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**，根页面 **200（43290 B；
    须带 `dsh web` 打印的 `?token=`，裸访问 303 → 401）**，boot graph 里列出**全部 11 个
    `@hyzyn/*` bundle**，`GET /api/dsh-docker/targets`（24 B）、`/api/dsh-tty/config`（878 B）、
    `/api/dsh-rss/config`（1859 B）均 **200**；`/api/dsh-codegraph/status` **500** 且响应体写明
    `spawn codegraph ENOENT`——本机没装 `codegraph` CLI，属环境而非回归（启动日志同样明确报了这一句）。
    ③ `docs/os-consent-plan.md` 的升级绊线按设计报红，复核三条事实后基准更新到 rc.5
    （五处载体文件与 rc.4 **五处全部逐字节相同**，历次复核里第一次一个字节都没动），
    `os-consent-scope.test.ts` **27/27 绿**。④ 真宿主 + 真浏览器：`live-host-smoke --bootstrap
    --strict --render --chrome-arg --no-sandbox`（`DSH_HOME` 指向一次性 `/tmp` 目录，不碰 `~/.dsh`）
    **23/23 PASS**——18 条 HTTP（授权阶梯 A/B 两实例、路由门控、agent 工具清单、宿主服务的
    `client.js`）+ 5 条真浏览器（界面渲染、本仓客户端 bundle 真加载、无未捕获异常、无 4xx/5xx
    子请求、控制台无插件 error）。
    ⑤ 工作区回归：`pnpm -r typecheck` / `pnpm -r build`（产物零 diff）/ `pnpm test`
    （235 files / 4271 passed）/ `pnpm dsh-peers:check --with-app-boot`（十七档）/
    `pnpm toolchain:check`（17 档 / pin 2 处）/ `aggregate` 幂等及其余 17 道静态闸门全绿。
    ⑥ **十二条真机脚本本轮全跑（rc.5 宿主，2026-11-24），0 FAIL**：进程内六条 `tier-smoke`
    **11/11**、codegraph `agent-scope` **10/10**、`agent-integration` **9/9**、
    `cg69-real-cordis` **3/3**、mcp `on-demand` **10/10**、mcp `restart` **12/12**；
    自起宿主三条 codegraph `host-contract` **42/42**、`indexforce` **5/5**、
    `client-ui` **18 PASS / 1 WARN / 0 FAIL**；在线宿主六条（自起一次性隔离宿主，端口 6391）
    `verify-client-ui --mode full` **18 PASS / 1 WARN / 0 FAIL**、`rss-opml` **9/9**、
    `mcp-http` **7/7**、`mcp-tools` **7 PASS / 1 WARN / 0 FAIL**、
    `mcp-tool-budget` 与 `disclosure-report` 两条只读报告正常出数（0 条 MCP 行 / 公告 8 段
    1181 字符 0 段超预算）；`verify-issue-13-14 --from test` **15 PASS / 2 WARN / 0 FAIL**
    （自证真实 `~/.dsh` 关键文件逐字节未变）。WARN 全是环境限制：沙箱里 PTY `posix_openpt`
    被拒（两条 UI 脚本各计 1 条）、`mcp-tools` 的夹具服务器尚未被 agent 回合真调用（该脚本只负责 L1）。
    ⑦ **`tty integration` 只跑到第 24 项**（前 23 项全过）：`[24] 跨窗口共享持久会话` 需要真
    tmux，本机未装（`which tmux` 为空），按 tty README「本机/远程未安装 tmux 时持久 spawn 自动
    落回普通会话」属**环境缺件**，不是回归。同一脚本第一次跑时连 `[1] 全链路` 都崩，原因是沙箱
    拒绝 `posix_openpt`；放开权限后 23 项全过，正好把这两类环境限制分开。
    ⑧ **一处必须记着的取证坑**：`verify-mcp-tools.mjs` 只认 `--host`（默认 `127.0.0.1:3082`），
    不认 `--url`——传错参数会**静默回落到默认端口**，而那个端口上跑的是用户自己的宿主。本轮就
    这样把真实 `~/.dsh/cordis.patch.yml` 清空了一次（M3 的 `clearAll` 生效），随后用最新备份
    恢复、并复核恢复后的 5 条服务器与运行中宿主报告的 `externalServers` 一致。教训：**给真机
    脚本传参前先确认它读的是哪个 flag**；「脚本没报错」不等于「它打的是隔离宿主」。

  - **`0.3.0-alpha.1`（第十八档基线，2026-12-12 实测）**：**修边界，且是一次真换档**——
    `0.3.0-alpha.1` 落在 `^0.2.2-rc.5` 展开的 `>=0.2.2-rc.5 <0.3.0-0` 之外。边界性证据不是推理：
    本机真实 profile 里的**已发布版本**在 `0.3.0-alpha.1` 上被逐条跳过，日志原文
    `skipping profile bundle … incompatible with dsh 0.3.0-alpha.1`。逐条判据与取证口径写在
    `scripts/check-dsh-peers.mjs` 头部的第十八档条目（这里只记**这一档在本仓落成了什么**）。

    **① 真正会静默退化的那一处（本轮唯一的运行代码修复）**：宿主 `dsh-tools` 把
    `schemas(scope?)` 整个删掉、换成 `getAll(scope?)`。本仓 4 处消费——`kit` 的只读档工具裁剪、
    `mcp` 的按需加载、`mcp` 的 `registeredToolCounts`（`/restart` 的 `connection` 判据）、`search`
    的 MCP 工具通道——只认旧名字就会**静默变空**（不报错，单测夹具只实现 `schemas` 所以全绿）。
    实测:在 `0.3.0-alpha.1` 真运行时上 `verify-mcp-restart` 的第 8 条断言报
    `connection=pending toolCount=0`（工具明明已回到注册表），修完 `12/12`。
    判据收进 `@hyzyn/dsh-kit` 的 `tools-compat`（`canListTools` / `listRegisteredTools`，    优先旧名字），新增 `packages/kit/test/tools-compat.test.ts`（8 条：三种宿主形态 + 抛错边界 +
    优先旧名字）。`packages/kit` 因此 bump **0.8.1 → 0.8.2**，11 处钉子（10 个包 + 模板）跟齐。

    **② 执行器拆 root registry**：`ToolRuntime` 不再自带 root，没挂 `dsh-tool-registry-native`
    时 `tools.get/getAll/execute` 一律抛 `ToolRegistryUnavailableError`；旧包
    `dsh-tool-executor-native` / `-ptc` 在该档整个不在。真机脚本侧收敛成
    `launchFirstRuntime` / `mountToolRegistry`（`scripts/lib/live-harness.mjs`）。

    **③ 主题与槽**：令牌 **450 → 453**（+3 / 0 删除，快照已重建，本仓在用的 54 个 `--dsw-*`
    一个都没少）；客户端槽 **116 → 149**（+35 / −2 / 0 改名），本仓注册的 6 条全部存活；
    可选插件 bundle 加载失败**仍然只是 warn**（白名单 7 → 8，判定函数逐字节相同）。
    客户端半体**零改动**。

    **④ 实测证据**：官方判定器（自报 `0.3.0-alpha.1`）**十八档 × 14 条目全放行**；隔离
    `DSH_HOME` 起真宿主 + 11 个 `link:` 包 → **11/11 加载（10 `mounted` + 2 `agent tools
    registered`）、0 `skipping`、0 `disabling`**，`dsh plugin add` 无需豁免；
    `live-host-smoke --bootstrap --strict` **18/18 PASS**；进程内脚本 `verify-mcp-restart`
    **12/12**、`verify-mcp-on-demand` **10/10**。**⑥ 源码兼容**：把工作区 `link:` 到该档 runtime
    之后 `pnpm -r typecheck` **13/13 个包全绿**（类型来源换成 `0.3.0-alpha.1` 的 d.ts，
    `cordis` / `dsh-tools` / `dsh-mcp-client` 这几个改动最大的包的导出面都还吃得下）。

    **⑤ 欠账（测试夹具，不影响插件运行）**：另 4 个进程内脚本的「最小 root」还没补完该档新增的
    服务链，实跑未绿——`verify-cg69-real-cordis` **2/3**、`verify-codegraph-agent-integration`
    **8/9**（`多 agent 在同一项目各自挂上: agent1=1 agent2=0`）、`verify-codegraph-agent-scope`
    **2/4**（两 scope 均空 + `reading 'get'`）、`verify-tier-restrict` **4/5**（首个失败
    `root.sessions.create is not a function`——`SessionStore` 搬进 `dsh-session-store` 且服务面收窄）。
    这四个脚本**不进 CI**（`pnpm verify:list` 只列不跑），缺口已按脚本逐条记在本条目里。
  - **`0.3.0-rc.1`（第十九档基线，2026-12-13 实测）**：**显式声明，引用面零差异**——`0.3.0-rc.1` 本来就被
    `^0.3.0-alpha.1` 覆盖（同一个 `0.3.0` 版本元组，预发布之间不比大小），加档只是把「适配到哪一档就写到
    哪一档」落全。逐文件比对（alpha.1 装到一次性临时目录，rc.1 取本机 npm 全局）：宿主包集合一致、
    本仓 import 的 18 个宿主包 `lib/` **全部逐字节相同**（含判定器 `dsh-app-boot` 与判定所依赖的
    `dsh-tools` / `dsh-mcp-client`），运行时依赖区间与 `engines.node` 也与 alpha.1 相同。三处真实差异
    都不在引用面内：客户端槽 **149 → 150**（新增 `conversation.session.panel.activity.item.actions`，
    本仓注册的 6 条宿主槽全存活）、官方 bundle 清单里 `dsh-cua-bundle` / `auto-review` 的归类、
    `dsh-client-modules` 的 commit 串。主题令牌 **453 → 453**，快照只用 rc.1 宿主重新生成（只换元数据）。
    实测：官方判定器（自报 `0.3.0-rc.1`）**十九档 × 14 条目全放行**；隔离 `DSH_HOME` 起 rc.1 真宿主 +
    11 个 `link:` 包 → **11/11 加载、0 `skipping`、0 `disabling`**，`dsh plugin add` 无需豁免，根页面
    200（52923 B）且 docker / tty / rss 三个插件 API 均 200；`live-host-smoke --bootstrap --strict`
    （`--dsh` 指向 rc.1）**18/18 PASS**；进程内 `verify-mcp-restart` **12/12**、`verify-mcp-on-demand`
    **10/10**；工作区 link 到该档后 `pnpm -r typecheck` **13/13 包全绿**。第十八档记下的 4 个脚本夹具债
    这一档同样未修（同一套最小 root 的服务链缺口，与宿主版本无关）。

- **`0.3.0-rc.5`（第二十三档基线，2026-12-23 实测）**：**显式声明，引用面零差异**——`0.3.0-rc.5` 本来就被
  `^0.3.0-rc.4` 覆盖（同一个 `0.3.0` 版本元组，预发布之间不比大小），加档只是把「适配到哪一档就写到
  哪一档」落全。取证口径：rc.4 与 rc.5 都从 npm 装到一次性临时目录逐文件比对；宿主 `@deepseek-ai`
  包集合 **389 → 389**（0 增 0 删）、`@deepseek-ai/dsh` 的依赖集合 **98 → 98**、`engines.node` 仍为
  `^24.22.3 || >=26.13.1`；378 个 `dsh-*` 宿主包统一由 `0.3.0-rc.4` 升到 `0.3.0-rc.5`，`cordis` 4.2.1 /
  `cordis-plugin-loader` 1.2.1 / `cordis-plugin-include` 1.2.1 / `cordis-plugin-timer` 1.3.1 /
  `cordis-plugin-group` 1.2.1 / `schemastery` 3.20.1 / `cosmokit` 1.10.1 保持原位。本仓引用面：
    · 本仓 package.json / 源码 import 的 20 个宿主包 `lib/` 全部逐字节相同（含判定器 `dsh-app-boot`、
      `dsh-tools`、`dsh-mcp-client`、`dsh-user-approval`、`dsh-client-ui-theme`、`dsh-client-locale`、
      `dsh-host-webserver`、`dsh-settings`、`dsh-credentials` / `-local`、`dsh-sandbox`、`dsh-launch-environment`、
      `dsh-headless`、`dsh-session-query`、`dsh-base`、`dsh-scope`、`dsh-subprocess` / `-local`、
      `dsh-system-prompt`、`dsh-web-app` 等）。
    · 原始字节比对（不含 `package.json` / `.md` / `.map`）共 10 个包有差异：其中 5 个只差版本串
      （`dsh-exec-host` / `dsh-timeline` / `dsh-client-ui-connectors` / `dsh-client-ui-settings-account` /
      `dsh-client-ui-settings-general`）；另 5 个有非版本串差异，且全部在本仓引用面之外：
      `dsh-tool-pwsh` 把内置 `pwsh` 的 `description` 改成执行 / 回放 schema 可选、模型参数包装层仍必填
      （与 rc.4 的 `dsh-tool-bash` 同形态）；`dsh-client-ui-tool` 的 `terminal-card-model` 按 `meta.cwd`
      把一次性 `pwsh` 也识别为 one-shot shell，并把 `isSpilledShellCall` 改名 `isStatuslessShellCall`、
      对超时转后台任务的 `PROMOTED_MARKER` 走无退出码路径；`dsh-cua-macos` 换原生 helper 的 bundle hash
      （`cua-helper.json` 版本 / commit / buildKey 更新）；`dsh-client-modules` 仅内嵌 commit 串
      （`63fc956` → `2166715`）；`dsh-client-ui-sidebar` 仅内嵌版本与 commit 串
      （`0.3.0-rc.4-63fc956` → `0.3.0-rc.5-2166715`）。本仓不注册 `bash` / `pwsh` 工具、
      不 import `dsh-client-ui-tool` / `dsh-cua-macos` / `dsh-client-modules` / `dsh-client-ui-sidebar`，
      不消费 `presentCall` / 工具参数 `required`。
    · 客户端槽：所有宿主 `client.js` 抽出的槽名集合 **164 → 164**（0 新增 / 0 删除 / 0 改名），
      `dsh-cordis-client-runner/lib/client.js` 与 `dsh-client-ui-slots` 逐字节相同；本仓注册的 6 条宿主槽
      `main` / `sidebar.panellist` / `sidebar.right.pane.tab` / `settings.section` / `plugins.bundle.config` /
      `plugins.row.config` 全部存活。
    · 主题令牌 **453 → 453**（`dsh-client-ui-theme/lib/client.js` 逐字节相同）；快照用 rc.5 宿主重新生成，
      只换 `dshVersion` / `generatedAt` 两个元数据位。
  实测：官方判定器（自报 `0.3.0-rc.5`）**二十三档 × 14 条目全放行**；隔离 `DSH_HOME` 起 rc.5 真宿主 +
  11 个 `link:` 包 → **11/11 加载**（10 行 `mounted` + `dsh-tty` / `dsh-docker` 的 `agent tools registered`；
  0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`），`dsh plugin add` 无需豁免，
  根页面 200（54822 B）且 docker / tty / rss 三个插件 API 均 200；`live-host-smoke --bootstrap --strict --render`
  （PATH 上的 `dsh` 为 0.3.0-rc.5）**23/23 PASS**；进程内 `verify-mcp-restart` **12/12**、
  `verify-mcp-on-demand` **10/10**；`pnpm -r build` / `pnpm -r typecheck` 13/13 包全绿、`pnpm test`
  **4511 passed / 1 skipped（4512；`skill-references` 在无 `.dsh/skills` 的工作树按条件跳过）**；
  `dsh-peers:check`（静态 14 条 + rc.5 官方判定器）/ `toolchain:check` / `kit-pins:check` /
  `dsh-home:check` / `artifacts:check` / `package-contents:check` / 文档与标识闸门全绿。
  `readme-facts:check` 链入 `check-readme-cohorts.mjs`（4 处 README cohort 声明守卫，7 组自检夹具 + 8 条单测，本档新增）。
  第十八档记下的 4 个脚本夹具债仍属未修的夹具问题（同一套最小 root 的服务链缺口，与宿主版本无关）。
- **`0.3.0-rc.4`（第二十二档基线，2026-12-17 实测）**：**显式声明，引用面零差异**——`0.3.0-rc.4` 本来就被
  `^0.3.0-rc.3` 覆盖（同一个 `0.3.0` 版本元组，预发布之间不比大小），加档只是把「适配到哪一档就写到
  哪一档」落全。取证口径：rc.3 取 npm 安装树、rc.4 取本机 pnpm 全局 store 的完整闭包逐文件比对；宿主
  `@deepseek-ai` 包集合 **389 → 389**（0 增 0 删）、`@deepseek-ai/dsh` 的依赖集合 **98 → 98**、
  `engines.node` 仍为 `^24.22.3 || >=26.13.1`；378 个 `dsh-*` 宿主包统一由 `0.3.0-rc.3` 升到
  `0.3.0-rc.4`，`cordis` 4.2.1 / `cordis-plugin-loader` 1.2.1 / `cordis-plugin-include` 1.2.1 /
  `cordis-plugin-timer` 1.3.1 / `schemastery` 3.20.1 / `cosmokit` 1.10.1 保持原位，`cordis-plugin-group`
  仅因 npm 树解析到 1.2.1、pnpm 树解析到 1.2.0 而版本号不同、源码逐字节相同。本仓引用面：
    · 本仓 package.json / 源码 import 的 20 个宿主包 `lib/` 全部逐字节相同（含判定器 `dsh-app-boot`、
      `dsh-tools`、`dsh-mcp-client`、`dsh-user-approval`、`dsh-client-ui-theme`、`dsh-client-locale`、
      `dsh-host-webserver`、`dsh-settings`、`dsh-credentials` / `-local`、`dsh-sandbox`、`dsh-launch-environment`、
      `dsh-headless`、`dsh-session-query`、`dsh-base`、`dsh-scope`、`dsh-subprocess` / `-local`、
      `dsh-system-prompt`、`dsh-web-app` 等）。
    · 有真实 `lib/` 差异的只有 2 个包，且均在本仓引用面之外：`dsh-tool-bash` 把内置 `bash` 工具的
      `description` 从执行 / 回放 schema 的必填位移到模型参数包装层（执行、`validateCommandArgs`、
      `presentBashCall` 容忍省略 description，模型参数外层仍要求 `description` + `command`），
      `dsh-client-ui-tool` 的 `terminal-card-model` 配合按 `meta.cwd` 识别无 description 的一次性 bash；
      本仓不注册 `bash` 工具、不 import `dsh-client-ui-tool`、不消费 `presentCall` / 工具参数 `required`。
    · 客户端槽声明无增删（全部宿主 `client.js` 抽取 `renderSlot` / `renderFactorySlot` 槽名 **165 → 165**，
      0 新增 / 0 删除 / 0 改名）；本仓注册的 6 条宿主槽 `main` / `sidebar.panellist` / `sidebar.right.pane.tab` /
      `settings.section` / `plugins.bundle.config` / `plugins.row.config` 所在宿主包逐字节相同、真机渲染全存活。
    · 主题令牌 **453 → 453**（`dsh-client-ui-theme/lib/client.js` 逐字节相同）；快照用 rc.4 宿主重新生成，
      只换 `dshVersion` / `generatedAt` 两个元数据位。
  实测：官方判定器（自报 `0.3.0-rc.4`）**二十二档 × 14 条目全放行**；隔离 `DSH_HOME` 起 rc.4 真宿主 +
  11 个 `link:` 包 → **11/11 加载**（10 行 `mounted` + `dsh-tty` / `dsh-docker` 的 `agent tools registered`；
  0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`），`dsh plugin add` 无需豁免，
  根页面 200（54822 B）且 docker / tty / rss 三个插件 API 均 200；`live-host-smoke --bootstrap --strict --render`
  （PATH 上的 `dsh` 为 0.3.0-rc.4）**23/23 PASS**；进程内 `verify-mcp-restart` **12/12**、
  `verify-mcp-on-demand` **10/10**；`pnpm -r build` / `pnpm -r typecheck` 13/13 包全绿、`pnpm test`
  **4504/4504**；`dsh-peers:check`（静态 + 官方判定器）/ `toolchain:check` / `kit-pins:check` 全绿。
  第十八档记下的 4 个脚本夹具债仍属未修的夹具问题（同一套最小 root 的服务链缺口，与宿主版本无关）。
- **`0.3.0-rc.3`（第二十一档基线，2026-12-16 实测）**：**显式声明，引用面零差异**——`0.3.0-rc.3` 本来就被
  `^0.3.0-rc.2` 覆盖（同一个 `0.3.0` 版本元组，预发布之间不比大小），加档只是把「适配到哪一档就写到
  哪一档」落全。取证口径：rc.2 与 rc.3 都从 npm 装到一次性临时目录逐文件比对；宿主 `@deepseek-ai`
  包集合 **389 → 389**（0 增 0 删）、`@deepseek-ai/dsh` 的依赖集合 **98 → 98**、`engines.node` 仍为
  `^24.22.3 || >=26.13.1`；运行时依赖只抬补丁位且代码逐字节相同（`cordis` 4.2.0 → 4.2.1、
  `cordis-plugin-loader` 1.2.0 → 1.2.1、`schemastery` 3.20.0 → 3.20.1、`cosmokit` 1.10.0 → 1.10.1、
  `cordis-plugin-group` / `-include` 1.2.0 → 1.2.1、`cordis-plugin-timer` 1.3.0 → 1.3.1）。本仓引用面：
    · 本仓 import 的宿主包 `lib/` 全部逐字节相同（判定器 `dsh-app-boot`、`dsh-tools`、`dsh-mcp-client`、
      `dsh-user-approval`、`dsh-client-ui-theme`、`dsh-client-locale`、`dsh-host-webserver`、`dsh-settings`、
      `dsh-credentials` / `-local`、`dsh-sandbox`、`dsh-launch-environment`、`dsh-headless`、`dsh-session-query`、
      `dsh-base`、`dsh-scope`、`dsh-subprocess` / `-local`、`dsh-system-prompt`、`dsh-web-app` 运行时等；
      `dsh-tools` / `dsh-system-prompt` 只在 README 改措辞）。
    · 有真实 `lib/` 差异的 14 个包全部在本仓引用面之外：CUA 系列 `dsh-cua` / `dsh-app-cast` /
      `dsh-cua-animations` / `dsh-cua-macos`、提问与审批 `dsh-user-questions` / `dsh-client-ui-user-questions` /
      `dsh-client-ui-approval`、聊天预设配套 `dsh-tool-registry-native`（新增可选 `allow`） /
      `dsh-working-directory-context`（新增 `required`）/ `dsh-working-directory`（仅注释）、
      `dsh-cordis-client-runner` / `dsh-cordis-host-runner`（API 目录）、`dsh-experimental-liveshare`、
      `dsh-api-remotes`（`lib/client.js` 内嵌 sourceLocation）。
      `dsh-web-app` 与 `dsh-sdk-preset` 的 `presets/chat.patch.yml` 新增 `optional-working-directory-context`
      （`required: false`）与 `tool-registry-native`（`allow: [web_search, web_fetch]`），内置 chat 预设只保留网页
      工具并省去工作目录行；`dsh-cua` 另新增首次使用提示与 `ui-cua.enabled` 默认值改为 `true`（macOS / Windows），
      `offerSkill` 默认 `true`；`dsh-user-questions` 新增阻塞超时 `watchTimeout` / `holdTimeout` 与审批
      `autoReject`；本仓对这些接口 / 预设零引用。
    · 客户端槽 **151 → 152**（+1：`app-cast.overlay`；0 删除 / 0 改名）；本仓注册的 6 条宿主槽
      `main` / `sidebar.panellist` / `sidebar.right.pane.tab` / `settings.section` /
      `plugins.bundle.config` / `plugins.row.config` 全部存活。
    · 主题令牌 **453 → 453**（`dsh-client-ui-theme/lib/client.js` 逐字节相同）；快照只用 rc.3 宿主重新生成，
      只换 `dshVersion` / `generatedAt` 两个元数据位。
  实测：官方判定器（自报 `0.3.0-rc.3`）**二十一档 × 14 条目全放行**；隔离 `DSH_HOME` 起 rc.3 真宿主 +
  11 个 `link:` 包 → **11/11 加载、0 `skipping profile bundle`、0 `disabling profile plugin row`**，
  `dsh plugin add` 无需豁免；`live-host-smoke --bootstrap --strict`（PATH 上的 `dsh` 为 0.3.0-rc.3）**18/18 PASS**；
  `pnpm -r build` / `pnpm -r typecheck` 13/13 包全绿、`pnpm test` **4504/4504**；`dsh-peers:check`（静态 +
  官方判定器）/ `toolchain:check` / `kit-pins:check` 全绿。第十八档记下的 4 个脚本夹具债仍属未修的夹具问题
  （同一套最小 root 的服务链缺口，与宿主版本无关）。
  - **`0.3.0-rc.2`（第二十档基线，2026-12-15 实测）**：**显式声明，引用面零差异**——`0.3.0-rc.2` 本来就被
    `^0.3.0-rc.1` 覆盖（同一个 `0.3.0` 版本元组，预发布之间不比大小），加档只是把「适配到哪一档就写到
    哪一档」落全。取证口径：rc.1 与 rc.2 都从 npm 装到一次性临时目录逐文件比对；宿主 `@deepseek-ai`
    包集合 **390 → 389**，只少了随 CUA 内置化退休的 `dsh-cua-bundle`；`@deepseek-ai/dsh` 的依赖集合
    **99 → 98**（同样只删 `dsh-cua-bundle`），其余都是 rc.1 → rc.2 的版本号同步；运行时依赖版本区间
    （`cordis ~4.2.0` / `cordis-plugin-loader ~1.2.0` / `schemastery ~3.20.0` / `cosmokit ~1.10.0`）与
    `engines.node`（`^24.22.3 || >=26.13.1`）不变。本仓引用面：
    `cordis` / `cordis-plugin-loader` / `schemastery` / `cosmokit` / `dsh-mcp-client` /
    `dsh-tool-executor-native` / `dsh-client-ui-theme` 的 `lib/`、`dsh-tools` 的运行时 `lib/index.js`、
    `dsh` CLI 的 `lib/` **全部逐字节相同**；`dsh-tools` / `dsh-session-projection` / `dsh-client-modules` /
    `dsh-base` 的差异只是注释或文档链接；`dsh-app-boot` 的判定器 `plugin-compatibility.ts` 逐字节相同，
    只在 profile 读取时新增 `migrateCuaBundle`（把旧 `@deepseek-ai/dsh-cua-bundle` 选择迁到内置 `ui-cua`
    配置），`dsh-web-app` 新增 `cua.patch.yml`；`dsh-official-bundles` 移除 CUA bundle 并新增 `cua-mcp`
    模板；本仓对 CUA 零引用。客户端槽 **150 → 151**（+1：`plugins.item.control`；0 删除 / 0 改名；本仓注册的
    6 条宿主槽 `main` / `sidebar.panellist` / `sidebar.right.pane.tab` / `settings.section` /
    `plugins.bundle.config` / `plugins.row.config` 全存活；`dsh-client-ui-plugin-manager` 另增量提供
    `pluginNavigation.openItem`）。主题令牌 **453 → 453**（`dsh-client-ui-theme/lib/client.js` 逐字节相同），
    快照只用 rc.2 宿主重新生成、只换 `dshVersion` / `generatedAt` 两个元数据位。
    实测：官方判定器（自报 `0.3.0-rc.2`）**二十档 × 14 条目全放行**；隔离 `DSH_HOME` 起 rc.2 真宿主 +
    11 个 `link:` 包 → **11/11 加载、0 `skipping profile bundle`、0 `disabling profile plugin row`**，
    `dsh plugin add` 无需豁免；`live-host-smoke --bootstrap --strict`（`--dsh` 指向 rc.2）**18/18 PASS**；
    `pnpm -r build` / `pnpm -r typecheck` 13/13 包全绿、`pnpm test` **4504/4504**；`dsh-peers:check`（静态 +
    官方判定器）/ `toolchain:check` / `kit-pins:check` 全绿。第十八档记下的 4 个脚本夹具债仍属未修的夹具问题
    （同一套最小 root 的服务链缺口，与宿主版本无关）。



## P0：agent 侧改 per-agent scoped MCP 挂载 ✅

一次性能解决五个问题，是唯一改到「上限」的项：

1. 现在多项目是**时分复用**，靠工具入参 `projectPath` 补；
2. `followSession` 的每次切换 = 重写补丁文件 → 热加载 → 重建 MCP 连接（`apply()` 内 settings 分支与回落分支里的 `syncMcpRowOnDisk()`），重且有时序；
3. 两台 `dsh web` / 两个 profile 并发写同一个文件时，CAS 只保证「不丢行」，**不保证语义**（最后写者赢 `cwd`）；
4. 跟随由**浏览器半体**上报（`/follow` 上报），宿主侧没有 GUI 页面时不生效；
5. 每个 agent 只该看到一个 `mcp__codegraph__codegraph_explore` —— per-agent 挂载天然满足；反之
   「多服务器行各挂一个项目」会把工具名炸成 `mcp__codegraph-a__explore`，破坏单工具约定，**不走那条路**。

**已实现**（2026-09-22，完整方案与实测见 [docs/p0-plan.md](./docs/p0-plan.md)）：`agent/created` 时在
**`agent.ctx`**（它本身就是一个 scope，`dsh-agent-loop:759-760`）里 `plugin(McpClient, { cwd })`，
`agent/disposed` 与插件卸载时 dispose；托管行**保留**为无 `agents` 场景的回落，两者互斥——
per-agent 生效时全局行被**挂起**（`disabled: true`，loader 会跳过它，切回 managed 自动恢复）。

**开工前的实测（10/10，`scripts/verify-codegraph-agent-scope.mjs`）推翻了方案里三处推断**：

- **不需要 `dsh-scope`**：`agent.ctx` 已经是 scope，新建依赖从 3 个缩到 **1 个**（只 `dsh-mcp-client`，optional peer）；
- **scope 键是 agent 对象身份，不是 `agent.ctx`**：传错会**静默**解析成空层（工具莫名消失、零报错）；
- **`failOnStartupError` 拦不住「项目没有索引」**：服务器照常启动、工具可见，失败推迟到调用时且
  `isError: false` ——所以「没有有效索引就不挂」这条门禁是**必要的**，不能指望它兜底。

**代价与风险**：

- 每 agent 一进程（实测空 Node 基线 ~40MB），内存**线性**增长；并发峰值 4 项目时约 +120MB。
  性能实测（延迟、冷启动、内存）见 [docs/p0-plan.md](./docs/p0-plan.md)「四之二」；
- ~~`dsh.engines` 下限需重新标定~~：机制依赖 `dsh-tools` 的 `view(scope)` 分层与 `agent.ctx`
  的 scope 语义，本机 `0.1.6-alpha.2` 已验证；三平台仍只有 CI 矩阵（无真机）；
- 收益只覆盖「多项目并发」这一窄场景（**实测时间占比 3.1%**，峰值 4 个项目），因此
  当时**默认值保持 `managed`**，由用户显式开启——属口味问题而非明显对错。
  **这条判断 2026-10-24 被推翻**：默认值改成 `'per-agent'`。推翻它的不是那 3.1%，而是
  **披露面**——managed 那行建在根 scope 上，于是家目录 / 无索引仓库里开的会话同样继承
  `mcp__codegraph__*`，工具在、语义却随全局 cwd 漂移；而 per-agent 的「没有索引就不挂」
  正好是「没有索引的会话不该看见这个工具」这条要求的实现。性能代价没变（仍是每会话一个
  ~40MB 子进程），回滚 = 显式写 `'managed'`。

**退一步的最小版本**（不动架构时至少做这三条）：写入去抖 / 合帧；`followSession` 加跨进程
owner 判定；会话目录无有效索引时不写盘（现有行为，保持）。

**明确不做（2026-10-24 审计结论）**：per-agent 挂载**不顺带** `tools.restrict` / `presentAs`。
本包只挂 1 个工具（实测 codegraph 1.6.0 的 `tools/list` 只有 `codegraph_explore`），
restrict 没有任何收敛收益；而「前缀 / 通配」的 restrict 语义本仓从未验证过，往判据里
引一个未验证的用法比不做更危险。`src/scope.ts` 保持「只决策 + 挂载 + 回收」三件事，
不持有工具面。

## P1：先测得准，再谈环境健壮

- ~~**采纳率仪表**~~ ✅ 见「已完成」。
- ~~**注入加索引门禁**~~ ✅ 见「已完成」。
- ~~**一键诊断包**~~ ✅ 见「已完成」。
- ~~**索引生命周期**~~ ✅ 见「已完成」。
- **单飞与缓存**：现在只有 `probeInFlight` 做了幂等；`status` / `query` 每次都要
  起子进程，卡片打开即拉（卡片首次渲染时请求 `/status`）。建议按 `(path, command)` 单飞 + 短 TTL 缓存，
  索引类命令全局并发 = 1。

### P1-c：采纳率仪表 ✅

**问题**：在此之前插件 `inject: []`，一个事件都不接——「提示词该收紧还是放松」「要不要做前置注入」全靠感觉。

**做法**：订阅宿主既有的 `session/event`（只数 `tool/call`，与 `dsh-agent-instructions` / `dsh-acp` 同一公开订阅面），按键归并成 `codegraph` / `file` / `other` 三桶，暴露 `GET /api/dsh-codegraph/metrics`，卡片显示一行「采纳率」，同一份数据也进诊断包。纯判定（`bucketToolCall` / `foldToolCall` / `summarizeAdoption` / `describeAdoption`）全在宿主半体导出，直接进 vitest。

**三个刻意的取舍**（都是「写错了不会报错、只会给出一个看起来正常的错数字」的地方）：

1. **`bash` 不计入分母**。模型用 bash 干的事大部分与代码探索无关（跑测试、装依赖、git），算进去会把采纳率系统性压低，得出「codegraph 没人用」的错误结论——这种错误最难发现。
2. **分母为 0 时 `rate` 是 `undefined`，不是 0**。「一次都没探索」与「探索了但全用 grep」是两回事，前者显示 0% 会把「还没用上」误报成「用了没用」。
3. **项目键 = 索引根**（`resolveIndexedRoot`），与托管行 cwd、注入门禁同一口径。同一个仓库的多个会话归并成一条，而不是散成一堆没有统计意义的小样本；未索引项目照记但文案标明「不代表提示词效果」。

**只在内存、宿主重启归零**：它是「现在要不要调提示词」的观测值，不是审计日志；落盘会把工具名 + 项目路径长期留在磁盘上。`since` 如实给出起点。

**② 拿真实历史量过一遍（同一轮做的，见 [docs/adoption-audit.md](./docs/adoption-audit.md)）**：不等「跑一天」，直接解码
`~/.dsh/sessions/**/session.v3.jsonl.zstd`（177 个会话 / 12.1 万条事件）算真实采纳率。结论与两个连带修复：

- **会话级 23%**（已索引项目的 118 个会话里 27 个用过）、**窄口径 28.8%**（45 次 codegraph vs 111 次发现类调用）；
- **宽口径 2.2% 是误导数字**：`read` 真实占 1956 次（grep 仅 100 次），而它多半是「打开已知要改的文件」，
  codegraph 替代的是「找东西」不是读已知路径 → 加 `discovery` 窄口径，两个口径同时报并标注主口径；
- **CG40**：分类器第一版把 `read_image`（248 次）/ `read_pdf` / `web_search`（19 次）算成代码探索，
  单这一个错误灌了 11% 分母；
- **采纳率必须按「是否已索引」分组**：未索引项目里模型本就不该用它（59 个会话只有 2 个用过），
  混进来毫无意义 → `/metrics` 新增 `grouped.indexed` / `grouped.unindexed`；
- **对 P0 的影响**：同机 50 个项目目录 / 177 个会话，绝大多数会话是「一次一个项目」——per-agent 挂载的
  收益（多项目并行 + 去掉写盘链）仍成立，但**它不会提高采纳率**，别指望它解决这块。

**用例（17 条）**：归类（MCP 命名空间 / 各类文件工具命名 / bash 等不入分母 / 畸形输入不抛错 / 两边都沾时偏向 codegraph）；折叠与汇总（不修改入参、按项目分流、分母为 0 的 `rate` 语义、百分比与 `indexed` 标志）；事件接线（非 `tool/call`、缺 name、null / 字符串 / 缺事件对象一律不计数；子目录会话归并到仓库根、未索引项目单独一行、`bash` 不入分母、只认 GET + 回环）；诊断包里的采纳率小节；以及用**真 cordis Context** 跑一遍 `apply` 的形状检查。

**宿主契约核对**（读运行时源码，不是猜）：`dsh-session/lib/index.js:1262` 的 `callbackArgs = [this, event]`——第一个参数是 Session 实例；`this.header` 是公开实例字段（`dsh-session/lib/index.js:1139`），`header.cwd` 可取。消费方形状与 `dsh-acp/lib/index.js:1102`、`dsh-agent-instructions/lib/index.js:1263` 一致。

> ⚠️ **更正（CG66，2026-10-10）**：上面这次核对只核到「回调有**两个参数**」，**漏了事件自身的字段层级**——
> 第二个参数是 `SessionEvent` **信封** `{ type, seq, time, data }`，`tool/call` 的工具名在 `event.data.name`。
> 监听器当时读的是顶层 `event.name`（**不存在的字段**），于是每一次真实调用都命中「畸形事件，宁可少记」的
> 守卫被丢掉：仪表在真机上恒为 0，而 `type` **恰好在顶层**，所以既不报错、也没有可疑数字——静默归零。
> 本机实测：宿主跑满 3.8 小时、会话一直在调工具，`/metrics` 的 `summaries` 仍为空、连 `other` 都是 0。
> 修法（读 `event.data?.name`，顶层留兜底）与回归用例（派发改用真实信封 `toolCallEvent()`）见
> [DEFECTS.md CG66](./DEFECTS.md)。**教训**：核对订阅面时要连**载荷层级**一起核，并让测试用真实信封而不是
> 手工造的扁平对象——否则守卫与被守卫的代码共享同一个错误假设。

### P1-d：索引生命周期（解锁 + 自动重建）✅

**问题**：`status` 早就在报过期信号（`reindexRecommended` / 提取器版本落后），卡片**只做了警告**：用户看到「⚠ 索引可能过期」，但要做的事得自己去终端。坏锁同理——一次被强杀的 index 留下的 `codegraph.lock` 会挡住后续**所有**索引操作，而卡片没有任何入口。

**实测先把机制问清楚**（这一步决定了实现方向，不是可选的）：

- `codegraph sync` 对「提取器版本落后」这类过期返回 **`Already up to date` 且不清除信号**（本机 1.6.0 实测，改元数据前后 `lastIndexed` 都不变）——**过期只能靠 `index` 重建修**。若照直觉把自动重建实现成「自动 sync」，它会变成一个每次都跑、每次都不改变任何东西的空转循环。
- `codegraph unlock` 幂等：没锁时 exit 0 + `No stale lock files found`；有锁时删除 `codegraph.lock`。
- 真的把本项目索引重建了一遍（241 文件 / 2.2 秒），确认重建后 `builtWithVersion` 1.1.1 → 1.6.0、`reindexRecommended` → false。

**做法**：
- `POST /api/dsh-codegraph/unlock` + 卡片「解锁」按钮（不需要二次确认：CLI 侧幂等）。
- `staleReasonsFromStatus()`：**宿主侧**的过期判定（卡片侧那份只负责显示，自动重建要在宿主里决策，两处同口径，测试钉住）。
- `maybeAutoReindex()`：订阅 `session/event` 的 `user/message`（不是定时器——只在真有人在这个项目里干活时才查），发现过期则跑 `index`（**不带 `--force`**：那面旗子绕开 CLI 对家目录的误伤保护，该由用户显式决定）。默认**关**（`autoReindex: true` 才开，重建是分钟级操作）。三道闸：每项目每次宿主运行最多一次、只在已索引项目上查、失败只记日志。
- 卡片过期警告补了一句「实测此时 Sync 会报 Already up to date 且不解决问题」——以前文案只说「点重建索引可修复」，用户很可能先点 Sync 然后发现没用。

**用例（12 条）**：unlock 的 argv / 目录校验 / 只认 POST+回环 / CLI 失败回报 / 无锁幂等；`staleReasonsFromStatus` 的四信号、新鲜索引零信号、畸形输入不抛错；自动重建的默认关、过期时走 `index` 而非 `sync` 且不带 `--force`、每项目只一次、新鲜不重建、未索引不检查、失败不抛。

**真机端到端**：造一个真过期索引（改 SQLite `project_metadata` 里的 `indexed_with_extraction_version`），派发 `user/message` → 自动重建触发 → 轮询第一次就变新鲜；另验证新鲜索引**不会**被误重建。

**顺带修掉 CG41**：门禁原写成 `cliProbeState.available !== true`，而探测是挂载后异步跑的（200–300ms 窗口），会话第一条消息若落在这个窗口里会被**静默跳过**——写用例时才暴露（三次断言里有一次不查 status）。改为只在已确认不可用（`=== false`）时跳过。

### P2-a：已索引项目列表 + 一键切换 ✅

**问题**：一台 codegraph MCP 服务器同一时刻只挂一个项目，所以「换项目」是高频动作——而卡片此前只知道当前默认项目，想切到上周那个仓库只能手敲绝对路径。

**做法**：`GET /projects` + 卡片一排胶囊按钮，切换复用「设为默认项目」那条链路（持久化 → 关跟随 → 热切换 MCP）。

**数据源只用界内的**（这是本项最重要的约束，写进注释与 README）：

- 宿主 `sessions.list()` 的活跃会话 `header.cwd`（公开服务）；
- 插件自己观察到的路径：`/follow` 上报、查过 `/status` 的目录、当前默认项目。

**刻意不读 `~/.dsh/sessions/`**：那里有历史项目路径，但它是 DSH 的内部存储格式（会话桶名是路径编码、日志是多帧 zstd）。我先试了按桶名解码——**51 个目录一个都没解对**，于是没把列表建在它上面。宁可比用户记忆少几个项目，也不要一个「有时准有时不准」的列表。

**其余设计**：每条现算 `locateIndex`（与托管行 cwd、注入门禁、采纳率同一口径）；monorepo 子目录归并到索引根；未索引的也列出但禁用（用户会想知道「这个项目还没索引」）；按最近见过排序、容量 50 条淘汰最久未见者。

**用例（11 条）**：只认 GET + 回环；活跃会话 seed 且子目录归并到根；未索引标记 `indexed=false`；当前默认项目始终在列；`/follow` 上报进列表；查过 status 的路径进列表；无 `sessions` 服务时仍可用；最近见过的排前面；`indexedCount` 与列表一致；`shortPath` / `seenAgoText` 的边界。

**过程中修掉的两个真实问题**：
1. **`via` 被覆盖**：`/projects` 每次都会补登记默认项目与生效路径，于是 `/follow` 上报的项目来源被改写成「生效路径」——一个没有信息量的值。改成 `via` **只记第一次**（`at` 仍每次刷新）。
2. **TDZ**：`loadProjects` 声明在 effect 之后，被仓库自己的 `client-lint`（TS2448）拦下——这正是那道闸门存在的理由（编译不报、只有真渲染到那条分支才炸）。

### P2-c：修工具栏溢出（CG44）✅

用户截图实证：「撤销索引」被裁掉。根因不在按钮数量，而在 CSS 选错了语义——`.cg_toolbarBtns` 当时是 `nowrap`（整组不许断行），5 个按钮时正确、9 个时必然溢出。

修法（详见 DEFECTS.md 的 CG44）：允许换行 + 搜索行改 flex + 把「探索/上下文」按语义移回搜索行 + 「诊断包」挪出破坏性动作邻位；并新增**布局守卫用例**（含变异验证），把这个仓库里没有 jsdom / 无头 Chrome 起不来的缺口用「读源码断言性质」补上。

顺带修了 `scripts/preview-card.mjs` 的假 DOM 缺 `dataset`（CG37 把引用计数挪到元素 dataset 后该脚本一直崩，导致这个预览夹具长期不可用——正是它本该发现这次布局问题）。

### P3-b：收尾——CG32–CG34 关闭 + browser 半体纯逻辑抽测 ✅

**CG32–CG34：关闭，而不是「补齐」。** 三条的评审原文从未随附，仓库与 git 全历史零命中（`git log -S` 复查），**无法补齐定义**。挂着它们会让「待修 N」长期失真——缺陷台账的价值在于每条都能落到代码，落不下来的条目不该永远占着待办位。

关闭的同时不空手：新增**门禁矩阵用例**，覆盖那批判最可能涉及的一类（CG01 那一类：不可读的 body 静默回落到默认项目去执行**写操作**）——依赖 body 的 8 条 POST 路由逐一断言畸形体回 400；`reprobe` 因完全不依赖输入而不读 body（这是对的，读它反而引入「读失败 → 当成没给」的风险）；全路由回环门禁 403。**变异验证**：把 body 门禁改成「静默当空对象」，用例立刻红（`sync: expected 500 to be 400`——正好复现 CG01 的失败模式）。

**browser 半体：继续沿仓库既有做法抽纯逻辑，不引入 devDependency。** 各包都没有 jsdom，而 `tty` 的先例是「纯判定抽成 `client-src/*.js` 进 vitest + 真渲染走 preview 夹具」。本轮把状态面板里三个**有真实边界**的格式化函数从组件闭包搬进 `pure.js`：

- `fmtBytes`：1000 进制进位（999 B vs 1.0 kB）、`>= 100` 不留小数、TB 封顶、非法值占位符；
- `fmtNum`：`NaN` / `Infinity` / 字符串 / `null` 一律占位符（状态字段缺失是常态）；
- `fmtTime`：**解析不出来原样返回**（不是 `Invalid Date`、也不是 `—`）——这一列的语义是「CLI 说它何时被索引」，吞掉原串会让人以为索引从未建立。

抽完复验产物：无残留 import、三个函数各只定义一次（内联没造成重复）、`node:vm` 里加载后 factory 连跑两次无重声明（HMR 场景）。

**用例**：`test/cli-surface.test.ts` 3 条门禁矩阵 + `test/client-pure.test.ts` 3 条格式化边界。

## P2 / P3

### P2-b：CLI 面补全 + 查询参数面板 + 遥测提示 ✅

**问题**：卡片只覆盖 9 个子命令，其余只能去终端。其中 `explore` 尤其讽刺——它正是 usage 指引让**模型**去用的那个能力（走 MCP），人在卡片上反而够不着。

**先读真机 help 对齐契约**（五个子命令的参数与输出形态，全部实测）：

| 子命令 | 关键契约（实测） |
| --- | --- |
| `files` | `--json` 回数组（path/language/nodeCount/size）；`--filter` / `--pattern` / `--max-depth` / `--no-metadata` 可选 |
| `affected` | `--json` 回 `{ changedFiles, affectedTests, totalDependentsTraversed }`；**空列表时回 `No files provided` 且 exit 0**（不是错误） |
| `explore` | **输出是 markdown 不是 JSON**，所以走 `run` 而非 `runJson` |
| `context` | 默认 markdown；`--max-nodes` / `--no-code` / `--format` |
| `uninit` | **不带 `-f` 时问 `Continue? (y/N)`，非 TTY 下读到 EOF 即中止且不删除**（安全但无效）→ 插件一律带 `-f`，确认交给卡片 |

**做法**：新增 5 条路由 + 卡片 5 个按钮 + 查询参数面板。几个刻意的取舍：

- **`uninit` 与 `init` 同级纪律**：loopback + POST + 目标真是目录 + **目标真有索引**（未索引回 409），且撤销的是**索引所在的根**（monorepo 子目录上点撤销，删的必须是仓库根那份）。成功后再 `rt.sync()` 重算托管行——否则卡片会继续显示「已托管」，而 MCP 指着一个不存在的索引。
- **`affected` 不让插件猜改动列表**：不读 `git status`、不猜编辑器状态；待测文件从哪来是上游流程的事，卡片只把给定列表交给 CLI。
- **遥测只读转达、不给开关**：那是用户的全局偏好（`~/.codegraph/telemetry.json`，CLI 自己的 `telemetry on|off` 管），插件替他翻等于越权改别人的全局设置。解析不出状态行时 `enabled` 为 `undefined`，**不猜**。
- **`kind` 用自由文本而非下拉枚举**：上游加新 kind 时插件不必跟着改。

**用例（20 条）**：五个 argv 纯函数契约（含 `--` 终止符位置、`uninit` 必带 `-f`）；files 的旋钮透传与 `maxDepth` 校验；affected 的重复 files / 空列表 / `-` 开头拒收；explore/context 缺 q 400 与 markdown 输出；uninit 的未索引 409 / 真删除 / 子目录归到根 / 只认 POST；telemetry 的 enabled/disabled 解析、无法识别不猜、老版本 500 带原文；query 的 `kind`+`limit` 与 callers/callees 的 `limit`。

**真机验证**：`scripts/verify-codegraph-host-contract.mjs` 扩充到 **31 项、31/31 通过**（0.1.6-alpha.2）。



### P3-a：宿主版本基线对齐 + 宿主契约端到端 ✅

**问题**：同一个文档集里并存三个宿主版本号——README 说「已在 `0.1.5-rc.2` 上实测全链路」，DEFECTS 记审计基线 `0.1.0-rc.7`，本机实际跑的是 `0.1.6-alpha.2`，而 `engines` 声明下限又是 `0.1.2-rc.1`。谁也没说清「哪一档是验证过的」，而兼容性声明就建立在这个含混上。

**做法**：

1. **先把事实查清**（不猜）：本机 `dsh` = `0.1.6-alpha.2`；配套 `cordis` `4.0.2`、`dsh-tools`/`dsh-system-prompt`/`dsh-mcp-client`/`dsh-session`/`dsh-agent` 全为 `0.1.6-alpha.2`。运行中的 `web` profile 装的是**已发布的 0.4.2**（所以它只有 `/default-path`，没有本轮新增路由——那不是 bug，是没重新构建）；仓库工作树则通过 `~/.dsh/profiles/test/node_modules/@hyzyn/dsh-codegraph` 的 **symlink** 直连，正好可以当真机试验台。
2. **补上长期缺失的宿主契约端到端**：新增 `scripts/verify-codegraph-host-contract.mjs`（沿用 `verify-codegraph-indexforce.mjs` 的 `--patch` 临时层 + 独立端口模式，**不修改任何 profile / settings 文件**），在真宿主上一次验：18 条路由是否都在、POST/loopback 门禁是否成立、`/diagnose` 分段是否完整、浏览器半体产物是否可供给且含最新 UI、MCP 托管行是否按真索引写入 home 补丁。**在本机 `0.1.6-alpha.2` 上 25/25 通过。**
3. **README 改为版本矩阵**：每档注明验证方式；`0.1.5-rc.2` 那档如实标注「当时无脚本、覆盖不到供给面」；`0.1.0-rc.7` 说明它是审计当时的包版本、与本机安装的不是同一个；并写明**声明下限 ≠ 已实测下限**。

**过程中两次「测法错而非产品错」**（都改了脚本而不是改产品）：

- 首页 `/` 本机返回 **401**（宿主鉴权）——照它的 HTML 找 boot graph 必然失败。
- combo 路由 `/plugins/??<id>/client.js&rev=<hash>` 的 rev 是**内容哈希**，且宿主明说「revision 不匹配就拒绝，不返回更新的字节」，所以**猜 rev 必然 404**（实测确认）。改为验它的前置条件（产物存在、含 `__ModuleLoader__`、含新增 UI），真供给链路留人工开页面——这个边界写进了脚本注释。



### 仍剩的项（P2 / P3）

- **P2 照本文「缺陷审计时点列出的原始待办」一节走**（那批条目比我列得全）：CLI 面补全、查询参数面板、
  **已索引项目列表 + 一键切换**（单服务器既成事实下最实用的补偿）、遥测提示、卡片 i18n、
  真机 `integration.mjs` / `*-smoke.mjs`。
- **P3 债**：~~CG32–CG34~~ ✅ 已关闭（见「已完成」）；~~宿主版本基线~~ ✅ 见「已完成」（CG42）；
  ~~browser 半体纯逻辑~~ ✅ 见「已完成」（P3-b）。**仍剩**：依赖 DOM 的那部分（CG08 样式引用计数、
  CG16 清详情、CG17 渲染分支）要覆盖必须引入 react + jsdom，或走 `scripts/preview-card.mjs` 的真渲染
  夹具——DEFECTS.md §4「冻结记录」里那份「补记」已明说刻意没加 devDependency。

### 测试稳定性：CG65 那条回归在重负载下的间歇红（2026-10-03，**产品源码零改动**）

**现象**：`test/cli-route.test.ts` 的「CG65：探测超时不再判死——按重试梯子自动补探」在重负载下红，
历史失败均 **15s 超时**（栈指向第 708 行的 `waitFor(…, 15_000)`），实测本机 6 份并发全量套件里 3 份红。

**根因（墙钟）**：用例要求「第 3 次尝试**成功**」，却把单次探测超时卡在 `probeTimeoutMs = 600`。
实测第 3 次（本该「立刻成功」）的耗时 **54ms（空载）→ 559ms（重负载）**，已贴到 600ms 判定线；
一旦它超时，梯子按「连续 3 次超时」收敛成 `available = false`，公告**永远不注入**，`waitFor` 必然耗尽
预算。与 tty D95 同型：**测试在赌「一个真子进程能在 600ms 内起来」这个墙钟性质**。

**改法**：那条用例的 `probeTimeoutMs` 600 → 3000（成功那一次留 5 倍余量），
**被验语义一字未变**——前两次仍挂满 9s 必然超时（`flakyCli` 里 `setTimeout(()=>{},9000)`），
梯子照样要补探两次，第 710 行的 `attempts === '3'` 断言照旧成立。
**同族另一条（梯子穷尽 → 收敛成 false）刻意保持 600 不动**：它要三次都超时，且第 736 行断言
`timeout after 600ms` 文案正是在验那个数字。
**为什么不动产品**：`probeTimeoutMs` 本来就是 `tuning` 接缝（`mountFull(cli, {}, { … })`），
放宽它只影响测试里这一次探测允许多慢，不改「超时了该怎么走」这条被验的语义。

**门槛**：重负载（6 份并发全量套件 + 2 忙循环，即让它红过的那个负载）**6/6 份全绿**；
全量 109 文件 / 1698 用例绿。

### 测试稳定性：`cli-route.test.ts` 在 Windows 上的**负载敏感**（2026-10-13，**产品源码零改动**）

**现象（CI）**：`main` 的 run `38328345671`（windows-latest）红过一次——
`P1 索引生命周期：unlock 与过期信号 > unlock：也接受不存在的锁（CLI 幂等，exit 0）` 报
`AssertionError: expected 500 to be 200`（`test/cli-route.test.ts:1384`），同一次运行的其余腿与其余
用例全绿，**rerun 即绿**（4/4 腿 success）。

**这条用例为什么可能 500**：`unlock` 路由把 `run()` 的任何失败都映射成 500，而 `settleCliRun`
只在 `timedOut` 或**子进程退出码非零**时判失败（spawn 的 `error` 事件同样落到 500）。用例自己的
stub 只 `console.log` 一行、必然 exit 0，所以那个 500 只能是「`cmd.exe` → `node` 这条 shim 没跑成」。
**它不是超时**：该用例在日志里只花了 **148ms**（紧邻两条 unlock 用例是 211ms / 138ms），
而 `DEFAULT_CLI_TIMEOUT_MS` 是 60s、整个文件也只跑了 16.7s。

**真机复现（Win11 ARM64，2026-10-13）**：同一份文件 **6 份并发**跑 5 轮 → 30 次子进程里
**10 次失败**，但失败形状与 CI 那条**不同**：全部是 vitest 的 `Test timed out in 20000ms`
（或「探测尚未落地」类断言），分布在约 8 条互不相关的用例上（`unlock` 三条、`CG54 /diagnose`、
query 族的 argv 校验、`CG27`、`CG65` 各若干）。**共同点**：每条断言都建立在「一个真子进程
（`cmd.exe` → `node`）能在某个**墙钟**预算内起来并跑完」之上（20s 用例超时 / 15s `waitFor` /
3s 探测档），而这些启动在负载下会慢一个数量级——与 CG65 同型，只是预算落在**用例超时**那一层。
（同一次复跑里 CG65 自己也在 3s 档上红了一次：说明「5 倍余量」在 4 核 ARM64 + 6 并发这个负载下
仍不够，见上一条的门槛只覆盖了它当年红过的那个负载。）

**已排除**：「刚写出来的 `.cmd` 立刻执行会失败」（全新 stub + 立刻 spawn，**400 次 / 4 并发 → 0 失败**），
所以不是「新文件还没落稳 / 杀软还没扫完」这一类。

**未定性**：CI 那一次 148ms 的 500 是 spawn 的 `error` 事件，还是子进程非零退出——两者在测试里
**形状不可区分**（都只表现为 500）。**已加的最小诊断**（2026-10-13）：该用例断言前会打印
`capture.body`（`failCli` 已经把原因写进响应体，只是此前没人打印），下次再红就直接读得到子进程
说了什么；**判据未变**（仍然断言 200），只在失败时多一行 stderr。

**边界**：这是**测试 / CI 稳定性**问题，不是产品缺陷——「CLI 调用失败 → 500」正是设计意图，
所以它**不进 `CGxx` 产品缺陷台账**，留在本节。

**可选修法**（**①②③ 与诊断均已于 2026-10-17 落地**，①仍不适用见下）：

- ① 给本文件里 spawn 密集的用例放宽**用例超时**（`it(…, 60_000)` 或文件级 `testTimeout`）——
  「真子进程要起来」不是被验的语义。**只对超时形状有效**：CI 上那两次红拿到的都是 500 形状
  （约 148ms，**不是超时**），所以它收不了 CI 这条。
- ② 让这个文件与全量套件分开跑 → **2026-10-17 也落地了**：CI 的 Windows 腿**先单独跑一遍**这个
  文件（那一轮它独占机器），常规那轮再用 `env: DSH_SKIP_CLI_ROUTE=1` 把它排掉（`vitest.config.ts`
  的 `laneExclude`）。两个实现细节都是被守卫逼出来的：**排掉它用的是 vitest 自己导出的
  `configDefaults.exclude`**（`--exclude` 是**覆盖**不是追加，手抄一份默认列表会随版本静默腐烂、
  漏一项就可能去收依赖树里的测试）；**开关只能走 `env:`、不能写成行内前缀**（判据 3 比的是
  `run:` 的**整行**，`pnpm test` 必须与 release.yml 逐字一致）。手动指定 `test_filter` 的那条道
  保持原样（那一步带 `inputs.test_filter == ''`）。
- ③ 给 windows 腿更多预算 → **2026-10-17 落成「CI Windows 腿降并发」**：`vitest.config.ts` 的
  `workerCap`（`maxWorkers: 2`，只在 `CI && win32` 生效，本机与另两条腿一字不变；两支由
  `scripts/test/vitest-config.test.ts` 钉住）。**为什么落在 vitest 配置而不是 `ci.yml`**：两条
  workflow 里同一个入口的命令必须**逐字一致**（`scripts/ci-script-truth.mjs` 判据 3 防的正是
  「某一侧被偷偷加参数」），给 `pnpm test` 挂个 flag 会当场判成 `ci.crossWorkflow.mismatch`
  （release.yml 那边是裸的）；worker 数本来也是运行器的事。**这是降低概率，不是治本。**
- **同轮补的诊断（2026-10-17）**：`test/cli-route.test.ts` 的 `call()` 现在把**每一个 500 的
  响应体**打出来——500 的两种成因（spawn 的 `error` 事件 / 子进程非零退出）**区别只写在响应体
  里**（`settleCliRun` 会把 stderr 原文拼进 error），而此前只有 `unlock` 那一条用例带这行诊断，
  所以 CG27 那次再红时日志里什么都没有、又一次定不了性。**判据一字未变**，只是失败时多一行
  stderr。
  **至此 ①②③ 都已落地**；若仍红，**先读那行响应体**（它把 spawn error 与子进程非零退出分开
  了），再按证据定下一步——不再有「猜一个修法」的余地。

## 项目级 ROADMAP 第 4 项（`isConcurrencySafe`）与本包的关系：**不成立**

2026-09-25 复核：`packages/codegraph/src/**` 里**一个 `tools.register` 都没有**——本包只做
两件事（往 systemPrompt 注入公告 / usage 段、维护 `~/.dsh/cordis.patch.yml` 里的 MCP 托管行），
工具面全在别人那儿。

模型看到的 `mcp__codegraph__codegraph_explore` 由宿主的 `@deepseek-ai/dsh-mcp-client` 注册
（per-agent 挂载时也是它自己往 agent scope 里注册），而那份声明**不在本仓**；插件侧也够不到
已注册的工具（没有改已注册条目的公开 API）。**结论：要它并发安全只能改上游**，本仓如实记录，
不假装做了——见[项目级 ROADMAP](../../ROADMAP.md) 第 4 项。

## 建议开工顺序

1. **S 级两件先做**（注入索引门禁 → 诊断包）：✅ 已完成（见「已完成」一节）。
2. **再做采纳率仪表**：✅ 已完成（见「已完成」一节），拿到自己项目里的真实数字。
3. **拿着数字决定要不要动 P0 架构**：若 explore 采纳率本就很高，per-agent 挂载的收益只剩「多项目并行」
   与「去掉写盘链」；若使用场景本就是一项目一会话，P0 可降级。
4. **P0 与 P1 的索引生命周期不要同时开工**：两者都要动 `apply()` 里的 effect 顺序，容易互相踩。

## 复核门槛

改完任一项后，本包的最低门槛（当前全绿，见上方「基线」表的 **2026-09-25 复测**行）：

```bash
npx tsc --noEmit -p packages/codegraph/tsconfig.json
npx vitest run packages/codegraph
npx vitest run                                   # 全仓，防跨包回归
pnpm -r build && git diff --exit-code -- 'packages/*/client.js' ':(glob)packages/*/lib/**'   # 产物 = 源码闸（CG28）
node scripts/check-dsh-home.mjs                  # 两条判据：① DSH_HOME 推导只允许一份（CG35，秒级）；② 整轮测试跑在**空的哨兵 home** 上、跑完该目录必须还是空的（CG68 补记，会重跑一整轮 vitest，本机 25s）
```

> ⚠️ **`lib/` 那半边必须带 `:(glob)`**——pathspec 的坑、实测命中数与「pre-commit 已正确、CI 未正确」
> 的现状差异，见 [conventions.md § 真机脚本与 CI 接线](../../docs/conventions.md#真机脚本与-ci-接线)。本次**不改 CI**。

涉及宿主事件面（P0 / P1 仪表）的改动，除单测外需要一次真机复跑：起 `dsh web`，在一个已索引仓库
里开两个会话，确认两个 agent 各自拿到自己仓库的结果、`tool/call` 计数正确、退出后无残留
`codegraph serve --mcp` 进程。

**P0 已把这条「手工复跑」尽量固化成脚本**（2026-09-22 补齐）。原先只有前两层，第三层是真缺口：

| 脚本 | 覆盖 |
| --- | --- |
| `scripts/verify-codegraph-agent-scope.mjs` | 机制（最小 Cordis 根，假 agent） |
| `scripts/verify-codegraph-host-contract.mjs` | 路由 / 开关 / 托管行挂起恢复（真宿主） |
| `scripts/verify-codegraph-agent-integration.mjs` | **集成**：真插件 + 真 `AgentRegistry` 驱动的真 `agent/created` |

补第三层的理由：当时两个脚本全绿，却都**证明不了「用户开会话时 MCP 真的挂上了」**——机制脚本用假
agent，宿主脚本那个宿主里没有 agent 被创建（每轮 `/agents` 都是 `mounted=0`）。而 P0 的全部价值就
在那条路径上。仍然**不能**被脚本替代、只能手工确认的：GUI 里点开卡片看开关与「生效中」文案、
以及两个真实会话各自给出自己仓库的结果（可以用 `preview-card.mjs --per-agent/--fallback` 离线看前者）。
