import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { parseDocument } from 'yaml'
import { bootstrapPatchYaml, seedSmokePatch } from '../live-profile.mjs'
import {
  CONTAINER, checkLayer, deniedBeforeExecution, dockerStateMatches, executedAction, hasLocalTarget, toolsMatch, uniqueRow,
} from '../live-smoke-checks.mjs'

const target = 'live-smoke-local'
const dockerBin = '/test/live-smoke-cli'
const local = { name: target, kind: 'local' }
const expected = { target, dockerBin, mutations: true, proxy: false }

// CI 不依赖全局 CLI。模拟 loadOptionalPatches 的文件接口；真机直接调用指定宿主的解析器。
function fixture(input: string) {
  let bytes = Buffer.from(input)
  const io = {
    lstatSync: () => ({ isFile: () => true, nlink: 1 }),
    readFileSync: () => Buffer.from(bytes),
    writeFileSync: vi.fn((_file: string, content: string | Buffer) => { bytes = Buffer.from(content) }),
  }
  const loadPatches = vi.fn(() => {
    const doc = parseDocument(bytes.toString(), {
      customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: (source: string) => ({ __jsExpr: source }) }],
    })
    if (doc.errors.length || doc.warnings.length) throw new Error('parse failed')
    const rows = doc.toJS()
    if (!Array.isArray(rows)) throw new Error('not an array')
    return rows
  })
  const run = () => seedSmokePatch('cordis.patch.yml', { target, dockerBin, loadPatches }, io)
  return { io, run, loadPatches, text: () => bytes.toString() }
}

describe('profile 副本播种：写出必可解析，未变必逐字节相同', () => {
  it.each([
    '[]', '[ ]\n', '# 模板\n[]\n', '# 注释\r\n[ ] # 行尾\r\n',
    '- id: tty\n  config: {allowProxyCommand: true}',
    '- id: docker\n- id: tty',
    '- id: docker\n  config: {}',
    '- id: docker\n  config:\n    allowExec: false # 行尾\n    targets: []',
    '[{id: docker, config: {allowMutations: false}}, {id: tty, config: {}}]',
    '- id: docker\n  config:\n    targets:\n      - name: live-smoke-local\n        kind: local',
    bootstrapPatchYaml({ target }),
  ])('补全并重复执行：%s', (text) => {
    const f = fixture(text)
    const first = f.run()
    expect(first.changed).toBe(true)
    expect(f.loadPatches).toHaveBeenCalledTimes(2)
    const rows = f.loadPatches()
    const docker = uniqueRow(rows, 'id', 'docker').config
    const tty = uniqueRow(rows, 'id', 'tty').config
    expect(docker.targets).toEqual([local])
    expect(checkLayer('patch', docker, tty, expected)).toMatchObject({ targets: 1 })
    const once = f.text()
    for (const comment of text.match(/#[^\r\n]*/g) ?? []) expect(once).toContain(comment)
    expect(f.run().changed).toBe(false)
    expect(f.text()).toBe(once)
    expect(f.io.writeFileSync).toHaveBeenCalledTimes(1)
  })

  it('不按同名字段跨插件或跨层替换；保留其他目标、注释、insert 与 !!js 表达式', () => {
    const input = `# 保留注释
- id: other
  config: { allowMutations: false, allowExec: false, allowProxyCommand: true, name: live-smoke-local }
- insert:
    - id: extra
      name: extra
      config:
        path: !!js 'env.somePath' # 惰性
- id: docker # 不要删
  config:
    dockerBin: old
    enabled: false
    allowMutations: false # 说明
    nested: { allowExec: false, targets: [] }
    targets: [{ name: example, kind: ssh, host: host-a.internal }]
- id: tty
  config:
    allowProxyCommand: true
    extra: !!js |
      1 + 2
`
    const f = fixture(input)
    const before = f.loadPatches()
    const { rows } = f.run()
    expect(rows.slice(0, 2)).toEqual(before.slice(0, 2))
    expect(rows[2].config.nested).toEqual(before[2].config.nested)
    expect(rows[2].config.targets).toEqual([...before[2].config.targets, local])
    expect(rows[3].config.extra).toEqual({ __jsExpr: '1 + 2\n' })
    expect(f.text()).toContain("!!js 'env.somePath' # 惰性")
    expect(f.text()).toContain('# 说明')
    expect(f.text()).toContain('# 不要删')
    expect(f.run().changed).toBe(false)
  })

  it.each([
    '', '# 无数组', 'id: docker', '- 1', '- id: [', '- id: tty\n- id: tty',
    '- id: docker\n- id: docker', '- id: docker\n  config: []', '- id: tty\n  config: null',
    '- id: tty\n  config: {allowProxyCommand: !!js flag}',
    '- id: docker\n  config: {targets: false}', '- id: docker\n  config: {targets: [null]}',
    '- id: docker\n  config: {allowExec: "true"}', '- id: docker\n  config: {allowExec: false, allowExec: true}',
    '- id: docker\n  config: {targets: [{name: live-smoke-local, kind: ssh}]}',
    '- id: docker\n  config: {targets: [{name: x, kind: local}, {name: x, kind: local}]}',
    '- id: other\n  config: &shared {allowExec: false}\n- id: docker\n  config: *shared',
  ])('拒绝异常或歧义，原文不动：%s', (text) => {
    const f = fixture(text)
    expect(f.run).toThrow()
    expect(f.io.writeFileSync).not.toHaveBeenCalled()
    expect(f.text()).toBe(text)
  })

  it.each(['解析抛错', '值不符', '字节不符', '部分写入'])('%s：恢复原始字节并阻止启动', (failure) => {
    const input = '# 原注释\r\n[ ]\r\n'
    const f = fixture(input)
    const read = f.loadPatches.getMockImplementation()!
    if (failure === '解析抛错') f.loadPatches.mockImplementationOnce(read).mockImplementationOnce(() => { throw Error('invalid') })
    if (failure === '值不符') f.loadPatches.mockImplementationOnce(read).mockReturnValueOnce([])
    const write = f.io.writeFileSync.getMockImplementation()!
    if (failure === '字节不符') f.io.writeFileSync.mockImplementationOnce((p, data) => write(p, `${data}\n`))
    if (failure === '部分写入') f.io.writeFileSync.mockImplementationOnce((p) => { write(p, '#'); throw Error('partial') })
    expect(f.run).toThrow(/已恢复.*禁止启动/)
    expect(f.text()).toBe(input)
    expect(f.io.writeFileSync).toHaveBeenCalledTimes(2)
  })

  it('恢复也失败时不能误报已恢复', () => {
    const f = fixture('[]')
    f.io.writeFileSync.mockImplementation(() => { throw Error('read-only') })
    expect(f.run).toThrow(/无法恢复/)
  })

  it('无变化路径仍要回读；异常不触发写盘', () => {
    const f = fixture(bootstrapPatchYaml({ target, dockerBin }).replaceAll('\n', '\r\n'))
    f.loadPatches.mockImplementationOnce(f.loadPatches.getMockImplementation()!).mockReturnValueOnce([])
    expect(f.run).toThrow(/未写入/)
    expect(f.io.writeFileSync).not.toHaveBeenCalled()
  })

  it('并发变更、链接文件均阻止覆盖', () => {
    const f = fixture('[]')
    f.io.lstatSync = () => ({ isFile: () => false, nlink: 1 })
    expect(f.run).toThrow(/非独立/)
    f.io.lstatSync = () => ({ isFile: () => true, nlink: 2 })
    expect(f.run).toThrow(/非独立/)
    f.io.lstatSync = () => ({ isFile: () => true, nlink: 1 })
    f.io.readFileSync = vi.fn().mockReturnValueOnce(Buffer.from('[]')).mockReturnValueOnce(Buffer.from('# newer\n[]'))
    expect(f.run).toThrow(/并发/)
    expect(f.io.writeFileSync).not.toHaveBeenCalled()
  })
})

describe('烟测不接受假绿', () => {
  it('A1/B1 须同时核对配置、授权、授权来源和有效值；B2 不能补证启动状态', () => {
    for (const granted of [false, true]) {
      const state = Object.fromEntries(['allowMutations', 'allowExec'].flatMap((key) => [
        [key, granted], [`${key}Configured`, true], [`${key}Granted`, granted], [`${key}GrantSource`, granted ? 'env' : null],
      ]))
      expect(dockerStateMatches(state, granted)).toBe(true)
      for (const key of Object.keys(state)) expect(dockerStateMatches({ ...state, [key]: undefined }, granted)).toBe(false)
      expect(dockerStateMatches({ ...state, allowMutationsConfigured: false }, granted)).toBe(false)
      expect(dockerStateMatches({ ...state, allowExecGrantSource: 'file' }, granted)).toBe(false)
    }
  })

  it('拒绝错误层、重名目标、远程冒名、错误 CLI 或有效行缺席', () => {
    const docker = { targets: [local], enabled: true, allowExec: true, allowMutations: true, dockerBin }
    const tty = { enabled: true, allowProxyCommand: false }
    for (const targets of [[], [local, local], [{ name: target, kind: 'ssh' }]]) {
      expect(hasLocalTarget({ targets }, target)).toBe(false)
    }
    expect(() => checkLayer('settings', { ...docker, dockerBin: 'docker' }, tty, expected)).toThrow()
    expect(() => checkLayer('dump', docker, { ...tty, allowProxyCommand: true }, expected)).toThrow()
    for (const rows of [[], [{ id: 'docker', disabled: true }], [{ id: 'docker' }, { id: 'docker' }]]) {
      expect(() => uniqueRow(rows, 'id', 'docker')).toThrow()
    }
  })

  it('A5/B3 与实际工具分类对账，空态两项、缺任何一个工具、多项或重复都失败', () => {
    const code = readFileSync(new URL('../../packages/docker/src/index.ts', import.meta.url), 'utf8')
    const tools = [...code.matchAll(/^  (docker_\w+): '(read|write|exec)',/gm)]
    expect(toolsMatch(['docker_targets', 'docker_connect_local'], false)).toBe(false)
    expect(toolsMatch(['docker_action', 'docker_exec', 'docker_image_pull'], true)).toBe(false)
    for (const granted of [false, true]) {
      const names = tools.filter(([, , tier]) => granted || tier === 'read').map(([, name]) => name)
      expect(toolsMatch(names, granted)).toBe(true)
      for (const name of names) expect(toolsMatch(names.filter((x) => x !== name), granted)).toBe(false)
      expect(toolsMatch([...names, 'docker_action'], granted)).toBe(false)
    }
  })

  it.each(['DSH_DOCKER_ALLOW_MUTATIONS', 'DSH_DOCKER_ALLOW_EXEC'])('拒绝须同时有 403、%s 文案与零执行', (variable) => {
    const denied = { status: 403, json: { error: `需要 ${variable}` } }
    expect(deniedBeforeExecution(denied, variable, [])).toBe(true)
    expect(deniedBeforeExecution({ ...denied, status: 400 }, variable, [])).toBe(false)
    expect(deniedBeforeExecution({ status: 400, json: { error: '未知目标' } }, variable, [])).toBe(false)
    expect(deniedBeforeExecution({ status: 403, json: { error: '禁止' } }, variable, [])).toBe(false)
    expect(deniedBeforeExecution(denied, variable, [['start', CONTAINER]])).toBe(false)
  })

  it('B3b 必须有对应实例的结果和唯一精确调用，不是非 403 就算通过', () => {
    const calls = [['start', CONTAINER]]
    const json = { ok: true, result: { action: 'start', id: CONTAINER, message: 'marker' } }
    const ok = { status: 200, json }
    expect(executedAction(ok, 'marker', calls)).toBe(true)
    for (const status of [400, 403, 500]) expect(executedAction({ status, json }, 'marker', calls)).toBe(false)
    expect(executedAction({ status: 400, json: { error: '未知目标' } }, 'marker', [])).toBe(false)
    expect(executedAction(ok, 'other', calls)).toBe(false)
    for (const bad of [[], [...calls, ...calls], [['start', 'other']]]) expect(executedAction(ok, 'marker', bad)).toBe(false)
  })
})
