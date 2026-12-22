const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const types = ['Book','Article','Podcast','Video','Other'];
export function sourceURL(value) {
  try {
    const url = new URL(value);
    return ['http:','https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
export function sourceRow(source = {}) {
  return `<div class="source-row">
    <div class="field"><span class="field-label">Type</span><select data-source="type" aria-label="Source type">${types.map(t => `<option ${t === source.type ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="field"><label>Title<input data-source="title" maxlength="200" required value="${esc(source.title)}" placeholder="Source title"></label></div>
    <div class="field"><label>Author / creator<input data-source="author" maxlength="160" value="${esc(source.author)}" placeholder="Optional"></label></div>
    <div class="field"><label>Link<input data-source="url" type="url" maxlength="1000" value="${esc(source.url)}" placeholder="https://…"></label></div>
    <button type="button" class="secondary" data-action="remove-source">Remove</button></div>`;
}
export function sourceEditor(sources = []) {
  return `<section class="field full"><div class="section-heading source-heading"><div><h2>Source references</h2><p>Books, articles, podcasts and videos behind this learning.</p></div>
    <button type="button" class="secondary" data-action="add-source">Add source</button></div>
    <div id="source-rows">${(Array.isArray(sources) ? sources : []).map(sourceRow).join('')}</div></section>`;
}
export function readSources() {
  return [...document.querySelectorAll('.source-row')].map(row => Object.fromEntries(
    [...row.querySelectorAll('[data-source]')].map(el => [el.dataset.source,el.value.trim()])
  ));
}
export function sourceDisplay(sources) {
  if (!Array.isArray(sources) || !sources.length) return '';
  return `<section class="reading-section"><h3>Source references</h3><ul>${sources.map(s => {
    const url = sourceURL(s.url);
    return `<li>${esc(s.type)} · ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>` : esc(s.title)}${s.author ? ' · ' + esc(s.author) : ''}</li>`;
  }).join('')}</ul></section>`;
}
