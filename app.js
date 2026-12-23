import { icon } from './icons.js';
import { mindArt } from './art.js';
import { enhanceSelects, refreshSelect } from './dropdowns.js';
import { cleanHTML, editorToolbar, attachEditor, richValue, storeRichValue } from './editor.js';
import { readDraft, writeDraft, clearDraft } from './drafts.js';
import { sourceEditor, sourceRow, readSources, sourceDisplay, sourceURL } from './sources.js';
import { yearlyHeatmap } from './heatmap.js';
import * as firebase from './firebase.js';

const $ = selector => document.querySelector(selector);
const main = $('#main'), modal = $('#modal'), modalContent = $('#modal-content');
const defaults = ['Cognitive Psychology','Social Psychology','Behavioral Psychology','Emotional Intelligence','Human Behavior','Personality Psychology','Mental Models','Relationships','Neuroscience','Self-Awareness','Decision Making','Miscellaneous'];
const routes = [
  ['dashboard','Dashboard','home'], ['learnings','My Learnings','book'], ['add','Add Learning','pen'],
  ['categories','Categories','layers'], ['calendar','Learning Calendar','calendar'], ['words','Word of the Day','word'], ['quotes','Quotes','quote'], ['insights','Insights','chart'], ['trash','Trash bin','trash'], ['settings','Settings','settings']
];
const state = {
  route: 'dashboard', services: null, entries: [], trash: [], custom: [], loading: firebase.configured, loadError: '',
  heatYear: new Date().getFullYear(), words: [], wordLoading: true, editingWord: null, quotes: [], editingQuote: null,
  editing: null, dirty: false, month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  wordDate: '', wordDirty: false,
  selected: '', filters: { search: '', category: '', date: '', tag: '', sort: 'new', saved: false }
};
let unsubscribers = [], modalAction = null, draftTimer = null, cachedVersions = { entryId: null, list: [] };
let popupResolve = null;
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const dateKey = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const today = () => dateKey(new Date());
function shiftDay(key, n) { const d = new Date(key + 'T12:00:00'); d.setDate(d.getDate()+n); return dateKey(d); }
function prettyDate(key, options = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '')) return 'Unknown date';
  return new Date(key + 'T12:00:00').toLocaleDateString(undefined, options);
}
function plain(value) { return new DOMParser().parseFromString(String(value || ''), 'text/html').body.textContent || ''; }
function categories() { return [...defaults, ...state.custom.map(c => c.name).filter(n => typeof n === 'string')]; }
function sorted(entries = state.entries, newest = true) {
  return [...entries].sort((a,b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || (newest ? -1 : 1) * ((a.date || '').localeCompare(b.date || '') || (a.id || '').localeCompare(b.id || '')));
}
function activityItems() { return [...state.entries, ...state.words, ...state.quotes]; }
function streak() {
  const days = new Set(activityItems().map(e => e.date).filter(Boolean));
  let day = today(), count = 0;
  if (!days.has(day)) day = shiftDay(day, -1);
  while (days.has(day)) { count++; day = shiftDay(day, -1); }
  return count;
}
function counts(items, key) {
  const map = new Map();
  items.forEach(item => { const name = item[key] || 'Miscellaneous'; map.set(name, (map.get(name) || 0)+1); });
  return [...map].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]));
}
function toast(message, error = false) {
  if (modal.open) {
    const feedback = $('#modal-feedback');
    feedback.textContent = message; feedback.className = error ? 'modal-feedback error' : 'modal-feedback';
    return;
  }
  const region = $('#toast-region');
  while (region.children.length >= 2) region.firstElementChild.remove();
  const el = document.createElement('div'); el.className = 'toast' + (error ? ' error' : '');
  el.textContent = message; region.append(el); setTimeout(() => el.remove(), 4500);
}
function errorMessage(error) {
  const messages = {
    'permission-denied': 'Access denied. Check your Firestore security rules.', 'unavailable': 'Firebase is unavailable. Check your connection.'
  };
  return messages[error?.code] || error?.message || 'Something went wrong. Please try again.';
}
function showModal(title, content, options = {}) {
  $('#modal-feedback').textContent = '';
  modal.className = options.reading ? 'reading' : '';
  modalContent.innerHTML = `<div class="dialog-head"><h2 id="modal-title">${esc(title)}</h2><button class="icon-button" data-action="close-modal" aria-label="Close">${icon('close')}</button></div>${content}`;
  if (!modal.open) modal.showModal();
}
function closeModal() { if (modal.open) modal.close(); modalAction = null; }
function closePopup(result) {
  if (!popupResolve) return;
  const resolve = popupResolve;
  popupResolve = null;
  modal.close();
  resolve(result);
}
function askPopup({ title, message, confirm = 'Continue', cancel = 'Cancel', danger = false }) {
  if (popupResolve) closePopup(false);
  modal.className = 'confirm-popup';
  modalContent.innerHTML = `<div class="dialog-head"><h2 id="modal-title">${esc(title)}</h2>
    <button class="icon-button" data-action="popup-cancel" aria-label="Close">${icon('close')}</button></div>
    <div class="dialog-form"><p>${esc(message)}</p><div class="form-actions">
    <button class="secondary" data-action="popup-cancel">${esc(cancel)}</button>
    <button class="${danger ? 'danger' : 'primary'}" data-action="popup-confirm">${esc(confirm)}</button></div></div>`;
  $('#modal-feedback').textContent = '';
  modal.showModal();
  return new Promise(resolve => { popupResolve = resolve; });
}
function requireConnection() {
  if (state.services && !state.loading && !state.loadError) return true;
  toast(state.loadError || 'The journal is connecting. Please try again shortly.',true);
  return false;
}
function renderChrome() {
  const navLink = ([id,label,ic]) => `<a class="nav-link ${state.route === id ? 'active' : ''}" href="#${id}" ${state.route === id ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`;
  $('#navigation').innerHTML = routes.filter(([id]) => !['settings','trash'].includes(id)).map(navLink).join('');
  $('#utility-navigation').innerHTML = routes.filter(([id]) => id === 'settings').map(navLink).join('');
  $('#crumb').textContent = routes.find(r => r[0] === state.route)?.[1] || 'Dashboard';
}
function stat(ic, value, label) {
  return `<div class="card stat"><span class="stat-icon">${icon(ic)}</span><div><div class="stat-value">${esc(value)}</div><div class="stat-label">${label}</div></div></div>`;
}
function empty(ic, title, detail, action = '') {
  return `<div class="empty"><span class="empty-icon">${icon(ic)}</span><h3>${esc(title)}</h3><p>${esc(detail)}</p>${action}</div>`;
}
function loadingState(label = 'Loading') {
  return `<div class="loading-state" role="status" aria-label="${esc(label)}"><span class="loading-spinner" aria-hidden="true"></span><span class="sr-only">${esc(label)}</span></div>`;
}
function chart(days = 7) {
  const end = today();
  const data = Array.from({length: days}, (_,i) => {
    const key = shiftDay(end, i-days+1);
    return { key, count: activityItems().filter(e => e.date === key).length };
  });
  const max = Math.max(1, ...data.map(d => d.count));
  return `<div class="chart" role="img" aria-label="${esc(data.map(d => prettyDate(d.key) + ': ' + d.count).join(', '))}">${data.map(d => `<div class="chart-col" title="${esc(prettyDate(d.key))}: ${d.count}"><div class="bar-track"><span class="bar ${d.key === end ? 'today' : ''}" style="height:${d.count ? Math.max(5,d.count/max*92) : 0}%;${d.count ? '' : 'opacity:.35'}"></span></div><small>${esc(prettyDate(d.key,{weekday:'short'}))}</small></div>`).join('')}</div>`;
}
function row(entry) {
  return `<button class="entry-row" data-action="read" data-id="${esc(entry.id)}">${icon('file')}<span><strong>${esc(entry.title)}</strong><small>${esc(entry.category)} · ${esc(prettyDate(entry.date))}</small></span><span class="end">${icon('chevron')}</span></button>`;
}
function dashboard() {
  const recent = [...state.entries].sort((a,b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0) || (b.date || '').localeCompare(a.date || '')).slice(0,3);
  const recentWords = [...state.words].sort((a,b) => (b.date || '').localeCompare(a.date || '')).slice(0,2);
  const recentQuotes = [...state.quotes].sort((a,b) => (b.date || '').localeCompare(a.date || '')).slice(0,2);
  const weekCount = activityItems().filter(e => e.date >= shiftDay(today(),-6) && e.date <= today()).length;
  main.innerHTML = `<div class="dashboard-page"><div class="dashboard-art" aria-hidden="true">${mindArt()}</div><div class="dashboard-content">
    <div class="dashboard-head"><div><div class="eyebrow">${esc(prettyDate(today(),{weekday:'long',month:'long',day:'numeric'}).toUpperCase())}</div><h1>Your learning space</h1><p>Psychology learnings, vocabulary, and quotes in one place.</p></div><button class="primary" data-action="quick-add">${icon('plus')} Quick Add</button></div>
    <div class="section-heading"><div><h2>Journal overview</h2><p>A snapshot of your learning journey.</p></div></div>
    <section class="stats dashboard-stats" aria-label="Journal statistics">${stat('book',state.entries.length,'Total learnings')}${stat('layers',categories().length,'Categories')}${stat('flame',streak() + ' days','Learning streak')}${stat('word',state.words.length,'Words collected')}${stat('quote',state.quotes.length,'Quotes saved')}</section>
    <div class="dashboard-grid">
      <section class="panel"><div class="panel-heading"><div><h2>Learning activity</h2><p>Your last seven days</p></div><span class="pill">7 days</span></div>
        ${chart()}<p class="chart-foot">${weekCount} ${weekCount === 1 ? 'learning' : 'learnings'} in the last seven days</p></section>
      <section class="panel"><div class="panel-heading"><div><h2>Recent learnings</h2><p>Latest journal entries</p></div><a class="text-link" href="#learnings">View all ${icon('arrow')}</a></div>
      ${recent.length ? `<div class="entry-list">${recent.map(row).join('')}</div>` : `<div class="empty recent-empty"><span class="empty-icon">${icon('book')}</span><h3>No entries yet</h3><p>Your recent learnings will appear here once you save your first entry.</p></div>`}</section>
    </div>
    <div class="dashboard-grid dashboard-collections">
      <section class="panel"><div class="panel-heading"><div><h2>Word of the Day</h2><p>${state.words.length} words collected</p></div><a class="text-link" href="#words">Open vocabulary ${icon('arrow')}</a></div>
        ${recentWords.length ? `<div class="entry-list">${recentWords.map(w => `<button class="entry-row" data-action="read-word" data-id="${esc(w.id)}"><span class="pill">Word</span><span><strong>${esc(w.word)}</strong><small>${esc(prettyDate(w.date))} · ${esc(plain(richValue(w.meaning)).slice(0,100))}</small></span><span class="end">${icon('chevron')}</span></button>`).join('')}</div>` : empty('word','No words saved yet','Start building your psychology vocabulary.', '<a class="primary" href="#words">Explore words</a>')}
      </section>
      <section class="panel"><div class="panel-heading"><div><h2>Quotes</h2><p>${state.quotes.length} quotes saved</p></div><a class="text-link" href="#quotes">Open quotes ${icon('arrow')}</a></div>
        ${recentQuotes.length ? `<div class="entry-list">${recentQuotes.map(q => `<button class="entry-row" data-action="read-quote" data-id="${esc(q.id)}"><span class="pill">Quote</span><span><strong>${esc(q.text.slice(0,100))}</strong><small>${esc(q.author || 'Anonymous')} · ${esc(prettyDate(q.date))}</small></span><span class="end">${icon('chevron')}</span></button>`).join('')}</div>` : empty('quote','No quotes saved yet','Keep a quote that means something to you.', '<a class="primary" href="#quotes">Explore quotes</a>')}
      </section>
    </div>
    <div class="dashboard-footer"><span>${state.entries.length + state.words.length + state.quotes.length} items in your journal</span><a class="text-link" href="#insights">See your learning insights ${icon('arrow')}</a></div></div></div>`;
  if (state.loading) main.insertAdjacentHTML('afterbegin',loadingState('Loading your journal'));
}
function heading(title, subtitle, action = '') {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;
}
function options(values, selected = '', first = '') {
  return (first ? `<option value="">${esc(first)}</option>` : '') + values.map(v => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(v)}</option>`).join('');
}
function learnings() {
  const f = state.filters;
  main.innerHTML = heading('My Learnings','Browse and revisit your psychology journal.',
    `<a class="primary" href="#add">${icon('plus')} Add learning</a>`) +
    `<div class="toolbar" id="filters">
    <input aria-label="Search learnings" id="filter-search" type="search" placeholder="Search title or content…" value="${esc(f.search)}">
    <select aria-label="Filter by category" id="filter-category">${options(categories(),f.category,'All categories')}</select>
    <input aria-label="Filter by date" id="filter-date" type="date" value="${esc(f.date)}">
    <select aria-label="Filter by tag" id="filter-tag">${options([...new Set(state.entries.flatMap(e => Array.isArray(e.tags) ? e.tags : []))].sort(),f.tag,'All tags')}</select>
    <select aria-label="Sort entries" id="filter-sort"><option value="new" ${f.sort === 'new' ? 'selected' : ''}>Newest first</option><option value="old" ${f.sort === 'old' ? 'selected' : ''}>Oldest first</option></select>
    <button class="secondary" data-action="filter-saved" aria-pressed="${f.saved}">${icon('bookmark')} ${f.saved ? 'All entries' : 'Bookmarked'}</button>
    <button class="text-link" data-action="clear-filters">Clear filters</button></div>
    <div id="results"></div>`;
  renderResults();
  enhanceSelects(main);
}
function matches(entry, query) {
  return [entry.title,entry.category,entry.concept,entry.explanation,entry.example,entry.observation,entry.takeaway,...(entry.tags || []),...(entry.sources || []).flatMap(s => [s.title,s.author,s.type])].map(plain).join(' ').toLowerCase().includes(query.trim().toLowerCase());
}
function learningCard(e) {
  return `<article class="card learning-card ${e.pinned ? 'is-pinned' : ''}"><div class="card-meta"><span class="pill">${esc(e.category)}</span>${e.pinned ? `<span class="pill pinned-pill">${icon('pin')} Pinned</span>` : ''}<span class="muted">${esc(prettyDate(e.date))}</span></div>
    <h2>${esc(e.title)}</h2><p>${esc(plain(e.concept).slice(0,180))}${plain(e.concept).length > 180 ? '…' : ''}</p>
    <div class="tags">${(e.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    <div class="card-actions"><button class="text-link" data-action="read" data-id="${esc(e.id)}">Read entry ${icon('arrow')}</button>
    <button class="icon-button ${e.pinned ? 'active-pin' : ''}" data-action="pin" data-id="${esc(e.id)}" aria-label="${e.pinned ? 'Unpin learning' : 'Pin learning'}" aria-pressed="${Boolean(e.pinned)}" title="${e.pinned ? 'Unpin learning' : 'Pin learning'}">${icon('pin')}</button>
    <button class="icon-button" data-action="bookmark" data-id="${esc(e.id)}" aria-label="${e.bookmark ? 'Remove bookmark' : 'Bookmark entry'}" aria-pressed="${Boolean(e.bookmark)}">${icon('bookmark')}</button>
    <button class="icon-button" data-action="edit" data-id="${esc(e.id)}" aria-label="Edit entry">${icon('pen')}</button>
    <button class="icon-button" data-action="delete" data-id="${esc(e.id)}" aria-label="Delete entry">${icon('trash')}</button></div></article>`;
}
function renderResults() {
  if (!$('#results')) return;
  const f = state.filters;
  const entries = sorted(state.entries.filter(e => matches(e,f.search) && (!f.category || e.category === f.category) && (!f.date || e.date === f.date) && (!f.tag || (e.tags || []).includes(f.tag)) && (!f.saved || e.bookmark)), f.sort === 'new');
  $('#results').innerHTML = state.loading ? loadingState('Loading your journal') : entries.length
    ? `<div class="learning-grid">${entries.map(learningCard).join('')}</div>`
    : `<div class="panel">${empty('book',state.entries.length ? 'No matching learnings' : 'Your journal is empty',state.entries.length ? 'Try changing your filters.' : 'Record your first psychology learning to start your collection.',state.entries.length ? '' : '<a class="primary" href="#add">Add learning</a>')}</div>`;
}

function field(id, label, control, full = false) {
  return `<div class="field ${full ? 'full' : ''}"><label for="${id}">${label}</label>${control}</div>`;
}
const reflections = [['explanation','Detailed Explanation'],['example','Real-life Example'],['observation','Personal Observation'],['takeaway','Key Takeaway']];
function editorField(id, label, html, full = false) {
  return `<div class="field ${full ? 'full' : ''}"><span class="field-label" id="${id}-label">${label}</span>
    <div class="editor-shell"><div class="editor-tools" role="toolbar" aria-label="${label} formatting">${editorToolbar()}</div>
    <div id="${id}" class="editor" contenteditable="true" data-placeholder="Write your ${label.toLowerCase()} here…" role="textbox" aria-multiline="true" aria-labelledby="${id}-label">${html}</div>
    <div class="editor-footer"><span>${label}</span><span class="editor-count"></span></div></div></div>`;
}
function formDraftData() {
  const form = $('#learning-form');
  if (!form) return null;
  return {
    title: $('#title')?.value || '',
    category: $('#category')?.value || '',
    date: $('#date')?.value || today(),
    tags: String($('#tags')?.value || '').split(',').map(t => t.trim()).filter(Boolean),
    concept: cleanHTML($('#concept')?.innerHTML || ''),
    ...Object.fromEntries(reflections.map(([id]) => [id, storeRichValue(document.getElementById(id))])),
    sources: readSources()
  };
}
function updateDraftStatus(message, showDiscard = false) {
  const el = $('#draft-status');
  if (!el) return;
  el.innerHTML = `${esc(message)}${showDiscard ? ' <button type="button" class="text-link" data-action="discard-draft">Discard draft</button>' : ''}`;
}
function scheduleDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    const data = formDraftData();
    if (!data) return;
    if (writeDraft(state.editing, data)) {
      const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      updateDraftStatus(`Draft saved locally at ${time}.`, true);
    }
  }, 450);
}
function addForm() {
  const draft = readDraft(state.editing);
  const e = { ...(state.entries.find(item => item.id === state.editing) || {}), ...(draft?.data || {}) };
  if (draft) state.dirty = true;
  main.innerHTML = heading(state.editing ? 'Edit Learning' : 'Add Learning','Capture a concept, an example, and your own reflections.',
    `<div class="heading-actions"><button type="button" class="secondary" data-action="cancel-edit" aria-label="Close learning form">${icon('close')} Close</button>
    <button class="primary" type="submit" form="learning-form">${icon('check')} ${state.editing ? 'Save changes' : 'Save learning'}</button></div>`) +
    `<div class="draft-status" id="draft-status" role="status">${draft ? 'Draft restored from this browser.' : ''}
      ${draft ? '<button type="button" class="text-link" data-action="discard-draft">Discard draft</button>' : ''}</div>` +
    `<form id="learning-form" class="panel form-panel">
      <div class="form-grid">
      <div class="form-top full">
        ${field('title','Title',`<input id="title" name="title" maxlength="160" required placeholder="Give this learning a title" value="${esc(e.title)}">`)}
        ${field('category','Category',`<select id="category" name="category" required>${options([...new Set([...categories(), ...(e.category ? [e.category] : [])])],e.category || '', 'Choose a category')}</select>`)}
        ${field('date','Date',`<input id="date" name="date" type="date" min="0001-01-01" max="9999-12-31" required value="${esc(e.date || today())}">`)}
        ${field('tags','Tags',`<input id="tags" name="tags" maxlength="500" placeholder="Add tags" value="${esc((e.tags || []).join(', '))}">`)}
      </div>
      ${editorField('concept','Main Learning / Concept',cleanHTML(e.concept),true)}
      ${reflections.map(([id,label]) => editorField(id,label,richValue(e[id]))).join('')}
      ${sourceEditor(e.sources)}
      </div></form>`;
  enhanceSelects(main);
  $('#concept').setAttribute('aria-required','true');
  main.querySelectorAll('.editor').forEach(editor => attachEditor(editor, { showModal, closeModal, notify:toast }));
}
function categoryView() {
  const tally = new Map(counts(state.entries,'category'));
  main.innerHTML = heading('Categories','Explore the topics in your journal.',
    `<button class="primary" data-action="add-category">${icon('plus')} Custom category</button>`) +
    `<div class="category-grid">${categories().map(name => {
      const custom = state.custom.find(c => c.name === name);
      return `<article class="card category-card"><span class="stat-icon">${icon('layers')}</span><h2>${esc(name)}</h2>
        <p class="muted">${tally.get(name) || 0} learnings</p><div class="card-actions">
        <button class="text-link" data-action="category-open" data-name="${esc(name)}">View learnings ${icon('arrow')}</button>
        ${custom ? `<button class="icon-button" data-action="category-delete" data-id="${esc(custom.id)}" aria-label="Delete category">${icon('trash')}</button>` : ''}</div></article>`;
    }).join('')}</div>`;
}
function calendarView() {
  const year = state.month.getFullYear(), month = state.month.getMonth();
  const first = new Date(year,month,1), length = new Date(year,month+1,0).getDate();
  const monthPrefix = dateKey(first).slice(0,7);
  const selectedEntries = sorted(state.entries.filter(e => e.date === state.selected));
  const selectedWords = state.words.filter(e => e.date === state.selected);
  const selectedQuotes = state.quotes.filter(e => e.date === state.selected);
  const monthlyCount = state.entries.filter(e => e.date?.startsWith(monthPrefix)).length + state.words.filter(e => e.date?.startsWith(monthPrefix)).length + state.quotes.filter(e => e.date?.startsWith(monthPrefix)).length;
  const marked = new Set([...state.entries,...state.words,...state.quotes].map(e => e.date));
  const days = Array.from({length:length}, (_,i) => {
    const key = dateKey(new Date(year,month,i+1));
    return `<button class="day ${marked.has(key) ? 'has-entry' : ''} ${state.selected === key ? 'selected' : ''} ${today() === key ? 'today' : ''}" data-action="select-day" data-date="${key}" aria-label="${esc(prettyDate(key))}${marked.has(key) ? ', has learnings' : ''}" aria-pressed="${state.selected === key}">${i+1}</button>`;
  }).join('');
  main.innerHTML = heading('Learning Calendar','Revisit your journal by date.') +
    `<div class="split"><section class="panel"><div class="panel-heading"><div><h2>${esc(first.toLocaleDateString(undefined,{month:'long',year:'numeric'}))}</h2><p>${monthlyCount} learnings this month</p></div>
      <div class="card-actions"><button class="icon-button" data-action="prev-month" aria-label="Previous month">${icon('left')}</button><button class="icon-button" data-action="next-month" aria-label="Next month">${icon('chevron')}</button></div></div>
      <div class="calendar-grid">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => `<div class="weekday">${d}</div>`).join('')}${'<span></span>'.repeat(first.getDay())}${days}</div></section>
      <section class="panel"><div class="panel-heading"><div><h2>${esc(prettyDate(state.selected))}</h2><p>Selected day</p></div></div>
      ${selectedEntries.length ? `<div class="entry-list">${selectedEntries.map(row).join('')}</div>` : ''}
      ${selectedWords.length ? `<h3 class="calendar-type-heading">Words</h3><div class="entry-list">${selectedWords.map(w => `<button class="entry-row" data-action="read-word" data-id="${esc(w.id)}"><span class="pill">Word</span><span><strong>${esc(w.word)}</strong><small>${esc(plain(richValue(w.meaning)).slice(0,120))}</small></span></button>`).join('')}</div>` : ''}
      ${selectedQuotes.length ? `<h3 class="calendar-type-heading">Quotes</h3><div class="entry-list">${selectedQuotes.map(q => `<button class="entry-row" data-action="read-quote" data-id="${esc(q.id)}"><span class="pill">Quote</span><span><strong>${esc(q.text.slice(0,100))}</strong><small>${esc(q.author || 'Anonymous')}</small></span></button>`).join('')}</div>` : ''}
      ${selectedEntries.length || selectedWords.length || selectedQuotes.length ? '' : empty('calendar','No entries on this day','Choose a highlighted date to revisit your journal.')}</section></div>`;
}
function distribution() {
  const data = counts(state.entries,'category'), max = Math.max(1,...data.map(d => d[1]));
  return data.length ? `<div class="distribution">${data.map(([name,n]) => `<div><div class="dist-label"><span>${esc(name)}</span><strong>${n}</strong></div><div class="track"><span style="width:${n/max*100}%"></span></div></div>`).join('')}</div>` : empty('chart','No category activity yet','Your distribution will appear as you record learnings.');
}
function insights() {
  const most = counts(state.entries,'category')[0]?.[0] || '—';
  const month = activityItems().filter(e => e.date?.startsWith(today().slice(0,7))).length;
  main.innerHTML = heading('Insights','A clear view of your learning habits.',
    `<button class="secondary" data-action="export">${icon('download')} Export JSON</button>`) +
    `<section class="stats dashboard-stats">${stat('book',state.entries.length,'Total learnings')}${stat('flame',streak() + ' days','Current streak')}${stat('calendar',month,'Items this month')}${stat('word',state.words.length,'Words collected')}${stat('quote',state.quotes.length,'Quotes saved')}</section>
      <div class="dashboard-grid"><section class="panel"><div class="panel-heading"><div><h2>Weekly activity</h2><p>Last seven days</p></div></div>${chart()}</section>
      <section class="panel"><div class="panel-heading"><div><h2>Most studied</h2><p>Your leading learning category</p></div></div><h3>${esc(most)}</h3><p class="chart-foot">Across ${categories().length} available categories</p></section></div>
      ${yearlyHeatmap(activityItems(), state.heatYear)}
      <section class="panel" style="margin-top:22px"><div class="panel-heading"><div><h2>Category distribution</h2><p>Learnings by topic</p></div></div>${distribution()}</section>`;
}
function settingsView() {
  const dark = document.documentElement.dataset.theme === 'dark';
  main.innerHTML = heading('Settings','Personalize your Mindfield workspace.') +
    `<div class="settings-grid">
      <section class="panel settings-card"><span class="settings-icon">${icon('moon')}</span>
        <div class="settings-copy"><h2>Appearance</h2><p>Choose the look that feels comfortable for your journal.</p></div>
        <button class="theme-setting" id="theme-toggle" type="button" role="switch" aria-checked="${dark}">
          <span>${dark ? 'Dark mode' : 'Light mode'}</span><span class="switch" aria-hidden="true"></span></button>
      </section>
      <section class="panel settings-card"><span class="settings-icon">${icon('user')}</span>
        <div class="settings-copy"><h2>Global journal</h2><p>Shared access for everyone using this journal.</p></div>
        <span class="pill settings-status">${state.loadError ? 'Connection error' : state.loading ? 'Connecting…' : 'Public read & write'}</span>
      </section>
      <section class="panel settings-card"><span class="settings-icon">${icon('trash')}</span>
        <div class="settings-copy"><h2>Trash bin</h2><p>Restore deleted learnings or remove them permanently.</p></div>
        <a class="secondary" href="#trash">Open trash bin ${icon('arrow')}</a>
      </section>
    </div>`;
}
function trashView() {
  const items = [...state.trash].sort((a,b) => (b.deletedAt?.seconds || 0) - (a.deletedAt?.seconds || 0));
  main.innerHTML = heading('Trash bin','Recover deleted learnings or remove them permanently.',
    items.length ? `<button class="danger" data-action="empty-trash">${icon('trash')} Empty trash</button>` : '') +
    (state.loading ? loadingState('Loading trash bin') : items.length
      ? `<div class="learning-grid">${items.map(e => `<article class="card learning-card trash-card">
          <div class="card-meta"><span class="pill">${esc(e.category)}</span><span class="muted">Deleted ${esc(e.deletedAt?.toDate ? e.deletedAt.toDate().toLocaleDateString() : prettyDate(e.date))}</span></div>
          <h2>${esc(e.title)}</h2><p>${esc(plain(e.concept).slice(0,140))}${plain(e.concept).length > 140 ? '…' : ''}</p>
          <div class="card-actions">
            <button class="secondary" data-action="restore-entry" data-id="${esc(e.id)}">${icon('restore')} Restore</button>
            <button class="danger" data-action="purge-entry" data-id="${esc(e.id)}">${icon('trash')} Delete forever</button>
          </div></article>`).join('')}</div>`
      : `<div class="panel">${empty('trash','Trash bin is empty','Deleted learnings will appear here so you can recover them anytime.')}</div>`);
}
const wordFields = [['meaning','Meaning'],['notes','Personal notes']];
function wordView() {
  const selected = state.words.find(w => w.id === state.editingWord || w.date === state.wordDate);
  const item = state.editingWord ? selected : null;
  const recent = [...state.words].sort((a,b) => (b.date || '').localeCompare(a.date || ''));
  const showForm = Boolean(state.editingWord || state.addingWord);
  main.innerHTML = heading('Word of the Day','Build your psychology vocabulary, one word at a time.',showForm ? `<button class="secondary" data-action="close-word-form">${icon('close')} Close form</button>` : `<button class="primary" data-action="add-word">${icon('plus')} Add word</button>`) +
    `${showForm ? '<div class="word-layout"><section class="panel word-form-panel">' : '<section class="panel">'}${showForm ? `
      <div class="panel-heading"><div><h2>${item ? 'Edit word' : 'Add a word'}</h2><p>Save a word and the context that makes it memorable.</p></div>
      ${state.words.some(w => w.date === state.wordDate && w.id !== item?.id) ? '<span class="pill">A word is already set for this date</span>' : ''}</div>
      <form id="word-form" class="word-form">
        <div class="word-top">
          ${field('word-text','Word',`<input id="word-text" maxlength="120" required placeholder="e.g. confirmation bias" value="${esc(item?.word || '')}">`)}
          ${field('word-date','Date',`<input id="word-date" type="date" required value="${esc(item?.date || state.wordDate)}">`)}
        </div>
        ${wordFields.map(([id,label]) => editorField('word-'+id,label,richValue(item?.[id]))).join('')}
        <div class="form-actions">
          <button class="primary" type="submit">${icon('check')} ${item ? 'Update word' : 'Save word'}</button></div>
      </form></section><aside class="word-history"><section class="panel"><div class="panel-heading"><div><h2>Vocabulary history</h2><p>${recent.length} saved ${recent.length === 1 ? 'word' : 'words'}</p></div></div>` : '<div class="panel-heading"><div><h2>Vocabulary history</h2><p>Your saved words.</p></div></div>'}
      ${recent.length ? `<div class="word-history-list">${recent.map(w => `<article class="word-history-row"><button class="word-history-open" data-action="read-word" data-id="${esc(w.id)}"><span class="word-date">${esc(prettyDate(w.date,{month:'short',day:'numeric'}))}</span><span class="word-history-copy"><strong>${esc(w.word)}</strong><span class="muted">${esc(plain(richValue(w.meaning)).slice(0,100))}</span></span></button>
        <div class="card-actions"><button class="icon-button" data-action="edit-word" data-id="${esc(w.id)}" aria-label="Edit ${esc(w.word)}">${icon('pen')}</button><button class="icon-button" data-action="delete-word" data-id="${esc(w.id)}" aria-label="Delete ${esc(w.word)}">${icon('trash')}</button></div></article>`).join('')}</div>` : empty('word','No words yet','Add the first word to start your vocabulary.') }
    </section>${showForm ? '</aside></div>' : ''}`;
  if (showForm) main.querySelectorAll('.editor').forEach(editor => attachEditor(editor,{showModal,closeModal,notify:toast}));
}
function quoteView() {
  const item = state.quotes.find(q => q.id === state.editingQuote);
  const recent = [...state.quotes].sort((a,b) => (b.date || '').localeCompare(a.date || ''));
  const showForm = Boolean(state.editingQuote || state.addingQuote);
  main.innerHTML = heading('Quotes','Collect words that stay with you.',showForm ? `<button class="secondary" data-action="close-quote-form">${icon('close')} Close form</button>` : `<button class="primary" data-action="add-quote">${icon('plus')} Add quote</button>`) +
    `${showForm ? '<div class="word-layout"><section class="panel word-form-panel"><div class="panel-heading"><div><h2>' + (item ? 'Edit quote' : 'Add a quote') + '</h2><p>Keep a meaningful quote and where it came from.</p></div></div>' : '<section class="panel"><div class="panel-heading"><div><h2>Saved quotes</h2><p>Your quote collection.</p></div></div>'}${showForm ? `
      <form id="quote-form" class="word-form">
        ${field('quote-text','Quote',`<textarea id="quote-text" maxlength="5000" rows="5" required placeholder="Write the quote…">${esc(item?.text || '')}</textarea>`,true)}
        <div class="word-top">
          ${field('quote-author','Author',`<input id="quote-author" maxlength="200" placeholder="Who said it?" value="${esc(item?.author || '')}">`)}
          ${field('quote-date','Date',`<input id="quote-date" type="date" required value="${esc(item?.date || today())}">`)}
        </div>
        ${field('quote-source','Source',`<input id="quote-source" maxlength="300" placeholder="Book, article, conversation…" value="${esc(item?.source || '')}">`,true)}
        ${field('quote-tags','Tags',`<input id="quote-tags" maxlength="500" placeholder="e.g. resilience, learning" value="${esc((item?.tags || []).join(', '))}">`,true)}
        <div class="form-actions">
          <button class="primary" type="submit">${icon('check')} ${item ? 'Update quote' : 'Save quote'}</button></div>
      </form></section><aside class="word-history"><section class="panel"><div class="panel-heading"><div><h2>Saved quotes</h2><p>${recent.length} ${recent.length === 1 ? 'quote' : 'quotes'}</p></div></div>` : ''}
      ${recent.length ? `<div class="word-history-list">${recent.map(q => `<article class="word-history-row"><button class="word-history-open quote-history-open" data-action="read-quote" data-id="${esc(q.id)}"><span class="word-date">${esc(prettyDate(q.date,{month:'short',day:'numeric'}))}</span><span class="word-history-copy"><strong>${esc(q.text)}</strong><span class="muted">${esc([q.author || 'Anonymous',q.source].filter(Boolean).join(' · '))}</span></span></button>
        <div class="card-actions"><button class="icon-button" data-action="edit-quote" data-id="${esc(q.id)}" aria-label="Edit quote">${icon('pen')}</button><button class="icon-button" data-action="delete-quote" data-id="${esc(q.id)}" aria-label="Delete quote">${icon('trash')}</button></div></article>`).join('')}</div>` : empty('quote','No quotes saved','Add a quote to start your collection.')}${showForm ? '</section></aside></div>' : '</section>'}`;
}
function render() {
  const isLoading = state.loading && !state.loadError;
  document.body.classList.toggle('app-loading',isLoading);
  const loadingScreen = $('#loading-screen');
  if (loadingScreen) loadingScreen.hidden = !isLoading;
  renderChrome();
  if (state.route === 'dashboard') dashboard();
  if (state.route === 'learnings') learnings();
  if (state.route === 'add') addForm();
  if (state.route === 'categories') categoryView();
  if (state.route === 'calendar') calendarView();
  if (state.route === 'insights') insights();
  if (state.route === 'settings') settingsView();
  if (state.route === 'trash') trashView();
  if (state.route === 'words') wordView();
  if (state.route === 'quotes') quoteView();
  if (state.loadError) main.insertAdjacentHTML('afterbegin',`<div class="notice" role="alert">${esc(state.loadError)} <button class="text-link" data-action="reload">Reload</button></div>`);
}
function entrySectionsHTML(e) {
  const sections = [['Main Learning / Concept',cleanHTML(e.concept)], ...reflections.filter(([id]) => e[id]).map(([id,label]) => [label,richValue(e[id])])];
  return sections.map(([label,value]) => `<section class="reading-section"><h3>${label}</h3><div style="white-space:pre-wrap">${value}</div></section>`).join('') + sourceDisplay(e.sources);
}
function readEntry(id) {
  const e = state.entries.find(item => item.id === id);
  if (!e) return;
  const content = `<div class="card-meta"><span class="pill">${esc(e.category)}</span><span class="muted">${esc(prettyDate(e.date))}</span></div>
    ${entrySectionsHTML(e)}
    <div class="tags" style="margin-top:18px">${(e.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    <div class="reading-actions">
    <button class="secondary" data-action="reading-mode" data-id="${esc(id)}">${icon('expand')} Reading mode</button>
    <button class="secondary" data-action="history" data-id="${esc(id)}">${icon('history')} History</button>
    <button class="secondary" data-action="pdf" data-id="${esc(id)}">${icon('download')} Save as PDF</button>
    <button class="secondary ${e.pinned ? 'active-pin' : ''}" data-action="pin" data-id="${esc(id)}" aria-pressed="${Boolean(e.pinned)}">${icon('pin')} ${e.pinned ? 'Unpin' : 'Pin'}</button>
    <button class="primary" data-action="edit" data-id="${esc(id)}">${icon('pen')} Edit</button></div>`;
  showModal(e.title,content,{reading:true});
}
function readingPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem('mindfield-reading-prefs') || '{}');
    return { size: Number(saved.size) || 18, serif: Boolean(saved.serif) };
  } catch { return { size: 18, serif: false }; }
}
function saveReadingPrefs(prefs) {
  try { localStorage.setItem('mindfield-reading-prefs', JSON.stringify(prefs)); } catch {}
}
function closeReadingMode(showDetails = true) {
  const overlay = $('#reading-overlay');
  if (!overlay) return;
  const id = overlay.dataset.entryId;
  overlay.remove();
  document.body.classList.remove('in-reading-mode');
  $('#app').removeAttribute('aria-hidden');
  if (showDetails && id) readEntry(id);
}
function openReadingMode(id) {
  const e = state.entries.find(item => item.id === id);
  if (!e) return;
  closeModal();
  closeReadingMode(false);
  const prefs = readingPrefs();
  const overlay = document.createElement('div');
  overlay.id = 'reading-overlay';
  overlay.className = 'reading-overlay' + (prefs.serif ? ' serif' : '');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'reading-title');
  overlay.dataset.entryId = id;
  overlay.style.setProperty('--reading-size', `${prefs.size}px`);
  overlay.innerHTML = `<header class="reading-bar">
      <button type="button" class="secondary" data-action="exit-reading">${icon('left')} Exit reading mode</button>
      <div class="reading-controls">
        <button type="button" class="icon-button" data-action="reading-smaller" aria-label="Decrease font size">A-</button>
        <button type="button" class="icon-button" data-action="reading-larger" aria-label="Increase font size">A+</button>
        <button type="button" class="secondary" data-action="reading-font" aria-pressed="${prefs.serif}">${prefs.serif ? 'Sans' : 'Serif'}</button>
      </div>
    </header>
    <article class="reading-article">
      <div class="card-meta"><span class="pill">${esc(e.category)}</span><span class="muted">${esc(prettyDate(e.date))}</span></div>
      <h1 id="reading-title">${esc(e.title)}</h1>
      ${entrySectionsHTML(e)}
      ${(e.tags || []).length ? `<div class="tags" style="margin-top:28px">${e.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
    </article>`;
  document.body.append(overlay);
  document.body.classList.add('in-reading-mode');
  $('#app').setAttribute('aria-hidden', 'true');
  overlay.querySelector('[data-action="exit-reading"]').focus();
}
const versionFields = [
  ['title','Title'], ['category','Category'], ['date','Date'],
  ['concept','Main Learning / Concept'], ['explanation','Detailed Explanation'],
  ['example','Real-life Example'], ['observation','Personal Observation'],
  ['takeaway','Key Takeaway'], ['tags','Tags'], ['sources','Source references']
];
function normalizeFieldValue(item, key) {
  const val = item?.[key];
  if (key === 'tags' || key === 'sources') return JSON.stringify(Array.isArray(val) ? val : []);
  if (key === 'concept') return cleanHTML(val || '');
  if (['explanation','example','observation','takeaway'].includes(key)) return richValue(val || '');
  return String(val || '');
}
function diffFields(a, b) {
  return versionFields.filter(([key]) => normalizeFieldValue(a, key) !== normalizeFieldValue(b, key));
}
function renderDiffValue(item, key) {
  const val = item?.[key];
  if (key === 'tags') return esc((Array.isArray(val) ? val : []).join(', ') || 'None');
  if (key === 'sources') return sourceDisplay(val) || '<span class="muted">None</span>';
  if (key === 'concept') return cleanHTML(val || '') || '<span class="muted">Empty</span>';
  if (['explanation','example','observation','takeaway'].includes(key)) return richValue(val || '') || '<span class="muted">Empty</span>';
  return esc(val || 'Empty');
}
async function previewVersion(id, versionId) {
  const entry = state.entries.find(item => item.id === id);
  if (!entry) return;
  let versions = cachedVersions.entryId === id ? cachedVersions.list : [];
  if (!versions.length && requireConnection()) {
    versions = await firebase.getVersions(state.services, id);
    cachedVersions = { entryId: id, list: versions };
  }
  const v = versions.find(item => item.id === versionId);
  if (!v || !v.snapshot) { toast('Version snapshot is no longer available.', true); return; }
  const snap = v.snapshot;
  const when = v.savedAt?.toDate ? v.savedAt.toDate().toLocaleString() : 'Unknown time';
  const diffs = diffFields(snap, entry);
  const diffHTML = diffs.length
    ? `<section class="version-diff"><h3>Changes compared to current (${diffs.length})</h3>${diffs.map(([key, label]) => `
        <div class="diff-block">
          <div class="diff-label">${esc(label)}</div>
          <div class="diff-cols">
            <div class="diff-pane"><span>This version</span><div class="diff-body">${renderDiffValue(snap, key)}</div></div>
            <div class="diff-pane current"><span>Current</span><div class="diff-body">${renderDiffValue(entry, key)}</div></div>
          </div>
        </div>`).join('')}</section>`
    : '<p class="notice">This version matches the current entry.</p>';
  showModal(snap.title || entry.title, `
    <div class="card-meta"><span class="pill">${esc(snap.category || entry.category)}</span><span class="muted">Saved ${esc(when)} · Entry date ${esc(prettyDate(snap.date))}</span></div>
    ${diffHTML}
    ${entrySectionsHTML(snap)}
    ${(snap.tags || []).length ? `<div class="tags" style="margin-top:18px">${snap.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
    <div class="form-actions">
      <button class="secondary" data-action="history" data-id="${esc(id)}">${icon('left')} Back to history</button>
      <button class="primary" data-action="restore-version" data-id="${esc(id)}" data-version="${esc(v.id)}">${icon('restore')} Restore this version</button>
    </div>`, { reading: true });
}
async function showHistory(id) {
  if (!requireConnection()) return;
  const entry = state.entries.find(item => item.id === id);
  if (!entry) return;
  showModal(`Version history: ${entry.title}`, '<p class="muted" role="status">Loading version history…</p>', { reading: true });
  try {
    const versions = await firebase.getVersions(state.services, id);
    cachedVersions = { entryId: id, list: versions };
    if (!versions.length) {
      showModal(`Version history: ${entry.title}`, empty('history', 'No earlier versions yet', 'Previous versions are saved automatically each time you edit this learning.') +
        `<div class="form-actions"><button class="secondary" data-action="read" data-id="${esc(id)}">Back to entry</button></div>`, { reading: true });
      return;
    }
    const list = versions.map(v => {
      const when = v.savedAt?.toDate ? v.savedAt.toDate().toLocaleString() : 'Unknown time';
      const snap = v.snapshot || {};
      const changed = diffFields(snap, entry).map(([,label]) => label);
      return `<article class="version-item">
        <div class="version-meta"><strong>${esc(snap.title || entry.title)}</strong><small class="muted">${esc(when)} · ${esc(snap.category || '')}</small></div>
        <p class="version-changes">${changed.length ? `Changed vs current: ${esc(changed.join(', '))}` : 'Matches current version'}</p>
        <p class="muted">${esc(plain(snap.concept).slice(0,140))}${plain(snap.concept).length > 140 ? '…' : ''}</p>
        <div class="card-actions">
          <button class="secondary" data-action="open-version" data-id="${esc(id)}" data-version="${esc(v.id)}">${icon('book')} Open</button>
          <button class="secondary" data-action="restore-version" data-id="${esc(id)}" data-version="${esc(v.id)}">${icon('restore')} Restore</button>
        </div>
      </article>`;
    }).join('');
    showModal(`Version history: ${entry.title}`, `<div class="version-list">${list}</div>
      <div class="form-actions"><button class="secondary" data-action="read" data-id="${esc(id)}">Back to entry</button></div>`, { reading: true });
  } catch (error) {
    showModal(`Version history: ${entry.title}`, `<p class="notice">${esc(errorMessage(error))}</p>`);
  }
}
function confirmDelete(type,id,name) {
  modalAction = async () => {
    if (!requireConnection()) return;
    if (type === 'learnings') {
      await firebase.moveToTrash(state.services,id);
      toast('Moved to trash bin.');
    } else {
      await firebase.deleteDocument(state.services,type,id);
      toast('Category deleted.');
    }
  };
  const isLearning = type === 'learnings';
  showModal(isLearning ? 'Move to trash bin?' : 'Delete category?',`<div class="dialog-form"><p>“${esc(name)}” ${isLearning ? 'will be moved to the trash bin. You can restore it later.' : 'will be permanently deleted.'}</p>
    <div class="form-actions"><button class="secondary" data-action="close-modal">Cancel</button><button class="danger" data-action="confirm-delete">${isLearning ? 'Move to trash' : 'Delete'}</button></div></div>`);
}
function searchModal() {
  showModal('Quick search',`<div class="dialog-form"><input id="global-search" type="search" aria-label="Search your journal" placeholder="Search your learnings…" autofocus><div id="search-results" class="entry-list"></div></div>`);
  searchResults('');
}
function searchResults(query) {
  const result = $('#search-results');
  if (!result) return;
  const term = query.trim().toLowerCase();
  const learningsFound = sorted(state.entries.filter(e => matches(e,query))).slice(0,8);
  const wordsFound = state.words.filter(w => [w.word,w.meaning,w.notes].some(v => plain(richValue(v)).toLowerCase().includes(term))).slice(0,6);
  const quotesFound = state.quotes.filter(q => [q.text,q.author,q.source,...(q.tags || [])].join(' ').toLowerCase().includes(term)).slice(0,6);
  result.innerHTML = learningsFound.length || wordsFound.length || quotesFound.length
    ? [...learningsFound.map(row),...wordsFound.map(w => `<button class="entry-row" data-action="read-word" data-id="${esc(w.id)}"><span class="pill">Word</span><span><strong>${esc(w.word)}</strong><small>${esc(prettyDate(w.date))}</small></span></button>`),...quotesFound.map(q => `<button class="entry-row" data-action="read-quote" data-id="${esc(q.id)}"><span class="pill">Quote</span><span><strong>${esc(q.text.slice(0,100))}</strong><small>${esc(q.author || 'Anonymous')}</small></span></button>`)].join('')
    : '<p class="muted">No journal entries, words, or quotes found.</p>';
}
function exportJSON() {
  if (!requireConnection()) return;
  const timestamp = value => value?.toDate ? value.toDate().toISOString() : value ?? null;
  const entries = sorted().map(entry => ({...entry,createdAt:timestamp(entry.createdAt),updatedAt:timestamp(entry.updatedAt)}));
  const blob = new Blob([JSON.stringify({exportedAt:new Date().toISOString(),learnings:entries,customCategories:state.custom.map(c => c.name)},null,2)],{type:'application/json'});
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = `mindfield-${today()}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
  toast('Journal exported.');
}
function printEntry(id) {
  const e = state.entries.find(item => item.id === id);
  if (!e) return;
  const print = document.createElement('article'); print.id = 'print-entry';
  print.innerHTML = `<h1>${esc(e.title)}</h1><p>${esc(e.category)} · ${esc(prettyDate(e.date))}</p>
    <h2>Main Learning / Concept</h2>${cleanHTML(e.concept)}
    ${reflections.filter(([id]) => e[id]).map(([id,label]) => `<h2>${label}</h2><div style="white-space:pre-wrap">${richValue(e[id])}</div>`).join('')}
    ${sourceDisplay(e.sources)}
    <p>Tags: ${esc((e.tags || []).join(', '))}</p>`;
  document.body.append(print); closeModal();
  const cleanup = () => { print.remove(); window.removeEventListener('afterprint',cleanup); };
  window.addEventListener('afterprint',cleanup); window.print();
}

const mobileNavigation = window.matchMedia('(max-width: 900px)');
let sidebarHidden = false;
function syncSidebar() {
  const drawerOpen = $('#sidebar').classList.contains('open');
  const visible = mobileNavigation.matches ? drawerOpen : !sidebarHidden;
  $('#app').classList.toggle('sidebar-hidden',sidebarHidden);
  $('#menu-toggle').setAttribute('aria-expanded',String(visible));
  $('#menu-toggle').setAttribute('aria-label',visible ? 'Hide sidebar' : 'Show sidebar');
  $('#menu-toggle').title = (visible ? 'Hide sidebar' : 'Show sidebar') + ' (Ctrl+Shift+S)';
}
function setMenu(open) {
  const sidebar = $('#sidebar');
  if (!open && sidebar.contains(document.activeElement)) $('#menu-toggle').focus();
  sidebar.classList.toggle('open',open); $('#scrim').classList.toggle('open',open);
  syncSidebar();
  if (open && mobileNavigation.matches) $('#sidebar-close').focus();
}
function toggleSidebar() {
  if (mobileNavigation.matches) {
    const open = !$('#sidebar').classList.contains('open');
    if (!open && $('#sidebar').contains(document.activeElement)) $('#menu-toggle').focus();
    setMenu(open);
  } else {
    sidebarHidden = !sidebarHidden;
    if (sidebarHidden && $('#sidebar').contains(document.activeElement)) $('#menu-toggle').focus();
    try { localStorage.setItem('mindfield-sidebar-hidden',String(sidebarHidden)); } catch {}
    syncSidebar();
  }
}
async function changeRoute() {
  const next = location.hash.slice(1);
  const route = routes.some(r => r[0] === next) ? next : 'dashboard';
  if (route === state.route) { setMenu(false); return; }
  clearTimeout(draftTimer);
  if (state.route === 'add' && state.dirty) {
    const data = formDraftData();
    if (data && !writeDraft(state.editing,data)) {
      toast('Could not save the draft in this browser.',true);
    }
  }
  state.dirty = false;
  if (route !== 'add') state.editing = null;
  state.route = route;
  if (route === 'calendar' && !state.selected) state.selected = today();
  setMenu(false); render(); window.scrollTo(0,0); main.focus({preventScroll:true});
}
function go(route) {
  if (state.route === route) { setMenu(false); render(); }
  else location.hash = route;
}
function busy(button, value) {
  if (button) { button.disabled = value; button.setAttribute('aria-busy',String(value)); }
}
async function runAction(button, fn) {
  busy(button,true);
  try { await fn(); } catch (error) { toast(errorMessage(error),true); }
  finally { busy(button,false); }
}
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const { action, id, name, date, version, month } = button.dataset;
  if (action === 'popup-cancel') { closePopup(false); return; }
  if (action === 'popup-confirm') { closePopup(true); return; }
  if (action === 'reload') { location.reload(); return; }
  if (action === 'close-modal') { closeModal(); return; }
  if (action === 'quick-add') {
    showModal('What would you like to add?',`<p class="muted quick-add-intro">Choose what you want to save in your journal.</p><div class="quick-add-options">
      <button class="quick-add-choice" data-action="quick-add-choice" data-kind="learning">${icon('book')}<span><strong>Learning</strong><small>Capture a psychology concept</small></span>${icon('arrow')}</button>
      <button class="quick-add-choice" data-action="quick-add-choice" data-kind="word">${icon('word')}<span><strong>Word of the Day</strong><small>Save a new vocabulary word</small></span>${icon('arrow')}</button>
      <button class="quick-add-choice" data-action="quick-add-choice" data-kind="quote">${icon('quote')}<span><strong>Quote</strong><small>Keep a meaningful quote</small></span>${icon('arrow')}</button>
    </div>`); return;
  }
  if (action === 'quick-add-choice') {
    const kind = button.dataset.kind;
    closeModal();
    if (kind === 'word') { state.addingWord = true; state.editingWord = null; go('words'); }
    else if (kind === 'quote') { state.addingQuote = true; state.editingQuote = null; go('quotes'); }
    else go('add');
    return;
  }
  if (action === 'add-word') { state.addingWord = true; state.editingWord = null; wordView(); return; }
  if (action === 'add-quote') { state.addingQuote = true; state.editingQuote = null; quoteView(); return; }
  if (action === 'close-word-form' || action === 'cancel-word-edit') {
    state.addingWord = false; state.editingWord = null; state.wordDirty = false; wordView(); return;
  }
  if (action === 'close-quote-form' || action === 'cancel-quote-edit') {
    state.addingQuote = false; state.editingQuote = null; quoteView(); return;
  }
  if (action === 'read-word') {
    const w = state.words.find(item => item.id === id);
    if (w) showModal(w.word,`<div class="reading-actions"><button class="primary" data-action="edit-word" data-id="${esc(w.id)}">${icon('pen')} Edit word</button></div>
      <div class="card-meta"><span class="pill">Word of the Day</span><span class="muted">${esc(prettyDate(w.date))}</span></div>
      ${wordFields.filter(([key]) => w[key]).map(([key,label]) => `<section class="reading-section"><h3>${label}</h3><div>${richValue(w[key])}</div></section>`).join('')}
      `,{reading:true});
    return;
  }
  if (action === 'read-quote') {
    const q = state.quotes.find(item => item.id === id);
    if (q) showModal('Saved quote',`<div class="reading-actions"><button class="primary" data-action="edit-quote" data-id="${esc(id)}">${icon('pen')} Edit quote</button></div>
      <blockquote class="quote-reading">“${esc(q.text)}”</blockquote>
      <p class="muted">${esc([q.author || 'Anonymous',q.source,prettyDate(q.date)].filter(Boolean).join(' · '))}</p>
      <div class="tags" style="margin-top:16px">${(q.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>`,{reading:true});
    return;
  }
  if (action === 'edit-quote') { state.editingQuote = id; state.addingQuote = false; closeModal(); quoteView(); return; }
  if (action === 'cancel-quote-edit') { state.editingQuote = null; quoteView(); return; }
  if (action === 'delete-quote') {
    const q = state.quotes.find(item => item.id === id);
    if (!q) return;
    modalAction = async () => { await firebase.deleteDocument(state.services,'quotes',id); state.editingQuote = null; toast('Quote deleted.'); };
    showModal('Delete quote?',`<div class="dialog-form"><p>This quote will be permanently deleted.</p><div class="form-actions"><button class="secondary" data-action="close-modal">Cancel</button><button class="danger" data-action="confirm-delete">Delete quote</button></div></div>`);
    return;
  }
  if (action === 'edit-word') {
    state.editingWord = id; state.addingWord = false; state.wordDirty = false; closeModal(); wordView(); return;
  }
  if (action === 'delete-word') {
    const word = state.words.find(w => w.id === id);
    if (!word) return;
    modalAction = async () => {
      await firebase.deleteDocument(state.services,'words',id);
      state.editingWord = null; toast('Word deleted.');
    };
    showModal('Delete this word?',`<div class="dialog-form"><p>“${esc(word.word)}” will be permanently deleted.</p>
      <div class="form-actions"><button class="secondary" data-action="close-modal">Cancel</button><button class="danger" data-action="confirm-delete">Delete word</button></div></div>`);
    return;
  }
  if (action === 'read') { openReadingMode(id); return; }
  if (action === 'reading-mode') { openReadingMode(id); return; }
  if (action === 'exit-reading') { closeReadingMode(); return; }
  if (action === 'reading-smaller' || action === 'reading-larger' || action === 'reading-font') {
    const overlay = $('#reading-overlay');
    if (!overlay) return;
    const prefs = readingPrefs();
    if (action === 'reading-smaller') prefs.size = Math.max(14, prefs.size - 2);
    if (action === 'reading-larger') prefs.size = Math.min(26, prefs.size + 2);
    if (action === 'reading-font') {
      prefs.serif = !prefs.serif;
      button.textContent = prefs.serif ? 'Sans' : 'Serif';
      button.setAttribute('aria-pressed', String(prefs.serif));
      overlay.classList.toggle('serif', prefs.serif);
    }
    overlay.style.setProperty('--reading-size', `${prefs.size}px`);
    saveReadingPrefs(prefs);
    return;
  }
  if (action === 'history') { await showHistory(id); return; }
  if (action === 'open-version') { await previewVersion(id, version); return; }
  if (action === 'restore-version' && requireConnection()) {
    await runAction(button, async () => {
      const versions = await firebase.getVersions(state.services, id);
      const match = versions.find(v => v.id === version);
      if (!match || !match.snapshot) throw new Error('Version snapshot is no longer available.');
      const s = match.snapshot;
      const snapshot = {
        title: s.title || '',
        date: s.date || today(),
        category: s.category || 'Miscellaneous',
        concept: s.concept || '',
        explanation: s.explanation || '',
        example: s.example || '',
        observation: s.observation || '',
        takeaway: s.takeaway || '',
        tags: Array.isArray(s.tags) ? s.tags : [],
        ...(s.bookmark !== undefined ? { bookmark: Boolean(s.bookmark) } : {}),
        ...(Array.isArray(s.sources) ? { sources: s.sources } : {})
      };
      await firebase.saveLearning(state.services, id, snapshot);
      clearDraft(id);
      toast('Version restored.');
      readEntry(id);
    });
    return;
  }
  if (action === 'pdf') { printEntry(id); return; }
  if (action === 'edit') {
    if (state.dirty && !await askPopup({ title:'Discard this draft?', message:'Your current unsaved draft will be kept in this browser.', confirm:'Discard changes', danger:true })) return;
    state.dirty = false; state.editing = id; closeModal(); go('add'); return;
  }
  if (action === 'cancel-edit') { go('learnings'); return; }
  if (action === 'discard-draft') {
    clearTimeout(draftTimer);
    clearDraft(state.editing);
    state.dirty = false;
    addForm();
    toast('Draft discarded.');
    return;
  }
  if (action === 'add-source') {
    const rows = $('#source-rows');
    if (!rows) return;
    if (rows.children.length >= 30) { toast('Use no more than 30 source references.', true); return; }
    rows.insertAdjacentHTML('beforeend', sourceRow());
    enhanceSelects(rows);
    state.dirty = true;
    scheduleDraft();
    return;
  }
  if (action === 'remove-source') {
    button.closest('.source-row')?.remove();
    state.dirty = true;
    scheduleDraft();
    return;
  }
  if (action === 'delete') {
    const entry = state.entries.find(e => e.id === id);
    if (entry) confirmDelete('learnings',id,entry.title); return;
  }
  if (action === 'restore-entry' && requireConnection()) {
    await runAction(button, async () => {
      await firebase.restoreLearning(state.services, id);
      toast('Learning restored.');
    });
    return;
  }
  if (action === 'purge-entry') {
    const entry = state.trash.find(e => e.id === id);
    if (!entry) return;
    modalAction = async () => {
      if (!requireConnection()) return;
      await firebase.purgeLearning(state.services, id);
      toast('Learning permanently deleted.');
    };
    showModal('Delete forever?', `<div class="dialog-form"><p>“${esc(entry.title)}” and its version history will be permanently deleted. This cannot be undone.</p>
      <div class="form-actions"><button class="secondary" data-action="close-modal">Cancel</button><button class="danger" data-action="confirm-delete">Delete forever</button></div></div>`);
    return;
  }
  if (action === 'empty-trash') {
    if (!state.trash.length) return;
    modalAction = async () => {
      if (!requireConnection()) return;
      await Promise.all(state.trash.map(e => firebase.purgeLearning(state.services, e.id)));
      toast('Trash bin emptied.');
    };
    showModal('Empty trash bin?', `<div class="dialog-form"><p>All ${state.trash.length} ${state.trash.length === 1 ? 'entry' : 'entries'} in the trash bin will be permanently deleted. This cannot be undone.</p>
      <div class="form-actions"><button class="secondary" data-action="close-modal">Cancel</button><button class="danger" data-action="confirm-delete">Empty trash</button></div></div>`);
    return;
  }
  if (action === 'heat-prev') { state.heatYear--; insights(); return; }
  if (action === 'heat-next') { state.heatYear++; insights(); return; }
  if (action === 'heat-day') {
    const [y,m] = date.split('-').map(Number);
    state.month = new Date(y,m-1,1);
    state.selected = date;
    go('calendar');
    return;
  }
  if (action === 'heat-month') {
    const [y,m] = month.split('-').map(Number);
    state.month = new Date(y,m-1,1);
    state.selected = `${month}-01`;
    go('calendar');
    return;
  }
  if (action === 'confirm-delete') {
    const fn = modalAction;
    if (fn) await runAction(button,async () => { await fn(); closeModal(); if (state.route === 'words') wordView(); if (state.route === 'quotes') quoteView(); }); return;
  }
  if (action === 'pin' && requireConnection()) {
    const entry = state.entries.find(e => e.id === id);
    if (entry) await runAction(button,async () => {
      await firebase.saveDocument(state.services,'learnings',id,{pinned:!entry.pinned});
      toast(entry.pinned ? 'Learning unpinned.' : 'Learning pinned.');
      if (modal.open) readEntry(id);
    });
    return;
  }
  if (action === 'bookmark' && requireConnection()) {
    const entry = state.entries.find(e => e.id === id);
    if (entry) await runAction(button,async () => {
      await firebase.saveDocument(state.services,'learnings',id,{bookmark:!entry.bookmark});
      toast(entry.bookmark ? 'Bookmark removed.' : 'Learning bookmarked.');
    });
    return;
  }
  if (action === 'filter-saved') { state.filters.saved = !state.filters.saved; learnings(); return; }
  if (action === 'clear-filters') { state.filters = {search:'',category:'',date:'',tag:'',sort:'new',saved:false}; learnings(); return; }
  if (action === 'category-open') {
    state.filters = {search:'',category:name,date:'',tag:'',sort:'new',saved:false}; go('learnings'); return;
  }
  if (action === 'add-category' && requireConnection()) {
    showModal('Custom category',`<form id="category-form" class="dialog-form"><div class="field"><label for="category-name">Category name</label>
      <input id="category-name" maxlength="60" required placeholder="Enter a category name"></div>
      <button class="primary" type="submit">Add category</button></form>`); return;
  }
  if (action === 'category-delete') {
    const cat = state.custom.find(c => c.id === id);
    if (!cat) return;
    if (state.entries.some(e => e.category === cat.name)) { toast('Move its learnings to another category first.',true); return; }
    confirmDelete('categories',id,cat.name); return;
  }
  if (action === 'select-day') { state.selected = date; calendarView(); return; }
  if (action === 'prev-month' || action === 'next-month') {
    state.month = new Date(state.month.getFullYear(),state.month.getMonth() + (action === 'next-month' ? 1 : -1),1);
    state.selected = dateKey(state.month); calendarView(); return;
  }
  if (action === 'export') { exportJSON(); return; }
});
document.addEventListener('input', event => {
  if (event.target.closest('#learning-form')) { state.dirty = true; scheduleDraft(); }
  if (event.target.closest('#word-form')) state.wordDirty = true;
  if (event.target.id === 'filter-search') { state.filters.search = event.target.value; renderResults(); }
  if (event.target.id === 'global-search') searchResults(event.target.value);
});
document.addEventListener('change', event => {
  const map = {'filter-category':'category','filter-date':'date','filter-tag':'tag','filter-sort':'sort'};
  if (map[event.target.id]) { state.filters[map[event.target.id]] = event.target.value; renderResults(); }
  if (event.target.closest('#learning-form')) { state.dirty = true; scheduleDraft(); }
  if (event.target.closest('#word-form')) state.wordDirty = true;
});
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!['learning-form','category-form','word-form','quote-form'].includes(form.id)) return;
  event.preventDefault();
  const button = form.querySelector('[type=submit]');
  if (!requireConnection()) return;
  if (form.id === 'word-form') {
    const word = $('#word-text').value.trim(), date = $('#word-date').value;
    const values = Object.fromEntries(wordFields.map(([id]) => [id,storeRichValue($('#word-'+id))]));
    if (!word || !date) { toast('Enter a word and date.',true); return; }
    if (values.meaning.replace(/^<!--mindfield-rich-->/,'').length < 1) { toast('Add the word meaning.',true); return; }
    if (Object.values(values).some(value => value.length > 20000)) { toast('Each word field must be under 20,000 characters.',true); return; }
    await runAction(button,async () => {
      const existing = state.editingWord ? state.words.find(w => w.id === state.editingWord) : state.words.find(w => w.date === date);
      await firebase.saveDocument(state.services,'words',existing?.id || null,{word,date,...values});
      state.editingWord = null; state.wordDirty = false; toast('Word saved.');
      wordView();
    });
    return;
  }
  if (form.id === 'quote-form') {
    const text = $('#quote-text').value.trim(), date = $('#quote-date').value;
    const tags = [...new Set($('#quote-tags').value.split(',').map(t => t.trim()).filter(Boolean))];
    if (!text || !date) { toast('Enter a quote and date.',true); return; }
    if (tags.length > 100) { toast('Use no more than 100 tags.',true); return; }
    await runAction(button,async () => {
      await firebase.saveDocument(state.services,'quotes',state.editingQuote,{text,author:$('#quote-author').value.trim(),source:$('#quote-source').value.trim(),date,tags});
      state.editingQuote = null; toast('Quote saved.'); quoteView();
    });
    return;
  }
  if (form.id === 'category-form') {
    const name = $('#category-name').value.trim();
    if (!name || categories().some(c => c.toLowerCase() === name.toLowerCase())) { toast('Choose a unique category name.',true); return; }
    await runAction(button,async () => {
      await firebase.saveDocument(state.services,'categories',null,{name});
      closeModal(); toast('Category added.');
    }); return;
  }
  const values = new FormData(form), concept = cleanHTML($('#concept').innerHTML);
  if (!String(values.get('title')).trim() || !plain(concept).trim()) { toast('Add a title and main learning concept.',true); return; }
  if (concept.length > 100000) { toast('The main concept is too long. Shorten it before saving.',true); return; }
  const reflectionData = Object.fromEntries(reflections.map(([id]) => [id,storeRichValue(document.getElementById(id))]));
  if (Object.values(reflectionData).some(value => value.length > 20000)) {
    toast('Each reflection must be under 20,000 characters including formatting.',true); return;
  }
  const rawSources = readSources();
  if (rawSources.length > 30) { toast('Use no more than 30 source references.', true); return; }
  const sources = [];
  for (const s of rawSources) {
    if (!s.title && !s.author && !s.url) continue;
    if (!s.title) { toast('Add a title for each source reference.', true); return; }
    if (s.url && !sourceURL(s.url)) { toast('Source links must be valid http or https URLs.', true); return; }
    sources.push({ type: s.type || 'Book', title: s.title, author: s.author || '', url: s.url ? sourceURL(s.url) : '' });
  }
  const data = {
    title:String(values.get('title')).trim(), date:values.get('date'), category:values.get('category'), concept,
    ...reflectionData,
    sources,
    tags:[...new Set(String(values.get('tags') || '').split(',').map(t => t.trim()).filter(Boolean))]
  };
  if (data.tags.length > 100) { toast('Use no more than 100 tags.',true); return; }
  await runAction(button,async () => {
    const editedId = state.editing;
    await firebase.saveLearning(state.services,editedId,data);
    clearTimeout(draftTimer);
    clearDraft(editedId);
    state.dirty = false; state.editing = null; go('learnings'); toast('Learning saved.');
  });
});
$('#menu-toggle').innerHTML = icon('sidebar');
$('#menu-toggle').addEventListener('click',toggleSidebar);
$('#sidebar-close').innerHTML = icon('close');
$('#sidebar-close').addEventListener('click',() => { setMenu(false); $('#menu-toggle').focus(); });
mobileNavigation.addEventListener('change',() => setMenu(false));
$('#scrim').addEventListener('click',() => setMenu(false));
$('#search-icon').innerHTML = icon('search');
if (!/Mac|iPhone|iPad/i.test(navigator.platform)) $('#quick-search kbd').textContent = 'Ctrl K';
$('#mobile-search').innerHTML = icon('search');
$('#quick-search').addEventListener('click',searchModal);
$('#mobile-search').addEventListener('click',searchModal);
document.addEventListener('click', event => {
  if (event.target.closest('#theme-toggle')) {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('mindfield-theme',theme); } catch {}
    settingsView();
  }
});
document.addEventListener('keydown',event => {
  if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 's' && !event.altKey && !event.metaKey) {
    event.preventDefault(); if (!event.repeat) toggleSidebar(); return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); searchModal(); }
  if (event.key === 'Escape') { closeReadingMode(); setMenu(false); }
});
modal.addEventListener('close',() => { modalAction = null; });
window.addEventListener('beforeunload',event => {
  if (state.dirty) {
    if (state.route === 'add') {
      const data = formDraftData();
      if (data) writeDraft(state.editing,data);
    }
  }
});
window.addEventListener('hashchange',changeRoute);

async function startFirebase() {
  if (!firebase.configured) {
    state.loading = false; state.loadError = 'Add your Firebase configuration to firebase-config.js.';
    render(); return;
  }
  state.loading = true;
  try {
    state.services = await firebase.connect();
    const update = name => {
      // Release the full-screen loader as soon as Firestore delivers the first
      // collection snapshot; the other listeners continue filling in live.
      state.loading = false;
      const isLoading = state.loading && !state.loadError;
      document.body.classList.toggle('app-loading',isLoading);
      const loadingScreen = $('#loading-screen');
      if (loadingScreen) loadingScreen.hidden = !isLoading;
      // Keep an open writing form intact during live updates.
      if (state.route !== 'add') render();
      else {
        renderChrome();
        const select = $('#category');
        if (select && name === 'categories') {
          select.innerHTML = options(categories(),select.value,'Choose a category');
          refreshSelect(select);
        }
      }
    };
    const failed = error => {
      state.loading = false; state.loadError = 'Could not load the global journal. ' + errorMessage(error);
      if (state.route !== 'add') render(); else toast(state.loadError,true);
    };
    unsubscribers.push(firebase.watchCollection(state.services,'learnings',items => {
      state.entries = items.filter(item => !item.deletedAt);
      state.trash = items.filter(item => item.deletedAt);
      update('learnings');
    },failed));
    unsubscribers.push(firebase.watchCollection(state.services,'categories',items => { state.custom = items; update('categories'); },failed));
    unsubscribers.push(firebase.watchCollection(state.services,'words',items => {
      state.words = items;
      update('words');
    },failed));
    unsubscribers.push(firebase.watchCollection(state.services,'quotes',items => {
      state.quotes = items;
      update('quotes');
    },failed));
  } catch (error) {
    state.loading = false; state.loadError = 'Could not connect to Firebase. ' + errorMessage(error);
    if (state.route === 'add') { renderChrome(); toast(state.loadError,true); } else render();
  }
}
try {
  document.documentElement.dataset.theme = localStorage.getItem('mindfield-theme') || 'light';
  sidebarHidden = localStorage.getItem('mindfield-sidebar-hidden') === 'true';
} catch {}
syncSidebar();
const initial = location.hash.slice(1);
if (routes.some(r => r[0] === initial)) state.route = initial;
state.selected = today();
state.wordDate = today();
render();
startFirebase();
