/** Host entry: expose the advisor tool and read its live settings. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type { Message } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type { JsonSchemaNode, ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'
import { runAdvisor } from './advisor.js'
import {
  ADVISOR_DEFAULTS,
  ADVISOR_LIMITS,
  ADVISOR_SETTINGS_NAMESPACE,
  ADVISOR_TOOL_NAME,
  type AdvisorCall,
  type AdvisorSettings,
  resolveAdvisorSettings,
} from './shared.js'

export const name = ADVISOR_SETTINGS_NAMESPACE
export const inject = ['llm', 'tools'] as const

/** Volatile fields can be changed in the Models settings page without restarting the plugin. */
export const Config = z.object({
  provider: z
    .string()
    .default(ADVISOR_DEFAULTS.provider)
    .description('Provider route id of the advisor model. Empty disables the advisor.')
    .volatile(),
  model: z
    .string()
    .default(ADVISOR_DEFAULTS.model)
    .description('Model id of the advisor. Empty disables the advisor.')
    .volatile(),
  reasoningEffort: z
    .string()
    .default(ADVISOR_DEFAULTS.reasoningEffort)
    .description('Optional provider-specific reasoning effort id. Empty uses the route default.')
    .volatile(),
  maxTokens: z
    .number()
    .step(1)
    .min(ADVISOR_LIMITS.maxTokens.min)
    .max(ADVISOR_LIMITS.maxTokens.max)
    .default(ADVISOR_DEFAULTS.maxTokens)
    .description('Maximum tokens the advisor may write.')
    .volatile(),
  timeoutSeconds: z
    .number()
    .step(1)
    .min(ADVISOR_LIMITS.timeoutSeconds.min)
    .max(ADVISOR_LIMITS.timeoutSeconds.max)
    .default(ADVISOR_DEFAULTS.timeoutSeconds)
    .description('Time limit for one advisor consultation, in seconds.')
    .volatile(),
  sessionSelections: z
    .dict(z.object({
      provider: z.string().default(''),
      model: z.string().default(''),
      reasoningEffort: z.string().default(''),
    }))
    .default({})
    .description('Advisor model overrides for individual conversations, keyed by session id.')
    .volatile(),
})

type ConfigValue = Schemastery.TypeT<typeof Config>

/** When to ask the advisor and how to treat its answer; injected while the tool is reachable. */
export const ADVISOR_USAGE_GUIDANCE = `<advisor>
The advisor tool is enabled for this session. Calling it sends the conversation so far to an independent advisor model and returns review advice. It takes no parameters. To ask about something specific, write the question in your reply immediately before the call.

You MUST call advisor before substantive work: before your first write, edit, or state-changing command, before committing to an interpretation, and before building on an assumption. Exploring files and reading code to understand the task is not substantive work: do that first, then call advisor before you act on what you found.

You MUST also call advisor:
- when errors keep recurring or your approach is not converging;
- when you are considering changing your approach;
- when you suspect the goal, the user's constraints, or your result no longer line up;
- when you believe the task is complete, before sending the final reply. Make the deliverable durable first (write/save the file). If the user will look at the result, inspect the latest rendered result yourself before calling; the advisor reads text only and cannot see images, so state what you observed.

You may skip advisor ONLY for a short reactive step whose next action is uniquely dictated by a tool result you just read. This exception does not apply to writing, editing, running state-changing commands, committing to an interpretation, making a plan, or declaring an answer.

Give the advice serious weight. If a step fails empirically, or primary-source evidence contradicts a specific claim, adapt. If your evidence points one way and the advisor points another, do not silently switch: state the conflict and call advisor once more.
</advisor>`

/** Snapshot the live config for one tool call. */
function readSettings(config: ConfigValue, sessionId?: string): AdvisorSettings {
  const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, Math.floor(Number.isFinite(value) ? value : min)))
  return resolveAdvisorSettings({
    provider: config.provider.get() ?? '',
    model: config.model.get() ?? '',
    reasoningEffort: config.reasoningEffort.get() ?? '',
    maxTokens: clamp(
      config.maxTokens.get() ?? ADVISOR_DEFAULTS.maxTokens,
      ADVISOR_LIMITS.maxTokens.min,
      ADVISOR_LIMITS.maxTokens.max,
    ),
    timeoutSeconds: clamp(
      config.timeoutSeconds.get() ?? ADVISOR_DEFAULTS.timeoutSeconds,
      ADVISOR_LIMITS.timeoutSeconds.min,
      ADVISOR_LIMITS.timeoutSeconds.max,
    ),
    sessionSelections: config.sessionSelections.get() ?? {},
  }, sessionId)
}

/** Usage guidance for a conversation that can actually reach the advisor; empty text withdraws it. */
export function advisorUsageGuidance(
  config: ConfigValue,
  sessionId: string | undefined,
  toolVisible: boolean,
): string {
  if (sessionId === undefined || !toolVisible) return ''
  const settings = readSettings(config, sessionId)
  return settings.provider === '' || settings.model === '' ? '' : ADVISOR_USAGE_GUIDANCE
}

const outputSchema: JsonSchemaNode = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['advice', 'truncated', 'not_configured', 'timeout', 'error'],
    },
    message: { type: 'string' },
    call: {
      type: 'object',
      properties: {
        provider: { type: 'string' },
        model: { type: 'string' },
        reasoningEffort: { type: 'string' },
        requested: { type: 'boolean' },
        question: { type: 'string' },
        answer: { type: 'string' },
      },
      required: ['provider', 'model', 'reasoningEffort', 'requested'],
      additionalProperties: false,
    },
  },
  required: ['status', 'message', 'call'],
  additionalProperties: false,
}

/** A result that never reached the advisor model still says which route was targeted. */
function notCalled(provider = '', model = '', reasoningEffort = ''): AdvisorCall {
  return {
    provider: provider.trim(),
    model: model.trim(),
    reasoningEffort: reasoningEffort.trim(),
    requested: false,
  }
}

/** Build one tool definition bound to this plugin instance's live config. */
function createAdvisorTool(ctx: Context, config: ConfigValue): ToolDefinition {
  return {
    name: ADVISOR_TOOL_NAME,
    description:
      'Ask an independent advisor model for a second opinion on the current conversation. Each call is a fresh one-shot request; earlier advisor conversations are not reused. The advisor sees a snapshot of the current system prompt and the visible conversation text and tool calls/results; it does not see images, file bytes, or your reasoning, and it cannot run tools. It returns review advice, not an answer to send to the user. You remain responsible for the work and should continue after reading its advice. Do not paste the conversation into the call.',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: {
      schema: outputSchema,
      render(_args: unknown, value) {
        const result = value as { message: string }
        return [{ type: 'text', text: result.message }]
      },
      /** The card is a projection of the durable result, so replay shows the same consultation. */
      presentationMeta(_args, value) {
        return value
      },
    },
    host: 'independent',
    async execute(_args: unknown, exec: ToolRunContext) {
      const agent = exec.agent
      if (agent === undefined) {
        return {
          status: 'error',
          message: 'The advisor is only available from an agent session. Continue with your own judgement.',
          call: notCalled(),
        }
      }
      const settings = readSettings(config, agent.session.id)
      let messages: Message[]
      try {
        messages = agent.session.deriveMessages()
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        return {
          status: 'error',
          message: `The advisor could not read this session's messages: ${detail}. Continue with your own judgement.`,
          call: notCalled(settings.provider, settings.model, settings.reasoningEffort),
        }
      }
      return runAdvisor(ctx.llm, {
        provider: settings.provider,
        model: settings.model,
        reasoningEffort: settings.reasoningEffort,
        maxTokens: settings.maxTokens,
        timeoutMs: settings.timeoutSeconds * 1000,
        signal: exec.signal,
        messages,
      })
    },
  }
}

/** Install the advisor tool for as long as this plugin is active. */
export function apply(ctx: Context, config: ConfigValue): void {
  const tool = createAdvisorTool(ctx, config)
  ctx.effect(() => ctx.tools.register(tool), 'dsh-advisor: register the advisor tool')
  // Optional service: without it the tool still works, only the system-level guidance is missing.
  ctx.inject(['systemPrompt'], (child) => {
    child.effect(
      () => child.systemPrompt.section({
        name: 'dsh-advisor:usage',
        order: 50,
        text: (context) => {
          let toolVisible = false
          try {
            toolVisible = child.tools.get(ADVISOR_TOOL_NAME, context.scope) !== undefined
          } catch {
            // An unavailable tool registry means the advisor cannot be reached.
          }
          return advisorUsageGuidance(config, context.session?.id, toolVisible)
        },
      }),
      'dsh-advisor: register the advisor usage guidance',
    )
  })
}
