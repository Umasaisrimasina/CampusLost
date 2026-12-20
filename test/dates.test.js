import assert from 'node:assert/strict'
import { test } from 'node:test'
import { campusToday } from '../shared/constants.js'
import { reportDate } from '../server/validation.js'

test('report dates use the campus calendar on both sides of midnight in India', () => {
  const before = new Date('2026-12-19T18:29:59Z')
  const after = new Date('2026-12-19T18:30:00Z')
  assert.equal(campusToday(before), '2026-12-19')
  assert.equal(campusToday(after), '2026-12-20')
  assert.throws(() => reportDate('2026-12-20', before), /cannot be in the future/)
  assert.equal(reportDate('2026-12-20', after), '2026-12-20')
})

test('report dates reject invalid calendar dates and allow a valid leap day', () => {
  const now = new Date('2026-12-20T12:00:00Z')
  for (const value of ['2025-02-29', '2026-04-31', '2026-2-02', '0000-01-01']) {
    assert.throws(() => reportDate(value, now), /valid report date/)
  }
  assert.equal(reportDate('2024-02-29', now), '2024-02-29')
})
