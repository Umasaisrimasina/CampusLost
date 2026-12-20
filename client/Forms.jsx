import React, { useEffect, useReducer, useRef, useState } from 'react'
import { ArrowRight, Info, X } from 'lucide-react'
import { AREAS, CATEGORIES, campusToday } from '../shared/constants.js'

export function ErrorMessage({ error }) {
  const message = useRef(null)
  useEffect(() => {
    if (error) message.current?.focus()
  }, [error])
  return error && <p className="error" role="alert" tabIndex={-1} ref={message}>{error}</p>
}

export function Dialog({ title, close, children, wide = false }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog ref={dialog} className={wide ? 'dialog wide' : 'dialog'} aria-labelledby="dialog-title"
      onCancel={event => { event.preventDefault(); close() }}>
      <div className="dialog-top">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" onClick={close} aria-label="Close dialog"><X size={21} /></button>
      </div>
      {children}
    </dialog>
  )
}

export function useSubmission(action) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState(null)
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setFailure(null)
    try {
      await action(data)
    } catch (error) {
      setFailure(error)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error: failure?.message, conflict: failure?.status === 409, submit }
}

export function AuthForm({ onAuthenticate }) {
  const [register, setRegister] = useState(false)
  return <AuthFields key={register} register={register} onAuthenticate={onAuthenticate}
    toggle={() => setRegister(value => !value)} />
}

function AuthFields({ register, onAuthenticate, toggle }) {
  const { busy, error, submit } = useSubmission(data => onAuthenticate(register ? 'register' : 'login', data))
  return (
    <section className="auth-card" aria-labelledby="auth-heading">
      <h2 id="auth-heading">{register ? 'Create an account' : 'Sign in'}</h2>
      <p>{register ? 'Join the campus lost and found.' : 'Use your CampusLost account to continue.'}</p>
      <form onSubmit={submit}>
        <ErrorMessage error={error} />
        {register && <label>Full name<input name="name" autoComplete="name" required maxLength={60} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
        <label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
          minLength={register ? 8 : undefined} maxLength={128} required /></label>
        <button className="button primary" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
          <ArrowRight size={17} /></button>
      </form>
      <p className="auth-switch">{register ? 'Already have an account?' : 'New to CampusLost?'}{' '}
        <button className="text-button" type="button" onClick={toggle}>{register ? 'Sign in' : 'Create an account'}</button>
      </p>
    </section>
  )
}

function Options({ values }) {
  return values.map(value => <option key={value} value={value}>{value}</option>)
}

export function ReportForm({ report, save, close, reload }) {
  const { busy, error, conflict, submit } = useSubmission(save)
  const [, refreshDate] = useReducer(value => value + 1, 0)
  const today = campusToday()
  const initialDate = useRef(report?.date ?? today)
  const typeLocked = report?.claims?.length > 0
  useEffect(() => {
    window.addEventListener('focus', refreshDate)
    return () => window.removeEventListener('focus', refreshDate)
  }, [])

  return (
    <form className="stack" onSubmit={submit}>
      <ErrorMessage error={error} />
      <fieldset className="type-choice" disabled={typeLocked} aria-describedby={typeLocked ? 'report-type-hint' : undefined}>
        <legend>What happened?</legend>
        <label><input type="radio" name="type" value="lost" defaultChecked={report?.type !== 'found'} /> I lost an item</label>
        <label><input type="radio" name="type" value="found" defaultChecked={report?.type === 'found'} /> I found an item</label>
      </fieldset>
      {typeLocked && <p className="hint-box" id="report-type-hint"><Info size={17} /> The report type is fixed once a claim has been submitted.</p>}
      <label>Title<input name="title" placeholder="e.g. Black umbrella" defaultValue={report?.title} maxLength={80} required /></label>
      <div className="form-row">
        <label>Category<select name="category" aria-label="Category" defaultValue={report?.category ?? ''} required>
          <option value="" disabled>Select a category</option><Options values={CATEGORIES} />
        </select></label>
        <label>Campus area<select name="area" aria-label="Campus area" defaultValue={report?.area ?? ''} required>
          <option value="" disabled>Select an area</option><Options values={AREAS} />
        </select></label>
      </div>
      <label>Date lost or found<input type="date" name="date" defaultValue={initialDate.current} max={today} required /></label>
      <label>Description<textarea name="description" rows={3} maxLength={600} required defaultValue={report?.description}
        placeholder="Describe the item and the general area." aria-describedby="public-report-hint" /></label>
      <p className="hint-box" id="public-report-hint"><Info size={17} /> Reports are visible to signed-in students. Leave out contact information and identifying details someone could use to claim the item.</p>
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={close}>Cancel</button>
        {conflict && reload && <button type="button" className="button secondary" onClick={reload}>View latest report</button>}
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : report ? 'Save changes' : 'Publish report'}</button>
      </div>
    </form>
  )
}

export function ClaimForm({ send, cancel, reload }) {
  const { busy, error, conflict, submit } = useSubmission(send)
  return (
    <form className="stack claim-form" onSubmit={submit}>
      <h3>Send a private claim</h3>
      <p>Only you and the report owner can see these details.</p>
      <ErrorMessage error={error} />
      <label>Distinguishing detail<textarea name="proof" rows={3} maxLength={600} placeholder="Describe a detail that wasn’t shared on the board." required /></label>
      <label>Suggested handoff location<input name="handoff" maxLength={120} placeholder="e.g. Central Library staffed help desk" required /></label>
      <p className="hint-box"><Info size={17} /> Suggest meeting at a staffed campus desk.</p>
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={cancel}>Cancel</button>
        {conflict && <button type="button" className="button secondary" onClick={reload}>View latest report</button>}
        <button className="button primary" disabled={busy}>{busy ? 'Sending…' : 'Submit claim'}</button>
      </div>
    </form>
  )
}
