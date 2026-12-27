# @hyzyn/dsh-search

中文 | [English](README.en.md)

> DSH 侧边栏「全局搜索」入口（**⌘ / Ctrl + K** 同样唤出）：命令面板式搜索，一处找到历史会话、Prompt、MCP 工具与设置。

## 特性

- **本地缓存先出结果**：不发请求、零延迟——先用缓存渲染，再补齐远端结果。
- **四类目标统一检索**：历史会话、Prompt、MCP 工具、设置面板在同一面板内分组呈现。
- **键盘优先**：⌘/Ctrl+K 唤出；行 = 图标 + 标题（可带副标题）+ 右侧元信息 + 快捷键胶囊。
- **结果可直接跳转**：命中即跳，不必先定位它在哪个设置页。

![全局搜索插件](https://cdn.jsdelivr.net/gh/hyzyn/dsh-plugin-kit@main/docs/dsh-plugin-kit-search.png)
![全局搜索的检索结果（最近会话 / 历史会话 / Prompt / MCP 工具 / 设置分组）](https://cdn.jsdelivr.net/gh/hyzyn/dsh-plugin-kit@main/docs/dsh-plugin-kit-search-query.png)

## 面板行为

**打开即出内容**（不发请求，零延迟）：

- **最近**：浏览器端 `ctx.sessions.list` 快照里的最近会话（过滤空会话与 subagent 会话），右侧是相对时间；最多列 8 条（`RECENT_SESSION_LIMIT`），空查询与搜索时用同一个上限，前 8 条带 `⌥/Alt + 数字` 快捷键；
- **快捷操作**：新会话 / 打开文件夹 / 打开设置 / 隐藏（显示）侧栏入口 —— 目标不存在（例如没装目录选择器插件）时该行不出现；
- **设置**：设置一级大类**实时**取自客户端 slots 注册表的 `settings.section` 槽 —— 皮肤 / 宠物 / 侧边卡片 / Web 插件 / 创意工坊 / 使用统计 / 会话归档管理这类第三方插件注册的大类也会出现，顺序与设置窗导航一致；行内关键词与描述由宿主 `/api/dsh-search/catalog` 目录补充。宿主没有这条路由（本体是旧版本）、或 slots 服务不可用时，依次退回目录、再退回客户端内置的四个官方大类兜底清单。

**输入关键词后**：本地候选（最近会话标题、快捷操作、设置目录）即时过滤重绘，同时异步请求 `/api/dsh-search/query` 补齐宿主全文命中：

- **历史会话**：搜索你发送的消息和助手回复，不搜运行时注入的上下文、思考内容、工具参数或工具结果。打开后优先定位到命中事件；无法按事件定位时，逐屏向上查找，在同一条消息中匹配全部关键词（引号内按连续短语匹配），优先选择与摘要相符的消息。查找有时间限制，找不到时会尝试恢复滚动位置并提示。仅命中「最近」标题时只打开会话；
- **Prompt**：读取 `~/.dsh/prompts.yml` 托管区块，点击跳到「Prompt 管理」设置卡片（跳不过去时退回复制片段）；
- **MCP 工具**：`mcp__` 前缀工具，右侧显示所属 server；点击跳到「MCP 服务器配置」卡片；
- **设置**：按标题 / 关键词 / 描述本地匹配（含插件卡片）。

**跳转怎么找到设置窗**（宿主两代形态，`packages/search/test/settings-entry.test.ts` 钉住）：

| 宿主 | 侧边栏底部的设置入口 | 本插件走的路 |
| --- | --- | --- |
| ≤0.2.0 | `button[aria-haspopup="dialog"]`，点一下直接开窗 | 点它 |
| ≥0.2.1 | 账号菜单（`aria-haspopup="menu"`，可访问名「账号菜单」），**设置窗是菜单第一项** | 点开菜单 → 点「设置」 |
| 任意 | 宿主注册了 `shortcuts` 服务（含 `settings.open`） | 直接 `invoke` 命令，不依赖 DOM 形态 |

设置窗已开着时不会再调 `settings.open`——那条命令在 `modal === "settings"` 时是「关掉最上层模态」，
重复调用会把用户刚打开的设置窗关掉。设置窗本体按 `data-shortcut-modal="settings"` 认，
而不是「页面上任意 `role="dialog"`」（审批框、附件预览也是 dialog）。

## 侧栏入口

入口是**宿主的标准面板行**（`sidebar.panellist`）：默认落在面板导航里紧跟「插件」之后（与「今日值得读 / 终端 / 容器」同位），**点它弹出命令面板浮层**——与 ⌘/Ctrl + K 同一份视图。这一行由宿主渲染，所以**取消固定 / 收进更多 / 排序都归宿主管**；按面板行识别入口的第三方侧栏管理插件也能正常识别它（issue #33）。

- 同一个 id（`dsh-search`）同时注册侧栏行与 keyed `main` 页——宿主按 id 派发，对不上就是「点得动、但点了没反应」；
- `main` 页只是 **launcher**：选中它的那一拍立刻弹出浮层、再把面板选中退回会话（宿主的面板行只有「选中一个主区页」这一个动作，没有「点行触发动作」的钩子）。代价是会话视图会重挂一次——草稿与焦点实测不受影响；
- 注册 `order: 4`：固定在「插件」（order 0）之后、官方面板之前；kit 家族次序 今日值得读 2 → 全局搜索 4 → 终端 6 → 容器 8；
- **老宿主兜底**：没有 `slots` 服务（或没有这两个槽）的宿主上，入口退回插件自绘的那一行、点了同样弹命令面板——入口不会因为槽缺席而消失（判定窗口 1.5s，槽晚到会把自绘行换成宿主行，不会出现两行）；
- **收起来**：命令面板 →「快捷操作」里的**隐藏侧栏入口**（隐藏后同一行变成**显示侧栏入口**）。隐藏会**退订宿主行**，只收入口：快捷键、命令面板、路由一律照常；
- 偏好**按浏览器记**：`localStorage` 的 `dsh-search:sidebar-entry`（取值 `shown` / `hidden`），切换即时生效，不需要刷新页面或重启宿主；同一台机器的 Web 与桌面版各记一份，换浏览器不跟随；它是**界面偏好**，不是插件配置；
- 存储不可用（隐私模式 / 配额满）时照常切换并提示「没能保存」，刷新后回到原状；
- 读侧只认 `hidden`：缺失 / 脏值 / 读失败一律当「显示」——入口不会因为一次读失败凭空消失；
- 同时开着的其它标签页经 `storage` 事件跟上。

## 键盘

| 按键 | 行为 |
| --- | --- |
| ⌘/Ctrl+K | 唤出（已打开则聚焦输入框） |
| ↑ / ↓ | 在全部候选中移动高亮（默认选中首项） |
| ↵ | 打开高亮项 |
| esc | 关闭 |
| ⌥/Alt + 1…8 | 打开第 N 条「最近」会话（上限 8 条，见 `RECENT_SESSION_LIMIT`） |
| ⌥/Alt + N / O / , | 新会话 / 打开文件夹 / 打开设置 |

鼠标移动会把高亮带到指针所在行，键盘与鼠标共用一套选中状态。

## 路由

本机回环请求维持 loopback + 同源围栏（不读宿主鉴权）；**非本机**请求（反代 / `--trusted-host`）走 `kit.admitRoute`：只认宿主已准入的 **owner** 身份——插件路由 handler 第三参 `peer` 会被原样传入，宿主 `WebServer` 未传 `peer` 时由 kit 调 `connection.admit` 补鉴权（同一套 Host/Origin 围栏 + 浏览器会话），未登录 401、Host 不被信任 403、受限身份（如 remote-access 签发的会话）403、宿主鉴权暂不可用 503。更早宿主没有 `admit` 时回退 `connection.requestRejection`；两个口都没有（残缺宿主）则仍是 loopback 围栏的 403：

- `GET /api/dsh-search/query?q=<关键词>` —— 返回 `{ sessions, prompts, tools, panels }`。历史检索启用时，非空查询另有 `sessionStatus`：`complete`（已查完）、`indexing`（索引构建中）、`partial`（未查全）、`failed`（检索失败）或 `unavailable`（服务不可用）。会话命中可包含事件序号 `seq`、正文类型 `field` 和摘要内的 UTF-16 高亮区间 `highlights`
- `GET /api/dsh-search/catalog` —— 返回 `{ panels }`：当前可用的设置面板目录（含 `titles` / `keywords` / `description`），供浏览器半体做「打开即有内容」与即时筛选

**新增插件卡片时记得改 `PANEL_DIRECTORY`**（`src/index.ts`）：那份目录是**硬编码**的，
插件卡片靠 `registryName` 门禁按「settings 命名空间是否已注册」显隐。漏写一行的后果是
「插件装了、卡片在设置里，但全局搜索搜不到它」—— `docker` 就漏过一次（真机测出来的），
`packages/search/test/panel-catalog.test.ts` 现在把各插件卡片的在场性钉住了（名单以该测试为准）。

## 安装

```bash
pnpm --filter @hyzyn/dsh-search build
dsh plugin --profile web add link:$(pwd)/packages/search
```

插件自身行由 `cordis.patch.yml` 的 `insert: { id: global-search, name: '@hyzyn/dsh-search' }` 挂载；浏览器半体在侧边栏「新建会话」下方添加全局搜索入口。

## 配置

```ts
interface Config {
  /** 关闭整个插件（不注册路由、不注入 GUI）。默认开。 */
  enabled?: boolean
  /** 单类结果最大条数。默认 8。 */
  maxResults?: number
  /** 是否搜索历史会话。默认 true。 */
  includeSessions?: boolean
  /** 是否搜索 Prompt。默认 true。 */
  includePrompts?: boolean
  /** 是否搜索 MCP 工具。默认 true。 */
  includeMcpTools?: boolean
  /** 是否搜索设置面板。默认 true。 */
  includePanels?: boolean
  /** 是否向 agent 注入插件能力公告。默认开。 */
  announceToAgent?: boolean
  /** 会话回退扫描的最大会话数：宿主 FTS 不可用时按会话最近优先截断到此数，上限 500。默认 80。 */
  maxScanSessions?: number
}
```

## 视觉预览

`scripts/preview.mjs` 把 `client.js` 装进纯静态夹具页（`scripts/preview/harness.html`，内含假宿主：模块加载器 / fetch / sessions 服务），用 headless Chrome 逐场景渲染截图，改样式时用来走查：

```bash
pnpm --filter @hyzyn/dsh-search preview                          # 全场景（暗色）→ .preview/shots/
pnpm --filter @hyzyn/dsh-search preview -- --theme=light --out=shots-light
pnpm --filter @hyzyn/dsh-search preview -- --list                # 列场景
```

场景：`empty`（打开即出内容）、`query`（输入关键词后的混合结果）、`loading`（全文检索进行中）。`empty` 场景在截图之后还会跑一组键盘契约自检（默认选中 / ↑↓ / ↵ / ⌥数字 / esc），失败会以 `⚠` 打印出来。需要本机有 Chrome/Chromium（默认找 playwright 缓存的 Chrome for Testing，也可用 `CHROME_PATH` 指定）。

## 说明

- 浏览器半体依赖核心客户端 `sessions` 服务（读取最近会话、点击打开会话）；侧栏入口默认**注册进宿主的面板列表**（`sidebar.panellist` + keyed `main`，见「侧栏入口」一节），老宿主没有槽时退回插件自绘的那一行（落在面板导航里、紧跟「插件」之后，形态与邻居一致），两种形态点下去都是同一个浮层；
- 「点会话打开」是**视图导航**：DSH 0.1.6 把它挪给了 `uiWorkspace.openSession(id)`（会话域的 `sessions.open()` 已从契约移除），老宿主仍走 `sessions.open()`——只认老路径的实现会在新宿主上把点会话变成一句「当前环境无法直接打开会话」，肉眼像「点了没反应」；
- 关闭面板时会还原焦点，但**跳过侧边栏入口内部**的元素（入口的 `focusin` 就是打开路径，还焦点会给「刚关掉又弹回来」），并在 250ms 内屏蔽入口 focusin 兜底；
- 「新会话」优先调用 GUI 自己的 `uiWorkspace.startSession()`（复用当前工作区的空会话 → 创建 → 选中，一步到位）；拿不到该服务时退回点侧边栏「新建会话」按钮，最后才自己 `sessions.create()` + `sessions.open()`——只 create 不 open 会表现为「点了没反应」；
- 「打开文件夹」按侧边栏「添加工作区」按钮的 aria-label 定位，目录选择器插件缺席时按钮不存在，该行自动隐藏；
- 设置目录内置在宿主半体：官方恒有的面板（通用设置、模型、插件、Agent 预设、插件市场、终端、Agent 循环、网页搜索）始终可搜；插件卡片按宿主当前已加载的插件过滤；
- 在 0.4.0 线（自 `0.4.0-alpha.2` 起），Search 优先使用独立索引 `sessionSearch`。尚未查全时，面板显示可用结果并提示状态。只有宿主确认正在构建索引时才会有限次自动重试；刷新后仍在列表中的选中项会保持选中。换词或关窗会停止重试，次数耗尽后可重新输入关键词再试。历史检索不可用时，其他类别仍可搜索；
- 独立索引不可用时回退至 `sessionQuery`。旧全文索引只提供候选，插件从 `readSurface` 返回的当前消息正文重新匹配和生成摘要，排除已被替换的消息。旧索引也不可用时（如 `openAt: "never"`），只扫描最近的可见会话（`maxScanSessions`），命中按时间倒序；无法核实结构化消息时不显示扁平摘要；
- 每次查询重新确认可见范围，归档会话不占历史结果名额。插件不跨请求缓存会话正文、结果或可见列表，因此回退扫描时重复搜索也需要重新读取。Prompt 文件仍按文件指纹复用解析结果。
