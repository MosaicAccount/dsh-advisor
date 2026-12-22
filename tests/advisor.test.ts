import { describe, expect, it } from 'vitest'
import type {
  GenerateOptions,
  LlmCallConfig,
  LlmRuntime,
  Message,
  PreparedLlmCall,
  StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { ADVISOR_SYSTEM_PROMPT, runAdvisor, type AdvisorRunOptions } from '../src/advisor.js'

interface Capture {
  config?: LlmCallConfig
  prepareSignal?: AbortSignal | undefined
  request?: GenerateOptions
}

function makeLlm(stream: (options: GenerateOptions) => AsyncIterable<StreamChunk>, capture: Capture): Pick<LlmRuntime, 'prepareCall'> {
  return {
    async prepareCall(config, signal) {
      capture.config = config
      capture.prepareSignal = signal
      const prepared = {
        config,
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
    { id: 'u1', role: 'user', source: 'user', content: [{ type: 'text', text: 'Fix the parser bug.' }] },
  ] as unknown as Message[]
}

function options(overrides: Partial<AdvisorRunOptions> = {}): AdvisorRunOptions {
  const controller = new AbortController()
  return {
    provider: 'provider-a',
    model: 'model-a',
    reasoningEffort: '',
    maxTokens: 1024,
    timeoutMs: 5_000,
    signal: controller.signal,
    messages: conversation(),
    ...overrides,
  }
}


const stop = (): StreamChunk => ({ type: 'finish', reason: { kind: 'stop' } })

describe('runAdvisor', () => {
  it('skips dispatch and reports not_configured when the route is empty', async () => {
    let called = false
    const llm: Pick<LlmRuntime, 'prepareCall'> = {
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

  it('sends only the advisor system prompt and the bounded transcript', async () => {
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
      maxTokens: 1024,
      reasoningEffort: 'high',
    })
    expect(capture.request?.system).toBe(ADVISOR_SYSTEM_PROMPT)
    expect(capture.request?.messages).toHaveLength(1)
    expect(capture.request?.messages[0]?.role).toBe('user')
    const sent = capture.request?.messages[0]?.content[0]
    expect(sent?.type).toBe('text')
    expect(sent?.type === 'text' ? sent.text : '').toContain('Fix the parser bug.')
    expect(result.call.question).toBe(sent?.type === 'text' ? sent.text : undefined)
    expect(capture.request?.tools).toBeUndefined()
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
    expect(result.message).toContain('Continue with your own judgement.')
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
    const llm: Pick<LlmRuntime, 'prepareCall'> = {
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
    const llm: Pick<LlmRuntime, 'prepareCall'> = {
      async prepareCall() {
        called = true
        throw new Error('must not be called')
      },
    }

    await expect(runAdvisor(llm, options({ signal: controller.signal }))).rejects.toMatchObject({ name: 'AbortError' })
    expect(called).toBe(false)
  })

})
