import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import mongoose from 'mongoose'
import { authRoutes, requireUser } from './auth.js'
import { reportsRouter } from './reports.js'

const clientDirectory = fileURLToPath(new URL('../client/dist/', import.meta.url))
const clientEntry = fileURLToPath(new URL('../client/dist/index.html', import.meta.url))

export function createApp({ secureCookies = false, serveClient = false, now = Date.now, loginRateLimit } = {}) {
  const app = express()
  app.disable('x-powered-by')
  app.set('secure cookies', secureCookies)
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  app.use('/api', express.json({ limit: '16kb' }))
  app.get('/api/health', (req, res) => {
    const connected = mongoose.connection.readyState === 1
    res.status(connected ? 200 : 503).json({ connected })
  })
  app.use('/api/auth', authRoutes(secureCookies, now, loginRateLimit))
  app.use('/api/reports', requireUser(now), reportsRouter)
  app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found.' }))

  if (serveClient && existsSync(clientEntry)) {
    app.use(express.static(clientDirectory))
  }

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Send valid JSON.' })
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: 'The request is too large.' })
    }
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ error: error.message })
    }
    const unavailable = mongoose.connection.readyState !== 1
    console.error('API request failed', { method: req.method, name: error.name, code: error.code })
    const message = unavailable ? 'The database is unavailable. Try again shortly.' : 'Something went wrong. Try again.'
    return res.status(unavailable ? 503 : 500).json({ error: message })
  })
  return app
}
