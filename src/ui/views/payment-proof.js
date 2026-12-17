/** Shared payment-proof input helpers for sales and payment modals. */
import { imageToDataUrl } from '../dom.js';

function proofInput(form, inputName) {
  return form[inputName] ?? form.querySelector(`[name="${inputName}"]`);
}

export function bindProofPreview(form, { previewSelector = '[data-proof-preview]', inputName = 'proof' } = {}) {
  const input = proofInput(form, inputName);
  const preview = form.querySelector(previewSelector);
  const img = preview?.querySelector('img');
  const showFile = (file) => {
    if (!file || !preview || !img) return;
    const reader = new FileReader();
    reader.onload = () => { img.src = String(reader.result); preview.hidden = false; };
    reader.readAsDataURL(file);
  };
  input?.addEventListener('change', () => showFile(input.files?.[0]));
  return { input, preview, showFile };
}

export function bindPasteProof(form, showFile, inputName = 'proof') {
  form.addEventListener('paste', (event) => {
    const item = [...(event.clipboardData?.items ?? [])].find((entry) => entry.type.startsWith('image/'));
    if (!item) return;
    const file = item.getAsFile();
    const input = proofInput(form, inputName);
    if (!file || !input) return;
    event.preventDefault();
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    showFile(file);
  });
}

export async function readProofImage(form, inputName = 'proof') {
  const file = proofInput(form, inputName)?.files?.[0];
  return file ? imageToDataUrl(file, { maxBytes: 800_000 }) : '';
}

export async function readProofImageOptional(form, inputName = 'proof') {
  const file = proofInput(form, inputName)?.files?.[0];
  return file ? imageToDataUrl(file, { maxBytes: 800_000 }) : undefined;
}
