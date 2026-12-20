import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { Router } from 'express'
import { Session, User } from './models.js'
import { expectFields, fail, requiredText } from './validation.js'

const deriveKey = promisify(scrypt)
const scryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
const sessionAge = 7 * 24 * 60 * 60 * 1000
const csrfCookie = 'campuslost_csrf'
const sessionCookie = 'campuslost_session'
const noncePattern = /^[a-f0-9]{64}$/
const fallbackHash = `${'0'.repeat(32)}:${'0'.repeat(128)}`

function nonce() {
  return randomBytes(32).toString('hex')
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex')
}

function readNonce(req, name) {
  const match = req.headers.cookie?.split(';').find(part => part.trim().startsWith(`${name}=`))
  const value = match?.trim().slice(name.length + 1)
  return noncePattern.test(value ?? '') ? value : null
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const key = await deriveKey(password, salt, 64, scryptOptions)
  return `${salt}:${key.toString('hex')}`
}

async function checkPassword(password, hash) {
  const [salt, key] = hash.split(':')
  const expected = Buffer.from(key, 'hex')
  const actual = await deriveKey(password, salt, 64, scryptOptions)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function studentResponse(student) {
  return { id: String(student._id ?? student.id), name: student.name }
}

export function requireCsrf(req, res, next) {
  const origin = req.get('Origin')
  const protocol = req.app.get('secure cookies') ? 'https' : req.protocol
  const expectedOrigin = protocol + '://' + req.get('Host')
  if (origin !== undefined && origin.toLowerCase() !== expectedOrigin.toLowerCase()) {
    fail(403, 'This request must come from the CampusLost page.')
  }
  const cookie = readNonce(req, csrfCookie)
  const header = req.get('X-CSRF-Token')
  if (!cookie || !noncePattern.test(header ?? '') ||
      !timingSafeEqual(Buffer.from(cookie), Buffer.from(header))) {
    fail(403, 'Refresh the page and try again. The request verification token is missing or invalid.')
  }
  next()
}

async function attachUser(req, now) {
  const token = readNonce(req, sessionCookie)
  if (!token) return
  const session = await Session.findOne({
    digest: digest(token),
    expiresAt: { $gt: new Date(now()) }
  }).select('userId').lean()
  if (session) req.user = await User.findById(session.userId).select('name').lean()
}

export function requireUser(now) {
  return async (req, res, next) => {
    await attachUser(req, now)
    if (!req.user) fail(401, 'Sign in to continue.')
    next()
  }
}

function limitLogins(now, { attempts = 10, windowMs = 60_000 } = {}) {
  const counters = new Map()
  const maxAddresses = 1024
  let resetAt = 0

  return (req, res, next) => {
    const time = now()
    if (time >= resetAt) {
      counters.clear()
      resetAt = time + windowMs
    }
    // Use the direct peer. Forwarded addresses are not trusted by this app.
    const address = req.socket.remoteAddress
    const count = counters.get(address)
    if (count >= attempts || (count === undefined && counters.size >= maxAddresses)) {
      res.set('Retry-After', String(Math.ceil((resetAt - time) / 1000)))
      fail(429, 'Too many sign-in attempts. Please try again shortly.')
    }
    counters.set(address, (count ?? 0) + 1)
    next()
  }
}

export function authRoutes(secureCookies, now, loginRateLimit) {
  const router = Router()
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/' }

  function sessionResponse(req, res, user, status = 200, rotate = false) {
    const csrfToken = (!rotate && readNonce(req, csrfCookie)) || nonce()
    res.cookie(csrfCookie, csrfToken, { ...cookieOptions, maxAge: sessionAge })
    res.status(status).json({ user: user ? studentResponse(user) : null, csrfToken })
  }

  async function clearSession(req) {
    const token = readNonce(req, sessionCookie)
    if (token) await Session.deleteOne({ digest: digest(token) })
  }

  async function signIn(req, res, user, status) {
    await clearSession(req)
    const token = nonce()
    await Session.create({
      digest: digest(token),
      userId: user._id,
      expiresAt: new Date(now() + sessionAge)
    })
    res.cookie(sessionCookie, token, { ...cookieOptions, maxAge: sessionAge })
    sessionResponse(req, res, user, status, true)
  }

  function credentials(body, registration) {
    expectFields(body, registration ? ['name', 'email', 'password'] : ['email', 'password'])
    const email = requiredText(body.email, 'Email', 254).toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address.')
    const { password } = body
    if (typeof password !== 'string' || !password.trim() || password.length < 8 || password.length > 128) {
      fail(400, 'Password must be between 8 and 128 characters.')
    }
    return { email, password }
  }

  router.get('/session', async (req, res) => {
    await attachUser(req, now)
    sessionResponse(req, res, req.user)
  })

  router.post('/register', requireCsrf, async (req, res) => {
    const { email, password } = credentials(req.body, true)
    const name = requiredText(req.body.name, 'Name', 60)
    try {
      const user = await User.create({ name, email, passwordHash: await hashPassword(password) })
      await signIn(req, res, user, 201)
    } catch (error) {
      if (error.code === 11000) fail(409, 'An account already uses that email address.')
      throw error
    }
  })

  router.post('/login', requireCsrf, limitLogins(now, loginRateLimit), async (req, res) => {
    const { email, password } = credentials(req.body, false)
    const user = await User.findOne({ email }).select('name +passwordHash').lean()
    const valid = await checkPassword(password, user?.passwordHash ?? fallbackHash)
    if (!user || !valid) fail(401, 'Email or password is incorrect.')
    await signIn(req, res, user, 200)
  })

  router.post('/logout', requireCsrf, async (req, res) => {
    expectFields(req.body ?? {}, [])
    await clearSession(req)
    res.clearCookie(sessionCookie, cookieOptions)
    sessionResponse(req, res, null, 200, true)
  })

  return router
}
