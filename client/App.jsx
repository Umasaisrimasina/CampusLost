import React, { useCallback, useEffect, useState } from 'react'
import { LogOut } from 'lucide-react'
import { request } from './api.js'
import { Board, Brand, Hero, boardViews, initialFilters } from './Board.jsx'
import { AuthForm, Dialog, ErrorMessage, ReportForm } from './Forms.jsx'
import ReportDetail from './ReportDetail.jsx'

function useReports(active, view, filters, revision, read) {
  const [data, setData] = useState({ reports: [], loading: true, error: '' })
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    setData({ reports: [], loading: true, error: '' })
    const params = new URLSearchParams(Object.entries({ ...filters, view }).filter(([, value]) => value))
    const timeout = setTimeout(() => {
      read('/reports?' + params, controller.signal)
        .then(result => setData({ reports: result.reports, loading: false, error: '' }))
        .catch(failure => {
          if (!controller.signal.aborted) setData({ reports: [], loading: false, error: failure.message })
        })
    }, filters.q ? 200 : 0)
    return () => { clearTimeout(timeout); controller.abort() }
  }, [active, view, filters, revision, read])
  return data
}

export default function App() {
  const [session, setSession] = useState(null)
  const [sessionError, setSessionError] = useState('')
  const [authRetry, setAuthRetry] = useState(0)
  const [view, setView] = useState('')
  const [filters, setFilters] = useState(initialFilters)
  const [revision, setRevision] = useState(0)
  const [modal, setModal] = useState(null)
  const [notice, setNotice] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const user = session?.user
  const expireSession = useCallback(() => {
    setModal(null)
    setSession(current => current?.user ? null : current)
    setSessionError('')
    setAuthRetry(value => value + 1)
  }, [])
  const read = useCallback(async (path, signal) => {
    try {
      return await request(path, { signal })
    } catch (failure) {
      if (failure.status === 401 && !signal?.aborted) expireSession()
      throw failure
    }
  }, [expireSession])
  const data = useReports(Boolean(user), view, filters, revision, read)

  useEffect(() => {
    const controller = new AbortController()
    request('/auth/session', { signal: controller.signal })
      .then(setSession)
      .catch(failure => { if (!controller.signal.aborted) setSessionError(failure.message) })
    return () => controller.abort()
  }, [authRetry])

  function refreshSession() {
    setSessionError('')
    setAuthRetry(value => value + 1)
  }
  async function mutate(path, method, data) {
    try {
      return await request(path, { method, data, csrf: session.csrfToken })
    } catch (failure) {
      if (failure.status === 401 && user) expireSession()
      throw failure
    }
  }
  async function authenticate(action, data) {
    setSession(await mutate('/auth/' + action, 'POST', data))
    setView('')
    setFilters(initialFilters)
    setNotice('')
  }
  async function signOut() {
    setSigningOut(true)
    setSessionError('')
    try {
      await authenticate('logout', {})
      setModal(null)
    } catch (failure) {
      setSessionError(failure.message)
    } finally {
      setSigningOut(false)
    }
  }
  function openReport(id) { setModal({ kind: 'detail', id }) }
  function openForm() { setModal({ kind: 'form' }) }
  function close() { setModal(current => current === modal ? null : current) }
  function changed(message) {
    setNotice(message)
    setRevision(value => value + 1)
  }
  async function save(data) {
    const original = modal.report
    const result = await mutate('/reports' + (original ? '/' + original.id : ''), original ? 'PATCH' : 'POST', data)
    changed(original ? 'Report updated.' : 'Report published.')
    setModal(current => current === modal ? { kind: 'detail', id: result.report.id } : current)
  }
  function switchView(next) {
    setView(next)
    setFilters(initialFilters)
    setNotice('')
  }

  return <>
    <a href="#main" className="skip-link">Skip to content</a>
    <header className="site-header">
      <div className="header-inner">
        {user ? <button className="brand-button" onClick={() => switchView('')} aria-label="CampusLost home"><Brand /></button> : <Brand />}
        {user && <>
          <nav className="view-nav" aria-label="CampusLost">
            {boardViews.map(({ value, name, icon: Icon }) => <button key={name} onClick={() => switchView(value)}
              aria-current={view === value ? 'page' : undefined}><Icon size={17} />{name}</button>)}
          </nav>
          <div className="account">
            <span className="avatar" aria-hidden="true">{user.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('')}</span>
            <span className="account-name">{user.name}</span>
            <button className="icon-button sign-out" disabled={signingOut} onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={18} /></button>
          </div>
        </>}
      </div>
    </header>
    <main id="main" tabIndex={-1} className={user ? 'site-main' : 'site-main guest'}>
      {sessionError && <div className="session-error"><ErrorMessage error={sessionError} />
        {!session && <button className="button secondary" onClick={refreshSession}>Retry connection</button>}</div>}
      {user ? <>
        {view === '' && <Hero authenticated openForm={openForm} />}
        <p className={notice ? 'notice' : 'sr-only'} role="status">{notice}</p>
        <Board filters={filters} changeFilter={(key, value) => setFilters(previous => ({ ...previous, [key]: value }))}
          clearFilters={() => setFilters(initialFilters)} data={data} retry={() => setRevision(value => value + 1)}
          view={view} open={openReport} openForm={openForm} />
      </> : <>
        <Hero />
        {session ? <AuthForm onAuthenticate={authenticate} /> : !sessionError && <p role="status" className="board-message">Connecting to CampusLost…</p>}
      </>}
    </main>
    <footer className="site-footer"><div><Brand /><p>Campus lost &amp; found</p></div></footer>
    {user && modal?.kind === 'form' && <Dialog title={modal.report ? 'Edit report' : 'Report an item'} close={close}>
      <ReportForm report={modal.report} save={save} close={close} reload={modal.report ? () => openReport(modal.report.id) : undefined} />
    </Dialog>}
    {user && modal?.kind === 'detail' && <ReportDetail key={modal.id} id={modal.id} user={user} close={close} open={openReport}
      edit={report => setModal({ kind: 'form', report })} read={read} mutate={mutate} changed={changed} />}
  </>
}
