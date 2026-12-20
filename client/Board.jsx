import React from 'react'
import {
  ArrowUpRight, Backpack, BookOpen, CalendarDays, CircleHelp, ClipboardList, Glasses,
  HandHeart, KeyRound, LayoutGrid, LocateFixed, MapPin, Plus, Search, Shirt,
  SlidersHorizontal, Smartphone, Sparkles, X,
} from 'lucide-react'
import { AREAS, CATEGORIES } from '../shared/constants.js'
import { ErrorMessage } from './Forms.jsx'

const icons = {
  Electronics: Smartphone, Accessories: Glasses, Bags: Backpack,
  'Books & Stationery': BookOpen, 'ID & Keys': KeyRound, Clothing: Shirt,
}

export const boardViews = [
  { value: '', name: 'Campus board', icon: LayoutGrid },
  { value: 'mine', name: 'My reports', icon: ClipboardList },
  { value: 'claims', name: 'My claims', icon: HandHeart },
]

export function Brand() {
  return <span className="brand"><span className="brand-mark"><LocateFixed size={22} strokeWidth={2.6} /></span>Campus<span>Lost</span></span>
}

export function Hero({ authenticated, openForm }) {
  return (
    <section className="hero" aria-labelledby="hero-heading">
      <div className="hero-copy">
        <p className="eyebrow"><span className="online-dot" /> THE CAMPUS LOST &amp; FOUND</p>
        <h1 id="hero-heading">Lost something?<br /><em>Let’s find it.</em></h1>
        <p>Report lost and found items, connect privately,<br className="desktop-break" /> and get belongings back to the right people.</p>
        {authenticated && <button className="button primary hero-button" onClick={openForm}><Plus size={18} /> Report an item</button>}
      </div>
      <div className="hero-art" aria-hidden="true">
        <div className="orbit orbit-outer" /><div className="orbit orbit-inner" />
        <div className="orbit-dot orbit-dot-one" /><div className="orbit-dot orbit-dot-two" />
        <Sparkles className="art-spark art-spark-one" size={28} strokeWidth={1.5} />
        <Sparkles className="art-spark art-spark-two" size={19} strokeWidth={1.5} />
        <div className="art-card art-card-keys"><KeyRound size={39} strokeWidth={1.5} /></div>
        <div className="art-card art-card-bag"><Backpack size={73} strokeWidth={1.25} /></div>
        <div className="art-card art-card-pin"><MapPin size={42} strokeWidth={1.55} /></div>
      </div>
    </section>
  )
}

export function Badge({ value }) {
  return <span className={'badge badge-' + value}>{value}</span>
}

export function formatDate(value) {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(value + 'T00:00:00Z'))
}

function ReportCard({ report, open }) {
  const Icon = icons[report.category] || CircleHelp
  return (
    <article className="report-card">
      <div className="card-top">
        <span className={'category-icon category-' + report.type}><Icon size={22} strokeWidth={1.75} /></span>
        <div className="badges"><Badge value={report.type} /><Badge value={report.status} /></div>
      </div>
      <p className="report-category">{report.category}</p>
      <h3><button className="card-title" onClick={() => open(report.id)}>{report.title}<ArrowUpRight size={17} /></button></h3>
      <p className="report-preview">{report.description}</p>
      <dl className="card-meta">
        <div><dt className="sr-only">Campus area</dt><dd><MapPin size={15} />{report.area}</dd></div>
        <div><dt className="sr-only">Date</dt><dd><CalendarDays size={15} />{formatDate(report.date)}</dd></div>
      </dl>
    </article>
  )
}

export const initialFilters = { q: '', type: '', category: '', area: '', status: '' }

const selections = [
  ['type', 'Report type', 'All types', [['lost', 'Lost'], ['found', 'Found']]],
  ['category', 'Category', 'All categories', CATEGORIES.map(value => [value, value])],
  ['area', 'Campus area', 'All areas', AREAS.map(value => [value, value])],
  ['status', 'Status', 'All statuses', [['open', 'Open'], ['reserved', 'Reserved'], ['returned', 'Returned']]],
]

function Filters({ filters, change, clear }) {
  const active = Object.values(filters).some(Boolean)
  return (
    <div className="filters">
      <label className="search"><Search size={19} aria-hidden="true" /><span className="sr-only">Search reports</span>
        <input type="search" value={filters.q} maxLength={100} onChange={event => change('q', event.target.value)}
          placeholder="Search campus reports…" />
      </label>
      <div className="filter-selects">
        <SlidersHorizontal size={17} className="filter-icon" aria-hidden="true" />
        {selections.map(([key, title, all, options]) => (
          <label key={key}><span className="sr-only">{title}</span>
            <select aria-label={title} value={filters[key]} onChange={event => change(key, event.target.value)}>
              <option value="">{all}</option>
              {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        ))}
      </div>
      {active && <button className="text-button clear-filters" onClick={clear}><X size={15} /> Clear filters</button>}
    </div>
  )
}

export function Board({ filters, changeFilter, clearFilters, data, retry, view, open, openForm }) {
  const { reports, loading, error } = data
  const filtered = Object.values(filters).some(Boolean)
  const heading = view ? boardViews.find(item => item.value === view).name : 'Recent reports'
  let empty = 'New lost and found reports will appear here.'
  if (view === 'mine') empty = 'Reports you publish will appear here.'
  if (view === 'claims') empty = 'Reports you send a claim on will appear here.'
  return (
    <section className="board" aria-labelledby="board-heading">
      <div className={view ? 'board-heading personal-heading' : 'board-heading'}>
        {view ? <h1 id="board-heading">{heading}</h1> : <h2 id="board-heading">{heading}</h2>}
        {view === 'mine' ? <button className="button primary" onClick={openForm}><Plus size={18} /> Report an item</button> :
          !loading && !error && <span>{reports.length} {reports.length === 1 ? 'report' : 'reports'}</span>}
      </div>
      <Filters filters={filters} change={changeFilter} clear={clearFilters} />
      {loading ? <p className="board-message" role="status">Loading reports…</p> : error ?
        <div className="board-message"><ErrorMessage error={error} /><button className="button secondary" onClick={retry}>Retry</button></div> :
        reports.length ? <div className="report-grid">{reports.map(report => <ReportCard key={report.id} report={report} open={open} />)}</div> :
          <div className="board-message empty"><Search size={25} /><h3>No reports found</h3>
            <p>{filtered ? 'Try changing the search or filters.' : empty}</p>
            {filtered && <button className="button secondary" onClick={clearFilters}>Reset search</button>}
          </div>}
    </section>
  )
}
