const prefix = 'mindfield-draft-v1:';
export function readDraft(id) {
  try {
    const value = JSON.parse(localStorage.getItem(prefix + (id || 'new')));
    return value && typeof value.data === 'object' ? value : null;
  } catch { return null; }
}
export function writeDraft(id, data) {
  try {
    localStorage.setItem(prefix + (id || 'new'),JSON.stringify({ savedAt:new Date().toISOString(), data }));
    return true;
  } catch { return false; }
}
export function clearDraft(id) {
  try { localStorage.removeItem(prefix + (id || 'new')); } catch {}
}
