/** Render the conversation into the bounded, text-only transcript an advisor reads. */

import type { ContentBlock, Message } from '@deepseek-ai/dsh-llm'
import {
  ADVISOR_CONTEXT_SAFETY_TOKENS,
  ADVISOR_FALLBACK_CONTEXT_WINDOW,
  ADVISOR_MAX_ENTRY_TOKENS,
  ADVISOR_MAX_INPUT_TOKENS,
  estimateAdvisorTokens,
} from './tokens.js'
import { ADVISOR_SNAPSHOT_HEADING, ADVISOR_SNAPSHOT_UNAVAILABLE } from './shared.js'

/** Result of fitting a conversation into a token budget. */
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
  /** Maximum estimated tokens in the returned text. */
  maxTokens: number
  /** Maximum estimated tokens taken from one message before assembling the transcript. */
  maxEntryTokens?: number
}

/** Limits for formatting the main agent's current system prompt into the transcript. */
export interface SystemSnapshotOptions {
  /** Maximum estimated tokens in the returned snapshot. */
  maxTokens: number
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

/** Longest prefix of `text` that fits the token budget. */
function longestPrefix(text: string, maxTokens: number): number {
  let low = 0
  let high = text.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (estimateAdvisorTokens(text.slice(0, mid)) <= maxTokens) low = mid
    else high = mid - 1
  }
  return low
}

/** Clip one string to a token budget, including an explicit omission marker. */
function clip(text: string, maxTokens: number): string {
  const budget = Math.max(1, Math.floor(maxTokens))
  if (estimateAdvisorTokens(text) <= budget) return text
  let low = 0
  let high = text.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    const omitted = text.length - mid
    const candidate = omitted > 0 ? `${text.slice(0, mid)}${cutMarker(omitted)}` : text.slice(0, mid)
    if (estimateAdvisorTokens(candidate) <= budget) low = mid
    else high = mid - 1
  }
  if (low > 0) return `${text.slice(0, low)}${cutMarker(text.length - low)}`
  const markerOnly = cutMarker(text.length)
  if (estimateAdvisorTokens(markerOnly) <= budget) return markerOnly
  return text.slice(0, longestPrefix(text, budget))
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
      parts.push(omissionMarker(omittedRun))
      omittedRun = 0
    }
    parts.push(entry.text)
  }
  return parts.join('\n\n')
}

/** Marker for a contiguous run of omitted messages. */
function omissionMarker(count: number): string {
  return `[... ${count} earlier message${count === 1 ? '' : 's'} omitted to fit the advisor context limit ...]`
}

/**
 * Fit the conversation into a text budget. When it does not fit, the first user
 * message is kept alongside as much of the newest conversation as possible.
 * The omitted messages are replaced by an explicit marker.
 */
export function buildTranscript(messages: readonly Message[], options: TranscriptOptions): AdvisorTranscript {
  const maxTokens = Math.max(1, Math.floor(options.maxTokens))
  const maxEntryTokens = Math.max(1, Math.floor(options.maxEntryTokens ?? ADVISOR_MAX_ENTRY_TOKENS))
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
  const clipped = entries.map(entry => ({
    ...entry,
    text: clip(entry.text, Math.min(maxEntryTokens, maxTokens)),
  }))
  const wasClipped = clipped.some((entry, index) => entry.text !== entries[index]!.text)
  const separatorTokens = estimateAdvisorTokens('\n\n')
  const clippedTotal =
    clipped.reduce((sum, entry) => sum + estimateAdvisorTokens(entry.text), 0) +
    Math.max(0, clipped.length - 1) * separatorTokens
  if (clippedTotal <= maxTokens) {
    return {
      text: clipped.map(entry => entry.text).join('\n\n'),
      included: clipped.length,
      omitted: 0,
      truncated: wasClipped,
    }
  }

  // Reserve room for the one omission marker. The exact count is fixed after selection.
  const omissionReserve = estimateAdvisorTokens(omissionMarker(clipped.length))
  const minUsefulTokens = 32
  const included = new Set<number>()
  let used = 0
  const firstUser = clipped.find(entry => entry.firstUser)

  if (firstUser !== undefined) {
    const headTokens = estimateAdvisorTokens(firstUser.text)
    if (headTokens + omissionReserve <= maxTokens) {
      included.add(firstUser.index)
      used += headTokens
    }
  }

  // Fill from the newest message backwards. Stop when no useful space remains so
  // the included tail stays contiguous and a single marker explains the gap.
  const tailEntries = [...clipped].reverse()
  for (const entry of tailEntries) {
    if (included.has(entry.index)) continue
    const separator = used > 0 ? separatorTokens : 0
    const spaceLeft = maxTokens - used - omissionReserve - separator
    if (spaceLeft < minUsefulTokens) break
    const entryTokens = estimateAdvisorTokens(entry.text)
    if (entryTokens <= spaceLeft) {
      included.add(entry.index)
      used += entryTokens + separator
      continue
    }
    // Use a shortened copy of the newest message only when there is enough room
    // for a useful excerpt; anything shorter is not worth including.
    const partial = clip(entry.text, spaceLeft)
    if (estimateAdvisorTokens(partial) >= minUsefulTokens) {
      const index = clipped.findIndex(candidate => candidate.index === entry.index)
      if (index >= 0) clipped[index] = { ...clipped[index]!, text: partial }
      included.add(entry.index)
      used += estimateAdvisorTokens(partial) + separator
    }
    break
  }

  let text = assemble(clipped, included, messages.length)
  // Defensive bound for the unlikely case where marker text pushes the result over.
  if (estimateAdvisorTokens(text) > maxTokens) {
    // Drop the newest included message and retry; then clip as a last resort.
    const newest = [...included].sort((a, b) => b - a)[0]
    if (newest !== undefined) included.delete(newest)
    text = assemble(clipped, included, messages.length)
    if (estimateAdvisorTokens(text) > maxTokens) text = clip(text, maxTokens)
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
  const maxTokens = Math.max(1, Math.floor(options.maxTokens))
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

  if (!sawSystem || !available) return clip(ADVISOR_SNAPSHOT_UNAVAILABLE, maxTokens)
  const parts = [...sections.values()]
    .filter(section => section.text.length > 0)
    .sort((a, b) => a.order - b.order || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map(section => section.text)
  if (parts.length === 0) return ''
  return clip(`${ADVISOR_SNAPSHOT_HEADING}\n${parts.join('\n\n')}`, maxTokens)
}

/** Convert a model context window into a conservative transcript token budget. */
export function transcriptBudgetTokens(contextWindow: number | undefined, outputTokens: number): number {
  const window = contextWindow !== undefined && Number.isFinite(contextWindow) && contextWindow > 0
    ? Math.floor(contextWindow)
    : ADVISOR_FALLBACK_CONTEXT_WINDOW
  const available = window - Math.max(0, Math.floor(outputTokens)) - ADVISOR_CONTEXT_SAFETY_TOKENS
  return Math.max(1, Math.min(ADVISOR_MAX_INPUT_TOKENS, available))
}
