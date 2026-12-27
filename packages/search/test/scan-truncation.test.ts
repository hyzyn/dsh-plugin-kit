/**
 * @hyzyn/dsh-global-search — 回退扫描「被超时切走」必须如实标记的回归测试。
 *
 * 现场：宿主 FTS 不可用时逐会话扫描原始事件，整体超时 10s 后返回**已收集的部分结果**
 * 以免长时间无响应。但调用方原先只看
 * 「结果非空」就写缓存——于是「还没扫完」的部分清单被 30s 固化，用户立刻重试也拿到
 * 同一份不完整结果（空结果早就防了这一手，非空的部分结果漏了）。
 *
 * 超时、到达扫描上限或无法读全时均标记 truncated，不再把部分结果当成查全。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { searchSessionsByScan } from '../src/index.js'

const doc = (text: string, time: number, kind = 'user') => ({
  type: 'user/message', time, seq: time, data: { source: { kind }, content: [{ type: 'text', text }] },
})

afterEach(() => {
  vi.useRealTimers()
})

describe('searchSessionsByScan：当前结构化正文', () => {
  it('换源和同一个服务内的替换均立即生效，不因同词或换词返回旧文', async () => {
    const service = (text: string) => ({
      listSessions: async () => [{ header: { id: 'shared-id' } }],
      readSurface: vi.fn(async () => ({ events: [doc(text, 1)] })),
    })
    const a = service('共同关键词 甲方')
    const b = service('共同关键词 乙方')
    expect((await searchSessionsByScan(a, '共同', 1)).hits[0]?.snippet).toBe('共同关键词 甲方')
    expect((await searchSessionsByScan(b, '共同', 1)).hits[0]?.snippet).toBe('共同关键词 乙方')
    expect((await searchSessionsByScan(b, '甲方', 1)).hits).toEqual([])
    expect((await searchSessionsByScan(a, '甲方', 1)).hits).toHaveLength(1)
    a.readSurface.mockResolvedValue({ events: [doc('共同关键词 新正文', 2)] })
    expect((await searchSessionsByScan(a, '甲方', 1)).hits).toEqual([])
    expect((await searchSessionsByScan(a, '共同', 1)).hits[0]?.snippet).toBe('共同关键词 新正文')
  })

  it('回退扫描排除工具、思考、运行时注入、未知来源和混合消息中的参数', async () => {
    const sessionQuery = {
      listSessions: async () => [{ header: { id: 'mixed' } }],
      readSurface: async () => ({ events: [
        { ...doc('排除 工具结果', 1), type: 'tool/result' },
        doc('排除 注入', 2, 'runtime-context'), doc('排除 未知', 3, ''),
        doc('保留 提问', 6),
        { type: 'assistant/message', time: 7, seq: 7, data: { message: {
          source: { kind: 'model' }, content: [
            { type: 'text', text: '保留' }, { type: 'reasoning', text: '排除 思考' },
            { type: 'tool-call', name: '排除', arguments: '排除 参数' }, { type: 'text', text: '回复' },
          ],
        } } },
      ] }),
    }
    expect((await searchSessionsByScan(sessionQuery, '排除', 1)).hits).toEqual([])
    for (const query of ['提问', '回复']) {
      expect((await searchSessionsByScan(sessionQuery, query, 1)).hits[0]?.snippet).toBe(`保留 ${query}`)
    }
    expect((await searchSessionsByScan(sessionQuery, '保留 回复', 1)).hits[0]).toMatchObject({ seq: 7, field: 'response' })
  })

  it('无法验证扁平文本时不出摘要，单会话故障保留其它命中并报告不完整', async () => {
    const listSessions = async () => [{ header: { id: 'bad' } }, { header: { id: 'ok' } }]
    const flat = { listSessions, filterEvents: async () => [{ type: 'user/message', text: '参数' }] }
    expect(await searchSessionsByScan(flat, '参数', 1)).toEqual({ hits: [], truncated: true })
    const readSurface = async (id: string) => {
      if (id === 'bad') throw Error('unreadable')
      return { events: [doc('x'.repeat(160) + 'HelloSearch', 1)] }
    }
    const page = await searchSessionsByScan({ listSessions, readSurface }, 'HelloSearch', 2)
    expect(page.truncated).toBe(true)
    expect(page.hits[0]?.snippet).toContain('HelloSearch')
    expect(await searchSessionsByScan({ listSessions, readSurface }, 'HelloSearch', 2, undefined, 1)).toEqual({ hits: [], truncated: true })
  })
})

describe('searchSessionsByScan：截断标记', () => {
  it('慢会话不阻塞其它 worker 继续取候选；取消后立即结束且不再读取新会话', async () => {
    vi.useFakeTimers()
    const listSessions = async () => Array.from({ length: 10 }, (_, i) => ({ header: { id: String(i) } }))
    const readSurface = vi.fn(async (id: string) => {
      if (id === '0') await new Promise<void>(() => {})
      return { events: id === '9' ? [doc('末尾命中', 9)] : [] }
    })
    const pending = searchSessionsByScan({ listSessions, readSurface }, '命中', 2)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await pending).toMatchObject({ truncated: true, hits: [{ id: '9' }] })
    const controller = new AbortController()
    const blocked = vi.fn(() => new Promise<never>(() => {}))
    const cancelled = searchSessionsByScan({ listSessions, readSurface: blocked }, '命中', 2, controller.signal)
    await vi.advanceTimersByTimeAsync(1)
    controller.abort()
    expect(await cancelled).toEqual({ truncated: true, hits: [] })
    expect(blocked).toHaveBeenCalledTimes(6)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('被超时切走 → truncated=true，已收集的命中照样返回（部分结果不冒充全量）', async () => {
    vi.useFakeTimers()
    const sessionQuery = {
      listSessions: async () => [{ header: { id: 'fast' } }, { header: { id: 'slow' } }],
      readSurface: async (id: string) => {
        if (id === 'slow') {
          // 卡住的会话：超时窗口内不会返回
          await new Promise((resolve) => setTimeout(resolve, 60_000))
          return { events: [] }
        }
        return { events: [doc('命中文本', 2)] }
      },
    }
    const pending = searchSessionsByScan(sessionQuery, '命中', 10)
    await vi.advanceTimersByTimeAsync(10_000)
    const result = await pending
    expect(result.truncated).toBe(true)
    expect(result.hits.map((hit) => hit.id)).toEqual(['fast'])
  })

  it('正常扫完 → truncated=false', async () => {
    const sessionQuery = {
      listSessions: async () => [{ header: { id: 'a' } }],
      readSurface: async () => ({ events: [doc('命中文本', 2)] }),
    }
    const result = await searchSessionsByScan(sessionQuery, '命中', 10)
    expect(result.truncated).toBe(false)
    expect(result.hits.map((hit) => hit.id)).toEqual(['a'])
  })

  it('会话清单都拿不到（没扫成）→ 也按 truncated 处理，免得空结果被固化', async () => {
    const sessionQuery = {
      listSessions: async () => { throw new Error('session store unavailable') },
      readSurface: async () => ({ events: [] }),
    }
    const result = await searchSessionsByScan(sessionQuery, '命中', 10)
    expect(result.truncated).toBe(true)
    expect(result.hits).toEqual([])
  })
})
