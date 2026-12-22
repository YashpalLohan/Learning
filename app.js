import { icon } from './icons.js';
import { mindArt } from './art.js';
import { enhanceSelects, refreshSelect } from './dropdowns.js';
import { cleanHTML, editorToolbar, attachEditor, richValue, storeRichValue } from './editor.js';
import * as firebase from './firebase.js';

const $ = selector => document.querySelector(selector);
const main = $('#main'), modal = $('#modal'), modalContent = $('#modal-content');
const defaults = ['Cognitive Psychology','Social Psychology','Behavioral Psychology','Emotional Intelligence','Human Behavior','Personality Psychology','Mental Models','Relationships','Neuroscience','Self-Awareness','Decision Making','Miscellaneous'];
const routes = [
  ['dashboard','Dashboard','home'], ['learnings','My Learnings','book'], ['add','Add Learning','pen'],
  ['categories','Categories','layers'], ['calendar','Learning Calendar','calendar'], ['insights','Insights','chart']
];
const state = {
  route: 'dashboard', services: null, entries: [], custom: [], loading: firebase.configured, loadError: '',
  editing: null, dirty: false, month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  selected: '', filters: { search: '', category: '', date: '', tag: '', sort: 'new', saved: false }
};
let unsubscribers = [], modalAction = null;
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
  return [...entries].sort((a,b) => (newest ? -1 : 1) * ((a.date || '').localeCompare(b.date || '') || (a.id || '').localeCompare(b.id || '')));
}
function streak() {
  const days = new Set(state.entries.map(e => e.date));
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
function requireConnection() {
  if (state.services && !state.loading && !state.loadError) return true;
  toast(state.loadError || 'The journal is connecting. Please try again shortly.',true);
  return false;
}
function renderChrome() {
  $('#navigation').innerHTML = routes.map(([id,label,ic]) => `<a class="nav-link ${state.route === id ? 'active' : ''}" href="#${id}" ${state.route === id ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`).join('');
  $('#crumb').textContent = routes.find(r => r[0] === state.route)?.[1] || 'Dashboard';
  $('#theme-toggle').innerHTML = `${icon('moon')}<span>Dark mode</span><span class="switch" aria-hidden="true"></span>`;
  $('#theme-toggle').setAttribute('aria-pressed', String(document.documentElement.dataset.theme === 'dark'));
  $('#account').innerHTML = `<div class="account-button"><span class="avatar">${icon('user')}</span><span class="account-text"><strong>Global journal</strong><small>${state.loadError ? 'Connection error' : state.loading ? 'Connecting…' : 'Public read &amp; write'}</small></span></div>`;
}
function stat(ic, value, label) {
  return `<div class="card stat"><span class="stat-icon">${icon(ic)}</span><div><div class="stat-value">${esc(value)}</div><div class="stat-label">${label}</div></div></div>`;
}
function empty(ic, title, detail, action = '') {
  return `<div class="empty"><span class="empty-icon">${icon(ic)}</span><h3>${esc(title)}</h3><p>${esc(detail)}</p>${action}</div>`;
}
function chart(days = 7) {
  const end = today();
  const data = Array.from({length: days}, (_,i) => {
    const key = shiftDay(end, i-days+1);
    return { key, count: state.entries.filter(e => e.date === key).length };
  });
  const max = Math.max(1, ...data.map(d => d.count));
  return `<div class="chart" role="img" aria-label="${esc(data.map(d => prettyDate(d.key) + ': ' + d.count).join(', '))}">${data.map(d => `<div class="chart-col" title="${esc(prettyDate(d.key))}: ${d.count}"><div class="bar-track"><span class="bar ${d.key === end ? 'today' : ''}" style="height:${d.count ? Math.max(5,d.count/max*92) : 0}%;${d.count ? '' : 'opacity:.35'}"></span></div><small>${esc(prettyDate(d.key,{weekday:'short'}))}</small></div>`).join('')}</div>`;
}
function row(entry) {
  return `<button class="entry-row" data-action="read" data-id="${esc(entry.id)}">${icon('file')}<span><strong>${esc(entry.title)}</strong><small>${esc(entry.category)} · ${esc(prettyDate(entry.date))}</small></span><span class="end">${icon('chevron')}</span></button>`;
}
function dashboard() {
  const recent = [...state.entries].sort((a,b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0) || (b.date || '').localeCompare(a.date || '')).slice(0,3);
  const weekCount = state.entries.filter(e => e.date >= shiftDay(today(),-6) && e.date <= today()).length;
  main.innerHTML = `<section class="hero"><div class="hero-copy"><div class="eyebrow">${esc(prettyDate(today(),{weekday:'long',month:'long',day:'numeric'}).toUpperCase())}</div>
    <h1>Welcome to Mindfield.</h1><p>Your personal space to explore psychology, capture insights, and connect ideas over time.</p>
    <a class="primary" href="#add">${icon('plus')} Quick Add Learning</a></div>${mindArt()}</section>
    <div class="section-heading"><div><h2>Journal overview</h2><p>A snapshot of your learning journey.</p></div></div>
    <section class="stats" aria-label="Journal statistics">${stat('book',state.entries.length,'Total learnings')}${stat('flame',streak() + ' days','Learning streak')}${stat('layers',categories().length,'Categories')}</section>
    <div class="dashboard-grid">
      <section class="panel"><div class="panel-heading"><div><h2>Learning activity</h2><p>Your last seven days</p></div><span class="pill">7 days</span></div>
        ${chart()}<p class="chart-foot">${weekCount} ${weekCount === 1 ? 'learning' : 'learnings'} in the last seven days</p></section>
      <section class="panel"><div class="panel-heading"><div><h2>Recent learnings</h2><p>Latest journal entries</p></div><a class="text-link" href="#learnings">View all ${icon('arrow')}</a></div>
      ${recent.length ? `<div class="entry-list">${recent.map(row).join('')}</div>` : `<div class="empty recent-empty"><span class="empty-icon">${icon('book')}</span><h3>No entries yet</h3><p>Your recent learnings will appear here once you save your first entry.</p></div>`}</section>
    </div>`;
  if (state.loading) main.insertAdjacentHTML('afterbegin','<p class="notice" role="status">Loading your journal…</p>');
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
  return [entry.title,entry.category,entry.concept,entry.explanation,entry.example,entry.observation,entry.takeaway,...(entry.tags || [])].map(plain).join(' ').toLowerCase().includes(query.trim().toLowerCase());
}
function learningCard(e) {
  return `<article class="card learning-card"><div class="card-meta"><span class="pill">${esc(e.category)}</span><span class="muted">${esc(prettyDate(e.date))}</span></div>
    <h2>${esc(e.title)}</h2><p>${esc(plain(e.concept).slice(0,180))}${plain(e.concept).length > 180 ? '…' : ''}</p>
    <div class="tags">${(e.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    <div class="card-actions"><button class="text-link" data-action="read" data-id="${esc(e.id)}">Read entry ${icon('arrow')}</button>
    <button class="icon-button" data-action="bookmark" data-id="${esc(e.id)}" aria-label="${e.bookmark ? 'Remove bookmark' : 'Bookmark entry'}" aria-pressed="${Boolean(e.bookmark)}">${icon('bookmark')}</button>
    <button class="icon-button" data-action="edit" data-id="${esc(e.id)}" aria-label="Edit entry">${icon('pen')}</button>
    <button class="icon-button" data-action="delete" data-id="${esc(e.id)}" aria-label="Delete entry">${icon('trash')}</button></div></article>`;
}
function renderResults() {
  if (!$('#results')) return;
  const f = state.filters;
  const entries = sorted(state.entries.filter(e => matches(e,f.search) && (!f.category || e.category === f.category) && (!f.date || e.date === f.date) && (!f.tag || (e.tags || []).includes(f.tag)) && (!f.saved || e.bookmark)), f.sort === 'new');
  $('#results').innerHTML = state.loading ? '<p role="status">Loading your journal…</p>' : entries.length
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
function addForm() {
  const e = state.entries.find(item => item.id === state.editing) || {};
  main.innerHTML = heading(state.editing ? 'Edit Learning' : 'Add Learning','Capture a concept, an example, and your own reflections.') +
    `<form id="learning-form" class="panel form-panel">
      <div class="form-grid">
      <div class="form-top full">
        ${field('title','Title',`<input id="title" name="title" maxlength="160" required placeholder="Give this learning a title" value="${esc(e.title)}">`)}
        ${field('category','Category',`<select id="category" name="category" required>${options(categories(),e.category || '', 'Choose a category')}</select>`)}
        ${field('date','Date',`<input id="date" name="date" type="date" min="0001-01-01" max="9999-12-31" required value="${esc(e.date || today())}">`)}
        ${field('tags','Tags',`<input id="tags" name="tags" maxlength="500" placeholder="Add tags" value="${esc((e.tags || []).join(', '))}">`)}
      </div>
      ${editorField('concept','Main Learning / Concept',cleanHTML(e.concept),true)}
      ${reflections.map(([id,label]) => editorField(id,label,richValue(e[id]))).join('')}
      </div><div class="form-actions"><button type="button" class="secondary" data-action="cancel-edit">Cancel</button>
      <button class="primary" type="submit">${icon('check')} Save learning</button></div></form>`;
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
  const monthlyCount = state.entries.filter(e => e.date?.startsWith(monthPrefix)).length;
  const marked = new Set(state.entries.map(e => e.date));
  const days = Array.from({length:length}, (_,i) => {
    const key = dateKey(new Date(year,month,i+1));
    return `<button class="day ${marked.has(key) ? 'has-entry' : ''} ${state.selected === key ? 'selected' : ''} ${today() === key ? 'today' : ''}" data-action="select-day" data-date="${key}" aria-label="${esc(prettyDate(key))}${marked.has(key) ? ', has learnings' : ''}" aria-pressed="${state.selected === key}">${i+1}</button>`;
  }).join('');
  main.innerHTML = heading('Learning Calendar','Revisit your journal by date.') +
    `<div class="split"><section class="panel"><div class="panel-heading"><div><h2>${esc(first.toLocaleDateString(undefined,{month:'long',year:'numeric'}))}</h2><p>${monthlyCount} learnings this month</p></div>
      <div class="card-actions"><button class="icon-button" data-action="prev-month" aria-label="Previous month">${icon('left')}</button><button class="icon-button" data-action="next-month" aria-label="Next month">${icon('chevron')}</button></div></div>
      <div class="calendar-grid">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => `<div class="weekday">${d}</div>`).join('')}${'<span></span>'.repeat(first.getDay())}${days}</div></section>
      <section class="panel"><div class="panel-heading"><div><h2>${esc(prettyDate(state.selected))}</h2><p>Selected day</p></div></div>
      ${selectedEntries.length ? `<div class="entry-list">${selectedEntries.map(row).join('')}</div>` : empty('calendar','No learnings on this day','Choose a highlighted date to revisit its entries.')}</section></div>`;
}
function distribution() {
  const data = counts(state.entries,'category'), max = Math.max(1,...data.map(d => d[1]));
  return data.length ? `<div class="distribution">${data.map(([name,n]) => `<div><div class="dist-label"><span>${esc(name)}</span><strong>${n}</strong></div><div class="track"><span style="width:${n/max*100}%"></span></div></div>`).join('')}</div>` : empty('chart','No category activity yet','Your distribution will appear as you record learnings.');
}
function insights() {
  const most = counts(state.entries,'category')[0]?.[0] || '—';
  const month = state.entries.filter(e => e.date?.startsWith(today().slice(0,7))).length;
  main.innerHTML = heading('Insights','A clear view of your learning habits.',
    `<button class="secondary" data-action="export">${icon('download')} Export JSON</button>`) +
    `<section class="stats">${stat('book',state.entries.length,'Total learnings')}${stat('flame',streak() + ' days','Current streak')}${stat('calendar',month,'This month')}</section>
      <div class="dashboard-grid"><section class="panel"><div class="panel-heading"><div><h2>Weekly activity</h2><p>Last seven days</p></div></div>${chart()}</section>
      <section class="panel"><div class="panel-heading"><div><h2>Most studied</h2><p>Your leading category</p></div></div><h3>${esc(most)}</h3></section></div>
      <section class="panel" style="margin-top:22px"><div class="panel-heading"><div><h2>Category distribution</h2><p>Learnings by topic</p></div></div>${distribution()}</section>`;
}
function render() {
  renderChrome();
  if (state.route === 'dashboard') dashboard();
  if (state.route === 'learnings') learnings();
  if (state.route === 'add') addForm();
  if (state.route === 'categories') categoryView();
  if (state.route === 'calendar') calendarView();
  if (state.route === 'insights') insights();
  if (state.loadError) main.insertAdjacentHTML('afterbegin',`<div class="notice" role="alert">${esc(state.loadError)} <button class="text-link" data-action="reload">Reload</button></div>`);
}
function readEntry(id) {
  const e = state.entries.find(item => item.id === id);
  if (!e) return;
  const sections = [['Main Learning / Concept',cleanHTML(e.concept)], ...reflections.filter(([id]) => e[id]).map(([id,label]) => [label,richValue(e[id])])];
  const content = `<div class="card-meta"><span class="pill">${esc(e.category)}</span><span class="muted">${esc(prettyDate(e.date))}</span></div>
    ${sections.map(([label,value]) => `<section class="reading-section"><h3>${label}</h3><div style="white-space:pre-wrap">${value}</div></section>`).join('')}
    <div class="tags" style="margin-top:18px">${(e.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    <div class="form-actions"><button class="secondary" data-action="pdf" data-id="${esc(id)}">${icon('download')} Save as PDF</button>
    <button class="primary" data-action="edit" data-id="${esc(id)}">${icon('pen')} Edit</button></div>`;
  showModal(e.title,content,{reading:true});
}
function confirmDelete(type,id,name) {
  modalAction = async () => {
    if (!requireConnection()) return;
    await firebase.deleteDocument(state.services,type,id);
    toast(type === 'learnings' ? 'Learning deleted.' : 'Category deleted.');
  };
  showModal(type === 'learnings' ? 'Delete learning?' : 'Delete category?',`<div class="dialog-form"><p>“${esc(name)}” will be permanently deleted.</p>
    <div class="form-actions"><button class="secondary" data-action="close-modal">Cancel</button><button class="danger" data-action="confirm-delete">Delete</button></div></div>`);
}
function searchModal() {
  showModal('Quick search',`<div class="dialog-form"><input id="global-search" type="search" aria-label="Search your journal" placeholder="Search your learnings…" autofocus><div id="search-results" class="entry-list"></div></div>`);
  searchResults('');
}
function searchResults(query) {
  const result = $('#search-results');
  if (!result) return;
  const list = sorted(state.entries.filter(e => matches(e,query))).slice(0,8);
  result.innerHTML = list.length ? list.map(row).join('') : '<p class="muted">No learnings found.</p>';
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
function changeRoute() {
  const next = location.hash.slice(1);
  const route = routes.some(r => r[0] === next) ? next : 'dashboard';
  if (route === state.route) { setMenu(false); return; }
  if (state.dirty && !window.confirm('Discard your unsaved changes?')) {
    history.replaceState(null,'','#' + state.route); return;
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
  const { action, id, name, date } = button.dataset;
  if (action === 'reload') { location.reload(); return; }
  if (action === 'close-modal') { closeModal(); return; }
  if (action === 'read') { readEntry(id); return; }
  if (action === 'pdf') { printEntry(id); return; }
  if (action === 'edit') {
    if (state.dirty && !window.confirm('Discard your unsaved changes?')) return;
    state.dirty = false; state.editing = id; closeModal(); go('add'); return;
  }
  if (action === 'cancel-edit') { go('learnings'); return; }
  if (action === 'delete') {
    const entry = state.entries.find(e => e.id === id);
    if (entry) confirmDelete('learnings',id,entry.title); return;
  }
  if (action === 'confirm-delete') {
    const fn = modalAction;
    if (fn) await runAction(button,async () => { await fn(); closeModal(); }); return;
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
  if (event.target.closest('#learning-form')) state.dirty = true;
  if (event.target.id === 'filter-search') { state.filters.search = event.target.value; renderResults(); }
  if (event.target.id === 'global-search') searchResults(event.target.value);
});
document.addEventListener('change', event => {
  const map = {'filter-category':'category','filter-date':'date','filter-tag':'tag','filter-sort':'sort'};
  if (map[event.target.id]) { state.filters[map[event.target.id]] = event.target.value; renderResults(); }
  if (event.target.closest('#learning-form')) state.dirty = true;
});
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!['learning-form','category-form'].includes(form.id)) return;
  event.preventDefault();
  const button = form.querySelector('[type=submit]');
  if (!requireConnection()) return;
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
  const data = {
    title:String(values.get('title')).trim(), date:values.get('date'), category:values.get('category'), concept,
    ...reflectionData,
    tags:[...new Set(String(values.get('tags') || '').split(',').map(t => t.trim()).filter(Boolean))]
  };
  if (data.tags.length > 100) { toast('Use no more than 100 tags.',true); return; }
  await runAction(button,async () => {
    await firebase.saveDocument(state.services,'learnings',state.editing,data);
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
$('#theme-toggle').addEventListener('click',() => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('mindfield-theme',theme); } catch {}
  renderChrome();
});
document.addEventListener('keydown',event => {
  if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 's' && !event.altKey && !event.metaKey) {
    event.preventDefault(); if (!event.repeat) toggleSidebar(); return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); searchModal(); }
  if (event.key === 'Escape') setMenu(false);
});
modal.addEventListener('close',() => { modalAction = null; });
window.addEventListener('beforeunload',event => { if (state.dirty) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('hashchange',changeRoute);

async function startFirebase() {
  if (!firebase.configured) {
    state.loading = false; state.loadError = 'Add your Firebase configuration to firebase-config.js.';
    render(); return;
  }
  state.loading = true;
  try {
    state.services = await firebase.connect();
    const received = new Set();
    const update = name => {
      received.add(name);
      if (received.size >= 2) state.loading = false;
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
    unsubscribers.push(firebase.watchCollection(state.services,'learnings',items => { state.entries = items; update('learnings'); },failed));
    unsubscribers.push(firebase.watchCollection(state.services,'categories',items => { state.custom = items; update('categories'); },failed));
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
render();
startFirebase();
