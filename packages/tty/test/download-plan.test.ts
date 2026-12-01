/**
 * 下载通道选路（`client-src/download-plan.js`）。
 *
 * 判错了不报错、只表现为「内存吃满」或「文件下到服务器上」，所以钉在这里：
 *   ① 远程宿主一律走浏览器（宿主直传写的是那台机器的盘）；
 *   ② 阈值边界（≥ 32MB 走宿主）；未知大小走浏览器；
 *   ③ 显式模式（host / browser）压过阈值；
 *   ④ loopback 判定要吃 `127.0.0.1` / `localhost` / `::1` / `[::1]` 四种写法；
 *   ⑤ 本机路径拼接要认 Windows 的 `\`（宿主可能在 Windows 上）。
 */
import { describe, expect, it } from 'vitest'
import { HOST_DOWNLOAD_MIN_MB, isLoopbackHost, joinLocalPath, pickDownloadSink, savePathLabel } from '../client-src/download-plan.js'

const MB = 1024 * 1024

describe('isLoopbackHost', () => {
  it('四种 loopback 写法都认', () => {
    for (const host of ['127.0.0.1', 'localhost', 'LOCALHOST', '::1', '[::1]']) {
      expect(isLoopbackHost(host)).toBe(true)
    }
  })

  it('局域网地址 / 桌面版自定义协议 host / 空值都不算', () => {
    for (const host of ['192.168.1.5', 'app', 'example.com', '', undefined, null]) {
      expect(isLoopbackHost(host)).toBe(false)
    }
  })
})

describe('pickDownloadSink', () => {
  it('本机宿主 + 大文件 → 宿主直传（阈值边界含 32MB 本身）', () => {
    expect(pickDownloadSink({ sizeBytes: HOST_DOWNLOAD_MIN_MB * MB, hostLocal: true })).toBe('host')
    expect(pickDownloadSink({ sizeBytes: 900 * MB, hostLocal: true })).toBe('host')
  })

  it('本机宿主 + 小文件 → 浏览器（保住应用内进度与即时落盘）', () => {
    expect(pickDownloadSink({ sizeBytes: 32 * MB - 1, hostLocal: true })).toBe('browser')
    expect(pickDownloadSink({ sizeBytes: 812, hostLocal: true })).toBe('browser')
  })

  it('远程宿主：再大的文件也走浏览器（否则文件落到服务器上）', () => {
    expect(pickDownloadSink({ sizeBytes: 5 * 1024 * MB, hostLocal: false })).toBe('browser')
  })

  it('大小未知（列表没回 size / 0 / NaN）走浏览器，不赌宿主直传', () => {
    for (const sizeBytes of [0, NaN, undefined, null, -1]) {
      expect(pickDownloadSink({ sizeBytes, hostLocal: true })).toBe('browser')
    }
  })

  it('显式模式压过阈值：mode=browser 强制浏览器，mode=host 强制宿主（仍需本机宿主）', () => {
    expect(pickDownloadSink({ sizeBytes: 900 * MB, hostLocal: true, mode: 'browser' })).toBe('browser')
    expect(pickDownloadSink({ sizeBytes: 1, hostLocal: true, mode: 'host' })).toBe('host')
    expect(pickDownloadSink({ sizeBytes: 1, hostLocal: false, mode: 'host' })).toBe('browser')
  })

  it('thresholdMb 可覆盖（将来调档 / 测试用）', () => {
    expect(pickDownloadSink({ sizeBytes: 5 * MB, hostLocal: true, thresholdMb: 4 })).toBe('host')
    expect(pickDownloadSink({ sizeBytes: 5 * MB, hostLocal: true, thresholdMb: 6 })).toBe('browser')
  })
})

describe('joinLocalPath', () => {
  it('POSIX 目录', () => {
    expect(joinLocalPath('/Users/me/Downloads', 'a.tar')).toBe('/Users/me/Downloads/a.tar')
    expect(joinLocalPath('/Users/me/Downloads/', 'a.tar')).toBe('/Users/me/Downloads/a.tar')
  })

  it('Windows 目录按 `\\` 拼（宿主可能在 Windows 上）', () => {
    expect(joinLocalPath('C:\\Users\\me\\Downloads', 'a.tar')).toBe('C:\\Users\\me\\Downloads\\a.tar')
  })

  it('空路径不拼出悬空分隔符', () => {
    expect(joinLocalPath('', 'a.tar')).toBe('a.tar')
    expect(joinLocalPath('/tmp', '')).toBe('/tmp')
  })
})

describe('savePathLabel', () => {
  it('短路径原样返回（text === full）', () => {
    const { text, full } = savePathLabel('/tmp', 'a.tar')
    expect(text).toBe('/tmp/a.tar')
    expect(full).toBe('/tmp/a.tar')
  })

  it('长路径只留尾部，full 仍是完整路径（给 title）', () => {
    const dir = '/Users/someone/very/deep/directory/tree/that/keeps/going/Downloads'
    const { text, full } = savePathLabel(dir, 'a-very-long-file-name.tar', 20)
    expect(full).toBe(dir + '/a-very-long-file-name.tar')
    expect(text.length).toBe(20)
    expect(text.startsWith('…')).toBe(true)
    expect(full.endsWith(text.slice(1))).toBe(true)
  })
})
