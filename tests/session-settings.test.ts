import { describe, expect, it } from 'vitest'
import { ADVISOR_DEFAULTS, resolveAdvisorSettings } from '../src/shared.js'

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

  it('keeps the shared token and timeout limits', () => {
    const resolved = resolveAdvisorSettings(settings, 'session-1')
    expect(resolved.maxTokens).toBe(global.maxTokens)
    expect(resolved.timeoutSeconds).toBe(global.timeoutSeconds)
  })
})
