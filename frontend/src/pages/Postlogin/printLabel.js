// Prints the sample label from a hidden frame inside the page. A pop-up was closed right after
// print() returned, and Chrome/Edge return before the dialog is used, so the window vanished.
export const printLabel = (sampleCode, name) => {
  if (!sampleCode) return;
  document.querySelector('iframe.print-label-frame')?.remove();

  const frame = document.createElement('iframe');
  frame.className = 'print-label-frame';
  frame.title = 'Etiqueta';
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  doc.open();
  doc.write('<!doctype html><html><head><title>Etiqueta Sample ID</title></head><body></body></html>');
  doc.close();

  const style = doc.createElement('style');
  style.textContent = `
    @page { margin: 8mm; }
    body { font-family: Arial, sans-serif; margin: 0; }
    .card { border: 1px solid #e5e7eb; border-radius: 12px; padding: 16px; text-align: center; }
    .code { font-size: 22px; font-weight: 800; letter-spacing: 1px; margin: 8px 0; }
    .meta { font-size: 13px; color: #4b5563; }
  `;
  doc.head.appendChild(style);

  // textContent only: the name and code never become markup
  const line = (className, text) => {
    const el = doc.createElement('div');
    if (className) el.className = className;
    el.textContent = text;
    return el;
  };
  const card = doc.createElement('div');
  card.className = 'card';
  card.append(line('', 'Sample ID'), line('code', sampleCode), line('meta', name || 'Usuario'));
  doc.body.appendChild(card);

  const win = frame.contentWindow;
  win.addEventListener('afterprint', () => frame.remove(), { once: true });
  win.focus();
  win.print();
};
