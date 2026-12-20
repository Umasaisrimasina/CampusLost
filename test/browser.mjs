import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { createApp } from '../server/app.js'
import { campusToday } from '../shared/constants.js'

const demo = process.argv.includes('--screenshots')
const reviewScreenshots = process.argv.includes('--review-screenshots')
const root = fileURLToPath(new URL('../client', import.meta.url))
const screenshotDirectory = fileURLToPath(new URL('../docs/images/', import.meta.url))
const reviewDirectory = fileURLToPath(new URL('../temp/review-browser/', import.meta.url))
const locallyInstalledBrowser = process.env.CAMPUSLOST_BROWSER || 'msedge'
const desktop = { width: 1440, height: 1120 }
const mobile = { width: 390, height: 900 }
const reportsTitle = 'Amethyst field notebook'
let api
let vite
let mongo
let browser
let url = 'http://localhost:5180'
const faults = []

function button(page, name) {
  return page.getByRole('button', { name, exact: true })
}

function label(page, name) {
  return page.getByLabel(name, { exact: true })
}

async function openPage(viewport = desktop, timezoneId) {
  const context = await browser.newContext({
    viewport,
    timezoneId,
    ...(viewport === mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {})
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => faults.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' && !/the server responded with a status of (400|401|409)/.test(message.text())) {
      faults.push(message.text())
    }
  })
  page.on('response', response => {
    if (response.status() >= 500) faults.push(response.status() + ' ' + response.url())
  })
  await page.goto(url)
  return page
}

async function signIn(page, email, password) {
  await label(page, 'Email').fill(email)
  await label(page, 'Password').fill(password)
  await button(page, 'Sign in').click()
  await label(page, 'Search reports').waitFor()
}

async function register(page, name) {
  await button(page, 'Create an account').click()
  await label(page, 'Full name').fill(name)
  await label(page, 'Email').fill(name.toLowerCase().replaceAll(' ', '.') + '@campuslost.example')
  await label(page, 'Password').fill('BrowserFixture!45')
  await button(page, 'Create account').click()
  await label(page, 'Search reports').waitFor()
}

async function fitViewport(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Page has horizontal overflow')
}

async function checkCampusDate(owner) {
  await owner.clock.setFixedTime(new Date('2025-12-31T18:29:59Z'))
  await button(owner, 'Report an item').click()
  const form = owner.getByRole('dialog')
  const date = label(form, 'Date lost or found')
  assert.equal(await date.inputValue(), '2025-12-31')
  assert.equal(await date.getAttribute('max'), '2025-12-31')
  await date.fill('2025-12-30')
  await owner.clock.setFixedTime(new Date('2025-12-31T18:30:00Z'))
  await owner.evaluate(() => window.dispatchEvent(new Event('focus')))
  await owner.waitForFunction(() => document.querySelector('input[name=date]').max === '2026-01-01')
  assert.equal(await date.inputValue(), '2025-12-30')
  await button(form, 'Cancel').click()
  await owner.clock.setFixedTime(new Date())
  console.log('Kolkata New Year date limit refreshed on focus in a Los Angeles browser, with the selected date preserved.')
}

async function runWorkflows() {
  const owner = await openPage(desktop, 'America/Los_Angeles')
  await label(owner, 'Email').fill('incorrect@campuslost.example')
  await label(owner, 'Password').fill('WrongPassword!11')
  await button(owner, 'Sign in').click()
  await owner.getByRole('alert').waitFor()
  await register(owner, 'Isha Test')
  await owner.reload()
  await label(owner, 'Search reports').waitFor()
  await checkCampusDate(owner)
  await button(owner, 'Report an item').click()
  const form = owner.getByRole('dialog')
  await form.waitFor()
  await owner.keyboard.press('Tab')
  assert.equal(await form.evaluate(element => element.contains(document.activeElement)), true)
  await form.getByRole('radio', { name: 'I lost an item' }).check()
  await label(form, 'Title').fill('   ')
  await label(form, 'Category').selectOption('Books & Stationery')
  await label(form, 'Campus area').selectOption('Science Block')
  await label(form, 'Date lost or found').fill(campusToday())
  await label(form, 'Description').fill('A spiral notebook left by the courtyard benches after class.')
  await button(form, 'Publish report').click()
  const error = form.getByRole('alert')
  await error.waitFor()
  assert.match(await error.textContent(), /title/i)
  assert.equal(await error.evaluate(element => element === document.activeElement), true)
  await label(form, 'Title').fill(reportsTitle)
  await button(form, 'Publish report').click()
  await owner.getByRole('dialog').getByRole('heading', { name: reportsTitle }).waitFor()
  await owner.keyboard.press('Escape')
  await owner.getByRole('dialog').waitFor({ state: 'hidden' })
  await button(owner, reportsTitle).waitFor()
  await fitViewport(owner)
  await button(owner, reportsTitle).click()
  await button(owner.getByRole('dialog'), 'Edit report').click()
  await owner.getByRole('dialog').getByRole('textbox', { name: 'Description', exact: true }).fill('A spiral notebook left by the courtyard benches after a seminar.')
  await button(owner.getByRole('dialog'), 'Save changes').click()
  await owner.getByRole('dialog').getByText('A spiral notebook left by the courtyard benches after a seminar.', { exact: true }).waitFor()
  await button(owner.getByRole('dialog'), 'Edit report').click()
  await owner.getByRole('dialog').getByRole('textbox', { name: 'Description', exact: true }).fill('An unsaved edit.')

  const claimant = await openPage(mobile)
  await register(claimant, 'Ravi Test')
  await fitViewport(claimant)
  await claimant.setViewportSize({ width: 560, height: 900 })
  await fitViewport(claimant)
  await claimant.setViewportSize(mobile)
  await label(claimant, 'Search reports').fill('courtyard')
  await button(claimant, reportsTitle).waitFor()
  await label(claimant, 'Search reports').fill('unfindable')
  await claimant.getByRole('heading', { name: 'No reports found' }).waitFor()
  await label(claimant, 'Search reports').fill('')
  await button(claimant, reportsTitle).waitFor()
  await label(claimant, 'Report type').selectOption('found')
  await claimant.getByRole('heading', { name: 'No reports found' }).waitFor()
  await label(claimant, 'Report type').selectOption('lost')
  await button(claimant, reportsTitle).waitFor()
  await label(claimant, 'Category').selectOption('Clothing')
  await claimant.getByRole('heading', { name: 'No reports found' }).waitFor()
  await label(claimant, 'Category').selectOption('Books & Stationery')
  await button(claimant, reportsTitle).waitFor()
  await label(claimant, 'Campus area').selectOption('Central Library')
  await claimant.getByRole('heading', { name: 'No reports found' }).waitFor()
  await label(claimant, 'Campus area').selectOption('Science Block')
  await button(claimant, reportsTitle).click()
  const detail = claimant.getByRole('dialog')
  await button(detail, 'I found this').click()
  await label(detail, 'Distinguishing detail').fill('There is a tiny blue fish sticker inside the cover.')
  await label(detail, 'Suggested handoff location').fill('Central Library staffed desk')
  if (reviewScreenshots) {
    await mkdir(reviewDirectory, { recursive: true })
    await fitViewport(claimant)
    await claimant.screenshot({ path: reviewDirectory + 'mobile-claim.png', animations: 'disabled' })
  }
  await button(detail, 'Submit claim').click()
  await detail.getByText('There is a tiny blue fish sticker inside the cover.', { exact: true }).waitFor()
  await button(detail, 'Close dialog').click()
  await button(claimant, 'My claims').click()
  await button(claimant, reportsTitle).waitFor()

  await button(form, 'Save changes').click()
  await form.getByRole('alert').filter({ hasText: 'Resolve pending claims before editing this report.' }).waitFor()
  assert.equal(await form.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), 'An unsaved edit.')
  await button(form, 'View latest report').click()
  const ownerDetail = owner.getByRole('dialog')
  await ownerDetail.getByText('Resolve pending claims before editing this report.', { exact: true }).waitFor()
  assert.equal(await button(ownerDetail, 'Edit report').count(), 0)
  await fitViewport(owner)
  if (reviewScreenshots) await owner.screenshot({ path: reviewDirectory + 'desktop-pending-claim.png', animations: 'disabled' })
  await button(ownerDetail, 'Decline claim').click()
  await button(ownerDetail, 'Edit report').click()
  assert.equal(await form.getByRole('radio', { name: 'I lost an item' }).isDisabled(), true)
  assert.equal(await form.getByRole('radio', { name: 'I found an item' }).isDisabled(), true)
  await form.getByRole('textbox', { name: 'Description', exact: true }).fill('A notebook left near the courtyard steps.')
  await button(form, 'Save changes').click()
  await ownerDetail.getByText('A notebook left near the courtyard steps.', { exact: true }).waitFor()
  await button(ownerDetail, 'Close dialog').click()

  const observer = await openPage()
  await register(observer, 'Priya Test')
  await button(observer, reportsTitle).click()
  const publicDetail = observer.getByRole('dialog')
  await publicDetail.getByRole('heading', { name: reportsTitle }).waitFor()
  assert.equal(await publicDetail.getByText('There is a tiny blue fish sticker inside the cover.', { exact: true }).count(), 0)
  assert.equal(await publicDetail.getByText('Central Library staffed desk', { exact: true }).count(), 0)
  await button(publicDetail, 'I found this').click()
  await label(publicDetail, 'Distinguishing detail').fill('An initials stamp is inside the cover.')
  await label(publicDetail, 'Suggested handoff location').fill('Science Block staffed desk')
  await button(publicDetail, 'Submit claim').click()
  await publicDetail.getByText('An initials stamp is inside the cover.', { exact: true }).waitFor()
  assert.equal(await publicDetail.getByText('There is a tiny blue fish sticker inside the cover.', { exact: true }).count(), 0)

  await button(owner, 'My reports').click()
  await button(owner, reportsTitle).click()
  await ownerDetail.getByText('An initials stamp is inside the cover.', { exact: true }).waitFor()
  await button(ownerDetail, 'Accept claim').click()
  await ownerDetail.getByText(/^reserved$/i).first().waitFor()
  await button(ownerDetail, 'Confirm handoff').click()
  await ownerDetail.getByText(/^returned$/i).first().waitFor()
  await button(ownerDetail, 'Close dialog').click()
  await label(owner, 'Status').selectOption('open')
  await owner.getByRole('heading', { name: 'No reports found' }).waitFor()
  await label(owner, 'Status').selectOption('returned')
  await button(owner, reportsTitle).waitFor()
  await button(owner, 'Sign out').click()
  await button(owner, 'Sign in').waitFor()

  console.log('Stale edit, pending-claim controls, locked report type, claim privacy and completed handoff passed.')
}

async function publish(page, title, type, area) {
  await button(page, 'Report an item').click()
  const form = page.getByRole('dialog')
  await form.getByRole('radio', { name: type === 'lost' ? 'I lost an item' : 'I found an item' }).check()
  await label(form, 'Title').fill(title)
  await label(form, 'Category').selectOption('Books & Stationery')
  await label(form, 'Campus area').selectOption(area)
  await label(form, 'Description').fill('A book for the campus review.')
  await button(form, 'Publish report').click()
  await form.getByRole('heading', { name: title, exact: true }).waitFor()
  return form
}

async function checkUnicodeMatchesAndStaleClaim() {
  const owner = await openPage()
  await register(owner, 'Anika Test')
  const sourceTitle = '\u0915\u093f\u0924\u093e\u092c!'
  const candidateTitle = '\u0915\u093f\u0924\u093e\u092c, \u0915\u093f\u0924\u093e\u092c'
  const form = await publish(owner, sourceTitle, 'lost', 'Science Block')
  await button(form, 'Close dialog').click()
  await publish(owner, candidateTitle, 'found', 'Central Library')
  const match = form.getByRole('region', { name: 'Possible matches' })
  await button(match, sourceTitle).waitFor()
  await match.getByText('Shared title words: \u0915\u093f\u0924\u093e\u092c', { exact: true }).waitFor()
  await button(form, 'Close dialog').click()

  const claimant = await openPage(mobile)
  await register(claimant, 'Amir Test')
  await button(claimant, sourceTitle).click()
  const detail = claimant.getByRole('dialog')
  await button(detail, 'I found this').click()
  await label(detail, 'Distinguishing detail').fill('A handwritten note inside the cover.')
  await label(detail, 'Suggested handoff location').fill('Science Block staffed desk')

  await button(owner, sourceTitle).click()
  await button(form, 'Edit report').click()
  await form.getByRole('radio', { name: 'I found an item' }).check()
  await button(form, 'Save changes').click()
  await form.getByRole('heading', { name: sourceTitle, exact: true }).waitFor()
  await button(detail, 'Submit claim').click()
  await detail.getByRole('alert').filter({ hasText: /report type has changed/i }).waitFor()
  assert.equal(await label(detail, 'Distinguishing detail').inputValue(), 'A handwritten note inside the cover.')
  await button(detail, 'View latest report').click()
  await button(detail, 'This is mine').waitFor()
  assert.equal(await button(detail, 'I found this').count(), 0)
  console.log('Unicode match explanation and stale claim refresh passed in the browser.')
}

async function runBrowserChecks() {
  await runWorkflows()
  await checkUnicodeMatchesAndStaleClaim()
  assert.deepEqual(faults, [])
  console.log('Browser checks passed on desktop and mobile, with no unexpected browser errors.')
}

async function captureDemo() {
  const board = await openPage()
  await signIn(board, 'maya@campuslost.example', 'CampusDemo!28')
  await fitViewport(board)
  await mkdir(screenshotDirectory, { recursive: true })
  await board.locator('article').first().waitFor()
  const fixtures = await board.evaluate(async () => (await fetch('/api/reports')).json())
  assert.ok(fixtures.reports.length > 0)
  assert.ok(fixtures.reports.every(report => ['Maya Patel', 'Jordan Lee'].includes(report.owner.name)),
    'Screenshot capture requires a board containing only fictional demo accounts')
  await board.evaluate(() => document.fonts.ready)
  await board.mouse.move(0, 0)
  await board.screenshot({ path: screenshotDirectory + 'campus-board.png', animations: 'disabled' })

  const phone = await openPage(mobile)
  await signIn(phone, 'jordan@campuslost.example', 'CampusDemo!28')
  await phone.locator('article').first().waitFor()
  await phone.evaluate(() => document.fonts.ready)
  await fitViewport(phone)
  await phone.screenshot({ path: screenshotDirectory + 'campus-mobile.png', animations: 'disabled' })
  await button(board, 'Black wireless headphones').click()
  const matches = board.getByRole('region', { name: 'Possible matches' })
  await button(matches, 'Wireless headphones in a black case').waitFor()
  await board.screenshot({ path: screenshotDirectory + 'campus-matches.png', animations: 'disabled' })
  assert.deepEqual(faults, [])
  console.log('Captured the seeded board at 1440×1120 and 390×900 CSS pixels.')
}

try {
  if (!demo) {
    mongo = await MongoMemoryServer.create({ instance: { dbName: 'campuslost' } })
    await mongoose.connect(mongo.getUri('campuslost'))
    api = createApp().listen(0, '127.0.0.1')
    await once(api, 'listening')
    vite = await createServer({
      configFile: false,
      root,
      server: { host: '127.0.0.1', port: 0, proxy: { '^/api/': { target: 'http://127.0.0.1:' + api.address().port, changeOrigin: false } } }
    })
    await vite.listen()
    url = 'http://127.0.0.1:' + vite.httpServer.address().port
  }
  browser = await chromium.launch({ channel: locallyInstalledBrowser === 'chromium' ? undefined : locallyInstalledBrowser })
  if (demo) await captureDemo()
  else await runBrowserChecks()
} catch (error) {
  if (faults.length) console.error('Browser errors:', faults)
  throw error
} finally {
  await browser?.close()
  await vite?.close()
  if (api) await new Promise((resolve, reject) => api.close(error => error ? reject(error) : resolve()))
  await mongoose.disconnect()
  await mongo?.stop()
}
