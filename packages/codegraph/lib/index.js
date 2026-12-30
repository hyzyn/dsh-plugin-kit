var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import z from '@deepseek-ai/schemastery';
import { createOutputDecoder, definePlugin, dshHome, admitRoute, jsYamlSchema, killProcessTree, plainConfig, readJsonBody, settingsEntryScope, spawnPortable, stripEmptyFlowSequenceRootLines, suppressAutoSettingsPage, writeFileAtomic, writeJson, registerLiteralSection, } from '@hyzyn/dsh-kit';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
/** 异步执行系统命令：**不能用 execFileSync**——它会阻塞事件循环 1~2 秒，
 *  把宿主里其它定时器（探测超时、测试超时）的节奏全打乱。 */
const execFileAsync = promisify(execFile);
import { cpus, freemem, homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import yaml from 'js-yaml';
import { DEFAULT_MCP_SCOPE, MCP_SCOPE_MODES, createAgentMounter, defaultMaxMcpProcesses, normalizeMcpScope, recommendMaxMcpProcesses, resolveScopeMode, } from './scope.js';
import { whenEnvReady } from './env-gate.js';
/**
 * 当前生效的「常驻 MCP 子进程数」。
 *
 * 三档语义（界面上都表现为一个具体数字，用户不需要知道负数这回事）：
 *   · `undefined` / `< 0` → **自动**：本机推荐值的一半（`defaultMaxMcpProcesses`）；
 *   · `0` → **按需**：不常驻任何进程，工具改走「每次调用临时起 CLI、用完退出」；
 *   · `> 0` → 常驻上限。
 *
 * 机器信息每次现读——`os.cpus()`/`os.freemem()` 很便宜，而内存是流动的（别的程序
 * 一退出可用内存就变），缓存它会让推荐值永久停在启动那一刻。
 */
function effectiveMaxMcpProcesses(configured) {
    if (typeof configured !== 'number' || !Number.isFinite(configured) || configured < 0) {
        return defaultMaxMcpProcesses(cpus().length, freemem());
    }
    return Math.floor(configured);
}
/** 是不是「按需」档（0 = 不常驻，每次调用临时起进程）。 */
function isOnDemandMcp(configured) {
    return typeof configured === 'number' && configured === 0;
}
/* ------------------------------------------------------------------ *
 * 常量与类型
 * ------------------------------------------------------------------ */
/** 请求体上限：卡片只发一个小 JSON，512KB 足够；kit 的默认值是 1MB，这里显式收紧。 */
const MAX_JSON_BODY_BYTES = 512 * 1024;
const MAX_BUFFER = 20 * 1024 * 1024;
/** 查询类命令的默认超时。 */
const DEFAULT_CLI_TIMEOUT_MS = 60_000;
/** 索引类命令的默认超时：全量重建在大仓库上远超查询档。 */
const DEFAULT_INDEX_TIMEOUT_MS = 600_000;
/**
 * CLI 可用性探测的**单次尝试**超时（毫秒）。
 *
 * 它不是用户可调的档位（CG65）：探测只决定要不要注入 systemPrompt 文案， ENOENT 这类
 * 确定性失败本来就在几百毫秒内返回，调大这个值救不了任何场景；而「宿主启动争抢把
 * 单次探测拖过 5s」（外部 issue：空闲实测 ~200ms 的命令在 60–80 个并发 spawn 下打穿
 * 5s）靠的是下面的**重试梯子**，不是把一次超时膨胀到更大的数——那是在猜一个猜不准
 * 的上界。也不复用 `cliTimeoutMs`：那是查询调用的档位，用户为排障把它调小会连带
 * 把探测重新变回「启动期必超时」。
 */
const CLI_PROBE_TIMEOUT_MS = 5_000;
/**
 * 探测超时（「不确定」失败）后的自动重试延迟（毫秒），梯子长度即重试次数上限（CG65）。
 *
 * 为什么只对超时重试：ENOENT / 非零退出是**确定性**失败，重试只会空转；超时则是
 * 「命令可能只是还没轮到 CPU」——等一会儿再探，空闲机器 200ms 的命令就能落地，
 * 公告随之注入，无需用户手动「重新探测」、更无需重启宿主。重试全程异步，不碰挂载路径。
 */
const PROBE_RETRY_DELAYS_MS = [10_000, 30_000];
/**
 * 运行时 Config schema——DSH ≥0.1.7 起它**同时就是本插件的 settings 存储**：
 * `settings.describe()` 读的就是它解析出的值，`settings.update(entryId, patch)` 把
 * 用户在卡片上的改动合并进当前 profile 的 patch 用户层。
 *
 * 标 `.volatile()` 的字段是「卡片可改、且要求不重挂插件即生效」的那些：settings
 * 只允许写 volatile 路径，而 loader 对 volatile-only 变更会原地更新配置引用并发
 * `loader/volatile-update`（插件自己订阅重读，见 @hyzyn/dsh-kit 的 settingsEntryScope）。
 * 安装级旋钮（command / 超时 / indexForce / autoReindex / enabled）刻意保持非 volatile：
 * 它们只在挂载时生效，改动应走一次正常重挂。
 *
 * `mcpScope` 用 `z.string()` 而不是 `z.union([...])`：合法性由 `normalizeMcpScope`
 * 在读取处收口（非法值回落到默认模式，见 `DEFAULT_MCP_SCOPE`），与「配置面不让插件
 * 起不来」的约定一致。
 */
export const Config = z.object({
    /** 关闭整个插件（不注册路由、不发布提示）。默认开。 */
    enabled: z.boolean().default(true),
    /** 是否向 agent 注入插件能力公告。默认开。 */
    announceToAgent: z.boolean().default(true).volatile(),
    /** 是否向 systemPrompt 注入 CodeGraph 使用指引。默认开。 */
    usageGuidance: z.boolean().default(true).volatile(),
    /** 绑定/回落的默认项目路径，默认 `process.cwd()`。 */
    defaultPath: z.string().default('').volatile(),
    /** MCP 托管联动开关（托管行 cwd 对齐默认项目路径）。默认开。 */
    mcpIntegration: z.boolean().default(true).volatile(),
    /** 托管行 cwd 是否跟随活动会话。默认开。 */
    followSession: z.boolean().default(true).volatile(),
    /** MCP 挂载模式（`managed` / `per-agent`）。默认 `per-agent`（见 DEFAULT_MCP_SCOPE）。 */
    mcpScope: z.string().default(DEFAULT_MCP_SCOPE).volatile(),
    /**
     * 常驻 MCP 子进程数。三档语义（见 `effectiveMaxMcpProcesses`）：
     *   · 未设置 / `-1` → 自动，本机推荐值的一半（界面上直接显示这个数字）；
     *   · `0` → 按需：不常驻，工具每次调用临时起 `codegraph` CLI、用完退出；
     *   · `N > 0` → 常驻 N 个上限。
     *
     * volatile：改完立即生效，不需要重挂插件——但只约束**之后**的挂载，已在跑的进程
     * 不强杀（强杀会让正用着它的会话当场失去 mcp__codegraph__*）。
     */
    maxMcpProcesses: z.number().default(-1).volatile(),
    /**
     * 是否让 AI 给每个项目写一句「这个项目在做什么」（默认开）。
     *
     * 触发条件刻意窄：只有项目「正在开发」（索引后仍有改动）且距上次校准超过
     * `summaryIntervalHours` 才调模型——闲着的项目不会被反复生成。
     */
    summaryAi: z.boolean().default(true),
    /** 同一项目两次 AI 校准的最小间隔（小时，默认 24）。 */
    summaryIntervalHours: z.natural().default(24),
    /**
     * 空闲回收：超过 N 分钟没用到 codegraph 工具，就释放该会话的 MCP 进程。
     *
     * 默认 60 分钟，**最低 30**（回收集得太勤反而会因为反复 spawn+握手把体验弄差）。
     * `0` = 关闭回收，进程常驻到会话结束。
     */
    idleRecycleMinutes: z.natural().default(60).volatile(),
    /** codegraph CLI 命令，默认 `codegraph`。 */
    command: z.string().default('codegraph'),
    /** 查询类命令超时毫秒数，默认 60000。 */
    cliTimeoutMs: z.natural().default(DEFAULT_CLI_TIMEOUT_MS),
    /** 索引类命令超时毫秒数，默认 600000。 */
    indexTimeoutMs: z.natural().default(DEFAULT_INDEX_TIMEOUT_MS),
    /** 是否给 `codegraph index` 追加 `--force`。默认关。 */
    indexForce: z.boolean().default(false),
    /** 索引过期时是否自动重建。默认关。 */
    autoReindex: z.boolean().default(false),
});
/**
 * 诊断包（ROADMAP P1-b）读 daemon 日志的上限：只取尾部若干字节再按行截断。
 * 不整份读——daemon 是常驻进程，日志会一直长，而诊断包里只需要「最近发生了什么」。
 */
const DIAGNOSTIC_LOG_TAIL_BYTES = 8 * 1024;
const DIAGNOSTIC_LOG_TAIL_LINES = 40;
/** 本包版本：诊断包第一行要能回答「你装的是哪个版本」（mcp 包同款读法）。 */
const PLUGIN_VERSION = (() => {
    try {
        const pkg = createRequire(import.meta.url)('../package.json');
        return typeof pkg.version === 'string' ? pkg.version : 'unknown';
    }
    catch {
        return 'unknown';
    }
})();
/**
 * 文件探索类工具名（**保守**列表，只收「这件事本可以交给 codegraph_explore」的那几个）。
 *
 * 为什么不能把 bash 也算进来：模型用 bash 干的事大部分与代码探索无关（跑测试、
 * 装依赖、git 操作），把它计进分母会把采纳率系统性压低，得出「codegraph 没人用」
 * 的错误结论——而这种错误最难发现，因为数字看起来很正常。
 *
 * 命名按「后缀/子串匹配」处理（`read_file` / `file_read` / `readFile` 都算），
 * 因为各 harness 与自定义工具的命名并不统一。
 */
const FILE_TOOL_PATTERNS = [
    /(^|_)grep($|_)/i,
    /(^|_)glob($|_)/i,
    /find[_ ]?(file|files|by)/i,
    /^find$/i,
    /(^|_)(read|view|open)([_ ]?(file|files|source|code))?$/i,
    /(^|_)list[_ ]?(dir|directory|files)/i,
    /(^|_)search($|_)/i,
];
/**
 * 明确**不算**探索的：媒体 / 网络 / 文档读取，以及任何 web 类工具。
 *
 * 这条是拿真实历史会话量过之后补的：第一版只看「read / search」这些词根，于是
 * `read_image`（248 次）、`read_pdf`、`web_search`（19 次）全被算进了分母——
 * 读一张截图、搜一次网页，跟「本可以交给 codegraph 的代码探索」毫无关系。
 * 全机历史里这一个错误就把分母灌了 11%，把采纳率从 2.2% 压到 2.0%。
 * 判定顺序上它**先于** FILE_TOOL_PATTERNS：宁可漏收（少算分母），不要错收。
 */
const NON_EXPLORATORY_PATTERNS = [
    /web[_ ]?(search|fetch|browse|request)/i,
    /(^|_)(image|img|photo|screenshot)/i,
    /(^|_)(pdf|audio|video|media)/i,
    /^fetch/i,
];
/** codegraph 工具的判定：MCP 命名空间 `mcp__<server>__<tool>`，server 为 codegraph。 */
const CODEGRAPH_TOOL = /^mcp__codegraph(_|__)/i;
/**
 * 纯函数：把一次工具调用归类。
 *
 * 判定顺序（每一步都有理由）：
 *   1. codegraph 优先——万一某个自定义工具名两头都沾，宁可记成 codegraph
 *      （少算分母＝对既有实现更保守）；
 *   2. 媒体 / web 类直接判 other，不参与分母；
 *   3. 其余按文件探索模式匹配。
 */
export function bucketToolCall(name) {
    if (typeof name !== 'string' || name.trim() === '')
        return 'other';
    const trimmed = name.trim();
    if (CODEGRAPH_TOOL.test(trimmed))
        return 'codegraph';
    if (NON_EXPLORATORY_PATTERNS.some((pattern) => pattern.test(trimmed)))
        return 'other';
    if (FILE_TOOL_PATTERNS.some((pattern) => pattern.test(trimmed)))
        return 'file';
    return 'other';
}
export const emptyCounts = () => ({ codegraph: 0, file: 0, discovery: 0, other: 0 });
/**
 * 发现类工具名：真正的「找东西」调用，窄口径采纳率的分母。
 * 与 `FILE_TOOL_PATTERNS` 的区别是这里**排除**了 `read` / `view` / `open`。
 */
const DISCOVERY_TOOL = /^(grep|grep_search|glob|glob_search|search|search_code|code_search|find|find_files|find_by_name|list_dir|list_directory|list_files)$/i;
/**
 * 纯函数：把一次工具调用折进表里，返回新的计数（不修改入参）。
 *
 * 为什么按键为「项目根」而不是会话 id：采纳率要回答的是「**这个仓库**里模型用不用
 * codegraph」，而同一个仓库可以有很多会话（换会话、开子 agent、重启宿主）。按会话
 * 分会把数据打散成一堆都不到 10 次的小样本，没有统计意义。项目根的解析口径与
 * 托管行 cwd、注入门禁完全一致（`resolveIndexedRoot` 命中祖先索引），所以
 * 「仪表说这个项目已索引」与「提示词确实注入了」永远同步。
 */
export function foldToolCall(table, name, projectKey) {
    const bucket = bucketToolCall(name);
    const current = table.get(projectKey) ?? emptyCounts();
    const isDiscovery = typeof name === 'string' && DISCOVERY_TOOL.test(name.trim());
    const next = {
        ...current,
        [bucket]: current[bucket] + 1,
        ...(bucket === 'file' && isDiscovery ? { discovery: current.discovery + 1 } : {}),
    };
    const out = new Map(table);
    out.set(projectKey, next);
    return out;
}
export function summarizeAdoption(project, counts, indexed) {
    const exploratory = counts.codegraph + counts.file;
    const discoveryTotal = counts.codegraph + counts.discovery;
    return {
        project,
        indexed,
        codegraph: counts.codegraph,
        file: counts.file,
        discovery: counts.discovery,
        other: counts.other,
        exploratory,
        discoveryTotal,
        rate: exploratory === 0 ? undefined : counts.codegraph / exploratory,
        discoveryRate: discoveryTotal === 0 ? undefined : counts.codegraph / discoveryTotal,
    };
}
/**
 * 把采纳率拍成一句人话（诊断包用）。
 *
 * CG55：注释此前写的是「卡片与诊断包共用，避免两处文案漂移」——**不成立**：卡片在
 * 浏览器半体，import 不到宿主半体的函数，它用的是 `client-src/pure.js` 的 `adoptionText`
 * （另一份实现）。两份各自有测试，措辞已经开始分叉（空态那句就不一样）。这里是宿主侧
 * 那份，改文案时请同时看 pure.js 的 adoptionText——`test/adoption.test.ts` 里有一条
 * 用例拿同一个 summary 比对两边的**百分比**，数字口径漂了会红，但文案措辞仍需人工同步。
 */
export function describeAdoption(summary) {
    if (summary.discoveryTotal === 0 && summary.file === 0) {
        return '本次宿主运行期间该项目还没有探索类工具调用（既没用 codegraph，也没用 grep/read 这类）';
    }
    const indexedNote = summary.indexed === false ? '（该项目未索引，这个数字不代表提示词效果）' : '';
    // 窄口径是主口径：`read` 占宽口径分母的绝大多数，用宽口径会得出「codegraph 没用」
    // 的错误结论（实测 2.2% vs 28.8%，见 docs/adoption-audit.md）。
    if (summary.discoveryTotal === 0) {
        return `采纳率：还没有发现类调用（codegraph ${summary.codegraph} 次 / 读取 ${summary.file} 次）${indexedNote}`;
    }
    const percent = Math.round((summary.discoveryRate ?? 0) * 100);
    // 宽口径只在与窄口径**不同**时才值得占字符：读取数为 0 时两个口径等价，
    // 再写一遍是纯噪音（诊断包与卡片都是按行读的）。
    const broadNote = summary.file === 0 ? '' : `（宽口径含读取共 ${summary.file} 次，${Math.round((summary.rate ?? 0) * 100)}%）`;
    const otherNote = summary.other === 0 ? '' : `（另 ${summary.other} 次其它工具）`;
    return `采纳率：codegraph ${summary.codegraph} 次 / 发现类 ${summary.discovery} 次 → ${percent}%${broadNote}${otherNote}${indexedNote}`;
}
/* ------------------------------------------------------------------ *
 * MCP 服务器行托管（~/.dsh/cordis.patch.yml）
 *
 * 行形状与 @hyzyn/dsh-mcp 写出的托管区块一致（loader 侧都是
 * @deepseek-ai/dsh-mcp-client 插件实例）。优先复用 dsh-mcp 托管区块里
 * 用户自己加的 codegraph 行（只补 cwd），没有才写本插件自己的区块，
 * 避免 serverName 重名导致第二个实例加载失败。写在区块外的手工行只
 * 检测不碰。目标路径没有 .codegraph/ 时绝不改写现有 cwd（不把好配置
 * 改坏），也不凭空建行。
 *
 * 为什么不用 @hyzyn/dsh-kit 的 spliceManagedBlock：那个通用实现按「整行精确
 * 匹配」定位标记、以文本进出，而这里需要的是
 *   1) 容错匹配（历史版本 / 手改过的标记行仍要认出来，避免追加出第二个区块）；
 *   2) 保留原标记行文本（重写时 markerStart/markerEnd 原样回填）；
 *   3) 在同一次决策里同时读改「本插件区块」与「dsh-mcp 卡片区块」两个区块并做
 *      serverName 冲突判定。
 * 换成通用版会在这三点上回归，因此这里保留自己的纯函数决策矩阵（有 10 条用例
 * 覆盖）；区块的落盘仍走 kit 的 writeFileAtomic。
 * ------------------------------------------------------------------ */
const MCP_CLIENT_PACKAGE = '@deepseek-ai/dsh-mcp-client';
const MCP_ROW_ID = 'mcp-codegraph-managed';
const MCP_SERVER_NAME = 'codegraph';
const OWN_BLOCK_START = '# --- dsh-codegraph mcp managed (auto-generated; do not edit) ---';
const OWN_BLOCK_END = '# --- end dsh-codegraph mcp managed ---';
/** @hyzyn/dsh-mcp 托管区块的识别子串（与其源码的 findIndex 逻辑一致）。 */
const DSH_MCP_BLOCK_KEY = 'dsh-mcp-config managed';
const DSH_MCP_BLOCK_END_KEY = 'end dsh-mcp-config managed';
/**
 * 本实例该往**哪个** patch 文件写托管行（CG70）。
 *
 * 历史：一直写 `$DSH_HOME/cordis.patch.yml`。而那是**机器级**层——DSH 对每个 profile
 * 都加载它、且它**压过** profile 自己的层（`profile-boot`：home 层 "applies to every
 * profile, so it outranks the per-profile layer"）。于是同一台机器上开两个宿主
 * （web + desktop 是最常见的组合）时，两个插件实例抢同一份文件、互相把对方的行改掉，
 * 而且**完全静默**——表现成「我明明设了 managed，托管行却是 `insert: []`」。
 *
 * 现在优先写**本 profile 自己的层**（`profileContext.patchPath`），让设定与效果同层：
 * 每个 profile 各写各的，物理上不可能互改。
 *
 * 拿不到 `profileContext` 时回落 home 层——最小宿主 / 单测 / 老版本没有这个服务，
 * 那时行为的与改之前一致（不因为一个可选服务缺席就丢掉托管能力）。
 */
const patchPath = (ctx) => {
    // 默认参数刻意不用 `ctx`：这个函数在模块级也被调用（快照 / 诊断包），那些路径
    // 拿不到 ctx，回落 home 层是唯一合理答案。
    const context = ctx;
    try {
        const profile = context?.get?.('profileContext');
        const candidate = profile?.patchPath;
        if (typeof candidate === 'string' && candidate.trim() !== '')
            return candidate;
    }
    catch {
        /* 服务形状不符：回落 home 层 */
    }
    return join(dshHome(), 'cordis.patch.yml');
};
/**
 * CG70 的**迁移**：把 home 层里本插件的旧托管块读出来并抹掉。
 *
 * 为什么必须做：同 id 的 entry 出现在两层时，**loader 不去重、后加载者覆盖前者**
 * （实测：`--dump-config` 两条都在，实际只挂一条，home 层在后 → home 层赢）。所以只把
 * 写入点改到 profile 层、不清理旧块，结果是**旧值静默盖住新值**——比不改还糟。
 *
 * 返回 `{ text, changed }`：`changed` 为 false 时调用方**不写盘**（幂等，跑多少遍都一样）。
 * 只认本插件自己的标记，别人的块与手工行一个字节都不碰。
 */
function stripOwnBlockFromHomeLayer(ctx) {
    const home = join(dshHome(), 'cordis.patch.yml');
    // 目标就是 home 层时什么都不做：那说明 profileContext 不可用，写入点本来就在那儿
    if (patchPath(ctx) === home)
        return { changed: false };
    try {
        if (!existsSync(home))
            return { changed: false };
        const before = statSync(home);
        const text = readFileSync(home, 'utf8');
        const lines = text.split('\n');
        const start = lines.findIndex((line) => line.trim() === OWN_BLOCK_START);
        if (start === -1)
            return { changed: false };
        const end = lines.findIndex((line, index) => index > start && line.trim() === OWN_BLOCK_END);
        if (end === -1)
            return { changed: false };
        // 连标记一起删（含标记之间的一切）；块后若留下一串空行，收敛成一个换行
        const kept = [...lines.slice(0, start), ...lines.slice(end + 1)];
        while (kept.length > 0 && kept[kept.length - 1].trim() === '')
            kept.pop();
        const next = kept.length === 0 ? '\n' : kept.join('\n') + '\n';
        if (next === text)
            return { changed: false };
        // 与前一处写入同样的写前复核：别把别人正好在这一瞬写的东西抹掉
        const after = existsSync(home) ? statSync(home) : undefined;
        if (shouldRecheckPatchWrite(patchStamp(before), patchStamp(after), 0))
            return { changed: false };
        writeFileAtomic(home, next, before.mode & 0o777);
        return { changed: true };
    }
    catch (error) {
        // 迁移失败不是挂载失败：托管行仍会写进 profile 层，只是 home 层留下一条旧行。
        // 如实回报，由调用方打一行日志（卡片上也能从「两条同 id」看出来）。
        return { changed: false, error: error instanceof Error ? error.message : String(error) };
    }
}
/** codegraph 的索引目录名（与其 CLI 约定一致）。 */
const INDEX_DIR = '.codegraph';
/**
 * 索引库文件后缀：SQLite 主库 `codegraph.db`。它的附属文件是 `codegraph.db-wal`
 * 与 `codegraph.db-shm`——**不以 `.db` 结尾**，天然不会命中（旧注释写「三者都以此
 * 结尾」是错的，实测 `ls .codegraph` 可证，CG20）。按后缀而不是写死主库名匹配：
 * 索引库文件名可能随 CLI 版本变化。
 */
const INDEX_DB_SUFFIX = '.db';
/**
 * 判定项目索引，并把命中根一起带出来（CG02）。
 *
 * 两件事都不能只看「本目录有没有 `.codegraph/`」：
 *
 * 1. **向上解析**：CLI 自己从 `--path` 向上找 `.codegraph/`（`codegraph status --json
 *    -- packages/codegraph` 实测返回 `projectPath=<仓库根>`、`initialized:true`）。旧的
 *    只看本目录实现让 monorepo 子目录里的会话永远判定「未索引」：followSession 永久回落、
 *    「设为默认项目」回 400 还诱导用户在子目录里再 init 一份嵌套索引、卡片同一屏先说
 *    「已索引」又说「不是有效索引」。现在与 CLI 同口径：从 path 向上走到**git 根为止**
 *    （没有 .git 就走到文件系统根），命中第一个带索引库的 `.codegraph/` 即 indexed，
 *    根就是那个目录。monorepo 里托管行的 cwd 因此钉在**仓库根**上——CLI 从那里向上
 *    找得到，从子目录向上也找得到，两边等价，但根才是「项目」。
 * 2. **不能把家目录算成项目**：codegraph CLI 的安装目录就是 `~/.codegraph`（`current ->
 *    versions/<v>`、`bundles/`、`codegraph.lock`，没有任何 .db）。按目录存在判会把
 *    MCP 的 cwd 钉在家目录上并报告一切正常，而 `codegraph status --json -- ~` 实际
 *    返回 `initialized:false`。所以一路向上遇到第一个 `.codegraph/`（不管有没有库）
 *    就停——它是 CLI 的停止点：有库 → indexed；没库 → not-a-project。
 *
 * 读目录失败（权限等）按「此处没有」处理继续向上——宁可不动现有 cwd，也不把好配置改坏。
 */
export function locateIndex(path) {
    let current = path;
    for (;;) {
        let entries;
        try {
            entries = readdirSync(join(current, INDEX_DIR));
        }
        catch {
            entries = undefined;
        }
        if (entries !== undefined) {
            // 第一个 .codegraph/ 是 CLI 的停止点：有索引库 → 命中；没有 → 不是项目（家目录形状）
            if (entries.some((name) => name.endsWith(INDEX_DB_SUFFIX)))
                return { state: 'indexed', projectPath: current };
            return { state: 'not-a-project' };
        }
        // git 根是项目边界：根之上的索引属于另一个仓库，不该被本目录认领
        if (existsSync(join(current, '.git')))
            return { state: 'missing' };
        const parent = dirname(current);
        if (parent === current)
            return { state: 'missing' };
        current = parent;
    }
}
/** 只取状态的便捷形式（既有导出，保持签名不变）。 */
export function indexState(path) {
    return locateIndex(path).state;
}
/**
 * 命中已索引时返回项目根（可能向上跳了几级），否则 undefined。
 * 「设为默认项目」与托管行 cwd 都用根：绑定子目录会把索引钉在半山腰（CG02）。
 */
export function resolveIndexedRoot(path) {
    const found = locateIndex(path);
    return found.state === 'indexed' ? found.projectPath : undefined;
}
/** 未索引时拼进状态 note 的原因描述（点名家目录这个最常见的坑）。 */
function indexProblem(state) {
    return state === 'not-a-project'
        ? '的 .codegraph/ 里没有索引库，不是 codegraph 项目（家目录最常见：~/.codegraph 是 CLI 自身的安装目录）'
        : '及其祖先（到 git 根为止）都没有 .codegraph/ 索引';
}
function probePath(path) {
    try {
        const stat = statSync(path);
        return { path, exists: true, isDirectory: stat.isDirectory() };
    }
    catch (error) {
        const code = error.code;
        // ENOENT 是「确实没有」，与权限等错误分开——这是排查时最常要区分的一对
        return code === 'ENOENT' ? { path, exists: false } : { path, exists: false, readError: error instanceof Error ? error.message : String(error) };
    }
}
/** 目录条目名（读不到给 undefined，由调用方带出原因）。 */
function listEntries(path) {
    try {
        return readdirSync(path);
    }
    catch {
        return undefined;
    }
}
/**
 * 读文件尾部：先 stat 再定位到尾部偏移读，避免把几 MB 的 daemon 日志整个读进内存。
 * 返回原始文本（由调用方按行截断），读不到时返回 undefined。
 */
function readTail(path, maxBytes) {
    let fd;
    try {
        const size = statSync(path).size;
        const start = Math.max(0, size - maxBytes);
        const length = size - start;
        if (length <= 0)
            return '';
        const buffer = Buffer.alloc(length);
        fd = openSync(path, 'r');
        readSync(fd, buffer, 0, length, start);
        return buffer.toString('utf8');
    }
    catch {
        return undefined;
    }
    finally {
        if (fd !== undefined) {
            try {
                closeSync(fd);
            }
            catch {
                /* 关不上不阻塞诊断 */
            }
        }
    }
}
/**
 * 诊断包里摘出的补丁原文：**只摘 codegraph 相关的两个区块**，且按**键名**脱敏。
 *
 * 为什么不整份贴出来：`~/.dsh/cordis.patch.yml` 是**所有** MCP 服务器共用的文件，
 * 别家的行里可能有 `headers`（带 token）/ `env` 这类值。诊断包是要贴进 issue 或
 * 发给别人的，整份导出等于顺手把别人的凭据也发出去。
 *
 * 为什么不是「值一律替换」（第一版就是这么写的，真机跑一遍才发现）：那样会把
 * `serverName` / `cwd` / `command` / `id` 也糊成 `<redacted>`——而这几个恰恰是
 * 排查要看的东西（serverName 撞名、cwd 钉错目录、command 不在 PATH 全在这里）。
 * 改成**按白名单放行、其余一律脱敏**：白名单里的键名本身不可能承载凭据。
 *
 * 为什么保留原始行而不是 dump YAML：排查要看「有没有两个 serverName 行、标记行
 * 是否被手改过、缩进对不对」，重新 dump 会把这些痕迹洗掉。
 */
function renderPatchExcerpt(file = patchPath()) {
    const probe = probePath(file);
    if (!probe.exists)
        return ['(文件不存在)'];
    let text;
    try {
        text = readFileSync(file, 'utf8');
    }
    catch (error) {
        return ['(读不到: ' + (error instanceof Error ? error.message : String(error)) + ')'];
    }
    const lines = text.split('\n');
    const ranges = [
        { label: '本插件区块', range: findBlock(lines, 'dsh-codegraph mcp managed', 'end dsh-codegraph mcp managed') },
        { label: 'dsh-mcp 卡片区块', range: findBlock(lines, DSH_MCP_BLOCK_KEY, DSH_MCP_BLOCK_END_KEY) },
    ];
    const out = [];
    for (const { label, range } of ranges) {
        if (range === null) {
            out.push(`[${label}] 不存在`);
            continue;
        }
        out.push(`[${label}] 第 ${range.start + 1}–${range.end} 行（敏感键的值已脱敏）`);
        out.push(...redactPatchLines(lines.slice(range.start, range.end)));
    }
    return out;
}
/**
 * 放行的键名：这些值是我们排查时真正要看的，且键名本身不可能承载凭据。
 * 不在表里的键（含未来新增的）一律脱敏——**fail-closed**：宁可少看见一个值，
 * 也不能把别家服务器的 token 带进 issue。
 */
const PATCH_SAFE_KEYS = new Set([
    'id',
    'name',
    'servername',
    'transport',
    'command',
    'args',
    'cwd',
    'disabled',
    'enabled',
]);
/**
 * 键名命中这里 → 它的**整棵子树**都要脱敏（`env:` 下的每个变量、`headers:` 下的
 * 每个 header 都算）。`key` 单独列出来是因为 `apiKey` / `keyFile` 这类写法；
 * `url` 也列进去（URL 里常带 token 查询串）。
 */
const PATCH_SENSITIVE_KEY = /auth|header|token|secret|password|passwd|credential|cookie|key|env|url/i;
/** 一行的键名（`key:` / `- key:` 两种形状）；取不到时 undefined。 */
function patchLineKey(line) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#'))
        return undefined;
    const body = trimmed.startsWith('- ') ? trimmed.slice(2) : trimmed;
    const index = body.indexOf(':');
    if (index <= 0)
        return undefined;
    const key = body.slice(0, index).trim();
    return key === '' ? undefined : key;
}
/**
 * 按行脱敏，维护一个「缩进 → 是否敏感」的栈。三条规则：
 *
 *  1. **容器行**（`key:` 后面没有值）本身不判断白名单——`config:` 这种结构性键
 *     必然不在白名单里，若也按「未知即敏感」处理，整个子树会被糊掉（第一版就
 *     踩了这个：真机跑出来 `serverName` 也成了 `<redacted>`）。容器只在
 *     **键名命中敏感词**时污染整棵子树（`headers:` / `env:` / `tokens:`）。
 *  2. **叶子行**（`key: value`）走白名单：白名单键留值（`serverName` / `cwd` /
 *     `command`…），其余一律 `<redacted>`——**fail-closed**，将来新增的凭据字段
 *     默认是安全的。
 *  3. **裸序列项**（`- xxx`，没有键）在敏感子树里整条替换，否则原样（`args` 的
 *     `- serve` 要看得见）。
 */
function redactPatchLines(lines) {
    const out = [];
    /** [缩进宽度, 该子树是否敏感] */
    const stack = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed === '' || trimmed.startsWith('#')) {
            out.push('  ' + line);
            continue;
        }
        const indent = line.length - line.trimStart().length;
        // 同级或更浅 = 离开之前的子树
        while (stack.length > 0 && stack[stack.length - 1][0] >= indent)
            stack.pop();
        const parentSensitive = stack.length > 0 ? stack[stack.length - 1][1] : false;
        const isItem = trimmed.startsWith('- ');
        const key = patchLineKey(line);
        const colon = line.indexOf(':', isItem ? line.indexOf('- ') + 2 : 0);
        const hasValue = colon !== -1 && line.slice(colon + 1).trim() !== '';
        const nameSensitive = key !== undefined && PATCH_SENSITIVE_KEY.test(key);
        if (!hasValue) {
            if (key !== undefined)
                stack.push([indent, parentSensitive || nameSensitive]);
            out.push('  ' + line);
            continue;
        }
        if (key === undefined) {
            out.push(parentSensitive ? '  - <redacted>' : '  ' + line);
            continue;
        }
        const keep = !parentSensitive && !nameSensitive && PATCH_SAFE_KEYS.has(key.toLowerCase());
        out.push(keep ? '  ' + line : '  ' + line.slice(0, colon + 1) + ' <redacted>');
    }
    return out;
}
/** 进程是否还活着（EPERM 也算活着——存在但无权发信号）。 */
function processAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0)
        return false;
    try {
        process.kill(pid, 0);
        return true;
    }
    catch (error) {
        return error.code === 'EPERM';
    }
}
/**
 * 收集 daemon 线索：`~/.codegraph/daemon.pid`（全局）+ `~/.codegraph/daemons/*.json`（按项目）。
 *
 * 两个位置都要看：本机实测全局 `daemon.pid` 记着 pid 76609 而该进程已 ESRCH，同时
 * `daemons/bbb978…json` 里还有第二个实例（pid 58981，root = 本仓库）——只看一处会得出
 * 「没有 daemon」的错误结论。
 */
function collectDaemons(home) {
    const pidFile = probePath(join(home, 'daemon.pid'));
    const entries = [];
    const dir = join(home, 'daemons');
    const names = listEntries(dir);
    if (names !== undefined) {
        for (const name of names.sort()) {
            if (!name.endsWith('.json'))
                continue;
            const file = join(dir, name);
            try {
                const parsed = JSON.parse(readFileSync(file, 'utf8'));
                const pid = typeof parsed.pid === 'number' ? parsed.pid : undefined;
                entries.push({
                    file,
                    root: typeof parsed.root === 'string' ? parsed.root : undefined,
                    pid,
                    version: typeof parsed.version === 'string' ? parsed.version : undefined,
                    startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : undefined,
                    alive: pid === undefined ? undefined : processAlive(pid),
                });
            }
            catch (error) {
                entries.push({ file, error: error instanceof Error ? error.message : String(error) });
            }
        }
    }
    const tail = readTail(join(home, 'daemon.log'), DIAGNOSTIC_LOG_TAIL_BYTES);
    return {
        pidFile,
        entries,
        logTail: tail === undefined
            ? undefined
            : tail.trimEnd().split('\n').slice(-DIAGNOSTIC_LOG_TAIL_LINES),
    };
}
/**
 * 把 daemon 线索拍成纯文本（人读 + 贴 issue 用）。
 * 刻意不「美化」成一句话：排查者需要的是 pid / root / 存活与否的原文。
 */
function renderDaemons(home) {
    const info = collectDaemons(home);
    const lines = [`daemon.pid: ${info.pidFile.exists ? '存在' : '不存在'}`];
    if (info.pidFile.readError !== undefined)
        lines.push(`  ⚠ 读不到: ${info.pidFile.readError}`);
    if (info.pidFile.exists) {
        try {
            const parsed = JSON.parse(readFileSync(info.pidFile.path, 'utf8'));
            const pid = typeof parsed.pid === 'number' ? parsed.pid : undefined;
            lines.push(`  pid=${String(parsed.pid)} version=${String(parsed.version)} socketPath=${String(parsed.socketPath)}`);
            if (pid !== undefined)
                lines.push(`  pid ${pid} 现在${processAlive(pid) ? '存活' : '已不存在（ESRCH）——登记是陈旧的，坏锁常与此有关'}`);
        }
        catch (error) {
            lines.push(`  ⚠ 解析失败: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    if (info.entries.length === 0) {
        lines.push('daemons/: 没有登记项（或目录不存在）');
    }
    else {
        lines.push(`daemons/: ${info.entries.length} 个登记项`);
        for (const entry of info.entries) {
            if (entry.error !== undefined) {
                lines.push(`  - ${entry.file}: ⚠ ${entry.error}`);
                continue;
            }
            lines.push(`  - root=${entry.root ?? '(未记)'} pid=${entry.pid ?? '(未记)'} version=${entry.version ?? '(未记)'}`
                + (entry.alive === true ? ' · pid 存活' : entry.alive === false ? ' · pid 已不存在' : ''));
        }
    }
    if (info.logTail !== undefined) {
        lines.push(`daemon.log 尾 ${info.logTail.length} 行：`);
        for (const line of info.logTail)
            lines.push('  ' + line);
    }
    return lines;
}
/**
 * js-yaml 方言：!!js 类型与 schema 都取自 kit（`jsYamlSchema` 即
 * `JSON_SCHEMA.extend(JsExprType)`）。js-yaml 全仓锁在同一版本，kit 与本包解析到
 * 同一个实例，schema 与 Type 不会跨副本；dsh-app-boot / dsh-mcp / loader 侧方言
 * 一致，含 `!!js` 表达式的行 load → dump 无损往返。
 */
const YAML_SCHEMA = jsYamlSchema;
/**
 * 纯函数：区块**外**是否有手工写的 codegraph 行；有则返回它（含 id / cwd / disabled）。
 *
 * 抽出来是因为两个调用点需要同一个判定，而它们时机不同：
 *   1. `syncManagedMcpRow` 里——有手工行就整个跳过托管（再写会 serverName 撞名）；
 *   2. P0 的模式裁决——手写全局行与 per-agent 挂载同名，会让没有索引的 agent 继承到
 *      「全局 cwd 的项目」，所以此时必须退回 managed。
 *
 * 拆成两份实现必然漂移：判定规则里有「区块外」这个容易写错的边界（区块内的行是
 * 本插件与 MCP 卡片自己的，不算手工行）。
 */
function detectExternalCodegraphRow(lines) {
    const ownRange = findBlock(lines, 'dsh-codegraph mcp managed', 'end dsh-codegraph mcp managed');
    const mcpRange = findBlock(lines, DSH_MCP_BLOCK_KEY, DSH_MCP_BLOCK_END_KEY);
    const outsideLines = lines.filter((_, index) => {
        const inOwn = ownRange !== null && index >= ownRange.start && index < ownRange.end;
        const inMcp = mcpRange !== null && index >= mcpRange.start && index < mcpRange.end;
        return !inOwn && !inMcp;
    });
    try {
        const parsed = yaml.load(outsideLines.join('\n'), { schema: YAML_SCHEMA });
        if (!Array.isArray(parsed))
            return null;
        for (const entry of parsed) {
            if (typeof entry !== 'object' || entry === null)
                continue;
            const inserted = entry.insert;
            if (!Array.isArray(inserted))
                continue;
            const found = inserted.find((row) => typeof row === 'object' && row !== null && isCodegraphServerRow(row));
            if (found !== undefined)
                return found;
        }
    }
    catch {
        /* 区块外内容解析失败（如含其它 patch 操作形状）：按无手工行处理 */
    }
    return null;
}
/**
 * 读 home 补丁文本并判断有没有区块外手工 codegraph 行（供 P0 模式裁决用，只读不写）。
 * 文件不存在 / 读不动时按「没有」处理——那种情况下托管还没建立，谈不上冲突。
 */
function hasExternalCodegraphRow(patchFile) {
    try {
        if (!existsSync(patchFile))
            return false;
        return detectExternalCodegraphRow(readFileSync(patchFile, 'utf8').split('\n')) !== null;
    }
    catch {
        return false;
    }
}
function findBlock(lines, startKey, endKey) {
    // CG19：不能用裸 includes——本插件结束标记行（`# --- end dsh-codegraph mcp managed
    // ---`）同样包含开始关键子 `dsh-codegraph mcp managed`。开始标记先被删、只剩结束
    // 标记时，旧行为把结束标记当块头，解析不出行就走「新建」分支再追加完整区块，
    // 文件里留下一对错配的孤儿标记。开始行必须含 startKey 且**不含** endKey。
    const start = lines.findIndex((line) => line.includes(startKey) && !line.includes(endKey));
    if (start === -1)
        return null;
    const end = lines.findIndex((line, index) => index > start && line.includes(endKey));
    return {
        start,
        end: end === -1 ? start + 1 : end + 1,
        markerStart: lines[start],
        markerEnd: end === -1 ? '' : lines[end],
    };
}
function parseBlockRows(lines, range) {
    const bodyEnd = range.end === range.start + 1 && range.markerEnd === '' ? range.start + 1 : range.end - 1;
    const block = lines.slice(range.start + 1, bodyEnd).join('\n');
    if (block.trim() === '' || block.split('\n').every((line) => line.trim() === '' || line.trim().startsWith('#')))
        return { rows: [] };
    try {
        const parsed = yaml.load(block, { schema: YAML_SCHEMA });
        if (!Array.isArray(parsed))
            return { rows: [], error: '区块体不是 YAML 数组' };
        const rows = [];
        for (const entry of parsed) {
            if (typeof entry !== 'object' || entry === null)
                continue;
            const inserted = entry.insert;
            // CG03：`insert` 不是数组的条目（如 `- id: x` + `config:` 的 override 形状）是
            // loader 的合法输入，不是错误——它们只是不由本插件管理，原样留在文件里。
            if (!Array.isArray(inserted))
                continue;
            for (const row of inserted) {
                if (typeof row === 'object' && row !== null && !Array.isArray(row))
                    rows.push(row);
            }
        }
        return { rows };
    }
    catch (error) {
        return { rows: [], error: 'YAML 解析失败: ' + (error instanceof Error ? error.message : String(error)) };
    }
}
/**
 * 区块体渲染：有行时逐条 `insert`，**没有行时写出空占位 `- insert: []`**。
 *
 * 空占位是**已知空态**，不是写坏的文件：per-agent 生效时托管行被挂起（`suspendGlobal`），
 * 没有已索引的默认项目时也写不出真行——这两种情况下区块里本来就只能是一条空 insert。
 * 它必须保持**合法的 YAML 顶层数组**（`- insert: []`），不能退化成 0 字节或纯注释：
 * 宿主 `loadOptionalPatches` 要求顶层是数组，CG67 的现场就是「空根被摘掉后写出纯注释，
 * 宿主下次启动 exit=1」。
 *
 * 所以这里刻意保留这一行，而不是把它当异常删掉；「为什么是空的 / 下一步做什么」由状态
 * DTO（`describeMcpToolState`）对外说清，不让用户从文件内容去猜。
 */
function renderBlockBody(rows) {
    if (rows.length === 0)
        return '- insert: []\n';
    const patches = rows.map((row) => ({ insert: [row] }));
    return yaml.dump(patches, { schema: YAML_SCHEMA, lineWidth: -1, noRefs: true });
}
/**
 * 文件主行尾是不是 CRLF。
 *
 * 调用方按 `\n` 切行，所以 CRLF 文件里每行末尾留着一个 `\r`。重写区块时必须沿用
 * 这个行尾：否则在同一份文件里会写出「标记行 CRLF + 块体 LF」的混合行尾——YAML
 * 照样能解析、二次同步也幂等，但在编辑器与 git 里整块显示成改动（Windows 上手工
 * 编辑过 cordis.patch.yml 就会踩到）。空行不计票，避免结尾换行左右判定。
 */
function usesCarriageReturn(lines) {
    let crlf = 0;
    let lf = 0;
    for (const line of lines) {
        if (line === '')
            continue;
        if (line.endsWith('\r'))
            crlf += 1;
        else
            lf += 1;
    }
    return crlf > lf;
}
/**
 * 区块整体（含标记行）切成行数组。
 *
 * `trailingBlank` 只在区块被追加/正好落在文件末尾时才为 true：join('\n') 之后需要一个
 * 结尾空行保住文件末尾换行。替换已有区块时不能补——区块后面本来就有行，再补一个空行会
 * 让每次首次重写都凭空多出一行（旧实现恒定补，实测重写后文件多一个空行）。
 */
function renderBlockLines(range, rows, carriageReturn, trailingBlank) {
    // 标记行沿用原文（可能带 \r），先剥掉再统一按目标行尾补，避免写出 `\r\r`
    const markerStart = (range?.markerStart ?? OWN_BLOCK_START).replace(/\r$/, '');
    const markerEnd = (range?.markerEnd ?? OWN_BLOCK_END).replace(/\r$/, '');
    const bodyLines = renderBlockBody(rows).split('\n');
    if (bodyLines[bodyLines.length - 1] === '')
        bodyLines.pop();
    // 空串是「文件结尾的换行」占位，不加行尾；markerEnd 为空串时（自愈缺结束标记的
    // 区块）同样不能加成一行孤立的 \r
    const suffix = carriageReturn ? '\r' : '';
    const withEol = (line) => (line === '' ? '' : line + suffix);
    const block = [withEol(markerStart), ...bodyLines.map(withEol), withEol(markerEnd)];
    return trailingBlank ? [...block, ''] : block;
}
/**
 * 是不是「会被 codegraph 占用 serverName 的行」（CG18）。
 *
 * 只按 `config.serverName` 判定：dsh-mcp-client 的实例冲突就是按 serverName 算的
 * （同名两个实例抢同一套 `mcp__codegraph__*` 工具名，第二个加载必失败）。旧的实现
 * 还要求 `name` 精确等于 `@deepseek-ai/dsh-mcp-client`——换了包名的 codegraph 行
 * （改名 fork / 未来换发布渠道）就检不出冲突，插件照写自己的托管行，两个实例在
 * loader 里撞名。
 */
function isCodegraphServerRow(row) {
    return row.config?.serverName === MCP_SERVER_NAME;
}
/**
 * 定点改写区块里 codegraph 行的 `cwd`，返回行编辑列表；定位不到时返回 null（CG03）。
 *
 * 为什么不做整块重写：dsh-mcp 托管区块是**别人的**区块——里面除了 codegraph 行，
 * 还有用户其它的 MCP 服务器行、loader 合法的 override 条目（`- id: x` + `config:`）
 * 和注释。旧的「解析出 rows → yaml.dump 整块重写」只保留 insert 为数组的行，上面
 * 这些全在一次「只是改了下 cwd」的同步里静默蒸发。这里改成文本手术：定位
 * `serverName: codegraph` 所在的行条目，只替换它的 `cwd:` 行（或就地补一行），
 * 区块里其余字节一律不动。
 *
 * 定位规则：从 serverName 行向**上下两个方向**找 `cwd:`，它必须与 serverName
 * **同缩进**（config 映射的兄弟键；更深层的是别的映射的键，比如 env 子映射里恰好
 * 叫 cwd 的变量，不能误伤）；缩进变小即离开本行条目，所以不会跨进相邻的行。
 * 上下都扫是 CG31 的教训：`cwd:` 写在 `serverName:` **之前**（YAML 键序自由）时，
 * 只向下扫会找不到、在 serverName 后面补出第二个 `cwd:`——js-yaml 对重复映射键
 * 直接抛错，整份 cordis.patch.yml 拒载。行尾的 \r 原样保留（编辑不改变所在文件的行尾）。
 *
 * flow style 的单行条目（`config: { serverName: codegraph, … }`）定位不到，返回
 * null，调用方退回整块重写——那个形状下手写内容通常就一行，损失有限。
 */
function locateCwdEdits(lines, range, targetCwd) {
    return locateRowKeyEdits(lines, range, 'cwd', targetCwd);
}
/**
 * 定点改写 codegraph 行里某个**标量键**（`cwd` / `disabled`，P0 的挂起用它），
 * 返回行编辑列表；定位不到 codegraph 行时返回 null。
 *
 * 取 `cwd` 与 `disabled` 共用同一个定位器，是因为两者的定位规则完全一致、而且**都容易
 * 写错**：都要在同一条目内、与 `serverName` 同缩进处找键，都要处理「键写在 serverName
 * 之前」（YAML 键序自由）与「键还不存在则就地补一行」。拆成两份等于把这两处细节各写
 * 一遍，日后只修一处就会留下一个只在某个键上发作的 bug。
 */
function locateRowKeyEdits(lines, range, key, value) {
    const hit = findRowKeyLine(lines, range, key);
    if (hit === null)
        return null;
    const { serverNameIndex, indent, keyIndex } = hit;
    // 单个标量走 yaml.dump：路径里有特殊字符时它会自己加引号，别手拼
    const scalar = yaml.dump(value, { schema: YAML_SCHEMA, lineWidth: -1, noRefs: true }).replace(/\n$/, '');
    const eol = lines[serverNameIndex].endsWith('\r') ? '\r' : '';
    if (keyIndex !== -1) {
        const line = lines[keyIndex].replace(/\r$/, '');
        const prefix = new RegExp('^(\\s*' + key + ':\\s*).*$').exec(line)?.[1] ?? ' '.repeat(indent) + key + ': ';
        return [{ index: keyIndex, text: prefix + scalar + eol }];
    }
    // 该行还没有这个键：插在 serverName 行后面（同层级），YAML 映射键顺序自由
    return [{ index: serverNameIndex, text: ' '.repeat(indent) + key + ': ' + scalar + eol, insertAfter: true }];
}
/** 字符级注释起点：YAML 里 `#` 前要有空白（否则是标量的一部分，如 `a#b`）。 */
function commentStartOf(line) {
    for (let index = 1; index < line.length; index++) {
        if (line[index] === '#' && /\s/.test(line[index - 1]))
            return index;
    }
    return -1;
}
/**
 * 在区块里定位 codegraph 行的 `serverName` 与某个同缩进键（cwd / disabled）。
 *
 * 缩进规则是这里唯一的硬约束：从 `serverName` 行向**上下两个方向**找，键必须与
 * `serverName` **同缩进**（config 映射的兄弟键；更深层的是别的映射的键，比如 env 子映射里
 * 恰好叫 cwd 的变量，不能误伤）；缩进变小即离开本行条目，所以不会跨进相邻的行。
 * 上下都扫是 CG31 的教训：键写在 `serverName` **之前**（YAML 键序自由）时，只向下扫会
 * 找不到、在 serverName 后面补出第二个同名键——js-yaml 对重复映射键直接抛错，
 * 整份 cordis.patch.yml 拒载。
 */
function findRowKeyLine(lines, range, key) {
    const bodyEnd = range.end === range.start + 1 && range.markerEnd === '' ? range.start + 1 : range.end - 1;
    const serverNamePattern = /^\s*serverName:\s*(['"]?)codegraph\1\s*(?:#.*)?$/;
    let serverNameIndex = -1;
    for (let index = range.start + 1; index < bodyEnd; index++) {
        if (serverNamePattern.test(lines[index].replace(/\r$/, ''))) {
            serverNameIndex = index;
            break;
        }
    }
    if (serverNameIndex === -1)
        return null;
    const serverLine = lines[serverNameIndex].replace(/\r$/, '');
    const indent = serverLine.length - serverLine.trimStart().length;
    const keyPattern = new RegExp('^\\s*' + key + ':\\s*');
    const scanKey = (from, to, step) => {
        for (let index = from; step === 1 ? index < to : index > to; index += step) {
            const line = lines[index].replace(/\r$/, '');
            if (line.trim() === '' || line.trim().startsWith('#'))
                continue;
            const lineIndent = line.length - line.trimStart().length;
            if (lineIndent < indent)
                return -1;
            if (lineIndent !== indent)
                continue;
            if (keyPattern.test(line))
                return index;
        }
        return -1;
    };
    const upIndex = scanKey(serverNameIndex - 1, range.start, -1);
    const keyIndex = upIndex !== -1 ? upIndex : scanKey(serverNameIndex + 1, bodyEnd, 1);
    return { serverNameIndex, indent, keyIndex };
}
/**
 * P0 挂起标记：写在 `disabled:` 行尾的注释里。
 *
 * 为什么需要它：`disabled: true` 有两个可能来源——本插件为了 per-agent 互斥挂起的，
 * 或者**用户自己**用 MCP 卡片停用的。两者必须区分：切回 managed 时只能恢复前者，
 * 否则插件会把用户显式停用的服务器偷偷打开。
 *
 * 用注释而不是新增 YAML 键：注释对 `dsh-mcp-client` 的 Config schema 零影响
 * （schemastery 的联合类型遇到多余的键是风险），且行手术本来就按行改写、天然保留注释。
 */
const SUSPEND_MARKER = 'dsh-codegraph: suspended';
const SUSPEND_MARKER_PATTERN = /dsh-codegraph:\s*suspended/;
/** 该键的标量是不是 true（容忍引号；大小写不敏感）。 */
const isTrueScalar = (text) => /^['"]?true['"]?$/i.test(text.trim());
/**
 * 读取一条 codegraph 行里的 `disabled` 现状。
 *
 * `absent`（没有这个键）与 `disabled: false` 对 loader 是同一件事（都不停用），但**恢复**
 * 时要区别对待：我们只把「自己加过的」还原，用户原本没写这个键时不该凭空多出一行。
 */
function readDisabledState(lines, range) {
    const hit = findRowKeyLine(lines, range, 'disabled');
    if (hit === null)
        return null;
    if (hit.keyIndex === -1)
        return { present: false, disabled: false, ours: false };
    const line = lines[hit.keyIndex].replace(/\r$/, '');
    const cut = commentStartOf(line);
    const comment = cut === -1 ? '' : line.slice(cut);
    const scalar = cut === -1 ? line : line.slice(0, cut);
    return {
        present: true,
        disabled: isTrueScalar(scalar.replace(/^\s*disabled:\s*/, '')),
        ours: SUSPEND_MARKER_PATTERN.test(comment),
    };
}
/**
 * 生成「挂起 / 恢复」codegraph 行的行编辑（P0）。
 *
 * 只有本插件加过标记的行才恢复；用户自己停用的行原样不动（见 {@link SUSPEND_MARKER}）。
 * 已经是目标状态时返回空数组（无变化 → 不写盘）。
 */
function locateSuspendEdits(lines, range, suspend) {
    const hit = findRowKeyLine(lines, range, 'disabled');
    if (hit === null)
        return [];
    const state = readDisabledState(lines, range);
    /* v8 ignore next -- findRowKeyLine 命中时 readDisabledState 必然也命中 */
    if (state === null)
        return [];
    const eol = lines[hit.serverNameIndex].endsWith('\r') ? '\r' : '';
    const pad = ' '.repeat(hit.indent);
    if (suspend) {
        // 已停用就够了——不管是谁停用的，全局都不会再注册，无需再改（尤其不该抢用户的注释）
        if (state.disabled)
            return [];
        const text = pad + 'disabled: true  # ' + SUSPEND_MARKER + eol;
        return [hit.keyIndex === -1
                ? { index: hit.serverNameIndex, text, insertAfter: true }
                : { index: hit.keyIndex, text }];
    }
    // 恢复：只认自己的标记
    if (!state.ours)
        return [];
    return [{ index: hit.keyIndex, text: pad + 'disabled: false' + eol }];
}
/**
 * 纯函数：在 home 补丁文本（按 \n 切成的行数组）上执行一次托管行同步。
 * 无变化时返回原数组引用（changed=false）。文件不存在时传入 ['']。
 */
export function syncManagedMcpRow(lines, decision) {
    const state = indexState(decision.targetCwd);
    const indexed = state === 'indexed';
    const dryRun = decision.dryRun === true;
    /** 摘空根之前的样子：早退分支（解析失败 / 手工行）一律原样返回它，绝不顺手改盘。 */
    const originalLines = lines;
    // CG67：`[]` 是**完整**的 YAML 文档（flow 序列根）。往它后面追加块序列会让整份
    // cordis.patch.yml 非法——宿主启动时 `parsePatchList` 直接抛，插件整层起不来；
    // 热路径则被 HMR 的 catch 吞成一条 warn，卡片上完全看不见。所以先把空根摘掉，
    // 之后照常走「追加 / 替换」逻辑（摘完就是普通的「无区块」形状）。
    // 这也让**已经写坏的**文件下一次写入就自愈：根被摘掉、区块被就地替换。
    const rootStripped = stripEmptyFlowSequenceRootLines(lines);
    lines = rootStripped.lines;
    const strippedRoot = rootStripped.changed;
    const carriageReturn = usesCarriageReturn(lines);
    const ownRange = findBlock(lines, 'dsh-codegraph mcp managed', 'end dsh-codegraph mcp managed');
    const mcpRange = findBlock(lines, DSH_MCP_BLOCK_KEY, DSH_MCP_BLOCK_END_KEY);
    const ownParsed = ownRange ? parseBlockRows(lines, ownRange) : { rows: [] };
    const mcpParsed = mcpRange ? parseBlockRows(lines, mcpRange) : { rows: [] };
    const ownRows = ownParsed.rows;
    const mcpRows = mcpParsed.rows;
    // CG06：区块在、但读不动 ≠ 没有区块。硬着头皮走「新建」分支会在文件尾追加第二个
    // 区块，serverName 撞名后 codegraph MCP 整体加载失败（dsh-mcp-client 的第二个
    // 实例 apply() 直接抛 `serverName "codegraph" is already in use`，而 findBlock
    // 只认第一个匹配，永远自愈不了）。这里宁可不动，把原因报给卡片。
    const parseError = ownParsed.error ?? mcpParsed.error;
    if (parseError !== undefined) {
        return {
            lines: originalLines,
            changed: false,
            status: {
                mode: 'none',
                indexed,
                indexState: state,
                note: 'cordis.patch.yml 里的托管区块解析失败（' + parseError + '）；已跳过自动托管以免写出重复的 serverName 行，请手工修复或删除该区块',
            },
        };
    }
    // 区块外手工行：只检测不碰（再写托管行会与它 serverName 撞名，第二个实例必失败）。
    const handWritten = detectExternalCodegraphRow(lines);
    if (handWritten !== null) {
        return {
            lines: originalLines,
            changed: false,
            status: withCwdHealth({
                mode: 'external',
                id: typeof handWritten.id === 'string' ? handWritten.id : undefined,
                cwd: typeof handWritten.config?.cwd === 'string' ? handWritten.config.cwd : undefined,
                disabled: handWritten.disabled === true,
                indexed,
                indexState: state,
                note: '检测到区块外手工配置的 codegraph MCP 行，跳过托管（避免 serverName 冲突）',
            }),
        };
    }
    const replacements = [];
    /** dryRun 下本该落盘、但被压住的改动（只写进 note，不写盘）。 */
    let pendingNote;
    let status;
    const mcpRow = mcpRows.find((row) => isCodegraphServerRow(row));
    if (mcpRow !== undefined && mcpRange) {
        if (decision.suspendGlobal) {
            // P0：per-agent 生效 → 挂起全局行。**不删**：这是 MCP 卡片里用户可见的行，
            // 删掉就丢了用户的注释与字段；disabled:true 让 loader 跳过它
            // （`cordis-plugin-loader:391`），切回 managed 时按标记还原。
            if (!dryRun) {
                const edits = locateSuspendEdits(lines, mcpRange, true);
                if (edits.length > 0)
                    replacements.push({ kind: 'lines', range: mcpRange, edits });
            }
            // 挂起期间不再对齐 cwd：那个字段此刻不生效，写它只是白改文件 + 触发热加载。
            const suspended = readDisabledState(lines, mcpRange)?.disabled === true;
            status = {
                mode: 'dsh-mcp',
                id: typeof mcpRow.id === 'string' ? mcpRow.id : undefined,
                cwd: typeof mcpRow.config?.cwd === 'string' ? mcpRow.config.cwd : undefined,
                disabled: dryRun ? suspended : true,
                indexed,
                indexState: state,
                note: suspended || dryRun
                    ? 'per-agent 模式生效：全局 codegraph 行已挂起（disabled: true）；切回 managed 会自动恢复'
                    : 'per-agent 模式生效：即将挂起全局 codegraph 行（disabled: true），切回 managed 会自动恢复',
            };
        }
        else {
            // 切回 managed：先把上次挂起的行还原（只认本插件写下的标记——用户自己停用的
            // 服务器不该被插件悄悄打开）
            if (!dryRun) {
                const restore = locateSuspendEdits(lines, mcpRange, false);
                if (restore.length > 0)
                    replacements.push({ kind: 'lines', range: mcpRange, edits: restore });
            }
            // 复用 MCP 卡片区块里的行：只对齐 cwd，其余字段（含 disabled）保持用户配置。
            if (decision.manageEnabled && indexed && mcpRow.config?.cwd !== decision.targetCwd) {
                if (dryRun) {
                    pendingNote = 'cwd 与默认项目不一致，下次同步会对齐';
                }
                else {
                    // status 里报的是**对齐后**的 cwd；行对象是解析产物，改它不影响文件内容
                    mcpRow.config = { ...mcpRow.config, cwd: decision.targetCwd };
                    const edits = locateCwdEdits(lines, mcpRange, decision.targetCwd);
                    if (edits !== null) {
                        replacements.push({ kind: 'lines', range: mcpRange, edits });
                    }
                    else {
                        // flow style 等定位不到行的形状：退回整块重写（区块里的注释 / override 会
                        // 丢，但这个形状下内容通常就一行；放任 cwd 过期比丢注释更糟）
                        replacements.push({ kind: 'block', range: mcpRange, text: renderBlockLines(mcpRange, mcpRows, carriageReturn, mcpRange.end >= lines.length) });
                    }
                }
            }
            // 本插件区块若还残留重复行则让位删除（防 serverName 冲突）。
            if (ownRange && ownRows.some((row) => isCodegraphServerRow(row))) {
                replacements.push({ kind: 'block', range: ownRange, text: renderBlockLines(ownRange, ownRows.filter((row) => !isCodegraphServerRow(row)), carriageReturn, ownRange.end >= lines.length) });
            }
            status = {
                mode: 'dsh-mcp',
                id: typeof mcpRow.id === 'string' ? mcpRow.id : undefined,
                cwd: typeof mcpRow.config?.cwd === 'string' ? mcpRow.config.cwd : undefined,
                disabled: mcpRow.disabled === true,
                indexed,
                indexState: state,
                ...(pendingNote !== undefined
                    ? { note: pendingNote }
                    : decision.manageEnabled && indexed
                        ? {}
                        : { note: decision.manageEnabled ? `目标路径${indexProblem(state)}，保持现有配置` : 'MCP 联动已关闭，保持现有配置' }),
            };
        }
    }
    else {
        const ownRowIndex = ownRows.findIndex((row) => isCodegraphServerRow(row));
        if (decision.suspendGlobal) {
            // per-agent 生效：本插件自己的行直接**删掉**而不是挂起。它是自动生成的，
            // 没有用户内容可保；而挂起会留下一个 `disabled: true` 的自有行——切回
            // managed 时若标记被破坏，全局 MCP 就再也不注册了（那种坑极难诊断）。
            if (ownRowIndex !== -1 && ownRange) {
                if (!dryRun) {
                    replacements.push({ kind: 'block', range: ownRange, text: renderBlockLines(ownRange, ownRows.filter((row) => !isCodegraphServerRow(row)), carriageReturn, ownRange.end >= lines.length) });
                }
                status = { mode: 'none', indexed, indexState: state, note: 'per-agent 模式生效：已撤销本插件托管行（切回 managed 会自动重新托管）' };
            }
            else {
                status = { mode: 'none', indexed, indexState: state, note: 'per-agent 模式生效：全局托管行未启用' };
            }
        }
        else if (!decision.manageEnabled) {
            if (ownRowIndex !== -1 && ownRange) {
                replacements.push({ kind: 'block', range: ownRange, text: renderBlockLines(ownRange, ownRows.filter((row) => !isCodegraphServerRow(row)), carriageReturn, ownRange.end >= lines.length) });
                status = { mode: 'none', indexed, indexState: state, note: 'MCP 联动已关闭，已撤销本插件托管行' };
            }
            else {
                status = { mode: 'none', indexed, indexState: state, note: 'MCP 联动已关闭' };
            }
        }
        else if (ownRowIndex !== -1 && ownRange) {
            const row = ownRows[ownRowIndex];
            if (indexed && row.config?.cwd !== decision.targetCwd) {
                if (dryRun) {
                    pendingNote = 'cwd 与默认项目不一致，下次同步会对齐';
                }
                else {
                    row.config = { ...row.config, cwd: decision.targetCwd };
                    // 本插件区块虽然是自动生成的，但 cwd 对齐是最高频的写路径（每次切会话 /
                    // 改设置都会走到）——同样走定点手术，别把用户在区块里留的注释顺手抹掉。
                    const edits = locateCwdEdits(lines, ownRange, decision.targetCwd);
                    if (edits !== null) {
                        replacements.push({ kind: 'lines', range: ownRange, edits });
                    }
                    else {
                        replacements.push({ kind: 'block', range: ownRange, text: renderBlockLines(ownRange, ownRows, carriageReturn, ownRange.end >= lines.length) });
                    }
                }
            }
            status = {
                mode: 'own',
                id: typeof row.id === 'string' ? row.id : undefined,
                cwd: typeof row.config?.cwd === 'string' ? row.config.cwd : undefined,
                disabled: row.disabled === true,
                indexed,
                indexState: state,
                ...(pendingNote !== undefined
                    ? { note: pendingNote }
                    : indexed
                        ? {}
                        : { note: `目标路径${indexProblem(state)}，保持现有配置` }),
            };
        }
        else if (ownRange) {
            // CG06 的另一半：区块在、但里面没有 codegraph 行（被手清过）→ 把行**插进这个
            // 区块**，绝不追加第二个区块——两个区块用同一对标记，findBlock 永远只认第一个，
            // 第二个是永远不生效的死行。插入走行编辑：区块里已有的注释 / override 条目不动。
            const row = {
                id: MCP_ROW_ID,
                name: MCP_CLIENT_PACKAGE,
                config: {
                    serverName: MCP_SERVER_NAME,
                    transport: 'stdio',
                    command: decision.command,
                    args: ['serve', '--mcp'],
                    cwd: decision.targetCwd,
                },
            };
            if (!indexed) {
                status = { mode: 'none', indexed, indexState: state, note: `默认路径${indexProblem(state)}，未托管；把默认项目切到已索引目录即可自动挂载` };
            }
            else if (dryRun) {
                status = { mode: 'none', indexed, indexState: state, note: '本插件区块里还没有托管行（下次同步会写入）' };
            }
            else {
                /*
                 * CG71：插入前先清掉上一步挂起留下的空占位 `- insert: []`（及其后的空行）。
                 *
                 * 这条分支的历史：它只做「插入新行」，从不清理区块体——而挂起分支
                 * （`renderBlockBody([])`）留下的正是 `- insert: []` 这个占位。于是
                 * per-agent → managed 一个来回，区块里就多一条空 insert：
                 *
                 *     - insert: []
                 *
                 *     - insert:            ← 新插进来的真行
                 *         - id: mcp-codegraph-managed
                 *
                 * 功能不受影响（空 insert 是合法的空操作、loader 也照常挂真行），但文件
                 * **回不到原样**，而且这是「用户点一下卡片就会产生」的脏写。占位不累积
                 * （再挂起时挂起分支整块重写会清掉），所以严重度低——但它不该存在。
                 *
                 * 只删**瘦身到完全等价的空 occupation**：区块体内 `trim() === '- insert: []'`
                 * 的行，加上紧随其后的空行。用户手写的注释 / override 一律不动（本分支刻意
                 * 保留「定点手术」的初衷，不整块重写——那会抹掉区块内的注释）。
                 */
                /*
                 * CG71：先算出「清理占位之后」区块体的真实内容，再整块重写。
                 *
                 * 为什么不用行编辑：占位的删除会让后续行号前移，而插入点算的是原文件位置，
                 * 两者混在一个 replacement 里必然错位（实测把行插到了结束标记之外）。拆成两个
                 * replacement 也一样——它们共享同一个 `range.start`，谁先应用由排序决定，
                 * 结果不稳定。整块重写没有这个问题，且能**保留区块内的其它行**（下面只滤掉
                 * 占位行与紧随的空行，用户的注释 / override 原样带回来）。
                 */
                const rawBody = lines.slice(ownRange.start + 1, ownRange.end - 1);
                // 占位行本身直接滤掉
                const withoutPlaceholder = rawBody.filter((line) => line.trim() !== '- insert: []');
                /*
                 * 占位后面那个空行也收掉——但**只在区块体里没有别的内容时**才连带收空行：
                 * 若用户手写了注释 / 其它 override，那些空行可能是他有意留的分段，不替他做主。
                 * （真机上看到的形态就是「占位行 + 一个空行」，只剩这两行时整段清空即可。）
                 */
                const placeholderOnly = withoutPlaceholder.every((line) => line.trim() === '');
                const keptBody = placeholderOnly ? [] : withoutPlaceholder;
                const suffix = carriageReturn ? '\r' : '';
                const rowLines = renderBlockBody([row]).split('\n').filter((line, index, all) => !(index === all.length - 1 && line === ''));
                const markerStart = ownRange.markerStart.replace(/\r$/, '');
                const markerEnd = ownRange.markerEnd.replace(/\r$/, '');
                const withEol = (line) => (line === '' ? '' : line + suffix);
                replacements.push({
                    kind: 'block',
                    range: ownRange,
                    text: [
                        withEol(markerStart),
                        ...keptBody,
                        ...rowLines.map(withEol),
                        withEol(markerEnd),
                        ...(ownRange.end >= lines.length ? [''] : []),
                    ],
                });
                status = { mode: 'own', id: MCP_ROW_ID, cwd: decision.targetCwd, indexed, indexState: state, note: '已自动托管 codegraph MCP 服务器' };
            }
        }
        else if (indexed && dryRun) {
            status = { mode: 'none', indexed, indexState: state, note: '文件中还没有托管行（下次同步会写入）' };
        }
        else if (indexed) {
            const row = {
                id: MCP_ROW_ID,
                name: MCP_CLIENT_PACKAGE,
                config: {
                    serverName: MCP_SERVER_NAME,
                    transport: 'stdio',
                    command: decision.command,
                    args: ['serve', '--mcp'],
                    cwd: decision.targetCwd,
                },
            };
            replacements.push({ kind: 'block', range: { start: lines.length, end: lines.length, markerStart: OWN_BLOCK_START, markerEnd: OWN_BLOCK_END }, text: renderBlockLines(null, [row], carriageReturn, true) });
            status = { mode: 'own', id: MCP_ROW_ID, cwd: decision.targetCwd, indexed, indexState: state, note: '已自动托管 codegraph MCP 服务器' };
        }
        else {
            status = { mode: 'none', indexed, indexState: state, note: `默认路径${indexProblem(state)}，未托管；把默认项目切到已索引目录即可自动挂载` };
        }
    }
    // CG12：托管行现有 cwd 是否还落在盘上（项目被删 / uninit 后坏行长期留着——
    // 没有 fs.watch，至少让卡片每次刷新都看得见）。
    const outcome = applyReplacements(lines, replacements, dryRun, status, originalLines);
    /*
     * CG67：只摘空根、没有别的改动时也要算「有变化」，否则坏根永远等不到写盘。
     *
     * CG72：但「摘完还有条目」才算修好。`[]` 本身是**合法**文档（空列表根）——当文件里
     * 除它以外没有任何顶层条目（只剩注释 / 空行）时，摘掉它得到的是「纯注释」文件，
     * 对宿主同样非法（`parsePatchList` 要求顶层数组），而且这是**首启即写坏**：
     *
     *   全新 profile 的模板是「三行注释 + `[]`」；首次同步时若默认项目未索引（没有可写
     *   区块）→ 摘根后什么都不剩 → 写盘 → 下次启动 `failed to parse patches` 直接退出。
     *
     * 所以只在「自己真有东西可写」时才声明变化；否则把原数组原样返回（文档承诺的
     * 「无变化时返回原数组引用」），`[]` 保持不动即可。
     */
    const strippedHasEntry = lines.some((line) => {
        const trimmed = line.trim();
        return trimmed !== '' && !trimmed.startsWith('#');
    });
    const repaired = !dryRun && strippedRoot && !outcome.changed && strippedHasEntry;
    // 没内容可写时连「摘过根的行数组」都不该外泄：那会被当成修好后的内容写出去。
    const discarded = strippedRoot && !outcome.changed && !repaired;
    return {
        ...outcome,
        lines: discarded ? originalLines : outcome.lines,
        changed: repaired || outcome.changed,
        status: withCwdHealth(outcome.status),
    };
}
/** 给 status 补上 cwdExists（cwd 缺省时不加字段；探测失败按 false 处理）。 */
function withCwdHealth(status) {
    if (typeof status.cwd !== 'string' || status.cwd === '')
        return status;
    try {
        return { ...status, cwdExists: existsSync(status.cwd) };
    }
    catch {
        return { ...status, cwdExists: false };
    }
}
/**
 * 把 replacements 摊到行数组上（dryRun / 无改动时原样返回）。行号从文件尾往前应用。
 *
 * `original` 是摘空根**之前**的行数组（CG67）：dryRun 是只读快照，必须返回调用方
 * 传进来的原文，不能把「摘掉空根后的样子」当成盘上现状——否则卡片会对一份仍然非法
 * 的文件报「已托管」。
 */
function applyReplacements(lines, replacements, dryRun, status, original = lines) {
    // dryRun 是只读快照：即使某条分支漏了判断，也绝不返回改动过的行
    if (dryRun)
        return { lines: original, changed: false, status };
    if (replacements.length === 0)
        return { lines, changed: false, status };
    const next = [...lines];
    /*
     * CG71：同一个 `range.start` 上可能有多条 replacement（清理占位 + 插入新行）。
     * 排序必须**稳定**，且组内也要按行号从大到小——否则「删除先于插入」会让插入点错位
     * （实测把整块内容打乱并挪到结束标记之外）。这里按组内最大编辑行号二次排序。
     */
    const maxEditIndex = (r) => r.kind === 'lines' && r.edits.length > 0 ? Math.max(...r.edits.map((e) => e.index)) : -1;
    const ordered = [...replacements].sort((a, b) => b.range.start - a.range.start || maxEditIndex(b) - maxEditIndex(a));
    for (const replacement of ordered) {
        if (replacement.kind === 'block') {
            next.splice(replacement.range.start, replacement.range.end - replacement.range.start, ...replacement.text);
        }
        else {
            /*
             * 编辑按行号**从大到小**应用（CG71）：`remove` 会改变数组长度，若从小到大删，
             * 后续编辑的行号就全部错位了。插入 / 覆写不受此影响，但统一排序能保证两者混用
             * 时也正确。
             */
            for (const edit of [...replacement.edits].sort((a, b) => b.index - a.index)) {
                if (edit.remove === true) {
                    next.splice(edit.index, 1);
                }
                else if (edit.insertAfter === true) {
                    // text 可能是一整段（多行）——按行拆开再一次性插入，别当成单行文本塞进去
                    next.splice(edit.index + 1, 0, ...(edit.text.includes('\n') ? edit.text.split('\n') : [edit.text]));
                }
                else {
                    next[edit.index] = edit.text;
                }
            }
        }
    }
    return { lines: next, changed: true, status };
}
/**
 * 托管行实际使用的 cwd：跟随开启且会话目录是有效索引时用它，否则用绑定路径。
 *
 * 「有效索引」这个判定（而不是「目录存在」）是关键：家目录里有 codegraph CLI 自己的
 * `~/.codegraph` 安装目录，按目录存在判会把托管行 cwd 钉在一个没有索引的目录上。
 *
 * 命中后用的是 **locateIndex 找到的根**（CG02）：会话 cwd 在 monorepo 子目录里时，
 * 索引在仓库根——把 cwd 钉在根上，CLI 从根向上找得到、从子目录向上也找得到，
 * 但「项目」是根；钉在子目录上等于把索引钉在半山腰。
 */
function effectiveProjectPath(runtime) {
    const current = runtime?.current;
    if (current === undefined)
        return process.cwd();
    const sessionPath = runtime?.sessionPath;
    if (current.follow && typeof sessionPath === 'string' && sessionPath !== '') {
        const root = resolveIndexedRoot(sessionPath);
        if (root !== undefined)
            return root;
    }
    // 绑定路径同样向上解析：显式绑定的若是已索引仓库的子目录，托管行也应对齐根
    return resolveIndexedRoot(current.defaultPath) ?? current.defaultPath;
}
/** 写前复核的重读上限（与 dsh-mcp 的语义一致：避免活锁）。 */
const PATCH_RECHECK_LIMIT = 3;
/**
 * 补丁文件的「盖章」：mtime+size；文件不存在时是 `'absent'`。
 *
 * **`'absent'` 是一个可比较的值**，不是「没有值」——这正是 CG47 的关键：
 * 复核必须能看出「原本不存在、现在被创建了」这一向。
 */
function patchStamp(stat) {
    return stat ? stat.mtimeMs + ':' + stat.size : 'absent';
}
/**
 * 纯函数（CG04 / CG47）：写盘前是否该重读重做。
 *
 * 被别的进程写过就重读重做（≤{@link PATCH_RECHECK_LIMIT} 次，之后强写以免活锁）。
 *
 * **两个方向的比较都必须成立**：
 *   - 存在 → 被改 / 被删：一直有的；
 *   - **不存在 → 被创建**：CG47 修的就是这一向。原先条件是
 *     `before !== undefined && stamp(after) !== stamp(before)`，前半个守卫把
 *     「首次运行（补丁还没建）时另一个进程恰好创建了它」短路掉了——那正是 CG04
 *     要治的「交叠即丢行」，只是漏在文件从无到有这一侧。而 `patchStamp` 特意为
 *     「不存在」准备了 `'absent'`，说明本意就是要双向比较，那个守卫与它自相矛盾。
 *
 * 抽成纯函数是为了能直接测：真机上「恰好并发创建」极难复现，但**判定逻辑**可以穷举。
 */
export function shouldRecheckPatchWrite(beforeStamp, afterStamp, attempt) {
    return beforeStamp !== afterStamp && attempt < PATCH_RECHECK_LIMIT;
}
/** 读 home 补丁 → 纯函数同步 → 有变化才原子写回（同目录 tmp + rename，走 kit）。 */
function syncMcpRowOnDisk(decision, patchFile) {
    try {
        for (let attempt = 0;; attempt++) {
            const existed = existsSync(patchFile);
            const before = existed ? statSync(patchFile) : undefined;
            const mode = before ? (before.mode & 0o777) : 0o600;
            const text = before ? readFileSync(patchFile, 'utf8') : '';
            const outcome = syncManagedMcpRow(text.split('\n'), decision);
            if (!outcome.changed)
                return { changed: false, status: outcome.status };
            // CG04 + CG47：写前复核（盖章 mtime+size → 读 → 算 → 复核）。dsh-mcp 对这个文件做了
            // 同样的保护——它写前复核的是我们，我们却是裸 read→splice→rename，双方交叠时
            // 我们会整块覆盖它刚写的行（表现是 MCP 服务器莫名消失）。被写过就重读重做，
            // 判定见 shouldRecheckPatchWrite（含「不存在 → 被创建」那一向）。
            const after = existsSync(patchFile) ? statSync(patchFile) : undefined;
            if (shouldRecheckPatchWrite(patchStamp(before), patchStamp(after), attempt))
                continue;
            // 沿用原文件权限（新文件 0600）。writeFileAtomic 内部的 writeFileSync 只会在
            // 创建临时文件时用这个 mode，umask 只会进一步收紧、不会放宽，所以写回后的
            // 权限不会比写之前更松。
            writeFileAtomic(patchFile, outcome.lines.join('\n'), mode);
            return { changed: true, status: outcome.status };
        }
    }
    catch (error) {
        // CG13：这个函数跑在挂载路径上（settings effect / 兜底 effect 的第一次 sync），
        // 以前任何一次抛错（比如 ~/.dsh 不存在、权限收紧）都会让整个插件起不来。
        // 显式报错并把原因带进状态（卡片可见），路由 / 探测 / 提示词不受影响。
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[dsh-codegraph] 读写 ${patchFile} 失败：${message}`);
        return {
            changed: false,
            status: { mode: 'none', indexed: false, indexState: 'missing', note: '读写 cordis.patch.yml 失败：' + message },
        };
    }
}
/* ------------------------------------------------------------------ *
 * 工具函数
 * ------------------------------------------------------------------ */
/**
 * 本插件统一的 JSON body 读取：上限 512KB（kit 默认 1MB，这里显式收紧）。
 * 准入门（kit.admitRoute：本机回环围栏 ∪ 非本机宿主鉴权）/ writeJson 直接用 kit 的共享实现。
 */
const readBody = (req) => readJsonBody(req, MAX_JSON_BODY_BYTES);
function queryString(url) {
    try {
        return new URL(url ?? '/', 'http://localhost').searchParams;
    }
    catch {
        return new URLSearchParams();
    }
}
/**
 * 超时限定的规范化：正整数原样；**0 表示不限时**（CG23——旧实现把 0 和垃圾值一起
 * 静默回落到默认，用户写 `cliTimeoutMs: 0` 想表达「不限」，得到的却是 60s 且无提示）；
 * 负数 / 小数 / NaN / Infinity / 非数字回落默认值。
 *
 * CG58：以前只判 `>= 0`，于是 `cliTimeoutMs: 0.5` 会被原样收下——setTimeout 把它当
 * 1ms，每一次 CLI 调用都立刻超时，而报错只会说「超时，请调大 cliTimeoutMs」，用户
 * 看着自己写的 0.5 完全不明白。毫秒级配置本来就只该是整数。
 */
function timeoutOr(value, fallback) {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : fallback;
}
/**
 * 纯函数：把插件配置规范化成 CLI 调用参数。
 * `command` 去空白后为空则回落 `codegraph`；超时只认非负有限数（0 = 不限时）；
 * `indexForce` 只认严格的 `true`（避免 `"false"` 之类的字符串被当成真）。
 */
export function resolveCliConfig(config) {
    return {
        command: config?.command?.trim() || 'codegraph',
        cliTimeoutMs: timeoutOr(config?.cliTimeoutMs, DEFAULT_CLI_TIMEOUT_MS),
        indexTimeoutMs: timeoutOr(config?.indexTimeoutMs, DEFAULT_INDEX_TIMEOUT_MS),
        indexForce: config?.indexForce === true,
    };
}
/**
 * `codegraph sync` 参数。`--` 之后的路径位在 commander 里按位置参数解析，
 * 因此路径带 `-` 开头也安全。
 */
export function syncArgs(cwd) {
    return ['sync', '--', cwd];
}
/**
 * `codegraph index` 参数。`--force` 必须排在 `--` 之前（`--` 之后一律按位置参数
 * 处理）；顶层 help 把它藏起来了，但 `codegraph index --help` 里在。
 */
export function indexArgs(cwd, force) {
    return force ? ['index', '--force', '--', cwd] : ['index', '--', cwd];
}
/**
 * `codegraph unlock` 参数：清掉挡住索引的陈旧锁文件。
 *
 * CLI 语义（1.6.0 实测）：没有锁时 exit 0 + "No stale lock files found"，有锁时删除
 * `codegraph.lock` 一类产物。**幂等**，所以卡片可以放心地把它当成一个普通按钮。
 */
export function unlockArgs(cwd) {
    return ['unlock', '--', cwd];
}
/**
 * `codegraph files` 参数（P2）。只读：列索引里的文件结构。
 * `--json` 走结构化输出，卡片按行渲染；`--filter` / `--pattern` / `--max-depth`
 * 都是 CLI 自带的旋钮，透传即可（不替用户做取舍）。
 */
export function filesArgs(cwd, options = {}) {
    const args = ['files', '--json', '--path', cwd];
    if (options.filter !== undefined && options.filter !== '')
        args.push('--filter', options.filter);
    if (options.pattern !== undefined && options.pattern !== '')
        args.push('--pattern', options.pattern);
    if (options.maxDepth !== undefined)
        args.push('--max-depth', String(options.maxDepth));
    return args;
}
/**
 * 弱边阈值：`instance-method` / `exact-match` 的置信度 ≤0.7 表示这条边是索引**按名字猜**出来的。
 *
 * 判据来自 codegraph 1.6.0 的 `resolution/name-matcher.js`（`matchMethodCall` 的降级阶梯），
 * 以及本机 60k 节点索引上的实际分布：
 *
 * | resolvedBy / confidence | 来历 | 弱边 |
 * | --- | --- | --- |
 * | `instance-method` 0.9、`qualified-name` 0.85/0.95、`import` 0.9/0.95、`exact-match` 0.9 | 按接收者类型/导入精确解析，方法真的在仓库里 | 否 |
 * | `instance-method` 0.8 | 接收者首字母大写当类名 | 否（保守放行） |
 * | `instance-method` 0.65 | 全仓同名方法打分，接收者与类名词重叠 ≥2 分就绑 | **是** |
 * | `instance-method` 0.7 | 全仓只有这一个同名方法，直接绑、不验证 | **是** |
 * | `exact-match` 0.7 / 0.4 | 接收者被抽取端丢掉，只剩裸名满仓匹配 | **是** |
 * | `fuzzy` 0.5 | 模糊匹配 | **是** |
 * | 无 `confidence` | 结构边：接口→实现、`implements`、`imports`、合成边 | 否（砍掉它图当场就断） |
 * | `framework` 0.7 | 按框架约定推导，误报形态与按名打分不同 | 否（收紧它属于另一件事） |
 */
const WEAK_CONFIDENCE_MAX = 0.7;
/**
 * 这条索引边是不是「按名字猜」的（弱边）。
 *
 * 用途：需要区分「精确解析出来的依赖」与「索引兜底猜出来的同名绑定」时用（例如
 * 反向依赖/影响面的可信度标注）。判据只读 `edges.metadata` 里的 `confidence` /
 * `resolvedBy`，随索引版本走、不需要维护方法名表——实测按名字表判两头都不准：
 * 漏掉 `selectOne`，又误伤 0.9 精确解析的同名调用。
 *
 * 解析不出来（老索引没这字段、JSON 坏了）一律当**强边**：宁可漏标，也不能把真依赖
 * 说成猜的——那会让用户白白去核对一次。
 */
export function isWeakEdge(metadata) {
    if (typeof metadata !== 'string' || metadata === '')
        return false;
    let parsed;
    try {
        parsed = JSON.parse(metadata);
    }
    catch {
        return false;
    }
    if (parsed === null || typeof parsed !== 'object')
        return false;
    const record = parsed;
    const confidence = typeof record.confidence === 'number' ? record.confidence : undefined;
    // 没有 confidence 的是结构边（接口→实现等）：它们是图能连起来的前提，不是猜测
    if (confidence === undefined)
        return false;
    const resolvedBy = typeof record.resolvedBy === 'string' ? record.resolvedBy : '';
    if (resolvedBy === 'fuzzy')
        return true;
    return (resolvedBy === 'instance-method' || resolvedBy === 'exact-match') && confidence <= WEAK_CONFIDENCE_MAX;
}
/**
 * `codegraph context` 参数（P2）：为一个任务话题组装上下文（相关符号 + 关系 + 代码块）。
 * 与 `explore` 的区别是它面向「一个任务」而不是「一个区域」。
 */
export function contextArgs(cwd, task, options = {}) {
    const args = ['context', '--path', cwd];
    if (options.maxNodes !== undefined)
        args.push('--max-nodes', String(options.maxNodes));
    return [...args, '--', task];
}
/**
 * `codegraph explore` 参数（P2）：旗舰子命令，与 MCP 的 `codegraph_explore` 同输出。
 * 卡片补它是因为**模型**那条路走 MCP、而人在卡片上此前够不着同一个能力。
 */
export function exploreArgs(cwd, query, options = {}) {
    const args = ['explore', '--path', cwd];
    if (options.maxFiles !== undefined)
        args.push('--max-files', String(options.maxFiles));
    return [...args, '--', query];
}
/**
 * `codegraph uninit` 参数（P2）：删除 `.codegraph/`，是本插件第二个往用户项目里**写**
 * 的动作（第一个是 init，方向相反）。
 *
 * **必须带 `-f`**：实测不带 `-f` 时 CLI 会问 `Continue? (y/N)`，运行器没有 TTY、读到
 * EOF 就**中止且不删除**（安全但无效）。所以确认这一步由卡片负责（两步确认），
 * CLI 侧一律 `-f`。
 */
export function uninitArgs(cwd) {
    return ['uninit', '-f', '--', cwd];
}
/**
 * 读 `status --json` 输出里的过期信号（宿主侧版本）。
 *
 * 为什么要在宿主侧也实现一遍：卡片那侧（`client-src/pure.js` 的 `staleReasons`）只负责
 * **显示**，而自动重建要在宿主里**决策**。两处必须同口径，否则会出现「卡片说还没过期、
 * 宿主偷偷重建」或者反过来。判定刻意保持极简：只看 CLI 自己给的字段。
 *
 * 实测（1.6.0）：`sync` 对「提取器版本落后」这类过期**返回 "Already up to date" 且
 * 不清除信号**——所以过期只能靠 `index` 重建修，不能靠 sync。这正是本函数存在的理由。
 */
export function staleReasonsFromStatus(status) {
    if (status === null || typeof status !== 'object')
        return [];
    const record = status;
    const meta = (record.index !== null && typeof record.index === 'object' ? record.index : {});
    const reasons = [];
    if (record.reindexRecommended === true || meta.reindexRecommended === true) {
        reasons.push('CLI 建议重建索引（reindexRecommended）');
    }
    const builtWith = meta.builtWithVersion ?? record.builtWithVersion;
    if (typeof builtWith === 'string' && builtWith !== ''
        && typeof record.version === 'string' && builtWith !== record.version) {
        reasons.push(`索引由 CLI ${builtWith} 构建，当前 CLI 是 ${record.version}`);
    }
    const builtExtraction = meta.builtWithExtractionVersion ?? record.builtWithExtractionVersion;
    const currentExtraction = meta.currentExtractionVersion ?? record.currentExtractionVersion;
    if (typeof builtExtraction === 'number' && typeof currentExtraction === 'number'
        && builtExtraction < currentExtraction) {
        reasons.push(`索引的提取器版本 ${builtExtraction} 已落后于当前的 ${currentExtraction}`);
    }
    if (record.worktreeMismatch === true || meta.worktreeMismatch === true) {
        reasons.push('索引与当前 worktree 不匹配');
    }
    return reasons;
}
/**
 * `codegraph init` 参数——在项目里建 `.codegraph/` 并建好首次索引。
 *
 * **刻意不带 `-y`**：那个「Non-interactive: skip every prompt」旗标是 CLI **1.6.0 才有**的，
 * 1.5.0（README 的实测基线，也是不少用户装着的版本）会直接
 * `error: unknown option '-y'` ——无条件带上它，等于把 init 按钮在旧版 CLI 上做废。
 *
 * 而不带它**也不会挂起**：我们的运行器永远是管道、没有 TTY，两个版本实测都自己取默认值跑完：
 *   - 1.5.0（macOS，`codegraph init -- <tmp>`）→ `Done`，建出 `.codegraph/{codegraph.db,.gitignore}`；
 *   - 1.6.0（Windows，`init -- <tmp>`，stdin 开着但不喂任何东西）→ `exited-ok`，同样建好索引。
 * 万一将来某版在无 TTY 下也坚持提问，失败形状是**超时并点名 `indexTimeoutMs`**——看得见，
 * 不会静默卡死。
 *
 * **也不带 `-f`**：CLI 用它兜住「家目录 / 文件系统根」这类误伤，插件不该替用户绕过——
 * 真要强制是用户自己在终端里的事。
 *
 * 与 `index` 的关系（真机实测，别被 help 文案误导）：`index --help` 写着「same result as a
 * fresh init」，但那说的是「全量重建的结果等同于刚 init 完」，**不是**「index 会替你初始化」：
 * 对没有 `.codegraph/` 的目录，`codegraph index` 直接报
 * `CodeGraph not initialized in <path>` + `Run "codegraph init" first`。所以「建立索引」在
 * 未初始化项目上必须走 init，这也是本插件此前唯一还得让用户回终端的一步。
 */
export function initArgs(cwd) {
    return ['init', '--', cwd];
}
/* ------------------------------------------------------------------ *
 * CLI 调用（全平台统一的 spawn 运行器）
 *
 * npm / pnpm / 独立安装器给的 CLI 在 Windows 上往往只有 `.cmd` shim，没有真正的
 * `.exe`（codegraph 就是如此）。`spawn` 默认 `shell: false` 时既不匹配 `.cmd`，
 * Node 又因 CVE-2024-27980 加固拒绝执行它——于是 Windows 上每一次调用都固定失败成
 * `spawn codegraph ENOENT`，卡片整块不可用。转义规则与 `%COMSPEC% /d /s /c` 的
 * 启动方式在 `@hyzyn/dsh-kit` 的 windows-shim（`@hyzyn/dsh-mcp` 的「连接测试」踩的
 * 是同一个坑），本包保留四个同名导出，别让既有消费者断掉。
 *
 * 为什么**两个平台**都走 spawn + 自管超时，而不是 POSIX 继续用 execFile（CG05）：
 *   - execFile 的 timeout 只发一次 SIGTERM，CLI 忽略它就永久挂起；而 POSIX 上
 *     kit 的 killProcessTree 原先是 no-op，等于没有任何兜底——10 分钟的 index
 *     谁也杀不掉；
 *   - 关掉标签页 / 点「取消」时（res close / POST /cancel）必须有人去收进程树，
 *     execFile 没有这个挂点。
 * 统一后：POSIX 用 detached: true 让 CLI 当进程组长（kill(-pid) 整树收杀的前提），
 * 超时与取消都走「SIGTERM → KILL_GRACE_MS → SIGKILL」的升级链；两条平台的失败
 * 形状经 settleCliRun 归一，cliErrorMessage 的判定（timedOut）对两者一致。
 * ------------------------------------------------------------------ */
export { escapeArgument, escapeCommand, taskkillArgs, windowsCommandLine } from '@hyzyn/dsh-kit';
/** SIGTERM 之后给 CLI 的清理宽限（删锁文件 / flush 输出）；仍不退就整组 SIGKILL。 */
const KILL_GRACE_MS = 3_000;
/**
 * 一次 CLI 调用的超时错误。`timedOut` 是给 cliErrorMessage 的**显式**标记
 * （CG22：以前靠 killed/signal 反推，任何带信号的死法——包括被 OOM 杀掉——都会被
 * 报成「超时」，把排障引向 cliTimeoutMs）。killed/signal 保留只是兼容旧断言。
 */
function timeoutError(command, timeoutMs) {
    const error = new Error(`Command failed: ${command} (timeout after ${timeoutMs}ms)`);
    error.killed = true;
    error.signal = 'SIGTERM';
    error.timedOut = true;
    return error;
}
/**
 * 收尾判定（纯函数，便于覆盖「超时与 close 竞态」）。
 *
 * 为什么必须显式带 `timedOut`：超时时我们先置标志再收进程树，而被杀的子进程会先
 * 触发 `close`——不认这个标志的话，close 分支会抢先以「Command failed: …」结案，
 * `cliErrorMessage` 就认不出超时，卡片报的错也不会点名 `cliTimeoutMs` /
 * `indexTimeoutMs`（Windows CI 上实测到的就是这个）。反过来，**非**超时的信号死亡
 * （被用户 / OOM 杀掉）不会进这个分支，卡片也就不会谎报「超时」。
 */
export function settleCliRun(input) {
    if (input.timedOut)
        return { ok: false, error: timeoutError(input.command, input.timeoutMs) };
    if (input.code === 0)
        return { ok: true, stdout: input.stdout };
    return { ok: false, error: new Error(`Command failed: ${input.command} ${input.args.join(' ')}\n${input.stderr}`) };
}
/**
 * spawn + 自管超时/取消的执行器（全平台唯一路径，CG05）。
 *
 * POSIX 上 `detached: true` 让 CLI 成为进程组长：kit 的 killProcessTree 对 -pid 发
 * 信号时才能连它拉起的子孙（daemon 预热等）一起收；Windows 分支经 cmd.exe
 * （portableSpawnPlan 决定），taskkill /T 本就收整树。stdout 上限按 MAX_BUFFER 卡，
 * 超限杀树报错。cmd.exe 的报错按控制台代码页解码（两个流各持一个容错解码器）。
 */
function runViaSpawn(command, args, cwd, timeoutMs, cancel) {
    return new Promise((resolve, reject) => {
        /*
         * 中和被测仓库 `.git/config` 里的「命令执行」配置（2026-10-19 外部测评 issue #13 第 5 条）。
         *
         * 直接执行者是上游 CLI 里的 `git ls-files` / `git diff`；而 `.git/config` 是**仓库内容**
         * 的一部分（压缩包、共享目录、别人给的目录都能带），它有两处能在 `git status` 这类
         * 「看起来只读」的操作里执行命令：
         *
         *   - `core.fsmonitor`：git 会把它当**程序**调用；
         *   - `core.hooksPath`：指向别处的 hooks 目录，`post-index-change` 之类照跑。
         *
         * 本插件连「查看状态」这种只读按钮都会起 CLI，所以用户点一下就可能触发。用
         * `GIT_CONFIG_COUNT` 把这两项在**子进程环境**里覆盖成空值（git ≥ 2.31 支持该机制；
         * 更老的 git 忽略这些变量，行为与改动前一致，不会更糟）。
         *
         * 为什么只覆盖这两项、不覆盖 `filter.<driver>.clean`：那个键的名字由 `.gitattributes`
         * 决定，事先不知道要覆盖哪个；要收它得让上游 CLI 配合（或用不触发过滤器的读法）。
         * 这一层的射程到此为止，边界写进 README 的安全段。
         */
        const gitNeutralizers = {
            GIT_CONFIG_COUNT: '2',
            GIT_CONFIG_KEY_0: 'core.fsmonitor',
            GIT_CONFIG_VALUE_0: '',
            GIT_CONFIG_KEY_1: 'core.hooksPath',
            GIT_CONFIG_VALUE_1: '/dev/null',
        };
        const child = spawnPortable(command, args, {
            cwd,
            windowsHide: true,
            detached: true,
            // 用户环境照旧继承（CLI 需要 PATH / HOME / 代理等），只在上面的两项 git 配置上覆盖
            env: { ...process.env, ...gitNeutralizers },
        });
        let stdout = '';
        let stderr = '';
        /**
         * stdout 已收的**字节数**（CG60）。
         *
         * 为什么单独记：判定上限时用的是 `chunk.length`（Buffer 的字节数），而 `stdout.length`
         * 是 JS 字符串的**字符**数——中文 / emoji 一个字节能占 3–4 个字节，混着加会让上限
         * 系统性偏松（最多放到 4 倍）。MAX_BUFFER 是给「CLI 输出失控」兜底的护栏，护栏本身
         * 不该有 4 倍的误差。
         */
        let stdoutBytes = 0;
        /** stderr 已收的字节数（同一口径，CG60）。 */
        let stderrBytes = 0;
        let settled = false;
        let timedOut = false;
        // cmd.exe 自己的报错（`'codegraph' 不是内部或外部命令…`）按**控制台代码页**写管道，
        // 中文系统是 CP936；直接 `chunk.toString()` 会把它解成乱码。两条流各持一个解码器：
        // CLI 的 stdout 是 UTF-8、cmd.exe 的 stderr 是 OEM，互不影响。
        const stdoutDecoder = createOutputDecoder();
        const stderrDecoder = createOutputDecoder();
        const drainDecoders = () => {
            stdout += stdoutDecoder.flush();
            stderr += stderrDecoder.flush();
        };
        /** SIGTERM 后留一个清理窗口，仍不走就整组 SIGKILL（不加宽限的 SIGKILL 会留下 codegraph.lock）。 */
        const terminate = () => {
            // 本运行器经 spawnPortable({ detached: true }) 启动、子进程是组长——group: true
            // 才能连子孙一起收；非 detached 的消费者（如 dsh-mcp 的连接测试）保持默认单杀（CG36）
            void killProcessTree(child.pid, 'SIGTERM', { group: true }).finally(() => {
                const escalation = setTimeout(() => {
                    void killProcessTree(child.pid, 'SIGKILL', { group: true });
                }, KILL_GRACE_MS);
                // 补刀计时器不为结束中的调用拖住宿主退出
                escalation.unref?.();
            });
        };
        const finish = (outcome) => {
            if (settled)
                return;
            settled = true;
            if (timer !== undefined)
                clearTimeout(timer);
            cancel?.removeEventListener('abort', onAbort);
            if (outcome.ok)
                resolve(outcome.stdout);
            else
                reject(outcome.error);
        };
        const settle = (code) => {
            drainDecoders();
            return settleCliRun({ command, args, timeoutMs, timedOut, code, stdout, stderr });
        };
        const onAbort = () => {
            if (settled)
                return;
            terminate();
            const error = new Error('codegraph 命令已取消');
            error.cancelled = true;
            finish({ ok: false, error });
        };
        cancel?.addEventListener('abort', onAbort, { once: true });
        // timeoutMs 为 0 表示不限时（CG23）：不设计时器
        const timer = timeoutMs > 0
            ? setTimeout(() => {
                // 先置标志、再连进程树一起收：被杀的子进程会先触发 close，标志不到位就会被
                // close 分支抢先结案，超时形状丢失
                timedOut = true;
                terminate();
                finish(settle(null));
            }, timeoutMs)
            : undefined;
        child.stdout?.on('data', (chunk) => {
            if (settled)
                return;
            // 字节数判定（CG60）：不能拿字符串长度与 Buffer 长度相加
            stdoutBytes += chunk.length;
            if (stdoutBytes > MAX_BUFFER) {
                terminate();
                finish({ ok: false, error: new Error(`stdout maxBuffer exceeded (${MAX_BUFFER} bytes)`) });
                return;
            }
            stdout += stdoutDecoder.decode(chunk);
        });
        child.stderr?.on('data', (chunk) => {
            if (settled)
                return;
            // stderr 不参与结果、只用于报错文案，所以不做杀进程，只停止累积（同样按字节计）
            if (stderrBytes < MAX_BUFFER) {
                stderrBytes += chunk.length;
                stderr += stderrDecoder.decode(chunk);
            }
        });
        child.on('error', (error) => finish({ ok: false, error }));
        child.on('close', (code) => finish(settle(code)));
    });
}
/**
 * 运行 codegraph CLI，返回 stdout；失败时抛错。
 *
 * `cancel` 可选：路由把「请求断连（res close 且未写完）/ POST /cancel」转成 AbortSignal
 * 传进来（CG05/CG30）——关掉标签页不该留下 10 分钟跑不完的 index。
 */
async function runCodegraph(command, args, cwd, timeoutMs, cancel) {
    return runViaSpawn(command, args, cwd, timeoutMs, cancel);
}
/** 探测失败原因保留多长：够放下一整条 cmd.exe 报错，又不至于让路由响应无限大。 */
const CLI_PROBE_ERROR_MAX = 600;
/**
 * 探测 CLI 是否真的可执行（`<command> --version`）。
 *
 * 只用于 systemPrompt 门禁：`command` 指向的 CLI 不存在时，不该向模型宣告
 * 「本机已安装 Codegraph 插件 / 可以用 codegraph 工具」——那是让模型去撞必然
 * 失败的调用。确定性失败（ENOENT / 非零退出 / cmd.exe 报错）按不可用处理，且
 * 不影响卡片的其它功能（路由会把真实报错显示出来）。
 *
 * 超时**不**在此判死（CG65）：启动争抢能把空闲 200ms 的命令拖过任何单次超时
 * （外部 issue 实测），超时只说明「这次没探明白」——结果带 `inconclusive: true`
 * 回去，由调用方按重试梯子补探。
 *
 * 但**为什么失败**必须带出去：报告里那次排障之所以要翻注册表、比对进程环境，
 * 就是因为卡片只说「探测不到」，而 `spawn codegraph ENOENT` 这句话被打进黑洞。
 */
async function probeCli(command, timeoutMs = CLI_PROBE_TIMEOUT_MS) {
    const at = Date.now();
    try {
        await runCodegraph(command, ['--version'], process.cwd(), timeoutMs);
        return { ok: true, at };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const timedOut = error?.timedOut === true;
        return timedOut
            ? { ok: false, error: message.slice(0, CLI_PROBE_ERROR_MAX), at, inconclusive: true }
            : { ok: false, error: message.slice(0, CLI_PROBE_ERROR_MAX), at };
    }
}
/**
 * 把 CLI 调用的错误翻成卡片上看得懂的文案。
 *
 * 超时用运行器置的 **timedOut 标记**判定（CG22）：以前按 killed/signal 反推——任何
 * 带信号的死法（CLI 被 OOM 杀掉、被用户杀掉）都会被报成「超时」，把排障引向
 * cliTimeoutMs / indexTimeoutMs。取消（res close / /cancel）单独一句，别让用户
 * 以为是失败。
 */
function cliErrorMessage(error, timeoutMs, timeoutHint) {
    const failure = error;
    if (failure?.cancelled === true)
        return 'codegraph 命令已取消';
    if (failure?.timedOut === true)
        return `codegraph 命令超时（>${timeoutMs}ms）：可用插件配置 ${timeoutHint} 调大`;
    return error instanceof Error ? error.message : String(error);
}
function tryParseJson(text) {
    try {
        return JSON.parse(text);
    }
    catch {
        return undefined;
    }
}
/**
 * 有界登记表：容量固定，避免长期运行无限增长。
 *
 * 200 而不是 50：宿主「工作区」会整列并进来（实测一个 profile 就有 38 个），
 * 50 条时工作区+会话一挤，最近没打开过的项目会被淘汰出列表、看起来像「凭空消失」。
 */
const REGISTRY_LIMIT = 200;
/**
 * 项目注册表的落盘位置（PS1「项目汇总」）。
 *
 * 放在 `<DSH_HOME>/storages/` 而不是插件自己的目录：宿主已经把「跨会话留存的小数据」
 * 收在这里，且跟着 `DSH_HOME` 走——用户整体迁移数据目录时这份清单一起搬，不用再补一份
 * 迁移逻辑。落盘的意义是「凡是用过 codegraph 的项目都还在列表里」：原来的内存实现
 * 宿主一重启就清空，用户每次开机都要重新把项目点一遍。
 */
function projectsStorePath() {
    return join(dshHome(), 'storages', 'codegraph-projects.json');
}
/**
 * `note()` 是高频调用（`/status`、`/follow`、`/projects` 每次都记），落盘做防抖：
 * {@link SAVE_DEBOUNCE_MS} 内的多次登记合成一次写，避免只读路由带上连续的同步 IO。
 */
const SAVE_DEBOUNCE_MS = 500;
/**
 * CG56：保护当前路径仍是调用方的契约。两条列表路由都由 syncProjects 把当前路径放在
 * 同一批候选的最前面，不靠逐条 note 的时间戳决定取舍（同一毫秒可能登记几百条）。
 */
function projectKey(path) {
    const absolute = resolve(path);
    return resolveIndexedRoot(absolute) ?? absolute;
}
/**
 * 解析落盘里的一条 AI 描述。形状不符（旧版本没有它 / 手改坏了）一律返回 undefined——
 * 描述是锦上添花的数据，不能让一份坏记录连累整个注册表加载。
 */
function parseProjectSummary(raw) {
    if (typeof raw !== 'object' || raw === null)
        return undefined;
    const source = raw;
    if (typeof source.text !== 'string' || source.text.trim() === '')
        return undefined;
    const basis = (typeof source.basis === 'object' && source.basis !== null ? source.basis : {});
    const origin = source.source;
    return {
        text: source.text.trim(),
        at: typeof source.at === 'number' && Number.isFinite(source.at) ? source.at : Date.now(),
        model: typeof source.model === 'string' ? source.model : 'unknown',
        basis: {
            fileCount: typeof basis.fileCount === 'number' ? basis.fileCount : 0,
            lastIndexed: typeof basis.lastIndexed === 'string' ? basis.lastIndexed : '',
        },
        // 旧记录没有这个字段：一律当自动生成，自动校准会照常刷新它。
        source: origin === 'manual' ? 'manual' : 'ai',
    };
}
/** 顶层构建文件：用来判断每个子系统是什么技术栈（只认常见名，不做全盘扫描）。 */
const MANIFEST_FILES = new Set([
    'package.json', 'tsconfig.json', 'CMakeLists.txt', 'Makefile', 'meson.build',
    'pom.xml', 'build.gradle', 'build.gradle.kts',
    'pubspec.yaml', 'Cargo.toml', 'go.mod', 'requirements.txt', 'pyproject.toml',
    'app.json', 'project.config.json', // 微信小程序
    'composer.json', 'Gemfile',
]);
/** README 候选名（按优先级；只读第一份存在的）。 */
const README_CANDIDATES = ['README.md', 'Readme.md', 'readme.md', 'README.zh.md', 'README.txt', 'README'];
function safeReaddir(dir) {
    try {
        return readdirSync(dir);
    }
    catch {
        return [];
    }
}
function detectManifests(entries) {
    const hits = [];
    for (const name of entries) {
        if (MANIFEST_FILES.has(name))
            hits.push(name);
        else if (name.endsWith('.pro') || name.endsWith('.ioc') || name.endsWith('.sln'))
            hits.push(name);
        else if (/^startup_stm32.*\.s$/i.test(name))
            hits.push('startup_stm32*.s');
    }
    return [...new Set(hits)].slice(0, 8);
}
/**
 * 读项目的「外形事实」：顶层目录、构建文件、README 首段。
 *
 * 刻意**不递归**：只 stat 顶层条目（一个项目通常几十个），成本固定在毫秒级。
 * 递归扫会在大仓库上变成一次遍历几万文件，而这个描述是后台任务，不该占 IO。
 */
export function readProjectFacts(projectPath, name) {
    const entries = safeReaddir(projectPath);
    const dirs = [];
    const loose = [];
    for (const entry of entries) {
        try {
            if (statSync(join(projectPath, entry)).isDirectory())
                dirs.push(entry);
            else
                loose.push(entry);
        }
        catch {
            /* 权限不足 / 已被删：跳过这一个，不让整份事实失败 */
        }
    }
    const topDirs = dirs.slice(0, 14).map((dir) => ({
        name: dir,
        manifests: detectManifests(safeReaddir(join(projectPath, dir))),
    }));
    let readme = '';
    for (const candidate of README_CANDIDATES) {
        try {
            const full = join(projectPath, candidate);
            if (!existsSync(full))
                continue;
            // 300 字足够判断用途；截断避免把一份大 README 全塞进提示词（材料越长，
            // 推理型模型越容易把 maxTokens 全花在 thinking 上）。
            readme = readFileSync(full, 'utf8').replace(/^\uFEFF/, '').slice(0, 300).trim();
            break;
        }
        catch {
            /* 读不了就跳过 */
        }
    }
    return {
        path: projectPath,
        name,
        topDirs,
        looseFiles: loose.length,
        manifests: detectManifests(entries),
        readme,
    };
}
/**
 * 组装「让模型写一句项目描述」的提示词。
 *
 * 输出要求写死在 system 里而不是 user：模型对 system 的服从度更高，而这条约束
 * （一句话、≤60 字、不编造业务）是唯一影响可用性的东西。
 */
export function buildSummaryMessages(facts, status) {
    const languages = Array.isArray(status.languages) ? status.languages.map(String) : [];
    const lines = [
        '项目名：' + facts.name,
        '文件数：' + String(status.fileCount ?? 0) + '，定义数：' + String(status.nodeCount ?? 0)
            + '，关系数：' + String(status.edgeCount ?? 0),
        '语言分布：' + (languages.length > 0 ? languages.join('、') : '未知'),
        '顶层构建文件：' + (facts.manifests.length > 0 ? facts.manifests.join('、') : '无'),
        '顶层散落文件数：' + String(facts.looseFiles),
        '顶层目录（括号内是该目录里的构建文件）：',
        ...facts.topDirs.map((dir) => '  - ' + dir.name
            + (dir.manifests.length > 0 ? '（' + dir.manifests.join('、') + '）' : '')),
    ];
    if (facts.readme !== '') {
        lines.push('README 首段：', facts.readme);
    }
    return {
        system: [
            '你是一个项目识别助手。根据给定的工程事实，用一句简体中文说明「这个项目是做什么的」。',
            '硬性要求：',
            '1. 只输出那一句话，不要引号、不要前缀、不要解释。',
            '2. 不超过 60 个汉字。',
            '3. 判定顺序（严格按此顺序，不要跳级）：',
            '   a. README 若说明了用途 → 以它为准，简述用途；',
            '   b. 否则若能在目录里识别出多个带构建文件的子系统 → 说「由 A（技术栈）、B（技术栈）组成」；',
            '   c. 只有「没有构建文件、也没有 README、目录之间看不出主线」时，才说「这是一个混合工作区」。',
            '   **不要因为夹带 backup / scripts / dist / db-backup 这类辅助目录就判成混合工作区**——',
            '   它们不是子系统，不该主导整句话。',
            '4. 只依据给定事实，不要编造业务细节（例如不要凭目录名猜「治疗什么病」）。',
        ].join('\n'),
        user: lines.join('\n'),
    };
}
/**
 * 枚举系统里所有 `codegraph serve --mcp` 进程。
 *
 * 为什么要枚举而不是记 PID：子进程是 `dsh-mcp-client` 起的，插件拿不到它的 pid。
 * 插件热重载时若对方没把子进程收干净，唯一的补救就是按命令行找回它们。
 *
 * Windows 走 PowerShell CIM（`wmic` 在新系统上已被弃用），其它平台走 `ps`。
 * 任何一步失败都返回空数组——**清理失败不能连累插件启动**。
 */
async function listCodegraphMcpProcesses() {
    try {
        if (process.platform === 'win32') {
            const ps = 'Get-CimInstance Win32_Process | '
                + "Where-Object { $_.CommandLine -like '*codegraph*serve*--mcp*' } | "
                + 'Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress';
            const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
                encoding: 'utf8',
                timeout: 15000,
                windowsHide: true,
            });
            const out = String(stdout).trim();
            if (out === '')
                return [];
            const parsed = JSON.parse(out);
            const rows = Array.isArray(parsed) ? parsed : [parsed];
            return rows.map((row) => {
                const item = row;
                return {
                    pid: Number(item.ProcessId ?? 0),
                    ppid: Number(item.ParentProcessId ?? 0),
                    commandLine: typeof item.CommandLine === 'string' ? item.CommandLine : '',
                };
            }).filter((row) => row.pid > 0);
        }
        const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8', timeout: 15000 });
        const rows = [];
        for (const line of String(stdout).split('\n')) {
            const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
            if (match === null)
                continue;
            const commandLine = match[3];
            if (!commandLine.includes('codegraph') || !commandLine.includes('serve') || !commandLine.includes('--mcp'))
                continue;
            rows.push({ pid: Number(match[1]), ppid: Number(match[2]), commandLine });
        }
        return rows;
    }
    catch {
        return [];
    }
}
/** 进程是否还活着（`kill(pid, 0)` 只探测、不发信号）。 */
function isProcessAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0)
        return false;
    try {
        process.kill(pid, 0);
        return true;
    }
    catch {
        return false;
    }
}
/**
 * 杀掉「父进程已消失」的 MCP 进程，返回被杀的 PID。
 *
 * 判据只有一条：**父进程不存在**。活着的会话一定有一个活着的客户端进程当父；
 * 父没了就说明没有任何客户端能再连上它（stdio 管道另一端已断），它只是还在占内存。
 * 这条判据刻意保守——宁可漏杀，也不误杀正在被使用的进程。
 */
async function killOrphanMcpProcesses(log) {
    const killed = [];
    for (const proc of await listCodegraphMcpProcesses()) {
        if (proc.pid === process.pid)
            continue;
        if (isProcessAlive(proc.ppid))
            continue;
        try {
            process.kill(proc.pid, 'SIGKILL');
            killed.push(proc.pid);
        }
        catch {
            /* 已被别人清掉 / 权限不足：都不该让清理流程中断 */
        }
    }
    if (killed.length > 0) {
        log('[dsh-codegraph] 清理孤儿 MCP 进程（父进程已退出）：' + killed.join(', '));
    }
    return killed;
}
/**
 * 卸载时的兜底：清理**本项目路径**对应的 MCP 进程。
 *
 * 比孤儿判据激进一点，但只在插件卸载 / 切回 managed 时调用——那一刻这些进程
 * 确实已经没有人用了。命令行里必须**精确包含 `--path <root>`**，所以别的项目、
 * 别的实例的进程不会被误伤。
 */
async function killMcpProcessesForRoots(roots, log) {
    if (roots.length === 0)
        return [];
    const wanted = roots.map((root) => root.toLowerCase());
    const killed = [];
    for (const proc of await listCodegraphMcpProcesses()) {
        if (proc.pid === process.pid)
            continue;
        const line = proc.commandLine.toLowerCase();
        const matched = wanted.some((root) => line.includes('--path ' + root));
        if (!matched)
            continue;
        try {
            process.kill(proc.pid, 'SIGKILL');
            killed.push(proc.pid);
        }
        catch {
            /* 同上：单条失败不影响其它 */
        }
    }
    if (killed.length > 0) {
        log('[dsh-codegraph] 卸载时回收本项目 MCP 进程：' + killed.join(', '));
    }
    return killed;
}
/** DSH 0.4 的工作区可以有多个目录。与宿主侧栏一致，取默认环境的主目录，不自行解释资源顺序。 */
function workspaceDirectories(registry) {
    const paths = [];
    for (const workspace of registry.list?.() ?? []) {
        try {
            const id = workspace?.defaultEnvironmentId;
            const path = typeof id === 'string' && registry.environments?.mainDirectory
                ? registry.environments.mainDirectory(id)
                : workspace?.path;
            if (typeof path === 'string' && path.trim() !== '')
                paths.push(path);
        }
        catch {
            // 环境已删除时 mainDirectory 会抛错；不要让一个失效条目中断整张项目列表。
        }
    }
    return paths;
}
/** 建索引后几个旧目录可能合为一根。优先保留根上的设置，子目录的人工描述优于自动描述。 */
function mergePreferences(root, other) {
    return {
        hidden: root.hidden || other?.hidden === true,
        displayName: root.displayName ?? other?.displayName,
        summary: other?.summary?.source === 'manual' && root.summary?.source !== 'manual'
            ? other.summary : root.summary ?? other?.summary,
    };
}
/** 只有明确设置的偏好能超出候选容量，不能把所有观察过的路径或 AI 缓存永久留下。 */
function userPreferences(info) {
    const summary = info.summary?.source === 'manual' ? info.summary : undefined;
    if (!info.hidden && !info.displayName && !summary)
        return undefined;
    return { hidden: info.hidden, displayName: info.displayName, summary };
}
function createProjectRegistry(storePath = projectsStorePath()) {
    // Map 顺序即列表顺序。表内沿用 v1 的内联字段，表外只存被挤出的用户偏好，两边不重复。
    let seen = new Map();
    const saved = new Map();
    const retain = (key, info) => {
        const preferences = userPreferences(mergePreferences(info, saved.get(key)));
        if (preferences)
            saved.set(key, preferences);
    };
    // 载入：文件不存在 / JSON 损坏 / 形状不符一律当空表，**不抛错**——注册表是展示用的
    // 辅助数据，一份坏文件不该让整个插件起不来（那会把用户锁在「插件加载失败」里）。
    if (storePath !== undefined) {
        try {
            if (existsSync(storePath)) {
                const raw = JSON.parse(readFileSync(storePath, 'utf8'));
                const load = (rows, active) => {
                    if (!Array.isArray(rows))
                        return;
                    for (const row of rows) {
                        if (typeof row !== 'object' || row === null)
                            continue;
                        const entry = row;
                        if (typeof entry.path !== 'string' || !entry.path.trim())
                            continue;
                        const key = projectKey(entry.path.trim());
                        const info = {
                            hidden: entry.hidden === true,
                            summary: parseProjectSummary(entry.summary),
                            displayName: typeof entry.displayName === 'string' ? entry.displayName.trim() || undefined : undefined,
                        };
                        if (!active) {
                            retain(key, info);
                            continue;
                        }
                        const prior = seen.get(key) ?? saved.get(key);
                        seen.set(key, {
                            at: typeof entry.lastSeenAt === 'number' && Number.isFinite(entry.lastSeenAt) ? entry.lastSeenAt : Date.now(),
                            firstVia: typeof entry.via === 'string' && entry.via !== '' ? entry.via : '历史记录',
                            ...mergePreferences(info, prior),
                        });
                        saved.delete(key);
                    }
                };
                load(raw?.preferences, false);
                load(raw?.projects, true);
                const history = [...seen].sort((a, b) => b[1].at - a[1].at);
                seen = new Map(history.slice(0, REGISTRY_LIMIT));
                for (const [key, info] of history.slice(REGISTRY_LIMIT)) {
                    retain(key, info);
                }
            }
        }
        catch {
            seen.clear();
            saved.clear();
        }
    }
    let timer;
    const write = () => {
        if (storePath === undefined)
            return;
        try {
            mkdirSync(dirname(storePath), { recursive: true });
            const projects = [...seen].map(([path, { firstVia, at, ...info }]) => ({ path, via: firstVia, lastSeenAt: at, ...info }));
            const preferences = saved.size ? [...saved].map(([path, info]) => ({ path, ...info })) : undefined;
            const data = JSON.stringify({ version: 1, projects, preferences }, null, 2);
            const before = existsSync(storePath) ? readFileSync(storePath, 'utf8') : undefined;
            if (before === data)
                return;
            writeFileAtomic(storePath, data);
            let written;
            try {
                written = readFileSync(storePath, 'utf8');
                if (!Array.isArray(JSON.parse(written)?.projects))
                    throw new Error('项目登记表写后校验失败');
            }
            catch (error) {
                writeFileAtomic(storePath, before ?? '{"version":1,"projects":[]}');
                throw error;
            }
            // 同 home 的其他实例可能刚写入一份有效登记表，不用旧快照覆盖它。
            if (written !== data)
                throw new Error('项目登记表写后内容已改变');
        }
        catch (error) {
            // 落盘失败不影响内存态：下一次 note 会再试。
            console.warn('[dsh-codegraph] 项目登记表保存失败：', error);
        }
    };
    const scheduleSave = () => {
        if (storePath === undefined || timer !== undefined)
            return;
        timer = setTimeout(() => {
            timer = undefined;
            write();
        }, SAVE_DEBOUNCE_MS);
        timer.unref?.();
    };
    const refresh = (sources, recheckHistory = true) => {
        const next = new Map();
        const at = Date.now();
        for (const [path, via] of sources) {
            if (typeof path !== 'string' || !path.trim())
                continue;
            const absolute = resolve(path.trim());
            const key = resolveIndexedRoot(absolute) ?? absolute;
            // 表外期间也可能新建索引；原目录再次出现时，把其偏好带到根。
            const moved = key !== absolute ? saved.get(absolute) : undefined;
            if (moved)
                saved.delete(absolute);
            const selected = next.get(key);
            if (selected) {
                if (moved)
                    Object.assign(selected, mergePreferences(selected, moved));
                continue;
            }
            // 一批取完再淘汰，保留首次来源（不能把 /follow 等覆盖成「生效路径」）。
            const existing = seen.get(key);
            const info = existing ?? saved.get(key) ?? { hidden: false };
            next.set(key, { at, firstVia: existing?.firstVia ?? via, ...mergePreferences(info, moved) });
            saved.delete(key);
            if (next.size === REGISTRY_LIMIT)
                break;
        }
        if (!next.size)
            return;
        for (const [oldKey, info] of seen) {
            if (next.has(oldKey))
                continue;
            // 只在整批刷新时复核历史目录：/status 等单笔登记不应每次扫描整个历史。
            const key = recheckHistory ? projectKey(oldKey) : oldKey;
            const selected = next.get(key);
            if (selected)
                Object.assign(selected, mergePreferences(selected, info));
            else if (next.size < REGISTRY_LIMIT) {
                const root = seen.get(key) ?? saved.get(key) ?? info;
                next.set(key, { ...info, ...mergePreferences(root, info) });
                saved.delete(key);
            }
            else
                retain(key, info);
        }
        seen = next;
        scheduleSave();
    };
    const note = (path, via) => refresh([[path, via]], false);
    const list = () => {
        const now = Date.now();
        return [...seen.entries()]
            .map(([path, info]) => ({
            path,
            // 自定义名优先；没改过就是目录名。
            name: info.displayName ?? basename(path),
            displayName: info.displayName,
            indexed: indexState(path) === 'indexed',
            seenAgoMs: Math.max(0, now - info.at),
            via: info.firstVia,
            hidden: info.hidden,
            summary: info.summary,
        }));
    };
    const flush = () => {
        if (timer !== undefined) {
            clearTimeout(timer);
            timer = undefined;
        }
        write();
    };
    const update = (path, patch) => {
        if (typeof path !== 'string' || !path.trim())
            return false;
        const existing = seen.get(projectKey(path.trim()));
        if (existing === undefined)
            return false;
        Object.assign(existing, patch);
        scheduleSave();
        return true;
    };
    return {
        note, refresh, list, flush,
        setHidden: (path, hidden) => update(path, { hidden }),
        setSummary: (path, summary) => update(path, { summary }),
        setDisplayName: (path, displayName) => update(path, { displayName }),
    };
}
/**
 * 创建采纳率收集器：订阅会话事件、按键归并。
 *
 * 三个刻意的设计取舍：
 *
 *  1. **只在内存里，不落盘**。这是「宿主本次运行」的行为观测，不是审计日志；
 *     落盘会带来隐私问题（工具名 + 项目路径），而它的用途只是回答「现在要不要调
 *     提示词」。宿主重启即归零是可接受的，`since` 会如实告诉卡片起点。
 *  2. **不订阅 `tool/result`**。只数调用次数，不关心成败——采纳率问的是「模型想不
 *     想用」，失败了也是想用（那是另一个问题，由诊断包回答）。
 *  3. **项目键 = 索引根**（`resolveIndexedRoot`），拿不到索引时才退回会话 cwd。
 *     与托管行 cwd、注入门禁同一口径，所以「仪表说这个项目已索引」与「提示词确实
 *     注入了」不会打架。
 *
 * 事件载荷的读取全部做了防御（`event?.type !== 'tool/call'` 直接 return，`name`
 * 交给 `bucketToolCall` 判空）：`session/event` 是宿主公开契约，但事件表的字段在
 * 版本间有过增补，读数时不该假设形状。
 */
function createMetricsCollector() {
    let table = new Map();
    const since = Date.now();
    const projectKeyFor = (session) => {
        const cwd = session?.header?.cwd;
        if (typeof cwd !== 'string' || cwd === '')
            return '(未知项目)';
        // 已索引 → 归到仓库根；未索引也要记（那些项目恰恰是「该 init」的候选）
        return resolveIndexedRoot(cwd) ?? cwd;
    };
    const access = {
        snapshot() {
            const projects = {};
            const summaries = [];
            // 分组合计：只对**有记录**的项目求和，并分别标记 indexed
            const buckets = { indexed: emptyCounts(), unindexed: emptyCounts() };
            for (const [project, counts] of table) {
                projects[project] = counts;
                const indexed = indexState(project) === 'indexed';
                summaries.push(summarizeAdoption(project, counts, indexed));
                const target = indexed ? buckets.indexed : buckets.unindexed;
                target.codegraph += counts.codegraph;
                target.file += counts.file;
                target.discovery += counts.discovery;
                target.other += counts.other;
            }
            // 调用多的排前面：卡片一眼看到最活跃的项目
            summaries.sort((a, b) => b.exploratory - a.exploratory || a.project.localeCompare(b.project));
            return {
                projects,
                summaries,
                grouped: {
                    // project 字段在分组视图里是标签而非真实路径
                    indexed: summarizeAdoption('（已索引项目）', buckets.indexed, true),
                    unindexed: summarizeAdoption('（未索引项目）', buckets.unindexed, false),
                },
                since,
            };
        },
    };
    return {
        access,
        attach(ctx) {
            ctx.on('session/event', (...args) => {
                const session = args[0];
                const event = args[1];
                if (event === null || typeof event !== 'object')
                    return;
                if (event.type !== 'tool/call')
                    return;
                /**
                 * CG66：工具名在**信封的 `data` 里**，不在顶层：`session/event` 的第二个参数是
                 * `SessionEvent` 信封 `{ type, seq, time, data }`，`tool/call` 的载荷
                 * （`name` / `arguments` / `turn` / `step`）全在 `event.data` 下。同一订阅面的
                 * 消费方都按这个层级读（`dsh-acp`：`event.data.turn`；`dsh-agent-instructions`
                 * 只读顶层 `event.type`）。
                 *
                 * 曾经这里直读顶层 `event.name`——那是个**不存在的字段**，于是每一次真实
                 * tool/call 都命中下面那条「畸形事件，宁可少记」的守卫被丢掉，仪表在本机上
                 * 永远显示「还没有工具调用记录」。而 `type` **恰恰**在顶层，所以既不报错、
                 * 也没有可疑数字：静默归零，最坏的一种错法。
                 *
                 * 顶层兜底（`?? event.name`）留着：宿主如果把载荷摊平送到这里，也该计上，
                 * 而不是让同一个故障换个版本再静默一次。
                 */
                const name = event.data?.name ?? event.name;
                // 没有可读名字的 tool/call 是**畸形事件**，直接丢弃而不是记进 other：
                // 它会凭空抬高分母（「其它工具」那一列）并让「探索次数」看起来更可信，
                // 而真实原因是事件载荷不对——宁可少记，不要记错。
                if (typeof name !== 'string' || name.trim() === '')
                    return;
                table = foldToolCall(table, name, projectKeyFor(session));
            });
        },
    };
}
/* ------------------------------------------------------------------ *
 * 路由
 * ------------------------------------------------------------------ */
/** query 的 limit 上限：CLI 对超大值会静默回空结果，这里钳住（CG10）。 */
const MAX_QUERY_LIMIT = 10_000;
function makeRoutes(ctx, cli, defaultPath, 
/**
 * CLI 探测状态访问口（见 CliProbeAccess）：闭包读，因为探测是异步的、可能晚于路由
 * 注册；也可由卡片显式触发重探。
 */
cliProbe, 
/**
 * 本实例的生效设置访问口（CG25）：路由读**本实例**的 runtime，不再读模块级单例——
 * 「同名不同 id」的手写行能让两个实例并存，第二份挂载覆盖掉全局单例后，第一份的
 * 路由闭包就会拿错设置。
 */
runtime, 
/**
 * 采纳率收集器访问口（ROADMAP P1）。与 runtime 同理走闭包：collector 在 apply 里
 * 创建、可能晚于路由注册，且必须**每实例一份**（两个实例并存时不该共享计数）。
 */
metrics, 
/** 已索引项目登记表（P2 项目列表）：路由上报候选，`/projects` 读它。 */
projects, 
/**
 * P0：per-agent 挂载状态访问口（`/agents` 读它）。与 runtime / metrics 同理走闭包：
 * 挂载器在 apply 里创建，而路由注册可能早于/晚于它。
 */
agentScope, 
/**
 * CG70：本实例写托管行的那个 patch 文件（走闭包的理由同 runtime / metrics——
 * 它是 `patchPath(ctx)` 的结果，路由注册期拿不到 ctx）。
 */
mcpPatchFile, 
/**
 * 手动重新生成一个项目的 AI 描述（概览页「重新生成」按钮）。
 *
 * 由 apply 注入而不是直接读 `config`：路由与 llm 服务不在同一作用域，而且这份
 * 能力要等真正被调用时才去读宿主当前模型。
 */
generateSummary) {
    const guard = (req, res, method, peer) => {
        const rejection = admitRoute(ctx, req, peer);
        if (rejection !== undefined) {
            writeJson(res, rejection.status, { error: rejection.error });
            return false;
        }
        if (req.method !== method) {
            writeJson(res, 405, { error: 'method not allowed: ' + String(req.method) });
            return false;
        }
        return true;
    };
    /**
     * 当前生效的默认项目路径：settings 里保存过的值优先，其次插件配置 / 进程 cwd。
     * 经实例访问口读（CG25）——「设为默认项目」之后，不带 ?path= 的调用才会跟着切换
     * （旧实现会一直停在宿主启动时的那份配置）。
     */
    const currentDefaultPath = () => {
        const current = runtime()?.current.defaultPath.trim();
        return current !== undefined && current !== '' ? current : defaultPath || process.cwd();
    };
    const resolvePath = (params) => params.get('path')?.trim() || currentDefaultPath();
    /**
     * 最近一次 CLI 失败的原文（诊断包要用，ROADMAP P1-b）。
     *
     * 为什么记在内存而不是让用户去翻日志：失败发生在哪次点击、原文是什么，是排查的
     * 第一现场；宿主日志未必开着，卡片上的报错刷新一次就没了。这里只留最近一条，
     * 不设上限会长成泄漏；`at` / `kind` / `path` 三项就够定位。
     */
    let lastCliFailure;
    const rememberFailure = (kind, path, error) => {
        const message = cliErrorMessage(error, kind === 'index' ? cli.indexTimeoutMs : cli.cliTimeoutMs, kind === 'index' ? 'indexTimeoutMs' : 'cliTimeoutMs');
        lastCliFailure = { at: Date.now(), kind, path, error: message };
    };
    /** 查询类命令的失败响应：超时文案指向 cliTimeoutMs。 */
    const failCli = (res, cwd, error) => {
        rememberFailure('cli', cwd, error);
        writeJson(res, 500, { ok: false, error: cliErrorMessage(error, cli.cliTimeoutMs, 'cliTimeoutMs'), path: cwd });
    };
    /** 索引类命令的失败响应：超时文案指向 indexTimeoutMs。 */
    const failIndex = (res, cwd, error) => {
        rememberFailure('index', cwd, error);
        writeJson(res, 500, { ok: false, error: cliErrorMessage(error, cli.indexTimeoutMs, 'indexTimeoutMs'), path: cwd });
    };
    /**
     * 目标必须真是个目录——`init` 会往这里写 `.codegraph/`，不能凭字符串就开工。
     * 返回 undefined 表示通过；否则是给用户的 400 文案。与 default-path 的 POST 同一套判定。
     */
    const directoryError = (target) => {
        try {
            if (!existsSync(target))
                return '路径不存在: ' + target;
            if (!statSync(target).isDirectory())
                return '路径不是目录: ' + target;
            return undefined;
        }
        catch (error) {
            return '路径不可访问: ' + (error instanceof Error ? error.message : String(error));
        }
    };
    /**
     * 解析 limit / depth 这类「正整数」查询参数（CG10）。缺省返回 undefined（由调用方
     * 取默认）；给了但不是正整数时返回 400 文案——CLI 对 `-1` 与 `99999999999` 都回
     * exit 0 + []（静默空结果），必须在进 CLI 之前挡下。
     */
    const positiveIntParam = (raw, name) => {
        if (raw === undefined || raw === '')
            return {};
        const parsed = Number(raw);
        if (!Number.isInteger(parsed) || parsed < 1)
            return { error: `${name} 必须是正整数: ${raw}` };
        return { value: parsed };
    };
    /** 运行中的 CLI 调用登记表（cwd → 控制器）：POST /cancel 的靶子（CG05）。 */
    const activeRuns = new Map();
    /** 登记 / 注销一次可取消运行；注销时只摘自己的那一份（同 cwd 并发时后写者胜）。 */
    const trackRun = (cwd, controller) => {
        activeRuns.set(cwd, controller);
        return () => {
            if (activeRuns.get(cwd) === controller)
                activeRuns.delete(cwd);
        };
    };
    /**
     * 请求断连 → abort（CG30）：客户端没在等了，CLI 没理由继续跑完 10 分钟。
     *
     * 为什么挂在 **res 的 close** 上而不是 req 的 aborted——后者在 body 消费完之后
     * **不会触发**（真机 HTTP 实测：POST body 读完后客户端销毁连接，事件只有
     * `res:close` 且 `writableEnded=false`，`req 'aborted'` 从头到尾不来）。close 在
     * 正常完成时也会发，用 writableEnded 区分「没写完就断了」和「写完了才关」。
     */
    const abortOnDisconnect = (res, controller) => {
        const withOn = res;
        if (typeof withOn.on !== 'function')
            return;
        withOn.on('close', () => {
            const writableEnded = res.writableEnded;
            if (writableEnded !== true)
                controller.abort();
        });
    };
    const run = async (args, cwd, timeoutMs = cli.cliTimeoutMs, cancel) => {
        const output = await runCodegraph(cli.command, args, cwd, timeoutMs, cancel);
        return { ok: true, output, data: tryParseJson(output) };
    };
    const runJson = async (args, cwd) => {
        const output = await runCodegraph(cli.command, args, cwd, cli.cliTimeoutMs);
        const data = tryParseJson(output);
        if (data === undefined) {
            return { ok: true, output, data: { raw: output } };
        }
        return { ok: true, output, data };
    };
    /**
     * POST 路由的 body 门禁（CG01）：kit 的 readJsonBody 对畸形 / 超限 / 空 / 非对象
     * body 一律返回 undefined 且**不抛错**——不在这里 400 的话，「请求体没读出来」就
     * 长得像「用户没指定路径」，写操作会在默认项目上执行。
     */
    const readPostBody = async (req, res) => {
        const body = await readBody(req);
        if (body === undefined) {
            writeJson(res, 400, { error: 'invalid JSON body' });
            return undefined;
        }
        return body;
    };
    return [
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/status',
            handler: async (req, res, peer) => {
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const cwd = resolvePath(params);
                // 路径不存在时 CLI 会 exit 0 + initialized:false——「目录没了」长得像「没初始化」，
                // 卡片还会给出一个注定失败的「初始化索引」按钮。先在这里 400（CG10 同类）。
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                try {
                    const { output, data } = await runJson(['status', '--json', '--', cwd], cwd);
                    // 查过状态 = 用户正在关注这个项目 → 进项目列表（P2）
                    projects.note(cwd, 'status 查询');
                    writeJson(res, 200, { ok: true, path: cwd, status: data, raw: output });
                }
                catch (error) {
                    failCli(res, cwd, error);
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/query',
            handler: async (req, res, peer) => {
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const cwd = resolvePath(params);
                const q = params.get('q')?.trim() ?? '';
                if (!q) {
                    writeJson(res, 400, { error: '缺少 q 参数' });
                    return;
                }
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                const limitCheck = positiveIntParam(params.get('limit')?.trim(), 'limit');
                if (limitCheck.error !== undefined) {
                    writeJson(res, 400, { error: limitCheck.error });
                    return;
                }
                const limit = Math.min(limitCheck.value ?? 10, MAX_QUERY_LIMIT);
                // `-k/--kind`（P2 查询参数面板）：CLI 自带按节点类型过滤（function / class 等）。
                // 值不做白名单——CLI 对未知 kind 自己会处理（回空结果），插件不该硬编码类型表
                // （上游加新 kind 时这里不必跟着改）。
                const kind = params.get('kind')?.trim();
                if (kind !== undefined && kind !== '' && kind.startsWith('-')) {
                    writeJson(res, 400, { error: 'kind 不能以 - 开头: ' + kind });
                    return;
                }
                try {
                    // 位置参数前补 `--`（CG09）：`-abc` 会撞上 commander 的 unknown option、
                    // `-h` 更是 exit 0 + help 文本——卡片只能把它显示成「没有结果」
                    const args = ['query', '--json', '--path', cwd, '--limit', String(limit)];
                    if (kind !== undefined && kind !== '')
                        args.push('--kind', kind);
                    args.push('--', q);
                    const { output, data } = await runJson(args, cwd);
                    writeJson(res, 200, { ok: true, path: cwd, results: data, raw: output });
                }
                catch (error) {
                    failCli(res, cwd, error);
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/callers',
            handler: async (req, res, peer) => {
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const cwd = resolvePath(params);
                const symbol = params.get('symbol')?.trim() ?? '';
                if (!symbol) {
                    writeJson(res, 400, { error: '缺少 symbol 参数' });
                    return;
                }
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                // `-l/--limit` 是 P2 补的旋钮（CLI 默认 20：大符号上默认值会把结果截断，
                // 而卡片此前无从知道被截了）
                const limitCheck = positiveIntParam(params.get('limit')?.trim(), 'limit');
                if (limitCheck.error !== undefined) {
                    writeJson(res, 400, { error: limitCheck.error });
                    return;
                }
                try {
                    // `--` 见 query 路由（CG09）
                    const args = ['callers', '--json', '--path', cwd];
                    if (limitCheck.value !== undefined)
                        args.push('--limit', String(Math.min(limitCheck.value, MAX_QUERY_LIMIT)));
                    args.push('--', symbol);
                    const { output, data } = await runJson(args, cwd);
                    writeJson(res, 200, { ok: true, path: cwd, symbol, callers: data, raw: output });
                }
                catch (error) {
                    failCli(res, cwd, error);
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/callees',
            handler: async (req, res, peer) => {
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const cwd = resolvePath(params);
                const symbol = params.get('symbol')?.trim() ?? '';
                if (!symbol) {
                    writeJson(res, 400, { error: '缺少 symbol 参数' });
                    return;
                }
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                // 同 callers：`-l/--limit` 是 P2 补的旋钮
                const limitCheck = positiveIntParam(params.get('limit')?.trim(), 'limit');
                if (limitCheck.error !== undefined) {
                    writeJson(res, 400, { error: limitCheck.error });
                    return;
                }
                try {
                    const args = ['callees', '--json', '--path', cwd];
                    if (limitCheck.value !== undefined)
                        args.push('--limit', String(Math.min(limitCheck.value, MAX_QUERY_LIMIT)));
                    args.push('--', symbol);
                    const { output, data } = await runJson(args, cwd);
                    writeJson(res, 200, { ok: true, path: cwd, symbol, callees: data, raw: output });
                }
                catch (error) {
                    failCli(res, cwd, error);
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/impact',
            handler: async (req, res, peer) => {
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const cwd = resolvePath(params);
                const symbol = params.get('symbol')?.trim() ?? '';
                if (!symbol) {
                    writeJson(res, 400, { error: '缺少 symbol 参数' });
                    return;
                }
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                // depth 只挡垃圾值（CG10），不做上限钳制：CLI 自己把 --depth 夹到 10（实测）
                const depthCheck = positiveIntParam(params.get('depth')?.trim(), 'depth');
                if (depthCheck.error !== undefined) {
                    writeJson(res, 400, { error: depthCheck.error });
                    return;
                }
                const depth = String(depthCheck.value ?? 2);
                try {
                    const { output, data } = await runJson(['impact', '--json', '--path', cwd, '--depth', depth, '--', symbol], cwd);
                    writeJson(res, 200, { ok: true, path: cwd, symbol, impact: data, raw: output });
                }
                catch (error) {
                    failCli(res, cwd, error);
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/node',
            handler: async (req, res, peer) => {
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const cwd = resolvePath(params);
                const name = params.get('name')?.trim() ?? '';
                if (!name) {
                    writeJson(res, 400, { error: '缺少 name 参数' });
                    return;
                }
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                const file = params.get('file')?.trim();
                if (file !== undefined && file.startsWith('-')) {
                    // `--file -foo` 的值会被 commander 吃掉，同样会造成静默空结果（CG10 同类）
                    writeJson(res, 400, { error: 'file 不能以 - 开头: ' + file });
                    return;
                }
                const args = ['node', '--path', cwd];
                if (file)
                    args.push('--file', file);
                // 刻意**不带 --json**：CLI 的 node 子命令没有这个旗标（实测 `unknown option`，
                // 1.5.0 / 1.6.0 都是）——路由解析靠的是输出本身；这条约束由测试钉住（CG27）
                args.push('--', name);
                try {
                    const { output, data } = await run(args, cwd);
                    writeJson(res, 200, { ok: true, path: cwd, name, node: data ?? output, raw: output });
                }
                catch (error) {
                    writeJson(res, 500, { ok: false, error: cliErrorMessage(error, cli.cliTimeoutMs, 'cliTimeoutMs'), path: cwd, name });
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/sync',
            handler: async (req, res, peer) => {
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const cwd = (typeof body.path === 'string' && body.path.trim()) || currentDefaultPath();
                // 可取消（CG05）：客户端断连（关标签页）或 POST /cancel 都会中止 CLI
                const controller = new AbortController();
                const untrack = trackRun(cwd, controller);
                abortOnDisconnect(res, controller);
                try {
                    const { output } = await run(syncArgs(cwd), cwd, cli.indexTimeoutMs, controller.signal);
                    writeJson(res, 200, { ok: true, path: cwd, output });
                }
                catch (error) {
                    failIndex(res, cwd, error);
                }
                finally {
                    untrack();
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/index',
            handler: async (req, res, peer) => {
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const cwd = (typeof body.path === 'string' && body.path.trim()) || currentDefaultPath();
                const controller = new AbortController();
                const untrack = trackRun(cwd, controller);
                abortOnDisconnect(res, controller);
                try {
                    const { output } = await run(indexArgs(cwd, cli.indexForce), cwd, cli.indexTimeoutMs, controller.signal);
                    writeJson(res, 200, { ok: true, path: cwd, output });
                }
                catch (error) {
                    failIndex(res, cwd, error);
                }
                finally {
                    untrack();
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/unlock',
            handler: async (req, res, peer) => {
                // 清陈旧锁（`codegraph unlock`）：一次被强杀的 index 会留下 `codegraph.lock`，
                // 之后**所有**索引操作都被它挡住，而卡片此前没有任何入口——用户只能去终端。
                // CLI 语义是幂等的（没锁时 exit 0 + "No stale lock files found"），所以这个
                // 按钮可以随便点。
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const cwd = (typeof body.path === 'string' && body.path.trim()) || currentDefaultPath();
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                try {
                    const { output } = await run(unlockArgs(cwd), cwd, cli.cliTimeoutMs);
                    writeJson(res, 200, { ok: true, path: cwd, output });
                }
                catch (error) {
                    failCli(res, cwd, error);
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/files',
            handler: async (req, res, peer) => {
                // 索引里的文件结构（P2）。只读；三个过滤旋钮（filter/pattern/max-depth）都是
                // CLI 自带的，透传不替用户取舍。
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const cwd = resolvePath(params);
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                const maxDepthCheck = positiveIntParam(params.get('maxDepth')?.trim(), 'maxDepth');
                if (maxDepthCheck.error !== undefined) {
                    writeJson(res, 400, { error: maxDepthCheck.error });
                    return;
                }
                try {
                    const args = filesArgs(cwd, {
                        filter: params.get('filter')?.trim(),
                        pattern: params.get('pattern')?.trim(),
                        maxDepth: maxDepthCheck.value,
                    });
                    const { output, data } = await runJson(args, cwd);
                    writeJson(res, 200, { ok: true, path: cwd, files: data, raw: output });
                }
                catch (error) {
                    failCli(res, cwd, error);
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/explore',
            handler: async (req, res, peer) => {
                // 旗舰子命令（P2）：与 MCP 的 codegraph_explore 同输出。模型走 MCP，
                // 人在卡片上此前够不着同一个能力。
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const cwd = resolvePath(params);
                const query = params.get('q')?.trim() ?? '';
                if (query === '') {
                    writeJson(res, 400, { error: '缺少 q 参数' });
                    return;
                }
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                const maxFilesCheck = positiveIntParam(params.get('maxFiles')?.trim(), 'maxFiles');
                if (maxFilesCheck.error !== undefined) {
                    writeJson(res, 400, { error: maxFilesCheck.error });
                    return;
                }
                try {
                    // explore 输出是 markdown（不是 JSON），所以走 run 而不是 runJson
                    const { output } = await run(exploreArgs(cwd, query, { maxFiles: maxFilesCheck.value }), cwd);
                    writeJson(res, 200, { ok: true, path: cwd, query, output });
                }
                catch (error) {
                    failCli(res, cwd, error);
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/context',
            handler: async (req, res, peer) => {
                // 为一个**任务**组装上下文（P2）：与 explore 的区别是面向任务而非区域。
                // CLI 默认 markdown 输出，卡片直接渲染文本。
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const cwd = resolvePath(params);
                const task = params.get('q')?.trim() ?? '';
                if (task === '') {
                    writeJson(res, 400, { error: '缺少 q 参数' });
                    return;
                }
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                const maxNodesCheck = positiveIntParam(params.get('maxNodes')?.trim(), 'maxNodes');
                if (maxNodesCheck.error !== undefined) {
                    writeJson(res, 400, { error: maxNodesCheck.error });
                    return;
                }
                try {
                    const { output } = await run(contextArgs(cwd, task, { maxNodes: maxNodesCheck.value }), cwd);
                    writeJson(res, 200, { ok: true, path: cwd, task, output });
                }
                catch (error) {
                    failCli(res, cwd, error);
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/uninit',
            handler: async (req, res, peer) => {
                // 删除 `.codegraph/`（P2）：与 init 反向，是本插件第二个**往用户项目里写**的动作。
                // 纪律与 init 同级：loopback + POST + 目标必须真是目录 + 目标必须真的有索引
                // （对没有索引的目录做 uninit 是无意义且容易误伤的）。
                //
                // CLI 侧一律 `-f`：实测不带 `-f` 时它会问 `Continue? (y/N)`，运行器没有 TTY、
                // 读到 EOF 就**中止且不删除**——确认这一步由卡片负责（两步确认），不能指望 CLI 问。
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const cwd = (typeof body.path === 'string' && body.path.trim()) || currentDefaultPath();
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                const found = locateIndex(cwd);
                if (found.state !== 'indexed') {
                    writeJson(res, 409, {
                        ok: false,
                        path: cwd,
                        error: `该目录${indexProblem(found.state)}，没有可撤销的索引`,
                    });
                    return;
                }
                // 撤销的是**索引所在的根**（CG02 同口径）：在 monorepo 子目录上点撤销，
                // 删掉的必须是仓库根那份索引，而不是凭空在子目录里找一个。
                const target = found.projectPath ?? cwd;
                const controller = new AbortController();
                // CG52：**两个键都登记**（请求里的路径 + 索引根）。CLI 的 cwd 用根，但卡片上的
                // 「取消」发的是它输入框里的那个路径（可能是 monorepo 子目录）——只登记根的话，
                // 用户在子目录上点取消会拿到 cancelled=0，而界面照样说「已发送取消请求」。
                // 其余索引类路由登记的就是请求路径，所以只有 uninit 有这个错位。
                const untrackRequested = trackRun(cwd, controller);
                const untrackTarget = target === cwd ? undefined : trackRun(target, controller);
                abortOnDisconnect(res, controller);
                try {
                    const { output } = await run(uninitArgs(target), target, cli.indexTimeoutMs, controller.signal);
                    // 索引没了 → 托管行决策跟着变（同 init 的反向）：不重算的话，卡片会继续
                    // 显示「已托管」，而 MCP 服务器指着一个不存在的索引。
                    const rt = runtime();
                    if (rt !== undefined)
                        rt.sync(rt.scope?.get());
                    writeJson(res, 200, { ok: true, path: target, output, indexed: false });
                }
                catch (error) {
                    failIndex(res, target, error);
                }
                finally {
                    untrackRequested();
                    untrackTarget?.();
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/init',
            handler: async (req, res, peer) => {
                // 这是本插件**唯一往用户项目里写东西**的入口（建 `.codegraph/`），所以：
                // loopback + POST 之外，还要先确认目标真是个目录——不能凭一个字符串就开工。
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const cwd = (typeof body.path === 'string' && body.path.trim()) || currentDefaultPath();
                const invalid = directoryError(cwd);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                // 已经初始化过就不重复 init（幂等靠 CLI 也能过，但让它明确走 index 更省事也更准）。
                // indexState 是祖先口径（CG02）：monorepo 子目录里点 init，命中的是仓库根那份
                // 索引——409 挡掉它，用户就不会在子目录里再建一份嵌套索引。
                if (indexState(cwd) === 'indexed') {
                    writeJson(res, 409, { ok: false, error: '该目录（或其祖先）已有索引；要重建请用「重建索引」', path: cwd });
                    return;
                }
                const controller = new AbortController();
                const untrack = trackRun(cwd, controller);
                abortOnDisconnect(res, controller);
                try {
                    const { output } = await run(initArgs(cwd), cwd, cli.indexTimeoutMs, controller.signal);
                    // init 把 indexState 从「未索引」翻成「已索引」，而 MCP 托管行的决策读的正是它
                    // （未索引时不写行）。不在这里重算的话，用户 init 完仍然看不到托管行，
                    // 得再动一次设置才生效——缺口就只补了一半。
                    const rt = runtime();
                    if (rt !== undefined)
                        rt.sync(rt.scope?.get());
                    writeJson(res, 200, { ok: true, path: cwd, output, indexed: true });
                }
                catch (error) {
                    failIndex(res, cwd, error);
                }
                finally {
                    untrack();
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/default-path',
            handler: async (req, res, peer) => {
                const rejection = admitRoute(ctx, req, peer);
                if (rejection !== undefined) {
                    writeJson(res, rejection.status, { error: rejection.error });
                    return;
                }
                const rt = runtime();
                if (req.method === 'GET') {
                    const current = rt?.current ?? {
                        defaultPath: currentDefaultPath(),
                        manage: true,
                        announce: true,
                        usage: true,
                        follow: true,
                        mcpScope: DEFAULT_MCP_SCOPE,
                        maxMcpProcesses: -1,
                        idleRecycleMinutes: 60,
                    };
                    // 卡片关心的是「托管行实际用哪个目录」：indexState 一律针对生效路径，
                    // defaultPath 只是跟随关闭/会话目录无索引时的回落值。
                    const effectivePath = effectiveProjectPath(rt);
                    const state = indexState(effectivePath);
                    // T6：托管行状态只答「文件里有什么」，「有没有工具」要另算一句（见
                    // describeMcpToolState 的注释——CG69 现场两份各自正确的字段被读成「已托管」）。
                    const mcp = snapshotMcpStatus(cli.command, rt, mcpPatchFile());
                    const effectiveScope = rt?.scopeDecision?.mode ?? current.mcpScope;
                    const mounts = rt?.mounter?.liveCount() ?? 0;
                    writeJson(res, 200, {
                        ok: true,
                        defaultPath: current.defaultPath,
                        effectivePath,
                        sessionPath: rt?.sessionPath,
                        followSession: current.follow,
                        manageEnabled: current.manage,
                        announceToAgent: current.announce,
                        usageGuidance: current.usage,
                        /**
                         * P0：MCP 挂载模式。`mcpScope` 是用户选的，`effectiveMcpScope` 是**实际
                         * 生效**的——两者不等时卡片必须说明原因（前提不成立会退回 managed，
                         * 而静默退回等于骗用户）。
                         */
                        mcpScope: current.mcpScope,
                        effectiveMcpScope: effectiveScope,
                        mcpScopeReason: rt?.scopeDecision?.reason,
                        /** per-agent 已挂载的 agent 数（仅 per-agent 模式有意义，卡片显示进度/台账）。 */
                        agentMounts: mounts,
                        /** 常驻子进程上限的**生效值**（用户显式值，或「本机推荐值的一半」）。 */
                        maxMcpProcesses: effectiveMaxMcpProcesses(current.maxMcpProcesses),
                        /** 用户在设置里显式填的值；-1 = 未设置（走自动）。 */
                        maxMcpProcessesConfigured: typeof current.maxMcpProcesses === 'number'
                            ? current.maxMcpProcesses
                            : -1,
                        /** 是否处于「按需」档（0）：此时由原生 tool 提供能力，MCP 不常驻。 */
                        mcpOnDemand: isOnDemandMcp(current.maxMcpProcesses),
                        /** 空闲回收分钟数（0 = 关闭回收）。 */
                        idleRecycleMinutes: current.idleRecycleMinutes,
                        /** 该设置的下限（界面据此限制输入）。 */
                        idleRecycleMinMinutes: 30,
                        /** 按本机配置算出的推荐上限，界面用它做「推荐最多 N 个」的提示。 */
                        recommendedMaxMcpProcesses: recommendMaxMcpProcesses(cpus().length, freemem()),
                        /**
                         * 机器信息：提示里展示「N 核 / 可用 X GB」，让推荐值**可解释**——
                         * 只报一个数字，用户没法判断它和自己的机器有什么关系。
                         */
                        hostCpuCount: cpus().length,
                        hostFreeMemMB: Math.round(freemem() / (1024 * 1024)),
                        /** CLI 探测结果：usage 段没注入时它是原因之一；undefined = 还没探测完。 */
                        cliAvailable: cliProbe.get().available,
                        /**
                         * 探测失败的**实测原因**（ENOENT / 非零退出 / 超时原文），卡片直接显示。
                         * 早先这里只有布尔，卡片只好把原因写成猜测（「常见原因是宿主没有继承
                         * shell 的 PATH」），排障只能靠翻注册表。
                         */
                        cliProbeError: cliProbe.get().error,
                        /** 上次探测时刻，卡片显示出来，好让「重新探测」有可见反馈。 */
                        cliProbeAt: cliProbe.get().at,
                        /** 实际调用的 CLI 命令（插件配置 command，默认 codegraph）：探测失败时卡片要报出来。 */
                        command: cli.command,
                        indexed: state === 'indexed',
                        indexState: state,
                        // CG70：快照必须读**本实例写的那份**文件，否则换层之后卡片会答
                        // 「文件中还没有托管行」——而实际上行就在 profile 层里、MCP 也挂了。
                        mcp,
                        /**
                         * T6：「这个会话到底有没有工具」的确定答案（含原因与下一步）。工具是
                         * 按会话挂的（per-agent）或全局共享的（managed），但**两种情况下它都可能
                         * 是 0**，而「托管行看起来在」是最容易让人以为工具也在的那种状态。
                         */
                        mcpTools: describeMcpToolState({ status: mcp, mode: effectiveScope, mounts }),
                    });
                    return;
                }
                if (req.method !== 'POST') {
                    writeJson(res, 405, { error: 'method not allowed: ' + String(req.method) });
                    return;
                }
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const path = typeof body.path === 'string' ? body.path.trim() : '';
                if (path === '') {
                    writeJson(res, 400, { error: '缺少 path 参数' });
                    return;
                }
                const invalid = directoryError(path);
                if (invalid !== undefined) {
                    writeJson(res, 400, { error: invalid });
                    return;
                }
                const found = locateIndex(path);
                if (found.state !== 'indexed') {
                    writeJson(res, 400, {
                        error: found.state === 'not-a-project'
                            ? '该目录的 .codegraph/ 里没有索引库，不是 codegraph 项目（家目录最常见：~/.codegraph 是 CLI 自身的安装目录）；请先在项目根目录运行 codegraph init'
                            : '该目录及其祖先都没有 .codegraph/ 索引，请先在项目根目录运行 codegraph init',
                    });
                    return;
                }
                // CG02：绑定的是**索引所在的根**——用户在 monorepo 子目录上点「设为默认项目」，
                // 真正的项目是仓库根；照旧绑定子目录等于把索引钉在半山腰。
                const projectRoot = found.projectPath ?? path;
                // 官方持久化通道：settings.update(entryId) 写进本插件 entry 的 profile patch
                // （volatile 字段），loader 随即发 volatile 更新 → 同步托管行。
                // settings 未就绪时只同步一次（不持久化，重启后回落）。
                if (rt === undefined) {
                    writeJson(res, 500, { error: '插件尚未完成挂载' });
                    return;
                }
                // 「设为默认项目」是一次显式指定：同时关掉跟随，否则下一个会话切换就会把它顶掉
                let persisted = false;
                if (rt.scope !== undefined) {
                    try {
                        await rt.scope.update({ defaultPath: projectRoot, followSession: false });
                        persisted = true;
                    }
                    catch (error) {
                        writeJson(res, 500, { error: '保存默认项目路径失败: ' + (error instanceof Error ? error.message : String(error)) });
                        return;
                    }
                }
                // CG62：必须把**完整的** stored 传进 sync。以前这里传的是
                // `{ defaultPath: projectRoot, followSession: false }` 这个字面量，而 resolveStored
                // 的语义是「传进来的对象里没有的键 → 回落插件配置默认值」——于是每点一次
                // 「设为默认项目」/ 项目胶囊，mcpScope / mcpIntegration / announceToAgent /
                // usageGuidance 四个键都会在**内存里**被静默重置。
                //
                // 为什么这条最阴：settings.yaml 里没丢（写的是合并），所以**重启又「好了」**——
                // 表现为「时好时坏」，且卡片显示的内存值与文件里的用户选择长期不一致。实测
                // （2026-09-23）：勾上 per-agent 后点一次项目胶囊，mcpScope 当场退回 managed、
                // 全局托管行被重新写回、per-agent 挂载被回收；把「公告能力」关掉后同样被打回 true。
                // 上面已经 update 过 settings，get() 拿到的是合并后的完整值；显式覆写这两个键
                // 是为了在 scope.get() 尚未反映本次 update 时也不丢本次意图。
                const outcome = rt.sync({ ...(rt.scope?.get() ?? {}), defaultPath: projectRoot, followSession: false });
                writeJson(res, 200, {
                    ok: true,
                    defaultPath: outcome.defaultPath,
                    effectivePath: outcome.effectivePath,
                    followSession: outcome.current.follow,
                    persisted,
                    mcp: outcome.status,
                    // 与 GET 同口径：卡片切完项目立刻要判断「现在有没有工具」，不该等到下一次
                    // 全量刷新（中间那一帧会让 T6 的警告先消失再出现）。
                    mcpTools: describeMcpToolState({
                        status: outcome.status,
                        mode: rt.scopeDecision?.mode ?? outcome.current.mcpScope,
                        mounts: rt.mounter?.liveCount() ?? 0,
                    }),
                });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/follow',
            handler: async (req, res, peer) => {
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const path = typeof body.path === 'string' ? body.path.trim() : '';
                const rt = runtime();
                if (rt === undefined) {
                    writeJson(res, 500, { error: '插件尚未完成挂载' });
                    return;
                }
                // CG07：上报的路径至少要是个真实目录才收——这条路由紧接着就会 sync() 落盘
                // （改 MCP 服务器的 cwd），而 loopback 围栏挡不住「本机任意进程」，一个任意
                // 字符串不该有资格触碰那份文件。目录存在 ≠ 有效索引：有效性仍由
                // effectiveProjectPath 按 locateIndex 现算，所以索引被删后同样自动回落。
                if (path !== '') {
                    const invalid = directoryError(path);
                    if (invalid !== undefined) {
                        writeJson(res, 400, { error: invalid });
                        return;
                    }
                }
                // 空 path = 当前没有活动会话（或它没有工作目录）：清掉上报值，回落到绑定路径。
                rt.sessionPath = path === '' ? undefined : path;
                if (path !== '')
                    projects.note(path, '活动会话');
                const outcome = rt.sync(rt.scope?.get());
                // 注意：`indexed` 报的是**生效路径**（托管行实际用的目录），而「回落」的判定必须
                // 看**上报的会话目录**——生效路径在回落之后必然是默认路径，用它的索引态会得出
                // 「已索引所以不用提示」，默认路径恰好已索引时就把回落这件事吞了。
                const state = indexState(outcome.effectivePath);
                const sessionState = path === '' ? undefined : indexState(path);
                writeJson(res, 200, {
                    ok: true,
                    sessionPath: rt.sessionPath ?? null,
                    effectivePath: outcome.effectivePath,
                    followSession: outcome.current.follow,
                    defaultPath: outcome.defaultPath,
                    indexed: state === 'indexed',
                    indexState: state,
                    sessionPathState: sessionState,
                    mcp: outcome.status,
                    ...(outcome.current.follow && sessionState !== undefined && sessionState !== 'indexed'
                        ? { note: '会话目录没有可用的 .codegraph/ 索引，托管行 cwd 回落到默认项目' }
                        : {}),
                    ...(outcome.current.follow ? {} : { note: '跟随已关闭，托管行 cwd 保持默认项目' }),
                });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/settings',
            handler: async (req, res, peer) => {
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                // 只认这四个布尔键 + mcpScope + maxMcpProcesses：defaultPath 走 /default-path
                // （它有目录与索引校验），其余安装级旋钮（command / 超时 / indexForce）故意不给写入口。
                const patch = {};
                for (const key of ['announceToAgent', 'usageGuidance', 'mcpIntegration', 'followSession']) {
                    const value = body[key];
                    if (value === undefined)
                        continue;
                    if (typeof value !== 'boolean') {
                        writeJson(res, 400, { error: key + ' 必须是布尔值' });
                        return;
                    }
                    patch[key] = value;
                }
                if (body.maxMcpProcesses !== undefined) { // -1 = 自动（本机推荐值一半）、0 = 按需。非法值**报错**而不是静默回落：这是
                    // 用户显式输入的数字，静默改成别的值会让界面显示与实际生效的不一致。
                    const value = body.maxMcpProcesses;
                    if (typeof value !== 'number' || !Number.isInteger(value) || value < -1) {
                        writeJson(res, 400, { error: 'maxMcpProcesses 必须是整数：-1 = 自动（本机推荐值一半）、0 = 按需、N = 常驻上限' });
                        return;
                    }
                    patch.maxMcpProcesses = value;
                }
                if (body.idleRecycleMinutes !== undefined) {
                    // 0 = 关闭回收；否则最低 30（低于这个值反复 spawn+握手比常驻更费时间）。
                    const value = body.idleRecycleMinutes;
                    if (typeof value !== 'number' || !Number.isInteger(value) || (value !== 0 && value < 30)) {
                        writeJson(res, 400, { error: 'idleRecycleMinutes 必须是 0（关闭）或不小于 30 的整数' });
                        return;
                    }
                    patch.idleRecycleMinutes = value;
                }
                if (body.mcpScope !== undefined) {
                    // 非法模式**报错**而不是静默回落：这是用户显式选择，写进去一个不认识的值会让
                    // 卡片显示的模式与实际生效的不一致（实际由 normalizeMcpScope 回落）。
                    if (typeof body.mcpScope !== 'string' || !MCP_SCOPE_MODES.includes(body.mcpScope)) {
                        writeJson(res, 400, { error: 'mcpScope 必须是 ' + MCP_SCOPE_MODES.join(' / ') + ' 之一' });
                        return;
                    }
                    patch.mcpScope = body.mcpScope;
                }
                if (Object.keys(patch).length === 0) {
                    writeJson(res, 400, { error: '缺少可写字段（announceToAgent / usageGuidance / mcpIntegration / followSession / mcpScope / maxMcpProcesses / idleRecycleMinutes）' });
                    return;
                }
                const rt = runtime();
                if (rt === undefined || rt.scope === undefined) {
                    writeJson(res, 500, { error: '插件尚未完成挂载' });
                    return;
                }
                try {
                    await rt.scope.update(patch);
                }
                catch (error) {
                    writeJson(res, 500, { error: '保存失败: ' + (error instanceof Error ? error.message : String(error)) });
                    return;
                }
                // volatile 更新已经触发过一次 sync；这里再显式同步一次只是兜底
                // （同值幂等：MCP 行无变化不写盘，section 增删也按需跳过）。
                const outcome = rt.sync(rt.scope.get());
                const decision = rt.scopeDecision;
                writeJson(res, 200, {
                    ok: true,
                    announceToAgent: outcome.current.announce,
                    usageGuidance: outcome.current.usage,
                    manageEnabled: outcome.current.manage,
                    followSession: outcome.current.follow,
                    mcpScope: outcome.current.mcpScope,
                    effectiveMcpScope: decision?.mode ?? outcome.current.mcpScope,
                    mcpScopeReason: decision?.reason,
                    effectivePath: outcome.effectivePath,
                    cliAvailable: cliProbe.get().available,
                    cliProbeError: cliProbe.get().error,
                    cliProbeAt: cliProbe.get().at,
                    command: cli.command,
                    mcp: outcome.status,
                    // 同 GET /default-path（T6）：开关改完卡片立即拿到「有没有工具」的确定答案。
                    mcpTools: describeMcpToolState({
                        status: outcome.status,
                        mode: decision?.mode ?? outcome.current.mcpScope,
                        mounts: rt.mounter?.liveCount() ?? 0,
                    }),
                });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/cancel',
            handler: async (req, res, peer) => {
                // 取消正在跑的 CLI 调用（CG05）：卡片在 sync / index / init 进行中提供「取消」
                // 按钮；关标签页的断连由 res close 兜底，这是显式入口。`{}` = 全部取消。
                //
                // CG53：body 走 readPostBody（畸形 / 超限 / 空 body 一律 400），与其余 POST 路由
                // 同一道门禁。此前它用裸 readBody 并把「body 没读出来」当成「没指定路径」——
                // 于是一个被截断的 `{path:"x"}` 会**升级**成「取消全部」，把别的项目正在跑的
                // 索引一起杀掉。CG01 立的规矩（畸形 body ≠ 没指定路径）在这里漏了一条。
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const target = typeof body.path === 'string' ? body.path.trim() : '';
                let cancelled = 0;
                // 同一个 controller 可能登记在多个键下（CG52 的 uninit：请求路径 + 索引根），
                // 按 controller 去重，`cancelled` 报的才是「取消了几个运行」而不是「命中几个键」。
                const aborted = new Set();
                for (const [cwd, controller] of [...activeRuns]) {
                    if (target !== '' && cwd !== target)
                        continue;
                    if (aborted.has(controller))
                        continue;
                    aborted.add(controller);
                    controller.abort();
                    cancelled += 1;
                }
                writeJson(res, 200, { ok: true, cancelled });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/diagnose',
            handler: async (req, res, peer) => {
                // 只读诊断包（ROADMAP P1-b）。刻意只认 GET：它读 daemon 日志、必要时补一次
                // `<command> --version` 探测，语义就是「看当前状态」——与 /reprobe 那种
                // 显式副作用入口分开。
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const rt = runtime();
                const effective = effectiveProjectPath(rt);
                const target = params.get('path')?.trim() || effective;
                // 探测没落地时补一次：诊断包的核心价值就是「CLI 到底能不能跑」，给一个空字段
                // 等于让提问者再猜一轮。已探过就复用（不重复起进程，CG21）。
                //
                // CG54：这一段此前只是注释——代码只读缓存，于是「探测尚未落地」时报告里就是
                // `CLI 探测：尚未探测`，而那句「给一个空字段等于让提问者再猜一轮」正是要避免它
                // （README 的兼容性一节也一直写着「它可能补跑一次探测」）。现在真的补：reprobe 是
                // 幂等的（in-flight 复用同一个 Promise），所以最多起一个子进程；代价是有界的一次
                // 探测等待（CLI_PROBE_TIMEOUT_MS 上限），而这条路由是用户显式点「诊断包」触发的。
                if (cliProbe.get().available === undefined)
                    await cliProbe.reprobe();
                const probe = cliProbe.get();
                const found = locateIndex(target);
                // CG70：本实例写的是**本 profile** 的 patch；诊断包必须报同一份文件，
                // 否则用户按「托管行」那一行去 home 层找，找不到任何东西。
                const mcpFile = mcpPatchFile();
                const mcp = snapshotMcpStatus(cli.command, rt, mcpFile);
                const indexedDir = join(target, INDEX_DIR);
                const indexedProbe = probePath(indexedDir);
                const indexedEntries = indexedProbe.exists ? listEntries(indexedDir) : undefined;
                // codegraph CLI 自己的安装目录：`~/.codegraph`。刻意用 `os.homedir()` 而**不是**
                // 从 `dshHome()` 推回去——CLI 的安装位置只跟用户家目录有关，与 `DSH_HOME`
                // 无关；用 DSH_HOME 推导的话，设过 `DSH_HOME=/custom` 的机器上这里会指向
                // `/custom/../.codegraph`（不存在），而真正的 `~/.codegraph` 恰是「家目录被
                // 误判成已索引项目」那个经典坑的源头，诊断包里最该看见它。
                const codegraphHome = join(homedir(), '.codegraph');
                const lines = [
                    `@hyzyn/dsh-codegraph ${PLUGIN_VERSION} · node ${process.version} · ${process.platform} ${process.arch}`,
                    `时间：${new Date().toISOString()}`,
                    '',
                    `command：${cli.command}`,
                    `CLI 探测：${probe.available === true ? '可用' : probe.available === false ? '不可用' : '尚未探测'}`
                        + (probe.at !== undefined ? `（${new Date(probe.at).toISOString()}）` : ''),
                    ...(probe.error !== undefined && probe.error !== '' ? [`  实测原因：${probe.error}`] : []),
                    `超时：查询 ${cli.cliTimeoutMs === 0 ? '不限时' : cli.cliTimeoutMs + 'ms'}`
                        + ` / 索引 ${cli.indexTimeoutMs === 0 ? '不限时' : cli.indexTimeoutMs + 'ms'} · indexForce=${String(cli.indexForce)}`,
                    '',
                    `诊断目标路径：${target}`,
                    `  索引状态：${found.state}${found.projectPath !== undefined ? `（项目根 ${found.projectPath}）` : ''}`,
                    `  ${INDEX_DIR}/：${!indexedProbe.exists
                        ? '不存在'
                        : indexedEntries === undefined ? '存在但读不到条目' : indexedEntries.join(', ')}`,
                    `托管行生效路径：${effective}`,
                    `会话上报路径：${rt?.sessionPath ?? '(无)'}`,
                    `默认项目路径：${rt?.current.defaultPath ?? currentDefaultPath()}`,
                    `跟随会话：${rt?.current.follow === true ? '开' : '关'} · MCP 联动：${rt?.current.manage === true ? '开' : '关'}`,
                    '',
                    `--- 托管行（${mcpFile}）---`,
                    `mode=${mcp.mode} cwd=${mcp.cwd ?? '(未托管)'} indexed=${String(mcp.indexed)}`
                        + (mcp.cwdExists === false ? ' ⚠ cwd 目录已不存在' : '')
                        + (mcp.note !== undefined ? ` note=${mcp.note}` : ''),
                    '',
                    '--- 托管行原文（只摘 codegraph 相关的两个区块，且已脱敏）---',
                    ...renderPatchExcerpt(),
                    '',
                    `--- codegraph 安装目录 / daemon（${codegraphHome}）---`,
                    `安装目录：${probePath(codegraphHome).exists ? '存在' : '不存在'}`,
                    ...renderDaemons(codegraphHome),
                    '',
                    '--- 最近一次 CLI 失败 ---',
                    lastCliFailure === undefined
                        ? '（本次宿主运行期间没有失败记录）'
                        : `${new Date(lastCliFailure.at).toISOString()} [${lastCliFailure.kind}] ${lastCliFailure.path}\n  ${lastCliFailure.error}`,
                    '',
                    // 采纳率也进诊断包（P1）：报告「codegraph 好像没效果」时，第一个要分清的是
                    // 「模型根本没用它」还是「用了但结果不对」——这一节直接给出答案。
                    '--- 采纳率（本次宿主运行期间，target 路径所属项目）---',
                    (() => {
                        const snapshot = metrics().snapshot();
                        const key = resolveIndexedRoot(target) ?? target;
                        const counts = snapshot.projects[key];
                        if (counts === undefined)
                            return `（${key} 还没有工具调用记录）`;
                        return describeAdoption(summarizeAdoption(key, counts, indexState(key) === 'indexed'));
                    })(),
                    ...(() => {
                        // 其它项目也列一下（有调用才列），免得「主项目 0 次」被读成「完全没记录」
                        const others = metrics().snapshot().summaries.filter((row) => row.exploratory > 0 || row.other > 0);
                        const current = resolveIndexedRoot(target) ?? target;
                        const rest = others.filter((row) => row.project !== current);
                        if (rest.length === 0)
                            return [];
                        return ['其它有记录的项目：', ...rest.map((row) => '  ' + describeAdoption(row))];
                    })(),
                ];
                writeJson(res, 200, {
                    ok: true,
                    path: target,
                    /** 可整段复制（贴 issue / 发给自己存档）的纯文本。 */
                    report: lines.join('\n'),
                });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/metrics',
            handler: async (req, res, peer) => {
                // 采纳率仪表（ROADMAP P1）。只读：统计由 session/event 订阅在内存里累积，
                // 这条路由只把当下的表拍成 JSON——刻意不做持久化（见 collector 的注释）。
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const collector = metrics();
                const requested = params.get('path')?.trim();
                const snapshot = collector.snapshot();
                // 不带 path = 全部项目（按探索次数排序）；带 path = 先按索引根归并（与注入门禁
                // 同口径），于是「卡片上看的那个项目」与「数字属于哪个项目」不会错位。
                if (requested !== undefined && requested !== '') {
                    const key = resolveIndexedRoot(requested) ?? requested;
                    const counts = snapshot.projects[key] ?? emptyCounts();
                    const summary = summarizeAdoption(key, counts, indexState(key) === 'indexed');
                    writeJson(res, 200, {
                        ok: true,
                        path: requested,
                        project: key,
                        summary,
                        text: describeAdoption(summary),
                        since: snapshot.since,
                    });
                    return;
                }
                writeJson(res, 200, { ok: true, summaries: snapshot.summaries, grouped: snapshot.grouped, since: snapshot.since });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/telemetry',
            handler: async (req, res, peer) => {
                // 只读地转达 CLI 自己的遥测状态（P2）。`init` / `index` 会触发上游的匿名用量统计，
                // 而卡片此前既不提示也不给开关——用户点了几十次重建索引，未必知道自己开了什么。
                //
                // 为什么只做**只读转达**而不是给一个开关：那是用户的全局偏好（存在
                // `~/.codegraph/telemetry.json`），由 CLI 自己的 `telemetry on|off` 管；插件替用户
                // 翻这个开关等于越权改别人的全局设置。这里只把「当前是什么」如实显示出来，
                // 再告诉用户去哪儿关。
                if (!guard(req, res, 'GET', peer))
                    return;
                try {
                    const { output } = await run(['telemetry', 'status'], process.cwd(), cli.cliTimeoutMs);
                    // 输出形如「Telemetry: enabled (your saved choice)」「Config: /path/telemetry.json」
                    const enabledMatch = output.match(/Telemetry:\s*(enabled|disabled)/i);
                    writeJson(res, 200, {
                        ok: true,
                        enabled: enabledMatch === null ? undefined : enabledMatch[1].toLowerCase() === 'enabled',
                        output,
                    });
                }
                catch (error) {
                    // 版本较旧没有 telemetry 子命令：如实回报，不猜
                    failCli(res, process.cwd(), error);
                }
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/projects',
            handler: async (req, res, peer) => {
                // 项目列表（P2）：候选来自宿主工作区、活跃会话与插件自己观察到的 cwd，
                // 每条现算索引态。只读；列出的都是「用户真的在这里工作过」的目录，不做全盘扫描。
                if (!guard(req, res, 'GET', peer))
                    return;
                const effective = projects.syncProjects();
                const items = projects.list();
                writeJson(res, 200, {
                    ok: true,
                    projects: items,
                    indexedCount: items.filter((item) => item.indexed).length,
                    effectivePath: effective,
                });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/summary/list',
            handler: async (req, res, peer) => {
                // PS1「项目汇总」：左栏候选清单。与 /projects 共用同一份注册表，差别有两点——
                //  ① 纯只读、**不触发任何探测**：列表页每次挂载都会调它，不能顺带跑 CLI；
                //  ② 每条带 `name`（目录名），左栏直接当显示名，省掉前端再切一次路径。
                // 三个大数字（文件 / 定义 / 关系）等用户选中项目后由 /status 拉——那是详情页的事。
                if (!guard(req, res, 'GET', peer))
                    return;
                const effective = projects.syncProjects();
                const items = projects.list();
                writeJson(res, 200, {
                    ok: true,
                    projects: items,
                    indexedCount: items.filter((item) => item.indexed).length,
                    effectivePath: effective,
                    defaultPath: runtime()?.current.defaultPath ?? null,
                });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/summary/visibility',
            handler: async (req, res, peer) => {
                // PS1 列表项级「显示 / 隐藏」：只改可见性，不动注册记录与索引，所以随时可逆。
                // 隐藏过的项目仍会出现在 summary/list 里（带 hidden:true）——否则全局设置页
                // 就没有恢复入口了。
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const target = typeof body.path === 'string' ? body.path.trim() : '';
                if (target === '') {
                    writeJson(res, 400, { error: '缺少 path 参数' });
                    return;
                }
                if (typeof body.hidden !== 'boolean') {
                    writeJson(res, 400, { error: 'hidden 必须是布尔值' });
                    return;
                }
                if (!projects.setHidden(target, body.hidden)) {
                    writeJson(res, 404, { error: '这个项目还没被登记过: ' + target });
                    return;
                }
                writeJson(res, 200, { ok: true, path: target, hidden: body.hidden, projects: projects.list() });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/summary/rename',
            handler: async (req, res, peer) => {
                // 项目显示名。空字符串 = 恢复目录名；只影响**显示**，注册表的键始终是路径。
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const target = typeof body.path === 'string' ? body.path.trim() : '';
                if (target === '') {
                    writeJson(res, 400, { error: '缺少 path 参数' });
                    return;
                }
                const raw = typeof body.name === 'string' ? body.name.trim() : '';
                if (raw.length > 60) {
                    writeJson(res, 400, { error: '项目名不能超过 60 个字符' });
                    return;
                }
                if (!projects.setDisplayName(target, raw === '' ? undefined : raw)) {
                    writeJson(res, 404, { error: '这个项目还没被登记过: ' + target });
                    return;
                }
                writeJson(res, 200, { ok: true, path: target, name: raw, projects: projects.list() });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/summary/describe',
            handler: async (req, res, peer) => {
                // 手动写「这个项目在做什么」。空字符串 = 清除，交回自动校准。
                // 手写的标记成 `source: 'manual'`，后台校准会跳过它——否则刚写的会被覆盖。
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const target = typeof body.path === 'string' ? body.path.trim() : '';
                if (target === '') {
                    writeJson(res, 400, { error: '缺少 path 参数' });
                    return;
                }
                const text = typeof body.text === 'string' ? body.text.trim() : '';
                if (text.length > 500) {
                    writeJson(res, 400, { error: '描述不能超过 500 个字符' });
                    return;
                }
                const ok = text === ''
                    ? projects.setSummary(target, undefined)
                    : projects.setSummary(target, {
                        text,
                        at: Date.now(),
                        model: 'manual',
                        basis: { fileCount: 0, lastIndexed: '' },
                        source: 'manual',
                    });
                if (!ok) {
                    writeJson(res, 404, { error: '这个项目还没被登记过: ' + target });
                    return;
                }
                writeJson(res, 200, { ok: true, path: target, text, projects: projects.list() });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/summary/generate',
            handler: async (req, res, peer) => {
                // 手动重新生成一个项目的 AI 描述（概览页的「重新生成」按钮）。
                // force：跳过「正在开发」与 24 小时间隔两道闸——用户点了就是明确要现在生成。
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                const target = typeof body.path === 'string' ? body.path.trim() : '';
                if (target === '') {
                    writeJson(res, 400, { error: '缺少 path 参数' });
                    return;
                }
                const result = await generateSummary(target);
                if (!result.ok) {
                    writeJson(res, 502, { error: result.error });
                    return;
                }
                writeJson(res, 200, { ok: true, path: target, text: result.text, projects: projects.list() });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/summary/processes',
            handler: async (req, res, peer) => {
                // 「这个项目现在有几个 MCP 子进程」——纯只读，数据来自 per-agent 挂载台账。
                // `path` 省略时统计全部（管理页用）；给了就只数 root 匹配的那些。
                if (!guard(req, res, 'GET', peer))
                    return;
                const params = queryString(req.url);
                const target = params.get('path')?.trim() ?? '';
                const scope = agentScope();
                const records = scope?.mounter?.records?.() ?? [];
                const matches = records.filter((record) => record.mounted === true
                    && (target === ''
                        || (typeof record.root === 'string' && record.root.toLowerCase() === target.toLowerCase())));
                writeJson(res, 200, {
                    ok: true,
                    path: target,
                    processes: matches.length,
                    agents: matches.map((record) => ({ id: record.id, cwd: record.cwd ?? null, at: record.at })),
                    mode: scope?.decision?.mode ?? 'managed',
                });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/summary/processes/close',
            handler: async (req, res, peer) => {
                // 手动关闭一个项目的常驻进程。
                //
                // 只 detach、**不删注册记录**：下次会话打开时 attach 会按当时的规则重新挂
                // ——这正是「开启还是按当前规则」，所以不需要额外的「已启用/已停用」状态。
                if (!guard(req, res, 'POST', peer))
                    return;
                const body = await readPostBody(req, res);
                if (body === undefined)
                    return;
                // 两种粒度：`agentId` 关单个会话；`path` 关整个项目的所有会话。
                const agentId = typeof body.agentId === 'string' ? body.agentId.trim() : '';
                const target = typeof body.path === 'string' ? body.path.trim() : '';
                if (agentId === '' && target === '') {
                    writeJson(res, 400, { error: '缺少 path 或 agentId 参数' });
                    return;
                }
                const mounter = agentScope()?.mounter;
                if (mounter === undefined || typeof mounter.detachByRoot !== 'function') {
                    writeJson(res, 409, { error: '当前不是 per-agent 模式（managed 下没有按项目独立的进程）' });
                    return;
                }
                if (agentId !== '') {
                    const closed = mounter.detachByAgentId(agentId) ? 1 : 0;
                    writeJson(res, 200, { ok: true, agentId, closed });
                    return;
                }
                const closed = mounter.detachByRoot(target);
                writeJson(res, 200, { ok: true, path: target, closed });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/agents',
            handler: async (req, res, peer) => {
                // P0：per-agent MCP 挂载台账（只读）。回答的是「每个 agent 到底挂上了没、挂在哪个
                // 目录、为什么没挂」——没这个界面时，per-agent 出问题只能靠翻宿主日志。
                if (!guard(req, res, 'GET', peer))
                    return;
                const rt = runtime();
                const decision = agentScope()?.decision;
                const records = agentScope()?.mounter?.records() ?? [];
                writeJson(res, 200, {
                    ok: true,
                    mode: decision?.mode ?? rt?.current.mcpScope ?? DEFAULT_MCP_SCOPE,
                    reason: decision?.reason,
                    // 用户选了 per-agent 但前提不成立时 requested ≠ mode：卡片据此显示「已退回」。
                    requested: rt?.current.mcpScope ?? DEFAULT_MCP_SCOPE,
                    fallback: decision !== undefined && rt !== undefined && decision.mode !== rt.current.mcpScope,
                    mounted: records.filter((record) => record.mounted).length,
                    // 已挂 fiber 数：正常应等于 mounted；不等说明有 fiber 没回收（记录与实例不一致）。
                    live: agentScope()?.mounter?.liveCount() ?? 0,
                    agents: records,
                });
            },
        },
        {
            kind: 'exact',
            path: '/api/dsh-codegraph/reprobe',
            handler: async (req, res, peer) => {
                // guard 已经把住 loopback + POST；重探会真的起一个子进程（<command> --version），
                // 所以这里刻意只认 POST，不让 GET 顺带触发副作用。
                if (!guard(req, res, 'POST', peer))
                    return;
                const result = await cliProbe.reprobe();
                writeJson(res, 200, {
                    ok: true,
                    cliAvailable: result.ok,
                    cliProbeError: result.error,
                    cliProbeAt: result.at,
                    command: cli.command,
                });
            },
        },
    ];
}
/** 不落盘的快照：读盘上真实内容，回答「现在是什么状态」（不推测下次写入的结果）。 */
function snapshotMcpStatus(command, rt, patchFile) {
    const current = rt?.current ?? { defaultPath: process.cwd(), manage: true, announce: true, usage: true, follow: true, mcpScope: DEFAULT_MCP_SCOPE };
    const text = existsSync(patchFile) ? readFileSync(patchFile, 'utf8') : '';
    const lines = text.split('\n');
    // P0：per-agent 生效时盘上就是「已挂起」，快照必须报同一件事，否则卡片会显示
    // 「已在托管」而实际服务器没挂（诊断包也会给出错误的下一步）。
    const perAgent = rt?.scopeDecision?.mode === 'per-agent';
    const status = syncManagedMcpRow(lines, {
        serverName: MCP_SERVER_NAME,
        command,
        targetCwd: effectiveProjectPath(rt),
        manageEnabled: current.manage,
        suspendGlobal: perAgent,
        dryRun: true,
    }).status;
    // 空态自证：托管行为空时 note 要说清「为什么空 / 下一步」（见 withEmptyStateNote）。
    return withEmptyStateNote(status, { perAgent, manageEnabled: current.manage, lines });
}
/**
 * 空态自证：托管行为空时，把「为什么空 / 下一步」写进 `note`（2026-10-24）。
 *
 * 为什么要这一层：`syncManagedMcpRow` 的 note 答的是「文件里是什么」（未索引 / 联动关闭 /
 * 区块解析失败…），而托管行为空的两种**已知空态**还会被读成「这插件坏了」：
 *
 *   1. 本插件托管区块渲染出来是空占位 `- insert: []`（没有可写的真行）：默认项目没有索引，
 *      写不出真行。空占位是**合法状态**、不是坏文件（见 `renderBlockBody`），卡片上那句
 *      「未托管」要配上「下一步点哪个按钮」才可执行；
 *   2. per-agent 生效：全局托管行被挂起（自有区块直接撤销 / MCP 卡片里的行 `disabled: true`），
 *      工具是按 agent 挂的——「没有托管行」**不等于**没有工具，这句得由状态面自己说清，
 *      否则用户会照着「未托管」去修一条本来就不该存在的行。
 *
 * 不写 note 的三种情况（都是有意的，别按「能补就补」改回去）：
 *
 *   - `mode` 不是 `none`：真有行在托管，卡片上的 cwd / disabled 已经把状态说全了，
 *     这里再补一句就是每次刷新都重复一遍的噪声；
 *   - 联动关闭 / 区块解析失败：同步侧那句是**具体诊断**，盖掉会让卡片给出错误的下一步
 *     （例如把一个坏区块解释成「去设默认项目」）；
 *   - 已索引却还空着：那不是「没有已索引的默认项目」，同步侧那句「下次同步会写入」才是实话。
 */
export function withEmptyStateNote(status, input) {
    if (status.mode !== 'none')
        return status;
    if (!input.manageEnabled)
        return status;
    const lines = [...input.lines];
    const ownRange = findBlock(lines, 'dsh-codegraph mcp managed', 'end dsh-codegraph mcp managed');
    const ownParsed = ownRange === null ? undefined : parseBlockRows(lines, ownRange);
    // 区块体读不动（YAML 解析失败 / 不是数组）：那是**坏区块**，同步侧已经点名叫人修，别盖掉。
    if (ownParsed?.error !== undefined)
        return status;
    if (input.perAgent) {
        return { ...status, note: 'per-agent 模式生效中，托管行已挂起（工具按 agent 挂载）' };
    }
    if (ownParsed !== undefined && ownParsed.rows.length === 0 && !status.indexed) {
        return { ...status, note: '没有已索引的默认项目，托管行为空——把当前项目设为默认项目后会自动写入' };
    }
    return status;
}
export function describeMcpToolState(input) {
    const { status, mode, mounts } = input;
    if (mode === 'per-agent') {
        if (mounts > 0) {
            return {
                tools: 1,
                reason: `per-agent 生效中：已为 ${mounts} 个会话各挂一个 MCP 进程（没有 .codegraph/ 索引的会话按设计不挂）`,
            };
        }
        return {
            tools: 0,
            reason: 'per-agent 生效中，但当前没有任何会话挂上 MCP 进程（还没有已索引的会话，或会话尚未创建）'
                + '；刚切换模式时补挂是异步的，稍后再刷新一次',
            nextStep: '在已索引的项目里开一个会话；或在该项目上点「设为默认项目」再开新会话',
        };
    }
    if (status.disabled === true) {
        return {
            tools: 0,
            reason: `托管行处于停用状态（disabled: true），MCP 服务器不会被加载${status.note === undefined ? '' : '：' + status.note}`,
            nextStep: '在卡片上切回 managed（或重新启用该行）后工具才会注册',
        };
    }
    if (status.mode === 'none') {
        return {
            tools: 0,
            reason: `没有已启用的托管行，mcp__codegraph__* 不会注册${status.note === undefined ? '' : '：' + status.note}`,
            nextStep: status.indexed
                ? '把当前项目设为默认项目（卡片上的一键操作），或在该项目里新开一个已索引的会话'
                : '先把一个项目设为默认项目（需已有 .codegraph/ 索引），托管行才会写出来',
        };
    }
    // 行在、但**生效路径**未索引时，工具确实可用，服务的却是行里那个 cwd（同步不会把
    // 好 cwd 改写成未索引目录）。两个字段各自正确，并排读容易误读，所以这里把话说全。
    const scopeNote = status.indexed
        ? ''
        : `；注意：生效路径没有可用索引，这行仍指向 ${status.cwd ?? '原来的 cwd'}（工具可用，但服务的是那个项目）`;
    return {
        tools: 1,
        reason: `托管行已启用（${status.mode}${status.cwd === undefined ? '' : '，cwd=' + status.cwd}），mcp__codegraph__codegraph_explore 可用${scopeNote}`,
    };
}
/* ------------------------------------------------------------------ *
 * 插件本体
 * ------------------------------------------------------------------ */
/**
 * 公告段（order 150）：**一句话**——让模型知道「本机有这个插件、用户提到这些词就把人
 * 引到卡片」。≤70 字符（`test/cli-route.test.ts` 有长度守卫）。
 *
 * 为什么只留一句：卡片有哪些按钮是 UI 细节，模型不执行它们、也不该替用户点（旧版把
 * 索引状态 / 搜索符号 / sync·重建 / 设为默认项目 四个功能列了一遍，327 字；上一版砍到
 * 157 字后仍然只是在背按钮名）。真正的可执行信息只有「引导用户打开 设置 → 插件配置 →
 * Codegraph 卡片」，功能清单留给卡片本身。
 *
 * 与 usage 段的分工：本段讲**卡片**（与索引无关），usage 段讲**工具**（只在已索引时
 * 才有意义）。所以两段的门禁刻意不对等，见 `refreshGuidance` 的注释。
 */
const CODEGRAPH_GUIDANCE = '本机装有 dsh-codegraph；用户提到代码图谱/索引/调用链时，引导他打开 设置 → 插件配置 → Codegraph 卡片';
/** 判断异常是否属于 Cordis 非活跃上下文（已卸载/已销毁的 agent scope）。 */
function isInactiveContextError(error) {
    if (error === null || typeof error !== 'object')
        return false;
    if (error.code === 'INACTIVE_EFFECT')
        return true;
    const message = error.message;
    return typeof message === 'string' && /\binactive\b|INACTIVE_EFFECT/i.test(message);
}
/**
 * 使用指引段（order 151）：只保留**模型真要执行**的三条，≤600 字符（`test/cli-route.test.ts`
 * 有长度守卫）。
 *
 *  1. 何时用它：仓库根有 `.codegraph/` 索引库才算（CLI 自己的 `~/.codegraph` 安装目录
 *     不算——只看目录存在会把家目录判成已索引项目，于是模型去调一个必然报
 *     "No CodeGraph project is loaded" 的工具）；
 *  2. 两个入口：随运行模式对齐真实可见工具名——常驻 MCP 档给 `mcp__codegraph__codegraph_explore`
 *     （PTC `run_code` 内为 `tools.mcp__codegraph__codegraph_explore`，按需传 `projectPath`），
 *     按需档（`maxMcpProcesses = 0`）给本插件动态注册的原生工具 `codegraph_explore`
 *     （PTC `run_code` 内为 `tools.codegraph_explore`，可选 `path`），外加 shell 兜底（`--path`）；
 *  3. 失败怎么办：没有索引就用常规搜索，**别替用户跑 `codegraph init`**（索引是用户的决定）。
 *
 * shell 兜底里的命令名按 `command` 配置渲染，不写死 `codegraph`（安装级旋钮）；`init`
 * 那句刻意保留字面 `codegraph init`——它指的是「上游那个动作」，与用户配的路径无关。
 *
 * 长度口径：默认命令名下常驻档 515 字符、按需档 472 字符（均 ≤520），留出 ≥80 字符余量给
 * 「`command` 被配成绝对路径」那一档（82 字符命令名组装后 ≤588，仍 ≤600）。
 */
export const codegraphUsageGuidance = (command, onDemand = false) => {
    const toolLine = onDemand
        ? '- **Tool**: `codegraph_explore` (`run_code`: `tools.codegraph_explore`, optional `path`).'
        : '- **MCP**: `mcp__codegraph__codegraph_explore` (`run_code`: `tools.mcp__codegraph__codegraph_explore`); pass `projectPath` if asked.';
    return `<!-- CODEGRAPH_START -->
## CodeGraph

In a repo with a \`.codegraph/\` index database at its root (\`~/.codegraph\` install dir does not count), use it before grep/read to find or understand code:

${toolLine}
- **Shell**: \`${command} explore "<query>"\`, \`--path <dir>\` for another project.
- No \`.codegraph/\`? Use normal search; don't run \`codegraph init\` — user's decision.
<!-- CODEGRAPH_END -->`;
};
const plugin = definePlugin({
    name: 'codegraph',
    inject: [],
    apply(ctx, rawConfig, tuning) {
        // settings 可写字段已标 volatile：schema 解析后 `config.<字段>` 是冻结引用
        // `{ get() }` 而不是值本身。先还原成纯数据，后续所有读取按普通值处理。
        const config = plainConfig((rawConfig ?? {}));
        if (config?.enabled === false) {
            // CG14：关闭插件时也要撤销托管行——卡片随路由一起消失后就再也没有撤销入口，
            // 用户只能手改 cordis.patch.yml。manageEnabled:false 的同步只删本插件区块里的行
            // （dsh-mcp 区块里的行是用户自己的，不碰）。失败已在 syncMcpRowOnDisk 内显式报错。
            const { changed, status } = syncMcpRowOnDisk({
                serverName: MCP_SERVER_NAME,
                command: resolveCliConfig(config).command,
                targetCwd: process.cwd(),
                manageEnabled: false,
            }, patchPath(ctx));
            if (changed)
                console.log('[dsh-codegraph] disabled: 已撤销托管行 — ' + (status.note ?? ''));
            return;
        }
        const cli = resolveCliConfig(config);
        const command = cli.command;
        // 安装级默认值；settings 里存过同名键时以 settings 为准（见 resolveStored）。
        const announceDefault = config?.announceToAgent !== false;
        const usageDefault = config?.usageGuidance !== false;
        const manageEnabled = config?.mcpIntegration !== false;
        const followDefault = config?.followSession !== false;
        const mcpScopeDefault = normalizeMcpScope(config?.mcpScope, DEFAULT_MCP_SCOPE);
        /**
         * 本实例的生效设置（CG25）：不再是模块级单例。路由 / 快照经下面的访问口读取
         * **本实例**的 runtime——「同名不同 id」的手写行能让两个实例并存，共享单例时
         * 第二份挂载会覆盖它，第一份路由闭包读到的就是别人的设置。
         */
        let runtimeRef;
        const getRuntime = () => runtimeRef;
        /**
         * CG69：最近一次 sync 用的 settings 快照。
         *
         * agent 服务迟到时要**用同一份设置**重跑一次 sync（只让「事件面可用」这一项变），
         * 否则重跑会退回安装级默认值——那等于把用户在卡片里调过的 defaultPath / 开关
         * 一次性抹掉。两条 sync 实现（settings 分支与 config 兜底）都会在入口写它。
         */
        let lastStored;
        /** 插件是否已卸载：防止迟到的异步回调或 agent fiber 在卸载后继续注册工具或段落。 */
        let unloaded = false;
        const getHostService = (name) => {
            try {
                const reader = ctx.get;
                if (typeof reader === 'function')
                    return reader.call(ctx, name);
                return ctx[name];
            }
            catch {
                return undefined;
            }
        };
        /**
         * 读取会话的实时工作目录：优先走宿主 `workingDirectory.get(session)`（支持运行期
         * `workspace-root/change` 切换），拿不到时回落 `session.header.cwd`。
         */
        const sessionCwdOf = (session) => {
            if (session === null || session === undefined || typeof session !== 'object')
                return undefined;
            try {
                const wd = getHostService('workingDirectory');
                const live = wd?.get?.(session);
                if (typeof live === 'string' && live.trim() !== '')
                    return live.trim();
            }
            catch {
                /* workingDirectory 不可用或形状不符时回落 session.header.cwd */
            }
            const fallback = session.header?.cwd;
            return typeof fallback === 'string' && fallback.trim() !== '' ? fallback.trim() : undefined;
        };
        /**
         * 采纳率收集器（ROADMAP P1）：每实例一份，挂在 ctx 上订阅 session/event。
         *
         * 订阅用 `ctx.on`（不是 `inject`）：`session/event` 是宿主的事件，随 ctx 的
         * effect 生命周期自动解绑，不需要额外 dispose。挂在这里而不是路由里，是因为
         * 事件从会话一开始就流，而路由可能直到用户打开卡片才被访问。
         */
        /**
         * 项目登记表（P2）：创建后立刻用活跃会话 seed 一次，之后由 /follow、/status、
         * /projects 持续补充。seed 用 `sessions.list()`（宿主公开服务，见 registry 注释
         * 里为什么不用 ~/.dsh/sessions 的内部格式）。
         */
        const projectRegistry = createProjectRegistry();
        /*
         * 宿主「工作区」（侧栏那一列）优先并入项目列表：那些目录是用户**已经加过**的，
         * 再让他到 codegraph 里选一次纯属重复劳动。服务是内存缓存（`list()` 同步返回），
         * 所以路由每次打开时重新同步一次即可——新加的工作区不用重启。
         */
        let workspaceRegistry;
        const syncProjects = (sessions = []) => {
            const rt = getRuntime();
            const defaultPath = rt?.current.defaultPath ?? (config.defaultPath?.trim() || process.cwd());
            const effective = rt ? effectiveProjectPath(rt) : defaultPath;
            const sources = [
                [effective, effective === defaultPath ? '默认项目' : '生效路径'],
                [defaultPath, '默认项目'],
                [rt?.sessionPath, '活动会话'],
            ];
            try {
                if (workspaceRegistry) {
                    for (const path of workspaceDirectories(workspaceRegistry))
                        sources.push([path, '宿主工作区']);
                }
            }
            catch (error) {
                // 服务形状随版本可能变：拿不到就少几个候选，不影响其余功能
                console.warn('[dsh-codegraph] 读取宿主工作区失败（项目列表仍会随会话增长）：'
                    + (error instanceof Error ? error.message : String(error)));
            }
            for (const session of sessions)
                sources.push([session?.header?.cwd, '活跃会话']);
            projectRegistry.refresh(sources);
            return effective;
        };
        ctx.inject(['workspaceRegistry'], (wsCtx) => {
            workspaceRegistry = wsCtx.workspaceRegistry;
            syncProjects();
            return () => { workspaceRegistry = undefined; };
        });
        ctx.inject(['sessions'], (sessionCtx) => {
            try {
                const sessions = sessionCtx.sessions;
                syncProjects(sessions?.list?.() ?? []);
            }
            catch (error) {
                // 服务形状随版本可能变：拿不到就少几个候选，不影响其余功能
                console.warn('[dsh-codegraph] 读取活跃会话以初始化项目列表失败（列表仍会随使用增长）：'
                    + (error instanceof Error ? error.message : String(error)));
            }
        });
        const metricsCollector = createMetricsCollector();
        try {
            metricsCollector.attach(ctx);
        }
        catch (error) {
            // 订阅失败不该让整个插件起不来：仪表是观测功能，缺了它其余部分照常工作。
            console.warn('[dsh-codegraph] 采纳率订阅失败（仪表不可用，其余功能不受影响）：'
                + (error instanceof Error ? error.message : String(error)));
        }
        /* ---- P0：per-agent scoped MCP 挂载 ---- *
         * 决策逻辑全在 ./scope.ts（纯函数，可单测）；这里只做三件事：
         *   1. 探测宿主有没有 agent 事件面；
         *   2. 把 agent/created、agent/disposed 接到挂载器上；
         *   3. 模式切换时做互斥（per-agent 生效 → 挂起全局行；切回 managed → 恢复）。
         *
         * 为什么**不**在插件定义里声明 `inject: ['agents']`：本包 `inject: []` 是刻意的
         * （插件在 agent 服务缺席的宿主里也要能挂），声明上去会把「宿主没有 agents」变成
         * 「整插件不加载」。所以用 `ctx.get('agents')` 探测、再用一节 `ctx.inject(['agents'])`
         * 兜住服务迟到（CG69）；两者都拿不到就只是不启用 per-agent。
         */
        let mounter;
        /**
         * 当前生效的「常驻上限」输入值（`ResolvedSettings.maxMcpProcesses` 的镜像）。
         *
         * 为什么不用 apply 期的 `config`：设置是 volatile 的，改完不重挂插件，而 `config`
         * 是挂载时的快照。这里由 `resolved` / `sync` 每次解析后写入，`maxMounts` 闭包现读。
         */
        let maxMcpProcessesNow = config.maxMcpProcesses;
        /** 空闲回收分钟数的镜像：与 `maxMcpProcessesNow` 同源，每次解析后刷新。 */
        let idleRecycleNow = typeof config.idleRecycleMinutes === 'number' ? config.idleRecycleMinutes : 60;
        const getMounter = () => mounter;
        /**
         * 探测状态。刻意是**可重跑**的（不是挂载时锁存一个布尔）：CLI 是后来才装好 / 补丁里的
         * `command` 改成绝对路径之后，用户应当能就地恢复，而不必重启宿主。改的是这里，
         * 卡片那句「刷新本卡片重试」才第一次真的成立。
         */
        const cliProbeState = { available: undefined, error: undefined, at: undefined };
        let injectedAgentsSurface;
        const readAgentSurface = (from) => {
            if (from === undefined && injectedAgentsSurface !== undefined)
                return injectedAgentsSurface;
            const context = (from ?? ctx);
            try {
                const agents = (typeof context.get === 'function' ? context.get('agents') : undefined);
                if (agents !== undefined && typeof agents.list === 'function')
                    return agents;
                if (from !== undefined) {
                    const direct = context.agents;
                    if (direct !== undefined && typeof direct.list === 'function')
                        return direct;
                }
                return undefined;
            }
            catch {
                /* 拿不到服务（形状不符 / 宿主没有它）：按不可用处理 */
                return undefined;
            }
        };
        let agentEventsAvailable = readAgentSurface() !== undefined;
        let promptApi;
        let announceDisposer;
        let rootUsageDisposer;
        let rootUsageText;
        let sawAgentEvent = false;
        const usageAgents = new Map();
        const pendingUsageDisposals = new Set();
        /** 按需登记 / 撤销一个根 scope section；wanted 与实际状态一致时不动作。 */
        const setSection = (disposer, wanted, register) => {
            if (wanted && disposer === undefined && promptApi !== undefined)
                return register(promptApi);
            if (!wanted && disposer !== undefined) {
                try {
                    disposer();
                }
                catch {
                    /* 撤销失败不阻塞：下次 refresh 还会看到旧引用 */
                }
                return undefined;
            }
            return disposer;
        };
        const disposeRootUsage = () => {
            const dispose = rootUsageDisposer;
            rootUsageDisposer = undefined;
            rootUsageText = undefined;
            if (dispose === undefined)
                return;
            try {
                dispose();
            }
            catch {
                /* 撤销根兜底段落失败不阻塞 */
            }
        };
        const trackUsageDisposal = (result) => {
            if (result === null || result === undefined || (typeof result !== 'object' && typeof result !== 'function')) {
                return undefined;
            }
            if (typeof result.then !== 'function')
                return undefined;
            const promise = Promise.resolve(result).then(() => undefined, () => undefined);
            pendingUsageDisposals.add(promise);
            void promise.finally(() => {
                pendingUsageDisposals.delete(promise);
            });
            return promise;
        };
        const disposeUsageRegistration = (registration) => {
            if (registration === undefined || registration.disposed)
                return undefined;
            registration.disposed = true;
            const disposeSection = registration.disposeCurrentSection;
            registration.disposeCurrentSection = undefined;
            if (disposeSection !== undefined) {
                try {
                    disposeSection();
                }
                catch {
                    /* 撤销 section 失败不阻塞 */
                }
            }
            const disposeHandle = registration.disposeHandle;
            registration.disposeHandle = undefined;
            if (disposeHandle === undefined)
                return undefined;
            try {
                return trackUsageDisposal(disposeHandle());
            }
            catch {
                return undefined;
            }
        };
        const disposeAllUsageAgents = async () => {
            disposeRootUsage();
            const entries = [...usageAgents.values()];
            usageAgents.clear();
            const tasks = [...pendingUsageDisposals];
            for (const entry of entries) {
                const registration = entry.registration;
                entry.registration = undefined;
                const task = disposeUsageRegistration(registration);
                if (task !== undefined)
                    tasks.push(task);
            }
            if (tasks.length > 0)
                await Promise.allSettled(tasks);
        };
        const currentUsageConfig = () => {
            const resolved = runtimeRef?.current;
            const usage = resolved?.usage ?? usageDefault;
            const ready = cliProbeState.available === true;
            const text = codegraphUsageGuidance(command, isOnDemandMcp(maxMcpProcessesNow));
            return { ready, usage, text };
        };
        const ensureUsageAgent = (agent) => {
            let entry = usageAgents.get(agent);
            if (entry === undefined) {
                entry = { agent, registration: undefined, inactive: false };
                usageAgents.set(agent, entry);
            }
            return entry;
        };
        const syncUsageForAgent = (entry) => {
            if (unloaded || entry.inactive)
                return undefined;
            const { ready, usage, text } = currentUsageConfig();
            const cwd = sessionCwdOf(entry.agent.session);
            const wanted = ready && usage && cwd !== undefined && indexState(cwd) === 'indexed';
            if (!wanted) {
                const existing = entry.registration;
                if (existing !== undefined) {
                    entry.registration = undefined;
                    disposeUsageRegistration(existing);
                }
                return undefined;
            }
            if (entry.registration !== undefined && entry.registration.text === text) {
                return entry.registration.awaitable;
            }
            if (entry.registration !== undefined) {
                const stale = entry.registration;
                entry.registration = undefined;
                disposeUsageRegistration(stale);
            }
            const agentCtx = entry.agent.ctx;
            if (agentCtx === undefined || agentCtx === null || typeof agentCtx !== 'object')
                return undefined;
            const registration = {
                text,
                disposed: false,
                failed: false,
                disposeCurrentSection: undefined,
                disposeHandle: undefined,
                awaitable: undefined,
            };
            const attachSection = (api) => {
                if (unloaded || registration.disposed || entry.inactive || entry.registration !== registration) {
                    return () => { };
                }
                try {
                    const rawDispose = registerLiteralSection(api, {
                        name: 'plugin:dsh-codegraph:usage',
                        order: 151,
                        text,
                    });
                    let sectionDisposed = false;
                    const disposeSectionOnce = () => {
                        if (sectionDisposed)
                            return;
                        sectionDisposed = true;
                        if (registration.disposeCurrentSection === disposeSectionOnce) {
                            registration.disposeCurrentSection = undefined;
                        }
                        try {
                            rawDispose();
                        }
                        catch {
                            /* 撤销 section 失败不阻塞 */
                        }
                    };
                    if (unloaded || registration.disposed || entry.registration !== registration) {
                        disposeSectionOnce();
                        return () => { };
                    }
                    registration.disposeCurrentSection = disposeSectionOnce;
                    return disposeSectionOnce;
                }
                catch (error) {
                    registration.failed = true;
                    if (isInactiveContextError(error))
                        entry.inactive = true;
                    console.warn('[dsh-codegraph] 注册 agent 使用指引失败：' + (error instanceof Error ? error.message : String(error)));
                    if (entry.registration === registration)
                        entry.registration = undefined;
                    if (registration.disposeHandle !== undefined)
                        disposeUsageRegistration(registration);
                    return () => { };
                }
            };
            if (typeof agentCtx.inject === 'function') {
                let callbackInvoked = false;
                entry.registration = registration;
                let handle;
                try {
                    handle = agentCtx.inject(['systemPrompt'], (subCtx) => {
                        callbackInvoked = true;
                        if (unloaded || registration.disposed || entry.inactive || entry.registration !== registration) {
                            return () => { };
                        }
                        const scopedPrompt = subCtx?.systemPrompt;
                        if (scopedPrompt === undefined || typeof scopedPrompt.section !== 'function')
                            return () => { };
                        return attachSection(scopedPrompt);
                    });
                }
                catch (error) {
                    if (entry.registration === registration)
                        entry.registration = undefined;
                    registration.failed = true;
                    if (isInactiveContextError(error))
                        entry.inactive = true;
                    console.warn('[dsh-codegraph] 订阅 agent systemPrompt 失败：' + (error instanceof Error ? error.message : String(error)));
                    return undefined;
                }
                if (typeof handle === 'function') {
                    registration.disposeHandle = handle;
                }
                else if (handle !== null && handle !== undefined && typeof handle === 'object') {
                    const dispose = handle.dispose;
                    if (typeof dispose === 'function') {
                        registration.disposeHandle = () => dispose.call(handle);
                    }
                    const then = handle.then;
                    if (typeof then === 'function') {
                        registration.awaitable = handle;
                    }
                }
                if (registration.failed || unloaded) {
                    if (entry.registration === registration)
                        entry.registration = undefined;
                    disposeUsageRegistration(registration);
                    return undefined;
                }
                if (callbackInvoked) {
                    if (registration.disposeCurrentSection === undefined && registration.disposeHandle === undefined && entry.registration === registration) {
                        entry.registration = undefined;
                    }
                    return registration.awaitable;
                }
                if (registration.disposeHandle !== undefined)
                    return registration.awaitable;
                if (entry.registration === registration)
                    entry.registration = undefined;
            }
            const directPrompt = agentCtx.systemPrompt;
            if (directPrompt !== undefined && typeof directPrompt.section === 'function') {
                entry.registration = registration;
                attachSection(directPrompt);
                if (registration.failed || unloaded) {
                    if (entry.registration === registration)
                        entry.registration = undefined;
                    disposeUsageRegistration(registration);
                }
            }
            return undefined;
        };
        const onAgentCreatedUsage = (agent) => {
            if (unloaded)
                return undefined;
            sawAgentEvent = true;
            disposeRootUsage();
            const entry = ensureUsageAgent(agent);
            const awaitable = syncUsageForAgent(entry);
            if (awaitable === undefined)
                return undefined;
            return Promise.resolve(awaitable).then(() => undefined, (error) => {
                if (isInactiveContextError(error))
                    entry.inactive = true;
                console.warn('[dsh-codegraph] 等待 agent 使用指引挂载失败（不影响会话创建）：'
                    + (error instanceof Error ? error.message : String(error)));
            });
        };
        const onAgentDisposedUsage = (agent) => {
            const entry = usageAgents.get(agent);
            if (entry === undefined)
                return;
            usageAgents.delete(agent);
            const registration = entry.registration;
            entry.registration = undefined;
            disposeUsageRegistration(registration);
        };
        const syncUsageForSession = (session) => {
            if (unloaded || session === null || session === undefined || typeof session !== 'object')
                return;
            const sessionId = typeof session.id === 'string'
                ? session.id
                : '';
            const matchesSession = (agent) => agent.session === session || (sessionId !== '' && (agent.session?.id === sessionId || agent.id === sessionId));
            const matched = new Set();
            const agentSurface = readAgentSurface();
            if (agentSurface !== undefined) {
                try {
                    for (const agent of agentSurface.list?.() ?? []) {
                        if (matchesSession(agent))
                            matched.add(ensureUsageAgent(agent));
                    }
                }
                catch {
                    /* agents.list 不可用时仅同步已跟踪的 agent */
                }
            }
            for (const entry of usageAgents.values()) {
                if (matchesSession(entry.agent))
                    matched.add(entry);
            }
            if (matched.size > 0)
                disposeRootUsage();
            for (const entry of matched) {
                syncUsageForAgent(entry);
            }
        };
        /** 按两套门禁刷新公告段与使用指引段（幂等，可反复调用）。 */
        const refreshGuidance = () => {
            if (unloaded)
                return;
            const resolved = runtimeRef?.current;
            const announce = resolved?.announce ?? announceDefault;
            const { ready, usage, text } = currentUsageConfig();
            if (promptApi !== undefined) {
                announceDisposer = setSection(announceDisposer, announce, (api) => registerLiteralSection(api, { name: 'plugin:dsh-codegraph', order: 150, text: CODEGRAPH_GUIDANCE }));
            }
            const agentSurface = readAgentSurface();
            const hasAgentScope = agentSurface !== undefined || sawAgentEvent || usageAgents.size > 0;
            if (!hasAgentScope) {
                if (promptApi === undefined)
                    return;
                const indexed = indexState(effectiveProjectPath(runtimeRef)) === 'indexed';
                const wanted = ready && usage && indexed;
                if (wanted && rootUsageDisposer !== undefined && rootUsageText !== text) {
                    disposeRootUsage();
                }
                if (wanted && rootUsageDisposer === undefined) {
                    rootUsageDisposer = registerLiteralSection(promptApi, {
                        name: 'plugin:dsh-codegraph:usage',
                        order: 151,
                        text,
                    });
                    rootUsageText = text;
                }
                else if (!wanted && rootUsageDisposer !== undefined) {
                    disposeRootUsage();
                }
                return;
            }
            disposeRootUsage();
            if (agentSurface !== undefined) {
                try {
                    for (const agent of agentSurface.list?.() ?? []) {
                        ensureUsageAgent(agent);
                    }
                }
                catch {
                    /* agents.list 形状不符时仅同步已跟踪的 agent */
                }
            }
            for (const entry of [...usageAgents.values()]) {
                syncUsageForAgent(entry);
            }
        };
        mounter = createAgentMounter({
            // 可选依赖：宿主没装 dsh-mcp-client 时 undefined（走 managed 的宿主本来也就没有它）。
            // 用变量式 specifier 而不是字面量 import()，让打包器别把它内联进产物——
            // 这个包在本包的 peerDependenciesMeta 里是 optional。
            //
            // **必须是宿主那一份**（不是「随便一份」）：`dsh-mcp-client` 的 serverName 占用、
            // 工具注册、scope 判定都经 `dsh-scope` 的 `kScope`，而那是**模块内局部 Symbol**
            // （`dsh-scope/lib/index.js:229`）。解析到第二份 dsh-scope 副本时，所有 `scopeOf()`
            // 都返回 undefined，per-agent 隔离会**静默退化成「都算根 scope」**——两个 agent
            // 抢同一个 serverName，第二个必失败。实测本仓库的链接（plugins → 运行时 store）
            // 两侧解析到同一个文件；`scripts/link-dsh-runtime.mjs` 负责维持这件事，所以
            // 加依赖后必须重跑它（它按目录里已存在的包名遍历）。
            loadClient: async () => {
                try {
                    const specifier = '@deepseek-ai/dsh-mcp-client';
                    return await import(__rewriteRelativeImportExtension(specifier));
                }
                catch (error) {
                    console.warn('[dsh-codegraph] 载入 @deepseek-ai/dsh-mcp-client 失败（per-agent 不可用，可切回 managed）：'
                        + (error instanceof Error ? error.message : String(error)));
                    return undefined;
                }
            },
            serverName: MCP_SERVER_NAME,
            command,
            cliAvailable: () => cliProbeState.available,
            resolveRoot: resolveIndexedRoot,
            isIndexed: (cwd) => indexState(cwd) === 'indexed',
            // volatile：每次挂载现读当前设置，改完不用重挂插件就生效。
            maxMounts: () => effectiveMaxMcpProcesses(maxMcpProcessesNow),
            logger: { log: (message) => console.log(message), warn: (message) => console.warn(message) },
        });
        /**
         * agent 事件接线。刻意**不 await**挂载：agent/created 是 serial 派发
         * （`dsh-agent:545` 走 `ctx.serial`），在这里等一次 spawn+握手会拖慢会话创建，而
         * codegraph 是可选能力。挂载失败只记日志（见 createAgentMounter 的注释）。
         */
        try {
            const on = ctx.on;
            on.call(ctx, 'agent/created', (...args) => {
                const agent = args[0]?.agent;
                if (agent === undefined)
                    return;
                // CG50：挂载模式必须用**生效**的裁决（scopeDecision.mode），不是用户想要的
                // （current.mcpScope）。两者不等时 resolveScopeMode 已经明确退回 managed 并给出
                // 原因，此时再按 wanted 挂载，等于把「已退回」那句话当没说：
                //   - mcpIntegration:false → 裁决是「两种模式都不挂」，实际却照挂；
                //   - 区块外手工行 → 裁决是「插件无权顶掉用户的显式配置」，实际与手工行并存，
                //     没有索引的 agent 照样会继承到全局那行的项目上下文（正是 P0 要消除的漂移）。
                // 裁决未落地时回落 managed（保守：不挂载）。apply 里的兜底 effect 是同步跑的，
                // 所以实际路径上裁决总是先于 agent/created 存在。
                const mounter = getMounter();
                if (mounter !== undefined) {
                    // env 的同步预注入必须先于 per-agent 子进程 spawn（射程与实测边界见 env-gate.ts）。
                    whenEnvReady(ctx, () => {
                        mounter.attach(agent, runtimeRef?.scopeDecision?.mode ?? DEFAULT_MCP_SCOPE);
                    });
                }
                return onAgentCreatedUsage(agent);
            });
            on.call(ctx, 'agent/disposed', (...args) => {
                const agent = args[0]?.agent;
                if (agent === undefined)
                    return;
                getMounter()?.detach(agent);
                onAgentDisposedUsage(agent);
            });
        }
        catch (error) {
            agentEventsAvailable = false;
            console.warn('[dsh-codegraph] agent 事件订阅失败（per-agent 模式不可用，保持 managed）：'
                + (error instanceof Error ? error.message : String(error)));
        }
        /**
         * 子进程生命周期兜底：**插件卸载/重载时不留孤儿进程**。
         *
         * 实测（2026-12-06）：热重载十几次之后，系统里挂着一个 1.78GB 的
         * `codegraph serve --mcp`，父进程早已消失——`dsh-mcp-client` 的 fiber.dispose
         * 并不总能把它带走。于是分成两道清理：
         *   ① 启动后 5 秒（避开启动高峰）：只杀**父进程已死**的孤儿，绝不碰活着的会话；
         *   ② 本插件卸载时：先让正常 dispose 走 1.5 秒，再把**本插件挂载过的项目路径**
         *      对应的进程收干净。
         *
         * 两处都是 fire-and-forget，清理失败只记日志——子进程收尾不该影响插件启动或退出。
         */
        ctx.effect(() => {
            /*
             * 测试环境直接跳过：这里会起 PowerShell / ps 去枚举系统进程，既拖慢用例，
             * 也会把探测超时、用例超时这些计时器搅乱（实测让 CG65 与一个 20s 用例变红）。
             * 清理逻辑依赖真实系统进程表，本来也不适合在单测里覆盖。
             */
            if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') {
                // 进程清理跳过，但**注册表落盘不能跳过**：这是卸载路径上唯一的 flush 点。
                return () => { projectRegistry.flush(); };
            }
            const startupTimer = setTimeout(() => {
                void killOrphanMcpProcesses((message) => console.log(message)).catch(() => { });
            }, 5000);
            startupTimer.unref?.();
            return () => {
                /*
                 * 先把注册表挂起的写入落盘（`note`/`setHidden`/`setSummary` 走 500ms 防抖，
                 * 定时器还 unref 了）。不在这里 flush 的话，「点了隐藏 / 刚生成完描述」之后
                 * 500ms 内发生的重载或退出会把那次改动丢掉——表现就是「关掉的项目又回来了」。
                 */
                projectRegistry.flush();
                clearTimeout(startupTimer);
                // 卸载前先把「还活着的项目」记下来：卸载后挂载表会被清空，之后就不知道该收哪些。
                const roots = [...new Set((getMounter()?.records() ?? [])
                        .filter((record) => record.mounted === true && typeof record.root === 'string')
                        .map((record) => record.root))];
                getMounter()?.detachAll();
                const cleanupTimer = setTimeout(() => {
                    void killOrphanMcpProcesses((message) => console.log(message)).catch(() => { });
                    void killMcpProcessesForRoots(roots, (message) => console.log(message)).catch(() => { });
                }, 1500);
                cleanupTimer.unref?.();
            };
        });
        let toolsApi;
        let onDemandToolDisposer;
        const isToolsRegistryApi = (value) => value !== null && value !== undefined && typeof value === 'object' && typeof value.register === 'function';
        const readToolsSurface = (from) => {
            const holder = (from ?? ctx);
            if (from !== undefined) {
                try {
                    if (isToolsRegistryApi(holder.tools))
                        return holder.tools;
                }
                catch {
                    /* 回落 get('tools') */
                }
            }
            try {
                const fetched = holder.get?.('tools');
                return isToolsRegistryApi(fetched) ? fetched : undefined;
            }
            catch {
                return undefined;
            }
        };
        const disposeOnDemandTool = () => {
            const dispose = onDemandToolDisposer;
            onDemandToolDisposer = undefined;
            if (dispose === undefined)
                return;
            try {
                dispose();
            }
            catch {
                /* 工具注销失败不阻塞 */
            }
        };
        const onDemandExploreTool = {
            name: 'codegraph_explore',
            description: 'Query the CodeGraph symbol index for the current project (symbols, callers, '
                + 'callees, impact) and get the relevant source plus its call path. '
                + 'Runs on demand: the CLI starts for this call and exits afterwards.',
            parameters: {
                type: 'object',
                properties: {
                    query: {
                        type: 'string',
                        description: 'A natural-language question, or the symbol / file names to look up.',
                    },
                    path: {
                        type: 'string',
                        description: 'Project directory to query; defaults to the current session project.',
                    },
                },
                required: ['query'],
            },
            output: {
                schema: { type: 'string' },
                render: (_args, value) => [{ type: 'text', text: String(value ?? '') }],
            },
            // explore 要读整个索引；给足预算（与 CLI 查询超时同档）。
            timeoutMs: DEFAULT_CLI_TIMEOUT_MS,
            // 每次调用是一个独立进程，互不共享状态。
            isConcurrencySafe: () => true,
            execute: async (args, exec) => {
                const raw = args;
                const query = typeof raw?.query === 'string' ? raw.query.trim() : '';
                if (query === '')
                    throw new Error('缺少 query 参数');
                const requested = typeof raw?.path === 'string' ? raw.path.trim() : '';
                const agentCwd = requested === '' ? sessionCwdOf(exec?.agent?.session) : undefined;
                const cwd = requested !== ''
                    ? requested
                    : agentCwd !== undefined
                        ? (resolveIndexedRoot(agentCwd) ?? agentCwd)
                        : (runtimeRef === undefined ? process.cwd() : effectiveProjectPath(runtimeRef));
                // explore 输出是 markdown（不是 JSON），所以直接拿原文，与 /explore 路由同源。
                return await runCodegraph(cli.command, exploreArgs(cwd, query), cwd, cli.cliTimeoutMs, exec.signal);
            },
        };
        const syncOnDemandTool = () => {
            if (unloaded)
                return;
            if (!isOnDemandMcp(maxMcpProcessesNow)) {
                disposeOnDemandTool();
                return;
            }
            if (onDemandToolDisposer !== undefined || toolsApi === undefined)
                return;
            try {
                const dispose = toolsApi.register(onDemandExploreTool);
                if (typeof dispose === 'function')
                    onDemandToolDisposer = dispose;
            }
            catch (error) {
                console.warn('[dsh-codegraph] 注册按需工具失败：' + (error instanceof Error ? error.message : String(error)));
            }
        };
        ctx.inject(['tools'], (toolsCtx) => {
            if (unloaded)
                return () => { };
            const nextTools = readToolsSurface(toolsCtx);
            if (nextTools === undefined)
                return () => { };
            // 若初始 ctx.get('tools') 已经注册过，先撤销再经 toolsCtx 重挂，避免同名冲突并跟随 tools 生命周期。
            disposeOnDemandTool();
            toolsApi = nextTools;
            syncOnDemandTool();
            return () => {
                disposeOnDemandTool();
                if (toolsApi === nextTools)
                    toolsApi = undefined;
            };
        });
        // 插件级无条件生命周期：兼顾未路由 tools 的最小宿主，并在卸载时统一回收按需工具与全部 per-agent usage fiber。
        ctx.effect(() => {
            if (toolsApi === undefined) {
                toolsApi = readToolsSurface();
                syncOnDemandTool();
            }
            return async () => {
                unloaded = true;
                disposeOnDemandTool();
                toolsApi = undefined;
                await disposeAllUsageAgents();
            };
        }, 'dsh-codegraph: usage and on-demand tool lifecycle');
        // 监听运行期工作目录变更，按会话重新对齐对应 agent 的使用指引。
        ctx.effect(() => {
            const on = ctx.on;
            if (typeof on !== 'function')
                return () => { };
            let dispose;
            try {
                dispose = on.call(ctx, 'session/event', (...args) => {
                    const session = args[0];
                    const event = args[1];
                    if (event?.type !== 'workspace-root/change')
                        return;
                    syncUsageForSession(session);
                });
            }
            catch (error) {
                console.warn('[dsh-codegraph] 订阅 workspace-root/change 失败：'
                    + (error instanceof Error ? error.message : String(error)));
                return () => { };
            }
            return () => {
                if (typeof dispose === 'function')
                    dispose();
            };
        }, 'dsh-codegraph: usage workspace-root/change');
        /* ================== AI 项目描述（概览页「这个项目在做什么」） ================== */
        /**
         * 生成/刷新一个项目的 AI 描述。
         *
         * 三个刻意的边界：
         *   ① 只有「正在开发」（索引后仍有改动，或索引时间变了）才值得调模型——闲着的
         *      项目不烧 token，这也正是「项目正在开发的时候才校准」的落地方式；
         *   ② 同一项目两次生成至少间隔 `summaryIntervalHours`（默认 24h），`force` 可绕过；
         *   ③ 失败**不动旧描述**——把已经写好的那句清掉，比写一句差的更糟。
         */
        const generateProjectSummary = async (projectPath, options) => {
            const existing = projectRegistry.list().find((entry) => entry.path === projectPath);
            if (existing === undefined)
                return { ok: false, error: '项目还没登记' };
            if (!options.force && existing.summary !== undefined
                && Date.now() - existing.summary.at < options.intervalHours * 3600_000) {
                return { ok: false, error: '距上次校准不足 ' + options.intervalHours + ' 小时' };
            }
            let status;
            try {
                const output = await runCodegraph(cli.command, ['status', '--json', '--', projectPath], projectPath, cli.cliTimeoutMs);
                status = JSON.parse(output);
            }
            catch (error) {
                return { ok: false, error: '读取索引状态失败：' + (error instanceof Error ? error.message : String(error)) };
            }
            const pendingRaw = status.pendingChanges;
            const pending = typeof pendingRaw === 'object' && pendingRaw !== null
                ? pendingRaw
                : {};
            const pendingTotal = Number(pending.added ?? 0) + Number(pending.modified ?? 0) + Number(pending.removed ?? 0);
            const lastIndexed = String(status.lastIndexed ?? '');
            const indexMoved = existing.summary !== undefined
                && existing.summary.basis.lastIndexed !== ''
                && existing.summary.basis.lastIndexed !== lastIndexed;
            // 没有开发活动就不调模型（force 是用户手动点「重新生成」，必须放行）。
            if (!options.force && pendingTotal === 0 && !indexMoved) {
                return { ok: false, error: '项目最近没有开发活动' };
            }
            const facts = readProjectFacts(projectPath, existing.name);
            const prompt = buildSummaryMessages(facts, status);
            const llm = getHostService('llm');
            if (llm === undefined || typeof llm.stream !== 'function') {
                return { ok: false, error: '宿主没有 llm 服务' };
            }
            const selectionService = getHostService('agentDefaultModel');
            let selection = {};
            try {
                selection = (selectionService?.currentSelection?.() ?? {});
            }
            catch {
                selection = {};
            }
            const provider = typeof selection.provider === 'string' ? selection.provider : '';
            const model = typeof selection.model === 'string' ? selection.model : '';
            if (provider === '' || model === '') {
                return { ok: false, error: '拿不到宿主当前默认模型（agentDefaultModel）' };
            }
            let text = '';
            try {
                const stream = llm.stream({
                    provider,
                    model,
                    system: prompt.system,
                    messages: [{ role: 'user', content: [{ type: 'text', text: prompt.user }] }],
                    /*
                     * 预算给足 2000：主力模型可能是**推理型**，thinking 与正文共用 maxTokens。
                     * 实测 300 会把正文截成「由 dsh-plugin-k」；900 在「20 个目录 + 长 README」
                     * 的材料上仍会撞 max-tokens。材料这边同步砍到 14 个目录 / 300 字 README，
                     * 两头收紧才稳定。描述本身只几十字，多给的预算不会被浪费。
                     */
                    maxTokens: 2000,
                    temperature: 0,
                });
                for await (const raw of stream) {
                    const chunk = raw;
                    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
                        text += chunk.text;
                    }
                    else if (chunk.type === 'finish') {
                        const kind = chunk.reason?.kind;
                        // max-tokens 也是失败：半句话比没有更糟（用户会当成完整结论）。
                        if (kind === 'error' || kind === 'aborted' || kind === 'max-tokens') {
                            const reason = typeof chunk.failure?.message === 'string'
                                ? chunk.failure.message
                                : String(kind ?? '未知');
                            return { ok: false, error: '模型调用未正常结束：' + reason };
                        }
                    }
                }
            }
            catch (error) {
                return { ok: false, error: '模型调用异常：' + (error instanceof Error ? error.message : String(error)) };
            }
            // 清洗：压成一行、去掉模型爱加的引号，再截到 120 字（提示词说的是 60，模型偶尔会超）。
            const cleaned = text
                .replace(/[\r\n]+/g, ' ')
                .replace(/^[\s"'“”「」]+/, '')
                .replace(/[\s"'“”「」]+$/, '')
                .trim()
                .slice(0, 120);
            // 太短的一律当失败：实测出现过被截断成「由 dsh-plugin-k」的半句话，
            // 存进去会被当成完整结论展示。
            if (cleaned.length < 8) {
                return { ok: false, error: '模型返回的描述过短（' + cleaned.length + ' 字），已丢弃' };
            }
            projectRegistry.setSummary(projectPath, {
                text: cleaned,
                at: Date.now(),
                model: provider + '/' + model,
                basis: { fileCount: Number(status.fileCount ?? 0), lastIndexed },
                source: 'ai',
            });
            return { ok: true, text: cleaned };
        };
        /**
         * 后台校准：每 30 分钟挑**一个**「开发中且到期」的项目生成描述。
         *
         * 一次只做一个——多项目同时调模型会挤占用户自己的请求，而描述本来就不急着更新。
         * 定时器 unref，不让它拖住宿主退出。
         */
        ctx.effect(() => {
            const intervalMs = 30 * 60_000;
            const timer = setInterval(() => {
                void (async () => {
                    if (config.summaryAi === false)
                        return;
                    const hours = typeof config.summaryIntervalHours === 'number' && config.summaryIntervalHours > 0
                        ? config.summaryIntervalHours
                        : 24;
                    const now = Date.now();
                    const candidate = projectRegistry.list()
                        .filter((entry) => entry.hidden !== true && entry.indexed)
                        // 用户手改过的描述不再自动覆盖——那是他明确写下的内容。
                        .filter((entry) => entry.summary?.source !== 'manual')
                        .filter((entry) => entry.summary === undefined || now - entry.summary.at >= hours * 3600_000)
                        // 最近打开的优先：它更可能正是用户此刻在看的项目。
                        .sort((a, b) => a.seenAgoMs - b.seenAgoMs)[0];
                    if (candidate === undefined)
                        return;
                    const result = await generateProjectSummary(candidate.path, { force: false, intervalHours: hours });
                    // 「没有开发活动 / 还没到期」是常态，不打日志；其它错误才值得记。
                    if (!result.ok
                        && !result.error.includes('没有开发活动')
                        && !result.error.includes('不足')) {
                        console.warn('[dsh-codegraph] 生成项目描述失败（' + candidate.name + '）：' + result.error);
                    }
                })();
            }, intervalMs);
            timer.unref?.();
            return () => clearInterval(timer);
        });
        /* ================== 空闲回收（MCP 进程） ================== */
        /**
         * agent id → 最后一次真正用到 codegraph 工具的时刻。
         *
         * 常驻进程要把整个索引装进内存，占用量远高于空 Node 基线——所以「不用了就把
         * 内存还回去」比任何时候都重要。
         */
        const lastCodegraphUse = new Map();
        /** 被空闲回收过的 agent id：下次它发消息时要按当时的规则重新挂上。 */
        const idleReclaimed = new Set();
        ctx.effect(() => {
            const on = ctx.on;
            if (typeof on !== 'function')
                return () => { };
            let dispose;
            try {
                dispose = on.call(ctx, 'session/event', (...args) => {
                    const session = args[0];
                    const sessionId = typeof session?.id === 'string' ? session.id : '';
                    if (sessionId === '')
                        return;
                    const event = args[1];
                    if (event === null || typeof event !== 'object')
                        return;
                    // 「用过」的判据：MCP 工具叫 `mcp__codegraph__*`，按需档的原生工具叫
                    // `codegraph_*`——两种都要算，否则切到按需档后回收计时永远不动。
                    if (event.type === 'tool/call') {
                        const name = typeof event.data?.name === 'string' ? event.data.name : '';
                        if (name.startsWith('mcp__codegraph__') || name.startsWith('codegraph_')) {
                            lastCodegraphUse.set(sessionId, Date.now());
                        }
                        return;
                    }
                    // 被回收过的会话又发消息了 → 按**当时的规则**重新挂。
                    //
                    // 时序代价：这条事件与「宿主组装工具列表」谁先谁后不由插件决定，所以**本回合**
                    // 模型可能仍看不到 codegraph 工具，下一条消息才恢复。这是空闲回收的固有代价，
                    // 不做「假装工具还在」的假象。
                    if (event.type !== 'user/message')
                        return;
                    if (!idleReclaimed.has(sessionId))
                        return;
                    idleReclaimed.delete(sessionId);
                    const agents = getHostService('agents');
                    const agent = agents?.get?.(sessionId);
                    if (agent === undefined || agent === null)
                        return;
                    whenEnvReady(ctx, () => {
                        const mounter = getMounter();
                        if (mounter === undefined)
                            return;
                        mounter.attach(agent, runtimeRef?.scopeDecision?.mode ?? DEFAULT_MCP_SCOPE);
                        console.log('[dsh-codegraph] 空闲回收后重新挂载：' + sessionId);
                    });
                });
            }
            catch (error) {
                console.warn('[dsh-codegraph] 订阅 session/event 失败（空闲回收不可用）：'
                    + (error instanceof Error ? error.message : String(error)));
                return () => { };
            }
            return () => {
                if (typeof dispose === 'function')
                    dispose();
            };
        });
        /**
         * 每分钟扫一次挂载表，回收「超过 N 分钟没用过」的会话。
         *
         * 一分钟一轮是**检查频率**，真正多久回收由 `idleRecycleNow` 决定（默认 60 分钟，
         * 最低 30）。检查本身只遍历几十条记录，开销可以忽略。
         */
        ctx.effect(() => {
            const timer = setInterval(() => {
                // 0 = 关闭回收；其它值下限 30——低于 30 反复 spawn+握手比常驻更费时间。
                const minutes = idleRecycleNow === 0 ? 0 : Math.max(30, Number(idleRecycleNow) || 60);
                if (minutes === 0)
                    return;
                const mounter = getMounter();
                if (mounter === undefined)
                    return;
                const now = Date.now();
                for (const record of mounter.records()) {
                    if (record.mounted !== true)
                        continue;
                    // 从没用过时按「挂载时刻」起算，刚挂上的不会立刻被回收。
                    const last = Math.max(lastCodegraphUse.get(record.id) ?? 0, record.at);
                    if (now - last < minutes * 60_000)
                        continue;
                    if (!mounter.detachByAgentId(record.id))
                        continue;
                    idleReclaimed.add(record.id);
                    lastCodegraphUse.delete(record.id);
                    console.log('[dsh-codegraph] 空闲回收：' + record.id + ' 已 '
                        + Math.round((now - last) / 60_000) + ' 分钟未用 codegraph，MCP 进程已释放');
                }
            }, 60_000);
            timer.unref?.();
            return () => clearInterval(timer);
        });
        /**
         * CG69：**agent 服务迟到**时补一次裁决（上面那次 apply 期探测的兜底）。
         *
         * 为什么要它：apply 期 `ctx.get('agents')` 只回答「此刻 ACTIVE 没有」，而 loader
         * 用 `Promise.all` **并发**创建 entry、行序不构成加载顺序——抽样落到 LOADING 窗口里
         * 就会得到 `agentEventsAvailable = false`，被 `resolveScopeMode` 永久退回 managed。
         * 真机事故（2026-10-21，桌面端 0.2.1-rc.1）：插件重载后同一进程里**新建**的会话
         * 全部没有 `mcp__codegraph__*`，`/agents` 台账 count=0，而几小时前同样的会话是好的。
         * 所以 `agentEventsAvailable` 必须是**可复用**的事实，不是一次性快照。
         *
         * 用一节 `ctx.inject(['agents'])` 而不是订 `internal/service`：inject 是 cordis 官方的
         * 可重入机制（`registry.ts` → `plugin({ inject })`，依赖齐了才跑、`_refresh()` 重跑），
         * 语义与「宿主真有这个服务」严格同级，也不必依赖 `internal/*` 的内部形状。插件顶层的
         * `inject: []` **保持不变**：这个包在 agent 服务缺席的宿主里照样要能挂，写进顶层就
         * 变成「整插件不加载」——那正是当初选 `ctx.get` 的理由，不是要推翻它。
         *
         * 顺序刻意不假设：inject 回调既可能**同步**跑（服务早就 ACTIVE），也可能**晚于**上面的
         * 事件接线。所以补挂不内联，而是统一走 `refreshAgentSurface()` 重跑一次 sync，由
         * `applyScopeMode` 的「模式变了才动手」判据兜住幂等——谁先谁后都收敛到同一结果。
         */
        let refreshAgentSurface = () => { };
        ctx.inject(['agents'], (agentsCtx) => {
            if (unloaded)
                return () => { };
            const surface = readAgentSurface(agentsCtx);
            if (surface === undefined)
                return () => { };
            injectedAgentsSurface = surface;
            if (!agentEventsAvailable) {
                agentEventsAvailable = true;
                console.log('[dsh-codegraph] agent 服务已就绪（apply 期探测未命中，退回 managed 的裁决已重新计算）');
                refreshAgentSurface();
            }
            else {
                refreshGuidance();
            }
            return () => {
                if (injectedAgentsSurface === surface)
                    injectedAgentsSurface = undefined;
            };
        });
        /**
         * 模式切换的副作用：per-agent 生效时**已经活着**的 agent 也要补挂（不是只对之后
         * 创建的 agent 生效），切回 managed 时立刻回收全部 scope 挂载。
         *
         * 只对「模式真的变了」动手：settings/updated 每次都调 sync，而补挂是幂等的但回收不是
         * ——每次都 detachAll 会让 managed 模式下**刚刚**挂上的 agent 被反复拆掉。
         * 判据用「上一次生效的模式」而不是「mounter.liveCount()>0」：后者会把「per-agent 下
         * 一个 agent 都没挂上（都没索引）」误判成「没切过」。
         */
        let appliedScopeMode;
        const applyScopeMode = (runtime, wanted, decision) => {
            const effective = decision.mode;
            if (appliedScopeMode === effective)
                return;
            const previous = appliedScopeMode;
            appliedScopeMode = effective;
            const active = getMounter();
            if (active === undefined)
                return;
            if (effective === 'per-agent') {
                // 补挂已存在的 agent。用 agent 服务（而不是 sessions）：per-agent 要的是
                // **活的 agent**（agent.ctx 才有 scope），会话列表里可能含没有 agent 的会话。
                // 等 env 的同步注入就绪再挂：per-agent 子进程要继承它注入的环境变量。
                whenEnvReady(ctx, () => {
                    // 等待期间模式可能已被改回 managed：过期回调不许再挂。
                    if (appliedScopeMode !== 'per-agent')
                        return;
                    try {
                        for (const agent of readAgentSurface()?.list?.() ?? [])
                            active.attach(agent, wanted);
                    }
                    catch (error) {
                        console.warn('[dsh-codegraph] 补挂已有 agent 失败（之后新建的 agent 不受影响）：'
                            + (error instanceof Error ? error.message : String(error)));
                    }
                    console.log('[dsh-codegraph] per-agent 模式已生效：' + decision.reason);
                });
            }
            else {
                active.detachAll();
                if (previous === 'per-agent') {
                    console.log('[dsh-codegraph] 已切回 managed，per-agent 挂载已全部回收');
                }
            }
        };
        /**
         * CG69：按**最近一次的设置**重跑 sync（只让迟到的 agent 服务参与重新裁决）。
         *
         * 没有 runtime 时什么都不做：settings 分支与兜底 effect 至少有一条会先把它建好，
         * 两条都没跑起来时也谈不上补挂。传 `lastStored` 而不是不传，是为了别在重算时退回
         * 安装级默认值——那会把用户在卡片里调过的 defaultPath / 开关一次性抹掉。
         */
        refreshAgentSurface = () => {
            const runtime = runtimeRef;
            if (runtime === undefined)
                return;
            runtime.sync(lastStored);
        };
        /**
         * 自动重建（ROADMAP P1「索引生命周期」，默认关）。
         *
         * 触发点是**会话出现时的项目目录**，不是定时器：过期信号只在项目被打开时才值得关心，
         * 定时轮询会在用户没在看的项目上烧 CPU（还要起 CLI 子进程去读 status）。
         *
         * 三个刻意的约束：
         *
         *  1. **语义是「重建」不是「同步」**。实测（codegraph 1.6.0）：`sync` 对「提取器版本
         *     落后」这类过期返回 `Already up to date` 且**不清除信号**——过期只能靠 `index`
         *     修。若照直觉实现成自动 sync，就会变成一个每次都跑、每次都什么也不改变的
         *     空转循环。
         *  2. **每个项目每次宿主运行最多一次**（`autoReindexed` 集合）。重建是分钟级操作，
         *     不做这个闸的话，同一项目开十个会话就是十次全量重建。
         *  3. **失败只记日志，不抛不给提示**。它是一个后台优化，不该在用户没要求的情况下
         *     弹错误；真出问题卡片上本来就有一键重建。
         *
         * 与 `indexForce` 的关系：自动重建**不**追加 `--force`——那面旗子绕开 CLI 对
         * 「家目录 / 文件系统根」的误伤保护，应由用户显式决定，不该由后台路径代劳。
         */
        const autoReindexed = new Set();
        const autoReindexEnabled = config?.autoReindex === true;
        /** 检查一个项目的过期信号，必要时重建（幂等、每次运行每项目一次）。 */
        const maybeAutoReindex = async (projectPath) => {
            if (!autoReindexEnabled)
                return;
            // 只在**已确认** CLI 不可用时跳过。刻意不写成 `!== true`：探测是挂载后异步跑的，
            // 会话的第一条 user/message 完全可能早于它落地（实测 ~200–300ms），用 `!== true`
            // 会在那个窗口里把检查静默吞掉——测试里表现为「有时查有时不查」。
            // 代价是 CLI 真缺失时每项目多起一次注定失败的子进程，可以接受。
            if (cliProbeState.available === false)
                return;
            if (autoReindexed.has(projectPath))
                return;
            // 先占位再检查：宁可漏一次，也不要在两个会话同时打开时起两个重建进程
            autoReindexed.add(projectPath);
            try {
                const raw = await runCodegraph(command, ['status', '--json', '--', projectPath], projectPath, cli.cliTimeoutMs);
                const status = tryParseJson(raw);
                const reasons = staleReasonsFromStatus(status);
                if (reasons.length === 0)
                    return;
                console.log(`[dsh-codegraph] 自动重建：${projectPath} — ${reasons.join('；')}`);
                await runCodegraph(command, indexArgs(projectPath, false), projectPath, cli.indexTimeoutMs);
                console.log(`[dsh-codegraph] 自动重建完成：${projectPath}`);
            }
            catch (error) {
                console.warn(`[dsh-codegraph] 自动重建失败（可在卡片上手动重建）：${projectPath} — `
                    + (error instanceof Error ? error.message : String(error)));
            }
        };
        // 会话出现 → 看它所属项目过不过期。用 session/event 的 user/message 而不是
        // 定时器：只在「真有人在这个项目里干活」时才检查。
        //
        // 这里的 cast 与采纳率收集器同因：`session/event` 是宿主在运行时提供的事件，
        // 而本包的 peer 依赖里没有 dsh-session 的类型（typert 生成的 Events 联合类型
        // 在宿主包里）。形状已按真实消费者核对（dsh-acp / dsh-agent-instructions 都是
        // `ctx.on('session/event', (session, event) => …)`）。
        try {
            const on = ctx.on;
            on.call(ctx, 'session/event', (...args) => {
                const session = args[0];
                const event = args[1];
                // user/message 是「这个会话真的开始干活了」的最早可靠信号
                if (event?.type !== 'user/message')
                    return;
                const cwd = session?.header?.cwd;
                if (typeof cwd !== 'string' || cwd === '')
                    return;
                const project = resolveIndexedRoot(cwd);
                // 只有**已索引**的项目才谈得上「索引过期」；未索引的该走 init，不是重建
                if (project === undefined)
                    return;
                void maybeAutoReindex(project);
            });
        }
        catch (error) {
            console.warn('[dsh-codegraph] 自动重建订阅失败（该功能不可用）：'
                + (error instanceof Error ? error.message : String(error)));
        }
        let probeInFlight;
        /**
         * 探测调度（CG65）：超时是「没探明白」——available 落回 undefined（未落地态）
         * 并按重试梯子自动补探；确定性失败（ENOENT / 非零退出）立即判死，重试无意义。
         *
         * `explicit` 标记这次探测来自**人**（挂载 / 卡片「重新探测」）：显式探测作废
         * 待触发的重试计时器并把梯子归零；梯子自己的续跑（explicit=false）不归零，
         * 否则一次超时就永远探不完梯子。
         */
        const probeTimeoutMs = tuning?.probeTimeoutMs ?? CLI_PROBE_TIMEOUT_MS;
        const retryDelaysMs = tuning?.probeRetryDelaysMs ?? PROBE_RETRY_DELAYS_MS;
        let retryTimer;
        let retryIndex = 0;
        /** 跑一次探测、更新状态、同步两段 section；返回本次结果。 */
        const runProbe = async (explicit = true) => {
            // CG21：探测幂等，in-flight 时复用同一个 Promise——连点「重新探测」不该连起
            // 一串 `<command> --version` 子进程。
            if (probeInFlight !== undefined)
                return probeInFlight;
            if (explicit) {
                if (retryTimer !== undefined) {
                    clearTimeout(retryTimer);
                    retryTimer = undefined;
                }
                retryIndex = 0;
            }
            probeInFlight = (async () => {
                const result = await probeCli(command, probeTimeoutMs);
                cliProbeState.at = result.at;
                if (result.ok) {
                    cliProbeState.available = true;
                    cliProbeState.error = undefined;
                    retryIndex = 0;
                }
                else if (result.inconclusive === true && retryIndex < retryDelaysMs.length) {
                    // CG65：超时不判死——外部 issue 实测，空闲 200ms 的命令在宿主启动争抢
                    // （60–80 个并发 spawn）下能打穿任何单次超时；等一会儿再探通常就成了，
                    // 公告随之注入，无需用户手动重探、更无需重启。
                    cliProbeState.available = undefined;
                    cliProbeState.error = result.error;
                    const delay = retryDelaysMs[retryIndex];
                    retryIndex += 1;
                    console.warn(`[dsh-codegraph] \`${command} --version\` 探测超时（疑似宿主启动争抢）：${delay}ms 后自动重试（第 ${retryIndex}/${retryDelaysMs.length} 次）——卡片与 MCP 托管不受影响`);
                    retryTimer = setTimeout(() => {
                        retryTimer = undefined;
                        void runProbe(false);
                    }, delay);
                    // 重试计时器不为退出中的宿主拖延进程关闭
                    retryTimer.unref?.();
                }
                else {
                    cliProbeState.available = false;
                    cliProbeState.error = result.error;
                    retryIndex = 0;
                    // 两种判死的文案分开（外部 issue 建议三）：超时穷尽与「命令不存在」的
                    // 排障方向完全不同——前者查机器负载，后者查 command 路径。
                    if (result.inconclusive === true) {
                        console.warn(`[dsh-codegraph] \`${command} --version\` 连续 ${retryDelaysMs.length + 1} 次探测超时（疑似宿主启动争抢或命令挂住）：按不可用跳过 systemPrompt 的使用指引（公告段不看 CLI，照常注入），稍后可在卡片「重新探测」—— ${result.error}`);
                    }
                    else {
                        console.warn(`[dsh-codegraph] \`${command} --version\` 不可用：跳过 systemPrompt 的使用指引（公告段照常注入；卡片与 MCP 托管不受影响）—— ${result.error}`);
                    }
                }
                refreshGuidance();
                return result;
            })();
            try {
                return await probeInFlight;
            }
            finally {
                probeInFlight = undefined;
            }
        };
        void runProbe(true);
        // 重试计时器的卸载清理：插件 fiber 被丢弃（HMR / 停用）后，迟到的重试不该再起
        // `<command> --version` 子进程。effect 立即执行 setup，返回值登记为 fiber 级 disposer。
        ctx.effect(() => () => {
            if (retryTimer !== undefined) {
                clearTimeout(retryTimer);
                retryTimer = undefined;
            }
        }, 'dsh-codegraph: probe retry ladder');
        const routes = makeRoutes(ctx, cli, config?.defaultPath?.trim() || process.cwd(), {
            get: () => ({ available: cliProbeState.available, error: cliProbeState.error, at: cliProbeState.at }),
            reprobe: () => runProbe(true),
        }, getRuntime, () => metricsCollector.access, { ...projectRegistry, syncProjects }, () => {
            const rt = runtimeRef;
            return { mounter: rt?.mounter, decision: rt?.scopeDecision };
        }, () => patchPath(ctx), (path) => generateProjectSummary(path, {
            force: true,
            intervalHours: typeof config.summaryIntervalHours === 'number' && config.summaryIntervalHours > 0
                ? config.summaryIntervalHours
                : 24,
        }));
        ctx.inject(['webServer'], (webCtx) => {
            webCtx.effect(() => {
                const server = webCtx.webServer;
                const disposers = routes.map((route) => server.register(route));
                return () => {
                    for (const dispose of disposers) {
                        try {
                            dispose();
                        }
                        catch {
                            /* 释放失败不阻塞 */
                        }
                    }
                };
            }, 'dsh-codegraph: routes');
        });
        /**
         * CG70：把 home 层里本插件的旧托管块清掉（旧写入位置）。
         *
         * 不做这一步，同 id 的两条会同时存在，而 loader **后加载者胜**——home 层在后，
         * 于是旧值静默盖住刚写进 profile 层的新值（实测：`--dump-config` 两条都在、
         * 实际只挂一条，用的是 home 层那份 cwd）。这比不改还糟，所以迁移是 A 的前置条件。
         *
         * 幂等：没有旧块时 `changed=false` 且不写盘，跑多少遍都一样。
         */
        const migrateLegacyHomeBlock = () => {
            const migrated = stripOwnBlockFromHomeLayer(ctx);
            if (migrated.error !== undefined) {
                // 迁移失败不阻塞挂载：托管行照样写进本 profile 的层，只是 home 层多留一条旧行
                console.warn('[dsh-codegraph] 清理旧位置（home 层）的托管块失败（本 profile 的托管不受影响）：' + migrated.error);
            }
        };
        // settings：DSH ≥0.1.7 起存储就是本插件 entry 的 Config（见导出的 `Config`，可写
        // 字段标了 volatile）。scope.get() 给 resolved 值，scope.onChanged 订阅 loader 的
        // volatile 更新（含卡片自己写与外部改 profile patch），随即重写 MCP 托管行。
        ctx.inject(['settings'], (settingsCtx) => {
            settingsCtx.effect(() => {
                const scope = settingsEntryScope(settingsCtx, 'codegraph');
                // 服务形态不符（老宿主 / 最小宿主）时不装 scope，留给下面的 config 兜底 effect。
                if (scope === undefined)
                    return () => { };
                // 卡片是自定义页（plugins.row.config），别再让 DSH 为本 entry 自动生成一份。
                const offAutoPage = suppressAutoSettingsPage(settingsCtx, ctx);
                const resolveStored = (stored) => {
                    const storedPath = typeof stored?.defaultPath === 'string' && stored.defaultPath.trim() !== '' ? stored.defaultPath.trim() : undefined;
                    const storedManage = typeof stored?.mcpIntegration === 'boolean' ? stored.mcpIntegration : undefined;
                    return {
                        defaultPath: storedPath ?? (config?.defaultPath?.trim() || process.cwd()),
                        manage: storedManage ?? manageEnabled,
                        announce: (typeof stored?.announceToAgent === 'boolean' ? stored.announceToAgent : undefined) ?? announceDefault,
                        usage: (typeof stored?.usageGuidance === 'boolean' ? stored.usageGuidance : undefined) ?? usageDefault,
                        follow: (typeof stored?.followSession === 'boolean' ? stored.followSession : undefined) ?? followDefault,
                        mcpScope: normalizeMcpScope(stored?.mcpScope ?? config?.mcpScope, DEFAULT_MCP_SCOPE),
                        // -1 = 未设置 → 走「本机推荐值的一半」，见 effectiveMaxMcpProcesses。
                        // **不能写 0**：0 是「按需」档（非常驻），把未设置兜成 0 会让所有默认配置
                        // 悄悄变成按需模式（测试里表现为「per-agent 一个都挂不上」）。
                        maxMcpProcesses: typeof stored?.maxMcpProcesses === 'number'
                            ? stored.maxMcpProcesses
                            : (typeof config?.maxMcpProcesses === 'number' ? config.maxMcpProcesses : -1),
                        idleRecycleMinutes: typeof stored?.idleRecycleMinutes === 'number'
                            ? stored.idleRecycleMinutes
                            : (typeof config?.idleRecycleMinutes === 'number' ? config.idleRecycleMinutes : 60),
                    };
                };
                const logOutcome = (changed, status) => {
                    console.log(`[dsh-codegraph] mcp integration: mode=${status.mode}, cwd=${status.cwd ?? '(未托管)'}${changed ? ' (patch updated)' : ''}${status.note ? ' — ' + status.note : ''}`);
                };
                const sync = (stored) => {
                    // CG69：迟到的 agent 服务要按同一份设置重跑裁决，别退回安装级默认值
                    lastStored = stored;
                    migrateLegacyHomeBlock();
                    const resolved = resolveStored(stored);
                    // 先更新解析值再算生效路径（跟随判定读的就是它们）
                    runtime.current = resolved;
                    maxMcpProcessesNow = resolved.maxMcpProcesses;
                    idleRecycleNow = resolved.idleRecycleMinutes;
                    syncOnDemandTool();
                    // P0 模式裁决：要在写盘**之前**定下来——per-agent 时托管行必须挂起（互斥），
                    // 而挂起本身也要落盘。
                    const decision = resolveScopeMode({
                        config: config?.mcpScope,
                        stored: stored?.mcpScope,
                        manageEnabled: resolved.manage,
                        agentEvents: agentEventsAvailable,
                        externalRow: hasExternalCodegraphRow(patchPath(ctx)),
                    });
                    runtime.scopeDecision = decision;
                    applyScopeMode(runtime, resolved.mcpScope, decision);
                    const effectivePath = effectiveProjectPath(runtime);
                    const { changed, status } = syncMcpRowOnDisk({
                        serverName: MCP_SERVER_NAME,
                        command,
                        targetCwd: effectivePath,
                        manageEnabled: resolved.manage,
                        suspendGlobal: decision.mode === 'per-agent',
                    }, patchPath(ctx));
                    logOutcome(changed, status);
                    // 提示词开关也随这次解析值走：卡片里改完即生效，不用重启宿主。
                    refreshGuidance();
                    return { defaultPath: resolved.defaultPath, effectivePath, status, current: resolved };
                };
                const runtime = { scope, current: resolveStored(scope.get()), sync, mounter: getMounter() };
                runtimeRef = runtime;
                sync(scope.get());
                const off = scope.onChanged(() => sync(scope.get()));
                return () => {
                    off();
                    offAutoPage();
                    if (runtimeRef === runtime)
                        runtimeRef = undefined;
                    // 插件卸载（HMR / 停用）时回收 per-agent 挂载：agent.ctx 的 scope 会随 agent
                    // 回收，但插件被卸载时 agent 还活着，那些 MCP 子进程不该留到宿主的生命周期结束。
                    getMounter()?.detachAll();
                };
            }, 'dsh-codegraph: settings');
        });
        // settings 服务不可达时的兜底：仍按插件配置同步一次（无变化不写盘），
        // 保证「装了插件就得管住 cwd」的语义不依赖卡片。
        ctx.effect(() => {
            if (runtimeRef !== undefined)
                return () => { };
            const resolved = {
                defaultPath: config?.defaultPath?.trim() || process.cwd(),
                manage: manageEnabled,
                announce: announceDefault,
                usage: usageDefault,
                follow: followDefault,
                mcpScope: mcpScopeDefault,
                maxMcpProcesses: typeof config?.maxMcpProcesses === 'number' ? config.maxMcpProcesses : -1,
                idleRecycleMinutes: typeof config?.idleRecycleMinutes === 'number' ? config.idleRecycleMinutes : 60,
            };
            maxMcpProcessesNow = resolved.maxMcpProcesses;
            idleRecycleNow = resolved.idleRecycleMinutes;
            syncOnDemandTool();
            const runtime = {
                current: resolved,
                mounter: getMounter(),
                sync: (stored) => {
                    // CG69：同 settings 分支，记下设置快照供迟到的 agent 服务重跑裁决
                    lastStored = stored;
                    migrateLegacyHomeBlock();
                    const next = {
                        defaultPath: typeof stored?.defaultPath === 'string' && stored.defaultPath.trim() !== '' ? stored.defaultPath.trim() : resolved.defaultPath,
                        manage: typeof stored?.mcpIntegration === 'boolean' ? stored.mcpIntegration : resolved.manage,
                        announce: typeof stored?.announceToAgent === 'boolean' ? stored.announceToAgent : resolved.announce,
                        usage: typeof stored?.usageGuidance === 'boolean' ? stored.usageGuidance : resolved.usage,
                        follow: typeof stored?.followSession === 'boolean' ? stored.followSession : resolved.follow,
                        mcpScope: normalizeMcpScope(stored?.mcpScope ?? config?.mcpScope, DEFAULT_MCP_SCOPE),
                        maxMcpProcesses: typeof stored?.maxMcpProcesses === 'number' ? stored.maxMcpProcesses : resolved.maxMcpProcesses,
                        idleRecycleMinutes: typeof stored?.idleRecycleMinutes === 'number'
                            ? stored.idleRecycleMinutes
                            : resolved.idleRecycleMinutes,
                    };
                    runtime.current = next;
                    maxMcpProcessesNow = next.maxMcpProcesses;
                    idleRecycleNow = next.idleRecycleMinutes;
                    syncOnDemandTool();
                    const decision = resolveScopeMode({
                        config: config?.mcpScope,
                        stored: stored?.mcpScope,
                        manageEnabled: next.manage,
                        agentEvents: agentEventsAvailable,
                        externalRow: hasExternalCodegraphRow(patchPath(ctx)),
                    });
                    runtime.scopeDecision = decision;
                    applyScopeMode(runtime, next.mcpScope, decision);
                    const effectivePath = effectiveProjectPath(runtime);
                    const result = syncMcpRowOnDisk({
                        serverName: MCP_SERVER_NAME,
                        command,
                        targetCwd: effectivePath,
                        manageEnabled: next.manage,
                        suspendGlobal: decision.mode === 'per-agent',
                    }, patchPath(ctx));
                    refreshGuidance();
                    return { defaultPath: next.defaultPath, effectivePath, status: result.status, current: next };
                },
            };
            runtimeRef = runtime;
            // CG70：兜底路径**不经过** runtime.sync（它直接调 syncMcpRowOnDisk），所以迁移
            // 必须在这里单独跑一次——否则「没有 settings 服务的宿主」永远等不到清理，
            // 而 home 层的旧块会在那里静默盖住本 profile 的新值。
            migrateLegacyHomeBlock();
            const fallbackDecision = resolveScopeMode({
                config: config?.mcpScope,
                manageEnabled: resolved.manage,
                agentEvents: agentEventsAvailable,
                externalRow: hasExternalCodegraphRow(patchPath(ctx)),
            });
            runtime.scopeDecision = fallbackDecision;
            applyScopeMode(runtime, resolved.mcpScope, fallbackDecision);
            const { changed, status } = syncMcpRowOnDisk({
                serverName: MCP_SERVER_NAME,
                command,
                targetCwd: resolved.defaultPath,
                manageEnabled: resolved.manage,
                suspendGlobal: fallbackDecision.mode === 'per-agent',
            }, patchPath(ctx));
            console.log(`[dsh-codegraph] mcp integration (config fallback): mode=${status.mode}, cwd=${status.cwd ?? '(未托管)'}${changed ? ' (patch updated)' : ''}${status.note ? ' — ' + status.note : ''}`);
            return () => {
                if (runtimeRef === runtime)
                    runtimeRef = undefined;
                // 插件卸载（HMR / 停用）时回收全部 per-agent 挂载：不依赖 agent 自己的销毁时机
                getMounter()?.detachAll();
            };
        }, 'dsh-codegraph: mcp fallback');
        ctx.inject(['systemPrompt'], (promptCtx) => {
            if (unloaded)
                return () => { };
            promptApi = promptCtx.systemPrompt;
            refreshGuidance();
            return () => {
                promptApi = undefined;
                if (announceDisposer !== undefined) {
                    try {
                        announceDisposer();
                    }
                    catch {
                        /* 卸载时释放失败不阻塞 */
                    }
                    announceDisposer = undefined;
                }
                // 只撤销根 scope 兜底，不清空 usageAgents：纯事件宿主在根 systemPrompt 重启时
                // 必须保留已活着的 agent（真正的 per-agent fiber 回收归插件级 ctx.effect）。
                disposeRootUsage();
            };
        });
        console.log('[dsh-codegraph] mounted, command: ' + command);
    },
});
export const { name, inject, apply } = plugin;
//# sourceMappingURL=index.js.map