/**
 * @hyzyn/dsh-kit — 宿主工具枚举口的跨 cohort 兼容（tools-compat）。
 *
 * 这一层唯一的职责是「两个名字都认」，所以测的正是**三种宿主形态**——只实现 `schemas()`
 * （≤0.2.2-rc.5）、只实现 `getAll()`（≥0.3.0-alpha.1）、两个都没有——外加两条边界：
 * `null` 服务与**枚举本身抛错**（`getAll()` 在没选 root 的宿主上会抛
 * `ToolRegistryUnavailableError`，捕获属于调用方，不许在这里被吞）。
 *
 * 为什么值得单独的用例：这一层失效时**没有任何东西会红**——`schemas` 那条路照样能跑，
 * 新宿主上却整层能力静默消失（只读档裁剪 / mcp 按需加载 / 全局搜索的 MCP 通道）。
 * 所以这里把「新名字这条路真的被走通」钉成断言，而不是靠注释承诺。
 */
import { describe, expect, it } from 'vitest'
import { canListTools, listRegisteredTools } from '../src/index.js'

describe('canListTools：服务可用性的唯一判据', () => {
  it('只实现 schemas() 的老宿主（≤0.2.2-rc.5）算可用', () => {
    expect(canListTools({ schemas: () => [] })).toBe(true)
  })

  it('只实现 getAll() 的新宿主（≥0.3.0-alpha.1）同样可用', () => {
    expect(canListTools({ getAll: () => [] })).toBe(true)
  })

  it('两个都没有 / 不是函数 / 不是对象，一律不可用', () => {
    expect(canListTools({})).toBe(false)
    expect(canListTools({ schemas: 1, getAll: 'getAll' })).toBe(false)
    expect(canListTools(null)).toBe(false)
    expect(canListTools(undefined)).toBe(false)
    expect(canListTools('tools')).toBe(false)
  })
})

describe('listRegisteredTools：枚举口的跨档回退', () => {
  it('老宿主走 schemas()，并把 scope 原样透传（不传 = 全局视图）', () => {
    const seen: unknown[] = []
    const service = {
      schemas: (scope?: unknown) => {
        seen.push(scope)
        return [{ name: 'a' }, { name: 'b' }]
      },
    }
    expect(listRegisteredTools(service).map((tool) => tool.name)).toEqual(['a', 'b'])
    expect(seen).toEqual([undefined])
    const scope = { id: 'agent-1' }
    listRegisteredTools(service, scope)
    expect(seen).toEqual([undefined, scope])
  })

  it('新宿主（只有 getAll()）走回退——这是 0.3.0-alpha.1 之前会静默消失的那条路', () => {
    const seen: unknown[] = []
    const service = {
      getAll: (scope?: unknown) => {
        seen.push(scope)
        return [{ name: 'mcp__jenkins__build' }]
      },
    }
    expect(listRegisteredTools(service).map((tool) => tool.name)).toEqual(['mcp__jenkins__build'])
    expect(seen).toEqual([undefined])
  })

  it('两个名字都在时优先旧名字（老 cohort 上行为逐字不变）', () => {
    const service = {
      schemas: () => [{ name: 'legacy' }],
      getAll: () => [{ name: 'modern' }],
    }
    expect(listRegisteredTools(service).map((tool) => tool.name)).toEqual(['legacy'])
  })

  it('服务缺失 / 返回 null 一律按空集（宿主未注册 tools 就是 null）', () => {
    expect(listRegisteredTools(undefined)).toEqual([])
    expect(listRegisteredTools(null)).toEqual([])
    expect(listRegisteredTools({})).toEqual([])
    expect(listRegisteredTools({ getAll: () => null })).toEqual([])
  })

  it('枚举抛错原样抛出（捕获是调用方的事：裁剪层按空集、mcp 记一条日志）', () => {
    const failing = {
      getAll: () => {
        throw new Error('ToolRegistryUnavailableError: no root selected')
      },
    }
    expect(() => listRegisteredTools(failing)).toThrow(/no root selected/)
  })
})
