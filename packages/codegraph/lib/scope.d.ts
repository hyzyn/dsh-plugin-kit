/**
 * ROADMAP P0：per-agent scoped MCP 挂载。
 *
 * 旧模式（'managed'；本版默认已改为 'per-agent'，它仍可由用户显式开启）是**一行托管**：
 * 本插件在 `~/.dsh/cordis.patch.yml` 里维护
 * `@deepseek-ai/dsh-mcp-client` 的 codegraph 行，一台 MCP 服务器同一时刻只服务一个
 * 项目（行里的 `cwd`），多项目靠 `projectPath` 入参 + `followSession` 重写 cwd 后
 * 热加载重建连接。代价：时分复用、每次会话切换都写盘、多实例并发写同一文件、
 * 且「工具名相同而语义随全局 cwd 漂移」。
 *
 * 本模块实现方案里的另一半：**把 dsh-mcp-client 挂进每个 agent 自己的 scope**。
 *
 * 机制（逐条读过运行时实现，不是推测）：
 *
 *   1. `agent.ctx` **本身就是**一个 scope——`dsh-agent-loop/lib/index.js:759-760`
 *      `this.scope = createScope(loopCtx, this); this.ctx = this.scope.ctx`。所以
 *      「per-agent 挂载」不需要自己 `createScope`，直接用 `agent.ctx` 即可。这也正是
 *      `dsh-tools` 那条报错信息的指引（「register through that agent's `agent.ctx`
 *      instead」）。
 *   2. `ToolRuntime.register()` 走 `this.layers.effect(this.ctx, …)`，而 `ScopedLayers.effect`
 *      按 `scopeOf(ctx)` 分桶（`dsh-scope`）。宿主服务被 `createTraceable` /
 *      `createShadowMethod` 包过，**方法调用时 `this` 会被重绑成调用方那个 context**
 *      （`cordis/lib/index.js:111-121`）——所以 `agentCtx.tools.register(...)` 落在
 *      **该 agent 的分层**里。
 *   3. `ToolRuntime.view(scope)`（`dsh-tools/lib/index.js:2957-2975`）先铺全局层、再按
 *      scope 链覆盖，scope 自己的层最后写入即最终生效。模型看到的工具表就是
 *      `schemas(exec.agent)` 算出来的（`:1402`）。
 *   4. `dsh-mcp-client` 的 serverName 占用按 `scopeOf(ctx) ?? ctx.root` 记
 *      （`lib/index.js:812-818`）：**不同 scope 的同名不冲突**，同一 scope 内才冲突。
 *   5. agent 销毁时 `machine.scope.dispose()`（`dsh-agent-loop:1659`）会连同 scope 里
 *      挂的子 fiber 一起释放（`Fiber` 构造里 `this.dispose = parent.fiber.effect(...)`），
 *      所以 per-agent 的 MCP 子进程**随 agent 回收**，不需要我们额外兜底。
 *
 * 因此本模块的**核心正确性判据**是：会话目录没有可用索引时**不挂载**，而不是回落到
 * 默认项目。回落正是「没有索引的 agent 却拿到别的项目的上下文」那个 bug 的成因。
 *
 * 本文件刻意**不 import 任何 dsh 运行时包**：纯决策函数能直接进 vitest（与
 * `foldToolCall` / `syncManagedMcpRow` 同样的理由），真机契约另由
 * `scripts/verify-codegraph-host-contract.mjs` 验证。
 */
/** MCP 挂载模式。'managed' = 现状（托管行 + per-project 热切换）；'per-agent' = 每 agent 一进程。 */
export type McpScopeMode = 'managed' | 'per-agent';
/** 两种模式的规范值（卡片与配置校验共用，避免两处字面量漂移）。 */
export declare const MCP_SCOPE_MODES: readonly McpScopeMode[];
/**
 * 默认模式：**per-agent**（2026-10-24 从 managed 翻过来，披露面收口）。
 *
 * 为什么必须翻：managed 是**一行全局托管**，它建在根 scope 上，于是家目录 / 没有
 * `.codegraph/` 的仓库里开的会话同样继承 `mcp__codegraph__*`——工具在，但它服务的是
 * 全局行那个 cwd，「工具名相同而语义随全局 cwd 漂移」正是本模块要消除的问题（见文件头）。
 * per-agent 的挂载判据里本来就写着「会话目录没有可用索引就不挂」（见
 * {@link agentMountDecision}）；把它设成默认，那条判据才真的对**所有人**生效，而不是
 * 只对愿意去改配置的人生效。
 *
 * 代价与边界（都实测过，不是推测）：
 *   - 每个已索引会话一个 `serve --mcp` 子进程（空 Node 基线 ~40MB，见 docs/p0-plan.md）；
 *   - 前提不成立时仍按 {@link resolveScopeMode} 退回 managed 并说明原因，**没有索引的
 *     会话拿不到工具**这条只在 per-agent 真能生效时成立；
 *   - 回滚 = 把 `mcpScope` 写回 `'managed'`（插件配置或卡片开关）。per-agent 期间挂起
 *     或删掉的全局行按标记还原，`scripts/check-codegraph-per-agent.mjs --expect managed`
 *     就是验这条（含「不残留 `disabled: true` / `# dsh-codegraph: suspended`」）。
 */
export declare const DEFAULT_MCP_SCOPE: McpScopeMode;
/** 把任意输入规范化成模式；非法值回落 fallback（不抛：配置面永远不该让插件起不来）。 */
export declare function normalizeMcpScope(value: unknown, fallback?: McpScopeMode): McpScopeMode;
export interface ScopeModeInput {
    /** 安装级配置里的 mcpScope。 */
    config?: unknown;
    /** settings 里存过的 mcpScope（用户级；存过则优先于安装级）。 */
    stored?: unknown;
    /**
     * MCP 集成总开关（mcpIntegration / manage）。关掉它时**两种模式都不挂**：per-agent 也是
     * MCP 集成的一部分，绕过总开关去挂就是「关了还开着」。
     */
    manageEnabled: boolean;
    /** 宿主是否提供 agent 事件面（`agents` 服务 + `agent/created`）。 */
    agentEvents: boolean;
    /**
     * 是否检测到**区块外**手工写的 codegraph MCP 行。
     *
     * 那是用户显式配置的全局 MCP 服务器，插件无权顶掉它；而它与 per-agent 挂载会**同名**
     * （同一个 `serverName: codegraph`），全局那行会让没有索引的 agent 继承到「全局 cwd
     * 指向的项目」——正是本方案要消除的语义漂移。所以这种情况下退回 managed 并说明原因。
     * （区块内、即 dsh-mcp 卡片托管的那行不算「手工行」，那是本插件照常复用的对象。）
     */
    externalRow: boolean;
}
export interface ScopeModeDecision {
    mode: McpScopeMode;
    /** 最终落到该模式的原因（卡片展示 / 诊断包用）。 */
    reason: string;
}
/**
 * 纯函数：解析**生效**的 MCP 挂载模式。
 *
 * 用户要 per-agent 但前提不成立时**不静默降级**：一律退回 managed 并给出具体原因，
 * 让卡片能说清「你以为开了、实际没开」。四条前提缺一不可（总开关开着 / 有 agent 事件面 /
 * 无区块外手工行 / 模式值合法），其中外部手工行那条见
 * {@link ScopeModeInput.externalRow} 的注释。
 */
export declare function resolveScopeMode(input: ScopeModeInput): ScopeModeDecision;
export interface AgentMountInput {
    /** agent 会话目录（`agent.session.header.cwd`）。形状可能随版本变，按 unknown 收。 */
    sessionCwd?: unknown;
    /** 该会话目录解析出的索引根（`resolveIndexedRoot(sessionCwd)`）。 */
    root?: string;
    /** 该会话目录是不是有效索引（`indexState(sessionCwd) === 'indexed'`）。 */
    indexed?: boolean;
    /**
     * CLI 探测状态。**只在明确 false 时不挂**——探测是异步的，用 `!== true` 会把
     * 「探测还没落地」的那个窗口里创建的 agent 静默漏掉（CG41 的同一教训）。
     */
    cliAvailable?: boolean;
}
export interface AgentMountDecision {
    mount: boolean;
    /** 挂载时的 cwd（= 索引根，不是会话目录）。 */
    root?: string;
    reason: string;
}
/**
 * 纯函数：一个 agent 该不该挂 MCP，以及挂在哪个目录。
 *
 * **没有有效索引就不挂**（不是回落到默认项目）：一个在别处（比如家目录）开的会话，
 * 拿到「某个别的项目」的探索工具只会给出误导性答案；没有工具时模型会按指引退回
 * grep/read，那才是正确的降级。
 *
 * cwd 取 **locateIndex 找到的根**（与 `effectiveProjectPath` 同口径，CG02）：会话目录在
 * monorepo 子目录时索引在仓库根。
 */
export declare function agentMountDecision(input: AgentMountInput): AgentMountDecision;
/** 一个 agent 的最小形状（故意结构化：本包 peer 里没有 dsh-agent 的类型）。 */
export interface AgentLike {
    id?: unknown;
    session?: {
        id?: unknown;
        header?: {
            cwd?: unknown;
        };
    } | undefined;
    ctx?: unknown;
}
/** Cordis 的 `ctx.plugin()` 返回值：thenable（可 await 到「启动完成」）+ 继承自 fiber 的 dispose。 */
export interface PluginFiberLike {
    dispose?: () => unknown;
}
/** 一条挂载记录（`/status` 与诊断包读它）。 */
export interface AgentMountRecord {
    id: string;
    /** 会话目录。 */
    cwd?: string;
    /** 实际挂载的 cwd（索引根）。 */
    root?: string;
    mounted: boolean;
    reason: string;
    /** 挂载/启动失败原因（成功时缺省）。 */
    error?: string;
    at: number;
}
/**
 * 每个 codegraph MCP 子进程的内存预算（MB）。
 *
 * 按 **2 GB / 进程** 估算：进程要把整个索引（SQLite + 图元数据）读进内存，不是空
 * Node 基线那种量级。低估的后果是「推荐上限」看起来能开很多个，实际一开就吃满内存。
 */
export declare const MCP_PROCESS_MEMORY_MB = 2048;
/** 推荐上限的硬顶：再大就不是「多项目并行」，而是把整台机器交给 codegraph。 */
export declare const MAX_MCP_PROCESSES_CAP = 16;
/**
 * 按机器规格推荐「最多常驻几个 MCP 子进程」。
 *
 * 取 CPU 逻辑核数与可用内存容纳量的较小者，夹在 `1..MAX_MCP_PROCESSES_CAP`。
 * 参数化（而不是内部读 `os`）是为了能进 vitest——判定逻辑不该依赖跑测试那台机器。
 */
export declare function recommendMaxMcpProcesses(cpuCount: number, freeMemBytes: number): number;
/**
 * 默认上限 = 推荐值的**一半**（向下取整，至少 1）。
 *
 * 为什么不直接用推荐值：推荐值是「机器塞满也不至于爆」的上限，拿它当默认过于宽松——
 * 多数会话并行度远低于它。取一半留出余量，同时仍明显高于「什么都不设」的随机性。
 */
export declare function defaultMaxMcpProcesses(cpuCount: number, freeMemBytes: number): number;
export interface AgentMounterDeps {
    /** 动态载入 `@deepseek-ai/dsh-mcp-client`；宿主没有时返回 undefined（可选依赖）。 */
    loadClient: () => Promise<unknown | undefined>;
    /** MCP serverName（固定 codegraph，以保住单工具命名约定）。 */
    serverName: string;
    /** codegraph CLI 命令。 */
    command: string;
    /** CLI 探测状态访问口（闭包读，探测可能晚于 agent 创建）。 */
    cliAvailable: () => boolean | undefined;
    /** 会话目录 → 索引根（生产环境传 `resolveIndexedRoot`）。 */
    resolveRoot: (cwd: string) => string | undefined;
    /** 该目录是不是有效索引。 */
    isIndexed: (cwd: string) => boolean;
    /**
     * 当前允许的常驻子进程上限（闭包读配置：设置是 volatile 的，改完要立刻生效）。
     * `0` = 按需：一个常驻进程都不挂（工具改由宿主侧的原生工具临时起 CLI）；
     * 上层已把「未设置 / -1」归一成本机推荐值，所以这里不会收到负数。
     */
    maxMounts: () => number;
    logger: {
        log(message: string): void;
        warn(message: string): void;
    };
}
export interface AgentMounter {
    /** 按决策挂载/跳过（幂等：同一 agent 重复调用不再挂第二个进程）。 */
    attach(agent: AgentLike, mode: McpScopeMode): AgentMountRecord;
    /** 撤销一个 agent 的挂载并清掉记录（agent 销毁时调用）。 */
    detach(agent: AgentLike): void;
    /** 撤销全部挂载（切回 managed / 插件卸载时调用）。 */
    detachAll(): void;
    /**
     * 按索引根关闭该项目的全部挂载，返回实际关闭的个数。
     *
     * 这是「进程情况」里手动关闭的入口：只动**这个项目**的已挂进程，别的项目不受影响。
     * 关掉的会话会立刻失去 `mcp__codegraph__*`，下次会话重新打开时按当时的规则重新挂。
     */
    detachByRoot(root: string): number;
    /**
     * 按 agent id 关闭单个挂载；返回是否真的关了一个。
     *
     * 空闲回收用这个：它只回收**某一个会话**的进程，不影响同项目的其他会话。
     */
    detachByAgentId(id: string): boolean;
    /** 当前挂载记录快照（按 agent id）。 */
    records(): AgentMountRecord[];
    /** 已挂载 fiber 数（供状态行显示未回收到位的泄漏）。 */
    liveCount(): number;
    /**
     * 等待该 agent 最近一次挂载尝试有结论：工具已注册、不需要挂、或已失败。
     * 没有记录/已经结束的 agent 立即 resolve。调用方据此把工具绑定钉在会话首轮之前
     * （issue #40：挂载晚于 Turn 1 会让 tools:sdk 在会话中途变化）。
     */
    whenReady(agent: AgentLike): Promise<void>;
}
/**
 * 创建 per-agent 挂载器。
 *
 * **失败模式是刻意的**：任何单个 agent 的挂载失败（模块缺失 / 连接失败 / scope 不可用）
 * 都只记日志 + 记进该 agent 的记录，**不抛给调用方**——agent/created 是 serial 派发，
 * 在那里抛出会让**会话创建失败**，而 codegraph 只是一个可选能力，它没有资格让会话起不来。
 */
export declare function createAgentMounter(deps: AgentMounterDeps): AgentMounter;
