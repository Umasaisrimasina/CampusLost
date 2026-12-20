import dotenv from 'dotenv'
import mongoose from 'mongoose'
import { campusToday } from '../shared/constants.js'
import { hashPassword } from './auth.js'
import { Report, User } from './models.js'

dotenv.config({ quiet: true })

const password = 'CampusDemo!28'
const students = [
  { name: 'Maya Patel', email: 'maya@campuslost.example' },
  { name: 'Jordan Lee', email: 'jordan@campuslost.example' },
]

const fixtures = [
  [1, 'found', 'Black wireless headphones', 'Electronics', 'Central Library', 0,
    'Found on the second-floor study tables after the library closed. Left them with the front desk.'],
  [0, 'lost', 'Canvas tote bag', 'Bags', 'Student Center', 0,
    'A cream canvas tote left near the café seating after a study group.'],
  [1, 'found', 'Set of keys on a blue lanyard', 'ID & Keys', 'Sports Complex', 1,
    'Found in the bleachers beside Court 2 after evening practice.'],
  [0, 'lost', 'Wireless headphones in a black case', 'Electronics', 'Central Library', 1,
    'Last seen near the group study rooms on the second floor.'],
  [1, 'found', 'Green spiral notebook', 'Books & Stationery', 'Science Block', 2,
    'Picked up outside a ground-floor lecture room after the afternoon class.'],
  [0, 'lost', 'Silver water bottle', 'Accessories', 'Main Quadrangle', 2,
    'May have been left on a bench along the main walkway.'],
  [1, 'found', 'Grey zip-up hoodie', 'Clothing', 'Campus Residences', 3,
    'Left on a chair in the common room near the noticeboard.'],
  [0, 'lost', 'Student ID in a clear sleeve', 'ID & Keys', 'Student Center', 3,
    'Last had it around the café. The sleeve is clear and clips to a lanyard.'],
  [1, 'found', 'Blue umbrella', 'Accessories', 'Student Center', 4,
    'Found near the east entrance umbrella stand. The owner has collected it.', 'returned'],
]

function daysAgo(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000)
}

async function seed() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27018/campuslost', {
    dbName: 'campuslost',
    serverSelectionTimeoutMS: 5000,
  })
  await Promise.all([User.init(), Report.init()])

  const passwordHash = await hashPassword(password)
  const accounts = await Promise.all(students.map(student => User.findOneAndUpdate(
    { email: student.email }, { $setOnInsert: { ...student, passwordHash } },
    { upsert: true, returnDocument: 'after', timestamps: false },
  ).lean()))

  await Report.bulkWrite(fixtures.map((fixture, index) => {
    const [student, type, title, category, area, age, description, status = 'open'] = fixture
    const owner = { id: accounts[student]._id, name: accounts[student].name }
    const createdAt = new Date(Date.now() - (index + 1) * 60 * 60 * 1000)
    // A fixed ID per fixture keeps repeated seeding from overwriting changed reports.
    const filterId = new mongoose.Types.ObjectId((70001 + index).toString(16).padStart(24, '0'))
    const claims = status === 'returned' ? [{
      claimant: { id: accounts[0]._id, name: accounts[0].name },
      proof: 'There is a short initials tag sewn inside the strap.',
      handoff: 'Student Center information desk',
      status: 'completed',
      createdAt,
    }] : []
    return {
      updateOne: {
        filter: { _id: filterId },
        update: { $setOnInsert: {
          owner, type, title, category, area, description, status, claims,
          date: campusToday(daysAgo(age)), createdAt, updatedAt: createdAt,
        } },
        upsert: true,
        timestamps: false,
      },
    }
  }))

  console.log('Demo records are ready in campuslost.')
  console.log(`${students.map(student => student.email).join(' / ')} · Password: ${password}`)
}

try {
  await seed()
} catch (error) {
  console.error(`Could not seed campuslost (${error.code ?? error.name}). Check MongoDB and .env.`)
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
