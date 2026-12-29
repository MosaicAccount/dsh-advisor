import { describe, expect, it } from 'vitest'
import type {
  GenerateOptions,
  LlmCallConfig,
  LlmResolvedModelInfo,
  LlmRuntime,
  Message,
  PreparedLlmCall,
  StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { ADVISOR_SYSTEM_PROMPT, runAdvisor, type AdvisorRunOptions } from '../src/advisor.js'
import { ADVISOR_SNAPSHOT_HEADING } from '../src/shared.js'
import {
  ADVISOR_REQUEST_FRAME_TOKENS,
  estimateAdvisorTokens,
  resolveAdvisorBudget,
} from '../src/tokens.js'

interface Capture {
  config?: LlmCallConfig
  prepareSignal?: AbortSignal | undefined
  resolved?: { provider: string; model: string; signal: AbortSignal | undefined }
  request?: GenerateOptions
}

interface ModelInfoOptions {
  contextWindow?: number
  defaultMaxTokens?: number
}

function makeLlm(
  stream: (options: GenerateOptions) => AsyncIterable<StreamChunk>,
  capture: Capture,
  modelInfo: ModelInfoOptions = { contextWindow: 400_000, defaultMaxTokens: 128_000 },
): Pick<LlmRuntime, 'prepareCall' | 'resolveModelInfo'> {
  return {
    async resolveModelInfo(provider, model, signal) {
      capture.resolved = { provider, model, signal }
      return {
        provider,
        id: model,
        name: model,
        ...(modelInfo.contextWindow === undefined ? {} : { context: { contextWindow: modelInfo.contextWindow } }),
        ...(modelInfo.defaultMaxTokens === undefined ? {} : { defaultMaxTokens: modelInfo.defaultMaxTokens }),
      } as unknown as LlmResolvedModelInfo
    },
    async prepareCall(config, signal) {
      capture.config = config
      capture.prepareSignal = signal
      const prepared = {
        config,
        ...(modelInfo.contextWindow === undefined ? {} : { context: { contextWindow: modelInfo.contextWindow } }),
        async *stream(options: GenerateOptions) {
          capture.request = options
          yield* stream(options)
        },
      } as unknown as PreparedLlmCall
      return prepared
    },
  }
}

function conversation(): Message[] {
  return [
    {
      id: 's1',
      role: 'system',
      source: {
        kind: 'system-prompt',
        sections: [{ name: 'base', state: 'active', order: 0, contentIndex: 0 }],
      },
      content: [{ type: 'text', text: 'Follow the repository rules.' }],
    },
    { id: 'u1', role: 'user', source: 'user', content: [{ type: 'text', text: 'Fix the parser bug.' }] },
  ] as unknown as Message[]
}

function options(overrides: Partial<AdvisorRunOptions> = {}): AdvisorRunOptions {
  const controller = new AbortController()
  return {
    provider: 'provider-a',
    model: 'model-a',
    reasoningEffort: '',
    timeoutMs: 5_000,
    signal: controller.signal,
    sessionId: 'session-main' as AdvisorRunOptions['sessionId'],
    messages: conversation(),
    ...overrides,
  }
}


const stop = (): StreamChunk => ({ type: 'finish', reason: { kind: 'stop' } })

describe('runAdvisor', () => {
  it('skips dispatch and reports not_configured when the route is empty', async () => {
    let called = false
    const llm: Pick<LlmRuntime, 'prepareCall' | 'resolveModelInfo'> = {
      async resolveModelInfo() {
        called = true
        throw new Error('must not be called')
      },
      async prepareCall() {
        called = true
        throw new Error('must not be called')
      },
    }

    const result = await runAdvisor(llm, options({ provider: '  ', model: 'model-a' }))

    expect(called).toBe(false)
    expect(result.status).toBe('not_configured')
    expect(result.message).toContain('Settings → Models')
    expect(result.call).toEqual({
      provider: '',
      model: 'model-a',
      reasoningEffort: '',
      requested: false,
    })
  })

  it('sends the advisor system prompt and a system-prompt snapshot with the transcript', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield { type: 'text-delta', index: 0, text: 'Look at ' }
      yield { type: 'text-delta', index: 0, text: 'the parser.' }
      yield stop()
    }, capture)

    const result = await runAdvisor(llm, options({ provider: ' provider-a ', model: ' model-a ', reasoningEffort: ' high ' }))

    expect(result).toMatchObject({ status: 'advice', message: 'Look at the parser.' })
    expect(result.call).toMatchObject({
      provider: 'provider-a',
      model: 'model-a',
      reasoningEffort: 'high',
      requested: true,
      answer: 'Look at the parser.',
    })
    expect(capture.config).toEqual({
      provider: 'provider-a',
      model: 'model-a',
      maxTokens: 128_000,
      reasoningEffort: 'high',
    })
    expect(capture.resolved).toMatchObject({ provider: 'provider-a', model: 'model-a' })
    expect(capture.request?.system).toBe(ADVISOR_SYSTEM_PROMPT)
    expect(capture.request?.messages).toHaveLength(1)
    expect(capture.request?.messages[0]?.role).toBe('user')
    const sent = capture.request?.messages[0]?.content[0]
    expect(sent?.type).toBe('text')
    expect(sent?.type === 'text' ? sent.text : '').toContain('Fix the parser bug.')
    expect(sent?.type === 'text' ? sent.text : '').toContain(ADVISOR_SNAPSHOT_HEADING)
    expect(sent?.type === 'text' ? sent.text : '').toContain('Follow the repository rules.')
    expect(result.call.question).toBe(sent?.type === 'text' ? sent.text : undefined)
    expect(capture.request?.tools).toBeUndefined()
    expect(capture.request?.sessionId).toBe('session-main')
  })

  it('forwards the calling session id to the prepared stream', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield { type: 'text-delta', index: 0, text: 'ok' }
      yield stop()
    }, capture)
    const sessionId = 'session-opencode' as AdvisorRunOptions['sessionId']

    await runAdvisor(llm, options({ sessionId }))

    expect(capture.request?.sessionId).toBe(sessionId)
  })

  it('shares one token budget between the snapshot and the transcript', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield { type: 'text-delta', index: 0, text: 'ok' }
      yield stop()
    }, capture, { contextWindow: 4_000, defaultMaxTokens: 1_024 })
    const messages = [
      {
        id: 's1',
        role: 'system',
        source: {
          kind: 'system-prompt',
          sections: [{ name: 'base', state: 'active', order: 0, contentIndex: 0 }],
        },
        content: [{ type: 'text', text: `RULES ${'r'.repeat(5_000)}` }],
      },
      { id: 'u1', role: 'user', content: [{ type: 'text', text: `FIRST ${'a'.repeat(500)}` }] },
      ...Array.from({ length: 8 }, (_, index) => ({
        id: `m${index}`,
        role: index % 2 === 0 ? 'assistant' : 'user',
        content: [{ type: 'text', text: `message-${index} ${'b'.repeat(400)}` }],
      })),
      { id: 'last', role: 'assistant', content: [{ type: 'text', text: 'LATEST TAIL' }] },
    ] as unknown as Message[]

    const result = await runAdvisor(llm, options({ messages }))
    const sent = capture.request?.messages[0]?.content[0]
    const text = sent?.type === 'text' ? sent.text : ''
    const resolved = resolveAdvisorBudget({
      contextWindow: 4_000,
      defaultMaxTokens: 1_024,
      systemPromptTokens: estimateAdvisorTokens(ADVISOR_SYSTEM_PROMPT),
    })
    expect(resolved.ok).toBe(true)
    if (!resolved.ok) throw new Error('expected a usable budget')

    expect(estimateAdvisorTokens(text)).toBeLessThanOrEqual(resolved.budget.conversationBudget)
    expect(text).toContain('LATEST TAIL')
    expect(text).toContain('characters omitted from the end of this message')
    expect(text).toContain('earlier message')
    expect(result.call.question).toBe(text)
    expect(capture.request?.tools).toBeUndefined()
  })

  it('uses the model default output limit when the input is small', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield { type: 'text-delta', index: 0, text: 'ok' }
      yield stop()
    }, capture, { contextWindow: 400_000, defaultMaxTokens: 128_000 })

    await runAdvisor(llm, options())

    expect(capture.config?.maxTokens).toBe(128_000)
  })

  it('tightens the output limit for a large input without going below the 16k floor', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield { type: 'text-delta', index: 0, text: 'ok' }
      yield stop()
    }, capture, { contextWindow: 128_000, defaultMaxTokens: 128_000 })
    const messages = Array.from({ length: 30 }, (_, index) => ({
      id: `m${index}`,
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: [{ type: 'text', text: `message-${index} ${'x'.repeat(20_000)}` }],
    })) as unknown as Message[]

    const result = await runAdvisor(llm, options({ messages }))
    const sent = capture.request?.messages[0]?.content[0]
    const question = sent?.type === 'text' ? sent.text : ''
    const inputTokens =
      estimateAdvisorTokens(ADVISOR_SYSTEM_PROMPT) + estimateAdvisorTokens(question) + ADVISOR_REQUEST_FRAME_TOKENS
    const expected = Math.min(128_000, Math.max(16_384, 128_000 - inputTokens - 2_048))

    expect(result.status).toBe('advice')
    expect(capture.config?.maxTokens).toBe(expected)
    expect(capture.config?.maxTokens).toBeLessThan(128_000)
    expect(capture.config?.maxTokens).toBeGreaterThanOrEqual(16_384)
    expect(inputTokens + (capture.config?.maxTokens ?? 0) + 2_048).toBeLessThanOrEqual(128_000)
  })

  it('respects a smaller model output limit and falls back when the limit is missing', async () => {
    const capture: Capture = {}
    const llm8k = makeLlm(async function* () {
      yield stop()
    }, capture, { contextWindow: 32_000, defaultMaxTokens: 8_192 })
    await runAdvisor(llm8k, options())
    expect(capture.config?.maxTokens).toBe(8_192)

    const fallbackCapture: Capture = {}
    const llmFallback = makeLlm(async function* () {
      yield stop()
    }, fallbackCapture, { contextWindow: 32_000 })
    await runAdvisor(llmFallback, options())
    expect(fallbackCapture.config?.maxTokens).toBe(16_384)
  })

  it('reports a failed resolveModelInfo without calling prepareCall', async () => {
    let prepared = false
    const llm: Pick<LlmRuntime, 'prepareCall' | 'resolveModelInfo'> = {
      async resolveModelInfo() {
        throw new Error('unknown model')
      },
      async prepareCall() {
        prepared = true
        throw new Error('must not be called')
      },
    }

    const result = await runAdvisor(llm, options())

    expect(result.status).toBe('error')
    expect(result.message).toContain('could not be resolved')
    expect(result.message).toContain('unknown model')
    expect(result.message).toContain('Continue with your own judgement.')
    expect(prepared).toBe(false)
  })

  it('returns an explicit error when the model window cannot fit the minimum budgets', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield stop()
    }, capture, { contextWindow: 3_072, defaultMaxTokens: 128_000 })

    const result = await runAdvisor(llm, options())

    expect(result.status).toBe('error')
    expect(result.message).toContain('context window')
    expect(capture.config).toBeUndefined()
    expect(capture.request).toBeUndefined()
  })

  it('prefers the completed text block when a provider sends block-end', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield { type: 'text-delta', index: 0, text: 'partial' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'final answer' } }
      yield stop()
    }, capture)

    await expect(runAdvisor(llm, options())).resolves.toMatchObject({
      status: 'advice',
      message: 'final answer',
      call: {
        provider: 'provider-a',
        model: 'model-a',
        reasoningEffort: '',
        requested: true,
        answer: 'final answer',
      },
    })
  })

  it('marks an answer cut by max-tokens as truncated and tells the main model to continue', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield { type: 'text-delta', index: 0, text: 'beginning' }
      yield { type: 'finish', reason: { kind: 'max-tokens' } }
    }, capture)

    const result = await runAdvisor(llm, options())

    expect(result.status).toBe('truncated')
    expect(result.message).toContain('beginning')
    expect(result.message).toContain('max-tokens limit')
    expect(result.message).toContain('thinking tokens')
    expect(result.message).toContain("Lower the advisor's reasoning effort or choose an advisor model with a larger output limit.")
    expect(result.message).toContain('Continue with your own judgement.')
    expect(result.message.toLowerCase()).not.toContain('timeout')
  })

  it('explains an empty max-tokens result with actionable advice', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield { type: 'finish', reason: { kind: 'max-tokens' } }
    }, capture)

    const result = await runAdvisor(llm, options())

    expect(result.status).toBe('error')
    expect(result.message).toContain('thinking tokens')
    expect(result.message).toContain("Lower the advisor's reasoning effort or choose an advisor model with a larger output limit.")
    expect(result.message).toContain('Continue with your own judgement.')
    expect(result.message.toLowerCase()).not.toContain('timeout')
  })

  it('treats a stream without a finish signal as an incomplete answer', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield { type: 'text-delta', index: 0, text: 'perhaps' }
    }, capture)

    const result = await runAdvisor(llm, options())

    expect(result.status).toBe('truncated')
    expect(result.message).toContain('without a completion signal')
  })

  it('reports a tool-call request as an error because advisors have no tools', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield { type: 'text-delta', index: 0, text: 'I need to run a command.' }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
    }, capture)

    const result = await runAdvisor(llm, options())

    expect(result.status).toBe('error')
    expect(result.message).toContain('tried to call a tool')
    expect(result.message).toContain('I need to run a command.')
    expect(result.call.answer).toBe('I need to run a command.')
  })

  it('surfaces a provider failure as a normal advisory message', async () => {
    const capture: Capture = {}
    const llm = makeLlm(async function* () {
      yield {
        type: 'finish',
        reason: { kind: 'error', failure: { message: 'upstream 503' } },
      } as unknown as StreamChunk
    }, capture)

    const result = await runAdvisor(llm, options())

    expect(result.status).toBe('error')
    expect(result.message).toContain('upstream 503')
    expect(result.message).toContain('Continue with your own judgement.')
  })

  it('reports a failed prepareCall without throwing', async () => {
    const llm: Pick<LlmRuntime, 'prepareCall' | 'resolveModelInfo'> = {
      async resolveModelInfo() {
        return {} as LlmResolvedModelInfo
      },
      async prepareCall() {
        throw new Error('no route for provider-a')
      },
    }

    const result = await runAdvisor(llm, options())

    expect(result.status).toBe('error')
    expect(result.message).toContain('could not be prepared')
    expect(result.message).toContain('no route for provider-a')
    expect(result.call).toEqual({
      provider: 'provider-a',
      model: 'model-a',
      reasoningEffort: '',
      requested: false,
    })
  })

  it('returns timeout when the deadline aborts the stream', async () => {
    const capture: Capture = {}
    const llm = makeLlm((request) => (async function* () {
      const signal = request.signal
      while (signal !== undefined && !signal.aborted) {
        await new Promise(resolve => setTimeout(resolve, 5))
      }
    })(), capture)

    const result = await runAdvisor(llm, options({ timeoutMs: 20 }))

    expect(capture.request?.signal?.aborted).toBe(true)
    expect(result.status).toBe('timeout')
    expect(result.message).toContain('timed out')
    expect(result.call).toMatchObject({ requested: true, answer: '' })
  })

  it('propagates cancellation from the calling agent instead of returning advice', async () => {
    const controller = new AbortController()
    const capture: Capture = {}
    const llm = makeLlm((request) => (async function* () {
      const signal = request.signal
      while (signal !== undefined && !signal.aborted) {
        await new Promise(resolve => setTimeout(resolve, 5))
      }
    })(), capture)

    const pending = runAdvisor(llm, options({ signal: controller.signal, timeoutMs: 5_000 }))
    setTimeout(() => controller.abort(), 10)

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('does not dispatch an already cancelled request', async () => {
    const controller = new AbortController()
    controller.abort()
    let called = false
    const llm: Pick<LlmRuntime, 'prepareCall' | 'resolveModelInfo'> = {
      async resolveModelInfo() {
        called = true
        throw new Error('must not be called')
      },
      async prepareCall() {
        called = true
        throw new Error('must not be called')
      },
    }

    await expect(runAdvisor(llm, options({ signal: controller.signal }))).rejects.toMatchObject({ name: 'AbortError' })
    expect(called).toBe(false)
  })

})
