/** Conservative token estimates and budget formulas for one advisor consultation. */

/** Minimum output room reserved while sizing the input. */
export const ADVISOR_OUTPUT_FLOOR_TOKENS = 16_384
/** Output ceiling used when the model does not report its default output limit. */
export const ADVISOR_OUTPUT_FALLBACK_TOKENS = 16_384
/** Safety margin for estimation error and request framing. */
export const ADVISOR_CONTEXT_SAFETY_TOKENS = 2_048
/** Cost and latency cap for the advisor input. */
export const ADVISOR_MAX_INPUT_TOKENS = 80_000
/** Context window assumed when the model does not report one. */
export const ADVISOR_FALLBACK_CONTEXT_WINDOW = 128_000
/** Cap for the system-prompt snapshot. */
export const ADVISOR_SNAPSHOT_MAX_TOKENS = 4_000
/** Cap for one formatted message before assembling the transcript. */
export const ADVISOR_MAX_ENTRY_TOKENS = 4_000
/** Fixed cost of the single user message and its wrapping. */
export const ADVISOR_REQUEST_FRAME_TOKENS = 64
/** Smallest input budget that is still worth sending. */
export const ADVISOR_MIN_INPUT_TOKENS = 1_024

/**
 * Conservative estimate: ASCII text takes about 4 characters per token; every
 * non-ASCII code unit takes one token. Deliberately overestimates CJK text.
 */
export function estimateAdvisorTokens(text: string): number {
  let ascii = 0
  let other = 0
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) < 0x80) ascii += 1
    else other += 1
  }
  return Math.ceil(ascii / 4) + other
}

/** Inputs from the model metadata used to size one advisor request. */
export interface AdvisorBudgetInput {
  /** Model context window in tokens. */
  contextWindow?: number | undefined
  /** Model default output limit in tokens. */
  defaultMaxTokens?: number | undefined
  /** Estimated tokens of the advisor system prompt. */
  systemPromptTokens: number
}

/** Token budget shared by the snapshot and the transcript. */
export interface AdvisorBudget {
  /** Context window actually used, including the fallback. */
  windowTokens: number
  /** False when the model did not report a usable context window. */
  windowKnown: boolean
  /** Upper bound for this call's output. */
  outputCeiling: number
  /** Output room reserved while sizing the input. */
  outputFloor: number
  /** Maximum input tokens, including the system prompt and request frame. */
  inputLimit: number
  /** Estimated cost of the system prompt and request frame. */
  fixedOverhead: number
  /** Budget left for the snapshot and transcript. */
  conversationBudget: number
  /** Cap for the snapshot text. */
  snapshotBudget: number
}

/** Either a usable budget or the effective window that was too small. */
export type AdvisorBudgetResult =
  | { ok: true; budget: AdvisorBudget }
  | { ok: false; windowTokens: number }

/** Resolve the input and output ceilings for one advisor call. */
export function resolveAdvisorBudget(input: AdvisorBudgetInput): AdvisorBudgetResult {
  const rawWindow = input.contextWindow
  const windowKnown =
    typeof rawWindow === 'number' && Number.isFinite(rawWindow) && rawWindow > 0
  const windowTokens = windowKnown
    ? Math.floor(rawWindow)
    : ADVISOR_FALLBACK_CONTEXT_WINDOW

  const rawCeiling = input.defaultMaxTokens
  const outputCeiling =
    typeof rawCeiling === 'number' && Number.isFinite(rawCeiling) && rawCeiling > 0
      ? Math.floor(rawCeiling)
      : ADVISOR_OUTPUT_FALLBACK_TOKENS

  let outputFloor = Math.min(outputCeiling, ADVISOR_OUTPUT_FLOOR_TOKENS)
  const availableInput = (): number =>
    windowTokens - outputFloor - ADVISOR_CONTEXT_SAFETY_TOKENS
  if (availableInput() < ADVISOR_MIN_INPUT_TOKENS) {
    outputFloor = Math.max(1, windowTokens - ADVISOR_MIN_INPUT_TOKENS - ADVISOR_CONTEXT_SAFETY_TOKENS)
  }
  if (availableInput() < ADVISOR_MIN_INPUT_TOKENS) {
    return { ok: false, windowTokens }
  }

  const inputLimit = Math.min(
    Math.floor(windowTokens * 0.95),
    availableInput(),
    ADVISOR_MAX_INPUT_TOKENS,
  )
  const fixedOverhead = Math.max(0, Math.floor(input.systemPromptTokens)) + ADVISOR_REQUEST_FRAME_TOKENS
  const conversationBudget = inputLimit - fixedOverhead
  if (conversationBudget <= 0) return { ok: false, windowTokens }

  return {
    ok: true,
    budget: {
      windowTokens,
      windowKnown,
      outputCeiling,
      outputFloor,
      inputLimit,
      fixedOverhead,
      conversationBudget,
      snapshotBudget: Math.min(ADVISOR_SNAPSHOT_MAX_TOKENS, Math.floor(conversationBudget / 2)),
    },
  }
}

/** Tighten the output limit to fit the actual input while keeping the output floor. */
export function resolveAdvisorOutputTokens(
  budget: Pick<AdvisorBudget, 'windowTokens' | 'outputCeiling' | 'outputFloor'>,
  inputTokens: number,
): number {
  const remaining =
    budget.windowTokens - Math.max(0, Math.floor(inputTokens)) - ADVISOR_CONTEXT_SAFETY_TOKENS
  return Math.min(budget.outputCeiling, Math.max(budget.outputFloor, remaining))
}
