/** Lazy Excel reader for stock imports. SheetJS is loaded only when needed. */

let xlsxPromise = null;

function loadXlsx() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Excel hanya dapat dibaca di browser.'));
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!xlsxPromise) {
    xlsxPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.onload = () => {
        if (!window.XLSX) reject(new Error('Pembaca Excel tidak tersedia.'));
        else resolve(window.XLSX);
      };
      script.onerror = () => reject(new Error('Pembaca Excel tidak dapat dimuat. Periksa koneksi internet.'));
      document.head.appendChild(script);
    }).catch((err) => {
      xlsxPromise = null;
      throw err;
    });
  }
  return xlsxPromise;
}

export async function readExcelRows(file) {
  if (!file) throw new Error('Pilih file Excel terlebih dahulu.');
  if (file.size > 10 * 1024 * 1024) throw new Error('File Excel maksimal 10 MB.');
  const XLSX = await loadXlsx();
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error('Sheet pertama tidak ditemukan.');
  return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
}

/** Parse CSV text (comma or semicolon delimiter) into a 2D row array. */
export function parseCsvText(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const pushRow = () => {
    row.push(cell);
    rows.push(row);
    row = [];
    cell = '';
  };
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      pushRow();
    } else {
      cell += char;
    }
  }
  if (cell.length || row.length) pushRow();
  return rows;
}

/** Read an Excel workbook (.xlsx/.xls) or a CSV file into rows. */
export async function readSpreadsheetRows(file) {
  if (!file) throw new Error('Pilih file Excel atau CSV terlebih dahulu.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Ukuran file maksimal 10 MB.');
  if (/\.csv$/i.test(file.name ?? '') || String(file.type ?? '').toLowerCase() === 'text/csv') {
    return parseCsvText(await file.text());
  }
  return readExcelRows(file);
}
