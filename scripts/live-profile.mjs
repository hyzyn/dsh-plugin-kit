/**
 * 「link 到本仓」的 profile：**现场造一个**，给干净机器（CI 腿 / VM / 新克隆）上的真宿主验收用。
 *
 * ## 为什么要有它
 *
 * [live-host-smoke.mjs](./live-host-smoke.mjs) 的前提是「机器上已经有一个 link 到本仓的
 * profile」——本机开发时它天然存在（`test` / `web` 是手工建的），可**任何干净环境都没有**：
 * CI 容器、Parallels 里的 Windows / Ubuntu 腿、别人的新克隆。没有它，那条真宿主验收就只能
 * 打印 SKIP——而 SKIP 在「我跑过了」这句话里是最容易被当成 PASS 的东西。这个模块把那一步
 * 自动化掉：从 dsh **自带的** `web` 模板初始化一个新 profile、link 本仓的两个插件、写一层
 * 让「配置里写着 true」成立的 patch，然后**自证**插件真的进了阵容。
 *
 * ## 三条硬性质
 *
 * - **只造自己的**：名字固定 `live-smoke-src-<pid>`，目录已存在就抛错（绝不覆盖），删除由
 *   调用方按**记录下来的路径**做——不按前缀扫目录（那会连别人的一起删）。
 * - **不写用户的配置**：新建的 profile 目录整个属于本次运行；patch 层是脚本生成的，不改
 *   任何既有 profile 的 `cordis.patch.yml`。
 * - **自证，不假定**：如果本仓插件的 peer 范围与这台机器的 dsh cohort 不匹配，DSH 会在**启动前**
 *   把它们整批 `disabled`（只剩 base + web-app）——那时验收会跑出一堆莫名其妙的 FAIL，
 *   看起来像代码坏了。所以这里最后用 `dsh --dump-config` 读一遍**组合结果**：本仓的插件行
 *   必须真的在里面，否则直接抛错并说明是 cohort 不匹配。
 *
 * boot-free：初始化走 `--dump-config`（它只 `prepareProfile` 再打印组合，不启动宿主、不挂插件）。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { isMap, isScalar, isSeq, parseDocument, stringify } from 'yaml'

/** 初始化用的自带模板名（对应 dsh 的 `PROFILE_TEMPLATES` 里的 `web`）。 */
export const BOOTSTRAP_TEMPLATE = 'web'
/**
 * bootstrap 时挂进模板 profile 的本仓包（目录名）。
 *
 * 只挂**验收真正要用的两个**：挂全仓会把「某个不相干的包在干净机器上装不起来」变成这条
 * 验收的失败原因，而它要验的是能力开关的授权阶梯，不是全部插件的可安装性。
 */
export const BOOTSTRAP_PACKAGES = ['docker', 'tty']
/** 一次性模板 profile 的名字前缀（后面接 pid）。 */
export const BOOTSTRAP_PREFIX = 'live-smoke-src'

/** 一次性模板 profile 的名字：带 pid，撞不上用户手建的 profile。 */
export function bootstrapProfileName(pid = process.pid) {
  return `${BOOTSTRAP_PREFIX}-${String(pid)}`
}

/**
 * 生成模板 profile 的 patch 层。
 *
 * docker 的两个开关**故意写成 `true`**：验收的 A 段要证的正是「配置里写着 true、宿主没授权时
 * 有效值仍是 false」——patch 里不写 true，那条断言就是个空断言（真机跑过：没有这一层时
 * `allowMutations` 直接是默认 false，「配置里的 true 不算授权」根本没被验到）。
 *
 * @param options.target - 播种进去的**本机** docker 目标名（验收只碰本机）。
 * @returns 写进 profile `cordis.patch.yml` 的 YAML 文本。
 */
export function bootstrapPatchYaml(options) {
  return stringify(smokeDefaults(options))
}

function smokeDefaults({ target, dockerBin }) {
  return [
    { id: 'docker', config: {
      enabled: true, allowMutations: true, allowExec: true,
      targets: [{ name: target, kind: 'local' }],
      ...(dockerBin === undefined ? {} : { dockerBin }),
    } },
    { id: 'tty', config: { enabled: true, allowProxyCommand: false } },
  ]
}

/** 从选定 CLI 的入口解析，不能拿另一版全局宿主或仓内的 parser 代验。 */
export function smokeParsers(dsh) {
  const entry = fs.realpathSync(dsh.argv0[0] ?? dsh.binary)
  const boot = createRequire(entry).resolve('@deepseek-ai/dsh-app-boot')
  const require = createRequire(boot)
  const { loadOptionalPatches } = require(boot)
  const { parseEntryYaml } = require('@deepseek-ai/cordis-plugin-include')
  return { loadPatches: (file) => loadOptionalPatches('live-smoke', file), parseEntryYaml }
}

/** 只改拷贝中两行的直接 config。!!js 保持带标签的标量，绝不求值或按普通字符串覆盖。 */
function seedDocument(text, defaults, target) {
  const doc = parseDocument(text, {
    schema: 'core',
    customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: (source) => source }],
  })
  if (doc.errors.length || doc.warnings.length || !isSeq(doc.contents) || !doc.contents.items.every(isMap)) {
    throw new Error('烟测补丁必须是无歧义的 YAML 映射数组')
  }
  const root = doc.contents
  if (!root.items.length) root.flow = false
  let changed = false
  function ensure(map, key, fallback) {
    if (!map.has(key)) {
      map.set(key, doc.createNode(fallback))
      changed = true
    }
    return map.get(key, true)
  }
  // bootstrap 与已有 profile 使用同一份默认值；模板没有的字段在这里补建。
  for (const { id, config } of defaults) {
    const rows = root.items.filter((item) => item.get('id') === id)
    if (rows.length > 1) throw new Error(`烟测补丁有重复的 ${id} entry`)
    const row = rows[0] ?? doc.createNode({ id })
    if (!rows.length) {
      root.add(row)
      changed = true
    }
    if (row.get('id', true).tag || row.anchor) throw new Error(`${id} entry 不允许动态 id 或锚点`)
    const section = ensure(row, 'config', {})
    if (!isMap(section) || section.anchor) throw new Error(`${id}.config 必须是独立映射`)
    for (const [key, value] of Object.entries(config)) {
      const node = ensure(section, key, value)
      if (key === 'targets') {
        if (!isSeq(node) || node.anchor) throw new Error('docker.targets 必须是独立数组')
        const names = new Set()
        for (const item of node.items) {
          const name = isMap(item) && item.get('name')
          const kind = isMap(item) && item.get('kind')
          if (typeof name !== 'string' || !name.trim() || name !== name.trim() || names.has(name)
            || item.get('name', true).tag || item.get('kind', true)?.tag || !['ssh', 'local'].includes(kind)
            || (name === target && kind !== 'local')) throw new Error('docker.targets 名称冲突、歧义或类型异常')
          names.add(name)
        }
        if (!names.has(target)) {
          node.add(doc.createNode(value[0]))
          changed = true
        }
      } else {
        if (!isScalar(node) || node.tag || node.anchor || typeof node.value !== typeof value) {
          throw new Error(`${id}.${key} 类型异常或不能安全替换`)
        }
        if (node.value !== value) {
          node.value = value
          changed = true
        }
      }
    }
  }
  return changed ? doc.toString({ lineWidth: 0 }) : text
}

/**
 * 仅用于尚未启动的临时 profile。前后均用宿主解析，校验整层（含未管理的表达式和其他插件）。
 * @param {string} file
 * @param {{target: string, dockerBin?: string, loadPatches: (file: string) => any[]}} options
 * @param {{lstatSync(path: string): {isFile(): boolean, nlink: number}, readFileSync(path: string): Buffer,
 *   writeFileSync(path: string, value: string | Buffer): void}} io 测试只需替换这三个操作。
 */
export function seedSmokePatch(file, { target, dockerBin, loadPatches }, io = fs) {
  const stat = io.lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('拒绝播种非独立补丁文件')
  const before = io.readFileSync(file)
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(before)
  const defaults = smokeDefaults({ target, dockerBin })
  const expected = loadPatches(file)
  const next = seedDocument(text, defaults, target)
  for (const { id, config } of defaults) {
    let row = expected.find((item) => item.id === id)
    if (!row) {
      row = { id }
      expected.push(row)
    }
    row.config ??= {}
    if (id === 'docker') {
      const existing = row.config.targets ?? []
      if (!existing.some((t) => t.name === target)) existing.push(config.targets[0])
      config.targets = existing
    }
    Object.assign(row.config, config)
  }
  const changed = next !== text
  if (!io.readFileSync(file).equals(before)) throw new Error('烟测补丁已被并发修改，拒绝覆盖')
  try {
    if (changed) io.writeFileSync(file, next)
    const actual = loadPatches(file)
    if (!isDeepStrictEqual(actual, expected) || !io.readFileSync(file).equals(Buffer.from(next))) {
      throw new Error('补丁字节或宿主解析值不符')
    }
    return { changed, rows: actual }
  } catch (cause) {
    if (!changed) throw new Error('烟测补丁回读失败（未写入）', { cause })
    try {
      io.writeFileSync(file, before)
      if (!io.readFileSync(file).equals(before)) throw new Error('恢复字节不符')
    } catch (restore) {
      throw new AggregateError([cause, restore], '烟测补丁写入或回读失败，且无法恢复，禁止启动')
    }
    throw new Error('烟测补丁写入或回读失败，已恢复原始字节，禁止启动', { cause })
  }
}

/**
 * 跑一次 dsh，收 stdout/stderr（不抛错，交给调用方判 status）。
 *
 * `dsh` 是 `{ binary, argv0 }` 描述符而不是一个路径：Windows 上真正能跑的是
 * `node …/@deepseek-ai/dsh/lib/bin.js`（npm 的 dsh shim 是无扩展名的 shell 脚本 + `.cmd`，
 * 两者直接 spawn 都有坑）——把入口解析出来是调用方 `findDsh()` 的职责。
 */
function runDsh(dsh, args, cwd, env = process.env) {
  const result = spawnSync(dsh.binary, [...dsh.argv0, ...args], { cwd, env, encoding: 'utf8', timeout: 120_000 })
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: (result.stderr ?? '') + (result.error === undefined ? '' : String(result.error)),
  }
}

export function dumpSmokeProfile(dsh, profile, cwd, env) {
  const dump = runDsh(dsh, ['--profile', profile, '--dump-config'], cwd, env)
  if (dump.status !== 0) throw new Error(`${profile} --dump-config 失败（exit ${dump.status}）`)
  return smokeParsers(dsh).parseEntryYaml(dump.stdout)
}

/**
 * 复制一个 profile 目录树（把符号链接 / Windows junction **原样**建成链接）。
 *
 * ## 为什么不用 `fs.cpSync`（Windows 真机实测）
 *
 * pnpm 在 Windows 上把 `link:` 依赖建成 **junction**。`fs.cpSync(..., { verbatimSymlinks: true,
 * dereference: false })` 在 Windows 上**照样把 junction 展开成真目录**：实测模板 profile 里
 * `node_modules/@hyzyn/dsh-docker` 是一个 junction（`dir /AL` 显示 `<JUNCTION>`，Node 的
 * `lstat().isSymbolicLink()` 也返回 true），cpSync 之后变成 **124MB 的真副本**。
 *
 * 后果不只是慢：副本里没有它依赖的**兄弟包**（像 `@deepseek-ai/cosmokit` 这种只在宿主 store 里
 * 与 schemastery 并列存在的包），于是插件 import 直接失败——启动日志只有一句
 * `docker (@hyzyn/dsh-docker): failed to import`，路由全 404、17 条断言里 16 条红，
 * 看起来像插件代码在 Windows 上坏了。所以这里自己走一遍目录树：
 *
 * - **链接（含 junction）→ 建成链接**（Windows 上必须建成 `junction` 类型：建目录符号链接要特权，
 *   而 junction 谁都能建；junction 也只认绝对目标，正好 `readlink` 给的就是绝对路径）；
 * - 目录 → 递归；普通文件 → `copyFileSync`。
 *
 * @param from - 源目录。
 * @param to - 目标目录（调用方负责「已存在就拒绝」与跑完删除）。
 */
export function copyProfileTree(from, to) {
  const stat = fs.lstatSync(from)
  if (stat.isSymbolicLink()) {
    const target = fs.readlinkSync(from)
    fs.symlinkSync(target, to, process.platform === 'win32' ? 'junction' : undefined)
    return
  }
  if (stat.isDirectory()) {
    fs.mkdirSync(to, { recursive: true })
    for (const entry of fs.readdirSync(from)) copyProfileTree(path.join(from, entry), path.join(to, entry))
    return
  }
  fs.copyFileSync(from, to)
}

/**
 * 现场造一个「link 到本仓」的 profile 当模板。
 *
 * @param options.dsh - dsh 的启动描述符 `{ binary, argv0 }`（见 `runDsh`）。
 * @param options.profilesDir - `<DSH_HOME>/profiles`（**不设 DSH_HOME**：子进程继承当前环境，
 *   这样它与调用方看到的 profile 目录永远是同一个）。
 * @param options.repoRoot - 本仓根目录（link: 的目标）。
 * @param options.target - 播种的本地 docker 目标名。
 * @param options.packages - 要挂的本仓包目录名（默认 `BOOTSTRAP_PACKAGES`）。
 * @param options.pid - 用来组名字（测试可注入）。
 * @param options.log - 逐行日志。
 * @returns `{ name, dir, mounted }`：新 profile 的名字、**绝对路径**（调用方据此删除）、
 *   以及已进阵容的本仓包名。
 * @throws 目录已存在 / 初始化失败 / link 失败 / 自证不通过（含 cohort 不匹配的说明）。
 */
export function bootstrapLinkProfile(options) {
  const {
    dsh,
    profilesDir,
    repoRoot,
    target,
    packages = BOOTSTRAP_PACKAGES,
    pid = process.pid,
    log = () => {},
  } = options
  const name = bootstrapProfileName(pid)
  const dir = path.join(profilesDir, name)
  if (fs.existsSync(dir)) {
    throw new Error(`bootstrap 目标已存在，拒绝覆盖：${dir}（换个 PID 或先手动删掉）`)
  }

  // ① 从 dsh 自带模板初始化（--dump-config = 只准备 + 打印组合，不启动宿主）
  log(`bootstrap：dsh --profile ${name} --from-default-profile ${BOOTSTRAP_TEMPLATE} --dump-config`)
  const init = runDsh(dsh, ['--profile', name, '--from-default-profile', BOOTSTRAP_TEMPLATE, '--dump-config'], repoRoot)
  if (init.status !== 0) {
    throw new Error(`bootstrap 初始化 profile 失败（exit ${String(init.status)}）：${init.stderr.trim().slice(-500)}`)
  }

  // ② link 本仓的包（dsh plugin 会顺带把它们写进 dsh.profile.bundles）
  const links = packages.map((pkg) => `link:${path.join(repoRoot, 'packages', pkg)}`)
  log(`bootstrap：dsh plugin --profile ${name} add ${links.join(' ')}`)
  const added = runDsh(dsh, ['plugin', '--profile', name, 'add', ...links], repoRoot)
  if (added.status !== 0) {
    throw new Error(`bootstrap link 本仓包失败（exit ${String(added.status)}）：${added.stderr.trim().slice(-500)}`)
  }

  // ③ 写 patch 层（让「配置里写着 true」成立）
  seedSmokePatch(path.join(dir, 'cordis.patch.yml'), { target, ...smokeParsers(dsh) })

  // ④ 自证：组合结果里必须有本仓的插件行——没有就是被兼容性闸门整批跳过了
  const dump = runDsh(dsh, ['--profile', name, '--dump-config'], repoRoot)
  if (dump.status !== 0) {
    throw new Error(`bootstrap 自证失败：--dump-config exit ${String(dump.status)}：${dump.stderr.trim().slice(-500)}`)
  }
  const mounted = packages.filter((pkg) => dump.stdout.includes(`@hyzyn/dsh-${pkg}`))
  if (mounted.length !== packages.length) {
    const missing = packages.filter((pkg) => !mounted.includes(pkg)).join(', ')
    throw new Error(
      `bootstrap 造出来的 profile 里缺本仓插件：${missing}。`
      + '多半是 dsh 版本与本仓 cohort 不匹配（peer 范围不符时 DSH 会把插件整批 disabled，'
      + `验收会跑出一堆假 FAIL）。装与本仓 cohort 一致的 dsh 后重跑。dsh=${dsh.label ?? dsh.binary}\n`
      + `stderr: ${dump.stderr.trim().slice(-300)}`,
    )
  }
  log(`bootstrap：${name} 就绪（${mounted.join(', ')} 已进阵容）`)
  return { name, dir, mounted }
}
