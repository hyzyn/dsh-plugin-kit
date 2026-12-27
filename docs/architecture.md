# 架构：13 个包怎么组成一个 DSH 插件全家桶

> **本文是「13 个包关系与协作」的唯一归宿。** 包内功能见各包 README；规矩见
> [conventions.md](./conventions.md)；术语见 [glossary.md](./glossary.md)。
>
> 判据：**「改一个包就能说清」→ 写进包 README；「要跨 ≥2 个包才说得清」→ 写进本文。**
> 所以本文只讲**边界与依赖**，不重复任何单包功能。

## 1. 一句话构成

```
@hyzyn/dsh-kit            ← 共享库（唯一的非插件包，无 cordis.patch.yml）
    ↑ 被下面 10 个插件依赖（`kit-settings` 是唯一例外，见 §2）
@hyzyn/dsh-<插件> ×11     ← 功能插件（各有自己的托管区块 / 配置 / 客户端半体）
    ↑ 被聚合
@hyzyn/dsh-all            ← 聚合安装包（一条 bundle patch 挂载上面 11 个）
```

仓库根 `package.json` 本身也是一个 bundle，`dsh plugin add link:$(pwd)` 等价于装 `dsh-all`。

## 2. 包清单

| 包 | 类型 | 干什么（一句话） | 文档 |
|---|---|---|---|
| `@hyzyn/dsh-kit` | **库** | 宿主半体共享工具：HTTP 回环围栏、托管区块读写、`!!js` 表达式、服务读取、Windows shim、输出解码、宿主工具枚举口兼容（`tools-compat`） | [README](../packages/kit/README.md) · [DEFECTS](../packages/kit/DEFECTS.md) |
| `@hyzyn/dsh-kit-settings` | 插件 | 在官方「设置」里补一行与「通用设置」平级的「插件配置」入口。**不依赖 kit** | [README](../packages/kit-settings/README.md) |
| `@hyzyn/dsh-mcp` | 插件 | MCP 服务器配置卡片，保存后热加载为 `mcp__<server>__<tool>` | [README](../packages/mcp/README.md) |
| `@hyzyn/dsh-env` | 插件 | 环境变量 / 密钥管理，保存即写 `process.env` | [README](../packages/env/README.md) |
| `@hyzyn/dsh-prompt` | 插件 | systemPrompt 可视化编辑 / 版本 / A/B | [README](../packages/prompt/README.md) |
| `@hyzyn/dsh-profile` | 插件 | `~/.dsh/profiles` 的图形化管理 | [README](../packages/profile/README.md) |
| `@hyzyn/dsh-rss` | 插件 | RSS 聚合 → 每日「今日值得读」→ 注入 systemPrompt | [README](../packages/rss/README.md) |
| `@hyzyn/dsh-search` | 插件 | 侧边栏全局搜索（会话 / Prompt / MCP 工具 / 设置） | [README](../packages/search/README.md) |
| `@hyzyn/dsh-codegraph` | 插件 | 代码图谱卡片 + MCP 托管 + 采纳率测量 | [README](../packages/codegraph/README.md) · [DEFECTS](../packages/codegraph/DEFECTS.md) · [ROADMAP](../packages/codegraph/ROADMAP.md) |
| `@hyzyn/dsh-tty` | 插件 | 终端面板（PTY / SSH / SFTP / 隧道）+ `tty_*` `sftp_*` 工具 | [README](../packages/tty/README.md) · [DEFECTS](../packages/tty/DEFECTS.md) · [ROADMAP](../packages/tty/ROADMAP.md) |
| `@hyzyn/dsh-docker` | 插件 | Docker 容器面板（本机 / SSH）+ `docker_*` 工具，默认只读 | [README](../packages/docker/README.md) · [DEFECTS](../packages/docker/DEFECTS.md) · [ROADMAP](../packages/docker/ROADMAP.md) |
| `@hyzyn/dsh-loglens` | 插件 | 日志查询：把 Elasticsearch / OpenSearch / Docker 归一化成统一查询前端 + `loglens_*` 工具（**全部 read 档**，走构建型；Loki 适配器在仓库里但本版不在界面开放） | [README](../packages/loglens/README.md) · [设计](../packages/loglens/docs/design.md) · [ROADMAP](../packages/loglens/ROADMAP.md) |
| `@hyzyn/dsh-all` | 聚合 | 一条 bundle patch 挂载上面 11 个插件 | [README](../packages/all/README.md) |

> `kit` 是**唯一的库**：它没有 `cordis.patch.yml`，不挂载任何东西，也不出现在 `dsh-all` 的
> 依赖里（它是各插件的 `dependencies`）。写新插件时先看
> [conventions.md § 插件包解剖](./conventions.md#插件包解剖)。
>
> **`kit-settings` 为什么是唯一不依赖 kit 的插件**：它的宿主半体「只负责让这个包在 Loader 里成为
> 一行，**不注册路由、不占用 settings 命名空间、不向 systemPrompt 注入任何东西**」，
> 且 `inject: []`（不依赖任何宿主服务）；全部工作都在浏览器半体，靠 `settings.section` +
> `settings.kit.item` 两个 slot 渲染（出处：`packages/kit-settings/src/index.ts` 的文件头注释）。
> 而 kit 提供的是**宿主半体**工具（HTTP 围栏 / 托管区块 / `!!js` / 服务读取 / Windows shim / 输出解码）
> ——它一个都用不上，所以 `dependencies` 为空。

> **挂载顺序**：聚合层不是纯字母序——`@hyzyn/dsh-env` 固定排第一（启动期同步预注入必须先于任何
> 依赖 `process.env` 的插件；最直接的是在托管行里写 `!!js process.env.*` 认证头的 MCP 条目，
> 而 codegraph 的 per-agent 挂载只是「spawn 的子进程要继承到注入的变量」）。
> 规则在 [`scripts/aggregate-order.mjs`](../scripts/aggregate-order.mjs)，落地说明见
> `packages/all/README.md`（**不写成链接**：§2 的包清单按 `../packages/<pkg>/README.md` 链接现算，
> 在节内再放一条包链接会被算成第 14 行）。
> 注：这是**配置行序**，不是运行时 apply 顺序的硬保证（loader 并发 create；真正的先后由 §5 的
> `dshEnvReady` 服务表达）。

## 3. 依赖方向（不许反向）

```
插件 ──depends──▶ @hyzyn/dsh-kit ──depends──▶ js-yaml
插件 ──peerDep──▶ @deepseek-ai/dsh（宿主）· @deepseek-ai/dsh-tools · @deepseek-ai/dsh-mcp-client
```

**硬规矩**：

- **插件之间不得互相 `import`。** 需要协作时走**数据级复用**（见 §5），或走宿主公开服务。
- 插件**只**依赖 `@hyzyn/dsh-kit` 与宿主 `@deepseek-ai/*`；新增第三方运行时依赖要在包 README 里写明理由。
  **没有任何运行时依赖也是允许的**（`kit-settings` 就是：宿主半体只占一行，工作全在浏览器半体）。
- 全部插件的 `peerDependencies` 必须钉同一个 DSH 版本下限；`dsh.engines.dsh` 必须与 peer 下限**一致**
  （宿主不读 engines，但插件市场按它展示）。CI 的 `scripts/check-dsh-peers.mjs` 兜底校验三者。

## 4. 谁写哪个文件（跨包冲突的唯一来源）

`~/.dsh` 下的文件**多个包都会写**，这是本仓库最容易出事的地方。当前归属：

| 文件 | 写入者 | 保护机制 |
|---|---|---|
| `~/.dsh/cordis.patch.yml`（**托管区块**） | `mcp`（服务器行）、`codegraph`（MCP 服务器行 + 只改 cwd） | 两者都做**写前复核**（mtime+size 弱 CAS，≤3 次重读）；`codegraph` 用定点行编辑，不整块重写 |
| 当前 profile 的 `cordis.patch.yml`（**用户层**） | 各插件的 entry 配置（`docker` / `tty` / `codegraph` / `rss` …） | 由宿主 settings 服务管；插件不直接写 |
| `~/.dsh/env.yml`（托管区块） | `env` | 托管区块读写（`kit` 的 `managed-block`） |
| `~/.dsh/prompts.yml`（托管区块） | `prompt` | 同上；`search` **只读**它 |
| `~/.dsh/rss-digest/YYYY-MM-DD.md` | `rss` | 独占 |
| `~/.dsh/.credentials.yaml` | `env`（经官方凭据存储） | write-only：接口不回明文 |
| `~/.dsh/profiles/<name>/` | `profile` | 独占 |

**为什么 `cordis.patch.yml` 有两套写法**：`mcp` 与 `codegraph` 都往同一个文件里插服务器行。
`codegraph` 最初整块重写，结果是**有损往返**（别人的 override 形状与注释被静默删除）；
后来改成定点只改自己那行的 `cwd:`。**新增「写这个文件」的插件时，照 `codegraph` 的定点写法做**，
不要整块重写。

> ⚠️ 手工往 `~/.dsh/cordis.patch.yml` 追加**插件行**会导致启动报 `duplicate loader entry id`——
> 插件行只由 bundle 补丁挂载，托管区块只放服务器配置。

## 5. 跨插件协作（数据级复用，不是代码依赖）

这几条是「装了 A 才能用 B 的某个功能」，**版本门限是契约**：

| 提供方 | 消费方 | 门限 | 协作方式 |
|---|---|---|---|
| `tty` | `docker` | tty ≥ 0.15.0 | 容器卡片首个图标变「终端」→ 调 tty 的 `ttyTerminal.mount` **就地嵌入**面板底部抽屉 |
| `tty` | `docker` | tty ≥ 0.14.0 | 退化为「新开终端标签 + 收面板」 |
| `tty` | `docker` | tty ≥ 0.13.0 | SSH 标签连接栏出现「容器」按钮，用当前会话那台主机直接开面板 |
| `tty` | `docker` | 任意 | `kind=ssh` 目标可直接**引用 tty 连接簿条目名**；主机指纹 TOFU **以 tty 已有记录作种子** |
| `mcp` | `codegraph` | — | 同一份 `cordis.patch.yml` 托管区块；codegraph 只补自己那行的 `cwd`，已在 MCP 卡片配置过的行不动其它字段 |
| `env` | `codegraph` | — | env 在同步预注入后 `ctx.provide('dshEnvReady', { enabled, keys, at })`；codegraph 的 per-agent 挂载用 `ctx.inject(['dshEnvReady'])` 等它，好让 spawn 出来的 MCP 子进程继承到注入的环境变量（子进程环境 = 宿主 `scrubbedParentEnv()` + per-agent 不传的 `config.env`）。**加载顺序不构成保证**（loader 并发 create），所以用服务就绪表达先后；宿主没装 env 时按「无此依赖」直接放行。**射程**：只管「子进程继承的普通变量」——per-agent 走 stdio、config 里没有 `headers`，凭据形状的变量本来就由宿主 scrub 挡住，**不靠这道门**。实现与实测边界：`packages/codegraph/src/env-gate.ts` |
| `prompt` | `search` | — | `search` **只读** `~/.dsh/prompts.yml` 托管区块 |
| `mcp` | `search` | — | `search` 按 `mcp__` 前缀枚举已挂载工具并标注所属 server |
| `docker` | `loglens` | 任意 | `loglens` 的「Docker 来源」在面板里直接调 docker 插件的 `/api/dsh-docker/config` / `containers` / `logs`（相对路径 = **同源**，连接簿与指纹不复制一份）；在不在的判据是 cordis registry 里有没有 `docker`（`packages/loglens/src/plugins.ts`）。**没装就退化**：agent 侧只指路到现成的 `docker_logs` / `docker_logs_grep`，面板不摆会 404 的入口 |
| `kit-settings` | 全部插件 | — | 提供「设置 → 插件配置」这一行入口；各插件同时注册三代插槽 |

**协作的硬约束**：消费方必须**在提供方未安装 / 版本过低时优雅退化**（上面每一行都有退化路径）。
`dshEnvReady` 的服务名与值形状是**跨包契约**：改名 / 改形状等于破坏消费者，按契约变更处理。
`docker` 的「终端」按钮三级退化就是范本：**能嵌就嵌，不能嵌就开标签，再不行就复制命令**。

## 6. 客户端半体与供给链

每个插件可选声明浏览器半体（`package.json#dsh.client`）。宿主按
`/plugins/<id>/client.js`（或 combo 路由 `/plugins/??<id>/client.js&rev=<hash>`）供给，
`rev` 是**内容哈希**——猜 rev 必然 404。

- **产物入库**：`packages/*/client.js` 与 `packages/*/lib/**` 随源码提交，CI 有「产物 = 源码」闸门
  （`pnpm -r build` 后 `git diff --exit-code -- 'packages/*/client.js' ':(glob)packages/*/lib/**'`）。
  改源码**必须**重建产物；两条历史的 pathspec 坑（`'packages/*/lib'` 不递归、`'packages/*/lib/*'`
  多算一个）已在 2026-09-25 修掉，CI 那处 2026-10-03 起搬进 `scripts/check-artifacts.mjs`
  （`pnpm artifacts:check`），现状与实测见
  [conventions.md § 真机脚本与 CI 接线](./conventions.md#真机脚本与-ci-接线)。
- **纯逻辑抽模块**：要判对错的客户端逻辑抽成 `client-src/*.js` 纯模块 + vitest 用例，
  由构建脚本内联进单文件 `client.js`。理由与六条硬规矩见
  [conventions.md § 客户端半体](./conventions.md#客户端半体六条硬规矩)。
- **三代插槽**：客户端半体同时注册 `plugins.row.config`（官方新版行配置）、
  `settings.kit.item`、`settings.plugin.item`，一份产物在各代宿主上都能用。
- **界面文案的语言**：只认宿主提供的 `ctx.locale`（`@deepseek-ai/dsh-client-locale`），
  每个包自带 zh/en 目录、按同一段片段注册——方案与闸门见
  [i18n.md](./i18n.md)（本文不重复）。

## 7. 一条请求经过什么

```
浏览器 client.js
  └─ fetch('/api/dsh-<id>/…')          ← 相对路径，桌面版与浏览器都成立
       └─ 宿主插件路由
            ├─ kit.admitRoute()        ← 准入门：本机回环围栏；非本机交给宿主
            │                             已准入的 owner Peer（WebServer handler 第三参；
            │                             未传时查 connection.admit，旧宿主回退 requestRejection，见下表）
            ├─ kit.readJsonBody()       ← POST body 围栏（畸形/超限 → undefined → 400）
            └─ 业务：子进程 / SSH / 文件 / 宿主服务
```

四条**跨包一致**的约定，改任何插件都适用：

1. **回环围栏与准入**：全部路由先过回环围栏；变更端点另需**同源证明**（`Origin` /
   `Sec-Fetch-Site`），且来源检查必须排在 DNS 等异步分支**之前**。围栏实现只有一份
   （`@hyzyn/dsh-kit`），**分两档**：同步档 `isLoopbackRequest`（历史口径，语义未动）与
   加固档 `isLoopbackRequestStrict` + `hasSameOriginProof`（127/8 全段、别名 DNS 确认、
   桌面壳 Cookie 例外）；数据路由另可叠一层**准入** `admitRoute`（本机回环 ∪ 宿主已准入的
   **owner** Peer，见下表第二行）。**哪些包在哪一档**是安全假设的一部分，别按「顺手升级」改：

   | 包 | 闸门 | 变更端点的同源证明 |
   |---|---|---|
   | `docker` · `tty` · `dsh-mcp` · `loglens` | `isLoopbackRequestStrict`（原子 `docker` 那份上提到 kit） | 有（按**动作**判定，不是按方法）——`docker` / `tty` 两处 `/config` **整体豁免**（它是禁用后唯一的恢复入口）；`loglens` **按动作部分豁免**：`enabled` 免、`targets` 的增删改要同源证明；`dsh-mcp` 没有 `/config` 路由（配置走 `POST /api/dsh-mcp/servers/save`），**无豁免**；另有 `POST /api/dsh-mcp/restart`（重启某行 mcp-client 实例），同样**无豁免** |
   | `search` · `codegraph` · `env` · `profile` · `prompt` · `rss` | `kit.admitRoute(ctx, req, peer)`：同步档 `isLoopbackRequest` **∪** 宿主已准入的 **owner** Peer（WebServer handler 第三参；未传时查 `connection.admit`，旧宿主回退 `connection.requestRejection`）；非 owner 身份 403 | 无 |
   | `kit-settings` | 没有 HTTP 数据路由（只有设置卡片） | — |

   > **口径标注（2026-11-13 补；宿主接口在 2026-12-27 有变，见紧随其后的补注）**：
   > `search` · `codegraph` · `env` · `profile` · `prompt` ·
   > `rss` 六个包的数据路由改成**回环围栏 ∪ 宿主鉴权**，实现收敛到 kit 的 `admitRoute`（一份，
   > 六个包里的本地 `isLoopbackRequest` 副本一并删掉）。本机回环**维持同步档不动**——本机任意
   > 进程本来就能读这些结果，收紧它是全仓信任模型的活（[ROADMAP.md](../ROADMAP.md) 第 5 项），
   > 而且仓库真机脚本与裸 `curl` 依赖它；非本机（反代 / `--trusted-host`）交给宿主
   > `connection.requestRejection`：同一套 Host/Origin 围栏 + 浏览器会话或 API peer，未登录
   > **401**、Host 不被信任 **403**，与宿主 `/api` 一致（此前这些面板在反代 / 另一台机器访问下
   > 整块 403）。旧宿主没有这个服务、或服务上没有这个方法时，非本机请求退回同步档的 403。
   > 表里因此把这六个包单列一行，同步档不再有包**只**走它（`kit-settings` 无路由）——同步档
   > 仍作为 `admitRoute` 的兜底分支与 kit 的公共导出保留。

   > **口径标注（2026-12-27 补，DSH 0.4.0-rc.1 适配）**：`connection.requestRejection` 是 2026-11-13
   > 版准入所用的旧口（当时的最新宿主有它）；`0.3.0-rc.4` / `0.3.0-rc.5` / `0.4.0-rc.1`
   > 实测已移除，改为 `connection.admit(request)` 返回 `{ peer }` 或 `{ rejection }`，同时 WebServer
   > 路由 handler 的第三参就是已准入的 `Peer`（`0.4.0-rc.1` 升级指南最新条目只到 `alpha.3`，无其它
   > API 项）。`admitRoute(ctx, req, peer?)` 随之改为：本机回环照旧同步放行；非本机若 handler 已传
   > `peer`，只放行 `peer.principal.kind === 'owner'`，受限身份的 peer（如 remote-access 插件签发的会话）
   > 与缺 principal 的 peer 一律 403；未传 `peer` 时调 `connection.admit`，按返回的 `rejection` 原样映射
   > 401/403/503，返回 `peer` 再校验 owner，抛错或异形返回一律 403。更早宿主仍保留
   > `requestRejection` 回退分支；既无服务又两个口都没有才落回 loopback-only 403——上面「旧宿主没有
   > 这个服务」那段只对更早的档位成立。六个数据包的 handler 把第三参 `peer` 原样传给 `admitRoute`；
   > 对应 kit 版本 `0.8.4`。
   >

   > **部署后果（2026-11-14 补）**：上表按**闸门形式**分类，读者最容易问的却是「反代 /
   > 另一台机器上这个面板能不能用」，两者不是同一件事，所以单列这一条：
   >
   > - **`admitRoute` 的六个包**：非本机请求须同时满足 Host 在 `--trusted-host` 名单里、
   >   通过 Host/Origin 围栏，且身份是 **owner**（宿主已登录会话；remote-access 签发的受限身份不算）。
   >   未登录 **401**、Host 不被信任 **403**、受限身份 **403**、宿主暂不可用 **503**（按宿主返回值原样映射）。
   > - **加固档四包**（`docker` · `tty` · `dsh-mcp` · `loglens`）：非本机**一律 403**，是
   >   [ROADMAP § 5.4](../ROADMAP.md) 三条路里选定的 **③「维持回环专属」**——它们暴露的是变更与执行面，
   >   让远程会话拿到等于扩大暴露面。远程使用走 SSH 隧道（`ssh -L 3080:127.0.0.1:3080 <host>`）。
   > - 两侧的**本机访问**（`127.0.0.1` / `::1` / `localhost`）都放行且不要会话：真机脚本与裸
   >   `curl` 依赖这一点，它也是「换回 127.0.0.1 就好了」这句经验背后的机制。
   >
   > （2026-12-27 再补）`admitRoute` 的「旧宿主回退」分支只覆盖更早的档位：`0.3.0-rc.4` / `rc.5`
   > 与 `0.4.0-rc.1` 已改用 `admit` + 已准入 `peer`，由 kit 的新分支覆盖；只有既无 `admit` 也无
   > `requestRejection` 的**残缺宿主**才回落 loopback-only 403。所以正常升级路径上不会掉进那个 403
   > （2026-11-13 的旧口径实测见 ROADMAP § 已完成第 13 项；0.4.0-rc.1 实测见 ROADMAP 第 25 档）。

   > **口径标注（2026-10-11 加 `loglens` 时补）**：按 [conventions § 文档分档](./conventions.md#文档分档)
   > 纪律 3，旧数只加标注、不擅自改。上一段的「9 个插件」与上表「其余 7 个」**本来就不同源**：
   > 「9」= 围栏收敛进 kit 时**除 `kit-settings` 外**的插件数（它不依赖 kit）；「7」= **插件总数 − 加固档**
   > （加本包前 10 − 3 = 7，含 `kit-settings`）。两者分母不同、不是同一集合的划分（9 + 7 = 16 ≠ 10）。
   > **本次改动**：`loglens` 进**加固档** → 加固档 3 → 4、同步档仍是 7（11 − 4 = 7，成员与加包前那 7 个相同）；
   > 豁免口径也随之从「三处一致地豁免」变成「**3 个包整体豁免 + 1 个包按动作部分豁免**」的不对称，改表时要同时记这一笔。

   为什么不一刀切：全仓收敛到加固档要连信任模型一起定（[ROADMAP.md](../ROADMAP.md) 第 5 项），
   单包先升级只会让插件之间的安全假设不一致。加固档的成因与桌面版例外写在
   `packages/kit/src/http.ts` 的注释里（那边是唯一归宿）。
2. **能力开关不能凭空升**（2026-09-26 起，docker 两个 + tty 一个）：**危险能力**
   （`allowMutations` / `allowExec` / `allowProxyCommand`）有**两条**提权通道：
   ① **启动环境变量**（最严）：`DSH_DOCKER_ALLOW_MUTATIONS=1` 这类，判定源是宿主的**启动
   环境快照**（只认继承来的 `process` 层，`project-env` / `user-env` 一律不算）；
   ② **就地提权**（免重启；docker 与 tty 都已接入）：页内点开关 → 面板给出一条在宿主上
   「落地一个随机名文件」的命令 → 宿主发现该文件即授权（`packages/kit/src/elevation.ts`）。
   授权落 `<DSH home>/dsh-kit/capability-grants.json`（0600）、确认目录
   `<DSH home>/dsh-kit/grant-confirm/`（0700）——**收在 kit 自己的一级子目录**里，而不是平铺在
   DSH 主目录：那一层是所有所有者共用的（官方 `sessions/` `storages/`，本仓 `tty/` `rss-digest/`），
   机制名不带归属就会与官方或别的插件撞名（kit D08）；路径只在 `capabilityPaths()` 里拼一次。
   授权是**持久**的（重启后直接生效、不再确认），所以载入也要审计（`auditLoadedGrants`，kit D09）。
   HTTP 侧**永远可以关掉**它们（紧急刹车不能依赖重启），但给 `true` 而无授权一律 400。

   为什么需要这一条：上面那条围栏 + 同源证明**都拦不住跨站页面与页内脚本**——它们能发
   HTTP，也能自己填 `Sec-Fetch-Site: same-origin`（那是请求头，不是凭据）。于是危险能力
   **曾经**可以被一次 `POST /config {allowMutations:true}` 打开，而 docker socket
   等价目标主机 root。为什么不是给 `/config` 加一次性 token：`/config` 是插件被禁用后
   **唯一**的恢复入口，token 化等于把用户锁在外面（细节与取舍见 ROADMAP 第 5 项）。

   授权存储**按目录共享一个实例**（`sharedGrantStore(dir)`）：能力判定是模块级单例，而存储是
   「首查读盘 + 进程内缓存」，各插件各 `new` 一个就会各自拿一份快照副本、后写的授权在别的插件眼里
   不存在（真机实测 → kit D11）。

   约定实现只有一份（`packages/kit/src/capability.ts`）：`bindCapabilitySources(ctx, grants)`
   在插件 `apply()` 第一行绑定两条通道的来源；`capabilityGranted(spec)` / `capabilityGrantVia(spec)`
   回答「有没有授权 / 由哪条通道授权」；`capabilityDeniedMessage(spec)` 给 400 文案；
   `capabilityHowTo(spec)` 给界面提示（**必须把通道说清**：哪条变量、要不要重启，并点明
   `.env` 与 `~/.dsh/env.yml` **不算**授权——它俩在启动快照里根本不算「启动环境」）。
   `/elevate` 三条子路由全部 POST、全部要求同源证明。客户端按快照里的
   `allowMutationsGranted` / `allowProxyCommandGranted`（docker 另有 `*Configured` /
   `*GrantSource`）渲染开关、未生效徽标与撤销入口。
   **威胁模型边界**：拦住的是**跨站页面**与**页内脚本**（第三方插件的 client 半体 / XSS）；
   能在本机执行命令的同用户进程**不在模型内**——它读得到自己那次 `begin` 的响应、写得了
   那个文件，本来也就能读 `~/.dsh/.credentials.yaml`、直接跑 `docker`。要拦它只有 OS 级同意
   （原生对话框 / polkit）——**但这句话只对「没那么顺手」成立，不是结构性屏障**：那个进程
   能自己 spawn 一个同名对话框、能合成点击，也能直接写那个 grant 文件。2026-10-07 立项的
   [os-consent-plan.md](./os-consent-plan.md) 把这条边界逐条实测了一遍。

   **同一条边界还适用于「能力面」**（2026-10-07 补）：上面那句「拦页内脚本」只对**被闸的那条
   通道**成立。一个部署里可能有不等价的第二条入口，它不在任何 `DSH_*_ALLOW_*` 的管辖内——
   实例就是 docker 的 `allowExec`：它管 `/exec` 与 `docker_exec`（本插件自持的一次性 exec），
   而容器卡片「终端」按钮跑 `docker exec -it`、经 tty 的 `ttyTerminal` / WS `spawn` 帧承载，
   那条通道**不检查 `allowExec`**，页内脚本由此拿到的命令面比一次性 exec 更强（tty 的 `spawn`
   帧收任意 `command`）。这是**刻意的取舍**（交互式进入容器是只读巡检的主路径，且它归 tty——
   PTY 的所有者），但**对外文案不许**把它说成「docker exec 一律需要授权」；评估一个部署的真实
   命令面要把它装的所有能力面一起看。落到具体包的那一半写在各包（docker README 的「已知限制」、
   `packages/kit/src/capability.ts` 的威胁模型边界）。

   **与之互补的第二层：会话权限档位闸（tier gate，2026-10-07 起）**。能力开关管**注册不注册**
   （宿主级、持久授权）；档位闸管**已注册的这一次调用放不放行**（逐调用、随会话档位即时变）——
   防的对手也不同：前者拦页面与脚本凭空提权，后者把「被误导的 agent」的关键动作拉回人的视野。
   插件在 `tools/pre-execute` 瀑布上挂监听（实现只有一份：kit 的 `tier-gate.ts`，docker / tty /
   loglens 各出一张工具分类表），每次调用解析会话的有效档位（`sandboxPolicy.resolve` × 审批策略），
   按矩阵决定放行 / 走宿主 approval 服务逐次询问 / 拒绝；受限档下 `write` / `exec` 类必问或必拒，
   完全权限档零询问（该档审批策略是 `never`，ask 会被确定性拒绝），Auto review 档插件让位给
   宿主的模型预审。服务未组合（老宿主）时不闸 + 启动审计一行；监听器永不 claim `allow`
   （要么 `next()` 透传，要么 `deny` / `ask`）。机制推演、决策矩阵与运行时证据见
   [permission-tier-plan.md](./permission-tier-plan.md)；各包的分类表在其 `src/` 里（`tty` / `docker` 在 `index.ts`、`loglens` 在 `tools.ts`）
   （`TTY_TIER_CLASS` / `DOCKER_TIER_CLASS` / `LOGLENS_TIER_CLASS`，与注册处对账的守卫测试在各包 test）。
3. **body 围栏**：`readJsonBody` 对畸形 / 超限 / 空 body **返回 `undefined` 而不抛错**——
   调用方必须把 `undefined` 当 **400**，**不能**当「没传这个字段」。写操作尤其。
4. **截断要有信号**：任何截断（列表、日志、输出）都要显式报 `truncated` / 计数说明，
   **不许静默少列**。这是本仓库历史上出现最多的一类缺陷。

## 8. 文档在哪一层

见 [conventions.md § 文档分层](./conventions.md#文档分层)。一句话：
**L0 管跨包（本目录）· L1 管包内（`packages/<pkg>/`）· L2 是代码注释。**
每类知识只在**一个**层级展开，其他位置只引用不复制。
