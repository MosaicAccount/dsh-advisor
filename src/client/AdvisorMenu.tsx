/** Session-only advisor chooser inside the composer's model menu. */

import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { SettingsPathOpView } from '@deepseek-ai/dsh-api-remotes/client'
import type { AdvisorSessionSelection, AdvisorSettings } from '../shared.js'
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
  flex: none;
  white-space: nowrap;
}
.dsh-advisor-menu-entry-value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  text-align: end;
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
.scrollable:has(.dsh-advisor-menu-pane) {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.scrollable:has(.dsh-advisor-menu-pane)::-webkit-scrollbar {
  display: none;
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
.dsh-advisor-menu-model {
  position: relative;
  min-width: 0;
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
.dsh-advisor-submenu {
  position: fixed;
  z-index: 1200;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  padding: 4px;
  border-radius: var(--dsw-radius-lg, var(--dsw-radius-xl, 12px));
  /* Same material as the primary model menu; --dsw-specific-menu is the
     near-opaque macOS fallback for overlays without MenuSurface's backing. */
  background: var(--dsw-specific-menu, var(--dsw-menu-surface-fill, var(--dsw-alias-bg-layer-1)));
  backdrop-filter: var(--dsw-menu-backdrop-filter);
  box-shadow: var(--dsw-elevation-prominent);
}
.dsh-advisor-submenu-title {
  padding: 4px 8px 6px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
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

interface SubmenuAnchor {
  key: string
  top: number
  left: number
  right: number
}

function submenuPosition(anchor: SubmenuAnchor, optionCount: number) {
  const width = 176
  const gap = 6
  const margin = 8
  const height = 42 + optionCount * 34
  let left = anchor.left - gap - width
  if (left < margin) left = anchor.right + gap
  left = Math.max(margin, Math.min(left, window.innerWidth - margin - width))
  const top = Math.max(
    margin,
    Math.min(anchor.top - 4, window.innerHeight - margin - height),
  )
  return { top, left, width }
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
  t, sessionId, locked, dismiss, reportFailure, form, loadCatalog, useDocumentPortal,
}: AdvisorMenuPaneProps) {
  const Portal = useDocumentPortal()
  const snapshot = useFormSnapshot(form)
  const { catalog, retry } = useCatalog(loadCatalog)
  const [pending, setPending] = useState<string | null>(null)
  const [openSubmenu, setOpenSubmenu] = useState<SubmenuAnchor | null>(null)
  const closeTimer = useRef<number | null>(null)
  const submenuRef = useRef<HTMLDivElement | null>(null)
  const value = snapshot.status === 'ready' ? snapshot.value : undefined
  const writable = snapshot.status === 'ready' && snapshot.writable
  const selection = value?.sessionSelections?.[sessionId]

  useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
  }, [])

  useEffect(() => {
    if (openSubmenu === null) return
    const close = () => { setOpenSubmenu(null) }
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [openSubmenu])

  const cancelClose = (): void => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  const closeSoon = (): void => {
    cancelClose()
    closeTimer.current = window.setTimeout(() => {
      setOpenSubmenu(null)
      closeTimer.current = null
    }, 160)
  }

  const showSubmenu = (key: string, element: HTMLElement): void => {
    if (locked || !writable || pending !== null) return
    cancelClose()
    const rect = element.getBoundingClientRect()
    setOpenSubmenu({
      key,
      top: rect.top,
      left: rect.left,
      right: rect.right,
    })
  }

  const select = async (
    key: string,
    next: AdvisorSessionSelection | undefined,
  ): Promise<void> => {
    if (!writable || pending !== null) return
    if (
      next === undefined
        ? selection === undefined
        : selection?.provider === next.provider &&
          selection.model === next.model &&
          selection.reasoningEffort === next.reasoningEffort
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
            value: next,
          }]
      const saving = form.mutate(ops)
      // Saving invalidates settings-derived model data globally. Close the picker
      // now instead of leaving it frozen open for the network round-trip.
      dismiss()
      const accepted = await saving
      if (!accepted) {
        reportFailure(t('rejected'))
        return
      }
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
                  const hasEfforts = model.reasoningEfforts.length > 0
                  const open = openSubmenu?.key === key
                  const sameModel = checked
                  const chosenEffort = sameModel ? selection.reasoningEffort : ''
                  return (
                    <div
                      key={key}
                      className="dsh-advisor-menu-model"
                      onMouseEnter={(event) => {
                        if (hasEfforts) showSubmenu(key, event.currentTarget)
                      }}
                      onMouseLeave={closeSoon}
                    >
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={checked}
                        aria-haspopup={hasEfforts ? 'menu' : undefined}
                        aria-expanded={hasEfforts ? open : undefined}
                        className="dsh-advisor-menu-option"
                        disabled={locked || !writable || pending !== null}
                        onFocus={(event) => {
                          if (hasEfforts) showSubmenu(key, event.currentTarget)
                        }}
                        onKeyDown={(event) => {
                          if (!hasEfforts || event.key !== 'ArrowRight') return
                          event.preventDefault()
                          showSubmenu(key, event.currentTarget)
                          requestAnimationFrame(() => {
                            submenuRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
                          })
                        }}
                        onClick={() => {
                          void select(key, {
                            provider: group.id,
                            model: model.id,
                            reasoningEffort: chosenEffort,
                          })
                        }}
                      >
                        <span className="dsh-advisor-menu-option-name">{model.name}</span>
                        {checked && <CheckIcon />}
                      </button>
                      {hasEfforts && open && openSubmenu !== null && (
                        <Portal>
                          <div
                            ref={submenuRef}
                            role="menu"
                            aria-label={`${model.name} ${t('reasoningDepth')}`}
                            className="dsh-advisor-submenu"
                            style={submenuPosition(openSubmenu, model.reasoningEfforts.length + 1)}
                            // The submenu is portaled outside the model menu; keep its
                            // clicks from tripping the parent menu's outside-close listener.
                            onPointerDown={(event) => { event.stopPropagation() }}
                            onMouseDown={(event) => { event.stopPropagation() }}
                            onMouseEnter={cancelClose}
                            onMouseLeave={closeSoon}
                          >
                            <div className="dsh-advisor-submenu-title">{t('reasoningDepth')}</div>
                            <button
                              type="button"
                              role="menuitemradio"
                              aria-checked={sameModel && selection.reasoningEffort === ''}
                              className="dsh-advisor-menu-option"
                              disabled={locked || !writable || pending !== null}
                              onClick={() => {
                                void select(`${key}\u0000effort:`, {
                                  provider: group.id,
                                  model: model.id,
                                  reasoningEffort: '',
                                })
                              }}
                            >
                              <span className="dsh-advisor-menu-option-name">
                                {t('reasoningEffortPlaceholder')}
                              </span>
                              {sameModel && selection.reasoningEffort === '' && <CheckIcon />}
                            </button>
                            {model.reasoningEfforts.map(effort => (
                              <button
                                type="button"
                                role="menuitemradio"
                                aria-checked={sameModel && selection.reasoningEffort === effort.id}
                                className="dsh-advisor-menu-option"
                                key={effort.id}
                                disabled={locked || !writable || pending !== null}
                                onClick={() => {
                                  void select(`${key}\u0000effort:${effort.id}`, {
                                    provider: group.id,
                                    model: model.id,
                                    reasoningEffort: effort.id,
                                  })
                                }}
                              >
                                <span className="dsh-advisor-menu-option-name">{effort.name}</span>
                                {sameModel && selection.reasoningEffort === effort.id && <CheckIcon />}
                              </button>
                            ))}
                          </div>
                        </Portal>
                      )}
                    </div>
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
