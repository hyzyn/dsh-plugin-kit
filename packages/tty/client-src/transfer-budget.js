/**
 * @hyzyn/dsh-tty — 并发下载的「能不能再开一笔」（纯函数）。
 *
 * 0.41.2 允许同时下多个文件之后，两条保护必须一起看，否则「限制」是假的：
 *   ① **在途总字节**：每个下载都是整份进内存（`chunks` → `Blob`），串行时峰值 = 单个文件，
 *      并发后峰值 ≈ 各自之和。`sftpLimits.maxDownloadMb` 从「单文件上限」升格为
 *      「**同时在途**的总字节上限」（单文件上限仍然由流里那道判据保证）；
 *   ② **在途笔数**：一串几 KB 的小文件能轻易绕过 ①（总和远小于上限），却会一次开出几百个
 *      请求与行。按浏览器同源连接上限（6）封顶。
 *
 * 值都来自宿主 SFTP 列表的 `entry.size`（列表本来就要回它）：**开跑前**就能判断，
 * 而不是等内存已经吃进去再 abort。列表没给大小（0/缺失）时按 0 预留，交给流里的
 * 单文件判据兜底。
 */

/** 同时在途的下载笔数上限：与浏览器同源连接上限（6）对齐。 */
export const TRANSFER_MAX_PARALLEL = 6

/**
 * @param {{ maxMb?: number, inflightBytes?: number, inflightCount?: number, sizeBytes?: number, maxParallel?: number }} input
 * @returns {{ allowed: boolean, reason: 'bytes'|'count'|null, limitBytes: number, usedBytes: number, reserveBytes: number }}
 *   `limitBytes: 0` 表示不限（`maxDownloadMb = 0`）
 */
export function planDownloadBudget(input) {
  const opts = input !== null && typeof input === 'object' ? input : {}
  const maxMb = Number(opts.maxMb)
  const limitBytes = Number.isFinite(maxMb) && maxMb > 0 ? maxMb * 1024 * 1024 : 0
  const usedBytes = Number.isFinite(opts.inflightBytes) && opts.inflightBytes > 0 ? opts.inflightBytes : 0
  const count = Number.isFinite(opts.inflightCount) && opts.inflightCount > 0 ? opts.inflightCount : 0
  const reserveBytes = Number.isFinite(opts.sizeBytes) && opts.sizeBytes > 0 ? opts.sizeBytes : 0
  const maxParallel = Number.isFinite(opts.maxParallel) && opts.maxParallel > 0 ? opts.maxParallel : TRANSFER_MAX_PARALLEL

  if (count >= maxParallel) {
    return { allowed: false, reason: 'count', limitBytes, usedBytes, reserveBytes }
  }
  if (limitBytes > 0 && usedBytes + reserveBytes > limitBytes) {
    return { allowed: false, reason: 'bytes', limitBytes, usedBytes, reserveBytes }
  }
  return { allowed: true, reason: null, limitBytes, usedBytes, reserveBytes }
}
