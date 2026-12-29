# dsh-plugin-kit · DSH 插件全家桶

中文 | [English](README.en.md)

<p align="center">
  <img src="https://img.shields.io/github/v/release/hyzyn/dsh-plugin-kit?style=flat-square" alt="Version">
  &nbsp;
  <img src="https://img.shields.io/github/stars/hyzyn/dsh-plugin-kit?style=flat-square" alt="Stars">
  &nbsp;
  <img src="https://img.shields.io/github/forks/hyzyn/dsh-plugin-kit?style=flat-square" alt="Forks">
  &nbsp;
  <img src="https://img.shields.io/npm/v/@hyzyn%2Fdsh-all?style=flat-square&label=npm" alt="npm">
  &nbsp;
  <img src="https://img.shields.io/npm/dt/@hyzyn%2Fdsh-all?style=flat-square&label=downloads" alt="Downloads">
  &nbsp;
  <a href="https://github.com/the-shop/mitnc/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.0-red.svg" alt="License: MITNC-1.0"></a>
</p>

<p align="center">
  <strong>DeepSeek Harness（DSH）Web GUI 的插件全家桶</strong><br>
  <em>日志查询 · 环境变量 · MCP 服务器 · Prompt · Profile · RSS · 全局搜索 · Codegraph 集成 · 终端面板 · 容器面板 · 插件脚手架</em>
</p>

<p align="center">
  <code>dsh plugin --profile web add @hyzyn/dsh-all</code><br>
  <sub>一次装齐，重启 <code>dsh web</code> 生效 · 只想要其中几个 → <a href="#快速开始">按需安装</a></sub>
</p>

<p align="center">

[是什么](#是什么) · [包索引](#包索引) · [快速开始](#快速开始) · [开发新插件](#开发新插件) · [文档地图](#文档地图) · [参与贡献](#参与贡献)

</p>

## 是什么

dsh-plugin-kit 是给 DeepSeek Harness（DSH）Web GUI 用的通用插件集合。所有插件都走官方 profile
机制挂载到 `dsh web`，**不改 DSH 源码**；可以逐个安装，也可以用聚合包一次装齐。

<table>
<tr>
<td><img src="https://cdn.jsdelivr.net/gh/hyzyn/dsh-plugin-kit@main/docs/dsh-plugin-kit-tty.png" alt="终端面板：xterm 弹窗 + 完整模式服务器状态条（CPU / 内存 / 磁盘 / 在线 / TCP / 温度 / 网络）+ 资源明细浮层（每核柱 / 上下行双线 / Top 进程）" width="400"></td>
<td><img src="https://cdn.jsdelivr.net/gh/hyzyn/dsh-plugin-kit@main/docs/dsh-plugin-kit-docker-dock.png" alt="Docker 容器面板：会话右侧栏标签，与对话同屏" width="400"></td>
</tr>
<tr>
<td><img src="https://cdn.jsdelivr.net/gh/hyzyn/dsh-plugin-kit@main/docs/dsh-plugin-kit-rss-view.png" alt="RSS「今日值得读」：当日条目按分类与来源分区，可搜索、按分类筛选与刷新" width="400"></td>
<td><img src="https://cdn.jsdelivr.net/gh/hyzyn/dsh-plugin-kit@main/docs/dsh-plugin-kit-search-query.png" alt="全局搜索：输入 codegraph，结果按最近会话 / 历史会话 / Prompt / MCP 工具 / 设置分组" width="400"></td>
</tr>
</table>

按「配置类」→「面板类」→「开发类」排：

| 能力 | 原生 `dsh web` | dsh-plugin-kit |
|---|---|---|
| MCP 服务器 | 手改 patch / 命令行 | 可视化卡片 + 连接测试 + 保存后热加载 |
| 环境变量 | 手改 `env.yml` / 命令行 | Web GUI 卡片，保存即写入 `process.env` |
| Prompt 管理 | 手改配置 | 可视化编辑 + 版本管理 / A/B 测试 / 导出分享 |
| Profile 管理 | 命令行 | 可视化创建 / 复制 / 重命名 / 删除 |
| RSS 聚合 | 无 | 多源订阅 + 每日「今日值得读」+ 可选 AI 摘要（跟随宿主默认模型，零配置） |
| 全局搜索 | 仅会话标题 / 内容 | 侧边栏一处全文检索历史会话、Prompt、MCP 工具与设置面板 |
| 终端面板 | 无 | xterm.js 多标签真实 PTY + SSH 直连（连接簿 / 指纹钉扎 / 断线重连）+ SFTP 双栏直传；注册 `tty_*` / `sftp_*` 工具 |
| Docker 容器面板 | 无 | 容器 / 镜像 / Compose / 实时日志与统计 / 多目标总览；**默认只读**，变更与 exec 需显式开关；注册 `docker_*` 工具 |
| 日志查询 | 无 | **新**：Elasticsearch / OpenSearch 归一化成一个查询面（Docker 走现成 `docker_logs`；Loki 适配器在仓库里但**本版不在界面开放**）；面板里直接查 + 时间分布 + 分组榜；注册 `loglens_*` 工具（全 read 档） |
| Codegraph 集成 | 无 | 代码图谱卡片：索引状态 / 符号搜索 / 调用链 / 影响面 / 一键 sync-index |
| 插件开发 | 手写样板 | `pnpm create-plugin` 脚手架 + `@hyzyn/dsh-kit` 共享工具库 |

> **每个插件的完整功能、截图与注意事项在它自己的 README 里**（见下表）。本文件只讲「是什么 + 装哪个」。

## 包索引

**1 个共享库 + 11 个功能插件 + 1 个聚合包**；包之间的关系、依赖方向与跨插件协作见
[docs/architecture.md](docs/architecture.md)。

| 包 | 干什么 | 文档 |
|---|---|---|
| `@hyzyn/dsh-kit` | **库**（非插件）：宿主半体共享工具——HTTP 回环围栏、托管区块、`!!js` 表达式、服务读取 | [README](packages/kit/README.md) · [DEFECTS](packages/kit/DEFECTS.md) |
| `@hyzyn/dsh-env` | 环境变量 / 密钥管理 | [README](packages/env/README.md) |
| `@hyzyn/dsh-mcp` | MCP 服务器配置卡片，保存后热加载 | [README](packages/mcp/README.md) |
| `@hyzyn/dsh-prompt` | systemPrompt 编辑 / 版本 / A/B | [README](packages/prompt/README.md) |
| `@hyzyn/dsh-profile` | `~/.dsh/profiles` 图形化管理 | [README](packages/profile/README.md) |
| `@hyzyn/dsh-kit-settings` | 在官方「设置」里补一行「插件配置」入口 | [README](packages/kit-settings/README.md) |
| `@hyzyn/dsh-rss` | RSS 聚合 → 每日「今日值得读」 | [README](packages/rss/README.md) |
| `@hyzyn/dsh-search` | 侧边栏全局搜索（⌘ / Ctrl + K） | [README](packages/search/README.md) |
| `@hyzyn/dsh-codegraph` | 代码图谱卡片 + MCP 托管 + 采纳率测量 | [README](packages/codegraph/README.md) · [DEFECTS](packages/codegraph/DEFECTS.md) · [ROADMAP](packages/codegraph/ROADMAP.md) |
| `@hyzyn/dsh-tty` | 终端面板：PTY / SSH / SFTP / 隧道 | [README](packages/tty/README.md) · [DEFECTS](packages/tty/DEFECTS.md) · [ROADMAP](packages/tty/ROADMAP.md) |
| `@hyzyn/dsh-docker` | Docker 容器面板（本机 / SSH），默认只读 | [README](packages/docker/README.md) · [DEFECTS](packages/docker/DEFECTS.md) · [ROADMAP](packages/docker/ROADMAP.md) |
| `@hyzyn/dsh-loglens` | **新**：日志查询——Elasticsearch / OpenSearch / Docker 归一化查询前端 + `loglens_*` 工具（**只读**，无写操作） | [README](packages/loglens/README.md) · [DEFECTS](packages/loglens/DEFECTS.md) · [ROADMAP](packages/loglens/ROADMAP.md) |
| `@hyzyn/dsh-all` | 聚合安装包：一条 bundle patch 挂载上面 11 个插件 | [README](packages/all/README.md) |

## 快速开始

### 系统要求

- 已安装 DeepSeek-Harness，`dsh web` 可正常启动。**当前适配二十七档基线：DSH `0.1.7-rc.2`、`0.2.0-rc.1`、
  `0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.1-alpha.5`、`0.2.1-rc.1`、`0.2.1-rc.2`、`0.2.1-rc.3`、`0.2.1-rc.4`、`0.2.1-rc.5`、`0.2.2-alpha.3`、`0.2.2-rc.1`、`0.2.2-rc.2`、`0.2.2-rc.3`、`0.2.2-rc.4`、`0.2.2-rc.5`、`0.3.0-alpha.1`、`0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-alpha.2`、`0.4.0-rc.1`、`0.4.0-rc.2` 与 `0.4.1-alpha.1`**。
  `0.4.0-rc.1` 是 0.4.0 线内的显式声明：升级指南最新条目仍停在 `v0.4.0-alpha.3`（LLM 映射声明，本仓零引用），主题令牌仍为 453 条，官方判定器 25 档全放行；Codegraph 从工作区的默认环境读取主目录、全局搜索优先使用独立会话索引（自 `0.4.0-alpha.2` 起），旧宿主仍走原接口。
  `0.4.0-rc.2` 同样是 0.4.0 线内的显式声明、引用面零差异：升级指南最新条目仍停在 `v0.4.0-alpha.3`，主题令牌仍为 453 条，官方判定器 26 档全放行；本仓引用的宿主接口未变（新增的布局 CSS 变量与宿主写文件权限改动均不在本仓引用面内），旧宿主仍走原接口。
  `0.4.1-alpha.1` 是 0.4.1 线的首个显式声明档：升级指南新增 17 条，涉及 Cordis 监听器返回 `false` 语义、fiber 存活 / 错误类、文件写入选项与若干宿主服务接口；本仓引用面零差异，官方判定器 27 档全放行，主题令牌 453 → 455 条（新增 `--dsw-alias-markdown-quote-bar` 与 `--dsw-corner-radius-scale`），旧宿主仍走原接口。
  `0.1.6-alpha.2` 及更早不再支持（此前的版本中，**`0.3.0-alpha.1` 是一次
  真换档**——`0.3.0` 线把 `ctx.tools.schemas()` **整个删掉**、换成 `getAll()`，本仓 4 处消费已改成
  「两个名字都认」的回退（不然只读档工具裁剪 / MCP 按需加载 / 全局搜索的 MCP 通道会**静默失效**，
  单测还照样全绿）；执行器同时拆成 root registry（`dsh-tool-executor-native` →
  `dsh-tool-registry-native`）；主题令牌 450 → 453（+3 / 0 删除，快照已随档重建）、客户端槽
  116 → 149（+35 / −2 / 0 改名，本仓注册的 6 条全存活）；宿主自带的 Node 下限也抬到
  `^24.22.3 || >=26.13.1`（本仓开发下限仍是 22.19）；`0.3.0-rc.1` 则是同一 0.3.0 线内的
  **显式声明、引用面零差异**档——alpha.1 → rc.1 逐文件比对：包集合一致、本仓 import 的宿主包
  `lib/` 全部逐字节相同，唯一真实变化是客户端槽 149 → 150（新增
  `conversation.session.panel.activity.item.actions`，本仓零注册）与官方 bundle 清单里
  `dsh-cua-bundle` 的位置，主题令牌仍是 453；`0.3.0-rc.2` 也是**显式声明、引用面零差异**档——rc.1 → rc.2 逐文件比对：宿主包集合只少了随 CUA 内置化退休的 `dsh-cua-bundle`，本仓 import 的宿主运行代码 `lib/` 全部逐字节相同（`dsh-tools` / `dsh-session-projection` / `dsh-client-modules` / `dsh-base` 只改文档链接注释；`dsh-app-boot` 仅新增 CUA bundle 迁移、判定器逐字节相同；`dsh-client-ui-theme` 逐字节相同、主题令牌仍 453），客户端槽 150 → 151（新增 `plugins.item.control`，0 删除 / 0 改名，本仓注册的 6 条全存活），CUA 移入内置 `ui-cua` 配置、官方 bundle 清单随之调整，本仓对 CUA 零引用；`0.3.0-rc.3` 同样是**显式声明、引用面零差异**档——rc.2 → rc.3 逐文件比对：389 个宿主包集合一致、`dsh` 依赖集合 98 → 98、`engines.node` 不变，`cordis` / `cordis-plugin-loader` / `schemastery` / `cosmokit` / `cordis-plugin-group` / `-include` / `-timer` 只抬补丁位且代码逐字节相同，本仓 import 的宿主包 `lib/`（含判定器 `dsh-app-boot`、`dsh-tools`、`dsh-mcp-client`、`dsh-user-approval`、`dsh-client-ui-theme`）全部逐字节相同，主题令牌仍 453；客户端槽 151 → 152（仅新增 `app-cast.overlay`，0 删除 / 0 改名，本仓注册的 6 条宿主槽全存活）。真实变化集中在 CUA（`ui-cua` 在 macOS / Windows 默认开启、内置 `computer-use` 技能默认提供、`app-cast` 覆盖层）、用户提问 / 审批倒计时（`dsh-user-questions` 新增 `watchTimeout` / `holdTimeout` 与 `autoReject`）与聊天预设（`dsh-tool-registry-native` 新增可选 `allow`、`dsh-working-directory-context` 新增 `required: false`，内置 chat 预设只保留 `web_search` / `web_fetch` 并省略工作目录提示）；本仓对这些接口与预设零引用，无需改插件代码。`0.3.0-rc.4` 同样是**显式声明、引用面零差异**档——rc.3 → rc.4 逐文件比对：389 个宿主包集合一致、`dsh` 依赖集合 98 → 98、`engines.node` 不变；378 个 `dsh-*` 宿主包统一从 `0.3.0-rc.3` 升到 `0.3.0-rc.4`，`cordis` / `cordis-plugin-loader` / `cordis-plugin-include` / `cordis-plugin-timer` / `schemastery` / `cosmokit` 保持原位，`cordis-plugin-group` 仅 npm 树（1.2.1）与 pnpm 树（1.2.0）解析差异、源码逐字节相同；本仓 import 的宿主包 `lib/`（含判定器 `dsh-app-boot`、`dsh-tools`、`dsh-mcp-client`、`dsh-user-approval`、`dsh-client-ui-theme`）全部逐字节相同，主题令牌仍 453；客户端槽声明无增删（165 → 165，本仓注册的 6 条宿主槽全存活）。真实 `lib/` 差异仅落在 2 个本仓引用面之外的包：`dsh-tool-bash` 把内置 `bash` 工具 `description` 从执行 / 回放 schema 的必填位移到模型参数包装层（执行与 `presentBashCall` 容忍省略），`dsh-client-ui-tool` 的 `terminal-card-model` 配合按 `meta.cwd` 识别无 description 的一次性 bash；本仓不注册 `bash` 工具、不 import `dsh-client-ui-tool`、不消费 `presentCall` / 工具参数 `required`，零引用，无需改插件代码。`0.3.0-rc.5` 同样是**显式声明、引用面零差异**档——rc.4 → rc.5 逐文件比对：389 个宿主包集合一致、`dsh` 依赖集合 98 → 98、`engines.node` 不变；378 个 `dsh-*` 宿主包统一从 `0.3.0-rc.4` 升到 `0.3.0-rc.5`，`cordis` / `cordis-plugin-loader` / `cordis-plugin-include` / `cordis-plugin-timer` / `cordis-plugin-group` / `schemastery` / `cosmokit` 保持原位；本仓 import 的宿主包 `lib/`（含判定器 `dsh-app-boot`、`dsh-tools`、`dsh-mcp-client`、`dsh-user-approval`、`dsh-client-ui-theme`）全部逐字节相同，主题令牌仍 453，客户端槽声明无增删（164 → 164，本仓注册的 6 条宿主槽全存活）。原始字节比对中另 5 个包（`dsh-exec-host` / `dsh-timeline` / `dsh-client-ui-connectors` / `dsh-client-ui-settings-account` / `dsh-client-ui-settings-general`）只差版本串；有非版本串差异的 5 个包全部在本仓引用面之外——`dsh-tool-pwsh` 把内置 `pwsh` 工具的 `description` 在执行 / 回放 schema 中可选化（模型参数层仍必填，与 rc.4 的 `dsh-tool-bash` 同形态）、`dsh-client-ui-tool` 的 `terminal-card-model` 按 `meta.cwd` 识别一次性 `pwsh` 并把超时转后台任务的标记按无退出码路径处理、`dsh-cua-macos` 换原生 helper 的 bundle hash、`dsh-client-modules` 仅内嵌 commit 串（`63fc956` → `2166715`）、`dsh-client-ui-sidebar` 仅内嵌版本与 commit 串（`0.3.0-rc.4-63fc956` → `0.3.0-rc.5-2166715`）；本仓不注册 `bash` / `pwsh` 工具、不 import `dsh-client-ui-tool` / `dsh-cua-macos` / `dsh-client-modules` / `dsh-client-ui-sidebar`，不消费 `presentCall` / 工具参数 `required`，零引用，无需改插件代码。`0.2.2-alpha.3` 移除了一个
  主题令牌，rss / search 的侧栏 hover 已随档适配；`0.2.1-alpha.5` 带着判定器、`engines.dsh`、凭据与
  macOS picker 的真实行为变化；`0.2.2-rc.2` 的宿主 API 面零改动，但主题令牌表扩了 36 个
  （414 → 450，只增不删），快照已随档重建；`0.2.2-rc.4` 带着 `dsh-llm` 的新错误码
  `CONTENT_REFUSED`（`dsh-llm-deepseek` 随之给 `refusal` 停止原因加了处理），但本仓 `src` 对
  `dsh-llm` 零导入；`0.2.2-rc.5` 改了**网页搜索的 provider 选择**（`dsh-web` 的 `WebSearchRequest`
  多一个可选 `llmProvider`，未配置搜索 provider 时按模型请求的路由选），但本仓对 `ctx.web` /
  `searchProvider` 那条接缝全仓零引用；其余七档对宿主
  零差异——`0.2.2-rc.1` 逐文件比对只有 4 个客户端的版本串变了，`0.2.2-rc.3` 则是本仓 import 的
  宿主包 `lib/` 逐字节相同、主题令牌 450 → 450，新增的两条客户端槽本仓零注册。逐条证据见
  [`scripts/check-dsh-peers.mjs`](./scripts/check-dsh-peers.mjs) 头部的 cohort 说明）。
- 兼容性由每个可安装插件在 `peerDependencies` 里声明的 `@deepseek-ai/dsh` 范围保证，DSH 在**安装前**
  与**启动时**各校验一次。被拦下长什么样、怎么临时放行 → [docs/troubleshooting.md § 兼容性校验](docs/troubleshooting.md#兼容性校验)。
- npm 安装无额外要求；从仓库源码安装需要 Node.js >= 22.19 与 pnpm 10（低于此版本 `pnpm install`
  会**直接失败**，不是警告——判据见 [docs/conventions.md § 环境下限](docs/conventions.md#环境下限声明--engine-strict-才真的会拦)）。
  宿主自己的 Node 下限由宿主声明：`0.2.2-alpha.3` 起要求 **Node >= 24.9**（CI 的挂载车道已切到 Node 24），
  但本仓的开发下限仍是 `22.19`——老 cohort 继续在 Node 22 上工作。
  npm 侧只会打 `EBADENGINE` 提示、不阻塞安装。

### 从 npm 安装

**推荐按需装**——下面一行一个包，只装你要的。从「配置三件」起步最省（`env` / `mcp` / `prompt`，
都不向模型注册工具）：

```sh
dsh plugin --profile web add @hyzyn/dsh-env          # 环境变量 / 密钥
dsh plugin --profile web add @hyzyn/dsh-mcp          # MCP 服务器
dsh plugin --profile web add @hyzyn/dsh-prompt       # systemPrompt
dsh plugin --profile web add @hyzyn/dsh-profile      # Profile 管理
dsh plugin --profile web add @hyzyn/dsh-kit-settings # 设置里的「插件配置」入口
dsh plugin --profile web add @hyzyn/dsh-rss          # RSS「今日值得读」
dsh plugin --profile web add @hyzyn/dsh-search       # ⌘/Ctrl+K 全局搜索
dsh plugin --profile web add @hyzyn/dsh-codegraph    # 代码图谱卡片
dsh plugin --profile web add @hyzyn/dsh-tty          # 终端面板（PTY / SSH / SFTP）
dsh plugin --profile web add @hyzyn/dsh-docker       # Docker 容器面板
dsh plugin --profile web add @hyzyn/dsh-loglens      # 日志查询（ES / OpenSearch / Docker）
```

包名、一句话说明与各自的文档见上方 [包索引](#包索引)。

**装之前知道一件事：各包动到的面不一样**（细节在各包 README；机制见
[docs/architecture.md § 7](docs/architecture.md#7-一条请求经过什么)）：

| 装了它 | 意味着 |
|---|---|
| **给模型注册工具**，真正改变 agent 能力 | `tty`（`tty_*` / `sftp_*`——真实的 shell / SFTP 通道）· `docker`（`docker_*`）· `loglens`（`loglens_*`，全部 **read** 档：只查你配置的日志后端）· `codegraph`（替宿主托管 codegraph MCP 行，于是 `mcp__codegraph__*` 进模型工具箱） |
| **只往 systemPrompt 添一段** | `rss`（「今日值得读」那段）· `search`（插件能力公告）；`prompt` 卡片做的本身就是编辑 systemPrompt |
| **只动你自己的配置与界面** | `env`（保存即写进宿主的 `process.env`，环境变量仍是你自己的配置）· `profile` · `kit-settings` · `mcp`（它是配置入口——自己不加工具，你填进去的服务器会） |

一次装齐就是聚合包，**权限敞口是各包的并集**——不知道要哪个就先别装它：

```sh
dsh plugin --profile web add @hyzyn/dsh-all              # 聚合安装包
dsh plugin --profile web add @hyzyn/dsh-plugin-kit       # 仓库根 bundle（同样挂载全家桶）
```

装完**重启** `dsh web`，插件配置页里出现全部条目即生效；条目没出现多半就是没重启，
也可以用 `dsh --profile web --dump-config` 确认插件配置层已挂载。
卸载：`dsh plugin --profile web remove @hyzyn/dsh-all`（或对应子包名），再重启。

> **配置入口在哪一版**：DSH ≥ `0.1.6-alpha.2` 有**两个**入口，指向同一份配置——侧边栏
> **「插件」**→ 选插件 → 该行的「配置」（官方新版两视图页面），以及**设置 →「插件配置」**
> （与「通用设置」平级的一行，由 `@hyzyn/dsh-kit-settings` 提供）。
> 客户端半体同时注册三代插槽（`plugins.row.config`、`settings.kit.item`、`settings.plugin.item`），
> 一份产物在各代上都能用。
> 这份配置本身落在**当前 profile 的插件 entry**（`cordis.patch.yml` 用户层），不再是全局 `settings.yaml`
> section，见 [术语表](docs/glossary.md)。

装不上 / 卡片不出现 / **插件整体消失** / 接口报 401、403 → [docs/troubleshooting.md](docs/troubleshooting.md)。

### 从 GitHub 仓库安装（开发调试）

仓库根目录本身也是一个 DSH bundle（`package.json#dsh.bundle.patch`，由 `pnpm aggregate` 生成）：

```sh
git clone https://github.com/hyzyn/dsh-plugin-kit.git
cd dsh-plugin-kit
pnpm install
pnpm build

dsh plugin --profile web add link:$(pwd)   # 根包即 bundle，等价于安装 @hyzyn/dsh-all
dsh web
```

> ⚠️ 如果 web profile 里已经装过 `@hyzyn/dsh-all` 或任一 `@hyzyn/dsh-<包名>`，
> 不要再 add 根包（或 `packages/all`），否则插件行重复挂载会在启动时报
> `duplicate loader entry id`。

> 只想用某个子包：最后一步改为 `dsh plugin --profile web add link:$(pwd)/packages/<name>`。

> 根包声明了 `dsh` 字段后，GitHub 的 DSH 插件市场会把本仓库识别为 DSH 插件（cordis-plugin）。

## 开发新插件

```sh
pnpm create-plugin <name> [id]
# 例：pnpm create-plugin timer          → packages/timer（@hyzyn/dsh-timer，插件 id: timer）
# 例：pnpm create-plugin pet-tracker pt → packages/pet-tracker（插件 id: pt）
```

脚本会复制 `templates/hello` 模板、替换包名与插件 id，并自动更新聚合包。然后编辑
`packages/<name>/src/index.ts`，构建后本地调试：

```sh
pnpm --filter @hyzyn/dsh-<name> build
dsh plugin --profile web add link:$(pwd)/packages/<name>
```

**新包要建哪些文档、多长、编号怎么起**，**插件包的解剖**（`dsh.bundle.patch` / `cordis.patch.yml` /
`src/index.ts` / `dsh.client`），以及**六条容易踩的硬规矩**（客户端半体的地址来源、逻辑抽模块、
点击委托作用域、样式变量名与取值等）
→ [docs/conventions.md § 客户端半体](docs/conventions.md#客户端半体六条硬规矩)。

## 文档地图

| 想知道 | 看 |
|---|---|
| 项目是什么、装哪个 | 本文件 |
| 刚上手，想先建立全局（按顺序读） | [docs/architecture.md](docs/architecture.md) → [docs/conventions.md](docs/conventions.md) → [docs/agent-real-test.md](docs/agent-real-test.md) |
| 13 个包怎么协作、依赖方向、谁写哪个配置文件 | [docs/architecture.md](docs/architecture.md) |
| 命名 / 提交 / 文档分层 / 编号规范 / 插件解剖 | [docs/conventions.md](docs/conventions.md) |
| 术语（宿主半体、托管区块、TOFU、三代插槽…） | [docs/glossary.md](docs/glossary.md) |
| 装不上、卡片不出现、插件整体消失、接口 401/403、已知限制 | [docs/troubleshooting.md](docs/troubleshooting.md) |
| 真机测试怎么跑、什么算通过 | [docs/agent-real-test.md](docs/agent-real-test.md) |
| 某个跨包方案的完整设计与验收（跳板机 / 就地提权 / i18n…） | `docs/` 下的 `*-plan.md` 与 `i18n.md`，由 [conventions.md 的知识归属表](docs/conventions.md) 路由 |
| Windows 11 真机环境搭建 | [scripts/windows/README.md](scripts/windows/README.md) |
| 开发环境里插件与宿主的 runtime 链接 | [docs/link-dsh-runtime.md](docs/link-dsh-runtime.md) |
| 跨包待办 | [ROADMAP.md](ROADMAP.md) |
| 发版流程（含 cohort 变更清单） | [RELEASING.md](RELEASING.md) |
| 某个包怎么用 | `packages/<pkg>/README.md` |
| 某个编号是什么意思 | `packages/<pkg>/DEFECTS.md` |

## 参与贡献

- 新插件用脚手架生成：`pnpm create-plugin <name> [id]`，避免手写样板。
- 提 issue 走模板（**Bug 报告** / **功能请求**，空白 issue 已关闭）：必填的环境 / 版本 /
  复现步骤 / **自查结果**对应 [docs/troubleshooting.md](docs/troubleshooting.md#通用顺序) 的
  通用顺序，填全了才有人能在第一轮定位。格式约束见
  [docs/conventions.md § Issue](docs/conventions.md#issue提-issue-的格式约束)。
- 提交信息遵循 Conventional Commits（如 `fix(mcp): 修复连接测试超时`），
  用户可见变更请附截图或验证证据。
- 提交前过门禁：`pnpm typecheck && pnpm build && pnpm test && pnpm aggregate`；
  增删插件后必须跑 `pnpm aggregate` 重新生成 `packages/all` 聚合清单。
- 命名 / 编号 / 文档分层等完整规范见 [docs/conventions.md](docs/conventions.md)。

## 许可证

本仓库以 [MIT + NO CLAUDE License 1.0（MITNC-1.0）](LICENSE) 授权。

## 贡献者

<div align="center">

**喜欢这个项目？点个 Star。**

[报告 Bug](https://github.com/hyzyn/dsh-plugin-kit/issues) · [请求功能](https://github.com/hyzyn/dsh-plugin-kit/issues) · [查看 Releases](https://github.com/hyzyn/dsh-plugin-kit/releases)

</div>
