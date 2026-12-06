import { describe, expect, it } from 'vitest'
import {
  MAX_MCP_PROCESSES_CAP,
  defaultMaxMcpProcesses,
  recommendMaxMcpProcesses,
} from '../src/scope.js'

/*
 * 「MCP 常驻子进程上限」的推荐值判定（PS1 全局设置的新旋钮）。
 *
 * 这两个函数是纯的（机器规格作为参数传入），所以可以直接断言——
 * 若把它们写成内部读 `os.cpus()`，用例就会随跑测试那台机器变化，等于没测。
 */

const GB = 1024 * 1024 * 1024

describe('recommendMaxMcpProcesses', () => {
  it('受 CPU 核数约束：核少时按核数走', () => {
    expect(recommendMaxMcpProcesses(4, 64 * GB)).toBe(4)
  })

  it('受可用内存约束：核多但内存紧时按内存走', () => {
    // 8 GB / 2 GB = 4 个槽位，即便有 32 核
    expect(recommendMaxMcpProcesses(32, 8 * GB)).toBe(4)
  })

  it('无论多宽松都不超过硬顶', () => {
    expect(recommendMaxMcpProcesses(128, 1024 * GB)).toBe(MAX_MCP_PROCESSES_CAP)
  })

  it('永远是至少 1，不会建议 0 个', () => {
    expect(recommendMaxMcpProcesses(0, 0)).toBe(1)
    expect(recommendMaxMcpProcesses(1, 0)).toBe(1)
    expect(recommendMaxMcpProcesses(0, GB)).toBe(1)
  })

  it('非有限输入按 1 处理（不让 NaN 漏进配置）', () => {
    expect(recommendMaxMcpProcesses(Number.NaN, GB)).toBe(1)
  })
})

describe('defaultMaxMcpProcesses', () => {
  it('是推荐值的一半，向下取整', () => {
    expect(defaultMaxMcpProcesses(16, 64 * GB)).toBe(8)
    // 推荐 = min(32, 4) = 4 → 默认 2
    expect(defaultMaxMcpProcesses(32, 8 * GB)).toBe(2)
  })

  it('推荐值为 1 时默认仍是 1（不会掉到 0）', () => {
    expect(defaultMaxMcpProcesses(0, 0)).toBe(1)
    expect(defaultMaxMcpProcesses(1, 0)).toBe(1)
  })

  it('默认值永远不超过推荐值', () => {
    for (const cpu of [1, 2, 4, 8, 16, 64]) {
      for (const memGb of [0, 1, 4, 16, 64]) {
        const rec = recommendMaxMcpProcesses(cpu, memGb * GB)
        const def = defaultMaxMcpProcesses(cpu, memGb * GB)
        expect(def).toBeLessThanOrEqual(rec)
        expect(def).toBeGreaterThanOrEqual(1)
      }
    }
  })
})
