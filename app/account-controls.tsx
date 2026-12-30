'use client'

import { useStudentText } from './student-language'

import { Bot, ListChecks, Trash2 } from 'lucide-react'
import { levelLabel } from './level-label'

type Target = { id: string; first_name: string; last_name: string; email: string; role: string; active: number; ai_blocked: number; parts_only: number; level: string; ai_budget_micros: number | null }

/** Extra controls for one managed account: allow or block AI, and delete it for good. */
export default function AccountControls({ account, busy, onChange }: {
  account: Target; busy: boolean; onChange: (values: object, text: string, close?: boolean) => void
}) {
  const { t } = useStudentText()
  const person = account.first_name + ' ' + account.last_name
  const learner = account.role === 'STUDENT' || account.role === 'TEACHER'
  return <div className="demo-form">
    {learner && <>
      <h3>{t("Exam level")}</h3>
      <p>{person} {t("practises")} {levelLabel(account.level)}. {account.role === 'STUDENT' && 'The student’s library shows material for their current level.'}</p>
      <form className="demo-actions" onSubmit={event => {
        event.preventDefault()
        const level = new FormData(event.currentTarget).get('level')
        onChange({ action: 'level', userId: account.id, level }, person + ' ' + t("now practises") + ' ' + levelLabel(String(level)) + '.', true)
      }}>
        <select name="level" aria-label={t("Exam level")} defaultValue={account.level ?? 'b2'} disabled={busy}>
          <option value="b1">B1 Preliminary</option><option value="b2">B2 First</option><option value="c1">C1 Advanced</option>
        </select>
        <button type="submit" className="btn btn-outline" disabled={busy}>{t("Save level")}</button>
      </form>
      <h3>{t("AI")}</h3>
      <p>{account.ai_blocked
        ? t("AI is blocked for this person. Their Writing and Speaking are sent to their teacher instead.")
        : t("AI use depends on the available monthly spending limits.")}</p>
      <div className="demo-actions"><button type="button" className="btn btn-outline" disabled={busy}
        onClick={() => onChange({ action: 'ai', userId: account.id, blocked: !account.ai_blocked },
          account.ai_blocked ? t("AI allowed for") + ' ' + person + '.' : t("AI blocked for") + ' ' + person + '.', true)}>
        <Bot size={16} /> {account.ai_blocked ? t("Allow AI") : t("Block AI")}</button></div>
      {account.role === 'STUDENT' && <form className="demo-form" onSubmit={event => {
        event.preventDefault()
        const amount = new FormData(event.currentTarget).get('budget')
        const monthlyBudgetCents = amount === '' ? null : Math.round(Number(amount) * 100)
        onChange({ action: 'ai-budget', userId: account.id, monthlyBudgetCents },
          monthlyBudgetCents === null ? t("Individual AI limit removed.") : t("Monthly AI limit saved for") + ' ' + person + '.', true)
      }}>
        <label>{t("Monthly AI limit (€)")}<input name="budget" type="number" min="0" max="1000000" step="0.01"
          defaultValue={account.ai_budget_micros === null ? '' : (account.ai_budget_micros / 1e6).toFixed(2)} disabled={busy} aria-describedby="ai-budget-help" /></label>
        <small id="ai-budget-help">{t("Use 0 to stop AI spending for this student. Leave the field blank to use the academy’s shared limit.")}</small>
        <button type="submit" className="btn btn-outline" disabled={busy}>{t("Save AI limit")}</button>
      </form>}
      <h3>{t("Exam creation")}</h3>
      <p>{account.parts_only
        ? t("This person can only create single parts. Full exams are switched off. Exams a teacher sends them still work.")
        : t("This person can create full exams and single parts.")}</p>
      <div className="demo-actions"><button type="button" className="btn btn-outline" disabled={busy}
        onClick={() => onChange({ action: 'parts-only', userId: account.id, partsOnly: !account.parts_only },
          account.parts_only ? t("Full exams allowed for") + ' ' + person + '.' : person + ' ' + t("can now only create single parts."), true)}>
        <ListChecks size={16} /> {account.parts_only ? t("Allow full exams") : t("Parts only")}</button></div>
    </>}
    <h3>{t("Delete account")}</h3>
    {account.active
      ? <p>{t("To delete this account permanently, deactivate it first.")}</p>
      : <p>{t("This permanently deletes")} {person}{t(", their exams, recordings and results. Spending already recorded for the academy is kept. This cannot be undone.")}</p>}
    <div className="demo-actions"><button type="button" className="btn btn-outline danger" disabled={busy || Boolean(account.active)}
      onClick={() => {
        if (!window.confirm(t("Delete") + ' ' + person + ' (' + account.email + t(") and everything they own? This cannot be undone."))) return
        onChange({ action: 'delete', userId: account.id }, person + ' ' + t("was deleted."), true)
      }}><Trash2 size={16} /> {t("Delete permanently")}</button></div>
  </div>
}
