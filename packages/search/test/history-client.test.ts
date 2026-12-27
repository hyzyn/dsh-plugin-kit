/**
 * Search 没有打包步骤：在独立 VM 里执行宿主加载的同一份裸入口，不截取函数源码。
 * 纯逻辑用 __testing；请求、激活和定位从 apply 注册的键盘/输入事件驱动。
 * 这里只替身宿主、时钟与少量 DOM 接口，不代替真浏览器的虚拟列表验收。
 */
import { readFileSync } from 'node:fs'
import { Script } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const script = new Script(readFileSync(new URL('../client.js', import.meta.url), 'utf8'), { filename: 'search/client.js' })
type Span = { start: number; end: number }
interface Client {
  apply(ctx: object): void
  __testing: {
    searchTextRanges(text: string, query: string): Span[]
    historyEntry(item: object, query: string): { title: string; payload: object }
    findTextInScroller(box: object, query: string, hit?: object): { row: unknown; exact: boolean } | null
    revealSessionTarget(target: object, scroller?: object | null): boolean
  }
}

function loadClient(globals: object = {}) {
  let client!: Client
  const window = Object.assign(new EventTarget(), {
    localStorage: { getItem: () => 'hidden' }, // 隐藏侧栏入口，不影响全局快捷键
    __ModuleLoader__: { load({ factory }: { factory(): Client }) { client = factory() } },
  })
  script.runInNewContext({
    window, navigator: {}, AbortController, Date, setTimeout, clearTimeout, setInterval, clearInterval,
    NodeFilter: { SHOW_TEXT: 4 }, ...globals,
  })
  return client
}

function chatRow(textContent: string, key: string, part = 'response', kind = 'assistant-step') {
  const attrs = new Map([['data-chat-node-key', key], ['data-chat-group-part', part], ['data-chat-flow-kind', kind]])
  return {
    textContent, style: {}, scrollIntoView: vi.fn(), matches: (_selector: string) => false, closest: () => null,
    getAttribute: (name: string) => attrs.get(name) ?? null,
  }
}

function textWalker(nodes: Array<{ parentElement: ReturnType<typeof chatRow>; nodeValue: string }>) {
  let i = -1
  return { nextNode: () => nodes[++i], get currentNode() { return nodes[i] } }
}

function createTreeWalker(row: ReturnType<typeof chatRow>) {
  return textWalker([{ parentElement: row, nodeValue: row.textContent }])
}

function conversation(rows: () => ReturnType<typeof chatRow>[], id = 'hit', onScrollTop?: (value: number, previous: number) => number) {
  const positions: number[] = []
  let currentTop = 600
  const box = {
    get scrollTop() { return currentTop },
    set scrollTop(value: number) {
      positions.push(value)
      currentTop = onScrollTop?.(value, currentTop) ?? value
    },
    scrollHeight: 1200, clientHeight: 400, innerHTML: '',
    querySelectorAll: (selector: string) => selector === '[data-chat-node-key]' ? rows() : [],
  }
  return {
    positions, box,
    getAttribute: (name: string) => name === 'data-conversation-session' ? id : null,
    querySelector: (selector: string) => selector === '[data-conversation-scroll]' ? box : null,
  }
}

function mount(reply: object, roots: ReturnType<typeof conversation>[] = [], sessions: object = {}) {
  const query = vi.fn((_path: string, _signal: AbortSignal): unknown => reply)
  const openSession = vi.fn()
  const toasts: { textContent?: string }[] = []
  const attrs = new Map<string, string>()
  const input = Object.assign(new EventTarget(), {
    value: '', focus() {}, setAttribute: attrs.set.bind(attrs), removeAttribute: attrs.delete.bind(attrs),
  })
  const list = {
    innerHTML: '', scrollTop: 0,
    getBoundingClientRect: () => ({ top: 0, bottom: 100 }),
    querySelector() {
      const id = attrs.get('aria-activedescendant')
      if (!id) return null
      const top = Number(id.slice('gs_opt_'.length)) * 40 - this.scrollTop
      return { getBoundingClientRect: () => ({ top, bottom: top + 40 }) }
    },
    querySelectorAll() {
      return Array.from(this.innerHTML.matchAll(/data-index="(\d+)"/g), ([, index]) =>
        Object.assign(new EventTarget(), {
          dataset: { index }, setAttribute() {}, removeAttribute() {},
          scrollIntoView: () => { this.scrollTop = 0 }, // 使重绘覆写用户滚动位置的回归可见
        }))
    },
  }
  const document = Object.assign(new EventTarget(), {
    getElementById: () => null, head: { appendChild() {} },
    body: { appendChild(el: { className: string; textContent?: string }) {
      if (el.className === 'gs_toast') toasts.push(el)
    } },
    createTreeWalker,
    querySelector: () => null,
    querySelectorAll: (selector: string) => selector === '[data-conversation-session]' ? roots : [],
    createElement: () => Object.assign(new EventTarget(), {
      isConnected: true, style: {}, dataset: {}, setAttribute() {}, remove() { this.isConnected = false }, appendChild() {},
      querySelector: (selector: string) => selector === '.gs_input' ? input : selector === '.gs_list' ? list : null,
    }),
  })
  const client = loadClient({
    document,
    fetch: async (path: string, { signal }: { signal: AbortSignal }) => {
      const body = path === '/api/dsh-search/catalog' ? { panels: [] } : await query(path, signal)
      return { ok: true, json: async () => body }
    },
  })
  let dispose!: () => void
  client.apply({
    inject() {}, sessions, uiWorkspace: { openSession },
    effect(start: () => () => void) { dispose = start() },
  })
  function key(key: string) {
    const altKey = key.startsWith('Digit')
    const global = key === 'k' || key === 'Escape' || altKey
    const target = global ? document : input
    target.dispatchEvent(Object.assign(new Event('keydown'), { key, ctrlKey: key === 'k', altKey, code: key }))
  }
  function type(text: string) {
    input.value = text
    input.dispatchEvent(new Event('input'))
  }
  async function search(text = 'needle') {
    type(text)
    await vi.advanceTimersByTimeAsync(220)
  }
  key('k')
  return { query, openSession, list, attrs, key, type, search, dispose, toasts }
}

const recent = { list: { getSnapshot: () => ({ ids: ['a', 'b'], byId: {
  a: { title: 'needle A' }, b: { title: 'needle B' },
} }) } }

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('历史命中：摘录与定位元数据', () => {
  it.each(['prompt', 'response'])('保留 seq=0、%s、摘要 UTF-16 高亮；高亮区内外都转义', (field) => {
    const hit = { id: 'hit', snippet: '😀<tag>&"\'needle', seq: 0, field, highlights: [{ start: 2, end: 7 }] }
    const entry = loadClient().__testing.historyEntry(hit, 'needle')
    expect(entry.payload).toEqual(hit)
    expect(entry.title).toMatch(/^😀<mark\b[^>]*>&lt;tag&gt;<\/mark>&amp;&quot;&#39;needle$/)
  })

  it('旧命中不虚构 seq；无有效高亮时按原文坐标标注，不把脏字段当成消息类型', () => {
    const { historyEntry } = loadClient().__testing
    const hit = { id: 'hit', snippet: '😀<Straße> & ＰＥＡＲ' }
    const { payload } = historyEntry(hit, 'strasse')
    expect(payload).toEqual(hit)
    expect(payload).not.toHaveProperty('seq')
    const entry = historyEntry({ ...hit, field: 'other', highlights: [{ start: 4, end: -1 }] }, 'pear STRASSE')
    expect(entry.payload).not.toHaveProperty('field')
    expect(entry.title).toMatch(/^😀&lt;<mark\b[^>]*>Straße<\/mark>&gt; &amp; <mark\b[^>]*>ＰＥＡＲ<\/mark>$/)
  })

  it('按整组词匹配；允许乱序、全角、大小写折叠和弹性空白，双引号仍要求连续短语', () => {
    const { searchTextRanges } = loadClient().__testing
    const text = '😀 ＰＥＡＲ 和 Straße\n\tfruit'
    const ranges = searchTextRanges(text, '"STRASSE fruit" pear')
    expect(ranges.map(({ start, end }) => text.slice(start, end))).toEqual(['ＰＥＡＲ', 'Straße\n\tfruit'])
    expect(searchTextRanges(text, 'pear apple')).toEqual([])
    expect(searchTextRanges(text, '"pear STRASSE"')).toEqual([])
    expect(searchTextRanges(text, '"STRASSE fruit')).toEqual([{ start: 10, end: text.length }])
  })
})

describe('历史搜索：面板状态和请求生命周期', () => {
  it.each([
    ['partial', '尚未覆盖'], ['failed', '失败'], ['unavailable', '没有历史'],
  ])('%s：空态和有其他类别结果时均报告状态，不轮询', async (sessionStatus, hint) => {
    const app = mount({ sessionStatus, prompts: [{ name: 'saved-prompt' }] })
    app.query.mockReturnValueOnce({ sessionStatus })
    await app.search()
    expect(app.list.innerHTML).toContain(hint)
    expect(app.list.innerHTML).toContain('role="status"')
    await app.search('second')
    expect(app.list.innerHTML).toContain(hint)
    expect(app.list.innerHTML).toContain('aria-live="polite"')
    expect(app.list.innerHTML).toContain('saved-prompt')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(app.query).toHaveBeenCalledTimes(2)
  })

  it.each([{}, { sessionStatus: 'complete' }, { sessionStatus: 'unknown' }])('终态或老响应 %j 清除 indexing 提示与下一次重试', async (status) => {
    const app = mount({ ...status, sessions: [{ id: 'hit', snippet: 'legacy result' }] })
    app.query.mockReturnValueOnce({ sessionStatus: 'indexing' })
    await app.search()
    expect(app.list.innerHTML).toContain('索引仍在构建')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(app.list.innerHTML).not.toContain('role="status"')
    expect(app.list.innerHTML).toContain('legacy result')
    expect(app.query).toHaveBeenCalledTimes(2)
  })

  it.each([true, false])('仅 indexing 有限退避，耗尽提示手动重试（空结果=%s）', async (empty) => {
    const app = mount({ sessionStatus: 'indexing', sessions: empty ? [] : [{ id: 'hit', snippet: 'early result' }] })
    await app.search()
    let count = 1
    for (const delay of [350, 700, 1400, 2800, 5600]) {
      await vi.advanceTimersByTimeAsync(delay - 1)
      expect(app.query).toHaveBeenCalledTimes(count)
      expect(app.list.innerHTML).not.toContain('再次输入')
      await vi.advanceTimersByTimeAsync(1)
      expect(app.query).toHaveBeenCalledTimes(++count)
    }
    expect(app.list.innerHTML).toContain('再次输入')
    if (!empty) expect(app.list.innerHTML).toContain('early result')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(app.query).toHaveBeenCalledTimes(count)
  })

  it.each([[85, 85], [20, 60]])('重试保留选中项，原行可见时跟随、已滚开时不抢滚动（初始 %i → %i）', async (before, after) => {
    const sessions = [{ id: 'first' }, { id: 'selected' }]
    const app = mount({ sessionStatus: 'complete' })
    app.query.mockReturnValueOnce({ sessionStatus: 'indexing', sessions })
      .mockReturnValueOnce({ sessionStatus: 'complete', sessions: [{ id: 'earlier' }, ...sessions] })
    await app.search()
    app.key('ArrowDown')
    expect(app.attrs.get('aria-activedescendant')).toBe('gs_opt_1')
    app.list.scrollTop = before
    await vi.advanceTimersByTimeAsync(350)
    expect(app.attrs.get('aria-activedescendant')).toBe('gs_opt_2')
    expect(app.list.scrollTop).toBe(after)
    await app.search('nothing')
    expect(app.attrs.has('aria-activedescendant')).toBe(false)
  })

  it('冷索引把最近标题替换为正文后，Enter 仍打开用户选中的会话', async () => {
    const app = mount({ sessions: [{ id: 'b', seq: 9, field: 'prompt', snippet: 'needle' }] }, [], recent)
    app.query.mockReturnValueOnce({ sessionStatus: 'indexing' })
    await app.search()
    app.key('ArrowDown')
    await vi.advanceTimersByTimeAsync(350)
    app.key('Enter')
    expect(app.openSession).toHaveBeenCalledWith('b')
    app.dispose()
  })

  it('重试去重后不能用消失的最近项快捷键误开历史行', async () => {
    const app = mount({ sessions: [{ id: 'b', snippet: 'needle' }] }, [], recent)
    app.query.mockReturnValueOnce({ sessionStatus: 'indexing' })
    await app.search()
    await vi.advanceTimersByTimeAsync(350)
    app.key('Digit2')
    expect(app.openSession).not.toHaveBeenCalled()
    app.key('Digit1')
    expect(app.openSession).toHaveBeenCalledWith('a')
  })

  it('防抖和首查期间显示搜索中，只有完整空页才报告没有结果', async () => {
    const app = mount({ sessionStatus: 'complete' })
    app.type('needle')
    expect(app.list.innerHTML).toContain('搜索会话全文')
    expect(app.list.innerHTML).not.toContain('没有找到匹配结果')
    await vi.advanceTimersByTimeAsync(220)
    expect(app.list.innerHTML).toContain('没有找到匹配结果')
  })

  it('两个 Prompt 摘录相同也不串选；换词重置滚动，仍按原办法逐词高亮非历史项', async () => {
    const prompts = ['one', 'two'].map(id => ({ id, name: id, snippet: 'Pear pear' }))
    const app = mount({ prompts })
    app.query.mockReturnValueOnce({ sessionStatus: 'indexing', prompts })
    await app.search('pear apple')
    app.key('ArrowDown')
    app.list.scrollTop = 85
    await vi.advanceTimersByTimeAsync(350)
    expect(app.attrs.get('aria-activedescendant')).toBe('gs_opt_1')
    expect(app.list.innerHTML.match(/<mark\b/g)).toHaveLength(4)
    await app.search('different')
    expect(app.list.scrollTop).toBe(0)
  })

  it('输入立即取消在途请求，旧响应在新防抖窗口内返回也不能更新列表或重启轮询', async () => {
    const app = mount({ sessions: [{ id: 'new', snippet: 'fresh' }] })
    let finish!: (value: object) => void
    app.query.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    await app.search()
    const [, signal] = app.query.mock.calls[0]!
    app.type('x & y')
    expect(signal.aborted).toBe(true)
    finish({ sessionStatus: 'indexing', sessions: [{ id: 'old', snippet: 'obsolete' }] })
    await vi.advanceTimersByTimeAsync(219)
    expect(app.query).toHaveBeenCalledTimes(1)
    expect(app.list.innerHTML).not.toMatch(/obsolete|role="status"/)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(app.query).toHaveBeenLastCalledWith('/api/dsh-search/query?q=x%20%26%20y', expect.any(AbortSignal))
    expect(app.query).toHaveBeenCalledTimes(2)
    expect(app.list.innerHTML).toContain('fresh')
  })

  it.each(['换词', '关窗', '卸载'])('%s 立即停掉已排队的重试', async (action) => {
    const app = mount({ sessionStatus: 'indexing', sessions: [{ id: 'old', snippet: 'obsolete' }] })
    await app.search()
    if (action === '换词') {
      app.type('界') // 单字不应再发全文请求
      expect(app.list.innerHTML).not.toMatch(/obsolete|role="status"/)
    } else if (action === '关窗') app.key('Escape')
    else app.dispose()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(app.query).toHaveBeenCalledTimes(1)
  })

  it('重试请求进行中保留可用行，关窗重开后迟到响应不能覆盖新列表', async () => {
    const app = mount({ sessions: [{ id: 'fresh', snippet: 'fresh' }] })
    let finish!: (value: object) => void
    app.query.mockReturnValueOnce({ sessionStatus: 'indexing', sessions: [{ id: 'old', snippet: 'partial' }] })
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    await app.search()
    await vi.advanceTimersByTimeAsync(350)
    expect(app.list.innerHTML).toContain('partial')
    app.key('Escape')
    expect(app.query.mock.calls[1]![1].aborted).toBe(true)
    app.key('k')
    await app.search()
    finish({ sessionStatus: 'indexing', sessions: [{ id: 'old', snippet: 'late' }] })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(app.query).toHaveBeenCalledTimes(3)
    expect(app.list.innerHTML).toContain('fresh')
    expect(app.list.innerHTML).not.toMatch(/late|role="status"/)
  })

  it('重试遇到网络错误，不继续轮询或保留已失效的行引用', async () => {
    const app = mount({})
    app.query.mockReturnValueOnce({ sessionStatus: 'indexing', sessions: [{ id: 'old' }] })
      .mockImplementationOnce(() => { throw new Error('offline') })
    await app.search()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(app.query).toHaveBeenCalledTimes(2)
    expect(app.list.innerHTML).toContain('offline')
    expect(app.attrs.has('aria-activedescendant')).toBe(false)
  })
})

describe('激活历史行：事件优先和旧宿主文本定位', () => {
  // 两版 conversationContextKey 的真实键形状；不要调用待测的 eventChatKey 来制造期望。
  it.each([
    ['prompt', 'user/message', { id: 'm1', source: { kind: 'user' } }, '13:input-messagem1'],
    ['response', 'assistant/message', { turn: 7, step: 2, source: { kind: 'model' } }, '14:assistant-step7:2'],
  ] as const)('%s：先按 seq 加载对应会话，定位准确的可见消息而不是同文或同 key 的思考块', async (field, type, data, key) => {
    const other = chatRow('needle', key)
    const duplicate = chatRow('needle', 'wrong')
    const reasoning = chatRow('needle', key, 'reasoning')
    const target = chatRow('正文', key, 'response', field === 'prompt' ? 'user' : 'assistant-step')
    const loadThrough = vi.fn().mockResolvedValue(undefined)
    const event = { type, data, seq: 0, surfaceOp: 'append' }
    const binding = vi.fn(() => ({
      session: { loadThrough, getSnapshot: () => ({ openState: 'open', loadingOlder: false }) },
      eventSource: { getSnapshot: () => ({ entries: [{ type: 'event', event }] }) },
    }))
    // 回复要等虚拟列表滚动后才挂载；眼前的另一行恰好含有同一个关键词。
    const root = conversation(() => field === 'response' && root.positions.length === 0
      ? [duplicate, reasoning]
      : [duplicate, reasoning, target])
    const app = mount({ sessions: [{ id: 'hit', snippet: 'needle', seq: 0, field }] }, [
      conversation(() => [other], 'other'), root,
    ], { binding })
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(app.openSession).toHaveBeenCalledWith('hit')
    expect(binding).toHaveBeenCalledWith('hit')
    expect(loadThrough).toHaveBeenCalledWith(0)
    expect(target.scrollIntoView).toHaveBeenCalledOnce()
    for (const row of [other, duplicate, reasoning]) expect(row.scrollIntoView).not.toHaveBeenCalled()
  })

  it('旧 DOM 可以在一条消息内跨文本节点匹配，不能把相邻消息拼成一个短语', () => {
    const first = chatRow('', 'a')
    const second = chatRow('', 'b')
    const nodes = [
      { parentElement: first, nodeValue: 'Stra' }, { parentElement: first, nodeValue: 'ße' },
      { parentElement: second, nodeValue: ' fruit' },
    ]
    const document = { createTreeWalker: () => textWalker(nodes) }
    const { findTextInScroller } = loadClient({ document }).__testing
    const box = conversation(() => []).box
    expect(findTextInScroller(box, 'STRASSE')?.row).toBe(first)
    expect(findTextInScroller(box, '"STRASSE fruit"')).toBeNull()
  })

  it('旧式文字回退在宿主滚动容器里把命中行校正到视口', () => {
    const { revealSessionTarget } = loadClient().__testing
    const box = {
      scrollTop: 4000,
      getBoundingClientRect: () => ({ top: 0, bottom: 400, height: 400 }),
    }
    const target = {
      isConnected: true,
      style: {},
      scrollIntoView: vi.fn(),
      getBoundingClientRect: () => {
        const top = -3807 + (4000 - box.scrollTop)
        return { top, bottom: top + 104, height: 104 }
      },
    }
    expect(revealSessionTarget(target, box)).toBe(true)
    expect(target.scrollIntoView).toHaveBeenCalledOnce()
    expect(box.scrollTop).toBe(45)
  })

  it('旧式文字回退在校正后仍不可见时不报告成功', () => {
    const { revealSessionTarget } = loadClient().__testing
    const box = {
      scrollTop: 4000,
      getBoundingClientRect: () => ({ top: 0, bottom: 400, height: 400 }),
    }
    const target = {
      isConnected: true,
      style: {},
      scrollIntoView: vi.fn(),
      getBoundingClientRect: () => ({ top: -3807, bottom: -3703, height: 104 }),
    }
    expect(revealSessionTarget(target, box)).toBe(false)
    expect(target.style.outline).toBeUndefined()
  })

  it('旧响应逐屏寻找，命中更早的虚拟行后不再恢复原位置', async () => {
    const target = chatRow('Straße', 'older')
    const newer = chatRow('other', 'newer')
    const root = conversation(() => root.box.scrollTop < 600 ? [target] : [newer])
    const app = mount({ sessions: [{ id: 'hit', snippet: 'Straße' }] }, [root])
    await app.search('STRASSE')
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(target.scrollIntoView).toHaveBeenCalledOnce()
    expect(root.box.scrollTop).toBeLessThan(600)
  })

  it.each(['opening', 'loadingOlder'])('等待 %s 结束后才调用 loadThrough，不让同文抢先命中', async (phase) => {
    const wrong = chatRow('needle', 'other')
    const target = chatRow('answer', '14:assistant-step3:2')
    const root = conversation(() => [wrong, target])
    let ready = false
    let entries: object[] = []
    const loadThrough = vi.fn(async () => {
      if (ready) entries = [{ type: 'event', event: { type: 'assistant/message', data: { turn: 3, step: 2 }, seq: 8 } }]
    })
    const app = mount({ sessions: [{ id: 'hit', seq: 8, field: 'response', snippet: 'needle' }] }, [root], {
      binding: () => ({
        session: { loadThrough, getSnapshot: () => ({
          openState: !ready && phase === 'opening' ? 'loading' : 'open', loadingOlder: !ready && phase === 'loadingOlder',
        }) }, eventSource: { getSnapshot: () => ({ entries }) },
      }),
    })
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(500)
    expect(loadThrough).not.toHaveBeenCalled()
    ready = true
    await vi.advanceTimersByTimeAsync(20_000)
    expect(loadThrough).toHaveBeenCalledExactlyOnceWith(8)
    expect(target.scrollIntoView).toHaveBeenCalledOnce()
    expect(wrong.scrollIntoView).not.toHaveBeenCalled()
  })

  it('事件行缺席时回到中途经过的虚拟窗口，重新挂载后按完整摘录而非重复词定位', async () => {
    const duplicate = chatRow('pear apple', 'other')
    const target = chatRow('apple far pear', 'match')
    const root = conversation(() => root.box.scrollTop === 0 ? []
      : root.box.scrollTop < 600 ? [duplicate, target] : [duplicate])
    const event = { type: 'assistant/message', data: { turn: 3, step: 2 }, seq: 8 }
    const app = mount({ sessions: [{ id: 'hit', seq: 8, field: 'response', snippet: '…apple far pear…' }] }, [root], {
      binding: () => ({ session: { loadThrough: async () => {} },
        eventSource: { getSnapshot: () => ({ entries: [{ type: 'event', event }] }) } }),
    })
    await app.search('pear apple')
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(root.positions).toContain(0)
    expect(target.scrollIntoView).toHaveBeenCalledOnce()
    expect(duplicate.scrollIntoView).not.toHaveBeenCalled()
    expect(app.toasts).toHaveLength(0)
  })

  it('历史正文定位失败时提示，最近标题命中或取消跳转不提示', async () => {
    const history = mount({ sessions: [{ id: 'hit', snippet: 'needle' }] })
    await history.search()
    history.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(history.toasts[0]?.textContent).toContain('未能定位')
    const title = mount({}, [], recent)
    await title.search()
    title.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(title.openSession).toHaveBeenCalledWith('a')
    expect(title.toasts).toHaveLength(0)
  })

  it('事件加载不返回时仍有限时的文字回退，并排除异类、隐藏行和思考块', async () => {
    const prompt = chatRow('needle', 'a', 'input', 'user')
    const hidden = { ...chatRow('needle', 'b'), matches: (s: string) => s.includes('[data-chat-empty]') }
    const reasoning = chatRow('needle', 'c', 'reasoning')
    const target = chatRow('needle', 'd')
    const root = conversation(() => [prompt, hidden, reasoning, target])
    const loadThrough = vi.fn(() => new Promise(() => {}))
    const app = mount({ sessions: [{ id: 'hit', seq: 7, field: 'response', snippet: 'needle' }] }, [root], {
      binding: () => ({ session: { loadThrough } }),
    })
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(loadThrough).toHaveBeenCalledWith(7)
    expect(target.scrollIntoView).toHaveBeenCalledOnce()
    for (const row of [prompt, hidden, reasoning]) expect(row.scrollIntoView).not.toHaveBeenCalled()
  })

  it.each(['removed', 'error', 'throw'])('事件不可用（%s）时只回退到该消息类型的正文', async (reason) => {
    const target = chatRow('needle', 'answer')
    const wrong = chatRow('needle', '13:input-messagea', 'input', 'user')
    const root = conversation(() => [wrong, target])
    const loadThrough = vi.fn(async () => { if (reason === 'throw') throw new Error('offline') })
    const event = { seq: 5, type: 'user/message', data: { id: 'a' } }
    const app = mount({ sessions: [{ id: 'hit', seq: 5, field: 'response', snippet: 'needle' }] }, [root], {
      binding: () => ({
        session: { loadThrough, getSnapshot: () => ({ removed: reason === 'removed', openState: reason === 'error' ? 'error' : 'open' }) },
        eventSource: { getSnapshot: () => ({ entries: [{ type: 'event', event }] }) },
      }),
    })
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(loadThrough).toHaveBeenCalledTimes(reason === 'removed' || reason === 'error' ? 0 : 1)
    expect(target.scrollIntoView).toHaveBeenCalledOnce()
    expect(wrong.scrollIntoView).not.toHaveBeenCalled()
  })

  it.each([
    ['user/message', {}, 'prompt', 'input', 'user'],
    ['assistant/message', { turn: 3 }, 'response', 'response', 'assistant-step'],
  ] as const)('事件 %s 缺少稳定 event-key 时仍回退到正文', async (type, data, field, part, kind) => {
    const target = chatRow('needle', 'answer', part, kind)
    const root = conversation(() => [target])
    const loadThrough = vi.fn(async () => {})
    const app = mount({ sessions: [{ id: 'hit', seq: 5, field, snippet: 'needle' }] }, [root], {
      binding: () => ({
        session: { loadThrough, getSnapshot: () => ({ openState: 'open' }) },
        eventSource: { getSnapshot: () => ({ entries: [{ type: 'event', event: { seq: 5, type, data } }] }) },
      }),
    })
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(loadThrough).toHaveBeenCalledWith(5)
    expect(target.scrollIntoView).toHaveBeenCalledOnce()
    expect(app.toasts).toHaveLength(0)
  })

  it('现代宿主确认索引 field 与事件类型矛盾时不做破坏性逐屏扫描', async () => {
    const target = chatRow('needle', 'answer')
    const root = conversation(() => [target])
    const loadThrough = vi.fn(async () => {})
    const app = mount({ sessions: [{ id: 'hit', seq: 5, field: 'response', snippet: 'needle' }] }, [root], {
      binding: () => ({
        session: { loadThrough, getSnapshot: () => ({ openState: 'open' }) },
        eventSource: { getSnapshot: () => ({ entries: [{ type: 'event', event: {
          seq: 5, type: 'user/message', data: { id: 'a' },
        } }] }) },
      }),
    })
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(loadThrough).toHaveBeenCalledWith(5)
    expect(target.scrollIntoView).not.toHaveBeenCalled()
    expect(app.toasts[0]?.textContent).toContain('未能定位')
    expect(root.box.scrollTop).toBe(600)
  })

  it('现代宿主加载后事件窗口没有 seq 时不做破坏性文字扫描', async () => {
    const target = chatRow('needle', 'answer')
    const root = conversation(() => [target])
    const loadThrough = vi.fn(async () => {})
    const app = mount({ sessions: [{ id: 'hit', seq: 999999, field: 'response', snippet: 'needle' }] }, [root], {
      binding: () => ({
        session: { loadThrough, getSnapshot: () => ({ openState: 'open', historyLoadStatus: 'idle' }) },
        eventSource: { getSnapshot: () => ({ entries: [], hasMore: false }) },
      }),
    })
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(loadThrough).toHaveBeenCalledWith(999999)
    expect(target.scrollIntoView).not.toHaveBeenCalled()
    expect(app.toasts[0]?.textContent).toContain('未能定位')
    expect(root.box.scrollTop).toBe(600)
  })

  it('现代宿主失配期间 paging anchor 改写滚动位置后恢复原视口', async () => {
    const target = chatRow('needle', 'answer')
    const root = conversation(() => [target])
    const loadThrough = vi.fn(async () => { root.box.scrollTop = 880 })
    const app = mount({ sessions: [{ id: 'hit', seq: 999999, field: 'response', snippet: 'needle' }] }, [root], {
      binding: () => ({
        session: { loadThrough, getSnapshot: () => ({ openState: 'open', historyLoadStatus: 'idle' }) },
        eventSource: { getSnapshot: () => ({ entries: [], hasMore: false }) },
      }),
    })
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(loadThrough).toHaveBeenCalledWith(999999)
    expect(root.positions).toContain(880)
    expect(root.box.scrollTop).toBe(600)
    expect(target.scrollIntoView).not.toHaveBeenCalled()
    expect(app.toasts[0]?.textContent).toContain('未能定位')
  })

  it('结构化窗口缺 seq 但宿主报告加载错误时仍保留文字回退', async () => {
    const target = chatRow('needle', 'answer')
    const root = conversation(() => [target])
    const loadThrough = vi.fn(async () => {})
    const app = mount({ sessions: [{ id: 'hit', seq: 9, field: 'response', snippet: 'needle' }] }, [root], {
      binding: () => ({
        session: { loadThrough, getSnapshot: () => ({ openState: 'open', historyLoadStatus: 'error' }) },
        eventSource: { getSnapshot: () => ({ entries: [], hasMore: true }) },
      }),
    })
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(loadThrough).toHaveBeenCalledWith(9)
    expect(target.scrollIntoView).toHaveBeenCalledOnce()
    expect(app.toasts).toHaveLength(0)
  })

  it('负 seq 命中直接提示并保留原滚动位置，不触发虚拟列表扫描', async () => {
    const target = chatRow('needle', 'answer')
    const root = conversation(() => [target])
    const app = mount({ sessions: [{ id: 'hit', seq: -1, field: 'response', snippet: 'needle' }] }, [root])
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(target.scrollIntoView).not.toHaveBeenCalled()
    expect(app.toasts[0]?.textContent).toContain('未能定位')
    expect(root.box.scrollTop).toBe(600)
  })

  it('多词查询不会把单个高亮词当成定位候选', () => {
    const { findTextInScroller } = loadClient({ document: { createTreeWalker } }).__testing
    const box = conversation(() => [chatRow('pear only', 'a')]).box
    const hit = { snippet: 'pear only', highlights: [{ start: 0, end: 4 }] }
    expect(findTextInScroller(box, 'pear apple', hit)).toBeNull()
  })

  it('带引号短语不会降级成无引号摘要或乱序单词', () => {
    const { findTextInScroller } = loadClient({ document: { createTreeWalker } }).__testing
    const box = conversation(() => [chatRow('apple far pear', 'a')]).box
    expect(findTextInScroller(box, '"pear apple"', { snippet: 'apple far pear' })).toBeNull()
  })

  it('两条消息各命中一个词不算命中，滚至顶部后恢复原位置', async () => {
    const rows = [chatRow('pear', 'a'), chatRow('apple', 'b')]
    const root = conversation(() => rows)
    const highlights = [{ start: 0, end: 4 }, { start: 5, end: 10 }]
    const app = mount({ sessions: [{ id: 'hit', snippet: 'pear apple', highlights }] }, [root])
    await app.search('pear apple')
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(root.positions).toContain(0)
    expect(root.box.scrollTop).toBe(600)
    expect(app.toasts[0]?.textContent).toContain('未能定位')
    for (const row of rows) expect(row.scrollIntoView).not.toHaveBeenCalled()
  })

  it('宿主反复回弹同一窗口时停止扫描，并在回弹结束后恢复原位置', async () => {
    const root = conversation(() => [], 'hit', (value, previous) => value < previous ? previous : value)
    const app = mount({ sessions: [{ id: 'hit', snippet: 'needle' }] }, [root])
    await app.search()
    app.key('Enter')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(app.toasts[0]?.textContent).toContain('未能定位')
    expect(root.box.scrollTop).toBe(600)
    expect(root.positions.length).toBeLessThan(10)
  })

  it('取消发生在恢复等待期间时不再迟写原滚动位置', async () => {
    let hostSnapback = true
    const root = conversation(() => [], 'hit', (value, previous) => hostSnapback && value < previous ? previous : value)
    const app = mount({ sessions: [{ id: 'hit', snippet: 'needle' }] }, [root])
    await app.search()
    app.key('Enter')
    let writesAtCancel = -1
    setTimeout(() => {
      app.dispose()
      hostSnapback = false
      root.box.scrollTop = 456
      writesAtCancel = root.positions.length
    }, 15_050)
    await vi.advanceTimersByTimeAsync(15_050)
    expect(writesAtCancel).toBeGreaterThan(0)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(root.positions.length).toBe(writesAtCancel)
    expect(root.box.scrollTop).toBe(456)
  })

  it.each(['卸载', '重开'])('激活后面板已关闭；%s 必须取消后续查找，不再覆盖用户的滚动位置', async (action) => {
    const root = conversation(() => [chatRow('other', 'a')])
    const app = mount({ sessions: [{ id: 'hit', snippet: 'needle' }] }, [root])
    await app.search()
    app.key('Enter')
    for (let i = 0; i < 150 && root.positions.length === 0; i++) await vi.advanceTimersByTimeAsync(100)
    expect(root.box.scrollTop).toBeLessThan(600)
    if (action === '卸载') app.dispose()
    else app.key('k')
    root.box.scrollTop = 456
    await vi.advanceTimersByTimeAsync(20_000)
    expect(root.box.scrollTop).toBe(456)
    expect(app.toasts).toHaveLength(0)
  })
})
