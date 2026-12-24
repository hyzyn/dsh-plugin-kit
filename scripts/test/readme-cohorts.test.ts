/**
 * `scripts/check-readme-cohorts.mjs` 的单元测试 —— README cohort 声明与根 peer 范围的一致性闸。
 *
 * 2026-12-23 的实证：rc.5 适配时 `README.en.md` 的档数与列表漏改，而 `readme-facts` /
 * `readme-structure` / `toolchain:check` 全绿（没有守卫读这段散文）。这里钉住：
 *   ① 真实仓通过；② 漏 cohort / 档数词错 / 顺序错 / 缺文件 / 锚点变更都必须报。
 */
import { describe, expect, it } from 'vitest'

import {
  checkReadmeCohorts,
  checkRepo,
  extractCohortDeclaration,
  parseCountWord,
  COHORT_DECLARATIONS,
} from '../check-readme-cohorts.mjs'

const COHORTS = ['0.1.7-rc.2', '0.3.0-rc.5']

function fixtureDocs({ zhCount = '二', enCount = 'two', list = COHORTS } = {}) {
  const zhList = list.map((c) => `\`${c}\``).join('、')
  const enList = list.map((c) => `\`${c}\``).join(', ')
  return {
    'README.md': `当前适配${zhCount}档基线：DSH ${zhList}**；`,
    'README.en.md': `**${enCount.charAt(0).toUpperCase() + enCount.slice(1)} DSH cohorts are currently\n  supported: ${enList}**;`,
    'packages/codegraph/README.md': `- **DSH**：支持${zhCount}档——${zhList}。`,
    'packages/codegraph/README.en.md': `- **DSH**: **${enCount} supported tiers**: ${enList}. **text**`,
  }
}

describe('档数词解析', () => {
  it('中文与英文档数词都认，认不出不猜', () => {
    expect(parseCountWord('二十三', 'zh')).toBe(23)
    expect(parseCountWord('十', 'zh')).toBe(10)
    expect(parseCountWord('二十', 'zh')).toBe(20)
    expect(parseCountWord('廿三', 'zh')).toBeUndefined()
    expect(parseCountWord('twenty-three', 'en')).toBe(23)
    expect(parseCountWord('twenty-x', 'en')).toBeUndefined()
    expect(parseCountWord('thirty', 'en')).toBe(30)
    expect(parseCountWord('twenty-two-more', 'en')).toBeUndefined()
  })
})

describe('cohort 声明抽取与核对', () => {
  it('真实仓库 4 处声明全部一致', () => {
    expect(checkRepo()).toEqual([])
  })

  it('配对正确 → 无违规', () => {
    expect(checkReadmeCohorts({ cohorts: COHORTS, docs: fixtureDocs() })).toEqual([])
  })

  it('反例：英文根 README 漏最新 cohort → 报缺项与档数', () => {
    const docs = fixtureDocs({
      list: COHORTS,
      enCount: 'one',
    })
    docs['README.en.md'] = docs['README.en.md'].replace(', `0.3.0-rc.5`', '')
    const joined = checkReadmeCohorts({ cohorts: COHORTS, docs }).join('\n')
    expect(joined).toContain('README.en.md')
    expect(joined).toContain('档数')
    expect(joined).toContain('缺 0.3.0-rc.5')
  })

  it('反例：中文根 README 档数词写错 → 报', () => {
    const wrong = { ...fixtureDocs(), 'README.md': fixtureDocs()['README.md'].replace('二档', '三档') }
    const joined = checkReadmeCohorts({ cohorts: COHORTS, docs: wrong }).join('\n')
    expect(joined).toContain('README.md')
    expect(joined).toContain('档数 3')
  })

  it('反例：codegraph 英文列表顺序颠倒 → 报顺序', () => {
    const docs = { ...fixtureDocs() }
    docs['packages/codegraph/README.en.md'] =
      docs['packages/codegraph/README.en.md'].replace('`0.1.7-rc.2`, `0.3.0-rc.5`', '`0.3.0-rc.5`, `0.1.7-rc.2`')
    const joined = checkReadmeCohorts({ cohorts: COHORTS, docs }).join('\n')
    expect(joined).toContain('codegraph/README.en.md')
    expect(joined).toContain('顺序')
  })

  it('反例：缺文件 / 锚点文案改了 → 报，且不恒绿', () => {
    const docs = { ...fixtureDocs(), 'packages/codegraph/README.md': undefined, 'README.md': '# 没有声明' }
    const joined = checkReadmeCohorts({ cohorts: COHORTS, docs }).join('\n')
    expect(joined).toContain('packages/codegraph/README.md: 缺文件')
    expect(joined).toContain('README.md: 找不到 cohort 声明')
  })

  it('4 处声明锚点都真实存在（避免锚点漂成恒绿）', () => {
    for (const decl of COHORT_DECLARATIONS) {
      const got = extractCohortDeclaration(fixtureDocs()[decl.file], decl)
      expect(got.error).toBeUndefined()
      expect(got.versions).toEqual(COHORTS)
    }
  })
})
