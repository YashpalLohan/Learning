const escapeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function safeURL(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

// Keep only the formatting used by the editor, including safe web links.
export function cleanHTML(value) {
  const doc = new DOMParser().parseFromString(String(value || ''), 'text/html');
  const allowed = new Set(['P','DIV','BR','B','STRONG','I','EM','U','S','STRIKE','DEL','UL','OL','LI','H1','H2','H3','H4','BLOCKQUOTE','CODE','MARK']);
  function clean(node) {
    if (node.nodeType === Node.TEXT_NODE) return escapeText(node.textContent);
    if (node.nodeType !== Node.ELEMENT_NODE || ['SCRIPT','STYLE'].includes(node.tagName)) return '';
    const children = [...node.childNodes].map(clean).join('');
    if (node.tagName === 'A') {
      const href = safeURL(node.getAttribute('href'));
      return href ? `<a href="${escapeText(href)}" target="_blank" rel="noopener noreferrer">${children}</a>` : children;
    }
    if (!allowed.has(node.tagName)) return children;
    const tag = node.tagName.toLowerCase();
    return tag === 'br' ? '<br>' : `<${tag}>${children}</${tag}>`;
  }
  return [...doc.body.childNodes].map(clean).join('');
}

// Older reflection fields were stored as plain text. Mark formatted values so
// existing text containing HTML characters remains readable as written.
const richPrefix = '<!--mindfield-rich-->';
export function richValue(value) {
  const text = String(value || '');
  return text.startsWith(richPrefix) ? cleanHTML(text.slice(richPrefix.length)) : escapeText(text);
}
export function storeRichValue(editor) {
  const html = cleanHTML(editor.innerHTML);
  const text = new DOMParser().parseFromString(html, 'text/html').body.textContent;
  return text.trim() ? richPrefix + html : '';
}

const groups = [
  [['bold','Bold','<b>B</b>'],['italic','Italic','<i>I</i>'],['underline','Underline','<u>U</u>'],['strikeThrough','Strikethrough','<s>S</s>']],
  [['heading1','Heading 1','H1'],['heading2','Heading 2','H2'],['heading','Heading 3','H3'],['subheading','Heading 4','H4'],['quote','Block quote','“ Quote']],
  [['insertUnorderedList','Bulleted list','• List'],['insertOrderedList','Numbered list','1. List']],
  [['highlight','Highlight selection','Highlight'],['code','Inline code','&lt;/&gt;'],['link','Insert link','Link']],
  [['undo','Undo','↶'],['redo','Redo','↷'],['clear','Clear formatting','Clear']]
];
export function editorToolbar() {
  return groups.map(group => `<span class="tool-group">${group.map(([command,label,text]) =>
    `<button type="button" data-format="${command}" ${['bold','italic','underline','strikeThrough','insertUnorderedList','insertOrderedList'].includes(command) ? 'data-toggle aria-pressed="false"' : ''} title="${label}" aria-label="${label}">${text}</button>`).join('')}</span>`).join('');
}

export function attachEditor(editor, { showModal, closeModal, notify }) {
  let savedRange = null;
  const shell = editor.closest('.editor-shell');
  const toolbar = shell.querySelector('.editor-tools');
  const count = shell.querySelector('.editor-count');
  shell.addEventListener('dblclick', event => {
    if (!editor.contains(event.target)) {
      event.preventDefault(); window.getSelection()?.removeAllRanges(); return;
    }
    requestAnimationFrame(() => {
      const selection = window.getSelection();
      if (selection && (!editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode))) selection.removeAllRanges();
    });
  });
  function updateCount() {
    const words = editor.innerText.trim().split(/\s+/).filter(Boolean).length;
    count.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
  }
  function remember() {
    if (!editor.isConnected) { document.removeEventListener('selectionchange',remember); return; }
    const selection = window.getSelection();
    if (selection.rangeCount && editor.contains(selection.anchorNode) && editor.contains(selection.focusNode)) {
      savedRange = selection.getRangeAt(0).cloneRange();
      for (const button of toolbar.querySelectorAll('[data-toggle]')) {
        button.setAttribute('aria-pressed', String(document.queryCommandState(button.dataset.format)));
      }
    }
  }
  function restore() {
    editor.focus();
    const selection = window.getSelection();
    if (savedRange && editor.contains(savedRange.commonAncestorContainer)) {
      selection.removeAllRanges(); selection.addRange(savedRange);
    }
    return selection;
  }
  function closestTag(node, tags) {
    let element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    while (element && element !== editor) {
      if (tags.includes(element.tagName)) return element;
      element = element.parentElement;
    }
    return null;
  }
  function unwrapBlock(block) {
    if (!block?.parentNode) return;
    const paragraph = document.createElement('p');
    while (block.firstChild) paragraph.append(block.firstChild);
    if (!paragraph.hasChildNodes()) paragraph.append(document.createElement('br'));
    block.replaceWith(paragraph);
  }
  function clearFormatting(selection) {
    const node = selection.anchorNode;
    const quote = closestTag(node,['BLOCKQUOTE']);
    const heading = closestTag(node,['H1','H2','H3','H4']);
    const item = closestTag(node,['LI']);
    const list = item?.parentElement;
    document.execCommand('removeFormat',false,null);
    if (quote?.isConnected) unwrapBlock(quote);
    else if (heading?.isConnected) unwrapBlock(heading);
    else if (item?.isConnected && list && ['UL','OL'].includes(list.tagName)) {
      for (const li of [...list.children]) {
        if (li.tagName !== 'LI') continue;
        const paragraph = document.createElement('p');
        while (li.firstChild) paragraph.append(li.firstChild);
        if (!paragraph.hasChildNodes()) paragraph.append(document.createElement('br'));
        list.before(paragraph);
      }
      list.remove();
    }
  }
  function changed() {
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    remember(); updateCount();
  }
  editor.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    const selection = window.getSelection();
    if (!selection?.isCollapsed || !selection.rangeCount) return;
    const quote = selection.anchorNode?.nodeType === Node.ELEMENT_NODE
      ? selection.anchorNode.closest('blockquote')
      : selection.anchorNode?.parentElement?.closest('blockquote');
    if (!quote || !editor.contains(quote)) return;
    const caret = selection.getRangeAt(0);
    const afterCaret = document.createRange();
    afterCaret.selectNodeContents(quote);
    try { afterCaret.setStart(caret.endContainer,caret.endOffset); }
    catch { return; }
    // Browsers often put the caret inside the final paragraph (or span), not
    // at the blockquote's outer boundary. Check whether any actual text follows.
    if (afterCaret.toString().trim()) return;
    event.preventDefault();
    const paragraph = document.createElement('p');
    paragraph.append(document.createElement('br'));
    quote.after(paragraph);
    const next = document.createRange();
    next.selectNodeContents(paragraph);
    next.collapse(true);
    selection.removeAllRanges();
    selection.addRange(next);
    changed();
  });
  document.addEventListener('selectionchange',remember);
  editor.addEventListener('input',updateCount);
  toolbar.addEventListener('mousedown', event => {
    if (event.target.closest('[data-format]')) { remember(); event.preventDefault(); }
  });
  toolbar.addEventListener('click', event => {
    const button = event.target.closest('[data-format]');
    if (!button) return;
    const command = button.dataset.format;
    const selection = restore();
    if (command === 'clear') {
      clearFormatting(selection);
      changed();
      return;
    }
    if (command === 'link') {
      showModal('Insert link', `<form id="editor-link-form" class="dialog-form">
        <div class="field"><label for="link-url">Web address</label><input id="link-url" type="url" placeholder="https://example.com" required></div>
        <div class="field"><label for="link-text">Link text</label><input id="link-text" value="${escapeText(selection.toString())}" required></div>
        <button class="primary" type="submit">Insert link</button></form>`);
      const form = document.querySelector('#editor-link-form');
      form.querySelector('#link-url').focus();
      form.addEventListener('submit', e => {
        e.preventDefault();
        const href = safeURL(form.querySelector('#link-url').value);
        const label = form.querySelector('#link-text').value.trim();
        if (!href || !label) { notify('Enter a valid HTTP or HTTPS address and link text.',true); return; }
        closeModal(); restore();
        document.execCommand('insertHTML',false,`<a href="${escapeText(href)}" target="_blank" rel="noopener noreferrer">${escapeText(label)}</a>`);
        changed();
      });
      return;
    }
    if (command === 'highlight' || command === 'code') {
      if (!selection.toString()) { notify('Select text in the editor first.',true); return; }
      const fragment = document.createElement('div');
      const range = selection.getRangeAt(0);
      fragment.append(range.cloneContents());
      // cloneContents omits the common ancestor, which may carry inline formatting.
      const inline = new Set(['A','B','STRONG','I','EM','U','S','STRIKE','DEL','CODE','MARK']);
      let ancestor = range.commonAncestorContainer;
      if (ancestor.nodeType !== Node.ELEMENT_NODE) ancestor = ancestor.parentElement;
      while (ancestor && ancestor !== editor) {
        if (inline.has(ancestor.tagName)) {
          const wrapper = ancestor.cloneNode(false);
          wrapper.append(...fragment.childNodes);
          fragment.append(wrapper);
        }
        ancestor = ancestor.parentElement;
      }
      const tag = command === 'highlight' ? 'mark' : 'code';
      document.execCommand('insertHTML',false,`<${tag}>${cleanHTML(fragment.innerHTML)}</${tag}>`);
    } else if (['heading1','heading2','heading','subheading','quote'].includes(command)) {
      const target = {heading1:'H1',heading2:'H2',heading:'H3',subheading:'H4',quote:'BLOCKQUOTE'}[command];
      const activeBlock = closestTag(selection.anchorNode,command === 'quote' ? ['BLOCKQUOTE'] : ['H1','H2','H3','H4']);
      if (activeBlock?.tagName === target) unwrapBlock(activeBlock);
      else document.execCommand('formatBlock',false,{heading1:'h1',heading2:'h2',heading:'h3',subheading:'h4',quote:'blockquote'}[command]);
    } else document.execCommand(command,false,null);
    changed();
  });
  updateCount();
}
