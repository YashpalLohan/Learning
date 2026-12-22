import { icon } from './icons.js';

const controls = new WeakMap();
let openControl = null;
let nextId = 0;

function close(control = openControl) {
  if (!control) return;
  control.wrapper.classList.remove('is-open', 'opens-up');
  control.trigger.setAttribute('aria-expanded', 'false');
  control.trigger.removeAttribute('aria-activedescendant');
  control.list.hidden = true;
  if (openControl === control) openControl = null;
}
function highlight(control, index) {
  const enabled = [...control.select.options].map((option, i) => option.disabled ? -1 : i).filter(i => i >= 0);
  if (!enabled.includes(index)) index = enabled[0] ?? -1;
  control.active = index;
  [...control.list.children].forEach((item, i) => item.classList.toggle('is-active', i === index));
  if (index >= 0) {
    control.trigger.setAttribute('aria-activedescendant', control.list.children[index].id);
    control.list.children[index].scrollIntoView({ block: 'nearest' });
  }
}
function open(control) {
  if (control.select.disabled) return;
  if (openControl && openControl !== control) close();
  openControl = control;
  const rect = control.trigger.getBoundingClientRect();
  const height = Math.min(250, control.select.options.length * 39 + 12);
  control.wrapper.classList.toggle('opens-up', window.innerHeight - rect.bottom < height && rect.top > window.innerHeight - rect.bottom);
  control.wrapper.classList.toggle('align-right', rect.left + Math.max(rect.width, 180) > window.innerWidth - 12);
  control.wrapper.classList.add('is-open');
  control.list.hidden = false;
  control.trigger.setAttribute('aria-expanded', 'true');
  highlight(control, control.select.selectedIndex);
}
function choose(control, index) {
  const option = control.select.options[index];
  if (!option || option.disabled) return;
  const changed = control.select.selectedIndex !== index;
  control.select.selectedIndex = index;
  refreshSelect(control.select);
  close(control);
  control.trigger.focus();
  if (changed) control.select.dispatchEvent(new Event('change', { bubbles: true }));
}

export function refreshSelect(select) {
  const control = controls.get(select);
  if (!control) return;
  control.trigger.querySelector('.select-value').textContent = select.selectedOptions[0]?.textContent || 'Choose an option';
  control.trigger.disabled = select.disabled;
  control.list.replaceChildren();
  [...select.options].forEach((option, i) => {
    const item = document.createElement('div');
    item.id = control.list.id + '-option-' + i;
    item.className = 'select-option';
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(option.selected));
    if (option.disabled) item.setAttribute('aria-disabled', 'true');
    const label = document.createElement('span');
    label.textContent = option.textContent;
    item.append(label);
    if (option.selected && option.value) item.insertAdjacentHTML('beforeend', icon('check'));
    item.addEventListener('click', () => choose(control, i));
    control.list.append(item);
  });
}

export function enhanceSelects(root = document) {
  if (openControl && !openControl.wrapper.isConnected) close();
  root.querySelectorAll('select').forEach(select => {
    if (controls.has(select) || select.multiple || select.size > 1) return;
    const id = 'journal-select-' + (++nextId);
    const wrapper = document.createElement('div');
    wrapper.className = 'select-field';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.id = id + '-trigger';
    trigger.className = 'select-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-controls', id);
    const labels = [...select.labels || []];
    const label = select.getAttribute('aria-label') || labels.map(el => el.textContent.trim()).join(' ') || 'Choose an option';
    // Labels must activate the styled control, never the hidden native select.
    labels.forEach(el => { el.htmlFor = trigger.id; });
    trigger.setAttribute('aria-label', label);
    trigger.innerHTML = '<span class="select-value"></span><span class="select-chevron">' + icon('chevron') + '</span>';
    const list = document.createElement('div');
    list.id = id;
    list.className = 'select-options';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', label);
    list.hidden = true;
    select.before(wrapper);
    wrapper.append(select, trigger, list);
    select.classList.add('native-select');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    const control = { select, wrapper, trigger, list, active: -1, typed: '', timer: null };
    controls.set(select, control);
    refreshSelect(select);
    trigger.addEventListener('click', () => openControl === control ? close(control) : open(control));
    trigger.addEventListener('keydown', event => {
      const key = event.key;
      if (key === 'Escape' && openControl === control) {
        event.preventDefault(); event.stopPropagation(); close(control); return;
      }
      if (key === 'Tab') { close(control); return; }
      if (['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(key)) {
        event.preventDefault();
        const wasOpen = openControl === control;
        if (!wasOpen) open(control);
        if (key === 'Enter' || key === ' ') {
          if (wasOpen) choose(control, control.active);
          return;
        }
        const enabled = [...select.options].map((o,i) => o.disabled ? -1 : i).filter(i => i >= 0);
        if (!enabled.length) return;
        const pos = enabled.indexOf(control.active);
        const index = key === 'Home' ? enabled[0] : key === 'End' ? enabled.at(-1)
          : enabled[(pos + (key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length];
        highlight(control, index);
      } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        clearTimeout(control.timer);
        control.typed += key.toLowerCase();
        control.timer = setTimeout(() => { control.typed = ''; }, 650);
        if (openControl !== control) open(control);
        const index = [...select.options].findIndex(o => !o.disabled && o.textContent.toLowerCase().startsWith(control.typed));
        if (index >= 0) highlight(control, index);
      }
    });
    select.addEventListener('change', () => refreshSelect(select));
    select.addEventListener('focus', () => trigger.focus());
    select.addEventListener('invalid', event => {
      event.preventDefault();
      trigger.setAttribute('aria-invalid', 'true');
      trigger.focus();
      open(control);
    });
    select.addEventListener('change', () => trigger.removeAttribute('aria-invalid'));
  });
}

document.addEventListener('pointerdown', event => {
  if (openControl && !openControl.wrapper.contains(event.target)) close();
});
window.addEventListener('resize', () => close());
