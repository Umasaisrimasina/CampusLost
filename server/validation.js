import { AREAS, CATEGORIES, STATUSES, TYPES, campusToday } from '../shared/constants.js'

export function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

export function expectFields(body, fields) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    fail(400, 'Send a JSON object.')
  }
  if (Object.keys(body).some(key => !fields.includes(key))) {
    fail(400, 'The request contains an unexpected field.')
  }
}

export function requiredText(value, label, max, min = 1) {
  if (typeof value !== 'string' || !value.trim()) {
    fail(400, `${label} is required.`)
  }
  const trimmed = value.trim()
  if (trimmed.length > max || trimmed.length < min) {
    fail(400, `${label} must be between ${min} and ${max} characters.`)
  }
  return trimmed
}

export function option(value, options, label) {
  if (!options.includes(value)) fail(400, `Select a valid ${label}.`)
  return value
}

export function reportDate(value, now = new Date()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    fail(400, 'Enter a valid report date.')
  }
  const parsed = new Date(value)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    fail(400, 'Enter a valid report date.')
  }
  if (value > campusToday(now)) fail(400, 'The report date cannot be in the future.')
  return value
}

export function reportInput(body, partial = false) {
  const validators = {
    type: value => option(value, TYPES, 'report type'),
    title: value => requiredText(value, 'Title', 80),
    category: value => option(value, CATEGORIES, 'category'),
    description: value => requiredText(value, 'Description', 600),
    area: value => option(value, AREAS, 'campus area'),
    date: reportDate
  }

  expectFields(body, Object.keys(validators))
  const fields = partial ? Object.keys(body) : Object.keys(validators)
  if (!fields.length) fail(400, 'Provide at least one report field to update.')
  return Object.fromEntries(fields.map(field => [field, validators[field](body[field])]))
}

export function boardFilter(query, userId) {
  expectFields(query, ['q', 'type', 'category', 'area', 'status', 'view'])
  const options = { type: TYPES, category: CATEGORIES, area: AREAS, status: STATUSES }
  const filter = {}
  for (const [key, values] of Object.entries(options)) {
    if (query[key] !== undefined && query[key] !== '') filter[key] = option(query[key], values, key)
  }

  if (query.view !== undefined && query.view !== '') {
    const view = option(query.view, ['mine', 'claims'], 'board view')
    const ownerPath = view === 'mine' ? 'owner.id' : 'claims.claimant.id'
    filter[ownerPath] = userId
  }

  if (query.q !== undefined) {
    if (typeof query.q !== 'string' || query.q.length > 100) {
      fail(400, 'Search can contain up to 100 characters.')
    }
    const phrase = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (phrase) {
      const search = { $regex: phrase, $options: 'i' }
      filter.$or = [{ title: search }, { description: search }]
    }
  }
  return filter
}
