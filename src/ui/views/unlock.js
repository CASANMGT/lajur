/** Unlock screen shown before the app boots when local encryption is enabled. */

import { esc, icon, confirmAction } from '../dom.js';
import { APP_VERSION } from '../../version.js';

export function render() {
  return `
    <div class="auth-screen">
      <section class="auth-brand" aria-label="Penyimpanan lokal terenkripsi">
        <div class="auth-brand-top">
          <img src="/assets/lavishome-mark.svg" alt="" width="44" height="44" />
          <div class="brand-word"><strong>lavishome</strong><span>Gudang tekstil</span></div>
        </div>
        <div class="auth-brand-copy">
          <div class="eyebrow">Penyimpanan lokal</div>
          <h1>Data lokal<br />terkunci.</h1>
          <p>Dataset dan lampiran di perangkat ini dienkripsi AES-GCM 256. Kunci hanya ada di memori sampai tab ditutup.</p>
          <ul class="auth-points">
            <li>${icon('alert')} Passphrase tidak disimpan di perangkat</li>
            <li>${icon('alert')} Lupa passphrase berarti data lokal harus dihapus</li>
            <li>${icon('database')} Data cloud dan backup JSON tetap aman</li>
          </ul>
        </div>
        <div class="auth-brand-foot"><span>v${esc(APP_VERSION)}</span><span>Enkripsi lokal aktif</span></div>
      </section>
      <main class="auth-panel" id="main">
        <div class="auth-card">
          <div class="eyebrow">Buka kunci</div>
          <h2>Masukkan passphrase lokal</h2>
          <p class="sub">Data di perangkat ini tidak dapat dibaca sebelum passphrase benar dimasukkan.</p>
          <form class="auth-form" novalidate>
            <label for="unlock-passphrase">Passphrase</label>
            <input class="input" id="unlock-passphrase" name="passphrase" type="password" autocomplete="current-password"
              autocapitalize="off" spellcheck="false" aria-describedby="unlock-error" />
            <p class="auth-error" id="unlock-error" role="alert" hidden></p>
            <button class="btn btn-primary btn-lg btn-block" type="submit" data-unlock-submit>Buka kunci</button>
          </form>
          <p class="auth-legal">Lupa passphrase? Data lokal harus dihapus; data cloud tidak terhapus. Setelah login server, data cloud dapat ditarik kembali.</p>
          <button class="btn btn-danger btn-block" type="button" data-unlock-wipe>Hapus data lokal &amp; mulai ulang</button>
        </div>
      </main>
    </div>`;
}

export function mount({ onUnlock, onWipe }) {
  const form = document.querySelector('.auth-form');
  const input = document.getElementById('unlock-passphrase');
  const error = document.getElementById('unlock-error');
  const submit = document.querySelector('[data-unlock-submit]');
  const wipe = document.querySelector('[data-unlock-wipe]');
  if (!form || !input) return;

  input.focus();
  input.addEventListener('input', () => { error.hidden = true; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.hidden = true;
    const passphrase = input.value;
    if (!passphrase) {
      error.textContent = 'Masukkan passphrase terlebih dahulu.';
      error.hidden = false;
      input.focus();
      return;
    }
    submit.setAttribute('disabled', 'disabled');
    submit.textContent = 'Membuka...';
    try {
      await onUnlock(passphrase);
    } catch (err) {
      error.textContent = err?.message ?? 'Gagal membuka kunci data lokal.';
      error.hidden = false;
      input.select();
      submit.removeAttribute('disabled');
      submit.textContent = 'Buka kunci';
    }
  });
  wipe?.addEventListener('click', async () => {
    const ok = await confirmAction({
      title: 'Hapus data lokal terenkripsi?',
      message: 'Semua data lokal di perangkat ini akan dihapus dan aplikasi dimulai ulang. Tindakan ini tidak dapat dibatalkan.',
      confirmLabel: 'Hapus & mulai ulang',
      tone: 'danger',
    });
    if (!ok) return;
    await onWipe();
  });
}
