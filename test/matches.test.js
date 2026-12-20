import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rankMatches } from '../server/matches.js'

const source = {
  id: 'source',
  title: 'Wireless, BLACK black headphones',
  type: 'lost',
  category: 'Electronics',
  area: 'Central Library',
  status: 'open',
}

function candidate(id, fields = {}) {
  return { ...source, id, type: 'found', ...fields }
}

test('ranking counts distinct shared title words and reports why a match appears', () => {
  const exact = candidate('exact', { title: 'BLACK black headphones (wireless)' })
  const wording = candidate('wording', { title: 'wireless speaker', area: 'Science Block' })
  const area = candidate('area', { title: 'Laptop charger' })

  assert.deepEqual(rankMatches(source, [area, wording, exact]), [
    { report: exact, score: 7, reasons: [
      'Shared title words: black, headphones, wireless',
      'Same campus area: Central Library',
    ] },
    { report: wording, score: 2, reasons: ['Shared title words: wireless'] },
    { report: area, score: 1, reasons: ['Same campus area: Central Library'] },
  ])
})

test('ranking excludes closed, same-type, different-category and unrelated reports', () => {
  const candidates = [
    candidate('reserved', { status: 'reserved' }),
    candidate('returned', { status: 'returned' }),
    candidate('wrong-type', { type: 'lost' }),
    candidate('wrong-category', { category: 'Accessories' }),
    candidate('no-evidence', { title: 'Laptop charger', area: 'Science Block' }),
  ]
  assert.deepEqual(rankMatches(source, candidates), [])
  assert.deepEqual(rankMatches({ ...source, status: 'returned' }, [candidate('open')]), [])
})

test('ranking breaks score ties by newest report and then ID, capped at five', () => {
  const oldest = candidate('0', { createdAt: '2026-01-01' })
  const newer = ['g', 'f', 'e', 'd', 'c', 'b', 'a'].map(id => candidate(id, { createdAt: '2026-01-02' }))
  assert.deepEqual(rankMatches(source, [oldest, ...newer]).map(result => result.report.id),
    ['a', 'b', 'c', 'd', 'e'])
})
