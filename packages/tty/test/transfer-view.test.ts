/**
 * 「文件传输」卡片的值计算（`client-src/transfer-view.js`）。
 *
 * 这几条都是「判错了不报错、只看到一组错数」的逻辑，所以抽成纯函数钉在这里：
 *   ① 速率：首次采样没有速度、高频 chunk 要平滑、时钟回拨 / 续传倒退不许变负；
 *   ② 百分比：总量未知返回 null（走不定进度）、超界的字节数要夹住；
 *   ③ 尺寸文案：0 字节写 `0 B`（`formatBytes(0)` 是空串，会露出 ` / 690.9 MB`）。
 *
 * 卡片外观（浮层 / 行布局）不在这里测：那由 scripts/preview 的 `sftp-transfer`
 * 场景在真实 DOM 上走查。
 */
import { describe, expect, it } from 'vitest'
import { RATE_SMOOTHING, rateSample, transferPercent, transferSizeText } from '../client-src/transfer-view.js'

describe('rateSample', () => {
  it('首次采样只记基准，不产生速率（没有时间差就没有速度）', () => {
    expect(rateSample(undefined, 1024, 1000)).toEqual({ rate: undefined, loaded: 1024, at: 1000 })
    expect(rateSample(null, 0, 5)).toEqual({ rate: undefined, loaded: 0, at: 5 })
  })

  it('第二次采样按时间差算出瞬时速率', () => {
    const first = rateSample(undefined, 0, 1000)
    const second = rateSample(first, 1024 * 1024, 2000)
    expect(second.rate).toBeCloseTo(1024 * 1024, 5)
  })

  it('第三次起走 EMA 平滑，不会一步跳到瞬时值', () => {
    let sample = rateSample(undefined, 0, 0)
    sample = rateSample(sample, 100, 1000) // 100 B/s
    sample = rateSample(sample, 1100, 2000) // 瞬时 1000 B/s
    const expected = 100 * (1 - RATE_SMOOTHING) + 1000 * RATE_SMOOTHING
    expect(sample.rate).toBeCloseTo(expected, 5)
  })

  it('同一毫秒 / 时钟回拨：保留原基准与速率', () => {
    const sample = rateSample(rateSample(undefined, 0, 1000), 2048, 2000)
    expect(rateSample(sample, 4096, 2000)).toEqual(sample)
    expect(rateSample(sample, 4096, 1500)).toEqual(sample)
  })

  it('字节数倒退（续传重置基准）：不产生负速率，只挪基准', () => {
    const sample = rateSample(rateSample(undefined, 0, 0), 2048, 1000)
    const next = rateSample(sample, 10, 2000)
    expect(next.rate).toBe(sample.rate)
    expect(next.loaded).toBe(10)
    expect(next.at).toBe(2000)
  })

  it('非数字 / 负数已传字节按 0 处理，不把 NaN 带回界面', () => {
    expect(rateSample(undefined, NaN, 0).loaded).toBe(0)
    expect(rateSample(undefined, -5, 0).loaded).toBe(0)
  })
})

describe('transferPercent', () => {
  it('正常值按比例算', () => {
    expect(transferPercent(50, 200)).toBe(25)
    expect(transferPercent(200, 200)).toBe(100)
  })

  it('总量未知（无 content-length / 服务端直传）返回 null——界面走不定进度', () => {
    expect(transferPercent(50, 0)).toBeNull()
    expect(transferPercent(50, NaN)).toBeNull()
    expect(transferPercent(50, -1)).toBeNull()
  })

  it('超界字节数夹在 0..100（块对齐时服务端可能回过比 total 大的 bytes）', () => {
    expect(transferPercent(120, 100)).toBe(100)
    expect(transferPercent(-10, 100)).toBe(0)
  })
})

describe('transferSizeText', () => {
  it('已知总量：已传 / 总量', () => {
    expect(transferSizeText(0, 690 * 1024 * 1024)).toBe('0 B / 690 MB')
    expect(transferSizeText(1024 * 1024, 2 * 1024 * 1024)).toBe('1.0 MB / 2.0 MB')
  })

  it('未知总量：只写已传字节', () => {
    expect(transferSizeText(1536, 0)).toBe('1.5 KB')
    expect(transferSizeText(1536, undefined)).toBe('1.5 KB')
  })

  it('0 字节写 `0 B`（formatBytes(0) 是空串）', () => {
    expect(transferSizeText(0, 0)).toBe('0 B')
  })
})
