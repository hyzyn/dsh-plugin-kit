import { afterAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/*
 * 隔离：`apply()` 会 sync 并写 `$DSH_HOME/cordis.patch.yml`，所以整份用例把
 * DSH_HOME 指到临时目录（与 projects.test.ts 同一套做法），跑完删掉。
 */
const diagHome = mkdtempSync(join(tmpdir(), 'dsh-cg-render-'))
const previousHome = process.env.DSH_HOME
process.env.DSH_HOME = diagHome

afterAll(() => {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  rmSync(diagHome, { recursive: true, force: true })
})

/*
 * 「项目汇总」整页的**渲染冒烟**：注册得到组件，且首屏渲染不抛异常。
 *
 * 为什么需要它：client.js 能顺利构建、`client-lint` 全绿、host 路由也全 200，
 * 但只要组件里有一个 TDZ（例如 `settingsHandlers` 直接引用下面才定义的 const），
 * 浏览器里就是**整个面板打不开**——没有任何一条既有闸门会红。实测踩过一次：
 * `reprobe: reprobeCli` 写在 `reprobeCli` 定义之前，ReferenceError 直接白屏。
 *
 * 夹具是最小 fake React（hooks 只记录不执行），所以只覆盖**首屏**渲染：effects
 * 不跑、fetch 不发生。够抓住「渲染期引用错/undefined 访问」这一类。
 */

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'client.js'), 'utf8')

function renderSummaryPage() {
  let hookIndex = 0
  const effects = []
  const ReactShim = {
    useState(init) {
      const value = typeof init === 'function' ? init() : init
      hookIndex++
      return [value, () => {}]
    },
    useMemo(fn) { hookIndex++; return fn() },
    useCallback(fn) { hookIndex++; return fn },
    useEffect(fn) { hookIndex++; effects.push(fn) },
    useRef(init) { hookIndex++; return { current: init } },
    Fragment: Symbol('Fragment'),
  }

  const dicts = new Map()
  const localeStub = {
    register: (ns, locale, dict) => {
      const entry = dicts.get(ns) ?? {}
      entry[locale] = dict
      dicts.set(ns, entry)
      return () => {}
    },
    bind: (ns) => (key, params) => {
      const text = ((dicts.get(ns) ?? {}).zh ?? {})[key] ?? key
      if (params === undefined) return text
      return String(text).replace(/\{(\w+)\}/g, (_m, name) => (params[name] === undefined ? '' : String(params[name])))
    },
  }

  const globalScope = globalThis as unknown as {
    window?: unknown
    __codegraphDiagModule?: unknown
  }
  globalScope.window = {
    __ModuleLoader__: { load: (mod: unknown) => { globalScope.__codegraphDiagModule = mod } },
    matchMedia: () => ({ matches: false }),
  }

  const requireShim = (name: string) => {
    if (name === 'react') return ReactShim
    if (name === 'react/jsx-runtime') {
      return {
        jsx: (type: unknown, props: unknown) => ({ type, props: props ?? {} }),
        jsxs: (type: unknown, props: unknown) => ({ type, props: props ?? {} }),
      }
    }
    throw new Error('unexpected require: ' + name)
  }

  // eslint-disable-next-line no-eval
  eval(source)
  const mod = globalScope.__codegraphDiagModule as { factory(require: unknown): Record<string, unknown> }
  const exports = mod.factory(requireShim) as { apply(ctx: unknown): void }

  let page: (() => unknown) | null = null
  let icon: ((props: unknown) => unknown) | null = null
  exports.apply({
    sessions: { list: { subscribe: () => () => {}, getSnapshot: () => ({ byId: {} }) } },
    slots: {
      inject: (_ns: string, cb: () => unknown) => cb(),
      register: (config: { name?: string; key?: string; id?: string }, component: unknown) => {
        if (config?.name === 'main' && config?.key === 'codegraph-summary') page = component as () => unknown
        if (config?.name === 'sidebar.panellist' && config?.id === 'codegraph-summary') {
          icon = component as (props: unknown) => unknown
        }
        return () => {}
      },
    },
    effect: (fn: () => unknown) => fn(),
    inject: (_deps: unknown, cb: (ctx: unknown) => unknown) => {
      const dispose = cb({ locale: localeStub })
      return () => { if (typeof dispose === 'function') dispose() }
    },
  })

  hookIndex = 0
  const tree = page!()
  return { tree, icon, effects }
}

describe('「项目汇总」页渲染冒烟', () => {
  it('侧栏入口与主区页面都被注册', () => {
    const { tree, icon } = renderSummaryPage()
    expect(tree).toBeTruthy()
    expect(typeof icon).toBe('function')
  })

  it('首屏渲染不抛异常（TDZ / undefined 访问会在这里炸）', () => {
    expect(() => renderSummaryPage()).not.toThrow()
  })

  it('首屏确实渲染出了节点（不是空树）', () => {
    const { tree } = renderSummaryPage()
    let nodes = 0
    const walk = (node: unknown) => {
      if (node === null || node === undefined || typeof node !== 'object') return
      if (Array.isArray(node)) { for (const child of node) walk(child); return }
      nodes++
      walk((node as { props?: { children?: unknown } }).props?.children)
    }
    walk(tree)
    expect(nodes).toBeGreaterThan(3)
  })

  it('图标组件能用 size 渲染', () => {
    const { icon } = renderSummaryPage()
    expect(() => (icon as (props: unknown) => unknown)({ size: 20, active: false })).not.toThrow()
  })
})
