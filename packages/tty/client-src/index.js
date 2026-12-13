/* eslint-disable */
/**
 * @hyzyn/dsh-tty — 浏览器半体：侧边栏「终端」入口 + 大弹窗 xterm 面板。
 * 由 scripts/build-client.mjs 用 esbuild 打包为单文件 IIFE（xterm 内核随
 * bundle 分发），经 window.__ModuleLoader__.load 注册。
 *
 * v0.2 能力：
 * v0.3 能力：
 *   - 最小化/折叠：点空白处、Esc 或「—」按钮把弹窗收起，PTY 会话与输出
 *     缓冲保持存活；最小化状态合并进侧边栏「终端」入口（会话数徽标 +
 *     状态点，点击入口恢复），入口不在时才退回紧凑悬浮条；✕ 才真正关闭
 *   - 多会话标签页（每标签一个 sid 的 xterm 实例，可切换/关闭/新建）
 *   - 新标签默认在当前会话工作目录打开（注入 sessions 客户端服务）
 *   - 便利功能：终端内搜索（Ctrl+F）、可点击链接、清屏/复制/粘贴按钮
 * v0.4 能力：
 *   - 标签栏「+」改为菜单：本地终端 / SSH 连接簿（读 /api/dsh-tty/config 的
 *     sshHosts）/ SSH 连接…（host/port/username/auth 表单，可保存回连接簿）
 *   - SSH 会话：{t:'ssh'} 帧创建（name 引用连接簿或内联字段），ready 帧的
 *     target 回显到状态栏与标签标题；respawn 复用原 spawnSpec
 *   - 设置卡片维护 SSH 连接簿（列表 + 删除，随「保存」写入 tty settings）
 * v0.5 能力：
 *   - 断线保活与重连：异常断开（刷新页面/网络抖动）后会话在宿主保活
 *     reconnectGraceSec（默认 120s），客户端自动重连（指数退避封顶 5s），
 *     对存活标签发 {t:'attach'} 恢复并回放缓冲；页面刷新后从 sessionStorage
 *     恢复标签列表（未存活者自动丢弃）；✕ 关闭才真正结束全部会话
 *   - WebGL 渲染器（@xterm/addon-webgl，上下文丢失自动回退 DOM 渲染器）
 * v0.6 能力：
 *   - SSH 对话框：agent forwarding 勾选；密码/口令字段「从 env 插件变量填入」
 *     凭据引用选择器（候选来自连接簿里在用的引用名，与 env 插件解耦）
 *   - 「+」菜单连接簿条目带 ✎ 编辑：对话框编辑模式（预填全字段，可改名，
 *     「保存修改」按原名替换条目），连接照常可用
 *   - 设置卡片：从 ~/.ssh/config 导入连接簿（同名跳过）；从 known_hosts 导入
 *     主机指纹（TOFU 预填充）；shell 集成开关；连接簿行内编辑表单；
 *     Shell 路径可选可输入（自绘下拉候选来自 /api/dsh-tty/shells）
 *   - 标签双击重命名（随标签持久化，断线恢复保留）
 * v0.8 能力：
 *   - SFTP 文件浏览：文件 / 文件夹拖到对话框任意位置即上传（webkitGetAsEntry
 *     递归展开整文件夹、保留层级，逐文件进度 i/n），拖入时列表高亮可放置
 * v0.9 能力：
 *   - 紧凑头部：标签行兼作标题行（去「终端」标题文字与常态「已连接」状态
 *     文字，异常/瞬时消息才点亮；搜索/清屏/复制/粘贴改图标按钮），下方保留
 *     一条 SSH 连接栏——左侧状态点 + 目标，右侧 SFTP / 隧道等图标扩展按钮，
 *     本地终端标签整栏隐藏
 *   - SFTP 双栏风格（设置 sftpStyle 可选 dialog/dual）：左本机 / 右远程两栏，
 *     行内 ⇨/⇦ 由宿主 /api/dsh-tty/local-fs/transfer 服务端直传（目录递归、
 *     同名覆盖，字节不经过浏览器）；单窗体风格照旧
 * v0.10 能力：
 *   - 会话持久化（设置 persistence=tmux 即唯一开关）：新开的本地/SSH 标签
 *     默认持久化——spawn/ssh 帧带 persist + 稳定 persistName，宿主以
 *     `tmux -L dsh-tty new-session -A -s <名>` 托管；断线保活超时 / 宿主
 *     重启后重开标签按同名接回原现场（tmux 重画可见屏，正在跑的程序原样
 *     存活）；连接栏与 ready 帧带 tmux 持久标记；0.10.1 起持久标签规格
 *     另存 localStorage（跨窗口），新窗口经 sessions 帧的 tmux 清单确认
 *     后自动接回；reset 后以 refresh 帧请宿主 refresh-client 重画
 * v0.11 能力：
 *   - SSH 连接测试：设置卡片连接簿条目行内「测试」按钮 + SSH 连接对话框
 *     「试连」按钮——按当前填写的 host/port/认证 走宿主 /api/dsh-tty/probe
 *     做 TCP → 主机密钥（TOFU）→ 认证 逐段诊断，不建会话不占名额；连接簿
 *     测试随行展示结果（成功/失败原因 + host key 记录/匹配/变更提示）
 *   - SFTP 传输进度条：底部状态行新增细进度条 + 百分比——上传（XHR 流式，
 *     多文件带 i/n 标签）、下载（改流式读 response.body，content-length
 *     算百分比；无双栏整传走服务端直传时为不定进度脉冲）
 * v0.12 能力（视觉 overhaul）：
 *   - 样式表独立成 client-src/tty.css，并引入 --tt-* 令牌层（圆角/控件高度/
 *     间距/动效统一，颜色全部派生自 --dsw-* 皮肤 token；注意令牌声明在
 *     :where(html, body) 上——DSH 的深色主题是挂 body[data-ds-dark-theme]
 *     覆盖 --dsw-* 的，声明在 :root 会永远取到浅色值）
 *   - 面板/头部/标签/连接栏/终端区重排：投影 + 圆角 + 入场动效、活动标签强调、
 *     状态胶囊限宽省略、连接栏 tmux 持久徽标独立成 chip、终端底色与 xterm
 *     配色（光标取皮肤强调色、行高 1.35、JetBrains Mono 优先）
 *   - 图标全面矢量化为内置 SVG 常量（窗口按钮 / 菜单 / SFTP 行内操作 / 文件
 *     类型），替换 emoji 与文字符号；行内操作按钮改为悬停显现
 *   - 遮罩改为「图标 + 标题 + 可点副文案」动作卡片；toast 分 warn/error/info
 *     三态配色；SFTP 双栏每栏独立条目数；env 变量列表改为聚焦展开
 * 帧协议与宿主半体（src/index.ts）对齐：spawn/ssh/input/resize/kill/
 * sessions/attach ↔ ready/data/exit/error/sessions。
 */
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import xtermCss from '@xterm/xterm/css/xterm.css'
import ttyCss from './tty.css'
import { formatJumpShorthand, parseJumpShorthand } from './jump-field.js'
import { connCopyText, connDetailRows, jumpLabelOf, resolveConnSpec, sshCommandOf } from './conn-info.js'
import { checkedForBookName, nameForBookChecked } from './save-book.js'
import { resolveDockOwner, dockPaneVisible } from './dock-owner.js'
import { deriveWsUrl } from './ws-url.js'
import { hostRowCssVars, hostRowMetrics } from './sidebar-metrics.js'
import { asciiRefToken, derivedCredentialRef } from './credential-ref.js'
import { applyTunnelEdit, buildTunnelFromDraft as buildTunnelSpec, tunnelNameClash } from './tunnel-edit.js'
import { currentSessionCwd } from './current-session.js'
import { FALLBACK_COLS, FALLBACK_ROWS, usableFitSize } from './fit-size.js'
import { agentTabDisposition, countLiveSessions, liveSessionSids, sessionFrameIndex } from './session-live.js'
import { closePanelSummary } from './close-guard.js'
import { bulkClosePlan, panelTabCount } from './tab-bulk.js'
import { canHideFromAgent, hiddenMenuKey, isHiddenFromAgentSpec, withHiddenFromAgent } from './tab-hidden.js'
import { planStartup, startupCardOptions } from './startup-intent.js'
import { HOST_DOWNLOAD_MIN_MB, isLoopbackHost, joinLocalPath, pickDownloadSink, savePathLabel } from './download-plan.js'
import { planResume } from './download-resume.js'
import { TRANSFER_MAX_PARALLEL, planDownloadBudget } from './transfer-budget.js'
import { rateSample, transferPercent, transferSizeText } from './transfer-view.js'
import { dirsToCreate, filterEntries, planDrop } from './sftp-view.js'
import { eventOwnsStatus, needsStatusResync, statusForTab } from './status-line.js'
import { SEARCH_CLOSED_DISPLAY, nextSearchOpen, searchDisplayFor } from './search-state.js'
import { PROC_SORT_DEFAULT, STATS_WARN_LIMIT, chartCeiling, clockText, coresLevel, formatBytes, formatRate, hasUsableStats, mergeOptionalStats, netScaleCeiling, nextProcSort, nextStatsStyle, procRows, sparklineArea, sparklinePath, statsFrameFresh, statsItemSpecs, statsItemValues, statsLevel, statsNum, statsPair, statsRateCompact, truncateMiddle } from './stats-bar.js'
import { statsTipModel } from './stats-tip.js'
import { TERMINAL_LOOK_DEFAULTS, readTerminalLook, terminalFontFamilyValue, terminalLookChanged, terminalLookDrift } from './terminal-look.js'

/* ================================ CSS ================================ */

// 样式表独立成 client-src/tty.css，经 esbuild 的 text loader 内联进 client.js
// （与 xterm.css 同一条路径），便于按组件维护。

/* ================================ 国际化 ================================ */

/*
 * 界面文案走宿主 `@deepseek-ai/dsh-client-locale` 的目录（方案见 docs/i18n.md）。
 * **文案里不许出现字面 `**`**（D68）：浏览器半体没有 markdown 渲染器，用户看到的就是两个星号；
 * 强调用「」/ “” 或直接换行。
 * 目录**内联在 client-src/index.js**（不是单独一个模块）：本包用 esbuild 打成单文件 IIFE，
 * 多一个模块就多一层「谁在什么时候加载」的不确定性，而 docs/i18n.md 明确要求目录住在主半体里。
 *
 * **目录与本段的 `t` 声明在模块作用域，不在 module-loader 的 factory 里**——这是本包与
 * codegraph 的区别：tty 的界面代码绝大部分（连接栏 / SFTP / 状态条 / 面板骨架 / 状态行）
 * 都在 factory 之前的模块顶层函数里，只有设置卡片与 `exports.apply` 在 factory 内。声明在
 * 模块顶层，两边才都能看见同一个 `t`。sibling 模块（stats-bar / status-line / tunnel-edit）
 * **不 import 这里的 `t`**（那会成环），而是把它当参数传进去——与 codegraph 的 pure.js 同一套。
 *
 * 下面这一对目录由 `scripts/check-i18n.mjs` 静态校验：zh/en 键集一致、`{name}` 占位符两边
 * 一致、代码里 `t('…')` 用到的键必须在这里有定义。
 *
 * **模块级常量里的 `t()` 必须走 getter / 函数**：`t()` 在模块加载时求值等于把当前语言
 * 冻住（`installI18n(ctx)` 要等 apply 才跑，语言切换也不会重算）——本包的 `STATS_ITEM_SPECS`
 * 因此改成了 `statsItemSpecs(t)` 函数（见 client-src/stats-bar.js）。
 *
 * `tty_capture{last}` 这类**语法示例**里的花括号会被 `i18nFormat` 当成占位符——只在
 * 传了 params 时才会替换，这几条键的调用一律不传 params，所以原样显示。
 */
/* ==== dsh-i18n:begin ==== */
const I18N_NS = 'tty'
const I18N_ZH = {
  'error.credServiceMissing': '宿主未提供凭据服务（remote.credentials）',
  'error.credServiceIncomplete': '凭据服务不完整',
  'error.credStoreUnavailable': '宿主未提供凭据服务（remote.credentials），无法存入',
  'error.credStoreFailed': '存入凭据存储失败：{error}',
  'error.credClearUnavailable': '宿主未提供凭据服务（remote.credentials），无法清除',
  'error.credClearFailed': '清除失败：{error}',
  'error.credRefNeedsHost': '先填「主机」和「用户名」再存入——引用名由这两者派生',
  'btn.reopen': '重新打开',
  'btn.reopenTitle': '以原连接信息重开会话',
  'btn.sftpTitle': '打开该连接的文件浏览（SFTP）',
  'btn.tunnels': '隧道 {count}',
  'btn.tunnelsTitle': '查看该连接的端口转发隧道',
  'btn.more': '更多',
  'btn.moreTitle': '更多操作（端口转发 / 复制连接信息…）',
  'btn.copyConn': '复制连接信息',
  'btn.copyConnTitle': '把目标 / 跳板机 / 认证方式复制到剪贴板（不含任何凭据）',
  'btn.copySshCommand': '复制 SSH 命令',
  'btn.copySshCommandTitle': '复制一条可直接执行的 ssh 命令（含端口 / 跳板机 / 代理命令，不含凭据）',
  'msg.connCopied': '已复制连接信息',
  'msg.startupBookMissing': '启动设置里的连接簿条目「{name}」已不存在，已按默认行为打开本机终端',
  'connDetail.title': '连接详情',
  'connDetail.clickHint': '点击查看连接详情（目标 / 跳板机 / 认证 / 持久化）',
  'connDetail.target': '目标',
  'connDetail.book': '连接簿条目',
  'connDetail.auth': '认证方式',
  'connDetail.jump': '跳板机',
  'connDetail.proxy': '代理命令',
  'connDetail.persist': '持久化',
  'connDetail.persistTmux': 'tmux 已托管 — 断线 / 宿主重启后按名接回现场',
  'connDetail.persistPlain': '请求了持久会话，但 tmux 不可用 — 当前为普通会话',
  'connDetail.status': '最近状态',
  'connDetail.hint': '数据来自这条会话的连接规格；要改连接请到 设置 → 插件配置 → 终端面板',
  'connDetail.authKey': '密钥',
  'connDetail.authPassword': '密码',
  'connDetail.authAgent': 'SSH Agent',
  'connDetail.jumpBadge': '跳板机',
  'connDetail.jumpBadgeTitle': '经跳板机 {label} 连接',
  'btn.reopenSession': '重新打开会话',
  'status.exited': '会话已退出',
  'status.ended': '会话已结束',
  'btn.clickRerun': '点击重新执行',
  'status.aiEnded': 'AI 已结束这个会话',
  'hint.aiEndedTab': '内容先留着：切走或点「收起」即关闭这个标签',
  'btn.dismiss': '收起',
  'btn.dismissTitle': '关闭这个标签（会话已经结束了）',
  'hint.reopenWithSpec': '按原规格重开一条会话（持久标签接回 tmux，命令标签重跑一次）',
  'btn.newLocalTerminal': '新开本地终端',
  'hint.reopenAgentLocal': '这条会话是 AI 开的、已经结束：点了会新开一个本地终端，不会接回原来那条',
  'msg.passwordNotStored': '出于安全考虑，明文密码/口令不随浏览器存储保留，本次连接需要重新输入：重开标签时再填一次，或在设置卡片把凭据换成 env: 引用（值存宿主凭据存储）。',
  'error.terminalNeedsCommand': 'ttyTerminal 需要 command',
  'error.terminalCommandSingleLine': 'command 必须是单行',
  'error.terminalNeedsHost': 'ttyTerminal.mount 需要 HTMLElement 作为挂载点',
  'error.panelNotReady': 'ttyPanel.mountPane：终端面板未就绪',
  'panel.dragHeight': '拖动调整高度',
  'panel.dragWidth': '拖动调整宽度',
  'btn.closePane': '关闭侧栏',
  'btn.expandPane': '展开侧栏',
  'btn.collapsePane': '收起侧栏',
  'panel.tabLabel': '终端 {n}',
  'btn.close': '关闭',
  'btn.closeTabAria': '关闭标签：{label}',
  'btn.newTab': '新建（本地 / SSH）',
  'btn.tabList': '标签列表',
  'btn.tabListTitle': '标签列表（{n} 个）',
  'list.tabsAllVisible': '没有藏在视野外的标签',
  'list.cleanExited': '清理已退出的标签（{n}）',
  'btn.closeTab': '关闭此标签',
  'btn.hideFromAgent': '对 AI 隐藏此标签',
  'btn.showToAgent': '取消隐藏（让 AI 可用）',
  'btn.hiddenMark': '对 AI 不可见',
  'btn.closeLeft': '关闭左侧标签（{n}）',
  'btn.closeOthers': '关闭其他标签（{n}）',
  'btn.closeRight': '关闭右侧标签（{n}）',
  'list.subLive': '其中 {n} 个还开着',
  'meta.tunnelRemote': '远程:{host}:{port} → 本机:{local}',
  'meta.tunnelLocal': '本机:{local} → {host}:{port}',
  'status.tmuxPersistedTitle': '已由 tmux 托管 — 断线 / 宿主重启后按名接回现场',
  'status.notPersisted': '未持久化',
  'status.tmuxUnavailableTitle': '请求了持久会话，但 tmux 不可用 — 当前为普通会话',
  'status.connected': '已连接',
  'status.connecting': '连接中',
  'status.errored': '连接出错',
  'panel.tunnels': '端口转发',
  'hint.tunnelsSettings': '在 设置 → 插件 → 终端面板 里配置',
  'panel.tunnelsFor': '端口转发 — {name}',
  'list.loading': '加载中…',
  'hint.tunnelsCard': '增删/启停在 插件配置 → 终端面板 的端口转发区块维护',
  'list.noActiveTunnels': '该连接暂无启用的隧道',
  'status.fatalSuffix': '（不重试，需修配置）',
  'msg.maxSessions': '会话数已达上限（共 {live} 个 / 上限 {max}：本窗口 {own} 个{others}）——关闭不用的窗口/标签，或在设置卡片调大「并发会话上限」',
  'msg.maxSessionsOthers': ' + 其他窗口 {count} 个',
  'error.probeHttp': '连接测试失败（HTTP {status}）',
  'msg.probing': '连接测试中…',
  'meta.reachable': '通',
  'meta.unreachable': '不通',
  'meta.probeBanner': 'banner 正常',
  'meta.hostKeyMatched': '主机密钥匹配',
  'meta.hostKeyRecorded': '主机密钥已记录（TOFU）',
  'meta.hostKeyMismatch': '主机密钥不匹配！',
  'meta.authOkMs': '认证通过（{ms}ms）',
  'meta.authOk': '认证通过',
  'meta.probeOk': '✅ 连接成功：{detail}',
  'error.unknown': '未知错误',
  'btn.maxSessionsTitle': '会话数已达上限——点击查看怎么办',
  'option.localTerminal': '本地终端',
  'hint.tmuxHosted': 'tmux 托管 · 宿主重启后可恢复',
  'hint.openInSessionCwd': '在当前会话工作目录打开',
  'panel.sshBook': 'SSH 连接簿',
  'btn.sftpFileBrowse': 'SFTP 文件浏览',
  'btn.editConnection': '编辑连接',
  'list.emptySshBook': '（空 — 在设置卡片或「SSH 连接…」里保存）',
  'option.sshConnect': 'SSH 连接…',
  'hint.sshConnect': '手动填写主机 / 用户 / 认证方式',
  'panel.editConnection': '编辑连接 · {name}',
  'panel.sshConnect': 'SSH 连接',
  'section.jump': '跳板机',
  'field.jumpHost': '跳板机（[用户@]主机[:端口]，留空 = 直连）',
  'placeholder.jumpHost': '例如 bastion.corp:2222',
  'check.jumpOwnCred': '跳板机使用独立凭据',
  'field.jumpUsername': '跳板机用户名（留空沿用目标）',
  'field.jumpAuth': '跳板机认证方式（留空沿用目标）',
  'hint.jumpInherit': '留空凭据 = 沿用目标那台主机的认证方式与钥匙。',
  'hint.jumpInheritFull': '留空凭据 = 沿用上面那台主机的认证方式与钥匙；跳板机连不上时错误文案会点名它（不会伪装成目标超时）。',
  'meta.jumpStage': '跳板机 {label}',
  'meta.viaJump': '⇢ 经 {label}',
  'meta.viaProxy': '⇢ 经代理命令',
  'section.proxyCommand': '代理命令',
  'field.proxyCommand': '代理命令（ProxyCommand，留空 = 不用）',
  'placeholder.proxyCommand': '例如 ssh -W %h:%p bastion',
  'hint.proxyCommand': '本机命令，stdin/stdout 即到目标的 SSH 传输；与跳板机同填时跳板机优先。',
  'hint.proxyCommandFull': '本机执行的命令，它的 stdin/stdout 就是到目标的 SSH 传输（等价于 OpenSSH 的 ProxyCommand）。支持 %h 目标主机、%p 端口、%r 用户名、%n 主机、%% 字面 %；其余写法原样保留。与跳板机同时填时跳板机优先（OpenSSH 语义）。需要下面那个开关，~/.ssh/config 导入不会自动带入它。',
  'hint.proxyCommandDisabled': '⚠ 当前「允许 ProxyCommand」未打开：这条命令不会执行，连接会明确失败（不会退回直连）。到 插件配置 → 终端面板 打开开关后生效。',
  'hint.proxyCommandNotGranted': '⚠ 这条能力未获宿主授权：点这个开关会就地发起一次授权（面板给一条在宿主终端执行的命令，免重启）；也可以走最严的那条——在「启动 dsh 的那个环境」里 export DSH_TTY_ALLOW_PROXY_COMMAND=1 后重启宿主（启动之后再设不算授权）。这样安排是因为跨站页面与页内脚本都能发回环请求——若配置界面能凭空提权，这道闸门等于没有；关掉它则随时可用。',
  'badge.notEffective': '未生效：未获宿主授权',
  'elev.title': '就地授权（免重启）',
  'elev.lockedWhy': '本机任意进程都能发回环请求，所以「打开危险能力」这件事不能由这个页面自己说了算——必须在宿主的文件系统上确认一次。',
  'elev.step': '在宿主的终端里执行下一条命令，开关会自动解锁：',
  'elev.copy': '复制命令',
  'elev.copied': '已复制',
  'elev.copyManual': '当前环境拿不到剪贴板，请手动选中上面那条命令复制。',
  'elev.expiresIn': '{sec} 秒后失效',
  'elev.expired': '本次确认已过期，请重新生成。',
  'elev.waiting': '等待确认…执行完命令这里会自动变成已授权。',
  'elev.regenerate': '重新生成',
  'elev.loading': '正在生成确认命令…',
  'elev.granted': '已授权并生效。',
  'elev.grantedNeedSave': '已授权。点「保存」后生效。',
  'elev.grantedAt': '已授权 · {time}',
  'elev.revoke': '撤销宿主授权',
  'elev.revoked': '已撤销宿主授权（配置开关保持不变，重新授权后会立刻生效）。',
  'elev.viaEnv': '由启动环境变量授权；要撤销需在启动环境里去掉它并重启宿主。',
  'elev.close': '收起',
  'elev.disableFirst': '先关掉这个配置开关',
  'elev.otherWay': '另一种方式（最强，需要重启宿主）',
  'elev.envHow': '在「启动 dsh 的那个环境」里 export {env}=1，然后重启宿主。注意：启动之后再设、或写进别的配置文件都不算授权——这道闸门防的就是「运行期能改的东西冒充授权」。',
  'elev.error': '就地授权没成功：',
  'meta.probeProxy': '代理命令',
  'meta.probeProxyOff': '代理命令（未启用）',
  'meta.probeTcpSkipped': '直连预检已跳过（走代理命令）',
  'section.connection': '连接',
  'field.host': '主机',
  'placeholder.host': 'example.com 或 IP',
  'field.port': '端口',
  'field.username': '用户名',
  'section.auth': '认证',
  'field.authMethod': '认证方式',
  'option.authInherit': '（沿用目标）',
  'option.authAgent': 'agent — 使用本机 ssh-agent',
  'option.authKey': 'key — 私钥文件',
  'option.authPassword': 'password — 密码',
  'field.keyPath': '私钥路径',
  'field.hostKeyAlias': '主机密钥别名',
  'field.passphrase': '私钥口令（可空）',
  'field.password': '密码',
  'placeholder.credRef': '或：选择凭据存储里的引用名',
  'hint.credRefCandidates': '候选 = 凭据存储里已有的引用名 + 本机连接簿里在用的引用名',
  'list.credOverwrite': '{name}（再点覆盖已填）',
  'list.moreMatches': '还有 {count} 个 — 继续输入筛选',
  'list.noCredRef': '没有匹配的引用',
  'check.rememberCredential': '保存时存入凭据存储',
  'hint.rememberCredential': '勾选后，点「保存修改」或「连接（并保存）」时把密码写进官方凭据存储，字段里只留 env: 引用（值在 ~/.dsh/.credentials.yaml，不进环境、不回传浏览器；挡不住同用户进程与 agent）。不勾选则按现状明文写进设置文件。能用密钥 / agent 就别存密码。',
  'btn.clearCredential': '清除已存凭据',
  'error.credPlainUnavailable': '宿主未提供凭据服务（remote.credentials），只能明文保存',
  'error.credPlainIncomplete': '凭据服务不完整，只能明文保存',
  'status.credUnreported': '引用 {ref}：宿主未报告状态',
  'error.credStatusFailed': '读取凭据状态失败：{error}',
  'status.credStored': '已存入{source} · {ref}',
  'meta.credSource': '（来源 {source}）',
  'status.credUnknown': '引用 {ref}：存储里还没有这个值',
  'hint.noCredRefPassphrase': '还没有别的连接用过凭据引用 — 可在私钥口令框直接手输 env:NAME',
  'hint.noCredRefPassword': '还没有别的连接用过凭据引用 — 勾上面的「保存时存入凭据存储」新建一个，或直接在密码框手输 env:NAME',
  'section.options': '选项',
  'section.advanced': '高级',
  'hint.advanced': '跳板机 · 代理命令 · 主机密钥别名',
  'meta.advancedConfigured': '已配置：{items}',
  'check.agentForward': 'agent forwarding（远程可用本地 ssh-agent 钥匙，如远程 git clone）',
  'hint.hostKeyAlias': '留空 = 按主机地址；同一主机经多地址触达时填别名可共用指纹记录。',
  'hint.hostKeyAliasFull': '留空 = 按主机地址记住指纹。同一台主机经不同地址（跳板机后 / 端口转发）触达时，填同一个别名可让它们共用一条主机密钥记录，避免每次切换地址都报「指纹变更」；只影响指纹记在哪，不改连接地址',
  'placeholder.hostKeyAlias': '留空 = 按主机地址',
  'check.persist': '持久会话（tmux 托管，断线/重启后恢复现场；远程需安装 tmux）',
  'check.saveToBook': '保存到连接簿（同名覆盖）',
  'field.bookName': '连接簿名称',
  'placeholder.bookName': '留空则用主机名',
  'error.hostUserRequired': '主机与用户名必填',
  'error.keyPathRequired': 'auth=key 需要私钥路径',
  'error.passwordRequired': 'auth=password 需要密码',
  'btn.cancel': '取消',
  'btn.connect': '连接',
  'btn.fileBrowse': '文件浏览',
  'btn.browseTitle': '不动终端，直接以当前填写的信息打开 SFTP 文件浏览',
  'btn.probe': '试连',
  'btn.probeTitle': '按当前填写诊断连接（TCP → 主机密钥 → 认证）；不会新建会话，也不记录主机指纹',
  'error.saveCredFailed': '保存失败：{error}',
  'btn.saveEdit': '保存修改',
  'error.saveBookFailed': '保存连接簿失败：{error}',
  'error.bookNameTaken': '连接簿里已有同名条目: {name}',
  'panel.sftpDual': 'SFTP 双栏 · {label}',
  'status.failed': '失败',
  'status.done': '完成',
  'placeholder.localPath': '本机路径（回车跳转）',
  'placeholder.remotePath': '远程路径（回车跳转）',
  'btn.refresh': '刷新',
  'btn.mkdir': '新建目录',
  'btn.hiddenFiles': '隐藏文件',
  'btn.hiddenFilesTitle': '显示 / 隐藏以 . 开头的文件（.env、.gitignore 等）',
  'error.dirNotReady': '目录尚未定位完成',
  'meta.dir': '目录',
  'btn.transferTo': '传输到{target}：{path}',
  'meta.local': '本机',
  'meta.remote': '远程',
  'error.transferDirsNotReady': '两侧目录尚未定位完成，等列表加载后再传输',
  'msg.transferring': '传输 {name}…',
  'error.transferFailed': '传输失败',
  'error.noTaskId': '服务端未返回任务 id',
  'msg.transferCanceled': '已取消传输 {name}',
  'msg.transferred': '已传输 {name}',
  'btn.download': '下载 {name}',
  'btn.rename': '重命名 {name}',
  'placeholder.newName': '新名称',
  'btn.deleteEntry': '删除 {name}',
  'btn.deleteEntryDir': '删除 {name}（含内容）',
  'msg.deleted': '已删除 {name}',
  'list.parentDir': '..（上级目录）',
  'list.emptyDir': '（空目录）',
  'list.hiddenOnly': '（这里只有隐藏文件 — 点栏上的「隐藏文件」显示）',
  'error.dropOnLocalPane': '拖到本机栏没有可执行的动作：本机文件要传到对面，请拖到右侧「远程」栏',
  'list.truncated': '…其余 {rest} 项未渲染（共 {total} 项）——用上方路径框跳转到子目录定位',
  'list.itemCount': '{count} 项',
  'placeholder.newDirName': '新目录名（相对当前目录）',
  'msg.creatingDir': '创建目录 {name}…',
  'btn.ok': '确定',
  'btn.confirm': '确认?',
  'btn.cancelTransfer': '取消传输',
  'panel.transferTitle': '文件传输',
  'meta.savePath': '保存到 {path}',
  'btn.hide': '收起',
  'status.transferRunning': '{count} 个进行中',
  'msg.downloadCanceled': '已取消下载 {name}',
  'msg.downloadResuming': '连接中断，从 {offset} 处续传 {name}…',
  'error.downloadFailed': '下载失败',
  'error.downloadParallel': '同时下载最多 {max} 笔：等一笔传完再点下一个',
  'error.downloadBudget': '同时在途下载已占 {used}，再加这个会超过下载上限（{limit}）：等一笔传完，或在设置里调大「下载上限」',
  'msg.downloaded': '已下载 {name}（{size}）',
  'msg.downloadedTo': '已下载到 {path}',
  'msg.transferDone': '已下载 {name}',
  'msg.transferDoneTo': '已下载 {name} → {path}',
  'msg.transferFail': '下载失败：{name}',
  'msg.transferNotifyTitle': '终端 · 文件传输',
  'error.downloadTooBig': '文件超过下载上限（{size}）：请用双栏 ⇦ 直传或终端 scp/rsync',
  'msg.canceled': '已取消',
  'btn.upload': '上传',
  'btn.uploadTitle': '选择文件上传；也可以把文件 / 文件夹直接拖进列表',
  'msg.uploading': '上传中…',
  'msg.uploadDone': '上传完成',
  'error.uploadFailed': '上传失败',
  'error.networkError': '网络错误',
  'error.uploadCountExceeded': '文件数超过上限（{max}）：本次 {count} 个，请分批上传',
  'error.uploadTooBig': '文件超过上传上限（{size}）：{name}，请用双栏 ⇨ 直传或终端 scp/rsync',
  'error.uploadTotalTooBig': '文件总大小超过上传上限：请分批上传（或用双栏 ⇨ 直传）',
  'msg.uploadCanceled': '已取消上传（已传 {done}/{total} 个）',
  'status.allDone': '全部完成',
  'msg.uploadDoneCount': '上传完成 {count} 个文件',
  'error.connectFailed': '连接失败：{error}',
  'status.connectingEllipsis': '连接中…',
  'status.connectedPid': '已连接 pid={pid}',
  'status.connectedSsh': 'SSH {target}已连接',
  'status.exitedWith': '已退出 {detail}',
  'status.error': '错误：{message}',
  'status.retryHint': '{message} · 点击重试',
  'btn.clickRetry': '点击重试',
  'status.disconnectedReconnecting': '连接断开 — 自动重连中',
  'status.disconnected': '连接断开',
  'status.reconnecting': '自动重连中…',
  'error.copyFailed': '复制失败：当前环境不允许访问剪贴板（http 访问时请改用 localhost 或终端内快捷键）',
  'status.initializing': '初始化…',
  'placeholder.search': '搜索 (Enter ↓ / Shift+Enter ↑)',
  'btn.searchTitle': '搜索 (Ctrl+F)：Enter 下一个 / Shift+Enter 上一个',
  'btn.clearTitle': '清屏',
  'btn.minimizeTitle': '最小化（会话保持运行，状态并入侧边栏入口）',
  'btn.minimize': '最小化',
  'btn.closePanelTitle': '关闭面板并结束全部会话（有会话还开着时会先确认；只是想收起就点「—」，会话保持运行）',
  'confirm.closeTitle': '结束 {n} 个会话并关闭面板？',
  'confirm.closeText': '关闭面板会一并结束这 {n} 个还开着的会话（面板里的标签会跟着关掉）。',
  'confirm.closeTextAgent': '关闭面板会一并结束这 {n} 个会话，其中 {agent} 个是 AI 开的（可能正在跑命令）。',
  'confirm.closeHint': '只是想给别的窗口腾地方？点「最小化」—— 会话与输出都保持运行。',
  'confirm.closeOk': '结束 {n} 个会话并关闭',
  'confirm.tabsTitle': '结束 {n} 个会话并关掉这些标签？',
  'confirm.tabsText': '这一下会结束 {n} 个还开着的会话，它们的标签也跟着关掉。',
  'confirm.tabsTextAgent': '这一下会结束 {n} 个会话，其中 {agent} 个是 AI 开的（可能正在跑命令）。',
  'confirm.tabsHint': '已退出的标签只是只读保留，清掉它们不丢任何东西。',
  'confirm.tabsOk': '结束 {n} 个会话',
  'btn.restoreDock': '点击恢复终端窗口',
  'panel.title': '终端',
  'status.minimized': '终端已最小化 — 点击恢复',
  'error.configLoadFailed': '读取配置失败',
  'error.saveTunnelFailed': '保存隧道失败',
  'error.tunnelNameTaken': '已存在同名隧道「{name}」——同一「连接簿条目 + 方向 + 端口」只能有一条。改端口会得到新名字，或先删掉旧的那条。',
  'msg.tunnelApplied': '隧道「{name}」已生效',
  'msg.tunnelUpdated': '隧道「{name}」已更新',
  'error.nameHostUserRequired': '名称、主机、用户名必填',
  'msg.hostEdited': '已修改条目「{name}」— 随「保存」写入配置',
  'error.probeFailed': '❌ 连接失败：{detail}',
  'error.hostKeyDeleteFailed': '删除主机密钥记录失败',
  'msg.hostKeyDeleted': '已删除主机密钥记录（下次连接重新记录指纹）',
  'error.sshConfigReadFailed': '读取 ~/.ssh/config 失败',
  'msg.proxySkipped': '{count} 条用了跳板机但解析不出跳板机（别名缺失 / 别名自己还依赖跳板机）未导入：{names}',
  'msg.proxyCommandSkipped': '{count} 条只配了代理命令（ProxyCommand）未导入：{names} —— 代理命令是「本机执行一条命令」那一档，导入不会自动带入；需要时在连接簿里手填并打开「允许 ProxyCommand」',
  'msg.skippedNotConcrete': '{count} 条不是具体主机（通配 / 无 User）',
  'list.separator': '、',
  'meta.etc': ' 等',
  'msg.importOverflow': '超过导入上限的 {count} 条未导入',
  'list.separatorFull': '；',
  'msg.noNewEntries': '没有新条目（{count} 条同名跳过）',
  'msg.noImportableHosts': '~/.ssh/config 里没有可导入的具体主机',
  'msg.importedHosts': '已导入 {added} 条（同名跳过 {skipped} 条），随「保存」写入配置',
  'error.knownHostsReadFailed': '读取 ~/.ssh/known_hosts 失败',
  'msg.noNewFingerprints': '没有新指纹（{count} 条已存在）',
  'msg.noImportableKnownHosts': 'known_hosts 里没有可导入的具体主机',
  'error.saveHostKeysFailed': '保存 hostKeys 失败',
  'msg.importedFingerprints': '已导入 {added} 条主机的指纹（跳过 {skipped} 条已存在）',
  'hint.knownHostsTruncated': '；注意：known_hosts 超过 500 条主机，本次仅导入前 500 条',
  'error.saveFailed': '保存失败',
  'msg.saved': '已保存并热生效',
  'check.rememberCredentialApply': '应用时存入凭据存储',
  'hint.appliedOnSave': '随卡片「保存」写入配置',
  'card.name': '终端面板',
  'card.desc': 'xterm 终端面板：多标签页、断线自动重连、cwd 跟随会话、SSH 连接簿与主机指纹钉扎、tmux 会话持久化。',
  'card.descFull': 'xterm 终端面板：多标签页、断线自动重连、cwd 跟随会话、SSH 连接簿与主机指纹钉扎、tmux 会话持久化；shell / TERM / 并发上限等保存即热生效。',
  'list.loadingConfig': '加载配置中…',
  'section.basic': '基础',
  'check.enabled': '启用插件（保存即热生效：工具与面板入口立刻收起，会话转保活）',
  'check.announce': '向 agent 公告终端面板能力',
  'check.shellIntegration': 'shell 集成（OSC 133/7 注入）',
  'check.shellIntegrationWindows': 'shell 集成（OSC 133/7 注入：cwd 跟随、退出码、tty_expect 与「有没有命令在跑」）',
  'hint.shellIntegrationWindows': 'cmd 没有命令开始/结束钩子，无法注入：把「Shell 路径」换成 powershell.exe 或 pwsh.exe（下拉候选里有），再确认这个开关是勾上的（此前的 Windows 装机上它可能已被存成关）。远程 Linux / macOS 主机照旧支持。',
  'hint.shellIntegrationPowerShell': 'PowerShell 家族由 `-File` 桩注入：cwd 跟随、退出码、tty_expect 与「有没有命令在跑」都可用。已知限制：PowerShell 7 上命令输出在 ConPTY 里晚于 D 标记抵达，`tty_capture{last}` 可能取到空——那里请用 `tty_capture` 读尾部（Windows PowerShell 5.1 不受影响）。',
  'section.sftp': 'SFTP 文件传输',
  'field.sftpStyle': 'SFTP 文件浏览风格',
  'option.sftpDialog': '单窗体 — 远程目录 + 上传/下载/拖拽',
  'option.sftpDual': '双栏 — 左本机 / 右远程，选中直传',
  'hint.sftpDual': '双栏在本机与远程之间对拷文件（目录递归、同名覆盖）；重新打开 SFTP 后生效',
  'field.sftpLimits': 'SFTP 传输限制（0 = 不限）',
  'field.downloadLimit': '下载上限 (MB)',
  'field.uploadLimit': '上传上限 (MB)',
  'field.uploadCountLimit': '批量文件数上限',
  'hint.sftpLimits': '浏览器侧保护：下载上限同时管「单个文件」与「同时在途的总大小」（可同时下多笔，但各自整份进内存，超了就拒绝新的一笔或中止）；上传上限按单个文件、文件数上限按一次批量/拖拽上传；大文件请用双栏 ⇨/⇦ 直传或终端 scp/rsync（不占浏览器内存）；保存即热生效',
  'field.downloadMode': '大文件下载通道',
  'option.downloadModeAuto': '自动 — 本机宿主且 ≥ 32MB 时交给宿主直传（默认）',
  'option.downloadModeBrowser': '总是浏览器 — 与旧版一致（整份进内存）',
  'hint.downloadMode': '宿主直传由宿主进程读 SFTP、直接写本机盘，浏览器内存不涨；远程托管的宿主自动回落到浏览器通道',
  'field.downloadDir': '下载保存目录',
  'placeholder.downloadDir': '留空使用 {path}',
  'placeholder.downloadDirEmpty': '留空使用宿主默认目录（~/Downloads）',
  'hint.downloadDir': '只影响「宿主直传」的落点；必须是绝对路径（可用 ~ 开头）。同名文件自动改成 name (1).ext，不覆盖；保存即热生效',
  'check.notifyTransferDone': '传输完成后提醒（应用内轻提示 + 页面不可见时的系统通知）',
  'hint.notifyTransferDone': '系统通知需要你在浏览器 / 系统里允许（第一次开始下载时会问一次）；关掉后连权限都不会去要',
  'section.session': '会话',
  'field.startup': '打开面板时',
  'option.startupLocal': '本机终端 — 直接开一个（默认，与旧版一致）',
  'option.startupAsk': '每次询问 — 先弹「+」菜单再选',
  'option.startupBook': '连接簿条目：{name}',
  'option.startupStale': '（条目已不存在：{value}）',
  'hint.startup': '只影响「面板刚打开、且没有可恢复标签」那一拍：本机终端 = 与旧版完全一致；每次询问 = 不创建任何会话，先弹面板自己的「+」菜单（点空白关掉就是空面板）；连接簿条目 = 直接开该条目的 SSH 会话。已有标签、最小化再打开、AI 经 tty_open 开的会话都不受影响；保存后下一次打开面板生效',
  'field.persistence': '会话持久化（tmux）',
  'option.persistOff': '关闭 — 会话随面板/宿主结束（默认）',
  'option.persistTmux': 'tmux — 新开的终端/SSH 标签默认持久化',
  'hint.persistence': '开启后所有新标签（本地/SSH 连接簿/SSH 连接对话框）默认由 tmux 托管、可跨宿主重启恢复；需本机/远程安装 tmux；SSH 对话框可对单次连接取消勾选；已有标签不受影响',
  'hint.persistenceWindows': '；Windows 宿主上 tmux 不可用，本地标签会照常打开但不受托管',
  'check.endOnPageClose': '关闭页面后结束持久会话（不保活）',
  'check.statsEnabled': '服务器状态条（CPU / 内存 / 磁盘 / 在线 / TCP / 网速；采不到的项显示「无」）',
  'hint.statsEnabled': '默认关闭：整个页面关闭时持久会话留存（保活期后可再恢复）；开启则页面断开且保活期结束时连 tmux 会话一起结束——注意刷新页面在保活期内不受影响',
  'check.allowProxyCommand': '允许 ProxyCommand（本机执行命令；默认关）',
  'hint.allowProxyCommand': '打开后，连接簿条目里填的代理命令会在这台机器上执行，它的 stdin/stdout 当作到目标的 SSH 传输（等价于 OpenSSH 的 ProxyCommand）。这是本插件唯一「配置里写一行就在本机跑命令」的开关，所以默认关：关着时携带代理命令的连接会明确失败（不会退回直连）。~/.ssh/config 导入永不自动带入代理命令。',
  'field.maxSessions': '并发会话上限（1~16）',
  'hint.maxSessions': '超过上限的新标签会被拒绝；保存即热生效',
  'field.shell': 'Shell 路径（默认 $SHELL）',
  'field.shellWindows': 'Shell 路径（默认 %COMSPEC%）',
  'placeholder.shell': '留空使用 $SHELL',
  'placeholder.shellWindows': '留空使用 %COMSPEC%（也可填 powershell.exe / pwsh.exe 完整路径）',
  'list.noShellCandidate': '没有匹配的候选 — 直接输入任意路径即可',
  'hint.shellCandidatesWindows': 'Windows 宿主：候选来自 %COMSPEC% 与已安装的 PowerShell（Windows PowerShell 5.1 / PowerShell 7），也可直接输入任意路径；PowerShell 家族支持 shell 集成（`-File` 桩注入 OSC 133/7），cmd 没有命令边界钩子、不支持',
  'hint.shellCandidates': '可下拉选择本机已安装 shell（$SHELL 优先），也可直接输入任意路径；zsh / bash 支持 shell 集成',
  'hint.term': 'TUI 程序依赖此值',
  'field.cwd': '兜底工作目录（客户端当前会话 cwd 优先）',
  'placeholder.cwd': '留空使用宿主进程启动目录',
  'field.grace': '断线保活（秒，0 = 立即结束）',
  'hint.grace': '刷新页面/网络抖动后会话保活等待重连，超时后结束；保存即热生效',
  'section.appearance': '外观（终端字体 / 光标）',
  'field.terminalFontFamily': '终端字体栈（逗号分隔，排在内置等宽字体之前）',
  'placeholder.terminalFontFamily': '例如 MesloLGL Nerd Font Mono, Sarasa Term SC Nerd',
  'hint.terminalFontFamily': '只影响渲染，不碰 PTY；留空 = 内置 JetBrains Mono → SF Mono → …。每个名字会自动补双引号（写错一个名字只会让那个名字失效，后面的照常回退）。保存即热生效，已开的标签就地重排',
  'field.terminalAppearance': '字号 / 行高 / 光标形态',
  'field.terminalFontSize': '字号 (px, 8~32)',
  'field.terminalLineHeight': '行高倍数 (1~2)',
  'field.terminalCursorStyle': '光标形态',
  'option.cursorBar': '竖线（bar）',
  'option.cursorBlock': '方块（block）',
  'option.cursorUnderline': '下划线（underline）',
  'hint.terminalAppearance': '方块光标配行高 1 最贴字：大于 1 会把单元格撑高，光标看起来比字形高一截。形状与闪烁由这里说了算——终端里的程序（zsh 的 zle、vi 模式等）每画一次提示符都会自己设定，本插件在输出解析完后纠回；全屏程序（vim / less / htop）除外，那类程序对自己的光标有真实语义',
  'check.terminalCursorBlink': '光标闪烁',
  'check.sidebarHostAlign': '侧栏「终端」入口按宿主实测的行高与上下内边距渲染（入口默认已与宿主面板行同规格）',
  'hint.sidebarHostAlign': '入口默认就已经和邻居同规格：字号 / 字色 / 圆角 / 悬停 / 键盘焦点都取宿主面板行那套 token，左右内边距由宿主令牌算出。打开这个开关，再用挂载时从宿主行量到的「行高 + 上下内边距」覆盖 CSS 兜底值——宿主两档是 36/7 与 32/5，写死任何一档都会让另一档偏 4px。量不到时退回兜底值',
  'section.assist': 'AI 辅助',
  'check.assistEnabled': '失败即解释（命令非零退出时问模型「为什么 / 下一步」）',
  'hint.assistEnabled': '默认关。开启后，命令以非零状态结束时终端右下角会出现一枚徽标；点它才把那条命令的「输出尾部」（剥离颜色与进度条、折掉重复行、密钥/token 已遮盖）连同当前屏幕发给模型，不发 scrollback。模型给的命令只会「填入」命令行，永不替你回车。',
  'field.assistRoute': '模型路由（可选）',
  'hint.assistRoute': '留空跟随宿主默认模型',
  'option.followHostModel': '跟随宿主默认模型',
  'list.modelLoading': '正在取候选…',
  'list.noModelCandidate': '宿主没有可用的模型',
  'list.modelCatalogFailed': '拿不到候选：宿主可能还没重启，或没有提供模型目录（手输请按 provider/model）',
  'badge.assistFailed': '命令失败（{code}）· 解释一下',
  'panel.assistTitle': '这条命令为什么失败',
  'panel.assistCommand': '建议命令',
  'status.assistThinking': '正在问模型…',
  'error.assistRequest': '解释失败：{message}',
  'btn.assistFill': '填入命令行',
  'btn.assistCopy': '复制答案',
  'btn.assistCopyError': '复制报错',
  'btn.assistClose': '关闭',
  'hint.assistFillNoEnter': '只写进命令行，不会替你回车',
  'hint.assistNoCommand': '模型没给出可直接填的命令 — 用「复制」自己挑',
  'section.ssh': 'SSH 连接',
  'btn.probeRowTitle': '试连该条目：TCP → 主机密钥 → 认证逐段诊断',
  'msg.testing': '测试中…',
  'btn.test': '测试',
  'btn.edit': '编辑',
  'btn.delete': '删除',
  'list.emptySshHosts': '暂无条目 — 终端面板「+」→ SSH 连接… 勾选「保存到连接簿」即可添加',
  'btn.importSshConfig': '从 ~/.ssh/config 导入',
  'hint.importSshConfig': '同名跳过；随「保存」写入配置',
  'hint.sshBook': '随「保存」一并写入配置；密码/口令支持 env:VAR 引用，避免明文入库',
  'check.tunnelEnabled': '启用',
  'list.emptyTunnels': '暂无隧道 — 把远程数据库/内部服务映射到本地端口',
  'field.direction': '转发方向',
  'option.localForwardTitle': '本地转发 -L：本机监听，连到 SSH 服务器侧的目标',
  'option.localForward': '本地 -L',
  'option.remoteForwardTitle': '远程转发 -R：SSH 服务器侧监听，拨回本机服务',
  'option.remoteForward': '远程 -R',
  'option.selectBook': '选择连接簿条目',
  'hint.tunnelViaBook': '经 {book} 连接 — 隧道的主机与认证取自该连接簿条目',
  'hint.tunnelBookEmpty': '选择这条隧道要走哪台 SSH 连接（主机与认证取自连接簿）',
  'hint.localListenFixed': '本机监听地址固定 127.0.0.1（不暴露到局域网）',
  'placeholder.localPort': '本机端口',
  'field.localListenPort': '本机监听端口',
  'hint.flowLocalToRemote': '数据流向：本机 → SSH 服务器侧',
  'placeholder.remoteHost': '服务器侧主机',
  'hint.remoteHostTitle': '目标主机名或 IP（由 SSH 服务器侧访问；127.0.0.1 = 服务器自身）',
  'field.remoteHost': '服务器侧目标主机',
  'placeholder.port': '端口',
  'field.remotePort': '服务器侧目标端口',
  'placeholder.remoteListenHost': '服务器侧监听地址',
  'hint.remoteListenHost': '服务器侧监听地址（缺省 127.0.0.1；留空即只让服务器自己访问）',
  'field.remoteListenHost': '服务器侧监听地址',
  'placeholder.listenPort': '监听端口',
  'field.remoteListenPort': '服务器侧监听端口',
  'hint.flowRemoteToLocal': '数据流向：本机 ← SSH 服务器侧',
  'hint.localDialFixed': '本机拨号地址固定 127.0.0.1',
  'placeholder.localTargetPort': '本机服务端口',
  'field.localTargetPort': '本机目标端口',
  'hint.tunnelLocalSummary': '左：本机监听（固定 127.0.0.1）→ 右：由 SSH 服务器侧访问的目标',
  'hint.tunnelRemoteSummary': '左：SSH 服务器侧监听 → 右：本机被访问的服务（固定 127.0.0.1）',
  'btn.addTunnel': '添加隧道',
  'hint.tunnelAdd': '添加后立即生效；断线自动重连；本地端口建议 1024 以上；远程主机由 SSH 服务器侧访问（127.0.0.1 = 服务器自身）',
  'hint.tunnelEditing': '正在编辑「{name}」——改端口/条目会按规则生成新名字；保存后立即生效',
  'panel.hostKeys': 'SSH 主机密钥记录（TOFU）',
  'btn.importKnownHosts': '从 known_hosts 导入',
  'list.emptyHostKeys': '暂无记录 — 首次 SSH 连接成功后自动记录主机指纹',
  'hint.hostKeys': '一机多把钥匙（如 rsa + ed25519）各记一条指纹，任一匹配即放行；指纹变更时连接会被拒绝（防中间人），确认安全后删除对应记录即可重连',
  'msg.saving': '保存中…',
  'btn.save': '保存',
  'list.none': '无',
  'meta.mem': '内存',
  'meta.disk': '磁盘',
  'meta.cores': '核心',
  'meta.uptime': '在线',
  'meta.temp': 'CPU温度',
  'meta.net': '网络',
  'meta.load': '负载',
  'stats.fullTitle': '状态条：完整模式（点击切到极简）',
  'stats.minimalTitle': '状态条：极简模式（点击隐藏）',
  'stats.offTitle': '状态条：已隐藏（点击恢复完整）',
  'statsDash.open': '资源明细（展开悬浮仪表盘）',
  'statsDash.close': '收起资源明细',
  'statsDash.title': '资源明细',
  'statsDash.cores': 'CPU',
  'statsDash.net': '网络 I/O',
  'statsDash.procs': '进程',
  'statsDash.lastMin': '近 1 分钟',
  'statsDash.colCpu': 'CPU',
  'statsDash.colMem': '内存',
  'statsDash.normal': '正常',
  'statsDash.busy': '偏高',
  'statsDash.critical': '过载',
  'statsDash.noCores': '暂无每核数据',
  'statsDash.noProcs': '暂无进程数据',
  'statsDash.coresFoot': '{cores} 核 · 平均 {pct}%',
  'statsDash.netFoot': '↓ {rx} · ↑ {tx} · 峰值 ↓ {peak}',
  'statsDash.netNone': '暂无速率数据',
  'statsDash.procsFoot': '按{key} {dir} · 5 秒刷新',
  'statsDash.sortDesc': '降序',
  'statsDash.sortAsc': '升序',
  'statsDash.coreTip': '第 {index} 核 {pct}%',
  'statsDash.noCoresHint': '宿主还没上报每核占用：多半是宿主进程仍是旧版本（需重启），或该远端平台不提供每核数据',
  'statsDash.noProcsHint': '宿主还没上报进程列表：多半是宿主进程仍是旧版本（需重启），或该远端平台不支持 ps',
  // 状态条条目的悬停卡片（2026-11-01）：第一行是当前读数，第二行起是「近 1 分钟峰值」+ 上下文
  'statsTip.current': '当前',
  'statsTip.peak': '峰值',
  'statsTip.used': '已用',
  'statsTip.occupied': '占用',
  'error.tunnelNoBook': '请先在连接簿里添加 SSH 条目',
  'error.tunnelRemotePortRequired': '远程监听端口与本地目标端口必填（1~65535）',
  'error.tunnelLocalRequired': '本地端口、远程主机、远程端口必填',
  'error.tunnelMissing': '隧道「{name}」已不存在（可能被另一个窗口删除）',
  'error.tunnelClash': '已存在同名隧道「{name}」——请先处理那条同名的。',
  'msg.renaming': '重命名 {name}…',
  'msg.deleting': '删除 {name}…',
  'msg.downloading': '下载 {name}…',
  'msg.uploadingName': '上传 {name}',
  'error.invalidTaskState': '服务端返回了非法的任务状态',
  'hint.rememberCredentialApply': '勾选后，点「应用」时把密码写进官方凭据存储，字段里只留 env: 引用（值在 ~/.dsh/.credentials.yaml，不进环境、不回传浏览器；挡不住同用户进程与 agent）。不勾选则按现状明文写进设置文件。能用密钥 / agent 就别存密码。',
  'hint.noCredRefPasswordApply': '还没有别的连接用过凭据引用 — 勾上面的「应用时存入凭据存储」新建一个，或直接在密码框手输 env:NAME',
  'hint.bookNameConflict': '同名冲突会被拒绝',
  'btn.apply': '应用',
}
const I18N_EN = {
  'error.credServiceMissing': 'The host does not provide the credential service (remote.credentials)',
  'error.credServiceIncomplete': 'The credential service is incomplete',
  'error.credStoreUnavailable': 'The host does not provide the credential service (remote.credentials); cannot store',
  'error.credStoreFailed': 'Failed to store the credential: {error}',
  'error.credClearUnavailable': 'The host does not provide the credential service (remote.credentials); cannot clear',
  'error.credClearFailed': 'Failed to clear: {error}',
  'error.credRefNeedsHost': 'Fill in host and username first — the reference name is derived from them',
  'btn.reopen': 'Reopen',
  'btn.reopenTitle': 'Reopen the session with the original connection settings',
  'btn.sftpTitle': 'Open the SFTP file browser for this connection',
  'btn.tunnels': 'Tunnels {count}',
  'btn.tunnelsTitle': 'View the port-forwarding tunnels of this connection',
  'btn.more': 'More',
  'btn.moreTitle': 'More actions (port forwarding, copy connection info…)',
  'btn.copyConn': 'Copy connection info',
  'btn.copyConnTitle': 'Copy the target / jump host / auth method to the clipboard (no credentials)',
  'btn.copySshCommand': 'Copy ssh command',
  'btn.copySshCommandTitle': 'Copy a ready-to-run ssh command (port / jump host / ProxyCommand; no credentials)',
  'msg.connCopied': 'Connection info copied',
  'msg.startupBookMissing': 'The connection-book entry “{name}” in the startup setting no longer exists; opened a local terminal instead',
  'connDetail.title': 'Connection details',
  'connDetail.clickHint': 'Click to view connection details (target / jump host / auth / persistence)',
  'connDetail.target': 'Target',
  'connDetail.book': 'Host book entry',
  'connDetail.auth': 'Authentication',
  'connDetail.jump': 'Jump host',
  'connDetail.proxy': 'Proxy command',
  'connDetail.persist': 'Persistence',
  'connDetail.persistTmux': 'Hosted by tmux — reattached by name after a disconnect or host restart',
  'connDetail.persistPlain': 'A persistent session was requested but tmux is unavailable — this is a plain session',
  'connDetail.status': 'Last status',
  'connDetail.hint': 'Read from this session’s connection spec; edit the connection in Settings → Plugins → Terminal panel',
  'connDetail.authKey': 'Key',
  'connDetail.authPassword': 'Password',
  'connDetail.authAgent': 'SSH Agent',
  'connDetail.jumpBadge': 'Jump',
  'connDetail.jumpBadgeTitle': 'Connected through jump host {label}',
  'btn.reopenSession': 'Reopen session',
  'status.exited': 'Session exited',
  'status.ended': 'Session ended',
  'btn.clickRerun': 'Click to run again',
  'status.aiEnded': 'The AI finished this session',
  'hint.aiEndedTab': 'The content stays for now: switch away or hit “Dismiss” to close this tab',
  'btn.dismiss': 'Dismiss',
  'btn.dismissTitle': 'Close this tab (the session has already ended)',
  'hint.reopenWithSpec': 'Open a session again from the same spec (persistent tabs reattach to tmux, command tabs run again)',
  'btn.newLocalTerminal': 'New local terminal',
  'hint.reopenAgentLocal': 'This session was opened by the AI and has ended: this opens a new local terminal, it does not reattach to the original one',
  'msg.passwordNotStored': 'For security, plaintext passwords/passphrases are not kept in browser storage, so this connection needs them again: re-enter them when reopening the tab, or switch the credential to an env: reference in the settings card (the value lives in the host credential store).',
  'error.terminalNeedsCommand': 'ttyTerminal requires a command',
  'error.terminalCommandSingleLine': 'command must be a single line',
  'error.terminalNeedsHost': 'ttyTerminal.mount requires an HTMLElement as the mount point',
  'error.panelNotReady': 'ttyPanel.mountPane: the terminal panel is not ready',
  'panel.dragHeight': 'Drag to resize height',
  'panel.dragWidth': 'Drag to resize width',
  'btn.closePane': 'Close the side pane',
  'btn.expandPane': 'Expand the side pane',
  'btn.collapsePane': 'Collapse the side pane',
  'panel.tabLabel': 'Terminal {n}',
  'btn.close': 'Close',
  'btn.closeTabAria': 'Close tab: {label}',
  'btn.newTab': 'New (local / SSH)',
  'btn.tabList': 'Tab list',
  'btn.tabListTitle': 'Tab list ({n})',
  'list.tabsAllVisible': 'No tabs are out of view',
  'list.cleanExited': 'Clean up exited tabs ({n})',
  'btn.closeTab': 'Close this tab',
  'btn.hideFromAgent': 'Hide this tab from the AI',
  'btn.showToAgent': 'Unhide (make it available to the AI)',
  'btn.hiddenMark': 'Hidden from AI',
  'btn.closeLeft': 'Close tabs to the left ({n})',
  'btn.closeOthers': 'Close other tabs ({n})',
  'btn.closeRight': 'Close tabs to the right ({n})',
  'list.subLive': '{n} of them are still open',
  'meta.tunnelRemote': 'remote:{host}:{port} → local:{local}',
  'meta.tunnelLocal': 'local:{local} → {host}:{port}',
  'status.tmuxPersistedTitle': 'Hosted by tmux — the session is reattached by name after a disconnect or host restart',
  'status.notPersisted': 'Not persisted',
  'status.tmuxUnavailableTitle': 'A persistent session was requested but tmux is unavailable — this is a plain session',
  'status.connected': 'Connected',
  'status.connecting': 'Connecting',
  'status.errored': 'Connection error',
  'panel.tunnels': 'Port forwarding',
  'hint.tunnelsSettings': 'Configure in Settings → Plugins → Terminal panel',
  'panel.tunnelsFor': 'Port forwarding — {name}',
  'list.loading': 'Loading…',
  'hint.tunnelsCard': 'Add, remove, enable, or disable tunnels in the port-forwarding section of Settings → Plugins → Terminal panel',
  'list.noActiveTunnels': 'No enabled tunnels for this connection',
  'status.fatalSuffix': ' (no retry; fix the config)',
  'msg.maxSessions': 'Session limit reached ({live} total / max {max}: {own} in this window{others}) — close unused windows or tabs, or raise “Concurrent session limit” in the settings card',
  'msg.maxSessionsOthers': ' + {count} in other windows',
  'error.probeHttp': 'Connection test failed (HTTP {status})',
  'msg.probing': 'Testing the connection…',
  'meta.reachable': 'reachable',
  'meta.unreachable': 'unreachable',
  'meta.probeBanner': 'banner ok',
  'meta.hostKeyMatched': 'Host key matched',
  'meta.hostKeyRecorded': 'Host key recorded (TOFU)',
  'meta.hostKeyMismatch': 'Host key mismatch!',
  'meta.authOkMs': 'Authenticated ({ms}ms)',
  'meta.authOk': 'Authenticated',
  'meta.probeOk': '✅ Connected: {detail}',
  'error.unknown': 'Unknown error',
  'btn.maxSessionsTitle': 'Session limit reached — click to see what to do',
  'option.localTerminal': 'Local terminal',
  'hint.tmuxHosted': 'Hosted by tmux · recoverable after a host restart',
  'hint.openInSessionCwd': 'Open in the current session working directory',
  'panel.sshBook': 'SSH host book',
  'btn.sftpFileBrowse': 'SFTP file browser',
  'btn.editConnection': 'Edit connection',
  'list.emptySshBook': '(empty — save one in the settings card or via “SSH connection…”)',
  'option.sshConnect': 'SSH connection…',
  'hint.sshConnect': 'Fill in host, user, and authentication manually',
  'panel.editConnection': 'Edit connection · {name}',
  'panel.sshConnect': 'SSH connection',
  'section.jump': 'Jump host',
  'field.jumpHost': 'Jump host ([user@]host[:port]; empty = direct)',
  'placeholder.jumpHost': 'e.g. bastion.corp:2222',
  'check.jumpOwnCred': 'Use separate credentials for the jump host',
  'field.jumpUsername': 'Jump host user (empty = same as the target)',
  'field.jumpAuth': 'Jump host auth (empty = same as the target)',
  'hint.jumpInherit': 'Empty credentials reuse the target host’s auth method and keys.',
  'hint.jumpInheritFull': 'Empty credentials reuse the target host’s auth method and keys. When the jump host itself is unreachable the error names it (it will not masquerade as a target timeout).',
  'meta.jumpStage': 'Jump host {label}',
  'meta.viaJump': '⇢ via {label}',
  'meta.viaProxy': '⇢ via proxy command',
  'section.proxyCommand': 'Proxy command',
  'field.proxyCommand': 'Proxy command (ProxyCommand; empty = unused)',
  'placeholder.proxyCommand': 'e.g. ssh -W %h:%p bastion',
  'hint.proxyCommand': 'A command on this machine whose stdin/stdout become the SSH transport; a jump host wins if both are set.',
  'hint.proxyCommandFull': 'A command run on this machine whose stdin/stdout become the SSH transport to the target (the same idea as OpenSSH’s ProxyCommand). Supports %h host, %p port, %r user, %n host and %% for a literal %; anything else is left as written. If a jump host is set too, the jump host wins (OpenSSH semantics). It needs the switch below, and importing ~/.ssh/config never fills it in.',
  'hint.proxyCommandDisabled': '⚠ “Allow ProxyCommand” is off right now: this command will not run and the connection fails explicitly (it does not fall back to a direct connection). Turn it on in Plugin settings → Terminal panel.',
  'hint.proxyCommandNotGranted': '⚠ Not granted by the host: clicking this switch starts a grant in place (the panel shows one command to run in a terminal on the host — no restart), or use the strictest route — export DSH_TTY_ALLOW_PROXY_COMMAND=1 in the environment that launched dsh and restart the host (setting it after launch does not count). The reason: cross-site pages and in-page scripts can both send loopback requests, so if the settings UI could raise it out of thin air this gate would be pointless. Turning it off always works.',
  'badge.notEffective': 'Not effective: not granted by the host',
  'elev.title': 'Grant in place (no restart)',
  'elev.lockedWhy': 'Any local process can send loopback requests, so “turn on a dangerous capability” cannot be decided by this page alone — it has to be confirmed on the host’s filesystem once.',
  'elev.step': 'Run the command below in a terminal on the host and the switch unlocks by itself:',
  'elev.copy': 'Copy command',
  'elev.copied': 'Copied',
  'elev.copyManual': 'The clipboard is unavailable here — select the command above and copy it manually.',
  'elev.expiresIn': 'expires in {sec}s',
  'elev.expired': 'This confirmation has expired — generate a new one.',
  'elev.waiting': 'Waiting for confirmation… once you run the command this turns into “granted” automatically.',
  'elev.regenerate': 'Generate a new one',
  'elev.loading': 'Generating the confirmation command…',
  'elev.granted': 'Granted and now in effect.',
  'elev.grantedNeedSave': 'Granted. Press “Save” to apply.',
  'elev.grantedAt': 'Granted · {time}',
  'elev.revoke': 'Revoke host grant',
  'elev.revoked': 'Host grant revoked (the config switch is left untouched; granting again takes effect immediately).',
  'elev.viaEnv': 'Granted by a launch environment variable; to revoke, remove it from the launch environment and restart the host.',
  'elev.close': 'Collapse',
  'elev.disableFirst': 'Turn this config switch off first',
  'elev.otherWay': 'The other way (strongest, needs a host restart)',
  'elev.envHow': 'In the environment that launched dsh: export {env}=1, then restart the host. Setting it after launch — or writing it into some other config file — does not count as a grant; that is exactly what this gate guards against.',
  'elev.error': 'In-place grant failed: ',
  'meta.probeProxy': 'Proxy command',
  'meta.probeProxyOff': 'Proxy command (disabled)',
  'meta.probeTcpSkipped': 'Direct TCP check skipped (using the proxy command)',
  'section.connection': 'Connection',
  'field.host': 'Host',
  'placeholder.host': 'example.com or IP',
  'field.port': 'Port',
  'field.username': 'Username',
  'section.auth': 'Authentication',
  'field.authMethod': 'Auth method',
  'option.authInherit': '(same as the target)',
  'option.authAgent': 'agent — use the local ssh-agent',
  'option.authKey': 'key — private key file',
  'option.authPassword': 'password — password',
  'field.keyPath': 'Private key path',
  'field.hostKeyAlias': 'Host key alias',
  'field.passphrase': 'Key passphrase (optional)',
  'field.password': 'Password',
  'placeholder.credRef': 'Or: pick a reference name from the credential store',
  'hint.credRefCandidates': 'Candidates = reference names already in the credential store + those in use by the local host book',
  'list.credOverwrite': '{name} (click again to overwrite)',
  'list.moreMatches': '{count} more — keep typing to filter',
  'list.noCredRef': 'No matching reference',
  'check.rememberCredential': 'Store in the credential store on save',
  'hint.rememberCredential': 'When checked, “Save changes” or “Connect (and save)” writes the password into the official credential store and leaves only an env: reference in the field (the value lives in ~/.dsh/.credentials.yaml; it is not put into the environment and is not sent back to the browser; it does not protect against same-user processes or the agent). Unchecked keeps today\'s plaintext write into the settings file. If a key or the agent works, do not store a password.',
  'btn.clearCredential': 'Clear stored credential',
  'error.credPlainUnavailable': 'The host does not provide the credential service (remote.credentials); plaintext save only',
  'error.credPlainIncomplete': 'The credential service is incomplete; plaintext save only',
  'status.credUnreported': 'Reference {ref}: the host reported no status',
  'error.credStatusFailed': 'Failed to read the credential status: {error}',
  'status.credStored': 'Stored{source} · {ref}',
  'meta.credSource': ' (source: {source})',
  'status.credUnknown': 'Reference {ref}: the store does not have this value yet',
  'hint.noCredRefPassphrase': 'No other connection uses a credential reference yet — you can type env:NAME straight into the passphrase box',
  'hint.noCredRefPassword': 'No other connection uses a credential reference yet — check “Store in the credential store on save” above to create one, or type env:NAME straight into the password box',
  'section.options': 'Options',
  'section.advanced': 'Advanced',
  'hint.advanced': 'Jump host · Proxy command · Host key alias',
  'meta.advancedConfigured': 'Configured: {items}',
  'check.agentForward': 'agent forwarding (the remote side can use local ssh-agent keys, e.g. remote git clone)',
  'hint.hostKeyAlias': 'Empty = pin by host address; one alias shares a fingerprint record across addresses.',
  'hint.hostKeyAliasFull': 'Empty = pin the fingerprint by host address. When one host is reached through different addresses (behind a bastion / via port forwarding), give them the same alias so they share one host-key record instead of reporting a fingerprint change on every switch; it only decides where the fingerprint is stored, never the connection address',
  'placeholder.hostKeyAlias': 'Empty = by host address',
  'check.persist': 'Persistent session (hosted by tmux, survives a disconnect/restart; tmux must be installed on the remote)',
  'check.saveToBook': 'Save to the host book (overwrite the same name)',
  'field.bookName': 'Host book name',
  'placeholder.bookName': 'Leave empty to use the host name',
  'error.hostUserRequired': 'Host and username are required',
  'error.keyPathRequired': 'auth=key requires a private key path',
  'error.passwordRequired': 'auth=password requires a password',
  'btn.cancel': 'Cancel',
  'btn.connect': 'Connect',
  'btn.fileBrowse': 'File browser',
  'btn.browseTitle': 'Open the SFTP file browser with the values currently filled in, without touching a terminal',
  'btn.probe': 'Test',
  'btn.probeTitle': 'Diagnose the connection with the values currently filled in (TCP → host key → authentication); no session is created and no host fingerprint is recorded',
  'error.saveCredFailed': 'Save failed: {error}',
  'btn.saveEdit': 'Save changes',
  'error.saveBookFailed': 'Failed to save the host book: {error}',
  'error.bookNameTaken': 'The host book already has an entry named: {name}',
  'panel.sftpDual': 'SFTP dual pane · {label}',
  'status.failed': 'Failed',
  'status.done': 'Done',
  'placeholder.localPath': 'Local path (Enter to go)',
  'placeholder.remotePath': 'Remote path (Enter to go)',
  'btn.refresh': 'Refresh',
  'btn.mkdir': 'New folder',
  'btn.hiddenFiles': 'Hidden files',
  'btn.hiddenFilesTitle': 'Show / hide dot-files (.env, .gitignore, …)',
  'error.dirNotReady': 'The directory is not resolved yet',
  'meta.dir': 'folder',
  'btn.transferTo': 'Transfer to {target}: {path}',
  'meta.local': 'local',
  'meta.remote': 'remote',
  'error.transferDirsNotReady': 'Both directories are not resolved yet; wait for the lists to load before transferring',
  'msg.transferring': 'Transferring {name}…',
  'error.transferFailed': 'Transfer failed',
  'error.noTaskId': 'The server returned no task id',
  'msg.transferCanceled': 'Transfer canceled: {name}',
  'msg.transferred': 'Transferred {name}',
  'btn.download': 'Download {name}',
  'btn.rename': 'Rename {name}',
  'placeholder.newName': 'New name',
  'btn.deleteEntry': 'Delete {name}',
  'btn.deleteEntryDir': 'Delete {name} (with contents)',
  'msg.deleted': 'Deleted {name}',
  'list.parentDir': '.. (parent folder)',
  'list.emptyDir': '(empty folder)',
  'list.hiddenOnly': '(only hidden files here — click “Hidden files” on the pane header to show them)',
  'error.dropOnLocalPane': 'Dropping onto the local pane has no action: to send local files to the other side, drop them on the right-hand “Remote” pane',
  'list.truncated': '…{rest} more not rendered ({total} total) — use the path box above to jump to a subfolder',
  'list.itemCount': '{count} items',
  'placeholder.newDirName': 'New folder name (relative to the current folder)',
  'msg.creatingDir': 'Creating folder {name}…',
  'btn.ok': 'OK',
  'btn.confirm': 'Confirm?',
  'btn.cancelTransfer': 'Cancel transfer',
  'panel.transferTitle': 'File transfers',
  'meta.savePath': 'Saving to {path}',
  'btn.hide': 'Hide',
  'status.transferRunning': '{count} in progress',
  'msg.downloadCanceled': 'Download canceled: {name}',
  'msg.downloadResuming': 'Connection dropped — resuming {name} from {offset}…',
  'error.downloadFailed': 'Download failed',
  'error.downloadParallel': 'At most {max} downloads at once; wait for one to finish',
  'error.downloadBudget': 'Downloads in flight already hold {used}; adding this file would exceed the download limit ({limit}) — wait for one to finish, or raise “Download limit” in settings',
  'msg.downloaded': 'Downloaded {name} ({size})',
  'msg.downloadedTo': 'Downloaded to {path}',
  'msg.transferDone': 'Downloaded {name}',
  'msg.transferDoneTo': 'Downloaded {name} → {path}',
  'msg.transferFail': 'Download failed: {name}',
  'msg.transferNotifyTitle': 'Terminal · file transfer',
  'error.downloadTooBig': 'The file exceeds the download limit ({size}); use dual-pane ⇦ direct transfer or scp/rsync in the terminal',
  'msg.canceled': 'Canceled',
  'btn.upload': 'Upload',
  'btn.uploadTitle': 'Pick files to upload, or drag files/folders straight into the list',
  'msg.uploading': 'Uploading…',
  'msg.uploadDone': 'Upload finished',
  'error.uploadFailed': 'Upload failed',
  'error.networkError': 'Network error',
  'error.uploadCountExceeded': 'Too many files (limit {max}): {count} this time — upload in batches',
  'error.uploadTooBig': 'The file exceeds the upload limit ({size}): {name} — use dual-pane ⇨ direct transfer or scp/rsync in the terminal',
  'error.uploadTotalTooBig': 'The total size exceeds the upload limit: upload in batches (or use dual-pane ⇨ direct transfer)',
  'msg.uploadCanceled': 'Upload canceled ({done}/{total} done)',
  'status.allDone': 'All done',
  'msg.uploadDoneCount': 'Uploaded {count} files',
  'error.connectFailed': 'Connection failed: {error}',
  'status.connectingEllipsis': 'Connecting…',
  'status.connectedPid': 'Connected pid={pid}',
  'status.connectedSsh': 'SSH {target}connected',
  'status.exitedWith': 'Exited {detail}',
  'status.error': 'Error: {message}',
  'status.retryHint': '{message} · click to retry',
  'btn.clickRetry': 'Click to retry',
  'status.disconnectedReconnecting': 'Disconnected — reconnecting',
  'status.disconnected': 'Disconnected',
  'status.reconnecting': 'Reconnecting…',
  'error.copyFailed': 'Copy failed: this environment does not allow clipboard access (over http, use localhost or the terminal\'s own shortcuts)',
  'status.initializing': 'Initializing…',
  'placeholder.search': 'Search (Enter ↓ / Shift+Enter ↑)',
  'btn.searchTitle': 'Search (Ctrl+F) — Enter next / Shift+Enter previous',
  'btn.clearTitle': 'Clear',
  'btn.minimizeTitle': 'Minimize (sessions keep running; the status moves into the sidebar entry)',
  'btn.minimize': 'Minimize',
  'btn.closePanelTitle': 'Close the panel and end every session (you are asked first when sessions are still open; to just put it away hit “—”, sessions keep running)',
  'confirm.closeTitle': 'End {n} sessions and close the panel?',
  'confirm.closeText': 'Closing the panel ends these {n} sessions that are still open (the tabs go with them).',
  'confirm.closeTextAgent': 'Closing the panel ends these {n} sessions, {agent} of which the AI opened (they may be running commands).',
  'confirm.closeHint': 'Only need room for other windows? Hit “Minimize” — sessions and output keep running.',
  'confirm.closeOk': 'End {n} sessions and close',
  'confirm.tabsTitle': 'End {n} sessions and close those tabs?',
  'confirm.tabsText': 'This ends {n} sessions that are still open, and their tabs go with them.',
  'confirm.tabsTextAgent': 'This ends {n} sessions, {agent} of which the AI opened (they may be running commands).',
  'confirm.tabsHint': 'Already-exited tabs are read-only leftovers — cleaning those loses nothing.',
  'confirm.tabsOk': 'End {n} sessions',
  'btn.restoreDock': 'Click to restore the terminal window',
  'panel.title': 'Terminal',
  'status.minimized': 'Terminal minimized — click to restore',
  'error.configLoadFailed': 'Failed to load the config',
  'error.saveTunnelFailed': 'Failed to save the tunnel',
  'error.tunnelNameTaken': 'A tunnel named “{name}” already exists — each “host book entry + direction + port” combination can appear once. Change the port to get a new name, or delete the old one first.',
  'msg.tunnelApplied': 'Tunnel “{name}” is active',
  'msg.tunnelUpdated': 'Tunnel “{name}” updated',
  'error.nameHostUserRequired': 'Name, host, and username are required',
  'msg.hostEdited': 'Entry “{name}” updated — written to the config on “Save”',
  'error.probeFailed': '❌ Connection failed: {detail}',
  'error.hostKeyDeleteFailed': 'Failed to delete the host key record',
  'msg.hostKeyDeleted': 'Host key record deleted (the fingerprint is recorded again on the next connection)',
  'error.sshConfigReadFailed': 'Failed to read ~/.ssh/config',
  'msg.proxySkipped': '{count} entries use a jump host that could not be resolved (missing alias, or the alias itself needs a jump host) and were not imported: {names}',
  'msg.proxyCommandSkipped': '{count} entries only set a proxy command (ProxyCommand) and were not imported: {names} — a proxy command is local command execution, so importing never fills it in; add it by hand on the connection-book entry and turn on “Allow ProxyCommand”',
  'msg.skippedNotConcrete': '{count} entries are not a concrete host (wildcard / no User)',
  'list.separator': ', ',
  'meta.etc': ' etc.',
  'msg.importOverflow': '{count} entries beyond the import limit were not imported',
  'list.separatorFull': '; ',
  'msg.noNewEntries': 'No new entries ({count} skipped as duplicates)',
  'msg.noImportableHosts': '~/.ssh/config has no concrete hosts to import',
  'msg.importedHosts': 'Imported {added} (skipped {skipped} duplicates); written to the config on “Save”',
  'error.knownHostsReadFailed': 'Failed to read ~/.ssh/known_hosts',
  'msg.noNewFingerprints': 'No new fingerprints ({count} already exist)',
  'msg.noImportableKnownHosts': 'known_hosts has no concrete hosts to import',
  'error.saveHostKeysFailed': 'Failed to save hostKeys',
  'msg.importedFingerprints': 'Imported fingerprints for {added} hosts (skipped {skipped} that already existed)',
  'hint.knownHostsTruncated': '; note: known_hosts has more than 500 hosts — only the first 500 were imported',
  'error.saveFailed': 'Save failed',
  'msg.saved': 'Saved and applied live',
  'check.rememberCredentialApply': 'Store in the credential store on apply',
  'hint.appliedOnSave': 'Written to the config with the card\'s “Save”',
  'card.name': 'Terminal panel',
  'card.desc': 'xterm terminal panel: multiple tabs, automatic reconnect after a drop, cwd follows the session, SSH host book with host-key pinning, tmux session persistence.',
  'card.descFull': 'xterm terminal panel: multiple tabs, automatic reconnect after a drop, cwd follows the session, SSH host book with host-key pinning, tmux session persistence; shell / TERM / concurrency limits apply live on save.',
  'list.loadingConfig': 'Loading the config…',
  'section.basic': 'Basics',
  'check.enabled': 'Enable the plugin (applies live on save: tools and the panel entry are withdrawn immediately, sessions move to keepalive)',
  'check.announce': 'Announce the terminal panel capabilities to the agent',
  'check.shellIntegration': 'Shell integration (OSC 133/7 injection)',
  'check.shellIntegrationWindows': 'Shell integration (OSC 133/7 injection: cwd following, exit codes, tty_expect and the running state)',
  'hint.shellIntegrationWindows': 'cmd has no command-boundary hooks, so nothing can be injected: switch “Shell path” to powershell.exe or pwsh.exe (both are in the candidate list) and then make sure this switch is on (an earlier Windows install may have stored it as off). Remote Linux / macOS hosts are unaffected.',
  'hint.shellIntegrationPowerShell': 'The PowerShell family is instrumented through a `-File` stub: cwd following, exit codes, tty_expect and the running state all work. Known limit: on PowerShell 7 the command output reaches ConPTY after the D mark, so `tty_capture{last}` may come back empty — use `tty_capture` to read the tail there (Windows PowerShell 5.1 is unaffected).',
  'section.sftp': 'SFTP file transfer',
  'field.sftpStyle': 'SFTP file browser style',
  'option.sftpDialog': 'Single pane — remote directory + upload/download/drag',
  'option.sftpDual': 'Dual pane — local on the left, remote on the right, direct transfer on selection',
  'hint.sftpDual': 'Dual pane copies files between local and remote (recursive, overwriting same names); takes effect after reopening SFTP',
  'field.sftpLimits': 'SFTP transfer limits (0 = unlimited)',
  'field.downloadLimit': 'Download limit (MB)',
  'field.uploadLimit': 'Upload limit (MB)',
  'field.uploadCountLimit': 'Batch file count limit',
  'hint.sftpLimits': 'Browser-side guard: the download limit covers both a single file and the total size of downloads in flight (several may run at once, but each is held in memory whole — exceeding it refuses a new one or aborts); the upload limit is per file and the count limit per batch/drag upload; for large files use dual-pane ⇨/⇦ direct transfer or scp/rsync in the terminal (they do not consume browser memory); applies live on save',
  'field.downloadMode': 'Large-file download channel',
  'option.downloadModeAuto': 'Auto — hand ≥ 32 MB downloads to the host when it is local (default)',
  'option.downloadModeBrowser': 'Always browser — same as before (whole file in memory)',
  'hint.downloadMode': 'The host channel reads SFTP in the host process and writes straight to local disk, so browser memory stays flat; a remotely hosted host falls back to the browser channel automatically',
  'field.downloadDir': 'Download directory',
  'placeholder.downloadDir': 'Empty uses {path}',
  'placeholder.downloadDirEmpty': 'Empty uses the host default (~/Downloads)',
  'hint.downloadDir': 'Only affects where the host channel saves; must be an absolute path (a leading ~ works). Existing names become name (1).ext instead of being overwritten; applies live on save',
  'check.notifyTransferDone': 'Notify when a transfer finishes (in-app hint + a system notification while the page is hidden)',
  'hint.notifyTransferDone': 'The system notification needs your browser / OS permission (asked once, when the first transfer starts); turning this off stops even the permission prompt',
  'section.session': 'Sessions',
  'field.startup': 'When the panel opens',
  'option.startupLocal': 'Local terminal — open one directly (default, same as before)',
  'option.startupAsk': 'Ask every time — show the “+” menu first',
  'option.startupBook': 'Connection-book entry: {name}',
  'option.startupStale': '(entry no longer exists: {value})',
  'hint.startup': 'Applies only to the moment a panel is opened with nothing to restore: local terminal = exactly as before; ask every time = create no session and show the panel’s own “+” menu first (dismissing it leaves an empty panel); connection-book entry = open the SSH session for that entry directly. Existing tabs, minimize/restore, and sessions the AI opened through tty_open are unaffected; takes effect the next time the panel opens',
  'field.persistence': 'Session persistence (tmux)',
  'option.persistOff': 'Off — sessions end with the panel/host (default)',
  'option.persistTmux': 'tmux — new terminal/SSH tabs are persistent by default',
  'hint.persistence': 'When on, all new tabs (local / SSH host book / SSH connection dialog) are hosted by tmux by default and survive a host restart; tmux must be installed locally/remotely; the SSH dialog can opt out per connection; existing tabs are unaffected',
  'hint.persistenceWindows': '; tmux is unavailable on Windows hosts, so local tabs still open but are not hosted',
  'check.endOnPageClose': 'End persistent sessions when the page closes (no keepalive)',
  'check.statsEnabled': 'Server stats bar (CPU / memory / disk / uptime / TCP / network; items that cannot be sampled show “N/A”)',
  'hint.statsEnabled': 'Off by default: persistent sessions survive closing the whole page (recoverable after the keepalive window); when on, they end together with the tmux session once the page disconnects and the keepalive window expires — note that refreshing the page within the keepalive window is unaffected',
  'check.allowProxyCommand': 'Allow ProxyCommand (runs a command on this machine; off by default)',
  'hint.allowProxyCommand': 'When on, a proxy command set on a connection-book entry runs on this machine, and its stdin/stdout become the SSH transport to the target (the same idea as OpenSSH’s ProxyCommand). This is the only switch in this plugin that turns a settings field into local command execution, so it is off by default: while off, a connection carrying a proxy command fails explicitly (it does not fall back to a direct connection). Importing ~/.ssh/config never fills one in.',
  'field.maxSessions': 'Concurrent session limit (1–16)',
  'hint.maxSessions': 'New tabs beyond the limit are rejected; applies live on save',
  'field.shell': 'Shell path (defaults to $SHELL)',
  'field.shellWindows': 'Shell path (defaults to %COMSPEC%)',
  'placeholder.shell': 'Leave empty to use $SHELL',
  'placeholder.shellWindows': 'Leave empty to use %COMSPEC% (or enter the full path to powershell.exe / pwsh.exe)',
  'list.noShellCandidate': 'No matching candidate — just type any path',
  'hint.shellCandidatesWindows': 'Windows host: candidates come from %COMSPEC% and the installed PowerShell (Windows PowerShell 5.1 / PowerShell 7), and you can type any path; the PowerShell family supports shell integration (OSC 133/7 injected by a `-File` stub), cmd has no command-boundary hooks and is unsupported',
  'hint.shellCandidates': 'Pick an installed shell from the list ($SHELL first) or type any path; zsh / bash support shell integration',
  'hint.term': 'TUI programs depend on this value',
  'field.cwd': 'Fallback working directory (the client\'s current session cwd wins)',
  'placeholder.cwd': 'Leave empty to use the host process start directory',
  'field.grace': 'Disconnect keepalive (seconds, 0 = end immediately)',
  'hint.grace': 'Sessions are kept alive for reconnect after a page refresh or network hiccup and end on timeout; applies live on save',
  'section.appearance': 'Appearance (terminal font / cursor)',
  'field.terminalFontFamily': 'Terminal font stack (comma-separated, placed before the built-in monospace fonts)',
  'placeholder.terminalFontFamily': 'e.g. MesloLGL Nerd Font Mono, Sarasa Term SC Nerd',
  'hint.terminalFontFamily': 'Rendering only, never the PTY; empty = built-in JetBrains Mono → SF Mono → … . Each name is double-quoted automatically (a bad name only drops itself, the rest still fall back). Applies live on save and re-lays out open tabs',
  'field.terminalAppearance': 'Font size / line height / cursor shape',
  'field.terminalFontSize': 'Font size (px, 8~32)',
  'field.terminalLineHeight': 'Line height (1~2)',
  'field.terminalCursorStyle': 'Cursor shape',
  'option.cursorBar': 'Bar',
  'option.cursorBlock': 'Block',
  'option.cursorUnderline': 'Underline',
  'hint.terminalAppearance': 'A block cursor sits best on line height 1: above 1 the cell grows and the cursor towers over the glyphs. Shape and blink are owned here: programs in the terminal (zsh’s zle, vi mode, …) reset them on every prompt, so they are re-asserted once each output batch is parsed — full-screen programs (vim / less / htop) are left alone, since they use the cursor meaningfully',
  'check.terminalCursorBlink': 'Blinking cursor',
  'check.sidebarHostAlign': 'Render the sidebar “Terminal” entry with the host row’s measured height and vertical padding (the entry already matches the host panel row by default)',
  'hint.sidebarHostAlign': 'The entry already matches its neighbours: font size, ink, radius, hover and keyboard focus all come from the host panel-row token set, and the horizontal padding is derived from the host tokens. Turning this switch on additionally overrides the CSS fallbacks with the row height and vertical padding measured from the host row at mount time — the two host cohorts use 36/7 and 32/5, so hard-coding either makes the other 4px off; when nothing can be measured the fallbacks stay',
  'section.assist': 'AI assist',
  'check.assistEnabled': 'Explain failures (ask the model "why / what next" when a command exits non-zero)',
  'hint.assistEnabled': 'Off by default. When on, a chip appears in the corner of the terminal after a command exits non-zero; clicking it sends that command\'s output tail (colors and progress bars stripped, repeated lines collapsed, keys/tokens masked) together with the current screen to the model — never the scrollback. A suggested command is only ever typed into the prompt line, never submitted for you.',
  'field.assistRoute': 'Model route (optional)',
  'hint.assistRoute': 'Empty follows the host default model',
  'option.followHostModel': 'Follow the host default model',
  'list.modelLoading': 'Loading candidates…',
  'list.noModelCandidate': 'The host advertises no models',
  'list.modelCatalogFailed': 'Candidates unavailable — the host may not have restarted, or serves no model catalog (type provider/model to enter one manually)',
  'badge.assistFailed': 'Command failed ({code}) · explain',
  'panel.assistTitle': 'Why this command failed',
  'panel.assistCommand': 'Suggested command',
  'status.assistThinking': 'Asking the model…',
  'error.assistRequest': 'Explanation failed: {message}',
  'btn.assistFill': 'Insert command',
  'btn.assistCopy': 'Copy answer',
  'btn.assistCopyError': 'Copy error',
  'btn.assistClose': 'Close',
  'hint.assistFillNoEnter': 'Types it into the prompt line; never submits',
  'hint.assistNoCommand': 'The model gave no directly-insertable command — use Copy and pick one yourself',
  'section.ssh': 'SSH connections',
  'btn.probeRowTitle': 'Test this entry: per-stage diagnosis of TCP → host key → authentication',
  'msg.testing': 'Testing…',
  'btn.test': 'Test',
  'btn.edit': 'Edit',
  'btn.delete': 'Delete',
  'list.emptySshHosts': 'No entries — add one via the terminal panel\'s “+” → SSH connection… and check “Save to the host book”',
  'btn.importSshConfig': 'Import from ~/.ssh/config',
  'hint.importSshConfig': 'Same names are skipped; written to the config on “Save”',
  'hint.sshBook': 'Written to the config together with “Save”; passwords/passphrases support env:VAR references to avoid plaintext storage',
  'check.tunnelEnabled': 'Enable',
  'list.emptyTunnels': 'No tunnels — map a remote database or internal service to a local port',
  'field.direction': 'Forwarding direction',
  'option.localForwardTitle': 'Local forward -L: listen locally and connect to a target on the SSH server side',
  'option.localForward': 'Local -L',
  'option.remoteForwardTitle': 'Remote forward -R: listen on the SSH server side and dial back to a local service',
  'option.remoteForward': 'Remote -R',
  'option.selectBook': 'Pick a host book entry',
  'hint.tunnelViaBook': 'Connects via {book} — the tunnel\'s host and credentials come from that host book entry',
  'hint.tunnelBookEmpty': 'Pick which SSH connection this tunnel uses (host and credentials come from the host book)',
  'hint.localListenFixed': 'The local listen address is fixed to 127.0.0.1 (not exposed to the LAN)',
  'placeholder.localPort': 'Local port',
  'field.localListenPort': 'Local listen port',
  'hint.flowLocalToRemote': 'Traffic flow: local → SSH server side',
  'placeholder.remoteHost': 'Server-side host',
  'hint.remoteHostTitle': 'Target host name or IP (reached from the SSH server side; 127.0.0.1 = the server itself)',
  'field.remoteHost': 'Server-side target host',
  'placeholder.port': 'Port',
  'field.remotePort': 'Server-side target port',
  'placeholder.remoteListenHost': 'Server-side listen address',
  'hint.remoteListenHost': 'Server-side listen address (defaults to 127.0.0.1; leave empty to allow only the server itself)',
  'field.remoteListenHost': 'Server-side listen address',
  'placeholder.listenPort': 'Listen port',
  'field.remoteListenPort': 'Server-side listen port',
  'hint.flowRemoteToLocal': 'Traffic flow: local ← SSH server side',
  'hint.localDialFixed': 'The local dial address is fixed to 127.0.0.1',
  'placeholder.localTargetPort': 'Local service port',
  'field.localTargetPort': 'Local target port',
  'hint.tunnelLocalSummary': 'Left: local listener (fixed 127.0.0.1) → Right: target reached from the SSH server side',
  'hint.tunnelRemoteSummary': 'Left: SSH server-side listener → Right: local service being reached (fixed 127.0.0.1)',
  'btn.addTunnel': 'Add tunnel',
  'hint.tunnelAdd': 'Takes effect immediately; reconnects automatically after a drop; prefer local ports above 1024; remote hosts are reached from the SSH server side (127.0.0.1 = the server itself)',
  'hint.tunnelEditing': 'Editing “{name}” — changing the port/entry derives a new name by rule; takes effect immediately on save',
  'panel.hostKeys': 'SSH host key records (TOFU)',
  'btn.importKnownHosts': 'Import from known_hosts',
  'list.emptyHostKeys': 'No records — the host fingerprint is recorded automatically after the first successful SSH connection',
  'hint.hostKeys': 'A host with several keys (e.g. rsa + ed25519) gets one fingerprint each and any match is accepted; a changed fingerprint rejects the connection (MITM protection) — delete that record once you are sure it is safe, then reconnect',
  'msg.saving': 'Saving…',
  'btn.save': 'Save',
  'list.none': 'N/A',
  'meta.mem': 'Memory',
  'meta.disk': 'Disk',
  'meta.cores': 'Cores',
  'meta.uptime': 'Uptime',
  'meta.temp': 'CPU temp',
  'meta.net': 'Network',
  'meta.load': 'Load',
  'stats.fullTitle': 'Status bar: full mode (click for minimal)',
  'stats.minimalTitle': 'Status bar: minimal mode (click to hide)',
  'stats.offTitle': 'Status bar: hidden (click to restore full)',
  'statsDash.open': 'Resource details (floating dashboard)',
  'statsDash.close': 'Hide resource details',
  'statsDash.title': 'Resource details',
  'statsDash.cores': 'CPU',
  'statsDash.net': 'Network I/O',
  'statsDash.procs': 'Processes',
  'statsDash.lastMin': 'Last minute',
  'statsDash.colCpu': 'CPU',
  'statsDash.colMem': 'MEM',
  'statsDash.normal': 'Normal',
  'statsDash.busy': 'Busy',
  'statsDash.critical': 'Critical',
  'statsDash.noCores': 'No per-core data yet',
  'statsDash.noProcs': 'No process data yet',
  'statsDash.coresFoot': '{cores} cores · avg {pct}%',
  'statsDash.netFoot': '↓ {rx} · ↑ {tx} · peak ↓ {peak}',
  'statsDash.netNone': 'No rate data yet',
  'statsDash.procsFoot': 'Sorted by {key} {dir} · every 5s',
  'statsDash.sortDesc': 'desc',
  'statsDash.sortAsc': 'asc',
  'statsDash.coreTip': 'Core {index} {pct}%',
  'statsDash.noCoresHint': 'The host has not reported per-core usage yet — usually an older host process (restart it), or a remote platform without per-core data',
  'statsDash.noProcsHint': 'The host has not reported processes yet — usually an older host process (restart it), or a remote platform without ps',
  'statsTip.current': 'Current',
  'statsTip.peak': 'Peak',
  'statsTip.used': 'Used',
  'statsTip.occupied': 'Usage',
  'error.tunnelNoBook': 'Add an SSH entry to the host book first',
  'error.tunnelRemotePortRequired': 'A remote listen port and a local target port are required (1–65535)',
  'error.tunnelLocalRequired': 'Local port, remote host, and remote port are required',
  'error.tunnelMissing': 'Tunnel “{name}” no longer exists (it may have been deleted by another window)',
  'error.tunnelClash': 'A tunnel named “{name}” already exists — handle that one first.',
  'msg.renaming': 'Renaming {name}…',
  'msg.deleting': 'Deleting {name}…',
  'msg.downloading': 'Downloading {name}…',
  'msg.uploadingName': 'Uploading {name}',
  'error.invalidTaskState': 'The server returned an invalid task state',
  'hint.rememberCredentialApply': 'When checked, “Apply” writes the password into the official credential store and leaves only an env: reference in the field (the value lives in ~/.dsh/.credentials.yaml; it is not put into the environment and is not sent back to the browser; it does not protect against same-user processes or the agent). Unchecked keeps today\'s plaintext write into the settings file. If a key or the agent works, do not store a password.',
  'hint.noCredRefPasswordApply': 'No other connection uses a credential reference yet — check “Store in the credential store on apply” above to create one, or type env:NAME straight into the password box',
  'hint.bookNameConflict': 'A same-name conflict is rejected',
  'btn.apply': 'Apply',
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
 *
 * 语言切换不用自己订阅：插槽 outlet 随 locale revision 重渲染（renderer 的
 * `useLocaleRevision`），而 `bind()` 返回的翻译函数在**调用时**读当前语言。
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

/* ================================ 基础工具 ================================ */

/* WS 地址的推导规则已抽到 client-src/ws-url.js —— 那里是纯逻辑、带单测
 * （test/ws-url.test.ts）。原先这里只用 location 拼，桌面版（origin 是
 * dsh-app://app）会拼出连不上的 ws://app/...；推导与成因见那个文件。 */
function wsUrl() {
  return deriveWsUrl(document.baseURI, globalThis.__DSH_TRANSPORT__?.streamBaseUrl)
}

/* 凭据引用名的派生规则（asciiRefToken / derivedCredentialRef）已抽到
 * client-src/credential-ref.js —— 那里是纯逻辑、带单测（test/credential-ref.test.ts），
 * 也是文档示例的"事实来源"。此前规则只活在注释里，示例漂了两次都没人发现。 */

/* ==================== 凭据引用（连接对话框与设置卡片共用） ==================== */

/**
 * 浏览器侧凭据服务（`ctx.remote.credentials`）。宿主没装 / 没提供时返回 null，
 * 调用方据此降级成「只能明文保存」并说明原因，而不是抛错。
 */
function credentialStore() {
  return credentialsRemote !== null && typeof credentialsRemote.describe === 'function' ? credentialsRemote : null
}

/** 字段值是不是 `env:` 引用；是则返回引用名（去掉 `env:` 前缀），否则空串。 */
function credentialRefOfValue(value) {
  const text = String(value ?? '').trim()
  return text.startsWith('env:') ? text.slice(4).trim() : ''
}

/**
 * 候选引用名的来源一：本机连接簿里**已经在用**的 `env:` 引用。
 * 官方口径：配置界面从自己的 settings schema 得知有哪些引用。
 */
function bookCredentialRefNames() {
  const seen = new Set()
  for (const entry of sshHostsCache) {
    for (const value of [entry?.password, entry?.passphrase]) {
      const name = credentialRefOfValue(value)
      if (name !== '') seen.add(name)
    }
  }
  return [...seen]
}

/**
 * 候选引用名的来源二：凭据存储里**已知的**名字（宿主 `/api/dsh-tty/credential-refs`，只要名字）。
 * 路由不可用（旧宿主）/ 网络失败 → 空数组：候选退回连接簿里的那些，不报错。
 */
async function fetchCredentialStoreNames() {
  try {
    const res = await fetch('/api/dsh-tty/credential-refs', { cache: 'no-store' })
    const data = await res.json()
    if (data.ok && Array.isArray(data.names)) {
      return data.names.filter((name) => typeof name === 'string' && name !== '')
    }
  } catch {
    /* 见上：静默降级 */
  }
  return []
}

/** 两个来源合并去重、排序——对话框与设置卡片的引用选择器列的是同一份候选。 */
async function credentialRefCandidates() {
  const names = [...new Set([...bookCredentialRefNames(), ...(await fetchCredentialStoreNames())])]
  return names.sort()
}

/**
 * 问一条引用的状态。`describe` 只回 configured / writable / source，**永不回值**。
 * @returns `{ view: { configured, writable, source } }`（宿主报告了状态）
 *        | `{ unreported: true }`（宿主没报告这条引用）
 *        | `{ error }`（服务缺位 / describe 抛错）
 */
async function describeCredentialRef(ref) {
  const remote = credentialStore()
  if (remote === null) {
    return {
      error: credentialsRemote === null
        ? t('error.credServiceMissing')
        : t('error.credServiceIncomplete'),
    }
  }
  try {
    const response = await remote.describe([ref])
    const view = response?.ok === true ? response.value?.[ref] : undefined
    if (view === undefined) return { unreported: true }
    return {
      view: {
        configured: view.configured === true,
        writable: view.writable === true,
        source: typeof view.source === 'string' ? view.source : '',
      },
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/** 把一条明文写进凭据存储。@returns `{ value }`（要写进配置的 `env:NAME`）或 `{ error }` */
async function storeCredentialRef(ref, value) {
  const remote = credentialStore()
  if (remote === null || typeof remote.set !== 'function') {
    return { error: t('error.credStoreUnavailable') }
  }
  try {
    await remote.set(ref, value)
    return { value: 'env:' + ref }
  } catch (error) {
    // 官方要求：拒绝要**原文**给用户看（典型是只读源遮蔽了这个引用）
    return { error: t('error.credStoreFailed', { error: error instanceof Error ? error.message : String(error) }) }
  }
}

/** 清掉一条已存凭据（`unset`）。@returns `{}` 或 `{ error }` */
async function clearCredentialRef(ref) {
  const remote = credentialStore()
  if (remote === null || typeof remote.unset !== 'function') {
    return { error: t('error.credClearUnavailable') }
  }
  try {
    await remote.unset(ref)
    return {}
  } catch (error) {
    return { error: t('error.credClearFailed', { error: error instanceof Error ? error.message : String(error) }) }
  }
}

/**
 * 「保存时存入凭据存储」的共用保存路径：勾了、且字段还是明文时写进存储，返回引用。
 *
 * 引用名由**资源身份**派生（derivedCredentialRef），与连接名无关——所以改连接名不会换键、
 * 也不会留孤儿。两个界面（连接对话框的「保存修改 / 连接（并保存）」、设置卡片的「应用」）
 * 走的是同一条路径，语义不会漂移。
 *
 * @returns `{ value }`（要写进配置的密码值，缺省 = 保持原样）或 `{ error }`（显示并中止保存）
 */
async function storeCredentialIfRequested(remember, inputValue, host, port, username, suffix) {
  if (remember !== true) return {}
  const value = String(inputValue ?? '').trim()
  if (value === '' || value.startsWith('env:')) return {}
  const ref = derivedCredentialRef(host, port, username, suffix)
  if (ref === '') return { error: t('error.credRefNeedsHost') }
  return storeCredentialRef(ref, value)
}

function newSid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
}

let styleEl
/** 本包两条样式表拼成的**一份**文本（内容不变，按需算一次）。 */
let styleText = null
function ttyStyleText() {
  if (styleText === null) styleText = ttyCss + '\n' + xtermCss
  return styleText
}
function ensureStyle() {
  const existing = document.getElementById('dsh-tty-style')
  if (existing !== null) {
    /*
     * 样式表已经在：**内容也要对齐**。客户端半体重建后，宿主（client-hmr）会把新 bundle
     * 推到页面并重新挂载插件，而旧样式表一直留在 `<head>` 里——只判「id 存在就跳过」时，
     * 改了 CSS 的版本在**不刷新页面**的情况下仍按旧样式排版（2026-10-31 实测：新 JS 生效、
     * 旧的 `height:100%` 还压着仪表盘主体，脚注照样被压扁）。更新 textContent 是幂等的，
     * 内容没变时浏览器重新解析也只是一次等价的替换。
     */
    if (existing.textContent !== ttyStyleText()) existing.textContent = ttyStyleText()
    styleEl = existing
    return
  }
  styleEl = document.createElement('style')
  styleEl.id = 'dsh-tty-style'
  styleEl.textContent = ttyStyleText()
  document.head.appendChild(styleEl)
}

/* ================================ 终端面板 ================================ */

const TERMINAL_ICON =
  '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5l3.5 3L3 11"/><path d="M8.5 11H13"/></svg>'

/**
 * 侧栏入口专用图标：按**宿主的 16 格**画（墨迹 2.5~13.5、笔画 1）。
 *
 * 为什么不复用 `TERMINAL_ICON`：那枚按 18px 设计（笔画 1.7、墨迹只占 3~13），塞进 16px 的行里
 * 墨迹比宿主邻居小一圈、还整体右移 2px——真机并排时像「左边距不对」（2026-11-14 实测）。
 * 面板头部与各处仍用 `TERMINAL_ICON`，它在那儿有自己的尺寸。
 */
const TERMINAL_ENTRY_ICON =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.4 3.4 6.6 8l-5.2 4.6"/><path d="M8.4 12.6h6.2"/></svg>'

// 头部工具按钮图标（14px 线性风格，与 TERMINAL_ICON 同族）：搜索 / 清屏
const ICON_SEARCH =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.4"/><path d="M10.4 10.4L14 14"/></svg>'
const ICON_CLEAR =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11"/><path d="M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5"/><path d="M4.5 4.5l.7 8.1a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.7-8.1"/></svg>'
// 状态条「完整 / 极简」切换（12px）：极简 = 一条趋势线，完整 = 四根竖条
const ICON_STATS_MINIMAL =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 11.2l3.2-4.4 3 2.2L14 4.2"/></svg>'
const ICON_STATS_FULL =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 12.4V7.6"/><path d="M6.4 12.4V4.6"/><path d="M9.8 12.4V9.2"/><path d="M13.2 12.4V6"/></svg>'
/*
 * 明细仪表盘的展开/收起箭头（在状态条最右端）。**两个图标**，随展开态互换：
 *
 * - 收起态 **▾**：箭头指着「下面马上要出现的东西」——点它，卡片向下展开；
 * - 展开态 **▴**：指着「卡片会收回哪里」——点它，卡片收回去。
 *
 * 这是 chevron 的常规方向（也是用户点名要「有变化」的那件事）。只靠 `aria-expanded`
 * 的话，看得见的人面对一颗形状不变的箭头，会以为「点了没反应」（面板其实已经开了）。
 * 两条路径的三点参数完全一致（同一套 16 网格 + 1.6 线宽），只差方向。
 */
const ICON_STATS_EXPAND =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>'
const ICON_STATS_COLLAPSE =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg>'
// 「隐藏」态：四根竖条加一道斜杠
const ICON_STATS_OFF =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 12.4V7.6"/><path d="M6.4 12.4V4.6"/><path d="M9.8 12.4V9.2"/><path d="M13.2 12.4V6"/><path d="M3.2 3.2l9.6 9.6"/></svg>'
// 连接栏扩展按钮图标（14px）：重新连接 / SFTP / 端口转发隧道
const ICON_RECONNECT =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.7 1.8v2.7H11"/></svg>'
const ICON_SFTP =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 12.8V4.2a1 1 0 0 1 1-1h3l1.4 1.6h6a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z"/></svg>'
const ICON_TUNNEL =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 5.5L2 8l2.5 2.5"/><path d="M11.5 5.5L14 8l-2.5 2.5"/><path d="M2.8 8h10.4"/></svg>'
/** 连接栏「⋯」更多：低频入口（当前用于「没配隧道时」仍能找到端口转发）。 */
const ICON_MORE =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" stroke="none" aria-hidden="true"><circle cx="3.4" cy="8" r="1.35"/><circle cx="8" cy="8" r="1.35"/><circle cx="12.6" cy="8" r="1.35"/></svg>'
// 窗口按钮 / 通用（16 网格，线宽 1.6，统一视觉重量）
const ICON_MIN =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 8h8"/></svg>'
const ICON_CLOSE =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7"/><path d="M11.5 4.5l-7 7"/></svg>'
/*
 * 小号的 ✕（12px）：压在 18px / 26px 的命中盒里，比 ICON_CLOSE 再小一档。
 * 之前这四处直接把「✕」（U+2715）当文本写进按钮，字形会随字体回退漂（字重 / 基线不定，
 * 与同面板其它 16 网格描边图标不是一套语言）；换成同族描边图标后由 CSS 的 flex 居中保证对位。
 */
const ICON_CLOSE_SM =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>'
// 「对 AI 不可见」的两个图标（0.30.0）：睁眼 = 现在对 AI 开放（点它即隐藏），
// 划掉的眼 = 已隐藏（点它即恢复）。形状与 ICON_CLOSE_SM 同一套笔画参数。
const ICON_EYE =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.6 8s2.4-4.2 6.4-4.2S14.4 8 14.4 8s-2.4 4.2-6.4 4.2S1.6 8 1.6 8z"/><circle cx="8" cy="8" r="1.9"/></svg>'
const ICON_EYE_OFF =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.6 8s2.4-4.2 6.4-4.2S14.4 8 14.4 8s-2.4 4.2-6.4 4.2S1.6 8 1.6 8z"/><circle cx="8" cy="8" r="1.9"/><path d="M3 13L13 3"/></svg>'
const ICON_PLUS =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M8 3.6v8.8"/><path d="M3.6 8h8.8"/></svg>'
// 文件系统（SFTP 列表 / 菜单）
const ICON_FOLDER =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12.4V3.9a.9.9 0 0 1 .9-.9h2.9l1.4 1.6h5.9a.9.9 0 0 1 .9.9v6.9a.9.9 0 0 1-.9.9H2.9a.9.9 0 0 1-.9-.9z"/></svg>'
const ICON_FILE =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.6h4.4l3.6 3.6v7.2a.9.9 0 0 1-.9.9H4.9a.9.9 0 0 1-.9-.9V3.5a.9.9 0 0 1 .9-.9z"/><path d="M8.2 2.7v3.4h3.4"/></svg>'
const ICON_LINK =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.4 9.6l3.2-3.2"/><path d="M9.2 4.6l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1"/><path d="M6.8 11.4l-1 1a2.5 2.5 0 0 1-3.5-3.5l1-1"/></svg>'
const ICON_UP =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 12.6V4.2"/><path d="M4.4 7.8L8 4.2l3.6 3.6"/></svg>'
const ICON_DOWNLOAD =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v7.2"/><path d="M5 7.4L8 10.4l3-3"/><path d="M3.4 12.8h9.2"/></svg>'
const ICON_UPLOAD =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10.4V3.2"/><path d="M5 6.2L8 3.2l3 3"/><path d="M3.4 12.8h9.2"/></svg>'
const ICON_EDIT =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.2 2.9l1.9 1.9-7.3 7.3-2.4.5.5-2.4z"/></svg>'
const ICON_TRASH =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.6h10"/><path d="M6.2 4.6V3.4a.8.8 0 0 1 .8-.8h2a.8.8 0 0 1 .8.8v1.2"/><path d="M4.6 4.6l.6 8a.9.9 0 0 0 .9.8h3.8a.9.9 0 0 0 .9-.8l.6-8"/></svg>'
const ICON_REFRESH =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.2 8a5.2 5.2 0 1 1-1.5-3.7"/><path d="M13.4 2.2v2.6h-2.6"/></svg>'
const ICON_MKDIR =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12.4V3.9a.9.9 0 0 1 .9-.9h2.9l1.4 1.6h5.9a.9.9 0 0 1 .9.9v6.9a.9.9 0 0 1-.9.9H2.9a.9.9 0 0 1-.9-.9z"/><path d="M8 6.6v3.6"/><path d="M6.2 8.4h3.6"/></svg>'
const ICON_ARROW_RIGHT =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.4 8h9"/><path d="M9.2 4.8L12.4 8l-3.2 3.2"/></svg>'
const ICON_ARROW_LEFT =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.6 8h-9"/><path d="M6.8 4.8L3.6 8l3.2 3.2"/></svg>'
const ICON_ARROW_DOWN =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.4v9"/><path d="M4.8 9.2L8 12.4l3.2-3.2"/></svg>'
/*
 * 「高级」折叠区的展开图标：**逐字对齐宿主 `dsh-client-ui-primitives` 的
 * `IconChevronRightOutlineRegular` / `IconChevronDownOutlineRegular`**（viewBox 16、
 * `stroke-width: 1`、`stroke: currentColor`、无 `linecap/linejoin`、默认 14px）。
 * 官方在 provider 卡片的「自定义设置」上就是这一对：**收起 = 右尖括号、展开 = 下尖括号**。
 *
 * 本包其余 16 网格图标走 1.5 / 1.6 线宽 + 圆头（那是面板自己的语言），这里刻意不套用——
 * 用户的原话是「展开图标和 dsh 官方的图标保持一致」，而 disclosure 的图标是**宿主的**语言。
 * 判据钉在 `test/ssh-dialog-shell.test.ts`（路径逐字比对），改动前先回头对宿主那份。
 */
const ICON_CHEVRON_RIGHT =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><path d="M6 12L9.29289 8.70711C9.68342 8.31658 9.68342 7.68342 9.29289 7.29289L6 4"/></svg>'
const ICON_CHEVRON_DOWN =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><path d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6"/></svg>'
const ICON_SERVER =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.4" y="3.2" width="11.2" height="4" rx="1.2"/><rect x="2.4" y="8.8" width="11.2" height="4" rx="1.2"/><path d="M5 5.2h.01"/><path d="M5 10.8h.01"/></svg>'
// 状态 / 提示
const ICON_WARN =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.6l5.8 10.4H2.2z"/><path d="M8 6.4v3.2"/><path d="M8 11.6h.01"/></svg>'
const ICON_INFO =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.6"/><path d="M8 7.2v3.6"/><path d="M8 5.1h.01"/></svg>'
const ICON_STOP =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.6"/><path d="M6 6l4 4"/><path d="M10 6l-4 4"/></svg>'
const ICON_POWER =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.8v5"/><path d="M11.6 4.6a5.2 5.2 0 1 1-7.2 0"/></svg>'
const ICON_KEY =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5.6" cy="6" r="2.8"/><path d="M7.8 7.9l5.4 5.4"/><path d="M10.6 10.7l1.2-1.2"/></svg>'

let sessionsService = null
let socket = null
let modalEl = null
let statusChipEl = null

/**
 * 状态胶囊当前「讲的是哪个标签」：sid，或 null（面板级 / 宿主级消息，不属于任何标签）。
 * 切标签 / 关标签后拿它跟活动标签比，不一致就用活动标签自己记下的状态重算——
 * 否则失败标签的错误会一直挂在头上（见 status-line.js 的文件头）。
 */
let statusSid = null

/**
 * 官方凭据引用的**浏览器侧命名空间**（`ctx.remote.credentials`）。
 *
 * 「记住密码」要落到官方凭据存储，而不是把明文写进设置文件——配置持引用、值归存储，
 * 这既是 SecureCRT「命名凭据集按标题引用」那一派，也正是 DSH 自己设置卡片的做法
 * （`describe` / `set` / `unset`，值**单向写入、没有任何读路径**）。
 *
 * 可选：老宿主没有 `remote` 时保持 null，对话框那一行会禁用按钮并说明原因。
 */
let credentialsRemote = null
let statusEl = null
let statusDotEl = null
let tabbarEl = null
/** 标签栏溢出时才出现的「⋯」标签列表入口（0.23.0）。 */
let tabMoreEl = null
let connbarEl = null
let connDotEl = null
let connTargetEl = null
let connBadgeEl = null
/** 跳板机徽标：只在 spec.jump 存在时显示（连的是哪台 bastion 不该靠记）。 */
let connJumpBadgeEl = null
let connActionsEl = null
let bodyEl = null
/** 终端区 + 右侧挂载位的横向容器（openModal 建立；ttyPanel.mountPane 往这里插 pane）。 */
let workEl = null
let searchInputEl = null
let bodyOverlayEl = null
let intentionalClose = false
let resizeObserver = null
/** 最小化状态：弹窗隐藏但会话保活，由右下角悬浮条（dock）恢复。 */
let minimized = false
let dockEl = null
let dockCountEl = null
let dockStatusEl = null
let dockDotEl = null
let dockActivityTimer = null
/** 断线自动重连：指数退避（1s 起步、封顶 5s），面板开着就一直尝试。 */
let reconnectTimer = null
let reconnectDelay = 1000
/** 标签列表持久化（sessionStorage）：页面刷新后按 sid 重连宿主保活的会话。 */
const PERSIST_KEY = 'dsh-tty:tabs'

/** sid → 标签页 */
const tabs = new Map()
/**
 * 嵌入式终端（0.15.0）：其他插件（如 dsh-docker）经 ttyTerminal.mount 把终端挂到
 * 自己的面板里。它们与标签共用同一条 WebSocket 与会话表，但**不进标签栏、不写
 * sessionStorage、也不随 tty 面板关闭而销毁**——这里单独记 sid，便于廉价判断
 * 「还有没有嵌入会话在跑」（决定关面板时要不要留连接）。
 */
const embeddedSids = new Set()
const hasEmbedded = () => embeddedSids.size > 0
/** 连接尚未就绪时挂起的创建帧（嵌入式终端可能在 socket 打开前就挂载）。 */
const pendingSpawns = new Set()
let activeSid = null
let tabCounter = 0
let connecting = false
/** 「+」新建菜单与 SSH 连接对话框（挂在 document.body 的浮层）。 */
let addMenuEl = null
/* ---------- AI 辅助「失败即解释」（0.24.0） ---------- */
/**
 * 配置开关（/api/dsh-tty/config 的 assistEnabled，**默认关**）。
 *
 * 关掉时连徽标都不摆：宿主侧也会拒 `/api/dsh-tty/assist`（两道闸），但界面这一侧
 * 不该出现一个点了只会报错的入口。
 */
let assistEnabledCache = false
/**
 * 待处理的失败徽标：sid → { exitCode, at, dismissed }。
 *
 * 刻意**不做成 tab 字段**：`tabs.set` 有 5 处（本地/SSH/attach/agent 标签/嵌入），
 * 每处补一个字段就多 5 个漏掉的点；徽标本身也只是「这个 sid 上最近一次失败」。
 */
const assistHints = new Map()
/** 已打开的答案浮层（挂在 document.body，皮肤复用 .tt_addMenu）。 */
let assistMenuEl = null
/** 浮层对应的 sid：切标签/关标签时据此收起，避免答案挂到另一个终端上。 */
let assistMenuSid = null
/** 在途请求的 AbortController：关浮层即取消，迟到的答案不许盖到新内容上。 */
let assistAbort = null
/** 徽标 DOM（每个面板一枚；`.tt_body` 右下角）。 */
let assistBadgeEl = null
/** 浮层的锚点（就是徽标本身）：内容变化后高度会变，每次重渲染都要重新定位。 */
let assistMenuAnchor = null
/** 标签列表弹层（挂在 document.body，皮肤复用 .tt_addMenu）。 */
let tabListMenuEl = null
let sshDialogEl = null
/** SSH 连接簿缓存：/api/dsh-tty/config 的 sshHosts（设置卡片保存后同步）。 */
let sshHostsCache = []
/* ---------- 服务器状态条（0.17.0） ---------- */
/** 配置开关（/api/dsh-tty/config 的 statsEnabled；关掉后整条收起且不发订阅）。 */
let statsEnabledCache = true
/** 状态条 DOM（每个面板一条，跟随活动标签；挂在 .tt_body 里、终端容器之前）。 */
let statsBarEl = null
/* ---------- 退出提示条（D96 / issue #7①②） ---------- */
/**
 * 退出提示条 DOM（与状态条同级、同机制：绝对定位在 .tt_body 顶部，显隐只把 .tt_term
 * 的 top 往下推）。它取代了原来那层**铺满整个终端区**的退出遮罩——那层把输出挡住了
 * （用户上报「AI 打开的终端跑出来的结果看不清」，还得去 F12 里把 `.tt_overlay` 藏掉）。
 */
let exitBarEl = null
/** 退出提示条的数据签名：同一条不重复重画（重建会丢掉刚聚焦的按钮）。 */
let exitBarRenderKey = ''
/* ---------- 关面板二次确认（issue #8） ---------- */
/**
 * 确认层 DOM（每个面板最多一个）。判据是「这一下会结束几条活会话」，不是「开了几个
 * 标签」——见 client-src/close-guard.js 的文件头。
 */
let confirmEl = null
/** 显示确认层之前那个获得焦点的元素（关掉后还给它）。 */
let confirmReturnFocus = null
/** 当前已向宿主订阅的 sid（可见性驱动；null = 没订阅）。 */
let statsSubSid = null
/** 陈旧检测定时器：面板打开期间每秒复查（采集端静默停止时要能自己收起状态条）。 */
let statsStaleTimer = null
/**
 * 状态条条目 DOM 引用（与 statsItemSpecs(t) 同序、等长；null = 还没建 / 已随面板作废）。
 * 条目**只建一次**，之后每次刷新只写真的变了的文本——整条 innerHTML 重写会丢掉 CSS
 * 过渡、把横向滚动位置弹回 0，且任何值位数变化都会推着后面所有条目横移（见 stats-bar.js
 * 文件头：用户报的「定期闪动」）。
 */
let statsItemEls = null
/**
 * 按**机器能力**出现的条目（2026-11-01）：没报过就整格不画（不是显示「无」）。
 * 判据存在会话上（`tab.seenItems`），见帧到达处的注释。
 */
const OPTIONAL_ITEM_KEYS = new Set(['tempC', 'ping', 'swap'])
/**
 * 空间不够时的**让位阶梯**（2026-11-01）：从「最可替代」到「最不可替代」，按这条顺序逐级藏，
 * 一不溢出就停。条宽是有限的，加到 10 项之后 1280px 的面板本来就装不下。
 *
 * 为什么只有**一条**顺序：原先是两条独立阶梯（条目区先让「核心 / 在线」，再轮到右侧那组让
 * 「时钟 → 整组」），每条都「一不溢出就返回」。于是条目区刚好吃满、右侧那组每次都被判溢出而
 * 整组藏掉——加完 Ping / Swap（10 格）之后，完整模式**在任何视口**都看不到负载 / 时钟
 * （面板宽上限就是 1280px），而只有 5 格的极简模式反而看得到。让位该按信息价值排，
 * 不该按 DOM 顺序排。
 *
 * 顺序与理由：
 *   ① `cores`（核心数）——静态的机器事实，明细卡片脚注里还有「16 核 · 平均 63%」；
 *   ② `uptimeSec`（在线时长）——同样是静态信息，`tty_stats` 里还能读到；
 *   ③ `clock`（时钟）——装饰性读数，但它是这一组的另一半；只有连静态项都让完还不够时才收；
 *   ④ `extra`（负载 + 时钟整组）——只作极窄面板的兜底。
 * 活指标（CPU / 内存 / 磁盘 / TCP / Ping / Swap / 网络 / 负载）一律不让——那是状态条存在的理由。
 *
 * ③ 为什么排在 ①② 后面（而不是像原来那样先藏时钟）：阶梯是**前缀序**，前面每一步都会挤掉
 * 后面能用的空间。先藏时钟时实测是这样收场的——时钟只值 ~60px 不够，于是还得接着藏「核心」
 * 「在线」（合计 ~135px），最后明明有空间容下时钟，它却已经被牺牲掉了：既丢了两个静态项、
 * 又没保住用户要的那半组。把它排到静态项之后，同样的空间预算下收场是
 * 「核心 / 在线 让位，负载 + 时钟都在」。
 */
const YIELD_ORDER = ['cores', 'uptimeSec', 'clock', 'extra']
/**
 * 参与让位的**条目**键：从 `YIELD_ORDER` 里剔掉两个非条目档位推出来。
 * 不另写一份列表——两处各写一遍，加一格新指标时迟早会漂（见上面那段理由）。
 */
const YIELD_ITEM_KEYS = YIELD_ORDER.filter((key) => key !== 'clock' && key !== 'extra')
/** 已渲染的数据签名（sid + 帧时间）：同一条数据不重复渲染（1s 陈旧检测也走 applyStatsBar）。 */
let statsRenderKey = null
/** 状态条滚动容器（完整 / 极简两种呈现共用）与两个条目容器。 */
let statsScrollEl = null
let statsFullEl = null
let statsMinEl = null
/** 面板头部（搜索 / 清屏旁边）的「完整 / 极简 / 隐藏」三档循环按钮。 */
let statsToggleEl = null
let statsToggleMode = null
/** 极简模式的三个条目引用（CPU / 内存 / 网络）。 */
let statsMinRefs = null
/**
 * 状态条的呈现（`full` / `minimal` / `off`）：存在 **localStorage**（浏览器本地偏好），
 * 不进 profile 配置——它是即时显示偏好，不该为一个显示形态改配置、也不该跟机器走。
 * `off` 会同时停掉当前标签的 stats 订阅（宿主采集器与远端 channel 一并停）。
 */
const STATS_STYLE_KEY = 'dsh-tty:stats-style'
let statsStyleCache = readStatsStyle()
/**
 * 极简模式的趋势线历史：每个会话最近 60 个采样（1s/帧 ≈ 一分钟）。
 *
 * 为什么在客户端留：宿主每次只发当前帧（没有历史接口），趋势线只能自己攒。会话退出 /
 * 标签关闭即清；面板关闭整表清空（下次打开从零开始，线从左往右长）。
 */
const STATS_HISTORY_LEN = 60
const statsHistory = new Map()
/** 极简条 SVG 渐变 id 的序号：同一文档里多个面板也不能撞 id。 */
let statsSparkGradientSeq = 0
/**
 * 明细仪表盘（2026-10-31）：状态条最右端那颗「▴」展开的悬浮卡片。
 *
 * 三个卡片各管一摊：CPU 每核柱状 / 网络双向曲线 / Top 进程。数据全部来自
 * **已经在推的 stats 帧**（`cpuCores` / `procs` 是帧的可选字段），客户端不额外发起请求；
 * 趋势用本地攒的历史（与极简条同一份 `statsHistory`）。
 */
let statsExpandEl = null
let statsDashEl = null
let statsDashDismiss = null
/** 卡片里的可变节点引用（只建一次，每帧改属性/文本，不重建 DOM）。 */
let statsDashRefs = null
/** 上一次画图表用的签名：同一帧不重复重算路径（1s 陈旧检测也会走到这里）。 */
let statsDashKey = null
/**
 * 进程卡片的排序状态（点列头切换，见 `nextProcSort`）。只存在内存里、不持久化：
 * 这是「临时看一眼」的浮层，用户重新打开时回到 CPU 降序最符合直觉。
 */
let statsDashSort = { ...PROC_SORT_DEFAULT }

function readStatsStyle() {
  try {
    const stored = globalThis.localStorage?.getItem(STATS_STYLE_KEY)
    return stored === 'minimal' || stored === 'off' ? stored : 'full'
  } catch {
    return 'full' // 隐私模式 / 存储被拒：退回完整模式，不抛
  }
}

function writeStatsStyle(style) {
  try {
    globalThis.localStorage?.setItem(STATS_STYLE_KEY, style)
  } catch {
    /* 存不下就只生效这一次：显示形态不是关键数据，不打扰用户 */
  }
}
/**
 * 连接栏按钮注册表（0.13.0）：内置动作（重新打开 / SFTP / 隧道）与第三方插件
 * 经客户端服务 `ttyConnbar` 注册的按钮走**同一条通道**，显示顺序 = 注册顺序。
 * 每次 renderConnbar 按当前标签调用一遍全部工厂，工厂自行决定这次要不要加按钮。
 */
const connbarActions = new Set()

/** 注册一个连接栏按钮工厂；返回注销函数。 */
function registerConnbarAction(factory) {
  connbarActions.add(factory)
  return () => connbarActions.delete(factory)
}

// 内置动作：与第三方扩展同一通道，因此顺序与权限完全一致（插件禁用时全部收起）
registerConnbarAction(({ tab, addAction }) => {
  if (!entryVisible) return
  if (tab.exited) addAction(ICON_RECONNECT, t('btn.reopen'), t('btn.reopenTitle'), () => respawnTab(tab.sid))
})
registerConnbarAction(({ tab, addAction }) => {
  if (!entryVisible) return
  // 归属这个标签：切到别的标签时文件浏览跟着收起（它连的是这个标签的那台主机）
  addAction(ICON_SFTP, 'SFTP', t('btn.sftpTitle'), () => openSftpBrowser(tab.spawnSpec, tab.sid))
})
registerConnbarAction(({ bookName, addAction }) => {
  if (!entryVisible) return
  const count = bookName !== '' ? tunnelCountFor(bookName) : 0
  if (count > 0) {
    // 该连接有启用隧道：常驻按钮（带数量），一眼可见、可点开看实时状态
    addAction(ICON_TUNNEL, t('btn.tunnels', { count }), t('btn.tunnelsTitle'), (event) => openTunnelPopover(event.currentTarget, bookName))
  }
  /*
   * 「⋯」不在这里注册：它是动作区的溢出入口，恒排最后（见 renderConnbar 末尾）。放进注册通道
   * 会按注册顺序落在第三方动作（如 dsh-docker 的「容器」）左边，而那正是它不该在的位置。
   */
})

function setStatus(text, state) {
  if (statusEl === null) return
  /*
   * 胶囊只放**第一句**，完整说明进 tooltip：宿主那句「会话数已达上限（4）——每个窗口的每个
   * 标签各占一个名额：关闭不用的窗口/标签，或在设置卡片调大「并发会话上限」」有六十多字，
   * 即使有 max-width + 省略号也会把标签条吃掉三分之一（实测截图里活动标签被挤到只剩半个）。
   * 本仓的状态文案用 `——` 分隔「结论」与「解释」，所以按它切一刀就够。
   */
  statusEl.textContent = text.split('——')[0]
  statusEl.title = text
  statusDotEl.dataset.state = state
  // 单行头部常态不占位：state=connected 时收起状态块，异常/瞬时消息才点亮
  if (statusChipEl !== null) statusChipEl.style.display = state === 'connected' ? 'none' : ''
  // 最小化时用户只看得到侧边栏入口徽标 / 兜底悬浮条，状态同步到那里
  if (dockStatusEl !== null) dockStatusEl.textContent = text
  if (dockDotEl !== null) dockDotEl.dataset.state = state
  const badgeDot = document.querySelector('[data-dsh-tty-entry] .tt_sidebarBadgeDot')
  if (badgeDot !== null) badgeDot.dataset.state = state
}

/**
 * 标签级状态：把原文记在这个标签自己身上，并且**只在它是活动标签时**才占用胶囊。
 *
 * 记下来是为了「切走再切回来」能还原同一条消息（SSH 失败原因、退出码都在里面），
 * 而不是退成一句泛泛的兜底文案；后台标签的事件只记不显示，免得它在别的主机上
 * 顶掉你正看着的那个会话的状态（见 status-line.js 的 eventOwnsStatus）。
 *
 * @param sid 这条消息属于哪个标签；宿主级消息（没有 sid）传 undefined/null。
 */
function setTabStatus(sid, text, state) {
  const owner = typeof sid === 'string' && sid !== '' ? sid : null
  if (owner !== null) {
    const tab = tabs.get(owner)
    if (tab !== undefined) {
      tab.statusText = text
      tab.statusState = state
    }
  }
  // 归属判定用归一化后的 owner（null = 宿主级），别再用原始 sid：
  // 同一个函数里两套「空值」口径容易在后续改动里分叉
  if (!eventOwnsStatus(owner, activeSid)) return
  statusSid = owner
  setStatus(text, state)
}

/** 面板级 / 宿主级状态（WebSocket 连接中、断开重连……）：不属于任何标签。 */
function setPanelStatus(text, state) {
  statusSid = null
  setStatus(text, state)
}

/**
 * 活动标签变了（切换 / 关闭 / 恢复）之后重算胶囊。
 *
 * 这是「窗口关了，错误迟迟不消失」的修复点：只在归属 ≠ 活动标签时才动，
 * 免得盖掉刚写进去的瞬时消息（传输进度之类）。
 */
function syncStatusToActiveTab() {
  if (!needsStatusResync(statusSid, activeSid)) return
  const tab = activeSid === null ? undefined : tabs.get(activeSid)
  statusSid = tab === undefined ? null : activeSid
  const next = statusForTab(tab, t)
  setStatus(next.text, next.state)
}

function sendFrame(msg) {
  if (socket !== null && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(msg))
  }
}

/* ============================ 服务器状态条（0.17.0） ============================ */

/**
 * 建状态条条目（每面板一次，DOM 结构与 statsItemSpecs(t) 一一对应）。
 *
 * 为什么不让每次 stats 帧重建 HTML（D49）：整条 `innerHTML` 重写会（a）丢掉
 * `.tt_statsMeterFill` 的宽度过渡——元素每秒被重建，过渡永远没机会跑；（b）把横向
 * 滚动位置弹回 0（窄窗口下 0.19.0 的 D33 允许横滚着看右侧条目）；（c）任何值的位数
 * 变化都会把后面所有条目推着横移。第 (c) 条就是用户报的「状态条定期闪动」。
 * 这里的固定槽位（`min-width: Nch`，值右对齐）配上「只写变化过的文本」，
 * 让「CPU 5% → 12%」「TCP 36 → 1024」都不再改变任何条目的几何。
 */
/**
 * 头部按钮的点击：**完整 → 极简 → 隐藏 → 完整**。
 *
 * 隐藏是本地偏好（localStorage），同时停掉当前标签的 stats 订阅——宿主采集器与远端
 * exec channel 一并停，不是只把条藏起来还在后台采。再点回完整/极简会重新订阅。
 */
function onStatsToggleClick() {
  statsStyleCache = nextStatsStyle(statsStyleCache)
  writeStatsStyle(statsStyleCache)
  // 切模式时强制重画一次：`applyStatsBar` 的数据签名没变（同一帧），不重置就只换了显隐、
  // 极简条会停在上一次刷新（<1s）的值上
  statsRenderKey = null
  // 切呈现会换掉条目 DOM（完整 ↔ 极简），旧 anchor 即将不可见：卡片先收
  hideStatsTip()
  applyStatsBar()
  // 「显示 ↔ 隐藏」改变订阅；「完整 ↔ 极简」改变条高（24 ↔ 36px）——两件事都得跟
  syncStatsSubscription()
  refitActiveTab()
}

/**
 * 保证状态条外壳（滚动容器 + 切换按钮）在：面板刚建时模板里有；隐藏时为了省 DOM
 * 会被整块清空，下次显示要重建——**重建的是外壳**，条目容器由 buildStatsBarDom 补。
 */
function ensureStatsBarShell() {
  if (statsBarEl === null) return false
  if (statsScrollEl !== null && statsBarEl.contains(statsScrollEl)) return true
  statsBarEl.textContent = ''
  statsScrollEl = document.createElement('div')
  statsScrollEl.className = 'tt_statsScroll'
  bindStatsScrollEvents(statsScrollEl)
  statsBarEl.appendChild(statsScrollEl)
  /*
   * 展开按钮**不随条目滚动**：它挂在滚动区外面、条的最右端。放里面会被长服务器名
   * 一类的条目挤出可视区（用户就再也点不到了）。
   */
  statsExpandEl = document.createElement('button')
  statsExpandEl.type = 'button'
  statsExpandEl.className = 'tt_statsExpand'
  statsExpandEl.dataset.act = 'stats-expand'
  statsExpandEl.addEventListener('click', onStatsExpandClick)
  statsBarEl.appendChild(statsExpandEl)
  /*
   * 图标 / tooltip / aria 一律走同一个入口：外壳被重建时（隐藏后重新显示）仪表盘可能
   * 还开着，这时按钮必须画成「收起」而不是回到默认的 ▴ ——否则箭头与实际状态脱节。
   */
  applyStatsExpandState(statsDashEl !== null)
  statsFullEl = null
  statsMinEl = null
  statsMinRefs = null
  return true
}

/**
 * 悬浮提示的事件挂在**滚动容器**上（委托，不逐个绑条目）：条目在完整 / 极简两种呈现里
 * 各建各的，逐个绑会随重建漏绑。
 *
 * 要绑两次的原因：模板里**已经带**一颗 `.tt_statsScroll`（面板打开时直接 query 出来复用），
 * `ensureStatsBarShell` 只在「那条不在文档里」时才重建另一颗——两处都得绑，否则常见路径
 * （模板那颗）上永远收不到 pointerover。元素随面板 / 外壳一起销毁，不需要解绑。
 */
function bindStatsScrollEvents(el) {
  if (el === null) return
  el.addEventListener('pointerover', onStatsPointerOver)
  el.addEventListener('pointerout', onStatsPointerOut)
  el.addEventListener('pointerdown', hideStatsTip)
  el.addEventListener('scroll', hideStatsTip, { passive: true })
}

/** 条目 DOM 全没了（隐藏 / 兜底清空）之后，所有引用一起作废，避免往游离节点上写。 */
function forgetStatsDom() {
  statsScrollEl = null
  statsFullEl = null
  statsMinEl = null
  statsMinRefs = null
  statsExpandEl = null
  // 右侧那组「负载 / 时钟」随条一起销毁：引用与定时器都作废
  statsExtraEl = null
  statsExtraRefs = null
  stopStatsClockTimer()
  // 仪表盘 / 悬浮提示挂在 body 上、锚在状态条上：条没了（面板关闭 / 隐藏）必须跟着收
  closeStatsDash()
  hideStatsTip()
  discardStatsItems()
}

function buildStatsBarDom() {
  const refs = []
  if (!ensureStatsBarShell()) return refs
  if (statsFullEl === null) {
    statsFullEl = document.createElement('div')
    statsFullEl.className = 'tt_statsFull'
    statsScrollEl.appendChild(statsFullEl)
  }
  const fragment = document.createDocumentFragment()
  for (const spec of statsItemSpecs(t)) {
    const item = document.createElement('span')
    item.className = 'tt_statsItem'
    const label = document.createElement('span')
    label.className = 'tt_statsLabel'
    label.textContent = spec.label
    item.appendChild(label)
    let meter = null
    let fill = null
    // 有迷你进度条的条目：CPU（纯百分比）与 内存/磁盘（百分比 + 已用/总量合并项）
    if (spec.kind === 'pct' || spec.kind === 'pctpair') {
      meter = document.createElement('span')
      meter.className = 'tt_statsMeter'
      fill = document.createElement('span')
      fill.className = 'tt_statsMeterFill'
      meter.appendChild(fill)
      item.appendChild(meter)
    }
    const value = document.createElement('span')
    value.className = 'tt_statsValue'
    item.appendChild(value)
    fragment.appendChild(item)
    // slot 先记 null（而不是 spec.slot）：网络条的槽位随「有没有速率」变（0 / 23），
    // 首帧必须按实际值设一次，不能想当然套用 spec 里的默认值
    refs.push({ key: spec.key, item, value, meter, fill, slot: null })
  }
  statsFullEl.appendChild(fragment)
  buildStatsMinimalDom()
  return refs
}

/**
 * 极简模式的 DOM（CPU / 内存 / 网络三项）：小标签 + sparkline + 大数字。
 *
 * 结构与完整模式一样**只建一次**：每帧只改 path 的 `d`、值文本与档位属性；
 * 重建会让趋势线整条闪一下（与 D49 那条「innerHTML 每秒重建」同型）。
 */
function buildStatsMinimalDom() {
  if (statsScrollEl === null || statsMinEl !== null) return
  statsMinEl = document.createElement('div')
  statsMinEl.className = 'tt_statsMin'
  const makeItem = (labelText, kind, options = {}) => {
    const item = document.createElement('span')
    item.className = 'tt_statsMinItem'
    item.dataset.kind = kind
    const label = document.createElement('span')
    label.className = 'tt_statsMinLabel'
    label.textContent = labelText
    item.appendChild(label)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('class', 'tt_statsSpark')
    svg.setAttribute('viewBox', '0 0 100 16')
    svg.setAttribute('preserveAspectRatio', 'none')
    svg.setAttribute('aria-hidden', 'true')
    /*
     * 填充面用 SVG 渐变（`currentColor` → 透明）：CSS 的 mask/gradient 作用在 SVG 子元素上
     * 各家引擎支持不一致（实测 Chromium 里 mask-image 被忽略，面积变成一块实色块），
     * 而 stop-color=currentColor 会取 SVG 自己的 color（由 CSS 按档位给），换主题也跟着走。
     */
    const gradientId = 'tt-spark-fade-' + String(++statsSparkGradientSeq)
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
    const gradient = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient')
    gradient.setAttribute('id', gradientId)
    /*
     * `userSpaceOnUse` + y2=16（= viewBox 高）：渐变锚在**图表高度**上，不锚在路径包围盒上。
     * 差别在「一条几乎水平的线」上尤其明显：包围盒只有 2~3 个单位高时，objectBoundingBox
     * 会把 .30 那一档压成一整条实色带（内存 86% 看着就像一根进度条）；锚在行高上，
     * 填充从线往下逐渐淡出，才读得出「面积」而不是「色块」。
     */
    gradient.setAttribute('gradientUnits', 'userSpaceOnUse')
    gradient.setAttribute('x1', '0')
    gradient.setAttribute('y1', '0')
    gradient.setAttribute('x2', '0')
    gradient.setAttribute('y2', '16')
    // 中段留一档 .14：CPU/网络常年在半高处，只靠首档会淡到看不见
    const stops = [['0', '.30'], ['0.55', '.14'], ['1', '0']]

    for (const [offset, opacity] of stops) {
      const stop = document.createElementNS('http://www.w3.org/2000/svg', 'stop')
      stop.setAttribute('offset', offset)
      stop.setAttribute('stop-color', 'currentColor')
      stop.setAttribute('stop-opacity', opacity)
      gradient.appendChild(stop)
    }
    defs.appendChild(gradient)
    /*
     * 第二条渐变：**横向**的「时间流向」（左暗右亮），只给折线用。
     * 只用不透明度阶梯、色相交给 `currentColor`——越线转橙/红时线、面积、光晕一起变色，
     * 不必再维护第二套色值（与明细仪表盘同一套做法，见 `dashFlowGradient`）。
     */
    const flowId = 'tt-spark-flow-' + String(++statsSparkGradientSeq)
    const flow = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient')
    flow.setAttribute('id', flowId)
    flow.setAttribute('gradientUnits', 'userSpaceOnUse')
    flow.setAttribute('x1', '0')
    flow.setAttribute('y1', '0')
    flow.setAttribute('x2', '100')
    flow.setAttribute('y2', '0')
    for (const [offset, opacity] of [['0', '.38'], ['0.55', '.78'], ['1', '1']]) {
      const stop = document.createElementNS('http://www.w3.org/2000/svg', 'stop')
      stop.setAttribute('offset', offset)
      stop.setAttribute('stop-color', 'currentColor')
      stop.setAttribute('stop-opacity', opacity)
      flow.appendChild(stop)
    }
    defs.appendChild(flow)
    svg.appendChild(defs)
    // 先画填充面、再画折线：面在下面不盖线（极简条的「有体积」主要来自这块面积）
    const area = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    area.setAttribute('class', 'tt_statsSparkArea')
    area.setAttribute('fill', 'url(#' + gradientId + ')')
    svg.appendChild(area)
    /*
     * 80% 警戒线：只有 0~100 的两项（CPU / 内存）画——网络那条是字节速率、纵轴随量程走，
     * 「80%」在它上面没有含义。虚线压得很淡，16px 高的缩略线里它只是「天花板」的暗示。
     */
    if (options.limit === true) {
      const y = String(Number((16 * (1 - STATS_WARN_LIMIT / 100)).toFixed(2)))
      const limit = document.createElementNS('http://www.w3.org/2000/svg', 'line')
      limit.setAttribute('class', 'tt_statsSparkLimit')
      limit.setAttribute('x1', '0')
      limit.setAttribute('y1', y)
      limit.setAttribute('x2', '100')
      limit.setAttribute('y2', y)
      svg.appendChild(limit)
    }
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('class', 'tt_statsSparkLine')
    path.setAttribute('stroke', 'url(#' + flowId + ')')
    path.setAttribute('vector-effect', 'non-scaling-stroke')
    svg.appendChild(path)
    item.appendChild(svg)
    const value = document.createElement('span')
    value.className = 'tt_statsMinValue'
    item.appendChild(value)
    statsMinEl.appendChild(item)
    return { item, area, path, value }
  }
  /**
   * 纯文本格子（无趋势线）：Ping 与 Swap 在极简条里也是「标签 + 一个值」——
   * 它们没有「这一分钟在涨还是在抖」这层信息（Ping 的抖动在悬停卡片的峰值里，
   * Swap 是单调量），再画一条 112px 的线只是白占宽度。
   */
  const makeTextItem = (labelText, kind) => {
    const item = document.createElement('span')
    item.className = 'tt_statsMinItem'
    item.dataset.kind = kind
    const label = document.createElement('span')
    label.className = 'tt_statsMinLabel'
    label.textContent = labelText
    item.appendChild(label)
    const value = document.createElement('span')
    value.className = 'tt_statsMinValue tt_statsMinText'
    item.appendChild(value)
    statsMinEl.appendChild(item)
    return { item, value }
  }
  const cpu = makeItem('CPU', 'cpu', { limit: true })
  const mem = makeItem(t('meta.mem'), 'mem', { limit: true })
  const net = makeItem(t('meta.net'), 'net')
  const ping = makeTextItem('Ping', 'ping')
  const swap = makeTextItem('Swap', 'swap')
  ping.item.hidden = true
  swap.item.hidden = true
  // 网络的值是「↓下行 ↑上行」两段，分开着色（下行走强调色、上行走成功色）
  net.value.textContent = ''
  const down = document.createElement('span')
  down.className = 'tt_statsMinDown'
  const up = document.createElement('span')
  up.className = 'tt_statsMinUp'
  // 两个方向都没有数据时（macOS 本地 / 采集失败）显示「无」，而不是光秃秃的「↓ ↑」
  const none = document.createElement('span')
  none.className = 'tt_statsMinNone'
  none.hidden = true
  net.value.appendChild(down)
  net.value.appendChild(document.createTextNode(' '))
  net.value.appendChild(up)
  net.value.appendChild(none)
  statsMinRefs = { cpu, mem, net, down, up, none, ping, swap }
  statsScrollEl.appendChild(statsMinEl)
}

/** 历史里的一帧（趋势线要用的四个字段 + 悬浮卡片算峰值的三项；`null` = 这一帧没有该数据）。 */
function pushStatsHistory(sid, stats) {
  if (typeof sid !== 'string' || sid === '') return
  const sample = {
    cpuPct: statsNum(stats, 'cpuPct'),
    memPct: statsNum(stats, 'memPct'),
    rxRate: statsNum(stats, 'rxRate'),
    txRate: statsNum(stats, 'txRate'),
    // 2026-11-01 起悬浮卡片要报「近 1 分钟峰值」，所以要额外留三项；趋势线不读它们，
    // 60 个样本 × 3 个数字，内存代价可以忽略
    diskPct: statsNum(stats, 'diskPct'),
    tcpConns: statsNum(stats, 'tcpConns'),
    tempC: statsNum(stats, 'tempC'),
    // 悬停卡片的「峰值」：Ping 要看**最差**的一次（抖动才是终端最难用的状态）
    pingMs: statsNum(stats, 'pingMs'),
  }
  const list = statsHistory.get(sid) ?? []
  list.push(sample)
  if (list.length > STATS_HISTORY_LEN) list.splice(0, list.length - STATS_HISTORY_LEN)
  statsHistory.set(sid, list)
}

/** 极简条的每帧刷新：三张趋势线 + 三个大数字。路径没变就不写 `d`（避免无谓的重绘）。 */
function updateStatsMinimal() {
  if (statsMinRefs === null) return
  const tab = activeTab()
  const raw = tab !== undefined ? tab.stats : null
  const stats = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const history = tab !== undefined ? statsHistory.get(tab.sid) ?? [] : []
  const pctText = (value) => (value === null ? t('list.none') : Math.round(value) + '%')
  const cpu = statsNum(stats, 'cpuPct')
  const mem = statsNum(stats, 'memPct')
  const setPath = (ref, values, options) => {
    const line = sparklinePath(values, 100, 16, options)
    const area = sparklineArea(values, 100, 16, options)
    if (ref.path.getAttribute('d') !== line) ref.path.setAttribute('d', line)
    if (ref.area.getAttribute('d') !== area) ref.area.setAttribute('d', area)
  }
  setPath(statsMinRefs.cpu, history.map((sample) => sample.cpuPct), { min: 0, max: 100 })
  setPath(statsMinRefs.mem, history.map((sample) => sample.memPct), { min: 0, max: 100 })
  const netSeries = history.map((sample) => {
    const values = [sample.rxRate, sample.txRate].filter((value) => value !== null)
    return values.length === 0 ? null : Math.max(...values)
  })
  const peak = netSeries.reduce((max, value) => (value !== null && value > max ? value : max), 0)
  /*
   * 网络那条用**平方根刻度**，不是对数（2026-11-01，用户报「这个小的网络图是不是有问题，
   * 数据没变化」）。对数在 16 单位高的缩略图上把整段压成贴顶的一条平线：量程由
   * `netScaleCeiling` 的 ×4 阶梯给出（峰值 163 KB/s → 量程 256 KB/s），而
   * `58K ↔ 163K` 只映射到 1.9 ↔ 0.6 单位——不足 2px 的起伏，看上去就是「没数据」。
   * 平方根在同一个量程下给出 8.4 ↔ 3.2 单位（≈5px 起伏），既保住了同量级内的波动，
   * 又不会像线性那样把一次突发以外的部分全压到底——与明细仪表盘的网络图同一个刻度选择，
   * 理由与实测数字见 `test/stats-bar.test.ts` 里那条 power=0.5 的用例。
   */
  setPath(statsMinRefs.net, netSeries, { min: 0, max: netScaleCeiling(peak), power: 0.5 })
  const setText = (ref, text) => {
    if (ref.value.textContent !== text) ref.value.textContent = text
  }
  setText(statsMinRefs.cpu, pctText(cpu))
  setText(statsMinRefs.mem, pctText(mem))
  // 档位只影响配色（内存 82% 黄、≥90 红；CPU 同理，与完整模式的阈值同一份 statsLevel）
  const level = (value) => statsLevel(value)
  const setLevel = (ref, value) => {
    const next = level(value)
    if (next === '') {
      if (ref.item.hasAttribute('data-level')) ref.item.removeAttribute('data-level')
    } else if (ref.item.getAttribute('data-level') !== next) {
      ref.item.setAttribute('data-level', next)
    }
  }
  setLevel(statsMinRefs.cpu, cpu)
  setLevel(statsMinRefs.mem, mem)
  const rx = statsNum(stats, 'rxRate')
  const tx = statsNum(stats, 'txRate')
  const hasRates = rx !== null || tx !== null
  statsMinRefs.down.hidden = !hasRates
  statsMinRefs.up.hidden = !hasRates
  statsMinRefs.none.hidden = hasRates
  if (hasRates) {
    if (statsMinRefs.down.textContent !== '↓' + statsRateCompact(rx)) statsMinRefs.down.textContent = '↓' + statsRateCompact(rx)
    if (statsMinRefs.up.textContent !== '↑' + statsRateCompact(tx)) statsMinRefs.up.textContent = '↑' + statsRateCompact(tx)
  } else {
    if (statsMinRefs.none.textContent !== t('list.none')) statsMinRefs.none.textContent = t('list.none')
  }
  /*
   * Ping / Swap：与完整条同一套「按机器能力出现」的判据（`seenItems`）与同一套取值
   * （Ping 取整毫秒 + 手感档位；Swap 是「已用/总量」）。极简条只是少了趋势线。
   */
  const pingRef = statsMinRefs.ping
  const ping = statsNum(stats, 'pingMs')
  const pingShown = tab !== undefined && tab.seenItems !== undefined && tab.seenItems.ping === true
  if (pingRef.item.hidden === pingShown) pingRef.item.hidden = !pingShown
  if (pingShown) {
    const text = ping === null ? t('list.none') : Math.round(ping) + 'ms'
    if (pingRef.value.textContent !== text) pingRef.value.textContent = text
    const tone = ping === null ? '' : ping < 120 ? 'ok' : ping < 300 ? 'warn' : 'danger'
    if ((pingRef.value.dataset.level ?? '') !== tone) {
      if (tone === '') delete pingRef.value.dataset.level
      else pingRef.value.dataset.level = tone
    }
  }
  const swapRef = statsMinRefs.swap
  const swapShown = tab !== undefined && tab.seenItems !== undefined && tab.seenItems.swap === true
  if (swapRef.item.hidden === swapShown) swapRef.item.hidden = !swapShown
  if (swapShown) {
    const text = statsPair(statsNum(stats, 'swapUsed'), statsNum(stats, 'swapTotal'), t)
    if (swapRef.value.textContent !== text) swapRef.value.textContent = text
  }
}

/* ---------------- 状态条右侧的「负载 / 时钟」（2026-11-01） ---------------- */

/**
 * 条的最右边、▾ 左边的固定一格：**1 分钟负载 + 本地时钟**。
 *
 * 为什么挂在滚动区**外面**：条目区回答的是「这台机器有什么」，负载也属于同一类信息，但它不该
 * 被挤走——放进滚动区，条一窄就滚没了；放外面就一直在。代价是它占固定宽度，所以窄面板下按时钟 →
 * 负载的顺序让位（见 CSS 的 `@container`）。
 *
 * 时钟走自己的 1s 定时器、**不挂 stats 帧**：宿主采样慢的时候（SSH 上 4s 一帧）挂在帧上的时钟
 * 会每 4 秒跳 4 下。
 */
let statsExtraEl = null
let statsExtraRefs = null
let statsClockTimer = null

function ensureStatsExtra() {
  if (statsBarEl === null) return
  if (statsExtraEl !== null && statsExtraEl.isConnected) return
  const group = document.createElement('div')
  group.className = 'tt_statsExtra'
  const load = document.createElement('span')
  load.className = 'tt_statsExtraItem tt_statsLoad'
  load.hidden = true
  const loadLabel = document.createElement('span')
  loadLabel.className = 'tt_statsExtraLabel'
  loadLabel.textContent = t('meta.load')
  const loadValue = document.createElement('span')
  loadValue.className = 'tt_statsExtraValue'
  load.appendChild(loadLabel)
  load.appendChild(loadValue)
  const clock = document.createElement('span')
  clock.className = 'tt_statsExtraItem tt_statsClock'
  group.appendChild(load)
  group.appendChild(clock)
  /*
   * 插在 ▾ **前面**：那颗按钮固定在条的最右端（不随条目滚动），这一组挨着它——
   * 平时看上去是「…… 网络 ↓1.2M ↑300K │ 负载 0.15 │ 10:45:23  ▾」。
   */
  if (statsExpandEl !== null && statsExpandEl.parentNode === statsBarEl) statsBarEl.insertBefore(group, statsExpandEl)
  else statsBarEl.appendChild(group)
  statsExtraEl = group
  statsExtraRefs = { load, loadValue, clock }
}

/** 每帧写一次：负载缺失时整格隐藏（Windows 本地没有 loadavg，不显示 0.00）。 */
function updateStatsExtra(tab) {
  ensureStatsExtra()
  if (statsExtraRefs === null) return
  const stats = tab !== undefined && tab.stats !== null && typeof tab.stats === 'object' && !Array.isArray(tab.stats) ? tab.stats : null
  const load1 = stats === null ? null : statsNum(stats, 'load1')
  const text = load1 === null ? '' : load1.toFixed(2)
  if (statsExtraRefs.loadValue.textContent !== text) statsExtraRefs.loadValue.textContent = text
  const loadHidden = load1 === null
  if (statsExtraRefs.load.hidden !== loadHidden) statsExtraRefs.load.hidden = loadHidden
  const now = clockText(new Date())
  if (statsExtraRefs.clock.textContent !== now) statsExtraRefs.clock.textContent = now
  // 写完才让位：让位判据读的是真实布局，必须在负载 / 时钟的文本都落进去之后
  fitStatsBar()
}

/**
 * 状态条让位：按 `YIELD_ORDER` **一条**阶梯逐级藏，直到条不溢出。
 *
 * 为什么不能只靠横向滚动：溢出时**最后一个值会被切一半**（`↑57.0 KB/`），看上去像坏了；
 * 而状态条是「一眼扫完」的东西，不该要求用户去横滚。
 * 为什么判据是**真实的溢出**而不是算宽度：条目总宽随值变（网络那格有速率才占 23ch，
 * 在线时长会从 `3h2m` 长到 `2w4d7h16m`），同样 1280 宽的面板有时塞得下、有时塞不下。
 * 每帧都从「全显示」重算——窗口变宽 / 切回完整模式要能自动长回来；全部读写都在同一个任务里
 * 完成，浏览器还没 paint，用户看不到中间态。
 * 调用频率是每帧一次（≈1s）外加时钟自己的 1s 复算（见 `tickStatsClock`）。
 */
function fitStatsBar() {
  if (statsScrollEl === null) return
  const overflow = () => statsScrollEl.scrollWidth > statsScrollEl.clientWidth + 1
  const itemRef = (key) => {
    if (statsItemEls === null) return undefined
    return statsItemEls.find((ref) => ref.key === key)
  }
  for (const key of YIELD_ITEM_KEYS) {
    const ref = itemRef(key)
    if (ref !== undefined) ref.item.hidden = false
  }
  if (statsExtraEl !== null && statsExtraRefs !== null) {
    statsExtraEl.hidden = false
    statsExtraRefs.clock.hidden = false
  }
  if (!overflow()) return
  for (const step of YIELD_ORDER) {
    if (step === 'clock') {
      if (statsExtraRefs === null) continue
      statsExtraRefs.clock.hidden = true
    } else if (step === 'extra') {
      if (statsExtraEl === null) continue
      statsExtraEl.hidden = true
    } else {
      const ref = itemRef(step)
      if (ref === undefined) continue
      ref.item.hidden = true
    }
    if (!overflow()) return
  }
}

function tickStatsClock() {
  if (statsExtraRefs === null) return
  const now = clockText(new Date())
  if (statsExtraRefs.clock.textContent !== now) statsExtraRefs.clock.textContent = now
  /*
   * 让位判据**也要在定时器里重算**：stats 帧可能很稀（SSH 上 4s 一帧），只挂在帧上时，
   * 一次瞬时布局（刚切回完整模式、值还没填进去）会把某一级按住不放，而后续没有帧来纠正它。
   * 每秒钟复算一次就能收敛，代价是最多五次布局读取（阶梯每走一级读一次）。
   */
  fitStatsBar()
}

function ensureStatsClockTimer() {
  if (statsClockTimer !== null) return
  statsClockTimer = setInterval(tickStatsClock, 1000)
}

function stopStatsClockTimer() {
  if (statsClockTimer === null) return
  clearInterval(statsClockTimer)
  statsClockTimer = null
}

/* ---------------- 状态条条目的悬浮提示（2026-11-01） ---------------- */

/*
 * 条目的悬停卡片：`当前 / 峰值 / 上下文`（用户提议，参考 FinalShell 的服务器状态浮窗）。
 *
 * 为什么不用原生 `title`：它慢（约 1s）、样式不可控、只放得下一行「CPU: 18%」，而这里要
 * 同时说「现在多少 / 刚才最高多少 / 几核」。所以条目改挂 `aria-label`（至少留下一条文本，
 * 辅助技术读得到；这些格子本身不是交互控件），视觉信息交给这张卡片。
 *
 * 卡片**只建一次**、隐藏走 `hidden`（与状态条条目同一条纪律）：每次悬停重建 DOM 会让
 * 卡片在指针下闪一下，也会把 `data-level` 的配色过渡打断。
 */

/** 悬停多久后出现：太短会在指针横扫状态条时连闪（一格只有几十像素宽），太长像卡住。 */
const STATS_TIP_DELAY_MS = 140

/** 悬浮卡片（挂在 body 上、锚在状态条下沿）。 */
let statsTipEl = null
let statsTipRefs = null
/** 当前展示的条目：键取自 `statsItemSpecs(t)`（极简条映射到同一组键），anchor 用于定位。 */
let statsTipKey = null
let statsTipAnchor = null
/** 延迟显示的定时器：指针横扫状态条时要能取消。 */
let statsTipTimer = null

function statsTipRow() {
  const row = document.createElement('span')
  row.className = 'tt_statsTipRow'
  const label = document.createElement('span')
  label.className = 'tt_statsTipRowLabel'
  const value = document.createElement('span')
  value.className = 'tt_statsTipRowValue'
  row.appendChild(label)
  row.appendChild(value)
  return { row, label, value, cache: { shape: null, parts: [] } }
}

/**
 * 把一个「可能分段着色」的值写进节点：不传分段就是一个整段文本。
 *
 * 分段只在**形状变了**（有没有分段 / 各段的色调）时重建子节点，其余情况只改文本：卡片每秒
 * 都在刷，每帧重建会让那两段箭头在指针下面闪一下。形状记忆挂在调用方传进来的 `cache` 上，
 * 与节点同生命周期。
 */
function paintStatsTipText(el, text, segments, cache) {
  const list = Array.isArray(segments) ? segments : []
  const shape = list.length === 0 ? '' : list.map((part) => part.tone || '').join('|')
  if (cache.shape !== shape) {
    cache.shape = shape
    cache.parts = []
    el.textContent = ''
    for (const part of list) {
      const span = document.createElement('span')
      // 空色调那一段就是分隔符（网络那两段中间的空格），不必多包一层类名
      if (part.tone !== '') span.className = 'tt_statsTipPart tt_statsTipPart--' + part.tone
      el.appendChild(span)
      cache.parts.push(span)
    }
    if (list.length === 0) el.textContent = text
  }
  if (list.length === 0) {
    if (el.textContent !== text) el.textContent = text
    return
  }
  for (let index = 0; index < list.length; index += 1) {
    const span = cache.parts[index]
    if (span.textContent !== list[index].text) span.textContent = list[index].text
  }
}

function ensureStatsTipEl() {
  if (statsTipEl !== null) {
    if (statsTipEl.isConnected) return
    // 被外部移出文档（宿主重渲染 / 手改 DOM）：旧节点连同它的 resize 监听一起扔掉重建，
    // 不能只新建一颗——那样每重建一次就多挂一个 window 监听
    window.removeEventListener('resize', positionStatsTip, false)
    statsTipEl.remove()
    statsTipEl = null
    statsTipRefs = null
  }
  const tip = document.createElement('div')
  tip.className = 'tt_statsTip'
  tip.setAttribute('role', 'tooltip')
  tip.hidden = true
  const head = document.createElement('div')
  head.className = 'tt_statsTipHead'
  const label = document.createElement('span')
  label.className = 'tt_statsTipLabel'
  const value = document.createElement('span')
  value.className = 'tt_statsTipValue'
  head.appendChild(label)
  head.appendChild(value)
  const meta = document.createElement('div')
  meta.className = 'tt_statsTipMeta'
  meta.hidden = true
  const foot = document.createElement('div')
  foot.className = 'tt_statsTipFoot'
  foot.hidden = true
  tip.appendChild(head)
  tip.appendChild(meta)
  tip.appendChild(foot)
  document.body.appendChild(tip)
  statsTipRefs = { label, value, valueCache: { shape: null, parts: [] }, meta, foot, rows: [] }
  statsTipEl = tip
  window.addEventListener('resize', positionStatsTip, false)
}

/** 把模型写进卡片：只改真的变了的文本（每帧都会经过这里）。 */
function paintStatsTip(model) {
  if (statsTipEl === null || statsTipRefs === null) return
  const refs = statsTipRefs
  if (refs.label.textContent !== model.label) refs.label.textContent = model.label
  paintStatsTipText(refs.value, model.value, model.segments, refs.valueCache)
  const level = typeof model.level === 'string' ? model.level : ''
  if ((statsTipEl.dataset.level ?? '') !== level) {
    if (level === '') delete statsTipEl.dataset.level
    else statsTipEl.dataset.level = level
  }
  // 行数随条目变（CPU 两行、在线没有次要行）：池化复用，只增删差额
  while (refs.rows.length < model.rows.length) {
    const built = statsTipRow()
    refs.meta.appendChild(built.row)
    refs.rows.push(built)
  }
  for (let index = refs.rows.length - 1; index >= model.rows.length; index -= 1) {
    refs.rows[index].row.remove()
    refs.rows.pop()
  }
  for (let index = 0; index < model.rows.length; index += 1) {
    const target = refs.rows[index]
    const next = model.rows[index]
    if (target.label.textContent !== next.label) target.label.textContent = next.label
    paintStatsTipText(target.value, next.value, next.segments, target.cache)
  }
  refs.meta.hidden = model.rows.length === 0
  if (refs.foot.textContent !== model.foot) refs.foot.textContent = model.foot
  refs.foot.hidden = model.foot === ''
}

/**
 * 贴着状态条下沿、居中对齐到条目。
 *
 * 为什么是**下方**而不是图二那样浮在上方：状态条在本面板里顶在终端区最上面（上面紧挨着
 * 标签栏），朝上弹会盖住标签页签；朝下弹正好落在终端区那一片暗底上，与明细仪表盘同一侧。
 *
 * 边界先按**面板**收窄再夹视口（与 `positionStatsDash` 同一个理由：面板通常比视口窄，
 * 只按 innerWidth 夹会让卡片伸到面板外面，压在应用背景上）。
 */
function positionStatsTip() {
  if (statsTipEl === null || statsTipAnchor === null || statsTipEl.hidden) return
  const anchor = statsTipAnchor.getBoundingClientRect()
  const bar = statsBarEl !== null ? statsBarEl.getBoundingClientRect() : anchor
  // 夹边界的对象是**面板本身**（`.tt_modal`），不是它的全屏背衬（`.tt_modalBackdrop`，
  // 那是 inset:0）——按背衬夹等于没夹，卡片会伸出面板右缘、压在应用背景上
  const panelEl = modalEl !== null ? modalEl.querySelector('.tt_modal') : null
  const panel = panelEl !== null ? panelEl.getBoundingClientRect() : bar
  const width = statsTipEl.offsetWidth
  const height = statsTipEl.offsetHeight
  const minLeft = Math.max(8, panel.left + 8)
  const maxLeft = Math.min(window.innerWidth - width - 8, panel.right - width - 8)
  const left = Math.max(minLeft, Math.min(anchor.left + anchor.width / 2 - width / 2, maxLeft))
  // 视口太矮时兜底贴顶：宁可压住状态条，也不让最后一行掉到视口外
  const maxTop = Math.max(8, window.innerHeight - height - 8)
  statsTipEl.style.left = String(Math.round(left)) + 'px'
  statsTipEl.style.top = String(Math.round(Math.min(bar.bottom + 6, maxTop))) + 'px'
}

/** 条目 → `statsItemSpecs(t)` 的键（极简条只有 cpu / mem / net 三种，映射到同一组键）。 */
function statsTipKeyFor(item) {
  if (item.classList.contains('tt_statsMinItem')) {
    const kind = item.dataset.kind
    if (kind === 'cpu') return 'cpuPct'
    if (kind === 'mem') return 'mem'
    if (kind === 'net') return 'net'
    return null
  }
  if (statsFullEl === null) return null
  const specs = statsItemSpecs(t)
  const index = Array.prototype.indexOf.call(statsFullEl.children, item)
  return index >= 0 && index < specs.length ? specs[index].key : null
}

function showStatsTip(item) {
  const key = statsTipKeyFor(item)
  if (key === null) {
    hideStatsTip()
    return
  }
  statsTipKey = key
  statsTipAnchor = item
  ensureStatsTipEl()
  if (statsTipEl === null) return
  statsTipEl.hidden = false
  refreshStatsTip()
}

/** 卡片跟着本帧刷新（没弹着就是一次 null 判断）。 */
function refreshStatsTip() {
  if (statsTipEl === null || statsTipKey === null || statsTipAnchor === null) return
  const tab = activeTab()
  const stats = tab !== undefined ? tab.stats : null
  const history = tab !== undefined ? statsHistory.get(tab.sid) ?? [] : []
  const model = statsTipModel(statsTipKey, stats, history, t)
  // 这一格根本没有数据（macOS 的温度 / 采集失败的帧）：不弹一张只有「当前 无」的卡片
  if (model.empty || statsTipAnchor.isConnected !== true) {
    hideStatsTip()
    return
  }
  paintStatsTip(model)
  positionStatsTip()
}

function hideStatsTip() {
  if (statsTipTimer !== null) {
    clearTimeout(statsTipTimer)
    statsTipTimer = null
  }
  statsTipKey = null
  statsTipAnchor = null
  if (statsTipEl !== null) statsTipEl.hidden = true
}

/** 面板关闭时连元素一起摘掉（`hideStatsTip` 只隐藏）。 */
function destroyStatsTip() {
  hideStatsTip()
  if (statsTipEl !== null) {
    window.removeEventListener('resize', positionStatsTip, false)
    statsTipEl.remove()
    statsTipEl = null
  }
  statsTipRefs = null
}

/** 指针进入条目：延迟一下再弹（横扫状态条时不该连闪）。 */
function onStatsPointerOver(event) {
  const target = event.target
  if (!(target instanceof Element)) return
  const item = target.closest('.tt_statsItem, .tt_statsMinItem')
  if (item === null || item === statsTipAnchor) return
  if (statsTipTimer !== null) clearTimeout(statsTipTimer)
  statsTipTimer = setTimeout(() => {
    statsTipTimer = null
    showStatsTip(item)
  }, STATS_TIP_DELAY_MS)
}

/** 指针离开条目：立即收起；在条目**内部**（标签 ↔ 进度条 ↔ 值）移动不算离开。 */
function onStatsPointerOut(event) {
  const target = event.target
  if (!(target instanceof Element)) return
  const item = target.closest('.tt_statsItem, .tt_statsMinItem')
  if (item === null) return
  const next = event.relatedTarget
  if (next instanceof Node && item.contains(next)) return
  if (item !== statsTipAnchor) {
    if (statsTipTimer !== null) {
      clearTimeout(statsTipTimer)
      statsTipTimer = null
    }
    return
  }
  hideStatsTip()
}

/* ---------------- 明细仪表盘（悬浮卡片，2026-10-31） ---------------- */

const SVG_NS = 'http://www.w3.org/2000/svg'
/** 明细图（网络）的 viewBox：宽度按卡片等比拉伸，高度固定 64。 */
const DASH_CHART_W = 240
const DASH_CHART_H = 64

function svgEl(tag, className, attrs) {
  const node = document.createElementNS(SVG_NS, tag)
  if (className !== undefined && className !== '') node.setAttribute('class', className)
  for (const key of Object.keys(attrs ?? {})) node.setAttribute(key, attrs[key])
  return node
}

/** 状态条最右端那颗 ▴：展开 / 收起明细仪表盘。 */
function onStatsExpandClick() {
  if (statsDashEl !== null) closeStatsDash()
  else openStatsDash()
}

/**
 * 展开按钮的「三件套」跟着状态走：箭头方向、tooltip、`aria-label`（外加 `aria-expanded`）。
 *
 * 图标不翻方向是用户实际提的第二个问题（原话「展开/折叠面板图标应有变化 ^ 和倒 ^」）：
 * 收起态与展开态画同一个 ▴，看得见的人只能靠「面板开没开」猜这颗按钮现在会做什么。
 * 箭头在**收起态朝上、展开态朝下**——与「点它把下面的卡片翻上来 / 收回去」的方向一致。
 *
 * `innerHTML` 只在状态真的翻转时才重写（其余调用点每帧都可能经过这里，无谓的
 * 重写会把按钮里的 SVG 节点反复建删，也会打断焦点环）。
 */
function applyStatsExpandState(expanded) {
  if (statsExpandEl === null) return
  const state = expanded ? 'open' : 'closed'
  statsExpandEl.setAttribute('aria-expanded', expanded ? 'true' : 'false')
  // 两个键都写成字面量：i18n 闸门静态扫不到变量拼出来的键
  const label = expanded ? t('statsDash.close') : t('statsDash.open')
  if (statsExpandEl.title !== label) statsExpandEl.title = label
  if (statsExpandEl.getAttribute('aria-label') !== label) statsExpandEl.setAttribute('aria-label', label)
  if (statsExpandEl.dataset.state !== state) {
    statsExpandEl.dataset.state = state
    statsExpandEl.innerHTML = expanded ? ICON_STATS_COLLAPSE : ICON_STATS_EXPAND
  }
}

function closeStatsDash() {
  if (statsDashDismiss !== null) {
    document.removeEventListener('mousedown', statsDashDismiss, true)
    statsDashDismiss = null
  }
  document.removeEventListener('keydown', onStatsDashKey, true)
  window.removeEventListener('resize', positionStatsDash, false)
  if (statsDashEl !== null) {
    statsDashEl.remove()
    statsDashEl = null
  }
  statsDashRefs = null
  statsDashKey = null
  applyStatsExpandState(false)
}

/**
 * Esc 收起明细仪表盘。
 *
 * 必须走**捕获阶段**：面板级的 Esc 是「最小化面板」（onModalKeydown），冒泡阶段收浮层
 * 会被它先吃掉——实测按下 Esc，仪表盘确实关了，但面板同时被最小化，再点 ▴ 就点不到了。
 */
function onStatsDashKey(event) {
  if (event.key !== 'Escape' || statsDashEl === null) return
  event.preventDefault()
  event.stopPropagation()
  closeStatsDash()
}

/**
 * 贴着状态条下沿定位；右侧对齐（它是从条的最右端展开的）。
 *
 * 边界是**面板**而不是视口：面板通常比视口窄，只按 `innerWidth` 夹的话卡片会伸出
 * 面板右边缘——那截既没有卡片底（背后是应用背景）又压着终端文字，看起来就是
 * 「文字被盖掉了一块」。所以先按面板宽度收窄，再在面板内右对齐。
 */
function positionStatsDash() {
  if (statsDashEl === null || statsBarEl === null) return
  const bar = statsBarEl.getBoundingClientRect()
  const panel = modalEl !== null ? modalEl.getBoundingClientRect() : bar
  const maxWidth = Math.max(280, Math.min(720, panel.width - 16, window.innerWidth - 24))
  if (Math.abs(statsDashEl.offsetWidth - maxWidth) > 1) statsDashEl.style.width = String(Math.round(maxWidth)) + 'px'
  const width = statsDashEl.offsetWidth
  // 三 / 两 / 一列：窄卡片上固定三列会横向溢出（CSS 侧按 data-cols 切模板）
  const cols = width >= 600 ? '3' : width >= 400 ? '2' : '1'
  if (statsDashEl.dataset.cols !== cols) statsDashEl.dataset.cols = cols
  const minLeft = Math.max(8, panel.left + 8)
  const maxLeft = Math.min(window.innerWidth - width - 8, panel.right - width - 8)
  const left = Math.max(minLeft, Math.min(bar.right - width, maxLeft))
  statsDashEl.style.top = String(Math.round(bar.bottom + 6)) + 'px'
  statsDashEl.style.left = String(Math.round(left)) + 'px'
}

function openStatsDash() {
  if (modalEl === null || statsBarEl === null || statsBarEl.hidden) return
  closeStatsDash()
  // 两张浮层锚在同一根条上，同时开只会互相压住：开仪表盘就收起悬停卡片
  hideStatsTip()
  const pop = document.createElement('div')
  pop.className = 'tt_statsDash'
  pop.setAttribute('role', 'dialog')
  pop.setAttribute('aria-label', t('statsDash.title'))
  const refs = { cores: null, net: null, procs: null }
  pop.appendChild(buildCoresCard(refs))
  pop.appendChild(buildNetCard(refs))
  pop.appendChild(buildProcsCard(refs))
  document.body.appendChild(pop)
  statsDashEl = pop
  statsDashRefs = refs
  positionStatsDash()
  applyStatsExpandState(true)
  updateStatsDash()
  const dismiss = (event) => {
    if (statsDashEl === null) return
    if (pop.contains(event.target)) return
    // 点状态条本身不算「点外面」：那颗 ▴ 要能把面板关掉（否则会先关再被自己打开）
    if (statsBarEl !== null && statsBarEl.contains(event.target)) return
    closeStatsDash()
  }
  statsDashDismiss = dismiss
  setTimeout(() => document.addEventListener('mousedown', dismiss, true), 0)
  document.addEventListener('keydown', onStatsDashKey, true)
  window.addEventListener('resize', positionStatsDash, false)
}

/** 卡片的公共外壳：标题 + 右上角状态 + 主体 + 脚注。 */
function buildDashCard(refs, kind, titleText, metaText) {
  const card = document.createElement('div')
  card.className = 'tt_statsDashCard'
  card.dataset.card = kind
  const head = document.createElement('div')
  head.className = 'tt_statsDashHead'
  const title = document.createElement('span')
  title.className = 'tt_statsDashTitle'
  title.textContent = titleText
  const meta = document.createElement('span')
  meta.className = 'tt_statsDashMeta'
  meta.textContent = metaText
  head.appendChild(title)
  head.appendChild(meta)
  card.appendChild(head)
  const body = document.createElement('div')
  body.className = 'tt_statsDashBody'
  card.appendChild(body)
  const empty = document.createElement('div')
  empty.className = 'tt_statsDashEmpty'
  empty.hidden = true
  card.appendChild(empty)
  const foot = document.createElement('div')
  foot.className = 'tt_statsDashFoot'
  card.appendChild(foot)
  return { card, head, title, meta, body, empty, foot }
}

/**
 * 面积的纵向褪色渐变（顶端不透明 → 底部全透明）。`stops` 由调用方给：
 * CPU 折线要「极其淡的一抹底色」，网络那块面积大得多，同样的透明度已经读得出分量。
 *
 * `gradientUnits="userSpaceOnUse"` 是必须的：默认的 `objectBoundingBox` 会跟着每帧变化的
 * 路径外框重算，曲线一低整条渐变就被拉伸，看起来像在呼吸。
 */
function dashFadeGradient(id, stops) {
  const gradient = svgEl('linearGradient', 'tt_statsDashFade', { id, gradientUnits: 'userSpaceOnUse', x1: '0', y1: '0', x2: '0', y2: String(DASH_CHART_H) })
  for (const [offset, opacity] of stops) {
    gradient.appendChild(svgEl('stop', '', { offset, 'stop-opacity': opacity }))
  }
  return gradient
}

/**
 * 折线的**横向**「时间流向」渐变：左端（过去）只给 34% 不透明度，右端（最新一帧）给满。
 *
 * 只用不透明度阶梯、色相交给 `currentColor`，理由有二：
 *   ① 深色卡片上「暗」本来就等于「更透」，同一色相 34%→100% 读出来就是「过去 → 现在」，
 *      右端天然更亮，视线会被带到最新的一帧；
 *   ② 告警态只改一个 `color`（见 CSS 的 `[data-alert]`），折线、光晕、面积三处一起换色，
 *      不必在 JS 里维护第二套色值（客户端半体的配色来源闸门也不允许写字面量）。
 * 光晕用的 `currentColor` 同理：它取的是元素自己的 `color`，与渐变末端同源。
 *
 * @param {string} id 渐变 id（同一文档里多张卡片不能撞）
 * @param {string} [hue] `rx` / `tx` 时按网络那一对色写死；CPU 折线不传（跟着告警态走）
 */
function dashFlowGradient(id, hue) {
  const gradient = svgEl('linearGradient', 'tt_statsDashFlow', { id, gradientUnits: 'userSpaceOnUse', x1: '0', y1: '0', x2: String(DASH_CHART_W), y2: '0' })
  if (hue !== undefined && hue !== '') gradient.dataset.hue = hue
  for (const [offset, opacity] of [['0', '.34'], ['0.55', '.76'], ['1', '1']]) {
    gradient.appendChild(svgEl('stop', '', { offset, 'stop-opacity': opacity }))
  }
  return gradient
}

function buildCoresCard(refs) {
  const shell = buildDashCard(refs, 'cores', t('statsDash.cores'), '')
  shell.body.className = 'tt_statsDashBody tt_statsDashCores'
  // 标题 + 档位（「正常 / 偏高 / 过载」）贴在一起：这档说的是本卡片的每核柱，
  // 原来右对齐飘到网络卡片左边，读起来像是在说网络
  shell.head.className = 'tt_statsDashHead tt_statsDashHead--tight'
  /*
   * 80% 警戒线：柱状图没有 Y 轴刻度，光看高低分不出「一半高」是 50% 还是 80%。
   * 位置取 `STATS_WARN_LIMIT`——必须与「柱子变橙」的那一档是同一个数，否则会出现
   * 「过了虚线却还是绿的」这种自相矛盾的画面。它是 `position: absolute` 的，
   * 不参与 flex 布局，也不吃鼠标事件。
   */
  const guide = document.createElement('span')
  guide.className = 'tt_statsDashGuide'
  // 位置取 `STATS_WARN_LIMIT`：这条虚线就是柱子变橙的那一档，不能各写一个数
  guide.style.bottom = String(STATS_WARN_LIMIT) + '%'
  shell.body.appendChild(guide)
  shell.empty.textContent = t('statsDash.noCores')
  shell.empty.title = t('statsDash.noCoresHint')
  refs.cores = { ...shell, bars: [], guide }
  return shell.card
}

function buildNetCard(refs) {
  const shell = buildDashCard(refs, 'net', t('statsDash.net'), t('statsDash.lastMin'))
  /*
   * 图例：两条线的色相本来就挨着（蓝 / 青）又都带光晕，交叉的地方根本认不出谁是谁。
   * 分法有两层——**结构上**下行实线、上行虚线（不只靠颜色），再把图例贴在同一行的中间，
   * 色条与曲线同色同虚实，一眼对得上。
   * 图例是纯装饰（`aria-hidden`）：数字与 ↓/↑ 已经在脚注里，屏幕阅读器不用再念一遍。
   */
  const legend = document.createElement('span')
  legend.className = 'tt_statsDashLegend'
  legend.setAttribute('aria-hidden', 'true')
  for (const kind of ['down', 'up']) {
    const key = document.createElement('span')
    key.className = 'tt_statsDashKey'
    key.dataset.kind = kind
    key.textContent = kind === 'down' ? '↓' : '↑'
    legend.appendChild(key)
  }
  shell.head.insertBefore(legend, shell.meta)
  const svg = svgEl('svg', 'tt_statsDashChart', { viewBox: '0 0 ' + String(DASH_CHART_W) + ' ' + String(DASH_CHART_H), preserveAspectRatio: 'none', 'aria-hidden': 'true', 'data-series': 'net' })
  const seq = ++statsSparkGradientSeq
  const fadeId = 'tt-dash-fade-' + String(seq)
  const rxFlowId = 'tt-dash-flow-rx-' + String(seq)
  const txFlowId = 'tt-dash-flow-tx-' + String(seq)
  const defs = svgEl('defs', '', {})
  /*
   * 面积从 .40 收到 .30（2026-11-01）：这块面积占满 96px 高的整张卡片，同样一片底色
   * 在视觉上比 CPU 那条 64px 的折线重得多——「网络图太沉、CPU 太飘」就是这么来的。
   * 两条折线各配一条自己的「时间流向」渐变（`data-hue` 定色，见 CSS）。
   */
  defs.appendChild(dashFadeGradient(fadeId, [['0', '.30'], ['0.5', '.10'], ['1', '0']]))
  defs.appendChild(dashFlowGradient(rxFlowId, 'rx'))
  defs.appendChild(dashFlowGradient(txFlowId, 'tx'))
  svg.appendChild(defs)
  const area = svgEl('path', 'tt_statsDashArea', { fill: 'url(#' + fadeId + ')' })
  const rxLine = svgEl('path', 'tt_statsDashLine', { 'data-kind': 'rx', stroke: 'url(#' + rxFlowId + ')', 'vector-effect': 'non-scaling-stroke' })
  const txLine = svgEl('path', 'tt_statsDashLine', { 'data-kind': 'tx', stroke: 'url(#' + txFlowId + ')', 'vector-effect': 'non-scaling-stroke' })
  svg.appendChild(area)
  /*
   * 两条参考横线（1/3、2/3 高）：纯视觉刻度，不标数值——数值在脚注里给峰值。
   * 顺序是「面积 → 参考线 → 折线」：压在面积**里面**会被那块渐变盖掉（面积自上而下
   * 由深到无），放在折线之前又保证曲线永远在网格之上。
   * 取 1/3、2/3 而不是 1/4、3/4：隔壁 CPU 卡片有一条 80% 的警戒虚线，两条线高度太近时
   * 看上去像一根贯穿两张卡片的虚线。
   */
  for (const ratio of [1 / 3, 2 / 3]) {
    svg.appendChild(svgEl('line', 'tt_statsDashGrid', { x1: '0', y1: String(DASH_CHART_H * ratio), x2: String(DASH_CHART_W), y2: String(DASH_CHART_H * ratio) }))
  }
  // 下行最后画（压在上面）：它是主序列——更粗、发光、底下还垫着面积
  svg.appendChild(txLine)
  svg.appendChild(rxLine)
  shell.body.className = 'tt_statsDashBody tt_statsDashChartWrap'
  shell.body.appendChild(svg)
  shell.empty.textContent = t('statsDash.netNone')
  refs.net = { ...shell, svg, area, rxLine, txLine }
  return shell.card
}

function buildProcsCard(refs) {
  const shell = buildDashCard(refs, 'procs', t('statsDash.procs'), '')
  /*
   * 列头拆成两格、且**可点**（切排序），宽度取与数据行同一对变量
   * （`--tt-proc-cpu-w` / `--tt-proc-mem-w`）：原先是一整串「CPU / 内存」右对齐，
   * 斜杠的位置与下面两列的间距对不上，读起来是散的。
   *
   * 用 `<button>` 而不是给 span 绑 click：键盘能 Tab 到、能按空格/回车触发（这是本包
   * 唯一一个「改了就会重排整张卡片」的控件，不该只服务鼠标）。类名刻意不带 `btn`——
   * 它不是宿主 Button 原语的一档，而是一个贴在列头上的文本控件（client-style-spec
   * 的按钮族只识别类名带 btn 的那些）。
   */
  shell.meta.className = 'tt_statsDashMeta tt_statsDashCols'
  shell.meta.textContent = ''
  const labels = {}
  for (const key of ['cpu', 'mem']) {
    const label = document.createElement('button')
    label.type = 'button'
    label.className = 'tt_statsDashSort'
    label.dataset.sort = key
    label.addEventListener('click', () => onProcsSortClick(key))
    shell.meta.appendChild(label)
    labels[key] = label
  }
  shell.body.className = 'tt_statsDashBody tt_statsDashProcs'
  shell.empty.textContent = t('statsDash.noProcs')
  shell.empty.title = t('statsDash.noProcsHint')
  refs.procs = { ...shell, rows: [], labels, signature: '', sortKey: '' }
  applyProcsSortLabels(refs.procs)
  return shell.card
}

/**
 * 把当前排序状态写进列头与脚注：活跃列显示方向箭头（▼ 降序 / ▲ 升序），另一列不带箭头；
 * 脚注跟着说「按内存 升序 · 5 秒刷新」。
 *
 * 只改文本与 `data-active`，不重建节点（列头节点在卡片生命周期里是常驻的）。
 */
function applyProcsSortLabels(ref) {
  if (ref === null || ref === undefined) return
  const mark = statsDashSort.dir === 'desc' ? ' ▼' : ' ▲'
  for (const key of ['cpu', 'mem']) {
    const label = ref.labels[key]
    if (label === undefined) continue
    const active = statsDashSort.key === key
    // i18n 键写成字面量（闸门静态扫不到变量拼出来的键）
    const name = key === 'cpu' ? t('statsDash.colCpu') : t('statsDash.colMem')
    const text = active ? name + mark : name
    if (label.textContent !== text) label.textContent = text
    if (active) {
      if (label.dataset.active !== 'true') label.dataset.active = 'true'
      label.setAttribute('aria-pressed', 'true')
    } else {
      if (label.hasAttribute('data-active')) label.removeAttribute('data-active')
      label.setAttribute('aria-pressed', 'false')
    }
  }
  // i18n 键写成字面量：同上
  const keyText = statsDashSort.key === 'cpu' ? t('statsDash.colCpu') : t('statsDash.colMem')
  const dirText = statsDashSort.dir === 'desc' ? t('statsDash.sortDesc') : t('statsDash.sortAsc')
  const foot = t('statsDash.procsFoot', { key: keyText, dir: dirText })
  if (ref.foot.textContent !== foot) ref.foot.textContent = foot
}

/** 点列头：同列翻方向、换列回到降序；然后立刻重画一帧（不等下一个 stats 帧）。 */
function onProcsSortClick(key) {
  const next = nextProcSort(statsDashSort, key)
  if (next.key === statsDashSort.key && next.dir === statsDashSort.dir) return
  statsDashSort = next
  if (statsDashRefs !== null) applyProcsSortLabels(statsDashRefs.procs)
  // 签名清掉：同一帧数据也要重画（否则 `statsDashKey` 没变会直接 return）
  statsDashKey = null
  updateStatsDash()
}

/**
 * 量宽函数（给 `truncateMiddle` 用）：把元素当前的字体抓进一个离屏 canvas，
 * 之后按字符量宽度。字体串变了（主题 / 缩放 / 用户改字号）就重建。
 *
 * 为什么不用「字符数」硬算：终端等宽字体里中文与英文都是 1ch，但**比例字体下的回退**
 * （CJK 名字走 PingFang）宽度并不等宽；`measureText` 是唯一不会算错的量法。
 * canvas 不可用（极老的 WebView）时返回 null，调用方退回 CSS 省略号。
 */
let dashMeasure = null
function dashTextMeasure(el) {
  if (typeof document === 'undefined' || document.createElement === undefined) return null
  const style = getComputedStyle(el)
  const font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
  if (dashMeasure === null || dashMeasure.font !== font) {
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx === null || ctx === undefined) return null
    ctx.font = font
    dashMeasure = { font, ctx }
  }
  const ctx = dashMeasure.ctx
  return (text) => ctx.measureText(text).width
}

/** 只有仪表盘开着时才跑：关着就没有额外 DOM 工作。 */
function updateStatsDash() {
  if (statsDashEl === null || statsDashRefs === null) return
  const tab = activeTab()
  if (tab === undefined) {
    closeStatsDash()
    return
  }
  // 跟着每帧重新锚一次：面板宽度变化 / 浏览器窗口缩放 / 标签条重排都会让旧坐标失效
  positionStatsDash()
  const key = tab.sid + ':' + String(tab.statsAt || 0)
  if (key === statsDashKey) return
  statsDashKey = key
  const raw = tab.stats
  const stats = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  updateCoresCard(statsDashRefs.cores, stats)
  updateNetCard(statsDashRefs.net, tab)
  updateProcsCard(statsDashRefs.procs, stats)
}

/**
 * 每核柱：柱高是该核本帧的占用，档位色 80/90（`statsLevel`），标题报**最差那一核**的档位
 * （16 核里有一核烧到 95%，平均值会把它摊平）。
 *
 * 为什么**不**在这一格里再画一条总量折线（2026-11-01 试过，同日撤回）：曲线要 64px、
 * 柱子只能压到 24px，而 60 秒窗口刚打开时大半是空的——用户看到的是「一条贴在右边缘的
 * 短折线」加「一排很矮的柱子」，两个都看不清。这一格只做一件事：哪一核在顶。
 */
function updateCoresCard(ref, stats) {
  const cores = Array.isArray(stats.cpuCores) ? stats.cpuCores.filter((value) => typeof value === 'number' && Number.isFinite(value)) : []
  const has = cores.length > 0
  ref.empty.hidden = has
  ref.body.hidden = !has
  if (!has) {
    ref.meta.textContent = ''
    ref.meta.removeAttribute('data-level')
    ref.foot.textContent = ''
    return
  }
  // 核心数变了才重建柱状（热插拔 / 从「无数据」恢复）
  if (ref.bars.length !== cores.length) {
    // 只清子节点、保留 body 本身：父级宽度与 flex 布局不会在这一帧抖动
    while (ref.body.firstChild !== null) ref.body.removeChild(ref.body.firstChild)
    ref.bars = cores.map((_value, index) => {
      const bar = document.createElement('span')
      bar.className = 'tt_statsDashCore'
      bar.dataset.index = String(index + 1)
      const fill = document.createElement('span')
      fill.className = 'tt_statsDashCoreFill'
      bar.appendChild(fill)
      ref.body.appendChild(bar)
      return { bar, fill, value: null, level: null }
    })
    // 警戒线绝对定位、不参与布局，清场时会跟着被删掉——放回**最后**，让它画在柱子之上
    // （叠在下面的话，只有柱子之间那 3px 的缝看得见，等于没有）
    if (ref.guide !== undefined && ref.guide !== null) ref.body.appendChild(ref.guide)
  }
  for (let index = 0; index < cores.length; index += 1) {
    const barRef = ref.bars[index]
    const pct = cores[index]
    if (barRef.value !== pct) {
      barRef.value = pct
      barRef.fill.style.height = String(Math.max(0, Math.min(100, pct)).toFixed(1)) + '%'
      const tip = t('statsDash.coreTip', { index: index + 1, pct: Math.round(pct) })
      if (barRef.bar.getAttribute('title') !== tip) barRef.bar.setAttribute('title', tip)
    }
    const level = statsLevel(pct)
    if (barRef.level !== level) {
      barRef.level = level
      if (level === '') barRef.bar.removeAttribute('data-level')
      else barRef.bar.setAttribute('data-level', level)
    }
  }
  const level = coresLevel(cores)
  if (level === '') ref.meta.removeAttribute('data-level')
  else ref.meta.setAttribute('data-level', level)
  // 三个键都写成字面量：i18n 闸门静态扫不到变量拼出来的键
  ref.meta.textContent = level === 'danger' ? t('statsDash.critical') : level === 'warn' ? t('statsDash.busy') : t('statsDash.normal')
  const avg = Math.round((cores.reduce((sum, value) => sum + value, 0) / cores.length) * 10) / 10
  ref.foot.textContent = t('statsDash.coresFoot', { cores: cores.length, pct: String(Math.round(avg)) })
}

function updateNetCard(ref, tab) {
  const history = statsHistory.get(tab.sid) ?? []
  /*
   * 横轴固定成「最近 60 秒」：新采到的点从右边进来，左边还没攒到的位置留空。
   * 直接把 5 个采样拉伸到整幅宽会假装「这一分钟都有数据」——刚打开的两秒和
   * 攒满的一分钟看起来一模一样，正好骗人。
   */
  const pad = Math.max(0, STATS_HISTORY_LEN - history.length)
  const rx = new Array(pad).fill(null).concat(history.map((sample) => sample.rxRate))
  const tx = new Array(pad).fill(null).concat(history.map((sample) => sample.txRate))
  const has = rx.some((value) => value !== null) || tx.some((value) => value !== null)
  ref.empty.hidden = has
  ref.body.hidden = !has
  if (!has) {
    ref.foot.textContent = ''
    return
  }
  let peak = 0
  for (const value of rx) if (value !== null && value > peak) peak = value
  for (const value of tx) if (value !== null && value > peak) peak = value
  /*
   * Y 轴：**1-2-5 量程 + 15% 顶部余量 + 平方根刻度**。
   *
   *   - 量程：`chartCeiling(peak)` 按 1-2-5 台阶取（不是逐帧线性跟随），峰值永远落在
   *     量程之内 → 尖刺不会顶到边框；台阶也让「量程」不会每秒自己微调（曲线不会抖）；
   *   - 刻度用 sqrt 而不是线性：线性下「一次 9.8 MB/s 的突发 + 一分钟 1.2 MB/s 的常态」
   *     会把常态压成贴底的一条平线，看不出任何起伏；
   *   - 也不用对数：对数在**同一个数量级**里几乎不动——实测 58 KB/s 与 163 KB/s 在
   *     256 KB/s 量程的对数轴上只差 8% 高度，日常波动全被抹平。0.5 次幂是这两者的折中：
   *     同量级内保留起伏（同样两个值占 32% 高度），跨数量级的突发也不会把常态压没。
   */
  const ceiling = chartCeiling(peak)
  const options = { min: 0, max: ceiling, power: 0.5 }
  const areaPath = sparklineArea(rx, DASH_CHART_W, DASH_CHART_H, options)
  const rxPath = sparklinePath(rx, DASH_CHART_W, DASH_CHART_H, options)
  const txPath = sparklinePath(tx, DASH_CHART_W, DASH_CHART_H, options)
  if (ref.area.getAttribute('d') !== areaPath) ref.area.setAttribute('d', areaPath)
  if (ref.rxLine.getAttribute('d') !== rxPath) ref.rxLine.setAttribute('d', rxPath)
  if (ref.txLine.getAttribute('d') !== txPath) ref.txLine.setAttribute('d', txPath)
  const last = history.length > 0 ? history[history.length - 1] : null
  const rxNow = last !== null && last.rxRate !== null ? last.rxRate : 0
  const txNow = last !== null && last.txRate !== null ? last.txRate : 0
  ref.foot.textContent = t('statsDash.netFoot', { rx: statsRateCompact(rxNow), tx: statsRateCompact(txNow), peak: statsRateCompact(peak) })
}

function updateProcsCard(ref, stats) {
  const rows = procRows(stats.procs, 5, statsDashSort)
  const has = rows.length > 0
  ref.empty.hidden = has
  ref.body.hidden = !has
  ref.foot.hidden = !has
  if (!has) {
    ref.signature = ''
    return
  }
  /*
   * 行**顺序**变了也要重建（不只是行数）：`ps` 每 5 秒才刷新一次，而排序键可以随时切换，
   * 若只在行数变化时重建，切到「按内存」或升序后列表会保持旧顺序、值与行对不上。
   * 签名用 pid + 文件名：同值排序稳定，顺序没变时仍然走「只改文本」的快路径。
   */
  const signature = rows.map((row) => String(row.pid) + ':' + row.name).join('|')
  if (ref.signature !== signature) {
    ref.signature = signature
    for (const row of ref.rows) row.line.remove()
    ref.rows = rows.map(() => {
      const line = document.createElement('div')
      line.className = 'tt_statsDashProc'
      const cmd = document.createElement('span')
      cmd.className = 'tt_statsDashProcCmd'
      const cpu = document.createElement('span')
      cpu.className = 'tt_statsDashProcCpu'
      const mem = document.createElement('span')
      mem.className = 'tt_statsDashProcMem'
      line.appendChild(cmd)
      line.appendChild(cpu)
      line.appendChild(mem)
      ref.body.appendChild(line)
      return { line, cmd, cpu, mem, level: null, name: '', shown: '' }
    })
  }
  /*
   * 名字列宽（每帧读一次，5 行的容器很便宜）：用它算「能放几个字符」，做**首尾截断**——
   * 一串 `Framework Helper (Renderer) / (GPU)` 的前缀完全相同，CSS 的尾部省略号会把它们
   * 变成同一个 `Framew…`，认不出是哪一个。
   */
  const nameWidth = ref.rows.length > 0 ? ref.rows[0].cmd.clientWidth : 0
  const measure = nameWidth > 0 ? dashTextMeasure(ref.rows[0].cmd) : null
  for (let index = 0; index < rows.length; index += 1) {
    const item = rows[index]
    const rowRef = ref.rows[index]
    // 卡片里只放可执行文件名（macOS 的 comm 是完整路径，直接显示只能看见 `/Applications/G…`）；
    // 完整路径与 pid 留在 title 里
    let nameText = item.name
    if (measure !== null) nameText = truncateMiddle(nameText, nameWidth, measure)
    if (rowRef.name !== item.name || rowRef.width !== nameWidth || rowRef.shown !== nameText) {
      rowRef.name = item.name
      rowRef.width = nameWidth
      rowRef.shown = nameText
      if (rowRef.cmd.textContent !== nameText) rowRef.cmd.textContent = nameText
    }
    const tip = item.cmd + (item.pid > 0 ? ' · pid ' + String(item.pid) : '')
    if (rowRef.cmd.getAttribute('title') !== tip) rowRef.cmd.setAttribute('title', tip)
    const cpuText = item.cpuPct.toFixed(1) + '%'
    if (rowRef.cpu.textContent !== cpuText) rowRef.cpu.textContent = cpuText
    const memText = item.memPct.toFixed(1) + '%'
    if (rowRef.mem.textContent !== memText) rowRef.mem.textContent = memText
    if (rowRef.level !== item.level) {
      rowRef.level = item.level
      if (item.level === '') rowRef.cpu.removeAttribute('data-level')
      else rowRef.cpu.setAttribute('data-level', item.level)
    }
  }
}

/**
 * 把一帧数据写进已建好的条目——**只有真的变了才碰 DOM**（文本 / 进度宽度 / 档位 / title）。
 *
 * title 用 `setAttribute` 写：不再是拼字符串的 HTML 属性，值里出现 `"` `<` 也不会破坏结构。
 * 最小值守卫：宿主清洗 + `statsItemValues` 兜底之后 pct 只可能是 0~100，这里仍夹一次，
 * 免得第三方实现塞进来的越界值把进度条拉出容器。
 */
function updateStatsItems(refs, tab) {
  const values = statsItemValues(tab !== undefined ? tab.stats : null, t)
  for (let index = 0; index < refs.length; index += 1) {
    const ref = refs[index]
    const next = values[index]
    if (next === undefined) continue
    // 槽位本身也只在变的时候写：固定槽位是「更新不改布局」的根，写错/漏写都等于没修
    if (ref.slot !== next.slot) {
      ref.slot = next.slot
      ref.value.style.minWidth = next.slot > 0 ? next.slot + 'ch' : ''
    }
    if (ref.value.textContent !== next.value) ref.value.textContent = next.value
    // 取值档位（目前只有 Ping）：绿=跟手 / 橙=偏高 / 红=卡顿；其余条目是空串（中性白）
    const tone = typeof next.tone === 'string' ? next.tone : ''
    if ((ref.value.dataset.level ?? '') !== tone) {
      if (tone === '') delete ref.value.dataset.level
      else ref.value.dataset.level = tone
    }
    /*
     * 可选指标（温度 / Ping / Swap）：这个会话**从来没报过**就整格不画。
     * 不是「这一帧没有就藏」——那会在传感器偶发读失败时每秒闪一次。
     * 分隔线不用管：它是后一格画的，藏掉这一格后「左邻 │ 右邻」照样成立（见 CSS 注释）。
     */
    if (OPTIONAL_ITEM_KEYS.has(ref.key)) {
      const hidden = tab === undefined || tab.seenItems === undefined || tab.seenItems[ref.key] !== true
      if (ref.item.hidden !== hidden) ref.item.hidden = hidden
    }
    // 悬停信息走自绘卡片（stats-tip.js），`title` 会让原生 tooltip 叠成两层——这里只留 aria-label
    if (ref.item.getAttribute('aria-label') !== next.summary) ref.item.setAttribute('aria-label', next.summary)
    if (ref.fill !== null && ref.meter !== null) {
      const width = next.pct === null ? '0%' : Math.max(0, Math.min(100, next.pct)).toFixed(1) + '%'
      if (ref.fill.style.width !== width) ref.fill.style.width = width
      const level = statsLevel(next.pct)
      if (ref.meter.dataset.level !== level) ref.meter.dataset.level = level
    }
  }
}

/** 条目引用随状态条 DOM 一起作废（面板重建 / 关闭 / 隐藏清空时都要调用）。 */
function discardStatsItems() {
  statsItemEls = null
  statsRenderKey = null
}

/** 状态条可见性：面板开着、没最小化、开关开、活动标签有新鲜数据。 */
function statsBarVisible() {
  if (modalEl === null || minimized || !statsEnabledCache || statsStyleCache === 'off') return false
  const tab = activeTab()
  if (tab === undefined || tab.embedded === true || tab.exited === true) return false
  if (tab.stats === null || tab.stats === undefined) return false
  return statsFrameFresh(tab.statsAt)
}

/**
 * 状态条显隐切换后的尺寸重算：条高改变了终端可用高度（.tt_term 的 top 偏移），
 * 不重跑 fit 就会行数错位 / 底部被裁。复用 switchTab 同一条路径（fit + sendResize）。
 */
function refitActiveTab() {
  if (minimized) return // 最小化时容器不可见：fit 会算出退化尺寸并可能 sendResize（0.19.0）
  const tab = activeTab()
  if (tab === undefined || tab.embedded === true || tab.fit === null) return
  try {
    tab.fit.fit()
  } catch {
    return // 容器还没布局（隐藏标签/面板正在收）
  }
  // sendResize 里的 proposeDimensions 在终端已 dispose 时可能抛：绝不让它冒泡
  try {
    if (tab.spawned && !tab.exited) sendResize(tab)
  } catch {
    /* 忽略：尺寸同步失败不该影响状态条显隐 */
  }
}

/**
 * 重画状态条（对外入口）。整体兜底：任何意外都退回「不显示」——绝不能留下
 * 半截偏移（.tt_body[data-stats] 加上了但条没出来）把终端顶歪或让面板抛崩。
 */
function applyStatsBar() {
  try {
    applyStatsBarInner()
  } catch (error) {
    console.warn('[dsh-tty] 状态条渲染失败（已收起）: ' + (error instanceof Error ? error.message : String(error)))
    try {
      if (statsBarEl !== null) {
        statsBarEl.hidden = true
        statsBarEl.textContent = ''
      }
      // 内容被清空 = 之前建的条目全不在文档里了：引用与数据签名必须一起作废，
      // 否则下一次显示会往游离节点上写，状态条看着永远空着
      forgetStatsDom()
      if (bodyEl !== null) delete bodyEl.dataset.stats
    } catch {
      /* 连兜底都失败：静默，至少不再抛 */
    }
  }
}

/** 重画状态条；只有「显隐翻转」时才需要 fit（数据每秒刷新不该反复抖动终端）。 */
function applyStatsBarInner() {
  if (bodyEl === null || statsBarEl === null) return
  // 头部按钮独立于条的显隐：条藏起来时它还得能把人捞回来
  syncStatsToggle()
  const visible = statsBarVisible()
  const changed = (bodyEl.dataset.stats !== undefined) !== visible
  if (!visible) {
    closeStatsDash()
    hideStatsTip()
    if (changed) delete bodyEl.dataset.stats
    statsBarEl.hidden = true
    stopStatsClockTimer()
    // 隐藏时把条目一起丢掉（省 DOM）：下次显示重建外壳与条目，也就自然拿到了新标签的数据
    if (statsItemEls !== null) {
      statsBarEl.textContent = ''
      forgetStatsDom()
    }
    if (changed) refitActiveTab()
    return
  }
  statsBarEl.hidden = false
  if (statsItemEls === null) statsItemEls = buildStatsBarDom()
  syncStatsStyleDom()
  const tab = activeTab()
  /*
   * 同一条数据不重复渲染：1s 陈旧检测定时器也走这里，但它的职责只是「数据停了就收起」。
   * 原先每次调用都重写整条 innerHTML —— 于是状态条每秒被重建两次（stats 帧一次 +
   * 定时器一次），这正是「定期闪动」的第二个放大器。
   */
  const key = tab === undefined ? '' : tab.sid + ':' + String(tab.statsAt || 0)
  if (key !== statsRenderKey) {
    statsRenderKey = key
    updateStatsItems(statsItemEls, tab)
    updateStatsMinimal()
    // 让位在 `updateStatsExtra` 末尾统一做：两种呈现的 DOM 都写完之后再按一条阶梯裁决
    updateStatsExtra(tab)
  }
  // 时钟自己走 1s 定时器（宿主帧慢时挂在帧上会「几秒跳几下」）
  ensureStatsClockTimer()
  if (changed) {
    bodyEl.dataset.stats = ''
    refitActiveTab()
  }
  // 仪表盘 / 悬浮提示开着时跟着每帧刷新（关着就是一次 null 判断）
  refreshStatsTip()
  updateStatsDash()
}

/**
 * 把「完整 / 极简」的呈现切到当前偏好：只切两个容器的 `hidden`，两边的 DOM 都不销毁
 * （切回来时趋势线与固定槽位立刻还在，不用等下一帧重新长出来）。
 */
function syncStatsStyleDom() {
  const minimal = statsStyleCache === 'minimal'
  if (statsFullEl !== null) statsFullEl.hidden = minimal
  if (statsMinEl !== null) statsMinEl.hidden = !minimal
  // 条高由 CSS 变量按这个属性切（极简 36px / 完整 24px）：终端 top 偏移与退出条共用它
  if (bodyEl !== null) {
    const next = minimal ? 'minimal' : 'full'
    if (bodyEl.dataset.statsStyle !== next) bodyEl.dataset.statsStyle = next
  }
}

/**
 * 头部那颗三档循环按钮：图标与文案跟**当前**档位走（不是「点它会发生什么」），
 * 这样用户不点开也知道现在处在哪一档。
 */
function syncStatsToggle() {
  if (statsToggleEl === null) return
  // 配置层把整条关掉时按钮没有意义（点了也不会采），跟着藏起来——但本地 off 不藏，
  // 否则用户就再也点不回来了。
  statsToggleEl.hidden = !statsEnabledCache
  if (statsToggleMode !== statsStyleCache) {
    statsToggleMode = statsStyleCache
    // 三个键都写成字面量：i18n 闸门静态扫不到变量拼的键，会报成死键
    if (statsStyleCache === 'minimal') {
      statsToggleEl.innerHTML = ICON_STATS_MINIMAL
      statsToggleEl.title = t('stats.minimalTitle')
      statsToggleEl.setAttribute('aria-label', t('stats.minimalTitle'))
    } else if (statsStyleCache === 'off') {
      statsToggleEl.innerHTML = ICON_STATS_OFF
      statsToggleEl.title = t('stats.offTitle')
      statsToggleEl.setAttribute('aria-label', t('stats.offTitle'))
    } else {
      statsToggleEl.innerHTML = ICON_STATS_FULL
      statsToggleEl.title = t('stats.fullTitle')
      statsToggleEl.setAttribute('aria-label', t('stats.fullTitle'))
    }
  }
  const pressed = statsStyleCache === 'off' ? 'false' : 'true'
  if (statsToggleEl.getAttribute('aria-pressed') !== pressed) statsToggleEl.setAttribute('aria-pressed', pressed)
}

/** 陈旧检测：采集端静默停止（无 /proc、exec 被拒、配置关闭）时前端要自己收起。 */
function ensureStatsStaleTimer() {
  if (statsStaleTimer !== null) return
  statsStaleTimer = setInterval(() => applyStatsBar(), 1000)
}

function stopStatsStaleTimer() {
  if (statsStaleTimer === null) return
  clearInterval(statsStaleTimer)
  statsStaleTimer = null
}

/** 需要订阅的 sid：只有可见标签才采（最小化/嵌入/已退出/开关关闭都不采）。 */
function desiredStatsSid() {
  if (modalEl === null || minimized || !statsEnabledCache || statsStyleCache === 'off') return null
  const tab = activeTab()
  if (tab === undefined || tab.embedded === true || tab.exited === true) return null
  return tab.sid
}

/**
 * 订阅对齐（幂等）：把宿主的采集器开关对齐到「当前可见标签」。tab 切换、面板
 * 开合/最小化、开关热生效、断线重连（statsSubSid 置 null 后由 ready 重新对齐）
 * 都调这里；退订后宿主侧会停表并关掉远端 exec channel。
 */
function syncStatsSubscription() {
  const want = desiredStatsSid()
  if (want === statsSubSid) return
  if (statsSubSid !== null) sendFrame({ t: 'statsOff', sid: statsSubSid })
  statsSubSid = want
  if (want !== null) sendFrame({ t: 'statsOn', sid: want })
}

/**
 * 会话就绪后补发订阅。新标签的 statsOn 是在 spawn 帧之前发的（switchTab 早于
 * spawnTab），宿主那边会话还没登记，会被按「未知 sid」静默忽略；所以 ready 之后
 * 必须再对齐一次（attach / 断线重连同理）。宿主侧订阅是 Set 语义，重复 statsOn
 * 幂等，不会重复启动采集。
 */
function resubscribeStats(sid) {
  if (sid !== desiredStatsSid()) {
    syncStatsSubscription()
    return
  }
  if (statsSubSid !== null && statsSubSid !== sid) sendFrame({ t: 'statsOff', sid: statsSubSid })
  statsSubSid = sid
  sendFrame({ t: 'statsOn', sid })
}

/* ---------- 退出提示条（D96 / issue #7①②） ---------- */

/**
 * 当前标签该在退出提示条上说什么（没有就 null）。
 *
 * 两态：
 *   - `released`：D97（#7④）里「AI 显式释放了这条会话、而这恰好是你正在看的标签」——先提示，
 *     切走或点「收起」再收标签（后台的标签当场就收，不进这里）；
 *   - `exited`  ：会话自己跑完 / 停在只读保留里——标签留着、输出可读可复制。
 *
 * 嵌入终端（dsh-docker 抽屉里那块）不走这条：它没有面板的顶部条，退出态仍由遮罩 +
 * 「点击重新执行」表达（`showTabOverlay` 里那条 `embedded` 分支）。
 */
function exitBarState() {
  const tab = activeTab()
  if (tab === undefined || tab.embedded === true) return null
  if (tab.releasePending === true) return { kind: 'released', tab }
  if (tab.exited === true) return { kind: 'exited', tab }
  return null
}

/**
 * 重画退出提示条（幂等）。与服务器状态条同一套几何机制：条子绝对定位在 `.tt_body`
 * 顶部，显隐只把 `.tt_term` 的 top 往下推，所以**只有显隐翻转时**才需要重跑 fit
 * （数据没变时反复 fit 会让终端抖动）。
 */
function applyExitBar() {
  if (bodyEl === null || exitBarEl === null) return
  const state = exitBarState()
  const visible = state !== null
  const changed = (bodyEl.dataset.exited !== undefined) !== visible
  if (!visible) {
    exitBarEl.hidden = true
    exitBarEl.textContent = ''
    exitBarRenderKey = ''
    if (changed) {
      delete bodyEl.dataset.exited
      refitActiveTab()
    }
    return
  }
  exitBarEl.hidden = false
  renderExitBar(state)
  if (changed) {
    bodyEl.dataset.exited = ''
    refitActiveTab()
  }
}

/** 退出提示条的内容（签名不变就不重画：重建会把刚聚焦的按钮、正在读的文本顶掉）。 */
function renderExitBar(state) {
  const { kind, tab } = state
  const detail = typeof tab.exitDetail === 'string' ? tab.exitDetail : ''
  const key = kind + ':' + tab.sid + ':' + detail
  if (key === exitBarRenderKey) return
  exitBarRenderKey = key
  exitBarEl.textContent = ''

  const text = document.createElement('span')
  text.className = 'tt_exitBarText'
  text.textContent = kind === 'released'
    ? t('status.aiEnded')
    : detail === '' ? t('status.exited') : t('status.exitedWith', { detail })
  if (kind === 'released') text.title = t('hint.aiEndedTab')
  exitBarEl.appendChild(text)

  const spacer = document.createElement('span')
  spacer.className = 'tt_exitBarSpacer'
  exitBarEl.appendChild(spacer)

  if (kind === 'released') {
    // 「收起」= 关掉这个标签：会话已经没了，标签只是留给你把最后一眼看完
    addExitBarButton(t('btn.dismiss'), t('btn.dismissTitle'), () => {
      closeTab(tab.sid, { silent: true })
    })
    return
  }
  /*
   * 「重新打开」对所有面板标签都给（与旧遮罩的「点击重新打开」同一个覆盖面）：
   * `respawnTab` 拿标签自己的 spawnSpec 重开一条，普通本地标签就是新开一个 shell。
   * ⚠️ 判据**不能**用 `isRerunnableSpec`：那个判据是给「断线重连 / 宿主重启后要不要自动
   * 重跑」用的，普通本地标签（`{t:'spawn', cwd}`）在里面是 false——用它会让本地标签的
   * 「重新打开」凭空消失（预览场景 `exited` 当场抓到过这一条）。
   */
  if (tab.spawnSpec === null || typeof tab.spawnSpec !== 'object') return
  /*
   * AI 开的标签上「重新打开」**接不回**那条会话：`adoptAgentSessions` 给的 spawnSpec 是
   * 占位本地终端（{t:'spawn',cwd}），点了只会新开一个本地 shell。文案如实写，不留一个
   * 看起来能恢复、实际换了一条的按钮。
   */
  const agentOwned = tab.agentOwned === true
  addExitBarButton(
    agentOwned ? t('btn.newLocalTerminal') : t('btn.reopenSession'),
    agentOwned ? t('hint.reopenAgentLocal') : t('hint.reopenWithSpec'),
    () => respawnTab(tab.sid),
  )
}

/** 提示条上的按钮：与面板其它次要按钮同一族（尺寸 / 圆角 / 四态由 .tt_toolBtn 基类给）。 */
function addExitBarButton(label, title, onClick) {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'tt_toolBtn tt_exitBarBtn'
  btn.textContent = label
  if (typeof title === 'string' && title !== '') btn.title = title
  btn.addEventListener('click', onClick)
  exitBarEl.appendChild(btn)
}

function activeTab() {
  return activeSid !== null ? tabs.get(activeSid) : undefined
}

/**
 * 当前 DSH 会话的工作目录（sessions 客户端服务快照）——新开的标签就落在这里，
 * 而不是宿主的启动目录。0.1.6 起列表快照没有 current 字段，取法见 current-session.js
 * （改看 retainedBy.mainView，官方 dsh-client-ui-session 与本地 codegraph 同一判据）。
 */
function currentCwd() {
  try {
    return currentSessionCwd(sessionsService?.list?.getSnapshot?.())
  } catch {
    return undefined
  }
}

/**
 * 持久（tmux）标签的自愈：tmux 只重画可见屏，外层 xterm 的缓冲行数正常应
 * 恰好等于视口行数；一旦超出（字体加载后收缩、标签切换的连接栏显隐、窗口
 * 尺寸变化等把多出的行推进 scrollback）→ reset 清掉残 scrollback 后发
 * refresh 帧请宿主 refresh-client 重画。非持久标签不干预。
 */
function settleNow(tab) {
  if (tab.term === null || tab.exited) return
  try {
    if (tab.term.buffer.active.length <= tab.term.rows) return
  } catch {
    return
  }
  tab.term.reset()
  sendFrame({ t: 'refresh', sid: tab.sid })
}

let settleTimer = null
function scheduleSettle(delay) {
  if (settleTimer !== null) clearTimeout(settleTimer)
  settleTimer = setTimeout(() => {
    settleTimer = null
    const tab = activeTab()
    if (tab !== undefined) settleNow(tab)
  }, delay ?? 200)
}

/**
 * 持久化安全化（0.19.0）：SSH 明文凭证（password/passphrase）不落浏览器存储
 * ——sessionStorage['dsh-tty:tabs'] 与 localStorage['dsh-tty:persist-specs']
 * 同源脚本可读。只作用于持久化副本：`env:` 引用不是明文，保留；明文剥掉并
 * 打 `credsStripped` 标记，恢复 / 重开时在终端提示重新输入。内存里的
 * spawnSpec 保持原值，本次会话的连接 / respawn 不受影响。
 */
const SENSITIVE_SPEC_FIELDS = ['password', 'passphrase']
function persistSafeSpec(spec) {
  if (spec === null || typeof spec !== 'object' || spec.t !== 'ssh') return spec
  let stripped = spec.credsStripped === true
  const next = { ...spec }
  for (const field of SENSITIVE_SPEC_FIELDS) {
    const value = next[field]
    if (typeof value === 'string' && value !== '' && !value.startsWith('env:')) {
      delete next[field]
      stripped = true
    }
  }
  if (stripped) next.credsStripped = true
  return next
}

/** 标签列表持久化（sessionStorage，随浏览器标签页生命周期）：只存未退出的标签。
 *  载荷带版本号 v（0.19.0）：结构升级时按版本迁移或丢弃，旧数据不再按新语义误读；
 *  写入失败（配额溢出等）不再静默——至少留下 console 警告。 */
const PERSIST_VERSION = 1
function persistTabs() {
  try {
    const data = [...tabs.values()]
      .filter((tab) => !tab.exited && tab.embedded !== true) // 嵌入会话不进标签持久化
      .map((tab) => ({ sid: tab.sid, spawnSpec: persistSafeSpec(tab.spawnSpec), label: tab.label }))
    if (data.length === 0 || modalEl === null) sessionStorage.removeItem(PERSIST_KEY)
    else sessionStorage.setItem(PERSIST_KEY, JSON.stringify({ v: PERSIST_VERSION, tabs: data }))
    // 持久规格独立留存：exit 帧（自然退出/回收器回收/宿主重启）不淘汰规格——
    // 那正是需要恢复的场景；规格只随「标签被主动关闭」（closeTab）淘汰。
    // 恢复时按规格 respawn：tmux 会话存活则接回原现场，已消失则新开 shell
    syncPersistSpecStore([...tabs.values()].filter((tab) => tab.embedded !== true).map((tab) => ({ spawnSpec: persistSafeSpec(tab.spawnSpec), label: tab.label })))
  } catch (error) {
    // 隐私模式存储不可用属正常；QuotaExceededError 等会被静默丢标签，必须留痕
    console.warn('[dsh-tty] 标签持久化失败（本次刷新后标签列表可能丢失）: ' + (error instanceof Error ? error.message : String(error)))
  }
}

/**
 * 持久标签规格（localStorage，跨浏览器标签页/窗口存活）：sessionStorage 只
 * 有同一个浏览器标签页能看到，dsh 重启自动打开的新窗口读不到——持久化的
 * 「宿主重启后恢复」就断在这一环。规格跨窗口共享，恢复前经宿主 sessions
 * 帧的 tmux 会话名清单确认仍存活（已关闭/已消失的规格自动淘汰）。
 */
const PERSIST_SPEC_KEY = 'dsh-tty:persist-specs'

function syncPersistSpecStore(data) {
  try {
    const specs = data
      .filter((tab) => isPersistentSpec(tab.spawnSpec))
      .map((tab) => ({ spawnSpec: tab.spawnSpec, label: tab.label }))
    if (specs.length === 0) localStorage.removeItem(PERSIST_SPEC_KEY)
    else localStorage.setItem(PERSIST_SPEC_KEY, JSON.stringify(specs))
  } catch {
    /* 存储不可用：静默跳过 */
  }
}

/** 读取跨窗口的持久标签规格（结构不合法的条目丢弃）。 */
function loadPersistSpecs() {
  try {
    const raw = localStorage.getItem(PERSIST_SPEC_KEY)
    if (raw === null) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) => item !== null && typeof item === 'object' && isPersistentSpec(item.spawnSpec))
  } catch {
    return []
  }
}

/** 读取持久化标签（页面刷新后重开面板用）；结构不合法的条目直接丢弃。
 *  兼容两种载荷：v1 对象（{v, tabs}）与历史数组（读取后随下次 persistTabs 升级）。 */
function loadPersistedTabs() {
  try {
    const raw = sessionStorage.getItem(PERSIST_KEY)
    if (raw === null) return []
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed.filter((item) => item !== null && typeof item === 'object' && typeof item.sid === 'string' && item.sid !== '' && item.spawnSpec !== null && typeof item.spawnSpec === 'object')
    if (parsed !== null && typeof parsed === 'object' && parsed.v === PERSIST_VERSION && Array.isArray(parsed.tabs)) {
      return parsed.tabs.filter((item) => item !== null && typeof item === 'object' && typeof item.sid === 'string' && item.sid !== '' && item.spawnSpec !== null && typeof item.spawnSpec === 'object')
    }
    // 未知版本：结构可能已不兼容，按「丢弃」处理而不是猜
    return []
  } catch {
    return []
  }
}

/**
 * 等待某一类型的第一帧（独立监听，主 onmessage 同时照常处理）；
 * 超时返回 null（宿主不支持该帧 / 网络异常）。
 * socket 引用在进入时就捕获（0.19.0）：等待期间发生 connect()（先 close 旧
 * socket 再新建）时，监听器清理必须对着当次实例——此前清理读模块级 socket
 * 变量，旧监听器留在已关闭的 socket 上且必然 resolve(null)，恢复流程误判
 * 「宿主一个会话都没有」，可重跑标签被 restoreTabAsNew 双开。
 */
function waitFrame(type, timeoutMs) {
  const ws = socket
  return new Promise((resolve) => {
    let timer = null
    const onMsg = (event) => {
      let msg
      try {
        msg = JSON.parse(event.data)
      } catch {
        return
      }
      if (msg.t !== type) return
      if (timer !== null) clearTimeout(timer)
      ws.removeEventListener('message', onMsg)
      // 连接已被换掉：旧 socket 上的帧不再可信，按超时处理让调用方重新评估
      resolve(ws === socket ? msg : null)
    }
    timer = setTimeout(() => {
      ws.removeEventListener('message', onMsg)
      resolve(null)
    }, timeoutMs)
    ws.addEventListener('message', onMsg)
  })
}

/** 尺寸探测用的宿主元素：普通标签是 termEl，嵌入终端是它自己的挂载容器。 */
function sizeHostEl(tab) {
  if (tab === undefined) return null
  if (tab.embedded === true) {
    return tab.controller !== undefined && tab.controller !== null ? tab.controller.hostEl : null
  }
  return tab.termEl
}

/**
 * 算一次**可以发给 PTY** 的尺寸（D79）。
 *
 * 三种「不算可见」的情况一律返回 `undefined`，调用方就别发：别的标签正亮着
 * （`display:none`）、面板最小化、元素根本没进 DOM（agent 开的标签刻意不 switchTab）。
 * 探测结果本身也可能是垃圾（游离元素给 NaN、隐藏容器给 2×1），一并由
 * `usableFitSize` 挡掉——**绝不能把退化值当尺寸发出去**：宿主会把 `NaN`→JSON `null`
 * 夹成下限，后台标签的 PTY 于是变成 2×2，长任务输出按 2 列折行且永不重排。
 */
function probeFitSize(tab) {
  if (tab === undefined || tab.fit === null || tab.fit === undefined) return undefined
  let dims
  try {
    dims = tab.fit.proposeDimensions()
  } catch {
    return undefined // 终端已 dispose 等
  }
  const el = sizeHostEl(tab)
  return usableFitSize(dims, el === null || el === undefined ? null : { width: el.clientWidth, height: el.clientHeight })
}

function sendResize(tab) {
  if (tab === undefined || tab.fit === undefined) return
  const dims = probeFitSize(tab)
  if (dims === undefined) return // D79：不可见 / 退化的尺寸不发，保留 PTY 上一次有效尺寸
  tab.lastDims = dims
  sendFrame({ t: 'resize', sid: tab.sid, cols: dims.cols, rows: dims.rows })
}

/**
 * 终端区尺寸变化（窗口缩放、挂载位开合）后的重新 fit。
 *
 * 不能只调 fit 就完事：xterm 在 rows 变化时会按自己的规则挪视口，用户看到的就是
 * 「开个面板，终端里的文字被往上顶了」。这里按用户当时的意图锚定视口——
 * 本来就贴着底部（在看最新输出）就继续贴底；翻在历史里就锁住原来那几行不跳。
 */
function refitTerminal(tab) {
  if (tab === undefined || tab.fit === undefined) return
  const term = tab.term
  const buffer = term !== null && term.buffer !== undefined ? term.buffer.active : null
  const anchor = buffer == null ? null : { atBottom: buffer.viewportY >= buffer.baseY, line: buffer.viewportY }
  try {
    tab.fit.fit()
  } catch {
    return // 容器还没布局（面板最小化等）：交给下一次
  }
  if (anchor !== null) {
    try {
      if (anchor.atBottom) term.scrollToBottom()
      else term.scrollToLine(Math.min(anchor.line, term.buffer.active.baseY))
    } catch {
      /* 极端时序下 term 可能已 dispose：忽略 */
    }
  }
  if (!tab.exited) sendResize(tab)
}

/**
 * 终端区遮罩：空串清除，否则渲染成「图标 + 主文案 + 副文案」的动作卡片
 * （连接错误 / 断线重连中两种语义；嵌入终端的退出态仍走这里）。
 *
 * ⚠️ **面板标签的退出态不再铺满遮罩**（D96 / issue #7①）：那层 `inset:0` + 半透明底 +
 * 模糊 + 整块可点，把 AI 跑出来的结果压在下面（用户上报：得去 F12 把 `.tt_overlay`
 * 藏掉才看得清），而且它整块吃点击——连选中复制都做不到。面板标签的退出态改由顶部
 * 提示条表达（`applyExitBar`），输出照常可读、可滚、可复制。
 *
 * 这条守卫把「不许再给面板标签画退出遮罩」变成结构性约束：调用点即使照旧传 'exited'，
 * 也只会把遮罩清空。嵌入终端（`tab.embedded`）维持原样——它挂在消费方（dsh-docker
 * 抽屉）的容器里，没有面板的顶部条，退出态只有这块遮罩能承载「点击重新执行」。
 * 回归：`test/exit-overlay.test.ts` 钉住本分支与顶部条的存在。
 */
function showTabOverlay(tab, text, hint, kind) {
  if (tab.overlayEl === null || tab.overlayEl === undefined) return
  const el = tab.overlayEl
  const level = kind === 'error' || kind === 'info' ? kind : 'exited'
  if (level === 'exited' && tab.embedded !== true) {
    el.textContent = ''
    return
  }
  if (text === '' || text === undefined) {
    el.textContent = ''
    return
  }
  el.innerHTML = '<div class="tt_overlayCard" data-kind="' + level + '">' +
    '<span class="tt_overlayIcon">' + (level === 'error' ? ICON_STOP : level === 'info' ? ICON_REFRESH : ICON_POWER) + '</span>' +
    '<span class="tt_overlayText"><span class="tt_overlayMain"></span>' +
    (hint === undefined || hint === '' ? '' : '<span class="tt_overlayHint"></span>') +
    '</span></div>'
  el.querySelector('.tt_overlayMain').textContent = text
  if (hint !== undefined && hint !== '') el.querySelector('.tt_overlayHint').textContent = hint
}

/**
 * 读取宿主主题变量。**必须在声明令牌的元素上读**：宿主把 alias 令牌声明在 body 上
 * （如 `--dsw-alias-bg-base`，明暗两档都挂在 body / `body[data-ds-dark-theme]` 上），
 * 而自定义属性只向**下**继承
 * ——在 `document.documentElement`（html）上永远取不到，读它只会一直拿到兜底值
 * （本包的终端强调色因此长期是 #7c9cff，主题给的 #4176e6 从没生效过）。
 * 本包的 --tt-* 声明在 `:where(html, body)` 上，从 body 也读得到。
 *
 * @param {string} name 自定义属性名（含 `--`）。
 * @param {string} [fallback] 取不到时的返回值；**不许传颜色字面量**（client-lint 检查十六）。
 * @returns {string}
 */
function cssVar(name, fallback = '') {
  try {
    const value = getComputedStyle(document.body).getPropertyValue(name).trim()
    return value !== '' ? value : fallback
  } catch {
    return fallback
  }
}

function createTerminal(tab) {
  // 终端底色固定深色（与主流终端一致），强调色跟随宿主皮肤（--tt-accent 登记在 tty.css 的令牌块）
  const accent = cssVar('--tt-accent')
  /*
   * xterm 配色：值全部登记在 tty.css 的 --tt-term-* / --tt-an-* 定义位（域调色板只在一处登记）。
   * 这里**逐个赋值**而不是写成一个对象字面量：`{ k: v }` 块会被内联 CSS 的扫描口径当成一条声明，
   * `black:` / `red:` / `white:` 这些 xterm 键名会落进「值」里被当成具名色（**那个误报已修**：
   * scanColorLiterals 现在会掩掉键位，scripts/test/client-design-tokens.test.ts 有用例）。
   * 保留逐个赋值是因为每个键的取值各自带一行出处，改哪一项就不用在大对象里数位置。
   *
   * @type {Record<string, string>}
   */
  const theme = {}
  theme.background = cssVar('--tt-term-bg')
  theme.foreground = cssVar('--tt-term-fg')
  theme.cursor = accent
  theme.cursorAccent = cssVar('--tt-term-cursor-accent')
  theme.selectionBackground = cssVar('--tt-term-selection')
  theme.black = cssVar('--tt-an-black')
  theme.red = cssVar('--tt-an-red')
  theme.green = cssVar('--tt-an-green')
  theme.yellow = cssVar('--tt-an-yellow')
  theme.blue = cssVar('--tt-an-blue')
  theme.magenta = cssVar('--tt-an-magenta')
  theme.cyan = cssVar('--tt-an-cyan')
  theme.white = cssVar('--tt-an-white')
  theme.brightBlack = cssVar('--tt-an-bright-black')
  theme.brightRed = cssVar('--tt-an-bright-red')
  theme.brightGreen = cssVar('--tt-an-bright-green')
  theme.brightYellow = cssVar('--tt-an-bright-yellow')
  theme.brightBlue = cssVar('--tt-an-bright-blue')
  theme.brightMagenta = cssVar('--tt-an-bright-magenta')
  theme.brightCyan = cssVar('--tt-an-bright-cyan')
  theme.brightWhite = cssVar('--tt-an-bright-white')
  const term = new Terminal({
    // 外观（0.34.0 起可配）：缓存来自 /api/dsh-tty/config，默认值 = 0.33 的硬编码值
    cursorBlink: terminalLookCache.cursorBlink,
    cursorStyle: terminalLookCache.cursorStyle,
    cursorInactiveStyle: 'outline',
    fontSize: terminalLookCache.fontSize,
    fontFamily: terminalFontFamilyValue(terminalLookCache.fontFamily),
    fontWeight: 400,
    fontWeightBold: 600,
    lineHeight: terminalLookCache.lineHeight,
    scrollback: 5000,
    convertEol: false,
    // 搜索高亮装饰（SearchAddon decorations）依赖提案 API
    allowProposedApi: true,
    theme,
  })
  const fit = new FitAddon()
  const search = new SearchAddon()
  term.loadAddon(fit)
  term.loadAddon(search)
  term.loadAddon(new WebLinksAddon())

  const termEl = document.createElement('div')
  termEl.className = 'tt_term'
  const overlayEl = document.createElement('div')
  overlayEl.className = 'tt_overlay'
  overlayEl.addEventListener('click', () => {
    overlayEl.textContent = ''
    respawnTab(tab.sid)
  })
  // 键盘可达（0.19.0）：退出/错误浮层此前 div+click，键盘用户重开不了会话
  overlayEl.setAttribute('role', 'button')
  overlayEl.setAttribute('aria-label', t('btn.reopenSession'))
  overlayEl.tabIndex = 0
  overlayEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault()
      overlayEl.textContent = ''
      respawnTab(tab.sid)
    }
  })
  termEl.appendChild(overlayEl)

  term.open(termEl)
  try {
    fit.fit()
  } catch {
    /* 容器尚未布局完成时忽略 */
  }
  // WebGL 渲染器：高吞吐输出（build 日志）性能质变；上下文丢失（多标签
  // 超出浏览器 WebGL 上下文配额等）时释放本 addon，xterm 自动回退 DOM 渲染器
  try {
    const webgl = new WebglAddon()
    webgl.onContextLoss(() => {
      try {
        webgl.dispose()
      } catch {
        /* 已释放 */
      }
    })
    term.loadAddon(webgl)
  } catch {
    /* WebGL 不可用：保持 DOM 渲染器 */
  }

  term.onData((data) => {
    sendFrame({ t: 'input', sid: tab.sid, d: data })
    // 用户自己动手了：旧徽标作废（否则修好之后那枚「命令失败」会一直挂在那儿）
    if (assistHints.delete(tab.sid)) syncAssistBadge()
  })
  /*
   * 光标外观的最终话语权在配置项（0.34.0）：zle 之类每画一次提示符都会发
   * `?12l` / `\e[6 q` 把 cursorBlink、cursorStyle 写掉（xterm 里这两个各只有一个
   * 变量，见 terminalLookDrift 的注释），所以每批输出解析完纠回一次。
   */
  term.onWriteParsed(() => enforceTerminalLook(term))
  // 持久（tmux）标签尺寸自愈：SSH↔本地标签切换会改变终端区高度（连接栏
  // 显隐），xterm 收缩的瞬间多出的行被推进 scrollback——幽灵滚动条 + 视口
  // 停在顶部。onResize 时检测缓冲超出视口即 reset + refresh 重画
  term.onResize(() => {
    if (isPersistentSpec(tab.spawnSpec)) scheduleSettle(200)
  })
  term.attachCustomKeyEventHandler((event) => {
    // 嵌入式终端没有搜索框（搜索是 tty 面板头部的 UI），Ctrl+F 交还给浏览器
    if (tab.embedded === true) return true
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      toggleSearch()
      return false
    }
    return true
  })

  tab.term = term
  tab.fit = fit
  tab.search = search
  tab.termEl = termEl
  tab.overlayEl = overlayEl
}

/**
 * 新建标签页。spawnSpec 为创建帧的可变部分（本地 {t:'spawn',cwd} / SSH
 * {t:'ssh',...}），随标签保存以便 respawn 复用；label 为标签标题（SSH 标签
 * 传连接名或 user@host，缺省显示「终端 N」）。未指定 spawnSpec 时（默认本地
 * 终端），持久化开启则默认由 tmux 托管。
 */
/**
 * 同一个「连接 + 命令」的复用键。
 *
 * 键必须**稳定**：不能直接 `JSON.stringify(spec)`——键顺序不同就会漏判，而从 sessionStorage
 * 恢复的 spec 与现场构造的 spec 顺序未必一致。所以按固定字段列表取值。
 */
function specReuseKey(spec) {
  if (spec === null || typeof spec !== 'object') return ''
  // `hidden` 参与复用键（0.30.0）：隐藏过的标签与普通标签**不是**同一个规格——否则点
  // 「新建本地终端」会复用那条被用户藏起来的标签，等于把 AI 的可见性换来换去。
  const fields = ['t', 'name', 'host', 'port', 'username', 'command', 'cwd', 'persist', 'persistName', 'hidden']
  return fields.map((field) => field + '=' + String(spec[field] ?? '')).join('\u0000')
}

/** 找一个与 spec 同「连接 + 命令」且**还活着**的标签（复用它，而不是再堆一个重复的）。 */
function findReusableTab(spec) {
  const key = specReuseKey(spec)
  if (key === '') return null
  for (const tab of tabs.values()) {
    if (tab.exited === true) continue
    if (tab.embedded === true) continue
    if (specReuseKey(tab.spawnSpec) === key) return tab
  }
  return null
}

function addTab(spawnSpec, label) {
  const sid = newSid()
  const tab = {
    sid,
    term: null,
    fit: null,
    search: null,
    termEl: null,
    overlayEl: null,
    exited: false,
    spawned: false,
    spawnSpec: spawnSpec ?? defaultLocalSpec(),
    label,
  }
  createTerminal(tab)
  tabs.set(sid, tab)
  tabCounter += 1
  renderTabbar()
  switchTab(sid, { user: true })
  spawnTab(tab)
  persistTabs()
  return tab
}

/**
 * 采纳 agent 开的会话（0.20.0，tty_open）。
 *
 * 设计前提：agent 开的终端**必须对用户可见可接管**（不做隐形会话——D06 那类
 * 僵尸会话正是隐形会话的产物：用户不知道机器上跑着什么）。宿主在 agent 开关
 * 会话后推一帧 sessions，这里把还没有本地标签的 agent 会话建成标签并 attach。
 *
 * 与 restoreTab 的区别：那个走 sessionStorage 里的已知 sid，这个是**被通知**的
 * 新 sid（宿主侧已存在，attach 即接回现场），所以 spawnSpec 用一个占位（本地
 * spawn），标签标记 agentOwned 供 UI 区分。
 */
function adoptAgentSessions(list) {
  if (!Array.isArray(list)) return
  for (const entry of list) {
    if (entry === null || typeof entry !== 'object') continue
    if (entry.owner !== 'agent') continue // 只采纳 agent 开的
    // D77：只读保留（进程已退出）的会话不建标签——它没有活着的 PTY 可 attach，
    // 建出来只会立刻收到「不能再接回终端」的错误浮层。那种会话的输出归 AI 侧
    // 的 tty_capture 读；用户要接着用就自己重开一条。
    if (entry.exited === true) continue
    const sid = typeof entry.sid === 'string' ? entry.sid : ''
    if (sid === '') continue
    if (tabs.has(sid)) continue // 已经在本地有标签（用户已接管过）
    const tab = {
      sid,
      term: null,
      fit: null,
      search: null,
      termEl: null,
      overlayEl: null,
      exited: false,
      spawned: false,
      agentOwned: true,
      spawnSpec: { t: 'spawn', cwd: typeof entry.cwd === 'string' ? entry.cwd : currentCwd() },
      label: 'agent' + (entry.kind === 'ssh' && typeof entry.target === 'string' && entry.target !== '' ? ' · ' + entry.target : ''),
    }
    createTerminal(tab)
    tabs.set(sid, tab)
    tabCounter += 1
    renderTabbar()
    // 刻意不 switchTab：面板可能没打开（bodyEl 为 null），且 agent 开的终端
    // 不该抢用户当前的焦点——它在后台待着，用户点标签才切过去。
    if (panelVisible() && tab.termEl !== null && bodyEl !== null && activeSid === null) {
      switchTab(sid)
    }
    sendFrame({ t: 'attach', sid })
    persistTabsForAgent()
  }
}

/** 面板当前是否可见（modalEl 存在且未最小化）——决定采纳 agent 标签时能否切过去。 */
function panelVisible() {
  return modalEl !== null && minimized !== true
}

/** agent 标签也要能在页面刷新后恢复（与普通标签同样的持久化）。 */
function persistTabsForAgent() {
  try {
    persistTabs()
  } catch {
    /* 持久化失败不影响会话 */
  }
}

/**
 * 同步「agent 开的会话」标签集合：宿主推来的清单里 owner=agent 且本地没有的
 * 建标签；本地有、宿主已不在的 agent 标签标记退出（用户可手动关掉）。
 */
/**
 * 同步「agent 开的会话」标签集合（D97 / issue #7④：**标签生命周期 = 会话生命周期**）。
 *
 * 宿主 `sessions` 帧里三种状态各有归宿（判据在纯模块 `session-live.js`）：
 *   - **活着**（在表里、没退出）→ 不动；
 *   - **只读保留**（`exited: true`，D77：输出还能读）→ 标成已退出，标签留着（不遮罩）；
 *   - **表里没有**（agent 显式释放 `tty_close` / `tty_run` 收尾，或上限淘汰 / 宿主重启）
 *     → 标签跟着关。用户的标签不归这条规则管（`agentOwned` 才收）。
 *
 * 台阶（只有一种情况不给当场收）：被释放的那条**正是你此刻在看的标签**——先把它标成
 * `releasePending`，等你在顶部提示条上点「收起」或切走时再收（`switchTab` / 退出提示条）。
 * 后台的标签一律立即收走：这正是「AI 跑完一批命令，面板里留一堆死标签」的来源。
 */
function syncAgentTabs(list) {
  adoptAgentSessions(list)
  if (!Array.isArray(list)) return
  /*
   * 先把「AI 开的」这个标记认领回来：页面刷新后从 sessionStorage 恢复的 agent 标签只带
   * sid 与占位规格，`agentOwned` 丢了——不认领的话它此后**不再受 ④ 的规则管**
   * （AI 释放了也不收，又攒回一堆尸体）。宿主帧里的 `owner` 是权威。
   */
  for (const entry of list) {
    if (entry === null || typeof entry !== 'object' || entry.owner !== 'agent') continue
    const tab = typeof entry.sid === 'string' ? tabs.get(entry.sid) : undefined
    if (tab !== undefined && tab.embedded !== true && tab.agentOwned !== true) tab.agentOwned = true
  }
  const index = sessionFrameIndex(list)
  let tabbarDirty = false
  for (const [sid, tab] of [...tabs]) {
    const disposition = agentTabDisposition(tab, index)
    if (disposition === 'keep') continue
    if (disposition === 'mark-exited') {
      // 只读保留：exit 帧漏收（刷新页面后重连）时也要能落到「已退出」的样子
      if (tab.exited !== true) {
        tab.exited = true
        tab.live = false
        tabbarDirty = true
      }
      continue
    }
    if (holdReleasedTab(tab)) continue
    // 会话已出表：标签是本地残留的影子，关它不必也不会再发 kill
    closeTab(sid, { silent: true })
  }
  if (tabbarDirty) {
    renderTabbar()
    refreshDockCount()
  }
}

/**
 * 「这一条被释放了，但标签正被看着」→ 先留着（返回 true 表示拦下）。
 * 判据是「活动标签 + 面板没最小化」：最小化时没人看它，直接收掉不会打断任何阅读。
 */
/**
 * 「这一条被释放了，但标签正被看着」→ 先留着（返回 true 表示拦下）。
 *
 * 判据是「**用户自己**切过去看过它」（`watched`）+ 它现在还是活动标签 + 面板没最小化。
 * 为什么不能只看「是不是活动标签」：活动标签会被客户端**自己**顶上去——关掉一个标签时
 * 会选一个邻居（`closeTab` 的 `pop()`），采纳 agent 标签时若当时没有活动标签也会切过去
 * （`adoptAgentSessions`）。2026-10-10 的 4b 现场就是这么来的：AI 在后台开一条、随即
 * `tty_close`，标签却「退出了但还在」——它已经被邻居选择顶成了活动标签，于是错误地走了
 * 这条台阶分支。台阶的语义本来就是「你正在看的那一条」，而「正在看」应当是用户切的。
 */
function holdReleasedTab(tab) {
  if (!panelVisible() || tab.watched !== true || tab.sid !== activeSid) return false
  if (tab.releasePending === true) return true
  tab.releasePending = true
  applyExitBar()
  return true
}

/**
 * 页面刷新后恢复标签：沿用持久化的 sid / spawnSpec / label，发 attach 重连
 * 宿主保活的会话（不再 spawnTab）；attach 失败会走 error 浮层（点击 respawn）。
 */
function restoreTab(saved) {
  // 去重（0.19.0）：并发恢复 / 复制标签页场景下同一 sid 已在 tabs 里时不再重建
  // ——重复的 xterm/termEl 永不 dispose（幽灵 DOM 叠在终端上）
  if (tabs.has(saved.sid)) return tabs.get(saved.sid)
  const tab = {
    sid: saved.sid,
    term: null,
    fit: null,
    search: null,
    termEl: null,
    overlayEl: null,
    exited: false,
    spawned: false,
    spawnSpec: saved.spawnSpec,
    label: typeof saved.label === 'string' ? saved.label : undefined,
  }
  createTerminal(tab)
  tabs.set(tab.sid, tab)
  tabCounter += 1
  renderTabbar()
  switchTab(tab.sid)
  sendFrame({ t: 'attach', sid: tab.sid })
}

/** 恢复 / 重开带 credsStripped 标记的 SSH 标签：明文凭证没被保留，先在终端里说明。 */
function warnStrippedCredentials(tab) {
  if (tab?.spawnSpec?.credsStripped !== true || tab.term === null) return
  try {
    tab.term.writeln('\x1b[2m[dsh-tty] ' + t('msg.passwordNotStored') + '\x1b[0m')
  } catch {
    /* 终端已释放 */
  }
}

/** 按标签保存的 spawnSpec 发创建帧（sid/cols/rows 由本地补齐）。 */
function spawnTab(tab) {
  warnStrippedCredentials(tab)
  // D79：容器还没可见（或探测结果退化）时**不能**把 proposeDimensions 的值当尺寸发
  // ——以前这里只在 `undefined` 时回落，NaN / 2×N 会照发，宿主夹成下限 ⇒ 新会话以
  // 2×2 开局。优先复用本标签上一次有效尺寸，其次 80×24（与宿主缺省一致）。
  const probed = probeFitSize(tab)
  if (probed !== undefined) tab.lastDims = probed
  const dims = probed !== undefined ? probed : tab.lastDims !== undefined ? tab.lastDims : { cols: FALLBACK_COLS, rows: FALLBACK_ROWS }
  const frame = {
    ...tab.spawnSpec,
    sid: tab.sid,
    cols: dims.cols,
    rows: dims.rows,
  }
  if (socket === null || socket.readyState !== WebSocket.OPEN) {
    // 连接还没就绪：挂起，onopen 后补发。嵌入式终端是「冷启动」的（面板没开也可能
    // 被挂载），必然走到这条路径；面板流程下创建帧本来就在 onopen 之后发。
    pendingSpawns.add({ tab, frame })
    return
  }
  sendFrame(frame)
}

/**
 * 切换「对 AI 不可见」（0.30.0）。
 *
 * 两件事必须一起做，缺一个都会出现「界面上是隐藏的、AI 其实还能读」：
 *   ① 本地规格写上标记（`spawnTab` 会把它带进创建帧，刷新/重连后也照旧）；
 *   ② **宿主**收到 `hidden` 帧（真正的拒绝在那边——客户端过滤只是显示层）。
 *
 * 宿主可能拒（agent 自己开的会话不允许被藏），它回的 `hidden` 帧带着**实际**结果，
 * 由入帧那条路收敛本地标记：所以这里只发意图，不擅自认定成功。
 *
 * 连接断着时 `sendFrame` 静默丢弃——所以 `ready` 帧那条路会按规格**重报**一次（见
 * onMessage 的 ready 分支），保证重连后宿主的位最终与标签一致。
 */
function setTabHiddenFromAgent(sid, hidden) {
  const tab = tabs.get(sid)
  if (tab === undefined || tab.embedded === true) return
  if (hidden === true && !canHideFromAgent(tab)) return
  const next = hidden === true
  if (isHiddenFromAgentSpec(tab.spawnSpec) === next) return
  tab.spawnSpec = withHiddenFromAgent(tab.spawnSpec, next)
  sendFrame({ t: 'hidden', sid, hidden: next })
  persistTabs()
  renderTabbar()
  syncTabOverflow()
}

/**
 * 标签标题的显示文本（「对 AI 不可见」的标记在这里统一加，标签栏与「⋯」列表共用一处）。
 *
 * 标记用**一个字形**而不是 i18n 文案：标签栏宽度是稀缺资源（标签多了会溢出，见 D89/D90），
 * 而「对 AI 不可见」这句话留给 `title` 提示与右键菜单（那里放得下整句）。🙈 取「看不见」
 * 的意思——与状态点（连接态）分开表达，不把「隐私」塞进连接状态那个点里。
 */
const HIDDEN_TAB_GLYPH = '🙈'
function tabDisplayLabel(sid) {
  const tab = tabs.get(sid)
  const base = tab === undefined ? '' : (tab.label || t('panel.tabLabel', { n: tabCounterLabel(sid) }))
  if (tab === undefined || !isHiddenFromAgentSpec(tab.spawnSpec)) return base
  return `${HIDDEN_TAB_GLYPH} ${base}`
}

/**
 * 持久标签在宿主侧已结束（宿主重启/保活超时）时的恢复：换新 sid 按原
 * spawnSpec（含原 persistName）重新 spawn —— 宿主 `tmux new-session -A` 按
 * 同名接回原会话现场；非持久标签不走这里（维持丢弃语义）。
 */
function restoreTabAsNew(saved) {
  const tab = {
    sid: newSid(),
    term: null,
    fit: null,
    search: null,
    termEl: null,
    overlayEl: null,
    exited: false,
    spawned: false,
    spawnSpec: saved.spawnSpec,
    label: typeof saved.label === 'string' ? saved.label : undefined,
  }
  createTerminal(tab)
  tabs.set(tab.sid, tab)
  tabCounter += 1
  renderTabbar()
  switchTab(tab.sid)
  spawnTab(tab)
}

/** 退出后重开：换新 sid 重新 spawn（保留标签位，复用原 spawnSpec/label）。 */
function respawnTab(oldSid) {
  const old = tabs.get(oldSid)
  if (old === undefined) return
  if (old.embedded === true) {
    // 嵌入终端没有「标签位」概念：原地重建，DOM 仍挂在调用方的容器里
    respawnEmbedded(old)
    return
  }
  const spawnSpec = old.spawnSpec
  const label = old.label
  sendFrame({ t: 'kill', sid: oldSid }) // D77：同上——重开等于放弃旧的只读保留会话，顺手释放
  if (old.term !== null) {
    try {
      old.term.dispose()
    } catch {
      /* 忽略 */
    }
  }
  if (old.termEl !== null) old.termEl.remove()
  tabs.delete(oldSid)
  const tab = { sid: newSid(), term: null, fit: null, search: null, termEl: null, overlayEl: null, exited: false, spawned: false, spawnSpec, label }
  createTerminal(tab)
  tabs.set(tab.sid, tab)
  renderTabbar()
  switchTab(tab.sid, { user: true })
  spawnTab(tab)
  persistTabs()
}

/**
 * 关掉一个标签。
 *
 * `options.silent`（#7④）：宿主**已经退役**了这条会话时用——那种情况下标签是本地残留的
 * 影子，再发 `kill` 只会打在一个已出表的 sid 上（宿主侧是个空操作）。默认为 false，
 * 也就是照 D77 的约定把「用户在面板里关标签 = 显式释放」告诉宿主，让只读保留的屏与
 * 缓冲立刻释放，而不是等上限淘汰。
 */
function closeTab(sid, options) {
  const tab = tabs.get(sid)
  if (tab === undefined) return
  const silent = options?.silent === true
  // 挂载位归属这个标签：标签都没了，面板不能再留着——收起态的面板 DOM 还在，
  // 里面的 SFTP 在途传输 / docker 轮询会继续对着已经关掉的连接干活，而且它的
  // 归属标签永远回不来（切不回这个标签），等于一块看不见的僵尸面板。
  if (dockPane !== null && dockPane.ownerKey === sid) teardownDockPane(true)
  // D77：已退出的标签在宿主侧**仍挂着只读保留的会话**，关标签要把这件事告诉宿主、
  // 让它立刻释放（屏与缓冲）；宿主那边到点也会自己收。旧行为之所以跳过：那时宿主
  // 已经删了会话，kill 只会换来一个错误帧。
  if (!silent) sendFrame({ t: 'kill', sid })
  tabs.delete(sid)
  statsHistory.delete(sid)
  // 标签右键菜单描述的就是某个标签 / 某几个标签的条数：标签一关就作废（里面的批量行
  // 会照着过期的名单关人），一律收掉
  closeTabContextMenu()
  // 会话没了，它的失败徽标也没什么可解释的了（浮层若正开着先收起）
  if (assistMenuSid === sid) closeAssistMenu()
  assistHints.delete(sid)
  syncAssistBadge()
  embeddedSids.delete(sid) // 兜底：嵌入终端正常走 disposeEmbedded，这里防漏
  // 彻底移除：dispose xterm 实例并把 termEl（含错误/退出浮层）从面板拿走，
  // 否则被关闭标签的幽灵 DOM 会叠在其它标签上
  if (tab.term !== null) {
    try {
      tab.term.dispose()
    } catch {
      /* 忽略 */
    }
  }
  if (tab.termEl !== null) tab.termEl.remove()
  if (activeSid === sid) {
    activeSid = null
    // 只在普通标签里选邻居（0.19.0）：tabs 里还装着 dsh-docker 等挂进来的
    // 嵌入会话，`[...keys()].pop()` 会选中它——标签栏没有它、普通终端全
    // display:none（看起来是空面板），连接栏/胶囊还在描述一个不在标签栏
    // 里的会话
    const next = [...tabs.entries()].filter(([, t]) => t.embedded !== true).map(([key]) => key).pop() ?? null
    if (next !== null) switchTab(next)
  }
  renderTabbar()
  // 关掉的正是胶囊「讲」的那个标签时，把文案换成剩下那个活动标签自己的——
  // 否则用户关掉连不上的窗口后，那行红字还会一直挂在头上
  syncStatusToActiveTab()
  // 退出提示条跟着活动标签走：关掉的若是它，条子得跟着收起（否则描述一个没有的标签）
  applyExitBar()
  // 侧边栏入口徽标（最小化时的「运行中/总数」）与悬浮条计数
  syncEntryBadge()
  if (dockEl !== null) refreshDockCount()
  // 注意判据是「没有自己的标签了」：嵌入终端不占标签位，不该因为它而留住空面板
  if (![...tabs.values()].some((tab) => tab.embedded !== true)) closeModal()
  else persistTabs()
}

/* ============================ 嵌入式终端（0.15.0） ============================ */

/**
 * 校验并规范化 ttyTerminal 的 command：必填、单行（宿主包装层按单行拼接）。
 * open 与 mount 共用，保证两个入口的入参约束一致。
 */
function normalizeTerminalCommand(options) {
  const command = typeof options?.command === 'string' ? options.command.trim() : ''
  if (command === '') throw new Error(t('error.terminalNeedsCommand'))
  if (/[\r\n\0]/.test(command)) throw new Error(t('error.terminalCommandSingleLine'))
  return command
}

/** 由 options 组装创建帧：book > spec > 本地（三者互斥），与 open 语义一致。 */
function buildTerminalSpec(options, command) {
  if (typeof options?.book === 'string' && options.book !== '') return { t: 'ssh', name: options.book, command }
  if (options?.spec !== null && typeof options?.spec === 'object') return { t: 'ssh', ...options.spec, command }
  return { t: 'spawn', ...(typeof options?.cwd === 'string' && options.cwd !== '' ? { cwd: options.cwd } : {}), command }
}

/** 嵌入终端的尺寸跟随：挂载容器变化即 fit，并把精确尺寸同步给 PTY。 */
function observeEmbeddedResize(tab) {
  const controller = tab.controller
  if (controller === undefined || controller.observer !== null) return
  controller.observer = new ResizeObserver(() => {
    if (controller.disposed || controller.tab !== tab || tab.term === null) return
    try {
      tab.fit.fit()
    } catch {
      return // 容器还没布局（抽屉 display:none 时）
    }
    if (tab.spawned && !tab.exited) sendResize(tab)
  })
  controller.observer.observe(controller.hostEl)
}

/** 在挂载容器里建一个嵌入标签（不进标签栏、不写 sessionStorage）。 */
function createEmbeddedTab(controller, spawnSpec, label) {
  const tab = {
    sid: newSid(),
    term: null,
    fit: null,
    search: null,
    termEl: null,
    overlayEl: null,
    exited: false,
    spawned: false,
    embedded: true,
    controller,
    spawnSpec,
    label,
  }
  createTerminal(tab)
  tabs.set(tab.sid, tab)
  embeddedSids.add(tab.sid)
  controller.hostEl.appendChild(tab.termEl)
  observeEmbeddedResize(tab)
  spawnTab(tab)
  return tab
}

/** 嵌入终端的原地重建（退出后点击重开 / 宿主重启后重新跑命令）：DOM 位置不变。 */
function respawnEmbedded(old) {
  const controller = old.controller
  if (controller === undefined || controller.disposed) return undefined
  if (!old.exited) sendFrame({ t: 'kill', sid: old.sid })
  try {
    old.term?.dispose()
  } catch {
    /* 忽略 */
  }
  old.termEl?.remove()
  tabs.delete(old.sid)
  embeddedSids.delete(old.sid)
  if (controller.observer !== null) {
    controller.observer.disconnect()
    controller.observer = null
  }
  controller.tab = createEmbeddedTab(controller, old.spawnSpec, old.label)
  // respawn 换了 sid：若活动标签/胶囊正指着旧 sid，改指新 sid 并重算，
  // 否则 activeSid 悬垂、胶囊继续讲一个已经不存在的会话
  if (activeSid === old.sid) {
    activeSid = controller.tab.sid
    syncStatusToActiveTab()
  }
  return controller.tab
}

/**
 * 把终端挂到调用方提供的元素里（ttyTerminal.mount，0.15.0）。
 *
 * 与标签共用同一条 WebSocket 与会话表，但语义是「别人面板里的一块终端」：
 *   - 不进标签栏、不参与 switchTab 的显隐、不写 sessionStorage；
 *   - tty 面板关闭时不销毁（closeModal 只清自己的标签，连接也留着）；
 *   - 断线自动重连、宿主重启后按原命令重跑、resize 跟随容器，都复用既有逻辑。
 * 返回 dispose()：结束会话并卸载 DOM——调用方在自己的抽屉关闭时调用它。
 */
function mountTerminal(hostEl, options) {
  if (!(hostEl instanceof HTMLElement)) throw new Error(t('error.terminalNeedsHost'))
  const command = normalizeTerminalCommand(options)
  const spawnSpec = buildTerminalSpec(options, command)
  const label = typeof options?.label === 'string' && options.label !== '' ? options.label : undefined
  ensureStyle()
  const controller = { hostEl, tab: null, observer: null, disposed: false }
  controller.tab = createEmbeddedTab(controller, spawnSpec, label)
  // 冷启动：面板没开时也要把连接拉起来（创建帧已在 spawnTab 里挂起，onopen 补发）
  ensureSocket()
  return () => disposeEmbedded(controller)
}

/** 卸载嵌入终端：结束会话、拆 DOM，若已无其他消费者则顺手收掉连接。 */
function disposeEmbedded(controller) {
  if (controller.disposed) return
  controller.disposed = true
  if (controller.observer !== null) {
    controller.observer.disconnect()
    controller.observer = null
  }
  const tab = controller.tab
  if (tab !== null) {
    if (!tab.exited) sendFrame({ t: 'kill', sid: tab.sid })
    try {
      tab.term?.dispose()
    } catch {
      /* 忽略 */
    }
    tab.termEl?.remove()
    tabs.delete(tab.sid)
    embeddedSids.delete(tab.sid)
    controller.tab = null
  }
  // 面板没开、也没有别的嵌入终端：连接留着没意义，收掉（下次挂载会重新连）
  if (modalEl === null && !hasEmbedded() && socket !== null) {
    intentionalClose = true
    try {
      socket.close()
    } catch {
      /* 忽略 */
    }
    socket = null
  }
}

/* ============================ 右侧挂载位（ttyPanel，0.16.0） ============================ */

/**
 * 其他插件（如 dsh-docker）在终端面板里挂一块**自己的**界面，终端保持可见可交互。
 * 与 ttyTerminal.mount 互为镜像：那边是「tty 往调用方给的元素里塞终端」，这边是
 * 「tty 给调用方一个元素去 render」。
 *
 * 生命周期约定（写进 README 的客户端服务契约）：
 *   - pane 的 DOM 长在 .tt_modal 里：面板最小化 / 恢复跟着走，消费者不需要做任何事；
 *   - 面板被关闭（✕ / 宿主卸载）时，tty 先调挂载时传入的 onClose（消费者在这里
 *     unmount 自己的 React root 等），随后才摘 DOM；
 *   - 消费者主动收起用返回值的 dispose()（幂等，不会再触发 onClose）；
 *   - v1 同时只挂一个 pane：后来的 mountPane 会先收掉前一个（并通知它）。
 *   - 0.18.4 起每块 pane 记「归属标签」（`options.ownerSid`，默认当前活动标签）：
 *     切到别的标签时整块收起、切回来恢复现场；标签被关掉时面板一并收掉。
 *     挂载位是**连接级**的——凭证 / 目标来自打开它的那个标签，不认标签就会在切换后
 *     把 A 主机的文件列表留在 B 标签底下（标题与标签对不上，最坏往错主机上传）。
 */
const DOCK_DEFAULT_WIDTH = 460
const DOCK_MIN_WIDTH = 280
const DOCK_DEFAULT_HEIGHT = 320
const DOCK_MIN_HEIGHT = 160
let dockPane = null
/** 记住用户拖出来的尺寸，下次挂载沿用（同一次会话内，两个方向各记一份）。 */
let dockWidth = DOCK_DEFAULT_WIDTH
let dockHeight = DOCK_DEFAULT_HEIGHT

/** 终端面板卡片（.tt_modal）的矩形：dock 的上限与初始尺寸都以它为准。 */
function panelCardRect() {
  const card = modalEl !== null ? modalEl.querySelector('.tt_modal') : null
  const el = card !== null ? card : modalEl
  return el !== null ? el.getBoundingClientRect() : null
}

const dockMinSize = (side) => (side === 'bottom' ? DOCK_MIN_HEIGHT : DOCK_MIN_WIDTH)

/** dock 尺寸上限：面板卡片长边的 72%，给终端留足位置。 */
function dockMaxSize(side) {
  const rect = panelCardRect()
  if (rect === null) return 900
  const base = side === 'bottom' ? rect.height : rect.width
  return Math.max(dockMinSize(side), Math.round(base * 0.72))
}

function clampDockSize(side, value) {
  return Math.min(dockMaxSize(side), Math.max(dockMinSize(side), Math.round(value)))
}

/** 把折叠态 / 尺寸落到 inline style（折叠交给 CSS 的窄条样式）。 */
function applyDockGeometry() {
  const pane = dockPane
  if (pane === null) return
  if (pane.collapsed) {
    pane.el.style.width = ''
    pane.el.style.height = ''
    pane.el.style.flexBasis = ''
    return
  }
  if (pane.side === 'bottom') {
    dockHeight = clampDockSize('bottom', dockHeight)
    pane.el.style.width = ''
    pane.el.style.height = String(dockHeight) + 'px'
    pane.el.style.flexBasis = String(dockHeight) + 'px'
    return
  }
  dockWidth = clampDockSize('right', dockWidth)
  pane.el.style.height = ''
  pane.el.style.width = String(dockWidth) + 'px'
  pane.el.style.flexBasis = String(dockWidth) + 'px'
}

/** 卸载 pane：notify=true 表示由 tty 发起（先通知消费者清理）。 */
function teardownDockPane(notify) {
  const pane = dockPane
  if (pane === null) return
  dockPane = null
  pane.disposed = true
  if (notify && pane.onClose !== null) {
    try {
      pane.onClose()
    } catch (error) {
      // 消费者的清理异常不该拖垮终端面板（面板照常关）
      console.warn('[dsh-tty] ttyPanel.onClose 抛错：' + (error instanceof Error ? error.message : String(error)))
    }
  }
  try {
    pane.el.remove()
  } catch {
    /* 忽略 */
  }
  // 摘掉方向标记：下一个 pane 可能挂在另一侧
  if (workEl !== null) delete workEl.dataset.side
}

/**
 * 挂一个 pane。options：
 *   title（标题）· hint（标题右侧灰字）· side（'right' 默认 | 'bottom'）·
 *   size（初始尺寸 px：右侧 = 宽度，底部 = 高度）· min（最小尺寸 px）·
 *   ownerSid（归属标签：省略 = 当前活动标签，null = 不隶属任何标签）·
 *   onClose（被 tty 收掉时的回调）
 * 返回 handle：element（消费者 render 的宿主）· setTitle / setHint ·
 *   expand / collapse / toggle / isCollapsed · dispose()。
 *
 * 方向按内容形态挑：竖向列表 / 列表+详情（容器面板）用 right；横向宽表（SFTP
 * 文件列表、本地↔远程双栏）用 bottom —— 全宽摆得下更多列，也不挤终端宽度。
 */
function mountDockPane(options) {
  ensureModalVisible()
  if (workEl === null) throw new Error(t('error.panelNotReady'))
  if (dockPane !== null) teardownDockPane(true)
  ensureStyle()

  // 归属标签：默认 = 此刻的活动标签（连接栏 SFTP / dsh-docker 的「容器」都走这条）。
  // ownerSid: null 显式声明「不隶属任何标签」（面板开着但一个标签都没有的入口）。
  const ownerKey = resolveDockOwner(options?.ownerSid, activeSid)

  const side = options?.side === 'bottom' ? 'bottom' : 'right'
  const minSize = Math.max(side === 'bottom' ? 120 : 200, Math.round(typeof options?.min === 'number' && Number.isFinite(options.min) ? options.min : dockMinSize(side)))
  if (typeof options?.size === 'number' && Number.isFinite(options.size)) {
    const wanted = clampDockSize(side, options.size)
    if (side === 'bottom') dockHeight = wanted
    else dockWidth = wanted
  }

  const el = document.createElement('div')
  el.className = 'tt_dockPane'
  el.dataset.side = side
  workEl.dataset.side = side
  el.innerHTML =
    '<div class="tt_dockPaneResize" title="' + (side === 'bottom' ? t('panel.dragHeight') : t('panel.dragWidth')) + '"></div>' +
    '<div class="tt_dockPaneHead">' +
    '<span class="tt_dockPaneTitle"></span>' +
    '<span class="tt_dockPaneHint"></span>' +
    '<span class="tt_dockPaneSpacer"></span>' +
    '<button class="tt_dockPaneFold" type="button"></button>' +
    '<button class="tt_dockPaneClose" type="button" title="' + t('btn.closePane') + '">' + ICON_CLOSE + '</button>' +
    '</div>' +
    '<div class="tt_dockPaneBody"></div>'
  workEl.appendChild(el)

  const titleEl = el.querySelector('.tt_dockPaneTitle')
  const hintEl = el.querySelector('.tt_dockPaneHint')
  const paneBodyEl = el.querySelector('.tt_dockPaneBody')
  const foldEl = el.querySelector('.tt_dockPaneFold')
  const closeEl = el.querySelector('.tt_dockPaneClose')
  const resizeEl = el.querySelector('.tt_dockPaneResize')

  const pane = {
    el,
    element: paneBodyEl,
    disposed: false,
    collapsed: false,
    side,
    minSize,
    /** 归属标签（sid，或「不隶属任何标签」的全局面板）：切换标签时据此显隐，见 syncDockPaneVisibility。 */
    ownerKey,
    onClose: typeof options?.onClose === 'function' ? options.onClose : null,
  }

  const foldIcon = () => {
    if (side === 'bottom') return pane.collapsed ? ICON_UP : ICON_ARROW_DOWN
    return pane.collapsed ? ICON_ARROW_LEFT : ICON_ARROW_RIGHT
  }

  const setCollapsed = (value) => {
    pane.collapsed = value === true
    if (pane.collapsed) el.dataset.collapsed = '1'
    else delete el.dataset.collapsed
    foldEl.innerHTML = foldIcon()
    foldEl.title = pane.collapsed ? t('btn.expandPane') : t('btn.collapsePane')
    foldEl.setAttribute('aria-label', foldEl.title)
    applyDockGeometry()
  }

  pane.setTitle = (text) => { titleEl.textContent = typeof text === 'string' ? text : '' }
  pane.setHint = (text) => { hintEl.textContent = typeof text === 'string' ? text : '' }
  pane.isCollapsed = () => pane.collapsed === true
  pane.collapse = () => setCollapsed(true)
  pane.expand = () => setCollapsed(false)
  pane.toggle = () => setCollapsed(!pane.collapsed)
  pane.dispose = () => {
    if (pane.disposed || dockPane !== pane) return
    teardownDockPane(false)
  }

  // 拖边缘调尺寸（右侧拖左边、底部拖上边）：上限随面板卡片走，拖动期间锁文本选中
  resizeEl.addEventListener('mousedown', (event) => {
    if (event.button !== 0 || pane.collapsed) return
    event.preventDefault()
    const startX = event.clientX
    const startY = event.clientY
    const rect = el.getBoundingClientRect()
    const onMove = (moveEvent) => {
      if (side === 'bottom') {
        dockHeight = clampDockSize('bottom', Math.max(minSize, rect.height + (startY - moveEvent.clientY)))
      } else {
        dockWidth = clampDockSize('right', Math.max(minSize, rect.width + (startX - moveEvent.clientX)))
      }
      applyDockGeometry()
    }
    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.userSelect = ''
    }
    document.body.style.userSelect = 'none'
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  })
  // 双击顶边折叠 / 展开（与 docker 抽屉的手感一致）
  resizeEl.addEventListener('dblclick', () => setCollapsed(!pane.collapsed))
  foldEl.addEventListener('click', () => setCollapsed(!pane.collapsed))
  // ✕：由 tty 收掉并通知消费者（消费者在 onClose 里做自己的清理）
  closeEl.addEventListener('click', () => teardownDockPane(true))

  pane.setTitle(typeof options?.title === 'string' ? options.title : '')
  pane.setHint(typeof options?.hint === 'string' ? options.hint : '')
  setCollapsed(options?.collapsed === true)
  dockPane = pane
  // setCollapsed 里的 applyDockGeometry 此时还没认领到 pane：挂上后再落一次宽度
  applyDockGeometry()
  // 归属别的标签时挂完就收起（消费方照样 render，只是先看不见）
  syncDockPaneVisibility()
  return pane
}

/**
 * 让挂载位跟着活动标签走（0.18.4）：归属当前标签（或全局）时显示，否则整块收起。
 *
 * 只改显隐（`data-dock-hidden`）与 `.tt_work` 的排布方向，**不动 DOM、不碰消费者状态**
 * ——隐藏期间消费方的 React 树 / 在途传输都保活，切回该标签即恢复现场。终端区尺寸
 * 变化由既有的 ResizeObserver 接住，自动 refit 并把新行列数同步给 PTY。
 */
function syncDockPaneVisibility() {
  const pane = dockPane
  if (pane === null) return
  if (dockPaneVisible(pane.ownerKey, activeSid)) {
    delete pane.el.dataset.dockHidden
    if (workEl !== null) workEl.dataset.side = pane.side
    return
  }
  pane.el.dataset.dockHidden = '1'
  // 没有可见的 pane 时不留方向标记：否则终端区空着还按 column 排版
  if (workEl !== null) delete workEl.dataset.side
}

/**
 * 切到某个标签。
 *
 * `options.user === true` 表示**这次切换是用户发起的**（点标签 / 点「⋯」列表里那一项 /
 * 「+」新建 / 点「重新打开」/ 消费方 `open()` 聚焦已有标签），据此打上 `watched` 标记：
 * 只有用户自己切过去看过的标签，才在 AI 释放会话时享受「先提示再收」那一步台阶
 * （见 `holdReleasedTab`）。客户端自己顶上去的活动标签（关标签选邻居、采纳 agent 标签
 * 时没有活动标签）**不算**——4b 现场的误判就是这么来的。
 */
function switchTab(sid, options) {
  const tab = tabs.get(sid)
  if (tab === undefined) return
  // 嵌入会话不是标签页（0.19.0）：不进标签栏、由挂载方控制显隐——
  // 拒绝把它设为 activeSid（否则面板空白、连接栏描述一个看不见的会话）
  if (tab.embedded === true) return
  if (options?.user === true) tab.watched = true
  /*
   * #7④ 的台阶：AI 释放掉的会话，如果它的标签**正是你在看的那个**，先不收——
   * 你切走的那一刻再收（「看一眼再走」是正常动作，不该被当成「丢了个现场」）。
   * 收在切换之前：`closeTab` 内部对「关掉的正是活动标签」有自己的接续逻辑，
   * 这里只处理「还有别的标签可切」的情况（只剩自己时没有「切走」这回事）。
   */
  const previous = activeSid !== null ? tabs.get(activeSid) : undefined
  if (previous !== undefined && previous.releasePending === true && previous.sid !== sid && tabs.size > 1) {
    closeTab(previous.sid, { silent: true })
    if (tabs.get(sid) === undefined) return // 上面那一关把面板收掉了
  }
  activeSid = sid
  // 答案浮层属于**某个**会话：切走就收起，免得它挂在新终端上（徽标则跟着新活动标签重算）
  closeAssistMenu()
  // 连接详情 / 「⋯」都锚在旧标签的连接栏上：切走就收起，别让一块弹层指着上一台主机。
  closeConnDetailPopover()
  closeConnbarMoreMenu()
  syncAssistBadge()
  for (const [otherSid, other] of tabs) {
    // 嵌入终端的显隐由挂载方（抽屉/面板）决定，这里不碰
    if (other.embedded === true) continue
    if (other.termEl !== null) other.termEl.style.display = otherSid === sid ? '' : 'none'
  }
  if (tab.embedded !== true && bodyEl !== null && tab.termEl !== null && tab.termEl.parentElement !== bodyEl) {
    bodyEl.appendChild(tab.termEl)
  }
  // 状态条跟随活动标签：先对齐订阅（宿主懒启动采集），再按已有数据显示/收起
  syncStatsSubscription()
  applyStatsBar()
  renderTabbar()
  renderConnbar()
  // 挂载位跟着标签走：SFTP 文件浏览 / 容器面板都是连接级的（凭证 / 目标来自打开它的
  // 那个标签），切到别的标签必须收起——否则标题写着 A、底下标签是 B，最坏会往错主机上传
  syncDockPaneVisibility()
  try {
    tab.fit.fit()
  } catch {
    /* 忽略 */
  }
  if (tab.spawned && !tab.exited) {
    sendResize(tab)
  }
  // 退出态不再铺遮罩，改由顶部提示条表达（issue #7①②）；错误 / 重连中的遮罩照旧由
  // 各自的帧挂上，这里只负责把不属于当前标签的旧退出文案清掉
  showTabOverlay(tab, '')
  applyExitBar()
  // 胶囊跟着活动标签走：上一个标签留下的错误（如 SSH 握手超时）不该跟着切过来
  syncStatusToActiveTab()
}

/**
 * 标签状态点轻量刷新：只更新 dot 的颜色（ready/exit/error 时调用），
 * 避免整把重建 tabbar 打断正在进行的双击重命名。
 */
function refreshTabDot(sid) {
  if (tabbarEl === null) return
  const tab = tabs.get(sid)
  if (tab === undefined) return
  const btn = tabbarEl.querySelector(`[data-sid="${sid}"]`)
  const dot = btn?.querySelector('.tt_tabDot')
  if (dot === undefined || dot === null) return
  dot.dataset.state = tabDotState(tab)
  // 「⋯」列表可能正开着：同一个状态口径，别让它显示成旧颜色
  const menuDot = tabListMenuEl === null ? null : tabListMenuEl.querySelector('[data-sid="' + sid + '"] .tt_tabDot')
  if (menuDot !== null) menuDot.dataset.state = tabDotState(tab)
}

let tabbarRenderPending = false
function renderTabbar() {
  if (tabbarEl === null) return
  // 行内重命名进行中延后重建（0.19.0）：ready 帧等触发的全量重建会移除正在
  // 输入的 .tt_tabRename，未提交文本直接丢失；重命名结束后的下一次调用补上
  if (tabbarEl.querySelector('.tt_tabRename') !== null) {
    if (!tabbarRenderPending) {
      tabbarRenderPending = true
      setTimeout(() => {
        tabbarRenderPending = false
        renderTabbar()
      }, 1000)
    }
    return
  }
  tabbarEl.textContent = ''
  for (const [sid, tab] of tabs) {
    if (tab.embedded === true) continue // 嵌入终端不进标签栏
    const btn = document.createElement('button')
    btn.className = 'tt_tab'
    btn.dataset.sid = sid
    if (sid === activeSid) btn.dataset.active = ''
    // 标签状态点：与连接栏状态点同语义（连接中 / 活跃 / 出错 / 已退出）
    const dotEl = document.createElement('span')
    dotEl.className = 'tt_tabDot'
    dotEl.dataset.state = tabDotState(tab)
    btn.appendChild(dotEl)
    // 标签标题：SSH 标签用 label（连接名 / target），本地标签用「终端 N」
    const labelEl = document.createElement('span')
    labelEl.className = 'tt_tabLabel'
    labelEl.textContent = tabDisplayLabel(sid)
    // 双击重命名：行内 input，Enter/失焦提交（空还原），Esc 取消
    labelEl.addEventListener('dblclick', (event) => {
      event.stopPropagation()
      startTabRename(sid, btn)
    })
    const closeEl = document.createElement('span')
    closeEl.className = 'tt_tabClose'
    closeEl.title = t('btn.close')
    closeEl.innerHTML = ICON_CLOSE_SM
    // 键盘可达（0.19.0）：✕ 此前只能鼠标点（tab 本身的 Enter 走 switchTab）
    closeEl.setAttribute('role', 'button')
    closeEl.setAttribute('aria-label', t('btn.closeTabAria', { label: tab.label || '' }))
    closeEl.tabIndex = 0
    closeEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault()
        event.stopPropagation()
        closeTab(sid)
      }
    })
    // 提示里给出整句（标签栏只放得下一个字形）：隐藏状态必须有**不用右键**就能看到的地方
    btn.title = isHiddenFromAgentSpec(tab.spawnSpec)
      ? `${labelEl.textContent} — ${t('btn.hiddenMark')}`
      : labelEl.textContent
    btn.appendChild(labelEl)
    btn.appendChild(closeEl)
    btn.addEventListener('click', (event) => {
      if (event.target.closest('.tt_tabClose') !== null) {
        event.stopPropagation()
        closeTab(sid)
        return
      }
      switchTab(sid, { user: true })
    })
    tabbarEl.appendChild(btn)
  }
  // 活动标签滚进视野：标签多了以后它可能被挤在可视区外，而「切过去了但看不见」比没切更迷惑。
  // block/inline 都用 nearest → 已经可见时**不动**，所以不会跟用户的手动滚动打架。
  const activeEl = tabbarEl.querySelector('[data-active]')
  if (activeEl !== null && typeof activeEl.scrollIntoView === 'function') {
    activeEl.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  // 「+」新建按钮**不在这里**：它是 .tt_tabs 的兄弟（同在外壳 .tt_tabbar 里）、由
  // openModal 接线一次。塞进 tabbarEl 就会变成滚动内容（D89）。
  syncTabOverflow()
  // 列表的重算在上面那条里（syncTabOverflow 覆盖了「渲染 / 滚动 / 面板变宽」三个入口）；
  // 这里只管一个收尾：标签被关到一个不剩时，空列表没有意义
  if (tabListMenuEl !== null && tabs.size === 0) closeTabListMenu()
}

/**
 * 标签栏溢出状态（0.23.0）：一条函数维护两件事，它们的输入完全相同（溢出与否 + 滚到哪）：
 *   ① 两侧渐隐 `data-edge`——滚动条已隐藏（见 tty.css 的 .tt_tabs），得有别的东西告诉
 *      用户「那边还有标签」：`end` = 右边还有、`start` = 左边还有、`both` = 中间；
 *      不溢出时**删掉属性**，于是完全没有遮罩。
 *   ② 「⋯」标签列表入口的显隐——它是兜底：渐隐只提示得出「还有」，提示不出「还有哪几个」，
 *      10 个以上标签时找会话就成了盲找。
 */
function syncTabOverflow() {
  if (tabbarEl === null) return
  const max = tabbarEl.scrollWidth - tabbarEl.clientWidth
  const overflow = max > 1
  const panelTabs = panelTabCount(tabListForBulk())
  /*
   * #7③：「⋯」不再只在溢出时出现——面板里攒着**已退出的标签**时，它是「清理」的入口
   * （不出现的话，47 个死标签只能一个一个点标签上的 ✕）。
   *
   * 0.29.0 起再放宽一格：**标签 ≥ 2 个就在**。它现在同时是「关闭其他 / 关闭左侧 / 关闭右侧」的
   * 可见入口（右键是快路径，但「不试右键就不知道」不能是唯一出路）；标签只剩一个时
   * 没有任何可管理的对象，那才是噪音，照旧藏起来（`≥ 2` 这个门槛也正好让
   * D89 的「单标签时『+』紧贴页签」与 D90/「⋯」的既有断言原样成立）。
   */
  const moreNeeded = overflow || exitedPanelTabs().length > 0 || panelTabs >= 2
  if (tabMoreEl !== null) {
    tabMoreEl.hidden = !moreNeeded
    // 条数按**标签栏上的**标签算：`tabs.size` 把其他插件挂进来的嵌入终端也算进去了
    if (moreNeeded) tabMoreEl.title = t('btn.tabListTitle', { n: String(panelTabs) })
    // 入口藏起来时菜单不能还挂着
    else if (tabListMenuEl !== null) closeTabListMenu()
  }
  if (!overflow) {
    delete tabbarEl.dataset.edge
    // 列表内容还有「与溢出无关」的那半（清理行的条数与已退出标签的出现 / 消失）：
    // 非溢出路径以前直接 return，菜单开着时那份名单就会停在旧状态
    if (tabListMenuEl !== null) renderTabListItems()
    return
  }
  const moreLeft = tabbarEl.scrollLeft > 1
  const moreRight = tabbarEl.scrollLeft < max - 1
  tabbarEl.dataset.edge = moreLeft && moreRight ? 'both' : moreRight ? 'end' : 'start'
  // 列表只列「看不见的」→ 它的内容取决于滚到哪：滚动（含自动 scrollIntoView）时重算，
  // 否则用户滚一下标签栏，菜单里那份名单就过期了
  if (tabListMenuEl !== null) renderTabListItems()
}

/** 标签状态点口径（标签栏 / 「⋯」列表共用一份，免得两处漂）：连接中 / 活跃 / 出错 / 已退出。 */
function tabDotState(tab) {
  return tab.exited ? 'exited' : tab.live === true ? 'connected' : tab.errored === true ? 'error' : 'connecting'
}

/**
 * 滚轮 → 横向滚动（0.23.0）：滚动条隐藏后，触控板横扫本来就能滚，但**鼠标滚轮的纵向
 * delta 在只支持横向滚动的容器上不会自动换轴**（Chromium 要按 Shift），于是鼠标用户
 * 根本滚不动标签栏。这里把纵向 delta 映射成 scrollLeft；滚到头就不拦截，让滚轮继续
 * 做它本来该做的事（滚页面）——不吞事件比「滚不动了还卡住页面」强。
 */
function onTabbarWheel(event) {
  if (tabbarEl === null) return
  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return // 触控板横扫：交给浏览器
  const max = tabbarEl.scrollWidth - tabbarEl.clientWidth
  if (max <= 1) return
  const next = Math.max(0, Math.min(max, tabbarEl.scrollLeft + event.deltaY))
  if (next === tabbarEl.scrollLeft) return // 已经到头：不吞事件
  event.preventDefault()
  tabbarEl.scrollLeft = next
}

/* ================================ 连接栏 ================================ */

/** 隧道规则展示（与设置卡片同语义的轻量副本，供连接栏弹层使用）。 */
function tunnelRuleText(tunnel) {
  return tunnel?.direction === 'remote'
    ? t('meta.tunnelRemote', { host: tunnel.remoteHost || '127.0.0.1', port: String(tunnel.remotePort ?? 0), local: String(tunnel.localTargetPort ?? 0) })
    : t('meta.tunnelLocal', { local: String(tunnel?.localPort ?? 0), host: tunnel?.remoteHost ?? '?', port: String(tunnel?.remotePort ?? 0) })
}

/**
 * 连接栏（仅 SSH 标签显示，本地终端 / 无会话时整栏隐藏，会话退出等状态由
 * 终端体内遮罩表达）：左侧状态点 + 目标（user@host:port / 连接名），右侧
 * 扩展按钮区（图标 + 文字）——SFTP（复用该标签的连接规格，凭证不重复录入）
 * 与 隧道 N（有启用隧道时，弹层看实时状态）；已退出标签放「重新打开」。
 * 随 switchTab 与会话状态事件刷新。
 */
function renderConnbar() {
  if (connbarEl === null || connTargetEl === null || connActionsEl === null || connDotEl === null) return
  connActionsEl.textContent = ''
  const tab = activeTab()
  const spec = tab?.spawnSpec ?? {}
  if (tab === undefined || spec.t !== 'ssh') {
    connbarEl.dataset.hidden = ''
    return
  }
  delete connbarEl.dataset.hidden
  const port = Number(spec.port)
  // 持久状态徽标：ready.persist=true → 已由 tmux 托管；规格请求了持久但
  // ready 没带（远程无 tmux 降级等）→ 常驻提示「未持久化」，不再只靠 spawn
  // 时的一行灰字（容易滚走被忽略）
  connTargetEl.textContent = typeof tab.target === 'string' && tab.target !== ''
    ? tab.target
    : typeof spec.name === 'string' && spec.name !== ''
      ? spec.name
      : String(spec.username ?? '') + '@' + String(spec.host ?? '') + (Number.isInteger(port) && port !== 22 ? ':' + port : '')
  // 持久状态单独成徽标（不再拼进目标文本里），一眼能分辨「已托管 / 未持久化」
  if (connBadgeEl !== null) {
    if (tab.persistTmux === true) {
      connBadgeEl.textContent = 'tmux'
      connBadgeEl.dataset.state = 'ok'
      connBadgeEl.title = t('status.tmuxPersistedTitle')
    } else if (spec.persist === true && tab.spawned === true) {
      connBadgeEl.textContent = t('status.notPersisted')
      connBadgeEl.dataset.state = 'warn'
      connBadgeEl.title = t('status.tmuxUnavailableTitle')
    } else {
      connBadgeEl.textContent = ''
      delete connBadgeEl.dataset.state
      connBadgeEl.removeAttribute('title')
    }
  }
  // 跳板机徽标：只在配了跳板机时出现（连的是哪台 bastion 不该靠记）；标题带完整地址。
  // 与 tmux 徽标并排、同一套 .tt_connBadge 皮肤（data-state=info）。
  if (connJumpBadgeEl !== null) {
    const jump = jumpLabelOf(resolvedTabSpec(tab).jump)
    if (jump !== '') {
      connJumpBadgeEl.textContent = t('connDetail.jumpBadge')
      connJumpBadgeEl.dataset.state = 'info'
      connJumpBadgeEl.title = t('connDetail.jumpBadgeTitle', { label: jump })
    } else {
      connJumpBadgeEl.textContent = ''
      delete connJumpBadgeEl.dataset.state
      connJumpBadgeEl.removeAttribute('title')
    }
  }
  // 左侧地址可点开「连接详情」（跳板机 / 代理 / 认证 / 持久化 / 最近状态）
  connTargetEl.title = t('connDetail.clickHint')
  const state = tab.exited ? 'exited' : tab.live === true ? 'connected' : tab.errored === true ? 'error' : 'connecting'
  connDotEl.dataset.state = state
  connDotEl.title = state === 'connected' ? t('status.connected') : state === 'connecting' ? t('status.connecting') : state === 'error' ? t('status.errored') : t('status.exited')
  const action = (icon, label, title, onClick) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'tt_toolBtn tt_connAct'
    btn.title = title
    // icon 为内置图标常量，label 文本走 textContent（用户数据不进 innerHTML）
    btn.innerHTML = icon + '<span></span>'
    btn.lastElementChild.textContent = label
    btn.addEventListener('click', onClick)
    connActionsEl.appendChild(btn)
  }
  /*
   * 命令标签（spawnSpec.command 非空）不展示扩展按钮区。
   *
   * 那些扩展都作用于**连接本身**：SFTP 浏览这条连接、隧道状态、第三方注册的面板（如
   * dsh-docker 的容器面板）。而命令标签的语义是「在那条连接上跑一条命令」——给它挂上
   * SFTP 只会误导：用户以为在看容器里的文件，实际浏览的是宿主机。内置动作与第三方动作
   * 走同一个工厂集合，所以拦住这一处即全覆盖。
   *
   * 退出态的重开入口**不靠这里**：终端体内的浮层本来就有「点击重新打开」。
   *
   * 判据用 spawnSpec.command，而不是新加一个标签字段：command 已经跟着标签持久化、规格
   * 留存、刷新恢复、tmux 重跑全链路走；新字段只活在内存里，刷新一次按钮就又冒出来了。
   */
  if (typeof spec.command === 'string' && spec.command !== '') return
  // 内置动作与第三方扩展同一通道（见文件上方 connbarActions）；单个工厂抛错只记
  // 日志，不影响连接栏与其他按钮
  const bookName = typeof spec.name === 'string' ? spec.name : ''
  for (const factory of connbarActions) {
    try {
      factory({ tab, spec, bookName, addAction: action })
    } catch (error) {
      console.warn('[dsh-tty] connbar action failed: ' + (error instanceof Error ? error.message : String(error)))
    }
  }
  /*
   * 「⋯」**恒排最后**（不随注册顺序）：它是动作区的溢出入口，第三方动作（dsh-docker 的「容器」）
   * 是在 tty 之后才注册的——放进注册通道里就会被顶到「容器」左边，看起来像「更多」只管住它
   * 前面那几个。这里在全部工厂跑完之后再追加，保证它永远是最后一颗。
   */
  if (entryVisible) {
    action(ICON_MORE, t('btn.more'), t('btn.moreTitle'), (event) => openConnbarMoreMenu(event.currentTarget, bookName, tab))
  }
}

/**
 * 连接栏「⋯」更多菜单。
 *
 * 低频入口的落脚点：连接栏宽度优先给标签条，常驻按钮只留高频项（SFTP / 容器 / 已有隧道）。
 * 2026-10-31 起菜单里是三类：端口转发（**只在没配启用隧道时**——配了的话常驻按钮已经在）、
 * 复制连接信息、复制 SSH 命令。内联连接（bookName 为空）只看到后两项。
 */
function openConnbarMoreMenu(anchor, bookName, tab) {
  if (connbarMoreEl !== null) {
    closeConnbarMoreMenu()
    return
  }
  const menu = document.createElement('div')
  menu.className = 'tt_addMenu tt_connMore'
  connbarMoreEl = menu
  // 不给"跳转设置卡片"的假按钮：宿主没有开放程序化导航到设置面板的接口（实测
  // dsh-client-ui-settings 没有暴露 openSettings / 路由 hash），做了也只能是个不动的
  // 按钮。改成**把路径写清楚**——用户照着一句话就能找到，比一个点了没反应的跳转强。
  let hasTunnelItem = false
  if (bookName !== '' && tunnelCountFor(bookName) === 0) {
    addMenuItem(menu, t('panel.tunnels'), t('hint.tunnelsSettings'), () => {
      closeConnbarMoreMenu()
      openTunnelPopover(anchor, bookName)
    }, undefined, ICON_TUNNEL)
    hasTunnelItem = true
  }
  if (hasTunnelItem) {
    const sep = document.createElement('div')
    sep.className = 'tt_addMenuSep'
    menu.appendChild(sep)
  }
  addMenuItem(menu, t('btn.copyConn'), t('btn.copyConnTitle'), () => {
    closeConnbarMoreMenu()
    void copyConnectionText(tab, 'info')
  }, undefined, ICON_LINK)
  addMenuItem(menu, t('btn.copySshCommand'), t('btn.copySshCommandTitle'), () => {
    closeConnbarMoreMenu()
    void copyConnectionText(tab, 'ssh')
  }, undefined, TERMINAL_ICON)
  document.body.appendChild(menu)
  const rect = anchor.getBoundingClientRect()
  const width = menu.offsetWidth
  const preferRight = rect.left + width > window.innerWidth - 8
  const left = preferRight ? rect.right - width : rect.left
  menu.style.left = Math.max(8, Math.min(left, window.innerWidth - width - 8)) + 'px'
  menu.style.top = rect.bottom + 6 + 'px'
  const onDocMouseDown = (event) => {
    if (connbarMoreEl !== menu) return
    if (menu.contains(event.target) || anchor.contains(event.target)) return
    closeConnbarMoreMenu()
  }
  connbarMoreDismiss = onDocMouseDown
  setTimeout(() => document.addEventListener('mousedown', onDocMouseDown, true), 0)
}

/**
 * 「⋯」里的两个复制项：`info` = 连接信息多行文本，`ssh` = 一条可执行命令。
 *
 * 失败由 `copyTerminalText` 统一报（非 secure context 下会说明），成功给一条 4s 的
 * toast——不把「已复制」写进状态胶囊（那会让它一直挂着，直到下一条真实状态覆盖）。
 */
async function copyConnectionText(tab, mode) {
  const spec = resolvedTabSpec(tab)
  // 连接簿条目后来被改过时，真正连上的是宿主 `ready` 帧回来的那个地址——目标行用它
  const targetText = tab !== undefined && tab !== null && typeof tab.target === 'string' ? tab.target : ''
  const text = mode === 'ssh' ? sshCommandOf(spec) : connCopyText(spec, t, { targetText })
  if (text === '') return
  if (await copyTerminalText(text)) showToast(t('msg.connCopied'), 'info')
}

function closeConnbarMoreMenu() {
  if (connbarMoreDismiss !== null) {
    document.removeEventListener('mousedown', connbarMoreDismiss, true)
    connbarMoreDismiss = null
  }
  if (connbarMoreEl !== null) {
    connbarMoreEl.remove()
    connbarMoreEl = null
  }
}

/**
 * 连接详情弹层：点连接栏左侧的 `user@host:port` 打开。
 *
 * 只读：数据全来自会话的 `spawnSpec` 与标签状态（跳板机 / 代理命令 / 认证方式 /
 * 持久化 / 最近状态）。改连接仍走设置卡片——宿主没有开放设置导航接口，这里只写路径，
 * 不做假按钮。
 */
function openConnDetailPopover(anchor, tab) {
  if (connPopoverEl !== null) {
    closeConnDetailPopover()
    return
  }
  closeTunnelPopover()
  closeConnbarMoreMenu()
  const spec = resolvedTabSpec(tab)
  const pop = document.createElement('div')
  pop.className = 'tt_connPop'
  const title = document.createElement('div')
  title.className = 'tt_connPopTitle'
  title.textContent = t('connDetail.title')
  pop.appendChild(title)
  const rows = connDetailRows(spec, {
    targetText: typeof tab.target === 'string' ? tab.target : '',
    persistTmux: tab.persistTmux === true,
    persistRequested: tab.spawnSpec?.persist === true && tab.spawned === true,
    statusText: typeof tab.statusText === 'string' ? tab.statusText : '',
  }, t)
  for (const row of rows) {
    const line = document.createElement('div')
    line.className = 'tt_connPopRow'
    const label = document.createElement('span')
    label.className = 'tt_connPopLabel'
    label.textContent = t('connDetail.' + row.id)
    const value = document.createElement('span')
    value.className = 'tt_connPopValue'
    value.textContent = row.value
    value.title = row.value
    line.appendChild(label)
    line.appendChild(value)
    pop.appendChild(line)
  }
  const hint = document.createElement('span')
  hint.className = 'tt_cardHint'
  hint.textContent = t('connDetail.hint')
  pop.appendChild(hint)
  document.body.appendChild(pop)
  connPopoverEl = pop
  const rect = anchor.getBoundingClientRect()
  const width = pop.offsetWidth
  pop.style.top = String(rect.bottom + 6) + 'px'
  pop.style.left = String(Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))) + 'px'
  const onDocMouseDown = (event) => {
    if (connPopoverEl !== pop) return
    if (pop.contains(event.target) || anchor.contains(event.target)) return
    closeConnDetailPopover()
  }
  connPopoverDismiss = onDocMouseDown
  setTimeout(() => document.addEventListener('mousedown', onDocMouseDown, true), 0)
}

function closeConnDetailPopover() {
  if (connPopoverDismiss !== null) {
    document.removeEventListener('mousedown', connPopoverDismiss, true)
    connPopoverDismiss = null
  }
  if (connPopoverEl !== null) {
    connPopoverEl.remove()
    connPopoverEl = null
  }
}

let tunnelPopoverEl = null
let tunnelPopoverDismiss = null
/** 连接详情弹层（点连接栏左侧地址打开）：与 tunnelPopover 同一套两件套。 */
let connPopoverEl = null
let connPopoverDismiss = null
/** 连接栏「⋯」更多菜单的元素与外部点击卸载回调（同 tunnelPopover 的两件套）。 */
let connbarMoreEl = null
let connbarMoreDismiss = null

function closeTunnelPopover() {
  if (tunnelPopoverDismiss !== null) {
    document.removeEventListener('mousedown', tunnelPopoverDismiss, true)
    tunnelPopoverDismiss = null
  }
  if (tunnelPopoverEl !== null) {
    tunnelPopoverEl.remove()
    tunnelPopoverEl = null
  }
}

/** 隧道状态弹层：该连接簿条目的启用隧道 + 实时状态（编辑仍在设置卡片）。 */
function openTunnelPopover(anchor, bookName) {
  if (tunnelPopoverEl !== null) {
    closeTunnelPopover()
    return
  }
  closeConnDetailPopover()
  closeConnbarMoreMenu()
  const pop = document.createElement('div')
  pop.className = 'tt_tunnelPop'
  const title = document.createElement('div')
  title.className = 'tt_tunnelPopTitle'
  title.textContent = t('panel.tunnelsFor', { name: bookName })
  pop.appendChild(title)
  const listEl = document.createElement('div')
  listEl.textContent = t('list.loading')
  pop.appendChild(listEl)
  const hint = document.createElement('span')
  hint.className = 'tt_cardHint'
  hint.textContent = t('hint.tunnelsCard')
  pop.appendChild(hint)
  document.body.appendChild(pop)
  tunnelPopoverEl = pop
  const rect = anchor.getBoundingClientRect()
  pop.style.top = String(rect.bottom + 6) + 'px'
  pop.style.left = String(Math.max(8, rect.right - 340)) + 'px'
  const onDocMouseDown = (event) => {
    if (tunnelPopoverEl !== pop) return
    if (pop.contains(event.target) || anchor.contains(event.target)) return
    closeTunnelPopover()
  }
  tunnelPopoverDismiss = onDocMouseDown
  setTimeout(() => document.addEventListener('mousedown', onDocMouseDown, true), 0)
  void (async () => {
    let statusList = []
    try {
      const res = await fetch('/api/dsh-tty/tunnels', { cache: 'no-store' })
      const data = await res.json()
      if (data.ok && Array.isArray(data.tunnels)) statusList = data.tunnels
    } catch {
      /* 状态获取失败：按无状态渲染 */
    }
    if (tunnelPopoverEl !== pop) return // 弹层已被关闭
    listEl.textContent = ''
    const mine = tunnelsCache.filter((tunnel) => tunnel?.bookName === bookName && tunnel?.enabled !== false)
    if (mine.length === 0) {
      const empty = document.createElement('span')
      empty.className = 'tt_cardHint'
      empty.textContent = t('list.noActiveTunnels')
      listEl.appendChild(empty)
      return
    }
    for (const tunnel of mine) {
      const st = statusList.find((s) => s?.name === tunnel?.name)
      const state = st?.state ?? 'stopped'
      const row = document.createElement('div')
      row.className = 'tt_tunnelPopRow'
      const dot = document.createElement('span')
      dot.className = 'tt_connDot'
      dot.dataset.state = state === 'active' ? 'connected' : state === 'error' ? 'error' : 'connecting'
      const text = document.createElement('span')
      text.className = 'tt_connTarget'
      text.title = String(st?.error ?? st?.lastForwardError ?? '')
      // fatal（本地监听失败等）不会自愈：只写 state 会让人一直等「连接中」（D58）
      text.textContent = tunnelRuleText(tunnel) + ' · ' + state + (st?.fatal === true ? t('status.fatalSuffix') : '')
      row.appendChild(dot)
      row.appendChild(text)
      listEl.appendChild(row)
    }
  })()
}

/** 标签显示序号（按创建顺序，简化：Map 序 +1）。 */
function tabCounterLabel(sid) {
  let index = 1
  for (const key of tabs.keys()) {
    if (key === sid) return String(index)
    index += 1
  }
  return String(index)
}

/** 行内重命名标签：Enter/失焦提交（空则还原默认），Esc 取消；写回持久化。 */
function startTabRename(sid, tabBtn) {
  const tab = tabs.get(sid)
  if (tab === undefined || tabBtn.querySelector('.tt_tabRename') !== null) return
  const labelEl = tabBtn.querySelector('.tt_tabLabel')
  if (labelEl === null) return
  const input = document.createElement('input')
  input.className = 'tt_tabRename'
  input.value = tab.label || t('panel.tabLabel', { n: tabCounterLabel(sid) })
  labelEl.replaceWith(input)
  input.focus()
  input.select()
  let done = false
  const commit = () => {
    if (done) return
    done = true
    const value = input.value.trim()
    tab.label = value !== '' ? value : undefined
    renderTabbar()
    persistTabs()
  }
  const cancel = () => {
    if (done) return
    done = true
    renderTabbar()
  }
  input.addEventListener('keydown', (event) => {
    event.stopPropagation()
    if (event.key === 'Enter') commit()
    else if (event.key === 'Escape') cancel()
  })
  input.addEventListener('blur', commit)
  input.addEventListener('click', (event) => event.stopPropagation())
}

/* ============================ 「+」菜单 / SSH 连接 ============================ */

/** 连接簿缓存同步：config 快照里带 sshHosts 时整体覆盖（设置卡片保存后也走这里）。 */
let tunnelsCache = []
/** SFTP 界面风格缓存（dialog 单窗体 / dual 双栏）：config 快照与设置保存同步。 */
let sftpStyleCache = 'dialog'
/** 会话持久化模式缓存（off / tmux）：config 快照与设置保存同步，控制「+」菜单与 SSH 对话框的持久入口。 */
let persistenceCache = 'off'
/**
 * 「打开面板时开什么」的配置缓存（0.40.0，issue #29）：`local` / `ask` / `book:<条目名>`。
 * 解析与决策在 `startup-intent.js`（纯模块 + 单测），这里只留缓存。
 */
let startupCache = 'local'
/**
 * 「这次面板打开还欠一次启动决策」（0.40.0）：由 `openModal()` 置位、决策一次即清。
 *
 * 为什么需要这个一次性标记：`afterSocketOpenInner()` 在 **socket 重连**时也会跑一遍，
 * 那时面板可能还是空的（ask 模式下用户把菜单点掉了）——没有标记的话，网络抖一下
 * 菜单就自己冒出来一次。最小化再恢复走的是 `restoreModal()`，根本不会重新进这里。
 */
let startupPending = false
/** SFTP 传输限制缓存（0 = 不限）：跟随 config 快照，浏览器侧执行。 */
let sftpLimitsCache = { maxDownloadMb: 1024, maxUploadMb: 2048, maxUploadFiles: 1000 }
/**
 * 下载默认落点（0.41.3，宿主算好随 config 下发）：大文件走宿主直传时拿它拼 `localPath`。
 * 空串 = 还没拿到快照 / 老宿主 —— 那种情况一律退回浏览器通道（见 `pickDownloadSink`）。
 */
let downloadDirCache = ''
/** 下载通道策略（0.41.4）：'auto' 按体积与本机判定；'browser' 强制浏览器 Blob。 */
let downloadModeCache = 'auto'
/** 传输完成提醒（0.41.6）：默认开；关掉后连通知权限都不会去要。 */
let notifyOnTransferDoneCache = true
/*
 * 宿主是不是就在本机（loopback）。**不能看 `location.host`**：桌面版页面 origin 是
 * `dsh-app://app`，host 是 `app`，看 location 会把本机宿主误判成远程 —— 那正是 ws-url.js
 * 记过的教训（D61）。真实宿主基址只认宿主注入的 `__DSH_TRANSPORT__.streamBaseUrl`。
 * 懒算一次：preload 的注入时机在模块求值之后，早算会拿到 undefined。
 */
let hostLocalCache
const hostIsLocal = () => {
  if (hostLocalCache !== undefined) return hostLocalCache
  try {
    const base = globalThis.__DSH_TRANSPORT__?.streamBaseUrl ?? document.baseURI
    hostLocalCache = isLoopbackHost(new URL(base, document.baseURI).hostname)
  } catch {
    hostLocalCache = false
  }
  return hostLocalCache
}
/**
 * SFTP 列表是否显示隐藏文件（`.` 开头）：**只用 localStorage 记，不进宿主配置**
 * （0.25.0）。理由与 sftpStyle 不同：这是「这次看不看得到」，不是插件行为配置；
 * 塞进配置会让每个窗口的临时切换都变成一次 settings 写入。跨窗口共享才有意义，
 * 所以走 localStorage 而不是 sessionStorage。
 */
const HIDDEN_KEY = 'dsh-tty:show-hidden'
let showHiddenCache = (() => {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1'
  } catch {
    return false
  }
})()

/** 切换「显示隐藏文件」并广播给已打开的双栏（两栏同步，状态行立即反映）。 */
function setShowHidden(next) {
  showHiddenCache = next === true
  try {
    localStorage.setItem(HIDDEN_KEY, showHiddenCache ? '1' : '0')
  } catch {
    /* 隐私模式 / 配额满：内存态照常生效 */
  }
  for (const listener of showHiddenListeners) {
    try {
      listener(showHiddenCache)
    } catch {
      /* 单个面板出错不影响其它 */
    }
  }
}
/** 已打开的双栏面板的刷新回调（关闭时移除）。 */
const showHiddenListeners = new Set()
/**
 * 双栏面板的收尾钩子（`openSftpDual` 挂，`closeSftpDialog` 调）：摘掉那些登记在
 * 模块级集合上的监听。单窗体不需要它——它的状态全在闭包里。
 */
let sftpDualCleanup = null
/** 宿主并发会话上限与最近一次查询的存活会话数（新增标签的前置校验用）。 */
let maxSessionsCache = null
/**
 * ProxyCommand 闸门缓存（默认关）：config 快照与设置保存同步。
 *
 * 用途只有一个——SSH 对话框里如实说明这条字段**现在生效不生效**（关着时配了也不会执行，
 * 试连会点名开关）。它**不是**安全边界：真正的闸门在宿主侧（关着时连接明确失败）。
 */
let allowProxyCommandCache = false
/** 这条能力是否**获宿主授权**（只读快照）。未授权时界面上那个开关点不动，要说明怎么授权。 */
let allowProxyCommandGrantedCache = false
let liveSessionCount = null
/**
 * 终端外观缓存（0.34.0）：`/api/dsh-tty/config` 的 terminal* / sidebarHostAlign，createTerminal
 * 读取；值变了就地重绘已有终端。默认值等于宿主 schema 的默认值（= 0.33 的硬编码值），
 * 所以 config 还没到时界面不会跳变。
 *
 * 「字体栈怎么拼」「新快照要不要重排」这两条判据在 `terminal-look.js`（纯模块 + 单测，
 * 客户端规则 ②）；这里只留缓存与作用到 xterm 的那一步。
 */
let terminalLookCache = { ...TERMINAL_LOOK_DEFAULTS }
/** 侧栏入口是否与宿主 `.panelRow` 对齐（宽度 / 内边距 / 字号 / 图标）。 */
let sidebarHostAlignCache = false
/* ============================ 入口显隐闸门 ============================ */

/**
 * 侧栏「终端」入口与连接栏内置动作的显隐：config 确认「插件已禁用」
 * （enabled === false）后收起，其余情况（含 config 拉取失败）保持显示——只对
 * 确认禁用收起，避免瞬时故障把没禁用用户的入口藏掉。entryGate 由 apply 挂载
 * 期间注入（null = 已卸载，迟到的缓存刷新不允许再把入口挂回来）。
 */
let entryGate = null
let entryVisible = false

function setEntryVisible(visible) {
  entryVisible = visible
  if (entryGate !== null) entryGate.set(visible)
}

/** 由 config 推进入口显隐：仅「确认 enabled:false」收起；顺带热生效状态条开关。 */
function syncEntryFromConfig(config) {
  setEntryVisible(!(config !== null && typeof config === 'object' && config.enabled === false))
  if (config !== null && typeof config === 'object' && typeof config.statsEnabled === 'boolean' && config.statsEnabled !== statsEnabledCache) {
    statsEnabledCache = config.statsEnabled
    // 热生效：关闭即退订 + 收起（宿主侧同时停表）；打开即重新订阅（幂等）
    syncStatsSubscription()
    applyStatsBar()
  }
}

/**
 * 把被程序写掉的光标外观纠回配置值（判据在 `terminalLookDrift`，全屏 TUI 让位）。
 *
 * 抓的时机是**每批 PTY 输出解析完**（`onWriteParsed`）：zle 的 `?12l` / `\e[6 q` 就在
 * 提示符那一批输出里，同一批解析完立刻写回，用户看不到闪断。
 */
function enforceTerminalLook(term) {
  if (term === undefined || term === null) return
  try {
    const buffer = term.buffer === undefined ? null : term.buffer.active
    const patch = terminalLookDrift(
      { cursorStyle: terminalLookCache.cursorStyle, cursorBlink: terminalLookCache.cursorBlink },
      { cursorStyle: term.options.cursorStyle, cursorBlink: term.options.cursorBlink },
      buffer === null || buffer === undefined ? 'normal' : String(buffer.type),
    )
    if (patch.cursorStyle !== undefined) term.options.cursorStyle = patch.cursorStyle
    if (patch.cursorBlink !== undefined) term.options.cursorBlink = patch.cursorBlink
  } catch {
    /* 已 dispose 的终端：忽略 */
  }
}

/** 外观改了：把新选项写进每个已存在的终端，重排行列并把新尺寸报给 PTY（热生效）。 */
function applyTerminalLook() {
  for (const tab of tabs.values()) {
    const term = tab.term
    if (term === undefined || term === null) continue
    try {
      term.options.fontFamily = terminalFontFamilyValue(terminalLookCache.fontFamily)
      term.options.fontSize = terminalLookCache.fontSize
      term.options.cursorStyle = terminalLookCache.cursorStyle
      term.options.cursorBlink = terminalLookCache.cursorBlink
      term.options.lineHeight = terminalLookCache.lineHeight
    } catch {
      continue // 已 dispose 的终端
    }
    refitTerminal(tab)
    sendResize(tab)
  }
}

/**
 * 挑一行「宿主自己的侧栏条目」当几何参照。
 *
 * 取**后代里**的 `.panelRow`（类名带 hash 前缀，只能按子串匹配）：宿主的插件行都在侧栏的
 * 滚动区里，不是 root 的直接子元素——2026-11-12 实测就栽在这一点上（只查 `root.children`
 * 会找不到，退回「新建会话」那一行，而它是另一套几何）。跳过本插件与其它插件自建的入口。
 * 一行 `.panelRow` 都没有时才退回「新建会话」按钮；都拿不到返回 undefined，
 * 由调用方保持 CSS 默认几何。
 */
function hostRowReference(root, entry) {
  const pluginEntry = '[data-dsh-global-search-entry], [data-dsh-rss-entry], [data-dsh-taskboard-entry], [data-dsh-ssh-entry], [data-dsh-tty-entry], [data-dsh-docker-entry]'
  for (const row of root.querySelectorAll('[class*="panelRow"]')) {
    if (row === entry || !(row instanceof HTMLElement)) continue
    if (row.matches(pluginEntry) || row.querySelector(pluginEntry) !== null) continue
    return row
  }
  return newSessionButton(root)
}

/**
 * 把宿主侧栏行的**实际几何**写成入口上的 CSS 变量（见 `sidebar-metrics.js` 的文件头）。
 *
 * 为什么要量而不是写死：宿主的行高会随版本变（rc.1 是 36px/7px、rc.2 是 32px/5px），
 * 而它既没暴露行高类令牌、客户端也拿不到宿主版本号。量到就套、量不到就什么都不写，
 * CSS 的 `var(--tt-host-*, 兜底)` 会接手。
 */
function applyHostRowMetrics(entry) {
  const root = entry.parentElement
  if (root === null) return
  const reference = hostRowReference(root, entry)
  if (reference === undefined) return
  const style = typeof getComputedStyle === 'function' ? getComputedStyle(reference) : undefined
  for (const [name, value] of hostRowCssVars(hostRowMetrics(style))) {
    entry.style.setProperty(name, value)
  }
}

/**
 * 让**单个**入口与当前配置一致：属性决定 CSS 要不要套对齐几何，变量给它宿主行的实际尺寸。
 *
 * 两个出口共用它（`applySidebarHostAlign` 批量、`mountSidebarEntry` 单点；tty D107）——
 * 2026-11-12 实测踩到的形状：入口往往在配置到达**之前**就建好了（`createSidebarEntry` 那时
 * 看到的是默认 false），而配置到达时 `applySidebarHostAlign` 只遍历**已存在**的入口；
 * 于是「配置晚到 + 入口后建」这一路会只量了尺寸却没加属性，症状是「对齐开关打开了、
 * 但入口没变」。抽成一个函数，两条路就不会再漂开。
 */
function syncEntryHostAlign(entry) {
  if (sidebarHostAlignCache) {
    entry.dataset.hostAlign = '1'
    applyHostRowMetrics(entry)
    return
  }
  delete entry.dataset.hostAlign
  // 关掉即撤掉变量，避免下次打开时沿用上一次量的旧值
  for (const name of ['--tt-host-min-height', '--tt-host-pad-top', '--tt-host-pad-bottom']) {
    entry.style.removeProperty(name)
  }
}

/** 侧栏入口对齐开关：入口是动态挂载的，按 DOM 查一遍再写属性（热生效）。 */
function applySidebarHostAlign() {
  for (const entry of document.querySelectorAll('[data-dsh-tty-entry]')) {
    syncEntryHostAlign(entry)
  }
}

function syncSshHostsCache(config) {
  syncEntryFromConfig(config)
  if (config !== null && typeof config === 'object' && Array.isArray(config.sshHosts)) {
    sshHostsCache = config.sshHosts
  }
  if (config !== null && typeof config === 'object' && Array.isArray(config.tunnels)) {
    tunnelsCache = config.tunnels
  }
  if (config !== null && typeof config === 'object' && (config.sftpStyle === 'dual' || config.sftpStyle === 'dialog')) {
    sftpStyleCache = config.sftpStyle
  }
  if (config !== null && typeof config === 'object' && (config.persistence === 'tmux' || config.persistence === 'off')) {
    persistenceCache = config.persistence
  }
  // 启动行为（0.40.0）：只影响「面板刚打开」那一拍，缓存下来给 afterSocketOpenInner 读
  if (config !== null && typeof config === 'object' && typeof config.startup === 'string') {
    startupCache = config.startup
  }
  if (config !== null && typeof config === 'object' && typeof config.sftpLimits === 'object' && config.sftpLimits !== null) {
    sftpLimitsCache = { ...sftpLimitsCache, ...config.sftpLimits }
  }
  if (config !== null && typeof config === 'object' && typeof config.downloadDirResolved === 'string' && config.downloadDirResolved !== '') {
    downloadDirCache = config.downloadDirResolved
  } else if (config !== null && typeof config === 'object' && typeof config.downloadDir === 'string' && config.downloadDir !== '') {
    // 老宿主 / 极早期快照：没有解析后的那个键时退回覆盖值（空串 = 不知道，走浏览器通道）
    downloadDirCache = config.downloadDir
  }
  if (config !== null && typeof config === 'object' && (config.downloadMode === 'auto' || config.downloadMode === 'browser')) {
    downloadModeCache = config.downloadMode
  }
  if (config !== null && typeof config === 'object' && typeof config.notifyOnTransferDone === 'boolean') {
    notifyOnTransferDoneCache = config.notifyOnTransferDone
  }
  if (config !== null && typeof config === 'object' && Number.isInteger(config.maxSessions) && config.maxSessions >= 1) {
    maxSessionsCache = config.maxSessions
  }
  if (config !== null && typeof config === 'object' && typeof config.allowProxyCommand === 'boolean') {
    allowProxyCommandCache = config.allowProxyCommand
  }
  if (config !== null && typeof config === 'object' && typeof config.assistEnabled === 'boolean') {
    // 关掉即收起徽标；打开不主动补历史失败（徽标是实时提示，不是待办队列）
    assistEnabledCache = config.assistEnabled
    if (!assistEnabledCache) closeAssistMenu()
    syncAssistBadge()
  }
  if (config !== null && typeof config === 'object' && typeof config.allowProxyCommandGranted === 'boolean') {
    allowProxyCommandGrantedCache = config.allowProxyCommandGranted
  }
  /*
   * 终端外观（0.34.0）：字体栈 / 字号 / 光标 / 行高 / 侧栏对齐。只改渲染，热生效；
   * 值没变就不重排（避免每次配置轮询都让终端闪一下、把视口顶走）。
   */
  if (config !== null && typeof config === 'object') {
    const previous = terminalLookCache
    terminalLookCache = readTerminalLook(config, previous)
    // 值没变就不重排：配置是每轮轮询都到的，无条件 apply 会让终端每隔几秒闪一下、把视口顶走
    if (terminalLookChanged(previous, terminalLookCache)) applyTerminalLook()
    if (typeof config.sidebarHostAlign === 'boolean' && config.sidebarHostAlign !== sidebarHostAlignCache) {
      sidebarHostAlignCache = config.sidebarHostAlign
      applySidebarHostAlign()
    }
  }
}

/**
 * 轻量 toast 提醒（自动消失）。kind：warn（默认，软性限制）/ error（失败）/
 * info（中性提示）——决定左侧色条与图标，避免把「达到并发上限」这类可继续
 * 操作的提醒渲染成红色报错。
 */
function showToast(text, kind) {
  const level = kind === 'error' || kind === 'info' ? kind : 'warn'
  const toast = document.createElement('div')
  toast.className = 'tt_toast'
  toast.dataset.kind = level
  toast.innerHTML = '<span class="tt_toastIcon">' +
    (level === 'error' ? ICON_STOP : level === 'info' ? ICON_INFO : ICON_WARN) +
    '</span><span class="tt_toastText"></span>'
  toast.lastElementChild.textContent = text
  document.body.appendChild(toast)
  setTimeout(() => toast.remove(), 4000)
}

/** 查询宿主当前**活着**的会话数（sessions 帧）。
 *
 * D85：`sessions` 帧的 list 是**全部**会话快照，D77 起里面还有进程已退出、只读保留着
 * 的会话（`exited: true`）。它们不占并发名额（宿主 `canSpawn` 数的是 `liveCount`），
 * 所以这里必须按同一口径过滤——早期直接取 `list.length`，于是 agent 跑满几条一次性
 * 命令之后，「+」就被自己的客户端拦死（面板里根本没有标签可关）。判据见
 * `session-live.js`。 */
async function refreshSessionCount() {
  try {
    sendFrame({ t: 'sessions' })
    const frame = await waitFrame('sessions', 3000)
    if (frame !== null && Array.isArray(frame.list)) {
      liveSessionCount = countLiveSessions(frame.list)
      return liveSessionCount
    }
  } catch {
    /* 查询失败：保持上次值 */
  }
  return null
}

/**
 * 新增标签的前置校验：达到并发上限时弹 toast 提醒并返回提示文案（调用方
 * 不再创建标签）；未达上限或状态未知（放行，交由宿主兜底）返回 null。
 */
async function sessionLimitNotice() {
  await refreshSessionCount()
  if (maxSessionsCache === null || liveSessionCount === null) return null
  if (liveSessionCount < maxSessionsCache) return null
  // 分账：本窗口标签数可数，其余来自其他窗口/页面（含待恢复会话）
  const ownCount = [...tabs.values()].filter((tab) => !tab.exited).length
  const othersCount = Math.max(0, liveSessionCount - ownCount)
  // 分账里的「其他窗口」是可选的：值进句子中间、影响语序，所以整体交给目录（见 docs/i18n.md）
  const others = othersCount > 0 ? t('msg.maxSessionsOthers', { count: othersCount }) : ''
  const text = t('msg.maxSessions', { live: liveSessionCount, max: maxSessionsCache, own: ownCount, others })
  showToast(text)
  return text
}

/** 是否已知达到上限（菜单置灰用；点击时仍会实时复核）。 */
function atSessionLimit() {
  return maxSessionsCache !== null && liveSessionCount !== null && liveSessionCount >= maxSessionsCache
}

/**
 * 持久标签的 tmux 会话名（客户端生成、随标签规格保存）：重开标签/宿主重启后
 * 携同一名字 spawn，宿主按 `tmux new-session -A -s dsh-<名>` 接回原会话。
 * 只用安全字符集（宿主 sanitizePersistName 校验）。
 */
function newPersistName() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

/** 连接簿条目名下的启用隧道数（「+」菜单徽标用）。 */
function tunnelCountFor(bookName) {
  return tunnelsCache.filter((tunnel) => tunnel?.bookName === bookName && tunnel?.enabled !== false).length
}

/**
 * 会话规格的「展示版」：连接簿式标签的 spawnSpec 只有 `{t:'ssh', name}`——主机 / 端口 /
 * 认证 / 跳板机全在宿主侧的连接簿里（[`addTab`] 只传个名字），所以展示、详情与复制都先按
 * 名字回填条目（客户端缓存在 `sshHostsCache`，由 `/api/dsh-tty/config` 预热）。
 *
 * 找不到条目（缓存还没到 / 条目被删）就原样返回：此时只能显示条目名与宿主 `ready` 帧回来的
 * 实时地址，不猜。
 */
function resolvedTabSpec(tab) {
  return resolveConnSpec(tab !== undefined && tab !== null ? tab.spawnSpec : null, sshHostsCache)
}

/** 连接簿条目的展示副标题：user@host[:port] · auth[ · fwd]。 */
function sshHostTargetLabel(entry) {
  const port = Number(entry?.port)
  const suffix = Number.isInteger(port) && port !== 22 ? ':' + port : ''
  const auth = entry?.auth === 'key' ? 'key' : entry?.auth === 'password' ? 'password' : 'agent'
  const fwd = entry?.agentForward === true ? ' · fwd' : ''
  return String(entry?.username ?? '') + '@' + String(entry?.host ?? '') + suffix + ' · ' + auth + fwd
}

/** POST /api/dsh-tty/probe 发起一次 SSH 连接测试；返回 result 或 {error}。 */
async function probeSshFetch(spec, bookRecord) {
  const res = await fetch('/api/dsh-tty/probe', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...spec, bookRecord: bookRecord === true }),
  })
  const data = await res.json().catch(() => ({}))
  if (data && data.ok === false && data.error) return { error: String(data.error) }
  if (data && data.result) return { result: data.result }
  return { error: String(data && data.error ? data.error : t('error.probeHttp', { status: res.status })) }
}

/** 把 probe 结果压缩成一行摘要（按钮旁/卡片内提示用）。 */
function probeSummary(probeResult, opts) {
  if (!probeResult) return t('msg.probing')
  const r = probeResult
  const tcpMs = typeof r.tcp?.ms === 'number' ? r.tcp.ms : null
  const authMs = typeof r.auth?.ms === 'number' ? r.auth.ms : null
  const tail = []
  // 有跳板机时 `tcp` 探的就是**跳板机**（目标那一跳不能直连）：先摆它，免得读成「目标 TCP 可达」
  if (r.jump !== null && typeof r.jump === 'object' && typeof r.jump.label === 'string' && r.jump.label !== '') {
    const jumpMs = typeof r.jump.tcp?.ms === 'number' ? r.jump.tcp.ms : null
    const state = r.jump.tcp?.ok ? (jumpMs !== null ? jumpMs + 'ms' : t('meta.reachable')) : t('meta.unreachable')
    tail.push(t('meta.jumpStage', { label: r.jump.label }) + ' ' + state)
  }
  // 代理命令：配了就有这一行（关着时如实说「未启用」，别让人把这句读成网络问题）
  if (r.proxy !== null && typeof r.proxy === 'object') {
    tail.push(r.proxy.active === true ? t('meta.probeProxy') : t('meta.probeProxyOff'))
  }
  if (r.tcp?.ok) tail.push('TCP ' + (tcpMs !== null ? tcpMs + 'ms' : t('meta.reachable')))
  else if (r.tcp?.skipped === true) tail.push(t('meta.probeTcpSkipped'))
  if (r.banner?.ok) tail.push(t('meta.probeBanner'))
  const hk = r.hostkey?.state
  if (hk === 'matched') tail.push(t('meta.hostKeyMatched'))
  else if (hk === 'recorded') tail.push(t('meta.hostKeyRecorded'))
  else if (hk === 'mismatch') tail.push(t('meta.hostKeyMismatch'))
  if (r.auth?.ok) {
    const authText = authMs !== null ? t('meta.authOkMs', { ms: authMs }) : t('meta.authOk')
    return t('meta.probeOk', { detail: authText + (tail.length ? ' · ' + tail.join(' · ') : '') })
  }
  /*
   * 失败原因的选择顺序：auth → tcp（**跳过的 tcp 不算原因**）→ 未知。
   * 跳过那一档必须排除掉：它带着一条说明性 error（「走代理命令，目标不可直连」），
   * 一旦被当成失败原因，用户会拿这句话去排查网络。
   */
  const tcpError = r.tcp?.skipped === true ? '' : r.tcp?.error
  const failed = r.auth?.error || tcpError || t('error.unknown')
  const detail = failed + (tail.length ? ' · ' + tail.join(' · ') : '')
  // `opts.prefix`：调用方要换前缀时用它（现无调用方传值，保留兼容）
  return opts?.prefix !== undefined ? opts.prefix + detail : t('error.probeFailed', { detail })
}

/** 拉取连接簿（失败静默保留旧缓存）；菜单开着时原位刷新条目。 */
async function refreshSshHosts() {
  try {
    const res = await fetch('/api/dsh-tty/config', { cache: 'no-store' })
    const data = await res.json()
    if (data.ok && typeof data.config === 'object' && data.config !== null) {
      const before = sshHostsCache
      syncSshHostsCache(data.config)
      if (addMenuEl !== null && sshHostsCache !== before) renderAddMenuItems(addMenuEl)
    }
  } catch {
    /* 网络失败：保留旧缓存 */
  }
}

function onDocAddMenuMouseDown(event) {
  if (addMenuEl === null) return
  // 点在菜单里或「+」上（由「+」自己 toggle）不收起，其余一律收起
  if (event.target instanceof Element && (addMenuEl.contains(event.target) || event.target.closest('.tt_tabAdd') !== null)) return
  closeAddMenu()
}

/**
 * 浮层定位（「+」菜单、「⋯」标签列表、标签右键菜单共用）：横向贴锚点、越界时夹回视口；
 * 纵向优先贴锚点下沿，下面放不下就翻到上面——标签列表能长到几十行，翻上去比被裁好。
 */
function placePopover(menu, anchorBtn) {
  placePopoverAt(menu, anchorBtn.getBoundingClientRect())
}

/** 同一个定位算法的「按矩形放」（右键菜单只有光标坐标，没有锚点元素）。 */
function placePopoverAt(menu, rect) {
  const width = menu.offsetWidth
  const height = menu.offsetHeight
  const preferRight = rect.left + width > window.innerWidth - 8
  const left = preferRight ? rect.right - width : rect.left
  menu.style.left = Math.max(8, Math.min(left, window.innerWidth - width - 8)) + 'px'
  const below = rect.bottom + 6
  const above = rect.top - height - 6
  menu.style.top = (below + height > window.innerHeight - 8 && above >= 8
    ? above
    : Math.min(below, Math.max(8, window.innerHeight - height - 8))) + 'px'
}

/** 标签栏「+」菜单：本地终端 / SSH 连接簿 / SSH 连接…（再点一次「+」收起）。 */
function openAddMenu(anchorBtn) {
  if (addMenuEl !== null) {
    closeAddMenu()
    return
  }
  closeTabListMenu() // 两个浮层别叠在一起
  void refreshSshHosts()
  void refreshSessionCount().then(() => {
    if (addMenuEl !== null) renderAddMenuItems(addMenuEl)
  })
  const menu = document.createElement('div')
  menu.className = 'tt_addMenu'
  addMenuEl = menu
  renderAddMenuItems(menu)
  document.body.appendChild(menu)
  placePopover(menu, anchorBtn)
  document.addEventListener('mousedown', onDocAddMenuMouseDown, true)
}

function closeAddMenu() {
  if (addMenuEl === null) return
  document.removeEventListener('mousedown', onDocAddMenuMouseDown, true)
  addMenuEl.remove()
  addMenuEl = null
}

/**
 * 打开面板时（`startup=ask`，0.40.0 / issue #29）自动弹出「+」菜单。
 *
 * 锚点必须是面板里那颗「+」：菜单的定位算法按锚点的包围盒贴边（placePopover），
 * 没有锚点就不知道往哪放。面板没开（理论上不会走到这里）时静默不动——宁可什么都不弹，
 * 也不要弹一个飘在屏幕左上角的菜单。
 */
function openStartupAddMenu() {
  const anchor = modalEl === null ? null : modalEl.querySelector('.tt_tabAdd')
  if (anchor === null) return
  openAddMenu(anchor)
}

/**
 * 按连接簿条目开一个 SSH 标签。
 *
 * 「+」菜单的连接项与 `startup=book:<条目名>` **共用这一条路径**：持久化规则只写一份
 * （全局开关是总闸，条目级 `persist=false` 是取消项，没写过同样跟随全局），
 * 否则两条路迟早在「要不要托管」上漂开。
 */
function connectBookEntry(entry) {
  const persistSpec = persistenceCache === 'tmux' && entry.persist !== false
    ? { persist: true, persistName: newPersistName() }
    : {}
  addTab({ t: 'ssh', name: entry.name, ...persistSpec }, entry.name)
}

/* ========================= 「⋯」标签列表（0.23.0） ========================= */

/*
 * 为什么要有它：标签栏的滚动条已经隐藏（见 tty.css 的 .tt_tabs），只剩两侧渐隐——
 * 渐隐提示得出「那边还有」，提示不出「还有哪几个」。10 个以上标签时「找藏在后面的
 * 那个会话」就成了盲找，这个列表是兜底入口。
 *
 * 它列的是**全部标签**（不只是被藏起来的）：按标签栏顺序、当前标签高亮，所以它同时
 * 就是切换器。每行是「状态点 + 名称 + 目标（SSH 的 user@host）」+ 尾部 ✕；✕ 关掉后
 * 菜单**保持打开**（连着关几个不用重开，也省掉「先切过去再关」那一步）。
 * 皮肤直接复用 .tt_addMenu（含 D86 那套滚动条皮肤）。
 */
function openTabListMenu(anchorBtn) {
  if (tabListMenuEl !== null) {
    closeTabListMenu()
    return
  }
  closeAddMenu() // 两个浮层别叠在一起
  const menu = document.createElement('div')
  menu.className = 'tt_addMenu tt_tabMenu'
  tabListMenuEl = menu
  renderTabListItems()
  document.body.appendChild(menu)
  placePopover(menu, anchorBtn)
  document.addEventListener('mousedown', onDocTabListMouseDown, true)
  document.addEventListener('keydown', onTabListKeydown, true)
}

function closeTabListMenu() {
  if (tabListMenuEl === null) return
  document.removeEventListener('mousedown', onDocTabListMouseDown, true)
  document.removeEventListener('keydown', onTabListKeydown, true)
  tabListMenuEl.remove()
  tabListMenuEl = null
}

function onDocTabListMouseDown(event) {
  if (tabListMenuEl === null) return
  // 触发器自己交给 click 处理：这里若一并关掉，紧接着的 click 又会打开，等于关不掉
  if (event.target instanceof Element && (tabListMenuEl.contains(event.target) || event.target.closest('.tt_tabMore') !== null)) return
  closeTabListMenu()
}

function onTabListKeydown(event) {
  if (event.key !== 'Escape') return
  // 捕获阶段先收浮层：面板级的 Esc 是「最小化面板」（onModalKeydown），不能让它抢走
  event.preventDefault()
  event.stopPropagation()
  closeTabListMenu()
}

function renderTabListItems() {
  const menu = tabListMenuEl
  if (menu === null) return
  menu.textContent = ''
  const hidden = hiddenTabs()
  if (hidden.length === 0) {
    // 可能发生：溢出量比一个标签还窄时，两端只是被裁掉一角，没有「完全看不见」的标签
    const hint = document.createElement('div')
    hint.className = 'tt_addMenuTitle'
    hint.textContent = t('list.tabsAllVisible')
    menu.appendChild(hint)
    // 名单为空也要往下走：批量入口（关闭其他 / 左侧 / 右侧 / 清理已退出）与溢出无关
    appendTabActionRows(menu, activeSid)
    appendCleanExitedRow(menu)
    return
  }
  for (const [sid, tab] of hidden) {
    // 与标签栏同一份显示文本（tabDisplayLabel）：隐藏标记在「⋯」列表里也要看得见，
    // 否则被挤出视野的私有标签就成了唯一没有标记的那个
    const label = tabDisplayLabel(sid) || tab.label || t('panel.tabLabel', { n: tabCounterLabel(sid) })
    const meta = tabListMeta(tab)
    const row = document.createElement('div')
    row.className = 'tt_addMenuRow tt_tabMenuRow'
    row.dataset.sid = sid
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'tt_addMenuItem tt_tabMenuItem'
    if (sid === activeSid) item.dataset.active = ''
    // 状态点与标签栏同一口径（tabDotState）：「哪个标签出错了」在这里也必须看得出来
    const dot = document.createElement('span')
    dot.className = 'tt_tabDot'
    dot.dataset.state = tabDotState(tab)
    item.appendChild(dot)
    const text = document.createElement('span')
    text.className = 'tt_addMenuText tt_tabMenuText'
    const main = document.createElement('span')
    main.className = 'tt_addMenuMain'
    main.textContent = label
    text.appendChild(main)
    if (meta !== '') {
      const metaEl = document.createElement('span')
      metaEl.className = 'tt_tabMenuMeta'
      metaEl.textContent = meta
      text.appendChild(metaEl)
    }
    item.appendChild(text)
    item.title = meta === '' ? label : label + ' · ' + meta
    item.addEventListener('click', () => {
      switchTab(sid, { user: true })
      closeTabListMenu()
    })
    row.appendChild(item)
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'tt_addMenuEdit'
    closeBtn.innerHTML = ICON_CLOSE_SM
    closeBtn.title = t('btn.close')
    closeBtn.setAttribute('aria-label', t('btn.closeTabAria', { label: label }))
    closeBtn.addEventListener('click', () => {
      // 关完不关菜单：renderTabbar 会把这一行摘掉，位置留给下一个
      closeTab(sid)
    })
    row.appendChild(closeBtn)
    menu.appendChild(row)
  }
  // 列表长了让当前标签一开始就在视野里；当前标签不在列表里（多数情况：它看得见）就没事
  const activeRow = menu.querySelector('.tt_tabMenuItem[data-active]')
  if (activeRow !== null && typeof activeRow.scrollIntoView === 'function') {
    activeRow.scrollIntoView({ block: 'nearest' })
  }
  appendTabActionRows(menu, activeSid)
  appendCleanExitedRow(menu)
}

/** 标签栏顺序的纯数据快照（嵌入终端与 sid 的过滤统一交给 `tab-bulk.js`：判据只写一处）。 */
function tabListForBulk() {
  return [...tabs].map(([sid, tab]) => ({
    sid,
    embedded: tab.embedded === true,
    exited: tab.exited === true,
    agentOwned: tab.agentOwned === true,
  }))
}

/* ============ 批量关标签（0.29.0：右键菜单 + 「⋯」列表共用一份判据） ============ */

/**
 * 「关闭其他标签 / 关闭左侧标签 / 关闭右侧标签」三行。
 *
 * 目标为空的行**不出现**（参照是第一个标签时没有「左侧」、是最后一个时没有「右侧」）：
 * 不出现就不会点空。顺序是「其他（= 左侧 ∪ 右侧）→ 左 → 右」：先给最强的那一下，再按
 * 标签栏的两个方向成对——用户 2026-10-10 看到菜单后要求补上「左侧」，与「右侧」同一处切片。
 * 副文案写清「这一下会结束几条**还开着**的会话」——菜单行本身只说「几个标签」，
 * 而用户真正会心疼的是里面的进程。**「还开着」是判据的用户语言**：判据只到
 * `exited !== true`（`close-guard.js`），所以不能写「正在运行」——停在提示符的空 shell
 * 与跑着构建的那条，在判据眼里是一样的「还开着」。2026-10-10 用户看过这张菜单的截图后问
 * 「什么叫『还没退出』」，同一判据（一字未动）换成了用户词，与「已退出」成对。
 */
function appendTabActionRows(menu, refSid) {
  const plan = bulkClosePlan(tabListForBulk(), refSid)
  const rows = [
    [t('btn.closeOthers', { n: String(plan.others.sids.length) }), plan.others, ICON_TRASH],
    [t('btn.closeLeft', { n: String(plan.left.sids.length) }), plan.left, ICON_ARROW_LEFT],
    [t('btn.closeRight', { n: String(plan.right.sids.length) }), plan.right, ICON_ARROW_RIGHT],
  ].filter(([, group]) => group.sids.length > 0)
  if (rows.length === 0) return
  const sep = document.createElement('div')
  sep.className = 'tt_addMenuSep'
  menu.appendChild(sep)
  for (const [label, group, icon] of rows) {
    addMenuItem(menu, label, group.live > 0 ? t('list.subLive', { n: String(group.live) }) : '', () => {
      runBulkClose(group)
    }, undefined, icon)
  }
}

/**
 * 批量关闭的落点：**逐个走 `closeTab`**——D77 的 kill 帧、挂载位归属、侧边栏入口徽标、
 * 标签持久化、空面板收尾全在那一个函数里，绕过去就是僵尸面板（这正是它存在的理由）。
 *
 * 要结束 ≥2 条活会话时先问一句（判据在 `tab-bulk.js`，与关面板的 `close-guard.js` 同思路：
 * 按「会损失什么」判，不按「开了几个标签」判）；只关一条活会话与点它自己的 ✕ 等价，
 * 不弹框。
 */
function runBulkClose(group) {
  closeTabContextMenu()
  closeTabListMenu()
  if (group.sids.length === 0) return
  // 快照：closeTab 会一边关一边重建标签栏（也会把菜单收掉）
  const targets = group.sids.slice()
  const close = () => {
    for (const sid of targets) closeTab(sid)
  }
  if (group.confirm !== true) {
    close()
    return
  }
  openConfirmCard({
    title: t('confirm.tabsTitle', { n: String(group.live) }),
    text: group.agentLive > 0
      ? t('confirm.tabsTextAgent', { n: String(group.live), agent: String(group.agentLive) })
      : t('confirm.tabsText', { n: String(group.live) }),
    hint: t('confirm.tabsHint'),
    okLabel: t('confirm.tabsOk', { n: String(group.live) }),
    onOk: close,
  })
}

/* ========================= 标签右键菜单（0.29.0） ========================= */

let tabCtxMenuEl = null
/** 右键菜单的参照标签：它被关掉时菜单跟着收（否则菜单在描述一个不存在的标签）。 */
let tabCtxMenuSid = null

/**
 * 为什么入口是右键（而不是在「+」后面再加一个菜单按钮）：
 *
 * - 「关闭其他 / 关闭右侧」必须**以某个标签为参照**（「左侧 / 右侧」尤其只有参照物才说得通），而「+」是面板级动作（D89 的排版
 *   注释里就写着这句），它没有参照物——点开还得再问「以哪个为准」。
 * - 「+」**自己就是一个菜单触发器**（`openAddMenu`）。两个紧挨着、长得一样、内容不同的
 *   菜单按钮是明确的歧义源。
 * - 右键零常驻 chrome：标签栏本身就容易溢出（D90 那套判据就是为它写的），不该再加按钮；
 *   而「⋯」已经承担了可见入口那一半（见 `syncTabOverflow` 的显隐判据）。
 *
 * 键盘触发的 contextmenu（Shift+F10 / 菜单键）clientX/Y 都是 0——dsh-docker 的日志右键菜单
 * 踩过同一个坑（`packages/docker/client-src/index.js` 的 `onLogContextMenu` 用选区矩形兜底）：
 * 那种情况改用标签自己的矩形定位，别把菜单夹到左上角。**刻意不引那边的缺陷号**：编号是
 * 按包各排一套的，在 tty 的代码里写一个别包的 `Dxx` 会把两套台账搅在一起
 * （`scripts/test/defects-table.test.ts` 正在钉这件事）。
 */
function openTabContextMenu(sid, x, y) {
  if (tabs.get(sid) === undefined) return
  closeTabContextMenu()
  closeAddMenu()
  closeTabListMenu() // 三个浮层别叠在一起
  const menu = document.createElement('div')
  menu.className = 'tt_addMenu tt_tabCtxMenu'
  tabCtxMenuEl = menu
  tabCtxMenuSid = sid
  renderTabContextItems(menu, sid)
  document.body.appendChild(menu)
  placePopoverAt(menu, { left: x, right: x, top: y, bottom: y })
  document.addEventListener('mousedown', onDocTabCtxMouseDown, true)
  document.addEventListener('keydown', onTabCtxKeydown, true)
}

function closeTabContextMenu() {
  if (tabCtxMenuEl === null) return
  document.removeEventListener('mousedown', onDocTabCtxMouseDown, true)
  document.removeEventListener('keydown', onTabCtxKeydown, true)
  tabCtxMenuEl.remove()
  tabCtxMenuEl = null
  tabCtxMenuSid = null
}

function onDocTabCtxMouseDown(event) {
  if (tabCtxMenuEl === null) return
  if (event.target instanceof Element && tabCtxMenuEl.contains(event.target)) return
  closeTabContextMenu()
}

function onTabCtxKeydown(event) {
  if (event.key !== 'Escape') return
  // 捕获阶段先收浮层：面板级的 Esc 是「最小化面板」（onModalKeydown），不能让它抢走
  event.preventDefault()
  event.stopPropagation()
  closeTabContextMenu()
}

/** 右键菜单内容：这一个标签 + 以它为参照的批量动作（两处入口共用 `appendTabActionRows`）。 */
function renderTabContextItems(menu, sid) {
  const tab = tabs.get(sid)
  if (tab === undefined) return
  const label = tab.label || t('panel.tabLabel', { n: tabCounterLabel(sid) })
  addMenuItem(menu, t('btn.closeTab'), label, () => {
    closeTabContextMenu()
    closeTab(sid)
  }, undefined, ICON_CLOSE_SM)
  // 「对 AI 不可见」（0.30.0）：只给**用户自己的**标签——agent 开的（agentOwned）与
  // 嵌入终端（embedded）不给这一项。判据在 tab-hidden.js（与宿主 setHiddenFromAgent
  // 同一口径：宿主那边才是拒绝，这里只是不让菜单出现一个注定失败的选项）。
  if (canHideFromAgent(tab)) {
    const hidden = isHiddenFromAgentSpec(tab.spawnSpec)
    addMenuItem(menu, t(hiddenMenuKey(hidden)), label, () => {
      closeTabContextMenu()
      setTabHiddenFromAgent(sid, !hidden)
    }, undefined, hidden ? ICON_EYE_OFF : ICON_EYE)
  }
  appendTabActionRows(menu, sid)
  appendCleanExitedRow(menu)
}

/** 右键落在哪个标签上（标签栏是复用容器：按钮每次重建，所以监听挂在外壳上做委托）。 */
function onTabbarContextMenu(event) {
  const sid = tabSidFromTarget(event.target)
  if (sid === null) return
  event.preventDefault() // 面板里不给原生菜单
  let x = event.clientX
  let y = event.clientY
  if (x === 0 && y === 0) {
    const btn = event.target instanceof Element ? event.target.closest('.tt_tab') : null
    if (btn !== null) {
      const rect = btn.getBoundingClientRect()
      x = rect.left
      y = rect.bottom
    }
  }
  openTabContextMenu(sid, x, y)
}

/**
 * 中键关标签（浏览器 / 编辑器的通用手感，零新增 UI）。中键在别的元素上什么也不做，
 * 只有落在标签上才拦。
 */
function onTabbarAuxClick(event) {
  if (event.button !== 1) return
  const sid = tabSidFromTarget(event.target)
  if (sid === null) return
  event.preventDefault()
  closeTab(sid)
}

/** 事件目标 → 它所属标签的 sid（不在标签上返回 null）。 */
function tabSidFromTarget(target) {
  if (!(target instanceof Element)) return null
  const btn = target.closest('.tt_tab')
  if (btn === null) return null
  const sid = btn.dataset.sid
  if (sid === undefined || sid === '' || !tabs.has(sid)) return null
  return sid
}

/** 面板里已退出的标签（嵌入终端不算：它不进标签栏、也不归这个菜单管）。 */
function exitedPanelTabs() {
  return [...tabs.values()].filter((tab) => tab.embedded !== true && tab.exited === true)
}

/**
 * 「⋯」菜单底部的「清理已退出的标签（N）」（issue #7③）。
 *
 * 为什么需要它：宿主侧的只读保留有硬上限（超了按最旧淘汰），而客户端标签此前**既没有
 * 上限、也没有清理入口**——agent 每跑一条一次性命令就留一个已退出的标签，用户报告里攒到
 * 47 个只能一个一个点 ✕。关这些标签会照 D77 的约定顺手把宿主侧保留的会话释放掉
 * （`closeTab` 默认发 kill），所以它同时是省内存的动作。
 */
function appendCleanExitedRow(menu) {
  const exited = exitedPanelTabs()
  if (exited.length === 0) return
  const sep = document.createElement('div')
  sep.className = 'tt_addMenuSep'
  menu.appendChild(sep)
  addMenuItem(menu, t('list.cleanExited', { n: String(exited.length) }), '', () => {
    closeTabListMenu()
    // 右键菜单里也有这一行（两处入口共用这个构造）：一并收掉，别留下一个描述着
    // 已经不存在的标签的浮层
    closeTabContextMenu()
    // 快照着关：每关一个都会重建标签栏与菜单内容
    for (const tab of exited) closeTab(tab.sid)
  }, undefined, ICON_CLEAR)
}

/**
 * 一个标签要「算看得见」至少得露出这么多像素。**不能是 0**（D90）：标签栏两端各有
 * `--tt-tabfade`（22px）宽的渐隐带，只露一两像素的标签正好躺在渐隐里——肉眼看不见，
 * 却又不满足「整颗在窗口外」，于是它既不在标签栏上、也不在列表里，凭空消失
 * （用户实测：「有个隐藏的 tab 终端 3 看不到」）。40 = 渐隐带宽 22 + 一点余量，
 * 保证露出来的那点真的读得出是哪个终端。改渐隐带宽时这里要跟着看。
 */
const TAB_VISIBLE_MIN_PX = 40

/** 标签在标签栏可视窗口里露出的宽度（像素，已按窗口夹紧；两端都算）。 */
function tabVisibleWidth(el, viewport) {
  const rect = el.getBoundingClientRect()
  return Math.max(0, Math.min(rect.right, viewport.right) - Math.max(rect.left, viewport.left))
}

/**
 * 当前**看不见**的标签（露出的宽度不足 TAB_VISIBLE_MIN_PX 的那些）。列表只列它们：
 * 看得见的标签就在标签栏上，再列一遍是噪音（0.23.0 用户评审的结论）。
 * 用相对可视窗口的矩形算宽度，不用 scrollLeft 加减（容器有内边距 / 子元素有外边距时
 * 后者会差一截）。
 */
function hiddenTabs() {
  const out = []
  if (tabbarEl === null) return out
  const viewport = tabbarEl.getBoundingClientRect() // 别叫 window：那会遮住全局的 window
  for (const [sid, tab] of tabs) {
    if (tab.embedded === true) continue // 嵌入终端不进标签栏，也不进列表
    const el = tabbarEl.querySelector('[data-sid="' + sid + '"]')
    if (el === null) continue
    if (tabVisibleWidth(el, viewport) < TAB_VISIBLE_MIN_PX) out.push([sid, tab])
  }
  return out
}

/** 列表行里「这是哪个终端」：SSH 用宿主回显的 target（user@host[:port]）；本地标签名本来就唯一，不给。 */
function tabListMeta(tab) {
  return typeof tab.target === 'string' ? tab.target : ''
}

/* ================== AI 辅助「失败即解释」（0.24.0） ================== */

/*
 * 入口刻意是**零输入**的：命令非零退出时宿主推一帧 hint，面板右下角浮出一枚低调的
 * 徽标；点它才去问模型。理由见 ROADMAP——人不知道用什么命令时才去问，而「命令失败了、
 * 连问题都问不好」是更高频也更痛的那一半。
 *
 * 三条自我约束（写在这里免得后来人改坏）：
 *   1. 徽标**不自动弹答案**：那一步会把终端内容送出本机，必须由用户点一下；
 *   2. 答案**只活在面板 UI 里**，绝不 echo 进 PTY（模型输出是不可信文本，且往终端里
 *      混一段解释会让下一条命令的现场变得莫名其妙）；
 *   3. 「填入」只写字节、**绝不回车**：填进去与跑起来是两件事，后者永远由用户按。
 */

/** 界面语言（模型据此决定用中文还是英文作答）：拿一个两语言必然不同的键当探针。 */
function uiLang() {
  return t('panel.assistTitle') === I18N_ZH['panel.assistTitle'] ? 'zh' : 'en'
}

/** 徽标文案（退出码拿不到时宿主根本不会弹，这里的兜底只是别显示成 undefined）。 */
function assistBadgeLabel(hint) {
  const code = hint !== null && hint !== undefined && typeof hint.exitCode === 'number' ? String(hint.exitCode) : '?'
  return t('badge.assistFailed', { code: code })
}

/** 活动标签的徽标显隐：切标签、收到 hint、关掉徽标都走这一处。 */
function syncAssistBadge() {
  if (assistBadgeEl === null) return
  const hint = activeSid === null ? undefined : assistHints.get(activeSid)
  const show = assistEnabledCache && hint !== undefined && hint.dismissed !== true
  assistBadgeEl.hidden = !show
  if (show) {
    /*
     * 文案写在**内层 span** 上，不是按钮本身：按钮里还坐着那枚状态圆点，
     * 直接写 assistBadgeEl.textContent 会把圆点一起抹掉（美化这一轮踩到的）。
     */
    const text = assistBadgeEl.querySelector('.tt_assistBadgeText')
    if (text !== null) text.textContent = assistBadgeLabel(hint)
  }
}

/** 收起答案浮层（顺带取消在途请求：迟到的答案不许盖到新内容上）。 */
function closeAssistMenu() {
  if (assistAbort !== null) {
    assistAbort.abort()
    assistAbort = null
  }
  if (assistMenuEl !== null) {
    assistMenuEl.remove()
    assistMenuEl = null
  }
  assistMenuSid = null
  assistMenuAnchor = null
}

function onDocAssistMouseDown(event) {
  if (assistMenuEl === null) return
  // 触发器自己交给 click（这里若一并关掉，紧接着的 click 又会打开，等于关不掉）
  if (event.target instanceof Element && (assistMenuEl.contains(event.target) || event.target.closest('.tt_assistBadge') !== null)) return
  closeAssistMenu()
}

function onAssistKeydown(event) {
  if (event.key !== 'Escape') return
  // 捕获阶段先收浮层：面板级的 Esc 是「最小化面板」，不能让它抢走
  event.preventDefault()
  event.stopPropagation()
  closeAssistMenu()
}

/** 打开浮层并立刻发问（拉取失败也留在浮层里说清楚，而不是静默什么都不发生）。 */
function openAssistMenu(anchorEl) {
  const sid = activeSid
  if (sid === null) return
  closeAssistMenu()
  const menu = document.createElement('div')
  menu.className = 'tt_addMenu tt_assistMenu'
  assistMenuEl = menu
  assistMenuSid = sid
  assistMenuAnchor = anchorEl
  document.body.appendChild(menu)
  document.addEventListener('mousedown', onDocAssistMouseDown, true)
  document.addEventListener('keydown', onAssistKeydown, true)
  renderAssistMenu()
  placePopover(menu, anchorEl)
  void askAssist(sid)
}

async function askAssist(sid) {
  const hint = assistHints.get(sid)
  if (hint === undefined) return
  /*
   * **一条失败只问一次**（tty D94）：重开浮层不该再发一次请求。
   *   - 正在问 → 复用在途那一次（浮层已由 openAssistMenu 渲染过，转圈继续转）；
   *   - 已有答案 → 直接显示缓存（关掉再点、切走再回来都是零成本）；
   *   - 上一次**报错** → 才真的重问（这是唯一需要的「重试」路径）。
   *
   * 光靠 closeAssistMenu 里的 abort 拦不住重复：POST 早已送达宿主，abort 只停客户端这一头，
   * 宿主那边照样把模型跑完（tokens 已经花掉了）。所以必须**在发请求之前**拦住。
   */
  if (hint.busy === true) return
  if (hint.error === null || hint.error === undefined) {
    if (hint.answer !== null && hint.answer !== undefined) return
  }
  hint.busy = true
  hint.answer = null
  hint.command = ''
  hint.error = null
  renderAssistMenu()
  const controller = new AbortController()
  assistAbort = controller
  try {
    const res = await fetch('/api/dsh-tty/assist', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sid: sid, kind: 'failure', lang: uiLang() }),
      signal: controller.signal,
    })
    const data = await res.json().catch(() => null)
    if (assistMenuSid !== sid) return // 已经关掉或切走：丢弃这次结果
    hint.busy = false
    if (res.ok && data !== null && data.ok === true) {
      hint.answer = String(data.answer !== undefined ? data.answer : '')
      hint.command = String(data.command !== undefined ? data.command : '')
    } else {
      hint.error = data !== null && data.error !== undefined ? String(data.error) : 'HTTP ' + String(res.status)
    }
  } catch (error) {
    if (controller.signal.aborted) return
    if (assistMenuSid !== sid) return
    hint.busy = false
    hint.error = error instanceof Error ? error.message : String(error)
  } finally {
    if (assistAbort === controller) assistAbort = null
    /*
     * busy 一定要在 finally 归位：中途关掉浮层会 abort，那条路走上面 `catch` 里的裸 return，
     * 原先不清 busy —— 有了「在问就不重问」的闸之后，它会把徽标**永久**锁在转圈上。
     */
    hint.busy = false
    renderAssistMenu()
  }
}

function renderAssistMenu() {
  const menu = assistMenuEl
  if (menu === null) return
  const sid = assistMenuSid
  const hint = sid === null ? undefined : assistHints.get(sid)
  menu.textContent = ''

  const head = document.createElement('div')
  head.className = 'tt_assistHead'
  const title = document.createElement('span')
  title.className = 'tt_assistTitle'
  title.textContent = t('panel.assistTitle')
  head.appendChild(title)
  if (hint !== undefined && typeof hint.exitCode === 'number') {
    const code = document.createElement('span')
    code.className = 'tt_assistCode'
    code.textContent = 'exit=' + String(hint.exitCode)
    head.appendChild(code)
  }
  menu.appendChild(head)

  /*
   * 失败态在**两处**要用（正文块 + 底部按钮），先算一次。判据用 typeof：hint.error 初值是
   * null、失败时才是字符串，undefined 同样算「没有错」——老的 !== null 写法把 undefined 也当错。
   */
  const failed = hint !== undefined && typeof hint.error === 'string' && hint.error !== ''
  const body = document.createElement('div')
  body.className = 'tt_assistBody'
  if (hint === undefined || hint.busy === true) {
    // 转圈 + 文案两个节点；.tt_assistBody 的 textContent 仍等于那两句之一（圆环不带文字）
    body.classList.add('tt_assistMuted', 'tt_assistBusy')
    const spin = document.createElement('span')
    spin.className = 'tt_assistSpin'
    body.appendChild(spin)
    body.appendChild(document.createTextNode(t('status.assistThinking')))
  } else if (failed) {
    body.textContent = t('error.assistRequest', { message: hint.error })
    body.classList.add('tt_assistError')
  } else {
    /*
     * 模型输出是**不可信文本**：只走 textContent（绝不 innerHTML），换行交给 CSS 的 pre-wrap。
     * 正文里的 Markdown 标记已由**宿主**去掉（assist.ts 的 plainAnswerText）——客户端刻意
     * 不做任何标记解释，它只负责「原样显示」。
     */
    const text = hint.answer !== null && hint.answer !== undefined ? hint.answer : ''
    body.textContent = text
    body.classList.add('tt_assistAnswer')
    // 模型只回了一个围栏（正文被宿主清空）时不留一块空白
    if (text === '') body.hidden = true
  }
  menu.appendChild(body)

  if (hint === undefined || hint.busy === true) return

  const hasCommand = hint.command !== ''
  if (hasCommand) {
    // 小标题在外层：.tt_assistCmd 的 textContent 必须**只剩命令**（预览断言按它精确比对）
    const wrap = document.createElement('div')
    wrap.className = 'tt_assistCmdWrap'
    const label = document.createElement('span')
    label.className = 'tt_assistCmdLabel'
    label.textContent = t('panel.assistCommand')
    wrap.appendChild(label)
    const cmd = document.createElement('div')
    cmd.className = 'tt_assistCmd'
    cmd.textContent = hint.command
    wrap.appendChild(cmd)
    menu.appendChild(wrap)
  }

  const foot = document.createElement('div')
  foot.className = 'tt_assistFoot'
  if (hasCommand) {
    const fill = document.createElement('button')
    fill.type = 'button'
    fill.className = 'tt_toolBtn tt_assistFill'
    fill.textContent = t('btn.assistFill')
    fill.title = t('hint.assistFillNoEnter')
    fill.addEventListener('click', fillAssistCommand)
    foot.appendChild(fill)
  }
  /*
   * 失败态也要有按钮（tty D92）。宿主给的那句原因（例如「没有可用的模型路由：…」）正是用户要拿去排查
   * 或贴给别人的原文，而一个只有一行红字、连关闭都没有的浮层是条死路——只剩 Esc 和点外面
   * 两条看不见的路。复制的是**屏幕上那句话本身**，不是空答案。
   */
  const copy = document.createElement('button')
  copy.type = 'button'
  copy.className = 'tt_toolBtn'
  copy.textContent = failed ? t('btn.assistCopyError') : t('btn.assistCopy')
  copy.addEventListener('click', () => {
    if (failed) {
      void copyTerminalText(t('error.assistRequest', { message: hint.error }))
      return
    }
    void copyTerminalText(hint.answer !== null && hint.answer !== undefined ? hint.answer : '')
  })
  foot.appendChild(copy)
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  // 「关闭」是唯一不做任何事的按钮：加一个类让它去边框并推到最右（见 tty.css）
  closeBtn.className = 'tt_toolBtn tt_assistClose'
  closeBtn.textContent = t('btn.assistClose')
  closeBtn.addEventListener('click', () => {
    closeAssistMenu()
  })
  foot.appendChild(closeBtn)
  menu.appendChild(foot)

  // 脚注解释的是「填入」按钮的行为；失败态没有那个按钮，也就不该留着这条说明
  if (!failed) {
    const note = document.createElement('span')
    note.className = 'tt_assistNote'
    note.textContent = hasCommand ? t('hint.assistFillNoEnter') : t('hint.assistNoCommand')
    menu.appendChild(note)
  }

  /*
   * **每次重渲染后都要重新定位**：菜单高度是变的（转圈 → 长答案 + 按钮行），
   * 只在打开时定位一次的话，答案一到就把底部的「填入 / 复制」推出视口下面——
   * 用户看得到答案、点不到按钮（真机截图暴露过，见 tty-assist 场景的长答案断言）。
   */
  if (assistMenuAnchor !== null) placePopover(menu, assistMenuAnchor)
}

/**
 * 把模型给的命令**填进命令行**。
 *
 * 先发一个 Ctrl-U（readline / zsh / bash 的「清空当前行」）：提示符上可能已经躺着半截
 * 输入（用户在报错后先敲了几个字），直接追加会拼成一条谁也不认识的命令。徽标只会在
 * 命令边界（B..D）完整出现过之后才弹，也就是**一定在 shell 提示符下**，Ctrl-U 在这里
 * 是最安全的一档。
 *
 * 结尾**不带换行**：填进去与跑起来是两件事。
 */
function fillAssistCommand() {
  const sid = assistMenuSid
  const hint = sid === null ? undefined : assistHints.get(sid)
  if (sid === null || hint === undefined || hint.command === '') return
  sendFrame({ t: 'input', sid: sid, d: '\x15' + hint.command })
  const tab = tabs.get(sid)
  closeAssistMenu()
  dismissAssistHint(sid)
  if (tab !== undefined && tab.term !== null) tab.term.focus()
}

/** 关掉某条会话的徽标（用户处理过了）。 */
function dismissAssistHint(sid) {
  const hint = assistHints.get(sid)
  if (hint !== undefined) hint.dismissed = true
  syncAssistBadge()
}

function addMenuItem(menu, label, sub, onClick, disabled, icon) {
  const item = document.createElement('button')
  item.type = 'button'
  item.className = 'tt_addMenuItem'
  if (disabled === true) {
    // 不用原生 disabled：禁用按钮不派发点击事件，用户点了没有任何反馈；
    // 视觉置灰 + 可点击 → 点击时弹 toast 说明
    item.setAttribute('data-soldout', '')
    item.title = t('btn.maxSessionsTitle')
  }
  if (icon !== undefined) {
    const iconEl = document.createElement('span')
    iconEl.className = 'tt_addMenuIcon'
    iconEl.innerHTML = icon
    item.appendChild(iconEl)
  }
  const text = document.createElement('span')
  text.className = 'tt_addMenuText'
  const main = document.createElement('span')
  main.className = 'tt_addMenuMain'
  main.textContent = label
  text.appendChild(main)
  if (sub !== '') {
    const subEl = document.createElement('span')
    subEl.className = 'tt_addMenuSub'
    subEl.textContent = sub
    text.appendChild(subEl)
  }
  item.appendChild(text)
  item.addEventListener('click', onClick)
  menu.appendChild(item)
}

function renderAddMenuItems(menu) {
  menu.textContent = ''
  const atLimit = atSessionLimit()
  addMenuItem(menu, t('option.localTerminal'), persistenceCache === 'tmux' ? t('hint.tmuxHosted') : t('hint.openInSessionCwd'), async () => {
    if (await sessionLimitNotice()) return
    closeAddMenu()
    addTab()
  }, atLimit, TERMINAL_ICON)
  const sep1 = document.createElement('div')
  sep1.className = 'tt_addMenuSep'
  menu.appendChild(sep1)
  const bookTitle = document.createElement('div')
  bookTitle.className = 'tt_addMenuTitle'
  bookTitle.textContent = t('panel.sshBook')
  menu.appendChild(bookTitle)
  for (const entry of sshHostsCache) {
    if (entry === null || typeof entry !== 'object' || typeof entry.name !== 'string' || entry.name === '') continue
    // 条目行 = 连接项（点击连接）+ ✎ 编辑（打开对话框编辑模式）
    const rowEl = document.createElement('div')
    rowEl.className = 'tt_addMenuRow'
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'tt_addMenuItem'
    if (atLimit) {
      item.setAttribute('data-soldout', '')
      item.title = t('btn.maxSessionsTitle')
    }
    const iconEl = document.createElement('span')
    iconEl.className = 'tt_addMenuIcon'
    iconEl.innerHTML = ICON_SERVER
    const text = document.createElement('span')
    text.className = 'tt_addMenuText'
    const main = document.createElement('span')
    main.className = 'tt_addMenuMain'
    main.textContent = entry.name
    const sub = document.createElement('span')
    sub.className = 'tt_addMenuSub'
    const tunnelCount = tunnelCountFor(entry.name)
    const jumpHintText = formatJumpShorthand(entry.jump)
    sub.textContent = sshHostTargetLabel(entry)
      + (jumpHintText === '' ? '' : ' ' + t('meta.viaJump', { label: jumpHintText }))
      // 代理命令：只标「有没有配」，不回显命令原文（可能含凭据，且它本来就长）
      + (typeof entry.proxyCommand === 'string' && entry.proxyCommand.trim() !== '' ? ' ' + t('meta.viaProxy') : '')
      + (tunnelCount > 0 ? ' · ⇄' + String(tunnelCount) : '')
    text.appendChild(main)
    text.appendChild(sub)
    item.appendChild(iconEl)
    item.appendChild(text)
    item.addEventListener('click', async () => {
      if (await sessionLimitNotice()) return
      closeAddMenu()
      // 持久化规则与 startup=book 共用（见 connectBookEntry）：这里不再重复一遍
      connectBookEntry(entry)
    })
    const browse = document.createElement('button')
    browse.type = 'button'
    browse.className = 'tt_addMenuEdit'
    browse.title = t('btn.sftpFileBrowse')
    browse.innerHTML = ICON_FOLDER
    browse.addEventListener('click', () => {
      closeAddMenu()
      // 归属当前活动标签（与连接栏那条同一个规则）：切走收起、切回恢复。这里刻意不传
      // null —— 面板明明在眼前却「切了标签也不跟着走」，正是用户报的那个 bug
      openSftpBrowser({ name: entry.name })
    })
    const edit = document.createElement('button')
    edit.type = 'button'
    edit.className = 'tt_addMenuEdit'
    edit.title = t('btn.editConnection')
    edit.innerHTML = ICON_EDIT
    edit.addEventListener('click', () => {
      closeAddMenu()
      openSshDialog(entry)
    })
    rowEl.appendChild(item)
    rowEl.appendChild(browse)
    rowEl.appendChild(edit)
    menu.appendChild(rowEl)
  }
  if (sshHostsCache.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'tt_addMenuTitle'
    empty.textContent = t('list.emptySshBook')
    menu.appendChild(empty)
  }
  const sep2 = document.createElement('div')
  sep2.className = 'tt_addMenuSep'
  menu.appendChild(sep2)
  addMenuItem(menu, t('option.sshConnect'), t('hint.sshConnect'), () => {
    closeAddMenu()
    openSshDialog()
  }, false, ICON_KEY)
}

/**
 * SSH 连接对话框：host/port/username/auth（agent/key/password，key 附
 * keyPath/passphrase，password 附密码）+「保存到连接簿」与名称。传入 entry
 * 时为编辑模式（「+」菜单 ✎ 进入）：预填全字段，出现「保存修改」按钮
 * （按原始名称替换条目，支持改名），连接按钮照常可用。
 * 字段全部用 DOM API 创建与取值，用户输入不经过 innerHTML。
 */
function openSshDialog(entry) {
  if (sshDialogEl !== null) return
  const editing = entry !== null && typeof entry === 'object' ? entry : null
  const isEdit = editing !== null
  const backdrop = document.createElement('div')
  backdrop.className = 'tt_sshBackdrop'
  const card = document.createElement('div')
  card.className = 'tt_sshCard'

  /*
   * 三段式外壳（0.31.0）：**标题与底部动作行固定，只有中间的表单滚**。
   *
   * 此前 `.tt_sshCard` 自己就是滚动容器（`overflow-y: auto`），于是标题和「连接 / 保存修改」
   * 一起被滚走——实测 1680×1050 下打开对话框，底部按钮初始**根本不在视口里**，用户得先滚一屏
   * 才找得到「连接」。现在滚动条只归 `.tt_sshBody`，头尾各 `flex: none`（见 tty.css）。
   */
  const head = document.createElement('div')
  head.className = 'tt_sshHead'
  const body = document.createElement('div')
  body.className = 'tt_sshBody'
  const foot = document.createElement('div')
  foot.className = 'tt_sshFoot'

  const title = document.createElement('div')
  title.className = 'tt_sshTitle'
  title.innerHTML = ICON_KEY + '<span></span>'
  title.lastElementChild.textContent = isEdit ? t('panel.editConnection', { name: String(editing.name ?? '') }) : t('panel.sshConnect')
  head.appendChild(title)

  /** 表单分组小标题：把「连接 / 认证 / 选项」三段分开，长表单不再糊成一片。 */
  const sectionLabel = (text) => {
    const el = document.createElement('div')
    el.className = 'tt_sshSection'
    el.textContent = text
    return el
  }

  const fields = {}
  const fieldRow = (key, labelText, options) => {
    const row = document.createElement('label')
    row.className = 'tt_sshRow'
    const label = document.createElement('span')
    label.className = 'tt_cardLabel'
    label.textContent = labelText
    row.appendChild(label)
    let input
    if (options?.select !== undefined) {
      input = document.createElement('select')
      for (const option of options.select) {
        const optionEl = document.createElement('option')
        optionEl.value = option.value
        optionEl.textContent = option.label
        input.appendChild(optionEl)
      }
    } else {
      input = document.createElement('input')
      input.type = options?.type ?? 'text'
      input.placeholder = options?.placeholder ?? ''
    }
    input.className = 'tt_cardInput'
    input.autocomplete = 'off'
    input.spellcheck = false
    row.appendChild(input)
    fields[key] = input
    return row
  }

  body.appendChild(sectionLabel(t('section.connection')))
  const grid = document.createElement('div')
  grid.className = 'tt_sshGrid'
  grid.appendChild(fieldRow('host', t('field.host'), { placeholder: t('placeholder.host') }))
  grid.appendChild(fieldRow('port', t('field.port'), { placeholder: '22' }))
  body.appendChild(grid)
  body.appendChild(fieldRow('username', t('field.username'), { placeholder: 'root' }))
  body.appendChild(sectionLabel(t('section.auth')))
  body.appendChild(fieldRow('auth', t('field.authMethod'), {
    select: [
      { value: 'agent', label: t('option.authAgent') },
      { value: 'key', label: t('option.authKey') },
      { value: 'password', label: t('option.authPassword') },
    ],
  }))
  const keyRow = fieldRow('keyPath', t('field.keyPath'), { placeholder: '~/.ssh/id_ed25519' })
  const passphraseRow = fieldRow('passphrase', t('field.passphrase'), { type: 'password' })
  const passwordRow = fieldRow('password', t('field.password'), { type: 'password' })

  /**
   * 凭据引用选择器：筛选框 + 限高滚动列表（候选 = 凭据存储里的引用名 ∪ 连接簿里在用的
   * 引用名，见下面的 applyCredentialNames）。点击项填入 env:NAME——目标为空或已是
   * env: 引用时直接替换；有手输内容时首击只进确认态（4s 复位），再击才覆盖（密码框是
   * 掩码显示，不该被一次误点静默清空）。
   *
   * **构造时这一行不显形**（filter 与 emptyEl 都 hidden）：候选要先问一次宿主，拿到答复后
   * 由 `setNames` 一次定稿。所以调用方**必须调用一次 setNames**（宿主失败也要调，传空数组），
   * 否则这一行永远不出现。
   *
   * **零候选时这一行整体退化成一行说明**（文案由调用方给 `emptyHint`：密码那行的上方有
   * 勾选框可以新建，口令那行没有，措辞不一样）。为什么必须退化：那时摆一个永远点不开的
   * 输入框，看着就像坏了。
   */
  const envSelectRow = (targetInput, emptyHint) => {
    const row = document.createElement('div')
    row.className = 'tt_sshRow tt_envRow'
    const filter = document.createElement('input')
    filter.type = 'text'
    filter.className = 'tt_cardInput'
    filter.placeholder = t('placeholder.credRef')
    filter.title = t('hint.credRefCandidates')
    filter.autocomplete = 'off'
    filter.spellcheck = false
    // 零候选时顶替筛选框的那行说明（显隐见 setNames）
    const emptyEl = document.createElement('span')
    emptyEl.className = 'tt_cardHint tt_envEmpty'
    emptyEl.textContent = emptyHint
    emptyEl.hidden = true
    // 初始两者都不显形：候选要先问一次宿主（存储里的名字），拿到答复后由 setNames 一次定稿——
    // 免得先闪一下"零候选"的说明、或先出现一个点不开的输入框。
    filter.hidden = true
    const list = document.createElement('div')
    list.className = 'tt_envList'
    // 默认收起：只在筛选框获得焦点时展开，避免对话框被一长条变量清单撑长
    list.dataset.hidden = ''
    let names = []
    const renderList = () => {
      list.textContent = ''
      if (names.length === 0) {
        // 正常路径走不到这里（零候选时列表不展开，说明由 emptyEl 承担）；留着当兜底
        const hint = document.createElement('span')
        hint.className = 'tt_cardHint'
        hint.textContent = emptyHint
        list.appendChild(hint)
        return
      }
      const kw = filter.value.trim().toUpperCase()
      const hit = kw === '' ? names : names.filter((name) => name.toUpperCase().includes(kw))
      for (const name of hit.slice(0, 30)) {
        const item = document.createElement('button')
        item.type = 'button'
        item.className = 'tt_envItem'
        item.textContent = name
        const ref = 'env:' + name
        let confirmTimer = null
        const disarm = () => {
          if (confirmTimer !== null) {
            clearTimeout(confirmTimer)
            confirmTimer = null
          }
          item.textContent = name
          delete item.dataset.danger
        }
        // 按下不抢焦点：列表在 blur 时收起，否则点击项会被 display:none 吃掉
        item.addEventListener('mousedown', (event) => event.preventDefault())
        item.addEventListener('click', () => {
          const current = targetInput.value
          if (current === '' || current.startsWith('env:') || confirmTimer !== null) {
            disarm()
            targetInput.value = ref
            targetInput.focus()
            // 程序性赋值**不会**触发 change（浏览器的 dirty flag 只认用户输入），所以手动派一次：
            // 密码框上挂着「凭据存储」那一行的 refresh —— 选完引用要立刻从"勾选框"换成
            // "已存入 · 引用名"，否则勾选框会一直留在那儿、看着像"两件事都会发生"。
            targetInput.dispatchEvent(new Event('change'))
            return
          }
          item.textContent = t('list.credOverwrite', { name })
          item.dataset.danger = ''
          confirmTimer = setTimeout(disarm, 4000)
        })
        list.appendChild(item)
      }
      if (hit.length > 30) {
        const more = document.createElement('span')
        more.className = 'tt_envMore'
        more.textContent = t('list.moreMatches', { count: hit.length - 30 })
        list.appendChild(more)
      } else if (hit.length === 0) {
        const none = document.createElement('span')
        none.className = 'tt_envMore'
        none.textContent = t('list.noCredRef')
        list.appendChild(none)
      }
    }
    filter.addEventListener('input', renderList)
    filter.addEventListener('focus', () => {
      // 一个候选都没有时不展开（那时这一行已经换成 emptyEl 说明，见 setNames）：
      // 展开只会盖住下面的内容，而列表里没东西可点。
      if (names.length > 0) delete list.dataset.hidden
    })
    filter.addEventListener('blur', () => {
      if (filter.value.trim() === '') list.dataset.hidden = ''
    })
    row.appendChild(filter)
    row.appendChild(emptyEl)
    row.appendChild(list)
    return {
      row,
      setNames(next) {
        names = Array.isArray(next) ? next : []
        // 零候选 = 这行退化成说明行：筛选框收起来，别摆一个点不开的下拉
        const hasNames = names.length > 0
        filter.hidden = !hasNames
        emptyEl.hidden = hasNames
        renderList()
      },
    }
  }
  /**
   * 「凭据存储」那一行：状态 + 存入 / 清除。
   *
   * 模型与**官方的设置卡片**一致（`ctx.remote.credentials`）：值**永不回显**——只有 describe
   * 给的 configured / writable / source；而**引用是可见的**，存完字段里就是 `env:NAME`，
   * 用户看得见发生了什么、也能直接改名字。
   *
   * 因为保存 / 试连 / 连接读的都是 `fields.*.value`，把字段换成引用之后下游一行都不用动。
   */
  /**
   * 「保存时存入凭据存储」那一行。
   *
   * 交互刻意压到**明文态只有一行**：一个勾选框 + （有引用时才出现的）清除按钮与状态。
   * 「存入」不再是一个独立动作——它跟着「保存修改 / 连接（并保存）」一起发生，省掉一次点击，
   * 也不会出现"存了但没保存"的悬空引用。勾选框的 title 里写清边界，正文不再铺三行说明。
   *
   * **默认勾选**（宿主提供 remote.credentials 时；服务缺位则拨回未勾 + 禁用）：明文密码存进
   * 凭据存储比写进设置文件更好——设置会被送到浏览器，凭据存储的值永不回传。
   *
   * 模型与**官方的设置卡片**一致（`ctx.remote.credentials`）：值永不回显，只有 describe 给的
   * configured / writable / source；**引用是可见的**，存完字段里就是 `env:NAME`。
   */
  const credentialRow = (input, suffix) => {
    const row = document.createElement('div')
    row.className = 'tt_sshRow tt_credRow'
    const toggle = document.createElement('label')
    toggle.className = 'tt_credToggle'
    const remember = document.createElement('input')
    remember.type = 'checkbox'
    remember.className = 'tt_cardCheckbox'
    const rememberText = document.createElement('span')
    // 与**下面**的选择器是二选一：这个把刚输的明文存成新名字，那个选一个已有的名字。
    // 顺序上勾选框在前——因为选择器的下拉是向下展开的，放它在上面才不会盖住这一行。
    rememberText.textContent = t('check.rememberCredential')
    toggle.appendChild(remember)
    toggle.appendChild(rememberText)
    // **默认勾上**：输一个明文密码再保存时，值进凭据存储、字段里只留引用——这比把它明文写进
    // 设置文件更好（设置会被送到浏览器，凭据存储的值永不回传）。两个前提：
    //   · 宿主得真的提供 remote.credentials：没有的话勾着只会让保存被 storeIfRequested 的错误
    //     挡住（下面 refresh 的 remote === null 分支会把它拨回未勾 + 禁用）；
    //   · 字段已经是引用时这一行换成「清除」按钮，勾选框不参与（refMode 下 toggle 隐藏）。
    remember.checked = credentialsRemote !== null
    toggle.title = t('hint.rememberCredential')
    const clearBtn = document.createElement('button')
    clearBtn.type = 'button'
    clearBtn.className = 'tt_toolBtn tt_credClear'
    clearBtn.textContent = t('btn.clearCredential')
    clearBtn.dataset.hidden = ''
    const status = document.createElement('span')
    status.className = 'tt_credStatus'
    row.appendChild(toggle)
    row.appendChild(clearBtn)
    row.appendChild(status)

    const setDialogStatus = (text, kind) => {
      status.textContent = text
      status.dataset.kind = kind
    }

    /** 只问状态、不问值：`describe` 没有读路径（共用助手见文件顶部「凭据引用」一节）。 */
    const refresh = async () => {
      const ref = credentialRefOfValue(input.value)
      const refMode = ref !== ''
      // 已是引用 = 值已经存过了：勾选框没有意义，换上「清除」与状态
      toggle.hidden = refMode
      clearBtn.hidden = !refMode
      status.hidden = false
      if (credentialStore() === null) {
        remember.disabled = true
        // 服务缺位时把默认勾选拨回去：勾着也存不成，只会让保存被错误挡住（见 storeIfRequested）
        remember.checked = false
        clearBtn.disabled = true
        setDialogStatus(credentialsRemote === null ? t('error.credPlainUnavailable') : t('error.credPlainIncomplete'), 'muted')
        return
      }
      remember.disabled = false
      if (!refMode) {
        // 明文态保持安静：打开对话框不该先念一段说明
        status.hidden = true
        setDialogStatus('', 'plain')
        return
      }
      const probe = await describeCredentialRef(ref)
      if (probe.unreported === true) {
        setDialogStatus(t('status.credUnreported', { ref }), 'plain')
        return
      }
      if (probe.error !== undefined) {
        setDialogStatus(t('error.credStatusFailed', { error: probe.error }), 'error')
        return
      }
      const view = probe.view
      setDialogStatus(view.configured
        ? t('status.credStored', { ref, source: view.source !== '' ? t('meta.credSource', { source: view.source }) : '' })
        : t('status.credUnknown', { ref }), view.configured ? 'ok' : 'plain')
      clearBtn.disabled = view.configured !== true || view.writable !== true
    }

    clearBtn.addEventListener('click', () => {
      void (async () => {
        const ref = credentialRefOfValue(input.value)
        if (ref === '') return
        const out = await clearCredentialRef(ref)
        if (out.error !== undefined) {
          setDialogStatus(out.error, 'error')
          return
        }
        input.value = ''
        await refresh()
      })()
    })

    /**
     * 保存路径共用：勾了"存入"且字段还是明文时，把它写进凭据存储并返回引用。
     *
     * 不需要连接簿名称：引用名由**资源身份**（用户名 + 主机 + 非默认端口）派生，见
     * derivedCredentialRef —— 所以改连接名不会换键、也不会留孤儿。设置卡片走同一个助手。
     * @returns `{ value }`（要写进配置的密码值，缺省表示保持原样）或 `{ error }`（要显示并中止保存）
     */
    const storeIfRequested = async () => {
      const out = await storeCredentialIfRequested(
        remember.checked === true,
        input.value,
        fields.host.value,
        fields.port.value,
        fields.username.value,
        suffix,
      )
      if (out.value !== undefined) {
        input.value = out.value
        await refresh()
      }
      return out
    }

    // 失焦时对一次状态（手改引用名也算）；不用 input 事件——密码框每敲一个字符都去问宿主没必要。
    input.addEventListener('change', () => { void refresh() })
    return { row, refresh, storeIfRequested }
  }

  // 零候选时那行说明的文案：密码那行上方有勾选框可新建，口令那行没有，措辞分开写
  const passphraseEnv = envSelectRow(
    fields.passphrase,
    t('hint.noCredRefPassphrase'),
  )
  const passwordEnv = envSelectRow(
    fields.password,
    t('hint.noCredRefPassword'),
  )
  const passwordCred = credentialRow(fields.password, 'PASSWORD')
  /*
   * 候选引用名的**两个来源**（合并逻辑在文件顶部的 credentialRefCandidates）：
   *   1. 本机连接簿里已经在用的 `env:` 引用（我们的 settings 就是这本连接簿，官方口径
   *      "配置界面从自己的 settings schema 得知有哪些引用"）；
   *   2. 凭据存储里**已知的**名字（宿主 /api/dsh-tty/credential-refs，只回名字）。
   *
   * 为什么还要问宿主：官方把「引用半边」设计成**不可枚举**——`dsh-credentials` 的
   * `listRecords` 注释原话是 "Unlike the reference half, which has no enumeration because
   * configuration surfaces learn which references exist from settings schemas"，浏览器侧
   * `ctx.remote.credentials`（dsh-api-settings-controller）也只开 describe / set / unset，
   * 连 listRecords 都没开。所以"这本存储里已经存过哪些名字"在浏览器侧根本问不到 ✗——
   * 只能让宿主读一次 `~/.dsh/.credentials.yaml` 把**键名**回给我们 ✓。
   *
   * 代价与边界（如实写在这，也写进 README）：这是**绕过官方"不可枚举"设计**的一条只读通路
   * （你明确选的 B 方案）；回给浏览器的只有名字、永不含值 ✓；宿主侧若给 provider 配了自定义
   * `path`，那些引用这里看不到 ✓。前端只把它当"候选"，最终能不能解析仍由连接时的凭据层判定 ✓。
   *
   * 只取名字、不取值：候选列表里永远不会出现密码本身。**设置卡片的编辑表单列的是同一份候选**。
   */
  void (async () => {
    // 一次定稿：拿到宿主答复（或失败）后才第一次 setNames——那之前这一行不显形，
    // 免得先闪一下"零候选"的说明再换成输入框。
    const names = await credentialRefCandidates()
    passphraseEnv.setNames(names)
    passwordEnv.setNames(names)
  })()

  body.appendChild(keyRow)
  body.appendChild(passphraseRow)
  body.appendChild(passphraseEnv.row)
  body.appendChild(passwordRow)
  body.appendChild(passwordCred.row)
  body.appendChild(passwordEnv.row)

  /*
   * 「高级」折叠区（0.31.0）：跳板机 / 代理命令 / 主机密钥别名三块都是**配一次就不动**的
   * 低频项，平铺在表单里会把常用字段（主机 / 用户名 / 认证 / 保存）挤出一屏——实测
   * 1680×1050 下打开对话框，连底部动作行都在视口之外。收起后默认可见区只剩
   * 连接 / 认证 / 选项三段。
   *
   * **默认展开的判据是「条目里真的配过」**（`advancedSummary()`；真正的调用点在编辑态回填
   * 之后那次 `setAdvancedOpen(...)`）：编辑一个带跳板机的条目却把跳板机藏起来，那种
   * 「看不见的配置」比长表单更糟——用户改了目标却不知道跳板机还在。收起时那一行元信息
   * 会点名里面配了什么，不至于变成暗盒。
   */
  const advToggle = document.createElement('button')
  advToggle.type = 'button'
  advToggle.className = 'tt_sshAdvToggle'
  advToggle.title = t('hint.advanced')
  const advChevron = document.createElement('span')
  advChevron.className = 'tt_sshAdvChevron'
  advChevron.innerHTML = ICON_CHEVRON_RIGHT
  const advText = document.createElement('span')
  advText.className = 'tt_sshAdvText'
  advText.textContent = t('section.advanced')
  const advMeta = document.createElement('span')
  advMeta.className = 'tt_sshAdvMeta'
  advToggle.appendChild(advChevron)
  advToggle.appendChild(advText)
  advToggle.appendChild(advMeta)
  const advBody = document.createElement('div')
  advBody.className = 'tt_sshAdvBody'

  /** 折叠区的三段各自「配了没有」，用于元信息与默认展开判据（空串 / 空对象都算没配）。 */
  const advancedSummary = () => {
    const parts = []
    if (parseJumpShorthand(fields.jumpHost.value) !== undefined) parts.push(t('section.jump'))
    if (fields.proxyCommand.value.trim() !== '') parts.push(t('section.proxyCommand'))
    if (fields.hostKeyAlias.value.trim() !== '') parts.push(t('field.hostKeyAlias'))
    return parts
  }
  const syncAdvanced = () => {
    const open = advBody.hidden === false
    advToggle.setAttribute('aria-expanded', open ? 'true' : 'false')
    // 图标与宿主同一对：收起 = 右尖括号、展开 = 下尖括号（见 ICON_CHEVRON_* 的注释）
    advChevron.innerHTML = open ? ICON_CHEVRON_DOWN : ICON_CHEVRON_RIGHT
    const parts = advancedSummary()
    // 收起时点名「里面配了什么」；没配就写清这一段是干什么的（否则一个「高级」按钮等于暗盒）
    advMeta.textContent = parts.length > 0
      ? t('meta.advancedConfigured', { items: parts.join(' · ') })
      : t('hint.advanced')
  }
  const setAdvancedOpen = (open) => {
    advBody.hidden = !open
    syncAdvanced()
  }
  advToggle.addEventListener('click', () => setAdvancedOpen(advBody.hidden === true))
  // 初始收起即可（此时 fields.* 还没建完，syncAdvanced 不能在这里跑——它要读那些字段）
  advBody.hidden = true
  advToggle.setAttribute('aria-expanded', 'false')

  /*
   * 跳板机（ProxyJump 单跳）。界面只给一个输入框（`[用户@]主机[:端口]`，与 OpenSSH 的写法
   * 一致），凭据默认沿用目标那一跳——企业内网里通常共用一把钥匙或同一个 agent，所以绝大
   * 多数情况只填这一行。勾掉「使用独立凭据」才展开覆盖字段。
   */
  advBody.appendChild(sectionLabel(t('section.jump')))
  const jumpHostRow = fieldRow('jumpHost', t('field.jumpHost'), { placeholder: t('placeholder.jumpHost') })
  advBody.appendChild(jumpHostRow)
  const jumpOwnRow = document.createElement('label')
  jumpOwnRow.className = 'tt_sshRow'
  // 与卡片里其它开关同一档：16×16 + 官方中性 brand 的选中色 + 焦点环（.tt_cardCheckbox）。
  // 少了这条就落到浏览器 UA 的蓝勾（#0275ff）上，和宿主设置页并排是两种语言。
  const jumpOwnCheck = document.createElement('input')
  jumpOwnCheck.type = 'checkbox'
  jumpOwnCheck.className = 'tt_cardCheckbox'
  const jumpOwnText = document.createElement('span')
  jumpOwnText.className = 'tt_cardLabel'
  jumpOwnText.textContent = t('check.jumpOwnCred')
  jumpOwnRow.appendChild(jumpOwnCheck)
  jumpOwnRow.appendChild(jumpOwnText)
  advBody.appendChild(jumpOwnRow)
  const jumpUsernameRow = fieldRow('jumpUsername', t('field.jumpUsername'), { placeholder: 'root' })
  const jumpAuthRow = fieldRow('jumpAuth', t('field.jumpAuth'), {
    select: [
      { value: '', label: t('option.authInherit') },
      { value: 'agent', label: t('option.authAgent') },
      { value: 'key', label: t('option.authKey') },
      { value: 'password', label: t('option.authPassword') },
    ],
  })
  const jumpKeyRow = fieldRow('jumpKeyPath', t('field.keyPath'), { placeholder: '~/.ssh/id_ed25519' })
  const jumpPassphraseRow = fieldRow('jumpPassphrase', t('field.passphrase'), { type: 'password' })
  const jumpPasswordRow = fieldRow('jumpPassword', t('field.password'), { type: 'password' })
  for (const row of [jumpUsernameRow, jumpAuthRow, jumpKeyRow, jumpPassphraseRow, jumpPasswordRow]) advBody.appendChild(row)
  const jumpHint = document.createElement('div')
  jumpHint.className = 'tt_cardHint'
  jumpHint.textContent = t('hint.jumpInherit')
  // 完整说明进悬浮（可见那行压到一句）——与代理命令、主机密钥别名两处同一处理
  jumpHint.title = t('hint.jumpInheritFull')
  advBody.appendChild(jumpHint)

  /*
   * 代理命令（ProxyCommand）。与跳板机同属「怎么到达目标」，但**信任级完全不同**：
   * 它是「本机任意命令执行」，所以宿主侧默认关闭（`allowProxyCommand`）。
   *
   * 界面决策：这一行**始终显示、始终可填**，关着时用一行灰字如实说明「现在不生效」。
   * 藏掉字段会更糟——用户换了台机器/关了开关之后，条目里配过什么就无从查看，也解释不了
   * 「我明明填过为什么没反应」。真正的闸门在宿主侧（关着时连接明确失败，不退回直连），
   * 这里的文案只是提前把话说清楚。
   */
  advBody.appendChild(sectionLabel(t('section.proxyCommand')))
  const proxyCommandRow = fieldRow('proxyCommand', t('field.proxyCommand'), { placeholder: t('placeholder.proxyCommand') })
  advBody.appendChild(proxyCommandRow)
  const proxyHint = document.createElement('div')
  proxyHint.className = 'tt_cardHint'
  proxyHint.textContent = t('hint.proxyCommand')
  proxyHint.title = t('hint.proxyCommandFull')
  advBody.appendChild(proxyHint)
  const proxyGateHint = document.createElement('div')
  proxyGateHint.className = 'tt_cardHint tt_sshProbeWarn'
  proxyGateHint.textContent = t('hint.proxyCommandDisabled')
  advBody.appendChild(proxyGateHint)
  /*
   * HostKeyAlias（0.25.0）：只改主机指纹**记在哪条记录里**，不改连接地址。归入「高级」
   * ——它是排查 TOFU 假告警（同一台机经不同地址触达）时才想起来改的字段。
   */
  advBody.appendChild(fieldRow('hostKeyAlias', t('field.hostKeyAlias'), { placeholder: t('placeholder.hostKeyAlias') }))
  const aliasHint = document.createElement('span')
  aliasHint.className = 'tt_cardHint'
  aliasHint.textContent = t('hint.hostKeyAlias')
  aliasHint.title = t('hint.hostKeyAliasFull')
  advBody.appendChild(aliasHint)
  /**
   * 闸门提示只在「填了命令 + 现在不会生效」时出现；文案按**原因**二选一：
   *   - 未获宿主授权 → 说清设哪个环境变量 + 要重启（那个开关在设置卡片里是点不动的）；
   *   - 已授权但开关关着 → 只要去把开关打开。
   * 合成一句话会让用户对着一个点不动的开关反复点。
   */
  const syncProxyGate = () => {
    const filled = fields.proxyCommand.value.trim() !== ''
    const granted = allowProxyCommandGrantedCache
    const effective = granted && allowProxyCommandCache
    proxyGateHint.textContent = granted ? t('hint.proxyCommandDisabled') : t('hint.proxyCommandNotGranted')
    proxyGateHint.style.display = filled && !effective ? '' : 'none'
  }
  fields.proxyCommand.addEventListener('input', syncProxyGate)
  syncProxyGate()

  /**
   * 跳板机那一跳的规格（没填就返回 undefined）。
   *
   * 与宿主侧的 `sanitizeJumpSpec` 同一口径：**缺省字段不写进结果**——「没写」的含义是
   * 「继承目标那一跳」，写成空串会变成「显式空凭据」，跳板机就认证不上了。
   */
  const jumpFromFields = () => {
    const shorthand = parseJumpShorthand(fields.jumpHost.value)
    if (shorthand === undefined) return undefined
    if (jumpOwnCheck.checked !== true) return shorthand
    // 显式放宽类型：下面要往这个对象上补 auth/keyPath/...（parseJumpShorthand 只声明了三个字段）
    const jump = /** @type {Record<string, unknown>} */ ({ ...shorthand })
    const username = fields.jumpUsername.value.trim()
    if (username !== '') jump.username = username
    const auth = fields.jumpAuth.value
    if (auth === 'agent' || auth === 'key' || auth === 'password') jump.auth = auth
    const keyPath = fields.jumpKeyPath.value.trim()
    if (keyPath !== '') jump.keyPath = keyPath
    if (fields.jumpPassphrase.value !== '') jump.passphrase = fields.jumpPassphrase.value
    if (fields.jumpPassword.value !== '') jump.password = fields.jumpPassword.value
    return jump
  }

  /**
   * 代理命令那一行（没填就返回 undefined）。
   *
   * 与宿主侧 `sanitizeProxyCommand` 同口径：**空 = 这个字段不存在**（不写空串进 spec）。
   * 与跳板机同时填时**不在这里二选一**：优先关系（ProxyJump 优先）由宿主侧的拨号处
   * 一处决定并记 warn，界面只管把用户填的东西如实带过去。
   */
  const proxyCommandFromFields = () => {
    const raw = fields.proxyCommand.value.trim()
    return raw === '' ? undefined : raw
  }

  /** 显隐：没填跳板机时整段退化成一个输入框；勾了独立凭据才展开覆盖字段。 */
  const syncJumpRows = () => {
    const hasJump = parseJumpShorthand(fields.jumpHost.value) !== undefined
    const own = hasJump && jumpOwnCheck.checked === true
    jumpOwnRow.style.display = hasJump ? '' : 'none'
    for (const row of [jumpUsernameRow, jumpAuthRow, jumpKeyRow, jumpPassphraseRow, jumpPasswordRow]) {
      row.style.display = own ? '' : 'none'
    }
    // 认证方式选了 key 才显示私钥/口令；password 才显示密码（与上面目标那段同规则）
    jumpKeyRow.style.display = own && fields.jumpAuth.value === 'key' ? '' : 'none'
    jumpPassphraseRow.style.display = own && fields.jumpAuth.value === 'key' ? '' : 'none'
    jumpPasswordRow.style.display = own && fields.jumpAuth.value === 'password' ? '' : 'none'
    jumpHint.style.display = hasJump ? '' : 'none'
  }
  fields.jumpHost.addEventListener('input', syncJumpRows)
  fields.jumpAuth.addEventListener('change', syncJumpRows)
  jumpOwnCheck.addEventListener('change', syncJumpRows)

  body.appendChild(sectionLabel(t('section.options')))
  const fwdRow = document.createElement('label')
  fwdRow.className = 'tt_cardRow'
  const fwdCheck = document.createElement('input')
  fwdCheck.type = 'checkbox'
  fwdCheck.className = 'tt_cardCheckbox'
  const fwdLabel = document.createElement('span')
  fwdLabel.className = 'tt_cardLabel'
  fwdLabel.textContent = t('check.agentForward')
  fwdRow.appendChild(fwdCheck)
  fwdRow.appendChild(fwdLabel)
  body.appendChild(fwdRow)

  // 持久会话（0.10.0，宿主 persistence=tmux 时显示）：远程 tmux 托管，断线/
  // 宿主重启后重开即恢复；随连接簿条目保存
  const persistRow = document.createElement('label')
  persistRow.className = 'tt_cardRow'
  const persistCheck = document.createElement('input')
  persistCheck.type = 'checkbox'
  persistCheck.className = 'tt_cardCheckbox'
  const persistLabel = document.createElement('span')
  persistLabel.className = 'tt_cardLabel'
  persistLabel.textContent = t('check.persist')
  persistRow.appendChild(persistCheck)
  persistRow.appendChild(persistLabel)
  // 设置开关是唯一开关：开启时默认勾选（可对单次连接取消）
  persistCheck.checked = persistenceCache === 'tmux'
  if (persistenceCache === 'tmux') body.appendChild(persistRow)

  const saveRow = document.createElement('label')
  saveRow.className = 'tt_cardRow'
  const saveCheck = document.createElement('input')
  saveCheck.type = 'checkbox'
  saveCheck.className = 'tt_cardCheckbox'
  const saveLabel = document.createElement('span')
  saveLabel.className = 'tt_cardLabel'
  saveLabel.textContent = t('check.saveToBook')
  saveRow.appendChild(saveCheck)
  saveRow.appendChild(saveLabel)
  body.appendChild(saveRow)
  const nameRow = fieldRow('name', t('field.bookName'), { placeholder: t('placeholder.bookName') })
  /*
   * 名称行**常显**（0.31.0，用户原话「这个默认展开吧」）：从前要**先勾上勾选框**才出现这一行，
   * 想改个名字得先勾、再回头找它。现在勾选状态由名字决定（规则见 `save-book.js` 的文件头）：
   * 填了名字自动勾上、清空自动取消、手动取消连名字一起清掉（不留「名字还在但不会保存」的悬空态）。
   */
  body.appendChild(nameRow)
  // 「高级」折叠区排在常用段之后：收起时它就是表单的最后一行，展开的那几段也仍然在
  // 「选项」之下（顺序不变，只是默认不占高度）
  body.appendChild(advToggle)
  body.appendChild(advBody)
  saveCheck.addEventListener('change', () => {
    fields.name.value = nameForBookChecked(saveCheck.checked, fields.name.value, fields.host.value)
    if (saveCheck.checked) fields.name.focus()
  })
  /*
   * 只在新连接那条路上接「填名字 = 要保存」：**编辑模式不能接**。
   * 编辑态那一行是「这本书条目自己的名字」，连接按钮走的是「不保存、直接连」那条路；
   * 要是打字顺手把 `saveCheck.checked` 顶成 true，点「连接」就会拿这个名字去**同名覆盖**写回
   * 配置（等于开一次对话框就潜在地改一次配置）——那不是用户要的。
   */
  if (!isEdit) {
    fields.name.addEventListener('input', () => {
      saveCheck.checked = checkedForBookName(fields.name.value)
    })
  }
  // 编辑模式：不勾选保存，直接以「保存修改」写回连接簿（名称字段常驻可改名）
  if (isEdit) {
    saveRow.style.display = 'none'
    fields.name.value = String(editing.name ?? '')
    fields.host.value = String(editing.host ?? '')
    fields.port.value = String(editing.port ?? 22)
    fields.username.value = String(editing.username ?? '')
    fields.auth.value = editing.auth === 'key' || editing.auth === 'password' ? String(editing.auth) : 'agent'
    fields.keyPath.value = String(editing.keyPath ?? '')
    fields.passphrase.value = String(editing.passphrase ?? '')
    fields.password.value = String(editing.password ?? '')
    // 跳板机回填：简写进输入框；有显式凭据才勾「独立凭据」并展开
    const editingJump = editing.jump !== null && typeof editing.jump === 'object' ? /** @type {Record<string, unknown>} */ (editing.jump) : null
    fields.jumpHost.value = formatJumpShorthand(editingJump)
    if (editingJump !== null) {
      const ownJumpCred = editingJump.auth !== undefined || editingJump.keyPath !== undefined || editingJump.password !== undefined || editingJump.passphrase !== undefined
      jumpOwnCheck.checked = ownJumpCred
      if (ownJumpCred) {
        fields.jumpUsername.value = String(editingJump.username ?? '')
        fields.jumpAuth.value = editingJump.auth === 'key' || editingJump.auth === 'password' ? String(editingJump.auth) : ''
        fields.jumpKeyPath.value = String(editingJump.keyPath ?? '')
        fields.jumpPassphrase.value = String(editingJump.passphrase ?? '')
        fields.jumpPassword.value = String(editingJump.password ?? '')
      }
    }
    fwdCheck.checked = editing.agentForward === true
    fields.hostKeyAlias.value = String(editing.hostKeyAlias ?? '')
    // 代理命令回填（原样字符串：它本来就是一条命令行，不做简写解析）
    fields.proxyCommand.value = String(editing.proxyCommand ?? '')
    syncProxyGate()
    persistCheck.checked = persistenceCache === 'tmux'
  }

  /*
   * 状态带：错误与试连结果是「同一块地方的两条消息」，统一收进一个**定高**容器。
   * 定高是为了不让消息出现时把卡片撑高——卡片在遮罩里垂直居中，一变高整个对话框
   * 都会跳（试连按钮点一下布局就动，实测很难受）。空消息靠 :empty 隐藏。
   */
  const statusEl = document.createElement('div')
  statusEl.className = 'tt_sshStatus'
  const errorEl = document.createElement('div')
  errorEl.className = 'tt_sshError'
  const probeEl = document.createElement('div')
  probeEl.className = 'tt_sshProbeResult'
  statusEl.appendChild(errorEl)
  statusEl.appendChild(probeEl)
  foot.appendChild(statusEl)
  syncJumpRows()
  /*
   * 折叠区的初始态在这里定稿（此时 fields.* 全部就位、编辑态也回填完了）：
   * **条目里真的配过才展开**——新建连接与空条目一律收起，省掉一整屏。
   */
  setAdvancedOpen(advancedSummary().length > 0)
  for (const advancedField of [fields.jumpHost, fields.proxyCommand, fields.hostKeyAlias]) {
    advancedField.addEventListener('input', syncAdvanced)
  }

  /**
   * HostKeyAlias（0.25.0）：空串 = 不给这个字段（宿主侧「没写」= 按 host 定位）。
   * 与跳板机 / 代理命令同一套「留空即不写」的写法，避免把空串当成一次显式的清空。
   */
  const collectHostKeyAlias = () => fields.hostKeyAlias.value.trim()

  /** 从当前对话框字段收集 probe spec（不含 name/persist）；字段不齐返回 null 并提示。 */
  const collectProbeSpec = () => {
    errorEl.textContent = ''
    const host = fields.host.value.trim()
    const username = fields.username.value.trim()
    let port = Number(fields.port.value)
    if (!Number.isInteger(port) || port < 1 || port > 65535) port = 22
    if (host === '' || username === '') {
      errorEl.textContent = t('error.hostUserRequired')
      return null
    }
    const auth = fields.auth.value
    const spec = { host, port, username, auth }
    const jump = jumpFromFields()
    if (jump !== undefined) spec.jump = jump
    const proxyCommand = proxyCommandFromFields()
    if (proxyCommand !== undefined) spec.proxyCommand = proxyCommand
    if (auth === 'key') {
      const keyPath = fields.keyPath.value.trim()
      if (keyPath === '') {
        errorEl.textContent = t('error.keyPathRequired')
        return null
      }
      spec.keyPath = keyPath
      const passphrase = fields.passphrase.value
      if (passphrase !== '') spec.passphrase = passphrase
    }
    if (auth === 'password') {
      const password = fields.password.value
      if (password === '') {
        errorEl.textContent = t('error.passwordRequired')
        return null
      }
      spec.password = password
    }
    if (fwdCheck.checked) spec.agentForward = true
    const alias = collectHostKeyAlias()
    if (alias !== '') spec.hostKeyAlias = alias
    return spec
  }

  // 动作行分两组：左侧次要操作（取消 / 文件浏览 / 保存修改 / 试连），
  // 右侧主操作（连接）——编辑态按钮多时不至于挤成一排
  const actions = document.createElement('div')
  actions.className = 'tt_sshActions'
  const actionsSecondary = document.createElement('div')
  actionsSecondary.className = 'tt_sshActionsGroup'
  const actionsPrimary = document.createElement('div')
  actionsPrimary.className = 'tt_sshActionsGroup'
  actions.appendChild(actionsSecondary)
  actions.appendChild(actionsPrimary)
  const cancelBtn = document.createElement('button')
  cancelBtn.type = 'button'
  cancelBtn.className = 'tt_toolBtn'
    cancelBtn.textContent = t('btn.cancel')
  const connectBtn = document.createElement('button')
  connectBtn.type = 'button'
  connectBtn.className = 'tt_cardSave'
    connectBtn.textContent = t('btn.connect')
  actionsSecondary.appendChild(cancelBtn)
  const sftpBtn = document.createElement('button')
  sftpBtn.type = 'button'
  sftpBtn.className = 'tt_toolBtn'
    sftpBtn.textContent = t('btn.fileBrowse')
    sftpBtn.title = t('btn.browseTitle')
  sftpBtn.addEventListener('click', () => {
    errorEl.textContent = ''
    const host = fields.host.value.trim()
    const username = fields.username.value.trim()
    let port = Number(fields.port.value)
    if (!Number.isInteger(port) || port < 1 || port > 65535) port = 22
    if (host === '' || username === '') {
      errorEl.textContent = t('error.hostUserRequired')
      return
    }
    const auth = fields.auth.value
    const spec = { host, port, username, auth }
    const jump = jumpFromFields()
    if (jump !== undefined) spec.jump = jump
    const proxyCommand = proxyCommandFromFields()
    if (proxyCommand !== undefined) spec.proxyCommand = proxyCommand
    if (auth === 'key') {
      const keyPath = fields.keyPath.value.trim()
      if (keyPath === '') {
        errorEl.textContent = t('error.keyPathRequired')
        return
      }
      spec.keyPath = keyPath
      const passphrase = fields.passphrase.value
      if (passphrase !== '') spec.passphrase = passphrase
    }
    if (auth === 'password') {
      const password = fields.password.value
      if (password === '') {
        errorEl.textContent = t('error.passwordRequired')
        return
      }
      spec.password = password
    }
    if (fwdCheck.checked) spec.agentForward = true
    const alias = collectHostKeyAlias()
    if (alias !== '') spec.hostKeyAlias = alias
    closeSshDialog()
    // 连接对话框里填的临时规格：同样归属当前活动标签（规则统一，见「+」菜单那条）
    openSftpBrowser(spec)
  })
  actionsSecondary.appendChild(sftpBtn)
  let saveEditBtn = null
  if (isEdit) {
    saveEditBtn = document.createElement('button')
    saveEditBtn.type = 'button'
    saveEditBtn.className = 'tt_toolBtn'
        saveEditBtn.textContent = t('btn.saveEdit')
    saveEditBtn.addEventListener('click', () => {
      errorEl.textContent = ''
      const host = fields.host.value.trim()
      const username = fields.username.value.trim()
      if (host === '' || username === '') {
        errorEl.textContent = t('error.hostUserRequired')
        return
      }
      let port = Number(fields.port.value)
      if (!Number.isInteger(port) || port < 1 || port > 65535) port = 22
      const auth = fields.auth.value
      const name = fields.name.value.trim() || host
      const next = {
        name,
        host,
        port,
        username,
        auth,
        keyPath: auth === 'key' ? fields.keyPath.value.trim() : '',
        passphrase: fields.passphrase.value,
        password: fields.password.value,
        agentForward: fwdCheck.checked,
        hostKeyAlias: collectHostKeyAlias(),
        persist: persistCheck.checked,
      }
      // 跳板机：留空就不写这个字段（宿主侧的「没写」= 直连／继承，空对象反而会走清洗）
      const nextJump = jumpFromFields()
      if (nextJump !== undefined) next.jump = nextJump
      // 代理命令：编辑对话框里清空 = 就是要删掉它，所以这里**空串也写**（清洗会当没配）
      next.proxyCommand = fields.proxyCommand.value.trim()
      if (auth === 'key' && next.keyPath === '') {
        errorEl.textContent = t('error.keyPathRequired')
        return
      }
      if (saveEditBtn !== null) saveEditBtn.disabled = true
      void (async () => {
        const stored = await passwordCred.storeIfRequested()
        if (stored.error !== undefined) {
          errorEl.textContent = stored.error
          if (saveEditBtn !== null) saveEditBtn.disabled = false
          return
        }
        if (stored.value !== undefined) next.password = stored.value
        const error = await saveSshHostUpdate(String(editing.name ?? ''), next)
        if (saveEditBtn !== null) saveEditBtn.disabled = false
        if (error !== undefined) {
                    errorEl.textContent = t('error.saveCredFailed', { error })
          return
        }
        closeSshDialog()
      })()
    })
    actionsSecondary.appendChild(saveEditBtn)
  }
  // 试连：不建会话、不占名额；按当前填写诊断 TCP/主机密钥/认证（不落盘 TOFU）
  const probeBtn = document.createElement('button')
  probeBtn.type = 'button'
  probeBtn.className = 'tt_toolBtn'
    probeBtn.textContent = t('btn.probe')
    probeBtn.title = t('btn.probeTitle')
  probeBtn.addEventListener('click', () => {
    const spec = collectProbeSpec()
    if (spec === null) return
    probeEl.className = 'tt_sshProbeResult'
        probeEl.textContent = t('msg.probing')
    probeBtn.disabled = true
    void probeSshFetch(spec, false).then((out) => {
      probeBtn.disabled = false
      if (out.result) {
        probeEl.className = 'tt_sshProbeResult' + (out.result.auth?.ok === true ? ' tt_sshProbeOk' : ' tt_sshProbeBad')
        probeEl.textContent = probeSummary(out.result)
      } else {
        probeEl.className = 'tt_sshProbeResult tt_sshProbeBad'
                probeEl.textContent = t('error.probeFailed', { detail: String(out.error || t('error.unknown')) })
      }
    })
  })
  actionsSecondary.appendChild(probeBtn)
  actionsPrimary.appendChild(connectBtn)
  foot.appendChild(actions)

  const syncAuthRows = () => {
    keyRow.style.display = fields.auth.value === 'key' ? '' : 'none'
    passphraseRow.style.display = fields.auth.value === 'key' ? '' : 'none'
    passphraseEnv.row.style.display = fields.auth.value === 'key' ? '' : 'none'
    passwordRow.style.display = fields.auth.value === 'password' ? '' : 'none'
    passwordEnv.row.style.display = fields.auth.value === 'password' ? '' : 'none'
    passwordCred.row.style.display = fields.auth.value === 'password' ? '' : 'none'
  }
  fields.auth.addEventListener('change', syncAuthRows)
  syncAuthRows()
  // 新建连接也要对一次凭据状态：宿主没有凭据服务时，这一行得先禁用并说明原因
  void passwordCred.refresh()

  cancelBtn.addEventListener('click', () => closeSshDialog())
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) closeSshDialog()
  })

  connectBtn.addEventListener('click', async () => {
    errorEl.textContent = ''
    // 并发上限前置校验：达到上限不发起连接（对话框留在原地提示）
    const limitText = await sessionLimitNotice()
    if (limitText !== null) {
      errorEl.textContent = limitText
      return
    }
    const host = fields.host.value.trim()
    const username = fields.username.value.trim()
    let port = Number(fields.port.value)
    if (!Number.isInteger(port) || port < 1 || port > 65535) port = 22
    if (host === '' || username === '') {
      errorEl.textContent = t('error.hostUserRequired')
      return
    }
    const auth = fields.auth.value
    const spec = { t: 'ssh', host, port, username, auth }
    /*
     * 跳板机 / 代理命令必须同时进**两条路**：本次连接的 spec，以及（勾了保存时的）连接簿条目。
     *
     * 这里曾经漏过一遍（2026-09-25）：对话框里填了跳板机，连出去却是直连、存下来的条目也没有
     * 跳板机——「配了等于没配」，而且症状是「连不上」（没有任何提示说跳板机被丢了）。四个出口
     * （连接 / 试连 / 文件浏览 / 保存修改）必须走同一个取值函数，漏一个就是这一类缺陷（**D64**）。
     */
    const jump = jumpFromFields()
    if (jump !== undefined) spec.jump = jump
    const proxyCommand = proxyCommandFromFields()
    if (proxyCommand !== undefined) spec.proxyCommand = proxyCommand
    if (auth === 'key') {
      const keyPath = fields.keyPath.value.trim()
      if (keyPath !== '') spec.keyPath = keyPath
      const passphrase = fields.passphrase.value
      if (passphrase !== '') spec.passphrase = passphrase
    }
    if (auth === 'password') {
      const password = fields.password.value
      if (password !== '') spec.password = password
    }
    if (fwdCheck.checked) spec.agentForward = true
    const alias = collectHostKeyAlias()
    if (alias !== '') spec.hostKeyAlias = alias
    if (persistCheck.checked) {
      spec.persist = true
      spec.persistName = newPersistName()
    }
    const targetLabel = port !== 22 ? username + '@' + host + ':' + port : username + '@' + host
    const proceed = (bookName) => {
      closeSshDialog()
      if (modalEl === null) return // 对话框存续期间面板被关闭：不再开标签
      addTab(spec, bookName !== '' ? bookName : targetLabel)
    }
    if (!saveCheck.checked) {
      // 没勾「保存到连接簿」就没有配置可依附：这时不存密码（否则留下一个没人引用的孤儿）。
      // 凭据那一行的勾选框只对"会保存"的路径生效，label 里已写明「保存时存入」。
      proceed('')
      return
    }
    const bookName = fields.name.value.trim() || host
    connectBtn.disabled = true
    void (async () => {
      const stored = await passwordCred.storeIfRequested()
      if (stored.error !== undefined) {
        errorEl.textContent = stored.error
        connectBtn.disabled = false
        return
      }
      const password = stored.value ?? spec.password ?? ''
      const error = await saveSshHostEntry({
        name: bookName,
        host,
        port,
        username,
        auth,
        keyPath: spec.keyPath ?? '',
        passphrase: spec.passphrase ?? '',
        password,
        agentForward: fwdCheck.checked,
        hostKeyAlias: collectHostKeyAlias(),
        persist: persistCheck.checked,
        // 同上：存进连接簿的那一份也要带跳板机 / 代理命令，否则「连接这次成功、下次直连」
        ...(jump !== undefined ? { jump } : {}),
        proxyCommand: fields.proxyCommand.value.trim(),
      })
      connectBtn.disabled = false
      if (error !== undefined) {
                errorEl.textContent = t('error.saveBookFailed', { error })
        return
      }
      proceed(bookName)
    })()
  })

  card.appendChild(head)
  card.appendChild(body)
  card.appendChild(foot)
  backdrop.appendChild(card)
  document.body.appendChild(backdrop)
  sshDialogEl = backdrop
  fields.host.focus()
}

function closeSshDialog() {
  if (sshDialogEl === null) return
  sshDialogEl.remove()
  sshDialogEl = null
}

/** 保存一条连接簿：sshHosts 整体替换（同名覆盖）；返回错误信息或 undefined。 */
async function saveSshHostEntry(entry) {
  const next = [...sshHostsCache.filter((host) => host?.name !== entry.name), entry]
  try {
    const res = await fetch('/api/dsh-tty/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sshHosts: next }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.ok) return String(data.error || 'HTTP ' + res.status)
    syncSshHostsCache(data.config)
    return undefined
  } catch (error) {
    return String(error && error.message ? error.message : error)
  }
}

/** 编辑保存：按原始名称替换连接簿条目（支持改名，冲突校验）；返回错误信息或 undefined。 */
async function saveSshHostUpdate(originalName, entry) {
  if (entry.name !== originalName && sshHostsCache.some((host) => host?.name === entry.name)) {
        return t('error.bookNameTaken', { name: entry.name })
  }
  const next = sshHostsCache.map((host) => (host?.name === originalName ? entry : host))
  try {
    const res = await fetch('/api/dsh-tty/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sshHosts: next }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.ok) return String(data.error || 'HTTP ' + res.status)
    syncSshHostsCache(data.config)
    return undefined
  } catch (error) {
    return String(error && error.message ? error.message : error)
  }
}

/* ============================ SFTP 双栏浏览器 ============================ */

/**
 * SFTP 双栏浏览器（0.9.0，设置 sftpStyle=dual 时替代单窗体）：左本机 / 右远程
 * 两栏，行内「⇨ / ⇦」把条目对拷到对面栏的当前目录——走
 * /api/dsh-tty/local-fs/transfer 由宿主服务端流式直传（目录递归、同名覆盖，
 * 字节不经过浏览器）；本机侧浏览/改名/删除走同路由，远程侧复用单窗体的
 * /api/dsh-tty/sftp/*。与单窗体共用 sftpDialogEl 互斥与 Esc 关闭。
 */
function openSftpDual(spec, label, ownerKey) {
  const owner = resolveDockOwner(ownerKey, activeSid)
  if (isSftpOpen(owner)) return

  const card = document.createElement('div')
  card.className = 'tt_sftpDualCard'

  // 标题行：标题 + 右上角 ✕ 关闭
  const titleRow = document.createElement('div')
  titleRow.className = 'tt_sftpTitleRow'
  const title = document.createElement('div')
  title.className = 'tt_sshTitle'
  title.innerHTML = ICON_FOLDER + '<span></span>'
    title.lastElementChild.textContent = t('panel.sftpDual', { label })
  const titleClose = document.createElement('button')
  titleClose.type = 'button'
  titleClose.className = 'tt_close'
    titleClose.title = t('btn.close')
  titleClose.innerHTML = ICON_CLOSE
  titleClose.addEventListener('click', () => closeSftpDialog(owner))
  titleRow.appendChild(title)
  titleRow.appendChild(titleClose)
  card.appendChild(titleRow)

  const status = document.createElement('div')
  status.className = 'tt_sftpStatus'
  const setDialogStatus = (text, kind) => {
    status.textContent = text
    if (kind === undefined) delete status.dataset.state
    else status.dataset.state = kind
  }

  /** 两侧栏共享传输互斥：传输期间两栏都置忙。 */
  let jointBusy = false
  const runJoint = (busyText, task) => {
    if (jointBusy || panes.local.busy || panes.remote.busy) return
    jointBusy = true
    for (const pane of [panes.local, panes.remote]) pane.setBusy(true)
    setDialogStatus(busyText, 'busy')
    Promise.resolve()
      .then(task)
      .catch((error) => {
        // 行自己的着色由各条传输路径负责（它们各自持有句柄）；这里只落状态行
        setDialogStatus(String(error && error.message ? error.message : error), 'error')
      })
      .finally(() => {
        jointBusy = false
        for (const pane of [panes.local, panes.remote]) pane.setBusy(false)
      })
  }

  /** 把行内编辑器插到对应栏的工具行之下（与单窗体一致的视觉位置）。 */
  const showEditor = (kind) => {
    panes[kind].bar.after(editor)
    editor.style.display = ''
    editorInput.focus()
    editorInput.select()
  }

  const panes = {}

  /**
   * 目录 + 名字拼路径（0.19.0 的守卫照旧适用）：**base 为空时抛错**，别拼出 `/name`
   * ——空 base 发给宿主会被按相对路径 / 宿主进程 cwd 解析。
   *
   * 与 `buildPane` 里那个同名局部函数是同一份规则，但它只活在那一栏的闭包里，而
   * `uploadInto`（拖拽上传）在两栏之上，够不到。
   */
  const joinChild = (dir, name) => {
    if (dir === undefined || dir === '') throw new Error(t('error.dirNotReady'))
    return dir.endsWith('/') || dir.endsWith('\\') ? dir + name : dir + '/' + name
  }

  /**
   * 构建一侧栏。api 按 kind 分发：remote → /api/dsh-tty/sftp/*（带 spec），
   * local → /api/dsh-tty/local-fs/*。返回 loadDir / renderRows / 传输入口。
   */
  const buildPane = (kind, titleText) => {
    const pane = { kind, path: '', busy: false }
    const wrap = document.createElement('div')
    wrap.className = 'tt_sftpPane'

    const head = document.createElement('div')
    head.className = 'tt_sftpPaneHead'
    const headTitle = document.createElement('span')
    headTitle.textContent = titleText
    // 每栏自己的条目数：不再共用一个底部状态行（否则只有后加载的一栏有数字）
    const headMeta = document.createElement('span')
    headMeta.className = 'tt_sftpPaneMeta'
    head.appendChild(headTitle)
    head.appendChild(headMeta)
    wrap.appendChild(head)

    const bar = document.createElement('div')
    bar.className = 'tt_sftpBar'
    const pathInput = document.createElement('input')
    pathInput.type = 'text'
    pathInput.className = 'tt_sftpPath'
        pathInput.placeholder = kind === 'local' ? t('placeholder.localPath') : t('placeholder.remotePath')
    pathInput.spellcheck = false
    pathInput.autocomplete = 'off'
    const refreshBtn = document.createElement('button')
    refreshBtn.type = 'button'
    refreshBtn.className = 'tt_toolBtn'
        refreshBtn.innerHTML = ICON_REFRESH + '<span>' + t('btn.refresh') + '</span>'
    const mkdirBtn = document.createElement('button')
    mkdirBtn.type = 'button'
    mkdirBtn.className = 'tt_toolBtn'
        mkdirBtn.innerHTML = ICON_MKDIR + '<span>' + t('btn.mkdir') + '</span>'
    /*
     * 隐藏文件开关（0.25.0）：默认关（与单窗体、与多数文件管理器一致），但必须能打开
     * ——`.env` / `.gitignore` 这类文件在配置工作里是主角，而 SFTP list 照实返回它们。
     * 过滤在**渲染层**（宿主与 agent 的 sftp_list 都照实给全部条目，见 sftp-view.js）。
     */
    const hiddenBtn = document.createElement('button')
    hiddenBtn.type = 'button'
    hiddenBtn.className = 'tt_toolBtn tt_toolToggle'
    hiddenBtn.textContent = t('btn.hiddenFiles')
    hiddenBtn.title = t('btn.hiddenFilesTitle')
    if (showHiddenCache) hiddenBtn.dataset.on = ''
    bar.appendChild(pathInput)
    bar.appendChild(refreshBtn)
    bar.appendChild(mkdirBtn)
    bar.appendChild(hiddenBtn)
    wrap.appendChild(bar)

    const list = document.createElement('div')
    list.className = 'tt_sftpList'
    wrap.appendChild(list)
    pane.bar = bar // 行内编辑器插入位置（工具行之下）

    const setBusy = (busy) => {
      pane.busy = busy
      for (const el of [refreshBtn, mkdirBtn]) el.disabled = busy
      pathInput.disabled = busy
    }

    const api = async (action, payload) => {
      const base = kind === 'local' ? '/api/dsh-tty/local-fs/' : '/api/dsh-tty/sftp/'
      const body = kind === 'local' ? payload : { ...spec, ...payload }
      const res = await fetch(base + action, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.ok !== true) throw new Error(String(data.error || 'HTTP ' + res.status))
      return data
    }

    const runTask = (busyText, task) => {
      if (pane.busy || jointBusy) return
      setBusy(true)
      setDialogStatus(busyText, 'busy')
      return Promise.resolve()
        .then(task)
        .catch((error) => setDialogStatus(String(error && error.message ? error.message : error), 'error'))
        .finally(() => setBusy(false))
    }

    // base 为空（目录未定位）时抛错而不是拼出 "/name"（0.19.0：空 base 会被
    // 服务端按相对路径/宿主 cwd 解析）
    const joinChild = (dir, name) => {
            if (dir === undefined || dir === '') throw new Error(t('error.dirNotReady'))
      return dir.endsWith('/') || dir.endsWith('\\') ? dir + name : dir + '/' + name
    }

    const rowOf = (entry) => {
      const full = joinChild(pane.path, entry.name)
      const metaParts = []
            if (entry.isDir === true) metaParts.push(t('meta.dir'))
      else metaParts.push(formatBytes(Number(entry.size)) || '—')
      const mtime = formatMtime(Number(entry.mtime))
      if (mtime !== '') metaParts.push(mtime)
      const row = listRow(entry.isDir ? ICON_FOLDER : entry.isSymlink ? ICON_LINK : ICON_FILE, entry.name, metaParts.join(' · '), entry.isDir === true ? 'dir' : entry.isSymlink === true ? 'link' : 'file')
      const reload = () => pane.loadDir(pane.path)
      const other = kind === 'local' ? panes.remote : panes.local
      if (entry.isDir === true) {
        row.addEventListener('click', (event) => {
          if (event.target instanceof Element && event.target.closest('.tt_sftpAct') !== null) return
          void pane.loadDir(full)
        })
      }
      // 直传：⇨ 本机→远程 / ⇦ 远程→本机（对面栏当前目录下；目录递归、同名覆盖）
      // 0.12.0：服务端任务化——start 拿 jobId，轮询进度（真实字节百分比），
      // ✕ 打 cancel 中止（服务端销毁流并删半截文件）。
            appendAct(row, kind === 'local' ? ICON_ARROW_RIGHT : ICON_ARROW_LEFT, t('btn.transferTo', { target: kind === 'local' ? t('meta.remote') : t('meta.local'), path: other.path }), () => {
        // 路径未就绪（0.19.0）：列表还没回包 / 本机 list 失败时 path 为空——
        // 空路径发给宿主会被按宿主进程 cwd 解析，整树落到安装目录之类位置
        if (pane.path === '' || other.path === '') {
                    setDialogStatus(t('error.transferDirsNotReady'), 'error')
          return
        }
                runJoint(t('msg.transferring', { name: entry.name }), async () => {
          // 卡片在任务真的开跑后才出现：runJoint 被互斥挡住时不留一张空卡
          const job = progress.begin({ name: entry.name, direction: kind === 'local' ? 'up' : 'down' })
          job.pulse(0)
          const res = await fetch('/api/dsh-tty/local-fs/transfer', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              action: 'start',
              direction: kind === 'local' ? 'up' : 'down',
              ...spec,
              localPath: kind === 'local' ? full : joinChild(other.path, entry.name),
              remotePath: kind === 'local' ? joinChild(other.path, entry.name) : full,
            }),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok || data.ok !== true) {
                        job.fail(t('error.transferFailed'))
            throw new Error(String(data.error || 'HTTP ' + res.status))
          }
          const jobId = data.job?.id
          if (typeof jobId !== 'string' || jobId === '') {
                        job.fail(t('error.transferFailed'))
                        throw new Error(t('error.noTaskId'))
          }
          let outcome
          try {
            outcome = await trackTransfer(job, jobId, entry.name, setDialogStatus)
          } catch (error) {
            job.fail(t('status.failed'))
            throw error
          }
          if (outcome === 'canceled') {
            job.dismiss()
                        setDialogStatus(t('msg.transferCanceled', { name: entry.name }))
          } else {
                        job.done(t('status.done'))
                        setDialogStatus(t('msg.transferred', { name: entry.name }))
          }
          await other.loadDir(other.path)
        })
      })
      if (kind !== 'local' && entry.isDir !== true) {
        // 远程文件保留浏览器下载（⬇）
                appendAct(row, ICON_DOWNLOAD, t('btn.download', { name: entry.name }), () => void downloadRemoteEntry(entry, full))
      }
            appendAct(row, ICON_EDIT, t('btn.rename', { name: entry.name }), () => {
                editorInput.placeholder = t('placeholder.newName')
        editorInput.value = entry.name
        showEditor(kind)
        editorCommit = async () => {
          const value = editorInput.value.trim()
          if (value === '' || value === entry.name) return
          closeEditor()
                    await pane.runTask(t('msg.renaming', { name: entry.name }), async () => {
            await api('rename', { from: full, to: joinChild(pane.path, value) })
            await reload()
          })
        }
      })
            appendDelete(row, () => pane.runTask(t('msg.deleting', { name: entry.name }), async () => {
        await api('remove', { path: full, recursive: entry.isDir === true })
        await reload()
                setDialogStatus(t('msg.deleted', { name: entry.name }))
      }), entry)
      return row
    }

    const renderRows = (entries) => {
      list.textContent = ''
      if (pane.path !== '' && pane.path !== '/' && /^[A-Za-z]:[\\/]?$/.test(pane.path) === false) {
                const up = listRow(ICON_UP, t('list.parentDir'), '', 'up')
        up.addEventListener('click', () => {
          // 本机栏用独立的父级函数（0.19.0）：parentRemotePath 只按 '/' 切、
          // index<=0 回 '/'——Windows 上 C:\Users\me 点「..」会请求 listLocalDir('/')
          // 直接跳到盘根且再点出不去
          const parent = kind === 'local' ? parentLocalPath(pane.path) : parentRemotePath(pane.path)
          if (parent !== null) void pane.loadDir(parent)
        })
        list.appendChild(up)
      }
      /*
       * 隐藏文件过滤在**渲染层**（0.25.0）：宿主 list 与 agent 的 sftp_list 照实返回
       * 全部条目——「看不看得到」是界面选择，不是数据缺失。`pane.rawEntries` 留着
       * 原始列表，切换开关时不必重新请求目录。
       */
      const rows = filterEntries(entries, showHiddenCache)
      if (rows.length === 0) {
        const empty = document.createElement('div')
        empty.className = 'tt_addMenuTitle'
                empty.textContent = entries.length > 0 ? t('list.hiddenOnly') : t('list.emptyDir')
        list.appendChild(empty)
        return
      }
      // 大目录截断渲染（0.19.0）：每行 3-5 个按钮 + 独立监听器，万级条目会把
      // 面板卡死——先渲染前 500 行，其余用占位行提示（过滤/跳转即可定位）
      const RENDER_CAP = 500
      for (const entry of rows.slice(0, RENDER_CAP)) {
        if (entry === null || typeof entry !== 'object' || typeof entry.name !== 'string' || entry.name === '') continue
        list.appendChild(rowOf(entry))
      }
      if (rows.length > RENDER_CAP) {
        const more = document.createElement('div')
        more.className = 'tt_addMenuTitle'
                more.textContent = t('list.truncated', { rest: rows.length - RENDER_CAP, total: rows.length })
        list.appendChild(more)
      }
    }

    pane.loadDir = async (pathArg) => {
      try {
        const data = await api('list', { path: pathArg ?? pane.path })
        pane.path = typeof data.path === 'string' && data.path !== '' ? data.path : pane.path
        pathInput.value = pane.path
        const all = Array.isArray(data.entries) ? data.entries : []
        pane.rawEntries = all
        renderRows(all)
        // 条目数报**实际可见**的数（隐藏项关着时不把它算进去，否则数字与行数对不上）
        headMeta.textContent = t('list.itemCount', { count: filterEntries(all, showHiddenCache).length })
        setDialogStatus(pane.path)
      } catch (error) {
        setDialogStatus(String(error && error.message ? error.message : error), 'error')
      }
    }
    pane.runTask = runTask
    pane.setBusy = setBusy
    panes[kind] = pane

    /*
     * 隐藏文件开关（0.25.0）：只重渲染，不重新请求目录——`pane.rawEntries` 就是全部条目，
     * 「看不看得到」是渲染层的事（宿主与 agent 的工具照实给全部，见 sftp-view.js）。
     */
    hiddenBtn.addEventListener('click', () => {
      setShowHidden(!showHiddenCache)
    })
    const onShowHidden = (next) => {
      if (hiddenBtn !== null) {
        if (next) hiddenBtn.dataset.on = ''
        else delete hiddenBtn.dataset.on
      }
      pane.rawEntries = pane.rawEntries ?? []
      // renderRows 自己会清空列表再重建（含「上一级」行），所以这里直接重画即可
      renderRows(pane.rawEntries)
      headMeta.textContent = t('list.itemCount', { count: filterEntries(pane.rawEntries, next).length })
    }
    showHiddenListeners.add(onShowHidden)
    pane.onShowHidden = onShowHidden

    refreshBtn.addEventListener('click', () => {
            void pane.runTask(t('list.loading'), () => pane.loadDir(pane.path))
    })
    mkdirBtn.addEventListener('click', () => {
      if (pane.busy || jointBusy) return
            editorInput.placeholder = t('placeholder.newDirName')
      editorInput.value = ''
      showEditor(kind)
      editorCommit = async () => {
        const value = editorInput.value.trim()
        if (value === '') return
        closeEditor()
        await pane.runTask(t('msg.creatingDir', { name: value }), async () => {
          await api('mkdir', { path: joinChild(pane.path, value), parents: true })
          await pane.loadDir(pane.path)
        })
      }
    })
    pathInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      if (pane.busy || jointBusy) return
      const target = pathInput.value.trim()
      if (target === '') return
            void pane.runTask(t('list.loading'), () => pane.loadDir(target))
    })

    return wrap
  }

  /* 行内编辑器（重命名 / 新建目录共用，最后操作的栏生效）+ 列表行工厂 */
  const editor = document.createElement('div')
  editor.className = 'tt_sftpEditor'
  editor.style.display = 'none'
  const editorInput = document.createElement('input')
  editorInput.type = 'text'
  editorInput.className = 'tt_cardInput'
  editorInput.spellcheck = false
  editorInput.autocomplete = 'off'
  const editorOk = document.createElement('button')
  editorOk.type = 'button'
  editorOk.className = 'tt_toolBtn'
    editorOk.textContent = t('btn.ok')
  const editorCancel = document.createElement('button')
  editorCancel.type = 'button'
  editorCancel.className = 'tt_toolBtn'
    editorCancel.textContent = t('btn.cancel')
  editor.appendChild(editorInput)
  editor.appendChild(editorOk)
  editor.appendChild(editorCancel)
  let editorCommit = null
  const closeEditor = () => {
    editor.style.display = 'none'
    editorInput.value = ''
    editorCommit = null
  }
  editorOk.addEventListener('click', () => void editorCommit?.())
  editorCancel.addEventListener('click', closeEditor)
  editorInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      void editorCommit?.()
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      closeEditor()
    }
  })

  const listRow = (icon, name, meta, kind) => {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'tt_sftpRow'
    const iconEl = document.createElement('span')
    iconEl.className = 'tt_sftpIcon'
    iconEl.innerHTML = icon
    if (kind !== undefined) iconEl.dataset.kind = kind
    const nameEl = document.createElement('span')
    nameEl.className = 'tt_sftpName'
    nameEl.textContent = name
    nameEl.title = name
    row.appendChild(iconEl)
    row.appendChild(nameEl)
    if (meta !== '') {
      const metaEl = document.createElement('span')
      metaEl.className = 'tt_sftpMeta'
      metaEl.textContent = meta
      row.appendChild(metaEl)
    }
    return row
  }

  const appendAct = (row, glyph, titleText, onClick) => {
    const act = document.createElement('button')
    act.type = 'button'
    act.className = 'tt_sftpAct'
    act.innerHTML = glyph
    act.title = titleText
    act.addEventListener('click', (event) => {
      event.stopPropagation()
      onClick()
    })
    row.appendChild(act)
  }

  /** 删除按钮：首击变「确认?」（4s 复位），再击执行（目录递归由请求带出）。 */
  const appendDelete = (row, onConfirm, entry) => {
    const act = document.createElement('button')
    act.type = 'button'
    act.className = 'tt_sftpAct'
    act.innerHTML = ICON_TRASH
        act.title = entry.isDir ? t('btn.deleteEntryDir', { name: entry.name }) : t('btn.deleteEntry', { name: entry.name })
    let confirmTimer = null
    act.addEventListener('click', (event) => {
      event.stopPropagation()
      if (confirmTimer !== null) {
        clearTimeout(confirmTimer)
        confirmTimer = null
        act.innerHTML = ICON_TRASH
        delete act.dataset.danger
        onConfirm()
        return
      }
            act.textContent = t('btn.confirm')
      act.dataset.danger = ''
      confirmTimer = setTimeout(() => {
        confirmTimer = null
        act.innerHTML = ICON_TRASH
        delete act.dataset.danger
      }, 4000)
    })
    row.appendChild(act)
  }

  /** 远程文件浏览器下载（双栏里保留；整传用 ⇦ 走服务端直传）。断线自动从已收字节续传（0.25.0）。 */
    /*
     * 远程文件下载（0.41.2）：**不占 busy 锁**——可以同时下好几个文件，每个一根传输行。
     * 只在结构性操作（重命名 / 删除 / 服务端直传）进行中时拒绝：那些会动到正在下的文件。
     */
    /**
     * 双栏的大文件下载同样走宿主直传（0.41.3）：落点按宿主下发的 `downloadDir`，
     * 与单窗体共用同一套 `trackTransfer` 与「保存到」行。字节不进 renderer。
     */
    const startHostDownload = (entry, full) => {
      const target = joinLocalPath(downloadDirCache, entry.name)
      const job = progress.begin({ name: entry.name, direction: 'down' })
      let currentPath = target
      const showPath = (path) => {
        if (typeof path !== 'string' || path === '') return
        currentPath = path
        const label = savePathLabel('', path)
        job.setPath(t('meta.savePath', { path: label.text }), label.full)
      }
      showPath(target)
      setDialogStatus(t('msg.downloading', { name: entry.name }), 'busy')
      void (async () => {
        try {
          const res = await fetch('/api/dsh-tty/local-fs/transfer', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              action: 'start',
              direction: 'down',
              unique: true,
              ...spec,
              localPath: target,
              remotePath: full,
            }),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok || data.ok !== true) {
            job.fail(t('error.downloadFailed'))
            setDialogStatus(String(data.error || 'HTTP ' + res.status), 'error')
            return
          }
          const jobId = data.job?.id
          if (typeof jobId !== 'string' || jobId === '') {
            job.fail(t('error.downloadFailed'))
            setDialogStatus(t('error.noTaskId'), 'error')
            return
          }
          if (typeof data.job?.localPath === 'string') showPath(data.job.localPath)
          let outcome
          try {
            outcome = await trackTransfer(job, jobId, entry.name, setDialogStatus, showPath)
          } catch (error) {
            job.fail(t('status.failed'))
            setDialogStatus(String(error && error.message ? error.message : error), 'error')
            return
          }
          if (outcome === 'canceled') {
            job.dismiss()
            setDialogStatus(t('msg.downloadCanceled', { name: entry.name }))
            return
          }
          job.done(t('status.done'))
          setDialogStatus(t('msg.downloadedTo', { path: currentPath }))
        } catch (error) {
          job.fail(t('error.downloadFailed'))
          setDialogStatus(String(error && error.message ? error.message : error), 'error')
        }
      })()
    }

    const downloadRemoteEntry = (entry, full) => {
      if (panes.remote.busy || jointBusy) return
      ensureNotifyPermission()
      const sink = pickDownloadSink({
        sizeBytes: Number(entry.size) || 0,
        hostLocal: hostIsLocal(),
        mode: downloadModeCache,
        thresholdMb: HOST_DOWNLOAD_MIN_MB,
      })
      if (sink === 'host' && downloadDirCache !== '') {
        startHostDownload(entry, full)
        return
      }
      const inflight = progress.inflight()
      const budget = planDownloadBudget({
        maxMb: sftpLimitsCache.maxDownloadMb,
        inflightBytes: inflight.bytes,
        inflightCount: inflight.count,
        sizeBytes: Number(entry.size) || 0,
      })
      if (!budget.allowed) {
        setDialogStatus(downloadBudgetMessage(budget), 'error')
        return
      }
      setDialogStatus(t('msg.downloading', { name: entry.name }), 'busy')
      const job = progress.begin({ name: entry.name, direction: 'down', reserveBytes: budget.reserveBytes })
      void (async () => {
        let blob
        try {
          blob = await downloadWithResume({
            makeBody: (offset) => ({ ...spec, path: full, ...(offset > 0 ? { offset } : {}) }),
            onProgress: (loaded, total) => job.set(loaded, total),
            maxMb: sftpLimitsCache.maxDownloadMb,
            registerCancel: (cancel) => job.setCancel(cancel),
            onResume: (offset) => setDialogStatus(t('msg.downloadResuming', { name: entry.name, offset: formatBytes(offset) || String(offset) + ' B' }), 'busy'),
          })
        } catch (error) {
          if (isCanceled(error)) {
            job.dismiss()
            setDialogStatus(t('msg.downloadCanceled', { name: entry.name }))
            return
          }
          job.fail(t('error.downloadFailed'))
          setDialogStatus(String(error && error.message ? error.message : error), 'error')
          return
        }
        job.done(t('status.done'))
        triggerBlobDownload(blob, entry.name)
        setDialogStatus(t('msg.downloaded', { name: entry.name, size: formatBytes(blob.size) || String(blob.size) + ' B' }))
      })()
    }

    const localWrap = buildPane('local', t('meta.local'))
    const remoteWrap = buildPane('remote', t('meta.remote'))
  panes.local.wrap = localWrap
  panes.remote.wrap = remoteWrap

  const dual = document.createElement('div')
  dual.className = 'tt_sftpDual'
  dual.appendChild(localWrap)
  dual.appendChild(remoteWrap)
  card.appendChild(dual)
  // 行内编辑器（重命名 / 新建目录）：挂在两栏之下、状态行之上
  card.appendChild(editor)

  const foot = document.createElement('div')
  foot.className = 'tt_sftpFoot'
  const progress = makeTransferProgress()
  foot.appendChild(status)
  card.appendChild(foot)

  /**
   * 拖拽上传（0.25.0）：**只有远端栏**接（丢到本机栏等于把文件放到它已经在的地方）。
   * 此前全仓只有一处 drop 处理器（单窗体），双栏里拖文件没有任何反应——用户看到的是
   * 「拖进去了但什么都没发生」。
   *
   * 两段判据刻意分开：
   *   - `dragenter` / `dragover` 只看**有没有携带文件**（`types` 一直可读，而 `files`
   *     出于安全只在 `drop` 那一刻才填好）——所以这两处**不调 `planDrop`**（它在
   *     dragenter 阶段必然报 `empty`，拿它做高亮判据只会让高亮永不出现）；
   *   - `drop` 时 `files` 已就绪，才走 `planDrop` 做完整判定（落点 / 类型 / 空）。
   *
   * `dragDepth` 计数器防子元素间移动时的 enter/leave 抖动（按栏各一个，两栏互不干扰）。
   */
  const setDragActive = (pane, active) => {
    if (active) pane.wrap.dataset.drag = ''
    else delete pane.wrap.dataset.drag
  }
  /** 这次拖动带没带文件（`drop` 之前的唯一可靠判据）。 */
  const carriesFiles = (dataTransfer) => Array.isArray(dataTransfer?.types) && dataTransfer.types.includes('Files')

  for (const pane of [panes.local, panes.remote]) {
    const el = pane.wrap
    let depth = 0
    el.addEventListener('dragenter', (event) => {
      if (pane.kind !== 'remote' || !carriesFiles(event.dataTransfer)) return
      event.preventDefault()
      depth += 1
      setDragActive(pane, true)
    })
    el.addEventListener('dragover', (event) => {
      // 必须 preventDefault，否则浏览器不会派发 drop
      if (pane.kind !== 'remote') return
      event.preventDefault()
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy'
    })
    el.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragActive(pane, false)
    })
    el.addEventListener('drop', (event) => {
      depth = 0
      setDragActive(pane, false)
      const plan = planDrop(pane.kind, event.dataTransfer)
      if (!plan.accept) {
        // 丢到本机栏：明确说一句，别让用户以为「拖成功了但没反应」
        if (plan.reason === 'wrongPane') {
          event.preventDefault()
          setDialogStatus(t('error.dropOnLocalPane'), 'error')
        }
        return
      }
      event.preventDefault()
      if (jointBusy || panes.remote.busy) return
      void collectDroppedFiles(event.dataTransfer).then((items) => {
        if (items.length > 0 || items._limitExceeded === true) void uploadInto(panes.remote, items)
      })
    })
  }

  /**
   * 把一批拖进来的文件/文件夹传到**远程栏的当前目录**（0.25.0）。
   *
   * 与单窗体的 `uploadFiles` 同源（同一套限制、同一套 XHR 单传、同一个 ✕ 取消语义），
   * 差别只有两处：目标是固定的一侧（remote），进度落在**双栏共用的那条**进度条上。
   * 抽在这里而不是改 `uploadFiles`：单窗体那条闭包绑着它自己的 `state` / `spec` / DOM，
   * 强行共用会把两套状态缠在一起；真正共享的是 `uploadItem` 这一层（XHR 与取消）。
   */
  const uploadInto = async (pane, items) => {
    ensureNotifyPermission()
    const limits = sftpLimitsCache
    if (limits.maxUploadFiles > 0 && items.length > limits.maxUploadFiles) {
      setDialogStatus(t('error.uploadCountExceeded', { max: limits.maxUploadFiles, count: items.length }), 'error')
      return
    }
    const maxBytes = limits.maxUploadMb > 0 ? limits.maxUploadMb * 1024 * 1024 : 0
    const tooBig = items.find((item) => maxBytes > 0 && (item.file?.size ?? 0) > maxBytes)
    if (tooBig !== undefined) {
      setDialogStatus(t('error.uploadTooBig', { size: formatBytes(maxBytes), name: String(tooBig.relPath ?? '') }), 'error')
      return
    }
    if (items._limitExceeded === true) {
      setDialogStatus(t('error.uploadTotalTooBig'), 'error')
      return
    }
    await runJoint(t('msg.uploading'), async () => {
      // 先按 relPath 补齐远程父目录（文件夹拖入时必需），父目录已存在不算失败
      if (pane.path === '') {
        setDialogStatus(t('error.transferDirsNotReady'), 'error')
        return
      }
      for (const dir of dirsToCreate(items)) {
        await fetch('/api/dsh-tty/sftp/mkdir', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...spec, path: joinChild(pane.path, dir), parents: true }),
        }).catch(() => {})
      }
      // 批次共用一份取消开关：✕ 中断在途那一个，剩下的直接跳过（半截文件由服务端删）
      const cancelRef = { stopped: false, abort: null }
      let uploaded = 0
      let currentJob = null
      let index = 0
      for (const item of items) {
        if (cancelRef.stopped) break
        index += 1
        cancelRef.abort = null
        currentJob = progress.begin({ name: item.relPath, direction: 'up' })
        currentJob.setCancel(() => cancelRef.abort?.())
        try {
          await uploadItem(item.file, joinChild(pane.path, item.relPath), {
            spec,
            label: `${String(index)}/${String(items.length)} ${item.relPath}`,
            cancelRef,
            onProgress: (loaded, total) => (Number.isFinite(total) && total > 0 ? currentJob.set(loaded, total) : currentJob.pulse(loaded)),
            onLabel: (name) => setDialogStatus(t('msg.uploadingName', { name }), 'busy'),
          })
          uploaded += 1
        } catch (error) {
          if (isCanceled(error) || cancelRef.stopped) break
          currentJob.fail(t('error.uploadFailed'))
          throw error
        }
      }
      if (cancelRef.stopped) {
        currentJob?.dismiss()
        setDialogStatus(t('msg.uploadCanceled', { done: uploaded, total: items.length }))
      } else {
        currentJob?.done(t('status.allDone'))
        setDialogStatus(t('msg.uploadDoneCount', { count: items.length }))
      }
      await pane.loadDir(pane.path)
    })
  }

  // 双栏两栏并排，给足高度（面板卡片高度的 56%，还能自己拖高）
  const cardRect = panelCardRect()
  const dualSize = cardRect === null ? 420 : Math.round(cardRect.height * 0.56)
  mountSftpSurface(card, t('panel.sftpDual', { label }), dualSize, owner)
  void panes.local.loadDir('')
  void panes.remote.loadDir('')
  /*
   * 面板的清理入口：把两栏登记的「切换隐藏文件」监听摘掉。监听集合是模块级的
   * （跨面板共享同一个开关），不摘就只增不减——每开关一次面板都多一枚对已销毁 DOM
   * 的回调。挂在 `sftpDualCleanup` 上由 closeSftpDialog 调（与 cancelActiveTransfer
   * 同一处收尾点：那是「这个面板没了」的唯一入口）。
   */
  sftpDualCleanup = () => {
    for (const pane of [panes.local, panes.remote]) {
      if (pane !== undefined && typeof pane.onShowHidden === 'function') showHiddenListeners.delete(pane.onShowHidden)
    }
  }
}

/* ============================ SFTP 文件浏览 ============================ */

/** 模态宿主（.tt_sshBackdrop，覆盖整个终端面板）。 */
let sftpDialogEl = null
/** 挂载位宿主（ttyPanel 的 pane，0.16.0）：终端保持可见时走这条。 */
let sftpDockPane = null

/**
 * 「眼前那块 SFTP 面板」的归属键。
 *
 * 省略参数的入口（Esc / 最小化 / 关面板 / 卡片的 ✕）都该关掉**看得见的那块**：
 * 从「+」菜单按连接簿条目打开的面板归属是全局（ownerSid: null），此时活动标签的
 * sid 对不上它——按活动标签去查会「装看不见」，于是 Esc 关不掉一块明晃晃的面板。
 */
function visibleSftpOwner() {
  if (sftpDockPane !== null && dockPaneVisible(sftpDockPane.ownerKey, activeSid)) return sftpDockPane.ownerKey
  return resolveDockOwner(undefined, activeSid)
}

/**
 * 这个归属标签下的 SFTP 是否已经开着。
 *
 * 按归属判定（0.18.4）：A 标签收起的文件浏览**不该**让 B 标签连接栏的「SFTP」变成哑
 * 按钮——在 A 开了 SFTP、切到 B 再点 SFTP 毫无反应，正是此前的现象之一。模态那份是
 * 全局的（它盖住整个面板，谁点都得先关掉它）。
 */
const isSftpOpen = (ownerKey = visibleSftpOwner()) =>
  sftpDialogEl !== null || (sftpDockPane !== null && sftpDockPane.ownerKey === ownerKey)

/**
 * 把 SFTP 卡片放进宿主（0.16.0）：终端面板开着**且本标签的挂载位空着**时挂成挂载位，
 * 终端继续可见可用；否则（面板没开 / 已被别的面板占用）退回原来的居中对话框。
 * 只挂不占用别人的位置——同一标签上已有 dsh-docker 的容器面板时不会把它挤掉。
 *
 * 0.18.4：占用者若是**别的标签**收起的面板，不算占用——那块面板本来就不该在眼前，
 * 挂载会把它收掉（`mountDockPane` 只保留一个 pane）。
 */
function mountSftpSurface(card, title, height, ownerKey) {
  const owner = resolveDockOwner(ownerKey, activeSid)
  const sameTabBusy = dockPane !== null && dockPane.ownerKey === owner
  if (modalEl !== null && !minimized && workEl !== null && !sameTabBusy) {
    try {
      // 文件列表是横向宽表（双栏更是两栏并排）：挂**下方**全宽比右侧窄栏好用，
      // 终端也因此保住宽度（长命令行不会折行）
      const pane = mountDockPane({ title, side: 'bottom', size: height, min: 200, ownerSid: owner, onClose: () => closeSftpDialog(owner) })
      pane.element.appendChild(card)
      sftpDockPane = pane
      return
    } catch (error) {
      console.warn('[dsh-tty] SFTP 挂到终端挂载位失败，回退对话框：' + (error instanceof Error ? error.message : String(error)))
    }
  }
  const backdrop = document.createElement('div')
  backdrop.className = 'tt_sshBackdrop'
  backdrop.appendChild(card)
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) closeSftpDialog()
  })
  document.body.appendChild(backdrop)
  sftpDialogEl = backdrop
}

/**
 * 在途传输的取消句柄（0.12.0，0.41.0 改成函数）：传输期间由当前 SFTP 窗体的
 * `makeTransferProgress` 登记，closeSftpDialog 关窗体时顺手触发——关掉对话框
 * 不该留下「看不见但还在写远端/本机」的传输。
 */
let sftpCancelHook = null

function cancelActiveTransfer() {
  const hook = sftpCancelHook
  sftpCancelHook = null
  if (typeof hook !== 'function') return
  try {
    hook()
  } catch {
    /* 任务已结束 / 行已退场 */
  }
}

/** UTF-8 安全的 base64url（upload 的 x-dsh-sftp-meta 头用；服务端 Buffer base64url 解）。 */
function b64uEncode(text) {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const byte of bytes) bin += String.fromCharCode(byte)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * 单个文件上传（XHR 流式 + 进度 + 可取消）——**单窗体与双栏共用的一份**（0.25.0）。
 *
 * 为什么抽到模块顶层：单窗体的 `uploadFiles` 与双栏的 `uploadInto` 都需要它，而这两处
 * 各自闭包里的另外两个东西（目标目录、状态行）本来就是各自的。此前这段 XHR 逻辑只活在
 * 单窗体闭包里，双栏想上传就得抄一份——抄一份就是「两套取消语义必然漂」的开始。
 *
 * `cancelRef` 由批次共享：点 ✕ 时调 `abort()`——XHR 断开 → 宿主 req 关闭 → 打断 pipeline
 * 并删除远端半截分片；剩余未发的文件随即被批次循环跳过（`stopped`）。
 *
 * 返回的 Promise 只区分「成功 / 取消 / 真失败」三种，不碰任何 DOM（进度回调已在上层包好）。
 *
 * @param {File} file
 * @param {string} remotePath - 目标绝对路径（含文件名）
 * @param {{spec: object, label?: string, cancelRef: object, onProgress: (loaded: number, total: number) => void, onLabel?: (label: string) => void, onDone?: () => void}} options
 */
function uploadItem(file, remotePath, options) {
  const { spec, label = '', cancelRef, onProgress, onLabel, onDone } = options
  if (label !== '' && typeof onLabel === 'function') {
    // 文件名/序号归状态行（进度条只显示百分比，两者不重复）
    onLabel(label)
  }
  return new Promise((resolve, reject) => {
    const meta = b64uEncode(JSON.stringify({ ...spec, path: remotePath }))
    const xhr = new XMLHttpRequest()
    cancelRef.abort = () => {
      cancelRef.stopped = true
      xhr.abort()
    }
    xhr.open('POST', '/api/dsh-tty/sftp/upload')
    xhr.setRequestHeader('x-dsh-sftp-meta', meta)
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(event.loaded, event.total)
      else onProgress(0, NaN)
    })
    // abort 与 error 会成对到达（各浏览器顺序不一）：共用一条「只兑现一次」
    // 的收尾逻辑，stopped 标记决定它是取消还是真失败
    let settled = false
    const finish = (error) => {
      if (settled) return
      settled = true
      if (error === null) resolve()
      else reject(error)
    }
    xhr.addEventListener('load', () => {
      if (xhr.status === 200) {
        onDone?.()
        finish(null)
        return
      }
      if (cancelRef.stopped) return
      let message = 'HTTP ' + xhr.status
      try {
        const data = JSON.parse(xhr.responseText)
        if (data !== null && typeof data === 'object' && typeof data.error === 'string') message = data.error
      } catch {
        /* 保底 HTTP 状态码 */
      }
      finish(new Error(message))
    })
    xhr.addEventListener('error', () => {
      if (cancelRef.stopped) {
        finish(new TransferCanceledError())
        return
      }
      finish(new Error(t('error.networkError')))
    })
    // 用户点 ✕ 中断：XHR 以 abort 事件收尾，转成语义明确的信号
    xhr.addEventListener('abort', () => {
      finish(new TransferCanceledError())
    })
    xhr.send(file)
  })
}

/* formatBytes / formatRate 见 client-src/stats-bar.js（状态条与 SFTP 共用同一份实现；
   D49 修复时搬过去，顺带让这两个纯函数第一次有了测试覆盖）。 */

function formatMtime(ms) {
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (v) => String(v).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}

function parentRemotePath(path) {
  const trimmed = String(path).replace(/\/+$/, '')
  const index = trimmed.lastIndexOf('/')
  if (index <= 0) return '/'
  return trimmed.slice(0, index)
}

/**
 * 本机路径的父级（0.19.0）：认 `\` 与 `/`、盘根与 UNC——已是根时返回 null
 * （调用方隐藏/忽略「..」），绝不落到 '/' 让 Windows 跳盘根。
 *   C:\Users\me → C:\Users → C:\ ；\\srv\share → \\srv\share（share 层是根）
 */
function parentLocalPath(path) {
  let p = String(path).trim()
  if (p === '') return null
  p = p.replace(/[\\/]+$/, '')
  if (p === '') return null // 根本身
  // Windows 盘符：C:\... 或 C:...
  const drive = p.match(/^([A-Za-z]:)(.*)$/)
  if (drive !== null) {
    const rest = drive[2]
    if (rest === '') return null // 已是盘根（C:）
    const idx = Math.max(rest.lastIndexOf('\\'), rest.lastIndexOf('/'))
    if (idx <= 0) return drive[1] + '\\' // 下一层就是盘根
    return drive[1] + rest.slice(0, idx)
  }
  // UNC：\\srv\share\...
  if (p.startsWith('\\\\') || p.startsWith('//')) {
    const body = p.slice(2)
    const parts = body.split(/[\\/]/).filter((seg) => seg !== '')
    if (parts.length <= 2) return null // \\srv 或 \\srv\share：已是根
    const idx = Math.max(body.lastIndexOf('\\'), body.lastIndexOf('/'))
    return p.slice(0, 2) + body.slice(0, idx)
  }
  // POSIX
  const idx = p.lastIndexOf('/')
  if (idx <= 0) return idx === 0 ? '/' : null
  return p.slice(0, idx)
}

function joinRemotePath(dir, name) {
  return dir.endsWith('/') ? dir + name : dir + '/' + name
}

/* ================================ 文件传输 ================================ */

/** 通知权限只在一个会话里问一次（浏览器会在第二次直接无视 requestPermission）。 */
let notifyPermissionAsked = false

/**
 * 首次开始传输时申请通知权限（0.41.6）。
 *
 * 必须在**用户手势**里调：点击 ⬇ / 上传就是一个手势；等到传输结束再问会被浏览器直接无视。
 * 关掉提醒（`notifyOnTransferDone=false`）时连问都不问——不给「我关了它还在弹权限框」的体验。
 */
function ensureNotifyPermission() {
  if (notifyPermissionAsked || notifyOnTransferDoneCache !== true) return
  notifyPermissionAsked = true
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'default') return
    void Notification.requestPermission().catch(() => {})
  } catch {
    /* 老浏览器没有 Notification */
  }
}

/**
 * 一次传输结束（完成或失败）的提醒（0.41.6）。
 *
 * 两层：
 *   - **应用内轻提示**：始终有（`showToast`），窗口回来后能看见；
 *   - **系统通知**：只在页面不可见（最小化 / 切到别的标签 / 别的窗口）且已授权时补一条——
 *     否则它会和页面里那条 toast 重复，纯噪音。
 */
function notifyTransferFinished(detail) {
  const ok = detail?.ok === true
  const name = typeof detail?.name === 'string' && detail.name !== '' ? detail.name : ''
  const path = typeof detail?.path === 'string' ? detail.path : ''
  const toastText = ok
    ? (path !== '' ? t('msg.transferDoneTo', { name, path }) : t('msg.transferDone', { name }))
    : t('msg.transferFail', { name })
  showToast(toastText, ok ? 'info' : 'error')
  if (notifyOnTransferDoneCache !== true) return
  if (typeof document !== 'undefined' && document.visibilityState !== 'hidden') return
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    new Notification(t('msg.transferNotifyTitle'), { body: toastText, tag: 'dsh-tty-transfer' })
  } catch {
    /* 通知被系统拒绝：应用内那条已经够了 */
  }
}


/**
 * 记录保留条数上限：超了先挤掉最早的**已完成**行（在途的一行都不动）。
 * 完成的行**不再自动退场**（0.41.1：用户要的是「下载记录保留」，4 秒消失等于没记录），
 * 只由这里封顶、或用户自己清空。
 */
const TRANSFER_HISTORY_MAX = 30

/**
 * 传输中心（0.41.0）：面板头部「+」后面那枚传输按钮 + 它下方的「文件传输」浮层。
 *
 * 为什么是**列表**而不是一行：一次拖进来的文件夹会展开成 N 个文件（串行上传），
 * 下载也可以一个接一个点——一次传输一根行、行随任务出现、完成后退场，
 * 用户才看得到「还有几个在跑、哪个失败了」。
 *
 * 为什么挂在面板头部：「+」是面板级动作的家，传输按钮挨着它，浮层从按钮下方展开
 * （而不是压在文件列表右下角盖住行尾的 ⋯ 操作）。SFTP 退回居中弹窗时面板头部被
 * 背景遮罩盖住，浮层改为贴在那张弹窗的右上角（见 relocate）。
 *
 * 出口：
 *   entry —— 插到面板头部「+」之后的按钮（没有任务时 hidden）
 *   add({ name, direction }) —— 新开一行，返回 job 句柄
 */
function makeTransferCenter() {
  const entry = document.createElement('button')
  entry.type = 'button'
  entry.className = 'tt_xferEntry'
  entry.hidden = true
  entry.innerHTML = ICON_DOWNLOAD
  entry.title = t('panel.transferTitle')
  entry.setAttribute('aria-label', t('panel.transferTitle'))

  const pop = document.createElement('div')
  pop.className = 'tt_xferCard'
  pop.hidden = true
  const head = document.createElement('div')
  head.className = 'tt_xferHead'
  const title = document.createElement('span')
  title.className = 'tt_xferTitle'
  title.textContent = t('panel.transferTitle')
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'tt_xferClose'
  closeBtn.title = t('btn.hide')
  closeBtn.innerHTML = ICON_CLOSE_SM
  head.appendChild(title)
  head.appendChild(closeBtn)
  const list = document.createElement('div')
  list.className = 'tt_xferList'
  pop.appendChild(head)
  pop.appendChild(list)

  /*
   * 浮层挂 body：**懒挂**（第一次有任务时）——模块求值时机可能早于 <body>，
   * 早挂会在 document.body 为 null 的地方直接炸掉整个 bundle。
   */
  let mounted = false
  const ensureMounted = () => {
    if (mounted) return
    mounted = true
    document.body.appendChild(pop)
  }

  const jobs = []
  let open = false

  const runningCount = () => jobs.filter((job) => job.running()).length

  const remove = (job) => {
    const index = jobs.indexOf(job)
    if (index === -1) return
    jobs.splice(index, 1)
    job.el.remove()
    sync()
  }

  /** 浮层定位：默认贴在传输按钮下方；SFTP 走居中弹窗时贴那张弹窗的右上角。 */
  const relocate = () => {
    const width = pop.offsetWidth
    const modal = document.querySelector('.tt_sshBackdrop > .tt_sftpCard, .tt_sshBackdrop > .tt_sftpDualCard')
    let left
    let top
    if (modal !== null) {
      const rect = modal.getBoundingClientRect()
      left = rect.right - width - 16
      top = rect.top + 56
    } else {
      const rect = entry.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        left = rect.left
        top = rect.bottom + 6
      } else {
        // 面板不可见（最小化 / 已关闭）：落在右下角，别把卡片顶到视口外
        left = window.innerWidth - width - 16
        top = window.innerHeight - pop.offsetHeight - 16
      }
    }
    const maxLeft = Math.max(8, window.innerWidth - width - 8)
    const maxTop = Math.max(8, window.innerHeight - pop.offsetHeight - 8)
    pop.style.left = Math.round(Math.min(Math.max(8, left), maxLeft)) + 'px'
    pop.style.top = Math.round(Math.min(Math.max(8, top), maxTop)) + 'px'
  }

  const sync = () => {
    const busy = runningCount()
    entry.hidden = jobs.length === 0
    if (busy > 0) entry.dataset.active = ''
    else delete entry.dataset.active
    entry.title = busy > 0 ? t('panel.transferTitle') + ' · ' + t('status.transferRunning', { count: busy }) : t('panel.transferTitle')
    if (jobs.length === 0) {
      open = false
      pop.hidden = true
      return
    }
    pop.hidden = !open
    if (open) relocate()
  }

  /** 收起浮层：只隐藏，**不动记录**（下载记录要留着，用户自己再点开还在）。 */
  const hide = () => {
    open = false
    sync()
  }
  entry.addEventListener('click', () => {
    if (open) {
      hide()
      return
    }
    delete entry.dataset.done
    open = true
    sync()
  })
  closeBtn.addEventListener('click', hide)
  /*
   * 点空白处自动折叠（0.41.1）：捕获阶段挂一份 document 监听，**先判「这一下是不是
   * 落在浮层或入口里」**（conventions § 客户端半体 ③：document 上的监听必须限定在
   * 自己的 DOM 内，否则会接走别的卡片的点击）。
   */
  document.addEventListener('pointerdown', (event) => {
    if (!open) return
    const target = event.target
    if (target instanceof Node && (pop.contains(target) || entry.contains(target))) return
    hide()
  }, true)
  // Esc 同理：浮层开着时先收浮层，别让它顺手把整个终端面板最小化（面板的 Esc 在冒泡阶段）
  document.addEventListener('keydown', (event) => {
    if (!open || event.key !== 'Escape') return
    event.stopPropagation()
    hide()
  }, true)
  window.addEventListener('resize', () => {
    if (open) relocate()
  })

  return {
    entry,
    add(options) {
      ensureMounted()
      const job = createTransferJob(
        options,
        () => remove(job),
        (detail) => {
          /*
           * 浮层关着的时候在入口上留一个未读点（0.41.6）：否则「下完了」这件事
           * 只在展开的列表里才看得见——用户最小化再回来时正是这种状态。
           */
          if (!open) entry.dataset.done = ''
          notifyTransferFinished(detail)
        },
      )
      jobs.push(job)
      list.appendChild(job.el)
      // 新任务来就把列表摊开（用户刚点的下载，得看得见进度），并滚到最新那一条
      open = true
      sync()
      list.scrollTop = list.scrollHeight
      while (jobs.length > TRANSFER_HISTORY_MAX) {
        const finished = jobs.find((item) => !item.running())
        if (finished === undefined) break
        remove(finished)
      }
      return job
    },
  }
}

/**
 * 并发下载被预算拦下时给状态行的那句话（单窗体与双栏共用同一份口径）。
 * 返回空串表示不该拦——调用方据此决定要不要开新的一笔。
 */
function downloadBudgetMessage(plan) {
  if (plan.allowed === true) return ''
  if (plan.reason === 'count') return t('error.downloadParallel', { max: TRANSFER_MAX_PARALLEL })
  return t('error.downloadBudget', {
    used: formatBytes(plan.usedBytes) || '0 B',
    limit: formatBytes(plan.limitBytes) || '0 B',
  })
}

/**
 * 一根传输行：图标 / 文件名 / 尺寸 + 速率 / 发丝进度轨 / 取消 ✕。
 *
 * 值全部走 client-src/transfer-view.js 的纯函数（速率平滑、百分比夹取、尺寸文案），
 * 这里只管 DOM 与状态。终态（done）留 TRANSFER_LINGER_MS 再退场；取消/失败由调用方
 * dismiss 或留着让人看见（在途行不会自动消失）。
 */
function createTransferJob(options, onDispose, onSettled) {
  const opts = options !== null && typeof options === 'object' ? options : {}
  const el = document.createElement('div')
  el.className = 'tt_xferRow'
  const iconEl = document.createElement('span')
  iconEl.className = 'tt_xferIcon'
  iconEl.dataset.dir = 'down'
  iconEl.innerHTML = ICON_DOWNLOAD
  const main = document.createElement('div')
  main.className = 'tt_xferMain'
  const nameEl = document.createElement('div')
  nameEl.className = 'tt_xferName'
  const meta = document.createElement('div')
  meta.className = 'tt_xferMeta'
  const sizeEl = document.createElement('span')
  sizeEl.className = 'tt_xferSize'
  const rateEl = document.createElement('span')
  rateEl.className = 'tt_xferRate'
  meta.appendChild(sizeEl)
  meta.appendChild(rateEl)
  const track = document.createElement('div')
  track.className = 'tt_xferTrack'
  const fill = document.createElement('i')
  fill.className = 'tt_xferFill'
  track.appendChild(fill)
  main.appendChild(nameEl)
  main.appendChild(meta)
  main.appendChild(track)
  /*
   * 「保存到 …」（0.41.3）：宿主直传的下载才落在这台机器上，用户必须看得到落点
   * （不显示的话，文件"下完就找不到了"是必然投诉）。懒建——Blob 通道没有这一行。
   */
  let pathEl = null
  let lastPath = ''
  const setPath = (text, full) => {
    if (typeof full === 'string' && full !== '') lastPath = full
    if (typeof text !== 'string' || text === '') return
    if (pathEl === null) {
      pathEl = document.createElement('div')
      pathEl.className = 'tt_xferPath'
      main.insertBefore(pathEl, track)
    }
    pathEl.textContent = text
    pathEl.title = typeof full === 'string' && full !== '' ? full : text
  }
  const cancelBtn = document.createElement('button')
  cancelBtn.type = 'button'
  cancelBtn.className = 'tt_xferCancel'
  cancelBtn.hidden = true
  cancelBtn.title = t('btn.cancelTransfer')
  cancelBtn.innerHTML = ICON_CLOSE_SM
  el.appendChild(iconEl)
  el.appendChild(main)
  el.appendChild(cancelBtn)

  let state = 'running'
  let onCancel = null
  let sample = null
  let lastTotal = 0

  const hideCancel = () => {
    onCancel = null
    cancelBtn.hidden = true
    cancelBtn.disabled = false
  }
  const cancel = () => {
    if (state !== 'running' || onCancel === null) return
    cancelBtn.disabled = true
    const handler = onCancel
    onCancel = null
    handler()
  }
  cancelBtn.addEventListener('click', (event) => {
    event.stopPropagation()
    cancel()
  })

  const setName = (label) => {
    const text = typeof label === 'string' ? label : ''
    if (text === '') return
    nameEl.textContent = text
    nameEl.title = text
  }
  const applyDirection = (direction) => {
    const dir = direction === 'up' ? 'up' : 'down'
    iconEl.dataset.dir = dir
    iconEl.innerHTML = dir === 'up' ? ICON_UPLOAD : ICON_DOWNLOAD
  }

  setName(opts.name)
  applyDirection(opts.direction)

  const job = {
    el,
    running: () => state === 'running',
    name: setName,
    /** 落点（宿主机上的绝对路径）；`full` 给 title，`text` 是省略后的显示文本 */
    setPath,
    /** 已传 / 总量都明确：真实百分比 + 实时速率；total 未知时退化成不定进度。 */
    set(loaded, total) {
      if (state !== 'running') return
      sample = rateSample(sample, loaded, Date.now())
      if (Number.isFinite(total) && total > 0) lastTotal = total
      sizeEl.textContent = transferSizeText(loaded, total)
      rateEl.textContent = formatRate(sample.rate)
      const percent = transferPercent(loaded, total)
      if (percent === null) {
        el.dataset.pulse = ''
        fill.style.width = ''
        return
      }
      delete el.dataset.pulse
      fill.style.width = String(Math.round(percent)) + '%'
    },
    /** 总量未知（无 content-length / 服务端直传）：不定进度 + 已传字节 + 速率。 */
    pulse(loaded) {
      if (state !== 'running') return
      el.dataset.pulse = ''
      sample = rateSample(sample, loaded, Date.now())
      sizeEl.textContent = transferSizeText(loaded, 0)
      rateEl.textContent = formatRate(sample.rate)
      fill.style.width = ''
    },
    done(label) {
      if (state !== 'running') return
      state = 'done'
      el.dataset.state = 'done'
      delete el.dataset.pulse
      fill.style.width = '100%'
      // 收尾仍报总量（「传了多少」比「100%」有用）；副文案换成终态词
      if (lastTotal > 0) sizeEl.textContent = transferSizeText(lastTotal, lastTotal)
      rateEl.textContent = label !== undefined && label !== '' ? label : t('status.done')
      // 记录保留：完成的行留在列表里（不自动退场），只收起这一行的取消按钮
      hideCancel()
      onSettled?.({ ok: true, name: nameEl.textContent, path: lastPath })
    },
    fail(label) {
      if (state !== 'running') return
      state = 'error'
      el.dataset.state = 'error'
      delete el.dataset.pulse
      rateEl.textContent = label !== undefined && label !== '' ? label : t('status.failed')
      // 失败的行留在列表里（让人看见并点 ✕ 收起），不自动退场
      hideCancel()
      onSettled?.({ ok: false, name: nameEl.textContent, path: lastPath })
    },
    /** 调用方主动收尾（取消）：立刻退场——取消掉的传输不该留在下载记录里。 */
    dismiss() {
      hideCancel()
      onDispose()
    },
    setCancel(handler) {
      onCancel = typeof handler === 'function' ? handler : null
      cancelBtn.hidden = onCancel === null || state !== 'running'
      cancelBtn.disabled = false
    },
    cancel,
  }
  return job
}

/** 传输中心是**面板级单例**：一行列表给整个面板用（同一次会话只有一块面板）。 */
const transferCenter = makeTransferCenter()

/**
 * 一次传输会话（每张 SFTP 卡片一份）：把调用方的 begin/set/pulse/done/fail 映射到
 * 传输中心里的**当前那一行**。方法名沿用 0.11.0 的进度条，调用方改动最小。
 *
 * 关窗体时的取消句柄也在这里登记（`sftpCancelHook`）：一个窗体同一时刻只有一个在途任务，
 * 关窗体只要取消「当前这一行」就够；列表里已完成的行随 DOM 一起没。
 */
/**
 * 轮询一个服务端直传任务直到终态（0.12.0；0.41.3 提到模块级，单文件下载也用它）：
 * 每 400ms 拉一次 job 快照，有 total 就显示真实百分比（否则不定进度 + 当前文件名）；
 * 期间 ✕ 打到 `/transfer cancel` 上。返回 'done' | 'canceled'；error 直接 throw。
 *
 * 状态行由 `onStatus(text, kind)` 注入——单窗体与双栏各有自己的状态行，轮询逻辑只有这一份。
 * `onPath` 可选：宿主把撞名的实际落点（`name (1).ext`）放在 job 快照里，客户端拿它更新行。
 * 轮询而非 WebSocket：传输是低频、单次的，轮询的复杂度代价在这里更低。
 */
async function trackTransfer(job, jobId, label, onStatus, onPath) {
  let canceling = false
  job.setCancel(() => {
    if (canceling) return
    canceling = true
    void fetch('/api/dsh-tty/local-fs/transfer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'cancel', job: jobId }),
    }).catch(() => {})
  })
  try {
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, 400))
      const res = await fetch('/api/dsh-tty/local-fs/transfer', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'status', job: jobId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.ok !== true) {
        if (canceling) return 'canceled'
        throw new Error(String(data.error || 'HTTP ' + res.status))
      }
      const task = data.job
      if (task === null || typeof task !== 'object') throw new Error(t('error.invalidTaskState'))
      if (typeof onPath === 'function' && typeof task.localPath === 'string' && task.localPath !== '') {
        onPath(task.localPath)
      }
      if (task.state === 'running') {
        const name = typeof task.current === 'string' && task.current !== '' ? task.current : label
        job.name(name)
        onStatus(t('msg.transferring', { name }), 'busy')
        if (Number.isFinite(task.total) && task.total > 0) job.set(Number(task.bytes) || 0, task.total)
        else job.pulse(Number(task.bytes) || 0)
        continue
      }
      if (task.state === 'canceled') return 'canceled'
      if (task.state !== 'done') throw new Error(String(task.error || t('error.transferFailed')))
      return 'done'
    }
  } finally {
    job.setCancel(null)
  }
}

/**
 * 一次传输会话（每张 SFTP 卡片一份）：`begin()` 开一行并返回**这一行的句柄**。
 *
 * 0.41.2 起后台可以同时跑多个传输（下载不再占 busy 锁），所以进度 / 取消都打在句柄上，
 * 不再共用一个 `current`——否则第二个下载会把进度写进第一个的行里（两行数字互相跳）。
 *
 * 关窗体时按窗体取消：`live` 里还挂着的那几根行的 ✕ 全部触发（`sftpCancelHook` 是一个
 * 「取消这一卡片所有在途任务」的句柄，不是某一根行）。
 */
function makeTransferProgress() {
  /*
   * 在途任务表：job → **预留字节**（来自 SFTP 列表的 `entry.size`）。
   * 并发下载的「内存预算」就靠这张表算——每个下载整份进内存，串行时峰值是一个文件，
   * 并发后是各自之和，只看单文件上限等于没有保护（见 client-src/transfer-budget.js）。
   */
  const live = new Map()
  const cancelAll = () => {
    for (const job of [...live.keys()]) job.cancel()
  }
  const retire = (job) => {
    live.delete(job)
    if (live.size === 0 && sftpCancelHook === cancelAll) sftpCancelHook = null
  }
  const inflight = () => {
    let bytes = 0
    for (const reserve of live.values()) bytes += reserve
    return { count: live.size, bytes }
  }
  return {
    /** 当前在途：`{ count, bytes }`——调用方先算预算再决定要不要开新的一笔。 */
    inflight,
    begin(options) {
      const job = transferCenter.add(options)
      const reserve = Number.isFinite(options?.reserveBytes) && options.reserveBytes > 0 ? options.reserveBytes : 0
      live.set(job, reserve)
      // 登记到窗体级：关对话框时把这张卡片里所有在途任务一起收掉
      sftpCancelHook = cancelAll
      return {
        name: (label) => job.name(label),
        /** 落点（宿主直传的「保存到 …」行；Blob 通道不调它） */
        setPath: (text, full) => job.setPath(text, full),
        set: (loaded, total) => job.set(loaded, total),
        pulse: (loaded) => job.pulse(loaded),
        done(label) {
          retire(job)
          job.done(label)
        },
        fail(label) {
          retire(job)
          job.fail(label)
        },
        /** 取消 / 放弃：这一行立刻退场（不留终态记录）。 */
        dismiss() {
          retire(job)
          job.dismiss()
        },
        setCancel: (handler) => job.setCancel(handler),
        cancel: () => job.cancel(),
      }
    },
  }
}

/**
 * 流式下载为 Blob 并汇报进度（0.11.0；0.12.0 支持取消）：fetch 端点带
 * content-length 时按 response.body reader 累积算百分比；无 length 时降级
 * 不定进度。返回 Blob（被取消时返回 null）。
 * maxMb（0 = 不限）：content-length 超限在开始前中止；无长度时累计超限中止
 * （reader.cancel 停下载流，避免整文件灌内存）。
 * registerCancel 传入回调登记函数：登记到的动作由调用方（进度条 ✕）触发，
 * 触发即 cancel 掉在途流——服务端 `res.on('close')` 随之回收 SFTP 读流。
 */
/**
 * 一次**单程**下载（不分段）：POST 拿字节流，边读边报进度。
 *
 * `offset` 是本次请求在文件里的起点（宿主侧 `/sftp/download` 的 `body.offset` 已由调用方
 * 放进 `init.body`）；它只影响**进度与上限的口径**，不在这里改请求体：
 *   - 进度报的是「整个文件的已收字节」（`offset + 本段已收`），否则续传时进度条会从 0 跳；
 *   - 上限 `maxMb` 同样是**整个文件**的上限，不是单段的上限；
 *   - 总量优先从 `content-range` 的 `/total` 取（206 时 content-length 只是本段长度）。
 *
 * 失败时把 `received` / `total` **挂在错误上**带出去：续传的决策（`planResume`）需要它们，
 * 而这两个数只有读到数据的这一层才知道。
 */
async function fetchBlobWithProgress(url, init, onProgress, maxMb = 0, registerCancel = null, offset = 0) {
  const maxBytes = maxMb > 0 ? maxMb * 1024 * 1024 : 0
  const base = Number.isFinite(offset) && offset > 0 ? offset : 0
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  let canceled = false
  if (controller !== null) {
    init = { ...init, signal: controller.signal }
    if (typeof registerCancel === 'function') {
      registerCancel(() => {
        canceled = true
        controller.abort()
      })
    }
  }
  /** 已收字节 / 总量：失败时挂到 error 上（续传要靠它） */
  let received = base
  let knownTotal = null
  let res
  try {
    res = await fetch(url, init)
    if (!res.ok) {
      let message = 'HTTP ' + res.status
      try {
        const data = await res.json()
        if (data !== null && typeof data === 'object' && typeof data.error === 'string') message = data.error
      } catch {
        /* 保底状态码 */
      }
      throw new Error(message)
    }
    // 206 时 content-length 只是本段；文件总量在 content-range 的 `/total`
    const totalHeader = Number(res.headers.get('content-length'))
    const range = res.headers.get('content-range') ?? ''
    const rangeTotal = Number(/\/(\d+)\s*$/.exec(range)?.[1])
    if (Number.isFinite(rangeTotal) && rangeTotal > 0) knownTotal = rangeTotal
    else if (Number.isFinite(totalHeader) && totalHeader > 0) knownTotal = base + totalHeader
    const body = res.body
    if (body === null || typeof body.getReader !== 'function') {
      // 极老浏览器无流式 body：退回一次性 blob（无进度）
      const blob = await res.blob()
      if (maxBytes > 0 && base + blob.size > maxBytes) {
        throw new Error(t('error.downloadTooBig', { size: formatBytes(maxBytes) }))
      }
      if (knownTotal !== null) onProgress(knownTotal, knownTotal)
      return blob
    }
    if (maxBytes > 0 && knownTotal !== null && knownTotal > maxBytes) {
      try {
        await body.cancel()
      } catch {
        /* 已取消 */
      }
      throw new Error(t('error.downloadTooBig', { size: formatBytes(maxBytes) }))
    }
    const reader = body.getReader()
    const chunks = []
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value !== undefined && value.byteLength > 0) {
        received += value.byteLength
        if (maxBytes > 0 && received > maxBytes) {
          try {
            await reader.cancel()
          } catch {
            /* 已取消 */
          }
          throw new Error(t('error.downloadTooBig', { size: formatBytes(maxBytes) }))
        }
        chunks.push(value)
        onProgress(received, knownTotal !== null ? knownTotal : NaN)
      }
    }
    return new Blob(chunks, { type: 'application/octet-stream' })
  } catch (error) {
    // 用户点 ✕：abort 让 fetch 以 AbortError 收尾，这里转成语义明确的信号
    if (canceled || (error !== null && typeof error === 'object' && error.name === 'AbortError')) {
      throw new TransferCanceledError()
    }
    // 把进度挂在错误上（续传决策的输入）；非对象错误包一层
    if (error !== null && typeof error === 'object') {
      error.received = received
      error.total = knownTotal
      throw error
    }
    const wrapped = new Error(String(error))
    wrapped.received = received
    wrapped.total = knownTotal
    throw wrapped
  }
}

/**
 * 带**断点续传**的下载（0.25.0）：每段失败后按 `planResume` 决定要不要从已收字节接着下。
 *
 * `makeBody(offset)` 由调用方给（各处的 spec / path 形状不同），每次重试都用新 offset 重拼。
 * 用户点 ✕ 一律不续（取消不是「失败」，见 download-resume.js）；重试预算封顶，避免把一次
 * 故障变成一场拉锯。进度条在续传期间**不回零**（offset 从已收字节接着报）。
 */
async function downloadWithResume({ url = '/api/dsh-tty/sftp/download', makeBody, onProgress, maxMb = 0, registerCancel = null, onResume = null }) {
  let offset = 0
  let attempt = 0
  for (;;) {
    try {
      return await fetchBlobWithProgress(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(makeBody(offset)),
      }, onProgress, maxMb, registerCancel, offset)
    } catch (error) {
      if (isCanceled(error)) throw error
      attempt += 1
      const decision = planResume({ received: error?.received ?? 0, total: error?.total ?? null, attempt })
      if (!decision.resume) throw error
      offset = decision.offset
      if (typeof onResume === 'function') onResume(offset)
    }
  }
}

/** 取消不是失败：单独一类，调用方据此走「已取消」文案而非红色错误态。 */
class TransferCanceledError extends Error {
  constructor() {
        super(t('msg.canceled'))
    this.name = 'TransferCanceledError'
  }
}

function isCanceled(error) {
  return error instanceof TransferCanceledError
}

/** 触发浏览器下载（Blob → 临时 <a download>）。 */
function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/**
 * 收集拖放进来的文件（0.8.0）：目录条目经 webkitGetAsEntry 递归展开
 * （readEntries 每批 ≤100 需循环读完），返回 [{ relPath, file }]——relPath
 * 保留文件夹层级（如 "assets/img/logo.png"），上传端据此补齐远程父目录；
 * 无 entries（纯文件拖放/不支持 DataTransferItem）退回 dataTransfer.files。
 */
async function collectDroppedFiles(dataTransfer) {
  if (dataTransfer === null || dataTransfer === undefined) return []
  const items = typeof dataTransfer.items !== 'undefined' ? [...dataTransfer.items] : []
  const entries = []
  for (const item of items) {
    const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null
    if (entry !== null) entries.push(entry)
  }
  if (entries.length === 0) {
    return [...(dataTransfer.files ?? [])].map((file) => ({ relPath: file.name, file }))
  }
  const out = []
  // 上限（0 = 不限）：展开途中即拦截，避免大目录一次攒几千个 File 引用
  const maxFiles = sftpLimitsCache.maxUploadFiles
  const maxBytes = sftpLimitsCache.maxUploadMb > 0 ? sftpLimitsCache.maxUploadMb * 1024 * 1024 : 0
  const tooMany = () => maxFiles > 0 && out.length >= maxFiles
  let totalBytes = 0
  const walkEntry = (entry, prefix) => new Promise((resolve) => {
    if (tooMany()) {
      resolve()
      return
    }
    if (entry.isFile === true) {
      entry.file(
        (file) => {
          if (maxBytes > 0 && totalBytes + (file.size ?? 0) > maxBytes) {
            // 超总量上限：本次收集直接标记（由调用方报错）
            out._limitExceeded = true
          } else {
            out.push({ relPath: prefix + entry.name, file })
            totalBytes += file.size ?? 0
          }
          resolve()
        },
        () => resolve()
      )
      return
    }
    if (entry.isDirectory !== true) {
      resolve()
      return
    }
    const reader = entry.createReader()
    const readBatch = () => {
      reader.readEntries(async (batch) => {
        if (batch.length === 0) {
          resolve()
          return
        }
        for (const child of batch) {
          if (tooMany()) break
          await walkEntry(child, prefix + entry.name + '/')
        }
        if (tooMany()) {
          resolve()
          return
        }
        readBatch()
      }, () => resolve())
    }
    readBatch()
  })
  for (const entry of entries) await walkEntry(entry, '')
  return out
}

/**
 * SFTP 文件浏览对话框（0.7.0）：目录列表 / 进入上级与子目录（路径框回车跳转）/
 * 新建目录 / 重命名（行内编辑器）/ 删除（目录递归，🗑 二次点击确认）/
 * 上传（XHR 流式 + 进度）/ 下载（POST → blob → a[download]）。
 * specInput = {name}（连接簿条目，服务端按连接簿解析凭证）或内联 SSH 字段
 * （SSH 连接对话框「文件浏览」带字段进来）；每个请求都带全 spec，凭证只走
 * loopback POST 体 / meta 头，不进 URL。下载经浏览器内存（大文件建议终端 scp）。
 *
 * ownerSid（0.18.4）：这次浏览归属哪个标签——**所有入口都归属「打开它的那一刻的活动标签」**
 * （连接栏「SFTP」、连接簿条目的 📂、SSH 对话框 / 设置卡片的「文件浏览」用同一套规则，
 * 例如切走收起、切回恢复）；面板开着但一个标签都没有时归为「不隶属任何标签」，永远可见。
 */
function openSftpBrowser(specInput, ownerSid) {
  const ownerKey = resolveDockOwner(ownerSid, activeSid)
  if (isSftpOpen(ownerKey)) return
  const raw = specInput !== null && typeof specInput === 'object' ? specInput : {}
  const spec = {}
  if (typeof raw.name === 'string' && raw.name !== '') {
    spec.name = raw.name
  } else {
    for (const key of ['host', 'username', 'auth', 'keyPath', 'passphrase', 'password']) {
      if (typeof raw[key] === 'string' && raw[key] !== '') spec[key] = raw[key]
    }
    const port = Number(raw.port)
    if (Number.isInteger(port) && port >= 1 && port <= 65535) spec.port = port
    if (raw.agentForward === true) spec.agentForward = true
  }
  const label = spec.name ?? (spec.username !== undefined ? spec.username + '@' + String(spec.host ?? '') : String(spec.host ?? ''))
  // 双栏风格（设置 sftpStyle=dual）：转交双栏浏览器，共用互斥锁与关闭逻辑
  if (sftpStyleCache === 'dual') {
    openSftpDual(spec, label, ownerKey)
    return
  }

  const card = document.createElement('div')
  card.className = 'tt_sftpCard'

  // 标题行：标题 + 右上角 ✕ 关闭（挂进侧栏时由 CSS 隐藏，标题在侧栏标题栏上）
  const titleRow = document.createElement('div')
  titleRow.className = 'tt_sftpTitleRow'
  const title = document.createElement('div')
  title.className = 'tt_sshTitle'
  title.innerHTML = ICON_FOLDER + '<span></span>'
  title.lastElementChild.textContent = 'SFTP · ' + label
  const titleClose = document.createElement('button')
  titleClose.type = 'button'
  titleClose.className = 'tt_close'
    titleClose.title = t('btn.close')
  titleClose.innerHTML = ICON_CLOSE
  titleClose.addEventListener('click', () => closeSftpDialog(ownerKey))
  titleRow.appendChild(title)
  titleRow.appendChild(titleClose)
  card.appendChild(titleRow)

  /* 工具栏：路径输入（回车跳转）+ 刷新 / 新建目录 / 上传（隐藏 file input） */
  const bar = document.createElement('div')
  bar.className = 'tt_sftpBar'
  const pathInput = document.createElement('input')
  pathInput.type = 'text'
  pathInput.className = 'tt_sftpPath'
  pathInput.placeholder = t('placeholder.remotePath')
  pathInput.spellcheck = false
  pathInput.autocomplete = 'off'
  const refreshBtn = document.createElement('button')
  refreshBtn.type = 'button'
  refreshBtn.className = 'tt_toolBtn'
      refreshBtn.innerHTML = ICON_REFRESH + '<span>' + t('btn.refresh') + '</span>'
  const mkdirBtn = document.createElement('button')
  mkdirBtn.type = 'button'
  mkdirBtn.className = 'tt_toolBtn'
      mkdirBtn.innerHTML = ICON_MKDIR + '<span>' + t('btn.mkdir') + '</span>'
  const uploadBtn = document.createElement('button')
  uploadBtn.type = 'button'
  uploadBtn.className = 'tt_toolBtn'
  uploadBtn.innerHTML = ICON_UPLOAD + '<span>' + t('btn.upload') + '</span>'
  uploadBtn.title = t('btn.uploadTitle')
  const fileInput = document.createElement('input')
  fileInput.type = 'file'
  fileInput.multiple = true
  fileInput.style.display = 'none'
  bar.appendChild(pathInput)
  bar.appendChild(refreshBtn)
  bar.appendChild(mkdirBtn)
  bar.appendChild(uploadBtn)
  card.appendChild(bar)
  card.appendChild(fileInput)

  /* 行内编辑器（mkdir / rename 共用）：输入 + 确定 / 取消 */
  const editor = document.createElement('div')
  editor.className = 'tt_sftpEditor'
  editor.style.display = 'none'
  const editorInput = document.createElement('input')
  editorInput.type = 'text'
  editorInput.className = 'tt_cardInput'
  editorInput.spellcheck = false
  editorInput.autocomplete = 'off'
  const editorOk = document.createElement('button')
  editorOk.type = 'button'
  editorOk.className = 'tt_toolBtn'
    editorOk.textContent = t('btn.ok')
  const editorCancel = document.createElement('button')
  editorCancel.type = 'button'
  editorCancel.className = 'tt_toolBtn'
    editorCancel.textContent = t('btn.cancel')
  editor.appendChild(editorInput)
  editor.appendChild(editorOk)
  editor.appendChild(editorCancel)
  card.appendChild(editor)
  let editorCommit = null
  const closeEditor = () => {
    editor.style.display = 'none'
    editorCommit = null
  }
  editorOk.addEventListener('click', () => {
    void editorCommit?.()
  })
  editorCancel.addEventListener('click', closeEditor)
  editorInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      void editorCommit?.()
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      closeEditor()
    }
  })

  const list = document.createElement('div')
  list.className = 'tt_sftpList'
  card.appendChild(list)

  const foot = document.createElement('div')
  foot.className = 'tt_sftpFoot'
  const status = document.createElement('div')
  status.className = 'tt_sftpStatus'
  const progress = makeTransferProgress()
  foot.appendChild(status)
  card.appendChild(foot)

  const state = { path: '', busy: false }
  const setDialogStatus = (text, kind) => {
    status.textContent = text
    if (kind === undefined) delete status.dataset.state
    else status.dataset.state = kind
  }
  const setBusy = (busy) => {
    state.busy = busy
    for (const el of [refreshBtn, mkdirBtn, uploadBtn]) el.disabled = busy
    pathInput.disabled = busy
  }

  const api = async (action, payload) => {
    const res = await fetch('/api/dsh-tty/sftp/' + action, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...spec, ...payload }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.ok !== true) throw new Error(String(data.error || 'HTTP ' + res.status))
    return data
  }

  /** 任务包装：置忙 → 执行 → 失败置错误态 → 解忙（loadDir 的错误在内部消化）。 */
  const runTask = async (busyText, task) => {
    if (state.busy) return
    setBusy(true)
    setDialogStatus(busyText, 'busy')
    try {
      await task()
    } catch (error) {
      setDialogStatus(String(error && error.message ? error.message : error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const listRow = (icon, name, meta, kind) => {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'tt_sftpRow'
    const iconEl = document.createElement('span')
    iconEl.className = 'tt_sftpIcon'
    iconEl.innerHTML = icon
    if (kind !== undefined) iconEl.dataset.kind = kind
    const nameEl = document.createElement('span')
    nameEl.className = 'tt_sftpName'
    nameEl.textContent = name
    nameEl.title = name
    row.appendChild(iconEl)
    row.appendChild(nameEl)
    if (meta !== '') {
      const metaEl = document.createElement('span')
      metaEl.className = 'tt_sftpMeta'
      metaEl.textContent = meta
      row.appendChild(metaEl)
    }
    return row
  }

  const appendAct = (row, glyph, titleText, onClick) => {
    const act = document.createElement('button')
    act.type = 'button'
    act.className = 'tt_sftpAct'
    act.innerHTML = glyph
    act.title = titleText
    act.addEventListener('click', (event) => {
      event.stopPropagation()
      onClick()
    })
    row.appendChild(act)
  }

  /** 删除按钮：首击变「确认?」（4s 复位），再击执行（目录带 recursive）。 */
  const appendDelete = (row, entry, full) => {
    const act = document.createElement('button')
    act.type = 'button'
    act.className = 'tt_sftpAct'
    act.innerHTML = ICON_TRASH
        act.title = entry.isDir ? t('btn.deleteEntryDir', { name: entry.name }) : t('btn.deleteEntry', { name: entry.name })
    let confirmTimer = null
    act.addEventListener('click', (event) => {
      event.stopPropagation()
      if (state.busy) return
      if (confirmTimer !== null) {
        clearTimeout(confirmTimer)
        confirmTimer = null
        act.innerHTML = ICON_TRASH
        delete act.dataset.danger
        void runTask(t('msg.deleting', { name: entry.name }), async () => {
          await api('remove', { path: full, recursive: entry.isDir === true })
          await loadDir(state.path)
                  setDialogStatus(t('msg.deleted', { name: entry.name }))
        })
        return
      }
            act.textContent = t('btn.confirm')
      act.dataset.danger = ''
      confirmTimer = setTimeout(() => {
        confirmTimer = null
        act.innerHTML = ICON_TRASH
        delete act.dataset.danger
      }, 4000)
    })
    row.appendChild(act)
  }

  const renderRows = (entries) => {
    list.textContent = ''
    if (state.path !== '' && state.path !== '/') {
              const up = listRow(ICON_UP, t('list.parentDir'), '', 'up')
      up.addEventListener('click', () => {
        void runTask(t('list.loading'), () => loadDir(parentRemotePath(state.path)))
      })
      list.appendChild(up)
    }
    const rows = Array.isArray(entries) ? entries : []
    if (rows.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'tt_addMenuTitle'
              empty.textContent = t('list.emptyDir')
      list.appendChild(empty)
      return
    }
    // 大目录截断渲染（0.19.0，与双栏 renderRows 的 RENDER_CAP 同参数）：每行
    // 3-5 个按钮 + 独立监听器，万级条目把面板卡死——先渲染前 500 行，占位行提示
    const RENDER_CAP = 500
    for (const entry of rows.slice(0, RENDER_CAP)) {
      if (entry === null || typeof entry !== 'object' || typeof entry.name !== 'string' || entry.name === '') continue
      const full = joinRemotePath(state.path, entry.name)
      const metaParts = []
            if (entry.isDir === true) metaParts.push(t('meta.dir'))
      else metaParts.push(formatBytes(Number(entry.size)) || '—')
      const mtime = formatMtime(Number(entry.mtime))
      if (mtime !== '') metaParts.push(mtime)
      const row = listRow(entry.isDir ? ICON_FOLDER : entry.isSymlink ? ICON_LINK : ICON_FILE, entry.name, metaParts.join(' · '), entry.isDir === true ? 'dir' : entry.isSymlink === true ? 'link' : 'file')
      if (entry.isDir === true) {
        row.addEventListener('click', (event) => {
          if (event.target instanceof Element && event.target.closest('.tt_sftpAct') !== null) return
          void runTask(t('list.loading'), () => loadDir(full))
        })
      } else {
        // 文件单击即下载；行内按钮经 stopPropagation 不会二次触发
        row.addEventListener('click', (event) => {
          if (event.target instanceof Element && event.target.closest('.tt_sftpAct') !== null) return
          void downloadEntry(entry, full)
        })
        appendAct(row, ICON_DOWNLOAD, t('btn.download', { name: entry.name }), () => void downloadEntry(entry, full))
      }
            appendAct(row, ICON_EDIT, t('btn.rename', { name: entry.name }), () => {
                editorInput.placeholder = t('placeholder.newName')
        editorInput.value = entry.name
        editor.style.display = ''
        editorInput.focus()
        editorInput.select()
        editorCommit = async () => {
          const value = editorInput.value.trim()
          if (value === '' || value === entry.name) return
          closeEditor()
          await runTask(t('msg.renaming', { name: entry.name }), async () => {
            await api('rename', { from: full, to: joinRemotePath(state.path, value) })
            await loadDir(state.path)
          })
        }
      })
      appendDelete(row, entry, full)
      list.appendChild(row)
    }
    if (rows.length > RENDER_CAP) {
      const more = document.createElement('div')
      more.className = 'tt_addMenuTitle'
              more.textContent = t('list.truncated', { rest: rows.length - RENDER_CAP, total: rows.length })
      list.appendChild(more)
    }
  }

  /** 目录加载（busy 由调用方管）：path 为空时服务端 realpath 解析登录 home。 */
  const loadDir = async (pathArg) => {
    try {
      const data = await api('list', { path: pathArg ?? state.path })
      state.path = typeof data.path === 'string' && data.path !== '' ? data.path : '/'
      pathInput.value = state.path
      const count = Array.isArray(data.entries) ? data.entries.length : 0
      renderRows(data.entries)
      setDialogStatus(state.path + ' — ' + t('list.itemCount', { count }))
    } catch (error) {
      setDialogStatus(String(error && error.message ? error.message : error), 'error')
    }
  }

  /*
   * 文件下载（0.41.2）：**不占 busy 锁**——可以同时点好几个文件，每个一根传输行。
   * 只在结构性操作（上传 / 重命名 / 删除 / 新建目录）进行中时拒绝：那些会动到正在下的文件。
   */
  /**
   * 大文件下载走**宿主直传**（0.41.3）：宿主进程读 SFTP、写本机盘，字节不进 renderer。
   * 与双栏 ⇦ 共用同一条 job 通道与 `trackTransfer`——进度 / 取消 / 半截清理都是同一份实现。
   * 因此它**不占浏览器内存**：并发预算（`planDownloadBudget`）对它不适用，只在选路时判一次。
   */
  const startHostDownload = (entry, full) => {
    const target = joinLocalPath(downloadDirCache, entry.name)
    const job = progress.begin({ name: entry.name, direction: 'down' })
    let currentPath = target
    const showPath = (path) => {
      if (typeof path !== 'string' || path === '') return
      currentPath = path
      const label = savePathLabel('', path)
      job.setPath(t('meta.savePath', { path: label.text }), label.full)
    }
    showPath(target)
    setDialogStatus(t('msg.downloading', { name: entry.name }), 'busy')
    void (async () => {
      try {
        const res = await fetch('/api/dsh-tty/local-fs/transfer', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'start',
            direction: 'down',
            unique: true,
            ...spec,
            localPath: target,
            remotePath: full,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || data.ok !== true) {
          job.fail(t('error.downloadFailed'))
          setDialogStatus(String(data.error || 'HTTP ' + res.status), 'error')
          return
        }
        const jobId = data.job?.id
        if (typeof jobId !== 'string' || jobId === '') {
          job.fail(t('error.downloadFailed'))
          setDialogStatus(t('error.noTaskId'), 'error')
          return
        }
        if (typeof data.job?.localPath === 'string') showPath(data.job.localPath)
        let outcome
        try {
          outcome = await trackTransfer(job, jobId, entry.name, setDialogStatus, showPath)
        } catch (error) {
          job.fail(t('status.failed'))
          setDialogStatus(String(error && error.message ? error.message : error), 'error')
          return
        }
        if (outcome === 'canceled') {
          job.dismiss()
          setDialogStatus(t('msg.downloadCanceled', { name: entry.name }))
          return
        }
        job.done(t('status.done'))
        setDialogStatus(t('msg.downloadedTo', { path: currentPath }))
      } catch (error) {
        job.fail(t('error.downloadFailed'))
        setDialogStatus(String(error && error.message ? error.message : error), 'error')
      }
    })()
  }

  const downloadEntry = (entry, full) => {
    if (state.busy) return
    ensureNotifyPermission()
    // 选路先于预算：宿主直传不占 renderer 内存，不受 Blob 通道那套预算约束
    const sink = pickDownloadSink({
      sizeBytes: Number(entry.size) || 0,
      hostLocal: hostIsLocal(),
      mode: downloadModeCache,
      thresholdMb: HOST_DOWNLOAD_MIN_MB,
    })
    if (sink === 'host' && downloadDirCache !== '') {
      startHostDownload(entry, full)
      return
    }
    const inflight = progress.inflight()
    const budget = planDownloadBudget({
      maxMb: sftpLimitsCache.maxDownloadMb,
      inflightBytes: inflight.bytes,
      inflightCount: inflight.count,
      sizeBytes: Number(entry.size) || 0,
    })
    if (!budget.allowed) {
      setDialogStatus(downloadBudgetMessage(budget), 'error')
      return
    }
    setDialogStatus(t('msg.downloading', { name: entry.name }), 'busy')
    const job = progress.begin({ name: entry.name, direction: 'down', reserveBytes: budget.reserveBytes })
    void (async () => {
      let blob
      try {
        // 断线自动从已收字节续传（0.25.0）：宿主侧 openDownload 早就支持 offset，此前面板没接
        blob = await downloadWithResume({
          makeBody: (offset) => ({ ...spec, path: full, ...(offset > 0 ? { offset } : {}) }),
          onProgress: (loaded, total) => job.set(loaded, total),
          maxMb: sftpLimitsCache.maxDownloadMb,
          registerCancel: (cancel) => job.setCancel(cancel),
          onResume: (offset) => setDialogStatus(t('msg.downloadResuming', { name: entry.name, offset: formatBytes(offset) || String(offset) + ' B' }), 'busy'),
        })
      } catch (error) {
        if (isCanceled(error)) {
          // 取消不是失败：灰色文案 + 留在目录里（服务端已回收读流）
          job.dismiss()
          setDialogStatus(t('msg.downloadCanceled', { name: entry.name }))
          return
        }
        job.fail(t('error.downloadFailed'))
        setDialogStatus(String(error && error.message ? error.message : error), 'error')
        return
      }
      job.done(t('status.done'))
      triggerBlobDownload(blob, entry.name)
      setDialogStatus(t('msg.downloaded', { name: entry.name, size: formatBytes(blob.size) || String(blob.size) + ' B' }))
    })()
  }

  /**
   * 单个文件上传（XHR 流式 + 进度 + 可取消）。cancelRef 由批次共享：
   * 点 ✕ 时调 abort() —— XHR 断开 → 宿主 req 'aborted' → 打断 pipeline
   * 并删除远端半截文件；剩余未发的文件随即被批次循环跳过（stopped）。
   */
  /**
   * 单个文件上传（本窗体的进度 / 取消 / 状态行接线）——XHR 本体是模块顶层的
   * `uploadItem`（0.25.0 起与双栏共用同一份，见那边的说明）。
   *
   * 这里只负责三件本窗体特有的事：目标路径按 `state.path + relPath` 拼、进度打到
   * 本窗体的进度条、状态行写 `i/n 文件名`。
   */
  const uploadOne = (job, file, relPath, index, total, cancelRef) => {
    // 批次共享的取消开关：✕ 中断在途那个 XHR（`cancelRef.abort` 由 uploadItem 每次重挂）
    job.setCancel(() => cancelRef.abort?.())
    return uploadItem(file, joinRemotePath(state.path, relPath), {
      spec,
      label: (total > 1 ? String(index) + '/' + String(total) + ' ' : '') + relPath,
      cancelRef,
      onProgress: (loaded, uploadTotal) => {
        if (Number.isFinite(uploadTotal) && uploadTotal > 0) job.set(loaded, uploadTotal)
        else job.pulse(loaded)
      },
      onLabel: (name) => setDialogStatus(t('msg.uploadingName', { name }), 'busy'),
      onDone: () => {
        if (total === 1) job.done(t('msg.uploadDone'))
      },
    }).catch((error) => {
      // 失败着色打在**这一根行**上（批次里前面已完成的行不受影响）
      if (!isCanceled(error)) job.fail(t('error.uploadFailed'))
      throw error
    })
  }

  /**
   * 上传一批条目（选择器或拖入，relPath 保留文件夹层级）：文件夹拖入时先
   * 按 relPath 补齐远程父目录（mkdir parents，已存在的失败忽略——真正的
   * 失败由随后那一个文件的上传请求带出），再逐个流式上传。
   * 入口处做限制校验（文件数 / 单文件大小，0 = 不限），超限不发起上传。
   * 0.12.0：整批可取消——✕ 中断在途那一个，剩下的直接跳过（半截文件由
   * 服务端删除）。
   */
  const uploadFiles = async (items) => {
    ensureNotifyPermission()
    return runTask(t('msg.uploading'), async () => {
    const limits = sftpLimitsCache
    // 拖拽收集途中已按 File 数/单文件上限拦截；这里兜底校验（file input 路径）
    if (limits.maxUploadFiles > 0 && items.length > limits.maxUploadFiles) {
      setDialogStatus(t('error.uploadCountExceeded', { max: limits.maxUploadFiles, count: items.length }), 'error')
      return
    }
    const maxBytes = limits.maxUploadMb > 0 ? limits.maxUploadMb * 1024 * 1024 : 0
    const tooBig = items.find((item) => maxBytes > 0 && (item.file?.size ?? 0) > maxBytes)
    if (tooBig !== undefined) {
      setDialogStatus(t('error.uploadTooBig', { size: formatBytes(maxBytes), name: String(tooBig.relPath ?? '') }), 'error')
      return
    }
    if (items._limitExceeded === true) {
      setDialogStatus(t('error.uploadTotalTooBig'), 'error')
      return
    }
    const dirs = new Set()
    for (const item of items) {
      const cut = item.relPath.lastIndexOf('/')
      if (cut <= 0) continue
      const dir = item.relPath.slice(0, cut)
      if (dirs.has(dir)) continue
      dirs.add(dir)
      await api('mkdir', { path: joinRemotePath(state.path, dir), parents: true }).catch(() => {})
    }
    // 批次共享的取消开关：uploadOne 每次把当前 XHR 的 abort 挂上，✕ 触发它
    const cancelRef = { stopped: false, abort: null }
    let index = 0
    let uploaded = 0
    let currentJob = null
    try {
      for (const item of items) {
        if (cancelRef.stopped) break
        index += 1
        cancelRef.abort = null
        // 每个文件一根新行（批次串行，列表里同时只会在传那一个）
        currentJob = progress.begin({ name: item.relPath, direction: 'up' })
        try {
          await uploadOne(currentJob, item.file, item.relPath, index, items.length, cancelRef)
          uploaded += 1
        } catch (error) {
          if (isCanceled(error) || cancelRef.stopped) break
          throw error
        }
      }
    } finally {
      cancelRef.abort = null
    }
    if (cancelRef.stopped) {
      currentJob?.dismiss()
      setDialogStatus(t('msg.uploadCanceled', { done: uploaded, total: items.length }))
      await loadDir(state.path)
      return
    }
    // 批次收尾：最后一根行标成「全部完成」（单文件时 uploadOne 内部已经 done 过，这里是空操作）
    currentJob?.done(t('status.allDone'))
    setDialogStatus(t('msg.uploadDoneCount', { count: items.length }))
    await loadDir(state.path)
    })
  }

  refreshBtn.addEventListener('click', () => {
    void runTask(t('list.loading'), () => loadDir(state.path))
  })
  mkdirBtn.addEventListener('click', () => {
    if (state.busy) return
          editorInput.placeholder = t('placeholder.newDirName')
    editorInput.value = ''
    editor.style.display = ''
    editorInput.focus()
    editorCommit = async () => {
      const value = editorInput.value.trim()
      if (value === '') return
      closeEditor()
      await runTask(t('msg.creatingDir', { name: value }), async () => {
        await api('mkdir', { path: joinRemotePath(state.path, value) })
        await loadDir(state.path)
      })
    }
  })
  uploadBtn.addEventListener('click', () => {
    if (state.busy === false) fileInput.click()
  })
  fileInput.addEventListener('change', () => {
    const files = [...(fileInput.files ?? [])].map((file) => ({ relPath: file.name, file }))
    fileInput.value = ''
    if (files.length > 0) void uploadFiles(files)
  })
  // 拖拽上传（0.8.0）：文件 / 文件夹拖到对话框任意位置即上传到当前目录；
  // dragenter/leave 用计数器防子元素间移动闪烁
  let dragDepth = 0
  const setDragActive = (active) => {
    if (active) list.dataset.drag = ''
    else delete list.dataset.drag
  }
  card.addEventListener('dragenter', (event) => {
    event.preventDefault()
    dragDepth += 1
    setDragActive(true)
  })
  card.addEventListener('dragover', (event) => {
    event.preventDefault()
  })
  card.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1)
    if (dragDepth === 0) setDragActive(false)
  })
  card.addEventListener('drop', (event) => {
    event.preventDefault()
    dragDepth = 0
    setDragActive(false)
    if (state.busy) return
    void collectDroppedFiles(event.dataTransfer).then((items) => {
      if (items.length > 0 || items._limitExceeded === true) void uploadFiles(items)
    })
  })
  pathInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (state.busy) return
    const target = pathInput.value.trim()
    if (target === '') return
    void runTask(t('list.loading'), () => loadDir(target))
  })
  const singleRect = panelCardRect()
  mountSftpSurface(card, 'SFTP · ' + label, singleRect === null ? 340 : Math.round(singleRect.height * 0.46), ownerKey)
  void runTask(t('status.connectingEllipsis'), () => loadDir(''))
}

/**
 * 关掉这个归属标签下的 SFTP（挂载位或模态兜底）。
 *
 * ownerKey 省略 = 当前活动标签：Esc / 最小化 / 关面板这些「顺手关掉眼前的东西」的
 * 入口都不用带参数。归属别的标签的**收起**面板不在这里被关掉——它不在眼前，关它
 * 等于悄悄掐断用户在另一台机器上的上传。
 */
function closeSftpDialog(ownerKey) {
  const owner = ownerKey === undefined ? visibleSftpOwner() : ownerKey
  const dialogEl = sftpDialogEl
  const pane = sftpDockPane !== null && sftpDockPane.ownerKey === owner ? sftpDockPane : null
  if (dialogEl === null && pane === null) return
  // 在途传输随窗体一起收掉（否则关了界面、服务端还在写远端半截文件）
  cancelActiveTransfer()
  // 双栏收尾（摘掉模块级监听；单窗体没有这一步）
  const cleanup = sftpDualCleanup
  sftpDualCleanup = null
  cleanup?.()
  // 先清引用：pane 的 ✕ 会经 onClose 回到这里，重复调用要是幂等的
  sftpDialogEl = null
  if (pane !== null) sftpDockPane = null
  if (dialogEl !== null) dialogEl.remove()
  if (pane !== null) pane.dispose()
}

/**
 * 搜索框开合与放大镜按钮按下态（`data-on`）的**唯一**写入口（D99）。
 *
 * 为什么必须收成一处：这对状态是同一个事实的两个投影，而此前初始态、Esc、最小化各写各的——
 * 于是面板一打开就是「框关着、放大镜亮着」（截图回归拍到的就是这一帧），Esc 只关框不带按钮，
 * 亮着的放大镜会一直骗人；旧代码还把「开」写成空串，而读取判据把空串当「关」，于是点开之后
 * 再也点不关。开态的值本身由 `client-src/search-state.js` 定（可读回的 `block`，不是空串），
 * 这里只做写入与联动。
 */
function setSearchOpen(open) {
  if (searchInputEl === null) return
  searchInputEl.style.display = searchDisplayFor(open)
  const btn = modalEl !== null ? modalEl.querySelector('[data-act=search]') : null
  if (btn !== null) {
    if (open) btn.dataset.on = ''
    else delete btn.dataset.on
  }
  if (open) searchInputEl.focus()
}

function toggleSearch() {
  if (searchInputEl === null) return
  setSearchOpen(nextSearchOpen(searchInputEl.style.display))
}

/**
 * 搜索高亮装饰：深色终端背景下的高对比配色，值登记在 tty.css 的 --tt-term-search-* 定义位
 * （域调色板只在一处登记，client-lint 检查十六）。**每次调用现读**：模块加载时样式表还没注入，
 * 那时读不到令牌。
 */
function searchDecorations() {
  return {
    matchBackground: cssVar('--tt-term-search-match'),
    matchBorder: cssVar('--tt-term-search-match-border'),
    activeMatchBackground: cssVar('--tt-term-search-active'),
    activeMatchBorder: cssVar('--tt-term-search-active-border'),
    matchOverviewRuler: cssVar('--tt-term-search-match-border'),
    activeMatchColorOverviewRuler: cssVar('--tt-term-search-active-border'),
  }
}

function doSearch(backwards) {
  const tab = activeTab()
  if (tab === undefined || tab.search === undefined) return
  const query = searchInputEl.value
  if (query === '') return
  const options = { decorations: searchDecorations() }
  if (backwards) tab.search.findPrevious(query, options)
  else tab.search.findNext(query, options)
}

/** 断线自动重连：指数退避封顶 5s；面板开着就一直尝试，✕ 关闭时停止。 */
function scheduleReconnect() {
  // 面板关着**且**没有嵌入式终端在跑才放弃重连（嵌入终端可能在别人的面板里展示）
  if (intentionalClose || (modalEl === null && !hasEmbedded()) || reconnectTimer !== null) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    connect()
  }, reconnectDelay)
  reconnectDelay = Math.min(reconnectDelay * 2, 5000)
}

/** 持久标签判定：spawnSpec 带 persist 标记与稳定 persistName（tmux 侧按名接回）。 */
function isPersistentSpec(spec) {
  return spec !== null && typeof spec === 'object' && spec.persist === true && typeof spec.persistName === 'string' && spec.persistName !== ''
}

/**
 * 可自动重开的标签（0.14.0）：持久标签（tmux 按名接回）之外，**命令标签**
 * （spawnSpec.command，如 dsh-docker 的 `docker exec -it …`）也算——它的语义就是
 * 「跑这条命令」，宿主重启/断线后重新执行一次比留个「会话不存在」的报错更有用。
 */
function isRerunnableSpec(spec) {
  return isPersistentSpec(spec) || (spec !== null && typeof spec === 'object' && typeof spec.command === 'string' && spec.command !== '')
}

/** 持久化开启时的本地默认规格（设置开关是唯一开关：新标签默认 tmux 托管）。 */
function defaultLocalSpec() {
  return persistenceCache === 'tmux'
    ? { t: 'spawn', cwd: currentCwd(), persist: true, persistName: newPersistName() }
    : { t: 'spawn', cwd: currentCwd() }
}

/**
 * 连接建立后的恢复流程：
 *   - 面板内还有未退出标签（同页断线重连）→ 逐个 attach 回场；宿主已重启
 *     （sid 消失）的持久标签按原 persistName 重新 spawn，tmux -A 接回原现场；
 *   - 空面板但有 sessionStorage 持久化（页面刷新后重开）→ 查询宿主仍保活
 *     的会话，能 attach 的恢复标签；持久标签即使宿主重启也重新 spawn 接回
 *     （非持久标签维持旧行为丢弃）；
 *   - 全新窗口/浏览器（sessionStorage 为空，dsh 重启自动打开的新窗口）→
 *     localStorage 里的持久标签规格直接按 persistName respawn——不做事前
 *     存活确认（规格只随「标签被主动关闭/退出」淘汰，存在即用户意图；
 *     tmux 会话存活则 `tmux -A` 接回原现场，已消失则开新 shell）；
 *   - 都没有则新建首个标签。
 */
async function afterSocketOpen() {
  // 并发守卫（0.19.0）：socket.onopen 与 openModal「socket 已 OPEN」两个触发点
  // 可在重连窗口内并发跑——同一 persistName 双开（两个标签 attach 同一 tmux
  // 会话）、两次 restoreTab 用同一 sid 互相覆盖（前一个 xterm 永不 dispose）。
  // 先到者做完全部恢复，后到者直接让路。
  if (afterSocketRecovering) return
  afterSocketRecovering = true
  try {
    await afterSocketOpenInner()
  } finally {
    afterSocketRecovering = false
  }
}
let afterSocketRecovering = false

async function afterSocketOpenInner() {
  // 先拉一次配置：persistenceCache（持久化开关）决定默认本地标签是否 tmux 托管，
  // 必须在恢复/新建标签之前就位
  await refreshSshHosts()
  // 面板没开（例如只有 dsh-docker 的嵌入终端在跑）：只做嵌入会话的回场，
  // 不碰标签恢复、也不新建标签
  if (modalEl === null) {
    await recoverEmbeddedTabs()
    return
  }
  const restored = loadPersistedTabs()
  const specs = loadPersistSpecs()
  // 判据是「没有自己的标签」而不是 tabs.size===0——嵌入终端不占标签位
  if (![...tabs.values()].some((tab) => tab.embedded !== true)) {
    if (restored.length > 0 || specs.length > 0) {
      sendFrame({ t: 'sessions' })
      const frame = await waitFrame('sessions', 4000)
      const alive = new Map()
      if (frame !== null && Array.isArray(frame.list)) {
        for (const entry of frame.list) {
          if (entry !== null && typeof entry === 'object' && entry.attachable === true) alive.set(entry.sid, entry)
        }
      }
      const seenNames = new Set()
      for (const saved of restored) {
        if (alive.has(saved.sid)) {
          restoreTab(saved)
        } else if (isRerunnableSpec(saved.spawnSpec)) {
          // 持久标签按 tmux 名接回；命令标签重新执行一次（0.14.0）
          restoreTabAsNew(saved)
        } else {
          continue // 非持久且宿主侧已结束：维持旧行为丢弃
        }
        if (isPersistentSpec(saved.spawnSpec)) seenNames.add(saved.spawnSpec.persistName)
      }
      for (const spec of specs) {
        const name = spec.spawnSpec.persistName
        if (seenNames.has(name)) continue // sessionStorage 已恢复（避免同标签双开）
        restoreTabAsNew(spec)
        seenNames.add(name)
      }
      persistTabs()
    }
    if (![...tabs.values()].some((tab) => tab.embedded !== true)) {
      /*
       * 启动行为（0.40.0，issue #29）：默认 `local` 与旧版一字不差；`ask` / `book:<条目名>`
       * 在这里分流。判据全在 `client-src/startup-intent.js`（纯模块 + 单测），这里只按出口动作。
       *
       * `startupPending` 用一次即清：socket 抖动重连会再跑一遍本函数，那时的事件是
       * 「网络回来了」而不是「用户要开终端」——放过这一拍才不会再弹一次菜单。
       * `hasOwnTabs` 传 false：外层的判据刚刚已经保证「没有自己的标签」。
       */
      const pending = startupPending
      startupPending = false
      const plan = planStartup({
        startup: startupCache,
        sshHosts: sshHostsCache,
        hasOwnTabs: false,
        pending,
      })
      if (plan.kind === 'none') return // 不是「刚打开」那一拍（重连 / 恢复）：什么都不做
      if (plan.kind === 'ask') {
        openStartupAddMenu()
        return
      }
      if (plan.kind === 'missing') {
        // 条目被删 / 手改配置写错名字：回落默认行为，但点名——静默换成别的东西最难查
        showToast(t('msg.startupBookMissing', { name: plan.name }))
      }
      if (plan.kind === 'book') {
        if (await sessionLimitNotice()) return
        connectBookEntry(plan.entry)
        return
      }
      if (await sessionLimitNotice()) return // 上限已满：不再创建注定失败的空标签
      addTab()
    }
    return
  }
  // 同页断线重连：宿主重启过的持久标签 sid 已失效，先查 sessions 分流。
  // liveTabs 含嵌入式终端；respawnTab 按 embedded 分流到「原地重建」。
  // 还没 ready 的嵌入会话要排除——宿主可能尚未登记它的 sid，误判会双开
  const liveTabs = [...tabs.values()].filter((tab) => !tab.exited && (tab.embedded !== true || tab.spawned === true))
  const rerunnableTabs = liveTabs.filter((tab) => isRerunnableSpec(tab.spawnSpec))
  let deadPersistSids = null
  if (rerunnableTabs.length > 0) {
    sendFrame({ t: 'sessions' })
    const frame = await waitFrame('sessions', 4000)
    // D85：只认活着的会话当「还活着」——保留态（exited）接不回去（宿主 attach 明确拒绝），
    // 把它当活的会让这个标签既不重开也 attach 不上，卡在错误遮罩里。
    const aliveSids = liveSessionSids(frame !== null ? frame.list : [])
    deadPersistSids = rerunnableTabs.filter((tab) => !aliveSids.has(tab.sid))
    for (const tab of deadPersistSids) {
      // 换新 sid 重发 spawnSpec：持久标签 tmux -A 接回，命令标签重新执行命令
      respawnTab(tab.sid)
    }
  }
  const respawned = deadPersistSids !== null ? new Set(deadPersistSids.map((tab) => tab.sid)) : new Set()
  for (const tab of liveTabs) {
    if (respawned.has(tab.sid)) continue
    sendFrame({ t: 'attach', sid: tab.sid })
  }
}

/** 确保有一条可用连接（面板与嵌入终端共用；已连/在连则不动）。 */
function ensureSocket() {
  if (socket !== null && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return
  connect()
}

/**
 * 嵌入终端的回场（面板没开时走这里，0.15.0）：宿主保活的 attach 回去，宿主重启过
 * 的就按原 spawnSpec 重新跑一次命令（命令标签语义 = 跑这条命令）。非命令规格
 * （理论上不会出现）标成已退出，交给调用方的遮罩提示。
 */
async function recoverEmbeddedTabs() {
  const embeddedTabs = [...tabs.values()].filter((tab) => tab.embedded === true && !tab.exited)
  if (embeddedTabs.length === 0) return
  sendFrame({ t: 'sessions' })
  const frame = await waitFrame('sessions', 4000)
  // D85：保留态（exited）不算「还活着」——宿主对它 attach 明确拒绝，判成活着只会
  // 发一条注定失败的 attach（标签停在错误遮罩），而它的语义本来就是「重跑这条命令」。
  const alive = liveSessionSids(frame !== null ? frame.list : [])
  for (const tab of embeddedTabs) {
    // 刚挂上、还没收到 ready 的会话：宿主侧的会话表可能还没登记（SSH 建链有耗时），
    // 这时按「已死」重开会话会导致双开——直接跳过，交给它的 spawn 帧正常走完
    if (tab.spawned !== true) continue
    if (alive.has(tab.sid)) {
      sendFrame({ t: 'attach', sid: tab.sid })
    } else if (isRerunnableSpec(tab.spawnSpec)) {
      respawnEmbedded(tab)
    } else {
      tab.exited = true
      tab.live = false
      showTabOverlay(tab, t('status.ended'), t('btn.clickRerun'), 'exited')
    }
  }
}

function connect() {
  if (socket !== null) {
    try {
      socket.close()
    } catch {
      /* 忽略 */
    }
    socket = null
  }
  intentionalClose = false
  clearTimeout(reconnectTimer)
  reconnectTimer = null
  connecting = true
  setPanelStatus(t('status.connectingEllipsis'), '')
  try {
    socket = new WebSocket(wsUrl())
  } catch (error) {
    connecting = false
    setPanelStatus(t('error.connectFailed', { error: error.message }), 'error')
    scheduleReconnect()
    return
  }

  socket.onopen = () => {
    connecting = false
    reconnectDelay = 1000
    // 新连接上没有订阅记录：置空后由 ready / switchTab 重新对齐（幂等）
    statsSubSid = null
    setPanelStatus(t('status.connected'), 'connected')
    // 先补发挂起的创建帧（嵌入式终端冷启动时排在这里），再走面板的恢复流程
    for (const entry of [...pendingSpawns]) {
      pendingSpawns.delete(entry)
      if (tabs.has(entry.tab.sid)) sendFrame(entry.frame)
    }
    void afterSocketOpen()
  }
  socket.onmessage = (event) => {
    let msg
    try {
      msg = JSON.parse(event.data)
    } catch {
      return
    }
    const sid = msg.sid
    if (msg.t === 'ready') {
      // SSH 会话 ready 带 target（user@host[:port]，pid 为 null）；本地带 pid。
      // attach 重连也复用 ready 帧（多带 reattached:true），后跟一帧 data 回放缓冲
      const target = typeof msg.target === 'string' ? msg.target : ''
      setTabStatus(sid, msg.kind === 'ssh' ? t('status.connectedSsh', { target: target !== '' ? target + ' ' : '' }) : t('status.connectedPid', { pid: msg.pid }), 'connected')
      const tab = tabs.get(sid)
      if (tab !== undefined) {
        tab.exited = false
        tab.spawned = true
        tab.live = true
        tab.errored = false
        tab.target = target // 连接栏展示用（label 可能是自定义连接名）
        tab.persistTmux = msg.persist === true // tmux 持久会话（连接栏徽标用）
        if (msg.kind === 'ssh' && target !== '' && !tab.label) {
          tab.label = target // 标签缺标题时（如旧缓存条目）用宿主回显的 target
          renderTabbar()
        }
        renderConnbar()
        refreshTabDot(sid)
        showTabOverlay(tab, '')
        sendResize(tab) // spawn/attach 就绪后补一次精确尺寸
        if (msg.persist === true) {
          // 持久标签（tmux）：字体加载后的收缩等会在重画后推开 scrollback，
          // 字体就绪后跑一次自愈（onResize 的切换/窗口抖动自愈见 createTerminal）
          const fontsReady = document.fonts !== undefined && document.fonts.ready !== undefined ? document.fonts.ready : Promise.resolve()
          Promise.race([fontsReady, new Promise((r) => setTimeout(r, 500))]).then(() => scheduleSettle(150))
        }
        syncEntryBadge() // 断线重连后徽标计数恢复
        // 就绪/重连后对齐状态条订阅（spawn 前的 statsOn 会被宿主按未知 sid 忽略）
        resubscribeStats(sid)
        // 「对 AI 不可见」的重连重报（0.30.0）：`hidden` 帧在连接断着时会被 sendFrame
        // 静默丢掉，而宿主会话在保活期内还活着——不重报就会出现「界面标着隐藏、宿主那边
        // 其实还开着」。**只重报 true，从不主动发 false**：隐藏状态宁可多留一会儿，
        // 也不能被另一个窗口或一次重连悄悄解掉（解除只走用户显式点菜单）。
        if (isHiddenFromAgentSpec(tab.spawnSpec)) sendFrame({ t: 'hidden', sid, hidden: true })
        persistTabs()
      }
    } else if (msg.t === 'hidden') {
      // 切换「对 AI 不可见」的回帧（0.30.0）：带的是宿主的**实际**结果，不是我们发出去的
      // 请求（agent 用 tty_open 开的会话会被宿主拒，回的是 hidden=false）。据此收敛本地
      // 规格——否则界面会显示一个宿主根本不认的状态，下次重连又被重报成 true。
      const tab = tabs.get(sid)
      if (tab !== undefined && tab.embedded !== true) {
        const actual = msg.hidden === true
        if (isHiddenFromAgentSpec(tab.spawnSpec) !== actual) {
          tab.spawnSpec = withHiddenFromAgent(tab.spawnSpec, actual)
          persistTabs()
          renderTabbar()
          syncTabOverflow()
        }
      }
    } else if (msg.t === 'sessions') {
      // agent 开关会话时宿主主动推的清单（0.20.0）：把 agent 开的会话建成可见标签。
      // 注意 waitFrame('sessions') 的拉取路径也走这里（重复采纳是幂等的，见
      // adoptAgentSessions 的 tabs.has 去重）。
      syncAgentTabs(msg.list)
    } else if (msg.t === 'data') {
      const tab = tabs.get(sid)
      if (tab !== undefined && tab.term !== null) {
        tab.term.write(String(msg.d ?? ''))
        flashDockActivity()
      }
    } else if (msg.t === 'exit') {
      const tab = tabs.get(sid)
      if (tab !== undefined) {
        tab.exited = true
        tab.live = false
        tab.stats = null // 会话结束：状态条数据作废（宿主侧采集器也随会话停）
        statsHistory.delete(sid)
        if (sid === activeSid) applyStatsBar()
        const code = msg.code !== null && msg.code !== undefined ? 'code=' + msg.code : ''
        const signal = msg.signal !== null && msg.signal !== undefined ? 'signal=' + msg.signal : ''
        // 退出码 / 信号留在标签上：顶部退出提示条要把它写进那一行（#7②）
        tab.exitDetail = [code, signal].filter(Boolean).join(' ')
        setTabStatus(sid, t('status.exitedWith', { detail: tab.exitDetail }), '')
        renderConnbar()
        refreshTabDot(sid)
        // #7①：退出态**不铺遮罩**（只读保留的输出要能读、能选中复制）。面板标签的退出态
        // 由顶部提示条表达；嵌入终端没有那条条，仍由遮罩承载「点击重新执行」。
        showTabOverlay(tab, '')
        applyExitBar()
        // 「⋯」的出现条件里有「面板里有已退出的标签」这一条（#7③），退出帧必须重算它——
        // 标签栏本身只更新了状态点（refreshTabDot），不会走到 renderTabbar 里的那次重算
        syncTabOverflow()
        syncEntryBadge() // 最小化时徽标计数同步减少
        refreshDockCount()
        persistTabs() // 已退出的标签不再持久化
      }
    } else if (msg.t === 'stats') {
      // 服务器状态条（0.17.0）：只存数据 + 重画；显隐由 applyStatsBar 统一裁决。
      // 整段兜底：一帧坏数据（旧版宿主/第三方实现/假数据）绝不能把 onmessage
      // 抛崩——那会连带后面所有 WS 帧（data/exit）一起失效。
      try {
        const tab = tabs.get(sid)
        if (tab !== undefined) {
          const stats = msg.stats
          /*
           * 结构不合法或一个可用字段都没有 → 按「无数据」处理（隐藏，而不是显示一排「无」）。
           *
           * 合并低频字段（`cpuCores` / `procs`）：宿主**不是每帧都带**它们（SSH 远端把 `ps`
           * 压到 5 拍一次），缺席要沿用上一帧，否则进程卡片每秒在「列表」与「暂无数据」
           * 之间翻一次（用户报的「一闪一闪」，2026-10-31）。合并后的对象存回 `tab.stats`，
           * 状态条与明细仪表盘读的是同一份，不必各留一份缓存。
           */
          tab.stats = hasUsableStats(stats) ? mergeOptionalStats(tab.stats, stats) : null
          tab.statsAt = Date.now()
          /*
           * 可选指标（温度 / Ping / Swap）按**会话**记一次「这台机器报过没有」（2026-11-01）：
           * macOS / Windows 本地没有温度传感器、本地会话没有网络对端、没配 swap 的机器没有交换
           * 分区——这些格子会永远是「无」，白占状态条的宽度（条上每个字符都是抢来的）。
           * 判据是「这个会话**曾经**报过」，不是「这一帧有没有」：传感器偶发读失败不该让格子每秒闪一下。
           */
          const seenItems = tab.seenItems ?? (tab.seenItems = {})
          if (statsNum(tab.stats, 'tempC') !== null) seenItems.tempC = true
          if (statsNum(tab.stats, 'pingMs') !== null) seenItems.ping = true
          if ((statsNum(tab.stats, 'swapTotal') ?? 0) > 0) seenItems.swap = true
          // 趋势线历史（极简模式）：坏帧也记一帧「缺口」，不补值——线断开比假装平滑诚实
          pushStatsHistory(sid, stats)
          if (sid === activeSid) applyStatsBar()
        }
      } catch (error) {
        console.warn('[dsh-tty] stats 帧处理失败（已忽略）: ' + (error instanceof Error ? error.message : String(error)))
      }
    } else if (msg.t === 'hint') {
      /*
       * AI 辅助（0.24.0）：宿主只在开关打开时推这帧，这里再判一次配置缓存——卡片刚关掉、
       * 帧还在路上时不该再摆出一枚点了会报 403 的徽标。
       */
      if (!assistEnabledCache) return
      if (msg.kind !== 'failure' || typeof sid !== 'string' || sid === '') return
      assistHints.set(sid, {
        exitCode: typeof msg.exitCode === 'number' ? msg.exitCode : null,
        at: typeof msg.at === 'number' ? msg.at : Date.now(),
        dismissed: false,
        busy: false,
        answer: null,
        command: '',
        error: null,
      })
      if (sid === activeSid) syncAssistBadge()
    } else if (msg.t === 'error') {
      setTabStatus(sid, t('status.error', { message: String(msg.m ?? '') }), 'error')
      if (typeof sid === 'string') {
        const tab = tabs.get(sid)
        if (tab !== undefined) {
          if (!tab.live) tab.errored = true // spawn/attach 失败：连接栏状态点转错误色
          renderConnbar()
          refreshTabDot(sid)
          showTabOverlay(tab, t('status.errored'), t('status.retryHint', { message: String(msg.m ?? '') }), 'error')
        }
      } else {
        showBodyOverlay(t('btn.clickRetry'))
      }
    }
  }
  socket.onclose = () => {
    connecting = false
    if (intentionalClose) return
    setPanelStatus(t('status.disconnectedReconnecting'), 'error')
    // 不再把未退出标签标记为 exited：会话在宿主保活，重连后 attach 恢复
    for (const tab of tabs.values()) {
      if (!tab.exited) showTabOverlay(tab, t('status.disconnected'), t('status.reconnecting'), 'info')
    }
    scheduleReconnect()
  }
  socket.onerror = () => {
    /* onclose 会跟随触发 */
  }
}

function showBodyOverlay(text) {
  if (bodyOverlayEl === null) return
  bodyOverlayEl.textContent = text
}

/**
 * 让终端面板**可见**：没有就创建，最小化中就恢复。
 *
 * 别把这里退回成 `if (modalEl === null) openModal()`：**最小化不是关闭**——`modalEl` 还在，
 * 于是内容会被加进一个隐藏的弹窗，消费方（dsh-docker 卡片上的「终端」按钮）看到的是
 * 「点了没反应」。`openModal()` 自己已经处理了「最小化中 → restoreModal()」，缺的只是有人叫它。
 * 实测复现：开一个 exec 标签 → 再开一个终端标签 → 最小化 → 再点 exec，毫无反应。
 */
function ensureModalVisible() {
  if (modalEl === null || minimized) openModal()
}

/**
 * 就地提权（免重启）用的能力名：与宿主侧 `CAP_PROXY_COMMAND.env` **必须一致**（宿主按它查表）。
 */
const ELEVATE_CAPABILITY = 'DSH_TTY_ALLOW_PROXY_COMMAND'

/**
 * 授权时刻 → 固定格式 `YYYY-MM-DD HH:mm:ss`（本地时区）。
 *
 * 刻意不用 `toLocaleString()`：它给 `2026/9/26 22:37:30` 这种斜杠 + 不补零的形状，既不好扫读、
 * 也跟宿主日志里的 ISO 时刻对不上（这两处迟早要被对着看）。
 *
 * 为什么 docker 有一份、这里又写一份：仓规硬规矩 1 明令**插件之间不许互相 import**（`kit` 是
 * 宿主半体库，入口 import 了 `node:*`），能在浏览器侧共享的通道只有宿主服务本身。所以这段
 * 十几行的纯格式化在两侧各留一份，而不是为此建共享包。
 */
function formatGrantedAt(seconds) {
  const date = new Date(Number(seconds) * 1000)
  if (Number.isNaN(date.getTime())) return String(seconds)
  const pad = (value) => String(value).padStart(2, '0')
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * 剪贴板能力探测（0.19.0）：`navigator.clipboard` 在非 secure context（如
 * `http://<局域网IP>:3080`）下是 undefined——直接取属性/调用会抛 TypeError
 * （localhost 自测发现不了）。当前只服务「AI 辅助」浮层里的「复制答案」，
 * 终端自己的复制 / 粘贴走 xterm 的浏览器原生通路（选中后 Cmd+C / Ctrl+Shift+C、
 * Cmd+V / Ctrl+V），面板头部不再提供这两个按钮。
 */
function clipboardAvailable() {
  return typeof navigator !== 'undefined' && navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function'
}

/** 复制一段文本（写剪贴板，失败落到隐藏 textarea + execCommand）。 */
async function copyTerminalText(text) {
  if (clipboardAvailable()) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      /* 权限被拒等：落到降级 */
    }
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  textarea.remove()
  if (!ok) setStatus(t('error.copyFailed'), 'error')
  return ok
}

function openModal() {
  if (modalEl !== null) {
    // 已在运行：最小化中则从悬浮条恢复，否则保持现状
    if (minimized) restoreModal()
    return
  }
  // 启动行为（0.40.0，issue #29）：这一次「打开面板」欠一次决策——afterSocketOpenInner
  // 恢复完标签、面板仍然空着时，按配置决定 local / ask / book（见 client-src/startup-intent.js）。
  // 只在这一处置位、决策一次即清：重连 / 恢复都不该重新触发它。
  startupPending = true
  ensureStyle()

  modalEl = document.createElement('div')
  modalEl.className = 'tt_modalBackdrop'
  modalEl.innerHTML =
    '<div class="tt_modal">' +
    // 两行头部：标签行（图标 + 标签区 + 状态 + 工具/窗口按钮）+ SSH 连接栏
    '<div class="tt_header">' +
    '<span class="tt_titleIcon">' + TERMINAL_ICON + '</span>' +
    // 标签区外壳（D89）：.tt_tabs 是 overflow-x:auto 的滚动容器，「+」只能在它**外面**
    // （挂进去就成了滚动内容，跟着标签一起滚走）；外壳则负责吃掉剩余宽度，于是标签不多时
    // 「+」还能紧贴最后一个标签，只有标签栏排满时才被顶到右端
    '<div class="tt_tabbar">' +
    '<div class="tt_tabs"></div>' +
    // 标签栏溢出时才出现的「⋯」标签列表入口（显隐由 syncTabOverflow 维护；
    // 注意 .tt_tabMore 的 display 是作者样式，必须自己写 [hidden] 兜底）。
    // 它排在「+」**前面**：紧挨标签区右缘——被裁掉的那些标签就在那一侧，
    // 而「+」是面板级动作，让它跟右边那排工具按钮待在一起。
    '<button type="button" class="tt_tabMore" hidden></button>' +
    '<button type="button" class="tt_tabAdd"></button>' +
    '</div>' +
    '<div class="tt_status"><span class="tt_statusDot"></span><span class="tt_statusText">' + t('status.initializing') + '</span></div>' +
    '<input class="tt_searchInput" style="display:' + SEARCH_CLOSED_DISPLAY + '" placeholder="' + t('placeholder.search') + '" />' +
    '<span class="tt_toolGroup">' +
    '<button class="tt_toolBtn tt_iconBtn" data-act="stats" title="' + t('stats.fullTitle') + '">' + ICON_STATS_FULL + '</button>' +
    '<button class="tt_toolBtn tt_iconBtn" data-act="search" title="' + t('btn.searchTitle') + '">' + ICON_SEARCH + '</button>' +
    '<button class="tt_toolBtn tt_iconBtn" data-act="clear" title="' + t('btn.clearTitle') + '">' + ICON_CLEAR + '</button>' +
    '</span>' +
    '<span class="tt_winGroup">' +
    '<button class="tt_min" title="' + t('btn.minimizeTitle') + '">' + ICON_MIN + '</button>' +
    '<button class="tt_close" title="' + t('btn.closePanelTitle') + '">' + ICON_CLOSE + '</button>' +
    '</span>' +
    '</div>' +
    // 连接栏：左侧连接状态，右侧 SFTP / 扩展按钮；本地终端时隐藏（renderConnbar 控制）
    '<div class="tt_connbar" data-hidden><div class="tt_connArea"><span class="tt_connDot"></span><span class="tt_connTarget tt_connTargetOpen" role="button" tabindex="0">—</span><span class="tt_connBadge"></span><span class="tt_connBadge tt_connJump"></span></div><div class="tt_connActions"></div></div>' +
    // 终端区与「右侧挂载位」并排：其他插件（如 dsh-docker）经 ttyPanel.mountPane
    // 把界面挂进 .tt_work，终端保持可见——这是从 SSH 连接栏打开容器面板的主路径
    '<div class="tt_work">' +
    // 状态条（0.17.0）与终端容器同级：绝对定位在 body 顶部，显隐只改 .tt_term 的
    // top 偏移——不能塞进 .tt_term 里，否则 FitAddon 会把条高算进行数
    '<div class="tt_body"><div class="tt_statsBar" hidden><div class="tt_statsScroll"></div><button type="button" class="tt_statsExpand" data-act="stats-expand" data-state="closed" aria-expanded="false" title="' + t('statsDash.open') + '" aria-label="' + t('statsDash.open') + '">' + ICON_STATS_EXPAND + '</button></div><div class="tt_exitBar" hidden></div><button type="button" class="tt_assistBadge" hidden><span class="tt_assistDot"></span><span class="tt_assistBadgeText"></span></button><div class="tt_overlay"></div></div>' +
    '</div>' +
    '</div>'
  document.body.appendChild(modalEl)

  statusChipEl = modalEl.querySelector('.tt_status')
  statusEl = modalEl.querySelector('.tt_statusText')
  statusDotEl = modalEl.querySelector('.tt_statusDot')
  tabbarEl = modalEl.querySelector('.tt_tabs')
  /*
   * 「+」新建按钮（D89）：**不能挂进 `.tt_tabs`**——那是个 overflow-x:auto 的横向滚动
   * 容器，挂进去它就成了滚动内容的一部分：标签一多就被推着走，甚至整颗滚出可视区
   * （想新建得先把标签栏滚到底）。它是滚动容器的兄弟，位置由外壳 `.tt_tabbar` 决定：
   * `.tt_tabs` 是 `flex: 0 1 auto`（不撑满），所以标签不多时「+」紧贴最后一个标签，
   * 只有标签栏排满时才被顶到标签区右端（那时它也必须**停在可视区内**）。
   * 这里接线一次即可——renderTabbar 每次重建的是标签，不再重建它。
   */
  const tabAddEl = modalEl.querySelector('.tt_tabAdd')
  if (tabAddEl !== null) {
    tabAddEl.title = t('btn.newTab')
    tabAddEl.innerHTML = ICON_PLUS
    tabAddEl.addEventListener('click', () => {
      openAddMenu(tabAddEl)
    })
  }
  /*
   * 传输按钮（0.41.0）：紧跟在「+」之后——面板级动作都住在这一侧，而标签区还在滚动
   * 容器里（见上一条）。没有任务时它自己 hidden，标签栏因此不会平白多一颗按钮。
   */
  const tabbarWrapEl = modalEl.querySelector('.tt_tabbar')
  if (tabbarWrapEl !== null) tabbarWrapEl.appendChild(transferCenter.entry)
  tabMoreEl = modalEl.querySelector('.tt_tabMore')
  if (tabMoreEl !== null) {
    tabMoreEl.innerHTML = ICON_MORE
    tabMoreEl.title = t('btn.tabList')
    tabMoreEl.addEventListener('click', () => {
      openTabListMenu(tabMoreEl)
    })
  }
  // 标签栏溢出（0.23.0）：滚动条已隐藏，改由两侧渐隐提示；滚轮纵向 delta 手动换轴
  tabbarEl.addEventListener('scroll', syncTabOverflow)
  tabbarEl.addEventListener('wheel', onTabbarWheel, { passive: false })
  // 批量关标签（0.29.0）：右键 = 以这个标签为参照（关闭其他 / 左侧 / 右侧），中键 = 直接关。
  // 监听挂在外壳上做委托：`.tt_tab` 是每次 renderTabbar 重建的
  tabbarEl.addEventListener('contextmenu', onTabbarContextMenu)
  tabbarEl.addEventListener('auxclick', onTabbarAuxClick)
  connbarEl = modalEl.querySelector('.tt_connbar')
  connDotEl = modalEl.querySelector('.tt_connDot')
  connTargetEl = modalEl.querySelector('.tt_connTarget')
  connBadgeEl = modalEl.querySelector('.tt_connBadge')
  connJumpBadgeEl = modalEl.querySelector('.tt_connJump')
  connActionsEl = modalEl.querySelector('.tt_connActions')
  // 左侧地址 = 「连接详情」的入口：鼠标点、键盘 Enter / 空格都能开（它是 role=button 的 span，
  // 不是真按钮——真按钮会带宿主的按钮内边距，撑变这枚输入框形状的胶囊）。
  const onConnTargetActivate = (event) => {
    if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return
    const tab = activeTab()
    if (tab === undefined) return
    event.preventDefault()
    openConnDetailPopover(connTargetEl, tab)
  }
  connTargetEl.addEventListener('click', onConnTargetActivate)
  connTargetEl.addEventListener('keydown', onConnTargetActivate)
  workEl = modalEl.querySelector('.tt_work')
  bodyEl = modalEl.querySelector('.tt_body')
  statsBarEl = modalEl.querySelector('.tt_statsBar')
  statsScrollEl = modalEl.querySelector('.tt_statsScroll')
  bindStatsScrollEvents(statsScrollEl)
  statsExpandEl = modalEl.querySelector('.tt_statsExpand')
  if (statsExpandEl !== null) statsExpandEl.addEventListener('click', onStatsExpandClick)
  statsToggleEl = modalEl.querySelector('[data-act=stats]')
  if (statsToggleEl !== null) statsToggleEl.addEventListener('click', onStatsToggleClick)
  exitBarEl = modalEl.querySelector('.tt_exitBar')
  exitBarRenderKey = ''
  // 新面板 = 新的（空的）状态条节点：上一份条目引用与数据签名一起作废，下次显示重建
  discardStatsItems()
  statsSubSid = null
  ensureStatsStaleTimer()
  bodyOverlayEl = modalEl.querySelector('.tt_body > .tt_overlay')
  /*
   * 失败徽标（0.24.0）：由 hint 帧点亮，点它才去问模型。节点每个面板一枚（不随标签走），
   * 显隐由 syncAssistBadge 按**活动标签**裁决。
   */
  assistBadgeEl = modalEl.querySelector('.tt_assistBadge')
  if (assistBadgeEl !== null) {
    assistBadgeEl.addEventListener('click', () => {
      if (assistBadgeEl !== null) openAssistMenu(assistBadgeEl)
    })
  }
  closeAssistMenu()
  syncAssistBadge()
  searchInputEl = modalEl.querySelector('.tt_searchInput')

  bodyOverlayEl.addEventListener('click', () => {
    bodyOverlayEl.textContent = ''
    connect()
  })
  const searchBtn = modalEl.querySelector('[data-act=search]')
  // 开合与按下态都在 setSearchOpen 里（它自己会聚焦，这里不再补一次）
  searchBtn.addEventListener('click', () => {
    toggleSearch()
  })
  searchInputEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      doSearch(event.shiftKey)
    } else if (event.key === 'Escape') {
      // 只收起搜索框：阻断冒泡，避免文档级 Esc 处理器把整个面板最小化
      event.stopPropagation()
      setSearchOpen(false)
    }
  })
  modalEl.querySelector('[data-act=clear]').addEventListener('click', () => {
    const tab = activeTab()
    if (tab !== undefined && tab.term !== null) tab.term.clear()
  })
  modalEl.querySelector('.tt_min').addEventListener('click', () => {
    minimizeModal()
  })
  // ✕ 是破坏性动作（结束全部会话）：有活会话时先问一句（issue #8），见 requestClosePanel
  modalEl.querySelector('.tt_close').addEventListener('click', () => {
    requestClosePanel()
  })
  // 点空白处 = 最小化而不是关闭：会话保活，随时从悬浮条恢复。
  // 确认层开着时不生效——那时用户面对的是一个待回答的问题，不该被顺手最小化掉。
  modalEl.addEventListener('mousedown', (event) => {
    if (confirmEl !== null) return
    if (event.target === modalEl) minimizeModal()
  })
  document.addEventListener('keydown', onModalKeydown)

  resizeObserver = new ResizeObserver(() => {
    if (minimized) return // display:none 下 fit 尺寸无意义，恢复时统一重算
    // 面板变窄/变矮时 dock 也要跟着收（否则会把终端挤到没有位置）
    applyDockGeometry()
    refitTerminal(activeTab())
    // 面板变窄会让标签栏从「不溢出」变成「溢出」（反之亦然）：渐隐与「⋯」入口都要重算。
    // 这条不能只挂在 scroll 上——宽度变化根本不产生 scroll 事件。
    syncTabOverflow()
  })
  resizeObserver.observe(bodyEl)

  // 首帧渲染：标签区的「+」要立即可见；连接栏按当前标签决定显隐
  renderTabbar()
  renderConnbar()

  // 连接可能已经因为嵌入终端而存在：复用它，并把面板自己的标签/恢复流程补上
  if (socket !== null && socket.readyState === WebSocket.OPEN) void afterSocketOpen()
  else connect()
}

/** 右下角悬浮条：展示会话数 / 连接状态，点击恢复窗口。 */
/** 悬浮条上的「运行中 / 总数」：关标签、会话退出、宿主推 agent 会话时都要跟着更新。 */
function refreshDockCount() {
  if (dockCountEl === null) return
  const running = [...tabs.values()].filter((tab) => !tab.exited).length
  dockCountEl.textContent = tabs.size > 0 ? '· ' + running + '/' + tabs.size : ''
}

function buildDock() {
  dockEl = document.createElement('div')
  dockEl.className = 'tt_dock'
  dockEl.title = t('btn.restoreDock')
  dockEl.innerHTML =
    '<span class="tt_dockTitle">' + TERMINAL_ICON + '<span>' + t('panel.title') + '</span><span class="tt_dockCount"></span></span>' +
    '<span class="tt_dockStatus"></span>' +
    '<span class="tt_dockDot"></span>' +
    '<button class="tt_dockClose" title="' + t('btn.closePanelTitle') + '">' + ICON_CLOSE_SM + '</button>'
  dockCountEl = dockEl.querySelector('.tt_dockCount')
  dockStatusEl = dockEl.querySelector('.tt_dockStatus')
  dockDotEl = dockEl.querySelector('.tt_dockDot')
  refreshDockCount()
  // 快照当前状态（此后 setStatus 会持续同步）
  if (statusEl !== null) dockStatusEl.textContent = statusEl.textContent
  if (statusDotEl !== null) dockDotEl.dataset.state = statusDotEl.dataset.state ?? ''
  dockEl.addEventListener('click', (event) => {
    if (event.target.closest('.tt_dockClose') !== null) {
      event.stopPropagation()
      requestClosePanel()
      return
    }
    restoreModal()
  })
  document.body.appendChild(dockEl)
}

/** 最小化：隐藏弹窗但保留 DOM / WebSocket / xterm 缓冲；状态合并进侧边栏入口。 */
function minimizeModal() {
  if (modalEl === null || minimized) return
  closeAddMenu()
  closeTabListMenu()
  closeAssistMenu()
  closeSshDialog()
  // SFTP 不关（0.19.0）：挂载位 pane 随面板显隐走（挂载位契约「面板最小化 /
  // 恢复跟着走，消费者不需要做任何事」），收起态的 SFTP 浮层藏起、恢复时放回
  // ——最小化只是想看别的窗口，不该把在途传输取消掉（远端留半截文件）
  minimized = true
  if (sftpDialogEl !== null) sftpDialogEl.style.display = 'none'
  // 收起面板也收起搜索框（开合与放大镜按下态一起走 setSearchOpen，别手动改 display）
  setSearchOpen(false)
  modalEl.dataset.minimized = ''
  // 最小化 = 没有可见终端：退订（宿主侧停表、关远端 exec channel），收起状态条，
  // 陈旧检测定时器一并停（0.19.0：此前只在 closeModal 停，最小化期间空转）
  stopStatsStaleTimer()
  syncStatsSubscription()
  applyStatsBar()
  if (document.querySelector('[data-dsh-tty-entry]') !== null) {
    syncEntryBadge()
  } else {
    // 兜底：侧边栏入口不在（被宿主卸载等）才用紧凑悬浮条
    buildDock()
    dockEl.classList.add('tt_dockCompact')
  }
}

/**
 * 最小化状态的唯一可见载体是侧边栏「终端」入口本身：
 * 入口右侧追加「运行中/总数」徽标与状态点，点击入口即恢复（openModal 已处理）。
 */
function syncEntryBadge() {
  const entry = document.querySelector('[data-dsh-tty-entry]')
  if (entry === null) return
  let badge = entry.querySelector('.tt_sidebarEntryBadge')
  if (!minimized) {
    if (badge !== null) badge.remove()
    delete entry.dataset.minimized
    entry.removeAttribute('title')
    return
  }
  if (badge === null) {
    badge = document.createElement('span')
    badge.className = 'tt_sidebarEntryBadge'
    badge.innerHTML = '<span class="tt_sidebarBadgeDot"></span><span class="tt_sidebarBadgeCount"></span>'
    entry.appendChild(badge)
  }
  // 入口的「已最小化」态（强调底色 + 显示徽标）靠这个属性驱动，别漏
  entry.dataset.minimized = ''
  entry.title = t('status.minimized')
  const running = [...tabs.values()].filter((tab) => !tab.exited).length
  // 一个标签都没有时（0.40.0 起 ask 模式可以停在空面板，见 startup-intent.js）不摆「0/0」：
  // 与悬浮条上那条同一条判据（见 refreshDockCount）
  badge.querySelector('.tt_sidebarBadgeCount').textContent = tabs.size > 0 ? running + '/' + tabs.size : ''
  const dot = badge.querySelector('.tt_sidebarBadgeDot')
  if (dot !== null && statusDotEl !== null) dot.dataset.state = statusDotEl.dataset.state ?? ''
}

/** 最小化期间有输出到达：脉冲提示（入口徽标状态点，兜底时为悬浮条状态点）。 */
function flashDockActivity() {
  if (!minimized) return
  const dot = document.querySelector('[data-dsh-tty-entry] .tt_sidebarBadgeDot') ?? dockDotEl
  if (dot === null) return
  dot.dataset.active = ''
  clearTimeout(dockActivityTimer)
  dockActivityTimer = setTimeout(() => {
    delete dot.dataset.active
  }, 900)
}

/** 从悬浮条恢复弹窗：重新 fit 并把精确尺寸同步给 PTY。 */
function restoreModal() {
  if (modalEl === null || !minimized) return
  minimized = false
  delete modalEl.dataset.minimized
  // 最小化期间被藏起的 SFTP 浮层放回（传输进度还在原界面里）
  if (sftpDialogEl !== null) sftpDialogEl.style.display = ''
  clearTimeout(dockActivityTimer)
  if (dockEl !== null) {
    dockEl.remove()
    dockEl = null
  }
  dockCountEl = null
  dockStatusEl = null
  dockDotEl = null
  syncEntryBadge()
  ensureStatsStaleTimer() // 与 minimizeModal 成对（0.19.0）：恢复时重新起陈旧检测
  syncStatsSubscription()
  applyStatsBar()
  // 退出提示条：最小化期间到达的 exit 帧 / agent 释放事件已经改过它的显隐（那时 fit 被
  // refitActiveTab 的 minimized 守卫跳过），这里恢复时补一次几何重算
  applyExitBar()
  const tab = activeTab()
  if (tab !== undefined && tab.fit !== undefined) {
    try {
      tab.fit.fit()
    } catch {
      /* 忽略 */
    }
    if (tab.spawned && !tab.exited) sendResize(tab)
  }
  if (tab !== undefined && tab.term !== null) tab.term.focus()
}

/**
 * 关面板前的守卫（D98 / issue #8）：✕ 与悬浮条 ✕ 的入口都走这里。
 *
 * 判据是「这一下会结束几条**活会话**」（纯模块 `close-guard.js`），不是「开了几个标签」：
 * 一条正在跑命令的会话也值得拦一下，而空面板 / 只剩只读保留时弹框纯属噪音。
 * 说「只是想收起」的出路写在确认文案里（点「—」最小化，会话保持运行）——这是用户
 * 真正需要的那个动作，比一句「确定吗」有用。
 */
function requestClosePanel() {
  const summary = closePanelSummary(tabs.values())
  if (!summary.confirm) {
    closeModal()
    return
  }
  // 悬浮条上的 ✕ 也能走到这里，而确认层长在面板卡片里（最小化时整卡片 display:none）：
  // 先把面板恢复出来，否则确认框打开在看不见的地方
  if (minimized) restoreModal()
  openCloseConfirm(summary)
}

/** 关掉确认层（不改面板状态）；焦点还给打开它的那颗按钮。 */
function closeCloseConfirm() {
  if (confirmEl === null) return
  confirmEl.remove()
  confirmEl = null
  const back = confirmReturnFocus
  confirmReturnFocus = null
  if (back !== null && typeof back.focus === 'function') {
    try {
      back.focus()
    } catch {
      /* 元素可能已经不在了 */
    }
  }
}

/**
 * 渲染确认层。挂在 `.tt_modal` 里（不是 backdrop）——这样点它不会命中
 * 「点空白处 = 最小化」那条 backdrop 处理器，也不会被 backdrop 的滚动/尺寸变化影响。
 *
 * 文案与「确定」的落点由 `spec` 给（0.29.0 起两处调用：关面板、批量关标签）——
 * 破坏性确认只留这一层，别长出第二套手感。
 */
function openConfirmCard(spec) {
  if (modalEl === null) return
  closeCloseConfirm()
  const card = modalEl.querySelector('.tt_modal')
  if (card === null) return
  const host = document.createElement('div')
  host.className = 'tt_confirmLayer'
  host.innerHTML =
    '<div class="tt_confirmCard" role="dialog" aria-modal="true">' +
    '<div class="tt_confirmTitle"></div>' +
    '<div class="tt_confirmText"></div>' +
    '<div class="tt_confirmHint"></div>' +
    '<div class="tt_confirmActions">' +
    '<button type="button" class="tt_toolBtn tt_confirmCancel"></button>' +
    // 第三颗按钮（可选）：这次的错点往往不是「结束」，而是「想收起来」——把它放到手边
    (spec.minimize === true ? '<button type="button" class="tt_toolBtn tt_confirmMin"></button>' : '') +
    '<button type="button" class="tt_toolBtn tt_btnDanger tt_confirmOk"></button>' +
    '</div>' +
    '</div>'
  host.querySelector('.tt_confirmTitle').textContent = spec.title
  host.querySelector('.tt_confirmText').textContent = spec.text
  host.querySelector('.tt_confirmHint').textContent = spec.hint
  const cancel = host.querySelector('.tt_confirmCancel')
  cancel.textContent = t('btn.cancel')
  cancel.addEventListener('click', () => closeCloseConfirm())
  if (spec.minimize === true) {
    /*
     * 「最小化」**只能接 `minimizeModal`**。接成 `closeModal` 就把这颗安全出路变成了
     * 破坏按钮（结束全部会话）——而它出现在这里，正是因为用户点 ✕ 时本来就分不清
     * ✕ 与「—」（issue #8）。preview 的 `close-confirm` 有一条断言专门钉这件事
     * （把落点改成 closeModal 即红）。
     * 普通 `tt_toolBtn`、不给 danger 配方：三颗按钮里只有「结束」是红的，
     * 一次点错的代价不该被视觉抹平。
     */
    const min = host.querySelector('.tt_confirmMin')
    min.textContent = t('btn.minimize')
    min.addEventListener('click', () => {
      closeCloseConfirm()
      minimizeModal()
    })
  }
  const ok = host.querySelector('.tt_confirmOk')
  ok.textContent = spec.okLabel
  ok.addEventListener('click', () => {
    closeCloseConfirm()
    spec.onOk()
  })
  /*
   * 点层内空白 = 取消（对话框的常规手感；也就多一条不按「取消」也能退出来的路）。
   * 判据是 `event.target === host`：点卡片任意位置都不算。
   *
   * 这一层**盖住整个视口**而不是只盖面板卡片——`.tt_modal` 是 static，绝对定位的包含块
   * 落在 `position:fixed` 的 `.tt_modalBackdrop` 上。这是我们要的：确认期间下面任何东西
   * （标签栏、✕、「—」、终端）都不该被点到。
   */
  host.addEventListener('mousedown', (event) => {
    if (event.target === host) closeCloseConfirm()
  })
  confirmReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  card.appendChild(host)
  confirmEl = host
  // 焦点落在「取消」上（不是破坏性那颗）：回车不该顺手结束所有会话
  try {
    cancel.focus()
  } catch {
    /* 忽略 */
  }
}

/** 关面板那条：文案与判据在 `close-guard.js`（D98），落点是把整个面板收掉。 */
function openCloseConfirm(summary) {
  openConfirmCard({
    title: t('confirm.closeTitle', { n: String(summary.live) }),
    text: summary.agentLive > 0
      ? t('confirm.closeTextAgent', { n: String(summary.live), agent: String(summary.agentLive) })
      : t('confirm.closeText', { n: String(summary.live) }),
    hint: t('confirm.closeHint'),
    okLabel: t('confirm.closeOk', { n: String(summary.live) }),
    onOk: closeModal,
    // 第三颗按钮（见 openConfirmCard）：这次错点的往往不是「结束」，而是「想收起来」
    minimize: true,
  })
}

function closeModal() {
  if (modalEl === null) return
  closeCloseConfirm()
  // 面板被收掉：先通知 pane 的消费者清理自己的界面（React root 等），再摘 DOM
  teardownDockPane(true)
  // 还有嵌入终端（如 dsh-docker 抽屉里的那个）在跑时：连接不能断，也不能标成
  // 主动关闭——否则重连停摆、别人的终端跟着黑掉
  const keepSocket = hasEmbedded()
  intentionalClose = !keepSocket
  minimized = false
  // 面板没了，这一次「打开 → 启动决策」的机会也作废（下次 openModal 会重新置位）
  startupPending = false
  closeAddMenu()
  closeTabListMenu()
  closeTabContextMenu()
  closeAssistMenu()
  closeConnbarMoreMenu()
  closeTunnelPopover()
  closeSshDialog()
  closeSftpDialog()
  clearTimeout(dockActivityTimer)
  clearTimeout(reconnectTimer)
  reconnectTimer = null
  reconnectDelay = 1000
  if (dockEl !== null) {
    dockEl.remove()
    dockEl = null
  }
  dockCountEl = null
  dockStatusEl = null
  dockDotEl = null
  syncEntryBadge()
  if (socket !== null) {
    for (const tab of tabs.values()) {
      // 只结束面板自己的会话；嵌入终端由调用方（抽屉关闭时）收尾
      if (!tab.exited && tab.embedded !== true) sendFrame({ t: 'kill', sid: tab.sid })
    }
    if (!keepSocket) {
      try {
        socket.close()
      } catch {
        /* 忽略 */
      }
      socket = null
    }
  }
  if (resizeObserver !== null) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  for (const [sid, tab] of [...tabs]) {
    if (tab.embedded === true) continue // 嵌入终端的 xterm 与 DOM 归挂载方管
    if (tab.term !== null) {
      try {
        tab.term.dispose()
      } catch {
        /* 忽略 */
      }
    }
    tabs.delete(sid)
  }
  /*
   * 跨窗口的持久规格一起作废（D109，0.40.0 真机发现：`persistence=tmux` 的 profile）。
   *
   * 关面板 = 上面逐个 kill 过、自己的会话**全部结束**，规格留着就是「已结束却还能恢复」。
   * 漏了这一句的形状：用户按 ✕（或关掉最后一个标签）→ 下次打开按 localStorage 里的规格
   * 把刚关掉的会话「恢复」回来——`startup=ask` / `book:` 永远轮不到，看起来像启动行为没生效。
   *
   * 只在 closeModal 里清：正常关标签走 `closeTab` 的 `persistTabs()`（规格按剩余标签重算），
   * 页面刷新/关闭**不经过这里**（那时会话在宿主保活，规格正是恢复的依据）。
   */
  syncPersistSpecStore([])
  activeSid = null
  // 胶囊归属一并清空：不变式是「statusSid ∈ {null, activeSid}」，
  // 只清 activeSid 会让它悬垂在一个已经关掉的标签上
  statusSid = null
  document.removeEventListener('keydown', onModalKeydown)
  modalEl.remove()
  modalEl = null
  workEl = null
  statusChipEl = null
  statusEl = null
  statusDotEl = null
  tabbarEl = null
  tabMoreEl = null
  connbarEl = null
  connDotEl = null
  connTargetEl = null
  connBadgeEl = null
  connJumpBadgeEl = null
  connActionsEl = null
  closeTunnelPopover()
  closeConnDetailPopover()
  closeConnbarMoreMenu()
  statsHistory.clear()
  forgetStatsDom()
  destroyStatsTip()
  statsToggleEl = null
  statsToggleMode = null
  stopStatsStaleTimer()
  statsBarEl = null
  discardStatsItems()
  statsSubSid = null
  exitBarEl = null
  exitBarRenderKey = ''
  bodyEl = null
  bodyOverlayEl = null
  searchInputEl = null
  tabCounter = 0
  // 主动关闭 = 结束全部会话：清掉持久化，下次打开从全新面板开始
  try {
    sessionStorage.removeItem(PERSIST_KEY)
  } catch {
    /* 忽略 */
  }
}

function onModalKeydown(event) {
  if (event.key === 'Escape' && modalEl !== null) {
    event.preventDefault()
    // Esc 优先关浮层（关面板确认 / SFTP 浏览 / SSH 对话框 /「+」菜单），再最小化（会话保活）；
    // ✕ 才真正关闭
    if (confirmEl !== null) {
      closeCloseConfirm()
      return
    }
    if (sftpDialogEl !== null) {
      closeSftpDialog()
      return
    }
    if (sshDialogEl !== null) {
      closeSshDialog()
      return
    }
    if (addMenuEl !== null) {
      closeAddMenu()
      return
    }
    minimizeModal()
  }
}

/* ================================ 侧边栏入口 ================================ */

// D108：入口的折叠 rail 覆盖挂在宿主的展开标记 data-sidebar-scrollport 上（不是框架的
// data-sidebar-collapsed——那个在点下收起的第一帧就变，而布局 150ms 后才落）。判据与真机实测
// 写在 client-src/tty.css 的那段注释里；这里落编号，改 CSS 的人才知道回哪查台账。

function sidebarRoot() {
  const column = document.querySelector('[data-pane="sidebar"], [class*="sidebarCol"]')
  if (column === null) return undefined
  return column.querySelector('[class*="logoRow"]')?.parentElement ?? column.firstElementChild
}

function newSessionButton(root) {
  const nested = root.querySelector('button[class*="newSession"]')
  if (nested !== null) return nested
  for (const child of root.children) {
    if (child.tagName === 'BUTTON') return child
  }
  return undefined
}

/**
 * kit 家族在宿主面板导航里的次序：小的在前。
 *
 * 四条入口由四个插件各挂各的、加载顺序不定，所以先后不能靠「谁先插」——按下表的值
 * 互相让位（见 `placeInPanelNav`）：今日值得读 < 全局搜索 < 终端 < 容器。
 */
const KIT_SIDEBAR_RANK = 30
const KIT_ENTRY = '[data-dsh-kit-sidebar-rank]'

/**
 * 宿主的面板导航：从宿主的**面板行**（`.panelRow`，类名带 hash 前缀，只能子串匹配）
 * 往上找它所在的 `nav`。
 *
 * 为什么不再挂顶层：入口原先插在侧栏 root 的直接子级（logo 行之后），于是四条入口顶在
 * 侧栏最上面、与宿主的「插件 / 插件市场 / …」分成两段。宿主把面板行渲染在侧栏滚动区里的
 * `nav` 中，**不是 root 的直接子元素**——这也正是 `hostRowReference` 当年栽的那一格。
 */
function panelNavOf(root, entry) {
  for (const row of root.querySelectorAll('[class*="panelRow"]')) {
    if (!(row instanceof HTMLElement)) continue
    if (row === entry || row.contains(entry)) continue
    if (row.matches(KIT_ENTRY) || row.querySelector(KIT_ENTRY) !== null) continue
    const nav = row.closest('nav')
    if (nav !== null && nav.contains(row)) return nav
  }
  return undefined
}

/**
 * 插进宿主面板导航：紧跟固定面板「插件」（宿主 `FIXED_PANEL_ID='plugins'`，order 0、
 * 永不折叠，所以它总是第一行）。同族按 rank 让位，加载顺序变了也不会颠倒；只在**位置
 * 不对**时才动 DOM（宿主重渲染后由 MutationObserver 叫回来，位置对就不做事，免得自激）。
 */
function placeInPanelNav(root, entry) {
  const nav = panelNavOf(root, entry)
  if (nav === undefined) return false
  const row = nav.querySelector('[class*="panelRow"]')
  if (row === null) return false
  const wrapper = row.closest('[class*="panelEntry"]')
  const anchor = wrapper !== null && wrapper.parentElement === nav ? wrapper : row
  if (anchor.parentElement !== nav) return false
  let after = anchor
  for (const node of nav.children) {
    if (!(node instanceof HTMLElement) || node === entry) continue
    if (!node.matches(KIT_ENTRY)) continue
    const rank = Number(node.getAttribute('data-dsh-kit-sidebar-rank'))
    if (Number.isFinite(rank) && rank < KIT_SIDEBAR_RANK) after = node
  }
  if (entry.parentElement !== nav || entry.previousElementSibling !== after) {
    nav.insertBefore(entry, after.nextSibling)
  }
  return true
}

function createSidebarEntry() {
  const entry = document.createElement('div')
  entry.dataset.dshTtyEntry = ''
  entry.dataset.dshKitSidebarRank = String(KIT_SIDEBAR_RANK)
  entry.className = 'tt_sidebarEntry'
  // 与宿主 .panelRow 对齐（0.34.0 可配）：属性在，CSS 才套对齐几何
  if (sidebarHostAlignCache) entry.dataset.hostAlign = '1'
  entry.setAttribute('role', 'button')
  entry.setAttribute('aria-label', t('panel.title'))
  // 键盘可达（0.19.0，WCAG 2.1.1）：纯键盘用户此前进不了面板
  entry.tabIndex = 0
  entry.innerHTML = '<span class="tt_sidebarEntryIcon">' + TERMINAL_ENTRY_ICON + '</span><span class="tt_sidebarEntryLabel">' + t('panel.title') + '</span>'
  entry.addEventListener('click', (event) => {
    event.preventDefault()
    openModal()
  })
  entry.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault()
      openModal()
    }
  })
  return entry
}

function placeSidebarEntry(root, entry) {
  if (placeInPanelNav(root, entry)) return true
  // 宿主没有面板导航（老版本 / 版式换过一轮）：退回顶层紧接 logo 行，入口不消失。
  const button = newSessionButton(root)
  if (button === undefined) return false
  if (entry.parentElement !== root) {
    const row = button.closest('[class*="logoRow"]')
    const base = row !== null && row.parentElement === root ? row : button
    const family = Array.from(root.children).filter((el) => el instanceof HTMLElement && el.matches('[data-dsh-global-search-entry], [data-dsh-rss-entry], [data-dsh-taskboard-entry], [data-dsh-ssh-entry], [data-dsh-tty-entry]'))
    if (family.length > 0) {
      const last = family[family.length - 1]
      root.insertBefore(entry, last.nextSibling)
    } else {
      root.insertBefore(entry, base.nextElementSibling)
    }
  }
  return true
}

function mountSidebarEntry() {
  ensureStyle() // 入口必须先于任何交互注入样式（首屏即带内边距/悬停效果）
  if (typeof document !== 'undefined' && document.querySelector('[data-dsh-tty-entry]') !== null) return () => {}
  const entry = createSidebarEntry()
  let root
  let placed = false

  const tryPlace = () => {
    if (root !== undefined && !root.isConnected) {
      rootObserver.disconnect()
      root = undefined
      placed = false
    }
    if (placed) {
      if (document.body.contains(entry)) return
      rootObserver.disconnect()
      root = undefined
      placed = false
    }
    root ??= sidebarRoot()
    if (root === undefined) return
    placed = placeSidebarEntry(root, entry)
    if (placed) {
      // 落位之后才有「同栏的宿主行」可量；属性与变量一起补（见 syncEntryHostAlign）
      syncEntryHostAlign(entry)
      rootObserver.observe(root, { childList: true, subtree: true })
    }
  }

  const waitObserver = new MutationObserver(() => {
    tryPlace()
  })
  waitObserver.observe(document.body, { childList: true, subtree: true })

  const rootObserver = new MutationObserver(() => {
    if (root === undefined || !root.isConnected) {
      placed = false
      tryPlace()
      return
    }
    // 位置也要复核：入口现在住在宿主的面板 `nav` 里，宿主重渲染可能把它挤到别处
    // （`root.contains` 仍为真，只看「还在不在」会漏掉被挪走那一档）。
    // `placeSidebarEntry` 只在位置不对时动 DOM，所以这里不会自己触发自己。
    placed = placeSidebarEntry(root, entry)
  })

  tryPlace()
  return () => {
    waitObserver.disconnect()
    rootObserver.disconnect()
    entry.remove()
  }
}

/* ================================ 注册 ================================ */

window.__ModuleLoader__.load({
  id: '@hyzyn/dsh-tty',
  factory: (require) => {
    const exports = {}
    // React 必须取自宿主（与 module loader 共享同一实例）；require 是加载器传入的
    // 参数（作用域内遮蔽全局），esbuild 不会把它打包进 bundle。
    const React = require('react')
    const { jsx, jsxs } = require('react/jsx-runtime')

// 与官方 GUI / 其他插件设置卡片一致的「V」形展开箭头（14×14，展开时旋转 180°）
const CHEVRON_PATH = 'M11.8486 5.5L11.4238 5.92383L8.69727 8.65137C8.44157 8.90706 8.21562 9.13382 8.01172 9.29785C7.79912 9.46883 7.55595 9.61756 7.25 9.66602C7.08435 9.69222 6.91565 9.69222 6.75 9.66602C6.44405 9.61756 6.20088 9.46883 5.98828 9.29785C5.78438 9.13382 5.55843 9.13382 5.30273 8.65137L2.57617 5.92383L2.15137 5.5L3 4.65137L3.42383 5.07617L6.15137 7.80273C6.42595 8.07732 6.59876 8.24849 6.74023 8.3623C6.87291 8.46904 6.92272 8.47813 6.9375 8.48047C6.97895 8.48703 7.02105 8.48703 7.0625 8.48047C7.07728 8.47813 7.12709 8.46904 7.25977 8.3623C7.40124 8.24849 7.57405 8.07732 7.84863 7.80273L10.5762 5.07617L11 4.65137L11.8486 5.5Z'

/**
 * 设置 → 插件 →「终端面板」卡片：读取/编辑 tty settings 命名空间。
 * 注意：React 必须取自 module loader 的 require（宿主 GUI 同一个 React 实例），
 * 不能把独立副本打进 bundle（hooks 依赖渲染器的 dispatcher）。
 */
function TtySettingsCard(props) {
  // DSH ≥0.1.6 的插件配置页把同一条目按 view 渲染两次：summary 一句话摘要、page 完整表单。
  // 旧版（≤0.1.5）的 settings.plugin.item 卡片不带 view，走原有可折叠卡片分支。
  const view = props && props.view
  const pageView = view === 'page'
  const [open, setOpen] = React.useState(pageView)
  const [form, setForm] = React.useState(null)
  const [loaded, setLoaded] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [message, setMessage] = React.useState({ kind: '', text: '' })
  /**
   * 就地提权面板（`null` = 收起）。形状：`{ phase: 'loading' | 'pending' | 'expired' | 'error',
   * command?, expiresAt?, error? }`。见 kit 的 elevation.ts。
   */
  const [elevation, setElevation] = React.useState(null)
  const [elevationNotice, setElevationNotice] = React.useState('')
  const [copied, setCopied] = React.useState(false)
  /** 倒计时用：每秒重渲一次（只在面板展开且有 expiresAt 时启用）。 */
  const [nowTick, setNowTick] = React.useState(Date.now())
  /** 表单镜像：提权成功后的自动保存要读**当前**表单（state 更新还没刷）。 */
  const formRef = React.useRef(null)
  /** 「上次保存/加载时的表单」序列化：授权到达时据此判断表单干不干净。 */
  const cleanPayloadRef = React.useRef(null)
  /** 已安装 shell 候选（/api/dsh-tty/shells，加载失败保持空 = 纯手输）。 */
  const [shellOptions, setShellOptions] = React.useState([])
  const [shellListOpen, setShellListOpen] = React.useState(false)
  /*
   * 模型候选目录（/api/dsh-tty/model-catalog）：**渠道 + 模型一张表**（groups = 按 provider 分组）。
   * 失败要与「目录是空的」分开记：前者要说「拿不到」（多半是宿主没重启），后者才叫「没有候选」。
   */
  const [modelCatalog, setModelCatalog] = React.useState({ groups: [], loading: false, failed: false })
  const [routeListOpen, setRouteListOpen] = React.useState(false)
  /** 候选浮层的锚点（定位用）；列表本身是 position:fixed，不进卡片布局。 */
  const routeInputRef = React.useRef(null)
  /** Shell 路径候选浮层的锚点（同上：列表 fixed，只是宽度与位置对齐这个输入框）。 */
  const shellInputRef = React.useRef(null)
  /** 候选请求的序号（见 loadModelCatalog）：迟到的响应不许覆盖新结果。 */
  const catalogSeqRef = React.useRef(0)

  /** 设置卡片分组小标题：字段多了以后靠它把卡片切成可扫读的几段。 */
  const sectionTitle = (text) => jsx('div', { className: 'tt_cardSection', children: text })

  const load = async () => {
    try {
      const res = await fetch('/api/dsh-tty/config', { cache: 'no-store' })
      const data = await res.json()
      if (data.ok && typeof data.config === 'object' && data.config !== null) {
        formRef.current = data.config
        cleanPayloadRef.current = JSON.stringify(toPayload(data.config))
        setForm(data.config)
        syncSshHostsCache(data.config) // 连接簿缓存与设置保持一致（「+」菜单共用）
      } else setMessage({ kind: 'error', text: String(data.error || t('error.configLoadFailed')) })
    } catch (error) {
      setMessage({ kind: 'error', text: String(error && error.message ? error.message : error) })
    }
  }
  const loadShellOptions = async () => {
    try {
      const res = await fetch('/api/dsh-tty/shells', { cache: 'no-store' })
      const data = await res.json()
      if (data.ok && Array.isArray(data.shells)) setShellOptions(data.shells)
    } catch {
      /* 网络失败：候选保持为空，输入框照常可用 */
    }
  }
  /*
   * 卡片里两张候选表（模型路由 / Shell 路径）的浮层定位。**必须**在 layout 阶段做：列表是
   * position:fixed，渲染完才知道多高、placePopover 要按高度决定往上翻还是往下放（同「+」菜单）。
   * 依赖里带上候选数据与筛选用到的表单值：它们会改变列表高度，不重定位就会飘。
   */
  const anchorCardList = (inputRef, selector) => {
    const input = inputRef.current
    const list = input === null || input.parentElement === null ? null : input.parentElement.querySelector(selector)
    if (input === null || list === null) return
    // 宽度对齐输入框（placePopover 要用宽度算左右夹取，所以先定宽再定位）
    list.style.width = String(Math.round(input.getBoundingClientRect().width)) + 'px'
    placePopover(list, input)
  }
  React.useLayoutEffect(() => {
    if (!routeListOpen && !shellListOpen) return undefined
    const place = () => {
      if (routeListOpen) anchorCardList(routeInputRef, '.tt_routeList')
      if (shellListOpen) anchorCardList(shellInputRef, '.tt_shellList')
    }
    place()
    // 卡片是可滚动的：滚动/改窗口时列表要跟着锚点走，不能钉在原地
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [routeListOpen, shellListOpen, modelCatalog.loading, modelCatalog.failed, modelCatalog.groups, shellOptions, form?.shell])

  /**
   * 取模型候选（**整张表一次拿回来**：宿主会并行问每个 provider）。
   *
   * 失败必须与「目录是空的」分开：宿主里没这条路由（多半是**没重启**）时，笼统说一句
   * 「没有候选」会把人引到「我配错了」上去——所以单记一个 failed，界面照实说「拿不到」。
   */
  const loadModelCatalog = async () => {
    // 序号守卫：连点两次时先发的那次可能后到，迟到的响应一律丢弃
    const seq = catalogSeqRef.current + 1
    catalogSeqRef.current = seq
    setModelCatalog((current) => ({ ...current, loading: true }))
    try {
      const res = await fetch('/api/dsh-tty/model-catalog', { cache: 'no-store' })
      const data = await res.json()
      if (data.ok === true && seq === catalogSeqRef.current) {
        setModelCatalog({ groups: Array.isArray(data.groups) ? data.groups : [], loading: false, failed: false })
        return
      }
    } catch {
      /* 落到下面的 failed：候选为空，但界面要说清楚是「拿不到」 */
    }
    if (seq !== catalogSeqRef.current) return
    setModelCatalog({ groups: [], loading: false, failed: true })
  }
  React.useEffect(() => {
    if (open && !loaded) {
      setLoaded(true)
      void load()
      void loadShellOptions()
      void loadModelCatalog()
    }
  }, [open])

  const set = (key, value) => setForm((current) => {
    const next = { ...(current || {}), [key]: value }
    formRef.current = next
    return next
  })
  /**
   * 表单 → 保存 payload。**也是「脏不脏」的比较口径**：只有这些键会被写进去，所以授权到达后的
   * 自动保存只在**干净**表单下做——保存是整表提交，脏表单里自动保存会静默写入用户没打算提交的编辑。
   * `save()` 与脏检查共用这一份，避免两处各拼一遍「要提交哪些键」（那正是漂的种子）。
   */
  /*
   * 快照里**不是配置项**的键（宿主会以「未知配置项」拒绝）：派生的授权状态、宿主平台、shell
   * 集成的可注入性。
   *
   * D91 起这张表是**否定清单**，其余键**默认提交**。原先写的是肯定清单（一个一个列要提交的
   * 键），代价就是**新增 volatile 字段必须记得回来补**——`assistEnabled` 正是这么漏的：宿主
   * 侧压根没收到它，卡片上「保存后又弹回去」。否定清单漏一个的后果是宿主**响亮地**报
   * 「未知配置项: X」，而不是静默丢掉一个字段。
   *
   * 但「响亮」只在**有人点保存**时才响亮：单测与 CI 都不拿整份快照回提交，所以漏登记的派生
   * 字段会让卡片**每一次保存**都 400 而闸门全绿（`shellIntegrationSupported` 就这么漏过一次）。
   * 现算的守卫在 `test/config-roundtrip.test.ts` 的「整份快照回提交必须 200」那条——它直接
   * 读本文件的这份清单，两边不可能各写一份。
   */
  const NON_CONFIG_KEYS = new Set(['toolsRegistered', 'platform', 'shellIntegrationSupported', 'allowProxyCommandGranted', 'allowProxyCommandGrantSource', 'allowProxyCommandGrantedAt', 'downloadDirResolved'])
  const toPayload = (source) => {
    const body = {}
    for (const [key, value] of Object.entries(source || {})) {
      if (NON_CONFIG_KEYS.has(key)) continue
      // 空串照常提交：`assistProvider` / `assistModel` 的**空串是「清空路由」这个真实意图**；
      // 而 shell / term / cwd 那一类由宿主侧丢弃空串（normalizePatch 里逐个判过），提交了也无害
      if (value === undefined) continue
      body[key] = value
    }
    body.sshHosts = Array.isArray(source?.sshHosts) ? source.sshHosts : []
    body.tunnels = Array.isArray(source?.tunnels) ? source.tunnels : []
    // sftpLimits：对象整体提交（宿主按字段校验；0 = 不限）
    if (source?.sftpLimits && typeof source.sftpLimits === 'object') {
      body.sftpLimits = {
        maxDownloadMb: Number(source.sftpLimits.maxDownloadMb) || 0,
        maxUploadMb: Number(source.sftpLimits.maxUploadMb) || 0,
        maxUploadFiles: Number(source.sftpLimits.maxUploadFiles) || 0,
      }
    }
    return body
  }
  formRef.current = form
  /** sftpLimits 单项更新（函数式合并，避免连续编辑覆盖）。 */
  const setSftpLimit = (key, value) => setForm((current) => ({
    ...(current || {}),
    sftpLimits: { ...((current?.sftpLimits) ?? {}), [key]: value },
  }))
  const [editing, setEditing] = React.useState(null)
  const [editForm, setEditForm] = React.useState(null)
  const [editError, setEditError] = React.useState('')
  /**
   * 编辑表单里的凭据引用候选（连接簿在用的 `env:` 名字 ∪ 凭据存储里的名字）：
   * 进入编辑时拉一次，与连接对话框的引用选择器**同一份候选**（见 credentialRefCandidates）。
   * `null` = 还没问到（这一行先不显形，免得先闪一下"零候选"再换成输入框）。
   */
  const [credNames, setCredNames] = React.useState(null)
  /** 引用选择器展开在哪一行（'' = 不收）；筛选框内容与「再点覆盖」的确认态跟着它走。 */
  const [credPicker, setCredPicker] = React.useState('')
  const [credFilter, setCredFilter] = React.useState('')
  const [credConfirm, setCredConfirm] = React.useState('')
  const credConfirmTimer = React.useRef(null)
  /** 「应用时存入凭据存储」：默认勾选（宿主提供 remote.credentials 时），与对话框同款默认。 */
  const [credRemember, setCredRemember] = React.useState(false)
  const [credStatus, setCredStatus] = React.useState({ text: '', kind: '' })
  const [credClearable, setCredClearable] = React.useState(false)
  /** 编辑表单里的试连结果（测的是**尚未应用**的填写，对话框「试连」同款）。 */
  const [editProbe, setEditProbe] = React.useState({ running: false, ok: false, text: '' })
  /** 连接簿条目「测试」状态：{ [name]: { running:boolean, ok?:boolean, text:string } }。 */
  const [probeStates, setProbeStates] = React.useState({})
  /** 隧道实时状态（卡片展开期间 2s 轮询 /api/dsh-tty/tunnels）。 */
  const [tunnelStatus, setTunnelStatus] = React.useState([])
  const [tunnelDraft, setTunnelDraft] = React.useState({ direction: 'local', localPort: '', remoteHost: '', remotePort: '', localTargetPort: '', bookName: '' })
  /**
   * 正在编辑的隧道**原始 name**（null = 新增模式）。
   *
   * 为什么定位用原始 name 而不是索引：隧道名由规则派生（`<bookName>-L<localPort>`），
   * 编辑端口就会换名字——拿新名字去列表里找是找不到的，必须按**进编辑时那个** name
   * 定位（连接簿条目的 startEditSshHost 同款做法，改名/改端口都安全）。
   */
  const [editingTunnel, setEditingTunnel] = React.useState(null)
  React.useEffect(() => {
    if (!open) return undefined
    let alive = true
    const poll = async () => {
      try {
        const res = await fetch('/api/dsh-tty/tunnels', { cache: 'no-store' })
        const data = await res.json()
        if (alive && data.ok && Array.isArray(data.tunnels)) setTunnelStatus(data.tunnels)
      } catch {
        /* 网络失败：保留上次状态 */
      }
    }
    void poll()
    const timer = setInterval(poll, 2000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [open])
  const setDraft = (key) => (event) => setTunnelDraft((current) => ({ ...(current || {}), [key]: event.target.value }))
  /** 直接按值写草稿（分段控件这类不是 input 事件的场景用）。 */
  const setDraftValue = (key, value) => setTunnelDraft((current) => ({ ...(current || {}), [key]: value }))
  const tunnelRule = (tunnel) => (tunnel?.direction === 'remote'
    ? t('meta.tunnelRemote', { host: tunnel.remoteHost || '127.0.0.1', port: String(tunnel.remotePort ?? 0), local: String(tunnel.localTargetPort ?? 0) })
    : t('meta.tunnelLocal', { local: String(tunnel?.localPort ?? 0), host: tunnel?.remoteHost ?? '?', port: String(tunnel?.remotePort ?? 0) }))
  const selectedBook = (form?.sshHosts ?? []).find((host) => host?.name === tunnelDraft?.bookName)
  /**
   * 立即提交当前隧道列表（写 settings → reconcile 热生效）；失败回滚提示。
   *
   * 返回 `{ ok, warnings }` 而不是布尔：宿主在 200 里带回**保存前端口探测**的结果
   * （tty D60 前半），调用方要据此在「已生效」与「生效了但端口有问题」之间选一条文案。
   * 探测**不拒绝保存**（那条路由是整表提交，拒了用户就什么都存不下去），所以
   * `ok: true` 与 `warnings.length > 0` 是会同时出现的——这正是要分开说的两种结果。
   */
  const pushTunnels = async (next) => {
    try {
      const res = await fetch('/api/dsh-tty/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tunnels: next }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) {
        setMessage({ kind: 'error', text: String(data.error || t('error.saveTunnelFailed')) })
        return { ok: false, warnings: [] }
      }
      const warnings = Array.isArray(data.warnings) ? data.warnings.map((w) => String(w)).filter((w) => w !== '') : []
      return { ok: true, warnings }
    } catch (error) {
      setMessage({ kind: 'error', text: String(error && error.message ? error.message : error) })
      return { ok: false, warnings: [] }
    }
  }
  /**
   * 隧道操作收尾的统一文案：有警告说警告（黄色），没有才说成功。
   *
   * 为什么警告要**顶掉**成功文案：端口被占时那条隧道会停在红色 error 且不重试，
   * 而「已生效」三个字会让人以为一切正常——两条消息同时出现只会让用户挑好听的那条看。
   */
  const reportTunnelResult = (result, okText) => {
    if (result.warnings.length > 0) {
      setMessage({ kind: 'warn', text: result.warnings.join(' ') })
      return
    }
    setMessage({ kind: 'ok', text: okText })
  }
  /** 添加隧道（append 进 form.tunnels 并立即生效；重名自动加后缀）。 */
  /**
   * 从表单草稿拼出一条隧道规格（**新增与编辑共用**，实现在 client-src/tunnel-edit.js）。
   * 校验与命名规则只有那一份——各写一份必然漂（"新增能过、编辑过不了"）。
   */
  const buildTunnelFromDraft = () => buildTunnelSpec(tunnelDraft, (Array.isArray(form?.sshHosts) ? form.sshHosts : []).map((h) => h?.name), t)

  /** 进入隧道编辑：把该条回填到下方表单（编辑态按原始 name 定位）。 */
  const startEditTunnel = (tunnel) => {
    setMessage({ kind: '', text: '' })
    setEditingTunnel(String(tunnel?.name ?? ''))
    setTunnelDraft({
      direction: tunnel?.direction === 'remote' ? 'remote' : 'local',
      bookName: String(tunnel?.bookName ?? ''),
      localPort: tunnel?.localPort ? String(tunnel.localPort) : '',
      remoteHost: String(tunnel?.remoteHost ?? ''),
      remotePort: tunnel?.remotePort ? String(tunnel.remotePort) : '',
      localTargetPort: tunnel?.localTargetPort ? String(tunnel.localTargetPort) : '',
    })
  }
  const cancelEditTunnel = () => {
    setEditingTunnel(null)
    setMessage({ kind: '', text: '' })
    setTunnelDraft((current) => ({ ...(current || {}), localPort: '', remoteHost: '', remotePort: '', localTargetPort: '' }))
  }

  const addTunnel = () => {
    setMessage({ kind: '', text: '' })
    const built = buildTunnelFromDraft()
    if (!built.ok) {
      setMessage({ kind: 'error', text: built.error })
      return
    }
    const tunnel = built.tunnel
    const list = Array.isArray(form?.tunnels) ? form.tunnels : []
    // 名字冲突改为**提示**而不是静默加 `-2`（D56）：自动后缀会凭空多出一条同名不同尾的
    // 隧道，用户以为在改/加同一条，实际得到两条，排查时极难看出。
    if (tunnelNameClash(list, tunnel.name) !== undefined) {
      setMessage({ kind: 'error', text: t('error.tunnelNameTaken', { name: tunnel.name }) })
      return
    }
    const next = [...list, tunnel]
    setForm((current) => ({ ...(current || {}), tunnels: next }))
    setTunnelDraft((current) => ({ ...(current || {}), localPort: '', remoteHost: '', remotePort: '', localTargetPort: '' }))
    void pushTunnels(next).then((result) => {
      if (result.ok) reportTunnelResult(result, t('msg.tunnelApplied', { name: tunnel.name }))
    })
  }

  /** 保存编辑：按**原始 name** 定位替换（名字/端口可能已变），失败回滚。 */
  const saveTunnelEdit = () => {
    if (editingTunnel === null) return
    setMessage({ kind: '', text: '' })
    const built = buildTunnelFromDraft()
    if (!built.ok) {
      setMessage({ kind: 'error', text: built.error })
      return
    }
    const before = Array.isArray(form?.tunnels) ? form.tunnels : []
    const applied = applyTunnelEdit(before, editingTunnel, built.tunnel, t)
    if (!applied.ok) {
      // 那条已不存在（另一个窗口删了）：退出编辑模式，别让表单留着一份改不动的草稿
      if (applied.reason === 'missing') setEditingTunnel(null)
      setMessage({ kind: 'error', text: applied.error })
      return
    }
    const next = applied.tunnels
    setForm((current) => ({ ...(current || {}), tunnels: next }))
    void pushTunnels(next).then((result) => {
      if (result.ok !== true) {
        setForm((current) => ({ ...(current || {}), tunnels: before }))
        return
      }
      setEditingTunnel(null)
      setTunnelDraft((current) => ({ ...(current || {}), localPort: '', remoteHost: '', remotePort: '', localTargetPort: '' }))
      reportTunnelResult(result, t('msg.tunnelUpdated', { name: built.tunnel.name }))
    })
  }
  /**
   * 提交隧道列表（乐观更新 → 失败回滚）。
   *
   * 回滚是必须的：宿主校验会拒（重名 / 连接簿条目不存在 / 端口非法），拒绝后
   * 如果只弹一条错误、表单却停在「改过的样子」，用户以为已生效——列表与真实
   * 配置就此不一致（而卡片上的勾选/行是唯一能看出的地方）。回滚到提交前的
   * 快照，让界面重新等于真相。
   */
  const commitTunnels = (next, before) => {
    setForm((current) => ({ ...(current || {}), tunnels: next }))
    void pushTunnels(next).then((result) => {
      if (result.ok !== true) {
        setForm((current) => ({ ...(current || {}), tunnels: before }))
        return
      }
      // 删除 / 勾选启停这两条路原先什么都不说（改的是列表里看得见的东西）；一旦宿主报了
      // 端口问题就必须说——**删除**一条撞端口的隧道正是把警告消掉的动作，此时沉默会让
      // 用户以为问题还在，而**启用**一条撞端口的隧道正是警告的来源。
      if (result.warnings.length > 0) setMessage({ kind: 'warn', text: result.warnings.join(' ') })
    })
  }
  const removeTunnel = (name) => {
    const before = Array.isArray(form?.tunnels) ? form.tunnels : []
    // 删掉的正是正在编辑的那条：一并退出编辑态，否则表单留着一条已不存在的隧道的草稿，
    // 点「保存」只会得到「已不存在」的错误（或更糟——被当成新增提交出去）
    if (editingTunnel !== null && String(name ?? '') === editingTunnel) {
      setEditingTunnel(null)
      setTunnelDraft((current) => ({ ...(current || {}), localPort: '', remoteHost: '', remotePort: '', localTargetPort: '' }))
    }
    commitTunnels(before.filter((tunnel) => tunnel?.name !== name), before)
  }
  const toggleTunnelEnabled = (name, checked) => {
    const before = Array.isArray(form?.tunnels) ? form.tunnels : []
    commitTunnels(before.map((tunnel) => (tunnel?.name === name ? { ...tunnel, enabled: checked } : tunnel)), before)
  }
  /** 进入编辑：复制条目到表单（按原始 name 定位，改名也安全）。 */
  const startEditSshHost = (host) => {
    setEditing(host?.name ?? null)
    setEditError('')
    setEditProbe({ running: false, ok: false, text: '' })
    setCredPicker('')
    setCredFilter('')
    disarmCredConfirm()
    // 默认勾选与对话框一致：宿主提供了凭据服务才勾得上（缺位由 refreshCredStatus 拨回）
    setCredRemember(credentialsRemote !== null)
    setEditForm({
      name: host?.name ?? '',
      host: host?.host ?? '',
      port: String(host?.port ?? 22),
      username: host?.username ?? '',
      auth: host?.auth === 'key' || host?.auth === 'password' ? host.auth : 'agent',
      keyPath: host?.keyPath ?? '',
      passphrase: host?.passphrase ?? '',
      password: host?.password ?? '',
      agentForward: host?.agentForward === true,
      hostKeyAlias: host?.hostKeyAlias ?? '',
      // persist 必须一起带出来：否则在设置里编辑一条 tmux 托管条目会**静默丢掉**持久化开关。
      // 没写过这个字段的条目（如 ~/.ssh/config 导入的）默认跟随全局开关注：`!== false` 就是
      // "显式取消过才算取消"，与「+」菜单的判定一致。
      persist: host?.persist !== false,
    })
    // 候选与状态都是异步问宿主：进来先问一次，不阻塞表单渲染
    void credentialRefCandidates().then((names) => setCredNames(names))
    void refreshCredStatus(host?.password ?? '')
  }
  const cancelEditSshHost = () => {
    setEditing(null)
    setEditForm(null)
    setEditError('')
    setEditProbe({ running: false, ok: false, text: '' })
    setCredPicker('')
    setCredFilter('')
    disarmCredConfirm()
  }
  /**
   * 应用编辑：按原始 name 替换条目（支持改名）；只改本地表单，随「保存」写入。
   *
   * 与对话框的「保存修改」走**同一条凭据路径**：勾了「应用时存入凭据存储」且密码还是明文时，
   * 先写进官方凭据存储、字段里换成 `env:NAME`，写失败就中止应用并把官方原文显示出来
   * （绝不偷偷退回明文）。**边界**：值先落存储、配置要等卡片「保存」才引用它——若此后放弃保存，
   * 存储里会留下一个尚未被引用的名字（引用选择器里可见、可清）。
   */
  const applyEditSshHost = async () => {
    if (editForm === null) return
    const name = editForm.name.trim()
    const hostAddr = editForm.host.trim()
    const username = editForm.username.trim()
    if (name === '' || hostAddr === '' || username === '') {
      setEditError(t('error.nameHostUserRequired'))
      return
    }
    let port = Number(editForm.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) port = 22
    if ((form?.sshHosts ?? []).some((h) => h?.name === name && name !== editing)) {
      setEditError(t('error.bookNameTaken', { name }))
      return
    }
    if (editForm.auth === 'key' && editForm.keyPath.trim() === '') {
      setEditError(t('error.keyPathRequired'))
      return
    }
    setEditError('')
    let password = editForm.password
    if (editForm.auth === 'password') {
      const stored = await storeCredentialIfRequested(credRemember, editForm.password, hostAddr, port, username, 'PASSWORD')
      if (stored.error !== undefined) {
        setEditError(stored.error)
        return
      }
      if (stored.value !== undefined) password = stored.value
    }
    setForm((current) => ({
      ...(current || {}),
      sshHosts: (Array.isArray(current?.sshHosts) ? current.sshHosts : []).map((h) => h?.name === editing
        ? {
            name,
            host: hostAddr,
            port,
            username,
            auth: editForm.auth,
            keyPath: editForm.keyPath.trim(),
            passphrase: editForm.passphrase,
            password,
            agentForward: editForm.agentForward,
            hostKeyAlias: String(editForm.hostKeyAlias ?? '').trim(),
            persist: editForm.persist === true,
          }
        : h),
    }))
    setProbeStates((current) => {
      const next = { ...current }
      delete next[name]
      if (editing !== name) delete next[editing]
      return next
    })
    setEditing(null)
    setEditForm(null)
    setEditProbe({ running: false, ok: false, text: '' })
    setMessage({ kind: 'ok', text: t('msg.hostEdited', { name }) })
  }
  /** 删除连接簿条目（随「保存」一并提交）。 */
  const removeSshHost = (name) => {
    if (editing === name) cancelEditSshHost()
    setProbeStates((current) => {
      const next = { ...current }
      delete next[name]
      return next
    })
    setForm((current) => ({
      ...(current || {}),
      sshHosts: (Array.isArray(current?.sshHosts) ? current.sshHosts : []).filter((host) => host?.name !== name),
    }))
  }
  /** 测试连接簿条目：展开成内联 spec 走 /api/dsh-tty/probe（bookRecord=完整 TOFU）。 */
  const testSshHost = async (host) => {
    const name = host?.name ?? ''
    if (name === '') return
    const spec = {
      host: host?.host ?? '',
      port: Number(host?.port) || 22,
      username: host?.username ?? '',
      auth: host?.auth === 'key' || host?.auth === 'password' ? host.auth : 'agent',
      keyPath: host?.keyPath ?? '',
      passphrase: host?.passphrase ?? '',
      password: host?.password ?? '',
      agentForward: host?.agentForward === true,
      hostKeyAlias: typeof host?.hostKeyAlias === 'string' ? host.hostKeyAlias : '',
    }
    setProbeStates((current) => ({ ...current, [name]: { running: true, text: t('msg.probing') } }))
    const out = await probeSshFetch(spec, true)
    setProbeStates((current) => {
      const prev = current[name] || {}
      if (out.result) {
        const ok = out.result.auth?.ok === true
        return { ...current, [name]: { running: false, ok, text: probeSummary(out.result) } }
      }
      return { ...current, [name]: { running: false, ok: false, text: t('error.probeFailed', { detail: String(out.error || t('error.unknown')) }) } }
    })
  }
  /** 立即删除一条 TOFU 主机指纹记录（指纹变更且确认安全后，删掉即可重连）。 */
  const removeHostKey = async (record) => {
    const next = (Array.isArray(form?.hostKeys) ? form.hostKeys : []).filter(
      (hk) => !(hk?.host === record?.host && Number(hk?.port) === Number(record?.port)),
    )
    setForm((current) => ({ ...(current || {}), hostKeys: next }))
    try {
      const res = await fetch('/api/dsh-tty/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hostKeys: next }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) setMessage({ kind: 'error', text: String(data.error || t('error.hostKeyDeleteFailed')) })
      else setMessage({ kind: 'ok', text: t('msg.hostKeyDeleted') })
    } catch (error) {
      setMessage({ kind: 'error', text: String(error && error.message ? error.message : error) })
    }
  }
  /** 从 ~/.ssh/config 导入连接簿候选：同名跳过，随「保存」写入（新增不落盘）。 */
  const importSshConfig = async () => {
    setMessage({ kind: '', text: '' })
    try {
      const res = await fetch('/api/dsh-tty/ssh-config', { cache: 'no-store' })
      const data = await res.json()
      if (!data.ok) {
        setMessage({ kind: 'error', text: String(data.error || t('error.sshConfigReadFailed')) })
        return
      }
      const candidates = Array.isArray(data.entries) ? data.entries : []
      const merged = [...(Array.isArray(form?.sshHosts) ? form.sshHosts : [])]
      const existing = new Set(merged.map((host) => host?.name))
      let added = 0
      let skipped = 0
      for (const candidate of candidates) {
        if (candidate === null || typeof candidate !== 'object' || typeof candidate.name !== 'string') continue
        if (existing.has(candidate.name)) {
          skipped += 1
          continue
        }
        existing.add(candidate.name)
        merged.push({
          name: candidate.name,
          host: String(candidate.host ?? candidate.name),
          port: Number(candidate.port) || 22,
          username: String(candidate.username ?? ''),
          auth: candidate.auth === 'key' ? 'key' : 'agent',
          keyPath: String(candidate.keyPath ?? ''),
          passphrase: '',
          password: '',
          agentForward: false,
          hostKeyAlias: typeof candidate.hostKeyAlias === 'string' ? candidate.hostKeyAlias : '',
        })
        added += 1
      }
      setForm((current) => ({ ...(current || {}), sshHosts: merged }))
      /*
       * 丢弃要有信号（项目级 ROADMAP 第 2 项）。两类分开报：
       *   - `proxy`：用了 ProxyJump 但**解析不出跳板机**（别名缺失 / 别名自己还要跳板机）；
       *   - `proxyCommand`：只配了 ProxyCommand —— 它是「本机执行命令」那一档，导入**永不**
       *     自动带入，所以这里不能与上一类混成一句话（一句「依赖跳板机」会让人以为配了就行）。
       */
      const proxyNames = Array.isArray(data.proxy) ? data.proxy.filter((name) => typeof name === 'string') : []
      const proxyCount = Number.isInteger(data.proxyCount) ? data.proxyCount : proxyNames.length
      const proxyCommandNames = Array.isArray(data.proxyCommand) ? data.proxyCommand.filter((name) => typeof name === 'string') : []
      const proxyCommandCount = Number.isInteger(data.proxyCommandCount) ? data.proxyCommandCount : proxyCommandNames.length
      const others = Number.isInteger(data.skippedOther) ? data.skippedOther : 0
      const overflow = Number.isInteger(data.droppedOverflow) ? data.droppedOverflow : 0
      const extras = []
      if (proxyCount > 0) extras.push(t('msg.proxySkipped', { count: proxyCount, names: proxyNames.slice(0, 5).join(t('list.separator')) + (proxyCount > 5 ? t('meta.etc') : '') }))
      if (proxyCommandCount > 0) extras.push(t('msg.proxyCommandSkipped', { count: proxyCommandCount, names: proxyCommandNames.slice(0, 5).join(t('list.separator')) + (proxyCommandCount > 5 ? t('meta.etc') : '') }))
      if (others > 0) extras.push(t('msg.skippedNotConcrete', { count: others }))
      if (overflow > 0) extras.push(t('msg.importOverflow', { count: overflow }))
      const tail = extras.length > 0 ? t('list.separatorFull') + extras.join(t('list.separatorFull')) : ''
      if (added === 0) {
        const base = skipped > 0 ? t('msg.noNewEntries', { count: skipped }) : t('msg.noImportableHosts')
        setMessage({ kind: extras.length > 0 ? 'error' : 'ok', text: base + tail })
      } else {
        setMessage({ kind: extras.length > 0 ? 'error' : 'ok', text: t('msg.importedHosts', { added, skipped }) + tail })
      }
    } catch (error) {
      setMessage({ kind: 'error', text: String(error && error.message ? error.message : error) })
    }
  }
  /** 一条 hostKeys 记录的指纹集合（0.19.0 起一机多指纹；旧版单 fingerprint 字段兼容读取）。 */
  const hostKeyFingerprints = (record) => {
    if (record === null || typeof record !== 'object') return []
    if (Array.isArray(record.fingerprints)) return record.fingerprints.filter((fp) => typeof fp === 'string' && fp !== '')
    return typeof record.fingerprint === 'string' && record.fingerprint !== '' ? [record.fingerprint] : []
  }
  /** 从 ~/.ssh/known_hosts 导入指纹（TOFU 预填充）：立即 POST；同 host:port 并入已有记录的指纹集合，已存在同指纹跳过。 */
  const importKnownHosts = async () => {
    setMessage({ kind: '', text: '' })
    try {
      const res = await fetch('/api/dsh-tty/known-hosts', { cache: 'no-store' })
      const data = await res.json()
      if (!data.ok) {
        setMessage({ kind: 'error', text: String(data.error || t('error.knownHostsReadFailed')) })
        return
      }
      const incoming = Array.isArray(data.entries) ? data.entries : []
      const merged = [...(Array.isArray(form?.hostKeys) ? form.hostKeys : [])]
      const byKey = new Map()
      for (const record of merged) {
        if (record === null || typeof record !== 'object') continue
        byKey.set(String(record.host ?? '') + ':' + String(record.port ?? 22), { record, fps: new Set(hostKeyFingerprints(record)) })
      }
      let added = 0
      let skipped = 0
      for (const record of incoming) {
        if (record === null || typeof record !== 'object' || typeof record.host !== 'string') continue
        const fps = Array.isArray(record.fingerprints) ? record.fingerprints.filter((fp) => typeof fp === 'string' && fp !== '') : []
        if (typeof record.fingerprint === 'string' && record.fingerprint !== '') fps.push(record.fingerprint)
        if (fps.length === 0) continue
        const key = record.host + ':' + String(record.port ?? 22)
        const entry = byKey.get(key)
        if (entry !== undefined) {
          let mergedAny = false
          for (const fp of fps) {
            if (entry.fps.has(fp) || entry.fps.size >= 8) continue
            entry.fps.add(fp)
            mergedAny = true
          }
          if (!mergedAny) {
            skipped += 1
            continue
          }
          delete entry.record.fingerprint // 规范化为多指纹形态
          entry.record.fingerprints = [...entry.fps]
          added += 1
          continue
        }
        const created = { host: record.host, port: Number(record.port) || 22, fingerprints: [...new Set(fps)].slice(0, 8) }
        byKey.set(key, { record: created, fps: new Set(created.fingerprints) })
        merged.push(created)
        added += 1
      }
      if (added === 0) {
        setMessage({ kind: 'ok', text: skipped > 0 ? t('msg.noNewFingerprints', { count: skipped }) : t('msg.noImportableKnownHosts') })
        return
      }
      setForm((current) => ({ ...(current || {}), hostKeys: merged }))
      try {
        const saveRes = await fetch('/api/dsh-tty/config', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ hostKeys: merged }),
        })
        const saveData = await saveRes.json().catch(() => ({}))
        if (!saveRes.ok || !saveData.ok) {
          setMessage({ kind: 'error', text: String(saveData.error || t('error.saveHostKeysFailed')) })
          return
        }
        setMessage({ kind: 'ok', text: t('msg.importedFingerprints', { added, skipped }) + (data.truncated === true ? t('hint.knownHostsTruncated') : '') })
      } catch (error) {
        setMessage({ kind: 'error', text: String(error && error.message ? error.message : error) })
      }
    } catch (error) {
      setMessage({ kind: 'error', text: String(error && error.message ? error.message : error) })
    }
  }
  /**
   * 保存配置。`source` 显式传表单快照的场景是**提权成功后的自动保存**：那一拍 state 还没刷，
   * 读 `form` 会写进改之前的值（与 docker 同一条理由）。
   */
  const save = async (source) => {
    const snapshot = source ?? formRef.current ?? form
    setSaving(true)
    setMessage({ kind: '', text: '' })
    // 只提交配置项：快照里的 toolsRegistered 等非配置键会被宿主 normalizePatch 拒绝
    const body = toPayload(snapshot)
    try {
      const res = await fetch('/api/dsh-tty/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) setMessage({ kind: 'error', text: String(data.error || t('error.saveFailed')) })
      else {
        setMessage({ kind: 'ok', text: t('msg.saved') })
        // 保存成功 = 新的干净基线（授权到达后的自动保存据此判定表单干不干净）
        cleanPayloadRef.current = JSON.stringify(body)
        if (data.config) {
          formRef.current = data.config
          setForm(data.config)
          syncSshHostsCache(data.config)
        }
      }
    } catch (error) {
      setMessage({ kind: 'error', text: String(error && error.message ? error.message : error) })
    }
    setSaving(false)
  }

  /* ---------------- 就地提权（免重启） ---------------- */

  /** 提权端点前缀（三条子路由**全 POST**，见宿主侧 MUTATION_SUBROUTES）。 */
  const elevateUrl = (sub) => '/api/dsh-tty/elevate' + sub

  /** 只刷新与授权有关的只读字段（**不动**用户正在编辑的字段）。 */
  const refreshGrantState = async () => {
    try {
      const res = await fetch('/api/dsh-tty/config', { cache: 'no-store' })
      const data = await res.json()
      const config = data && typeof data.config === 'object' && data.config !== null ? data.config : null
      if (config === null) return
      setForm((current) => {
        if (current === null) return current
        const next = {
          ...current,
          allowProxyCommandGranted: config.allowProxyCommandGranted === true,
          allowProxyCommandGrantSource: config.allowProxyCommandGrantSource ?? null,
          allowProxyCommandGrantedAt: Number.isFinite(config.allowProxyCommandGrantedAt) ? config.allowProxyCommandGrantedAt : null,
        }
        formRef.current = next
        return next
      })
    } catch {
      /* 刷新失败静默：卡片本身照旧可用，下一次加载会同步 */
    }
  }

  /**
   * 授权到达：把开关写进表单、刷新授权状态，并在「表单本来是干净的」时顺手保存。
   *
   * 自动保存只在干净表单下做：保存是整表提交，脏表单里自动保存会把用户没打算提交的编辑一起
   * 写进去。脏的时候只把开关置上并提示「点保存生效」——不替用户做决定。
   */
  const finishElevation = async () => {
    setElevation(null)
    setCopied(false)
    const current = formRef.current || {}
    const clean = cleanPayloadRef.current !== null && JSON.stringify(toPayload(current)) === cleanPayloadRef.current
    const next = { ...current, allowProxyCommand: true }
    formRef.current = next
    setForm(next)
    await refreshGrantState()
    if (clean) {
      await save(next)
      setElevationNotice(t('elev.granted'))
    } else {
      setElevationNotice(t('elev.grantedNeedSave'))
    }
  }

  /** 发起一次就地提权（只在未授权时调用；已授权时点开关就是普通开关）。 */
  const beginElevation = async () => {
    setCopied(false)
    setElevationNotice('')
    setElevation({ phase: 'loading' })
    try {
      const res = await fetch(elevateUrl(''), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ capability: ELEVATE_CAPABILITY }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setElevation({ phase: 'error', error: String(data.error || res.status) })
        return
      }
      if (data.status === 'granted') {
        await finishElevation()
        return
      }
      setElevation({ phase: 'pending', command: String(data.command ?? ''), expiresAt: Number(data.expiresAt) || 0 })
    } catch (error) {
      setElevation({ phase: 'error', error: String(error && error.message ? error.message : error) })
    }
  }

  /** 撤销宿主授权（零确认）。配置开关**不动**——它是用户写下的值，重新授权后会立刻生效。 */
  const revokeElevation = async () => {
    setElevationNotice('')
    try {
      const res = await fetch(elevateUrl('/revoke'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ capability: ELEVATE_CAPABILITY }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setElevationNotice(t('elev.error') + String(data.error || res.status))
        return
      }
      await refreshGrantState()
      setElevationNotice(t('elev.revoked'))
    } catch (error) {
      setElevationNotice(t('elev.error') + String(error && error.message ? error.message : error))
    }
  }

  const copyElevationCommand = async () => {
    const command = elevation === null ? '' : String(elevation.command ?? '')
    if (command === '') return
    if (clipboardAvailable()) {
      try {
        await navigator.clipboard.writeText(command)
        setCopied(true)
        return
      } catch {
        /* 权限被拒：落到手动复制提示 */
      }
    }
    setCopied(false)
    setElevationNotice(t('elev.copyManual'))
  }

  /*
   * 待确认期间轮询状态（1.5s，与 docker 同频）+ 每秒重算倒计时。只在面板处于 pending 时跑：
   * 面板一收 / 一授权，两个定时器随 effect 清理一起停。
   */
  React.useEffect(() => {
    if (elevation === null || elevation.phase !== 'pending') return undefined
    const tick = setInterval(() => setNowTick(Date.now()), 1000)
    const poll = setInterval(() => {
      fetch(elevateUrl('/status'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ capability: ELEVATE_CAPABILITY }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data.status === 'granted') void finishElevation()
        })
        .catch(() => { /* 网络抖动：下一次轮询再试 */ })
    }, 1500)
    return () => {
      clearInterval(tick)
      clearInterval(poll)
    }
  }, [elevation])

  /** 「已授权」那一行：file 通道给时刻 + 撤销；env 通道只说明「去启动环境改」。 */
  const grantStateLine = () => {
    if (form.allowProxyCommandGrantSource === 'env') {
      return jsx('span', { className: 'tt_cardHint', children: t('elev.viaEnv') })
    }
    const grantedAt = form.allowProxyCommandGrantedAt
    return jsxs('span', { className: 'tt_capState', children: [
      Number.isFinite(grantedAt)
        ? jsx('span', { children: t('elev.grantedAt', { time: formatGrantedAt(grantedAt) }) })
        : null,
      jsx('button', { type: 'button', className: 'tt_toolBtn tt_capRevoke', onClick: () => void revokeElevation(), children: t('elev.revoke') }),
    ] })
  }

  /** 就地提权面板（内联展开；不用 confirm()——那会在 React 之外同步阻塞渲染）。 */
  const elevationPanel = () => {
    const command = String(elevation.command ?? '')
    const seconds = elevation.expiresAt > 0 ? Math.max(0, Math.ceil((elevation.expiresAt - nowTick) / 1000)) : 0
    const expired = elevation.phase === 'pending' && elevation.expiresAt > 0 && seconds === 0
    const close = () => {
      setElevation(null)
      setCopied(false)
    }
    return jsxs('div', { className: 'tt_elevPanel', children: [
      jsxs('div', { className: 'tt_elevHead', children: [
        jsx('span', { className: 'tt_cardLabel', children: t('elev.title') }),
        jsx('button', { type: 'button', className: 'tt_toolBtn', onClick: close, children: t('elev.close') }),
      ] }),
      jsx('span', { className: 'tt_cardHint', children: t('elev.lockedWhy') }),
      elevation.phase === 'error'
        ? jsx('span', { className: 'tt_cardHint tt_sshProbeWarn', children: t('elev.error') + String(elevation.error ?? '') })
        : null,
      elevation.phase === 'loading'
        ? jsx('span', { className: 'tt_cardHint', children: t('elev.loading') })
        : null,
      command === ''
        ? null
        : jsxs('div', { className: 'tt_elevSteps', children: [
            jsx('span', { className: 'tt_cardHint', children: t('elev.step') }),
            /*
             * 命令独占一行，动作按钮另起一行**紧贴它**——与 docker 那份同一个排法。
             * 早先把复制按钮塞在命令框里：命令一长就折行，按钮跟着文字尾巴跑，看起来像命令的
             * 一部分（tt D73；2026-09-27 的真机报告正是照着这个观感提的）。
             */
            jsx('div', { className: 'tt_elevCommand', children: jsx('code', { children: command }) }),
            jsxs('div', { className: 'tt_elevActions', children: [
              jsx('button', { type: 'button', className: 'tt_toolBtn', onClick: () => void copyElevationCommand(), children: copied ? t('elev.copied') : t('elev.copy') }),
              expired
                ? jsx('button', { type: 'button', className: 'tt_toolBtn', onClick: () => void beginElevation(), children: t('elev.regenerate') })
                : jsx('span', { className: 'tt_cardHint', children: t('elev.expiresIn', { sec: seconds }) }),
            ] }),
            jsx('span', { className: 'tt_cardHint', children: expired ? t('elev.expired') : t('elev.waiting') }),
          ] }),
      /*
       * 配置开关「看着开着」但没授权时，用户点它只会再发起一次授权——要**关掉配置**得有个单独
       * 的入口（否则从界面上根本关不掉那个值）。
       */
      form.allowProxyCommand === true && form.allowProxyCommandGranted !== true
        ? jsx('button', { type: 'button', className: 'tt_toolBtn', onClick: () => { set('allowProxyCommand', false); close() }, children: t('elev.disableFirst') })
        : null,
      jsx('span', { className: 'tt_cardHint', children: t('elev.otherWay') }),
      jsx('span', { className: 'tt_cardHint', children: t('elev.envHow', { env: ELEVATE_CAPABILITY }) }),
    ] })
  }

  /**
   * 代理命令闸门那一块：开关（未授权时点它 = **发起就地授权**）+ 说明 + 授权状态 + 面板。
   *
   * 为什么单独写而不复用 boolField：未授权时它要做的**不是**改配置，而是发起授权；把它塞进
   * boolField 的 `disabled` 分支，就又回到「点不动」那种「界面说了但没给路」的状态。
   */
  const proxyCommandField = () => {
    const granted = form.allowProxyCommandGranted === true
    const configured = form.allowProxyCommand === true
    return jsxs('div', { className: 'tt_capBlock', children: [
      jsxs('label', { className: 'tt_cardField tt_cardRow tt_cardToggle tt_cardDanger', children: [
        jsx('input', {
          type: 'checkbox',
          className: 'tt_cardCheckbox',
          checked: configured,
          onChange: (event) => {
            if (!granted) {
              void beginElevation()
              return
            }
            set('allowProxyCommand', event.target.checked)
          },
        }),
        jsx('span', { className: 'tt_cardLabel', children: t('check.allowProxyCommand') }),
        configured && !granted
          ? jsx('span', { className: 'tt_badgeWarn', children: t('badge.notEffective') })
          : null,
      ] }),
      jsx('span', { className: 'tt_cardHint', children: t('hint.allowProxyCommand') }),
      granted
        ? grantStateLine()
        : jsx('span', { className: 'tt_cardHint tt_sshProbeWarn', children: t('hint.proxyCommandNotGranted') }),
      elevationNotice === '' ? null : jsx('span', { className: 'tt_cardHint', children: elevationNotice }),
      elevation === null ? null : elevationPanel(),
    ] })
  }

  /* ---------------- 编辑表单里的凭据引用（React 版，语义与对话框逐条对齐） ---------------- */

  const disarmCredConfirm = () => {
    if (credConfirmTimer.current !== null) {
      clearTimeout(credConfirmTimer.current)
      credConfirmTimer.current = null
    }
    setCredConfirm('')
  }

  /**
   * 问一次字段里那个引用的状态（只问状态、不问值）。文案与对话框**逐字一致**：
   * 明文态保持安静；引用态显示 `已存入（来源 file）· 引用名` 或「存储里还没有这个值」。
   */
  const refreshCredStatus = async (rawValue) => {
    const ref = credentialRefOfValue(rawValue)
    if (credentialStore() === null) {
      setCredRemember(false)
      setCredClearable(false)
      setCredStatus({
        text: credentialsRemote === null ? t('error.credPlainUnavailable') : t('error.credPlainIncomplete'),
        kind: 'muted',
      })
      return
    }
    if (ref === '') {
      setCredClearable(false)
      setCredStatus({ text: '', kind: '' })
      return
    }
    const probe = await describeCredentialRef(ref)
    if (probe.unreported === true) {
      setCredClearable(false)
      setCredStatus({ text: t('status.credUnreported', { ref }), kind: 'plain' })
      return
    }
    if (probe.error !== undefined) {
      setCredClearable(false)
      setCredStatus({ text: t('error.credStatusFailed', { error: probe.error }), kind: 'error' })
      return
    }
    const view = probe.view
    setCredStatus({
      text: view.configured
        ? t('status.credStored', { ref, source: view.source !== '' ? t('meta.credSource', { source: view.source }) : '' })
        : t('status.credUnknown', { ref }),
      kind: view.configured ? 'ok' : 'plain',
    })
    setCredClearable(view.configured === true && view.writable === true)
  }

  /** 清除已存凭据（对话框同款）：清完把字段里的引用一并抹掉。 */
  const clearStoredCredential = async () => {
    const ref = credentialRefOfValue(editForm?.password ?? '')
    if (ref === '') return
    const out = await clearCredentialRef(ref)
    if (out.error !== undefined) {
      setCredStatus({ text: out.error, kind: 'error' })
      return
    }
    setEditForm((current) => ({ ...(current || {}), password: '' }))
    setCredStatus({ text: '', kind: '' })
    setCredClearable(false)
  }

  /**
   * 选中一个候选引用。目标为空或已是引用时直接替换；有手输内容时**首击只进确认态**
   * （4s 复位），再击才覆盖——密码框是掩码显示，不该被一次误点静默清空（对话框同款）。
   */
  const pickCredential = (key, name) => {
    const current = String(editForm?.[key] ?? '')
    if (current === '' || current.startsWith('env:') || credConfirm === name) {
      disarmCredConfirm()
      setEditForm((form0) => ({ ...(form0 || {}), [key]: 'env:' + name }))
      setCredPicker('')
      if (key === 'password') void refreshCredStatus('env:' + name)
      return
    }
    setCredConfirm(name)
    if (credConfirmTimer.current !== null) clearTimeout(credConfirmTimer.current)
    credConfirmTimer.current = setTimeout(() => {
      credConfirmTimer.current = null
      setCredConfirm('')
    }, 4000)
  }

  /**
   * 引用选择器。与对话框同一份候选（credentialRefCandidates）；差别只在**呈现**：卡片里
   * 做成**内联**列表而不是浮层——卡片本身就是可滚动的长表单，浮层在这里只会被裁掉。
   * 候选还没问到（credNames === null）时整行不显形，免得先闪一下"零候选"再换成输入框。
   */
  const renderCredPicker = (key, emptyHint) => {
    if (credNames === null) return null
    if (credNames.length === 0) {
      return jsx('span', { className: 'tt_cardHint', children: emptyHint })
    }
    const open = credPicker === key
    const kw = credFilter.trim().toUpperCase()
    const hit = kw === '' ? credNames : credNames.filter((name) => name.toUpperCase().includes(kw))
    return jsxs('div', {
      className: 'tt_credPicker',
      children: [
        jsx('input', {
          className: 'tt_cardInput',
          value: open ? credFilter : '',
          placeholder: t('placeholder.credRef'),
          title: t('hint.credRefCandidates'),
          autoComplete: 'off',
          spellCheck: false,
          onFocus: () => {
            setCredPicker(key)
            setCredFilter('')
          },
          onBlur: (event) => {
            // 焦点离开整个选择器（含候选列表）才收起；点候选由 mousedown preventDefault 保住焦点
            if (!event.currentTarget.parentElement.contains(event.relatedTarget)) setCredPicker('')
          },
          onChange: (event) => {
            setCredFilter(event.target.value)
            setCredPicker(key)
          },
        }),
        ...(open ? [jsx('div', {
          className: 'tt_envList',
          children: [
            ...(hit.length === 0
              ? [jsx('span', { className: 'tt_envMore', children: t('list.noCredRef') })]
              : hit.slice(0, 30).map((name) => jsx('button', {
                  type: 'button',
                  className: 'tt_envItem',
                  'data-danger': credConfirm === name ? '' : undefined,
                  onMouseDown: (event) => event.preventDefault(),
                  onClick: () => pickCredential(key, name),
                  children: credConfirm === name ? t('list.credOverwrite', { name }) : name,
                }, name))),
            ...(hit.length > 30
              ? [jsx('span', { className: 'tt_envMore', children: t('list.moreMatches', { count: hit.length - 30 }) })]
              : []),
          ],
        }, 'cred-list-' + key)] : []),
      ],
    })
  }

  /** 「凭据存储」那一行（React 版）：明文态 = 勾选框；引用态 = 清除按钮 + 状态。 */
  const renderCredentialRow = () => {
    const ref = credentialRefOfValue(editForm?.password ?? '')
    const refMode = ref !== ''
    const missing = credentialStore() === null
    return jsxs('div', {
      className: 'tt_sshRow tt_credRow',
      children: [
        refMode
          ? jsx('button', {
              type: 'button',
              className: 'tt_toolBtn tt_credClear',
              disabled: credClearable !== true,
              onClick: () => void clearStoredCredential(),
              children: t('btn.clearCredential'),
            })
          : jsx('label', {
              className: 'tt_credToggle',
              title: t('hint.rememberCredentialApply'),
              children: [
                jsx('input', {
                  type: 'checkbox',
                  className: 'tt_cardCheckbox',
                  checked: credRemember,
                  disabled: missing,
                  onChange: (event) => setCredRemember(event.target.checked),
                }),
                jsx('span', { children: t('check.rememberCredentialApply') }),
              ],
            }),
        credStatus.text === ''
          ? null
          : jsx('span', { className: 'tt_credStatus', 'data-kind': credStatus.kind, children: credStatus.text }),
        missing && credStatus.text === ''
          ? jsx('span', { className: 'tt_credStatus', 'data-kind': 'muted', children: t('error.credPlainUnavailable') })
          : null,
      ],
    })
  }

  /** 从编辑器字段收集一份 SSH spec（不含 name/persist）；字段不齐返回 null 并写入 editError。 */
  const collectEditSpec = () => {
    const host = String(editForm?.host ?? '').trim()
    const username = String(editForm?.username ?? '').trim()
    let port = Number(editForm?.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) port = 22
    if (host === '' || username === '') {
      setEditError(t('error.hostUserRequired'))
      return null
    }
    const auth = editForm?.auth
    const spec = { host, port, username, auth }
    if (auth === 'key') {
      const keyPath = String(editForm?.keyPath ?? '').trim()
      if (keyPath === '') {
        setEditError(t('error.keyPathRequired'))
        return null
      }
      spec.keyPath = keyPath
      if (editForm?.passphrase !== '') spec.passphrase = editForm.passphrase
    }
    if (auth === 'password') {
      const password = String(editForm?.password ?? '')
      if (password === '') {
        setEditError(t('error.passwordRequired'))
        return null
      }
      spec.password = password
    }
    if (editForm?.agentForward === true) spec.agentForward = true
    const editAlias = String(editForm?.hostKeyAlias ?? '').trim()
    if (editAlias !== '') spec.hostKeyAlias = editAlias
    return spec
  }

  /** 编辑器内的「试连」：测的是**当前填写**（含尚未应用的改动），不建会话、不落 TOFU。 */
  const probeEditForm = () => {
    setEditError('')
    const spec = collectEditSpec()
    if (spec === null) return
    setEditProbe({ running: true, ok: false, text: t('msg.probing') })
    void probeSshFetch(spec, false).then((out) => {
      if (out.result) {
        const ok = out.result.auth?.ok === true
        setEditProbe({ running: false, ok, text: probeSummary(out.result) })
        return
      }
      setEditProbe({ running: false, ok: false, text: t('error.probeFailed', { detail: String(out.error || t('error.unknown')) }) })
    })
  }

  /** 编辑器内的「文件浏览」：按当前填写直接开 SFTP（与对话框同款，不走连接簿）。 */
  const browseEditForm = () => {
    setEditError('')
    const spec = collectEditSpec()
    if (spec === null) return
    // 设置卡片里按表单填的规格浏览：规则同上——归属当前活动标签（面板没开时本来就走
    // 居中对话框，这条路径用不到归属）
    openSftpBrowser(spec)
  }

  /**
   * 连接簿编辑表单（行内展开；只改本地表单，随卡片「保存」写入）。
   *
   * 字段与分组**与终端「+」→ 编辑连接对话框对齐**（连接 / 认证 / 选项 + 凭据引用选择器 +
   * 凭据存储 + 试连 + 文件浏览）：同一个连接在哪儿编辑都该是同一套能力，改字段不必换个地方。
   * 差异只有两处，都是**有意**的：① 提交入口叫「应用」（写进卡片表单，再随「保存」落盘）；
   * ② 引用候选列表内联展开，不做浮层（卡片会滚，浮层会被裁）。
   */
  const renderSshHostEditor = () => {
    if (editForm === null) return null
    const editField = (label, key, placeholder, type, extra) => jsxs('label', {
      className: 'tt_sshRow',
      children: [
        jsx('span', { className: 'tt_cardLabel', children: label }),
        jsx('input', {
          className: 'tt_cardInput',
          type: type ?? 'text',
          value: editForm[key] ?? '',
          placeholder: placeholder ?? '',
          autoComplete: 'off',
          spellCheck: false,
          onChange: (event) => {
            const value = event.target.value
            setEditForm((current) => ({ ...(current || {}), [key]: value }))
          },
          ...(extra ?? {}),
        }),
      ],
    })
    return jsxs('div', {
      className: 'tt_sshEdit',
      children: [
        jsx('div', { className: 'tt_sshSection', children: t('section.connection') }),
        jsxs('div', { className: 'tt_sshGrid', children: [
          editField(t('field.bookName'), 'name', t('hint.bookNameConflict')),
          editField(t('field.port'), 'port', '22'),
        ] }),
        editField(t('field.host'), 'host', t('placeholder.host')),
        editField(t('field.username'), 'username', 'root'),
        jsx('div', { className: 'tt_sshSection', children: t('section.auth') }),
        jsxs('label', { className: 'tt_sshRow', children: [
          jsx('span', { className: 'tt_cardLabel', children: t('field.authMethod') }),
          jsxs('select', {
            className: 'tt_cardInput',
            value: editForm.auth,
            onChange: (event) => setEditForm((current) => ({ ...(current || {}), auth: event.target.value })),
            children: [
              jsx('option', { value: 'agent', children: t('option.authAgent') }),
              jsx('option', { value: 'key', children: t('option.authKey') }),
              jsx('option', { value: 'password', children: t('option.authPassword') }),
            ],
          }),
        ] }),
        ...(editForm.auth === 'key' ? [
          editField(t('field.keyPath'), 'keyPath', '~/.ssh/id_ed25519'),
          editField(t('field.passphrase'), 'passphrase', '', 'password'),
          renderCredPicker('passphrase', t('hint.noCredRefPassphrase')),
        ] : []),
        ...(editForm.auth === 'password' ? [
          editField(t('field.password'), 'password', '', 'password', {
            // 失焦对一次状态（手改引用名也算）：不用 onChange——密码框每敲一个字符都去问宿主没必要
            onBlur: () => void refreshCredStatus(editForm.password),
          }),
          renderCredentialRow(),
          renderCredPicker('password', t('hint.noCredRefPasswordApply')),
        ] : []),
        jsx('div', { className: 'tt_sshSection', children: t('section.options') }),
        jsxs('label', { className: 'tt_cardRow', children: [
          jsx('input', { type: 'checkbox', className: 'tt_cardCheckbox', checked: editForm.agentForward === true, onChange: (event) => setEditForm((current) => ({ ...(current || {}), agentForward: event.target.checked })) }),
          jsx('span', { className: 'tt_cardLabel', children: t('check.agentForward') }),
        ] }),
        editField(t('field.hostKeyAlias'), 'hostKeyAlias', t('placeholder.hostKeyAlias')),
        // 可见那行压到一句，完整说明进悬浮（对话框里同一处同款处理）
        jsx('span', { className: 'tt_cardHint', title: t('hint.hostKeyAliasFull'), children: t('hint.hostKeyAlias') }),
        // 条目级持久化：只在设置里开着 tmux 持久化时才有意义（与对话框同款条件）；没写过的条目
        // 跟随全局开关，显式取消过（persist:false）的条目保持取消——「+」菜单按这个值决定是否托管
        persistenceCache === 'tmux'
          ? jsxs('label', { className: 'tt_cardRow', children: [
              jsx('input', {
                type: 'checkbox',
                className: 'tt_cardCheckbox',
                checked: editForm.persist === true,
                onChange: (event) => setEditForm((current) => ({ ...(current || {}), persist: event.target.checked })),
              }),
              jsx('span', { className: 'tt_cardLabel', children: t('check.persist') }),
            ] })
          : null,
        editProbe.text !== ''
          ? jsx('div', { className: 'tt_sshProbeResult' + (!editProbe.running && editProbe.ok ? ' tt_sshProbeOk' : '') + (!editProbe.running && !editProbe.ok ? ' tt_sshProbeBad' : ''), children: editProbe.text })
          : null,
        editError !== '' ? jsx('span', { className: 'tt_cardMessage tt_cardMessageError', children: editError }) : null,
        jsxs('div', { className: 'tt_sshActions', children: [
          jsxs('div', { className: 'tt_sshActionsGroup', children: [
            jsx('button', { type: 'button', className: 'tt_toolBtn', onClick: cancelEditSshHost, children: t('btn.cancel') }),
            jsx('button', { type: 'button', className: 'tt_toolBtn', title: t('btn.browseTitle'), onClick: browseEditForm, children: t('btn.fileBrowse') }),
            jsx('button', { type: 'button', className: 'tt_toolBtn', disabled: editProbe.running, title: t('btn.probeTitle'), onClick: probeEditForm, children: editProbe.running ? t('msg.probing') : t('btn.probe') }),
          ] }),
          jsxs('div', { className: 'tt_sshActionsGroup', children: [
            jsx('button', { type: 'button', className: 'tt_cardSave', onClick: () => void applyEditSshHost(), children: t('btn.apply') }),
            jsx('span', { className: 'tt_cardHint', children: t('hint.appliedOnSave') }),
          ] }),
        ] }),
      ],
    })
  }
  /*
   * 模型路由是**一个**控件（原来拆成 provider / model 两栏）：两个配置键在语义上是一对
   * 「渠道 + 模型」，拆开就等于让用户先选一个**单独不成立**的东西。控件里显示 `provider/model`，
   * 候选表也是按渠道分组的一张表，点一条**同时**把两个键写好。
   *
   * 手输仍然可用（宿主目录只是**建议**——dsh-llm 明写核心路由接受未列出的 model id，
   * 纯下拉会在目录为空时把人锁死）。手输的语法就是 `provider/model`，按**第一个**斜杠切：
   * model id 自己可以带斜杠（`meta-llama/Llama-3`），provider 路由键不带。
   */
  const routeText = (current) => {
    const provider = typeof current?.assistProvider === 'string' ? current.assistProvider.trim() : ''
    const model = typeof current?.assistModel === 'string' ? current.assistModel.trim() : ''
    if (provider !== '' && model !== '') return provider + '/' + model
    // 只填了一半也照实显示（老配置可能是这样；宿主会明确报「需要成对」），别抹成空让人以为没保存
    return provider !== '' ? provider : model
  }
  /**
   * 候选表：按渠道分组，点一条同时写两个键。
   *
   * **只有选择，没有手输**（用户定的）：候选就是宿主能路由的集合——目录空的话 DSH 自己的对话
   * 也选不出模型，那种状态不是「要兼容的输入」，是宿主本身坏了。所以这里不再有过滤词、
   * 也不再有「写错了给你提示」那一档：不存在写错的机会。
   */
  const routeCandidates = () => {
    if (modelCatalog.loading) return jsx('span', { className: 'tt_envMore', children: t('list.modelLoading') })
    if (modelCatalog.failed) return jsx('span', { className: 'tt_envMore', children: t('list.modelCatalogFailed') })
    const rows = []
    /*
     * 第一行永远是「跟随宿主默认模型」（= 两个键都清空）。这条**必须**在列表里：
     * 它是「一个控件」的默认态，不给出来用户就找不到回默认的路。
     */
    const isDefault = (form?.assistProvider ?? '') === '' && (form?.assistModel ?? '') === ''
    rows.push(jsx('button', {
      type: 'button',
      className: 'tt_envItem',
      ...(isDefault ? { 'data-active': '' } : {}),
      onMouseDown: (event) => event.preventDefault(),
      onClick: () => {
        setForm((current) => ({ ...(current || {}), assistProvider: '', assistModel: '' }))
        setRouteListOpen(false)
      },
      children: t('option.followHostModel'),
    }, 'assist-route-default'))
    for (const group of modelCatalog.groups) {
      const id = String(group.id ?? '')
      if (id === '') continue
      const name = String(group.name ?? id)
      const models = Array.isArray(group.models) ? group.models : []
      if (models.length === 0) continue
      rows.push(jsx('span', { className: 'tt_envMore', children: name }, 'group-' + id))
      for (const item of models) {
        const modelId = String(item.id ?? '')
        if (modelId === '') continue
        const modelName = String(item.name ?? '') === '' ? modelId : String(item.name)
        const selected = (form?.assistProvider ?? '') === id && (form?.assistModel ?? '') === modelId
        rows.push(jsx('button', {
          type: 'button',
          className: 'tt_envItem',
          ...(selected ? { 'data-active': '' } : {}),
          // 名字与 id 常常只差大小写/连字符，行里并排写两遍又长又吵（用户实测「label 有点太长了」）；
          // id 放 title，悬停照样看得到，也仍是真正被写进配置的那个值
          title: id + '/' + modelId,
          onMouseDown: (event) => event.preventDefault(),
          onClick: () => {
            // 一次点选 = 渠道 + 模型两个键，不存在「只填一个」的中间态
            setForm((current) => ({ ...(current || {}), assistProvider: id, assistModel: modelId }))
            setRouteListOpen(false)
          },
          children: modelName === modelId ? modelId : modelName,
        }, id + '/' + modelId))
      }
    }
    /*
     * 「目录是空的」「过滤没命中」是两件事，别用同一句话（DSH 自己的选择器也分两句）。
     * 注意判据是 **matched** 而不是 rows.length：第一行那个「跟随宿主默认模型」永远在，
     * 用 rows.length 判的话过滤没命中时界面上只剩那一行，什么都不解释。
     */
    // 目录整张是空的：留一句说明，别只剩一行「跟随宿主默认模型」（那时候宿主自己也选不出模型）
    if (modelCatalog.groups.length === 0) {
      rows.push(jsx('span', { className: 'tt_envMore', children: t('list.noModelCandidate') }, 'assist-route-empty'))
    }
    return rows
  }

  const textField = (label, key, placeholder, hint) => jsxs('label', {
    className: 'tt_cardField',
    children: [
      jsx('span', { className: 'tt_cardLabel', children: label }),
      jsx('input', { className: 'tt_cardInput', value: form[key] ?? '', placeholder: placeholder ?? '', onChange: (event) => set(key, event.target.value) }),
      hint ? jsx('span', { className: 'tt_cardHint', children: hint }) : null,
    ],
  })
  /**
   * 「打开面板时」下拉：现值与候选都来自纯模块 `startupCardOptions`（候选表与「失效值原样列出」
   * 这两条判据在 `test/startup-intent.test.ts` 里钉着），这里只把 `kind` 翻成文案。
   */
  const startupCard = () => startupCardOptions({ startup: form?.startup, sshHosts: form?.sshHosts })
  const startupOptions = () => startupCard().options.map((option) => jsx('option', {
    value: option.value,
    children: option.kind === 'stale'
      ? t('option.startupStale', { value: option.value })
      : option.kind === 'book'
        ? t('option.startupBook', { name: option.name })
        : option.kind === 'ask' ? t('option.startupAsk') : t('option.startupLocal'),
  }))
  /*
   * `tt_cardToggle`（D71）：这一类行点整行就能勾上，所以要给手型——此前只有文字有反应、鼠标停上去
   * 是箭头，而 docker 卡片的 `.dk_check` 一直有。复选框本身还得单独写（UA 样式不让它继承 label 的
   * cursor），见 tty.css 里那两条。
   */
  const boolField = (label, key, extraClass, disabled) => jsxs('label', {
    className: 'tt_cardField tt_cardRow tt_cardToggle' + (typeof extraClass === 'string' && extraClass !== '' ? ' ' + extraClass : ''),
    children: [
      jsx('input', {
        type: 'checkbox',
        className: 'tt_cardCheckbox',
        checked: form[key] === true,
        // 未获宿主授权时挡住的只是「打开」：关掉永远可用（紧急刹车不能依赖重启）
        disabled: disabled === true && form[key] !== true,
        onChange: (event) => set(key, event.target.checked),
      }),
      jsx('span', { className: 'tt_cardLabel', children: label }),
    ],
  })
  /**
   * 宿主平台（配置快照里的 `platform`）：Windows 上默认 shell、shell 集成、tmux 持久化
   * 都是另一套说法，界面上分别给对应的说明，而不是让用户照着 POSIX 的文案去填。
   */
  const winHost = form?.platform === 'win32'
  /**
   * Windows 上集成能不能注入由宿主判定（快照的 `shellIntegrationSupported`：PowerShell 家族
   * true、cmd false）——判定规则只在服务端一处，界面不重写一遍 shell 名匹配。
   */
  const integrationAvailable = form?.shellIntegrationSupported === true

  if (view === 'summary') {
    return t('card.desc')
  }

  // page 视图：新页面自己画标题/图标/面包屑，这里只交表单本体，不渲染卡片头。
  return jsxs(pageView ? 'div' : 'li', {
    className: pageView ? 'tt_pageHost' : (open ? 'tt_card tt_cardOpen' : 'tt_card'),
    children: [
      pageView ? null : jsxs('button', {
        type: 'button',
        className: 'tt_cardHeader',
        'aria-expanded': open,
        onClick: () => setOpen((current) => !current),
        children: [
          jsxs('span', {
            className: 'tt_cardHeadText',
            children: [
              jsx('span', { className: 'tt_cardName', children: t('card.name') }),
              jsx('span', { className: 'tt_cardDescription', children: t('card.descFull') }),
            ],
          }),
          jsx('span', { className: 'dshkit_badge', children: 'Kit' }),
          jsx('svg', {
            width: '14',
            height: '14',
            viewBox: '0 0 14 14',
            fill: 'none',
            xmlns: 'http://www.w3.org/2000/svg',
            className: open ? 'tt_cardChevron tt_cardChevronOpen' : 'tt_cardChevron',
            children: jsx('path', { d: CHEVRON_PATH, fill: 'currentColor' }),
          }),
        ],
      }),
      (pageView || open) ? jsxs('div', {
        className: 'tt_cardBody',
        children: [
          form === null
            ? jsx('div', { className: 'tt_cardMessage', children: t('list.loadingConfig') })
            : jsxs('div', { children: [
                sectionTitle(t('section.basic')),
                boolField(t('check.enabled'), 'enabled'),
                boolField(t('check.announce'), 'announceToAgent'),
                winHost
                  ? jsxs('div', {
                      className: 'tt_cardField',
                      children: [
                        jsxs('label', { className: 'tt_cardRow', children: [
                          jsx('input', {
                            type: 'checkbox',
                            className: 'tt_cardCheckbox',
                            checked: form.shellIntegration === true,
                            // cmd 下不可注入：置灰（快照里已是宿主归一化后的 false）
                            disabled: !integrationAvailable,
                            onChange: (event) => set('shellIntegration', event.target.checked),
                          }),
                          jsx('span', {
                            className: 'tt_cardLabel',
                            children: integrationAvailable ? t('check.shellIntegrationWindows') : t('check.shellIntegration'),
                          }),
                        ] }),
                        jsx('span', {
                          className: 'tt_cardHint',
                          children: integrationAvailable ? t('hint.shellIntegrationPowerShell') : t('hint.shellIntegrationWindows'),
                        }),
                      ],
                    })
                  : boolField(t('check.shellIntegrationWindows'), 'shellIntegration'),
                sectionTitle(t('section.appearance')),
                // 字体栈：留空 = 内置等宽栈；填了就排在内置栈之前（issue #17）
                textField(t('field.terminalFontFamily'), 'terminalFontFamily', t('placeholder.terminalFontFamily'), t('hint.terminalFontFamily')),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('field.terminalAppearance') }),
                    jsxs('div', { className: 'tt_limitGrid', children: [
                      jsxs('label', { className: 'tt_sshRow', children: [
                        jsx('span', { className: 'tt_cardLabel', children: t('field.terminalFontSize') }),
                        jsx('input', {
                          className: 'tt_cardInput',
                          type: 'number',
                          min: 8,
                          max: 32,
                          step: 1,
                          value: String(Number.isFinite(Number(form?.terminalFontSize)) ? Number(form.terminalFontSize) : 13),
                          onChange: (event) => set('terminalFontSize', Number(event.target.value) || 13),
                        }),
                      ] }),
                      jsxs('label', { className: 'tt_sshRow', children: [
                        jsx('span', { className: 'tt_cardLabel', children: t('field.terminalLineHeight') }),
                        jsx('input', {
                          className: 'tt_cardInput',
                          type: 'number',
                          min: 1,
                          max: 2,
                          step: 0.05,
                          value: String(Number.isFinite(Number(form?.terminalLineHeight)) ? Number(form.terminalLineHeight) : 1.35),
                          onChange: (event) => set('terminalLineHeight', Number(event.target.value) || 1),
                        }),
                      ] }),
                      jsxs('label', { className: 'tt_sshRow', children: [
                        jsx('span', { className: 'tt_cardLabel', children: t('field.terminalCursorStyle') }),
                        jsxs('select', {
                          className: 'tt_cardInput',
                          // 兜底与宿主 schema 一致：非法/缺省一律 bar
                          value: form?.terminalCursorStyle === 'block' || form?.terminalCursorStyle === 'underline' ? form.terminalCursorStyle : 'bar',
                          onChange: (event) => set('terminalCursorStyle', event.target.value),
                          children: [
                            jsx('option', { value: 'bar', children: t('option.cursorBar') }),
                            jsx('option', { value: 'block', children: t('option.cursorBlock') }),
                            jsx('option', { value: 'underline', children: t('option.cursorUnderline') }),
                          ],
                        }),
                      ] }),
                    ] }),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.terminalAppearance') }),
                    boolField(t('check.terminalCursorBlink'), 'terminalCursorBlink'),
                  ],
                }),
                boolField(t('check.sidebarHostAlign'), 'sidebarHostAlign'),
                jsx('span', { className: 'tt_cardHint', children: t('hint.sidebarHostAlign') }),
                sectionTitle(t('section.sftp')),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('field.sftpStyle') }),
                    jsxs('select', {
                      className: 'tt_cardInput',
                      value: form.sftpStyle === 'dual' ? 'dual' : 'dialog',
                      onChange: (event) => set('sftpStyle', event.target.value),
                      children: [
                        jsx('option', { value: 'dialog', children: t('option.sftpDialog') }),
                        jsx('option', { value: 'dual', children: t('option.sftpDual') }),
                      ],
                    }),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.sftpDual') }),
                  ],
                }),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('field.sftpLimits') }),
                    jsxs('div', { className: 'tt_limitGrid', children: [
                      jsxs('label', { className: 'tt_sshRow', children: [
                        jsx('span', { className: 'tt_cardLabel', children: t('field.downloadLimit') }),
                        jsx('input', {
                          className: 'tt_cardInput',
                          type: 'number',
                          min: 0,
                          value: String(Number.isFinite(Number(form?.sftpLimits?.maxDownloadMb)) ? Number(form.sftpLimits.maxDownloadMb) : 1024),
                          onChange: (event) => setSftpLimit('maxDownloadMb', Number(event.target.value) || 0),
                        }),
                      ] }),
                      jsxs('label', { className: 'tt_sshRow', children: [
                        jsx('span', { className: 'tt_cardLabel', children: t('field.uploadLimit') }),
                        jsx('input', {
                          className: 'tt_cardInput',
                          type: 'number',
                          min: 0,
                          value: String(Number.isFinite(Number(form?.sftpLimits?.maxUploadMb)) ? Number(form.sftpLimits.maxUploadMb) : 2048),
                          onChange: (event) => setSftpLimit('maxUploadMb', Number(event.target.value) || 0),
                        }),
                      ] }),
                      jsxs('label', { className: 'tt_sshRow', children: [
                        jsx('span', { className: 'tt_cardLabel', children: t('field.uploadCountLimit') }),
                        jsx('input', {
                          className: 'tt_cardInput',
                          type: 'number',
                          min: 0,
                          value: String(Number.isFinite(Number(form?.sftpLimits?.maxUploadFiles)) ? Number(form.sftpLimits.maxUploadFiles) : 1000),
                          onChange: (event) => setSftpLimit('maxUploadFiles', Number(event.target.value) || 0),
                        }),
                      ] }),
                    ] }),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.sftpLimits') }),
                  ],
                }),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('field.downloadMode') }),
                    jsxs('select', {
                      className: 'tt_cardInput',
                      value: form.downloadMode === 'browser' ? 'browser' : 'auto',
                      onChange: (event) => set('downloadMode', event.target.value),
                      children: [
                        jsx('option', { value: 'auto', children: t('option.downloadModeAuto') }),
                        jsx('option', { value: 'browser', children: t('option.downloadModeBrowser') }),
                      ],
                    }),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.downloadMode') }),
                  ],
                }),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsxs('label', { className: 'tt_sshRow', children: [
                      jsx('input', {
                        className: 'tt_cardCheckbox',
                        type: 'checkbox',
                        checked: form.notifyOnTransferDone !== false,
                        onChange: (event) => set('notifyOnTransferDone', event.target.checked),
                      }),
                      jsx('span', { className: 'tt_cardLabel', children: t('check.notifyTransferDone') }),
                    ] }),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.notifyTransferDone') }),
                  ],
                }),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('field.downloadDir') }),
                    jsx('input', {
                      className: 'tt_cardInput',
                      type: 'text',
                      spellcheck: false,
                      autocomplete: 'off',
                      value: typeof form.downloadDir === 'string' ? form.downloadDir : '',
                      placeholder: typeof form.downloadDirResolved === 'string' && form.downloadDirResolved !== ''
                        ? t('placeholder.downloadDir', { path: form.downloadDirResolved })
                        : t('placeholder.downloadDirEmpty'),
                      onChange: (event) => set('downloadDir', event.target.value),
                    }),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.downloadDir') }),
                  ],
                }),
                sectionTitle(t('section.session')),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('field.startup') }),
                    jsxs('select', {
                      className: 'tt_cardInput',
                      value: startupCard().current,
                      onChange: (event) => set('startup', event.target.value),
                      children: startupOptions(),
                    }),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.startup') }),
                  ],
                }),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('field.persistence') }),
                    jsxs('select', {
                      className: 'tt_cardInput',
                      value: form.persistence === 'tmux' ? 'tmux' : 'off',
                      onChange: (event) => set('persistence', event.target.value),
                      children: [
                        jsx('option', { value: 'off', children: t('option.persistOff') }),
                        jsx('option', { value: 'tmux', children: t('option.persistTmux') }),
                      ],
                    }),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.persistence') + (winHost ? t('hint.persistenceWindows') : '') }),
                    boolField(t('check.endOnPageClose'), 'endOnPageClose'),
                    boolField(t('check.statsEnabled'), 'statsEnabled'),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.statsEnabled') }),
                    /*
                     * ProxyCommand 闸门。刻意与其它开关**不同色**（tt_cardDanger）：它是本插件
                     * 唯一「由设置字段驱动本机任意命令执行」的开关，默认关，打开前该看清代价。
                     */
                    // 未授权时点它**发起就地授权**（面板给一条在宿主终端执行的命令），不再点不动
                    proxyCommandField(),
                  ],
                }),
                sectionTitle(t('section.assist')),
                boolField(t('check.assistEnabled'), 'assistEnabled'),
                jsx('span', { className: 'tt_cardHint', children: t('hint.assistEnabled') }),
                // 一个控件管一对（渠道 + 模型）：候选按渠道分组，点一条两个键一起写
                jsxs('div', {
                  className: 'tt_cardField',
                  // 焦点离开整个字段（含候选表）才收起；候选项靠 preventDefault 保持焦点不触发这里
                  onBlur: (event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setRouteListOpen(false)
                  },
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('field.assistRoute') }),
                    jsx('input', {
                      className: 'tt_cardInput tt_routeInput',
                      ref: routeInputRef,
                      // 只读：只能从候选表里选（见 routeCandidates 的注释）。光标也藏掉，别像能打字
                      readOnly: true,
                      value: routeText(form),
                      /*
                       * **不给占位符**。原先写的是 '如 tokenrhythm/deepseek-flash'——那是开发机上
                       * 真实存在的路由，等于把我的调试环境抄进了给所有人的文案；而且「候选表 + 下面
                       * 那两句说明」已经把「怎么填」讲完了，再加一句示范是重复（用户实测指出）。
                       * 空态本身就有含义：空 = 跟随宿主默认模型（候选表第一行写着）。
                       */
                      autoComplete: 'off',
                      spellCheck: false,
                      onFocus: () => {
                        setRouteListOpen(true)
                        if (modelCatalog.groups.length === 0 && !modelCatalog.loading) void loadModelCatalog()
                      },
                      onClick: () => {
                        setRouteListOpen(true)
                        if (modelCatalog.groups.length === 0 && !modelCatalog.loading) void loadModelCatalog()
                      },
                      onKeyDown: (event) => {
                        if (event.key === 'Escape') setRouteListOpen(false)
                      },
                    }),
                    // 浮层（不是内联列表）：固定定位 + placePopover，不进卡片布局
                    ...(routeListOpen ? [jsx('div', { className: 'tt_envList tt_routeList', children: routeCandidates() }, 'assist-route-list')] : []),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.assistRoute') }),
                  ],
                }, 'assist-route-field'),
                textField(t('field.maxSessions'), 'maxSessions', '4', t('hint.maxSessions')),
                jsxs('div', {
                  className: 'tt_cardField',
                  onBlur: (event) => {
                    // 焦点离开整个字段（含下拉列表）才收起；点击候选项由
                    // preventDefault 保持焦点在输入框内，不会触发这里的收起
                    if (!event.currentTarget.contains(event.relatedTarget)) setShellListOpen(false)
                  },
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: winHost ? t('field.shellWindows') : t('field.shell') }),
                    jsx('input', {
                      className: 'tt_cardInput',
                      ref: shellInputRef,
                      value: form.shell ?? '',
                      placeholder: winHost ? t('placeholder.shellWindows') : t('placeholder.shell'),
                      autoComplete: 'off',
                      spellCheck: false,
                      onFocus: () => setShellListOpen(true),
                      onClick: () => setShellListOpen(true),
                      onKeyDown: (event) => {
                        if (event.key === 'Escape') setShellListOpen(false)
                      },
                      onChange: (event) => {
                        set('shell', event.target.value)
                        setShellListOpen(true)
                      },
                    }),
                    // 浮层（不是内联列表）：固定定位 + placePopover，不进卡片布局——与模型路由同一套
                    // （用户实测：内联时输入框下方多出一整块，把下面的字段整段推走）
                    ...(shellListOpen ? [jsx('div', {
                      className: 'tt_envList tt_shellList',
                      children: (() => {
                        const kw = (form.shell ?? '').trim().toLowerCase()
                        const hit = kw === '' ? shellOptions : shellOptions.filter((path) => path.toLowerCase().includes(kw))
                        if (hit.length === 0) {
                          return jsx('span', { className: 'tt_envMore', children: t('list.noShellCandidate') })
                        }
                        return hit.map((path) => jsx('button', {
                          type: 'button',
                          className: 'tt_envItem',
                          onMouseDown: (event) => event.preventDefault(),
                          onClick: () => {
                            set('shell', path)
                            setShellListOpen(false)
                          },
                          children: path,
                        }, path))
                      })(),
                    }, 'shell-list')] : []),
                    jsx('span', { className: 'tt_cardHint', children: winHost
                      ? t('hint.shellCandidatesWindows')
                      : t('hint.shellCandidates') }),
                  ],
                }, 'shell-field'),
                textField('TERM', 'term', 'xterm-256color', t('hint.term')),
                textField('COLORTERM', 'colorTerm', 'truecolor', ''),
                textField(t('field.cwd'), 'cwd', '', t('placeholder.cwd')),
                textField(t('field.grace'), 'reconnectGraceSec', '120', t('hint.grace')),
                sectionTitle(t('section.ssh')),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('panel.sshBook') }),
                    ...(Array.isArray(form.sshHosts) && form.sshHosts.length > 0
                      ? [jsx('div', {
                          className: 'tt_hostList',
                          // 展开编辑表单时取消 208px 滚动限制：编辑表单比列表高得多，
                          // 困在滚动容器里会连着「应用/取消」一起被裁掉
                          'data-editing': editing !== null ? '' : undefined,
                          children: form.sshHosts.map((host) => jsxs('div', {
                            children: [
                              jsxs('div', {
                                className: 'tt_sshHostRow',
                                children: [
                                  jsx('div', { className: 'tt_sshHostMeta', children: [
                                    jsx('span', { className: 'tt_sshHostName', children: host?.name ?? '' }),
                                    jsx('span', { className: 'tt_sshHostTarget', children: sshHostTargetLabel(host ?? {}) }),
                                  ] }),
                                  jsx('button', { type: 'button', className: 'tt_toolBtn', disabled: probeStates[host?.name]?.running === true, onClick: () => void testSshHost(host), title: t('btn.probeRowTitle'), children: probeStates[host?.name]?.running === true ? t('msg.testing') : t('btn.test') }),
                                  jsx('button', { type: 'button', className: 'tt_toolBtn', onClick: () => startEditSshHost(host), children: t('btn.edit') }),
                                  jsx('button', { type: 'button', className: 'tt_toolBtn tt_btnDanger', onClick: () => removeSshHost(host?.name), children: t('btn.delete') }),
                                ],
                              }),
                              probeStates[host?.name] && probeStates[host?.name].text
                                ? jsx('div', { className: 'tt_sshProbeResult' + (probeStates[host?.name].ok ? ' tt_sshProbeOk' : ' tt_sshProbeBad'), children: probeStates[host?.name].text })
                                : null,
                              editing === host?.name ? renderSshHostEditor() : null,
                            ],
                          }, String(host?.name ?? ''))),
                        })]
                      : [jsx('span', { className: 'tt_cardHint', children: t('list.emptySshHosts') })]),
                    jsxs('div', {
                      className: 'tt_cardRow',
                      children: [
                        jsx('button', { type: 'button', className: 'tt_toolBtn', onClick: () => void importSshConfig(), children: t('btn.importSshConfig') }),
                        jsx('span', { className: 'tt_cardHint', children: t('hint.importSshConfig') }),
                      ],
                    }),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.sshBook') }),
                  ],
                }),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('panel.tunnels') }),
                    ...(Array.isArray(form.tunnels) && form.tunnels.length > 0
                      ? [jsx('div', {
                          children: form.tunnels.map((tunnel) => {
                            const st = tunnelStatus.find((s) => s.name === tunnel?.name)
                            const state = st?.state ?? 'stopped'
                            const isEditing = editingTunnel !== null && String(tunnel?.name ?? '') === editingTunnel
                            return jsxs('div', {
                              className: 'tt_sshHostRow',
                              'data-editing': isEditing ? '' : undefined,
                              children: [
                                jsx('span', { className: 'tt_tunnelDot', 'data-state': state, title: state }),
                                jsx('div', { className: 'tt_sshHostMeta', children: [
                                  jsx('span', { className: 'tt_sshHostName', children: (tunnel?.name ?? '') + ' · ' + tunnelRule(tunnel ?? {}) }),
                                  jsx('span', { className: 'tt_sshHostTarget', children: (tunnel?.bookName ?? '') + (st?.error ? ' · ' + st.error : '') + (st?.lastForwardError ? ' · ' + st.lastForwardError : '') }),
                                ] }),
                                jsx('input', { type: 'checkbox', className: 'tt_cardCheckbox', checked: tunnel?.enabled !== false, title: t('check.tunnelEnabled'), onChange: (event) => toggleTunnelEnabled(tunnel?.name, event.target.checked) }),
                                // 编辑：回填到下方表单（改端口/条目 = 换名字，按原始 name 定位保存）
                                jsx('button', { type: 'button', className: 'tt_toolBtn', onClick: () => startEditTunnel(tunnel), children: t('btn.edit') }),
                                jsx('button', { type: 'button', className: 'tt_toolBtn tt_btnDanger', onClick: () => removeTunnel(tunnel?.name), children: t('btn.delete') }),
                              ],
                            }, String(tunnel?.name ?? ''))
                          }),
                        })]
                      : [jsx('span', { className: 'tt_cardHint', children: t('list.emptyTunnels') })]),
                    jsxs('div', {
                      className: 'tt_sshEdit',
                      children: [
                        jsxs('div', {
                          className: 'tt_cardRow tt_tunnelHead',
                          children: [
                            // 方向用分段控件：只有两个值，下拉太重；文案保留 -L/-R 便于对照 ssh 命令行
                            jsxs('div', { className: 'tt_segmented', role: 'group', 'aria-label': t('field.direction'), children: [
                              jsx('button', {
                                type: 'button',
                                className: 'tt_segmentedBtn',
                                'data-active': tunnelDraft.direction !== 'remote' ? '' : undefined,
                                title: t('option.localForwardTitle'),
                                onClick: () => setDraftValue('direction', 'local'),
                                children: t('option.localForward'),
                              }),
                              jsx('button', {
                                type: 'button',
                                className: 'tt_segmentedBtn',
                                'data-active': tunnelDraft.direction === 'remote' ? '' : undefined,
                                title: t('option.remoteForwardTitle'),
                                onClick: () => setDraftValue('direction', 'remote'),
                                children: t('option.remoteForward'),
                              }),
                            ] }),
                            jsxs('select', { className: 'tt_cardInput', value: tunnelDraft.bookName, onChange: setDraft('bookName'), children: [
                              jsx('option', { value: '', children: t('option.selectBook') }),
                              ...(Array.isArray(form?.sshHosts) ? form.sshHosts.map((host) => jsx('option', { value: host?.name ?? '', children: host?.name ?? '' })) : []),
                            ] }),
                          ],
                        }),
                        jsx('span', { className: 'tt_cardHint', children: selectedBook !== undefined
                          ? t('hint.tunnelViaBook', { book: sshHostTargetLabel(selectedBook) })
                          : t('hint.tunnelBookEmpty') }),
                        /*
                         * 两端「地址:端口」成对呈现 + 箭头示明流向。
                         *
                         * 每个方向都**恰好有一端是固定的**（宿主把这一端硬编码了）：
                         *   -L：本机固定监听 127.0.0.1，SSH 服务器侧目标可填；
                         *   -R：本机固定拨号 127.0.0.1，SSH 服务器侧监听可填。
                         * 固定端渲染成**静态文本而不是输入框**——给一个改不动的框是骗人。
                         * 箭头方向 = 数据流向（-R 时 CSS 翻转 180°）。
                         */
                        tunnelDraft.direction === 'local'
                          ? jsxs('div', { className: 'tt_tunnelEndpoints', children: [
                              jsxs('div', { className: 'tt_tunnelHop', children: [
                                jsxs('div', { className: 'tt_tunnelEndpoint', children: [
                                  jsx('span', { className: 'tt_tunnelEndpointStatic', title: t('hint.localListenFixed'), children: '127.0.0.1' }),
                                  jsx('span', { className: 'tt_tunnelColon', children: ':' }),
                                  jsx('input', { className: 'tt_cardInput tt_tunnelPort', placeholder: t('placeholder.localPort'), value: tunnelDraft.localPort, autoComplete: 'off', inputMode: 'numeric', 'aria-label': t('field.localListenPort'), onChange: setDraft('localPort') }),
                                ] }),
                                jsx('span', { className: 'tt_tunnelArrow', 'data-direction': 'local', title: t('hint.flowLocalToRemote'), 'aria-hidden': 'true', children: '→' }),
                              ] }),
                              jsxs('div', { className: 'tt_tunnelEndpoint', children: [
                                jsx('input', { className: 'tt_cardInput tt_tunnelHost', placeholder: t('placeholder.remoteHost'), title: t('hint.remoteHostTitle'), value: tunnelDraft.remoteHost, autoComplete: 'off', 'aria-label': t('field.remoteHost'), onChange: setDraft('remoteHost') }),
                                jsx('span', { className: 'tt_tunnelColon', children: ':' }),
                                jsx('input', { className: 'tt_cardInput tt_tunnelPort', placeholder: t('placeholder.port'), value: tunnelDraft.remotePort, autoComplete: 'off', inputMode: 'numeric', 'aria-label': t('field.remotePort'), onChange: setDraft('remotePort') }),
                              ] }),
                            ] })
                          : jsxs('div', { className: 'tt_tunnelEndpoints', children: [
                              jsxs('div', { className: 'tt_tunnelHop', children: [
                                jsxs('div', { className: 'tt_tunnelEndpoint', children: [
                                  jsx('input', { className: 'tt_cardInput tt_tunnelHost', placeholder: t('placeholder.remoteListenHost'), title: t('hint.remoteListenHost'), value: tunnelDraft.remoteHost, autoComplete: 'off', 'aria-label': t('field.remoteListenHost'), onChange: setDraft('remoteHost') }),
                                  jsx('span', { className: 'tt_tunnelColon', children: ':' }),
                                  jsx('input', { className: 'tt_cardInput tt_tunnelPort', placeholder: t('placeholder.listenPort'), value: tunnelDraft.remotePort, autoComplete: 'off', inputMode: 'numeric', 'aria-label': t('field.remoteListenPort'), onChange: setDraft('remotePort') }),
                                ] }),
                                jsx('span', { className: 'tt_tunnelArrow', 'data-direction': 'remote', title: t('hint.flowRemoteToLocal'), 'aria-hidden': 'true', children: '→' }),
                              ] }),
                              jsxs('div', { className: 'tt_tunnelEndpoint', children: [
                                jsx('span', { className: 'tt_tunnelEndpointStatic', title: t('hint.localDialFixed'), children: '127.0.0.1' }),
                                jsx('span', { className: 'tt_tunnelColon', children: ':' }),
                                jsx('input', { className: 'tt_cardInput tt_tunnelPort', placeholder: t('placeholder.localTargetPort'), value: tunnelDraft.localTargetPort, autoComplete: 'off', inputMode: 'numeric', 'aria-label': t('field.localTargetPort'), onChange: setDraft('localTargetPort') }),
                              ] }),
                            ] }),
                        jsx('div', { className: 'tt_tunnelEndpoints', children: [
                          jsx('span', { className: 'tt_tunnelEndLabel', children: tunnelDraft.direction === 'local'
                            ? t('hint.tunnelLocalSummary')
                            : t('hint.tunnelRemoteSummary') }),
                        ] }),
                        jsx('div', { className: 'tt_cardRow tt_tunnelActions', children: [
                          editingTunnel === null
                            ? jsx('button', { type: 'button', className: 'tt_cardSave', onClick: addTunnel, children: t('btn.addTunnel') })
                            : jsx('button', { type: 'button', className: 'tt_cardSave', onClick: saveTunnelEdit, children: t('btn.saveEdit') }),
                          editingTunnel === null
                            ? null
                            : jsx('button', { type: 'button', className: 'tt_toolBtn', onClick: cancelEditTunnel, children: t('btn.cancel') }),
                          jsx('span', { className: 'tt_cardHint', children: editingTunnel === null
                            ? t('hint.tunnelAdd')
                            : t('hint.tunnelEditing', { name: editingTunnel }) }),
                        ] }),
                      ],
                    }),
                  ],
                }),
                jsxs('div', {
                  className: 'tt_cardField',
                  children: [
                    jsx('span', { className: 'tt_cardLabel', children: t('panel.hostKeys') }),
                        jsx('button', { type: 'button', className: 'tt_toolBtn', onClick: () => void importKnownHosts(), children: t('btn.importKnownHosts') }),
                      ],
                    }),
                    ...(Array.isArray(form.hostKeys) && form.hostKeys.length > 0
                      ? [jsx('div', {
                          className: 'tt_hostList',
                          children: form.hostKeys.map((hk, index) => jsxs('div', {
                            className: 'tt_sshHostRow',
                            children: [
                              jsx('div', { className: 'tt_sshHostMeta', children: [
                                jsx('span', { className: 'tt_sshHostName', children: String(hk?.host ?? '') + ':' + String(hk?.port ?? 22) }),
                                jsx('span', { className: 'tt_sshHostTarget', children: hostKeyFingerprints(hk).map((fp) => 'sha256:' + fp).join(' / ') }),
                              ] }),
                              jsx('button', { type: 'button', className: 'tt_toolBtn tt_btnDanger', onClick: () => void removeHostKey(hk), children: t('btn.delete') }),
                            ],
                          }, String(hk?.host ?? '') + ':' + String(hk?.port ?? 22) + '#' + String(index))),
                        })]
                      : [jsx('span', { className: 'tt_cardHint', children: t('list.emptyHostKeys') })]),
                    jsx('span', { className: 'tt_cardHint', children: t('hint.hostKeys') }),
                  ],
                }),
                jsxs('div', {
                  className: 'tt_cardField tt_cardRow',
                  children: [
                    jsx('button', { className: 'tt_cardSave', disabled: saving, onClick: () => void save(), children: saving ? t('msg.saving') : t('btn.save') }),
                    jsx('span', { className: 'tt_cardMessage' + (message.kind === 'ok' ? ' tt_cardMessageOk' : message.kind === 'error' ? ' tt_cardMessageError' : message.kind === 'warn' ? ' tt_cardMessageWarn' : ''), children: message.text }),
                  ],
                }),
              ] }),
        ],
      }) : null,
    ],
  })
}


    exports.inject = ['slots', 'sessions']

    /**
     * DSH ≥0.1.6-alpha.2 的行配置 key：`<bundle 包名>#<行 id>`，行 id 取自 bundle 的
     * cordis.patch.yml。独立安装时 bundle 是本包，装全家桶时是 @hyzyn/dsh-all —— 两个都注册，
     * 未命中的那个只是躺在 ledger 里，不会渲染。
     */
    const ROW_CONFIG_KEYS = [
      '@hyzyn/dsh-tty#tty',
      '@hyzyn/dsh-all#tty',
    ]
    exports.apply = (ctx) => {
      installI18n(ctx)
      /*
       * 样式**在 apply 期就注入**（与 dsh-docker 的同一位置对齐），不能等某个界面第一次打开：
       * 宿主提供 `sidebar.panellist` 之后侧栏入口由宿主自己画，`mountSidebarEntry()` 这条
       * 兜底路径根本不跑，而它此前是本包**唯一的启动期**注入点。于是「设置 → 插件配置」里
       * 的终端卡片（`settings.kit.item`，在任何终端面板打开之前就会渲染）整张裸掉：
       * `<li>` 顶一个项目符号、标题与描述挤成一行、Kit 徽标与箭头直接跟在文字后面。
       * 打开过一次终端面板它就“自愈”（`openModal` 里也会注入），所以看着像偶发。
       */
      ensureStyle()
      sessionsService = ctx.sessions
      /*
       * 官方凭据引用的浏览器侧命名空间（可选）。
       *
       * **必须同时声明 `remote.credentials`**：命名空间不是 `remote` 上的普通属性，而是网关
       * 安装的**独立服务**（`remoteServiceKey(ns)` = `remote.<ns>`，见 dsh-api-gateway）——
       * 只声明 `remote` 时 `remote.credentials` 就是 undefined（实测踩过：界面会把锅甩给宿主，
       * 显示"宿主未提供凭据服务"，其实是自己的依赖没声明）。
       *
       * 用 `ctx.inject` 而不是静态 `exports.inject`：没装 / 老宿主上回调不触发，插件照常加载，
       * 对话框那一行自己降级。
       */
      ctx.inject(['remote', 'remote.credentials'], (remoteCtx) => {
        // 两种取值都试一遍：命名空间是**独立服务**（`remote.credentials`），网关同时把它挂在
        // `remote` 上供消费方嵌套访问（官方设置卡片用的是 `ctx.remote.credentials.*`）。
        credentialsRemote = remoteCtx.remote?.credentials ?? remoteCtx['remote.credentials'] ?? null
        return () => { credentialsRemote = null }
      })
      // 侧栏入口先按可见挂载（与旧行为一致），config 确认禁用后由闸门收起；
      // 运行期显隐由 syncSshHostsCache（各处 config 拉取/保存共用出口）驱动
      //
      /* ---------------------------- 宿主面板入口（首选） ---------------------------- */
      /*
       * 宿主面板列表（`sidebar.panellist`）里的入口 id：两处注册**必须同一个字符串**——
       * 侧栏行的 `id` 与 keyed `main` 的 `key`（宿主按 id 派发，对不上＝「点得动但没反应」）。
       *
       * order 6：固定面板「插件」是 0、官方「自动化任务」是 10，kit 家族落在 1..9，
       * 次序沿用家族约定：今日值得读 2 < 全局搜索 4 < 终端 6 < 容器 8。
       */
      const TTY_PANEL_ID = 'dsh-tty'
      const TTY_PANEL_ORDER = 6
      /** 等宿主面板槽就绪的窗口（毫秒）；过了还没注册上就退回自绘入口，入口不消失。 */
      const HOST_PANEL_GRACE_MS = 1500
      /** 已注册的宿主槽句柄；null = 没注册。 */
      let hostPanelDisposers = null
      /** 宿主行是否真的注册上了（`sidebar.panellist` 的 inject 回调跑过）。 */
      let hostPanelRegistered = false
      /** 等槽的窗口；null = 没在等。 */
      let hostFallbackTimer = null
      /** 自绘兜底入口是否已挂（老宿主）。 */
      let fallbackEntryMounted = false
      let unmountFallbackEntry = () => {}

      /** 宿主布局服务：launcher 退回会话用。 */
      function layoutService() {
        try {
          return typeof ctx.get === 'function' ? ctx.get('layout') : undefined
        } catch {
          return undefined
        }
      }

      /**
       * 从主区 launcher 页退回收到的会话。
       *
       * 宿主的面板行只有「选中一个主区页」这一个动作，没有「点行触发动作」的钩子；所以这里
       * 用一个空的主区页当扳机：选中它 → 打开终端面板 → **把选中清回会话**。漏掉这一步，
       * 用户会停在一个空页上（issue #33 的同一套做法，见 search 包）。
       */
      function leavePanel() {
        const layout = layoutService()
        if (layout === undefined || layout === null || typeof layout.selectPanel !== 'function') return false
        try {
          layout.selectPanel(null)
          return true
        } catch (error) {
          console.warn('[dsh-tty] leaving the panel failed:', error)
          return false
        }
      }

      /** 侧栏图标：宿主按 `size` 渲染；几何与自绘入口同源（`TERMINAL_ENTRY_ICON`）。 */
      function TtyPanelIcon(props) {
        const size = props !== null && typeof props === 'object' && typeof props.size === 'number' ? props.size : 16
        return jsx('span', {
          'aria-hidden': 'true',
          style: { display: 'inline-flex', width: size, height: size },
          dangerouslySetInnerHTML: { __html: TERMINAL_ENTRY_ICON },
        })
      }

      /** main 槽里的 launcher 页：只借挂载时机开终端面板，自己不画东西。 */
      function TtyLauncherPage() {
        React.useEffect(() => {
          try {
            openModal()
          } catch (error) {
            console.warn('[dsh-tty] opening the panel from the sidebar row failed:', error)
          }
          leavePanel()
        }, [])
        return jsx('div', { className: 'tt_launcher', 'aria-hidden': 'true' })
      }

      /** 宿主面板槽是否可用。 */
      function hostPanelSlots() {
        let slots
        try {
          slots = typeof ctx.get === 'function' ? ctx.get('slots') : undefined
          if (slots === undefined || slots === null) slots = ctx.slots
        } catch {
          return undefined
        }
        return slots !== undefined && slots !== null && typeof slots.inject === 'function' && typeof slots.register === 'function'
          ? slots
          : undefined
      }

      /** 注册宿主面板行 + launcher 页（取消固定 / 收进更多 / 排序从此归宿主）。 */
      function registerHostPanel() {
        if (hostPanelDisposers !== null) return true
        const slots = hostPanelSlots()
        if (slots === undefined) return false
        const disposers = []
        try {
          disposers.push(slots.inject('sidebar.panellist', () => {
            hostPanelRegistered = true
            // 槽晚于兜底窗口到达时，把自绘行摘掉——否则一行会变两行
            removeFallbackEntry()
            return slots.register({
              name: 'sidebar.panellist',
              id: TTY_PANEL_ID,
              order: TTY_PANEL_ORDER,
              label: () => t('panel.title'),
            }, TtyPanelIcon)
          }))
          disposers.push(slots.inject('main', () => slots.register({
            name: 'main',
            key: TTY_PANEL_ID,
          }, TtyLauncherPage)))
        } catch (error) {
          console.warn('[dsh-tty] host panel registration failed:', error)
          for (const dispose of disposers) {
            try {
              dispose()
            } catch {
              /* 已经退订 */
            }
          }
          return false
        }
        hostPanelDisposers = disposers
        return true
      }

      /** 退订宿主面板入口（配置禁用 / 插件卸载）。 */
      function unregisterHostPanel() {
        if (hostPanelDisposers === null) return
        const disposers = hostPanelDisposers
        hostPanelDisposers = null
        hostPanelRegistered = false
        for (const dispose of disposers) {
          try {
            dispose()
          } catch {
            /* 已经退订 */
          }
        }
      }

      function mountFallbackEntry() {
        if (fallbackEntryMounted) return
        fallbackEntryMounted = true
        unmountFallbackEntry = mountSidebarEntry()
      }

      function removeFallbackEntry() {
        if (!fallbackEntryMounted) return
        fallbackEntryMounted = false
        const dispose = unmountFallbackEntry
        unmountFallbackEntry = () => {}
        dispose()
      }

      /**
       * 入口摆位：`visible` 来自配置闸门（插件被禁用要连入口一起收掉）。
       *
       * 可见时**优先走宿主面板行**（首选）；宿主没有这两个槽（老宿主）或槽一直没出现，
       * 就退回插件自绘的那一行——入口不能因为槽缺席而消失。
       */
      function syncEntryVisibility(visible) {
        clearTimeout(hostFallbackTimer)
        hostFallbackTimer = null
        if (!visible) {
          unregisterHostPanel()
          removeFallbackEntry()
          return
        }
        if (registerHostPanel()) {
          removeFallbackEntry()
          hostFallbackTimer = setTimeout(() => {
            hostFallbackTimer = null
            if (hostPanelRegistered || !entryVisible) return
            mountFallbackEntry()
          }, HOST_PANEL_GRACE_MS)
          return
        }
        mountFallbackEntry()
      }

      entryGate = {
        set(visible) {
          syncEntryVisibility(visible)
          if (visible) return
          // 禁用瞬间的终端面板一起收掉：存量 WS 已被服务端关闭，面板留着只会不停重连失败
          closeModal()
          renderConnbar()
        },
      }
      setEntryVisible(true)
      // 挂载时拉一次 config：预热连接簿缓存 + 驱动入口显隐（失败静默，各入口打开时会再拉）
      void refreshSshHosts()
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
          }, TtySettingsCard)
        })
      }
      for (const key of ROW_CONFIG_KEYS) {
        ctx.slots.inject('plugins.row.config', () => {
          const own = key.split('#')[0] === OWN_BUNDLE
          if (own && bundleConfigLive) return undefined
          const disposeRow = ctx.slots.register({
            name: 'plugins.row.config',
            key,
          }, TtySettingsCard)
          if (own) disposeOwnRowConfigs.push(disposeRow)
          return disposeRow
        })
      }
      // DSH ≥0.1.6：设置里与「通用设置」平级的「插件配置」页（子 slot 由
      // @hyzyn/dsh-kit-settings 声明）。不传 view，卡片走各自原有的可折叠形态。
      ctx.slots.inject('settings.kit.item', () => ctx.slots.register({
        name: 'settings.kit.item',
        id: 'tty',
        order: 80,
        label: () => t('card.name'),
      }, TtySettingsCard))
      // DSH ≤0.1.5：设置 → 插件 的「插件配置」标签页，keyed 插槽按 settings 命名空间派发。
      ctx.slots.inject('settings.plugin.item', () => ctx.slots.register({
        name: 'settings.plugin.item',
        // settings.plugin.item 是 keyed 插槽：key 必须是该卡片所编辑的 settings 命名空间
        key: 'tty',
        order: 100,
      }, TtySettingsCard))
      // 连接栏按钮注册点：其他插件（如 dsh-docker）经 ctx.inject(['ttyConnbar'])
      // 注册上下文按钮；内置动作也走同一通道，tty 不感知具体插件
      const disposeConnbar = ctx.provide('ttyConnbar', {
        /** 契约版本：1 = addAction + requestRender（payload 见 README「客户端服务契约」）。 */
        version: 1,
        addAction: registerConnbarAction,
        requestRender() {
          renderConnbar()
        },
      })
      // 终端服务（0.14.0 起）：其他插件（如 dsh-docker）可以「跑一条命令拿一个终端」，
      // 用于 `docker exec -it <容器> sh` 这类交互式进入。两个入口：
      //   open  —— 在 tty 面板里新开一个标签（会弹面板，命令标签随之持久化重跑）
      //   mount —— 把终端挂进调用方自己的容器（就地嵌入，不弹面板、不进标签栏）
      // 契约见 README「客户端服务契约」；消费方应按 version 校验后再用。
      const disposeTerminal = ctx.provide('ttyTerminal', {
        /** 契约版本：1 = open；2 = 增加 mount（就地嵌入）；3 = open 默认复用同连接同命令的标签。 */
        version: 3,
        /**
         * 新开标签并执行命令。options：
         *   command（必填，单行）· book（连接簿条目名，走 SSH）·
         *   spec（内联 SSH 字段，走 SSH）· label（标签名）· cwd（本地标签工作目录）·
         *   reuse（默认 true：同「连接 + 命令」已有活标签就聚焦它，不再新开）
         * 三者互斥：book > spec > 本地。返回被打开或被复用的标签。
         */
        open(options) {
          // 插件禁用时不提供终端能力（服务端 WS 闸门也会拒绝 spawn）
          if (!entryVisible) return
          const command = normalizeTerminalCommand(options)
          const spawnSpec = buildTerminalSpec(options, command)
          const label = typeof options?.label === 'string' && options.label !== '' ? options.label : undefined
          ensureStyle()
          /*
           * 复用：同一个「连接 + 命令」再开一次 = **聚焦已有标签**，不再堆一个重复的。
           *
           * 动机是实测：容器卡片「终端」按钮连点几下就冒出三个一模一样的 exec 标签，而每个
           * 标签各占一个会话名额——并发上限被白白吃光，接着满屏都是「会话数已达上限」。
           * 真想要并列两个同样的会话，传 `reuse: false` 显式声明。
           */
          if (options?.reuse !== false) {
            const existing = findReusableTab(spawnSpec)
            if (existing !== null) {
              ensureModalVisible()
              switchTab(existing.sid, { user: true })
              return existing
            }
          }
          // 最小化中也要恢复（否则标签加进隐藏的弹窗里，用户看到"点了没反应"）
          ensureModalVisible()
          return addTab(spawnSpec, label)
        },
        /**
         * 把终端挂进 hostEl（就地嵌入，0.15.0）。options 与 open 相同，额外：
         * hostEl 需是 HTMLElement（挂载点，建议 position:relative、有确定尺寸）。
         * 返回 dispose()：调用方在收起自己的容器时调用，结束会话并卸载 DOM。
         * 嵌入终端与面板标签共用连接，但 tty 面板关闭不会波及它。
         */
        mount(hostEl, options) {
          if (!entryVisible) return () => {}
          return mountTerminal(hostEl, options)
        },
      })
      // 面板内挂载位（0.16.0）：其他插件在终端面板右侧挂一块自己的界面（dsh-docker
      // 的容器面板就走这里），终端保持可见。契约见 README「客户端服务契约」。
      const disposePanel = ctx.provide('ttyPanel', {
        /** 契约版本：2 = 增加 minimize()（1 = mountPane + isOpen）。 */
        version: 2,
        /** 面板是否正开着（最小化不算）：调用方据此决定挂进来还是走自己的弹窗。 */
        isOpen() {
          return modalEl !== null && !minimized
        },
        /**
         * 挂一块 pane（同一时刻只有一个，返回的 handle 见函数注释）。
         *
         * `options.ownerSid`（0.18.4，可选）：这块 pane 归属哪个标签——默认当前活动
         * 标签；切换标签时归属别的标签的 pane 会**收起**（DOM 与你 render 的树都保活，
         * 切回来即恢复），传 `null` 表示不隶属任何标签（永远可见）。
         */
        mountPane(options) {
          return mountDockPane(options)
        },
        /**
         * 最小化整个终端面板：弹窗藏起来，但 DOM / WebSocket / xterm 缓冲全保留、会话继续
         * 跑；恢复靠侧边栏「终端」入口（那上面会挂徽标与状态点）。
         *
         * 消费方用它「把舞台让出去」——典型是 dsh-docker 把日志交给会话之后，自动折起终端
         * 让用户看到会话，而不是对着一个盖住会话的弹窗猜「点了没有反应」。
         *
         * @returns 调用之后面板是否处于最小化态（没开、已最小化、或状态不允许时返回 false，
         *   调用方据此决定要不要把指引写进提示文案）。
         */
        minimize() {
          minimizeModal()
          return modalEl !== null && minimized
        },
      })
      return () => {
        entryGate = null
        entryVisible = false
        clearTimeout(hostFallbackTimer)
        hostFallbackTimer = null
        unregisterHostPanel()
        removeFallbackEntry()
        disposePanel()
        disposeTerminal()
        disposeConnbar()
        closeModal()
      }
    }
    return exports
  },
})
