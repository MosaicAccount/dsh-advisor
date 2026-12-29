import { describe, expect, it } from 'vitest'
import { Config } from '../src/index.js'
import { ADVISOR_DEFAULTS, ADVISOR_LIMITS, resolveAdvisorSettings } from '../src/shared.js'

describe('resolveAdvisorSettings', () => {
  const global = {
    ...ADVISOR_DEFAULTS,
    provider: 'provider-a',
    model: 'model-a',
    reasoningEffort: 'low',
  }
  const settings = {
    ...global,
    sessionSelections: {
      'session-1': { provider: 'provider-b', model: 'model-b', reasoningEffort: 'high' },
    },
  }

  it('uses the default advisor for a conversation without an override', () => {
    expect(resolveAdvisorSettings(settings, 'session-2')).toEqual(settings)
    expect(resolveAdvisorSettings(settings, undefined)).toBe(settings)
  })

  it('uses the selected advisor model only for its conversation', () => {
    expect(resolveAdvisorSettings(settings, 'session-1')).toEqual({
      ...global,
      sessionSelections: settings.sessionSelections,
      provider: 'provider-b',
      model: 'model-b',
      reasoningEffort: 'high',
    })
  })

  it('keeps the shared timeout limit', () => {
    const resolved = resolveAdvisorSettings(settings, 'session-1')
    expect(resolved.timeoutSeconds).toBe(global.timeoutSeconds)
  })

  it('no longer declares a maximum output setting', () => {
    expect('maxTokens' in ADVISOR_DEFAULTS).toBe(false)
    expect(ADVISOR_LIMITS).toEqual({ timeoutSeconds: { min: 10, max: 900 } })
    const schema = Config as unknown as { dict: Record<string, unknown> }
    expect(Object.keys(schema.dict)).not.toContain('maxTokens')
    expect(Object.keys(schema.dict)).toEqual([
      'provider',
      'model',
      'reasoningEffort',
      'timeoutSeconds',
      'sessionSelections',
    ])
  })
})
