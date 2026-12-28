'use client'

import { Bot, ListChecks, Trash2 } from 'lucide-react'
import { levelLabel } from './level-label'

type Target = { id: string; first_name: string; last_name: string; email: string; role: string; active: number; ai_blocked?: number; parts_only?: number; level?: string }

/** Extra controls for one managed account: allow or block AI, and delete it for good. */
export default function AccountControls({ account, busy, onChange }: {
  account: Target; busy: boolean; onChange: (values: object, text: string, close?: boolean) => void
}) {
  const person = account.first_name + ' ' + account.last_name
  const learner = account.role === 'STUDENT' || account.role === 'TEACHER'
  return <div className="demo-form">
    {learner && <>
      <h3>Exam level</h3>
      <p>{person} practises {levelLabel(account.level)}. Exams already created keep the level they were made with.</p>
      <form className="demo-actions" onSubmit={event => {
        event.preventDefault()
        const level = new FormData(event.currentTarget).get('level')
        onChange({ action: 'level', userId: account.id, level }, person + ' now practises ' + levelLabel(String(level)) + '.', true)
      }}>
        <select name="level" aria-label="Exam level" defaultValue={account.level ?? 'b2'} disabled={busy}>
          <option value="b1">B1 Preliminary</option><option value="b2">B2 First</option><option value="c1">C1 Advanced</option>
        </select>
        <button type="submit" className="btn btn-outline" disabled={busy}>Save level</button>
      </form>
      <h3>AI</h3>
      <p>{account.ai_blocked
        ? 'AI is blocked for this person. Their Writing and Speaking are sent to their teacher instead.'
        : 'This person can use AI features while your academy has AI allowance left.'}</p>
      <div className="demo-actions"><button type="button" className="btn btn-outline" disabled={busy}
        onClick={() => onChange({ action: 'ai', userId: account.id, blocked: !account.ai_blocked },
          account.ai_blocked ? 'AI allowed for ' + person + '.' : 'AI blocked for ' + person + '.', true)}>
        <Bot size={16} /> {account.ai_blocked ? 'Allow AI' : 'Block AI'}</button></div>
      <h3>Exam creation</h3>
      <p>{account.parts_only
        ? 'This person can only create single parts. Full exams are switched off. Exams a teacher sends them still work.'
        : 'This person can create full exams and single parts.'}</p>
      <div className="demo-actions"><button type="button" className="btn btn-outline" disabled={busy}
        onClick={() => onChange({ action: 'parts-only', userId: account.id, partsOnly: !account.parts_only },
          account.parts_only ? 'Full exams allowed for ' + person + '.' : person + ' can now only create single parts.', true)}>
        <ListChecks size={16} /> {account.parts_only ? 'Allow full exams' : 'Parts only'}</button></div>
    </>}
    <h3>Delete account</h3>
    {account.active
      ? <p>To delete this account permanently, deactivate it first.</p>
      : <p>This permanently deletes {person}, their exams, recordings and results. Spending already recorded for the academy is kept. This cannot be undone.</p>}
    <div className="demo-actions"><button type="button" className="btn btn-outline danger" disabled={busy || Boolean(account.active)}
      onClick={() => {
        if (!window.confirm('Delete ' + person + ' (' + account.email + ') and everything they own? This cannot be undone.')) return
        onChange({ action: 'delete', userId: account.id }, person + ' was deleted.', true)
      }}><Trash2 size={16} /> Delete permanently</button></div>
  </div>
}
