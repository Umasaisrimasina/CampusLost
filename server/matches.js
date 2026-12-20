const ignoredWords = new Set(['and', 'at', 'for', 'in', 'of', 'on', 'the', 'to', 'with'])
const opposite = { lost: 'found', found: 'lost' }

function titleWords(title) {
  const words = title.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? []
  return new Set(words.filter(word => word.length > 1 && !ignoredWords.has(word)))
}

export function rankMatches(source, candidates) {
  if (source.status !== 'open') return []
  const sourceWords = titleWords(source.title)
  const matches = []

  for (const report of candidates) {
    if (report.status !== 'open' || report.type !== opposite[source.type] || report.category !== source.category) {
      continue
    }
    const shared = [...titleWords(report.title)].filter(word => sourceWords.has(word)).sort()
    const sameArea = report.area === source.area
    const score = shared.length * 2 + Number(sameArea)
    if (!score) continue

    const reasons = []
    if (shared.length) reasons.push(`Shared title words: ${shared.join(', ')}`)
    if (sameArea) reasons.push(`Same campus area: ${report.area}`)
    matches.push({ report, reasons, score })
  }

  return matches.sort((a, b) =>
    b.score - a.score ||
    new Date(b.report.createdAt ?? 0) - new Date(a.report.createdAt ?? 0) ||
    String(a.report._id ?? a.report.id).localeCompare(String(b.report._id ?? b.report.id)),
  ).slice(0, 5)
}
