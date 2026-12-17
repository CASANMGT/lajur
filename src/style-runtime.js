/**
 * Applies dynamic style declarations via CSSOM properties (allowed under
 * CSP style-src 'self'); avoids inline style attributes.
 */
function applyElement(el) {
  const raw = el.getAttribute?.('data-dyn-style');
  if (!raw) return;
  el.removeAttribute('data-dyn-style');
  for (const part of raw.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim();
    let value = part.slice(idx + 1).trim();
    if (!prop || !value) continue;
    let priority = '';
    if (/!important\s*$/i.test(value)) {
      priority = 'important';
      value = value.replace(/!important\s*$/i, '').trim();
    }
    try { el.style.setProperty(prop, value, priority); } catch { /* ignore invalid value */ }
  }
}

export function applyDynamicStyles(root = document) {
  if (!root) return;
  if (root.nodeType === 1 && root.matches?.('[data-dyn-style]')) applyElement(root);
  root.querySelectorAll?.('[data-dyn-style]').forEach(applyElement);
}

let observer = null;
export function observeDynamicStyles() {
  if (observer || typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
  applyDynamicStyles(document);
  observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1 && node.nodeType !== 11) continue;
        if (node.nodeType === 1) applyDynamicStyles(node);
        node.querySelectorAll?.('[data-dyn-style]').forEach(applyElement);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
