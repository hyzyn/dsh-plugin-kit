# @hyzyn/dsh-kit

dsh-plugin-kit 的插件开发工具包：类型助手 + 宿主半体共享工具库。
运行时依赖只有 `js-yaml`（!!js 表达式方言）；`@deepseek-ai/cordis` 仅为类型。

## API

### 类型助手

- `definePlugin(plugin)` —— 类型化身份函数，返回带 `DshPlugin<C>` 精确类型的插件对象；
- `DshPlugin<C>` / `PluginConfig` —— 插件对象与配置的类型。

```ts
import { definePlugin } from '@hyzyn/dsh-kit'

const plugin = definePlugin<{ enabled?: boolean }>({
  name: 'my-plugin',
  inject: [],
  apply(ctx, config) {
    /* 挂载逻辑 */
  },
})

export const { name, inject, apply } = plugin
```

### Windows `.cmd` shim（`windows-shim`）

Windows 上 npm / pnpm / 独立安装器给出的 CLI 往往只有 `.cmd` shim，没有真正的
`.exe`。`spawn` / `execFile` 默认 `shell: false` 时：裸命令名解析不到 `.cmd`
（`spawn codegraph ENOENT`），写绝对 `.cmd` 路径又被 Node 因 CVE-2024-27980 加固拒绝
（`spawn … EINVAL`）。本模块把命令行交给 `%COMSPEC% /d /s /c`，转义规则同 cross-spawn
（MCP 官方 SDK 的做法）。

- `spawnPortable(command, args, options)` —— 跨平台启动外部命令；Windows 上非 `.exe` /
  `.com` 自动套 cmd.exe。**参数转义由本模块负责，调用方只管传 argv**；
- `portableSpawnPlan(command, args, { platform, comspec })` —— 纯函数，决定「直连」还是
  「经 cmd.exe」。抽出来是为了能在任何平台断言这条分支（选错就等于命令注入或必然 ENOENT）；
- `escapeCommand` / `escapeArgument` / `windowsCommandLine` —— cmd.exe 转义规则；
- `taskkillArgs(pid)` / `killProcessTree(pid)` / `terminateChild(child)` —— Windows 上
  `/T` 收整棵进程树：shim 里真正的程序是 cmd.exe 的**孙**进程，只 `child.kill()` 会留下孤儿。

```ts
import { spawnPortable, terminateChild } from '@hyzyn/dsh-kit'

const child = spawnPortable('codegraph', ['serve', '--mcp'], { cwd: project })
// ...
await terminateChild(child)
```

### 子进程输出解码（`decode`）

Windows 上 cmd.exe 自己的错误消息按**控制台代码页**（中文系统 CP936）写管道，而
`Buffer#toString()` 默认 UTF-8 —— 卡片上的报错会整段变成 `���`。

- `createOutputDecoder({ fallbackEncoding? })` —— 流式容错解码器：严格 UTF-8 优先，
  遇到真正非法的字节就把**整条流**回落到控制台代码页重解一次；不完整的多字节尾巴留在
  内部，所以**块边界切在字符中间也不会误判**；
- `decodeOutput(buf, options)` —— 一次性版本（适合 `execFile` 的 `encoding: 'buffer'`）；
- `consoleEncoding()` —— 当前控制台输出代码页对应的编码标签（Windows 上问 `chcp`，
  其余平台恒为 `utf-8`），进程内缓存。

```ts
import { createOutputDecoder } from '@hyzyn/dsh-kit'

const stderr = createOutputDecoder()
child.stderr?.on('data', (chunk) => (tail += stderr.decode(chunk)))
child.on('close', () => (tail += stderr.flush()))
```

### 服务与 DSH 目录（`services`）

- `getService(ctx, name): unknown` —— 读宿主服务：先 `ctx.get(name)`，取不到再回退
  `ctx[name]`（兼容宿主不同版本 / 插件直接挂属性的写法）；服务真值是 falsy 时不会
  误回退。**两条读取路都按「抛错 = 没有」处理**：cordis 4 对没声明 inject 的服务做
  属性访问会直接抛 `cannot get property "x" without inject`，这里把它当 `undefined`
  返回，不会把调用方的 `apply()` 带崩（要以「服务可用」为前提取值，请在
  `ctx.inject(['x'], …)` 回调里读）。
- `dshHome(): string` —— DSH 主目录：`DSH_HOME`（trim 后）优先，否则 `~/.dsh`。
  全仓曾有 8 份逐字重复的推导，读的是同一份配置目录，新代码一律用这个函数。

```ts
import { dshHome, getService } from '@hyzyn/dsh-kit'

const sessionQuery = getService(ctx, 'sessionQuery')
const patchFile = join(dshHome(), 'cordis.patch.yml')
```

### 宿主工具枚举口兼容（`tools-compat`）

宿主 `tools` 服务的枚举方法跨 cohort 有两个名字：`schemas(scope?)`（`0.2.2-rc.5` 及更早，返回投影后的
schema）与 `getAll(scope?)`（`0.3.0-alpha.1` 起，返回完整 `ToolDefinition`；`schemas()` 已被整个删掉）。
名单只在下面这一处认，调用方不要自己判断——只认旧名字会在 0.3.0 线上静默失效，只认新名字又会弄坏
声明支持的旧 cohort：

- `canListTools(service)` —— 服务上有没有可用的枚举口（`schemas` 或 `getAll` 是函数即可）；
  `null` / `undefined` / 非对象返回 `false`；
- `listRegisteredTools(service, scope?)` —— 列出注册集（`scope` 缺省 = 全局视图）；两个名字都认、
  **优先旧名字 `schemas`**；服务不可用或两个名字都没有时返回空数组；枚举本身抛错时**原样抛出**，
  由调用方按各自的降级口径处理（例如 `attachTierRestrict` 的只读档裁剪按空集）。
  `mcp` 的按需加载与 `search` 的 MCP 工具通道也走它。

```ts
import { canListTools, listRegisteredTools } from '@hyzyn/dsh-kit'

const listed = listRegisteredTools(ctx.tools)
```

### HTTP 路由辅助（`http`）

宿主半体路由的共用围栏与响应样板，类型是结构化的 `ReqLike` / `ResLike`
（不绑定 node:http 版本，测试可直接传假对象）：

- `isLoopbackRequest(req): boolean` —— loopback-only + 同源围栏：remoteAddress 必须是
  回环地址、Host 必须指向本机（防 DNS rebinding）、`sec-fetch-site: cross-site` 拒绝、
  `Origin`（若有）必须与 Host 同源。10 个插件的重复围栏收敛于此模块（本函数是**同步档**，
  语义未动；其中 4 个已升加固档，见下）。
- **加固档**（2026-09-25 自 `docker` 上提，`docker` · `tty` · `dsh-mcp` · `loglens` 四包在用；
  两档的边界见 [architecture.md § 一条请求经过什么](../../docs/architecture.md#7-一条请求经过什么)）：
  - `isLoopbackRequestStrict(req): boolean | Promise<boolean>` —— 127/8 全段 + `::1` +
    IPv6 映射、`*.localhost` 与 `/etc/hosts` 别名的 DNS 确认（500ms 超时 / 60s LRU）、
    **来源检查排在 DNS 之前**。字面量环回走同步分支（保持「第一拍就建流」的时序），
    所以**调用方必须处理 Promise 那一支**；
  - `hasSameOriginProof(req): boolean` —— 变更端点与长流端点的同源证明：`Sec-Fetch-Site:
    same-origin` 或同源 `Origin`；两者都缺省时只放行**带宿主 Cookie** 的请求（桌面壳那条
    转发链会删掉前两个头，见 `docker D139`）；
  - `originProofHint(req): string` —— 403 的成因摘要（只报三个头的有无，**不落 Cookie 值**）；
  - `isLoopbackAddress(address): boolean` —— 地址判定本身（127/8 全段 + IPv6 等价形式）。
  - `admitRoute(ctx, req, peer?): { status, error } | undefined` —— **数据路由准入**（2026-11-13，
  ROADMAP 第 13 项；2026-12-27 适配 DSH 0.4.0-rc.1 的 `admit` / 已准入 Peer）：`isLoopbackRequest`
  放行本机（带着本机进程 / 真机脚本 / 裸 `curl` 的历史口径，不读服务）；**非本机**只认宿主 WebServer
  路由 handler 第三参传入的已准入 **owner** Peer（`peer.principal.kind === 'owner'`），受限身份与
  缺 principal 的 peer 一律 403。调用方未传 `peer` 时调宿主 `connection.admit(req)`（同一套
  Host/Origin 围栏 + 浏览器会话 / API peer），返回的 `rejection` 原样映射 401/403/503，返回 `peer`
  再校验 owner，抛错或异形返回一律 403；更早宿主没有 `admit` 时回退 `connection.requestRejection`，
  两个口都没有（残缺宿主）才退回同步档的 403。`RoutePeer` 是导出的结构化类型
  （`{ principal?: { kind?: string } }`）。在用：`search` · `codegraph` · `env` · `profile` · `prompt` ·
  `rss` 六包的数据路由，handler 签名为 `async (req, res, peer) => …` 并把 `peer` 原样传入。
- `writeJson(res, status, body, headers?)` —— JSON 响应基线（content-type /
  referrer-policy / cache-control: no-store / x-content-type-options: nosniff），
  `headers` 可覆盖单条。
- `readJsonBody(req, maxBytes = 1MB)` —— 聚合请求体并解析对象；超限、流错误、
  非法 JSON、非对象结果一律返回 `undefined`（调用方按 400 处理）。

```ts
if (!isLoopbackRequest(req)) return writeJson(res, 403, { error: 'forbidden: loopback-only' })
const body = await readJsonBody(req)
if (body === undefined) return writeJson(res, 400, { error: 'invalid json body' })
```

```ts
// WebServer 路由 handler 的第三参 peer：本机回环 ∪ 宿主已准入的 owner Peer
// （反代 / --trusted-host 走后者；未传 peer 时 kit 自己查 connection.admit）
async function handler(req: ReqLike, res: ResLike, peer?: RoutePeer): Promise<void> {
  const rejection = admitRoute(ctx, req, peer)
  if (rejection !== undefined) return writeJson(res, rejection.status, { error: rejection.error })
  // …
}
```

```ts
// 加固档：字面量环回同步、别名主机名才等 DNS——所以要处理两种返回
const loopback = isLoopbackRequestStrict(req)
const ok = loopback instanceof Promise ? await loopback : loopback
if (!ok) return writeJson(res, 403, { error: 'forbidden: loopback-only' })
if (!hasSameOriginProof(req)) return writeJson(res, 403, { error: '缺少同源证明' })
```

### 能力开关的宿主侧授权（`capability` / `grant-store` / `elevation`）

危险能力开关（docker 的 `allowMutations` / `allowExec`、tty 的 `allowProxyCommand`）的
**提权通道**：围栏与同源证明都拦不住**跨站页面与页内脚本**（它们能发 HTTP，也能自己填
`Sec-Fetch-Site`——那是请求头不是凭据），而 `/config` 不能 token 化（它是插件被禁用后
**唯一**的恢复入口，token 化等于把用户锁在外面）。威胁模型与取舍的唯一归宿见
[architecture.md § 一条请求经过什么](../../docs/architecture.md#7-一条请求经过什么)。

两条通道：

1. **启动环境变量**（最严档）：判定源是宿主的**启动环境快照**，且**只认继承来的 `process`
   层**——`project-env`（`<cwd>/.env`）与 `user-env`（`$DSH_HOME/.env`，环境变量卡片写的
   `~/.dsh/env.yml` 就是它）都算**不**授权：它们都有运行期写入路径，拿它们当闸门等于没有闸门。
2. **就地提权**（免重启档）：页内点开关 → 面板给出一条「在宿主上落地一个随机名文件」的命令
   → 宿主发现该文件即授权，写进 `grant-store`（`<DSH home>/dsh-kit/capability-grants.json`，0600，
   原子写；确认目录 `<DSH home>/dsh-kit/grant-confirm/`）。落点收在 `dsh-kit/` 这一级：那一层是
   所有所有者共用的平铺目录，`capability-grants.json` / `grant-confirm/` 描述的是**机制**、不带
   所有者，铺平容易与官方或别的插件撞名（**kit D08**）。拦得住跨站页面与页内脚本；**拦不住**
   能在本机执行命令的同用户进程——它读得到自己那次 `begin` 的响应、也写得了那个文件，本来
   还能直接跑 `docker`（不在威胁模型内）。

- `bindCapabilitySources(ctx, grants?)` —— **各插件在 `apply()` 第一行调用**：绑定「这次宿主
  的启动环境」与带外授权存储（不传 = 本插件只有启动环境通道；docker / tty 都传了存储）；
- `capabilityGranted(spec): boolean` —— 有没有授权（环境变量值为 `1` / `true` / `yes` / `on`
  才算；**绑定后运行期改 `process.env` 不生效**）；
- `capabilityGrantVia(spec): 'env' | 'file' | undefined` —— 由哪条通道授权（两条都命中时报
  `'env'`：那时撤销带外授权并不能真的关掉能力，界面据此不给「撤销」按钮）；
- `capabilityGrantAt(spec): number | undefined` —— 授权时刻（Unix 秒；**只有 `file` 通道有值**，
  环境变量通道没有「授权时刻」）。授权是**持久**的：重启后直接生效、不再确认，界面至少要能说出
  它是什么时候来的（**kit D09**）；界面按**逐能力一行**把它显示在对应开关后面（不是两个能力合排一行）；
- `capabilityHowTo(spec, { inPlace? })` / `capabilityDeniedMessage(spec, { inPlace? })` ——
  界面提示与 400 文案（**把通道说清**：哪条变量、要不要重启、`.env` / `env.yml` 不算授权；
  `inPlace: true` 才提「就地确认」，否则用户会去卡片上找一个不存在的入口）；
- `capabilityPaths(dshHomeDir): { dir, grantsFile, confirmDir }` —— kit 的落盘布局，
  **路径只在这里拼一次**；插件不要自己 `join(dshHome(), …)`（两处各拼一遍就是漂的种子）。
  `DSH_KIT_HOME` 能把这一级整份换掉（`resolve` 归一；空串 / 全空白视为没设）：**测试 / 诊断
  用的旋钮，不是给用户调的**——能设置宿主环境变量的人本来就能走启动环境变量那条通道。真宿主
  验收（[live-host-smoke.mjs](../../scripts/live-host-smoke.mjs)）靠它给「无授权实例」一份空
  目录：不隔离的话持久授权会被继承，A 段九条断言全是假红（**kit D12**）；
- `sharedGrantStore(dir)` —— **插件取授权存储的唯一正确方式**：同一个目录在同一进程里只造一个
  实例。各插件自己 `new GrantStore(dir)` 会各拿一份「首查读盘 + 进程内缓存」的快照副本，后授权
  的插件在别的插件眼里永远「没授权」（**kit D11**）；改成多来源取并集也不行——过期副本会否决撤销；
- `GrantStore` / `createElevationManager({ confirmDir, store, logger, onGrantChange })` ——
  授权存储与就地提权管理器。`onGrantChange` **必填**：授权到达与撤销都要回调宿主重算
  （少了它，症状是「授权成功但工具没注册」或者「撤销了工具还开着」）；
- `auditLoadedGrants(store, capabilities, logPrefix?)` —— **启动期审计**：把盘上已有的带外授权
  逐条打出来（`elevation: load capability=… via=file grantedAt=…`），否则重启后「静默继承」的
  授权在日志里查不到（**kit D09**）。审计行（含管理器的 begin / grant / expire / revoke）的出口
  是 **stdout（console.log）**：`ctx.logger` 在 0.2.x 宿主上无处可见（**kit D14**，同 tier-gate）。

**已知限制**（经复核确认，刻意不修，别当缺陷重报）：运行期改 / 删授权文件**不生效**（要重启才读到，
删文件当撤销是最容易误以为生效的一侧，界面「撤销宿主授权」才是正路）；授权 key 是**裸环境变量名**、
不含插件身份（同名 env 的两个插件共享一条授权）；没有「仅本次运行有效」档位，持久生效是刻意的。

```ts
const CAP = { env: 'DSH_DOCKER_ALLOW_MUTATIONS', label: '变更操作' }
apply(ctx) {
  const paths = capabilityPaths(dshHome())
  const store = sharedGrantStore(paths.dir)               // 必须在第一次 capabilityGranted 之前
  bindCapabilitySources(ctx, store)
  auditLoadedGrants(store, [CAP.env], '[dsh-docker]')         // 持久授权的「载入」也要留痕
}
// 有效值 = 配置值 && 授权；HTTP 侧给 true 而无授权直接 400（不能凭空升）
if (patch.allowMutations === true && !capabilityGranted(CAP)) return writeJson(res, 400, { error: capabilityDeniedMessage(CAP, { inPlace: true }) })
```

### !!js 表达式（`js-expr`）

DSH 配置里的 `!!js <expr>` 方言（loader 用同一方言求值）：

- `JsExpr` / `isJsExpr(value)` —— `{ __jsExpr: string }` 节点与判定；
- `JsExprType` / `jsYamlSchema` —— js-yaml 自定义类型与带 !!js 支持的 schema
  （load / dump 无损往返）；
- `evalJsExpr(expr): unknown` —— 等价 `new Function('process', 'return (' + expr + ')')`；
- `dtoValue` / `fromDtoValue` —— 浏览器 DTO 的 `"js:" + expr` 前缀互转。

信任模型：表达式来自用户自己的配置文件，求值等价于用户在自己机器上执行代码
（与 loader / mcp / env 的现状一致）。不要把外部输入送进 `evalJsExpr`。

### 托管区块（`managed-block`）

env.yml / cordis.patch.yml / prompts.yml 共用的「注释标记圈出自动生成内容」模式，
纯函数、参数化标记，供后续迁移与新插件使用：

- `spliceManagedBlock(text, { beginMarker, endMarker, body })` —— 区块整体替换；
  无区块追加到文件末尾（前置空行）；`body: ''` 删除整个区块（含标记）；区块外
  内容逐字节保留，重复写入逐字节稳定。**追加前**会先摘掉根位置上的空 flow 序列
  `[]`（见下），否则写出的是一份宿主拒载的文件（codegraph CG67）；
- `stripEmptyFlowSequenceRoot(text)` / `stripEmptyFlowSequenceRootLines(lines)` ——
  认出「文件里**第一条**非空、非注释行是 `[]`」并摘掉它；没认出时返回 `undefined` /
  `changed: false`，调用方据此**不动**文件。为什么必须认这个位置：profile 模板与
  `~/.dsh/cordis.patch.yml` 的惯例内容都是「几行注释 + `[]`」，而 `[]` 是一份**完整**的
  YAML 文档（flow 序列根），其后接块序列整份文件就非法（codegraph CG67）。文本版供
  `spliceManagedBlock` 与 mcp / env / prompt 的写入器用，行数组版供在行数组上作业的
  调用方（codegraph 的 `syncManagedMcpRow`）用。**新插件写托管区块时，追加走
  `spliceManagedBlock` 就自带这一步，不要自己往文件尾部拼**；
- `readManagedBlock(text, { beginMarker, endMarker })` —— 返回标记间正文；缺起始
  或结束标记返回 `undefined`（损坏，调用方应报错而不是用半截内容）；
- `writeFileAtomic(file, data, mode = 0o600)` —— 同目录临时文件 + rename 原子写
  （配置 watch 不会读到半截文件）；`mode` 由 chmod 显式落定、不随 umask 漂（Windows 跳过，**kit D06**）。

```ts
const markers = { beginMarker: '# --- my-plugin managed ---', endMarker: '# --- end my-plugin managed ---' }
const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
writeFileAtomic(file, spliceManagedBlock(text, { ...markers, body: renderRows(rows) }))
```

## `enabled` 开关约定

kit 生态的插件统一支持 `enabled` 配置（默认 `true`），语义分两层：

- **挂载层**：composition 配置里 `enabled: false` 时 `apply` 直接返回，
  不注册任何服务、路由与设置卡片（卸载级禁用，重启后保持）。
- **运行层**：用户在设置卡片里关掉「启用插件」写的是 settings 命名空间，
  插件保持挂载，但必须**热生效**：
  1. agent 工具全部注销（`refreshTools` 入口按 `enabled` 短路）；
  2. 数据类 HTTP 路由一律 403，仅保留 `GET/POST /config` —— 设置卡片靠它
     渲染，也是重新启用插件的唯一 UI 入口，**不能**一并关掉；
  3. systemPrompt 能力公告按 `enabled && announceToAgent` 重建（撤下 / 恢复）。

设置卡片在禁用后必须仍然可见可保存；不要把「禁用」实现成不注册 settings 命名空间。参考实现：
`packages/docker/src/index.ts`（`refreshTools` / 路由守卫 / `refreshAnnouncement`）、
`packages/tty/src/index.ts`（同约定，另有 WS 升级闸门：禁用时断开存量连接并拒绝新升级，
PTY 进程转孤儿保活，重新启用后客户端自动重连 attach）、
`packages/rss/src/index.ts`（开关写 store 文件 `~/.dsh/rss.json` 而非 settings 命名空间：
数据路由守卫 + 调度器 tick 短路 + systemPrompt section 撤下/重挂）。

## 设置卡片约定（settings.plugin.item）

kit 插件的设置面板按宿主槽位代际注册三代（`plugins.bundle.config` 详情页内联 /
`plugins.row.config` 行详情 / `settings.plugin.item` 老宿主），另加本仓
`settings.kit.item` 的配置页条目；key 一律是各自的 settings 命名空间。
功能面走主界面侧栏入口（与宿主「插件市场」的导航项 + 列表卡片分层同构）。

### 侧栏入口的落位与规格（kit 家族约定）

有侧栏入口的包（`rss` / `search` / `tty` / `docker`）**共用同一条落位与同一套规格**，
改其中任何一个都要按这里对齐，别各写各的：

- **落位**：宿主的**面板导航里、紧跟固定面板「插件」那一行**（不在侧栏顶部的
  新建会话下方）。宿主的行渲染在侧栏滚动区内的 `nav` 里、**不是侧栏 root 的直接子元素**，
  类名带构建 hash（`.panelRow` / `.panelEntry` 只能按子串匹配）；`插件` 是宿主的
  `FIXED_PANEL_ID`（`order: 0`、永不折叠），所以它总是第一行。
- **次序**：四条入口由四个插件各自挂载、加载顺序不定，先后由**属性**排定而不是插入时序——
  入口带 `data-dsh-kit-sidebar-rank`，官方次序 今日值得读(10) < 全局搜索(20) < 终端(30) < 容器(40)。
  插入时跳过名次比自己靠前的同族入口再插，宿主重渲染后按同一判据复位（位置对就不动 DOM）。
- **规格**：字号 / 字族 `font: inherit`（随宿主侧栏 14px）、字色 `color: inherit`（随宿主
  `.root` 的 `--dsw-alias-label-primary`）、行内边距与标签间距取宿主的
  `--dsh-sidebar-row-padding` / `-label-gap` / `-paint-inset`、圆角 `--dsw-radius-md`、
  悬停 `--dsw-alias-interactive-bg-hover`、键盘焦点走宿主的全局焦点环令牌、图标宽态 16px /
  折叠 rail 18px / 36×36。**图标笔画也要跟宿主**：宿主的面板图标是 sprite symbol
  （`viewBox 16` + `stroke-width="1"`），渲染 16px 时实际笔画 **1.0px**；本仓图标常量是按
  18px 设计的（1.5~1.7），必须在入口内用 CSS 覆盖成 `stroke-width:1`，否则与邻居并排时
  明显更粗（2026-11-14 真机实测 1.7px vs 1.0px）。判据由
  `scripts/sidebar-entry-icons.mjs` 执行（自动发现类名以 `EntryIcon` 结尾的入口图标），
  接线在 `scripts/test/sidebar-entry-icons.test.ts`——`pnpm test` 会拦住「漏声明」与
  「值不是 1」两种漂法。

  **墨迹也要跟宿主**（盒子对 ≠ 视觉对）：宿主的图标在 16 格画布里铺到近满格
  （`插件` 的墨迹 1.0~14.9），本仓图标常量只占中间一段（如 `4~13`）。盒子同为 16×16、x 也对，
  并排看起来仍是「图标小一圈、整体右移 1.5~3px」，最容易被误报成「左边距不对」。
  入口必须用**按宿主 16 格画**的专用图标（墨迹约 2~14），不要指望把 18px 的旧图标塞进 16px 盒子。
  这一维**没有**静态守卫（墨迹形状是几何，正则判不了），只能真机上量 `getBBox()`。**只有**「上下内边距 / 最小行高」宿主没给令牌（rc.1 是 7px/36px、
  rc.2 是 5px/32px），给兜底值；量得到真值的包（tty）用挂载时实测覆盖。
- **折叠切 rail 的时机跟着宿主**：外壳在点下「收起」的那一刻就给**框架**打
  `data-sidebar-collapsed`，但**布局到 settle（150ms）之后才落到 rail**——它先把冻结在展开
  宽度的内容淡出，settle 时才卸载宽内容、换成 36×36。入口若跟着框架属性立刻切，收起的第一帧
  就只剩图标、还被 `justify-content:center` 推到冻结宽度的一半，与同栏的「插件 / 插件市场 /
  更多」不在同一拍上（2026-11-14 桌面端实测报告：「kit 的效果和官方的效果不太一样」）。
  判据是宿主 README 明确留给集成方的**稳定标记** `data-sidebar-scrollport`——**只在展开时**
  挂在滚动视口上。所以 rail 覆盖一律写成
  `[data-sidebar-collapsed] <入口类>:not([data-sidebar-scrollport] *)`：淡出阶段标记还在 →
  保持宽态；settle 后标记消失 → 与宿主同时切。老宿主没有该标记时 `:not()` 恒真，退回
  「点了就切」的原行为。判据由 `scripts/sidebar-entry-rail.mjs` 执行（四个入口包的客户端样式里
  **每一条** `[data-sidebar-collapsed]` 规则都必须带这层门控，接线在
  `scripts/test/sidebar-entry-rail.test.ts`）。
- **兜底**：拿不到宿主面板导航时退回旧逻辑（紧接 logo 行 / 新建会话），入口不消失。

### order 取号

卡片排序共用 **90-119 段**，逐个占号；新插件从 106 起顺延，不要复用已占的号
（撞号时渲染顺序未定义）：

| key | 插件 | order |
| --- | --- | --- |
| prompt-manager | Prompt 管理 | 90 |
| profile-manager | Profile 管理 | 92 |
| rss-digest | RSS / 新闻聚合 | 94 |
| mcp-config | MCP 服务器配置 | 96 |
| env-manager | 环境变量 / 密钥管理 | 98 |
| loglens | 日志查询 | 99 |
| tty | 终端面板 | 100 |
| docker | Docker 容器面板 | 102 |
| codegraph | Codegraph | 104 |

### 套件徽标

每张卡片头部右侧放统一徽标，视觉上承认同族（不靠导航结构）：头部按钮内、
chevron 之前插入 `<span class="dshkit_badge">Kit</span>`，并把共用样式注入本
插件的样式表：

```css
.dshkit_badge{flex:none;margin-left:auto;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:600;line-height:16px;letter-spacing:.02em;color:var(--dsw-alias-label-dimmed);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
```

tty / docker 分别用 `--tt-*` / `--dk-*` 令牌派生配色（见各自 css 文件里的
`.dshkit_badge` 规则），其余插件直接用上面的 `--dsw-*` 版本。
