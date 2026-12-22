import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings-models/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import { ADVISOR_SETTINGS_NAMESPACE, ADVISOR_TOOL_NAME, type AdvisorSettings } from '../shared.js'
import { AdvisorFooter, type AdvisorCatalogResult } from './AdvisorFooter.js'
import { AdvisorCallCard } from './AdvisorCallCard.js'
import { AdvisorMenuEntry, AdvisorMenuPane } from './AdvisorMenu.js'
import { en, zh, type AdvisorLocaleKey } from './locales.js'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'dsh-advisor': AdvisorLocaleKey
  }
}

export const name = ADVISOR_SETTINGS_NAMESPACE
export const inject = ['slots', 'locale', 'remote', 'remote.models', 'configForms'] as const

/** Browser entry: register locale copy and the advisor card under the Models page. */
export function apply(ctx: Context): void {
  const form = ctx.configForms.get<AdvisorSettings>(ADVISOR_SETTINGS_NAMESPACE)
  ctx.effect(
    () => ctx.locale.register('dsh-advisor', { zh, en }),
    'dsh-advisor: register locale copy',
  )
  ctx.effect(
    () => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: ADVISOR_TOOL_NAME,
      locale: 'dsh-advisor',
    }, AdvisorCallCard)),
    'dsh-advisor: register the advisor call card',
  )

  const loadCatalog = async (): Promise<AdvisorCatalogResult> => {
    try {
      const result = await ctx.remote.models.catalog() as {
        ok: boolean
        value?: {
          groups: readonly {
            id: string
            name: string
            models: readonly {
              id: string
              name: string
              reasoning?: { efforts: readonly { id: string; name: string }[] }
            }[]
          }[]
        }
        error?: { message?: unknown }
      }
      if (!result.ok) return { ok: false, message: String(result.error?.message ?? 'Unknown error') }
      return {
        ok: true,
        groups: (result.value?.groups ?? []).map(group => ({
          id: group.id,
          name: group.name,
          models: group.models.map(model => ({
            id: model.id,
            name: model.name,
            reasoningEfforts: model.reasoning?.efforts.map(effort => ({
              id: effort.id,
              name: effort.name,
            })) ?? [],
          })),
        })),
      }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  }

  ctx.effect(
    () => ctx.configForms.whileServed([ADVISOR_SETTINGS_NAMESPACE], () =>
      ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
        name: 'settings.models.footer',
        id: 'dsh-advisor',
        order: 50,
        locale: 'dsh-advisor',
        inject: () => ({ form, loadCatalog }),
      }, AdvisorFooter))),
    'dsh-advisor: register the advisor settings card',
  )
  ctx.effect(
    () => ctx.slots.inject('conversation.input.model.options', () =>
      ctx.slots.register({
        name: 'conversation.input.model.options',
        id: 'dsh-advisor',
        locale: 'dsh-advisor',
        inject: () => ({ form, loadCatalog }),
      }, AdvisorMenuEntry)),
    'dsh-advisor: register the model-menu advisor entry',
  )
  ctx.effect(
    () => ctx.slots.inject('conversation.input.model.pane', () =>
      ctx.slots.register({
        name: 'conversation.input.model.pane',
        key: 'dsh-advisor',
        locale: 'dsh-advisor',
        inject: () => ({ form, loadCatalog }),
      }, AdvisorMenuPane)),
    'dsh-advisor: register the model-menu advisor pane',
  )
}
