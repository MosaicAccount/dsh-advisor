import type { SettingsPathOpView } from '@deepseek-ai/dsh-api-remotes/client'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactElement } from 'react'
import {
  ADVISOR_DEFAULTS,
  ADVISOR_LIMITS,
  type AdvisorSettings,
} from '../shared.js'

/** One selectable model projected from the Host model catalog. */
export interface AdvisorCatalogModel {
  id: string
  name: string
  reasoningEfforts: readonly { id: string; name: string }[]
}

/** One provider group projected from the Host model catalog. */
export interface AdvisorCatalogGroup {
  id: string
  name: string
  models: readonly AdvisorCatalogModel[]
}

/** Outcome of one model-catalog request. */
export type AdvisorCatalogResult =
  | { ok: true; groups: readonly AdvisorCatalogGroup[] }
  | { ok: false; message: string }

/** Business face supplied by the client entry to the footer card. */
export interface AdvisorFooterInjected {
  form: ConfigForm<AdvisorSettings>
  loadCatalog: () => Promise<AdvisorCatalogResult>
}

/** Props for the advisor card registered into `settings.models.footer`. */
export interface AdvisorFooterProps extends AdvisorFooterInjected {
  t: TranslateNS<'dsh-advisor'>
}

interface Draft {
  provider: string
  model: string
  reasoningEffort: string
  maxTokens: string
  timeoutSeconds: string
}

interface Feedback {
  kind: 'success' | 'error'
  text: string
}

type CatalogState =
  | { status: 'loading' }
  | { status: 'ready'; groups: readonly AdvisorCatalogGroup[] }
  | { status: 'error'; message: string }

function toDraft(settings: Omit<AdvisorSettings, 'sessionSelections'>): Draft {
  return {
    provider: settings.provider ?? '',
    model: settings.model ?? '',
    reasoningEffort: settings.reasoningEffort ?? '',
    maxTokens: String(settings.maxTokens ?? ADVISOR_DEFAULTS.maxTokens),
    timeoutSeconds: String(settings.timeoutSeconds ?? ADVISOR_DEFAULTS.timeoutSeconds),
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function parseDraft(
  draft: Draft,
  t: AdvisorFooterProps['t'],
): { settings: Omit<AdvisorSettings, 'sessionSelections'> } | { message: string } {
  const provider = draft.provider.trim()
  const model = draft.model.trim()
  if ((provider.length === 0) !== (model.length === 0)) return { message: t('pairRequired') }

  const maxTokens = Number(draft.maxTokens.trim())
  if (
    !Number.isInteger(maxTokens) ||
    maxTokens < ADVISOR_LIMITS.maxTokens.min ||
    maxTokens > ADVISOR_LIMITS.maxTokens.max
  ) {
    return {
      message: t('invalidRange', {
        min: ADVISOR_LIMITS.maxTokens.min,
        max: ADVISOR_LIMITS.maxTokens.max,
      }),
    }
  }

  const timeoutSeconds = Number(draft.timeoutSeconds.trim())
  if (
    !Number.isInteger(timeoutSeconds) ||
    timeoutSeconds < ADVISOR_LIMITS.timeoutSeconds.min ||
    timeoutSeconds > ADVISOR_LIMITS.timeoutSeconds.max
  ) {
    return {
      message: t('invalidRange', {
        min: ADVISOR_LIMITS.timeoutSeconds.min,
        max: ADVISOR_LIMITS.timeoutSeconds.max,
      }),
    }
  }

  return {
    settings: {
      provider,
      model,
      reasoningEffort: draft.reasoningEffort.trim(),
      maxTokens,
      timeoutSeconds,
    },
  }
}

const styles = `
.dsh-advisor {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 720px;
  margin-top: 24px;
  color: var(--dsw-alias-label-primary);
}
.dsh-advisor-card {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px;
  border: 0.5px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l3));
  border-radius: var(--dsw-radius-xl, 12px);
  background: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-1));
}
.dsh-advisor-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.dsh-advisor-title {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 500;
}
.dsh-advisor-description {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-advisor-default-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dsh-advisor-default-head .dsh-advisor-description {
  margin-top: 0;
}
.dsh-advisor-status {
  flex: none;
  padding: 2px 8px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 999px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-advisor-status[data-on='true'] {
  color: var(--dsw-alias-state-success-primary);
}
.dsh-advisor-fields {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.dsh-advisor-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.dsh-advisor-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.dsh-advisor-label {
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary);
}
.dsh-advisor-input {
  box-sizing: border-box;
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 14px;
  line-height: 22px;
}
.dsh-advisor-input:focus {
  outline: none;
  border-color: var(--dsw-alias-state-business-primary);
}
.dsh-advisor-input::placeholder {
  color: var(--dsw-alias-label-tertiary);
}
.dsh-advisor-input:disabled {
  opacity: 0.6;
  cursor: default;
}
select.dsh-advisor-input {
  appearance: none;
  max-width: 240px;
  padding-right: 32px;
  /* Match the settings inputs' inset chevron instead of the browser's arrow. */
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12' fill='none'%3E%3Cpath d='M3 4.5L6 7.5L9 4.5' stroke='%2381858C' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 12px center;
  background-size: 12px 12px;
  cursor: pointer;
}
.dsh-advisor-hint,
.dsh-advisor-feedback,
.dsh-advisor-notice {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-advisor-notice {
  color: var(--dsw-alias-state-warn-label);
}
.dsh-advisor-feedback[data-kind='error'] {
  color: var(--dsw-alias-state-error-primary);
}
.dsh-advisor-feedback[data-kind='success'] {
  color: var(--dsw-alias-state-success-primary);
}
.dsh-advisor-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.dsh-advisor-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  padding: 0 14px;
  border: none;
  border-radius: var(--dsw-radius-md);
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  cursor: pointer;
}
.dsh-advisor-button:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
}
.dsh-advisor-button:disabled {
  opacity: 0.4;
  cursor: default;
}
.dsh-advisor-button[data-variant='primary'] {
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-primary-foreground);
}
.dsh-advisor-button[data-variant='secondary'] {
  border: 0.5px solid var(--dsw-alias-border-l3);
  background: transparent;
  color: var(--dsw-alias-label-primary);
}
@media (hover: hover) {
  .dsh-advisor-button[data-variant='primary']:hover:not(:disabled) {
    background: var(--dsw-alias-button-primary-hover);
  }
  .dsh-advisor-button[data-variant='secondary']:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover);
  }
}
.dsh-advisor-link {
  padding: 0 2px;
  border: none;
  background: transparent;
  color: var(--dsw-alias-link, var(--dsw-alias-label-secondary));
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.dsh-advisor-link:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
}
@media (max-width: 560px) {
  .dsh-advisor-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
`

/**
 * Settings card for the advisor route. Lives below the provider cards and
 * changes only this plugin's Host namespace.
 */
export function AdvisorFooter(props: AdvisorFooterProps): ReactElement {
  const { form, loadCatalog, t } = props
  const id = useId()
  const snapshot = useSyncExternalStore(
    listener => form.subscribe(listener),
    () => form.getSnapshot(),
    () => form.getSnapshot(),
  )
  const snapshotValue = snapshot.status === 'ready' ? snapshot.value : undefined
  const [draft, setDraft] = useState<Draft | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [busy, setBusy] = useState(false)
  const [catalog, setCatalog] = useState<CatalogState>({ status: 'loading' })
  const catalogRequest = useRef(0)

  useEffect(() => {
    if (snapshotValue !== undefined) setDraft(toDraft(snapshotValue))
  }, [snapshotValue])

  const refreshCatalog = useCallback(() => {
    const request = ++catalogRequest.current
    setCatalog({ status: 'loading' })
    void loadCatalog().then((result) => {
      if (request !== catalogRequest.current) return
      setCatalog(result.ok
        ? { status: 'ready', groups: result.groups }
        : { status: 'error', message: result.message })
    }, (error: unknown) => {
      if (request !== catalogRequest.current) return
      setCatalog({ status: 'error', message: errorText(error) })
    })
  }, [loadCatalog])

  useEffect(() => {
    refreshCatalog()
    return () => { catalogRequest.current += 1 }
  }, [refreshCatalog])

  const effective = draft ?? toDraft(snapshotValue ?? ADVISOR_DEFAULTS)
  const configured = Boolean(snapshotValue?.provider && snapshotValue.model)
  const writable = snapshot.status === 'ready' && snapshot.writable
  const groups = catalog.status === 'ready' ? catalog.groups : []
  const group = groups.find(item => item.id === effective.provider.trim())
  const models = group?.models ?? []
  const selectedModel = models.find(item => item.id === effective.model.trim())
  const reasoningEfforts = selectedModel?.reasoningEfforts ?? []
  const ids = {
    title: `${id}-title`,
    provider: `${id}-provider`,
    providerList: `${id}-provider-list`,
    model: `${id}-model`,
    modelList: `${id}-model-list`,
    reasoning: `${id}-reasoning`,
    reasoningList: `${id}-reasoning-list`,
    reasoningHint: `${id}-reasoning-hint`,
    maxTokens: `${id}-max-tokens`,
    maxTokensHint: `${id}-max-tokens-hint`,
    timeout: `${id}-timeout`,
    timeoutHint: `${id}-timeout-hint`,
  }

  const change = (field: keyof Draft, value: string): void => {
    setDraft({ ...effective, [field]: value })
    setFeedback(null)
  }

  const save = async (): Promise<void> => {
    if (!writable || busy) return
    const parsed = parseDraft(effective, t)
    if ('message' in parsed) {
      setFeedback({ kind: 'error', text: parsed.message })
      return
    }
    setBusy(true)
    setFeedback(null)
    try {
      const ops: SettingsPathOpView[] = (Object.keys(parsed.settings) as (keyof typeof parsed.settings)[])
        .map(field => ({ op: 'set', path: [field], value: parsed.settings[field] }))
      const accepted = await form.mutate(ops)
      if (!accepted) {
        setFeedback({ kind: 'error', text: t('rejected') })
        return
      }
      setDraft(toDraft(parsed.settings))
      setFeedback({
        kind: 'success',
        text: t(parsed.settings.provider && parsed.settings.model ? 'saved' : 'disabled'),
      })
    } catch (error) {
      setFeedback({ kind: 'error', text: t('saveError', { error: errorText(error) }) })
    } finally {
      setBusy(false)
    }
  }

  const disable = async (): Promise<void> => {
    if (!writable || busy) return
    setBusy(true)
    setFeedback(null)
    try {
      const ops: SettingsPathOpView[] = [
        { op: 'set', path: ['provider'], value: '' },
        { op: 'set', path: ['model'], value: '' },
      ]
      const accepted = await form.mutate(ops)
      if (!accepted) {
        setFeedback({ kind: 'error', text: t('rejected') })
        return
      }
      setDraft({ ...effective, provider: '', model: '' })
      setFeedback({ kind: 'success', text: t('disabled') })
    } catch (error) {
      setFeedback({ kind: 'error', text: t('saveError', { error: errorText(error) }) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="dsh-advisor" aria-labelledby={ids.title}>
      <style>{styles}</style>
      <form
        className="dsh-advisor-card"
        onSubmit={(event) => { event.preventDefault(); void save() }}
        aria-busy={busy}
        noValidate
      >
        <div className="dsh-advisor-head">
          <div>
            <h2 className="dsh-advisor-title" id={ids.title}>{t('title')}</h2>
            <p className="dsh-advisor-description">{t('description')}</p>
          </div>
          <span className="dsh-advisor-status" data-on={configured ? 'true' : 'false'}>
            {t(configured ? 'statusOn' : 'statusOff')}
          </span>
        </div>

        {snapshot.status === 'loading' && <p className="dsh-advisor-hint">{t('loading')}</p>}
        {snapshot.status === 'unavailable' && <p className="dsh-advisor-notice">{t('unavailable')}</p>}
        {snapshot.status === 'ready' && !snapshot.writable && (
          <p className="dsh-advisor-notice">{t('readOnly')}</p>
        )}
        {snapshot.status === 'ready' && !configured && (
          <p className="dsh-advisor-hint">{t('notConfigured')}</p>
        )}

        {snapshot.status === 'ready' && (
          <>
            <div className="dsh-advisor-default-head">
              <h3 className="dsh-advisor-section-title">{t('defaultTitle')}</h3>
              <p className="dsh-advisor-description">{t('defaultDescription')}</p>
            </div>

            <div className="dsh-advisor-fields">
              <div className="dsh-advisor-grid">
                <label className="dsh-advisor-field">
                  <span className="dsh-advisor-label">{t('provider')}</span>
                  <input
                    className="dsh-advisor-input"
                    id={ids.provider}
                    list={ids.providerList}
                    value={effective.provider}
                    onChange={(event) => { change('provider', event.target.value) }}
                    placeholder={t('providerPlaceholder')}
                    disabled={!writable || busy}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <datalist id={ids.providerList}>
                    {groups.map(item => (
                      <option key={item.id} value={item.id} label={item.name} />
                    ))}
                  </datalist>
                </label>

                <label className="dsh-advisor-field">
                  <span className="dsh-advisor-label">{t('model')}</span>
                  <input
                    className="dsh-advisor-input"
                    id={ids.model}
                    list={ids.modelList}
                    value={effective.model}
                    onChange={(event) => { change('model', event.target.value) }}
                    placeholder={t('modelPlaceholder')}
                    disabled={!writable || busy}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <datalist id={ids.modelList}>
                    {models.map(item => (
                      <option key={item.id} value={item.id} label={item.name} />
                    ))}
                  </datalist>
                </label>
              </div>

              {catalog.status === 'loading' && (
                <p className="dsh-advisor-hint">{t('catalogLoading')}</p>
              )}
              {catalog.status === 'error' && (
                <p className="dsh-advisor-hint">
                  {t('catalogError', { error: catalog.message })}{' '}
                  <button type="button" className="dsh-advisor-link" onClick={refreshCatalog}>
                    {t('retry')}
                  </button>
                </p>
              )}
              {catalog.status === 'ready' && (
                <p className="dsh-advisor-hint">{t('catalogNote')}</p>
              )}

              <label className="dsh-advisor-field">
                <span className="dsh-advisor-label">{t('reasoningEffort')}</span>
                <input
                  className="dsh-advisor-input"
                  id={ids.reasoning}
                  list={ids.reasoningList}
                  aria-describedby={ids.reasoningHint}
                  value={effective.reasoningEffort}
                  onChange={(event) => { change('reasoningEffort', event.target.value) }}
                  placeholder={t('reasoningEffortPlaceholder')}
                  disabled={!writable || busy}
                  spellCheck={false}
                  autoComplete="off"
                />
                <datalist id={ids.reasoningList}>
                  {reasoningEfforts.map(item => (
                    <option key={item.id} value={item.id} label={item.name} />
                  ))}
                </datalist>
                <span className="dsh-advisor-hint" id={ids.reasoningHint}>{t('reasoningEffortHint')}</span>
              </label>

              <div className="dsh-advisor-grid">
                <label className="dsh-advisor-field">
                  <span className="dsh-advisor-label">{t('maxTokens')}</span>
                  <input
                    className="dsh-advisor-input"
                    id={ids.maxTokens}
                    type="number"
                    min={ADVISOR_LIMITS.maxTokens.min}
                    max={ADVISOR_LIMITS.maxTokens.max}
                    step={1}
                    aria-describedby={ids.maxTokensHint}
                    value={effective.maxTokens}
                    onChange={(event) => { change('maxTokens', event.target.value) }}
                    disabled={!writable || busy}
                  />
                  <span className="dsh-advisor-hint" id={ids.maxTokensHint}>
                    {t('rangeHint', {
                      min: ADVISOR_LIMITS.maxTokens.min,
                      max: ADVISOR_LIMITS.maxTokens.max,
                      default: ADVISOR_DEFAULTS.maxTokens,
                    })}
                  </span>
                </label>

                <label className="dsh-advisor-field">
                  <span className="dsh-advisor-label">{t('timeoutSeconds')}</span>
                  <input
                    className="dsh-advisor-input"
                    id={ids.timeout}
                    type="number"
                    min={ADVISOR_LIMITS.timeoutSeconds.min}
                    max={ADVISOR_LIMITS.timeoutSeconds.max}
                    step={1}
                    aria-describedby={ids.timeoutHint}
                    value={effective.timeoutSeconds}
                    onChange={(event) => { change('timeoutSeconds', event.target.value) }}
                    disabled={!writable || busy}
                  />
                  <span className="dsh-advisor-hint" id={ids.timeoutHint}>
                    {t('rangeHint', {
                      min: ADVISOR_LIMITS.timeoutSeconds.min,
                      max: ADVISOR_LIMITS.timeoutSeconds.max,
                      default: ADVISOR_DEFAULTS.timeoutSeconds,
                    })}
                  </span>
                </label>
              </div>
            </div>

            {feedback !== null && (
              <p className="dsh-advisor-feedback" data-kind={feedback.kind} role="status">
                {feedback.text}
              </p>
            )}

            <div className="dsh-advisor-actions">
              <button
                type="button"
                className="dsh-advisor-button"
                data-variant="secondary"
                onClick={() => { void disable() }}
                disabled={!writable || busy || !configured}
              >
                {t('disable')}
              </button>
              <button
                type="submit"
                className="dsh-advisor-button"
                data-variant="primary"
                disabled={!writable || busy}
              >
                {busy ? t('saving') : t('save')}
              </button>
            </div>
          </>
        )}
      </form>
    </section>
  )
}
