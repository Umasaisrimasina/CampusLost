import mongoose from 'mongoose'
import { AREAS, CATEGORIES, STATUSES, TYPES } from '../shared/constants.js'

const { Schema, model } = mongoose

const userSchema = new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false }
}, { timestamps: true })

const studentSchema = new Schema({
  id: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true }
}, { _id: false, id: false })

const claimSchema = new Schema({
  claimant: { type: studentSchema, required: true },
  proof: { type: String, required: true },
  handoff: { type: String, required: true },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'declined', 'cancelled', 'completed'],
    default: 'pending'
  },
  createdAt: { type: Date, default: Date.now }
})

const reportSchema = new Schema({
  owner: { type: studentSchema, required: true },
  type: { type: String, enum: TYPES, required: true },
  title: { type: String, required: true },
  category: { type: String, enum: CATEGORIES, required: true },
  description: { type: String, required: true },
  area: { type: String, enum: AREAS, required: true },
  date: { type: String, required: true },
  status: { type: String, enum: STATUSES, default: 'open' },
  claims: { type: [claimSchema], default: [], select: false }
}, { timestamps: true })

reportSchema.index({ createdAt: -1, _id: -1 })
reportSchema.index({ 'owner.id': 1, createdAt: -1 })
reportSchema.index({ 'claims.claimant.id': 1, createdAt: -1 })

const sessionSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true },
  digest: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, expires: 0 }
})

export const User = model('User', userSchema)
export const Report = model('Report', reportSchema)
export const Session = model('Session', sessionSchema)
