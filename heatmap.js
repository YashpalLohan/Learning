function key(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
export function yearlyHeatmap(entries, year) {
  const counts = new Map();
  entries.forEach(e => counts.set(e.date,(counts.get(e.date) || 0)+1));
  let total = 0;
  const months = Array.from({length: 12}, (_, m) => {
    const first = new Date(year, m, 1, 12);
    const days = new Date(year, m + 1, 0).getDate();
    const offset = first.getDay();
    let cells = '<span class="heat-cell blank"></span>'.repeat(offset);
    let monthTotal = 0;
    for (let d = 1; d <= days; d++) {
      const date = new Date(year, m, d, 12), day = key(date), count = counts.get(day) || 0;
      monthTotal += count;
      total += count;
      const level = count === 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : count <= 4 ? 3 : 4;
      const label = `${date.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}, ${count} ${count === 1 ? 'learning' : 'learnings'}`;
      cells += `<button class="heat-cell level-${level}" data-action="heat-day" data-date="${day}" title="${label}" aria-label="${label}"></button>`;
    }
    const name = first.toLocaleDateString(undefined, { month: 'short' });
    const monthKey = `${year}-${String(m + 1).padStart(2, '0')}`;
    return `<div class="heat-month-block">
      <button class="heat-month-head" data-action="heat-month" data-month="${monthKey}" title="${name} ${year}: ${monthTotal} ${monthTotal === 1 ? 'learning' : 'learnings'}">
        <span>${name}</span><strong>${monthTotal}</strong>
      </button>
      <div class="heat-grid">${cells}</div>
    </div>`;
  }).join('');
  return `<section class="panel heat-panel"><div class="panel-heading"><div><h2>Yearly activity</h2><p>${total} ${total === 1 ? 'learning' : 'learnings'} in ${year}</p></div>
    <div class="card-actions"><button class="icon-button" data-action="heat-prev" aria-label="Previous year">‹</button>
    <strong>${year}</strong><button class="icon-button" data-action="heat-next" aria-label="Next year">›</button></div></div>
    <div class="heat-months-grid">${months}</div>
    <div class="heat-legend">Less ${[0,1,2,3,4].map(n => `<span class="heat-cell level-${n}"></span>`).join('')} More</div></section>`;
}
