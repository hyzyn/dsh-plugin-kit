/**
 * 守卫：`/api/dsh-codegraph/settings` 接受的每个字段，在 Config schema 里都必须标 `.volatile()`。
 *
 * 为什么需要它：宿主 `dsh-settings` 的 `write()` 会对合并结果**逐键**校验，非 volatile 直接抛
 * `Config field "X" is not volatile`，路由再包成 500。实际踩过一次（2026-12-07 评审）：
 * 新增的 `idleRecycleMinutes` 漏了 `.volatile()`，全局设置里那个控件一点保存就 500，
 * 而当时**全部单测都是绿的**——路由测试用的是假 settings 存储，压根不走宿主的校验。
 *
 * 静态读源码是有意的：真正的判据在宿主侧的 zod schema/meta 里，本包拿不到；这里守的是
 * 「路由收了哪些字段、这些字段有没有标 volatile」这一条可判定的事实。路由新增字段而漏标，
 * 这条用例当场红。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.ts'), 'utf8')

function sliceBetween(startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker)
  expect(start, '找不到起点：' + startMarker).toBeGreaterThan(-1)
  const end = source.indexOf(endMarker, start)
  expect(end, '找不到终点：' + endMarker).toBeGreaterThan(start)
  return source.slice(start, end)
}

describe('/settings 的可写字段必须在 Config 里标 volatile', () => {
  const schema = sliceBetween('export const Config: z = z.object({', '\n})')
  const route = sliceBetween("path: '/api/dsh-codegraph/settings'", "\n    {\n      kind: 'exact'")

  it('切到的确实是设置路由与它的 schema（自证，防选择器失效后恒绿）', () => {
    expect(route).toContain('const patch')
    expect(route).toContain('idleRecycleMinutes')
    expect(schema).toContain('idleRecycleMinutes')
    expect(schema).toContain('.volatile()')
  })

  it('路由写的每个字段都有 .volatile()', () => {
    const keys = new Set<string>()
    for (const match of route.matchAll(/body\.([A-Za-z_$][\w$]*)/g)) keys.add(match[1])
    // 布尔键是数组循环写的（body[key]），单独从 for-of 的列表里取
    const loop = /for \(const key of \[([^\]]+)\] as const\)/.exec(route)
    if (loop !== null) {
      for (const name of loop[1].split(',')) {
        const cleaned = name.trim().replace(/['"]/g, '')
        if (cleaned !== '' && /^[A-Za-z_$][\w$]*$/.test(cleaned)) keys.add(cleaned)
      }
    }
    expect(keys.size, '没解析出任何可写字段（选择器失效了）').toBeGreaterThan(3)
    for (const key of keys) {
      const line = new RegExp('^\\s*' + key + '\\??: z\\.[^\\n]*$', 'm').exec(schema)?.[0]
      expect(line, 'Config 里没有字段 ' + key).toBeTruthy()
      expect(line, key + ' 是 /settings 的可写字段，但 schema 没标 .volatile()（保存会 500）')
        .toContain('.volatile()')
    }
  })
})
