/**
 * 宿主 `tools` 服务的**枚举口**——跨 cohort 的两个名字只在这一处认。
 *
 * ## 为什么必须两个名字都认（2026-12-12 实测 DSH `0.3.0-alpha.1`）
 *
 * | cohort | 枚举方法 | 返回 |
 * |---|---|---|
 * | `0.2.2-rc.5` 及更早 | `schemas(scope?)` | **投影后**的 schema（`name` / `description` / `parameters`） |
 * | `0.3.0-alpha.1` 起 | `getAll(scope?)` | 完整 `ToolDefinition`（同样带 `name` / `description`） |
 *
 * `0.3.0-alpha.1` 把 `schemas()` **整个删掉**，不是改名同年保留。只认旧名字的代价是
 * **静默退化**——调用方判「这个方法不存在 = 服务不可用」，于是整层能力悄悄消失：
 * `attachTierRestrict` 的只读档工具裁剪、mcp 的按需加载、全局搜索的 MCP 工具通道三条
 * 同时失效，而**没有任何测试会红**（单测夹具只实现旧名字时照样全绿）。反过来只认新名字
 * 会把本仓声明支持的 17 个老 cohort 一起弄坏。所以两个都认、**优先旧名字**：
 * 老宿主上行为逐字不变，新宿主上多一条回退。
 *
 * ## 判据纪律
 *
 * - **不吞异常**：`getAll()` 在「没选 root」的宿主上会抛 `ToolRegistryUnavailableError`
 *   （0.3.0 起执行器拆成 root registry），调用方各有各的降级口径（裁剪层按空集），
 *   所以捕获放在调用方，不藏在这里。
 * - **`null` / `undefined` 一律按空集**：宿主服务读取走 `ctx.get`，未注册时就是这个形状。
 */

/** 枚举结果里本仓用到的字段（`name` 是唯一的键；两种形态都有）。 */
export interface ToolListing {
  name?: unknown
  description?: unknown
}

/** 一个「能枚举工具」的服务：`schemas()`（≤0.2.2-rc.5）与 `getAll()`（≥0.3.0-alpha.1）至少有一个。 */
export interface ToolListingService {
  schemas?(scope?: unknown): ReadonlyArray<ToolListing> | null | undefined
  getAll?(scope?: unknown): ReadonlyArray<ToolListing> | null | undefined
}

/**
 * 该服务有没有可用的枚举口（`schemas` 或 `getAll` 是函数即可）。
 *
 * 这是「服务可用」的判据本身——**别在调用方各写一份**（写两份就是两次漂移的机会）。
 */
export function canListTools(service: unknown): service is ToolListingService {
  if (service === null || typeof service !== 'object') return false
  const candidate = service as ToolListingService
  return typeof candidate.schemas === 'function' || typeof candidate.getAll === 'function'
}

/**
 * 列出注册集（`scope` 缺省 = 全局视图）。
 *
 * 服务不可用或两个名字都没有时返回空数组；**枚举本身抛错时原样抛出**（见文件头「判据纪律」）。
 */
export function listRegisteredTools(
  service: ToolListingService | null | undefined,
  scope?: unknown,
): ReadonlyArray<ToolListing> {
  if (!canListTools(service)) return []
  const listed = typeof service.schemas === 'function' ? service.schemas(scope) : service.getAll?.(scope)
  return listed ?? []
}
