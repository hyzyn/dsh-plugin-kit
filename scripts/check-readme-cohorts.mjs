#!/usr/bin/env node
/**
 * 防回归：README 里的 DSH cohort 声明（档数词 + 列表）必须与根 `package.json` 的
 * `@deepseek-ai/dsh` peer 范围一致——列全、顺序一致、档数对得上。
 *
 * ## 为什么要有这道闸
 *
 * 2026-12-23 的 DSH 0.3.0-rc.5 适配实测：`README.en.md` 的 “Twenty-two DSH cohorts” 与
 * 列表结尾的 `0.3.0-rc.4` 漏同步，而 **`pnpm readme-facts:check`、`readme-structure:check`、
 * `toolchain:check` 全绿**——`readme-facts` 只核对「常量名 + 数字」、`readme-structure` 只比
 * 双语标题层级、`toolchain:check` 只扫 workflow 里的 CLI pin，没有任何守卫读这段散文。
 * 没有守卫的规矩会在下一次改动里漂掉，所以把这段声明也收进 `readme-facts:check` 这道
 * 门禁（`package.json` 的链式调用）并配 fixture 反例。
 *
 * ## 判据
 *
 * 覆盖 4 处声明：根 `README.md` / 根 `README.en.md`（「系统要求」段）与
 * `packages/codegraph/README.md` / `README.en.md`（兼容性段）。每处必须是「档数词 + 完整
 * cohort 列表」的现有形态；列表按根 package.json 的 peer 范围（`parseCohorts`，与
 * `toolchain:check` 同一数据源）逐项比对。
 *
 * 只读：不写文件、不联网；fixture 反例走 `--self-test`（由 `pnpm readme-facts:check` 先跑）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseCohorts } from './check-toolchain-pins.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 合法 cohort 版本号形态（含预发布与将来可能的正式版形态，避免只覆盖 `-alpha/-beta/-rc.N` 造成假红）。 */
const VERSION_RE = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/u

/** 4 处 cohort 声明及其锚点（锚点同时捕获档数词）。 */
export const COHORT_DECLARATIONS = [
  {
    file: 'README.md',
    lang: 'zh',
    pattern: /当前适配([一二三四五六七八九十两]+)档基线：DSH\s*/u,
  },
  {
    file: 'README.en.md',
    lang: 'en',
    pattern: /\*\*([A-Za-z-]+) DSH cohorts are currently\s+supported:\s*/iu,
  },
  {
    file: 'packages/codegraph/README.md',
    lang: 'zh',
    pattern: /支持([一二三四五六七八九十两]+)档——/u,
  },
  {
    file: 'packages/codegraph/README.en.md',
    lang: 'en',
    pattern: /\*\*([a-z-]+) supported tiers\*\*:\s*/iu,
  },
]

const ZH_DIGITS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 两: 2 }
const EN_SMALL = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
}
const EN_TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }

/**
 * 把档数词读成数字（中文「二十三」/ 英文「twenty-three」）。读不出返回 undefined（不猜）。
 */
export function parseCountWord(word, lang) {
  if (typeof word !== 'string') return undefined
  if (lang === 'zh') {
    const s = word.trim()
    if (s === '十') return 10
    if (s.length === 1) return ZH_DIGITS[s]
    const idx = s.indexOf('十')
    if (idx === -1 || idx > 1) return undefined
    const tens = idx === 0 ? 1 : ZH_DIGITS[s[0]]
    const rest = s.slice(idx + 1)
    const ones = rest === '' ? 0 : ZH_DIGITS[rest]
    if (tens === undefined || ones === undefined) return undefined
    return tens * 10 + ones
  }
  const lower = word.trim().toLowerCase()
  if (lower.includes('-')) {
    const parts = lower.split('-')
    if (parts.length !== 2) return undefined
    const tens = EN_TENS[parts[0]]
    const ones = EN_SMALL[parts[1]]
    if (tens === undefined || ones === undefined || ones >= 10) return undefined
    return tens + ones
  }
  return EN_SMALL[lower] ?? EN_TENS[lower]
}

/**
 * 从一份 README 文本里抽出 cohort 声明的档数词与版本列表。
 *
 * 列表窗口从锚点后开始，到最近的 `**`（粗体结束）或 `。`（中文句号）为止；窗口里所有
 * 反引号包住的版本号按出现顺序收下。
 */
export function extractCohortDeclaration(text, decl) {
  const match = decl.pattern.exec(text)
  if (match === null) return { error: '找不到 cohort 声明（档数词 + 列表的文案形态可能改了）' }
  const count = parseCountWord(match[1], decl.lang)
  if (count === undefined) return { error: `档数词无法解析：${JSON.stringify(match[1])}` }
  const rest = text.slice(match.index + match[0].length)
  let end = rest.length
  for (const marker of ['**', '。']) {
    const idx = rest.indexOf(marker)
    if (idx !== -1 && idx < end) end = idx
  }
  const versions = []
  for (const token of rest.slice(0, end).matchAll(/`([^`]+)`/gu)) {
    if (VERSION_RE.test(token[1])) versions.push(token[1])
  }
  if (versions.length === 0) return { error: '声明窗口里抽不到 cohort 版本号（列表格式可能改了）' }
  return { count, versions }
}

/**
 * 对 4 份 README 逐个核对；返回违规说明数组（空数组 = 通过）。
 * `docs` 是 `{ [file]: text | undefined }`，便于 fixture 注入。
 */
export function checkReadmeCohorts({ cohorts, docs }) {
  if (!Array.isArray(cohorts) || cohorts.length === 0) return ['peer 范围拆不出 cohort 列表']
  const violations = []
  for (const decl of COHORT_DECLARATIONS) {
    const text = docs[decl.file]
    if (typeof text !== 'string') {
      violations.push(`${decl.file}: 缺文件`)
      continue
    }
    const got = extractCohortDeclaration(text, decl)
    if (got.error !== undefined) {
      violations.push(`${decl.file}: ${got.error}`)
      continue
    }
    if (got.count !== cohorts.length) {
      violations.push(`${decl.file}: 写的档数 ${got.count} 与 peer 范围（${String(cohorts.length)} 档）不一致`)
    }
    const missing = cohorts.filter((c) => !got.versions.includes(c))
    const extra = got.versions.filter((c) => !cohorts.includes(c))
    if (missing.length > 0) violations.push(`${decl.file}: cohort 列表缺 ${missing.join(', ')}`)
    if (extra.length > 0) violations.push(`${decl.file}: cohort 列表多出 ${extra.join(', ')}`)
    if (missing.length === 0 && extra.length === 0 && got.versions.join('|') !== cohorts.join('|')) {
      violations.push(`${decl.file}: cohort 列表顺序与 peer 范围不一致`)
    }
  }
  return violations
}

/** 跑真实仓库：peer 范围从根 package.json 拆（与 toolchain:check 同源）。 */
export function checkRepo(root = REPO_ROOT) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const cohorts = parseCohorts(manifest.peerDependencies?.['@deepseek-ai/dsh'])
  if (cohorts === undefined) return ['根 package.json 的 @deepseek-ai/dsh peer 范围拆不出 cohort 列表']
  const docs = {}
  for (const decl of COHORT_DECLARATIONS) {
    const file = join(root, decl.file)
    docs[decl.file] = existsSync(file) ? readFileSync(file, 'utf8') : undefined
  }
  return checkReadmeCohorts({ cohorts, docs })
}

function fixtureDocs(cohorts, { zhCount, enCount } = {}) {
  const zhNum = zhCount ?? (cohorts.length < 10 ? '一二三四五六七八九'[cohorts.length - 1] : '十')
  const enWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
  const enNum = enCount ?? (enWords[cohorts.length] ?? String(cohorts.length))
  const zhList = cohorts.map((c) => `\`${c}\``).join('、')
  const enList = cohorts.map((c) => `\`${c}\``).join(', ')
  return {
    'README.md': `- **当前适配${zhNum}档基线：DSH ${zhList}**；后续。`,
    'README.en.md': `- **${enNum.charAt(0).toUpperCase() + enNum.slice(1)} DSH cohorts are currently\n  supported: ${enList}**;\n`,
    'packages/codegraph/README.md': `- **DSH**：支持${zhNum}档——${zhList}。其中说明。\n`,
    'packages/codegraph/README.en.md': `- **DSH**: **${enNum} supported tiers**: ${enList}. **Other text.**\n`,
  }
}

/** 自检：夹具上验证判据真的会抓反例（CI 先跑这条）。 */
export function selfTest() {
  const cohorts = ['0.1.7-rc.2', '0.3.0-rc.5']
  const base = fixtureDocs(cohorts)
  const cases = [
    ['配对正确', cohorts, base, []],
    ['英文根 README 档数写错', cohorts, { ...base, 'README.en.md': base['README.en.md'].replace('Two', 'Twenty-one') }, ['README.en.md', '档数']],
    ['英文根 README 漏最新 cohort', cohorts, { ...base, 'README.en.md': base['README.en.md'].replace(`, \`0.3.0-rc.5\``, '') }, ['README.en.md', '缺 0.3.0-rc.5']],
    ['中文根 README 档数词错', cohorts, { ...base, 'README.md': base['README.md'].replace('二档', '三档') }, ['README.md', '档数']],
    ['codegraph 英文列表顺序颠倒', cohorts, { ...base, 'packages/codegraph/README.en.md': base['packages/codegraph/README.en.md'].replace('`0.1.7-rc.2`, `0.3.0-rc.5`', '`0.3.0-rc.5`, `0.1.7-rc.2`') }, ['codegraph/README.en.md', '顺序']],
    ['缺文件', cohorts, { ...base, 'packages/codegraph/README.md': undefined }, ['packages/codegraph/README.md', '缺文件']],
    ['锚点文案改了（抽不到声明）', cohorts, { ...base, 'README.md': '# 没有声明' }, ['README.md', '找不到']],
  ]
  let failures = 0
  for (const [label, coh, docs, expected] of cases) {
    const violations = checkReadmeCohorts({ cohorts: coh, docs })
    const joined = violations.join('\n')
    if (expected.length === 0) {
      if (violations.length !== 0) {
        failures++
        console.error(`✘ 夹具「${label}」应通过，实际：${joined}`)
      }
    } else if (expected.some((needle) => !joined.includes(needle))) {
      failures++
      console.error(`✘ 夹具「${label}」应命中 ${expected.join(' / ')}，实际：${joined || '(空)'}`)
    }
  }
  if (failures > 0) {
    console.error(`✘ [check-readme-cohorts] 自检失败：${String(failures)} / ${String(cases.length)}`)
    process.exit(1)
  }
  console.log(`✓ [check-readme-cohorts] 自检通过（${String(cases.length)} 组夹具）`)
  process.exit(0)
}

const isMain = process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`

if (isMain && process.argv.includes('--self-test')) selfTest()

if (isMain) {
  const violations = checkRepo()
  for (const v of violations) console.error(`  ✘ ${v}`)
  if (violations.length > 0) {
    console.error(`[check-readme-cohorts] 未通过：${String(violations.length)} 处 README cohort 声明与根 peer 范围不一致`)
    process.exit(1)
  }
  console.log('[check-readme-cohorts] 通过：4 处 README 的 cohort 档数与列表都与根 package.json peer 范围一致')
}
