/** Session-only advisor chooser inside the composer's model menu. */

import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { SettingsPathOpView } from '@deepseek-ai/dsh-api-remotes/client'
import type { AdvisorSettings } from '../shared.js'
import type { AdvisorCatalogGroup, AdvisorCatalogResult } from './AdvisorFooter.js'

/** Business face supplied by the client entry to the composer menu. */
export interface AdvisorMenuInjected {
  form: ConfigForm<AdvisorSettings>
  loadCatalog: () => Promise<AdvisorCatalogResult>
}

/** Root model-menu row props. */
export type AdvisorMenuEntryProps = PropsRuntime<'conversation.input.model.options'>
  & PropsLocale<'dsh-advisor'> & AdvisorMenuInjected

/** Inline advisor chooser pane props. */
export type AdvisorMenuPaneProps = PropsRuntime<'conversation.input.model.pane'>
  & PropsLocale<'dsh-advisor'> & AdvisorMenuInjected

type CatalogState =
  | { status: 'loading' }
  | { status: 'ready'; groups: readonly AdvisorCatalogGroup[] }
  | { status: 'error'; message: string }

const styles = `
.dsh-advisor-menu-entry {
  display: flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  width: 100%;
  height: 34px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 400;
  line-height: 20px;
  text-align: start;
  cursor: pointer;
}
.dsh-advisor-menu-entry:disabled {
  opacity: 0.5;
  cursor: default;
}
.dsh-advisor-menu-entry:focus-visible {
  outline: none;
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsh-advisor-menu-entry-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dsh-advisor-menu-entry-value {
  flex: none;
  max-width: 190px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-advisor-menu-chevron {
  flex: none;
  width: 12px;
  height: 12px;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-advisor-menu-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 4px 0;
}
.dsh-advisor-menu-heading {
  padding: 4px 8px 6px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-advisor-menu-group {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.dsh-advisor-menu-group-title {
  padding: 6px 8px 4px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-advisor-menu-option {
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  min-height: 34px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  text-align: start;
  cursor: pointer;
}
.dsh-advisor-menu-option:disabled {
  opacity: 0.5;
  cursor: default;
}
.dsh-advisor-menu-option:focus-visible {
  outline: none;
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsh-advisor-menu-option[aria-checked='true'] {
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsh-advisor-menu-option-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dsh-advisor-menu-check {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--dsw-alias-state-business-primary);
}
.dsh-advisor-menu-hint {
  margin: 0;
  padding: 4px 8px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.dsh-advisor-menu-error {
  color: var(--dsw-alias-state-error-primary);
}
.dsh-advisor-menu-retry {
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-link, var(--dsw-alias-label-secondary));
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
@media (hover: hover) {
  .dsh-advisor-menu-entry:not(:disabled):hover,
  .dsh-advisor-menu-option:not(:disabled):hover {
    background: var(--dsw-alias-interactive-bg-hover);
  }
}
`

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function useFormSnapshot(form: ConfigForm<AdvisorSettings>) {
  return useSyncExternalStore(
    listener => form.subscribe(listener),
    () => form.getSnapshot(),
    () => form.getSnapshot(),
  )
}

function useCatalog(loadCatalog: () => Promise<AdvisorCatalogResult>) {
  const [attempt, setAttempt] = useState(0)
  const [catalog, setCatalog] = useState<CatalogState>({ status: 'loading' })

  useEffect(() => {
    let active = true
    setCatalog({ status: 'loading' })
    void loadCatalog().then((result) => {
      if (!active) return
      setCatalog(result.ok
        ? { status: 'ready', groups: result.groups }
        : { status: 'error', message: result.message })
    }, (error: unknown) => {
      if (active) setCatalog({ status: 'error', message: errorText(error) })
    })
    return () => { active = false }
  }, [attempt, loadCatalog])

  return { catalog, retry: () => { setAttempt(value => value + 1) } }
}

function modelName(
  catalog: CatalogState,
  provider: string,
  model: string,
): string {
  if (catalog.status === 'ready') {
    const group = catalog.groups.find(item => item.id === provider)
    const match = group?.models.find(item => item.id === model)
    if (match !== undefined) return match.name
  }
  return model || provider
}

/** Root row that opens the session's advisor chooser pane. */
export function AdvisorMenuEntry({
  t, sessionId, locked, openPane, form, loadCatalog,
}: AdvisorMenuEntryProps) {
  const snapshot = useFormSnapshot(form)
  const { catalog } = useCatalog(loadCatalog)
  const value = snapshot.status === 'ready' ? snapshot.value : undefined
  const writable = snapshot.status === 'ready' && snapshot.writable
  const selection = value?.sessionSelections?.[sessionId]
  const configured = value !== undefined && Boolean(value.provider && value.model)
  const effective = selection ?? (configured ? value : undefined)
  const valueText = effective === undefined
    ? t('statusOff')
    : selection !== undefined
      ? modelName(catalog, effective.provider, effective.model)
      : `${t('menuDefault')} · ${modelName(catalog, effective.provider, effective.model)}`

  return (
    <>
      <style>{styles}</style>
      <button
        type="button"
        role="menuitem"
        className="dsh-advisor-menu-entry"
        data-model-menu-pane="dsh-advisor"
        disabled={locked || !writable}
        onClick={() => { openPane({ key: 'dsh-advisor', title: t('menuChooseAdvisor') }) }}
      >
        <span className="dsh-advisor-menu-entry-label">{t('menuTitle')}</span>
        <span className="dsh-advisor-menu-entry-value">{valueText}</span>
        <svg
          className="dsh-advisor-menu-chevron"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4.5 3L7.5 6L4.5 9"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </>
  )
}

/** Inline list for picking the advisor model used only by this session. */
export function AdvisorMenuPane({
  t, sessionId, locked, dismiss, reportFailure, form, loadCatalog,
}: AdvisorMenuPaneProps) {
  const snapshot = useFormSnapshot(form)
  const { catalog, retry } = useCatalog(loadCatalog)
  const [pending, setPending] = useState<string | null>(null)
  const value = snapshot.status === 'ready' ? snapshot.value : undefined
  const writable = snapshot.status === 'ready' && snapshot.writable
  const selection = value?.sessionSelections?.[sessionId]

  const select = async (
    key: string,
    next: { provider: string; model: string } | undefined,
  ): Promise<void> => {
    if (!writable || pending !== null) return
    if (
      next === undefined
        ? selection === undefined
        : selection?.provider === next.provider && selection.model === next.model
    ) {
      dismiss()
      return
    }
    setPending(key)
    try {
      const ops: SettingsPathOpView[] = next === undefined
        ? [{ op: 'unset', path: ['sessionSelections', sessionId] }]
        : [{
            op: 'set',
            path: ['sessionSelections', sessionId],
            value: { ...next, reasoningEffort: '' },
          }]
      const accepted = await form.mutate(ops)
      if (!accepted) {
        reportFailure(t('rejected'))
        return
      }
      dismiss()
    } catch (error) {
      reportFailure(t('saveError', { error: errorText(error) }))
    } finally {
      setPending(null)
    }
  }

  return (
    <>
      <style>{styles}</style>
      <div className="dsh-advisor-menu-pane">
        <div className="dsh-advisor-menu-heading">{t('menuChooseAdvisor')}</div>
        {snapshot.status === 'loading' && (
          <p className="dsh-advisor-menu-hint">{t('loading')}</p>
        )}
        {snapshot.status === 'unavailable' && (
          <p className="dsh-advisor-menu-hint dsh-advisor-menu-error">{t('unavailable')}</p>
        )}
        {snapshot.status === 'ready' && !snapshot.writable && (
          <p className="dsh-advisor-menu-hint dsh-advisor-menu-error">{t('readOnly')}</p>
        )}
        {value !== undefined && (
          <>
            <button
              type="button"
              role="menuitemradio"
              aria-checked={selection === undefined}
              className="dsh-advisor-menu-option"
              autoFocus
              disabled={locked || !writable || pending !== null}
              onClick={() => { void select('default', undefined) }}
            >
              <span className="dsh-advisor-menu-option-name">{t('sessionFollowDefault')}</span>
              {selection === undefined && <CheckIcon />}
            </button>
            {catalog.status === 'loading' && (
              <p className="dsh-advisor-menu-hint">{t('catalogLoading')}</p>
            )}
            {catalog.status === 'error' && (
              <p className="dsh-advisor-menu-hint dsh-advisor-menu-error">
                {t('catalogError', { error: catalog.message })}{' '}
                <button type="button" className="dsh-advisor-menu-retry" onClick={retry}>
                  {t('retry')}
                </button>
              </p>
            )}
            {catalog.status === 'ready' && catalog.groups.map(group => (
              <div className="dsh-advisor-menu-group" key={group.id}>
                <div className="dsh-advisor-menu-group-title">{group.name}</div>
                {group.models.map((model) => {
                  const key = `${group.id}\u0000${model.id}`
                  const checked = selection?.provider === group.id && selection.model === model.id
                  return (
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={checked}
                      className="dsh-advisor-menu-option"
                      key={key}
                      disabled={locked || !writable || pending !== null}
                      onClick={() => { void select(key, { provider: group.id, model: model.id }) }}
                    >
                      <span className="dsh-advisor-menu-option-name">{model.name}</span>
                      {checked && <CheckIcon />}
                    </button>
                  )
                })}
              </div>
            ))}
          </>
        )}
      </div>
    </>
  )
}

function CheckIcon() {
  return (
    <svg className="dsh-advisor-menu-check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.5 8.5L6.5 11.5L12.5 4.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
