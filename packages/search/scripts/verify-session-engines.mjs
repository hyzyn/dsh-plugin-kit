/**
 * node packages/search/scripts/verify-session-engines.mjs <rc.5 的 @deepseek-ai/dsh 目录> <alpha.2 的同名目录>
 * 离线：各版自己的 Cordis + SQLite 引擎，合成会话，进程内调用当前 lib 的 GET 路由。
 * 不启动宿主、不加载 profile。旧引擎验当前面，新索引按宿主的人类转录语义验原始消息。
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readdirSync, rmdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

const queryPath = '/api/dsh-search/query'
const prompt = (text, kind = 'user') => ({
  type: 'user/message', data: { id: `prompt-${text}`, role: 'user', source: { kind }, content: [{ type: 'text', text }] },
})

function session(version, id, createdAt, ...messages) {
  const header = { version, id, createdAt, cwd: process.cwd(), isSeeded: false }
  const events = messages.map((event, seq) => ({ surfaceOp: 'append', seq, time: createdAt + seq, ...event }))
  return { id, header, events, inheritedEventCount: 0, snapshotEvents: () => events }
}

function persistence(rows) {
  const snapshot = row => row && { header: row.header, revision: 'v1' }
  const find = id => rows.find(row => row.id === id)
  return {
    list: async () => rows.map(snapshot),
    stat: async id => snapshot(find(id)),
    open: async id => ({
      inheritedEventCount: 0,
      read: async () => ({ events: find(id).events }),
      close() {},
    }),
    drainFlushed() {},
  }
}

async function mount(ctx, t) {
  const routes = new Map()
  ctx.provide('webServer', {
    host: '127.0.0.1', protocol: 'http:',
    register({ path, handler }) {
      routes.set(path, handler)
      return () => routes.delete(path)
    },
  })
  const { name, inject, apply } = await import('../lib/index.js')
  const fiber = await ctx.plugin({ name, inject, apply }, {
    maxResults: 1, includePrompts: false, includeMcpTools: false, includePanels: false, announceToAgent: false,
  })
  t.after(async () => {
    await fiber.dispose()
    assert.equal(routes.size, 0)
  })
  return async query => {
    const req = Object.assign(new EventEmitter(), {
      method: 'GET', url: `${queryPath}?q=${encodeURIComponent(query)}`,
      headers: { host: '127.0.0.1' }, socket: { remoteAddress: '127.0.0.1' },
    })
    let body
    await routes.get(queryPath)(req, {
      writeHead(status) { assert.equal(status, 200) },
      end(text) { body = JSON.parse(text) },
    })
    assert.equal(body.ok, true)
    return body
  }
}

async function verify(t, require, openAt) {
  const { Context } = require('@deepseek-ai/cordis')
  const { SESSION_FORMAT_VERSION: version } = require('@deepseek-ai/dsh-session')
  const ctx = new Context()
  const reply = {
    id: 'reply', role: 'assistant', source: { kind: 'model', provider: 'fixture', model: 'fixture' },
    content: [
      { type: 'text', text: 'PublicNote' }, { type: 'reasoning', text: 'ReasonMarker' },
      { type: 'tool-call', id: 'call', name: 'ToolMarker', arguments: '{"q":"ArgMarker"}' },
    ],
  }
  const mixed = session(version, 'mixed', 1,
    prompt('PriorMarker PriorOther 🌊 Straße then ＡＰＩ'), prompt('InjectedOnly', 'runtime-context'),
    { type: 'assistant/message', data: { message: reply } })
  const rows = [
    mixed, session(version, 'same', 10, prompt('SourceMarker firstData')),
    session(version, 'B', 20, prompt('SharedWord'), prompt('RankMarker RankMarker')),
    session(version, 'A', 30, prompt('SharedWord'), prompt('RankMarker alone')),
  ]
  const registry = { archivedSessionIds: [] }
  ctx.provide('workspaceRegistry', registry)
  const modern = openAt === undefined
  let detach, engine
  if (modern) {
    detach = ctx.provide('sessionPersistence', persistence(rows))
    engine = await ctx.plugin(require('@deepseek-ai/dsh-session-search-sqlite').SqliteSessionSearch,
      { indexPath: ':memory:', warmup: false, buildSessions: 1 })
  } else {
    ctx.provide('sessions', { list: () => rows, get: id => rows.find(row => row.id === id) })
    ctx.provide('sessionProjections', { register: async () => ({}) })
    engine = await ctx.plugin(require('@deepseek-ai/dsh-session-query-sqlite').SqliteSessionQueryEngine,
      { path: ':memory:', openAt })
  }
  t.after(() => engine.dispose())
  const query = await mount(ctx, t)

  if (modern) {
    await t.test('冷索引先报告 indexing，重查最旧会话后 complete', async () => {
      let page = await query('PublicNote')
      assert.equal(page.sessionStatus, 'indexing')
      assert.deepEqual(page.sessions, [])
      // 每查推进一片，后台也可能推进；不靠 sleep 猜索引完成时刻。
      for (let i = 0; i < rows.length && page.sessionStatus === 'indexing'; i++) page = await query('PublicNote')
      assert.equal(page.sessionStatus, 'complete')
      assert.equal(page.sessions[0].id, 'mixed')
    })
    await t.test('多词折叠命中按摘要 UTF-16 区间回读原文', async () => {
      const [hit] = (await query('api STRASSE')).sessions
      assert.equal(hit.seq, 0)
      assert.equal(hit.field, 'prompt')
      assert.deepEqual(hit.highlights.map(({ start, end }) => hit.snippet.slice(start, end)), ['Straße', 'ＡＰＩ'])
    })
  } else {
    // 阳性对照：旧宿主的扁平文本确实含参数。再用排名区分 FTS 和扫描，防止两档都退到扫描。
    const page = ctx.sessionQuery.searchSessions({ query: 'ArgMarker' })
    if (openAt === 'never') await assert.rejects(page, { code: 'SESSION_QUERY_SEARCH_DISABLED' })
    else assert.equal((await page).items[0].header.id, 'mixed')
    assert.match((await ctx.sessionQuery.filterEvents('mixed', []))[2].text, /ArgMarker/)
    assert.equal((await query('RankMarker')).sessions[0].id, openAt === 'never' ? 'A' : 'B')
  }
  await t.test('混合消息不命中工具、推理或注入上下文', async () => {
    const words = ['ArgMarker', 'ToolMarker', 'ReasonMarker', 'InjectedOnly']
    const pages = await Promise.all(words.map(query))
    assert.deepEqual(words.filter((_, i) => pages[i].sessions.length), [])
    for (const page of pages) assert.equal(page.sessionStatus, 'complete')
  })
  await t.test('摘要仅含回复正文，保留位置和高亮', async () => {
    const page = await query('PublicNote')
    assert.deepEqual(page.sessions, [{ id: 'mixed', snippet: 'PublicNote', time: 3, seq: 2, field: 'response',
      ...(modern ? { highlights: [{ start: 0, end: 10 }] } : {}) }])
    assert.equal(page.sessionStatus, 'complete')
  })
  await t.test('限一条：归档首条立即补位，解档恢复排序', async () => {
    const ids = []
    for (const archived of [[], ['A'], []]) {
      registry.archivedSessionIds = archived
      ids.push((await query('SharedWord')).sessions.map(hit => hit.id))
    }
    assert.deepEqual(ids, [['A'], ['B'], ['A']])
  })
  if (!modern) {
    await t.test('替换后，热词与换词均只查当前面', async () => {
      assert.equal((await query('PriorMarker')).sessions[0].id, 'mixed')
      const event = { ...prompt('CurrentMarker'), seq: 3, time: 4, sourceEventSeqs: [0],
        surfaceOp: { op: 'replace', startSeq: 0, endSeq: 0 } }
      mixed.events.push(event)
      ctx.emit('session/event', mixed, event)
      assert.equal((await ctx.sessionQuery.readSurface('mixed')).events[0].seq, 3)
      for (const word of ['PriorMarker', 'PriorOther']) assert.deepEqual((await query(word)).sessions, [], word)
      assert.deepEqual((await query('CurrentMarker')).sessions,
        [{ id: 'mixed', snippet: 'CurrentMarker', time: 4, seq: 3, field: 'prompt' }])
    })
  } else {
    await t.test('可见列表部分失败不丢持久化命中，恢复后重查', async () => {
      const restore = ctx.provide('sessions', { list() { throw new Error('live list offline') } })
      const page = await query('PublicNote')
      await restore()
      assert.equal(page.sessionStatus, 'partial')
      assert.equal(page.sessions[0].id, 'mixed')
      assert.equal((await query('PublicNote')).sessionStatus, 'complete')
    })
    await t.test('同一挂载同 ID 换源、删除、撤除服务', async () => {
      const word = 'SourceMarker'
      assert.equal((await query(word)).sessions[0].snippet, `${word} firstData`)
      await detach()
      const next = [session(version, 'same', 10, prompt(`${word} secondData`))]
      const remove = ctx.provide('sessionPersistence', persistence(next))
      assert.equal((await ctx.sessionSearch.search({ query: word })).items[0].match.snippet, `${word} secondData`)
      assert.equal((await query(word)).sessions[0].snippet, `${word} secondData`)
      next.length = 0
      await ctx.parallel('workspace/session-deleted', { sessionIds: ['same'] })
      ctx.emit('session-persistence/flush', ['same'])
      assert.deepEqual((await ctx.sessionSearch.search({ query: word })).items, [])
      assert.deepEqual((await query(word)).sessions, [])
      await remove()
      assert.equal((await query(word)).sessionStatus, 'unavailable')
      const broken = ctx.provide('sessionPersistence', {
        ...persistence([mixed]), open: async () => { throw new Error('synthetic read failure') },
      })
      assert.equal((await query('PublicNote')).sessionStatus, 'failed')
      await broken()
    })
  }
}

const versions = ['0.3.0-rc.5', '0.4.1-alpha.1']
const roots = process.argv.slice(2).map(dir => resolve(dir))
assert.equal(roots.length, versions.length, '用法：node verify-session-engines.mjs <rc.5 DSH 目录> <0.4.1-alpha.1 DSH 目录>')
const cwd = process.cwd()
for (const key of Object.keys(process.env)) if (key.startsWith('DSH_')) delete process.env[key]
for (const [i, root] of roots.entries()) {
  const require = createRequire(join(root, 'package.json'))
  const { name, version } = require('./package.json')
  assert.equal(name, '@deepseek-ai/dsh')
  assert.equal(version, versions[i])
  const home = mkdtempSync(join(tmpdir(), 'dsh-search-engines-'))
  const work = join(home, 'empty')
  process.env.HOME = process.env.USERPROFILE = home
  process.env.DSH_HOME = join(home, '.dsh')
  mkdirSync(work)
  process.chdir(work)
  try {
    for (const mode of ['first-search', 'never']) await test(`${version} openAt=${mode}`, t => verify(t, require, mode))
    if (version.startsWith('0.4.')) await test(`${version} sessionSearch`, t => verify(t, require))
  } finally {
    process.chdir(cwd)
    // 只收回本次新建的两个空目录；任何意外写盘都应失败并保留现场。
    assert.deepEqual(readdirSync(home), ['empty'], '内存验证不应写入配置或索引')
    rmdirSync(work)
    rmdirSync(home)
  }
}
