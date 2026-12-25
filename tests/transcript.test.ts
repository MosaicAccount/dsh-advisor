import { describe, expect, it } from 'vitest'
import type { ContentBlock, Message } from '@deepseek-ai/dsh-llm'
import { buildSystemSnapshot, buildTranscript, transcriptBudgetChars } from '../src/transcript.js'
import { ADVISOR_SNAPSHOT_HEADING, ADVISOR_SNAPSHOT_UNAVAILABLE } from '../src/shared.js'

function message(role: Message['role'], content: ContentBlock[], extra: Record<string, unknown> = {}): Message {
  return {
    id: `message-${Math.random()}`,
    role,
    content,
    ...extra,
  } as unknown as Message
}

const text = (value: string): ContentBlock => ({ type: 'text', text: value }) as ContentBlock

describe('buildTranscript', () => {
  it('renders visible text and names tool results, but omits hidden or binary input', () => {
    const transcript = buildTranscript([
      message('system', [text('SYSTEM SECRET')], { source: 'system' }),
      message('developer', [text('DEVELOPER SECRET')]),
      message('user', [text('Please fix the bug.')]),
      message('tool', [text('the result')], { toolCallId: 'call-1', isError: false }),
      message('assistant', [
        { type: 'reasoning', text: 'PRIVATE REASONING' } as ContentBlock,
        { type: 'image', source: 'image bytes' } as unknown as ContentBlock,
        { type: 'file', filename: 'secret.txt' } as unknown as ContentBlock,
        { type: 'tool-call', id: 'call-1', name: 'read_file', arguments: '{"path":"a.ts"}' } as ContentBlock,
        text('I am checking.'),
      ]),
    ], { maxChars: 10_000 })

    expect(transcript.truncated).toBe(false)
    expect(transcript.text).toContain('[User]\nPlease fix the bug.')
    expect(transcript.text).toContain('[Tool result: read_file]\nthe result')
    expect(transcript.text).toContain('[Tool call: read_file]\n{"path":"a.ts"}')
    expect(transcript.text).toContain('I am checking.')
    expect(transcript.text).toContain('[image omitted')
    expect(transcript.text).toContain('[file attachment omitted')
    expect(transcript.text).not.toContain('SYSTEM SECRET')
    expect(transcript.text).not.toContain('DEVELOPER SECRET')
    expect(transcript.text).not.toContain('PRIVATE REASONING')
    expect(transcript.text).not.toContain('image bytes')
  })

  it('reports empty conversations without inventing context', () => {
    expect(buildTranscript([], { maxChars: 1000 })).toEqual({
      text: '(No conversation messages are available.)',
      included: 0,
      omitted: 0,
      truncated: false,
    })
  })

  it('keeps the first user message and newest tail under budget', () => {
    const first = `FIRST ${'a'.repeat(1500)}`
    const messages = [
      message('user', [text(first)]),
      ...Array.from({ length: 8 }, (_, index) => message(index % 2 === 0 ? 'assistant' : 'user', [text(`message-${index} ${'b'.repeat(400)}`)])),
      message('assistant', [text('LATEST TAIL')]),
    ]

    const transcript = buildTranscript(messages, { maxChars: 1300, maxEntryChars: 700 })

    expect(transcript.truncated).toBe(true)
    expect(transcript.omitted).toBeGreaterThan(0)
    expect(transcript.text).toContain('FIRST')
    expect(transcript.text).toContain('characters omitted from the end of this message')
    expect(transcript.text).toContain('LATEST TAIL')
    expect(transcript.text).toContain('earlier message')
    expect(transcript.text.length).toBeLessThanOrEqual(1300)
  })

  it('shortens oversized single messages even when the whole conversation could fit it', () => {
    const transcript = buildTranscript(
      [message('user', [text(`start-${'x'.repeat(2000)}-end`)])],
      { maxChars: 5000, maxEntryChars: 300 },
    )

    expect(transcript.truncated).toBe(true)
    expect(transcript.included).toBe(1)
    expect(transcript.omitted).toBe(0)
    expect(transcript.text).toContain('characters omitted from the end of this message')
    expect(transcript.text.length).toBeLessThanOrEqual(5000)
  })
})

describe('transcriptBudgetChars', () => {
  it('uses a conservative default without model context metadata', () => {
    expect(transcriptBudgetChars(undefined, 2048)).toBe(100_000)
    expect(transcriptBudgetChars(0, 2048)).toBe(100_000)
  })

  it('reserves output tokens and clamps the transcript budget', () => {
    expect(transcriptBudgetChars(32_000, 2048)).toBe(42_678)
    expect(transcriptBudgetChars(4000, 2048)).toBe(2_000)
    expect(transcriptBudgetChars(1_000_000, 2048)).toBe(120_000)
  })
})

describe('buildSystemSnapshot', () => {
  function system(
    content: string[],
    source: { kind: 'system-prompt'; sections?: unknown[]; reset?: boolean },
  ): Message {
    return message('system', content.map(text), { source })
  }

  it('folds active sections by name and drops retired sections and notices', () => {
    const snapshot = buildSystemSnapshot([
      system(['A old', 'B', 'C'], {
        kind: 'system-prompt',
        sections: [
          { name: 'a', state: 'active', order: 20, contentIndex: 0 },
          { name: 'b', state: 'active', order: 10, contentIndex: 1 },
          { name: 'c', state: 'active', order: 30, contentIndex: 2 },
        ],
      }),
      system(['A new', 'C no longer applies', 'D'], {
        kind: 'system-prompt',
        sections: [
          { name: 'a', state: 'active', order: 20, contentIndex: 0 },
          { name: 'c', state: 'retired', noticeIndex: [1] },
          { name: 'd', state: 'active', order: 15, contentIndex: 2 },
        ],
      }),
    ], { maxChars: 5_000 })

    expect(snapshot).toBe(`${ADVISOR_SNAPSHOT_HEADING}\nB\n\nD\n\nA new`)
  })

  it('starts over at a reset system prompt', () => {
    const snapshot = buildSystemSnapshot([
      system(['Old rule'], {
        kind: 'system-prompt',
        sections: [{ name: 'a', state: 'active', order: 0, contentIndex: 0 }],
      }),
      system(['Reset rule'], {
        kind: 'system-prompt',
        reset: true,
        sections: [{ name: 'b', state: 'active', order: 5, contentIndex: 0 }],
      }),
    ], { maxChars: 5_000 })

    expect(snapshot).toBe(`${ADVISOR_SNAPSHOT_HEADING}\nReset rule`)
  })

  it('marks the system prompt as omitted when it cannot be reconstructed', () => {
    expect(buildSystemSnapshot(
      [message('user', [text('hello')])],
      { maxChars: 1_000 },
    )).toBe(ADVISOR_SNAPSHOT_UNAVAILABLE)
    expect(buildSystemSnapshot(
      [system(['Legacy whole prompt'], { kind: 'system-prompt' })],
      { maxChars: 1_000 },
    )).toBe(ADVISOR_SNAPSHOT_UNAVAILABLE)
  })

  it('adds no snapshot block when the active prompt has no non-empty sections', () => {
    expect(buildSystemSnapshot(
      [system(['   '], {
        kind: 'system-prompt',
        sections: [{ name: 'a', state: 'active', order: 0, contentIndex: 0 }],
      })],
      { maxChars: 1_000 },
    )).toBe('')
  })

  it('clips an oversized system prompt with an explicit omission marker', () => {
    const snapshot = buildSystemSnapshot(
      [system([`start-${'x'.repeat(3_000)}-end`], {
        kind: 'system-prompt',
        sections: [{ name: 'a', state: 'active', order: 0, contentIndex: 0 }],
      })],
      { maxChars: 500 },
    )

    expect(snapshot.length).toBeLessThanOrEqual(500)
    expect(snapshot).toContain('characters omitted from the end of this message')
  })
})
