/** Render the conversation into the bounded, text-only transcript an advisor reads. */

import type { ContentBlock, Message } from '@deepseek-ai/dsh-llm'
import { ADVISOR_SNAPSHOT_HEADING, ADVISOR_SNAPSHOT_UNAVAILABLE } from './shared.js'

/** Result of fitting a conversation into a character budget. */
export interface AdvisorTranscript {
  /** The text sent to the advisor. */
  text: string
  /** Messages represented in the text, including partially included ones. */
  included: number
  /** Messages left out entirely. */
  omitted: number
  /** Whether at least one message was shortened or left out. */
  truncated: boolean
}

/** Limits applied to every message and to the final transcript. */
export interface TranscriptOptions {
  /** Maximum characters in the returned text. */
  maxChars: number
  /** Maximum characters taken from one message before assembling the transcript. */
  maxEntryChars?: number
}

/** Limits for formatting the main agent's current system prompt into the transcript. */
export interface SystemSnapshotOptions {
  /** Maximum characters in the returned snapshot. */
  maxChars: number
}

interface FoldedSection {
  name: string
  order: number
  text: string
}

interface Entry {
  /** Position in the original message list. */
  index: number
  /** Formatted message text. */
  text: string
  /** Whether this is the first user-role message with visible content. */
  firstUser: boolean
}

/** Marker used when part of a single long message was cut off. */
function cutMarker(omittedChars: number): string {
  return `\n[... ${omittedChars} characters omitted from the end of this message ...]`
}

/** Clip one string to a maximum length, including an explicit omission marker. */
function clip(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  let prefixLength = Math.max(0, maxChars - cutMarker(text.length).length)
  // The marker length depends on the omitted digit count; settle it before slicing.
  for (let pass = 0; pass < 2; pass += 1) {
    prefixLength = Math.max(0, maxChars - cutMarker(text.length - prefixLength).length)
  }
  if (prefixLength < 20) return text.slice(0, maxChars)
  return `${text.slice(0, prefixLength)}${cutMarker(text.length - prefixLength)}`
}

/** Render one block without exposing hidden reasoning or binary attachments. */
function renderBlock(block: ContentBlock, toolNames: ReadonlyMap<string, string>): string {
  switch (block.type) {
    case 'text':
      return block.text.trim()
    case 'reasoning':
      // Reasoning is private model thought, not something the user showed the agent.
      return ''
    case 'image':
      return '[image omitted; the advisor reads text only]'
    case 'file':
      return '[file attachment omitted; the advisor reads text only]'
    case 'tool-call': {
      const name = block.name || toolNames.get(block.id) || 'unknown'
      return `[Tool call: ${name}]\n${block.arguments.trim() || '{}'}`
    }
    case 'tool-addition':
    case 'tool-removal':
      return ''
    default:
      // ContentBlockMap is merge-extensible, so plugins may add other blocks.
      return `[${(block as { type?: unknown }).type ?? 'unknown'} block omitted]`
  }
}

/** Return a short label for the role and, for a tool result, the tool's name. */
function roleLabel(message: Message, toolNames: ReadonlyMap<string, string>): string {
  switch (message.role) {
    case 'user':
      return 'User'
    case 'assistant':
      return 'Assistant'
    case 'tool': {
      const name = toolNames.get(message.toolCallId) ?? 'unknown tool'
      return `Tool result: ${name}${message.isError ? ' (error)' : ''}`
    }
    default:
      return message.role
  }
}

/** Render all tool calls first so a later result can name the tool it answers. */
function collectToolNames(messages: readonly Message[]): Map<string, string> {
  const names = new Map<string, string>()
  for (const message of messages) {
    for (const block of message.content) {
      if (block.type === 'tool-call') names.set(block.id, block.name)
    }
  }
  return names
}

/** Format one visible message, omitting system prompts, developer-only records and reasoning. */
function formatMessage(
  message: Message,
  index: number,
  toolNames: ReadonlyMap<string, string>,
  firstUserId: number | undefined,
): Entry | undefined {
  if (message.role === 'system' || message.role === 'developer') return undefined
  const body = message.content
    .map(block => renderBlock(block, toolNames))
    .filter(part => part.length > 0)
    .join('\n')
    .trim()
  if (body.length === 0) return undefined
  return {
    index,
    text: `[${roleLabel(message, toolNames)}]\n${body}`,
    firstUser: index === firstUserId,
  }
}

/** Join included entries in original order and mark every contiguous omitted run. */
function assemble(entries: readonly Entry[], included: ReadonlySet<number>, totalEntries: number): string {
  const byIndex = new Map(entries.map(entry => [entry.index, entry]))
  const parts: string[] = []
  let omittedRun = 0
  for (let index = 0; index < totalEntries; index += 1) {
    const entry = byIndex.get(index)
    if (entry === undefined) {
      // Empty messages are not part of the visible conversation, so they are not counted.
      continue
    }
    if (!included.has(index)) {
      omittedRun += 1
      continue
    }
    if (omittedRun > 0) {
      parts.push(
        `[... ${omittedRun} earlier message${omittedRun === 1 ? '' : 's'} omitted to fit the advisor context limit ...]`,
      )
      omittedRun = 0
    }
    parts.push(entry.text)
  }
  return parts.join('\n\n')
}

/**
 * Fit the conversation into a text budget. When it does not fit, the first user
 * message is kept alongside as much of the newest conversation as possible.
 * The omitted messages are replaced by an explicit marker.
 */
export function buildTranscript(messages: readonly Message[], options: TranscriptOptions): AdvisorTranscript {
  const maxChars = Math.max(200, Math.floor(options.maxChars))
  const maxEntryChars = Math.max(200, Math.floor(options.maxEntryChars ?? 12_000))
  const toolNames = collectToolNames(messages)
  const firstUserId = messages.findIndex(message => message.role === 'user')
  const entries: Entry[] = []
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]!
    const entry = formatMessage(message, index, toolNames, firstUserId >= 0 ? firstUserId : undefined)
    if (entry !== undefined) entries.push(entry)
  }

  if (entries.length === 0) {
    return { text: '(No conversation messages are available.)', included: 0, omitted: 0, truncated: false }
  }

  // Work with a clipped view so one enormous tool result cannot consume the whole budget.
  const clipped = entries.map(entry => ({ ...entry, text: clip(entry.text, Math.min(maxEntryChars, maxChars)) }))
  const wasClipped = clipped.some((entry, index) => entry.text !== entries[index]!.text)
  const clippedTotal = clipped.reduce((sum, entry) => sum + entry.text.length, 0) + Math.max(0, clipped.length - 1) * 2
  if (clippedTotal <= maxChars) {
    return {
      text: clipped.map(entry => entry.text).join('\n\n'),
      included: clipped.length,
      omitted: 0,
      truncated: wasClipped,
    }
  }

  // Reserve room for the one omission marker. The exact count is fixed after selection.
  const omissionReserve = 160
  const included = new Set<number>()
  let used = 0
  const firstUser = clipped.find(entry => entry.firstUser)

  if (firstUser !== undefined) {
    const head = firstUser.text
    if (head.length + omissionReserve <= maxChars) {
      included.add(firstUser.index)
      used += head.length
    }
  }

  // Fill from the newest message backwards. Stop when no useful space remains so
  // the included tail stays contiguous and a single marker explains the gap.
  const tailEntries = [...clipped].reverse()
  for (const entry of tailEntries) {
    if (included.has(entry.index)) continue
    const separator = used > 0 ? 2 : 0
    const spaceLeft = maxChars - used - omissionReserve - separator
    if (spaceLeft < 120) break
    if (entry.text.length <= spaceLeft) {
      included.add(entry.index)
      used += entry.text.length + separator
      continue
    }
    // Use a shortened copy of the newest message only when there is enough room
    // for a useful excerpt; anything shorter is not worth including.
    const partial = clip(entry.text, spaceLeft)
    if (partial.length >= 120) {
      const index = clipped.findIndex(candidate => candidate.index === entry.index)
      if (index >= 0) clipped[index] = { ...clipped[index]!, text: partial }
      included.add(entry.index)
      used += partial.length + separator
    }
    break
  }

  let text = assemble(clipped, included, messages.length)
  // Defensive bound for the unlikely case where marker text pushes the result over.
  if (text.length > maxChars) {
    // Drop the newest included message and retry; then clip as a last resort.
    const newest = [...included].sort((a, b) => b - a)[0]
    if (newest !== undefined) included.delete(newest)
    text = assemble(clipped, included, messages.length)
    if (text.length > maxChars) text = clip(text, maxChars)
  }

  const includedCount = included.size
  return {
    text,
    included: includedCount,
    omitted: clipped.length - includedCount,
    truncated: true,
  }
}

/**
 * Fold the session's incremental system-prompt snapshots into the prompt in
 * force now: active sections overwrite by name, retirements delete, and a
 * reset starts over. Replaced or retired notices are not instructions.
 */
export function buildSystemSnapshot(
  messages: readonly Message[],
  options: SystemSnapshotOptions,
): string {
  const maxChars = Math.max(1, Math.floor(options.maxChars))
  const sections = new Map<string, FoldedSection>()
  let sawSystem = false
  let available = true

  for (const message of messages) {
    if (message.role !== 'system') continue
    sawSystem = true
    const source = message.source as {
      kind?: unknown
      reset?: unknown
      sections?: readonly {
        name: string
        state: 'active' | 'retired'
        order?: number
        contentIndex?: number
      }[]
    } | undefined
    if (source?.kind !== 'system-prompt' || source.sections === undefined) {
      sections.clear()
      available = false
      continue
    }
    if (source.reset === true) {
      sections.clear()
      available = true
    }
    if (!available) continue
    for (const section of source.sections) {
      if (section.state === 'retired') {
        sections.delete(section.name)
        continue
      }
      const block = section.contentIndex === undefined
        ? undefined
        : message.content[section.contentIndex]
      if (block?.type !== 'text' || typeof section.order !== 'number') continue
      sections.set(section.name, {
        name: section.name,
        order: section.order,
        text: block.text.trim(),
      })
    }
  }

  if (!sawSystem || !available) return clip(ADVISOR_SNAPSHOT_UNAVAILABLE, maxChars)
  const parts = [...sections.values()]
    .filter(section => section.text.length > 0)
    .sort((a, b) => a.order - b.order || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map(section => section.text)
  if (parts.length === 0) return ''
  return clip(`${ADVISOR_SNAPSHOT_HEADING}\n${parts.join('\n\n')}`, maxChars)
}

/** Convert a model context window into a conservative transcript character budget. */
export function transcriptBudgetChars(contextWindow: number | undefined, maxTokens: number): number {
  if (contextWindow === undefined || !Number.isFinite(contextWindow) || contextWindow <= 0) return 100_000
  // Reserve the advisor system prompt, tool framing and output allowance. 1.5
  // characters per token is conservative for mixed English/Chinese text.
  const availableTokens = contextWindow - maxTokens - 1_500
  return Math.max(2_000, Math.min(120_000, Math.floor(availableTokens * 1.5)))
}
