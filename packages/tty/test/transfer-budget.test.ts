/**
 * 并发下载的「能不能再开一笔」（`client-src/transfer-budget.js`）。
 *
 * 两条判据钉在这里（都是「判错了不报错、只表现为卡死或吃光内存」的那种）：
 *   ① 在途**总字节** ≤ `sftpLimits.maxDownloadMb`（0 = 不限）——每个下载整份进内存，
 *      并发后峰值是各自之和；
 *   ② 在途**笔数** ≤ 6（与浏览器同源连接上限对齐）——一串小文件能绕过 ① 却会开出几百个请求。
 *
 * 列表没给文件大小时按 0 预留，交给流里的单文件判据兜底。
 */
import { describe, expect, it } from 'vitest'
import { TRANSFER_MAX_PARALLEL, planDownloadBudget } from '../client-src/transfer-budget.js'

const MB = 1024 * 1024

describe('planDownloadBudget：总字节', () => {
  it('第一笔在预算内：放行', () => {
    const plan = planDownloadBudget({ maxMb: 1024, inflightBytes: 0, inflightCount: 0, sizeBytes: 600 * MB })
    expect(plan.allowed).toBe(true)
    expect(plan.reason).toBeNull()
    expect(plan.limitBytes).toBe(1024 * MB)
    expect(plan.reserveBytes).toBe(600 * MB)
  })

  it('两笔之和超过上限：第二笔按 bytes 拒绝（默认 1GB 下 600 + 600）', () => {
    const plan = planDownloadBudget({ maxMb: 1024, inflightBytes: 600 * MB, inflightCount: 1, sizeBytes: 600 * MB })
    expect(plan.allowed).toBe(false)
    expect(plan.reason).toBe('bytes')
    expect(plan.usedBytes).toBe(600 * MB)
  })

  it('刚好等于上限：放行（判据是「超过」而不是「达到」）', () => {
    const plan = planDownloadBudget({ maxMb: 1024, inflightBytes: 512 * MB, inflightCount: 1, sizeBytes: 512 * MB })
    expect(plan.allowed).toBe(true)
  })

  it('0 = 不限：字节判据整个关掉', () => {
    const plan = planDownloadBudget({ maxMb: 0, inflightBytes: 50 * MB, inflightCount: 1, sizeBytes: 5000 * MB })
    expect(plan.allowed).toBe(true)
    expect(plan.limitBytes).toBe(0)
  })

  it('列表没给大小（0 / NaN / 缺失）按 0 预留，不因此拒绝', () => {
    for (const sizeBytes of [0, NaN, undefined]) {
      const plan = planDownloadBudget({ maxMb: 1, inflightBytes: 0, inflightCount: 0, sizeBytes })
      expect(plan.allowed).toBe(true)
      expect(plan.reserveBytes).toBe(0)
    }
  })
})

describe('planDownloadBudget：在途笔数', () => {
  it('到达上限（6）就拒绝，理由是在途笔数而不是字节', () => {
    const plan = planDownloadBudget({ maxMb: 0, inflightBytes: 0, inflightCount: TRANSFER_MAX_PARALLEL, sizeBytes: 10 })
    expect(plan.allowed).toBe(false)
    expect(plan.reason).toBe('count')
  })

  it('笔数没到但字节超了：理由仍是字节', () => {
    const plan = planDownloadBudget({ maxMb: 1, inflightBytes: 900 * 1024, inflightCount: 1, sizeBytes: 200 * 1024 })
    expect(plan.allowed).toBe(false)
    expect(plan.reason).toBe('bytes')
  })

  it('maxParallel 可覆盖（测试/将来调档用）', () => {
    const plan = planDownloadBudget({ maxMb: 0, inflightBytes: 0, inflightCount: 2, sizeBytes: 0, maxParallel: 2 })
    expect(plan.allowed).toBe(false)
    expect(plan.reason).toBe('count')
  })
})
