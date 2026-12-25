/** Names and plain settings shared by the Host and the browser settings surface. */

/** Host plugin entry id, which is also its settings namespace. */
export const ADVISOR_SETTINGS_NAMESPACE = 'dsh-advisor'

/** Name of the model-facing tool. */
export const ADVISOR_TOOL_NAME = 'advisor'

/** Heading of a snapshot of the main agent's current system prompt. */
export const ADVISOR_SNAPSHOT_HEADING = '[Main agent system prompt]'

/** Marker shown when the current system prompt cannot be reconstructed. */
export const ADVISOR_SNAPSHOT_UNAVAILABLE =
  '[Main agent system prompt omitted: it could not be reconstructed at this point]'

/** One advisor model selected for a single conversation. */
export interface AdvisorSessionSelection {
  /** Provider route id. */
  provider: string
  /** Provider model id. */
  model: string
  /** Provider-specific reasoning effort id. Empty uses the route default. */
  reasoningEffort: string
}

/** Terminal state of one advisor consultation. */
export const ADVISOR_STATUSES = ['advice', 'truncated', 'not_configured', 'timeout', 'error'] as const

/** Outcome of one advisor consultation. */
export type AdvisorStatus = (typeof ADVISOR_STATUSES)[number]

/** What the transcript card shows about the request that was actually made. */
export interface AdvisorCall {
  /** Provider route id, trimmed. Empty when no advisor is configured. */
  provider: string
  /** Provider model id, trimmed. Empty when no advisor is configured. */
  model: string
  /** Reasoning effort sent with the request; empty when the route default applies. */
  reasoningEffort: string
  /** True once a request has been handed to the advisor model. */
  requested: boolean
  /** Exact user turn sent to the advisor, absent before a request is made. */
  question?: string
  /** Raw answer text received from the advisor, absent before a request is made. */
  answer?: string
}

/** One consultation result, including the evidence the transcript card shows. */
export interface AdvisorResult {
  status: AdvisorStatus
  message: string
  call: AdvisorCall
}

/** Settings after the schema has applied its defaults. */
export interface AdvisorSettings {
  /** Provider route id. Empty means no advisor is configured. */
  provider: string
  /** Provider model id. Empty means no advisor is configured. */
  model: string
  /** Optional provider-specific reasoning effort id. Empty uses the route default. */
  reasoningEffort: string
  /** Maximum tokens the advisor may write. */
  maxTokens: number
  /** Time limit for one consultation, in seconds. */
  timeoutSeconds: number
  /** Per-session advisor selections, keyed by session id. */
  sessionSelections: Readonly<Record<string, AdvisorSessionSelection>>
}

/** Defaults used by both the Host schema and the browser editor. */
export const ADVISOR_DEFAULTS: AdvisorSettings = {
  provider: '',
  model: '',
  reasoningEffort: '',
  maxTokens: 2048,
  timeoutSeconds: 180,
  sessionSelections: {},
}

/** Smallest and largest values accepted by the numeric settings. */
export const ADVISOR_LIMITS = {
  maxTokens: { min: 128, max: 32768 },
  timeoutSeconds: { min: 10, max: 900 },
} as const

/** Resolve the advisor model for one conversation, falling back to the defaults. */
export function resolveAdvisorSettings(settings: AdvisorSettings, sessionId?: string): AdvisorSettings {
  if (sessionId === undefined) return settings
  const selection = settings.sessionSelections[sessionId]
  if (selection === undefined) return settings
  return {
    ...settings,
    provider: selection.provider,
    model: selection.model,
    reasoningEffort: selection.reasoningEffort,
  }
}
