#!/usr/bin/env node
/**
 * 防回归：可安装为 DSH 插件的包必须用 `peerDependencies` 声明与当前仓
 * cohort 列表一致的 DSH 兼容范围。
 *
 * 两个字段各管一件事，本脚本同时守：
 *  - **强制**：`peerDependencies` 里名为 `@deepseek-ai/dsh` 或以 `@deepseek-ai/dsh-`
 *    开头的项。DSH 在**安装前**（plugin-manager）与**启动时**（app-boot 的
 *    compatibility preflight）都用
 *    `semver.satisfies(runtimeVersion, range, { includePrerelease: true })` 判定；
 *    预发布参与范围匹配（这一点与 npm 默认语义不同）。范围必须**逐 cohort 写全**
 *    （`^<cohort>` 用 `||` 连起来）：只写一段就会把另一个仍在服役的 cohort 判死——
 *    0.2.0-rc.1 那轮就是这么暴露的（`^0.1.7-rc.2` 展开是 `>=0.1.7-rc.2 <0.2.0-0`，
 *    `0.2.0-rc.1` 差在 `-0` 上，连 `includePrerelease` 也救不回来）。
 *  - **展示**：`dsh.engines.dsh`（**嵌在 `dsh` 下的这一层**）。这一层至今没有任何宿主
 *    读取方（rc.1 的 app-boot README 原文：这些检查使用 peer 声明，而不是 engines.dsh），
 *    但插件市场 / 社区条目那类外部消费方仍按它展示「兼容 / 不兼容」。保留它只为市场口径，
 *    值必须与 peer 下限一致——否则就是一条与事实不符的声明，比不声明更糟。市场解析器只认
 *    单段 `>=X.Y.Z[-预发布]`，所以它写的是**最低档**，不跟随多段 peer。
 *
 *    **2026-10-16 复核补记：顶层位与本层不是一回事。** `0.2.1-alpha.4` 起 app-boot 的兼容性
 *    判定会读**顶层** `engines.dsh`，而且它一旦存在就**短路 `peerDependencies`**。实测（判定器
 *    runtime `0.2.1-alpha.5`）：顶层 `engines.dsh: ">=999"` + peer 正常 → 判不兼容、且要求只报
 *    `engines.dsh`；顶层正常 + peer 非法 → 放行；而嵌在 `dsh` 下的这一层写 999 仍被判「无要求」
 *    （**真读它的是顶层**）。旁证：`dsh-plugin-manager` 从 registry manifest 同时取 `engines` 与
 *    `peerDependencies`，`dsh-plugin-market` 更是**只**用顶层 `version.engines.dsh` 造合成
 *    manifest（等于对不写顶层位的包一律判「兼容」）。下面那条「顶层 `engines.dsh` 残留」判据是
 *    按「宿主不读它」的旧事实定的；要不要改成也写顶层位（并相应放宽该判据）是**政策决定**，
 *    尚未定——在那之前本脚本维持原判据（本仓因此始终由多段 peer 范围决定判定结果，见
 *    `docs/troubleshooting.md` 的兼容性一节）。
 *  - 被拒的插件启动时整行 `disabled`（bundle 整体跳过），安装时抛
 *    `incompatible-version`；豁免要写进 profile 自己的 `compatibility.json`。
 *
 * 覆盖范围：`scripts/publish-targets.mjs` 里声明了 `dsh.bundle.patch` 的包
 * （= 能被 `dsh plugin` 挂载的插件，含 packages/all 与根 bundle）+ `templates/hello`
 * 模板 + `EXTRA_PLUGIN_DIRS` 里那些**私有、不发布但宿主可加载**的插件（目录不存在就跳过）。
 * 纯库包（如 `@hyzyn/dsh-kit`）不参与挂载，不加这些字段。
 *
 * 用法：
 *   node scripts/check-dsh-peers.mjs
 *   node scripts/check-dsh-peers.mjs --app-boot /path/to/@deepseek-ai/dsh-app-boot
 *     # 用 DSH 自己的判定器逐包 × 逐 cohort 核对（COHORTS 里每一档都要放行）
 *   node scripts/check-dsh-peers.mjs --with-app-boot
 *     # 同上，但**自动定位**那份判定器（`scripts/dsh-app-boot.mjs`：从 `which dsh` 的真身上溯，
 *     # 兜底 `npm root -g`）；定位不到就**报错退出**，不静默跳过。CI 用的是这条。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { APP_BOOT_ENV_VAR, describeAppBootSearch, findAppBoot } from './dsh-app-boot.mjs'
import { targets } from './publish-targets.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * 本仓统一适配的 DSH cohort 列表，**旧 → 新**；新增/退役 cohort 时改这一处 + 各包 peer 范围。
 *
 * 每个可安装插件的 peer 必须**逐 cohort 覆盖**（`||` 连起来），宿主侧逐个判定，命中任一段
 * 即放行。相邻 cohort 的插件 API 面都逐文件比对过：
 *  - 0.2.0-rc.1 vs 0.1.7-rc.2：本仓 import 的 `dsh-tools` / `dsh-client-ui-slots` /
 *    `dsh-client-locale` / `dsh-host-webserver` / `dsh-subprocess-local` /
 *    `dsh-client-modules` / `dsh-package-manifest` 的 d.ts 逐字节相同；
 *  - 0.2.0-rc.2 vs 0.2.0-rc.1：本仓 import 的宿主包**零代码变化**（cli + web-app 的全部
 *    依赖包 166 个里只有 40 个有真实改动，与本仓相关的只有 `dsh-cordis-client-runner`
 *    的 slot 目录：97 → 98 条，**只增不减**，新增 `sidebar.right.tab.files.actions`，
 *    本仓注册的 4 个槽逐字节相同）。
 *  - 0.2.1-alpha.1 vs 0.2.0-rc.2：CLI 包 20 个文件里只有 package.json 变；本仓 import 的
 *    宿主包**零代码变化**；`dsh-tools` 只改 `run_code` 的参数顺序与文案、并删掉 `./invariant`
 *    子路径导出（本仓零引用，`index.d.ts` 逐字节相同），`evaluatePluginCompatibility` 语义
 *    等价；`dsh-cordis-client-runner` 的 slot 目录 98 → 100 条，**只增不减**
 *    （新增 `plugins.add.actions` / `shell.bottom`）。
 *  - 0.2.1-alpha.2 vs 0.2.1-alpha.1：本仓 import 的宿主包里 `dsh-mcp-client`（MCP 托管行）/
 *    `dsh-settings` / `dsh-credentials` / `dsh-launch-environment` / `dsh-sandbox` / `dsh-scope` /
 *    `dsh-user-approval` / `dsh-agent` / `dsh-client-locale` / `dsh-subprocess`
 *    **除 `package.json` 外逐字节相同**；`dsh-tools` 里本仓用的 `defineTool` 导出行逐字节相同，
 *    改动只有 `ToolPresentationMode` 去掉 `'both'`（本仓零使用）与 PTC 内部桥
 *    `RunCodeBridgeOptions` 多一个必填的 `resolveWorkingDirectory`（本仓没有实现方）；
 *    客户端槽面**只增不减**——新增 `conversation.chat.flow` / `conversation.chat.reasoning.body`
 *    两条，零删除零改名，本仓注册的槽（含给老宿主留的回退槽）一个没被拿掉；
 *    `dsh-host-webserver` 与 `dsh-web-app` 的改动都在**宿主配置面**（监听地址只收环回或具体
 *    网卡、新增 TLS 配置、`webRuntime` → `webStartup`），本仓对这些名字零引用。
 *  - 0.2.1-alpha.5 vs 0.2.1-alpha.2：**这一段不是"零差异"**（前三档那种「只改声明」的说法在这里不成立），
 *    它是本仓第一档明确带着**宿主行为变化**进来的 cohort——四条都已落进本仓的适配或记录：
 *      · 判定器字段名 `PluginCompatibility.peers` → `requirements`（**alpha.4** 起）：
 *        本脚本的诊断行曾据此读 `issue.peers` 而打出 `undefined`，已改成 `requirements ?? peers`；
 *      · 顶层 `engines.dsh` 开始参与判定、且**短路 `peerDependencies`**（alpha.4 起）：
 *        本仓因此仍只写嵌套展示位、判定仍靠多段 peer（见文件头「两个字段各管一件事」）；
 *      · 凭据 seam 层级翻面（**alpha.3** 起：`$DSH_HOME/.credentials.yaml > inherited env`）：
 *        `packages/env` 的启动期同步预注入随之对齐（存储值覆盖继承值）；
 *      · macOS 原生 picker 换成 JXA + `NSOpenPanel`、取消改由空 stdout 表达（alpha.5）：
 *        `docs/os-consent-plan.md` §2.1 事实 3 已按新口径改写并补了守卫。
 *    插件 API 面（逐文件比对 18 个内联包的 130 个 d.ts，115 个逐字节相同）：本仓 import 的
 *    `dsh-mcp-client` / `dsh-base` / `dsh-settings` / `dsh-client-locale` / `dsh-session-query` /
 *    `dsh-sandbox` / `dsh-launch-environment` / `dsh-headless` / `dsh-user-approval` /
 *    `dsh-subprocess` 的 **lib/ 逐字节相同**；`dsh-tools` 里本仓用的 `defineTool` 未变
 *    （`createRunCodeTool` 多一个必填的 `ctx` 但没从 `index.d.ts` 再导出，`renderToolsSdk`
 *    多一个可选参而本仓零引用）；`dsh-app-boot` 删掉的 `HARNESS_SOURCE_SECTION` /
 *    `addHarnessSourceSection`、`dsh-subprocess-local` 改签名的几个导出、
 *    `dsh-host-webserver` 的 `get port(): number | undefined`（本仓按结构用，只调 `register` /
 *    `registerUpgrade`）、`dsh-credentials-local` 新增的 `ignoredKeys`——**全部零引用或零影响**。
 *  - 0.2.1-rc.1 vs 0.2.1-alpha.5：**纯显式声明，宿主对本仓零差异**——`0.2.1-rc.1` 本来就被
 *    `^0.2.1-alpha.5` 覆盖（同一个 `0.2.1` 版本元组，预发布之间不比大小），官方判定器实测放行。
 *    逐文件比对（两档各装一份临时依赖树，逐 `lib/` 比对）：本仓 import 的 14 个宿主包
 *    （`dsh-tools` / `dsh-mcp-client` / `dsh-credentials` / `dsh-credentials-local` /
 *    `dsh-client-locale` / `dsh-base` / `dsh-web-app` / `dsh-user-approval` / `dsh-settings` /
 *    `dsh-session-query` / `dsh-sandbox` / `dsh-launch-environment` / `dsh-headless` / `dsh`）
 *    **`lib/` 全部逐字节相同**，判定器 `dsh-app-boot` 的 `lib/` 同样逐字节相同；整套 304 个包里
 *    只有 5 个客户端产物不同，且**差异只有版本字符串**（`settings-general` / `sidebar` /
 *    `settings-account` 里的 `0.2.1-alpha.5` → `0.2.1-rc.1`、`dsh-client-modules` 里的 commit 哈希、
 *    `dsh-web-frontend` 只有 `.map`）。所以这一档**不改任何插件运行代码**，也不需要新的行为适配。
 * `cordis` 4.0.4 与 `schemastery` 3.18.4 在前三档同版本；第四、五档的宿主带的是
 * 4.0.5-alpha.1 与 3.18.5-alpha.1；**第六档（alpha.5）带 ~4.0.5-alpha.2 / ~3.18.5-alpha.2，
 * 实际解析到 4.0.5 / 3.18.5**——与第四、五档解析到的同名版本，两份 tarball 除 `package.json`
 * 外**逐字节相同**，且 app-boot 用 `Symbol.for('schemastery')` 判定原生 schema（不是 `instanceof`），
 * 所以同一条范围同时声明多段是如实表述，而不是「先放宽再说」。**第七档（rc.1）仍是
 * 4.0.5 / 3.18.5**（与第六档同一对，逐字节相同）。
 *  - 0.2.1-rc.2 vs 0.2.1-rc.1：**同样是纯显式声明**（`^0.2.1-rc.1` 按 semver 预发布规则
 *    本来就含 rc.2，官方判定器实测放行；本机 `dsh --version` = `0.2.1-rc.2`）。
 *    逐文件比对（rc.1 装临时树 + 本机 rc.2，304 个宿主包逐个 `lib/`）：**有差异的只有 9 个
 *    文件**，且逐个查清后**没有一处影响本仓**——
 *      · 纯版本串 4 处：`dsh-client-modules`（commit hash）、`client-ui-settings-account` /
 *        `-general` / `client-ui-sidebar`（`0.2.1-rc.1` → `rc.2`）；
 *      · `dsh-web`：`searchProvider` / `fetchProvider` 改成 `.volatile()`（设置页可热改）。
 *        本仓对这两个字段**零引用**（全仓 grep 无命中）；
 *      · `dsh-web-search-deepseek`：请求多带 `thinking: {type:'disabled'}`，报错文案改指向
 *        新设置页路径。本仓零引用；
 *      · `client-ui-settings-web-search`：新增「Use the new Web Search API」开关与文案。
 *        本仓零引用（不碰 `dsh-client-store`）；
 *      · `dsh-cordis-client-runner`：slot 占用表新增官方 `deepseek-model-label` 一条
 *        （`shadows-shipped-ui`）。本仓注册的槽未被动。
 *    `cordis` / `schemastery` 仍解析到 **4.0.5 / 3.18.5**（与第六、七档同一对）。
 *    包集合**只多两个**（`dsh-client-ui-deepseek-model-label-1017` / `dsh-web-deepseek-api`），
 *    均为宿主自带、不改变本仓 import 的任何包。
 *    真机复核：`live-smoke` 18/18、`verify-issue-13-14`（logs-test）16/16，均无回归。
 *  - 0.2.1-rc.3 vs 0.2.1-rc.2（2026-10-24）：**仍是纯显式声明**——`^0.2.1-rc.2` 展开是
 *    `>=0.2.1-rc.2 <0.3.0-0`，`semver.satisfies('0.2.1-rc.3', …, { includePrerelease: true })`
 *    为 **true**，官方判定器实测放行；**不改任何插件运行代码**。
 *    逐文件比对（rc.2 用 `npm install` 装一份完整依赖树，306 个宿主包逐个 `lib/`）：
 *    **有差异的 17 个包，逐个查清后没有一处落在本仓引用面内**——
 *      · **本仓 import 的 22 个宿主包 `lib/` 全部逐字节相同**：`cordis` / `cordis-plugin-loader` /
 *        `cosmokit` / `dsh-agent` / `dsh-app-boot`（判定器）/ `dsh-base` / `dsh-client-locale` /
 *        `dsh-client-ui-theme` / `dsh-credentials` / `dsh-credentials-local` / `dsh-headless` /
 *        `dsh-launch-environment` / `dsh-mcp-client` / `dsh-sandbox` / `dsh-scope` /
 *        `dsh-session-query` / `dsh-settings` / `dsh-system-prompt` / `dsh-tools` /
 *        `dsh-user-approval` / `dsh-web-app` / `schemastery`；
 *      · 有差异的 17 个包全是**本仓零引用**的：`dsh-api-remotes`（`lib/client.js`）、
 *        `dsh-api-session-controller`（`.d.ts`）、`dsh-client-modules`（`lib/index.js`）、
 *        `dsh-client-product-analytics`（新增 `typert.*` 与 events `.d.ts`）、
 *        `dsh-client-ui-agent-preset` / `-conversation` / `-plugin-manager` /
 *        `-settings-account` / `-settings-general` / `-sidebar` / `-sidebar-right` / `-workspace`
 *        （客户端产物与槽 `.d.ts`）、`dsh-cordis-client-runner`（`client.js`）、
 *        `dsh-llm-deepseek` / `-account` / `-api-key`（LLM 目录：新增
 *        `listed-catalog` / `listing-cache` / `resolve-catalog` 等 `.d.ts`）、
 *        `dsh-tool-cordis`（`api-catalog.js`）。
 *    `cordis` / `schemastery` 仍是 **4.0.5 / 3.18.5**（与第六~八档同一对）。
 *    包集合 306 → 306：只多一个 `dsh-client-ui-entry-customization`（宿主自带、本仓不引用），
 *    同时少掉的 `dsh` 是打包形状差异（rc.2 那份带 CLI 包、rc.3 的不带），不是删除。
 *    ⇒ 结论：这一档对宿主行为**零影响**，加档只是把「适配到哪一档就写到哪一档」落全。
 *  - 0.2.1-rc.4 vs 0.2.1-rc.3（2026-10-27）：**仍是纯显式声明**——`^0.2.1-rc.3` 展开是
 *    `>=0.2.1-rc.3 <0.3.0-0`，官方判定器对运行时 `0.2.1-rc.4` 实测放行；**不改任何插件运行代码**
 *    （`pnpm -r build` 之后 `lib/` 与 `client.js` 产物零 diff）。边界性证据：把**九段**范围直接喂给
 *    rc.4 的 `evaluatePluginCompatibility` 也判 compatible，**新段没有移动任何接受/拒绝边界**。
 *    逐文件比对（rc.3 用 `npm install` 装一份完整依赖树 + 本机全局 rc.4，307 个宿主包逐个 `lib/`）：
 *    本仓引用的 **27 个**宿主包（16 个代码引用 + 11 个仅文档提及）里 **26 个 `lib/` 逐字节相同**
 *    （含判定器 `dsh-app-boot` 25/25、`dsh-tools` 21/21、`dsh-session` 21/21、`cordis` 19/19、
 *    `dsh-client-ui-theme` 18/18、`schemastery` 4/4）；**唯一有改动的是 `dsh-mcp-client`
 *    （`lib/index.js` +148 B）**，而改动落在本仓**零引用**的路径上——MCP **resources** 处理器新增
 *    `listable = getServerCapabilities()?.resources !== undefined` 守卫（`resources/list` /
 *    `resources/templates/list` 在宿主未声明 resources 能力时直接返回空列表，不再打给 server）。
 *    本仓用的是 MCP **tools**（`mcp__*`），对 `listResources` / `readResource` / `resources/*`
 *    全仓零引用，且该包导出面只有 `{Config, apply, createMcpToolDefinition, inject, name}`。
 *    全量 307 个包里只有 **8 个**有真实内容差异，另外 7 个**全部本仓零引用**：`dsh-client-modules`
 *    （commit 戳）、`dsh-client-ui-conversation`（View 页 tooltip 与一个宿主 locale 键）、
 *    `-settings-account` / `-settings-general` / `-sidebar`（版本串）、`dsh-llm-deepseek-account`
 *    （`console.info` → `console.error`）、`dsh-mcp-resources`（仅 README）；**没有任何文件被增删**。
 *    客户端槽面**完全没动**：`dsh-cordis-client-runner` 的 slot 目录 **103 → 103**、顺序一致、
 *    0 增 0 删 0 改名（本仓注册的槽全在，且 `lib/client.js` 逐字节相同）。
 *    `cordis` / `schemastery` 仍是 **4.0.5 / 3.18.5**，且两个包**整个目录（含 `package.json`）
 *    逐字节相同**——比前几档「除 `package.json` 外相同」更强。包集合 **307 → 307**：无增无删。
 *    ⇒ 结论：这一档对宿主行为**零影响**，加档只是把「适配到哪一档就写到哪一档」落全。
 *    真机复核（本机 `test` profile / 端口 3082）：宿主起在 `http://127.0.0.1:3082/`，
 *    **10/10 个 `@hyzyn` 插件 mounted、0 行 `skipping profile bundle`、0 行 `disabling profile
 *    plugin row`**；`pnpm live-smoke`（模板 profile 即本机 `test`）**18/18 PASS**；
 *    主题令牌快照重新生成后 403 个令牌与 rc.4 逐字一致（只有 `dshVersion` / `generatedAt`
 *    两个元数据位变化）。
 *  - **0.2.1-rc.5（2026-10-30 实测）**：同样是**纯显式声明**，对宿主行为零影响。
 *    `@deepseek-ai/dsh` 的依赖集合 **86 → 86，0 增 0 删**，只有版本串从 rc.4 抬到 rc.5；
 *    本仓唯一 import 的两个宿主运行时包 `@deepseek-ai/cordis`（仍 `~4.0.5`）与
 *    `@deepseek-ai/schemastery`（仍 `~3.18.5`）两档声明一致。本仓引用面逐文件比对：
 *    `dsh-tools`（28 个文件）、`dsh-mcp-client`（11 个文件）**除 `package.json` 外逐字节相同**；
 *    `dsh-cordis-client-runner/lib/client.js` 的槽定义 **104 → 104**、`name` 集合 **368 → 368**
 *    一致，归一化 `source` 行号后**唯一**的语义差异是 `ReasoningBodyOwnerProps` 多了 `rawText`
 *    （reasoning 正文槽改成「原始 + 展示态」双字段）——**本仓不注册该槽**（本仓注册的是
 *    `plugins.bundle.config` / `plugins.row.config` / `sessions` / `settings.kit.item` /
 *    `settings.plugin.item` / `sidebar.right.pane.tab`），零引用。
 *    真机复核（本机 `test` profile / 端口 3082）：宿主起在 `http://127.0.0.1:3082/`，
 *    **10/10 个 `@hyzyn` 插件 mounted、0 行 `skipping profile bundle`、0 行 `disabling profile
 *    plugin row`**；`pnpm live-smoke --bootstrap --strict`（模板 profile 即本机 `test`）
 *    **18/18 PASS**；`dsh plugin add` 不需要任何 `compatibility.json` 豁免；
 *    `node scripts/check-dsh-peers.mjs --app-boot` 用 rc.5 的官方判定器逐包核对通过；
 *    主题令牌快照与 rc.5 逐字一致（403 个令牌，只有 `dshVersion` 元数据位变化）。
 *  - **0.2.2-alpha.3（2026-11-04 实测）**：**不是零差异**——这一档是 0.2.2 线的首档，
 *    宿主新增 **25** 个包（`dsh-client-ui-user-questions` / `dsh-tool-executor-*` /
 *    `dsh-official-bundles` 等）、移除 1 个客户端包（`dsh-client-ui-deepseek-model-label-1017`），
 *    `@deepseek-ai/dsh` 的依赖集合 **86 → 90**；运行时依赖 `cordis` 4.0.5 → 4.0.6-alpha.2、
 *    `schemastery` 3.18.5 → 3.18.6-alpha.2（两个包的 `lib/` 仍**逐字节相同**，只有版本串变）。
 *    本仓引用面 **26** 个宿主包里 **12 个 `lib/` 逐字节相同、14 个有改动**；逐条核对后只有两处
 *    真实影响：
 *      · `dsh-client-ui-theme` 移除了 `--dsw-specific-sidebar-nav-item-hover`（rss / search
 *        侧栏 hover 底色会整条失效、tty 退到自家 fallback）——三处已改用宿主侧栏自己在用的
 *        `--dsw-alias-interactive-bg-hover`（已适配的每一档都存在），主题令牌快照 403 → 414
 *        （移除 1、新增 12）；`dsh-client-ui-theme` 的新增令牌本仓一个都没用。
 *      · `dsh-client-ui-user-questions` 的 CSS 自定义属性 `--question-copy` 命中了同意方案的
 *        裸 `--question` 确认框判据——核对后确认它是**页内提问卡片**（`ctx.userQuestions` +
 *        `dsh-tool-ask-user`），不是 OS 级确认框；判据收窄为 `--question(?![\w-])`，
 *        `docs/os-consent-plan.md` 的复核基线同步到 alpha.3。
 *    其余改动均为内部实现或类型面：`dsh-tools` 的 `lib/` 改 29 个文件，但 `defineTool` /
 *    `DefineToolOptions` 的形状未变（只新增 `projectToolSchema` 导出）；`dsh-mcp-client` /
 *    `dsh-subprocess(-local)` / `dsh-credentials(-local)` / `dsh-launch-environment` /
 *    `dsh-web-app` / `dsh-session-query` / `dsh-base` / `dsh-scope` 的 `lib/` 逐字节相同；
 *    `dsh-settings.configure()` 的所有者形态由 fiber 改成 `owner.ctx.fiber`，本仓传 fiber 时
 *    `fiber.ctx.fiber === fiber`，实测注册正常。客户端槽定义**只增不减**（字符串面 95 → 99，
 *    新增 `conversation.chat.text-interaction` / `conversation.chat.user.before` /
 *    `settings.section.icon` / `sidebar.session.row.trailing`；本仓注册的 6 个槽全在）。
 *    真机：官方判定器 **12 档 × 14 条目全放行**；`live-smoke --bootstrap --strict --render
 *    --chrome-arg --no-sandbox` **23/23 PASS**（18 条 HTTP + 5 条真浏览器）；全量 profile 装上
 *    11 个可安装包后 **11/11 全部加载（10 行 `mounted` + `dsh-tty` 的
 *    `agent tools registered`）、0 行 `skipping profile bundle`、
 *    0 行 `disabling profile plugin row`**；`verify-client-ui --mode boot` **6/6 PASS**（11 个
 *    `@hyzyn` bundle 真加载、0 未捕获异常、0 失败子请求）。⇒ 这一档**不能**照抄「纯显式声明 /
 *    零差异」的写法：它改了客户端令牌，必须带着上述适配一起声明。
 *  - **0.2.2-rc.1（第十三档基线，2026-11-05 实测）**：**纯显式声明、零差异**——`0.2.2-rc.1`
 *    本来就被 `^0.2.2-alpha.3` 覆盖（同一个 `0.2.2` 版本元组，预发布之间不比大小），
 *    官方判定器实测放行。逐文件比对（alpha.3 装一份完整依赖树 + 本机 rc.1，各 331 / 330 个
 *    宿主包逐个 `lib/`）：**有差异的只有 4 个包，且差异只有版本串**——`dsh-client-modules`
 *    （commit 哈希）与 `dsh-client-ui-settings-account` / `-settings-general` / `-sidebar`
 *    （`0.2.2-alpha.3` → `0.2.2-rc.1`，各 2 行）；其余 **327 个逐字节相同**，其中含本仓 import
 *    的全部 26 个宿主包、`dsh` CLI 自己的 `lib/`（20 个文件）与 `dsh-cordis-client-runner`
 *    的槽目录（`lib/client.js` 435100 字节逐字节相同，字符串面 99 → 99、0 增 0 删 0 改名）。
 *    `@deepseek-ai/dsh` 的依赖集合 **90 → 90**（0 增 0 删），宿主包集合不变；运行时
 *    `cordis` 4.0.6-alpha.2 → **4.1.0**、`schemastery` 3.18.6-alpha.2 → **3.19.0**、
 *    `cosmokit` 1.8.7-alpha.2 → 1.9.0、`cordis-plugin-loader` 1.0.7-alpha.2 → 1.1.0 ——
 *    这四个的 `lib/` 也**逐字节相同**（预发布转正，只有版本串变），`engines.node`
 *    仍是 `>=24.9.0`。主题令牌 **414 → 414**、`--check` 与宿主逐字一致（快照只差
 *    `dshVersion` / `generatedAt` 两个元数据位）。⇒ 这一档对宿主行为零影响，加档只是把
 *    「适配到哪一档就写到哪一档」落全（`RELEASING.md` 的加档规则：零差异不是显式化的定义、
 *    只是常态）。实测证据：官方判定器（自报运行时 `0.2.2-rc.1`）**十三档 × 14 条目全放行**；
 *    隔离 `DSH_HOME` 起真宿主后 **11/11 个可安装包全部加载、0 行 `skipping profile bundle`、
 *    0 行 `disabling profile plugin row`**；发版前的全面测试里 `live-smoke --render` **23/23**、
 *    `verify-client-ui` **17/1/0**、`verify-rss-opml` **9/9**、`verify-codegraph-host-contract`
 *    **42/42**、`verify-issue-13-14` **15/2/0**（逐条落点见 `packages/codegraph/ROADMAP.md` 的
 *    第十三档条目）。
 *    ⚠️ **2026-11-05 全面测试补正**：「零差异」只对宿主**包**（`lib/` 逐字节）成立，对宿主的
 *    **使用面**不成立——0.2.2 线起 `dsh-tools` 删掉了 `ToolRuntime` 的 `mode` 配置项（要原生
 *    执行得单独 mount `@deepseek-ai/dsh-tool-executor-native`）、`tools.execute()` 改成**批** API、
 *    `AgentRegistry` 新增 `static inject = ["sessionProjections"]`。五个进程内真机脚本与两处
 *    浏览器夹具因此红的红、瞎的瞎，已在本轮一并修好；判据与清单见 ROADMAP 第十三档条目。
 *  - **0.2.2-rc.2（第十四档基线，2026-11-11 实测）**：**显式声明，但不是零差异**——`0.2.2-rc.2`
 *    本来就被 `^0.2.2-rc.1` 覆盖（同一个 `0.2.2` 版本元组，预发布之间不比大小；`semver.satisfies`
 *    在 plain 与 `includePrerelease` 下都为真），官方判定器实测放行。**宿主 API 面一处未改**：
 *    `dsh-app-boot` 的 `src/plugin-compatibility.ts`、`dsh-tools` 的 `src/schema.ts`（`defineTool`）、
 *    `dsh-host-webserver` 的整个 `src/` 在两档之间 **diff 为空**；`@deepseek-ai/dsh` 伞包在本仓 `src`
 *    里零导入，客户端半体也只 import react 三兄弟。所以 release note 里两句吓人的话都打不到本仓：
 *    「浮层定位要适配新接口」——`useAnchoredPosition` / `getAnchorRect` 在 `client-src` 零命中
 *    （15 处浮层全部自绘定位）；「工具失败的错误类型与代码变了」——那是**纯增量**（新增
 *    `ToolContextUnavailableError` 与审批拒绝的 `ApprovalError` 三元码，`errorInfo()` 判据一字未动，
 *    本仓 107 处 `throw new Error` 照旧被接受，只是不带 `info`）。真正变的是**主题令牌 414 → 450
 *    （+36 / 0 删除 / 0 改名）**——本仓在用的 45 个 `--dsw-*` 全部存活，快照已用 rc.2 宿主重新生成
 *    并与之一致。
 *    ⚠️ **一条会改变验收方式的宿主变更**：rc.2 起可选插件客户端 bundle 加载失败**不再中止宿主启动**
 *    （`packages/client/web/src/boot-client.ts` 的 `requiredClientEntryNames` 白名单只含内置包，插件侧
 *    降级为一次 `console.warn`），且「已启用」不再等于「已加载」——验收必须看控制台与 `error` /
 *    `entryId`，不能只看页面能打开。
 *    实测证据：官方判定器（自报运行时 `0.2.2-rc.2`，由 tag 源码 `build:lib` + `build:web` 自建——
 *    这一档发布时 **npm 上还没有 rc.2**，`latest` 仍是 rc.1）**十四档 × 14 条目全放行**；隔离
 *    `DSH_HOME` 起真宿主后 **12 个包全部加载（10 行 `mounted` + `dsh-tty` / `dsh-docker` 各一行
 *    `agent tools registered`）、0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**，
 *    `GET /api/dsh-docker/targets` 与 `GET /api/dsh-tty/config` 均 200、根页面 200（43270 B）；
 *    `live-smoke --bootstrap --strict --render --chrome-arg --no-sandbox` **23/23 PASS**（18 条 HTTP +
 *    5 条真浏览器）。逐条落点见 `packages/codegraph/ROADMAP.md` 的第十四档条目。
 *  - **0.2.2-rc.3（第十五档基线，2026-11-13 实测）**：**纯显式声明、零差异**——`0.2.2-rc.3`
 *    本来就被 `^0.2.2-rc.2` 覆盖（同一个 `0.2.2` 版本元组，预发布之间不比大小；`semver.satisfies`
 *    在 plain 与 `includePrerelease` 下都为真），加档只是把「适配到哪一档就写到哪一档」落全。
 *    逐文件比对（rc.2 取**桌面版自带的那份** `app.asar` 里的 dsh 载荷 + 本机 npm 全局 rc.3，
 *    两边各 339 个宿主包、其中 **337 个两边都有**，逐个比对时先把版本串与构建产物里的
 *    CSS Module 类名哈希归一化；rc.3 只多两个包——新增的官方 bundle
 *    `dsh-deepseek-chat-import` 与 `libreoffice-kit-wasm`，均本仓零引用；rc.2 侧多出的
 *    `dsh` / `dsh-desktop-host` 是桌面版载荷的打包形状差异，不是删除）：
 *      · **本仓 import 的宿主包 `lib/` 全部逐字节相同**：`cordis`（含 `cordis-plugin-loader` /
 *        `cosmokit`）/ `dsh-app-boot`（判定器）/ `dsh-tools`（`defineTool`）/ `dsh-host-webserver` /
 *        `dsh-mcp-client` / `dsh-subprocess` / `dsh-subprocess-local` / `dsh-settings` /
 *        `dsh-storage` / `schemastery`；
 *      · 有真实改动的只有 **8 个包的 `src/`**，逐个查清后一处都不落在本仓引用面内：
 *        `dsh-client-ui-sidebar` / `-workspace`（**槽面只增**——新增 `sidebar.session.action`
 *        （`hoc`）与 `workspace.picker` Factory + `workspace.picker.directoryFlow`）、
 *        `dsh-client-ui-directory-picker-browse` / `-native`（把原生/浏览式目录选择器补进第三个
 *        directoryFlow 洞）、`dsh-cordis-client-runner`（槽目录同步新增两条，仍 0 删 0 改名）、
 *        `dsh-official-bundles`（官方 bundle 清单新增 `@deepseek-ai/dsh-deepseek-chat-import`）、
 *        `dsh-session-log-export`（归档时附件不可读不再整体失败，改为记进 `missing`）、
 *        `dsh-tool-cordis`（API 目录文档追加上面的 `deepseekChatImport`）；
 *      · 本仓注册的槽只有 `settings.kit.item` / `settings.plugin.item` /
 *        `sidebar.right.pane.tab` 三条，两档之间逐字节相同，新增的两条槽本仓零注册；
 *      · 其余约 36 个 `client-ui-*` 的 `lib/client.js` 差异**只有 CSS Module 类名前缀**
 *        （构建期哈希换了种子，如 `._0K0vAa_cards` → `.k74WwW_cards`），归一化后为空。
 *    主题令牌 **450 → 450**（只差 `dshVersion` / `generatedAt` 两个元数据位），本仓在用的
 *    `--dsw-*` 全部存活，快照**不需要重建**（`--check` 逐字一致）。
 *    实测证据：官方判定器（自报运行时 `0.2.2-rc.3`）**十五档 × 14 条目全放行**；隔离
 *    `DSH_HOME` 起真宿主后全部包加载、0 行 `skipping profile bundle`、0 行
 *    `disabling profile plugin row`。逐条落点见 `packages/codegraph/ROADMAP.md` 的第十五档条目。
 *  - **0.2.2-rc.4（第十六档基线，2026-11-18 实测）**：**显式声明，但不是零差异**——`0.2.2-rc.4`
 *    本来就被 `^0.2.2-rc.3` 覆盖（同一个 `0.2.2` 版本元组，预发布之间不比大小；`semver.satisfies`
 *    在 plain 与 `includePrerelease` 下都为真），加档只是把「适配到哪一档就写到哪一档」落全。
 *    取证口径：rc.3 取**桌面版自带的那份 `app.asar` 载荷**（桌面版仍停在 rc.3），rc.4 取本机
 *    npm 全局安装。两边各 338 / 339 个宿主包、其中 **336 个两边都有**，逐文件比对时先把版本串、
 *    构建期 CSS Module 类名哈希（含 `.\34 ` 这类转义前缀）与 `dsh-client-modules` 里的 commit
 *    串归一化：rc.3 侧多出的 `dsh` / `dsh-desktop-host` 是桌面版载荷的打包形状差异；rc.4 侧多出
 *    的 `libreoffice-kit` / `-darwin-arm64` / `-wasm` 是 npm 发布面的平台包（桌面版载荷没带），
 *    均本仓零引用。
 *      · **本仓 import 的宿主包 `lib/` 全部逐字节相同**：`cordis`（含 `cordis-plugin-loader` /
 *        `cosmokit`）/ `dsh-app-boot`（判定器）/ `dsh-tools`（`defineTool`）/ `dsh-host-webserver` /
 *        `dsh-mcp-client` / `dsh-subprocess` / `dsh-subprocess-local` / `dsh-settings` /
 *        `dsh-storage` / `schemastery`；**槽面与官方 bundle 清单这一档一条都没动**——
 *        `dsh-cordis-client-runner`（槽目录）、`dsh-client-ui-slots`、`dsh-official-bundles`、
 *        `dsh-web-frontend` 的 `lib/` 同样逐字节相同（本仓注册的三条槽不受影响）；
 *      · 真实改动只有三处，一处都不落在本仓引用面内：
 *        ① `dsh-llm` 的错误码表新增 `CONTENT_REFUSED`（**纯增量**），`dsh-llm-deepseek` 随之给
 *           `refusal` 停止原因加了 `refusal(details)` 分支（把提供方给的 explanation 透出）——
 *           `dsh-llm` 在本仓 `src` 里**零导入**，只在注释里被引用；
 *        ② `dsh-experimental-liveshare` 起子进程时多注入 `workerNodeModeEnv`；
 *        ③ `dsh-experimental-inspector` 的 DevTools 分块整包换版（Chromium DevTools 版本），
 *           由 `dsh-experimental-inspector` 自带，本仓零引用；
 *      · 其余约 93 个 `client-ui-*` 与少数内联包（`dsh-tmux-context` / `dsh-repeat-tool-reminder` /
 *        `dsh-session-persistence-jsonl` 等把 `dsh-llm` 错误码表打进产物的包）的差异，归一化后
 *        **只剩上面 ① 那一行枚举与 CSS Module 类名前缀**（构建期换了哈希种子，如
 *        `.rK_xAW_card` → `._8HJdBW_card`）；`dsh-client-modules` 只差 commit 串
 *        （`6b729fe` → `70005a5`）。
 *    `@deepseek-ai/dsh` 的依赖集合 **91 → 91**（0 增 0 删），运行时依赖 `cordis` 4.1.0 /
 *    `schemastery` 3.19.0 / `cosmokit` 1.9.0 与上一档同版本且 `lib/` 逐字节相同，`engines.node`
 *    仍是 `>=24.9.0`。主题令牌 **450 → 450**（只差 `dshVersion` / `generatedAt` 两个元数据位），
 *    本仓在用的 `--dsw-*` 全部存活，快照**不需要重建**（`--check` 逐字一致）。
 *    实测证据：官方判定器（自报运行时 `0.2.2-rc.4`）**十六档 × 14 条目全放行**；隔离
 *    `DSH_HOME` 起真宿主后全部包加载、0 行 `skipping profile bundle`、0 行
 *    `disabling profile plugin row`。逐条落点见 `packages/codegraph/ROADMAP.md` 的第十六档条目。
 *  - **0.2.2-rc.5（第十七档基线，2026-11-24 实测）**：**显式声明，引用面零差异**——`0.2.2-rc.5`
 *    本来就被 `^0.2.2-rc.4` 覆盖（同一个 `0.2.2` 版本元组，预发布之间不比大小；`semver.satisfies`
 *    在 plain 与 `includePrerelease` 下都为真），加档只是把「适配到哪一档就写到哪一档」落全。
 *    取证口径：**两边都用 npm 装**（rc.4 用 `--registry=https://registry.npmjs.org` 装到一次性
 *    临时目录，rc.5 取本机全局）。各 **339** 个宿主包、集合**完全一致**；逐文件比对 **17963 个
 *    文件**，归一化版本串 / 构建期 CSS Module 类名哈希 / `dsh-client-modules` 里的 commit 串后，
 *    有实质差异的**只有 55 个文件、全在 6 个包的 web 搜索面上**，一处都不落在本仓引用面内。
 *      · **本仓 import 的宿主包 `lib/` 全部逐字节相同**：`cordis`（含 `cordis-plugin-loader` /
 *        `cosmokit`）/ `dsh-app-boot`（判定器）/ `dsh-tools`（`defineTool`）/ `dsh-host-webserver` /
 *        `dsh-mcp-client` / `dsh-subprocess` / `dsh-subprocess-local` / `dsh-settings` /
 *        `dsh-storage` / `schemastery`；`dsh` CLI 自己的 `lib/`（26 个文件）同样逐字节相同；
 *      · **槽面与官方 bundle 清单这一档一条都没动**——`dsh-cordis-client-runner`
 *        （槽目录 / `lib/client.js` 385543 B 逐字节相同，点分槽名 122 → 122、0 增 0 删 0 改名）、
 *        `dsh-official-bundles`、`dsh-client-ui-theme`（450 个令牌）的 `lib/` 同样逐字节相同；
 *      · 真实改动集中在**网页搜索的 provider 选择**（`dsh-web` 的 `WebSearchRequest` 多一个可选的
 *        `llmProvider`，未显式配置搜索 provider 时按模型请求的路由选：DeepSeek 路由用旧版
 *        Messages 搜索、其余用 Search API；`dsh-tool-web` / `dsh-web-search-deepseek` /
 *        `dsh-web-deepseek-api` / `dsh-client-ui-settings-web-search` 随之改文案与 `searchAutoHint`，
 *        `dsh-base/cordis.patch.yml` 据此删掉写死的 `searchProvider: deepseek-search-api`）——
 *        本仓对 `ctx.web` / `searchProvider` / `fetchProvider` / `dsh-web` 的搜索接缝**全仓零引用**
 *        （`grep` 过每个包的 `src` 与 `client-src`）；`dsh-api-remotes/lib/client.js`
 *        只差一处内嵌的 `sourceLocation` **行号**（`152` → `174`），`dsh-tool-cordis` 的 API 目录
 *        差的是同一条 `WebSearchRequest` 声明；其余差异全部是这两个包的 `.map` 与 `src/` 同步产物；
 *      · 另有一处**只在 rc.5 安装面上**的差异：`dsh-acp/lib/index.js.bak-channel-20261122-145244`
 *        是本机手工改 `dsh-acp` 渠道时留下的备份文件（与本仓无关，`npm` 装出来的 rc.5 里才有；
 *        它旁边的 `index.js` 与 rc.4 **逐字节相同**）。
 *    `@deepseek-ai/dsh` 的依赖集合 **91 → 91**（0 增 0 删），运行时依赖 `cordis` 4.1.0 /
 *    `schemastery` 3.19.0 / `cosmokit` 1.9.0 / `cordis-plugin-loader` 1.1.0 与上一档同版本且
 *    `lib/` 逐字节相同，`engines.node` 仍是 `>=24.9.0`。主题令牌 **450 → 450**，
 *    `sync-dsh-theme-tokens --check` 与 rc.5 宿主**逐字一致**——这一档**不需要重建**快照。
 *    实测证据：官方判定器（自报运行时 `0.2.2-rc.5`）**十七档 × 14 条目全放行**；隔离
 *    `DSH_HOME` 起真宿主后全部包加载、0 行 `skipping profile bundle`、0 行
 *    `disabling profile plugin row`。逐条落点见 `packages/codegraph/ROADMAP.md` 的第十七档条目。

 *  - **0.3.0-alpha.1（第十八档基线，2026-12-12 实测）**：**修边界，而且是一次真换档**——
 *    `0.3.0-alpha.1` 落在 `^0.2.2-rc.5` 展开的 `>=0.2.2-rc.5 <0.3.0-0` **之外**，老段判死它。
 *    边界性证据不是推理：本机真实 profile 里**已发布版本**在 `0.3.0-alpha.1` 上逐条被跳过，
 *    日志原文 `skipping profile bundle … incompatible with dsh 0.3.0-alpha.1`（`@hyzyn/dsh-env`
 *    / `-mcp` / `-prompt` / `-profile` / `-rss` / `-codegraph` / `-tty` / `-search` / `-docker` /
 *    `-kit-settings` / `-loglens` 与第三方 `dshmarket` 全中）。
 *    **宿主侧变化（逐条对到本仓引用面）**：
 *      · `@deepseek-ai/dsh` 的依赖集合 **91 → 99**；宿主包集合删 **9**（`dsh-tool-executor-native`
 *        / `-ptc`、`dsh-tool-office`、`dsh-tool-working-directory`、`dsh-personalized-recommendations`、
 *        `dsh-client-ui-settings-plugins` / `-settings-plugin-inventory`、`dsh-experimental-cua-macos`、
 *        `libreoffice-kit-wasm`）、增 **59**（`dsh-tool-registry-native` / `-ptc`、`dsh-client-ui-slots`、
 *        `dsh-exec-host` / `-ssh`、`dsh-session-store` / `-data` / `-persistence-sqlite`、`dsh-fs`、 *        `dsh-error`、`dsh-latest-reminder` 等）。
 *      · 运行时依赖：`cordis` 4.1.0 → **4.2.0**（`ctx.root` 由字符串属性改成 `Symbol` 键、
 *        `Service.config` → `Service.metadata`、`emit()` 改「跑完再聚合 AggregateError」——前两条
 *        **本仓零引用**，第三条只会更宽容）；`cordis-plugin-loader` 1.1.0 → 1.2.0（新增
 *        `validateOptions`，条目缺 `name` 时 create/update 直接抛 `EntryValidationError`；本仓只读
 *        `entries()`，不写条目）；`schemastery` 3.19.0 → 3.20.0 与 `cosmokit` 1.9.0 → 1.10.0 的
 *        `lib/` **逐字节相同**（只有版本串与依赖区间变）。
 *      · **`dsh-tools` 删掉了 `schemas(scope?)`**（A `lib/types/index.d.ts:110` 有、B 整份无），
 *        替代品是 `getAll(scope?) → readonly ToolDefinition[]`（B `:169`）。本仓有 **4 处**消费：
 *        `kit` 的 `attachTierRestrict`（只读档工具裁剪）、`mcp` 的 `attachAgentSurface`（按需加载）、
 *        `mcp` 的 `registeredToolCounts`（`/restart` 的 `connection` 判据）、`search` 的 MCP 工具通道。
 *        只认旧名字的后果是**静默退化**（不报错、单测全绿：夹具只实现 `schemas`），2026-12-12 在
 *        `0.3.0-alpha.1` 真运行时上实测到 `/restart` 的 `connection` 恒 `pending`、`toolCount` 恒空。
 *        处置：判据收进 `@hyzyn/dsh-kit` 的 `tools-compat`（`canListTools` / `listRegisteredTools`，
 *        **优先旧名字**，17 个老 cohort 上行为逐字不变），4 处一起改，并加 `tools-compat.test.ts`
 *        （三种宿主形态 + 抛错边界）把这个契约钉住。
 *      · 执行器拆成 **root registry**：`ToolRuntime` 不再自带 root，`dsh-tool-registry-native` 的
 *        `apply()` 只有一句 `ctx.tools.setRoot(...)`；没有它 `tools.get/getAll/execute` 一律抛
 *        `ToolRegistryUnavailableError`。真机脚本的 `loadFirstRuntime` / `mountToolRegistry` 就是这条。
 *      · 主题令牌 **450 → 453**（+3 / 0 删除 / 0 改名：`--dsw-alias-appearance-selected-border`、
 *        `-selected-fill`、`--dsw-alias-bg-presentation-stage`）；快照已用该档宿主重新生成，
 *        本仓在用的 54 个 `--dsw-*` **一个都没少**。
 *      · 客户端槽 **116 → 149**（+35 / −2 / **0 改名**）：删掉的是 `settings.plugins.tab` 与
 *        `conversation.session.header.actions.subagent.footer`（随 `dsh-client-ui-settings-plugins*`
 *        整包下线）；槽注册表内核搬进新包 `dsh-client-ui-slots`（消费方改 `…/client` 子路径），
 *        `children → renderSlot` 机制与 `registerOptions` 未变。本仓注册的 6 条
 *        （`plugins.bundle.config` / `plugins.row.config` / `sidebar.right.pane.tab` / `settings.section`
 *        / `sidebar.panellist` / `main`）**全部存活**，`settings.kit.item` 是自声明、与宿主无关。
 *        可选插件客户端 bundle 加载失败**仍然只是 warn**（白名单 7 → 8 条内置包，函数体逐字节相同）。
 *      · 官方 bundle 清单扩容（新增 `CONNECTOR_BUNDLES` / `DESKTOP_ONLY_BUNDLES` /
 *        `OFFICIAL_CONNECTOR_CATALOG`），本仓零引用。**产品级提示**：新增的
 *        `dsh-experimental-terminal-bundle` 是「可安装的官方 terminal bundle」，与 `@hyzyn/dsh-tty`
 *        功能面重叠，同装时的表现要在验收里留意。
 *      · 宿主 `engines.node`：`>=24.9.0` → **`^24.22.3 || >=26.13.1`**（排除 25 线）。本仓开发下限
 *        仍是 22.19，但**要跑这一档的宿主**得是 24.22.3+（本机 `dsh --version` 已是该档）。
 *    **本仓改动面**：运行代码 4 处 `schemas()` 收敛到 `@hyzyn/dsh-kit` 的 `tools-compat`；
 *    `packages/kit` 因此 bump（0.8.1 → 0.8.2，11 处钉子跟齐）；主题令牌快照重建；
 *    `scripts/lib/live-harness.mjs` 新增 `loadFirstRuntime` / `mountToolRegistry` /
 *    `mountSessionDataIfPresent` 与 `scripts/lib/tool-listing.mjs`（真机脚本的跨档入口）。
 *    客户端半体**零改动**。
 *    **实测证据**：① 官方判定器（`--app-boot`，自报运行时 `0.3.0-alpha.1`）**十八档 × 14 条目全放行**。
 *    ② 隔离 `DSH_HOME`（`/tmp`）起真宿主、11 个可安装包 `link:` 进去：**11/11 全部加载**（10 行
 *    `mounted` + `dsh-tty` / `dsh-docker` 各一行 `agent tools registered`）、**0 行
 *    `skipping profile bundle`、0 行 `disabling profile plugin row`**，`dsh plugin add` **无需任何豁免**。
 *    ③ `live-host-smoke --bootstrap --strict`（`DSH_HOME` 指向一次性 `/tmp` 目录）**18/18 PASS**。
 *    ④ 进程内真机脚本（link 到该档 runtime 后实跑）：`verify-mcp-restart` **12/12**、
 *    `verify-mcp-on-demand` **10/10** 全绿——`/restart` 的 `connection` 判据正是靠 ④ 才暴露并修好的。
 *    ⚠️ 同一轮实测里仍有 4 个进程内脚本**没跑绿**（它们的「最小 root」还没补完该档新增的服务链，
 *    属**测试夹具债**、不影响插件运行）：`verify-cg69-real-cordis` 2/3、
 *    `verify-codegraph-agent-integration` 8/9、`verify-codegraph-agent-scope` 2/4、
 *    `verify-tier-restrict` 4/5（首个失败是 `root.sessions.create is not a function`——
 *    `SessionStore` 在该档搬进 `dsh-session-store` 且服务面收窄）。台账见
 *    `packages/codegraph/ROADMAP.md` 的第十八档条目。

 *  - **0.3.0-rc.1（第十九档基线，2026-12-13 实测）**：**显式声明，引用面零差异**——`0.3.0-rc.1` 本来就被
 *    `^0.3.0-alpha.1` 覆盖（同一个 `0.3.0` 版本元组，预发布之间不比大小），加档只是把「适配到哪一档就写到
 *    哪一档」落全。取证口径：两边**都用 npm 装**（alpha.1 装到一次性临时目录，rc.1 取本机 npm 全局），
 *    各 650 / 649 个宿主包，集合**完全一致**（rc.1 侧少的那个是 CLI 伞包 `@deepseek-ai/dsh`——它只作为
 *    安装入口存在，不是删除）。本仓 import 的宿主包 `lib/` **全部逐字节相同**：`cordis` 4.2.0 /
 *    `cordis-plugin-loader` 1.2.0 / `schemastery` 3.20.0 / `cosmokit` 1.10.0 / `dsh-tools` /
 *    `dsh-mcp-client` / `dsh-app-boot`（判定器）/ `dsh-client-ui-theme` / `dsh-base` / `dsh-web-app` /
 *    `dsh-system-prompt` / `dsh-session-projection` / `dsh-session-data` / `dsh-session-store` /
 *    `dsh-tool-registry-native` / `dsh-agent` / `dsh-scope` / `dsh-client-locale`；运行时依赖的版本区间与
 *    alpha.1 **完全相同**（`~4.2.0` / `~3.20.0` / `~1.2.0`），`engines.node` 仍是 `^24.22.3 || >=26.13.1`。
 *    三处真实差异，查清后**一处都不落在本仓引用面内**：
 *      · `dsh-cordis-client-runner` 的槽目录 **149 → 150**（+1 / 0 删除 / 0 改名：新增
 *        `conversation.session.panel.activity.item.actions`，`ui-session-panel` 那个面板里"一行里除 goto 之外的
 *        控件位"）——本仓注册的 6 条宿主槽（`main` / `sidebar.panellist` / `sidebar.right.pane.tab` /
 *        `settings.section` / `plugins.bundle.config` / `plugins.row.config`）**全部存活**；
 *      · `dsh-official-bundles` 的清单把 `dsh-cua-bundle` 挪进了 `MORE_BUNDLES` 并把 `auto-review` 调到
 *        `EXPERIMENTAL_BUNDLES`（本仓零引用）；
 *      · `dsh-client-modules` 只差内嵌的 commit 串（`f7175e9` → `644b8bf`）。
 *    主题令牌 **453 → 453**（`dsh-client-ui-theme/lib/client.js` 逐字节相同），快照只用 rc.1 宿主重新生成、
 *    只换了 `dshVersion` / `generatedAt` 两个元数据位。
 *    实测证据：① 官方判定器（自报运行时 `0.3.0-rc.1`）**十九档 × 14 条目全放行**；
 *    ② 隔离 `DSH_HOME` 起 rc.1 真宿主、11 个可安装包 `link:` 进去：**11/11 全部加载**（10 行 `mounted` +
 *    `dsh-tty` / `dsh-docker` 各一行 `agent tools registered`）、**0 行 `skipping profile bundle`、
 *    0 行 `disabling profile plugin row`**，`dsh plugin add` **无需任何豁免**；根页面带 token 换 cookie 后
 *    **200（52923 B）**，`/api/dsh-docker/targets`（24 B）、`/api/dsh-tty/config`（1015 B）、
 *    `/api/dsh-rss/config`（1859 B）均 **200**；③ `live-host-smoke --bootstrap --strict`（`--dsh` 指向 rc.1）
 *    **18/18 PASS**；④ 进程内真机脚本 `verify-mcp-restart` **12/12**、`verify-mcp-on-demand` **10/10**；
 *    ⑤ 工作区 link 到该档后 `pnpm -r typecheck` **13/13 包全绿**。
 *    ⚠️ 第十八档那条记下的 4 个进程内脚本夹具债（`cg69-real-cordis` / `agent-integration` /
 *    `agent-scope` / `tier-restrict`）在这一档**同样未修**——它们是**同一套最小 root 的服务链缺口**，
 *    与宿主版本无关，不随加档变好也不变坏（明细见 ROADMAP 第十八档条目）。
 *  - **0.3.0-rc.2（第二十档基线，2026-12-15 实测）**：**显式声明，引用面零差异**——`0.3.0-rc.2` 本来就被
 *    `^0.3.0-rc.1` 覆盖（同一个 `0.3.0` 版本元组，预发布之间不比大小），加档只是把「适配到哪一档就写到
 *    哪一档」落全。取证口径：rc.1 与 rc.2 **都从 npm 装到一次性临时目录**逐文件比对；宿主 `@deepseek-ai`
 *    包集合 **390 → 389**，只少了随 CUA 内置化退休的 `dsh-cua-bundle`；`@deepseek-ai/dsh` 的依赖集合
 *    **99 → 98**（同样只删 `dsh-cua-bundle`），其余都是 rc.1 → rc.2 的版本号同步；运行时依赖版本区间
 *    （`cordis ~4.2.0` / `cordis-plugin-loader ~1.2.0` / `schemastery ~3.20.0` / `cosmokit ~1.10.0`）与
 *    `engines.node`（`^24.22.3 || >=26.13.1`）不变。本仓引用面：
 *      · `cordis` / `cordis-plugin-loader` / `schemastery` / `cosmokit` / `dsh-mcp-client` /
 *        `dsh-tool-executor-native` / `dsh-client-ui-theme` 的 `lib/`、`dsh-tools` 的运行时
 *        `lib/index.js`、`dsh` CLI 的 `lib/` **全部逐字节相同**；`dsh-tools` / `dsh-session-projection` /
 *        `dsh-client-modules` / `dsh-base` 的差异只是注释或文档链接；`dsh-app-boot` 的判定器
 *        `plugin-compatibility.ts` 逐字节相同，只在 profile 读取时新增 `migrateCuaBundle`（把旧
 *        `@deepseek-ai/dsh-cua-bundle` 选择迁到内置 `ui-cua` 配置），`dsh-web-app` 新增 `cua.patch.yml`；
 *        `dsh-official-bundles` 移除 CUA bundle 并新增 `cua-mcp` 模板；本仓对 CUA 零引用。
 *      · 客户端槽 **150 → 151**（+1：`plugins.item.control`；0 删除 / 0 改名）；本仓注册的 6 条宿主槽
 *        `main` / `sidebar.panellist` / `sidebar.right.pane.tab` / `settings.section` /
 *        `plugins.bundle.config` / `plugins.row.config` 全部存活；`dsh-client-ui-plugin-manager` 另增量
 *        提供 `pluginNavigation.openItem`。
 *      · 主题令牌 **453 → 453**（`dsh-client-ui-theme/lib/client.js` 逐字节相同）；快照只用 rc.2 宿主重新生成，
 *        只换了 `dshVersion` / `generatedAt` 两个元数据位。
 *    实测证据：① 官方判定器（自报运行时 `0.3.0-rc.2`）**二十档 × 14 条目全放行**；② 隔离 `DSH_HOME` 起 rc.2
 *    真宿主、11 个可安装包 `link:` 进去：**11/11 全部加载**（10 行 `mounted` + `dsh-tty` / `dsh-docker` 各一行
 *    `agent tools registered`）、**0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**，
 *    `dsh plugin add` **无需任何豁免**；③ `live-host-smoke --bootstrap --strict`（`--dsh` 指向 rc.2）**18/18 PASS**；
 *    ④ `pnpm -r build` / `pnpm -r typecheck` 13/13 包全绿、`pnpm test` **4504/4504**；`dsh-peers:check`（静态 +
 *    官方判定器）/ `toolchain:check` / `kit-pins:check` 全绿。第十八档那条 4 个进程内脚本夹具债与宿主版本无关，
 *    这一档同样未修（明细见 ROADMAP 第十八档条目）。
*  - **`0.3.0-rc.5`（第二十三档基线，2026-12-23 实测）**：**显式声明，引用面零差异**——`0.3.0-rc.5` 本来就被
 *    `^0.3.0-rc.4` 覆盖（同一个 `0.3.0` 版本元组，预发布之间不比大小），加档只是把「适配到哪一档就写到
 *    哪一档」落全。取证口径：rc.4 与 rc.5 都从 npm 装到一次性临时目录逐文件比对；宿主 `@deepseek-ai`
 *    包集合 **389 → 389**（0 增 0 删）、`@deepseek-ai/dsh` 的依赖集合 **98 → 98**、`engines.node` 仍为
 *    `^24.22.3 || >=26.13.1`；378 个 `dsh-*` 宿主包统一由 `0.3.0-rc.4` 升到 `0.3.0-rc.5`，
 *    `cordis` 4.2.1 / `cordis-plugin-loader` 1.2.1 / `cordis-plugin-include` 1.2.1 /
 *    `cordis-plugin-timer` 1.3.1 / `cordis-plugin-group` 1.2.1 / `schemastery` 3.20.1 / `cosmokit` 1.10.1
 *    全部保持原位。本仓引用面：
 *      · 本仓 package.json / 源码 import 的 20 个宿主包 `lib/` 全部逐字节相同（含判定器 `dsh-app-boot`、
 *        `dsh-tools`、`dsh-mcp-client`、`dsh-user-approval`、`dsh-client-ui-theme`、`dsh-client-locale`、
 *        `dsh-host-webserver`、`dsh-settings`、`dsh-credentials` / `-local`、`dsh-sandbox`、`dsh-launch-environment`、
 *        `dsh-headless`、`dsh-session-query`、`dsh-base`、`dsh-scope`、`dsh-subprocess` / `-local`、
 *        `dsh-system-prompt`、`dsh-web-app` 等）。
 *      · 原始字节比对（不含 `package.json` / `.md` / `.map`）共 10 个包有差异：其中 5 个只差版本串
 *        （`dsh-exec-host` / `dsh-timeline` / `dsh-client-ui-connectors` / `dsh-client-ui-settings-account` /
 *        `dsh-client-ui-settings-general`）；另 5 个有非版本串差异，且全部在本仓引用面之外：
 *        `dsh-tool-pwsh` 把内置 `pwsh` 的 `description` 改成执行 / 回放 schema 可选、模型参数包装层仍必填
 *        （与 rc.4 的 `dsh-tool-bash` 同形态；`presentCall` 在省略时不再发出 `content` / `description`）；
 *        `dsh-client-ui-tool` 的 `terminal-card-model` 按 `meta.cwd` 把一次性 `pwsh` 也识别为 one-shot shell，
 *        并把 `isSpilledShellCall` 改名为 `isStatuslessShellCall`、对「超时后转后台任务」的尾部标记
 *        `PROMOTED_MARKER` 走无退出码路径；`dsh-cua-macos` 换原生 helper 的 bundle hash
 *        （`cua-helper.json` 版本 / commit / buildKey 更新）；`dsh-client-modules` 仅内嵌 commit 串
 *        （`63fc956` → `2166715`）；`dsh-client-ui-sidebar` 仅内嵌版本与 commit 串
 *        （`0.3.0-rc.4-63fc956` → `0.3.0-rc.5-2166715`）。本仓不注册 `bash` / `pwsh` 工具、
 *        不 import `dsh-client-ui-tool` / `dsh-cua-macos` / `dsh-client-modules` / `dsh-client-ui-sidebar`，
 *        不消费 `presentCall` / 工具参数 `required`。
 *      · 客户端槽：所有宿主 `client.js` 抽出的槽名集合 **164 → 164**（0 新增 / 0 删除 / 0 改名），
 *        `dsh-cordis-client-runner/lib/client.js` 与 `dsh-client-ui-slots` 逐字节相同；本仓注册的 6 条宿主槽
 *        `main` / `sidebar.panellist` / `sidebar.right.pane.tab` / `settings.section` /
 *        `plugins.bundle.config` / `plugins.row.config` 全部存活。
 *      · 主题令牌 **453 → 453**（`dsh-client-ui-theme/lib/client.js` 逐字节相同）；快照用 rc.5 宿主重新生成，
 *        只换 `dshVersion` / `generatedAt` 两个元数据位。
 *    实测：官方判定器（自报 `0.3.0-rc.5`）**二十三档 × 14 条目全放行**；隔离 `DSH_HOME` 起 rc.5 真宿主 +
 *    11 个 `link:` 包 → **11/11 加载**（10 行 `mounted` + `dsh-tty` / `dsh-docker` 的 `agent tools registered`；
 *    0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`），`dsh plugin add` 无需豁免，
 *    根页面 200（54822 B）且 docker / tty / rss 三个插件 API 均 200；`live-host-smoke --bootstrap --strict --render`
 *    （PATH 上的 `dsh` 为 0.3.0-rc.5）**23/23 PASS**；进程内 `verify-mcp-restart` **12/12**、
 *    `verify-mcp-on-demand` **10/10**；`pnpm -r build` / `pnpm -r typecheck` 13/13 包全绿、`pnpm test`
 *    **4511 passed / 1 skipped（4512；`skill-references` 在无 `.dsh/skills` 的工作树按条件跳过）**；
 *    `dsh-peers:check`（静态 14 条 + rc.5 官方判定器）/ `toolchain:check` / `kit-pins:check` /
 *    `dsh-home:check` / `artifacts:check` / `package-contents:check` / 文档与标识闸门全绿。
 *    `readme-facts:check` 链入 `check-readme-cohorts.mjs`（4 处 README cohort 声明守卫，7 组自检夹具 + 8 条单测，本档新增）。
 *    第十八档记下的 4 个脚本夹具债仍属未修的夹具问题（同一套最小 root 的服务链缺口，与宿主版本无关）。
 *  - **`0.3.0-rc.4`（第二十二档基线，2026-12-17 实测）**：**显式声明，引用面零差异**——`0.3.0-rc.4` 本来就被
 *    `^0.3.0-rc.3` 覆盖（同一个 `0.3.0` 版本元组，预发布之间不比大小），加档只是把「适配到哪一档就写到
 *    哪一档」落全。取证口径：rc.3 取 npm 安装树、rc.4 取本机 pnpm 全局 store 的完整闭包逐文件比对；宿主
 *    `@deepseek-ai` 包集合 **389 → 389**（0 增 0 删）、`@deepseek-ai/dsh` 的依赖集合 **98 → 98**、
 *    `engines.node` 仍为 `^24.22.3 || >=26.13.1`；378 个 `dsh-*` 宿主包统一由 `0.3.0-rc.3` 升到
 *    `0.3.0-rc.4`，`cordis` 4.2.1 / `cordis-plugin-loader` 1.2.1 / `cordis-plugin-include` 1.2.1 /
 *    `cordis-plugin-timer` 1.3.1 / `schemastery` 3.20.1 / `cosmokit` 1.10.1 保持原位，`cordis-plugin-group`
 *    仅因 npm 树解析到 1.2.1、pnpm 树解析到 1.2.0 而版本号不同、源码逐字节相同。本仓引用面：
 *      · 本仓 package.json / 源码 import 的 20 个宿主包 `lib/` 全部逐字节相同（含判定器 `dsh-app-boot`、
 *        `dsh-tools`、`dsh-mcp-client`、`dsh-user-approval`、`dsh-client-ui-theme`、`dsh-client-locale`、
 *        `dsh-host-webserver`、`dsh-settings`、`dsh-credentials` / `-local`、`dsh-sandbox`、`dsh-launch-environment`、
 *        `dsh-headless`、`dsh-session-query`、`dsh-base`、`dsh-scope`、`dsh-subprocess` / `-local`、
 *        `dsh-system-prompt`、`dsh-web-app` 等）。
 *      · 有真实 `lib/` 差异的只有 2 个包，且均在本仓引用面之外：`dsh-tool-bash` 把内置 `bash` 工具的
 *        `description` 从执行 / 回放 schema 的必填位移到模型参数包装层（执行、`validateCommandArgs`、
 *        `presentBashCall` 容忍省略 description，模型参数外层仍要求 `description` + `command`），
 *        `dsh-client-ui-tool` 的 `terminal-card-model` 配合按 `meta.cwd` 识别无 description 的一次性 bash；
 *        本仓不注册 `bash` 工具、不 import `dsh-client-ui-tool`、不消费 `presentCall` / 工具参数 `required`。
 *      · 客户端槽声明无增删（全部宿主 `client.js` 抽取 `renderSlot` / `renderFactorySlot` 槽名 **165 → 165**，
 *        0 新增 / 0 删除 / 0 改名）；本仓注册的 6 条宿主槽 `main` / `sidebar.panellist` / `sidebar.right.pane.tab` /
 *        `settings.section` / `plugins.bundle.config` / `plugins.row.config` 所在宿主包逐字节相同、真机渲染全存活。
 *      · 主题令牌 **453 → 453**（`dsh-client-ui-theme/lib/client.js` 逐字节相同）；快照用 rc.4 宿主重新生成，
 *        只换 `dshVersion` / `generatedAt` 两个元数据位。
 *    实测：官方判定器（自报 `0.3.0-rc.4`）**二十二档 × 14 条目全放行**；隔离 `DSH_HOME` 起 rc.4 真宿主 +
 *    11 个 `link:` 包 → **11/11 加载**（10 行 `mounted` + `dsh-tty` / `dsh-docker` 的 `agent tools registered`；
 *    0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`），`dsh plugin add` 无需豁免，
 *    根页面 200（54822 B）且 docker / tty / rss 三个插件 API 均 200；`live-host-smoke --bootstrap --strict --render`
 *    （PATH 上的 `dsh` 为 0.3.0-rc.4）**23/23 PASS**；进程内 `verify-mcp-restart` **12/12**、
 *    `verify-mcp-on-demand` **10/10**；`pnpm -r build` / `pnpm -r typecheck` 13/13 包全绿、`pnpm test`
 *    **4504/4504**；`dsh-peers:check`（静态 + 官方判定器）/ `toolchain:check` / `kit-pins:check` 全绿。
 *    第十八档记下的 4 个脚本夹具债仍属未修的夹具问题（同一套最小 root 的服务链缺口，与宿主版本无关）。
 * *  - **0.3.0-rc.3（第二十一档基线，2026-12-16 实测）**：**显式声明，引用面零差异**——`0.3.0-rc.3` 本来就被
 *    `^0.3.0-rc.2` 覆盖（同一个 `0.3.0` 版本元组，预发布之间不比大小），加档只是把「适配到哪一档就写到
 *    哪一档」落全。取证口径：rc.2 与 rc.3 都从 npm 装到一次性临时目录逐文件比对；宿主 `@deepseek-ai`
 *    包集合 **389 → 389**（0 增 0 删）、`@deepseek-ai/dsh` 的依赖集合 **98 → 98**、`engines.node` 仍为
 *    `^24.22.3 || >=26.13.1`；运行时依赖只抬补丁位且代码逐字节相同：`cordis` 4.2.0 → 4.2.1、
 *    `cordis-plugin-loader` 1.2.0 → 1.2.1、`schemastery` 3.20.0 → 3.20.1、`cosmokit` 1.10.0 → 1.10.1、
 *    `cordis-plugin-group` / `-include` 1.2.0 → 1.2.1、`cordis-plugin-timer` 1.3.0 → 1.3.1。本仓引用面：
 *      · 本仓 import 的宿主包 `lib/` 全部逐字节相同——判定器 `dsh-app-boot`、`dsh-tools`、`dsh-mcp-client`、
 *        `dsh-user-approval`、`dsh-client-ui-theme`、`dsh-client-locale`、`dsh-host-webserver`、`dsh-settings`、
 *        `dsh-credentials` / `-local`、`dsh-sandbox`、`dsh-launch-environment`、`dsh-headless`、`dsh-session-query`、
 *        `dsh-base`、`dsh-scope`、`dsh-subprocess` / `-local`、`dsh-system-prompt`、`dsh-web-app` 运行时等；
 *        `dsh-tools` / `dsh-system-prompt` 只在 README 改措辞。
 *      · 有真实 `lib/` 差异的 14 个包全部在本仓引用面之外：CUA 系列 `dsh-cua` / `dsh-app-cast` /
 *        `dsh-cua-animations` / `dsh-cua-macos`、提问与审批 `dsh-user-questions` / `dsh-client-ui-user-questions` /
 *        `dsh-client-ui-approval`、聊天预设配套 `dsh-tool-registry-native`（新增可选 `allow`） /
 *        `dsh-working-directory-context`（新增 `required`）/ `dsh-working-directory`（仅注释）、
 *        `dsh-cordis-client-runner` / `dsh-cordis-host-runner`（API 目录）、`dsh-experimental-liveshare`、
 *        `dsh-api-remotes`（`lib/client.js` 内嵌 sourceLocation）。`dsh-web-app` 与 `dsh-sdk-preset` 的
 *        `presets/chat.patch.yml` 新增 `optional-working-directory-context`（`required: false`）与
 *        `tool-registry-native`（`allow: [web_search, web_fetch]`），内置 chat 预设只保留网页工具并省去工作目录行；
 *        `dsh-cua` 另新增首次使用提示与 `ui-cua.enabled` 默认值改为 `true`（macOS / Windows），`offerSkill` 默认
 *        `true`；`dsh-user-questions` 新增阻塞超时 `watchTimeout` / `holdTimeout` 与审批 `autoReject`；
 *        本仓对这些接口 / 预设零引用。
 *      · 客户端槽 **151 → 152**（+1：`app-cast.overlay`；0 删除 / 0 改名）；本仓注册的 6 条宿主槽
 *        `main` / `sidebar.panellist` / `sidebar.right.pane.tab` / `settings.section` /
 *        `plugins.bundle.config` / `plugins.row.config` 全部存活。
 *      · 主题令牌 **453 → 453**（`dsh-client-ui-theme/lib/client.js` 逐字节相同）；快照只用 rc.3 宿主重新生成，
 *        只换 `dshVersion` / `generatedAt` 两个元数据位。
 *    实测证据：① 官方判定器（自报运行时 `0.3.0-rc.3`）**二十一档 × 14 条目全放行**；② 隔离 `DSH_HOME` 起 rc.3
 *    真宿主、11 个可安装包 `link:` 进去：**11/11 全部加载**（10 行 `mounted` + `dsh-tty` / `dsh-docker` 各一行
 *    `agent tools registered`）、**0 行 `skipping profile bundle`、0 行 `disabling profile plugin row`**，
 *    `dsh plugin add` **无需任何豁免**；③ `live-host-smoke --bootstrap --strict`（PATH 上的 `dsh` 为 0.3.0-rc.3）**18/18 PASS**；
 *    ④ `pnpm -r build` / `pnpm -r typecheck` 13/13 包全绿、`pnpm test` **4504/4504**；`dsh-peers:check`（静态 +
 *    官方判定器）/ `toolchain:check` / `kit-pins:check` 全绿。第十八档那条 4 个进程内脚本夹具债与宿主版本无关，
 *    这一档同样未修（明细见 ROADMAP 第十八档条目）。
 *  - 0.4.0-alpha.2：修边界。所有 0.3 段都止于 <0.4.0-0，不能省略新段。Codegraph 改读
 *    工作区默认环境的主目录，全局搜索优先使用 sessionSearch；旧宿主保留原读取路径。
 *    实测与兼容边界见 packages/codegraph/ROADMAP.md 的同档条目。
 *  - 0.4.0-rc.1（第 25 档，2026-12-27）：14 份清单 18 个 DSH peer 追加 ` || ^0.4.0-rc.1`，
 *    本列表加 `0.4.0-rc.1`，CI / release 的 pin 与主题快照同步到 rc.1（453 token 仅 dshVersion /
 *    generatedAt 变）。rc.1 升级指南最新条目仍是 alpha.3（只改 declare module 的 dsh-llm/types
 *    子路径，本仓零命中）。宿主连接准入口在 0.3.0-rc.4 / rc.5 / 0.4.0-rc.1 已移除
 *    requestRejection，改 `connection.admit` 返回 `{ peer } | { rejection }`，WebServer 把
 *    PeerScope 作为 handler 第三参传入；kit 0.8.4 起 admitRoute(ctx, req, peer?) 只认 owner
 *    Peer（未传时调 admit、旧宿主回退 requestRejection），search / codegraph / env / profile /
 *    prompt / rss 六个消费者透传第三参，加固档四包不变。实测与兼容边界见
 *    packages/codegraph/ROADMAP.md 的同档条目。
 *  - 0.4.0-rc.2（第 26 档，2026-12-29）：14 份清单 18 个 DSH peer 追加 ` || ^0.4.0-rc.2`，
 *    本列表加 `0.4.0-rc.2`，CI / release 的 pin 与主题快照同步到 rc.2（453 token 仅 dshVersion /
 *    generatedAt 变）。rc.2 升级指南最新条目仍是 alpha.3；引用面零差异——本仓使用的 CSS
 *    变量 / 属性（leading-clearance、windows-titlebar、sidebar-right-split 等）全部零命中，
 *    writeText / writeBytes 的新建权限（0644 / 0600）本仓不调用宿主写文件接口，其余改动落在
 *    本仓不 import 的包。实测与兼容边界见 packages/codegraph/ROADMAP.md 的同档条目。
 *  - 0.4.1-alpha.1（第 27 档，2026-12-29）：14 份清单 18 个 DSH peer 追加 ` || ^0.4.1-alpha.1`，
 *    本列表加 `0.4.1-alpha.1`，CI / release 的 pin 与主题快照同步到 alpha.1（主题令牌 453 → 455，
 *    新增 `--dsw-alias-markdown-quote-bar` 与 `--dsw-corner-radius-scale`）。升级指南新增 17 条，
 *    涉及 Cordis 监听器返回 false 的 bail 语义、fiber 存活 / 错误类（CordisError → FiberError）、
 *    writeText / writeBytes 必填 FsWriteOptions 与若干宿主服务接口；本仓引用面零差异（真正注册在
 *    ctx 上的监听器只有 session/event、tools/pre-execute 与 loader/volatile-update，均无 false 语义的
 *    有效返回，插件配置写入走自有 node:fs 原子写）。实测与兼容边界见
 *    packages/codegraph/ROADMAP.md 的同档条目。
 */
const DSH_COHORTS = ['0.1.7-rc.2', '0.2.0-rc.1', '0.2.0-rc.2', '0.2.1-alpha.1', '0.2.1-alpha.2', '0.2.1-alpha.5', '0.2.1-rc.1', '0.2.1-rc.2', '0.2.1-rc.3', '0.2.1-rc.4', '0.2.1-rc.5', '0.2.2-alpha.3', '0.2.2-rc.1', '0.2.2-rc.2', '0.2.2-rc.3', '0.2.2-rc.4', '0.2.2-rc.5', '0.3.0-alpha.1', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.2', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.1-alpha.1']
/** 成熟下限：最低支持的 cohort，市场展示位与它一致，也是本仓历史文档里的基线。 */
const DSH_COHORT = DSH_COHORTS[0]
/**
 * 唯一支持的 peer 写法：逐 cohort 的 `^<cohort>` 用 `||` 连起来（预发布参与匹配，见文件头）。
 * 单 cohort 时就是 `^0.1.7-rc.2` 这种老写法，多 cohort 时是
 * `^0.1.7-rc.2 || ^0.2.0-rc.1 || ^0.2.0-rc.2 || ^0.2.1-alpha.1 || ^0.2.1-alpha.2 || ^0.2.1-alpha.5 || ^0.2.1-rc.1`。
 */
const EXPECTED_RANGE = DSH_COHORTS.map((cohort) => `^${cohort}`).join(' || ')
/**
 * 市场展示位的下限写法。市场解析器只认 `>=X.Y.Z[-预发布]` 一种形式，所以这里不能
 * 用 `^`，也不能写 `||`（多段式区间会判成「无法验证」而 fail-closed，见
 * scripts/windows/README.md）；下限必须是 DSH_COHORT——也就是 peer 覆盖的最低档。
 */
const EXPECTED_ENGINES = `>=${DSH_COHORT}`

/** 从 `^0.1.7-rc.2` / `>=0.1.7-rc.2` / `~0.1.7-rc.2` 取出版本号；其它形式返回 undefined。 */
function floorOf(range) {
  const match = /^(?:\^|~|>=)\s*(\S+)$/.exec(range.trim())
  return match === null ? undefined : match[1]
}

/**
 * `--app-boot <dir>` 指向一份 `@deepseek-ai/dsh-app-boot` 包目录时做真判定器核对。
 *
 * `--with-app-boot`（2026-10-04 加，CI 用这条）**自动定位**那份判定器：这条路径此前
 * 存在但**从没进 CI**——每次都要人手拼路径当参数传，于是退化成「靠人记得跑」。
 * 自动定位的实现与理由见 `scripts/dsh-app-boot.mjs`；定位不到时**报错退出**，
 * 不静默跳过（跳过它等于把 CI 的结论降级成「我自己写的规则说没问题」）。
 */
const argv = process.argv.slice(2)
const appBootIndex = argv.indexOf('--app-boot')
const appBootExplicit = appBootIndex === -1 ? undefined : argv[appBootIndex + 1]
const wantAppBoot = argv.includes('--with-app-boot') || appBootExplicit !== undefined

/**
 * 定位失败时统一报错退出。
 *
 * `source` 说明是**哪一路**没成：`explicit` / `env` 是「你点了名但那儿没有」——
 * 这种必须报错（否则会静默换成另一份判定器，把「我验的是哪个判定器」变成运气）；
 * `undefined` 是自动搜索都没命中——报出试过的路径。
 */
function failAppBoot(found) {
  const byUser = found.source === 'explicit' || found.source === 'env'
  const what = found.source === 'explicit' ? '--app-boot 指定的目录' : `$${APP_BOOT_ENV_VAR} 指定的目录`
  console.error(
    (byUser
      ? `✘ ${what}不是一份可用的 @deepseek-ai/dsh-app-boot（要同时有 package.json 与 lib/index.js）。\n`
      : '✘ 没找到 @deepseek-ai/dsh-app-boot（DSH 的官方兼容性判定器）。\n') +
      '试过这些路径：\n' +
      describeAppBootSearch(found.tried) +
      '\n修法：装一份 dsh（`npm install -g @deepseek-ai/dsh@<pin>`），' +
      '或用 DSH_APP_BOOT_DIR=<dir> / --app-boot <dir> 显式指定。\n' +
      '**不要改成静默跳过**：这条路径是「用宿主真正会跑的那段代码复核声明」，' +
      '跳过它等于把结论降级成「我自己写的规则说没问题」。',
  )
  process.exit(1)
}

let appBootDir = appBootExplicit
if (wantAppBoot) {
  const found = appBootExplicit === undefined ? findAppBoot() : findAppBoot({ explicit: appBootExplicit })
  if (found.dir === null) failAppBoot(found)
  appBootDir = found.dir
  // 报出**用的是哪一份**：自动定位之后，日志里必须能看出验的是哪个判定器，
  // 否则「定位到了另一份」也没人会发现（来源见 dsh-app-boot.mjs 的三级优先级）。
  console.log(`[check-dsh-peers] 判定器来源：${found.source} → ${found.dir}`)
}

/** 新插件模板也必须合规，否则每个新包都带着同一个缺口出厂。 */
const TEMPLATE = 'templates/hello/package.json'

function readJson(rel) {
  return JSON.parse(readFileSync(join(root, rel), 'utf8'))
}

const problems = []
const ranges = new Map()

/** 校验一个「可挂载插件」包的 peer 声明。 */
function checkPlugin(rel, name) {
  let pkg
  try {
    pkg = readJson(rel)
  } catch (err) {
    problems.push({ name, rel, kind: '读取失败', detail: err.message })
    return undefined
  }
  if (pkg.dsh?.bundle?.patch === undefined) return undefined
  if (pkg.dsh?.manifestVersion !== 1) {
    problems.push({
      name,
      rel,
      kind: '缺少 dsh.manifestVersion',
      detail: '公开 manifest 格式版本应显式声明为 1',
    })
  }
  // 市场展示位：必须存在，且下限与 peer 一致（两条一起升 cohort，别各自漂移）。
  const enginesDsh = pkg.dsh?.engines?.dsh
  if (enginesDsh === undefined) {
    problems.push({
      name,
      rel,
      kind: '缺少 dsh.engines.dsh',
      detail: `市场侧兼容性展示读它；应为 ${JSON.stringify(EXPECTED_ENGINES)}`,
    })
  } else if (floorOf(enginesDsh) !== DSH_COHORT) {
    problems.push({
      name,
      rel,
      kind: 'dsh.engines.dsh 与 cohort 不一致',
      detail: `${JSON.stringify(enginesDsh)} —— 应为 ${JSON.stringify(EXPECTED_ENGINES)}`,
    })
  }
  // 顶层 engines.dsh 是插件管理器兼容读取的旧备用位，统一写进 dsh.engines.dsh。
  if (pkg.engines?.dsh !== undefined) {
    problems.push({
      name,
      rel,
      kind: '顶层 engines.dsh 残留',
      detail: `${JSON.stringify(pkg.engines.dsh)} —— 统一写进 dsh.engines.dsh，删掉顶层这个备用位`,
    })
  }
  const peers = pkg.peerDependencies ?? {}
  const dshPeers = Object.entries(peers).filter(
    ([key]) => key === '@deepseek-ai/dsh' || key.startsWith('@deepseek-ai/dsh-'),
  )
  if (!Object.hasOwn(peers, '@deepseek-ai/dsh')) {
    problems.push({
      name,
      rel,
      kind: '缺少 @deepseek-ai/dsh peer',
      detail: 'DSH 只在声明了 peer 时才施加版本约束；不声明等于把兼容性留成「未知」',
    })
  }
  for (const [key, range] of dshPeers) {
    if (range.trim() !== EXPECTED_RANGE) {
      problems.push({
        name,
        rel,
        kind: 'peer 范围与本仓 cohort 不一致',
        detail: `${key}: ${JSON.stringify(range)} —— 应为 ${JSON.stringify(EXPECTED_RANGE)}（逐 cohort 的 ^ 范围用 || 连起来）`,
      })
    } else {
      ranges.set(name, EXPECTED_RANGE)
    }
  }
  return EXPECTED_RANGE
}

for (const [dir, name] of targets) {
  const rel = dir === '.' ? 'package.json' : `${dir}/package.json`
  checkPlugin(rel, name)
}

/**
 * 私有、不发布、但宿主**可加载**的插件：它们不在 `publish-targets.mjs` 里（那是发布清单，
 * 塞进去会去发布一个私有包），所以单独列在这里。目录不存在时跳过——`devfront` 目前只存在于
 * 开发套件分支上，main 上还没有它；一旦它随合并进来，peer 忘了跟齐这里就会红。
 */
const EXTRA_PLUGIN_DIRS = ['packages/devfront']

for (const dir of EXTRA_PLUGIN_DIRS) {
  if (!existsSync(join(root, dir, 'package.json'))) continue
  checkPlugin(`${dir}/package.json`, `${dir}（私有、不发布，但宿主可加载）`)
}

// 模板不在发布清单里，单独查
checkPlugin(TEMPLATE, '@hyzyn/dsh-hello（模板）')

if (problems.length > 0) {
  console.error(`✘ dsh peer 兼容性检查未通过：${String(problems.length)} 处问题\n`)
  for (const p of problems) {
    console.error(`  ${p.name}  (${p.rel})`)
    console.error(`    ${p.kind}：${p.detail}`)
  }
  console.error(
    '\n修复：在可安装插件的 package.json 里写\n' +
      '  "dsh": {\n' +
      `    "manifestVersion": 1,\n` +
      '    "bundle": { "patch": "./cordis.patch.yml" },\n' +
      `    "engines": { "dsh": "${EXPECTED_ENGINES}" }\n` +
      '  },\n' +
      '  "peerDependencies": {\n' +
      `    "@deepseek-ai/dsh": "${EXPECTED_RANGE}"\n` +
      '  },\n' +
      '  "peerDependenciesMeta": {\n' +
      '    "@deepseek-ai/dsh": { "optional": true }\n' +
      '  }\n' +
      '（optional 只影响 pnpm 的 unmet-peer 噪音；DSH 判定器不看它，照旧强制。）\n' +
      'dsh.engines.dsh 是市场展示位，rc.1 宿主不读它；它写最低档，必须与 peer 覆盖的最低档一致。\n' +
      'peer 范围逐 cohort 写全（^<cohort> 用 || 连起来）；新增/退役 cohort 时同步改全部包与脚本里的 DSH_COHORTS。\n',
  )
  process.exit(1)
}

console.log(`✔ dsh peer 兼容性检查通过：${String(ranges.size)} 个可安装插件的 DSH peer 都钉在 ${EXPECTED_RANGE}`)

if (appBootDir !== undefined) {
  const entry = join(resolve(appBootDir), 'lib', 'index.js')
  const { evaluatePluginCompatibility, getDshRuntimeVersion } = await import(pathToFileURL(entry).href)
  /*
   * 报出**用的是哪一份判定器**：`--with-app-boot` 自动定位之后，日志里必须能看出
   * 「验的是哪个版本的官方判定器」——否则路径拼错了也不会有人发现（它会静默用另一份）。
   * `getDshRuntimeVersion()` 是判定器自己报的运行时版本，比读 package.json 更权威。
   */
  let evaluatorVersion = '(未知)'
  try {
    evaluatorVersion = getDshRuntimeVersion()
  } catch {
    /* 读不到就保持「未知」——不影响下面的核对 */
  }
  console.log(`[check-dsh-peers] 用官方判定器核对：${appBootDir}（自报运行时 ${evaluatorVersion}）`)
  // 逐个 cohort 都用 DSH 自己的判定器复核一遍：范围里写了几段，就得有几段真的放行。
  const incompatible = []
  for (const cohort of DSH_COHORTS) {
    for (const [dir, name] of targets) {
      const rel = dir === '.' ? 'package.json' : `${dir}/package.json`
      const pkg = readJson(rel)
      if (pkg.dsh?.bundle?.patch === undefined) continue
      const issue = evaluatePluginCompatibility(pkg, {}, cohort)
      if (issue !== undefined) incompatible.push({ name, cohort, issue })
    }
    const tpl = readJson(TEMPLATE)
    const tplIssue = evaluatePluginCompatibility(tpl, {}, cohort)
    if (tplIssue !== undefined) incompatible.push({ name: '@hyzyn/dsh-hello（模板）', cohort, issue: tplIssue })
  }
  if (incompatible.length > 0) {
    console.error(`✘ DSH 判定器核对未通过：${String(incompatible.length)} 处（包 × cohort）incompatible`)
    for (const { name, cohort, issue } of incompatible) {
      /*
       * 字段名跨档不同，**别退回单一写法**（2026-10-17 复核发现）：判定器返回的「未满足项」
       * 在 `0.1.7-rc.2` ~ `0.2.1-alpha.3` 叫 `peers`，`0.2.1-alpha.4` 起改叫 `requirements`
       * （同轮 `dsh.engines.dsh` 也开始参与判定，见本文件头部的两字段说明）。
       *
       * 判定本身不看这个字段（走的是上面的 `issue !== undefined`），但这条诊断**只在出问题时打印**
       * ——退回 `issue.peers` 就会在本仓最需要它的时候打出一句 `undefined`。而它此前一直没暴露，
       * 是因为 CI 的 pin 停在 `0.2.1-alpha.2`（那一档返回 `peers`）；**pin 一抬到 alpha.4+ 就会静默降级**。
       */
      const unmet = issue.requirements ?? issue.peers
      console.error(`  ${name} @ ${cohort}: requirements=${JSON.stringify(unmet)}`)
    }
    process.exit(1)
  }
  console.log(`✔ DSH 官方判定器核对通过：全部可安装包在 ${DSH_COHORTS.join(' / ')} 上都没有 incompatible peer`)
}
