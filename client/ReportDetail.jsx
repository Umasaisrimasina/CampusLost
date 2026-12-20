import React, { useEffect, useState } from 'react'
import { ArrowUpRight, CalendarDays, LockKeyhole, MapPin, Sparkles } from 'lucide-react'
import { Badge, formatDate } from './Board.jsx'
import { ClaimForm, Dialog, ErrorMessage } from './Forms.jsx'

function Matches({ report, open, read }) {
  const [matches, setMatches] = useState(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    read('/reports/' + report.id + '/matches', controller.signal)
      .then(result => setMatches(result.matches))
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message) })
    return () => controller.abort()
  }, [report.id, revision, read])

  return (
    <section className="matches" aria-labelledby="matches-title">
      <h3 id="matches-title"><Sparkles size={19} /> Possible matches</h3>
      {error ? <><p>{error}</p><button className="text-button" onClick={() => { setError(''); setRevision(value => value + 1) }}>Retry matches</button></> :
        matches === null ? <p role="status">Checking for matches…</p> :
          matches.length ? <ul>{matches.map(({ report: candidate, reasons }) => <li key={candidate.id}>
            <button className="text-button" onClick={() => open(candidate.id)}>{candidate.title}<ArrowUpRight size={15} /></button>
            <p>{reasons.join(' · ')}</p>
          </li>)}</ul> : <p>No possible matches yet. New reports may appear as students post.</p>}
      {!!matches?.length && <p className="match-note">A possible match can help you decide whether to send a private claim.</p>}
    </section>
  )
}

function Claims({ report, owner, run, busy }) {
  if (!report.claims?.length) return null
  return <section className="private-claims" aria-labelledby="claim-heading">
    <h3 id="claim-heading"><LockKeyhole size={17} /> {owner ? 'Private claims' : 'Your private claims'}</h3>
    {report.claims.map(claim => <article className="claim" key={claim.id}>
      <div className="claim-title"><strong>{owner ? claim.claimant.name : 'Your claim'}</strong><Badge value={claim.status} /></div>
      <dl><dt>Distinguishing detail</dt><dd>{claim.proof}</dd><dt>Suggested handoff</dt><dd>{claim.handoff}</dd></dl>
      {owner && claim.status === 'pending' && report.status === 'open' && <div className="form-actions">
        <button className="button secondary" disabled={busy} onClick={() => run('/claims/' + claim.id, 'PATCH', { action: 'decline' }, 'Claim declined.')}>Decline claim</button>
        <button className="button primary" disabled={busy} onClick={() => run('/claims/' + claim.id, 'PATCH', { action: 'accept' }, 'Claim accepted. The item is reserved.')}>Accept claim</button>
      </div>}
    </article>)}
  </section>
}

export default function ReportDetail({ id, user, close, open, edit, read, mutate, changed }) {
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [claimForm, setClaimForm] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [revision, setRevision] = useState(0)
  const path = '/reports/' + id
  useEffect(() => {
    const controller = new AbortController()
    read(path, controller.signal)
      .then(result => setReport(result.report))
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message) })
    return () => controller.abort()
  }, [path, read, revision])

  async function run(suffix, method, data, notice) {
    setBusy(true)
    setError('')
    try {
      const result = await mutate(path + suffix, method, data)
      if (method === 'DELETE') close()
      else setReport(result.report)
      changed(notice)
    } catch (failure) {
      setError(failure.message)
      setConfirmDelete(false)
    } finally {
      setBusy(false)
    }
  }
  async function sendClaim(data) {
    const result = await mutate(path + '/claims', 'POST', { ...data, observedType: report.type })
    setReport(result.report)
    setClaimForm(false)
    changed('Private claim submitted.')
  }
  function reload() {
    setClaimForm(false)
    setReport(null)
    setError('')
    setRevision(value => value + 1)
  }
  const owner = user.id === report?.owner.id
  const hasPendingClaims = report?.claims?.some(claim => claim.status === 'pending')
  const hasActiveClaim = hasPendingClaims || report?.claims?.some(claim => claim.status === 'accepted')
  const acceptedClaim = owner && report.claims?.find(claim => claim.status === 'accepted')
  return <Dialog title={report?.title || 'Report details'} close={close} wide>
    <ErrorMessage error={error} />
    {!report && !error && <p role="status">Loading report…</p>}
    {report && <>
      <div className="detail-tags"><Badge value={report.type} /><Badge value={report.status} /><span>{report.category}</span></div>
      <dl className="detail-meta">
        <div><dt className="sr-only">Campus area</dt><dd><MapPin size={16} />{report.area}</dd></div>
        <div><dt className="sr-only">Date</dt><dd><CalendarDays size={16} />{formatDate(report.date)}</dd></div>
      </dl>
      <p className="detail-description">{report.description}</p>
      {owner && report.status === 'open' && <div className="detail-actions">
        {confirmDelete ? <>
          <p>Delete this report and its claims?</p>
          <button className="button secondary" onClick={() => setConfirmDelete(false)} disabled={busy}>Keep report</button>
          <button className="button danger" onClick={() => run('', 'DELETE', undefined, 'Report deleted.')} disabled={busy}>Confirm delete</button>
        </> : <>
          {hasPendingClaims ? <p>Resolve pending claims before editing this report.</p> :
            <button className="button secondary" onClick={() => edit(report)} disabled={busy}>Edit report</button>}
          <button className="button secondary destructive-text" onClick={() => setConfirmDelete(true)} disabled={busy}>Delete report</button>
        </>}
      </div>}
      {owner && report.status === 'reserved' && acceptedClaim && <div className="detail-actions">
        <p>Meet at a staffed campus desk. Confirm handoff once the item has been returned.</p>
        <button className="button secondary" disabled={busy} onClick={() => run('/status', 'PATCH', { action: 'reopen', claimId: acceptedClaim.id }, 'Report reopened.')}>Reopen report</button>
        <button className="button primary" disabled={busy} onClick={() => run('/status', 'PATCH', { action: 'return', claimId: acceptedClaim.id }, 'Item marked returned.')}>Confirm handoff</button>
      </div>}
      {!owner && report.status === 'open' && !hasActiveClaim && !claimForm &&
        <button className="button primary" onClick={() => setClaimForm(true)}>{report.type === 'lost' ? 'I found this' : 'This is mine'}</button>}
      {claimForm && <ClaimForm send={sendClaim} cancel={() => setClaimForm(false)} reload={reload} />}
      <Claims report={report} owner={owner} run={run} busy={busy} />
      {report.status === 'open' && <Matches key={report.id} report={report} open={open} read={read} />}
    </>}
  </Dialog>
}
