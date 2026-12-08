import { afterAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSummaryMessages, readProjectFacts } from '../src/index.js'

/*
 * 「这个项目在做什么」的材料收集与提示词组装。
 *
 * 两个函数都是纯的（目录结构由参数给定），所以断言不看跑测试那台机器：
 * 目录名、构建文件、README 截断这三件事直接决定模型能不能说准。
 */
const root = mkdtempSync(join(tmpdir(), 'dsh-cg-summary-'))
mkdirSync(join(root, 'server'))
writeFileSync(join(root, 'server', 'pom.xml'), '')
mkdirSync(join(root, 'app'))
writeFileSync(join(root, 'app', 'app.json'), '{}')
mkdirSync(join(root, 'firmware'))
writeFileSync(join(root, 'firmware', 'startup_stm32f030.s'), '')
writeFileSync(join(root, 'README.md'), '\uFEFF# 医疗设备平台\n\n服务端 + 小程序 + 固件。\n')
writeFileSync(join(root, 'loose.py'), '')

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('readProjectFacts', () => {
  it('识别顶层目录与各自的构建文件', () => {
    const facts = readProjectFacts(root, 'demo')
    expect(facts.topDirs.map((dir) => dir.name).sort()).toEqual(['app', 'firmware', 'server'])
    expect(facts.topDirs.find((dir) => dir.name === 'server')?.manifests).toContain('pom.xml')
    expect(facts.topDirs.find((dir) => dir.name === 'app')?.manifests).toContain('app.json')
    expect(facts.topDirs.find((dir) => dir.name === 'firmware')?.manifests).toContain('startup_stm32*.s')
  })

  it('README 去掉 BOM 后保留首段', () => {
    const facts = readProjectFacts(root, 'demo')
    expect(facts.readme.startsWith('# 医疗设备平台')).toBe(true)
    expect(facts.readme).toContain('服务端 + 小程序 + 固件')
  })

  it('只数顶层散落文件（README + loose.py 两个）', () => {
    expect(readProjectFacts(root, 'demo').looseFiles).toBe(2)
  })

  it('目录不存在时返回空事实，不抛异常', () => {
    const facts = readProjectFacts(join(root, '不存在'), 'missing')
    expect(facts.topDirs).toEqual([])
    expect(facts.manifests).toEqual([])
    expect(facts.readme).toBe('')
  })
})

describe('buildSummaryMessages', () => {
  const facts = readProjectFacts(root, 'demo')

  it('system 里放硬性要求：一句话 / 60 字 / 不编造 / 混合工作区', () => {
    const { system } = buildSummaryMessages(facts, {})
    expect(system).toContain('60')
    expect(system).toContain('不要编造')
    expect(system).toContain('混合工作区')
  })

  it('user 里带上规模、语言、目录与构建文件', () => {
    const { user } = buildSummaryMessages(facts, {
      fileCount: 42,
      nodeCount: 900,
      edgeCount: 1200,
      languages: ['java', 'javascript'],
    })
    expect(user).toContain('文件数：42')
    expect(user).toContain('语言分布：java、javascript')
    expect(user).toContain('server（pom.xml）')
    expect(user).toContain('顶层散落文件数：2')
  })

  it('有 README 时把它拼进 user（模型判断用途的主要依据）', () => {
    const { user } = buildSummaryMessages(facts, {})
    expect(user).toContain('README 首段')
    expect(user).toContain('医疗设备平台')
  })

  it('没有 README 时不出现空的 README 段', () => {
    const bare = mkdtempSync(join(tmpdir(), 'dsh-cg-bare-'))
    try {
      const { user } = buildSummaryMessages(readProjectFacts(bare, 'bare'), {})
      expect(user).not.toContain('README 首段')
    } finally {
      rmSync(bare, { recursive: true, force: true })
    }
  })
})
