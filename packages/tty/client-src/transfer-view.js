/**
 * @hyzyn/dsh-tty — 「文件传输」卡片的值计算（纯函数）。
 *
 * 抽成模块的理由（conventions § 客户端半体 ②）：速率、百分比、尺寸文案都是
 * 「判错了不报错、只让用户看到一组错数」的逻辑——留在卡片闭包里就等于没有测试入口。
 * DOM 留在 `client-src/index.js`，这里只回答「值是多少、文案是什么」。
 *
 * 覆盖的场景（用例见 test/transfer-view.test.ts）：
 *   - 首次采样只有基准、没有速率（没有时间差就没有速度）；
 *   - 高频 chunk 用 EMA 平滑（抖动不能传到界面上）；
 *   - 时钟回拨 / 同一毫秒 / 字节数倒退都不产生负速率或虚高速率（续传会重置 loaded 基准）；
 *   - 总量未知（无 content-length、服务端直传）时百分比为 null，界面走不定进度；
 *   - 已传 0 字节时文案是 `0 B`，不是空串（`formatBytes(0)` 返回空串，会露出 ` / 690.9 MB`）。
 */

import { formatBytes } from './stats-bar.js'

/**
 * 速率滑动平均系数（EMA）。0.3 与 0.11.0 起状态行进度条用的系数一致——同一份观感，
 * 改成更「灵敏」的 0.5 会让上传速率在数字上跳得比进度还快。
 */
export const RATE_SMOOTHING = 0.3

/**
 * 采样一次速率（bytes/s）。
 *
 * @param {{rate: number|undefined, loaded: number, at: number}|undefined|null} prev 上一次采样
 * @param {number} loaded 累计字节（调用方的口径：整个文件的已传字节）
 * @param {number} at 采样时刻（epoch ms）
 * @returns {{rate: number|undefined, loaded: number, at: number}}
 */
export function rateSample(prev, loaded, at) {
  const safeLoaded = Number.isFinite(loaded) && loaded > 0 ? loaded : 0
  if (prev === undefined || prev === null) return { rate: undefined, loaded: safeLoaded, at }
  const elapsed = at - prev.at
  // 同一毫秒 / 时钟回拨：保留原基准与速率，别用 0 或负的时间差算速率
  if (!(elapsed > 0)) return { rate: prev.rate, loaded: prev.loaded, at: prev.at }
  const delta = safeLoaded - prev.loaded
  // 字节数倒退（续传从 offset 重新计数）不是「负速率」，保留旧速率只挪基准
  if (!(delta > 0)) return { rate: prev.rate, loaded: safeLoaded, at }
  const instant = (delta / elapsed) * 1000
  const rate = prev.rate === undefined ? instant : prev.rate * (1 - RATE_SMOOTHING) + instant * RATE_SMOOTHING
  return { rate, loaded: safeLoaded, at }
}

/**
 * 百分比（0..100 的实数）；总量未知 / 非法时返回 null（界面据此走不定进度）。
 * 夹在 0..100：服务端偶尔回一个比 total 还大的 bytes（块对齐），不夹会画出 103% 的条。
 */
export function transferPercent(loaded, total) {
  if (!Number.isFinite(total) || total <= 0) return null
  const safeLoaded = Number.isFinite(loaded) && loaded > 0 ? loaded : 0
  return Math.min(100, Math.max(0, (safeLoaded / total) * 100))
}

/**
 * 尺寸文案：已知总量时 `12.4 MB / 690.9 MB`，未知时只写已传字节。
 * 0 字节写成 `0 B`（formatBytes 对 0 返回空串）。
 */
export function transferSizeText(loaded, total) {
  const safeLoaded = Number.isFinite(loaded) && loaded > 0 ? loaded : 0
  const loadedText = safeLoaded > 0 ? formatBytes(safeLoaded) : '0 B'
  if (!Number.isFinite(total) || total <= 0) return loadedText
  return loadedText + ' / ' + formatBytes(total)
}
