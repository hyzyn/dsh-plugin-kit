/**
 * 宿主 `tools` 服务枚举口的**转出点**——判据的唯一归宿在 `@hyzyn/dsh-kit` 的 `tools-compat`。
 *
 * ## 为什么是转出而不是实现
 *
 * `0.3.0-alpha.1` 把 `tools.schemas()` **整个删掉**，换成了 `getAll()`（详见
 * `packages/kit/src/tools-compat.ts` 的文件头）。真机脚本当初各自写着 `ctx.tools.schemas(...)`，
 * 于是宿主一换档，**6 个脚本同时静默退化成空集**（不报错、只是断言全空）。把回退逻辑写在
 * 这里就是又造一份判据；写成转出，脚本与插件侧吃的是同一份实现。
 *
 * ## 为什么用相对路径而不是裸说明符
 *
 * 真机脚本不在 pnpm workspace 的依赖图里：从仓库根 `import '@hyzyn/dsh-kit'` 实测
 * `ERR_MODULE_NOT_FOUND`（根 `package.json` 不依赖 kit）。而 `packages/kit/lib/` 是**入库产物**，
 * 相对路径永远存在——与「改了 `src` 就要重建 `lib`」那条产物闸门同源。
 */
export { canListTools, listRegisteredTools } from '../../packages/kit/lib/index.js'
