/**
 * @hyzyn/dsh-search — DSH Web GUI 的全局搜索插件（宿主半体）。
 *
 * 能力：
 * - 在 GUI 侧边栏提供「全局搜索」入口，弹窗内搜索历史会话、Prompt、MCP 工具。
 * - 历史会话优先走 sessionSearch，旧宿主回退到 sessionQuery；
 *   Prompt 读取 ~/.dsh/prompts.yml 托管区块；MCP 工具从 ctx.tools.schemas()
 *   枚举 mcp__ 前缀工具。
 *
 * 浏览器半体（./client）通过 /api/dsh-search/query 查询。路由准入分两路：
 * 本机回环维持 loopback + 同源围栏；非本机（反代 / `--trusted-host`）走 kit 的
 * `admitRoute`：只认宿主已准入的 owner Peer（WebServer handler 第三参；未传时查
 * `connection.admit`，旧宿主回退 `connection.requestRejection`）——同一套 Host/Origin
 * 围栏加浏览器会话，所以反代后面的 GUI 不再 403，而未登录的远程请求是 401、
 * 受限身份（remote-access 签发的会话）是 403。
 */
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { admitRoute, definePlugin, dshHome, listRegisteredTools, registerLiteralSection } from '@hyzyn/dsh-kit'
import type { RoutePeer, ToolListingService } from '@hyzyn/dsh-kit'
import yaml from 'js-yaml'

export interface Config {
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
  /** 是否搜索设置面板（插件配置 → 插件配置）。默认 true。 */
  includePanels?: boolean
  /** 是否向 agent 注入插件能力公告。默认开。 */
  announceToAgent?: boolean
  /** 会话回退扫描的最大会话数：宿主 FTS 不可用时按会话最近优先截断到此数，上限 500。默认 80。 */
  maxScanSessions?: number
}

const promptFilePath = () => process.env.DSH_PROMPT_FILE?.trim() || join(dshHome(), 'prompts.yml')

/* ------------------------------------------------------------------ *
 * Prompt 读取（与 dsh-prompt 共用同一托管文件，只读不改）
 * ------------------------------------------------------------------ */

interface PromptVersion {
  id: string
  label?: string
  note?: string
  content: string
  createdAt: string
}

interface Prompt {
  id: string
  name: string
  description?: string
  versions: PromptVersion[]
  activeVersionId: string | null
  ab: { enabled: boolean; aVersionId: string; bVersionId: string; aWeight: number }
  updatedAt: string
}

interface PromptStore {
  activePromptId: string | null
  prompts: Prompt[]
}

interface ManagedRead {
  store: PromptStore
  fileError?: string
  file: string
}

function emptyStore(): PromptStore {
  return { activePromptId: null, prompts: [] }
}

/**
 * 托管文件解析缓存（P1 优化：单文件，无容量上限）：
 * 以文件路径 + (mtimeMs, size) 为 key 复用整个 ManagedRead（含 fileError），
 * 文件未变化时不再 readFileSync + yaml.load；文件不存在（含 statSync 抛错）
 * 也缓存该状态，避免每次 existsSync。
 */
let promptStoreCache: { key: string; value: ManagedRead } | undefined

/** 文件指纹：mtimeMs + size；文件不存在或 statSync 失败返回 undefined（按不存在处理）。 */
function promptFileFingerprint(file: string): string | undefined {
  try {
    const stat = statSync(file)
    return stat.mtimeMs + ':' + stat.size
  } catch {
    return undefined
  }
}

function readPromptStore(): ManagedRead {
  const file = promptFilePath()
  const fingerprint = promptFileFingerprint(file)
  const key = file + '|' + (fingerprint ?? 'missing')
  const cached = promptStoreCache
  if (cached !== undefined && cached.key === key) return cached.value
  const result = parsePromptStore(file, fingerprint !== undefined)
  promptStoreCache = { key, value: result }
  return result
}

/** 解析托管区块（不做缓存）；existed 为 false 时按空文件处理。 */
function parsePromptStore(file: string, existed: boolean): ManagedRead {
  const text = existed ? readFileSync(file, 'utf8') : ''
  const lines = text.split('\n')
  const start = lines.findIndex((line) => line.includes('dsh-prompt-manager managed'))
  const result: ManagedRead = { store: emptyStore(), file }
  if (start === -1) return result
  const end = lines.findIndex((line, index) => index > start && line.includes('end dsh-prompt-manager managed'))
  if (end === -1) {
    result.fileError = '托管区块缺少结束标记（# --- end dsh-prompt-manager managed ---）'
    return result
  }
  const block = lines.slice(start + 1, end).join('\n')
  if (block.trim() === '' || block.split('\n').every((line) => line.trim() === '' || line.trim().startsWith('#'))) return result
  try {
    const parsed = yaml.load(block) as Partial<PromptStore> | null
    if (typeof parsed !== 'object' || parsed === null) {
      result.fileError = '托管区块不是 YAML 对象'
      return result
    }
    const prompts = (Array.isArray(parsed.prompts) ? parsed.prompts : []).flatMap((item) => {
      if (typeof item !== 'object' || item === null) return []
      const raw = item as Partial<Prompt>
      const versions = Array.isArray(raw.versions) ? (raw.versions as PromptVersion[]) : []
      const rawAb = raw.ab as Partial<Prompt['ab']> | undefined
      return [{
        ...raw,
        versions,
        activeVersionId: typeof raw.activeVersionId === 'string' ? raw.activeVersionId : null,
        ab: {
          enabled: rawAb?.enabled === true,
          aVersionId: typeof rawAb?.aVersionId === 'string' ? rawAb.aVersionId : (versions[0]?.id ?? ''),
          bVersionId: typeof rawAb?.bVersionId === 'string' ? rawAb.bVersionId : (versions[versions.length - 1]?.id ?? ''),
          aWeight: typeof rawAb?.aWeight === 'number' ? rawAb.aWeight : 50,
        },
      } as Prompt]
    })
    result.store = {
      activePromptId: typeof parsed.activePromptId === 'string' ? parsed.activePromptId : null,
      prompts,
    }
  } catch (error) {
    result.fileError = '托管区块解析失败: ' + (error instanceof Error ? error.message : String(error))
  }
  return result
}

/* ------------------------------------------------------------------ *
 * 搜索逻辑
 * ------------------------------------------------------------------ */

function normalizeQuery(raw: string): string {
  return raw.trim().toLowerCase()
}

function includesText(haystack: string | undefined, query: string): boolean {
  if (!haystack) return false
  return haystack.toLowerCase().includes(query)
}

export function makeSnippet(text: string, query: string, radius = 60): string {
  const lower = text.toLowerCase()
  // 多词查询与服务端正则一致按空白切分（正则把空格编译为 \s+）；单词查询即单词组。
  const terms = query.trim().split(/\s+/u).filter((term) => term !== '')
  const found = terms
    .map((term) => ({ start: lower.indexOf(term), length: term.length }))
    .filter((item) => item.start !== -1)
  if (found.length === 0) return text.slice(0, radius * 2) + (text.length > radius * 2 ? '…' : '')
  let start: number
  let end: number
  if (found.length === terms.length) {
    // 全部命中：窗口覆盖从最小起点到最大终点，两端各向外扩 40 字符，总长截到 240 字符。
    const rawStart = Math.min(...found.map((item) => item.start))
    const rawEnd = Math.max(...found.map((item) => item.start + item.length))
    start = Math.max(0, rawStart - 40)
    end = Math.min(text.length, rawEnd + 40, start + 240)
  } else {
    // 部分命中：以第一个命中的词为锚，沿用单词 radius 窗口语义。
    const anchor = found[0]
    start = Math.max(0, anchor.start - radius)
    end = Math.min(text.length, anchor.start + anchor.length + radius)
  }
  return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ').trim() + (end < text.length ? '…' : '')
}

interface PromptHit {
  id: string
  name: string
  description?: string
  snippet: string
  active: boolean
}

function searchPrompts(rawQuery: string, limit: number): PromptHit[] {
  const query = normalizeQuery(rawQuery)
  if (query === '') return []
  const managed = readPromptStore()
  const hits: PromptHit[] = []
  for (const prompt of managed.store.prompts) {
    if (hits.length >= limit) break
    const nameHit = includesText(prompt.name, query)
    const descriptionHit = includesText(prompt.description, query)
    const version = prompt.versions.find((item) =>
      includesText(item.content, query) || includesText(item.label, query) || includesText(item.note, query),
    )
    if (!nameHit && !descriptionHit && version === undefined) continue
    const snippet = version !== undefined
      ? makeSnippet(version.content, query)
      : (prompt.description ?? prompt.name)
    hits.push({
      id: prompt.id,
      name: prompt.name,
      ...(prompt.description !== undefined ? { description: prompt.description } : {}),
      snippet,
      active: prompt.id === managed.store.activePromptId,
    })
  }
  return hits
}

type SessionStatus = 'complete' | 'indexing' | 'partial' | 'failed' | 'unavailable'

interface SessionHit {
  id: string
  snippet: string
  time: number
  seq?: number | null
  field?: 'prompt' | 'response'
  highlights?: Array<{ start: number; end: number }>
}

interface HistoryPage {
  sessions: SessionHit[]
  sessionStatus: SessionStatus
}

interface IndexRequest {
  query: string
  fields: string[]
  origins: (string | null)[]
  requireCwd: boolean
  includeSessionIds: string[]
  excludeSessionIds?: string[]
  limit: number
}

type IndexHit = { sessionId: string; match: Omit<SessionHit, 'id'> }
type IndexFrame =
  | { type: 'matches'; items: IndexHit[] }
  | { type: 'done'; complete: boolean; progress?: { state: 'indexing' | 'settled' | 'failed' } }

interface SessionSearchLike {
  capabilities(): { enabled: boolean; maxLimit: number }
  stream?(request: IndexRequest, options: { signal?: AbortSignal }): AsyncIterable<IndexFrame>
  search(request: IndexRequest, options: { signal?: AbortSignal }): Promise<{ items: IndexHit[]; complete: boolean }>
}

interface SurfaceMessage {
  source?: { kind?: string }
  content?: Array<{ type: string; text?: string }>
}

interface SurfaceEvent {
  type: string
  seq: number
  time: number
  data: SurfaceMessage & { message?: SurfaceMessage }
}

export interface SessionQueryLike {
  searchSessions?(request: {
    query: string
    sessionFilters?: unknown[]
    eventFilters?: unknown[]
    limit?: number
  }, exec?: { signal?: AbortSignal }): Promise<{
    items?: Array<{ header?: { id?: string }; bestMatch?: { seq?: number; snippet?: string; time?: number } }>
    nextCursor?: string
  }>
  listSessions?(signal?: AbortSignal): Promise<Array<{ header: { id: string } }>>
  readSurface?(sessionId: string): Promise<{ events: SurfaceEvent[] }>
}

const MAX_SCAN_SESSIONS = 80
// 旧 FTS 的部分命中实际来自工具参数，或指向不能打开的会话；多取后按原相关度核实。
const FTS_OVERFETCH_FACTOR = 5
const FTS_MAX_FETCH = 50
const SESSION_SCAN_CONCURRENCY = 6
const SCAN_TIMEOUT_MS = 10_000

/**
 * 生成本地扫描的文本过滤器，语义与宿主 compileSessionTextFilter 对齐：
 * 大小写不敏感、空白弹性、正则元字符转义。
 */
export function compileLocalTextFilter(query: string): RegExp {
  const pattern = query.trim().split(/\s+/u).map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('\\s+')
  return new RegExp(pattern, 'iu')
}

/** 普通 search() 丢失构建进度。只有明确收到 indexing 才允许客户端自动重试。 */
async function searchIndex(search: SessionSearchLike, request: IndexRequest, signal: AbortSignal): Promise<HistoryPage> {
  const items: IndexHit[] = []
  let sessionStatus: SessionStatus = 'failed'
  if (search.stream) {
    for await (const frame of search.stream(request, { signal })) {
      signal.throwIfAborted()
      if (frame.type === 'matches') {
        items.push(...frame.items)
        continue
      }
      const state = frame.progress?.state
      sessionStatus = frame.complete ? 'complete' : state === 'indexing' || state === 'failed' ? state : 'partial'
      break
    }
  } else {
    const page = await search.search(request, { signal })
    items.push(...page.items)
    sessionStatus = page.complete ? 'complete' : 'partial'
  }
  const sessions = items.map(({ sessionId, match: { snippet, time, seq, field, highlights } }) => ({
    id: sessionId, snippet, time, seq, field, highlights,
  }))
  return { sessions, sessionStatus }
}

async function getVisibleSessions(ctx: Context, signal: AbortSignal) {
  const ids = new Set<string>()
  const live = getService(ctx, 'sessions') as { list?(): Array<{ id: string }> } | undefined
  const persistence = getService(ctx, 'sessionPersistence') as {
    list?(options: { signal: AbortSignal }): Promise<Array<{ id?: string; cwd?: string; header?: { id?: string; cwd?: string } }>>
  } | undefined
  let read = false
  let partial = false
  if (live?.list) {
    try {
      for (const session of live.list()) ids.add(session.id)
      read = true
    } catch {
      partial = true
    }
  }
  if (persistence?.list) {
    try {
      for (const meta of await persistence.list({ signal })) {
        // 新快照的 id / cwd 在 header 中，兼容旧的扁平记录。
        if (isSubagentHeader(meta.header) || isSubagentHeader(meta)) continue
        const id = meta.id ?? meta.header?.id
        if (id && (meta.cwd ?? meta.header?.cwd) !== undefined) ids.add(id)
      }
      read = true
    } catch {
      partial = true
    }
  }
  return { ids, read, partial }
}

function archivedIds(ctx: Context): Set<string> {
  const registry = getService(ctx, 'workspaceRegistry') as { archivedSessionIds?: readonly string[] } | undefined
  // 旧宿主可以没有归档服务；已有服务的 getter 抛错则不能假定「无人归档」。
  return new Set(registry?.archivedSessionIds ?? [])
}

function bindings(ctx: Context) {
  // Cordis 为同一个服务创建多份跟踪代理。只用原对象比较绑定，不绕开代理调用方法。
  function identity(name: string) {
    const service = getService(ctx, name) as Record<symbol, unknown> | undefined
    return service?.[Symbol.for('cordis.original')] ?? service
  }
  const primary = identity('sessionSearch')
  const legacy = identity('sessionQuery')
  const persistence = identity('sessionPersistence')
  const sessions = identity('sessions')
  const registry = identity('workspaceRegistry')
  return {
    available: !!(primary || legacy),
    current: () => primary === identity('sessionSearch') && legacy === identity('sessionQuery')
      && persistence === identity('sessionPersistence') && sessions === identity('sessions') && registry === identity('workspaceRegistry'),
  }
}

/**
 * 新旧宿主没有贯穿索引、当前面与可见集的共同修订号。跨请求只复用宿主自己的索引，
 * 不再用时间窗口猜测这三者是否仍一致。只记录尚在途的请求所遇到的变更。
 */
function createHistorySearch(ctx: Context, limit: number, maxScanSessions: number) {
  const active = new Set<{ changed: Set<string>; deleted: Set<string> }>()
  const events = ctx as unknown as {
    on?(name: 'workspace/session-deleted', listener: (event: { sessionIds: string[] }) => void): void
    on?(name: 'session-persistence/flush', listener: (ids: string[]) => void): void
    on?(name: 'session/event', listener: (session: { id: string }, event: { surfaceOp?: { op: string } | 'append' }) => void): void
  }
  events.on?.('workspace/session-deleted', ({ sessionIds }) => {
    for (const request of active) for (const id of sessionIds) request.deleted.add(id)
  })
  events.on?.('session-persistence/flush', ids => {
    for (const request of active) for (const id of ids) request.changed.add(id)
  })
  events.on?.('session/event', (session, event) => {
    if (typeof event.surfaceOp === 'object' && event.surfaceOp.op === 'replace') {
      for (const request of active) request.changed.add(session.id)
    }
  })

  return async (query: string, signal: AbortSignal): Promise<HistoryPage> => {
    if ([...query].length < 2) return { sessions: [], sessionStatus: 'complete' }
    const updates = { changed: new Set<string>(), deleted: new Set<string>() }
    active.add(updates)
    try {
      // 等待服务时换源、归档或正文发生变化，按新范围补查一次；持续变化则不返回旧摘要。
      for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
        updates.changed.clear()
        const before = bindings(ctx)
        if (!before.available) return { sessions: [], sessionStatus: 'unavailable' }
        const visible = await getVisibleSessions(ctx, signal)
        signal.throwIfAborted()
        if (!before.current()) continue
        if (!visible.read) return { sessions: [], sessionStatus: visible.partial ? 'failed' : 'unavailable' }
        const archived = archivedIds(ctx)
        for (const id of archived) visible.ids.delete(id)
        for (const id of updates.deleted) visible.ids.delete(id)
        const page = await searchHistory(ctx, query, limit, signal, maxScanSessions, visible.ids, archived)
        signal.throwIfAborted()
        if (!before.current()) continue
        const current = archivedIds(ctx)
        if (current.size !== archived.size || [...current].some(id => !archived.has(id))) continue
        const sessions = page.sessions.filter(hit => visible.ids.has(hit.id)).slice(0, limit)
        if (sessions.some(hit => updates.changed.has(hit.id) || updates.deleted.has(hit.id))) continue
        const sessionStatus = visible.partial && page.sessionStatus === 'complete' ? 'partial' : page.sessionStatus
        return { sessions, sessionStatus }
      }
      return { sessions: [], sessionStatus: 'partial' }
    } catch {
      // 此通道的服务故障不影响 Prompt、工具或设置。
      return { sessions: [], sessionStatus: 'failed' }
    } finally {
      active.delete(updates)
    }
  }
}

async function searchHistory(
  ctx: Context, query: string, limit: number, signal: AbortSignal, maxScanSessions: number,
  visible: Set<string>, archived: Set<string>,
): Promise<HistoryPage> {
  const fetchLimit = Math.min(limit * FTS_OVERFETCH_FACTOR, FTS_MAX_FETCH)
  const search = getService(ctx, 'sessionSearch') as SessionSearchLike | undefined
  let failed = false
  if (search) {
    try {
      const caps = search.capabilities()
      if (caps.enabled) {
        return await searchIndex(search, {
          query, fields: ['prompt', 'response'], origins: [null, 'rewind'], requireCwd: true,
          includeSessionIds: [...visible], limit: Math.min(fetchLimit, caps.maxLimit),
          ...(archived.size ? { excludeSessionIds: [...archived] } : {}),
        }, signal)
      }
    } catch {
      signal.throwIfAborted()
      failed = true
    }
  }
  const legacy = getService(ctx, 'sessionQuery') as SessionQueryLike | undefined
  if (!legacy?.readSurface) return { sessions: [], sessionStatus: failed ? 'failed' : 'unavailable' }
  if (legacy.searchSessions) {
    try {
      // 旧 FTS 的 bestMatch.snippet 混有工具参数，只取候选 id 和首选事件序号。
      const page = await legacy.searchSessions({
        query, limit: fetchLimit,
        sessionFilters: [{ kind: 'id', values: [...visible] }],
        eventFilters: [
          { kind: 'type', values: ['user/message', 'assistant/message'] },
          { kind: 'surface', values: ['current'] },
        ],
      }, { signal })
      const candidates = (page.items ?? []).flatMap(({ header, bestMatch }) =>
        header?.id && visible.has(header.id) && !isSubagentHeader(header) ? [{ id: header.id, seq: bestMatch?.seq }] : [])
      const { hits, truncated } = await readCandidates(legacy, candidates, query, limit, signal)
      const partial = truncated || (hits.length < limit && page.nextCursor !== undefined)
      return { sessions: hits, sessionStatus: partial ? 'partial' : 'complete' }
    } catch {
      signal.throwIfAborted()
      // openAt: 'never' 等旧索引不可用的场景按最近会话扫描。
      failed = true
    }
  }
  if (!legacy.listSessions) return { sessions: [], sessionStatus: failed ? 'failed' : 'unavailable' }
  const scan = await scanSessions(legacy, query, limit, signal, maxScanSessions, visible)
  return { sessions: scan.hits, sessionStatus: scan.truncated ? 'partial' : 'complete' }
}

/**
 * 防御式读取会话记录时间（ms）：依次尝试 header 与记录顶层上的
 * time / updatedAt / createdAt / startTime，number 直接用，string 用
 * Date.parse（NaN 视为缺失），取能解析到的最大值；全部缺失返回 undefined。
 */
export function readRecordTime(record: unknown): number | undefined {
  if (typeof record !== 'object' || record === null) return undefined
  const source = record as { header?: Record<string, unknown> } & Record<string, unknown>
  const header = typeof source.header === 'object' && source.header !== null ? source.header : {}
  let best: number | undefined
  for (const value of [header.time, header.updatedAt, header.createdAt, header.startTime, source.time, source.updatedAt, source.createdAt, source.startTime]) {
    const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : Number.NaN
    if (!Number.isFinite(parsed)) continue
    if (best === undefined || parsed > best) best = parsed
  }
  return best
}

/**
 * subagent 会话不能作为主会话打开（sessions.open 只接受主会话或已编目的
 * 子会话地址，直接 open 子会话 id 视图是空白），搜索结果里必须排除。
 */
export function isSubagentHeader(header: unknown): boolean {
  if (typeof header !== 'object' || header === null) return false
  const source = header as { origin?: unknown; delegationDepth?: unknown }
  if (source.origin === 'subagent') return true
  return typeof source.delegationDepth === 'number' && source.delegationDepth > 0
}

/**
 * 记录按时间降序排列（最近优先）：没有时间的记录排在有时间记录之后并保持原有相对顺序，
 * 有时间记录之间用原索引做稳定 tie-break。
 */
export function sortRecordsByTimeDesc<T>(records: T[]): T[] {
  return records
    .map((record, index) => ({ record, index, time: readRecordTime(record) }))
    .sort((a, b) => {
      if (a.time === undefined && b.time === undefined) return a.index - b.index
      if (a.time === undefined) return 1
      if (b.time === undefined) return -1
      return a.time === b.time ? a.index - b.index : b.time - a.time
    })
    .map((entry) => entry.record)
}

/** 直接扫描入口只读当前面，没有结构化事件的旧服务不降级到扁平文本。 */
export async function searchSessionsByScan(
  sessionQuery: SessionQueryLike,
  query: string,
  limit: number,
  signal?: AbortSignal,
  maxScanSessions = MAX_SCAN_SESSIONS,
): Promise<{ hits: SessionHit[]; truncated: boolean }> {
  return scanSessions(sessionQuery, query, limit, signal, maxScanSessions)
}

async function scanSessions(
  service: SessionQueryLike, query: string, limit: number, signal: AbortSignal | undefined,
  maxScanSessions: number, visible?: Set<string>,
): Promise<{ hits: SessionHit[]; truncated: boolean }> {
  if (!service.listSessions || !service.readSurface || signal?.aborted) return { hits: [], truncated: true }
  try {
    const records = await service.listSessions(signal)
    const eligible = records.filter(({ header }) => !isSubagentHeader(header) && (!visible || visible.has(header.id)))
    const candidates = sortRecordsByTimeDesc(eligible).slice(0, maxScanSessions).map(({ header }) => ({ id: header.id }))
    const page = await readCandidates(service, candidates, query, limit, signal)
    page.hits.sort((a, b) => b.time - a.time)
    return { hits: page.hits, truncated: page.truncated || eligible.length > maxScanSessions }
  } catch {
    return { hits: [], truncated: true }
  }
}

/** FTS 校验和回退扫描共用一个出口：只匹配当前面、人工输入或模型回复的 text 块。 */
function matchSurface(id: string, events: SurfaceEvent[], filter: RegExp, preferredSeq?: number): SessionHit | undefined {
  let first: SessionHit | undefined
  for (const { type, data, time, seq } of events) {
    const prompt = type === 'user/message'
    if (!prompt && type !== 'assistant/message') continue
    const message = prompt ? data : data?.message
    if (!message || message.source?.kind !== (prompt ? 'user' : 'model') || !Array.isArray(message.content)) continue
    const text = message.content.flatMap(block => block?.type === 'text' && typeof block.text === 'string' ? [block.text] : []).join('\n')
    const match = filter.exec(text)
    if (!match) continue
    const start = Math.max(0, match.index - 40)
    const end = Math.min(text.length, match.index + match[0].length + 40, start + 240)
    const snippet = (start ? '…' : '') + text.slice(start, end).replace(/\s+/gu, ' ').trim() + (end < text.length ? '…' : '')
    const hit: SessionHit = { id, snippet, time, seq, field: prompt ? 'prompt' : 'response' }
    if (preferredSeq === undefined || seq === preferredSeq) return hit
    first ??= hit
  }
  return first
}

async function readCandidates(
  service: SessionQueryLike, candidates: Array<{ id: string; seq?: number }>, query: string, limit: number, signal?: AbortSignal,
): Promise<{ hits: SessionHit[]; truncated: boolean }> {
  const filter = compileLocalTextFilter(query)
  const matches: Array<SessionHit | undefined> = []
  let found = 0
  let next = 0
  let truncated = false
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  // 一个慢会话不能拖住其余读取。按候选下标写入，迟到的高排名命中仍排在前面。
  const worker = async () => {
    while (!stopped && !signal?.aborted && next < candidates.length && found < limit) {
      const index = next++
      const { id, seq } = candidates[index]
      try {
        const snapshot = await service.readSurface!(id)
        if (stopped || signal?.aborted) return
        const hit = matchSurface(id, snapshot.events, filter, seq)
        if (hit) {
          matches[index] = hit
          found++
        }
      } catch {
        truncated = true
      }
    }
  }
  let stop!: () => void
  const interrupted = new Promise<void>(resolve => {
    stop = () => { stopped = true; truncated = true; resolve() }
  })
  try {
    timer = setTimeout(stop, SCAN_TIMEOUT_MS)
    signal?.addEventListener('abort', stop, { once: true })
    const workers = Array.from({ length: Math.min(SESSION_SCAN_CONCURRENCY, candidates.length) }, worker)
    await Promise.race([Promise.all(workers), interrupted])
    const hits = matches.filter(hit => hit !== undefined).slice(0, limit)
    return { hits: signal?.aborted ? [] : hits, truncated: truncated || !!signal?.aborted }
  } finally {
    stopped = true
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

interface McpToolHit {
  name: string
  description: string
}

function searchMcpTools(ctx: Context, rawQuery: string, limit: number): McpToolHit[] {
  const query = normalizeQuery(rawQuery)
  if (query === '') return []
  // 枚举口 `schemas()` / `getAll()` 的跨档判据只在 `@hyzyn/dsh-kit` 的 `tools-compat` 认
  // （0.3.0-alpha.1 把 `schemas()` 整个删掉、换成 `getAll()`）。只认旧名字的后果是**全局搜索里的
  // MCP 工具一路为空**——不报错、也不影响别的功能，所以两个都认、优先旧名字。
  const tools = getService(ctx, 'tools') as ToolListingService | undefined
  const schemas = listRegisteredTools(tools) as ReadonlyArray<{ name: string; description?: string }>
  const hits: McpToolHit[] = []
  for (const schema of schemas) {
    if (hits.length >= limit) break
    if (!schema.name.startsWith('mcp__')) continue
    if (!includesText(schema.name, query) && !includesText(schema.description, query)) continue
    hits.push({ name: schema.name, description: schema.description ?? '' })
  }
  return hits
}

/* ------------------------------------------------------------------ *
 * 设置面板搜索（插件配置 → 插件配置 里的可配置卡片）
 * ------------------------------------------------------------------ */

interface PanelDefinition {
  id: string
  /** section: 设置窗口一级大类（导航级）；card: 插件配置卡片 */
  kind: 'section' | 'card'
  /** 标题（中英，按 openSettingsSection/openSettingsCard 的 titleTexts 匹配顺序） */
  titles: string[]
  /** 额外可搜索关键词（含标题别名） */
  keywords: string[]
  description: string
  /** 宿主插件的 registry name；为 undefined 表示随 DSH 内置、恒可用（官方大类/卡片） */
  registryName?: string
}

/** 内置设置面板目录：设置一级大类 + 官方面板 + dsh-plugin-kit 各插件面板。 */
const PANEL_DIRECTORY: PanelDefinition[] = [
  // 设置窗口一级大类（导航级）
  {
    id: 's-general',
    kind: 'section',
    titles: ['通用设置', 'General'],
    keywords: ['general', '通用', '设置', '常规', '基础'],
    description: '界面与工具的通用选项',
  },
  {
    id: 's-models',
    kind: 'section',
    titles: ['模型', 'Models'],
    keywords: ['model', 'models', '模型', '提供商', 'provider', '推理'],
    description: '模型提供商与模型列表管理',
  },
  {
    id: 's-plugins',
    kind: 'section',
    titles: ['插件', 'Plugins'],
    keywords: ['plugin', 'plugins', '插件', '扩展'],
    description: '插件配置与插件清单',
  },
  {
    id: 's-agent-presets',
    kind: 'section',
    titles: ['Agent 预设', 'Agent presets'],
    keywords: ['agent', 'preset', '预设', 'agent preset', 'agentpresets'],
    description: '预设方案与角色模板',
  },
  {
    id: 's-market',
    kind: 'section',
    titles: ['插件市场', 'Plugin Market'],
    keywords: ['market', 'marketplace', '插件市场', '市场', '商店', 'plugin market'],
    description: '发现与安装社区插件',
  },
  // 插件配置卡片（随 DSH 内置）
  {
    id: 'terminal',
    kind: 'card',
    titles: ['终端', 'Shell'],
    keywords: ['terminal', 'bash', '终端', 'shell', '命令行'],
    description: 'Shell 行为与命令超时设置',
  },
  {
    id: 'agent-loop',
    kind: 'card',
    titles: ['Agent 循环', 'Agent loop'],
    keywords: ['agent', 'loop', '循环', 'agent loop', 'agentloop'],
    description: '循环轮次、中断与并发设置',
  },
  {
    id: 'web-search',
    kind: 'card',
    titles: ['网页搜索', 'Web search'],
    keywords: ['web', 'search', '网页', '搜索', 'websearch'],
    description: '搜索提供商与结果条数',
  },
  {
    id: 'mcp-config',
    kind: 'card',
    titles: ['MCP 服务器配置', 'MCP Server Configuration'],
    keywords: ['mcp', 'server', '服务器', '配置', '工具', '工具集'],
    description: 'stdio 本地进程或 streamable-http 远程服务',
    registryName: 'mcp-config',
  },
  {
    id: 'prompt-manager',
    kind: 'card',
    titles: ['Prompt 管理', 'Prompt Management'],
    keywords: ['prompt', 'systemprompt', '提示词', '提示', 'prompts', 'system prompt'],
    description: 'systemPrompt 可视化编辑、版本管理与 A/B 测试',
    registryName: 'prompt-manager',
  },
  {
    id: 'env-manager',
    kind: 'card',
    titles: ['环境变量 / 密钥管理', 'Environment Variables / Secrets'],
    keywords: ['env', 'environment', '环境变量', '密钥', 'secret', 'secrets', '环境'],
    description: '配置进程环境变量与敏感信息',
    registryName: 'env-manager',
  },
  {
    id: 'profile-manager',
    kind: 'card',
    titles: ['Profile 管理', 'Profile Management'],
    keywords: ['profile', 'profiles', '环境', '配置', '多环境', 'profile 管理'],
    description: 'DSH profile 的创建、复制、重命名与删除',
    registryName: 'profile-manager',
  },
  {
    id: 'rss-digest',
    kind: 'card',
    titles: ['RSS / 新闻聚合', 'RSS / News Aggregation'],
    keywords: ['rss', 'news', '新闻', '聚合', 'digest', '今日值得读'],
    description: '多源订阅与每日「今日值得读」自动摘要',
    registryName: 'rss-digest',
  },
  {
    id: 'codegraph',
    kind: 'card',
    titles: ['Codegraph 集成', 'Codegraph Integration'],
    keywords: ['codegraph', '代码图谱', '图谱', '索引', '调用链', '影响面', 'code graph'],
    description: '代码图谱索引、符号搜索与调用链分析',
    registryName: 'codegraph',
  },
  // 补漏（真机测出来的）：目录里六个插件卡片都有 registryName 门禁，唯独漏了 docker，
  // 于是「全局搜索」里搜 Docker 找不到那张卡片 —— 而插件确实装了（settings 命名空间
  // 'docker' 已在册）。它和下面这些是同一类卡片，不该漏。
  {
    id: 'docker',
    kind: 'card',
    titles: ['Docker 容器面板', 'Docker Containers'],
    keywords: ['docker', 'podman', '容器', 'container', '镜像', 'image', '网络', 'network', '卷', 'volume', 'compose', '日志'],
    description: '容器 / 镜像 / 网络 / 卷的查看与变更，以及 SSH 远程 docker 目标',
    registryName: 'docker',
  },
  {
    id: 'loglens',
    kind: 'card',
    titles: ['日志查询', 'Log Query'],
    keywords: ['loglens', '日志', 'log', 'loki', 'elasticsearch', 'opensearch', '检索', '查询'],
    description: '把 Loki / Elasticsearch / OpenSearch / Docker 等日志来源归一化成一个查询面（面板侧只有来源清单与开关；查询走 agent 工具 loglens_*）',
    registryName: 'loglens',
  },
]

function getLoadedRegistryNames(ctx: Context): Set<string> {
  const names = new Set<string>()
  try {
    const registry = (ctx as unknown as { registry?: { values?(): Iterable<{ name?: string }> } }).registry
    if (registry?.values !== undefined) {
      for (const runtime of registry.values()) {
        if (typeof runtime.name === 'string' && runtime.name !== '') names.add(runtime.name)
      }
    }
  } catch {
    /* registry 枚举失败不阻塞 */
  }
  return names
}

interface PanelHit {
  id: string
  /** section: 设置一级大类；card: 插件配置卡片 */
  kind: 'section' | 'card'
  name: string
  /** 标题（中英），供客户端 openSettingsSection/openSettingsCard 匹配 */
  titles: string[]
  description: string
  snippet: string
}

/** 目录条目：searchPanels 的输入，也是浏览器半体的「打开即有内容」目录。 */
interface PanelEntry extends Omit<PanelHit, 'snippet'> {
  /** 额外可搜索关键词（与 PanelDefinition.keywords 同义） */
  keywords: string[]
}

/**
 * 当前可用的设置面板清单：官方条目恒在，插件卡片按宿主已加载的插件过滤
 * （避免把未安装的卡片送给客户端）。
 * 浏览器半体的目录路由与 /query 的 panels 字段共用这一份清单。
 */
function listPanels(ctx: Context): PanelEntry[] {
  const loaded = getLoadedRegistryNames(ctx)
  const items: PanelEntry[] = []
  for (const panel of PANEL_DIRECTORY) {
    if (panel.registryName !== undefined && !loaded.has(panel.registryName)) continue
    items.push({
      id: panel.id,
      kind: panel.kind,
      name: panel.titles[0],
      titles: panel.titles,
      keywords: panel.keywords,
      description: panel.description,
    })
  }
  return items
}

function searchPanels(ctx: Context, rawQuery: string, limit: number): PanelHit[] {
  const query = normalizeQuery(rawQuery)
  if (query === '') return []
  const hits: PanelHit[] = []
  for (const panel of listPanels(ctx)) {
    if (hits.length >= limit) break
    const searchable = [...panel.titles, ...panel.keywords, panel.description].map(normalizeQuery)
    const matched = searchable.some((text) => text.includes(query))
    if (!matched) continue
    hits.push({
      id: panel.id,
      kind: panel.kind,
      name: panel.name,
      titles: panel.titles,
      description: panel.description,
      snippet: makeSnippet([...panel.titles, panel.description].join('，'), query),
    })
  }
  return hits
}

function getService(ctx: Context, name: string): unknown {
  const withGet = ctx as unknown as { get?: (service: string) => unknown }
  if (typeof withGet.get === 'function') {
    const value = withGet.get(name)
    // 可选服务缺席时不能再穿过 Cordis 代理读取未注入的属性；仅兼容直接挂属性的上下文。
    if (value !== undefined || !Object.hasOwn(ctx, name)) return value
  }
  return (ctx as unknown as Record<string, unknown>)[name]
}

/* ------------------------------------------------------------------ *
 * HTTP 路由（准入 = 本机回环围栏 ∪ 非本机宿主 Connection 鉴权，见 kit.admitRoute）
 * ------------------------------------------------------------------ */

interface ReqLike {
  method?: string
  url?: string
  headers: Record<string, string | string[] | undefined>
  socket: { remoteAddress?: string }
}

interface ResLike {
  writeHead(status: number, headers?: Record<string, string>): void
  end(body?: string): void
}

function writeJson(res: ResLike, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'referrer-policy': 'no-referrer' })
  res.end(JSON.stringify(body))
}

type RouteHandler = (req: ReqLike, res: ResLike, peer?: RoutePeer) => Promise<void>

function makeRoutes(ctx: Context, config: Config): Array<{ kind: 'exact'; path: string; handler: RouteHandler }> {
  const maxResults = Math.max(1, Math.min(50, config.maxResults ?? 8))
  const maxScanSessions = Math.max(1, Math.min(500, config.maxScanSessions ?? MAX_SCAN_SESSIONS))
  const search = config.includeSessions !== false ? createHistorySearch(ctx, maxResults, maxScanSessions) : undefined
  return [
    {
      kind: 'exact',
      path: '/api/dsh-search/catalog',
      handler: async (req, res, peer) => {
        const rejection = admitRoute(ctx, req, peer)
        if (rejection !== undefined) {
          writeJson(res, rejection.status, { error: rejection.error })
          return
        }
        if (req.method !== 'GET') {
          writeJson(res, 405, { error: 'method not allowed: ' + String(req.method) })
          return
        }
        // 目录是静态清单（不含用户数据），开关只受 includePanels 控制
        writeJson(res, 200, { ok: true, panels: config.includePanels !== false ? listPanels(ctx) : [] })
      },
    },
    {
      kind: 'exact',
      path: '/api/dsh-search/query',
      handler: async (req, res, peer) => {
        const rejection = admitRoute(ctx, req, peer)
        if (rejection !== undefined) {
          writeJson(res, rejection.status, { error: rejection.error })
          return
        }
        if (req.method !== 'GET') {
          writeJson(res, 405, { error: 'method not allowed: ' + String(req.method) })
          return
        }
        let query = ''
        try {
          query = new URL('http://localhost' + (req.url ?? '/')).searchParams.get('q') ?? ''
        } catch {
          writeJson(res, 400, { error: 'invalid query string' })
          return
        }
        const q = query.trim()
        if (q === '') {
          writeJson(res, 200, { ok: true, query: '', sessions: [], prompts: [], tools: [], panels: [] })
          return
        }
        const controller = new AbortController()
        const reqEvents = req as unknown as {
          once(event: string, listener: () => void): void
          removeListener(event: string, listener: () => void): void
        }
        const onClose = () => controller.abort()
        reqEvents.once('close', onClose)
        try {
          const [history, prompts, tools, panels] = await Promise.all([
            search?.(q, controller.signal) ?? { sessions: [] },
            config.includePrompts !== false ? Promise.resolve(searchPrompts(q, maxResults)) : Promise.resolve([]),
            config.includeMcpTools !== false ? Promise.resolve(searchMcpTools(ctx, q, maxResults)) : Promise.resolve([]),
            config.includePanels !== false ? Promise.resolve(searchPanels(ctx, q, maxResults)) : Promise.resolve([]),
          ])
          writeJson(res, 200, { ok: true, query: q, ...history, prompts, tools, panels })
        } catch (error) {
          writeJson(res, 500, { error: '搜索失败: ' + (error instanceof Error ? error.message : String(error)) })
        } finally {
          reqEvents.removeListener('close', onClose)
        }
      },
    },
  ]
}

/* ------------------------------------------------------------------ *
 * 插件本体
 * ------------------------------------------------------------------ */

const SEARCH_GUIDANCE = '本机已安装 dsh-search 插件（全局搜索）：Web GUI 侧边栏有「全局搜索」入口，⌘/Ctrl+K 也可唤出命令面板，可全文搜索历史会话、Prompt、MCP 工具与设置面板。'

const plugin = definePlugin<Config>({
  name: 'global-search',
  inject: [],
  apply(ctx: Context, config?: Config) {
    if (config?.enabled === false) return
    const routes = makeRoutes(ctx, config ?? {})

    ctx.inject(['webServer'], (webCtx: Context) => {
      webCtx.effect(() => {
        const server = (webCtx as unknown as { webServer: { register(route: { kind: string; path: string; handler: RouteHandler }): () => void } }).webServer
        const disposers = routes.map((route) => server.register(route))
        return () => {
          for (const dispose of disposers) {
            try {
              dispose()
            } catch {
              /* 释放失败不阻塞 */
            }
          }
        }
      }, 'dsh-global-search: routes')
    })

    if (config?.announceToAgent !== false) {
      ctx.inject(['systemPrompt'], (promptCtx: Context) => {
        promptCtx.effect(() => {
          const systemPrompt = (promptCtx as unknown as { systemPrompt: { section(options: { name: string; order?: number; text: string }): () => void } }).systemPrompt
          return registerLiteralSection(systemPrompt, { name: 'plugin:dsh-global-search', order: 170, text: SEARCH_GUIDANCE })
        }, 'dsh-global-search: announcement')
      })
    }

    console.log('[dsh-global-search] mounted, prompt file: ' + promptFilePath())
  },
})

export const { name, inject, apply } = plugin
