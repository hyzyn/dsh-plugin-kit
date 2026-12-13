/**
 * @hyzyn/dsh-tty — 客户端样式表必须在 `apply` 期注入（设置卡片裸渲染，2026-12-13）。
 *
 * ## 现场（用户截图）
 *
 * 设置 → 插件配置 里「终端面板」那张卡片整张裸掉：`<li>` 顶一个项目符号、标题与描述挤成
 * 一行、`Kit` 徽标和展开箭头直接跟在文字后面——同页其余 8 张卡片都是正常的圆角卡片。
 * 打开过一次终端面板它就“自愈”，所以看着像偶发。
 *
 * ## 根因
 *
 * 本包的样式表原先只在 `mountSidebarEntry()` 里注入，而那条路径是**自绘侧栏入口**的兜底：
 * 宿主提供 `sidebar.panellist` 之后入口由宿主自己画，`syncEntryVisibility()` 走
 * `registerHostPanel()` 就 `return` 了，兜底入口根本不挂 —— 于是启动期**再无任何注入点**。
 * 设置卡片（`settings.kit.item`）在任何面板打开之前就会渲染，正好落在那个窗口里。
 *
 * ## 修法与这条用例钉住的性质
 *
 * 把 `ensureStyle()` 提到 `exports.apply` 里（与 dsh-docker 的同一位置对齐）：
 *
 * 1. **必须在 `apply` 期**——不是「某个界面第一次渲染时」。首屏就有 tty 渲染面，
 *    等界面自己注入＝已经裸了一帧，且新加的面容易忘记（这次就是漏了设置卡片）；
 * 2. **必须是无条件语句**——挂在 `if (…)` 或某个回调里，禁用态 / 老宿主分支就会重现；
 * 3. **必须在入口摆位之前**——注册槽、挂入口之后才注入的话，首个渲染帧仍是裸的。
 *
 * 反向验证：删掉 `apply` 里那行 `ensureStyle()` → 第 1 条红；把它挪进 `if (visible) {}`
 * （缩进变深）→ 第 2 条红；把它挪到 `setEntryVisible(true)` 之后 → 第 3 条红。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const src = readFileSync(new URL('../client-src/index.js', import.meta.url), 'utf8')

/** `exports.apply` 的函数体：从函数头到入口摆位那一步（之后的代码与首帧无关）。 */
function applyBody(): string {
  const start = src.indexOf('exports.apply = (ctx) => {')
  expect(start, '源码里找不到 exports.apply').toBeGreaterThan(-1)
  const anchor = src.indexOf('setEntryVisible(true)', start)
  return src.slice(start, anchor === -1 ? start + 6000 : anchor)
}

describe('客户端样式表在 apply 期注入（设置卡片裸渲染的回归闸门）', () => {
  it('apply 里注入样式表', () => {
    expect(
      applyBody(),
      'exports.apply 里没有 ensureStyle()：宿主提供 sidebar.panellist 后兜底入口不再挂，本包就再没有启动期注入点，设置里的卡片会裸渲染',
    ).toContain('ensureStyle()')
  })

  it('注入是无条件语句（不是挂在 if / 回调里）', () => {
    expect(
      applyBody(),
      'ensureStyle() 不在 apply 的直接语句层级（6 空格缩进）：挂在条件或回调里会在禁用态 / 老宿主分支重现裸卡片',
    ).toMatch(/^ {6}ensureStyle\(\)$/m)
  })

  it('注入发生在入口摆位之前（首帧就带样式）', () => {
    const start = src.indexOf('exports.apply = (ctx) => {')
    const inject = src.indexOf('ensureStyle()', start)
    const placed = src.indexOf('setEntryVisible(true)', start)
    expect(inject).toBeGreaterThan(-1)
    expect(placed).toBeGreaterThan(-1)
    expect(inject, 'ensureStyle() 必须在入口摆位（setEntryVisible）之前').toBeLessThan(placed)
  })
})
