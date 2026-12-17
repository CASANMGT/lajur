/** Print popup runtime for Lavishome documents (same-origin, no CDN). */
import { applyDynamicStyles } from '/src/style-runtime.js';

applyDynamicStyles(document);

const loadScript = (src) => new Promise((resolve, reject) => {
  const script = document.createElement('script');
  script.src = src;
  script.async = true;
  script.onload = resolve;
  script.onerror = () => reject(new Error(`Gagal memuat ${src}`));
  document.head.appendChild(script);
});

const title = document.title || 'lavishome-dokumen';
const button = document.getElementById('pdf-download');
const printButton = document.getElementById('pdf-print');
const toolbar = document.getElementById('pdf-toolbar');

printButton?.addEventListener('click', () => window.print());

button?.addEventListener('click', async () => {
  button.disabled = true;
  button.textContent = 'Menyiapkan PDF...';
  try {
    if (!window.html2canvas) await loadScript('/src/vendor/html2canvas.min.js');
    if (!window.jspdf?.jsPDF) await loadScript('/src/vendor/jspdf.umd.min.js');
    const html2canvas = window.html2canvas;
    const JsPDF = window.jspdf?.jsPDF;
    if (!html2canvas || !JsPDF) throw new Error('Pustaka PDF tidak tersedia.');
    toolbar.style.display = 'none';
    document.body.style.paddingTop = '0';
    const canvas = await html2canvas(document.body, {
      scale: 2, backgroundColor: '#ffffff', useCORS: true, windowWidth: 794,
    });
    const pdf = new JsPDF('p', 'mm', 'a4');
    const pageWidth = 210;
    const pageHeight = Math.floor(canvas.width * (297 / pageWidth));
    const slice = document.createElement('canvas');
    const ctx = slice.getContext('2d');
    for (let y = 0; y < canvas.height; y += pageHeight) {
      const height = Math.min(pageHeight, canvas.height - y);
      slice.width = canvas.width;
      slice.height = height;
      ctx.clearRect(0, 0, canvas.width, height);
      ctx.drawImage(canvas, 0, y, canvas.width, height, 0, 0, canvas.width, height);
      if (y > 0) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.94), 'JPEG', 0, 0, pageWidth, height * pageWidth / canvas.width);
    }
    const filename = String(title).replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '') || 'lavishome-dokumen';
    pdf.save(filename + '.pdf');
    toolbar.style.display = '';
    document.body.style.paddingTop = '';
  } catch {
    toolbar.style.display = '';
    document.body.style.paddingTop = '';
    alert('PDF belum dapat dibuat (perpustakaan PDF lokal tidak termuat). Gunakan tombol Cetak lalu pilih "Simpan sebagai PDF".');
  } finally {
    button.disabled = false;
    button.textContent = 'Unduh PDF';
  }
});
