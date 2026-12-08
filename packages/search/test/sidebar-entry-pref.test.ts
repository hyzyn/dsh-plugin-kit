/**
 * @hyzyn/dsh-search — 侧栏入口「收起来」的回归测试（issue #33）。
 *
 * ## 这条用例守的是什么
 *
 * 宿主的面板列表（`sidebar.panellist`）里每一行都必须寻址一个 `main` 主区面板，
 * 而本插件的面板是覆盖层（命令面板）——入口仍然是插件自绘的那一行，宿主的
 * 「取消固定 / 收进更多」管不到它。issue #33 要的「不用时收起来」于是由本插件自己做：
 * 偏好存在浏览器本地（`dsh-search:sidebar-entry`），面板里有一行随状态翻转的
 * 「隐藏 / 显示侧栏入口」，切换立刻生效、快捷键与面板不受影响。
 *
 * 这里钉住三件容易漂的事：
 *
 * 1. **读侧只认 `hidden`**：缺失 / 脏值 / 存储抛错一律当「显示」——隐藏必须是用户
 *    明确表达过的状态，不能由一次读失败猜出来（猜错了入口就凭空消失，用户无从找回）；
 * 2. **两个出口都有落点**：挂载 / 摘除 / 已经是要的状态（幂等）各自一条；
 * 3. **写不进去要说出来**：隐私模式 / 配额满时 `setItem` 会抛，界面必须报「没能保存」，
 *    而不是假装记住了。
 *
 * ## 为什么这里能真跑，而不是只断言源码文本
 *
 * 仓库的 vitest 底座是 `environment: 'node'`、没有 jsdom（见 `vitest.config.ts` 文件头），
 * 整包挂载式的 DOM 用例跑不起来。但这一层逻辑是**自包含**的：把 `sidebar-entry-pref`
 * 标记之间的源码块取出来交给 `new Function` 造一份实例、喂假 storage 即可；`syncSidebarEntry`
 * 与 `toggleSidebarEntry` 同样能在「声明好它们用到的几个自由变量」之后真跑。入口的
 * **接线**（`apply` 里订阅 storage、注册快捷操作）仍用静态判据钉住，因为那部分要真宿主。
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(join(packageRoot, 'client.js'), 'utf8')

/** 取出一个具名函数的源码块（从声明起到下一个同缩进的 `}` 为止）。 */
function functionBody(name: string): string {
  const start = source.indexOf('function ' + name)
  if (start === -1) throw new Error('client.js 里找不到函数：' + name)
  const end = source.indexOf('\n    }', start)
  if (end === -1) throw new Error('client.js 里函数没有正常闭合：' + name)
  return source.slice(start, end + '\n    }'.length)
}

/** 取出 `/* ==== sidebar-entry-pref:begin ==== *\/` 与 end 之间的源码块。 */
function prefBlock(): string {
  const begin = source.indexOf('==== sidebar-entry-pref:begin ====')
  const end = source.indexOf('==== sidebar-entry-pref:end ====')
  if (begin === -1 || end === -1) throw new Error('client.js 里找不到 sidebar-entry-pref 标记')
  const open = source.indexOf('*/', begin)
  const close = source.lastIndexOf('/*', end)
  return source.slice(open + 2, close)
}

interface PrefApi {
  SIDEBAR_ENTRY_PREF_KEY: string
  SIDEBAR_ENTRY_HIDDEN: string
  SIDEBAR_ENTRY_SHOWN: string
  readSidebarEntryPref(storage?: unknown): string
  writeSidebarEntryPref(value: string, storage?: unknown): boolean
  sidebarEntryHidden(): boolean
}

/** 把偏好层的源码造一份实例；`window` 不注入，`sidebarEntryStorage()` 于是返回 undefined。 */
function loadPrefApi(): PrefApi {
  return new Function(
    prefBlock() +
      '\nreturn { SIDEBAR_ENTRY_PREF_KEY, SIDEBAR_ENTRY_HIDDEN, SIDEBAR_ENTRY_SHOWN, readSidebarEntryPref, writeSidebarEntryPref, sidebarEntryHidden }',
  )() as PrefApi
}

/** 假 storage：只用 getItem / setItem，够这两支函数用。 */
function fakeStorage(initial?: Record<string, string>, options?: { readThrows?: boolean; writeThrows?: boolean }) {
  const data = new Map(Object.entries(initial ?? {}))
  const writes: Array<[string, string]> = []
  return {
    data,
    writes,
    getItem(key: string) {
      if (options?.readThrows === true) throw new Error('storage unavailable')
      return data.has(key) ? (data.get(key) as string) : null
    },
    setItem(key: string, value: string) {
      if (options?.writeThrows === true) throw new Error('quota exceeded')
      writes.push([key, value])
      data.set(key, value)
    },
  }
}

describe('侧栏入口的显隐偏好（读侧只认 hidden）', () => {
  const api = loadPrefApi()

  it('存储里没写过 → 显示（默认行为不变）', () => {
    expect(api.readSidebarEntryPref(fakeStorage())).toBe('shown')
  })

  it('写过 hidden → 隐藏；写过 shown → 显示', () => {
    expect(api.readSidebarEntryPref(fakeStorage({ 'dsh-search:sidebar-entry': 'hidden' }))).toBe('hidden')
    expect(api.readSidebarEntryPref(fakeStorage({ 'dsh-search:sidebar-entry': 'shown' }))).toBe('shown')
  })

  it('脏值（大小写 / 数字 / 空串）一律当显示', () => {
    for (const raw of ['HIDDEN', 'Hidden', '1', '0', '', 'hide']) {
      expect(api.readSidebarEntryPref(fakeStorage({ 'dsh-search:sidebar-entry': raw })), raw).toBe('shown')
    }
  })

  it('读抛错（隐私模式 / 权限被拒）→ 显示，不把入口吞掉', () => {
    expect(api.readSidebarEntryPref(fakeStorage({}, { readThrows: true }))).toBe('shown')
  })

  it('没有 storage（无 window / 拿不到 localStorage）→ 显示', () => {
    expect(api.readSidebarEntryPref(undefined)).toBe('shown')
    expect(api.readSidebarEntryPref(null)).toBe('shown')
    expect(api.sidebarEntryHidden()).toBe(false)
  })

  it('写 hidden / shown 都落键，返回 true', () => {
    const storage = fakeStorage()
    expect(api.writeSidebarEntryPref('hidden', storage)).toBe(true)
    expect(api.writeSidebarEntryPref('shown', storage)).toBe(true)
    expect(storage.writes).toEqual([
      ['dsh-search:sidebar-entry', 'hidden'],
      ['dsh-search:sidebar-entry', 'shown'],
    ])
  })

  it('写抛错 → 返回 false（调用方据此提示「没能保存」）；无 storage 同样 false', () => {
    expect(api.writeSidebarEntryPref('hidden', fakeStorage({}, { writeThrows: true }))).toBe(false)
    expect(api.writeSidebarEntryPref('hidden', undefined)).toBe(false)
  })

  it('写进去的值能读回来（同一份键，不是两个真相源）', () => {
    const storage = fakeStorage()
    api.writeSidebarEntryPref('hidden', storage)
    expect(api.readSidebarEntryPref(storage)).toBe('hidden')
  })
})

/** 把 `entryModeFor` 真跑起来（纯决策：三个出口）。 */
function loadEntryMode() {
  return new Function(functionBody('entryModeFor') + '; return entryModeFor')() as (input: {
    hidden: boolean
    hostPanel: boolean
  }) => string
}

/**
 * 把 `syncSidebarEntry` 真跑起来：喂它用到的自由变量（模块状态 + 宿主面板依赖）。
 *
 * 决策与动作分开测：`entryModeFor` 单独钉三个出口，这里钉「按决策真的动了什么」——
 * 宿主行注册/退订、自绘行挂载/摘除，以及隐藏偏好把两边都收掉。
 */
function loadSyncHarness(options?: { disposeThrows?: boolean }) {
  const state = {
    hidden: false,
    hostPanel: true,
    mounts: 0,
    disposes: 0,
    registered: 0,
    unregistered: 0,
    fallbackArmed: 0,
    warnings: [] as string[],
  }
  const run = new Function(
    'state',
    'disposeThrows',
    `
    let sidebarEntryHandle = null
    let hostFallbackTimer = null
    const HOST_PANEL_GRACE_MS = 5
    function sidebarEntryHidden() { return state.hidden }
    function canUseHostPanel() { return state.hostPanel }
    function registerHostPanel() { state.registered += 1; return state.hostPanel }
    function unregisterHostPanel() { state.unregistered += 1 }
    function armHostPanelFallback() { state.fallbackArmed += 1 }
    function mountSidebarEntry() {
      state.mounts += 1
      return () => {
        state.disposes += 1
        if (disposeThrows) throw new Error('observer already gone')
      }
    }
    const console = { warn: (...parts) => { state.warnings.push(parts.join(' ')) } }
    ` +
      functionBody('entryModeFor') +
      '\n' +
      functionBody('disposeSidebarEntry') +
      '\n' +
      functionBody('syncSidebarEntry') +
      `
    return {
      sync: syncSidebarEntry,
      dispose: disposeSidebarEntry,
      mounted: () => sidebarEntryHandle !== null,
    }
    `,
  )
  const api = run(state, options?.disposeThrows === true) as {
    sync: () => string
    dispose: () => boolean
    mounted: () => boolean
  }
  return { state, api }
}

describe('入口形态决策（三个出口）', () => {
  const mode = loadEntryMode()

  it('用户隐藏了 → hidden（宿主行与自绘行都不出现）', () => {
    expect(mode({ hidden: true, hostPanel: true })).toBe('hidden')
    expect(mode({ hidden: true, hostPanel: false })).toBe('hidden')
  })

  it('没隐藏 + 宿主有面板槽 → host-panel（首选：取消固定 / 更多 / 排序交给宿主）', () => {
    expect(mode({ hidden: false, hostPanel: true })).toBe('host-panel')
  })

  it('没隐藏 + 老宿主没有面板槽 → self-drawn（入口不消失）', () => {
    expect(mode({ hidden: false, hostPanel: false })).toBe('self-drawn')
  })
})

describe('侧栏入口的摆位（按决策真的动了什么）', () => {
  it('宿主有面板槽 → 注册宿主行、不挂自绘行，并留一个兜底窗口', () => {
    const { state, api } = loadSyncHarness()
    expect(api.sync()).toBe('host-panel')
    expect(state.registered).toBe(1)
    expect(state.fallbackArmed).toBe(1)
    expect(state.mounts).toBe(0)
  })

  it('老宿主没有面板槽 → 挂自绘行、不碰宿主面板；再同步一次不重复插行', () => {
    const { state, api } = loadSyncHarness()
    state.hostPanel = false
    expect(api.sync()).toBe('self-drawn')
    expect(state.mounts).toBe(1)
    expect(state.registered).toBe(0)
    expect(api.mounted()).toBe(true)
    expect(api.sync()).toBe('self-drawn')
    expect(state.mounts).toBe(1)
  })

  it('切成隐藏 → 宿主行退订、自绘行摘掉（只收入口，快捷键照旧）', () => {
    const { state, api } = loadSyncHarness()
    api.sync()
    state.hidden = true
    expect(api.sync()).toBe('hidden')
    expect(state.unregistered).toBe(1)
    expect(api.mounted()).toBe(false)
  })

  it('从隐藏切回显示 → 重新摆位（热切换，不需要刷新）', () => {
    const { state, api } = loadSyncHarness()
    state.hostPanel = false
    state.hidden = true
    api.sync()
    expect(state.mounts).toBe(0)
    state.hidden = false
    expect(api.sync()).toBe('self-drawn')
    expect(state.mounts).toBe(1)
  })

  it('disposeSidebarEntry 在没挂载时是空操作（插件卸载路径可无脑调用）', () => {
    const { state, api } = loadSyncHarness()
    expect(api.dispose()).toBe(false)
    expect(state.disposes).toBe(0)
  })

  it('卸载函数抛错不阻塞：入口句柄照样清空，警告只留一条', () => {
    const { state, api } = loadSyncHarness({ disposeThrows: true })
    state.hostPanel = false
    api.sync()
    state.hidden = true
    expect(() => api.sync()).not.toThrow()
    expect(state.disposes).toBe(1)
    expect(api.mounted()).toBe(false)
    expect(state.warnings).toHaveLength(1)
    expect(state.warnings[0]).toContain('dispose failed')
  })
})

/** 把 `leaveSearchPanel` 真跑起来（主区页面关掉时必须把面板选中清回会话）。 */
function loadLeavePanelHarness() {
  return (layout: unknown) => {
    const warnings: string[] = []
    const fn = new Function(
      'layout',
      'warnings',
      `
      const console = { warn: (...parts) => { warnings.push(parts.join(' ')) } }
      ` + functionBody('leaveSearchPanel') + `; return leaveSearchPanel(layout)`,
    )
    return { ok: fn(layout, warnings) as boolean, warnings }
  }
}

describe('从主区搜索页退回会话（漏掉就会停在搜索页上）', () => {
  it('有 layout 服务 → selectPanel(null)，并报「退了」', () => {
    const leave = loadLeavePanelHarness()
    const calls: unknown[] = []
    const { ok } = leave({ selectPanel: (id: unknown) => { calls.push(id) } })
    expect(ok).toBe(true)
    expect(calls).toEqual([null])
  })

  it('没有 layout 服务（老宿主）→ 不抛错、报 false', () => {
    const leave = loadLeavePanelHarness()
    expect(leave(undefined).ok).toBe(false)
    expect(leave(null).ok).toBe(false)
    expect(leave({}).ok).toBe(false)
  })

  it('selectPanel 抛错 → 吞掉并记一条警告，页面照常卸载', () => {
    const leave = loadLeavePanelHarness()
    const { ok, warnings } = leave({ selectPanel: () => { throw new Error('panel not registered') } })
    expect(ok).toBe(false)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('leaving the search panel failed')
  })
})

/** 把 `launchSearchPalette` 真跑起来：浮层先弹、再退面板，两个动作都必须发生。 */
function loadLauncherHarness(options?: { openThrows?: boolean }) {
  const state = { calls: [] as string[], layout: undefined as unknown, log: undefined as string[] | undefined }
  const fn = new Function(
    'state',
    'openThrows',
    `
    function openPalette() {
      if (openThrows) throw new Error('palette boom')
      state.calls.push('open')
      if (state.log) state.log.push('open')
    }
    function layoutService() { return state.layout }
    ` + functionBody('leaveSearchPanel') + `\n` + functionBody('launchSearchPalette') + `
    return () => launchSearchPalette()`,
  ) as (state: unknown, openThrows: boolean) => () => boolean
  return { state, run: () => fn(state, options?.openThrows === true)() }
}

describe('面板行 → launcher（弹浮层 + 退面板，顺序与兜底）', () => {
  it('先弹浮层，再把面板选中退回（顺序错了用户会停在一个空页上）', () => {
    const harness = loadLauncherHarness()
    const order: string[] = []
    harness.state.log = order
    harness.state.layout = { selectPanel: (id: unknown) => { order.push('leave:' + String(id)) } }
    expect(harness.run()).toBe(true)
    expect(harness.state.calls).toEqual(['open'])
    // 全局顺序：open 必须在 leave 之前（同一份 log 里比对，而不是两个各自恒真的断言）
    expect(order).toEqual(['open', 'leave:null'])
  })

  it('浮层打不开也要把面板退回去（不留空页）、返回 false', () => {
    const harness = loadLauncherHarness({ openThrows: true })
    const selected: unknown[] = []
    harness.state.layout = { selectPanel: (id: unknown) => { selected.push(id) } }
    expect(harness.run()).toBe(false)
    expect(harness.state.calls).toEqual([])
    expect(selected).toEqual([null])
  })

  it('没有 layout 服务（老宿主）也不影响浮层', () => {
    const harness = loadLauncherHarness()
    expect(harness.run()).toBe(true)
    expect(harness.state.calls).toEqual(['open'])
  })
})

/** 把 `toggleSidebarEntry` 真跑起来：喂它用到的自由变量。 */
function loadToggleHarness(options?: { initialHidden?: boolean; writeThrows?: boolean }) {
  const state = {
    hidden: options?.initialHidden === true,
    synced: 0,
    writes: [] as string[],
    toasts: [] as Array<{ kind: string; message: string }>,
  }
  const run = new Function(
    'state',
    'writeThrows',
    `
    const SIDEBAR_ENTRY_HIDDEN = 'hidden'
    const SIDEBAR_ENTRY_SHOWN = 'shown'
    function sidebarEntryHidden() { return state.hidden }
    function writeSidebarEntryPref(value) {
      if (writeThrows) return false
      state.writes.push(value)
      state.hidden = value === SIDEBAR_ENTRY_HIDDEN
      return true
    }
    function syncSidebarEntry() { state.synced += 1 }
    function toast(message, kind) { state.toasts.push({ kind, message }) }
    function t(key) { return key }
    ` +
      functionBody('toggleSidebarEntry') +
      `
    return { toggle: toggleSidebarEntry }
    `,
  )
  const api = run(state, options?.writeThrows === true) as { toggle: () => void }
  return { state, api }
}

describe('面板里的「隐藏 / 显示侧栏入口」', () => {
  it('显示中 → 写 hidden、立刻重新同步、提示已隐藏（不说「已保存」以外的话）', () => {
    const { state, api } = loadToggleHarness()
    api.toggle()
    expect(state.writes).toEqual(['hidden'])
    expect(state.synced).toBe(1)
    expect(state.hidden).toBe(true)
    expect(state.toasts).toEqual([{ kind: 'ok', message: 'msg.sidebarEntryHidden' }])
  })

  it('隐藏中 → 写 shown、重新挂上、提示已显示', () => {
    const { state, api } = loadToggleHarness({ initialHidden: true })
    api.toggle()
    expect(state.writes).toEqual(['shown'])
    expect(state.synced).toBe(1)
    expect(state.hidden).toBe(false)
    expect(state.toasts).toEqual([{ kind: 'ok', message: 'msg.sidebarEntryShown' }])
  })

  it('写不进去 → 仍然立刻生效，但只报「没能保存」（不谎报「已隐藏」）', () => {
    const { state, api } = loadToggleHarness({ writeThrows: true })
    api.toggle()
    expect(state.writes).toEqual([])
    expect(state.synced).toBe(1)
    expect(state.toasts).toEqual([{ kind: 'error', message: 'msg.sidebarEntryUnsaved' }])
  })
})

/** 把 `actionChip` 真跑起来（ALT_LABEL 由参数注入，mac / 非 mac 两种形状都验）。 */
function loadActionChip(altLabel: string) {
  return new Function('ALT_LABEL', functionBody('actionChip') + '; return actionChip')(altLabel) as (action: Record<string, unknown>) => string
}

describe('快捷操作的快捷键胶囊（没配 chip 就不能画）', () => {
  it('有 chip → ALT_LABEL + chip', () => {
    expect(loadActionChip('⌥')({ chip: 'N' })).toBe('⌥N')
    expect(loadActionChip('Alt+')({ chip: ',' })).toBe('Alt+,')
  })

  it('没配 chip / 空串 → 空串（不再渲染成「⌥undefined」，issue #33 真机截图里抓到的）', () => {
    const chip = loadActionChip('⌥')
    expect(chip({})).toBe('')
    expect(chip({ chip: undefined })).toBe('')
    expect(chip({ chip: null })).toBe('')
    expect(chip({ chip: '' })).toBe('')
  })

  it('侧栏入口那一行本来就没有快捷键：声明里不许出现 chip', () => {
    const start = source.indexOf("id: 'toggle-sidebar-entry'")
    const action = source.slice(start, source.indexOf('},', start))
    expect(action).not.toContain('chip:')
  })
})

describe('接线（要真宿主才能跑的那部分用源码判据钉住）', () => {
  it('apply 走 syncSidebarEntry，不直接挂载——否则隐藏偏好与宿主面板都被绕过', () => {
    // `exports.apply = (ctx) => { … }`：从赋值处截到 `return exports` 之前。
    const start = source.indexOf('exports.apply =')
    const end = source.indexOf('return exports', start)
    expect(start, 'client.js 里找不到 exports.apply').toBeGreaterThan(-1)
    const apply = source.slice(start, end === -1 ? source.length : end)
    expect(apply).toContain('syncSidebarEntry()')
    expect(apply).not.toContain('mountSidebarEntry()')
    // 槽服务晚于客户端就绪时也要升级成宿主行（apply 里那条 ctx.inject）
    expect(apply).toContain("ctx.inject(['slots']")
    // 卸载路径必须把宿主槽一并退订，否则插件重载会留下死行
    expect(apply).toContain('unregisterHostPanel()')
    expect(apply).toContain('clearTimeout(hostFallbackTimer)')
  })

  it('mountSidebarEntry 只在「自绘入口」的两条路径被调用（apply 不直接调）', () => {
    const calls = source.split('mountSidebarEntry()').length - 1
    // 定义处是 `function mountSidebarEntry()`（带 function 前缀，不含 `(` 紧邻的调用形态）
    const definitions = source.split('function mountSidebarEntry(').length - 1
    expect(definitions).toBe(1)
    // 调用点：syncSidebarEntry 的自绘分支 + 兜底窗口
    expect(calls - definitions).toBe(2)
  })

  it('注册宿主面板行 + 主区页：id 与 key 是同一个常量，order 取默认落位', () => {
    expect(source).toContain("slots.inject('sidebar.panellist'")
    expect(source).toContain("slots.inject('main'")
    expect(source).toContain('id: SEARCH_PANEL_ID')
    expect(source).toContain('key: SEARCH_PANEL_ID')
    expect(source).toContain('order: SEARCH_PANEL_ORDER')
    // 标签必须是 thunk：切语言后宿主行要跟着变（模块级求值会把语言冻住）
    expect(source).toContain("label: () => t('card.name')")
    // 默认落位紧跟「插件」（宿主固定面板 order 0），官方面板在它之后
    expect(/const SEARCH_PANEL_ORDER = (\d+)/.exec(source)?.[1]).toBe('4')
  })

  it('订阅了跨标签页的 storage 事件，并在卸载时退订 + 摘入口', () => {
    expect(source).toContain("window.addEventListener('storage', onStorage)")
    expect(source).toContain("window.removeEventListener('storage', onStorage)")
    expect(source).toContain("event.key !== null && event.key !== SIDEBAR_ENTRY_PREF_KEY")
  })

  it('main 槽挂的是 launcher：借挂载时机弹浮层，然后退回会话', () => {
    const start = source.indexOf('function GlobalSearchPage()')
    expect(start, 'client.js 里找不到 GlobalSearchPage').toBeGreaterThan(-1)
    const page = source.slice(start, source.indexOf('/* ---------------------------- 宿主面板入口', start) === -1
      ? start + 900
      : source.indexOf('/* ---------------------------- 宿主面板入口', start))
    expect(page).toContain('launchSearchPalette()')
    // 页面形态已经删干净：主区不再渲染搜索界面（界面只有覆盖层浮层）
    expect(source).not.toContain('mountSearchPage')
    expect(source).not.toContain('gs_palettePage')
  })

  it('快捷操作里有一行随状态翻转的「隐藏 / 显示侧栏入口」', () => {
    const action = source.slice(source.indexOf("id: 'toggle-sidebar-entry'"), source.indexOf("id: 'toggle-sidebar-entry'") + 600)
    expect(action).toContain("t('btn.showSidebarEntry')")
    expect(action).toContain("t('btn.hideSidebarEntry')")
    expect(action).toContain('run: () => toggleSidebarEntry()')
    // 中英文关键词都要能搜到（侧栏 / sidebar 都得命中）
    expect(action).toContain("'sidebar'")
    expect(action).toContain("'侧栏'")
  })

  it('两份 i18n 目录都有这五个键（check-i18n 之外的二次确认：静态提取不到动态键）', () => {
    for (const key of ['btn.hideSidebarEntry', 'btn.showSidebarEntry', 'msg.sidebarEntryHidden', 'msg.sidebarEntryShown', 'msg.sidebarEntryUnsaved']) {
      const hits = source.split("'" + key + "':").length - 1
      expect(hits, key).toBe(2)
    }
  })
})
