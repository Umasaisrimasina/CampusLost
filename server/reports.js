import mongoose from 'mongoose'
import { Router } from 'express'
import { TYPES } from '../shared/constants.js'
import { requireCsrf, studentResponse } from './auth.js'
import { Report } from './models.js'
import { rankMatches } from './matches.js'
import { boardFilter, expectFields, fail, option, reportInput, requiredText } from './validation.js'

const maxClaims = 50
const activeClaimStatuses = ['pending', 'accepted']
const publicFields = '_id owner type title category description area date status createdAt'

export const reportsRouter = Router()

export function publicReport(report) {
  return {
    id: String(report._id),
    owner: studentResponse(report.owner),
    type: report.type,
    title: report.title,
    category: report.category,
    description: report.description,
    area: report.area,
    date: report.date,
    status: report.status,
    createdAt: report.createdAt
  }
}

function claimResponse(claim) {
  return {
    id: String(claim._id),
    claimant: studentResponse(claim.claimant),
    proof: claim.proof,
    handoff: claim.handoff,
    status: claim.status,
    createdAt: claim.createdAt
  }
}

function isOwner(report, userId) {
  return report.owner.id.equals(userId)
}

function detailReport(report, userId) {
  const owner = isOwner(report, userId)
  const visible = report.claims.filter(claim => owner || claim.claimant.id.equals(userId))
  return { ...publicReport(report), claims: visible.map(claimResponse) }
}

function findReport(id) {
  return Report.findById(id).select('+claims').lean()
}

async function checkOwner(reportId, userId, editFields) {
  const report = await Report.findById(reportId)
    .select(editFields ? 'owner status type +claims' : 'owner').lean()
  if (!report) fail(404, 'Report not found.')
  if (!isOwner(report, userId)) fail(403, 'Only the report owner can do that.')
  if (editFields && report.status === 'open') {
    if (report.claims.some(claim => claim.status === 'pending')) {
      fail(409, 'Resolve pending claims before editing this report.')
    }
    if (editFields.type && editFields.type !== report.type && report.claims.length) {
      fail(409, 'The report type cannot change after a claim has been submitted.')
    }
  }
  fail(409, 'The report or claim has changed. Refresh and try again.')
}

function sendReport(res, report, userId, status = 200) {
  res.status(status).json({ report: detailReport(report, userId) })
}

function validateId(req, res, next, id) {
  if (!mongoose.isObjectIdOrHexString(id)) fail(400, 'Invalid report or claim ID.')
  next()
}

reportsRouter.param('id', validateId)
reportsRouter.param('claimId', validateId)

reportsRouter.get('/', async (req, res) => {
  const reports = await Report.find(boardFilter(req.query, req.user._id))
    .select(publicFields).sort({ createdAt: -1, _id: -1 }).lean()
  res.json({ reports: reports.map(publicReport) })
})

reportsRouter.post('/', requireCsrf, async (req, res) => {
  const fields = reportInput(req.body)
  const report = await Report.create({ ...fields, owner: studentResponse(req.user) })
  sendReport(res, report, req.user._id, 201)
})

reportsRouter.get('/:id', async (req, res) => {
  const report = await findReport(req.params.id)
  if (!report) fail(404, 'Report not found.')
  sendReport(res, report, req.user._id)
})

reportsRouter.get('/:id/matches', async (req, res) => {
  const source = await Report.findById(req.params.id).select(publicFields).lean()
  if (!source) fail(404, 'Report not found.')
  if (source.status !== 'open') return res.json({ matches: [] })

  const candidates = await Report.find({
    type: source.type === 'lost' ? 'found' : 'lost',
    category: source.category,
    status: 'open'
  }).select(publicFields).lean()
  const matches = rankMatches(source, candidates).map(({ report, reasons, score }) => ({
    report: publicReport(report),
    reasons,
    score
  }))
  res.json({ matches })
})

reportsRouter.patch('/:id', requireCsrf, async (req, res) => {
  const { id } = req.params
  const userId = req.user._id
  const fields = reportInput(req.body, true)
  const filter = { _id: id, 'owner.id': userId, status: 'open', 'claims.status': { $ne: 'pending' } }
  if (fields.type) {
    // An unchanged type is valid even when completed claim history remains.
    filter.$or = [{ type: fields.type }, { 'claims.0': { $exists: false } }]
  }
  const report = await Report.findOneAndUpdate(
    filter,
    { $set: fields },
    { returnDocument: 'after', runValidators: true }
  ).select('+claims').lean()
  if (!report) await checkOwner(id, userId, fields)
  sendReport(res, report, userId)
})

reportsRouter.delete('/:id', requireCsrf, async (req, res) => {
  const { id } = req.params
  const userId = req.user._id
  const result = await Report.deleteOne({ _id: id, 'owner.id': userId, status: 'open' })
  if (!result.deletedCount) await checkOwner(id, userId)
  res.status(204).end()
})

reportsRouter.post('/:id/claims', requireCsrf, async (req, res) => {
  expectFields(req.body, ['proof', 'handoff', 'observedType'])
  const proof = requiredText(req.body.proof, 'Distinguishing detail', 600)
  const handoff = requiredText(req.body.handoff, 'Suggested handoff location', 120)
  const observedType = option(req.body.observedType, TYPES, 'report type observed before claiming')
  const { id } = req.params
  const userId = req.user._id
  const activeClaim = { 'claimant.id': userId, status: { $in: activeClaimStatuses } }
  const report = await Report.findOneAndUpdate(
    {
      _id: id,
      status: 'open',
      type: observedType,
      'owner.id': { $ne: userId },
      claims: { $not: { $elemMatch: activeClaim } },
      [`claims.${maxClaims - 1}`]: { $exists: false }
    },
    { $push: { claims: { claimant: studentResponse(req.user), proof, handoff } } },
    { returnDocument: 'after', runValidators: true }
  ).select('+claims').lean()
  if (!report) {
    const current = await findReport(id)
    if (!current) fail(404, 'Report not found.')
    if (isOwner(current, userId)) fail(403, 'You cannot claim your own report.')
    if (current.status !== 'open') fail(409, 'This report is no longer open for claims.')
    if (current.type !== observedType) {
      fail(409, 'The report type has changed. Reopen the report before submitting a claim.')
    }
    if (current.claims.some(claim => claim.claimant.id.equals(userId) && activeClaimStatuses.includes(claim.status))) {
      fail(409, 'You already have an active claim on this report.')
    }
    if (current.claims.length >= maxClaims) fail(409, 'This report has reached its claim limit.')
    fail(409, 'The report has changed. Refresh and try again.')
  }
  sendReport(res, report, userId, 201)
})

reportsRouter.patch('/:id/claims/:claimId', requireCsrf, async (req, res) => {
  expectFields(req.body, ['action'])
  const action = option(req.body.action, ['accept', 'decline'], 'claim action')
  const { id, claimId } = req.params
  const userId = req.user._id
  const accepting = action === 'accept'
  const changes = accepting
    ? { status: 'reserved', 'claims.$.status': 'accepted' }
    : { 'claims.$.status': 'declined' }
  // Matching the pending claim and open report in one write makes acceptance exclusive.
  const report = await Report.findOneAndUpdate(
    {
      _id: id,
      'owner.id': userId,
      status: 'open',
      claims: { $elemMatch: { _id: claimId, status: 'pending' } }
    },
    { $set: changes },
    { returnDocument: 'after', runValidators: true }
  ).select('+claims').lean()
  if (!report) await checkOwner(id, userId)
  sendReport(res, report, userId)
})

reportsRouter.patch('/:id/status', requireCsrf, async (req, res) => {
  expectFields(req.body, ['action', 'claimId'])
  const action = option(req.body.action, ['return', 'reopen'], 'report action')
  const { claimId } = req.body
  if (!mongoose.isObjectIdOrHexString(claimId)) fail(400, 'A valid accepted claim ID is required.')
  const winnerId = new mongoose.Types.ObjectId(claimId)
  const { id } = req.params
  const userId = req.user._id
  const returning = action === 'return'
  const changes = returning
    ? { status: 'returned', 'claims.$[winner].status': 'completed', 'claims.$[pending].status': 'cancelled' }
    : { status: 'open', 'claims.$[winner].status': 'cancelled' }
  const arrayFilters = [{ 'winner._id': winnerId, 'winner.status': 'accepted' }]
  if (returning) arrayFilters.push({ 'pending.status': 'pending' })
  // Identify the accepted claim so a stale tab cannot complete a later reservation.
  const report = await Report.findOneAndUpdate(
    {
      _id: id,
      'owner.id': userId,
      status: 'reserved',
      claims: { $elemMatch: { _id: winnerId, status: 'accepted' } }
    },
    { $set: changes },
    { returnDocument: 'after', runValidators: true, arrayFilters }
  ).select('+claims').lean()
  if (!report) await checkOwner(id, userId)
  sendReport(res, report, userId)
})
