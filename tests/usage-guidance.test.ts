import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { apply, advisorUsageGuidance, ADVISOR_USAGE_GUIDANCE } from '../src/index.js'

type AdvisorConfig = Parameters<typeof advisorUsageGuidance>[0]

function config(
  route: { provider?: string; model?: string } = {},
  sessionSelections: Record<string, { provider: string; model: string; reasoningEffort: string }> = {},
): AdvisorConfig {
  const field = (value: unknown) => ({ get: () => value })
  return {
    provider: field(route.provider ?? ''),
    model: field(route.model ?? ''),
    reasoningEffort: field(''),
    maxTokens: field(2048),
    timeoutSeconds: field(180),
    sessionSelections: field(sessionSelections),
  } as unknown as AdvisorConfig
}

describe('advisorUsageGuidance', () => {
  it('stays out of conversations that cannot reach an advisor', () => {
    expect(advisorUsageGuidance(config(), 'session-1', true)).toBe('')
    expect(advisorUsageGuidance(config({ provider: 'provider-a' }), 'session-1', true)).toBe('')
    expect(advisorUsageGuidance(config({ provider: 'provider-a', model: 'model-a' }), undefined, true)).toBe('')
  })

  it('is injected once an advisor model is configured and the tool is visible', () => {
    expect(
      advisorUsageGuidance(config({ provider: 'provider-a', model: 'model-a' }), 'session-1', true),
    ).toBe(ADVISOR_USAGE_GUIDANCE)
  })

  it('is withheld when the advisor tool is not visible', () => {
    expect(
      advisorUsageGuidance(config({ provider: 'provider-a', model: 'model-a' }), 'session-1', false),
    ).toBe('')
  })

  it('follows the selection of the conversation itself', () => {
    const selected = { provider: 'provider-b', model: 'model-b', reasoningEffort: '' }
    expect(
      advisorUsageGuidance(config({}, { 'session-1': selected }), 'session-1', true),
    ).toBe(ADVISOR_USAGE_GUIDANCE)
    const cleared = { provider: '', model: '', reasoningEffort: '' }
    expect(
      advisorUsageGuidance(
        config({ provider: 'provider-a', model: 'model-a' }, { 'session-1': cleared }),
        'session-1',
        true,
      ),
    ).toBe('')
  })
})

describe('apply', () => {
  function registeredSection(
    route: { provider?: string; model?: string },
    visible: boolean | 'throws',
  ) {
    let registered: { name: string; order: number; text: (context: unknown) => string } | undefined
    const ctx = {
      effect: (callback: () => () => void) => callback(),
      tools: {
        register: () => () => {},
        get: () => {
          if (visible === 'throws') throw new Error('tool registry unavailable')
          return visible ? {} : undefined
        },
      },
      systemPrompt: {
        section: (section: { name: string; order: number; text: (context: unknown) => string }) => {
          registered = section
          return () => {}
        },
      },
      inject: (_deps: string[], callback: (child: unknown) => void) => callback(ctx),
    }
    apply(ctx as unknown as Context, config(route) as never)
    return registered!
  }

  it('registers a stable section that follows configuration and tool visibility', () => {
    const context = { session: { id: 'session-1' }, scope: {} }
    const configured = registeredSection({ provider: 'provider-a', model: 'model-a' }, true)
    expect(configured.name).toBe('dsh-advisor:usage')
    expect(configured.order).toBe(50)
    expect(configured.text(context)).toBe(ADVISOR_USAGE_GUIDANCE)
    expect(registeredSection({}, true).text(context)).toBe('')
    expect(registeredSection({ provider: 'provider-a', model: 'model-a' }, false).text(context)).toBe('')
  })

  it('withdraws the section when the tool registry cannot be read', () => {
    const section = registeredSection({ provider: 'provider-a', model: 'model-a' }, 'throws')
    expect(section.text({ session: { id: 'session-1' }, scope: {} })).toBe('')
  })
})
