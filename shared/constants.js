export const TYPES = ['lost', 'found']
export const STATUSES = ['open', 'reserved', 'returned']

export const CATEGORIES = [
  'Electronics', 'Accessories', 'Bags', 'Books & Stationery', 'ID & Keys', 'Clothing', 'Other',
]

export const AREAS = [
  'Central Library', 'Student Center', 'Sports Complex', 'Science Block',
  'Main Quadrangle', 'Campus Residences', 'Other Campus Area',
]

const campusCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function campusToday(now = new Date()) {
  const parts = Object.fromEntries(campusCalendar.formatToParts(now).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}
