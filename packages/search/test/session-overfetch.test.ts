/**
 * @hyzyn/dsh-search — 会话全文搜索「先多取、再过滤、后截断」的回归测试。
 *
 * 现场（PR #25）：`searchSessions` 向宿主只问 `maxResults` 条命中，拿到之后才丢掉
 * 子代理会话与 GUI 打不开的会话。命中榜前面几屏若多是子代理会话，面板就只剩一两条、
 * 甚至为空——哪怕还有大量可打开的会话命中。修法是向宿主多取几倍，过滤后再截断。
 *
 * 为什么这里还要一条 vitest：同一行为在 `scripts/route-smoke.mjs` 的 c2 里已经有用例，
 * 但 `@hyzyn/dsh-search run smoke` **不在 `ci.yml` 里**（也不在 `pnpm verify:list`——
 * 它是 hermetic 的假 ctx 脚本，不是真机脚本），所以那条守卫只在有人手跑时才存在。
 * 这里用**真 cordis** 把同一条判据钉进 `pnpm test`，让回归在 CI 就红。
 *
 * 索引与扫描都要在限额前剔除不可见会话。旧 FTS 只给候选，正文从当前面复核。
 *
 * 判据为什么能钉住宿主契约：`dsh-session-query` 分页是**超出 `maxLimit` 直接抛
 * `SESSION_QUERY_INVALID_LIMIT`**（不是静默夹取），默认 `maxLimit = 100`。所以多取的
 * 那个数字既不能小于 `maxResults`（等于白取），也不能越过宿主默认上限（会让整条 FTS
 * 路径抛错、退化成逐会话扫描）。两头的边界都在下面钉住。
 */
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Config, SessionQueryLike } from '../src/index.js'

type Route = {
  kind: string
  path: string
  handler: (req: unknown, res: unknown) => Promise<void>
}

interface SearchRequest {
  query: string
  limit?: number
  eventFilters?: unknown[]
}

interface Hit {
  header: { id: string; origin?: string }
  bestMatch: { snippet: string; time: number }
}

interface World {
  /** GUI 打得开的会话（`sessions.list()` 的返回）。 */
  visible: string[]
  /** 宿主命中榜：顺序即宿主的相关度排序，`searchSessions` 按 limit 截前面的。 */
  ranked: Hit[]
}

const QUERY_PATH = '/api/dsh-search/query'

const hit = (id: string, header: { origin?: string } = {}): Hit => ({
  header: { id, ...header },
  bestMatch: { snippet: `命中 ${id}`, time: 1 },
})

/** 8 条子代理 + 4 条打不开 + 10 条正常：修之前只取 8 条时，面板会是空的。 */
const subagentIds = Array.from({ length: 8 }, (_, index) => `sub-${index}`)
const hiddenIds = Array.from({ length: 4 }, (_, index) => `hidden-${index}`)
const normalIds = Array.from({ length: 10 }, (_, index) => `main-${index}`)

const world: World = {
  // 子代理会话也进 `sessions.list()`：这样「子代理不出现」只能来自 header 判定，
  // 而不是被可见性过滤顺手挡掉——两条判据各自被单独钉住。
  visible: [...subagentIds, ...normalIds],
  ranked: [
    ...subagentIds.map((id) => hit(id, { origin: 'subagent' })),
    ...hiddenIds.map((id) => hit(id)),
    ...normalIds.map((id) => hit(id)),
  ],
}

/** 记录 writeHead / end 的假响应（与 route-admission.test.ts 同形）。 */
function makeRes(): { status: number; body: unknown; writeHead: (status: number) => void; end: (text?: string) => void } {
  const res = {
    status: 0,
    body: undefined as unknown,
    writeHead(status: number) {
      res.status = status
    },
    end(text?: string) {
      try {
        res.body = text === undefined ? undefined : JSON.parse(text)
      } catch {
        res.body = text
      }
    },
  }
  return res
}

/** 本机回环、无 Origin 的裸请求：与真机脚本 / curl 的形态一致。 */
function makeReq(query: string, disconnect?: AbortSignal): unknown {
  return {
    method: 'GET',
    url: `${QUERY_PATH}?q=${encodeURIComponent(query)}`,
    headers: { host: '127.0.0.1:3080' },
    socket: { remoteAddress: '127.0.0.1' },
    once(_event: string, listener: () => void) { disconnect?.addEventListener('abort', listener, { once: true }) },
    removeListener(_event: string, listener: () => void) { disconnect?.removeEventListener('abort', listener) },
  }
}

/** 真 WebServer 服务的最小替身：路由注册进来。 */
function makeWebServer(routes: Route[]): unknown {
  return {
    host: '127.0.0.1',
    protocol: 'http:',
    register(route: Route) {
      routes.push(route)
      return () => { routes.splice(routes.indexOf(route), 1) }
    },
    on() {},
    waterfall() {},
  }
}

const mounted: Array<() => Promise<void>> = []
const prompt = (text: string, seq = 1, kind = 'user') => ({
  type: 'user/message', seq, time: seq, data: { source: { kind }, content: [{ type: 'text', text }] },
})
const index = (snippet: string, id = 'main-0') => ({
  capabilities: () => ({ enabled: true, maxLimit: 100 }),
  search: async () => ({ items: [{ sessionId: id, match: { time: 10, snippet } }], complete: true }),
})

/**
 * 用真 cordis 把插件挂起来，并把四个被读到的服务都真提供出来
 * （真 cordis 上读一个没 `inject`、也没 `provide` 的服务名会抛，
 * 假 ctx 的冒烟测不到这一层——见 route-admission.test.ts 的文件头）。
 */
async function mount(
  config: Config = {},
  sessionSearch?: object,
  legacy: boolean | SessionQueryLike = true,
  workspaceRegistry?: object,
  persistenceList?: (options?: { signal?: AbortSignal }) => Promise<unknown[]>,
) {
  const routes: Route[] = []
  const calls: SearchRequest[] = []
  const persistenceOptions: Array<{ signal?: AbortSignal } | undefined> = []
  const { apply, inject, name } = await import('../src/index.js')
  const ctx = new Context()
  ctx.provide('webServer', makeWebServer(routes) as never)
  let detachSearch = sessionSearch && ctx.provide('sessionSearch', sessionSearch as never)
  if (workspaceRegistry) ctx.provide('workspaceRegistry', workspaceRegistry as never)
  let lastQuery = ''
  if (legacy) ctx.provide('sessionQuery', (legacy === true ? {
    searchSessions: async (request: SearchRequest) => {
      calls.push(request)
      lastQuery = request.query
      // 宿主行为：分页按相关度取前 limit 条。
      return { items: world.ranked.slice(0, request.limit ?? world.ranked.length) }
    },
    readSurface: async (id: string) => ({ events: [prompt(`${lastQuery} ${id}`)] }),
  } : legacy) as never)
  ctx.provide('sessions', { list: () => world.visible.map((id) => ({ id })) } as never)
  ctx.provide('sessionPersistence', {
    list: async (options?: { signal?: AbortSignal }) => {
      persistenceOptions.push(options)
      return persistenceList === undefined ? [] : await persistenceList(options)
    },
  } as never)
  ctx.provide('tools', { schemas: () => [] } as never)
  const fiber = await ctx.plugin({ name, inject, apply }, config)
  mounted.push(async () => {
    await fiber.dispose()
    expect(routes).toHaveLength(0)
  })

  const call = async (query: string, disconnect?: AbortSignal) => {
    const route = routes.find((item) => item.path === QUERY_PATH)
    if (route === undefined) throw new Error(`路由未注册：${QUERY_PATH}（已注册 ${routes.map((r) => r.path).join(', ')}）`)
    const res = makeRes()
    await route.handler(makeReq(query, disconnect), res)
    return res as { status: number; body: { sessions: Array<{ id: string; snippet: string }>; sessionStatus: string } }
  }

  async function rebind(next?: object) {
    await detachSearch?.()
    detachSearch = next && ctx.provide('sessionSearch', next as never)
  }
  return { calls, persistenceOptions, call, rebind, ctx }
}

describe('会话 FTS：先多取、再过滤、后截断（真 cordis）', () => {
  afterEach(async () => {
    for (const dispose of mounted.splice(0)) await dispose()
    vi.restoreAllMocks()
  })

  it('独立 sessionSearch 不依赖旧服务：限制字段、来源和取数上限，过滤后再截断', async () => {
    const search = vi.fn(async () => ({
      items: ['hidden-0', 'main-0', 'main-1', 'main-2'].map((sessionId) => ({
        sessionId, match: { snippet: `摘要 ${sessionId}`, time: 42 },
      })),
      complete: true,
    }))
    const { call } = await mount({ maxResults: 2 }, {
      capabilities: () => ({ enabled: true, maxLimit: 4 }), search,
    }, false)
    const res = await call('独立索引')
    expect(res.body.sessions).toEqual([
      { id: 'main-0', snippet: '摘要 main-0', time: 42 },
      { id: 'main-1', snippet: '摘要 main-1', time: 42 },
    ])
    expect(search).toHaveBeenCalledWith({
      query: '独立索引', fields: ['prompt', 'response'], origins: [null, 'rewind'], requireCwd: true, limit: 4,
      includeSessionIds: world.visible,
    }, { signal: expect.any(AbortSignal) })
    await call('独立索引')
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('新旧服务并存时优先 sessionSearch，索引未完成的命中不进结果缓存', async () => {
    const search = vi.fn(async () => ({
      items: [{ sessionId: 'main-2', match: { snippet: '部分命中', time: 42 } }], complete: false,
    }))
    const { call, calls } = await mount({}, { capabilities: () => ({ enabled: true, maxLimit: 100 }), search })
    expect((await call('未完成索引')).body).toMatchObject({ sessionStatus: 'partial', sessions: [{ id: 'main-2' }] })
    await call('未完成索引')
    expect(search).toHaveBeenCalledTimes(2)
    expect(calls).toHaveLength(0)
  })

  it('把断连信号放进 sessionPersistence.list 的 options，并排除工作区归档会话', async () => {
    const disconnect = new AbortController()
    const search = vi.fn(async () => ({
      items: [
        { sessionId: 'main-0', match: { snippet: '已归档', time: 42 } },
        { sessionId: 'main-1', match: { snippet: '可打开', time: 41 } },
      ],
      complete: true,
    }))
    const { call, persistenceOptions } = await mount({}, { capabilities: () => ({ enabled: true, maxLimit: 20 }), search }, true, {
      archivedSessionIds: ['main-0'],
    })
    expect((await call('归档过滤', disconnect.signal)).body.sessions).toEqual([
      { id: 'main-1', snippet: '可打开', time: 41 },
    ])
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ excludeSessionIds: ['main-0'] }), {
      signal: expect.any(AbortSignal),
    })
    expect(persistenceOptions[0]?.signal).toBe(search.mock.calls[0]?.[1]?.signal)
  })

  it('不同挂载不共用查询结果或可见列表，冷会话从持久化快照读取', async () => {
    for (const id of ['cold-a', 'cold-b']) {
      const { call } = await mount({}, {
        capabilities: () => ({ enabled: true, maxLimit: 20 }),
        search: async () => ({
          items: [{ sessionId: id, match: { snippet: '冷会话', time: 42 } }], complete: true,
        }),
      }, false, undefined, async () => [{ header: { id, cwd: '/project' } }])
      expect((await call('同一查询')).body.sessions?.map(s => s.id)).toEqual([id])
    }
  })

  it('多个挂载共享服务时，正文替换对两者立即生效', async () => {
    let text = '共同关键词 甲方'
    const legacy = {
      listSessions: async () => [{ header: { id: 'main-0' } }],
      readSurface: vi.fn(async () => ({ events: [prompt(text)] })),
    }
    const a = await mount({}, undefined, legacy)
    const b = await mount({}, undefined, legacy)
    expect((await a.call('共同')).body.sessions).toMatchObject([{ snippet: text }])
    text = '共同关键词 乙方'
    expect((await b.call('共同')).body.sessions).toMatchObject([{ snippet: text }])
    expect((await b.call('甲方')).body.sessions).toEqual([])
    expect((await a.call('乙方')).body.sessions).toMatchObject([{ snippet: text }])
    expect((await a.call('甲方')).body.sessions).toEqual([])
  })

  it('索引返回前归档时重取，在后续请求中也即时排除', async () => {
    const archivedSessionIds: string[] = []
    const search = vi.fn(async () => {
      archivedSessionIds.push('main-0')
      return {
        items: ['main-0', 'main-1'].map(sessionId => ({ sessionId, match: { snippet: '命中', time: 42 } })),
        complete: true,
      }
    })
    const { call } = await mount({}, { capabilities: () => ({ enabled: true, maxLimit: 20 }), search }, false, { archivedSessionIds })
    expect((await call('动态归档')).body.sessions?.map(s => s.id)).toEqual(['main-1'])
    archivedSessionIds.push('main-1')
    expect((await call('动态归档')).body.sessions).toEqual([])
    expect(search).toHaveBeenCalledTimes(3)
  })

  it('列冷会话期间断连，不把仅含活跃会话的部分结果留给下一次请求', async () => {
    const disconnect = new AbortController()
    const search = vi.fn(async () => ({
      items: ['main-0', 'cold'].map(sessionId => ({ sessionId, match: { snippet: '命中', time: 42 } })),
      complete: true,
    }))
    const { call } = await mount({}, { capabilities: () => ({ enabled: true, maxLimit: 20 }), search }, false, undefined, async options => {
      disconnect.abort()
      options?.signal?.throwIfAborted()
      return [{ header: { id: 'cold', cwd: '/project' } }]
    })
    expect((await call('断连重试', disconnect.signal)).body.sessions).toEqual([])
    expect((await call('断连重试')).body.sessions?.map(s => s.id)).toEqual(['main-0', 'cold'])
    expect(search).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])('独立索引不可用时回退到旧服务（enabled=%s）', async (enabled) => {
    const search = vi.fn(async () => { throw new Error('index offline') })
    const { call, calls } = await mount({}, { capabilities: () => ({ enabled, maxLimit: 20 }), search })
    expect((await call(`回退 ${enabled}`)).body.sessions?.map(s => s.id)).toEqual(normalIds.slice(0, 8))
    expect(search).toHaveBeenCalledTimes(enabled ? 1 : 0)
    expect(calls).toHaveLength(1)
  })

  it('两种会话服务都缺席时不影响其它搜索通道', async () => {
    const { call } = await mount({}, undefined, false)
    expect(await call('没有服务')).toMatchObject({ status: 200, body: { sessions: [], sessionStatus: 'unavailable' } })
  })

  it('同一挂载换源、撤销和查询中换源都不会再给出原服务的同名摘要', async () => {
    const { call, rebind } = await mount({}, index('旧'), false)
    expect((await call('同词')).body.sessions[0].snippet).toBe('旧')
    await rebind(index('新'))
    expect((await call('同词')).body.sessions[0].snippet).toBe('新')
    await rebind({ ...index(''), search: async () => {
      await rebind(index('第三版'))
      return index('旧的迟到响应').search()
    } })
    expect((await call('同词')).body.sessions[0].snippet).toBe('第三版')
    await rebind()
    for (const q of ['同词', '新词']) expect((await call(q)).body.sessions).toEqual([])
  })

  it('同词并发迟回不污染下一次查询，主索引临时失败后立即恢复', async () => {
    const fresh = index('新').search
    const slow = Promise.withResolvers<Awaited<ReturnType<typeof fresh>>>()
    const started = Promise.withResolvers<void>()
    const search = vi.fn(fresh)
      .mockImplementationOnce(() => { started.resolve(); return slow.promise })
      .mockImplementationOnce(fresh)
      .mockRejectedValueOnce(Error('offline'))
    const { call } = await mount({}, { ...index(''), search })
    const first = call('相同')
    await started.promise
    expect((await call('相同')).body.sessions[0].snippet).toBe('新')
    slow.resolve(await index('迟到').search())
    await first
    expect((await call('相同')).body.sessions[0].snippet).toBe('相同 main-0')
    expect((await call('相同')).body.sessions[0].snippet).toBe('新')
  })

  it('预热 → 归档 → 永久删除并移出归档，即使索引滞后也不复现摘要', async () => {
    const archivedSessionIds: string[] = []
    let cold = [{ header: { id: 'cold', cwd: '/project' } }]
    const { call } = await mount({}, index('旧', 'cold'), false, { archivedSessionIds }, async () => cold)
    expect((await call('相同')).body.sessions).toHaveLength(1)
    archivedSessionIds.push('cold')
    expect((await call('相同')).body.sessions).toEqual([])
    archivedSessionIds.length = 0
    cold = []
    expect((await call('相同')).body.sessions).toEqual([])
  })

  it.each(['workspace/session-deleted', 'session-persistence/flush', 'session/event'])('请求中收到 %s 不返回旧摘要', async event => {
    const search = vi.fn(index('更新').search).mockImplementationOnce(async () => {
      const ids = ['main-0']
      if (event === 'session/event') ctx.emit(event as never, { id: ids[0] }, { surfaceOp: { op: 'replace' } })
      else ctx.emit(event as never, event.endsWith('deleted') ? { sessionIds: ids } : ids)
      return index('旧').search()
    })
    const { call, ctx } = await mount({}, { ...index(''), search }, false)
    const { sessions } = (await call('事件')).body
    if (event.endsWith('deleted')) expect(sessions).toEqual([])
    else expect(sessions[0].snippet).toBe('更新')
    expect(search).toHaveBeenCalledTimes(2)
  })

  it.each(['独立索引', '旧 FTS', '扫描'])('%s 归档与解档不占结果或扫描名额', async engine => {
    const archivedSessionIds: string[] = []
    const ids = ['main-0', 'main-1']
    const ranked = ids.map(id => hit(id))
    const legacy = {
      searchSessions: engine === '旧 FTS' ? async () => ({ items: ranked }) : undefined,
      listSessions: async () => ranked,
      readSurface: vi.fn(async (id: string) => ({ events: [prompt('共同 ' + id)] })),
    }
    const primary = { ...index(''), search: async () => ({ complete: true,
      items: ids.map(sessionId => ({ sessionId, match: { snippet: '共同', time: 2 } })),
    }) }
    const { call } = await mount({ maxResults: 1, maxScanSessions: 1 }, engine === '独立索引' ? primary : undefined, legacy, { archivedSessionIds })
    expect((await call('共同')).body.sessions[0]?.id).toBe(ids[0])
    archivedSessionIds.push(ids[0])
    legacy.readSurface.mockClear()
    expect((await call('共同')).body.sessions[0]?.id).toBe(ids[1])
    expect(legacy.readSurface).not.toHaveBeenCalledWith(ids[0])
    archivedSessionIds.pop()
    expect((await call('共同')).body.sessions[0]?.id).toBe(ids[0])
  })

  it('可见集失败仅保留已知可见的结果，冷会话恢复后同词立即可见；归档 getter 故障不放行', async () => {
    const primary = { ...index(''), search: async () => ({ complete: true,
      items: ['main-0', 'cold'].map(sessionId => ({ sessionId, match: { snippet: '共同', time: 2 } })),
    }) }
    let broken = false
    const registry = { get archivedSessionIds() { if (broken) throw Error('no archive'); return [] } }
    const { call } = await mount({}, primary, false, registry,
      vi.fn(async () => [{ id: 'cold', cwd: '/project' }]).mockRejectedValueOnce(Error('no list')))
    expect((await call('共同')).body).toMatchObject({ sessionStatus: 'partial', sessions: [{ id: 'main-0' }] })
    expect((await call('共同')).body).toMatchObject({ sessionStatus: 'complete', sessions: [{ id: 'main-0' }, { id: 'cold' }] })
    broken = true
    expect((await call('共同')).body).toMatchObject({ sessionStatus: 'failed', sessions: [] })
  })

  it('可见范围全部读取失败时不信任索引；无服务时单独报告不可用', async () => {
    const search = vi.fn(index('不可见').search)
    const { ctx, call } = await mount({}, { ...index(''), search }, false)
    const broken = { list() { throw Error('offline') } }
    ctx.set('sessions', broken as never)
    ctx.set('sessionPersistence', broken as never)
    expect((await call('正文')).body).toMatchObject({ sessionStatus: 'failed', sessions: [] })
    ctx.set('sessions', {} as never)
    ctx.set('sessionPersistence', {} as never)
    expect((await call('正文')).body).toMatchObject({ sessionStatus: 'unavailable', sessions: [] })
    expect(search).not.toHaveBeenCalled()
  })

  it('FTS 混合命中仅使用当前面正文，即使最佳命中是注入或参数也继续核实其它事件', async () => {
    const response = { type: 'assistant/message', seq: 0, time: 3, data: { message: {
      source: { kind: 'model' }, content: [
        { type: 'text', text: 'PublicNote' }, { type: 'reasoning', text: 'ReasonMarker' },
        { type: 'tool-call', name: 'ToolMarker', arguments: 'ArgMarker' },
      ],
    } } }
    const legacy = {
      searchSessions: async () => ({ items: [{ header: { id: 'main-0' }, bestMatch: { seq: 1, snippet: 'ArgMarker' } }] }),
      readSurface: async () => ({ events: [prompt('InjectedOnly', 1, 'runtime-context'), response] }),
    }
    const { call } = await mount({}, undefined, legacy)
    for (const q of ['ArgMarker', 'ReasonMarker', 'ToolMarker', 'InjectedOnly']) expect((await call(q)).body.sessions).toEqual([])
    expect((await call('publicnote')).body.sessions).toEqual([{ id: 'main-0', field: 'response', snippet: 'PublicNote', seq: 0, time: 3 }])
    const flat = await mount({}, undefined, { searchSessions: legacy.searchSessions })
    expect((await flat.call('ArgMarker')).body).toMatchObject({ sessions: [], sessionStatus: 'unavailable' })
  })

  it.each(['indexing', 'settled', 'failed', 'complete', 'missing'])('流式完成帧：%s，保留摘要区间与事件序号', async state => {
    const match = { seq: 0, field: 'prompt', snippet: 'ＡＰＩ', highlights: [{ start: 0, end: 3 }], time: 4 }
    const { call } = await mount({}, {
      ...index('不应走非流式入口'),
      async *stream() {
        if (state !== 'indexing') yield { type: 'matches', items: [{ sessionId: 'main-0', match }] }
        if (state !== 'missing') yield { type: 'done', complete: state === 'complete', progress: { state } }
      },
    }, false)
    const { body } = await call('api')
    expect(body.sessionStatus).toBe(state === 'settled' ? 'partial' : state === 'missing' ? 'failed' : state)
    expect(body.sessions).toEqual(state === 'indexing' ? [] : [{ id: 'main-0', ...match }])
  })

  it('搜索途中断连会取消查询，不再回退到旧索引', async () => {
    const disconnect = new AbortController()
    const { call, calls } = await mount({}, {
      capabilities: () => ({ enabled: true, maxLimit: 100 }),
      async search(_query: unknown, { signal }: { signal: AbortSignal }) {
        disconnect.abort()
        signal.throwIfAborted()
        return { items: [], complete: true }
      },
    })
    expect((await call('取消查询', disconnect.signal)).body.sessions).toEqual([])
    expect(disconnect.signal.aborted).toBe(true)
    expect(calls).toHaveLength(0)
  })

  it('默认 maxResults = 8 时向宿主多取（40 条），且不越过宿主默认 maxLimit', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const { calls, call } = await mount()
      const res = await call('多取倍数')
      expect(res.status).toBe(200)
      expect(calls).toHaveLength(1)
      expect(calls[0].limit).toBe(40)
      // 多取绝不能小于 maxResults——否则比修之前还少取。
      expect(calls[0].limit as number).toBeGreaterThanOrEqual(8)
      // 宿主的 maxLimit 是**校验**而不是夹取：越过它会让 FTS 整条路径抛错退化成逐会话扫描。
      expect(calls[0].limit as number).toBeLessThanOrEqual(100)
    } finally {
      spy.mockRestore()
    }
  })

  it('子代理 / 打不开的会话不占名额：过滤后仍然给满 8 条正常会话', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      // 修之前只取 8 条：宿主前 8 条全是子代理，过滤后为空。
      const { calls, call } = await mount()
      const res = await call('过滤 截断')
      expect(res.status).toBe(200)
      // 先断言**行为**（拿到 8 条正常会话），再断言 mechanism（多取了多少）：
      // 反证时前者先红，说的才是「用户看不到结果」而不是「常量对不上」。
      expect(res.body.sessions?.map((session) => session.id)).toEqual(normalIds.slice(0, 8))
      expect(calls[0].limit).toBe(40)
    } finally {
      spy.mockRestore()
    }
  })

  it('多取随 maxResults 缩放，并在 50 封顶（宿主默认上限的余量）', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const small = await mount({ maxResults: 3 })
      await small.call('缩放 三')
      expect(small.calls[0].limit).toBe(15)

      const capped = await mount({ maxResults: 12 })
      await capped.call('封顶 十二')
      expect(capped.calls[0].limit).toBe(50)

      // 边界：多取只能比 maxResults 多，不能比它少。
      const wide = await mount({ maxResults: 50 })
      await wide.call('封顶 五十')
      expect(wide.calls[0].limit as number).toBeGreaterThanOrEqual(50)
      expect(wide.calls[0].limit as number).toBeLessThanOrEqual(100)
    } finally {
      spy.mockRestore()
    }
  })
})
