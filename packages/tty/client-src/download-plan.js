/**
 * @hyzyn/dsh-tty — 下载通道选路（纯函数）。
 *
 * 0.41.3：下载不再只有「浏览器 Blob」一条路。大文件走**宿主直传**（`/local-fs/transfer`，
 * 服务端读 SFTP、写本机盘，字节不进 renderer），小文件仍走 Blob（有应用内进度、落盘即时）。
 * 这条规则要单测，因为判错了不报错：
 *   - 该走宿主却走了 Blob → 内存吃满（上限/预算是补丁，不是根治）；
 *   - 该走 Blob 却走了宿主 → 在**远程托管的宿主**上，文件落到服务器上，用户以为下到了自己电脑。
 *
 * `hostLocal` 由调用方从宿主注入的 transport 基址算出来（`__DSH_TRANSPORT__.streamBaseUrl`，
 * 桌面版指向 `http://127.0.0.1:<port>`；浏览器直连时退回 `document.baseURI`）——不能用
 * `location.host`：桌面版页面 origin 是 `dsh-app://app`，host 是 `app`（见 ws-url.js 的教训）。
 */

/** 小于这个体积走浏览器 Blob（应用内进度、即时落盘）；不配成设置项，需要再说。 */
export const HOST_DOWNLOAD_MIN_MB = 32

/** 宿主是不是就在本机（loopback）：只有本机宿主上，「写到宿主磁盘」才等于「写到用户电脑」。 */
export function isLoopbackHost(hostname) {
  const host = String(hostname ?? '').toLowerCase()
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]'
}

/**
 * 选通道。
 * @param {{ sizeBytes?: number, hostLocal?: boolean, mode?: 'auto'|'host'|'browser', thresholdMb?: number }} input
 * @returns {'host'|'browser'}
 */
export function pickDownloadSink(input) {
  const opts = input !== null && typeof input === 'object' ? input : {}
  const mode = opts.mode === 'host' || opts.mode === 'browser' ? opts.mode : 'auto'
  if (mode === 'browser') return 'browser'
  // 远程宿主：直传写的是那台机器的盘，用户拿不到——一律回浏览器
  if (opts.hostLocal !== true) return 'browser'
  if (mode === 'host') return 'host'
  const size = Number(opts.sizeBytes)
  const thresholdMb = Number.isFinite(opts.thresholdMb) && opts.thresholdMb > 0 ? opts.thresholdMb : HOST_DOWNLOAD_MIN_MB
  // 大小未知（列表没回 size）：浏览器兜底，别把一个大文件赌进宿主直传
  if (!Number.isFinite(size) || size <= 0) return 'browser'
  return size >= thresholdMb * 1024 * 1024 ? 'host' : 'browser'
}

/** 拼本机目标路径：按目标目录已有的分隔符决定（Windows 宿主上 localPath 用 `\`）。 */
export function joinLocalPath(dir, name) {
  const base = String(dir ?? '')
  const file = String(name ?? '')
  if (base === '') return file
  if (file === '') return base
  const sep = base.includes('\\') && !base.includes('/') ? '\\' : '/'
  const trimmed = base.endsWith('/') || base.endsWith('\\') ? base.slice(0, -1) : base
  return trimmed + sep + file
}

/**
 * 界面上那一行「保存到 …」的文案：路径太长时只留尾部（卡宽 340px）。
 * 返回 `{ text, full }`——`full` 给 `title`（悬停看全路径），`text` 给显示。
 */
export function savePathLabel(dir, name, maxChars = 42) {
  const full = joinLocalPath(dir, name)
  if (full.length <= maxChars) return { text: full, full }
  return { text: '…' + full.slice(full.length - (maxChars - 1)), full }
}
