/** 真机烟测的判据。不能用工具数量、HTTP 非 403 或默认值代替实际分支。 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const readTools = [
  'targets', 'connect_local', 'ps', 'attention', 'inspect', 'logs', 'logs_grep', 'stats', 'events',
  'top', 'diagnose', 'disk_usage', 'run_command', 'images', 'image_inspect', 'networks', 'volumes',
]
const elevatedTools = ['action', 'image_remove', 'image_prune', 'image_pull', 'exec']

export function toolsMatch(tools, granted) {
  const expected = (granted ? readTools.concat(elevatedTools) : readTools).map((name) => `docker_${name}`)
  return Array.isArray(tools) && isDeepStrictEqual([...tools].sort(), expected.sort())
}

export function hasLocalTarget(config, target) {
  if (!Array.isArray(config?.targets)) return false
  const matches = config.targets.filter((t) => t?.name === target)
  return matches.length === 1 && matches[0].kind === 'local'
}

export function dockerStateMatches(config, granted, mutations = true) {
  return ['allowMutations', 'allowExec'].every((key) => {
    const configured = key === 'allowExec' || mutations
    return config?.[`${key}Configured`] === configured
      && config[`${key}Granted`] === granted && config[`${key}GrantSource`] === (granted ? 'env' : null)
      && config[key] === (configured && granted)
  })
}

/** 组合、profile、settings 三层必须独立成立，不能用快照反推。 */
export function checkLayer(label, docker, tty, { target, dockerBin, mutations, proxy }) {
  if (docker?.enabled !== true || docker.allowMutations !== mutations || docker.allowExec !== true
    || docker.dockerBin !== dockerBin || !hasLocalTarget(docker, target)
    || tty?.enabled !== true || tty.allowProxyCommand !== proxy) {
    throw new Error(`${label}：Docker/TTY 配置、目标或 CLI 不符，停止烟测`)
  }
  return { allowMutations: docker.allowMutations, allowExec: docker.allowExec, allowProxyCommand: tty.allowProxyCommand,
    target, targets: docker.targets.length, cli: 'stub' }
}

export function uniqueRow(rows, key, id) {
  const matches = rows.filter((row) => row?.[key] === id)
  if (matches.length !== 1 || matches[0].disabled) throw new Error(`${id} 缺失、重复或已禁用`)
  return matches[0]
}

export const CONTAINER = 'dsh-live-smoke-nonexistent'

export function deniedBeforeExecution(response, variable, calls) {
  return response.status === 403 && typeof response.json?.error === 'string'
    && response.json.error.includes(variable) && calls.length === 0
}

/** 每个实例一个新目录。无 daemon、无转发；只认这一条 argv，回显实例随机标记并独立记账。 */
export function makeDockerFixture(profileDir) {
  const cwd = fs.mkdtempSync(path.join(profileDir, 'live-smoke-cwd-'))
  const receipt = path.join(profileDir, 'live-smoke-cli.jsonl')
  const marker = `live-smoke-${randomUUID()}`
  // Windows 的无扩展名脚本不能直接 spawn；用 node.exe start <id> 在专属工作目录执行相同替身。
  const windows = process.platform === 'win32'
  const script = windows ? path.join(cwd, 'start') : path.join(profileDir, 'live-smoke-docker.cjs')
  fs.writeFileSync(receipt, '', { flag: 'wx', mode: 0o600 })
  fs.writeFileSync(script, `#!/usr/bin/env node
const args = ${windows ? "['start', ...process.argv.slice(2)]" : 'process.argv.slice(2)'}
const valid = args.length === 2 && args[0] === 'start' && args[1] === ${JSON.stringify(CONTAINER)}
require('node:fs').appendFileSync(${JSON.stringify(receipt)}, JSON.stringify(valid ? args : ['unexpected']) + '\\n')
if (!valid) process.exit(64)
console.log(${JSON.stringify(marker)})
`, { flag: 'wx', mode: 0o700 })
  return {
    cwd, dockerBin: windows ? process.execPath : script, marker,
    calls: () => fs.readFileSync(receipt, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)),
  }
}

export function executedAction(response, marker, calls) {
  const result = response.json?.result
  return response.status === 200 && response.json?.ok === true
    && result?.action === 'start' && result.id === CONTAINER && result.message === marker
    && isDeepStrictEqual(calls, [['start', CONTAINER]])
}
