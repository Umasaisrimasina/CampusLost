import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { once } from 'node:events'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import { createApp } from '../server/app.js'
import { campusToday } from '../shared/constants.js'

let mongo
let server
let base

before(async () => {
  mongo = await MongoMemoryServer.create({ instance: { dbName: 'campuslost' } })
  await mongoose.connect(mongo.getUri('campuslost'))
  server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  await mongoose.disconnect()
  await mongo?.stop()
})

async function testApp(t, options) {
  const listener = createApp(options).listen(0, '127.0.0.1')
  t.after(() => new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve())))
  await once(listener, 'listening')
  return `http://127.0.0.1:${listener.address().port}`
}

function visitor(origin = base) {
  let csrfToken
  const cookies = new Map()
  return async (method, path, { body, status = 200, csrf = true, headers = {} } = {}) => {
    const response = await fetch(origin + '/api' + path, {
      method,
      headers: {
        cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; '),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(csrf && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        ...headers
      },
      body: typeof body === 'string' ? body : JSON.stringify(body)
    })
    const setCookies = response.headers.getSetCookie()
    for (const cookie of setCookies) {
      const [key, ...value] = cookie.split(';')[0].split('=')
      cookies.set(key, value.join('='))
    }
    const data = response.status === 204 ? undefined : await response.json()
    const allowedStatuses = Array.isArray(status) ? status : [status]
    assert.ok(allowedStatuses.includes(response.status),
      method + ' ' + path + ' returned ' + response.status + ', expected ' + allowedStatuses.join(' or ') +
      (data?.error ? ': ' + data.error : ''))
    if (data?.csrfToken) csrfToken = data.csrfToken
    return { data, setCookies, status: response.status, headers: response.headers }
  }
}

function account(name) {
  return { name, email: name.toLowerCase().replaceAll(' ', '.') + '@campuslost.example', password: 'Fictional!Pass123' }
}

async function register(name) {
  const request = visitor()
  await request('GET', '/auth/session')
  const { data } = await request('POST', '/auth/register', { body: account(name), status: 201 })
  return { request, user: data.user }
}

function draft(overrides = {}) {
  return {
    type: 'lost', title: 'Teal field notebook', category: 'Books & Stationery', area: 'Science Block',
    description: 'A spiral notebook left near the study benches.', date: campusToday(), ...overrides
  }
}

async function create(request, overrides) {
  const { data } = await request('POST', '/reports', { body: draft(overrides), status: 201 })
  return data.report
}

const claimBody = (index, observedType = 'lost') => ({
  proof: 'The item has a small ' + index + ' decal.',
  handoff: 'Information desk by the ' + index + ' campus noticeboard',
  observedType
})
const reportPath = report => '/reports/' + report.id
const claimPath = (report, claim) => reportPath(report) + '/claims/' + claim.id

function storedReport(report) {
  return mongoose.connection.collection('reports').findOne({ _id: new mongoose.Types.ObjectId(report.id) })
}

function assertPublicReport(report) {
  assert.deepEqual(Object.keys(report).sort(), [
    'area', 'category', 'createdAt', 'date', 'description', 'id', 'owner', 'status', 'title', 'type'
  ])
  assert.deepEqual(Object.keys(report.owner).sort(), ['id', 'name'])
}

function assertNoPrivateClaimData(response, claims) {
  const serialized = JSON.stringify(response)
  for (const claim of claims) {
    for (const value of [claim.id, claim.proof, claim.handoff, claim.claimant.id, claim.claimant.name]) {
      assert.ok(!serialized.includes(value), 'Private claim data appeared in a public response')
    }
  }
}

function assertSessionCookie(cookies, secure) {
  const session = cookies.find(cookie => cookie.startsWith('campuslost_session='))
  assert.ok(session, 'Expected the session cookie')
  const attributes = session.split(';').slice(1).map(attribute => attribute.trim().toLowerCase())
  assert.ok(attributes.includes('httponly'))
  assert.ok(attributes.includes('samesite=lax'))
  assert.equal(attributes.includes('secure'), secure)
}

test('authentication protects reports and validates CSRF and credentials', async () => {
  const request = visitor()
  const details = account('Noor Patel')
  await request('GET', '/health')
  await request('GET', '/reports', { status: 401 })
  assert.equal((await request('GET', '/auth/session')).data.user, null)
  await request('POST', '/auth/register', { body: details, csrf: false, status: 403 })
  await request('POST', '/auth/register', { body: details, headers: { Origin: 'https://other.example' }, status: 403 })
  await request('POST', '/auth/register', { body: { ...details, password: 'tiny' }, status: 400 })
  const { data, setCookies } = await request('POST', '/auth/register', { body: details, status: 201 })
  assert.deepEqual(Object.keys(data.user).sort(), ['id', 'name'])
  assertSessionCookie(setCookies, false)
  assert.equal((await request('GET', '/auth/session')).data.user.id, data.user.id)

  const stored = await mongoose.connection.collection('users').findOne({ email: details.email })
  assert.ok(stored?.passwordHash)
  assert.ok(!stored.passwordHash.includes(details.password))
  const other = visitor()
  await other('GET', '/auth/session')
  await other('POST', '/auth/register', { body: details, status: 409 })
  await other('POST', '/auth/login', { body: { email: details.email, password: 'Incorrect!987' }, status: 401 })
  assert.equal((await other('POST', '/auth/login', { body: { email: details.email, password: details.password } })).data.user.id, data.user.id)

  await request('POST', '/auth/logout', { body: {} })
  await request('GET', '/reports', { status: 401 })
  assert.equal((await request('GET', '/auth/session')).data.user, null)
})

test('login rate limit ignores forwarded addresses and recovers at the window boundary', async t => {
  let time = Date.now()
  const origin = await testApp(t, { now: () => time, loginRateLimit: { attempts: 2, windowMs: 1500 } })
  const request = visitor(origin)
  const details = account('Rate Check Student')
  await request('GET', '/auth/session')
  await request('POST', '/auth/register', { body: details, status: 201 })
  const login = { email: details.email, password: details.password }
  for (const index of [1, 2]) {
    await request('POST', '/auth/login', {
      body: { ...login, password: 'Incorrect!987' },
      headers: { 'X-Forwarded-For': `192.0.2.${index}` },
      status: 401
    })
  }
  const blocked = await request('POST', '/auth/login', {
    body: login, headers: { 'X-Forwarded-For': '192.0.2.3' }, status: 429
  })
  assert.equal(blocked.headers.get('retry-after'), '2')
  time += 1499
  const lastMillisecond = await request('POST', '/auth/login', { body: login, status: 429 })
  assert.equal(lastMillisecond.headers.get('retry-after'), '1')
  time += 1
  const recovered = await request('POST', '/auth/login', { body: login })
  assert.ok(recovered.data.user)
  assert.equal(recovered.headers.get('retry-after'), null)
})

test('expired sessions are rejected while MongoDB still holds the session document', async t => {
  let time = Date.now()
  const request = visitor(await testApp(t, { now: () => time }))
  await request('GET', '/auth/session')
  const { data } = await request('POST', '/auth/register', { body: account('Expiry Check Student'), status: 201 })
  await request('GET', '/reports')
  const sessions = mongoose.connection.collection('sessions')
  const session = await sessions.findOne({ userId: new mongoose.Types.ObjectId(data.user.id) })
  assert.ok(session)
  // Advance only the app clock. MongoDB's TTL monitor still sees a future expiry.
  time = session.expiresAt.getTime()
  await request('GET', '/reports', { status: 401 })
  assert.equal((await request('GET', '/auth/session')).data.user, null)
  assert.ok(await sessions.findOne({ _id: session._id }))
})

test('HTTPS configuration marks the session cookie Secure', async t => {
  const origin = await testApp(t, { secureCookies: true })
  const request = visitor(origin)
  await request('GET', '/auth/session')
  const { setCookies } = await request('POST', '/auth/register', {
    body: account('Secure Cookie Student'),
    headers: { Origin: origin.replace('http:', 'https:') },
    status: 201
  })
  assertSessionCookie(setCookies, true)
})

test('report CRUD rejects invalid input and edits from another student', async () => {
  const { request } = await register('Leena Roy')
  const { request: other } = await register('Farah Das')
  for (const body of [
    draft({ title: '    ' }), draft({ description: '' }), draft({ category: 'Invented' }), draft({ area: 'Somewhere' }),
    draft({ type: 'borrowed' }), draft({ date: '2099-12-31' }), draft({ date: '2025-02-30' }),
    draft({ status: 'returned' }), draft({ owner: 'forged' })
  ]) {
    const { data } = await request('POST', '/reports', { body, status: 400 })
    assert.equal(typeof data.error, 'string')
  }
  await request('POST', '/reports', { body: '{', status: 400 })
  const report = await create(request)
  const path = reportPath(report)
  await request('GET', '/reports/invalid', { status: 400 })
  await other('PATCH', path, { body: draft({ title: 'A forged title' }), status: 403 })
  await other('DELETE', path, { status: 403 })
  await request('PATCH', path, { body: { date: '9999-12-31' }, status: 400 })
  assert.equal((await storedReport(report)).date, report.date)
  await request('PATCH', path, { body: draft({ title: 'A navy field notebook' }) })
  const lists = [
    ['/reports?q=spiral&category=Books%20%26%20Stationery&type=lost&area=Science%20Block&status=open', true],
    ['/reports?q=NAVY', true], ['/reports?q=%5B%2E%2A', false], ['/reports?type=found', false]
  ]
  for (const [url, present] of lists) {
    const { data } = await other('GET', url)
    assert.equal(data.reports.some(entry => entry.id === report.id), present)
    assert.ok(!JSON.stringify(data).includes('@campuslost.example'))
  }
  assert.ok((await request('GET', '/reports?view=mine')).data.reports.some(entry => entry.id === report.id))
  await request('DELETE', path, { status: 204 })
  await request('GET', path, { status: 404 })
  await request('PATCH', path, { body: { title: 'A missing report' }, status: 404 })
  await other('POST', path + '/claims', { body: claimBody('grey', report.type), status: 404 })
})

test('invalid calendar dates cannot create a report or replace its stored date', async () => {
  const { request, user } = await register('Calendar Check Student')
  const reports = mongoose.connection.collection('reports')
  const owner = { 'owner.id': new mongoose.Types.ObjectId(user.id) }
  const report = await create(request)
  for (const date of ['2026-04-31', '1900-02-29']) {
    await request('POST', '/reports', { body: draft({ date }), status: 400 })
    assert.equal(await reports.countDocuments(owner), 1)
    await request('PATCH', reportPath(report), { body: { date }, status: 400 })
    assert.equal((await storedReport(report)).date, report.date)
  }
})

test('open report deletion removes embedded claims and the My claims entry', async () => {
  const { request: owner } = await register('Deletion Check Owner')
  const { request: claimant } = await register('Deletion Check Claimant')
  const report = await create(owner)
  const path = reportPath(report)
  await claimant('POST', path + '/claims', { body: claimBody('silver'), status: 201 })
  assert.equal((await storedReport(report)).claims.length, 1)
  const myClaims = async () => (await claimant('GET', '/reports?view=claims')).data.reports
  assert.ok((await myClaims()).some(entry => entry.id === report.id))
  await owner('DELETE', path, { status: 204 })
  assert.equal(await storedReport(report), null)
  assert.ok(!(await myClaims()).some(entry => entry.id === report.id))
  await claimant('GET', path, { status: 404 })
})

test('claim decisions cannot change a claim on another report owned by the same student', async () => {
  const { request: owner } = await register('Cross Report Owner')
  const { request: claimant } = await register('Cross Report Claimant')
  const first = await create(owner)
  const second = await create(owner)
  await claimant('POST', reportPath(first) + '/claims', { body: claimBody('orange'), status: 201 })
  const { data } = await claimant('POST', reportPath(second) + '/claims', { body: claimBody('blue'), status: 201 })
  const [beforeFirst, beforeSecond] = await Promise.all([storedReport(first), storedReport(second)])
  const wrongPath = claimPath(first, data.report.claims[0])
  for (const action of ['accept', 'decline']) {
    await owner('PATCH', wrongPath, { body: { action }, status: 409 })
    const [afterFirst, afterSecond] = await Promise.all([storedReport(first), storedReport(second)])
    assert.deepEqual(afterFirst, beforeFirst)
    assert.deepEqual(afterSecond, beforeSecond)
    assert.equal(afterFirst.claims[0].status, 'pending')
    assert.equal(afterSecond.claims[0].status, 'pending')
  }
})

test('private claims enforce ownership, privacy and simultaneous acceptance', async () => {
  const { request: owner } = await register('Asha Menon')
  const { request: claimantA, user: userA } = await register('Dev Bose')
  const { request: claimantB, user: userB } = await register('Ria Kumar')
  const { request: stranger } = await register('Tara Jain')
  const report = await create(owner, { type: 'found', title: 'Graphite scientific calculator' })
  const path = reportPath(report)
  const submit = path + '/claims'
  const blue = claimBody('blue', report.type)
  const green = claimBody('green', report.type)
  await owner('POST', submit, { body: claimBody('orange', report.type), status: 403 })
  await claimantA('POST', submit, { body: { ...blue, claimant: userB.id }, status: 400 })
  const submissionA = (await claimantA('POST', submit, { body: blue, status: 201 })).data.report
  await claimantA('POST', submit, { body: blue, status: 409 })
  const submissionB = (await claimantB('POST', submit, { body: green, status: 201 })).data.report

  const { data } = await owner('GET', path)
  assert.equal(data.report.status, 'open')
  assert.equal(data.report.claims.length, 2)
  const one = data.report.claims.find(claim => claim.claimant.id === userA.id)
  const two = data.report.claims.find(claim => claim.claimant.id === userB.id)
  for (const [claim, input, submission, claimant, hidden] of [
    [one, blue, submissionA, claimantA, two],
    [two, green, submissionB, claimantB, one]
  ]) {
    assert.equal(claim.proof, input.proof)
    assert.equal(claim.handoff, input.handoff)
    const detail = (await claimant('GET', path)).data.report
    for (const response of [submission, detail]) {
      assert.deepEqual(response.claims, [claim])
      assertNoPrivateClaimData(response, [hidden])
    }
  }
  const unrelated = (await stranger('GET', path)).data.report
  assert.deepEqual(unrelated.claims, [])
  assertNoPrivateClaimData(unrelated, [one, two])
  for (const [request, listing] of [
    [owner, '/reports'], [stranger, '/reports'], [claimantA, '/reports?view=claims']
  ]) {
    const { data: { reports } } = await request('GET', listing)
    assert.ok(reports.some(entry => entry.id === report.id))
    reports.forEach(assertPublicReport)
    assertNoPrivateClaimData(reports, [one, two])
  }
  assert.ok(!(await stranger('GET', '/reports?view=claims')).data.reports.some(entry => entry.id === report.id))
  await claimantA('PATCH', claimPath(report, one), { body: { action: 'accept' }, status: 403 })
  await stranger('PATCH', claimPath(report, one), { body: { action: 'decline' }, status: 403 })
  assert.equal((await storedReport(report)).claims.find(claim => String(claim._id) === one.id).status, 'pending')

  const accept = claim => owner('PATCH', claimPath(report, claim), { body: { action: 'accept' }, status: [200, 409] })
  const results = await Promise.all([accept(one), accept(two)])
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409])
  const reserved = (await owner('GET', path)).data.report
  assert.equal(reserved.status, 'reserved')
  assert.equal(reserved.claims.filter(claim => claim.status === 'accepted').length, 1)
  await claimantA('POST', submit, { body: claimBody('pink', report.type), status: 409 })
  await owner('PATCH', path, { body: draft(), status: 409 })
  await owner('DELETE', path, { status: 409 })
  const winner = reserved.claims.find(claim => claim.status === 'accepted')
  const { data: completed } = await owner('PATCH', path + '/status', { body: { action: 'return', claimId: winner.id } })
  assert.deepEqual(completed.report.claims.map(claim => claim.status).sort(), ['cancelled', 'completed'])
})

test('owner can decline, reopen a failed handoff, then complete a return persisted across reconnection', async () => {
  const { request: owner } = await register('Uma Shah')
  const { request: claimant } = await register('Sid Rao')
  const report = await create(owner, { title: 'Grey umbrella by the entrance' })
  const path = reportPath(report)
  const listClaims = async () => (await owner('GET', path)).data.report.claims
  const action = (claim, name) => owner('PATCH', claimPath(report, claim), { body: { action: name } })
  const changeStatus = (name, claimId, status = 200) => owner('PATCH', path + '/status', {
    body: { action: name, claimId }, status
  })
  let reopenedId
  let acceptedId

  await owner('PATCH', path + '/status', { body: { action: 'return' }, status: 400 })
  await changeStatus('return', '000000000000000000000000', 409)
  for (const [index, decision] of [['yellow', 'decline'], ['red', 'accept'], ['purple', 'accept']]) {
    await claimant('POST', path + '/claims', { body: claimBody(index), status: 201 })
    const pending = (await listClaims()).find(claim => claim.status === 'pending')
    await action(pending, decision)
    if (index === 'yellow') assert.ok((await listClaims()).some(claim => claim.id === pending.id && claim.status === 'declined'))
    if (index === 'purple') acceptedId = pending.id
    if (index === 'red') {
      reopenedId = pending.id
      assert.equal((await changeStatus('reopen', reopenedId)).data.report.status, 'open')
      assert.ok((await listClaims()).some(claim => claim.id === pending.id && claim.status === 'cancelled'))
      await owner('PATCH', path, { body: { type: 'found' }, status: 409 })
      await owner('PATCH', path, { body: { description: 'Left beside the entrance desk.' } })
    }
  }
  await claimant('PATCH', path + '/status', { body: { action: 'return', claimId: acceptedId }, status: 403 })
  await changeStatus('return', reopenedId, 409)
  await changeStatus('reopen', reopenedId, 409)
  assert.equal((await owner('GET', path)).data.report.status, 'reserved')
  assert.equal((await changeStatus('return', acceptedId)).data.report.status, 'returned')
  await changeStatus('reopen', acceptedId, 409)
  await owner('PATCH', path, { body: { description: 'An attempted update after return.' }, status: 409 })
  await owner('DELETE', path, { status: 409 })

  await mongoose.disconnect()
  await mongoose.connect(mongo.getUri('campuslost'))
  const { data } = await claimant('GET', path)
  assert.equal(data.report.status, 'returned')
  assert.ok(data.report.claims.some(claim => claim.proof === claimBody('purple').proof))
})

test('concurrent reopen and return leave a consistent report and claim state', async () => {
  const { request: owner } = await register('Jai Shah')
  const { request: claimantA } = await register('Kiran Rao')
  const { request: claimantB } = await register('Meera Das')
  const report = await create(owner)
  const path = reportPath(report)
  const submit = async (request, index) => {
    const { data } = await request('POST', path + '/claims', { body: claimBody(index), status: 201 })
    return data.report.claims[0]
  }
  const winner = await submit(claimantA, 'violet')
  const other = await submit(claimantB, 'crimson')
  await owner('PATCH', claimPath(report, winner), { body: { action: 'accept' } })

  const [reopen, returned] = await Promise.all(['reopen', 'return'].map(action =>
    owner('PATCH', path + '/status', { body: { action, claimId: winner.id }, status: [200, 409] })))
  assert.deepEqual([reopen.status, returned.status].sort(), [200, 409])

  const persisted = await storedReport(report)
  const savedStatuses = Object.fromEntries(persisted.claims.map(claim => [String(claim._id), claim.status]))
  const reopened = reopen.status === 200
  assert.equal(persisted.status, reopened ? 'open' : 'returned')
  assert.deepEqual(savedStatuses, {
    [winner.id]: reopened ? 'cancelled' : 'completed',
    [other.id]: reopened ? 'pending' : 'cancelled'
  })
})

test('concurrent submissions from one student leave exactly one active claim', async () => {
  const { request: owner } = await register('Patel Gill')
  const { request: claimant, user } = await register('Ketan Sen')
  const report = await create(owner)
  const submit = reportPath(report) + '/claims'
  const results = await Promise.all(['aqua', 'magenta'].map(index =>
    claimant('POST', submit, { body: claimBody(index), status: [201, 409] })))
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409])
  const acceptedRequest = results.find(result => result.status === 201).data.report.claims[0]
  const persisted = await storedReport(report)
  assert.equal(persisted.status, 'open')
  assert.deepEqual(persisted.claims.map(claim => ({
    id: String(claim._id), claimantId: String(claim.claimant.id), status: claim.status
  })), [{ id: acceptedRequest.id, claimantId: user.id, status: 'pending' }])
})

test('pending claims block report edits and claim history keeps the type locked', async () => {
  const { request: owner } = await register('Arjun Kapoor')
  const { request: claimant } = await register('Diya Gupta')
  for (const [originalType, correctedType] of [['lost', 'found'], ['found', 'lost']]) {
    const report = await create(owner, { type: originalType })
    const path = reportPath(report)
    const corrected = await owner('PATCH', path, { body: { type: correctedType, title: 'Corrected title' } })
    assert.equal(corrected.data.report.type, correctedType)

    const submit = path + '/claims'
    const { observedType, ...details } = claimBody('white', originalType)
    await claimant('POST', submit, { body: details, status: 400 })
    await claimant('POST', submit, { body: { ...details, observedType: 'invented' }, status: 400 })
    await claimant('POST', submit, { body: { ...details, observedType }, status: 409 })
    assert.deepEqual((await storedReport(report)).claims, [])
    await claimant('POST', submit, { body: claimBody('white', correctedType), status: 201 })

    const pending = await storedReport(report)
    await owner('PATCH', path, { body: { type: originalType }, status: 409 })
    await owner('PATCH', path, { body: { description: 'An attempted edit of a claimed item.' }, status: 409 })
    await claimant('PATCH', path, { body: { description: 'An unauthorized edit.' }, status: 403 })
    assert.deepEqual(await storedReport(report), pending)

    const claim = { id: String(pending.claims[0]._id) }
    await owner('PATCH', claimPath(report, claim), { body: { action: 'decline' } })
    await owner('PATCH', path, { body: { description: 'Updated after the claim was declined.' } })
    await owner('PATCH', path, { body: { title: 'Corrected title again', type: correctedType } })
    await owner('PATCH', path, { body: { type: originalType }, status: 409 })
    const edited = await storedReport(report)
    assert.equal(edited.type, correctedType)
    assert.equal(edited.title, 'Corrected title again')
    assert.equal(edited.description, 'Updated after the claim was declined.')
    assert.equal(edited.claims[0].status, 'declined')
  }
})

test('first claim and report type edit cannot both succeed', async () => {
  const { request: owner } = await register('Anil Joshi')
  const { request: claimant } = await register('Neha Verma')
  const report = await create(owner)
  const path = reportPath(report)
  const [edit, claim] = await Promise.all([
    owner('PATCH', path, { body: { type: 'found' }, status: [200, 409] }),
    claimant('POST', path + '/claims', { body: claimBody('black'), status: [201, 409] })
  ])
  const persisted = await storedReport(report)
  if (edit.status === 200) {
    assert.equal(claim.status, 409)
    assert.equal(persisted.type, 'found')
    assert.deepEqual(persisted.claims, [])
  } else {
    assert.equal(claim.status, 201)
    assert.equal(persisted.type, 'lost')
    assert.deepEqual(persisted.claims.map(item => item.status), ['pending'])
  }
})

test('possible matches return explained public candidates only', async () => {
  const { request, user } = await register('Ruth Sen')
  const { request: other } = await register('Vipul Nath')
  const source = await create(request, { title: 'Maroon linen backpack', category: 'Bags' })
  const top = await create(other, { title: 'Found maroon linen backpack', type: 'found', category: 'Bags' })
  const second = await create(other, { title: 'Found maroon sling bag', type: 'found', category: 'Bags', area: 'Student Center' })
  await create(other, { title: source.title, category: 'Bags' })
  await create(other, { title: source.title, type: 'found', category: 'Clothing' })

  const submission = await request('POST', reportPath(top) + '/claims', { body: claimBody('silver', top.type), status: 201 })
  const claim = submission.data.report.claims[0]
  assert.deepEqual(claim.claimant, user)
  const { data } = await request('GET', reportPath(source) + '/matches')
  assert.deepEqual(data.matches.map(match => match.report.id), [top.id, second.id])
  assert.ok(data.matches[0].score > data.matches[1].score)
  assert.ok(data.matches.every(match => match.reasons.length))
  data.matches.forEach(({ report }) => assertPublicReport(report))
  assertNoPrivateClaimData(data, [claim])
  assert.ok(!JSON.stringify(data).includes('@campuslost.example'))
})
