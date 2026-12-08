/**
 * kit 家族侧栏入口的**跨包一致**守卫（issue #33 的落地形态）。
 *
 * 四个带侧栏入口的插件（rss / search / tty / docker）都改成「注册进宿主面板列表
 * `sidebar.panellist`」之后，每包各写一份注册样板是必然的——但样板之间必须**同形**：
 *
 *  1. 侧栏行的 `id` 与 keyed `main` 的 `key` 用**同一个常量**（写死两份一定漂）；
 *  2. order 落在「插件」（0）与官方「自动化任务」（10）之间的家族次序上：2 / 4 / 6 / 8；
 *  3. `main` 页只当 **launcher**：挂载时开各自的面板，然后 `selectPanel(null)` 退回会话
 *     （漏了它就是「点得动、主区空着」）；
 *  4. 老宿主没有面板槽时退回自绘入口（自绘行代码不能被删）。
 *
 * ## 为什么要先断言「发现面」
 *
 * 只断言「四个包都符合」的话，将来某个包把注册整段删掉（或改名）时这条用例会**静默降低
 * 覆盖面**：扫不到就跳过，测试照样绿。所以先钉住「扫到的就是这四个包、一个不多一个不少」，
 * 再断言它们的形态。
 *
 * 这是**静态判据**：行为验证在真机（宿主行在位 / 点行开面板 / 隐藏恢复），这里只防漂移。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const packagesDir = join(repoRoot, 'packages')

/** 本包的浏览器半体源码（有 client-src 的包用 client-src/index.js，否则 client.js）。 */
function clientSourceOf(pkg: string): string | undefined {
  const candidates = [join(packagesDir, pkg, 'client-src', 'index.js'), join(packagesDir, pkg, 'client.js')]
  for (const path of candidates) {
    try {
      if (statSync(path).isFile()) return path
    } catch {
      /* 换下一个候选 */
    }
  }
  return undefined
}

/** 家族约定：包 → 宿主面板 order（插件 0 / 自动化任务 10 之间）。 */
const FAMILY = [
  { pkg: 'rss', id: 'RSS_PANEL_ID', order: 2 },
  { pkg: 'search', id: 'SEARCH_PANEL_ID', order: 4 },
  { pkg: 'tty', id: 'TTY_PANEL_ID', order: 6 },
  { pkg: 'docker', id: 'DOCKER_PANEL_ID', order: 8 },
]

function readSource(pkg: string): string {
  const path = clientSourceOf(pkg)
  if (path === undefined) throw new Error(`${pkg} 找不到浏览器半体源码`)
  return readFileSync(path, 'utf8')
}

describe('kit 家族侧栏入口：注册进宿主面板列表（跨包一致）', () => {
  it('发现面：走「宿主面板行 + launcher」的包恰好是 rss / search / tty / docker', () => {
    // 判据是**两个标记同时在场**：注册了 panellist，且带 launcher 的兜底窗口常量。
    // 只按 panellist 扫会把 codegraph 的「项目汇总」也算进来——那是**真主区页**，不是
    // launcher，形态不同也不该被这条守卫管。
    const found: string[] = []
    for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const path = clientSourceOf(entry.name)
      if (path === undefined) continue
      const source = readFileSync(path, 'utf8')
      if (source.includes("slots.inject('sidebar.panellist'") && source.includes('HOST_PANEL_GRACE_MS')) found.push(entry.name)
    }
    expect(found.sort()).toEqual(['docker', 'rss', 'search', 'tty'])
  })

  for (const { pkg, id, order } of FAMILY) {
    it(`${pkg}：id/key 同源 + order ${order} + launcher 退回首会话 + 老宿主兜底`, () => {
      const source = readSource(pkg)

      // ① 侧栏行与 main 页用同一个常量
      expect(source, `${pkg} 侧栏行没用 ${id}`).toContain(`id: ${id},`)
      expect(source, `${pkg} main 页没用 ${id}`).toContain(`key: ${id},`)

      // ② 家族次序
      expect(source, `${pkg} 的 order 不是 ${order}`).toMatch(new RegExp(`const ${id.replace('_ID', '_ORDER')} = ${order}\\b`))

      // ③ launcher：选中主区页的那一拍必须退回会话
      expect(source, `${pkg} launcher 没有 selectPanel(null) 兜底`).toContain('selectPanel(null)')

      // ④ 老宿主兜底：自绘入口仍在
      expect(source, `${pkg} 删掉了自绘入口`).toContain('function mountSidebarEntry()')
      expect(source, `${pkg} 没有兜底窗口常量`).toContain('HOST_PANEL_GRACE_MS')
    })
  }
})
