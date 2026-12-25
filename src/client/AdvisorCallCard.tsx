/** Transcript card for one advisor tool call. */

import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { ADVISOR_SNAPSHOT_HEADING, ADVISOR_STATUSES, type AdvisorCall, type AdvisorStatus } from '../shared.js'

type AdvisorCallCardProps = ToolCallViewProps & PropsLocale<'dsh-advisor'>

interface AdvisorCardMeta {
  status: AdvisorStatus
  message: string
  call: AdvisorCall
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readCall(value: unknown): AdvisorCall | null {
  if (!isRecord(value)) return null
  const { provider, model, reasoningEffort, requested, question, answer } = value
  if (
    typeof provider !== 'string'
    || typeof model !== 'string'
    || typeof reasoningEffort !== 'string'
    || typeof requested !== 'boolean'
  ) return null
  if (question !== undefined && typeof question !== 'string') return null
  if (answer !== undefined && typeof answer !== 'string') return null
  return {
    provider,
    model,
    reasoningEffort,
    requested,
    ...(question === undefined ? {} : { question }),
    ...(answer === undefined ? {} : { answer }),
  }
}

function readMeta(value: unknown): AdvisorCardMeta | null {
  if (!isRecord(value)) return null
  const { status, message, call } = value
  if (typeof status !== 'string' || !ADVISOR_STATUSES.includes(status as AdvisorStatus)) return null
  if (typeof message !== 'string') return null
  const parsedCall = readCall(call)
  if (parsedCall === null) return null
  return { status: status as AdvisorStatus, message, call: parsedCall }
}

function resultText(block: Extract<ToolCallViewProps['block'], { kind: 'tool-result' }>): string {
  return block.content
    .map(part => part.type === 'text' ? part.text : '')
    .filter(text => text !== '')
    .join('\n')
    .trim()
}

function preview(text: string): string {
  return text.trim().split(/\r?\n/u, 1)[0] ?? ''
}

function statusLabel(status: AdvisorStatus, t: AdvisorCallCardProps['t']): string {
  switch (status) {
    case 'advice': return t('cardStatusAdvice')
    case 'truncated': return t('cardStatusTruncated')
    case 'not_configured': return t('cardStatusNotConfigured')
    case 'timeout': return t('cardStatusTimeout')
    case 'error': return t('cardStatusError')
  }
}

function SparkIcon() {
  return (
    <svg className="dsh-advisor-call-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M8 1.5l1.8 4.7L14.5 8l-4.7 1.8L8 14.5l-1.8-4.7L1.5 8l4.7-1.8L8 1.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ChevronIcon() {
  return (
    <svg className="dsh-advisor-call-chevron" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Show whether the advisor was called, its model, the exact question, and the raw answer. */
export function AdvisorCallCard({ phase, block, useDisclosure, t }: AdvisorCallCardProps) {
  const { expanded, toggle } = useDisclosure()

  if (phase !== 'result') {
    return (
      <div className="dsh-advisor-call">
        <style>{styles}</style>
        <div className="dsh-advisor-call-row dsh-advisor-call-row-static" aria-busy="true">
          <SparkIcon />
          <span className="dsh-advisor-call-title">{t('cardTitle')}</span>
          <span className="dsh-advisor-call-summary">{t('cardPending')}</span>
        </div>
      </div>
    )
  }

  const meta = readMeta(block.meta)
  if (meta === null) {
    const detail = resultText(block) || block.error?.reason || block.error?.name || ''
    return (
      <div className="dsh-advisor-call">
        <style>{styles}</style>
        <button
          type="button"
          className="dsh-advisor-call-row"
          aria-expanded={expanded}
          onClick={toggle}
        >
          <SparkIcon />
          <span className="dsh-advisor-call-title">{t('cardTitle')}</span>
          <span className="dsh-advisor-call-badge" data-status="error">{t('cardStatusError')}</span>
          <span className="dsh-advisor-call-summary">{preview(detail) || t('cardLegacy')}</span>
          <ChevronIcon />
        </button>
        {expanded && (
          <div className="dsh-advisor-call-body">
            {detail !== '' && <p className="dsh-advisor-call-note" data-status="error">{detail}</p>}
            <p className="dsh-advisor-call-footnote">{t('cardLegacy')}</p>
          </div>
        )}
      </div>
    )
  }

  const { status, message, call } = meta
  const target = [call.provider, call.model].filter(part => part !== '').join(' / ')
  const targetText = target === '' ? t('cardNoModel') : target
  const answer = call.answer?.trim() ?? ''
  const hasSnapshot = call.question?.includes(ADVISOR_SNAPSHOT_HEADING) ?? false
  const summary = call.requested && answer !== '' ? preview(answer) : statusLabel(status, t)
  const showDetails = status !== 'advice' && status !== 'truncated'

  return (
    <div className="dsh-advisor-call">
      <style>{styles}</style>
      <button
        type="button"
        className="dsh-advisor-call-row"
        aria-expanded={expanded}
        onClick={toggle}
      >
        <SparkIcon />
        <span className="dsh-advisor-call-title">{t('cardTitle')}</span>
        <span className="dsh-advisor-call-badge" data-called={call.requested}>{t(call.requested ? 'cardCalled' : 'cardNotCalled')}</span>
        <span className="dsh-advisor-call-target" title={targetText}>{targetText}</span>
        <span className="dsh-advisor-call-summary">{summary}</span>
        <ChevronIcon />
      </button>
      {expanded && (
        <div className="dsh-advisor-call-body">
          <div className="dsh-advisor-call-meta">
            <span className="dsh-advisor-call-status" data-status={status}>{statusLabel(status, t)}</span>
            <span className="dsh-advisor-call-status">{t(hasSnapshot ? 'cardSnapshot' : 'cardNoSnapshot')}</span>
            <span className="dsh-advisor-call-route">
              <span className="dsh-advisor-call-route-label">{t('cardModel')}</span>
              <code className="dsh-advisor-call-code">{targetText}</code>
            </span>
            {call.reasoningEffort !== '' && (
              <span className="dsh-advisor-call-route">
                <span className="dsh-advisor-call-route-label">{t('reasoningEffort')}</span>
                <code className="dsh-advisor-call-code">{call.reasoningEffort}</code>
              </span>
            )}
          </div>
          {call.requested && (
            <>
              <section className="dsh-advisor-call-section">
                <h4 className="dsh-advisor-call-section-title">{t('cardQuestion')}</h4>
                <pre className="dsh-advisor-call-text">{call.question ?? ''}</pre>
              </section>
              <section className="dsh-advisor-call-section">
                <h4 className="dsh-advisor-call-section-title">{t('cardAnswer')}</h4>
                {answer !== ''
                  ? <pre className="dsh-advisor-call-text">{answer}</pre>
                  : <p className="dsh-advisor-call-note">{t('cardNoAnswer')}</p>}
              </section>
            </>
          )}
          {showDetails && message !== '' && (
            <section className="dsh-advisor-call-section">
              <h4 className="dsh-advisor-call-section-title">{t('cardDetails')}</h4>
              <p className="dsh-advisor-call-note" data-status={status}>{message}</p>
            </section>
          )}
          <p className="dsh-advisor-call-footnote">{t('cardIndependent')}</p>
        </div>
      )}
    </div>
  )
}

const styles = `
.dsh-advisor-call {
  display: flex;
  flex-direction: column;
  min-width: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 20px;
}
.dsh-advisor-call-row {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  min-height: 32px;
  padding: 4px 10px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg, 8px);
  background: var(--dsw-alias-bg-layer-1);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dsh-advisor-call-row:hover {
  border-color: var(--dsw-alias-border-l3);
}
.dsh-advisor-call-row:focus-visible {
  outline: 2px solid var(--dsw-alias-border-l3);
  outline-offset: 1px;
}
.dsh-advisor-call-row-static {
  cursor: default;
}
.dsh-advisor-call-row-static:hover {
  border-color: var(--dsw-alias-border-l1);
}
.dsh-advisor-call-icon, .dsh-advisor-call-chevron {
  flex: none;
  display: inline-flex;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-advisor-call-title {
  flex: none;
  font-weight: 500;
}
.dsh-advisor-call-badge, .dsh-advisor-call-status {
  flex: none;
  padding: 0 6px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 999px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}
.dsh-advisor-call-badge[data-called='true'] {
  color: var(--dsw-alias-state-success-primary);
}
.dsh-advisor-call-badge[data-status='error'], .dsh-advisor-call-status[data-status='error'], .dsh-advisor-call-status[data-status='timeout'] {
  color: var(--dsw-alias-state-error-primary);
}
.dsh-advisor-call-status[data-status='advice'] {
  color: var(--dsw-alias-state-success-primary);
}
.dsh-advisor-call-target {
  flex: 0 1 auto;
  max-width: 40%;
  overflow: hidden;
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsw-font-markdown-code-block-small, ui-monospace, monospace);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-advisor-call-summary {
  flex: 1 1 60px;
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-advisor-call-chevron {
  margin-left: auto;
  transition: transform 0.15s ease;
}
.dsh-advisor-call-row[aria-expanded='true'] .dsh-advisor-call-chevron {
  transform: rotate(180deg);
}
.dsh-advisor-call-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  margin-top: 6px;
  padding: 12px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg, 8px);
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-advisor-call-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  min-width: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-advisor-call-route {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
}
.dsh-advisor-call-route-label {
  color: var(--dsw-alias-label-tertiary);
}
.dsh-advisor-call-code {
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsw-font-markdown-code-block-small, ui-monospace, monospace);
  font-size: 12px;
}
.dsh-advisor-call-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.dsh-advisor-call-section-title {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 18px;
}
.dsh-advisor-call-text {
  box-sizing: border-box;
  max-height: 360px;
  margin: 0;
  padding: 8px 10px;
  overflow: auto;
  border-radius: var(--dsw-radius-md, 6px);
  background: var(--dsw-alias-markdown-code-block, var(--dsw-alias-bg-base));
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.dsh-advisor-call-note {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.dsh-advisor-call-note[data-status='error'], .dsh-advisor-call-note[data-status='timeout'] {
  color: var(--dsw-alias-state-error-primary);
}
.dsh-advisor-call-footnote {
  margin: 0;
  padding-top: 8px;
  border-top: 0.5px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}
`
