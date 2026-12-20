import dotenv from 'dotenv'
import mongoose from 'mongoose'
import { createApp } from './app.js'
import { Report, Session, User } from './models.js'

dotenv.config({ quiet: true })

const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27018/campuslost'
const port = 4010

try {
  await mongoose.connect(uri, {
    dbName: 'campuslost',
    serverSelectionTimeoutMS: 5000,
    autoIndex: true
  })
  await Promise.all([Report.init(), Session.init(), User.init()])
  const server = createApp({
    secureCookies: process.env.SECURE_COOKIES === 'true',
    serveClient: process.argv.includes('--serve-client')
  }).listen(port, '127.0.0.1', () => console.log(`CampusLost API at http://localhost:${port}`))

  server.on('error', async error => {
    console.error(`Could not listen on port ${port}: ${error.code ?? error.name}`)
    await mongoose.disconnect()
    process.exitCode = 1
  })
} catch (error) {
  console.error(`Could not connect to campuslost MongoDB: ${error.code ?? error.name}. Check MongoDB and .env.`)
  await mongoose.disconnect()
  process.exitCode = 1
}
