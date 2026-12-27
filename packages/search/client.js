/* eslint-disable */
/**
 * @hyzyn/dsh-search — 浏览器半体：侧边栏「全局搜索」入口 + 命令面板式搜索窗。
 *
 * 面板结构（对齐主流命令面板 / 桌面端搜索窗的观感）：
 *   无边框输入行 → 分组行（最近会话 / 历史会话 / Prompt / MCP 工具 / 快捷操作 / 设置）
 *   → 底部按键提示条。行 = 图标 + 标题（可带副标题）+ 右侧元信息 + 快捷键胶囊。
 *
 * 打开即出内容：最近会话取自浏览器端 sessions 列表快照，快捷操作与设置目录即时渲染；
 * 输入后本地先过滤一遍（零延迟），宿主全文命中再由 /api/dsh-search/query 异步补齐。
 * 纯 DOM 渲染，无构建步骤；宿主经 /plugins/@hyzyn/dsh-search/client.js 提供。
 */
window.__ModuleLoader__.load({
  id: '@hyzyn/dsh-search',
  factory: (require) => {
    const exports = {}

    /* ================================ CSS ================================ */

    const CSS = [
      /*
       * 侧栏入口与宿主面板行（`.panelRow`）**同规格**：入口住在宿主的面板导航里、紧跟固定
       * 面板「插件」，与邻居并排出现，差一个字号或一个灰度都看得出来。
       *
       * 取值一律跟着宿主走、不抄数字：`font:inherit` 拿宿主侧栏字号（14px）、
       * `color:inherit` 拿 `.root` 的主文字色、行内边距与标签间距取宿主的
       * `--dsh-sidebar-*` 几何契约、圆角走 radius token、悬停底色用宿主侧栏自己在用的
       * `--dsw-alias-interactive-bg-hover`。
       *
       * 入口原先是个只读输入框（`cursor:text` + 占位符），与邻居的字号/灰度都不同；这里
       * 改成与「插件」同样的纯文字行：图标 + 标签，点击或键盘激活仍然唤出命令面板。
       */
      '.gs_sidebarSearch{box-sizing:border-box;display:flex;align-items:center;gap:var(--dsh-sidebar-label-gap,6px);width:100%;min-width:0;min-height:32px;padding:5px calc(var(--dsh-sidebar-row-padding,12px) - var(--dsh-sidebar-paint-inset,3px));border:none;border-inline:var(--dsh-sidebar-paint-inset,3px) solid transparent;border-radius:var(--dsw-radius-md);background:0 0;background-clip:padding-box;color:inherit;cursor:pointer;font:inherit;line-height:22px;white-space:nowrap;transition:background-color .12s ease}',
      '.gs_sidebarSearch:hover{background-color:var(--dsw-alias-interactive-bg-hover)}',
      '.gs_sidebarSearch:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}',
      // 图标：宿主宽态面板行是 16px（`sidebar.panel.icon` 的 size），折叠 rail 是 18px；
      // 笔画按宿主的 sprite symbol 口径覆盖成 1（16 viewBox 渲染 16px = 1.0px，与邻居等重）。
      '.gs_sidebarEntryIcon{flex:none;align-items:center;justify-content:center;display:inline-flex;width:16px;height:16px}',
      '.gs_sidebarEntryIcon svg{width:16px;height:16px;stroke-width:1}',
      '.gs_sidebarEntryLabel{overflow:hidden;text-overflow:ellipsis}',
      // （同一根因与修法见 tty D108：search 尚无自己的台账）折叠 rail：宿主的
      // `.collapsed .panelRow` 是 36×36、居中、无左右描边。
      //
      // **切 rail 的时机跟宿主，不跟「点了收起」**：外壳点下收起就给框架打 data-sidebar-collapsed，
      // 但布局到 settle（150ms）之后才落到 rail（宽内容先固定在展开宽度淡出）。跟着属性立刻切，
      // 收起的第一帧只剩图标、还被居中推到冻结宽度的一半——与同栏的「插件 / 插件市场 / 更多」
      // 不在同一拍上（用户报告的效果不一致）。判据用宿主 README 留给集成方的稳定标记
      // data-sidebar-scrollport（**只在展开时**挂在滚动视口上）：淡出阶段它还在 → 保持宽态，
      // settle 后消失 → 与宿主同时切 rail；老宿主没有该标记时 :not() 恒真，退回原行为。
      '[data-sidebar-collapsed] .gs_sidebarSearch:not([data-sidebar-scrollport] *){justify-content:center;width:100%;min-height:36px;padding:0;border-inline:0}',
      '[data-sidebar-collapsed] .gs_sidebarSearch:not([data-sidebar-scrollport] *) .gs_sidebarEntryIcon,[data-sidebar-collapsed] .gs_sidebarSearch:not([data-sidebar-scrollport] *) .gs_sidebarEntryIcon svg{width:18px;height:18px}',
      '[data-sidebar-collapsed] .gs_sidebarSearch:not([data-sidebar-scrollport] *) .gs_sidebarEntryLabel{display:none}',

      /* ---------- 面板骨架 ---------- */
      '.gs_backdrop{z-index:1300;background:var(--dsw-alias-bg-mask-1);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);justify-content:center;align-items:flex-start;display:flex;position:fixed;inset:0;padding:12vh 16px 24px}',
      '.gs_palette{background:var(--dsw-alias-bg-base);border:0;border-radius:16px;width:min(640px,100%);max-height:min(600px,76vh);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary);flex-direction:column;display:flex;overflow:hidden}',
      /* 宿主面板行触发的 launcher：main 槽里的占位节点，只借挂载时机弹浮层，自己不画东西 */
      '.gs_launcher{display:none}',
      '.gs_inputRow{flex:none;align-items:center;gap:10px;padding:14px 16px;border-bottom:.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary);display:flex}',
      '.gs_inputRow:focus-within{color:var(--dsw-alias-label-secondary)}',
      '.gs_inputIcon{flex:none;justify-content:center;align-items:center;display:inline-flex}',
      '.gs_input{flex:1;min-width:0;background:0 0;border:none;outline:none;color:var(--dsw-alias-label-primary);font:inherit;font-size:15px;line-height:22px;padding:0}',
      '.gs_input:focus,.gs_input:focus-visible{outline:none}',
      '.gs_input::placeholder{color:var(--dsw-alias-label-tertiary)}',
      '.gs_list{flex:1;min-height:0;overflow-y:auto;padding:6px 8px 10px;scrollbar-width:thin}',
      '.gs_list::-webkit-scrollbar{width:10px}',
      '.gs_list::-webkit-scrollbar-track{background:transparent}',
      '.gs_list::-webkit-scrollbar-thumb{background:var(--dsw-alias-scrollbar-bg-l2,var(--dsw-alias-border-l2));border:3px solid transparent;border-radius:999px;background-clip:content-box}',
      '.gs_footer{flex:none;align-items:center;gap:14px;padding:8px 14px;border-top:.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;display:flex}',
      '.gs_footerItem{align-items:center;display:inline-flex}',
      '.gs_key{min-width:18px;height:18px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:10px;line-height:1;justify-content:center;align-items:center;margin-right:5px;padding:0 4px;display:inline-flex}',

      /* ---------- 分组与行 ---------- */
      '.gs_group{flex-direction:column;gap:1px;display:flex;padding-top:8px}',
      '.gs_group:first-child{padding-top:2px}',
      // 分组标签是小号标签档（11px + 字距）：字号保留，只补官方成对行高 16，字重按区块标题取 500。
      '.gs_groupLabel{color:var(--dsw-alias-label-tertiary);font-size:11px;font-weight:500;line-height:16px;letter-spacing:.04em;padding:0 10px 5px}',
      // 统一行：图标 + 主列（标题/副标题）+ 右侧元信息 + 快捷键胶囊
      '.gs_row{align-items:center;gap:10px;width:100%;min-height:38px;box-sizing:border-box;background:0 0;border:none;border-radius:var(--dsw-radius-sm);padding:6px 10px;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer;display:flex}',
      '.gs_row:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.gs_row[data-active]{background:var(--dsw-alias-interactive-bg-active)}',
      '.gs_rowIcon{flex:none;color:var(--dsw-alias-label-tertiary);justify-content:center;align-items:center;display:inline-flex}',
      '.gs_row[data-active] .gs_rowIcon{color:var(--dsw-alias-label-secondary)}',
      '.gs_rowMain{flex:1;min-width:0;flex-direction:column;gap:1px;display:flex}',
      // 标题/副标题都是普通行内流：写成 flex 会把「文本 + <mark> + 文本」拆成匿名 flex 项，
      // 高亮词组被拦腰折断
      '.gs_rowTitle{font-weight:500;line-height:1.45;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.gs_rowSub{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.gs_rowMeta{flex:none;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;white-space:nowrap}',
      '.gs_rowChip{flex:none;min-width:22px;height:20px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-tertiary);font-size:11px;font-weight:600;line-height:16px;justify-content:center;align-items:center;padding:0 5px;display:inline-flex}',
      '.gs_rowGhost{color:var(--dsw-alias-label-tertiary);cursor:default}',
      '.gs_rowGhost:hover{background:0 0}',
      '.gs_badge{display:inline-block;border:.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);border-radius:999px;corner-shape:round;padding:0 7px;font-size:10px;line-height:14px;white-space:nowrap;margin-left:8px;vertical-align:middle}',
      // 高亮词是「一个整体」，不能被行尾折断（CJK 会逐字断行 → 词组被劈成两行）
      '.gs_highlight{background:var(--dsw-alias-state-warn-tertiary);color:inherit;border-radius:var(--dsw-radius-xs);padding:0 1px;white-space:nowrap}',
      '.gs_hint{text-align:center;color:var(--dsw-alias-label-tertiary);padding:26px 12px;font-size:12.5px;line-height:18px}',
      '.gs_error{text-align:center;color:var(--dsw-alias-state-error-primary);padding:22px 12px;font-size:12.5px;line-height:18px}',
      '.gs_spinner{width:12px;height:12px;border:1.6px solid var(--dsw-alias-border-l3);border-top-color:var(--dsw-alias-label-tertiary);border-radius:50%;corner-shape:round;animation:gs_spin .8s linear infinite;display:inline-block}',
      '@keyframes gs_spin{to{transform:rotate(360deg)}}',

      /* ---------- toast ---------- */
      '.gs_toast{position:fixed;left:50%;bottom:36px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;background:var(--dsw-alias-bg-layer-2);border:0;color:var(--dsw-alias-label-primary);border-radius:var(--dsw-radius-md);padding:9px 16px;font-size:13px;line-height:20px;box-shadow:var(--dsw-elevation-prominent);max-width:70vw}',
      '.gs_toast[data-kind=ok]{color:var(--dsw-alias-state-success-primary);box-shadow:var(--dsw-elevation-prominent), inset 0 0 0 .5px var(--dsw-alias-state-success-primary)}',
      '.gs_toast[data-kind=error]{color:var(--dsw-alias-state-error-primary);box-shadow:var(--dsw-elevation-prominent), inset 0 0 0 .5px var(--dsw-alias-state-error-primary)}',
    ].join('\n')

    let styleEl
    function ensureStyle() {
      if (document.getElementById('dsh-search-style')) return
      styleEl = document.createElement('style')
      styleEl.id = 'dsh-search-style'
      styleEl.textContent = CSS
      document.head.appendChild(styleEl)
    }

    /* ================================ 国际化 ================================ */

    /*
     * 界面文案走宿主 `@deepseek-ai/dsh-client-locale` 的目录（方案见 docs/i18n.md）。
     * 下面这一对目录由 `scripts/check-i18n.mjs` 静态校验：键集必须与英文一一对应、
     * `{name}` 占位符两边一致、代码里 `t('…')` 用到的键必须在这里有定义。
     * 目录**内联在 client.js 里**（不是 client-src/）：本包没有构建步骤，client.js 就是源；
     * 而且一旦凭空建出 client-src/，仓库级「宿主地址来源」静态规则会停止覆盖 client.js。
     */
    /* ==== dsh-i18n:begin ==== */
    const I18N_NS = 'search'
    const I18N_ZH = {
      'card.name': '全局搜索',
      'card.prompt': 'Prompt 管理',
      'card.mcp': 'MCP 服务器配置',
      'panel.results': '搜索结果',
      'panel.hintSelect': '选择',
      'panel.hintOpen': '打开',
      'panel.hintClose': '关闭',
      'panel.recent': '最近',
      'panel.recentSessions': '最近会话',
      'panel.historySessions': '历史会话',
      'panel.mcpTools': 'MCP 工具',
      'panel.actions': '快捷操作',
      'panel.settings': '设置',
      'panel.untitled': '设置面板',
      'panel.general': '通用设置',
      'panel.generalDesc': '界面与工具的通用选项',
      'panel.models': '模型',
      'panel.modelsDesc': '模型提供商与模型列表管理',
      'panel.plugins': '内置插件',
      'panel.pluginsDesc': '插件清单与插件管理',
      'panel.agentPresets': 'Agent 预设',
      'panel.agentPresetsDesc': '预设方案与角色模板',
      'btn.newSession': '新会话',
      'btn.openFolder': '打开文件夹',
      'btn.openSettings': '打开设置',
      'btn.hideSidebarEntry': '隐藏侧栏入口',
      'btn.showSidebarEntry': '显示侧栏入口',
      'list.justNow': '刚刚',
      'list.minutesAgo': '{count} 分钟前',
      'list.hoursAgo': '{count} 小时前',
      'list.daysAgo': '{count} 天前',
      'list.active': '启用中',
      'list.searching': '搜索会话全文…',
      'list.indexing': '历史索引仍在构建，结果可能不完整。将自动重试几次。',
      'list.indexingEmpty': '历史索引仍在构建，暂时没有找到结果。将自动重试几次。',
      'list.indexingExhausted': '历史索引仍在构建，结果可能不完整。可再次输入关键词重试。',
      'list.indexingExhaustedEmpty': '历史索引仍在构建，暂时没有找到结果。可再次输入关键词重试。',
      'list.partial': '搜索尚未覆盖全部历史会话，结果可能不完整。',
      'list.partialEmpty': '搜索尚未覆盖全部历史会话，暂时没有找到结果。',
      'list.failed': '历史会话搜索暂时失败，其他搜索结果仍可用。',
      'list.failedEmpty': '历史会话搜索暂时失败，请稍后重试。',
      'list.unavailable': '当前宿主没有历史会话搜索服务。',
      'list.hintEmpty': '输入关键词，搜索历史会话、Prompt、MCP 工具和设置面板。',
      'list.hintKeys': '↑↓ 选择，↵ 打开，esc 关闭。',
      'list.empty': '没有找到匹配结果。',
      'msg.copied': '已复制',
      'msg.matchNotLocated': '未能定位到匹配的消息。',
      'msg.openedCard': '已打开「{name}」设置卡片',
      'msg.openedSection': '已打开「{name}」设置分区',
      'msg.sidebarEntryHidden': '已隐藏侧栏入口，⌘/Ctrl + K 仍可搜索',
      'msg.sidebarEntryShown': '已显示侧栏入口',
      'msg.sidebarEntryUnsaved': '侧栏入口已切换，但偏好没能保存（浏览器存储不可用），刷新后会恢复原状',
      'error.newSession': '新建会话失败',
      'error.openSession': '打开会话失败',
      'error.newSessionUnavailable': '当前环境无法新建会话',
      'error.openSessionUnavailable': '当前环境无法直接打开会话',
      'error.openFolderUnavailable': '当前环境无法打开文件夹',
      'error.openSettingsUnavailable': '当前环境无法打开设置',
      'error.copyFailed': '复制失败',
      'placeholder.panel': '搜索会话、设置与工具…',
    }
    const I18N_EN = {
      'card.name': 'Global search',
      'card.prompt': 'Prompt management',
      'card.mcp': 'MCP server configuration',
      'panel.results': 'Search results',
      'panel.hintSelect': 'Select',
      'panel.hintOpen': 'Open',
      'panel.hintClose': 'Close',
      'panel.recent': 'Recent',
      'panel.recentSessions': 'Recent sessions',
      'panel.historySessions': 'Session matches',
      'panel.mcpTools': 'MCP tools',
      'panel.actions': 'Quick actions',
      'panel.settings': 'Settings',
      'panel.untitled': 'Settings panel',
      'panel.general': 'General',
      'panel.generalDesc': 'General options for the interface and tools',
      'panel.models': 'Models',
      'panel.modelsDesc': 'Manage model providers and the model list',
      'panel.plugins': 'Built-in plugins',
      'panel.pluginsDesc': 'Plugin list and plugin management',
      'panel.agentPresets': 'Agent presets',
      'panel.agentPresetsDesc': 'Presets and role templates',
      'btn.newSession': 'New session',
      'btn.openFolder': 'Open folder',
      'btn.openSettings': 'Open settings',
      'btn.hideSidebarEntry': 'Hide sidebar entry',
      'btn.showSidebarEntry': 'Show sidebar entry',
      'list.justNow': 'Just now',
      'list.minutesAgo': '{count} minutes ago',
      'list.hoursAgo': '{count} hours ago',
      'list.daysAgo': '{count} days ago',
      'list.active': 'Active',
      'list.searching': 'Searching session contents…',
      'list.indexing': 'The history index is still building. Search will retry a few times as more results become available.',
      'list.indexingEmpty': 'The history index is still building. No matches yet. Search will retry a few times.',
      'list.indexingExhausted': 'The history index is still building, so results may be incomplete. Re-enter the query to retry.',
      'list.indexingExhaustedEmpty': 'The history index is still building. No matches yet. Re-enter the query to retry.',
      'list.partial': 'Search could not check every session. Results may be incomplete.',
      'list.partialEmpty': 'Search could not check every session. No matches so far.',
      'list.failed': 'History search failed temporarily. Other results are still available.',
      'list.failedEmpty': 'History search failed temporarily. Try again in a moment.',
      'list.unavailable': 'This host has no history-search service.',
      'list.hintEmpty': 'Type to search past sessions, prompts, MCP tools and settings panels.',
      'list.hintKeys': '↑↓ to select, ↵ to open, esc to close.',
      'list.empty': 'No matching results.',
      'msg.copied': 'Copied',
      'msg.matchNotLocated': 'Could not locate the matching message.',
      'msg.openedCard': 'Opened the “{name}” settings card',
      'msg.openedSection': 'Opened the “{name}” settings section',
      'msg.sidebarEntryHidden': 'Sidebar entry hidden — ⌘/Ctrl + K still searches',
      'msg.sidebarEntryShown': 'Sidebar entry shown',
      'msg.sidebarEntryUnsaved': 'Toggled, but the preference could not be saved (browser storage unavailable) — it resets on reload',
      'error.newSession': 'Failed to create a session',
      'error.openSession': 'Failed to open the session',
      'error.newSessionUnavailable': 'This environment cannot create sessions',
      'error.openSessionUnavailable': 'This environment cannot open sessions directly',
      'error.openFolderUnavailable': 'This environment cannot open folders',
      'error.openSettingsUnavailable': 'This environment cannot open settings',
      'error.copyFailed': 'Copy failed',
      'placeholder.panel': 'Search sessions, settings and tools…',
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
     * Sidebar entries created so far. An entry bakes its visible text into
     * `innerHTML` at creation, so a locale switch cannot re-render it the way a
     * slot outlet re-renders: without this set the placeholder and aria-label
     * stay in the language that was active when the page loaded.
     */
    const sidebarEntries = new Set()

    function refreshEntryLabels(entry) {
      if (entry === undefined || entry === null) return
      entry.setAttribute('aria-label', t('card.name'))
      const label = entry.querySelector('.gs_sidebarEntryLabel')
      if (label !== null) label.textContent = t('card.name')
    }

    function refreshAllEntryLabels() {
      for (const entry of sidebarEntries) refreshEntryLabels(entry)
    }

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
        // Entries that already exist were created before this binding; repaint
        // them now and again on every later locale switch.
        refreshAllEntryLabels()
        const disposeSub = typeof i18nCtx.locale.subscribe === 'function'
          ? i18nCtx.locale.subscribe(refreshAllEntryLabels)
          : undefined
        return () => {
          if (disposeSub !== undefined) disposeSub()
          disposeEn()
          disposeZh()
          t = i18nFallback
        }
      })
    }

    /* ================================ 基础工具 ================================ */

    const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
    const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ESC_MAP[c])

    const IS_MAC = /mac|iphone|ipad|ipod/i.test((navigator.platform || '') + ' ' + (navigator.userAgent || ''))
    /** 快捷键胶囊前缀：macOS 用 ⌥，其余平台用 Alt+ */
    const ALT_LABEL = IS_MAC ? '⌥' : 'Alt+'

    /**
     * 快捷操作右侧的快捷键胶囊：**没配 chip 的行不画**。
     * 拼成 `ALT_LABEL + undefined` 时界面上会出现一个「⌥undefined」（issue #33 真机截图里抓到的）。
     */
    function actionChip(action) {
      return typeof action.chip === 'string' && action.chip !== '' ? ALT_LABEL + action.chip : ''
    }

    function relativeTime(value) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      const diff = Date.now() - date.getTime()
      if (diff < 60 * 1000) return t('list.justNow')
      const minutes = Math.floor(diff / (60 * 1000))
      if (minutes < 60) return t('list.minutesAgo', { count: minutes })
      const hours = Math.floor(minutes / 60)
      if (hours < 24) return t('list.hoursAgo', { count: hours })
      const days = Math.floor(hours / 24)
      if (days < 30) return t('list.daysAgo', { count: days })
      return date.toLocaleDateString()
    }

    // 浏览器没有完整 Unicode case fold。这里只做兼容折叠及常见的大小写特例；
    // 定位优先用事件键，摘要高亮优先用宿主提供的原文区间。
    function foldSearchText(value) {
      return String(value == null ? '' : value)
        .normalize('NFKC')
        .toLowerCase()
        .replace(/ß/gu, 'ss')
        .replace(/ς/gu, 'σ')
        .replace(/[\s\0]+/gu, ' ')
    }

    /** Split the host query language into quoted phrases and ordinary terms. */
    function searchTerms(query) {
      const source = String(query == null ? '' : query)
      const terms = []
      // 与独立索引一样，未闭合的引号延续到查询末尾。
      for (const match of source.matchAll(/"([^"]*)"?|(\S+)/gu)) {
        const term = foldSearchText(match[1] ?? match[0]).trim()
        if (term !== '' && !terms.includes(term)) terms.push(term)
      }
      return terms
    }

    /**
     * Build a folded string while retaining UTF-16 offsets into the original.
     * NFKC and sharp-s folding can change code-unit length, so offset arithmetic
     * on the folded text itself is not safe for DOM or server-provided ranges.
     */
    function foldedTextWithMap(value) {
      const source = String(value == null ? '' : value)
      let text = ''
      const starts = []
      const ends = []
      for (const match of source.matchAll(/[\s\0]+|.\p{M}*/gu)) {
        const piece = foldSearchText(match[0])
        text += piece
        for (let i = 0; i < piece.length; i++) {
          starts.push(match.index)
          ends.push(match.index + match[0].length)
        }
      }
      return { text, starts, ends }
    }

    /** Return all term spans in original UTF-16 coordinates; terms may be in any order. */
    function searchTextRanges(text, query) {
      const terms = searchTerms(query)
      if (terms.length === 0) return []
      const mapped = foldedTextWithMap(text)
      const ranges = []
      for (const term of terms) {
        let at = mapped.text.indexOf(term)
        if (at < 0) return []
        const endIndex = at + term.length - 1
        if (mapped.starts[at] === undefined || mapped.ends[endIndex] === undefined) return []
        ranges.push({ start: mapped.starts[at], end: mapped.ends[endIndex] })
      }
      ranges.sort((a, b) => a.start - b.start || a.end - b.end)
      const merged = []
      for (const range of ranges) {
        const previous = merged[merged.length - 1]
        if (previous !== undefined && range.start <= previous.end) previous.end = Math.max(previous.end, range.end)
        else merged.push({ start: range.start, end: range.end })
      }
      return merged
    }

    function validHighlightRanges(value, ranges) {
      if (!Array.isArray(ranges)) return []
      const max = String(value == null ? '' : value).length
      return ranges
        .filter((range) => range && Number.isFinite(range.start) && Number.isFinite(range.end))
        .map((range) => ({
          start: Math.max(0, Math.min(max, Math.trunc(range.start))),
          end: Math.max(0, Math.min(max, Math.trunc(range.end))),
        }))
        .filter((range) => range.start < range.end)
        .sort((a, b) => a.start - b.start || a.end - b.end)
    }

    function highlightedHtml(value, ranges) {
      const source = String(value == null ? '' : value)
      const safe = validHighlightRanges(source, ranges)
      if (safe.length === 0) return esc(source)
      const parts = []
      let cursor = 0
      for (const range of safe) {
        if (range.start < cursor) continue
        parts.push(esc(source.slice(cursor, range.start)))
        parts.push('<mark class="gs_highlight">' + esc(source.slice(range.start, range.end)) + '</mark>')
        cursor = range.end
      }
      parts.push(esc(source.slice(cursor)))
      return parts.join('')
    }

    /**
     * Prefer the server's UTF-16 excerpt spans.  Legacy services omit them, so
     * the same folded matcher is used for the summary fallback (not a DOM regex).
     */
    function highlightHistory(text, query, providedRanges) {
      const value = String(text == null ? '' : text)
      const serverRanges = validHighlightRanges(value, providedRanges)
      return highlightedHtml(value, serverRanges.length > 0 ? serverRanges : searchTextRanges(value, query))
    }

    // 最近标题、Prompt、工具和设置仍逐词标出所有出现位置，不套用历史索引的整组语义。
    function highlightText(text, query) {
      const value = String(text ?? '')
      const words = String(query ?? '').match(/\S+/gu)
      if (!words) return esc(value)
      try {
        const pattern = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
        return highlightedHtml(value, Array.from(value.matchAll(new RegExp(pattern, 'giu')), match => ({
          start: match.index, end: match.index + match[0].length,
        })))
      } catch {
        return esc(value)
      }
    }

    async function api(path, signal) {
      const res = await fetch(path, { cache: 'no-store', signal })
      let body = {}
      try {
        body = await res.json()
      } catch {
        /* 非 JSON 响应 */
      }
      if (!res.ok) {
        throw new Error((body && body.error) || ('HTTP ' + res.status))
      }
      return body
    }

    /* ================================ 图标（24 栅格线性图标，随字号取 16px） ================================ */

    const SVG_OPEN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    const icon = (paths) => SVG_OPEN + paths + '</svg>'

    const ICONS = {
      search: icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>'),
      chat: icon('<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z"/>'),
      file: icon('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8M16 17H8M10 9H8"/>'),
      plug: icon('<path d="M12 22v-4"/><path d="M9 8V2M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z"/>'),
      panelLeft: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>'),
      sliders: icon('<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3"/><path d="M14 2v4M8 10v4M16 18v4"/>'),
      gear: icon('<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7V20a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'),
      newChat: icon('<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a2 2 0 0 0 2.9 2.9L12 14.8l-4 1 1-4z"/>'),
      folder: icon('<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>'),
    }

    /*
     * 侧边栏入口图标单独一份，**不共用** ICONS：ICONS 是 24 栅格按 16px 渲染，线宽折合
     * 1.8×16/24 ≈ 1.2px、图形也只有 10.7px 高；而它左右邻居（rss / tty / docker 的入口）
     * 统一是「16 栅格 + 18×18 + stroke 1.7」，折合线宽 ≈ 1.9px、图形 ≈ 12px。并排放在
     * 侧边栏里，共用那套的放大镜明显偏细偏小。这里把同一形状换算到 16 栅格（中心 7.3、
     * 半径 4.7、手柄到 13.3），套用邻居的尺寸与线宽。面板内部仍用 ICONS 那套。
     */
    /*
     * 侧栏入口图标 = **官方 `search-outline` 的 path 数据，逐字照抄**。
     *
     * 为什么抄数据而不是 `<use href="#dsw-icon-search-outline-regular">`：官方的 symbol 注册表
     * 不是每个 cohort 都有——0.2.1-rc.5（本仓支持的最低档）里**根本没有** `search-outline`，
     * `<use>` 在那档上会渲染成一个空图标（静默消失，比"画得不像"严重得多）。抄 path 是
     * 自包含的：几何与官方逐字相同（墨迹 1.22~14.78，真机实测就是宿主的形状），
     * 而 14 档 cohort 都能用。
     *
     * 出处：宿主 sprite 注册表 `"search-outline": {size: 16, viewBox 0 0 16 16, stroke-width 1}`，
     * 2026-11-14 从 0.2.2-rc.3 的 web-frontend bundle 里取出。
     */
    const ENTRY_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><path d="M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z"/><path d="M10.2991 10.3933 14.7783 14.8725"/></svg>'

    /* ================================ 状态 ================================ */

    const state = {
      query: '',
      loading: false,
      error: '',
      /** 宿主 /query 的三类异步命中 */
      server: { sessions: [], prompts: [], tools: [], panels: [] },
      /** 新服务的完整性；旧服务缺省（undefined）保持旧行为。 */
      sessionStatus: undefined,
      /** 设置目录（打开即用；加载失败时退回服务端 panels） */
      catalog: { ready: false, panels: [] },
    }

    let paletteEl = null
    let listEl = null
    let inputEl = null
    let toastEl = null
    let toastTimer = null
    let searchTimer = null
    let searchSeq = 0
    let activeCtx = null
    let activeCtl = null
    let activeItemIndex = -1
    let currentEntries = []
    let lastFocused = null
    let globalKeyHandler = null
    let sessionUnsubscribe = null
    let sessionRenderTimer = null
    let indexRetryTimer = null
    let indexRetryAttempt = 0
    let indexRetryExhausted = false
    let jumpCtl = null

    const SESSION_STATUSES = new Set(['complete', 'indexing', 'partial', 'failed', 'unavailable'])
    const INDEX_RETRY_DELAYS = [350, 700, 1400, 2800, 5600]
    const normalizeSessionStatus = (value) => SESSION_STATUSES.has(value) ? value : undefined

    /** 宿主布局服务（面板选中 / 退回会话）；老宿主或单测里可能没有。 */
    function layoutService() {
      try {
        return activeCtx && typeof activeCtx.get === 'function' ? activeCtx.get('layout') : undefined
      } catch {
        return undefined
      }
    }

    /**
     * 从主区搜索页退回会话。
     *
     * 页面是宿主的**面板选中态**：只把 DOM 摘掉不会让它消失，必须把选中清回 `null`。
     * 单独抽成一个函数，是因为它有一条**只在真宿主里才看得见**的出口——漏掉它，
     * 用户点完搜索结果会停在搜索页上、看不到会话。
     *
     * @returns 是否真的退了（老宿主没有 layout 服务时 false）。
     */
    function leaveSearchPanel(layout) {
      if (layout === undefined || layout === null || typeof layout.selectPanel !== 'function') return false
      try {
        layout.selectPanel(null)
        return true
      } catch (error) {
        console.warn('[dsh-global-search] leaving the search panel failed:', error)
        return false
      }
    }

    function toast(message, kind) {
      if (toastEl === null || !toastEl.isConnected) {
        toastEl = document.createElement('div')
        toastEl.className = 'gs_toast'
        toastEl.setAttribute('role', 'status')
        document.body.appendChild(toastEl)
      }
      toastEl.textContent = message
      toastEl.dataset.kind = kind || 'info'
      toastEl.style.display = ''
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => {
        toastEl.style.display = 'none'
      }, 2600)
    }

    /* ================================ 侧边栏入口 ================================ */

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
     * 关闭后的极短窗口内忽略入口的 focusin：焦点在入口内部来回移动时
     * （入口 focusin 就是打开路径）不至于把关掉的面板又弹回来。
     */
    let entryFocusMutedUntil = 0

    /** 元素是否在侧边栏搜索入口内部（含入口自身）。 */
    function insideSearchEntry(element) {
      if (!element) return false
      const entry = document.querySelector('[data-dsh-global-search-entry]')
      if (entry === null) return false
      return entry === element || (typeof entry.contains === 'function' && entry.contains(element))
    }

    /* ---------------------------- 侧栏入口的显隐偏好 ---------------------------- */

    /**
     * 侧栏入口的显隐偏好：一份**浏览器本地**的界面偏好，与插件配置（宿主侧、跨浏览器、
     * 影响路由与工具面）不是一回事。
     *
     * 有了宿主面板行之后，这份偏好还剩两件事（issue #33）：
     *   ① **彻底不挂这一行**——宿主的「取消固定」只是把它收进「更多」菜单（随时能取回），
     *      而这里是连注册都不做，⌘/Ctrl+K 与搜索面板照常；
     *   ② 供**兜底路径**判断（老宿主 / 槽一直没出现时的自绘行）走不走同一条隐藏。
     *
     * 读侧只认 `hidden`：缺失 / 脏值 / 存储不可用（隐私模式、配额满）一律当「显示」——
     * 隐藏必须是用户明确表达过的状态，不能由一次读失败猜出来。
     */
    /* ==== sidebar-entry-pref:begin ==== */
    const SIDEBAR_ENTRY_PREF_KEY = 'dsh-search:sidebar-entry'
    const SIDEBAR_ENTRY_HIDDEN = 'hidden'
    const SIDEBAR_ENTRY_SHOWN = 'shown'

    /** 生效的 localStorage 句柄；访问属性本身也可能抛（Safari 隐私模式），一并兜住。 */
    function sidebarEntryStorage() {
      try {
        return typeof window !== 'undefined' ? window.localStorage : undefined
      } catch {
        return undefined
      }
    }

    /** 读取显隐偏好：只有明确写着 `hidden` 才算隐藏。 */
    function readSidebarEntryPref(storage) {
      const target = storage === undefined ? sidebarEntryStorage() : storage
      if (target === undefined || target === null) return SIDEBAR_ENTRY_SHOWN
      try {
        const raw = target.getItem(SIDEBAR_ENTRY_PREF_KEY)
        return raw === SIDEBAR_ENTRY_HIDDEN ? SIDEBAR_ENTRY_HIDDEN : SIDEBAR_ENTRY_SHOWN
      } catch {
        return SIDEBAR_ENTRY_SHOWN
      }
    }

    /** 写入显隐偏好；存储不可用时返回 false（界面据此提示「没能保存」）。 */
    function writeSidebarEntryPref(value, storage) {
      const target = storage === undefined ? sidebarEntryStorage() : storage
      if (target === undefined || target === null) return false
      try {
        target.setItem(SIDEBAR_ENTRY_PREF_KEY, value === SIDEBAR_ENTRY_HIDDEN ? SIDEBAR_ENTRY_HIDDEN : SIDEBAR_ENTRY_SHOWN)
        return true
      } catch {
        return false
      }
    }

    /** 当前是否隐藏（每次现读：面板里的切换与别的标签页的 storage 事件都走这里）。 */
    function sidebarEntryHidden() {
      return readSidebarEntryPref() === SIDEBAR_ENTRY_HIDDEN
    }
    /* ==== sidebar-entry-pref:end ==== */

    function createSidebarEntry() {
      // 与宿主面板行同形：图标 + 文字的整行按钮（原来是只读输入框，字号/灰度与邻居不一致）。
      const entry = document.createElement('button')
      entry.type = 'button'
      entry.dataset.dshGlobalSearchEntry = ''
      entry.dataset.dshKitSidebarRank = String(KIT_SIDEBAR_RANK)
      entry.className = 'gs_sidebarSearch'
      entry.setAttribute('aria-label', t('card.name'))
      entry.title = t('card.name')
      entry.innerHTML = '<span class="gs_sidebarEntryIcon">' + ENTRY_ICON + '</span><span class="gs_sidebarEntryLabel">' + esc(t('card.name')) + '</span>'
      sidebarEntries.add(entry)
      refreshEntryLabels(entry)
      entry.addEventListener('click', (event) => {
        event.preventDefault()
        openPalette()
      })
      entry.addEventListener('focusin', () => {
        if (Date.now() < entryFocusMutedUntil) return
        openPalette()
      })
      return entry
    }

    /* ---------------------------- 侧栏落位（宿主面板导航） ---------------------------- */

    /**
     * kit 家族在宿主面板导航里的次序：小的在前。
     *
     * 四条入口由四个插件各挂各的、加载顺序不定，所以先后不能靠「谁先插」——按下表的值
     * 互相让位（见 `placeInPanelNav`）：今日值得读 < 全局搜索 < 终端 < 容器。
     */
    const KIT_SIDEBAR_RANK = 20
    const KIT_ENTRY = '[data-dsh-kit-sidebar-rank]'

    /**
     * 宿主的面板导航：从宿主的**面板行**（`.panelRow`，类名带 hash 前缀，只能子串匹配）
     * 往上找它所在的 `nav`。
     *
     * 为什么不再挂顶层：入口原先插在侧栏 root 的直接子级（logo 行之后），于是四条入口顶在
     * 侧栏最上面、与宿主的「插件 / 插件市场 / …」分成两段。宿主把面板行渲染在侧栏滚动区里的
     * `nav` 中，**不是 root 的直接子元素**——只看 `root.children` 会找不到。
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

    function placeSidebarEntry(root, entry) {
      if (placeInPanelNav(root, entry)) return true
      // 宿主没有面板导航（老版本 / 版式换过一轮）：退回顶层紧接 logo 行，入口不消失。
      const button = newSessionButton(root)
      if (button === undefined) return false
      if (entry.parentElement !== root) {
        const row = button.closest('[class*="logoRow"]')
        const base = row !== null && row.parentElement === root ? row : button
        const family = Array.from(root.children).filter((el) => el instanceof HTMLElement && el.matches('[data-dsh-global-search-entry], [data-dsh-rss-entry], [data-dsh-taskboard-entry], [data-dsh-ssh-entry]'))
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
      if (typeof document !== 'undefined' && document.querySelector('[data-dsh-global-search-entry]') !== null) return () => {}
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

    /* ---------------------------- 宿主面板入口（首选） ---------------------------- */

    /**
     * 宿主面板列表（`sidebar.panellist`）里的入口 id。
     *
     * 两处注册**必须用同一个字符串**：侧栏行的 `id` 与 keyed `main` 的 `key` 靠它配对
     * （宿主按 id 把按钮派发到 main），对不上就是「点得动、但主区什么都不出现」。
     */
    const SEARCH_PANEL_ID = 'dsh-search'

    /**
     * 默认落位：宿主里固定面板「插件」是 order 0、永不折叠，官方面板（自动化任务等）
     * 都排在它后面；order 5 让搜索行落在「插件」之后、官方面板之前——与 kit 家族入口
     * 现在的位置一致（issue #33：默认落位不变）。
     */
    const SEARCH_PANEL_ORDER = 4

    /**
     * 等宿主槽就绪的窗口（毫秒）。
     *
     * 槽是**声明感知**的：`slots.inject()` 在槽出现之前不回调。老宿主（或宿主把槽换了名）
     * 永远不会回调，所以过了这个窗口还没注册上就退回自绘入口——入口不能因为槽缺席而消失。
     */
    const HOST_PANEL_GRACE_MS = 1500

    /** React 只在注册宿主槽时才需要（命令面板那半边是纯 DOM）。 */
    let reactLib
    function react() {
      if (reactLib === undefined) reactLib = require('react')
      return reactLib
    }

    /** 侧栏图标：宿主按 `size` 渲染；几何与邻居同一套（16 栅格、stroke 1，见 ENTRY_ICON）。 */
    function SearchPanelIcon(props) {
      const React = react()
      const size = props !== null && typeof props === 'object' && typeof props.size === 'number' ? props.size : 16
      return React.createElement('span', {
        'aria-hidden': 'true',
        style: { display: 'inline-flex', width: size, height: size },
        dangerouslySetInnerHTML: { __html: ENTRY_ICON },
      })
    }

    /**
     * 宿主面板行被点击时的那一拍：**弹浮层，然后把面板选中退回会话**。
     *
     * 为什么需要这一层：宿主的行点击只有 `selectPanel(id)` 一个动作（见
     * `dsh-client-ui-sidebar` 的 `PanelRow`），没有「点行弹浮层」的钩子。所以「这条行归宿主
     * 管（取消固定 / 收进更多 / 排序）」与「点行弹浮层」本来互斥；这里借一个**空的主区页**
     * 当扳机：选中它 → 立刻弹浮层 → 立刻退回会话。2026-12-08 真机实测（8ms 采样 64 帧）：
     * 主区没有出现空帧、会话 ~2ms 回来、浮层 ~30ms 弹出；代价是会话视图重挂一次
     * （草稿与焦点实测无损）。
     *
     * @returns 浮层是否打开（打不开也照样把面板退回去，不留一个空页）。
     */
    function launchSearchPalette() {
      let opened = false
      try {
        openPalette()
        opened = true
      } catch (error) {
        console.warn('[dsh-global-search] opening the palette from the panel row failed:', error)
      }
      leaveSearchPanel(layoutService())
      return opened
    }

    /**
     * main 槽里的「搜索页」——它只当扳机，**不渲染搜索界面**（界面是覆盖层浮层）。
     * React 只借它的挂载时机跑一次 launcher；DOM 交给一个不可见的占位节点。
     */
    function GlobalSearchPage() {
      const React = react()
      React.useEffect(() => {
        launchSearchPalette()
      }, [])
      return React.createElement('div', { className: 'gs_launcher', 'aria-hidden': 'true' })
    }

    /** 已注册的宿主槽句柄；null = 没注册。 */
    let hostPanelState = null
    /** 宿主行是否真的注册上了（`sidebar.panellist` 的 inject 回调跑过）。 */
    let hostPanelRegistered = false
    /** 等槽的窗口；null = 没在等。 */
    let hostFallbackTimer = null

    /** 宿主面板槽是否可用（老宿主没有 slots 服务，或没有这两个槽）。 */
    function canUseHostPanel() {
      const slots = slotsService()
      return slots !== undefined && typeof slots.inject === 'function' && typeof slots.register === 'function'
    }

    /**
     * 注册宿主的标准面板入口：`sidebar.panellist`（侧栏行）+ `main`（主区搜索页）。
     *
     * 为什么这是首选（issue #33）：注册之后**取消固定 / 收进更多 / 排序都由宿主负责**，
     * 按面板行识别入口的第三方侧栏管理插件也能正常识别这一行。
     *
     * @returns 槽服务在不在（false = 老宿主，调用方走自绘兜底）。
     */
    function registerHostPanel() {
      if (hostPanelState !== null) return true
      if (!canUseHostPanel()) return false
      const slots = slotsService()
      const disposers = []
      try {
        disposers.push(slots.inject('sidebar.panellist', () => {
          hostPanelRegistered = true
          // 槽晚于兜底窗口到达时，把已经挂上的自绘入口摘掉——否则一行会变两行
          disposeSidebarEntry()
          return slots.register({
            name: 'sidebar.panellist',
            id: SEARCH_PANEL_ID,
            order: SEARCH_PANEL_ORDER,
            label: () => t('card.name'),
          }, SearchPanelIcon)
        }))
        disposers.push(slots.inject('main', () => slots.register({
          name: 'main',
          key: SEARCH_PANEL_ID,
        }, GlobalSearchPage)))
      } catch (error) {
        console.warn('[dsh-global-search] host panel registration failed:', error)
        for (const dispose of disposers) {
          try {
            dispose()
          } catch {
            /* 已经退订 */
          }
        }
        return false
      }
      hostPanelState = { disposers }
      return true
    }

    /** 退订宿主面板入口（隐藏偏好 / 插件卸载）。 */
    function unregisterHostPanel() {
      if (hostPanelState === null) return
      const { disposers } = hostPanelState
      hostPanelState = null
      hostPanelRegistered = false
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          /* 已经退订 */
        }
      }
    }

    /**
     * 入口形态决策（纯函数：三个出口各有落点，便于用例钉住）。
     *
     * - `hidden`：用户把它收起来了 → 宿主行与自绘行都不出现；
     * - `host-panel`：宿主有面板槽 → 走标准机制（首选）；
     * - `self-drawn`：老宿主没有面板槽 → 退回自绘入口，入口不消失。
     */
    function entryModeFor(input) {
      if (input.hidden) return 'hidden'
      return input.hostPanel ? 'host-panel' : 'self-drawn'
    }

    /* ---------------------------- 挂载 / 卸载（热切换） ---------------------------- */

    /** 当前挂在侧栏里的入口；`null` = 没挂（用户隐藏了，或宿主没有侧栏）。 */
    let sidebarEntryHandle = null

    /** 摘掉入口（幂等）：卸载函数抛错只记一行警告，句柄照样清空（插件卸载路径也走它）。 */
    function disposeSidebarEntry() {
      if (sidebarEntryHandle === null) return false
      try {
        sidebarEntryHandle()
      } catch (error) {
        console.warn('[dsh-global-search] sidebar entry dispose failed:', error)
      }
      sidebarEntryHandle = null
      return true
    }

    /**
     * 按「隐藏偏好 + 宿主能力」把入口摆好（幂等）。
     *
     * 摘掉的只是**入口这一行**：快捷键监听、命令面板、路由一律照旧——「收起来」不等于
     * 关掉插件（issue #33 的保底诉求）。
     *
     * @returns 生效的形态（'hidden' / 'host-panel' / 'self-drawn'），便于用例与日志归因。
     */
    function syncSidebarEntry() {
      clearTimeout(hostFallbackTimer)
      hostFallbackTimer = null
      const mode = entryModeFor({ hidden: sidebarEntryHidden(), hostPanel: canUseHostPanel() })
      if (mode === 'hidden') {
        unregisterHostPanel()
        disposeSidebarEntry()
        return mode
      }
      if (mode === 'host-panel') {
        registerHostPanel()
        disposeSidebarEntry()
        armHostPanelFallback()
        return mode
      }
      if (sidebarEntryHandle === null) sidebarEntryHandle = mountSidebarEntry()
      return mode
    }

    /**
     * 槽是声明感知的：`slots.inject()` 在槽出现前不回调，老宿主上可能永远不回调。
     * 过一个窗口还没注册上就退回自绘入口——入口不能因为槽缺席而消失。
     */
    function armHostPanelFallback() {
      clearTimeout(hostFallbackTimer)
      hostFallbackTimer = setTimeout(() => {
        hostFallbackTimer = null
        if (hostPanelRegistered || sidebarEntryHidden() || sidebarEntryHandle !== null) return
        sidebarEntryHandle = mountSidebarEntry()
      }, HOST_PANEL_GRACE_MS)
    }

    /** 面板里的「隐藏 / 显示侧栏入口」：写偏好 → 立刻生效 → 提示。 */
    function toggleSidebarEntry() {
      const next = sidebarEntryHidden() ? SIDEBAR_ENTRY_SHOWN : SIDEBAR_ENTRY_HIDDEN
      const saved = writeSidebarEntryPref(next)
      syncSidebarEntry()
      // 存不下来就只报这一句：状态已经切了，但下次打开页面会回到原状，不能只说「已隐藏」。
      if (!saved) {
        toast(t('msg.sidebarEntryUnsaved'), 'error')
        return
      }
      toast(t(next === SIDEBAR_ENTRY_HIDDEN ? 'msg.sidebarEntryHidden' : 'msg.sidebarEntryShown'), 'ok')
    }

    /* ================================ 本地数据源 ================================ */

    /**
     * 浏览器端会话列表快照（ctx.sessions.list）。
     * 形状不稳定时不抛错，只是「没有最近会话」——面板其余部分照常可用。
     */
    function readSessionSummaries() {
      const sessions = activeCtx && activeCtx.sessions
      const store = sessions && sessions.list
      if (!store) return []
      let snapshot
      try {
        snapshot = typeof store.getSnapshot === 'function'
          ? store.getSnapshot()
          : (typeof store.get === 'function' ? store.get() : undefined)
      } catch {
        return []
      }
      if (!snapshot || typeof snapshot.byId !== 'object' || snapshot.byId === null || !Array.isArray(snapshot.ids)) return []
      const rows = []
      for (const id of snapshot.ids) {
        const row = snapshot.byId[id]
        if (!row) continue
        if (row.origin === 'subagent') continue
        // 空会话（新建后没说过话）不算「最近会话」
        if (row.blank) continue
        rows.push({
          id,
          title: row.displayTitle || row.title || id,
          time: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
        })
      }
      rows.sort((a, b) => b.time - a.time)
      return rows
    }

    /** 侧边栏「添加工作区」按钮：目录选择器插件缺席时按钮不存在，动作随之隐藏。 */
    function findWorkspaceAddButton() {
      const scope = document.querySelector('[data-pane="sidebar"], [class*="sidebarCol"]') || document
      const buttons = scope.querySelectorAll('button[aria-label]')
      for (const button of buttons) {
        const label = button.getAttribute('aria-label') || ''
        if (/工作区|workspace/i.test(label)) return button
      }
      return null
    }

    /**
     * GUI 自己的「新会话 / 打开会话」服务（dsh-client-ui-workspace 注册的 cordis Service）。
     * 它才会复用当前工作区的空会话、创建后选中并在主区切过去；只调 sessions.create()
     * 是「建了但不选」，用户看到的就是点击没反应。
     *
     * 0.1.6 起「打开会话」也归它（`openSession`）——会话域的 `sessions.open()` 已移除。
     */
    function uiWorkspaceService() {
      try {
        const ctx = activeCtx
        if (!ctx) return undefined
        let service = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : undefined
        if (service === undefined) service = ctx.uiWorkspace
        if (service === undefined || service === null) return undefined
        // 两个能力任一可用即可（老版本 uiWorkspace 可能只有 startSession）
        return typeof service.startSession === 'function' || typeof service.openSession === 'function' ? service : undefined
      } catch {
        return undefined
      }
    }

    function canCreateSession() {
      if (uiWorkspaceService() !== undefined) return true
      const sessions = activeCtx && activeCtx.sessions
      if (sessions && typeof sessions.create === 'function') return true
      const root = sidebarRoot()
      return root !== undefined && newSessionButton(root) !== undefined
    }

    /** 新会话：优先走 GUI 服务，其次点侧边栏按钮，最后才自己建并选中。 */
    async function runNewSession() {
      const uiWorkspace = uiWorkspaceService()
      if (uiWorkspace !== undefined) {
        try {
          await uiWorkspace.startSession()
          return
        } catch (error) {
          console.warn('[dsh-global-search] uiWorkspace.startSession failed:', error)
        }
      }
      const root = sidebarRoot()
      const button = root === undefined ? undefined : newSessionButton(root)
      if (button !== undefined) {
        button.click()
        return
      }
      const sessions = activeCtx && activeCtx.sessions
      if (sessions && typeof sessions.create === 'function') {
        try {
          const id = await sessions.create()
          // create 只建不选：必须再 open，否则界面停在原会话上
          if (id !== undefined && id !== null && typeof sessions.open === 'function') sessions.open(id)
          return
        } catch (error) {
          toast(error && error.message ? error.message : t('error.newSession'), 'error')
          return
        }
      }
      toast(t('error.newSessionUnavailable'), 'error')
    }

    function runOpenFolder() {
      const button = findWorkspaceAddButton()
      if (button === null) {
        toast(t('error.openFolderUnavailable'), 'error')
        return
      }
      button.click()
    }

    async function runOpenSettings() {
      if (!settingsEntryAvailable()) {
        toast(t('error.openSettingsUnavailable'), 'error')
        return
      }
      if (await openSettingsDialog() === null) toast(t('error.openSettingsUnavailable'), 'error')
    }

    /** 快捷操作：可用性在渲染时判定，不可用的行不出现（宁缺毋滥）。 */
    const QUICK_ACTIONS = [
      {
        id: 'new-session',
        get title() { return t('btn.newSession') },
        icon: 'newChat',
        code: 'KeyN',
        chip: 'N',
        keywords: ['new', 'chat', 'session', '新建', '新会话', '聊天', '对话'],
        available: () => canCreateSession(),
        run: () => runNewSession(),
      },
      {
        id: 'open-folder',
        get title() { return t('btn.openFolder') },
        icon: 'folder',
        code: 'KeyO',
        chip: 'O',
        keywords: ['folder', 'workspace', 'open', '文件夹', '目录', '工作区', '打开'],
        available: () => findWorkspaceAddButton() !== null,
        run: () => runOpenFolder(),
      },
      {
        id: 'open-settings',
        get title() { return t('btn.openSettings') },
        icon: 'sliders',
        code: 'Comma',
        chip: ',',
        keywords: ['settings', 'preference', 'config', '设置', '偏好', '配置'],
        available: () => settingsEntryAvailable(),
        run: () => runOpenSettings(),
      },
      {
        /*
         * 侧栏入口的显隐（issue #33）：宿主的面板列表管不到插件自绘的入口，这里给一条
         * 等价于「收起来」的操作。标题**随状态翻转**——隐藏之后同一行就是「显示侧栏入口」，
         * 用户找回来的地方和藏起来的地方是同一处，不需要记快捷键。
         */
        id: 'toggle-sidebar-entry',
        get title() { return sidebarEntryHidden() ? t('btn.showSidebarEntry') : t('btn.hideSidebarEntry') },
        icon: 'panelLeft',
        keywords: ['sidebar', 'entry', 'hide', 'show', 'panel', '侧栏', '侧边栏', '入口', '隐藏', '显示', '收起'],
        available: () => true,
        run: () => toggleSidebarEntry(),
      },
    ]

    let catalogAttemptAt = 0

    /**
     * 设置目录：进面板时拉一次，成功后常驻内存。
     * 失败不锁死——宿主还是旧版本（没有 /catalog 路由）时，下次打开面板再试一次；
     * 期间退回服务端 /query 的 panels（旧行为），面板其余部分照常可用。
     */
    async function loadCatalog() {
      if (state.catalog.ready) return
      const now = Date.now()
      if (now - catalogAttemptAt < 3000) return
      catalogAttemptAt = now
      try {
        const data = await api('/api/dsh-search/catalog')
        state.catalog = { ready: true, panels: Array.isArray(data.panels) ? data.panels : [] }
      } catch {
        return
      }
      if (paletteEl !== null) render()
    }

    /* ================================ 条目构建 ================================ */

    function toolServerName(name) {
      const parts = String(name == null ? '' : name).split('__')
      return parts.length >= 3 ? parts[1] : ''
    }

/**
     * showSubtitle=false 用于空查询下的一级大类（对齐参考图的单行设置行）。
     * sectionIndex = 该大类在注册表里的序号，与设置窗导航按钮顺序一致（文本匹配失败时的兜底）。
     */
    function entryFromPanel(panel, showSubtitle, sectionIndex) {
      const titles = Array.isArray(panel.titles) && panel.titles.length > 0 ? panel.titles : [panel.name]
      return {
        kind: 'panel',
        icon: panel.kind === 'section' ? 'sliders' : 'gear',
        title: highlightText(panel.name, state.query),
        subtitle: showSubtitle && panel.description ? highlightText(panel.description, state.query) : '',
        payload: {
          titles,
          section: panel.kind === 'section',
          name: panel.name,
          index: typeof sectionIndex === 'number' ? sectionIndex : -1,
        },
      }
    }

    /**
     * 官方设置大类的兜底清单：只在宿主没提供 /api/dsh-search/catalog 时用
     * （宿主本体是旧版本、路由尚未注册，或目录请求失败）。五个大类都是 DSH 内置的，
     * 有它「设置」分组才不会空着；插件卡片仍由 /query 的 panels 补齐。
     *
     * `name` / `description` 是**要显示**的文案，必须走 t()，所以这里现取现建（不能做成
     * 模块级常量——那时 `t` 还没绑定，语言一切换就露中文）；`titles` / `keywords` 是拿去匹配
     * 宿主已渲染 DOM 的**宿主标签**，与语言无关，zh/en 都留着。
     */
    const fallbackSections = () => [
      { id: 's-general', kind: 'section', name: t('panel.general'), titles: ['通用设置', 'General'], keywords: ['general', '通用', '设置', '常规', '基础'], description: t('panel.generalDesc') },
      { id: 's-models', kind: 'section', name: t('panel.models'), titles: ['模型', 'Models'], keywords: ['model', 'models', '模型', '提供商', 'provider', '推理'], description: t('panel.modelsDesc') },
      { id: 's-plugins', kind: 'section', name: t('panel.plugins'), titles: ['内置插件', 'Built-in plugins'], keywords: ['plugin', 'plugins', '插件', '内置插件', '扩展'], description: t('panel.pluginsDesc') },
      { id: 's-agent-presets', kind: 'section', name: t('panel.agentPresets'), titles: ['Agent 预设', 'Agent presets'], keywords: ['agent', 'preset', '预设', 'agent preset', 'agentpresets'], description: t('panel.agentPresetsDesc') },
    ]

    /* ---------- 设置目录：实时 slots 注册表 + 宿主目录 + 兜底清单 ---------- */

    /** 客户端 slots 服务（SlotRegistry）：设置大类是它的 settings.section 列表槽。 */
    function slotsService() {
      try {
        const ctx = activeCtx
        if (!ctx) return undefined
        let service = typeof ctx.get === 'function' ? ctx.get('slots') : undefined
        if (service === undefined) service = ctx.slots
        return service !== undefined && service !== null && typeof service.entries === 'function' ? service : undefined
      } catch {
        return undefined
      }
    }

    /** slot 的 label 可能是字符串，也可能是 thunk（注册方随语言环境重新注册）。 */
    function slotLabel(value) {
      if (typeof value === 'string') return value
      if (typeof value === 'function') {
        try {
          const out = value()
          return typeof out === 'string' ? out : ''
        } catch {
          return ''
        }
      }
      return ''
    }

    /**
     * 实时枚举设置一级大类（settings.section 槽）。
     * 这是拿到第三方大类的唯一来源——皮肤 / 宠物 / 侧边卡片 / Web 插件 这些
     * 插件注册的大类在宿主静态目录里根本不存在。顺序与设置窗导航一致（按 order 排序），
     * 因此第 N 条对应导航第 N 个按钮。
     */
    function liveSections() {
      const slots = slotsService()
      if (slots === undefined) return []
      let entries
      try {
        entries = slots.entries('settings.section')
      } catch {
        return []
      }
      if (!Array.isArray(entries)) return []
      const rows = []
      for (const entry of entries) {
        const options = entry && typeof entry.options === 'object' && entry.options !== null ? entry.options : {}
        const label = slotLabel(options.label)
        const id = typeof options.id === 'string' ? options.id : ''
        if (label === '' && id === '') continue
        rows.push({
          id: id || label,
          order: typeof options.order === 'number' ? options.order : 0,
          label: label || id,
        })
      }
      rows.sort((a, b) => a.order - b.order)
      return rows
    }

    /** 宿主目录；拿不到（宿主没有 /catalog 路由）就退回内置兜底清单。 */
    function catalogPanels() {
      if (state.catalog.panels.length > 0) return state.catalog.panels
      if (state.catalog.ready) return []
      return fallbackSections()
    }

    /**
     * 分组来源：
     * - sections：实时 slots 大类（含第三方插件注册的），用目录里的关键词 / 描述做补充；
     *   slots 拿不到时退回目录里的官方大类。
     * - cards：目录里的插件卡片（只在搜索时列）。
     */
    function panelSource() {
      const catalog = catalogPanels()
      const meta = new Map()
      for (const panel of catalog) {
        for (const title of [panel.name].concat(panel.titles || [])) {
          if (!meta.has(title)) meta.set(title, panel)
        }
      }
      const live = liveSections()
      const sections = live.length > 0
        ? live.map((row) => {
            const known = meta.get(row.label) || meta.get(row.id)
            return {
              id: row.id,
              kind: 'section',
              name: row.label,
              titles: known ? (known.titles || [known.name]) : [row.label],
              keywords: (known && known.keywords ? known.keywords : []).concat(row.id === row.label ? [] : [row.id]),
              description: known ? known.description : '',
            }
          })
        : catalog.filter((panel) => panel.kind === 'section')
      return {
        sections,
        cards: catalog.filter((panel) => panel.kind !== 'section'),
      }
    }

    function matchesPanel(panel, query) {
      return [panel.name].concat(panel.titles || [], panel.keywords || [], [panel.description]).join(' ').toLowerCase().includes(query)
    }

    /**
     * 设置分组：本地过滤（零延迟）+ 服务端 panels 按 id / 标题去重补齐。
     * 空查询只列设置一级大类（对齐桌面端搜索窗的「设置」组）。
     */
    function panelEntries(searching) {
      const query = state.query.trim().toLowerCase()
      const source = panelSource()
      const pool = searching ? source.sections.concat(source.cards) : source.sections
      const out = []
      const seenIds = new Set()
      const seenNames = new Set()
      for (const panel of pool) {
        if (searching && !matchesPanel(panel, query)) continue
        const sectionIndex = panel.kind === 'section' ? source.sections.indexOf(panel) : -1
        out.push(entryFromPanel(panel, searching, sectionIndex))
        seenIds.add(panel.id)
        seenNames.add(String(panel.name).toLowerCase())
      }
      if (searching) {
        for (const panel of state.server.panels) {
          if (seenIds.has(panel.id) || seenNames.has(String(panel.name).toLowerCase())) continue
          out.push(entryFromPanel(panel, true, panel.kind === 'section' ? 0 : -1))
        }
      }
      // 设置大类一条都不能少（第三方插件注册的也在里面），列表本来就可滚动
      return out.slice(0, 14)
    }

    function matchesAction(action, query) {
      if (query === '') return true
      return [action.title].concat(action.keywords).some((text) => String(text).toLowerCase().includes(query))
    }

    /**
     * 「最近」分组最多列几条。
     *
     * 早先空查询只放 4 条（怕「设置」大类被挤出首屏），真机反馈是**太少**——侧边栏里
     * 明明有一屏会话，面板打开却只看到 4 条，还得再搜一次。列表本来就能滚（`.gs_list`
     * 是 `overflow-y:auto`），所以这里放到 8 条：首屏仍是「最近 + 快捷操作」，
     * 「设置」大类往下滚一格就到，换来的是打开面板就能看见一周内的会话。
     *
     * 上界与快捷键胶囊对齐：`⌥/Alt + 1…9` 只有 9 个数字键，再多也编不出快捷键。
     */
    const RECENT_SESSION_LIMIT = 8

    /** 只有历史正文命中携带摘要、事件坐标；最近标题没有这些定位信息。 */
    function historyEntry(item, query) {
      const value = item || {}
      return {
        kind: 'session',
        icon: 'chat',
        title: highlightHistory(value.snippet || value.id, query, value.highlights),
        meta: relativeTime(value.time),
        payload: {
          id: value.id,
          snippet: value.snippet || value.id,
          ...(Object.hasOwn(value, 'seq') ? { seq: value.seq } : {}),
          ...(value.field === 'prompt' || value.field === 'response' ? { field: value.field } : {}),
          ...(Array.isArray(value.highlights) ? { highlights: value.highlights } : {}),
        },
      }
    }

    function entryIdentity(entry) {
      if (!entry || !entry.kind) return ''
      const payload = entry.payload || {}
      // 宿主按会话聚合，最近标题也按同一 id 去重；重试后最佳事件可能已换。
      if (entry.kind === 'session') return 'session:' + payload.id
      if (entry.kind === 'action') return 'action:' + String(payload.actionId ?? '')
      if (entry.kind === 'tool') return 'tool:' + String(payload.name ?? '')
      if (entry.kind === 'prompt') return 'prompt:' + payload.id
      if (entry.kind === 'panel') return 'panel:' + String(payload.index ?? '') + ':' + String((payload.titles || []).join('|'))
      return entry.kind
    }

    /** 空查询展示最近会话、快捷操作和设置；有查询时再补全文命中。 */
    function buildGroups() {
      const searching = state.query.trim() !== ''
      const query = state.query.trim().toLowerCase()
      const groups = []

      const serverSessionIds = new Set(state.server.sessions.map((item) => item.id))
      const recents = readSessionSummaries()
        .filter((row) => !serverSessionIds.has(row.id))
        .filter((row) => !searching || String(row.title).toLowerCase().includes(query))
        .slice(0, RECENT_SESSION_LIMIT)

      if (recents.length > 0) {
        groups.push({
          label: searching ? t('panel.recentSessions') : t('panel.recent'),
          entries: recents.map((row, index) => ({
            kind: 'session',
            icon: 'chat',
            title: highlightText(row.title, state.query),
            meta: relativeTime(row.time),
            chip: index < 9 ? ALT_LABEL + String(index + 1) : '',
            payload: { id: row.id },
          })),
        })
      }

      if (searching && state.server.sessions.length > 0) {
        groups.push({
          label: t('panel.historySessions'),
          entries: state.server.sessions.map((item) => historyEntry(item, state.query)),
        })
      }

      if (searching && state.server.prompts.length > 0) {
        groups.push({
          label: 'Prompt',
          entries: state.server.prompts.map((item) => ({
            kind: 'prompt',
            icon: 'file',
            title: highlightText(item.name, state.query) + (item.active ? '<span class="gs_badge">' + t('list.active') + '</span>' : ''),
            subtitle: highlightText(item.snippet || item.description || '', state.query),
            payload: { id: item.id ?? item.name, copy: item.snippet || item.description || '' },
          })),
        })
      }

      if (searching && state.server.tools.length > 0) {
        groups.push({
          label: t('panel.mcpTools'),
          entries: state.server.tools.map((item) => ({
            kind: 'tool',
            icon: 'plug',
            title: highlightText(item.name, state.query),
            subtitle: item.description ? highlightText(item.description, state.query) : '',
            meta: toolServerName(item.name),
            payload: { name: item.name },
          })),
        })
      }

      const actions = QUICK_ACTIONS.filter((action) => {
        try {
          return action.available() && matchesAction(action, query)
        } catch {
          return false
        }
      })
      if (actions.length > 0) {
        groups.push({
          label: t('panel.actions'),
          entries: actions.map((action) => ({
            kind: 'action',
            icon: action.icon,
            title: action.title,
            chip: actionChip(action),
            payload: { actionId: action.id },
          })),
        })
      }

      const panels = panelEntries(searching)
      if (panels.length > 0) groups.push({ label: t('panel.settings'), entries: panels })

      return groups
    }

    /** Status copy is deliberately separate from the generic empty state. */
    function sessionStatusMessage(empty) {
      const status = state.sessionStatus
      if (status === 'indexing') {
        if (indexRetryExhausted) return t(empty ? 'list.indexingExhaustedEmpty' : 'list.indexingExhausted')
        return t(empty ? 'list.indexingEmpty' : 'list.indexing')
      }
      if (status === 'partial') return t(empty ? 'list.partialEmpty' : 'list.partial')
      if (status === 'failed') return t(empty ? 'list.failedEmpty' : 'list.failed')
      if (status === 'unavailable') return t('list.unavailable')
      return ''
    }

    /* ================================ 渲染 ================================ */

    function rowHtml(entry, index) {
      const iconHtml = entry.icon ? '<span class="gs_rowIcon">' + (ICONS[entry.icon] || '') + '</span>' : ''
      const metaHtml = entry.meta ? '<span class="gs_rowMeta">' + esc(entry.meta) + '</span>' : ''
      const chipHtml = entry.chip ? '<span class="gs_rowChip">' + esc(entry.chip) + '</span>' : ''
      const subHtml = entry.subtitle ? '<span class="gs_rowSub">' + entry.subtitle + '</span>' : ''
      return '<div class="gs_row" role="option" id="gs_opt_' + index + '" data-index="' + index + '" aria-selected="false">' +
        iconHtml +
        '<span class="gs_rowMain"><span class="gs_rowTitle">' + entry.title + '</span>' + subHtml + '</span>' +
        metaHtml + chipHtml +
        '</div>'
    }

    function render() {
      if (paletteEl === null) return
      const list = listEl
      if (list === null) return
      const previousActiveIdentity = activeItemIndex >= 0 ? entryIdentity(currentEntries[activeItemIndex]) : ''
      const previousListScrollTop = list.scrollTop
      const previousRow = list.querySelector?.('[data-active]')?.getBoundingClientRect()
      const viewport = list.getBoundingClientRect?.()
      const renderQuery = state.query.trim()
      const groups = buildGroups()
      currentEntries = []

      if (state.error !== '') {
        list.innerHTML = '<div class="gs_error">' + esc(state.error) + '</div>'
        inputEl?.removeAttribute('aria-activedescendant')
        activeItemIndex = -1
        return
      }

      const parts = []
      const statusHint = renderQuery === '' ? '' : sessionStatusMessage(false)
      if (statusHint !== '') {
        parts.push('<div class="gs_hint" role="status" aria-live="polite">' + esc(statusHint) + '</div>')
      }
      let index = 0
      for (const group of groups) {
        parts.push('<div class="gs_group">')
        if (group.label) parts.push('<div class="gs_groupLabel">' + esc(group.label) + '</div>')
        for (const entry of group.entries) {
          currentEntries.push(entry)
          parts.push(rowHtml(entry, index))
          index += 1
        }
        parts.push('</div>')
      }

      if (state.loading) {
        parts.push('<div class="gs_group"><div class="gs_row gs_rowGhost"><span class="gs_rowIcon"><span class="gs_spinner"></span></span><span class="gs_rowMain"><span class="gs_rowTitle">' + t('list.searching') + '</span></span></div></div>')
      }

      if (currentEntries.length === 0 && !state.loading) {
        const status = renderQuery === '' ? '' : sessionStatusMessage(true)
        list.innerHTML = '<div class="gs_hint"' + (status ? ' role="status" aria-live="polite"' : '') + '>' + esc(status || (renderQuery === ''
          ? t('list.hintEmpty') + '\n' + t('list.hintKeys')
          : t('list.empty'))).replace(/\n/gu, '<br />') + '</div>'
        inputEl?.removeAttribute('aria-activedescendant')
        activeItemIndex = -1
        return
      }

      list.innerHTML = parts.join('')
      list.querySelectorAll('.gs_row[data-index]').forEach((el) => {
        const itemIndex = Number(el.dataset.index)
        el.addEventListener('click', () => activateEntry(currentEntries[itemIndex]))
        el.addEventListener('mousemove', () => {
          if (activeItemIndex !== itemIndex) setActiveItem(itemIndex)
        })
      })
      const restoredIndex = previousActiveIdentity === ''
        ? -1
        : currentEntries.findIndex((entry) => entryIdentity(entry) === previousActiveIdentity)
      const nextIndex = restoredIndex >= 0 ? restoredIndex : (currentEntries.length > 0 ? 0 : -1)
      if (nextIndex >= 0) setActiveItem(nextIndex, false)
      else {
        activeItemIndex = -1
        inputEl?.removeAttribute('aria-activedescendant')
      }
      // 重试可能在选中项上方插入一整组。原行可见时保持它的位置，用户已滚开时不抢滚动。
      list.scrollTop = restoredIndex < 0 ? 0 : previousListScrollTop
      if (restoredIndex >= 0 && previousRow && viewport && previousRow.bottom > viewport.top && previousRow.top < viewport.bottom) {
        const row = list.querySelector('[data-active]')
        if (row) list.scrollTop += row.getBoundingClientRect().top - previousRow.top
      }
    }

    function setActiveItem(index, scroll = true) {
      if (listEl === null) return
      const rows = listEl.querySelectorAll('.gs_row[data-index]')
      rows.forEach((row) => {
        const rowIndex = Number(row.dataset.index)
        if (rowIndex === index) {
          row.setAttribute('data-active', '')
          row.setAttribute('aria-selected', 'true')
        } else {
          row.removeAttribute('data-active')
          row.setAttribute('aria-selected', 'false')
        }
      })
      activeItemIndex = index
      const active = rows[index]
      if (active === undefined) return
      if (inputEl !== null) inputEl.setAttribute('aria-activedescendant', 'gs_opt_' + String(index))
      if (!scroll) return
      try {
        active.scrollIntoView({ block: 'nearest' })
      } catch {
        /* 滚动失败不阻塞 */
      }
    }

    function moveActiveItem(delta) {
      if (currentEntries.length === 0) return
      const next = activeItemIndex < 0
        ? (delta > 0 ? 0 : currentEntries.length - 1)
        : Math.min(currentEntries.length - 1, Math.max(0, activeItemIndex + delta))
      setActiveItem(next)
    }

    /* ================================ 打开条目 ================================ */

    /**
     * 打开会话 = 一次**视图导航**。
     *
     * DSH 0.1.6 把视图选中项搬出了会话域（会话控制器自己的注释：「view selection remains
     * outside the Controller」），`sessions.open()` 也随之从契约里消失——命令面板于是
     * 全部走「当前环境无法直接打开会话」那条 toast，点会话没反应且看不出为什么。
     * 新宿主用 `uiWorkspace.openSession(target)`；老宿主（≤0.1.5）仍只有 `sessions.open`。
     */
    function openSession(id, hit) {
      const query = state.query
      const uiWorkspace = uiWorkspaceService()
      const sessions = activeCtx && activeCtx.sessions
      const canOpenViaWorkspace = uiWorkspace !== undefined && typeof uiWorkspace.openSession === 'function'
      const canOpenViaSessions = sessions !== undefined && sessions !== null && typeof sessions.open === 'function'
      if (!canOpenViaWorkspace && !canOpenViaSessions) {
        toast(t('error.openSessionUnavailable'), 'error')
        return
      }
      try {
        if (canOpenViaWorkspace) uiWorkspace.openSession(id)
        else sessions.open(id)
        closePalette()
        // 最近项只承诺打开会话，标题不一定在正文中。
        if (!hit || !Object.hasOwn(hit, 'snippet')) return
        const controller = new AbortController()
        jumpCtl = controller
        jumpToSessionText(query, hit, controller.signal).catch(() => false).then((located) => {
          if (jumpCtl !== controller) return
          jumpCtl = null
          if (!located && !controller.signal.aborted) toast(t('msg.matchNotLocated'))
        })
      } catch (error) {
        toast(error && error.message ? error.message : t('error.openSession'), 'error')
      }
    }

    async function activateEntry(entry) {
      if (!entry) return
      if (entry.kind === 'session') {
        openSession(entry.payload.id, entry.payload)
        return
      }
      if (entry.kind === 'action') {
        const action = QUICK_ACTIONS.find((item) => item.id === entry.payload.actionId)
        closePalette()
        if (action) await action.run()
        return
      }
      if (entry.kind === 'prompt') {
        const copy = entry.payload.copy
        closePalette()
        const jumped = await openSettingsCard(['Prompt 管理', 'Prompt Management'])
        if (jumped) {
          toast(t('msg.openedCard', { name: t('card.prompt') }), 'ok')
        } else {
          copyText(copy)
        }
        return
      }
      if (entry.kind === 'tool') {
        const name = entry.payload.name
        closePalette()
        const jumped = await openSettingsCard(['MCP 服务器配置', 'MCP Server Configuration'])
        if (jumped) {
          toast(t('msg.openedCard', { name: t('card.mcp') }), 'ok')
        } else {
          copyText(name)
        }
        return
      }
      if (entry.kind === 'panel') {
        const isSection = entry.payload.section === true
        const titles = entry.payload.titles
        const label = titles[0] || t('panel.untitled')
        closePalette()
        const jumped = isSection ? await openSettingsSection(titles, entry.payload.index) : await openSettingsCard(titles)
        if (jumped) {
          toast(isSection ? t('msg.openedSection', { name: label }) : t('msg.openedCard', { name: label }), 'ok')
        } else {
          copyText(label)
        }
      }
    }

    function copyText(text) {
      if (!text) return
      const done = () => toast(t('msg.copied'), 'ok')
      const fail = () => toast(t('error.copyFailed'), 'error')
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(done, fail)
      } else {
        try {
          const textarea = document.createElement('textarea')
          textarea.value = text
          document.body.appendChild(textarea)
          textarea.select()
          document.execCommand('copy')
          textarea.remove()
          done()
        } catch {
          fail()
        }
      }
    }

    /* ================================ 查询 ================================ */

    function cancelIndexRetry(resetAttempt = true) {
      if (indexRetryTimer !== null) {
        clearTimeout(indexRetryTimer)
        indexRetryTimer = null
      }
      if (resetAttempt) {
        indexRetryAttempt = 0
        indexRetryExhausted = false
      }
    }

    function scheduleIndexRetry(query, seq) {
      cancelIndexRetry(false)
      if (state.sessionStatus !== 'indexing' || paletteEl === null || !paletteEl.isConnected) return
      const delay = INDEX_RETRY_DELAYS[indexRetryAttempt]
      if (delay === undefined) {
        indexRetryExhausted = true
        return
      }
      indexRetryAttempt += 1
      indexRetryTimer = setTimeout(() => {
        indexRetryTimer = null
        if (seq !== searchSeq || state.query.trim() !== query || paletteEl === null || !paletteEl.isConnected) return
        runSearch(true)
      }, delay)
    }

    async function runSearch(isIndexRetry = false) {
      const query = state.query.trim()
      const seq = ++searchSeq
      if (!isIndexRetry) cancelIndexRetry()
      if (query === '') {
        state.server = { sessions: [], prompts: [], tools: [], panels: [] }
        state.sessionStatus = undefined
        state.error = ''
        state.loading = false
        render()
        return
      }
      // 取消上一个仍在途的请求，避免服务器端堆积扫描
      activeCtl?.abort()
      const controller = new AbortController()
      activeCtl = controller
      // 最少 2 个字符才发起查询（按码点计，CJK 单字不触发全量扫描）
      if ([...query].length < 2) {
        state.server = { sessions: [], prompts: [], tools: [], panels: [] }
        state.sessionStatus = undefined
        state.error = ''
        state.loading = false
        render()
        return
      }
      if (!isIndexRetry) {
        state.loading = true
        state.error = ''
        render()
      }
      try {
        const data = await api('/api/dsh-search/query?q=' + encodeURIComponent(query), controller.signal)
        if (seq !== searchSeq) return
        state.server = {
          sessions: data.sessions || [],
          prompts: data.prompts || [],
          tools: data.tools || [],
          panels: data.panels || [],
        }
        state.sessionStatus = normalizeSessionStatus(data.sessionStatus)
        if (state.sessionStatus === 'indexing') scheduleIndexRetry(query, seq)
        else cancelIndexRetry()
      } catch (error) {
        if (seq !== searchSeq) return
        if (error && error.name === 'AbortError') return
        state.error = error.message || String(error)
        state.server = { sessions: [], prompts: [], tools: [], panels: [] }
        state.sessionStatus = undefined
        cancelIndexRetry()
      } finally {
        if (seq === searchSeq) {
          state.loading = false
          render()
        }
      }
    }

    /* ================================ 面板开关 ================================ */

    function subscribeSessionStore() {
      if (sessionUnsubscribe !== null) return
      const sessions = activeCtx && activeCtx.sessions
      const store = sessions && sessions.list
      if (!store || typeof store.subscribe !== 'function') return
      try {
        sessionUnsubscribe = store.subscribe(() => {
          // 回调可能在渲染中途触发：下一次任务再重绘
          if (sessionRenderTimer !== null) return
          sessionRenderTimer = setTimeout(() => {
            sessionRenderTimer = null
            if (paletteEl !== null) render()
          }, 0)
        })
      } catch {
        sessionUnsubscribe = null
      }
    }

    function unsubscribeSessionStore() {
      if (sessionUnsubscribe !== null) {
        try {
          sessionUnsubscribe()
        } catch {
          /* 释放失败不阻塞 */
        }
        sessionUnsubscribe = null
      }
      if (sessionRenderTimer !== null) {
        clearTimeout(sessionRenderTimer)
        sessionRenderTimer = null
      }
    }

    function focusInput() {
      if (inputEl === null) return
      try {
        inputEl.focus()
      } catch {
        /* 聚焦失败不阻塞 */
      }
    }

    /** 一次搜索会话的初始状态（打开浮层前清一遍，避免上一轮的命中串进来）。 */
    function resetSearchSession() {
      cancelIndexRetry()
      if (jumpCtl !== null) {
        jumpCtl.abort()
        jumpCtl = null
      }
      activeCtl?.abort()
      state.query = ''
      state.server = { sessions: [], prompts: [], tools: [], panels: [] }
      state.sessionStatus = undefined
      state.error = ''
      state.loading = false
      activeItemIndex = -1
    }

    /**
     * 建搜索面板的 DOM 与交互：输入行 → 结果列表 → 底部按键提示。
     *
     * 单独抽成函数是因为它由两个时机复用：正常打开浮层，以及宿主面板行触发的
     * launcher（`launchSearchPalette`）。
     *
     * @returns `{ panel, input, list }`：调用方负责把它插进 `.gs_backdrop` 并登记三个全局引用。
     */
    function buildSearchPanel() {
      const panel = document.createElement('div')
      panel.className = 'gs_palette'
      panel.setAttribute('role', 'dialog')
      panel.setAttribute('aria-modal', 'true')
      panel.setAttribute('aria-label', t('card.name'))
      panel.innerHTML =
        '<div class="gs_inputRow">' +
          '<span class="gs_inputIcon">' + ICONS.search + '</span>' +
          '<input class="gs_input" type="text" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="gs_list" placeholder="' + esc(t('placeholder.panel')) + '" autocomplete="off" spellcheck="false" />' +
        '</div>' +
        '<div class="gs_list" id="gs_list" role="listbox" aria-label="' + esc(t('panel.results')) + '"></div>' +
        '<div class="gs_footer">' +
          '<span class="gs_footerItem"><kbd class="gs_key">↑</kbd><kbd class="gs_key">↓</kbd>' + t('panel.hintSelect') + '</span>' +
          '<span class="gs_footerItem"><kbd class="gs_key">↵</kbd>' + t('panel.hintOpen') + '</span>' +
          '<span class="gs_footerItem"><kbd class="gs_key">esc</kbd>' + t('panel.hintClose') + '</span>' +
        '</div>'

      const input = panel.querySelector('.gs_input')
      const list = panel.querySelector('.gs_list')
      input.addEventListener('input', () => {
        state.query = input.value
        // A new query invalidates both the in-flight request and any indexing
        // retry immediately; waiting for the debounce would let old results
        // write back into the newly typed query.
        searchSeq += 1
        activeCtl?.abort()
        cancelIndexRetry()
        state.server = { sessions: [], prompts: [], tools: [], panels: [] }
        state.sessionStatus = undefined
        // 防抖期间也不能先显示“没有找到”，否则冷查询会闪现假空态。
        state.loading = [...state.query.trim()].length >= 2
        state.error = ''
        activeItemIndex = -1
        list.scrollTop = 0
        inputEl?.removeAttribute('aria-activedescendant')
        // 本地候选零延迟重绘；宿主全文命中防抖后补齐
        render()
        clearTimeout(searchTimer)
        searchTimer = setTimeout(runSearch, 220)
      })
      input.addEventListener('keydown', (event) => {
        if (event.isComposing) return
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          moveActiveItem(event.key === 'ArrowDown' ? 1 : -1)
          return
        }
        if (event.key === 'Enter') {
          event.preventDefault()
          const entry = activeItemIndex >= 0 ? currentEntries[activeItemIndex] : undefined
          if (entry !== undefined) {
            activateEntry(entry)
            return
          }
          clearTimeout(searchTimer)
          runSearch()
        }
      })
      // 点空白处不丢焦点：保持键盘可用
      panel.addEventListener('mousedown', (event) => {
        if (event.target === panel) event.preventDefault()
      })
      return { panel, input, list }
    }

    function openPalette() {
      if (paletteEl !== null && paletteEl.isConnected) {
        focusInput()
        return
      }
      resetSearchSession()

      const backdrop = document.createElement('div')
      backdrop.className = 'gs_backdrop'
      backdrop.addEventListener('mousedown', (event) => {
        if (event.target === backdrop) closePalette()
      })

      const view = buildSearchPanel()
      backdrop.appendChild(view.panel)
      document.body.appendChild(backdrop)
      paletteEl = backdrop
      listEl = view.list
      inputEl = view.input
      lastFocused = document.activeElement

      setTimeout(focusInput, 0)
      render()
      loadCatalog()
      subscribeSessionStore()
    }

    function closePalette() {
      cancelIndexRetry()
      if (jumpCtl !== null) {
        jumpCtl.abort()
        jumpCtl = null
      }
      searchSeq += 1
      activeCtl?.abort()
      activeCtl = null
      clearTimeout(searchTimer)
      if (paletteEl === null) return
      unsubscribeSessionStore()
      paletteEl.remove()
      paletteEl = null
      listEl = null
      inputEl = null
      activeItemIndex = -1
      currentEntries = []
      // 还原焦点，但绝不还给侧边栏入口：入口的 focusin 会立刻把面板重新打开，
      // 表现为「点不掉」。顺手在极短窗口内屏蔽入口的 focusin。
      const restoreTarget = lastFocused
      lastFocused = null
      entryFocusMutedUntil = Date.now() + 250
      if (restoreTarget && typeof restoreTarget.focus === 'function' && document.contains(restoreTarget) && !insideSearchEntry(restoreTarget)) {
        try {
          restoreTarget.focus()
        } catch {
          /* 还原焦点失败不阻塞 */
        }
      }
    }

    /* ---------- 键盘：全局快捷键 ---------- */

    /**
     * 全局（capture 阶段）按键：
     *   ⌘/Ctrl+K 开关面板；esc 关闭；
     *   ⌥/Alt+数字 打开第 N 条「最近会话」；⌥/Alt+N / O / , 触发对应快捷操作。
     * 用 event.code 判定（macOS 上 ⌥+数字/字母会变成特殊字符，key 不可靠）。
     */
    function onGlobalKeydown(event) {
      if (event.isComposing) return
      if ((event.metaKey || event.ctrlKey) && !event.altKey && String(event.key).toLowerCase() === 'k') {
        event.preventDefault()
        event.stopPropagation()
        if (paletteEl !== null && paletteEl.isConnected) focusInput()
        else openPalette()
        return
      }
      if (paletteEl === null || !paletteEl.isConnected) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closePalette()
        return
      }
      if (!event.altKey || event.metaKey || event.ctrlKey) return
      const digit = /^Digit([1-9])$/.exec(event.code || '')
      if (digit !== null) {
        const entry = currentEntries[Number(digit[1]) - 1]
        if (entry?.kind === 'session' && entry.chip === ALT_LABEL + digit[1]) {
          event.preventDefault()
          activateEntry(entry)
        }
        return
      }
      const code = String(event.code || '')
      const hit = code === 'Comma'
        ? QUICK_ACTIONS.find((action) => action.chip === ',')
        : QUICK_ACTIONS.find((action) => action.code === code)
      if (hit !== undefined && hit.available()) {
        event.preventDefault()
        closePalette()
        hit.run()
      }
    }

    /* ================================ 跳转到设置 ================================ */

    function waitFor(predicate, timeout = 4000, signal) {
      return new Promise((resolve) => {
        const startedAt = Date.now()
        let timer = null
        let settled = false
        const finish = (value) => {
          if (settled) return
          settled = true
          if (timer !== null) clearInterval(timer)
          signal?.removeEventListener('abort', onAbort)
          resolve(value)
        }
        const onAbort = () => finish(null)
        if (signal?.aborted) {
          finish(null)
          return
        }
        timer = setInterval(() => {
          let value
          try {
            value = predicate()
          } catch {
            value = null
          }
          if (value) {
            finish(value)
            return
          }
          if (Date.now() - startedAt > timeout) {
            finish(null)
          }
        }, 60)
        signal?.addEventListener('abort', onAbort, { once: true })
      })
    }

    /**
     * 设置入口有两代形态，**0.2.1 换了**（真机实测，2026-10-20）。
     *
     * - DSH ≤0.2.0：侧边栏底部是设置 shell 自己的触发器 `button[aria-haspopup="dialog"]`，
     *   点一下直接开设置窗。
     * - DSH ≥0.2.1：`settings.launcher` 这个单值槽被账号菜单占住（`ui-settings-account` 的
     *   AccountMenu），于是侧边栏底部那个按钮变成 `aria-haspopup="menu"`、可访问名「账号菜单」，
     *   **设置窗是菜单里的第一项**（「设置 ⌥⌘,」）。这时整页 `button[aria-haspopup="dialog"]`
     *   的个数是 **0**——旧实现据此判「当前环境无法打开设置」，所有设置跳转于是全部退化成
     *   「把条目名复制到剪贴板」，用户看到的就是「点了没反应」。
     *
     * 所以入口判定必须是三档：宿主命令（不依赖 DOM 形态）→ dialog 触发器（老宿主）→
     * 账号菜单里的「设置」项（新宿主）。
     */
    const SETTINGS_MENU_LABELS = ['设置', 'Settings']
    const ACCOUNT_MENU_LABELS = ['账号菜单', 'Account menu', '账户菜单']

    /** 设置窗本体。宿主给它标了 `data-shortcut-modal="settings"`（快捷键模态判定用的同一标记）。 */
    function settingsDialogEl() {
      return document.querySelector('[role="dialog"][data-shortcut-modal="settings"]')
        || document.querySelector('[data-shortcut-modal="settings"]')
    }

    function sidebarScope() {
      return document.querySelector('[data-pane="sidebar"], [class*="sidebarCol"]') || document
    }

    /** 老宿主（≤0.2.0）的直连触发器。 */
    function findSettingsDialogTrigger() {
      const scope = sidebarScope()
      return scope.querySelector('button[aria-haspopup="dialog"]') || document.querySelector('button[aria-haspopup="dialog"]')
    }

    /** 新宿主（≥0.2.1）的账号菜单按钮：侧边栏底部、`aria-haspopup="menu"`、可访问名「账号菜单」。 */
    function findAccountMenuTrigger() {
      const candidates = [...sidebarScope().querySelectorAll('button[aria-haspopup="menu"]')]
      for (const label of ACCOUNT_MENU_LABELS) {
        const hit = candidates.find((btn) => (btn.getAttribute('aria-label') || '').trim() === label)
        if (hit !== undefined) return hit
      }
      // 宿主换了可访问名时按位置兜底：侧边栏里最后一个菜单按钮就是底部那一行（账号菜单在 footArea）。
      return candidates.length > 0 ? candidates[candidates.length - 1] : null
    }

    /** 菜单项按文本找（菜单是 portal 到 body 的，所以整页找）。 */
    function findMenuItem(texts, scope) {
      const root = scope || document
      for (const item of root.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')) {
        const text = (item.textContent || '').replace(/\s+/g, ' ').trim()
        if (text !== '' && texts.some((label) => text.startsWith(label) || text.includes(label))) return item
      }
      return null
    }

    /** 宿主注册的 `shortcuts` 服务（0.2.1 起官方有 `settings.open` 命令，最稳的一条路）。 */
    function shortcutsService() {
      try {
        const ctx = activeCtx
        if (!ctx) return undefined
        const service = typeof ctx.get === 'function' ? ctx.get('shortcuts') : ctx.shortcuts
        return service !== undefined && service !== null ? service : undefined
      } catch {
        return undefined
      }
    }

    /**
     * 走宿主的 `settings.open` 命令开设置窗。
     * 设置窗已开时**不能**调用：那条命令的 resolve 在 `modal === "settings"` 时是「关掉最上层模态」。
     */
    function invokeSettingsCommand() {
      const service = shortcutsService()
      const registry = service === undefined ? undefined : service.registry
      if (registry === undefined || registry === null || typeof registry.invoke !== 'function') return false
      if (settingsDialogEl() !== null) return false
      try {
        registry.invoke('settings.open', { modal: null, region: 'page', target: document.body })
        return true
      } catch {
        return false
      }
    }

    /** 新宿主：点开账号菜单 → 点「设置」。开错了菜单就原样收起，不把别人的菜单留在屏幕上。 */
    async function openSettingsViaAccountMenu() {
      const trigger = findAccountMenuTrigger()
      if (trigger === null) return false
      const wasOpen = trigger.getAttribute('aria-expanded') === 'true'
      if (!wasOpen) trigger.click()
      const entry = await waitFor(() => findMenuItem(SETTINGS_MENU_LABELS))
      if (entry === null) {
        if (!wasOpen) {
          try {
            trigger.click()
          } catch {
            /* 收不起来也不阻塞：下一次打开设置会重试 */
          }
        }
        return false
      }
      entry.click()
      return (await waitFor(() => settingsDialogEl())) !== null
    }

    /** 打开设置窗并返回它（已经开着就直接返回）。三档入口见上面的注释。 */
    async function openSettingsDialog() {
      const existing = settingsDialogEl()
      if (existing !== null) return existing
      if (invokeSettingsCommand()) {
        const opened = await waitFor(() => settingsDialogEl())
        if (opened !== null) return opened
      }
      const trigger = findSettingsDialogTrigger()
      if (trigger !== null) {
        if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click()
        const opened = await waitFor(() => settingsDialogEl())
        if (opened !== null) return opened
      }
      if (await openSettingsViaAccountMenu()) return settingsDialogEl()
      return null
    }

    /** 「打开设置」这条快捷操作是否可用（入口形态与语言无关，只看有没有一条能走的路）。 */
    function settingsEntryAvailable() {
      return settingsDialogEl() !== null
        || findSettingsDialogTrigger() !== null
        || findAccountMenuTrigger() !== null
        || shortcutsService() !== undefined
    }

    function findButtonByText(selector, texts, scope) {
      const root = scope || document
      const candidates = root.querySelectorAll(selector)
      for (const el of candidates) {
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim()
        if (texts.some((item) => text.includes(item))) return el
      }
      return null
    }

    function findSettingsSectionButton(scope) {
      return findNavSectionButton(['插件', 'Plugins'], scope)
    }

    /**
     * 在设置窗口侧边栏找到目标一级大类的导航按钮。
     * 先按标题文本打分（精确 > 前缀 > 包含），全不命中时退回「注册顺序第 index 个」——
     * 第三方大类的本地化标题与注册 label 万一不一致，靠顺序也能定位。
     */
    function findNavSectionButton(titleTexts, scope, index) {
      const root = (scope && scope.tagName === 'NAV' ? scope : (scope?.querySelector('nav') || scope)) || document
      const wanted = (titleTexts || []).filter((item) => item)
      const buttons = []
      for (const btn of root.querySelectorAll('button')) {
        const text = (btn.textContent || '').replace(/\s+/g, ' ').trim()
        const looksLikeNav = /sidebar-nav|section|nav/i.test(btn.className) || btn.closest('nav') !== null || btn.hasAttribute('aria-current') || btn.getAttribute('role') === 'tab'
        if (!looksLikeNav || text === '') continue
        buttons.push({ btn, text })
      }
      let best = null
      let bestScore = 0
      for (const candidate of buttons) {
        for (const item of wanted) {
          const score = candidate.text === item
            ? 4
            : (candidate.text.startsWith(item) || item.startsWith(candidate.text) ? 3 : (candidate.text.includes(item) ? 2 : (item.includes(candidate.text) ? 1 : 0)))
          if (score > bestScore) {
            bestScore = score
            best = candidate.btn
          }
        }
      }
      if (best !== null && bestScore >= 2) return best
      if (typeof index === 'number' && index >= 0 && index < buttons.length) return buttons[index].btn
      return best
    }

    /** 打开设置对话框并导航到指定一级大类（侧边栏 nav 按钮）。 */
    async function openSettingsSection(titleTexts, index) {
      const panel = await openSettingsDialog()
      if (panel === null) {
        console.warn('[dsh-global-search] openSettingsSection: settings dialog not found')
        return false
      }
      let sectionButton = await waitFor(() => findNavSectionButton(titleTexts, panel, index))
      if (sectionButton === null) {
        sectionButton = await waitFor(() => findButtonByText('button', titleTexts, panel.querySelector('nav') || panel))
      }
      if (sectionButton === null) {
        console.warn('[dsh-global-search] openSettingsSection: nav section not found: ' + titleTexts.join(' / '))
        return false
      }
      sectionButton.click()
      try {
        sectionButton.scrollIntoView({ block: 'center', behavior: 'smooth' })
      } catch {
        /* 滚动失败不阻塞 */
      }
      return true
    }

    function findCardHeader(titleTexts, scope) {
      const root = scope || document
      const buttons = root.querySelectorAll('button')
      for (const btn of buttons) {
        const text = (btn.textContent || '').replace(/\s+/g, ' ').trim()
        const looksLikeCardHeader = btn.hasAttribute('aria-expanded') || /cardHeader|header/i.test(btn.className)
        if (looksLikeCardHeader && titleTexts.some((item) => text.includes(item))) return btn
      }
      return null
    }

    /**
     * 命令面板里的「设置卡片」条目如何落到真实界面。
     *
     * DSH ≤0.1.5：插件的设置卡片在 **设置 → 插件 → 插件配置** 标签页里，按卡片标题点开折叠。
     * DSH ≥0.1.6-alpha.2：配置搬到了**侧边栏「插件」页**（ui-plugin-manager）——每个插件是一条
     * bundle 行，点进该插件后，行的「配置」入口（aria-label="配置 <行 id>"）打开配置页。
     * 因此先走新路径，失败再退回旧路径，两代都能跳。
     */

    /** 命令面板条目标题 → 插件管理页里的插件短名。 */
    const PLUGIN_MANAGER_IDS = [
      ['MCP 服务器配置', 'mcp'],
      ['Prompt 管理', 'prompt'],
      ['环境变量 / 密钥管理', 'env'],
      ['Profile 管理', 'profile'],
      ['RSS / 新闻聚合', 'rss'],
      ['Codegraph 集成', 'codegraph'],
      ['Docker 容器面板', 'docker'],
    ]

    /** 文本**完全相等**的按钮（findButtonByText 是 includes，短名会误配，这里要精确）。 */
    function findExactButton(texts, scope) {
      const root = scope || document
      for (const btn of root.querySelectorAll('button')) {
        const text = (btn.textContent || '').replace(/\s+/g, ' ').trim()
        if (text !== '' && texts.some((item) => text === item)) return btn
      }
      return null
    }

    /** 侧边栏一级入口（新版的「插件」页就在侧边栏，与终端 / 容器同级）。 */
    function findSidebarEntry(texts) {
      const scope = document.querySelector('[data-pane="sidebar"], [class*="sidebar"]') || document
      return findExactButton(texts, scope) || findExactButton(texts, document)
    }

    /** 走 DSH ≥0.1.6 的侧边栏「插件」页打开某个插件的配置页。 */
    async function openPluginManagerCard(titleTexts) {
      const id = PLUGIN_MANAGER_IDS.find(([title]) => titleTexts.includes(title))
      const entry = findSidebarEntry(['插件', 'Plugins'])
      if (entry === null && id === undefined) return false
      if (entry !== null) {
        entry.click()
        const ready = await waitFor(() => {
          const text = document.body.textContent || ''
          return text.includes('添加插件') || text.includes('Add plugin')
        })
        if (ready === null) return false
      }
      if (id === undefined) return false
      const pkg = await waitFor(() => findExactButton([id[1]]))
      if (pkg === null) return false
      pkg.click()
      const configure = await waitFor(() => (
        document.querySelector('[aria-label^="配置 "]') || document.querySelector('[aria-label^="Configure "]')
      ))
      if (configure === null) return false
      configure.click()
      return true
    }

    async function openSettingsCard(titleTexts) {
      if (await openPluginManagerCard(titleTexts)) return true

      const panel = await openSettingsDialog()
      if (panel === null) {
        console.warn('[dsh-global-search] openSettingsCard: settings dialog not found')
        return false
      }

      let sectionButton = await waitFor(() => findSettingsSectionButton(panel))
      if (sectionButton === null) {
        sectionButton = await waitFor(() => findButtonByText('button', ['插件', 'Plugins'], panel.querySelector('nav') || panel))
      }
      if (sectionButton === null) {
        console.warn('[dsh-global-search] openSettingsCard: plugins section not found')
        return false
      }
      sectionButton.click()

      let tab = await waitFor(() => findButtonByText('button[role="tab"]', ['插件配置', 'Plugin configuration'], panel))
      if (tab === null) {
        tab = await waitFor(() => findButtonByText('button', ['插件配置', 'Plugin configuration'], panel))
      }
      if (tab === null) {
        console.warn('[dsh-global-search] openSettingsCard: configurable tab not found')
        return false
      }
      tab.click()

      let card = await waitFor(() => findCardHeader(titleTexts, panel))
      if (card === null) {
        card = await waitFor(() => findButtonByText('button', titleTexts, panel))
      }
      if (card === null) {
        console.warn('[dsh-global-search] openSettingsCard: card not found: ' + titleTexts.join(' / '))
        return false
      }
      if (card.getAttribute('aria-expanded') !== 'true') {
        card.click()
      }
      try {
        card.scrollIntoView({ block: 'center', behavior: 'smooth' })
      } catch {
        /* 滚动失败不阻塞 */
      }
      return true
    }

    /* ================================ 跳转到会话内文字 ================================ */

    const sleep = (ms, signal) => new Promise((resolve) => {
      if (signal?.aborted) {
        resolve()
        return
      }
      let timer = setTimeout(done, ms)
      const onAbort = () => done()
      function done() {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }
      signal?.addEventListener('abort', onAbort, { once: true })
    })

    /**
     * 在会话滚动容器内查找包含关键词的消息块。
     * 严格以 scroller 为根：绝不在 body / 侧边栏范围里找——侧边栏会话标题
     * 常含相同关键词，宽泛匹配会把用户带离会话内容。
     */
    function messageAncestor(node) {
      const parent = node?.parentElement
      // 不使用整个 turn、chat 或滚动容器拼接相邻消息。
      return parent?.closest?.('[data-chat-flow-kind], [data-message-id], [class*="flowItem"], [class*="messageBody"]') || parent
    }

    const SKIP_TEXT = '[hidden], [aria-hidden="true"], [data-turn-process-hidden], [data-chat-empty], ' +
      '[data-chat-group-part="reasoning"], [data-variant="think"], textarea, input, [contenteditable="true"], [data-composer]'

    function rowMatchesField(row, field) {
      if (!row || row.matches?.(SKIP_TEXT) || row.closest?.(SKIP_TEXT)) return false
      if (row.getAttribute?.('data-chat-group-part') === 'reasoning') return false
      const kind = row.getAttribute?.('data-chat-flow-kind')
      if (!kind) return true
      if (field === 'prompt') return kind === 'user' || kind === 'steering'
      if (field === 'response') return kind === 'assistant-step'
      return kind === 'user' || kind === 'steering' || kind === 'assistant-step'
    }

    function visibleTextParts(row) {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
      const parts = []
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (node.parentElement?.closest?.(SKIP_TEXT)) continue
        parts.push(node.nodeValue || '')
      }
      return parts
    }

    function *messageRows(scroller, field) {
      const keyed = scroller.querySelectorAll('[data-chat-node-key]')
      if (keyed.length) {
        for (const row of keyed) {
          if (rowMatchesField(row, field)) yield [row, visibleTextParts(row)]
        }
        return // 有键但全被过滤时，不降级为整屏文本搜索。
      }
      const walker = document.createTreeWalker(scroller, NodeFilter.SHOW_TEXT)
      const rows = new Map()
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (node.parentElement?.closest?.(SKIP_TEXT)) continue
        const row = messageAncestor(node)
        if (row === scroller || !rowMatchesField(row, field)) continue
        const existing = rows.get(row)
        if (existing === undefined) rows.set(row, [node.nodeValue || ''])
        else existing.push(node.nodeValue || '')
      }
      yield* rows
    }

    /** 先满足整组词和引号，再用原样摘录消歧；摘要高亮不是独立的查询词。 */
    function findTextInScroller(scroller, query, hit) {
      const terms = searchTerms(query)
      if (!terms.length || !scroller) return null
      const excerpt = foldSearchText(String(hit?.snippet ?? '').replace(/^…|…$/gu, '')).trim()
      let candidate = null
      for (const [row, parts] of messageRows(scroller, hit?.field)) {
        // Markdown 行内标签可能拆开单词，不同段落也可能缺少空白节点。
        for (const separator of parts.length > 1 ? ['', ' '] : ['']) {
          const text = foldSearchText(parts.join(separator))
          if (!terms.every(term => text.includes(term))) continue
          if (!excerpt || text.includes(excerpt)) return { row, exact: true }
          candidate ??= { row, exact: false }
        }
      }
      return candidate
    }

    /**
     * Host event → the stable Chat row key. Both supported host generations
     * expose `sessions.binding().session.loadThrough(seq)`; user messages use
     * their message id while assistant rows use the turn/step identity.
     */
    function eventChatKey(event) {
      if (!event || typeof event !== 'object') return null
      const data = event.data && typeof event.data === 'object' ? event.data : {}
      if (event.type === 'user/message' && data.id != null) return 'input-message'.length + ':input-message' + String(data.id)
      if (event.type === 'assistant/message' && data.turn != null && data.step != null) return 'assistant-step'.length + ':assistant-step' + String(data.turn) + ':' + String(data.step)
      return null
    }

    function findEventInScroller(scroller, event) {
      const wanted = eventChatKey(event)
      if (wanted === null || scroller === null) return null
      const field = event.type === 'user/message' ? 'prompt' : event.type === 'assistant/message' ? 'response' : undefined
      for (const row of scroller.querySelectorAll('[data-chat-node-key]')) {
        if (row.getAttribute('data-chat-node-key') === wanted && rowMatchesField(row, field)
          && visibleTextParts(row).some(part => part.trim())) return row
      }
      return null
    }

    // loadThrough 不接收 AbortSignal。只限制等待，迟到的宿主结果不能继续操作页面。
    function settleWithSignal(work, signal, timeout) {
      return new Promise((resolve) => {
        let settled = false
        const timer = setTimeout(finish, timeout)
        const onAbort = () => finish()
        function finish(value = null) {
          if (settled) return
          settled = true
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          resolve(value)
        }
        if (signal?.aborted) {
          finish()
          return
        }
        signal?.addEventListener('abort', onAbort, { once: true })
        Promise.resolve().then(work).then(finish, () => finish())
      })
    }

    async function loadSessionEvent(hit, signal, deadline) {
      // A negative sequence is a malformed synthetic/legacy hit, not a usable
      // locator.  Do not let it trigger a destructive virtual-list scan.
      if (!hit || signal?.aborted) return { event: null, suppressTextFallback: false }
      if (!Number.isSafeInteger(hit.seq) || hit.seq < 0) {
        return { event: null, suppressTextFallback: Number.isSafeInteger(hit.seq) && hit.seq < 0 }
      }
      const sessions = activeCtx && activeCtx.sessions
      if (!sessions || typeof sessions.binding !== 'function') return { event: null, suppressTextFallback: false }
      // 两版在尚未打开或有普通翻页占用时都可能直接 resolve，不会排队。
      const binding = await waitFor(() => {
        const current = sessions.binding(hit.id)
        const state = current?.session?.getSnapshot?.()
        if (state?.removed || state?.openState === 'error') return { session: null }
        if (state && (state.openState !== 'open' || state.loadingOlder)) return null
        return current
      }, Math.min(3000, deadline - Date.now()), signal)
      if (!binding?.session || signal?.aborted || Date.now() >= deadline) return { event: null, suppressTextFallback: false }
      try {
        const session = binding.session
        let loaded = typeof session.loadThrough !== 'function'
        if (typeof session.loadThrough === 'function') {
          await settleWithSignal(async () => {
            await session.loadThrough(hit.seq)
            loaded = true
          }, signal, Math.min(4500, deadline - Date.now()))
        }
        if (signal?.aborted) return { event: null, suppressTextFallback: false }
        const state = session.getSnapshot?.()
        if (state && (state.removed || state.openState !== 'open')) return { event: null, suppressTextFallback: false }
        const snapshot = binding.eventSource?.getSnapshot?.()
        const entry = snapshot?.entries?.find((candidate) => candidate && candidate.type === 'event' && candidate.event?.seq === hit.seq)
        const event = entry?.event
        // A failed or timed-out load leaves the event source potentially stale;
        // do not use that stale event to suppress the legacy text fallback.
        if (!loaded) return { event: null, suppressTextFallback: false }
        // A completed load with a structured event window but no requested seq
        // means the index hit is stale/malformed.  Scanning visible text here
        // can trigger alpha.2's host-owned history anchor and move the user's
        // viewport even though there is no event to locate.  Keep fallback for
        // hosts without an event window and for explicit load failures.
        if (loaded && snapshot && !event && state?.historyLoadStatus !== 'error') {
          return { event: null, suppressTextFallback: true }
        }
        // A contradictory field is an invalid index hit.  Scanning the DOM in
        // this state can collide with alpha.2's host-owned history anchor and
        // is more likely to select unrelated text than recover a real target.
        if (loaded && event && hit.field === 'prompt' && event.type !== 'user/message') {
          return { event: null, suppressTextFallback: true }
        }
        if (loaded && event && hit.field === 'response' && event.type !== 'assistant/message') {
          return { event: null, suppressTextFallback: true }
        }
        return { event: eventChatKey(event) === null ? null : event, suppressTextFallback: false }
      } catch {
        return { event: null, suppressTextFallback: false }
      }
    }

    function revealSessionTarget(target, scroller = null) {
      if (target === null) return false
      if (target.isConnected === false) return false
      try {
        target.scrollIntoView({ block: 'center', behavior: 'auto' })
        // Legacy hosts may keep the matched row mounted while their scroll
        // container owns a different viewport.  scrollIntoView() then returns
        // without making the row visible; correct that one level explicitly.
        const box = scroller || target.closest?.('[data-conversation-scroll]') || null
        let visible = true
        if (box && typeof box.getBoundingClientRect === 'function' && typeof box.scrollTop === 'number') {
          const viewport = box.getBoundingClientRect()
          const row = target.getBoundingClientRect?.()
          const height = Number.isFinite(viewport.height) ? viewport.height : viewport.bottom - viewport.top
          if (row && Number.isFinite(height) && height > 0
            && (row.top < viewport.top || row.bottom > viewport.bottom)) {
            const delta = row.top - viewport.top - Math.max(0, (height - row.height) / 2)
            if (Number.isFinite(delta) && delta !== 0) box.scrollTop += delta
          }
          // A legacy/virtual host may accept both writes while leaving the row
          // detached or outside the actual viewport.  Do not report a false
          // success (and suppress the failure toast) in that case.  Test
          // doubles without geometry retain the historical best-effort path.
          const settledViewport = box.getBoundingClientRect?.()
          const settledRow = target.getBoundingClientRect?.()
          const settledHeight = settledViewport && (Number.isFinite(settledViewport.height)
            ? settledViewport.height
            : settledViewport.bottom - settledViewport.top)
          if (settledViewport && settledRow && Number.isFinite(settledHeight) && settledHeight > 0
            && Number.isFinite(settledViewport.top) && Number.isFinite(settledViewport.bottom)
            && Number.isFinite(settledRow.top) && Number.isFinite(settledRow.bottom)) {
            visible = settledRow.bottom > settledViewport.top && settledRow.top < settledViewport.bottom
          }
        }
        if (!visible) return false
        target.style.outline = '2px solid var(--dsw-alias-state-warn-primary)'
        setTimeout(() => {
          if (target.isConnected !== false) target.style.outline = ''
        }, 3000)
        return true
      } catch {
        /* 滚动失败不阻塞 */
        return false
      }
    }

    /**
     * 打开会话后定位到匹配文本。
     * 会话视图是底部锚定的虚拟列表，初始只渲染末尾一屏，较早的匹配消息不在
     * DOM 里：逐屏向上滚动触发加载更早消息，直到命中、到顶不再增长或总超时。
     * 没找到时恢复原滚动位置，不打扰用户当前视图。
     */
    async function jumpToSessionText(query, hit, signal) {
      const q = String(query || '').trim()
      if (q === '' || signal.aborted) return false
      const deadline = Date.now() + 15000
      // 注意：sessions.open 会触发会话视图重挂载，滚动容器节点会被替换——
      // 每一轮都必须重新 query，绝不能缓存节点引用（detached 节点上写 scrollTop 无效）。
      let scoped = false
      const getScroller = () => {
        const roots = [...document.querySelectorAll('[data-conversation-session]')]
        if (roots.length > 0) scoped = true
        if (scoped) {
          const root = roots.find((candidate) => candidate.getAttribute('data-conversation-session') === String(hit.id)
            && !candidate.closest?.('[hidden], [aria-hidden="true"]'))
          return root?.querySelector('[data-conversation-scroll]') || null
        }
        return document.querySelector('[data-conversation-scroll]')
      }
      const initial = await waitFor(getScroller, 8000, signal)
      if (!initial || signal.aborted) return false
      const position = box => ({ top: box.scrollTop, height: box.scrollHeight })
      const restore = (box, saved) => {
        // 更早消息从顶部插入；按底部距离还原，不沿用已失效的节点引用。
        box.scrollTop = Math.max(0, saved.top + box.scrollHeight - saved.height)
      }
      // 结构化命中失配时也要恢复 loadThrough 期间宿主可能改写的视口。
      // 普通旧宿主仍在 sleep(400) 后取 start，避免把旧会话的过渡节点当成基线。
      const beforeEventLoad = position(initial)
      // 加载与正文降级共用时限，慢宿主要给后者留出时间。
      const eventResult = await loadSessionEvent(hit, signal, deadline - 3000)
      const event = eventResult?.event ?? null
      if (signal.aborted) return false
      if (eventResult?.suppressTextFallback) {
        const current = getScroller()
        if (current) restore(current, beforeEventLoad)
        return false
      }
      if (!scoped) await sleep(400, signal) // 老宿主可能尚未换下上个会话
      const start = position(getScroller() || initial)
      let lastHeight = start.height
      let stable = 0
      let fallback = null
      let located = false
      const reveal = target => {
        located = !signal.aborted && revealSessionTarget(target, getScroller())
        return located
      }
      let snapbackStreak = 0
      try {
        while (!signal.aborted && Date.now() < deadline) {
          const box = getScroller()
          if (box) {
            const target = findEventInScroller(box, event)
            if (target && reveal(target)) return true
            if (!fallback?.exact) {
              const match = findTextInScroller(box, q, hit)
              if (match && (!fallback || match.exact)) {
                if (!event && match.exact && reveal(match.row)) return true
                fallback = { ...position(box), exact: match.exact }
              }
            }
            const atTop = box.scrollTop <= 4
            stable = atTop && box.scrollHeight === lastHeight ? stable + 1 : 0
            lastHeight = box.scrollHeight
            // 等顶部异步补页；空壳还没渲染完，不能当作已经找遍。
            if (stable >= 3 && (box.scrollHeight > box.clientHeight || box.querySelectorAll('[data-chat-node-key]').length)) break
            let requestedTop = null
            let previousTop = null
            if (!atTop) {
              previousTop = box.scrollTop
              requestedTop = Math.max(0, box.scrollTop - Math.max(1, box.clientHeight * 0.85))
              box.scrollTop = requestedTop
            }
            await sleep(320, signal)
            if (requestedTop !== null && !signal.aborted) {
              const current = getScroller()
              const currentTop = current?.scrollTop
              if (current && Number.isFinite(currentTop)
                && Math.abs(currentTop - requestedTop) > 4
                && Math.abs(currentTop - previousTop) <= 4) snapbackStreak++
              else snapbackStreak = 0
              // A host-owned history anchor has taken back the same scroll
              // window twice.  Continuing to write against it only creates a
              // ping-pong and prevents the final restore from landing.
              if (snapbackStreak >= 2) break
            }
            continue
          }
          await sleep(320, signal)
        }
        const box = getScroller()
        if (!fallback || signal.aborted || !box) return false
        // 优先事件的逐屏查找结束后，回到最佳文字候选所在窗口，等虚拟列表重新挂载。
        restore(box, fallback)
        const target = await waitFor(() => {
          const current = getScroller()
          const exactEvent = findEventInScroller(current, event)
          if (exactEvent) return exactEvent
          const match = findTextInScroller(current, q, hit)
          return match && (!fallback.exact || match.exact) ? match.row : null
        }, 800, signal)
        return reveal(target)
      } finally {
        const box = !located && !signal.aborted && getScroller()
        if (box) {
          // Let one pending host preserve pass finish before restoring.  This
          // is only reached after the snapback guard above and never runs on
          // cancellation, so user scrolling remains authoritative.
          if (snapbackStreak > 0) await sleep(500, signal)
          const settled = !signal.aborted && getScroller()
          if (settled) restore(settled, start)
        }
      }
    }

    /* ================================ 插件入口 ================================ */

    // Non-enumerable hooks keep the browser half's public surface unchanged
    // while giving Vitest a direct, executable boundary for client contracts.
    Object.defineProperty(exports, '__testing', {
      enumerable: false,
      value: {
        searchTextRanges,
          historyEntry,
          findTextInScroller,
          revealSessionTarget,
        },
    })

    exports.inject = ['sessions']

    exports.apply = (ctx) => {
      installI18n(ctx)
      activeCtx = ctx
      ctx.effect(() => {
        ensureStyle()
        // 入口按「隐藏偏好 + 宿主能力」摆位：有面板槽就走宿主的 sidebar.panellist，
        // 老宿主退回自绘入口；隐藏偏好只是**不挂这一行**，快捷键与面板照常（issue #33）
        syncSidebarEntry()
        // 槽服务可能晚于本客户端就绪（客户端模块加载顺序不保证）：一到就重摆一次，
        // 把已经挂上的自绘入口升级成宿主面板行
        ctx.inject(['slots'], () => syncSidebarEntry())
        // 别的标签页 / 桌面窗口改过偏好时跟上（storage 事件只在「别的文档」里触发；
        // key 为 null 是 clear()，一并当「偏好变了」重算）
        const onStorage = (event) => {
          if (event.key !== null && event.key !== SIDEBAR_ENTRY_PREF_KEY) return
          syncSidebarEntry()
        }
        window.addEventListener('storage', onStorage)
        // 全局快捷键只挂一次（capture 阶段，先于宿主/输入框处理）
        if (globalKeyHandler === null) {
          globalKeyHandler = onGlobalKeydown
          document.addEventListener('keydown', globalKeyHandler, true)
        }
        return () => {
          window.removeEventListener('storage', onStorage)
          clearTimeout(hostFallbackTimer)
          hostFallbackTimer = null
          unregisterHostPanel()
          disposeSidebarEntry()
          if (globalKeyHandler !== null) {
            document.removeEventListener('keydown', globalKeyHandler, true)
            globalKeyHandler = null
          }
          closePalette()
          styleEl?.remove()
          styleEl = undefined
          toastEl?.remove()
          clearTimeout(toastTimer)
          toastTimer = null
          toastEl = null
          activeCtx = null
        }
      })
    }

    return exports
  },
})
