import { describe, expect, it } from 'vitest'
import {
  ADVISOR_REQUEST_FRAME_TOKENS,
  ADVISOR_SNAPSHOT_MAX_TOKENS,
  estimateAdvisorTokens,
  resolveAdvisorBudget,
  resolveAdvisorOutputTokens,
} from '../src/tokens.js'

describe('estimateAdvisorTokens', () => {
  it('estimates ASCII at four characters per token', () => {
    expect(estimateAdvisorTokens('')).toBe(0)
    expect(estimateAdvisorTokens('abcd')).toBe(1)
    expect(estimateAdvisorTokens('abcde')).toBe(2)
    expect(estimateAdvisorTokens('a'.repeat(8))).toBe(2)
  })

  it('charges every non-ASCII code unit one token', () => {
    expect(estimateAdvisorTokens('你好')).toBe(2)
    expect(estimateAdvisorTokens('中文abc')).toBe(3)
    expect(estimateAdvisorTokens('a中b')).toBe(2)
  })

  it('does not underestimate emoji surrogate pairs', () => {
    expect(estimateAdvisorTokens('😀')).toBe(2)
    expect(estimateAdvisorTokens('a😀b')).toBe(3)
    expect(estimateAdvisorTokens('😀'.repeat(3))).toBeGreaterThanOrEqual('😀'.repeat(3).length)
  })
})

describe('resolveAdvisorBudget', () => {
  function budget(contextWindow: number | undefined, defaultMaxTokens: number | undefined, systemPromptTokens = 0) {
    const result = resolveAdvisorBudget({ contextWindow, defaultMaxTokens, systemPromptTokens })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected a usable budget')
    return result.budget
  }

  it('matches the documented numeric cases', () => {
    const cases = [
      { W: 400_000, C: 128_000, F: 16_384, I: 80_000, A: 10_000, O: 128_000 },
      { W: 128_000, C: 128_000, F: 16_384, I: 80_000, A: 10_000, O: 115_952 },
      { W: 128_000, C: 128_000, F: 16_384, I: 80_000, A: 80_000, O: 45_952 },
      { W: 32_000, C: 128_000, F: 16_384, I: 13_568, A: 10_000, O: 19_952 },
      { W: 32_000, C: 128_000, F: 16_384, I: 13_568, A: 13_568, O: 16_384 },
      { W: 32_000, C: 16_384, F: 16_384, I: 13_568, A: 10_000, O: 16_384 },
      { W: 32_000, C: 8_192, F: 8_192, I: 21_760, A: 10_000, O: 8_192 },
    ]
    for (const { W, C, F, I, A, O } of cases) {
      const resolved = budget(W, C)
      expect(resolved).toMatchObject({
        windowTokens: W,
        windowKnown: true,
        outputCeiling: C,
        outputFloor: F,
        inputLimit: I,
      })
      expect(resolveAdvisorOutputTokens(resolved, A)).toBe(O)
    }
  })

  it('falls back when the model omits its defaults', () => {
    const missing = budget(undefined, undefined)
    expect(missing).toMatchObject({
      windowTokens: 128_000,
      windowKnown: false,
      outputCeiling: 16_384,
      outputFloor: 16_384,
      inputLimit: 80_000,
    })
    const invalid = budget(0, 0)
    expect(invalid).toMatchObject({
      windowTokens: 128_000,
      windowKnown: false,
      outputCeiling: 16_384,
    })
  })

  it('subtracts the fixed overhead and halves the snapshot budget', () => {
    const resolved = budget(32_000, 128_000, 8_000)
    expect(resolved.fixedOverhead).toBe(8_000 + ADVISOR_REQUEST_FRAME_TOKENS)
    expect(resolved.conversationBudget).toBe(13_568 - 8_000 - ADVISOR_REQUEST_FRAME_TOKENS)
    expect(resolved.snapshotBudget).toBe(Math.floor(resolved.conversationBudget / 2))
    expect(resolved.snapshotBudget).toBeLessThan(ADVISOR_SNAPSHOT_MAX_TOKENS)
    const huge = budget(400_000, 128_000)
    expect(huge.snapshotBudget).toBe(ADVISOR_SNAPSHOT_MAX_TOKENS)
  })

  it('lowers the output floor on a small window and rejects a window that is still too small', () => {
    const small = budget(4_096, 128_000)
    expect(small.windowKnown).toBe(true)
    expect(small.outputFloor).toBe(1_024)
    expect(small.inputLimit).toBe(1_024)
    expect(budget(3_073, 128_000).outputFloor).toBe(1)

    expect(resolveAdvisorBudget({ contextWindow: 3_072, defaultMaxTokens: 128_000, systemPromptTokens: 0 }))
      .toEqual({ ok: false, windowTokens: 3_072 })
    expect(resolveAdvisorBudget({ contextWindow: 3_073, defaultMaxTokens: 128_000, systemPromptTokens: 2_000 }))
      .toEqual({ ok: false, windowTokens: 3_073 })
  })
})
