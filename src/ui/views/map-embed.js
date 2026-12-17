/** Click-to-load Google Maps embed (keeps customer address off Google until requested). */
import { esc, icon } from '../dom.js';

export function mapEmbedUrl(address) {
  return `https://www.google.com/maps?q=${encodeURIComponent(address || 'Jakarta, Indonesia')}&output=embed`;
}

export function mapPlaceholderHtml({ address = '', title = 'Peta lokasi' } = {}) {
  const src = mapEmbedUrl(address);
  const link = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address || 'Jakarta')}`;
  return `<div class="map-preview map-consent" data-map-box>
    <div class="map-placeholder" data-map-placeholder>
      <div class="map-placeholder-art" aria-hidden="true">${icon('pin')}</div>
      <div class="map-placeholder-text">
        <strong>Peta dimuat atas permintaan</strong>
        <span class="small muted">Alamat tidak dikirim ke Google sampai Anda menampilkan peta.</span>
      </div>
      <div class="row map-placeholder-actions">
        <button class="btn btn-sm" type="button" data-map-load data-map-src="${esc(src)}" data-map-title="${esc(title)}">Tampilkan peta</button>
      </div>
    </div>
    <div class="map-frame-slot" data-map-slot hidden></div>
    <div class="row-between map-caption">
      <span class="xs muted">Peta eksternal (Google Maps) — dimuat hanya setelah klik.</span>
      <a class="small strong" data-map-link href="${esc(link)}" target="_blank" rel="noopener">Buka peta</a>
    </div>
  </div>`;
}

export function syncMapBox(box, address = '') {
  if (!box) return;
  const src = mapEmbedUrl(address);
  const btn = box.querySelector('[data-map-load]');
  if (btn) btn.setAttribute('data-map-src', src);
  const link = box.querySelector('[data-map-link]');
  if (link) link.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address || 'Jakarta')}`;
  const frame = box.querySelector('iframe.map-iframe');
  if (frame) frame.src = src;
}

function activateMapButton(btn) {
  const box = btn.closest('[data-map-box]');
  const slot = box?.querySelector('[data-map-slot]');
  const placeholder = box?.querySelector('[data-map-placeholder]');
  if (!box || !slot) return;
  const src = btn.getAttribute('data-map-src') || mapEmbedUrl('');
  let frame = slot.querySelector('iframe.map-iframe');
  if (!frame) {
    frame = document.createElement('iframe');
    frame.className = 'map-iframe';
    frame.loading = 'lazy';
    frame.title = btn.getAttribute('data-map-title') || 'Peta lokasi';
    frame.setAttribute('referrerpolicy', 'no-referrer');
    slot.appendChild(frame);
  }
  frame.src = src;
  slot.hidden = false;
  if (placeholder) placeholder.hidden = true;
}

let initialized = false;
export function initMapEmbeds() {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;
  document.addEventListener('click', (event) => {
    const btn = event.target.closest?.('[data-map-load]');
    if (!btn) return;
    event.preventDefault();
    activateMapButton(btn);
  });
}
