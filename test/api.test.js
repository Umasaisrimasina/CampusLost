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

function visitor() {
  let csrfToken
  const cookies = new Map()
  return async (method, path, { body, status = 200, csrf = true, headers = {} } = {}) => {
    const response = await fetch(base + '/api' + path, {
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
    assert.equal(response.status, status, method + ' ' + path + (data?.error ? ': ' + data.error : ''))
    if (data?.csrfToken) csrfToken = data.csrfToken
    return { data, setCookies }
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

const claimBody = index => ({ proof: 'The inside cover has a small ' + index + ' decal.', handoff: 'Library information desk' })
const reportPath = report => '/reports/' + report.id
const claimPath = (report, claim) => reportPath(report) + '/claims/' + claim.id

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
  assert.ok(setCookies.some(cookie => /HttpOnly/i.test(cookie) && /SameSite=(Lax|Strict)/i.test(cookie)))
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
})

test('private claims enforce ownership, privacy and simultaneous acceptance', async () => {
  const { request: owner } = await register('Asha Menon')
  const { request: claimantA, user: userA } = await register('Dev Bose')
  const { request: claimantB, user: userB } = await register('Ria Kumar')
  const { request: stranger } = await register('Tara Jain')
  const report = await create(owner, { type: 'found', title: 'Graphite scientific calculator' })
  const path = reportPath(report)
  const submit = path + '/claims'
  await owner('POST', submit, { body: claimBody('orange'), status: 403 })
  await claimantA('POST', submit, { body: { ...claimBody('blue'), claimant: userB.id }, status: 400 })
  await claimantA('POST', submit, { body: claimBody('blue'), status: 201 })
  await claimantA('POST', submit, { body: claimBody('blue'), status: 409 })
  await claimantB('POST', submit, { body: claimBody('green'), status: 201 })

  const { data } = await owner('GET', path)
  assert.equal(data.report.status, 'open')
  const one = data.report.claims.find(claim => claim.claimant.id === userA.id)
  const two = data.report.claims.find(claim => claim.claimant.id === userB.id)
  assert.equal(one.proof, claimBody('blue').proof)
  assert.equal(two.handoff, claimBody('green').handoff)
  const author = (await claimantA('GET', path)).data.report
  assert.deepEqual(author.claims.map(claim => claim.id), [one.id])
  const unrelated = (await stranger('GET', path)).data.report
  assert.equal(unrelated.claims?.length ?? 0, 0)
  assert.ok(!JSON.stringify(unrelated).includes(one.proof))
  assert.ok(!JSON.stringify((await owner('GET', '/reports')).data).includes(one.proof))
  assert.ok((await claimantA('GET', '/reports?view=claims')).data.reports.some(entry => entry.id === report.id))
  assert.ok(!(await stranger('GET', '/reports?view=claims')).data.reports.some(entry => entry.id === report.id))
  await claimantA('PATCH', claimPath(report, one), { body: { action: 'accept' }, status: 403 })

  const accept = claim => owner('PATCH', claimPath(report, claim), { body: { action: 'accept' } })
  const results = await Promise.allSettled([accept(one), accept(two)])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.find(result => result.status === 'rejected').reason.actual, 409)
  const reserved = (await owner('GET', path)).data.report
  assert.equal(reserved.status, 'reserved')
  assert.equal(reserved.claims.filter(claim => claim.status === 'accepted').length, 1)
  await claimantA('POST', submit, { body: claimBody('pink'), status: 409 })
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
      assert.ok((await listClaims()).some(claim => claim.id === pending.id && claim.status !== 'accepted'))
    }
  }
  await claimant('PATCH', path + '/status', { body: { action: 'return', claimId: acceptedId }, status: 403 })
  await changeStatus('return', reopenedId, 409)
  await changeStatus('reopen', reopenedId, 409)
  assert.equal((await owner('GET', path)).data.report.status, 'reserved')
  assert.equal((await changeStatus('return', acceptedId)).data.report.status, 'returned')
  await changeStatus('reopen', acceptedId, 409)
  await owner('DELETE', path, { status: 409 })

  await mongoose.disconnect()
  await mongoose.connect(mongo.getUri('campuslost'))
  const { data } = await claimant('GET', path)
  assert.equal(data.report.status, 'returned')
  assert.ok(data.report.claims.some(claim => claim.proof === claimBody('purple').proof))
})

test('possible matches return explained public candidates only', async () => {
  const { request } = await register('Ruth Sen')
  const { request: other } = await register('Vipul Nath')
  const source = await create(request, { title: 'Maroon linen backpack', category: 'Bags' })
  const top = await create(other, { title: 'Found maroon linen backpack', type: 'found', category: 'Bags' })
  const second = await create(other, { title: 'Found maroon sling bag', type: 'found', category: 'Bags', area: 'Student Center' })
  await create(other, { title: source.title, category: 'Bags' })
  await create(other, { title: source.title, type: 'found', category: 'Clothing' })

  await request('POST', reportPath(top) + '/claims', { body: claimBody('silver'), status: 201 })
  const { data } = await request('GET', reportPath(source) + '/matches')
  assert.deepEqual(data.matches.map(match => match.report.id), [top.id, second.id])
  assert.ok(data.matches[0].score > data.matches[1].score)
  assert.ok(data.matches.every(match => match.reasons.length && !('claims' in match.report)))
  assert.ok(!JSON.stringify(data).includes(claimBody('silver').proof))
  assert.ok(!JSON.stringify(data).includes('@campuslost.example'))
})
