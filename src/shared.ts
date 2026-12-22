/** Names and plain settings shared by the Host and the browser settings surface. */

/** Host plugin entry id, which is also its settings namespace. */
export const ADVISOR_SETTINGS_NAMESPACE = 'dsh-advisor'

/** Name of the model-facing tool. */
export const ADVISOR_TOOL_NAME = 'advisor'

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
}

/** Defaults used by both the Host schema and the browser editor. */
export const ADVISOR_DEFAULTS: AdvisorSettings = {
  provider: '',
  model: '',
  reasoningEffort: '',
  maxTokens: 2048,
  timeoutSeconds: 180,
}

/** Smallest and largest values accepted by the numeric settings. */
export const ADVISOR_LIMITS = {
  maxTokens: { min: 128, max: 32768 },
  timeoutSeconds: { min: 10, max: 900 },
} as const
