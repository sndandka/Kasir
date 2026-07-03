/* ============================================================
   receipt.js — Struk Transaksi & Cetak Printer Thermal (Bluetooth & Browser)
   ============================================================ */

const Receipt = (() => {

  let btDevice = null;
  let btServer = null;
  let btService = null;
  let btCharacteristic = null;

  /* ---------- ESC/POS Utilities ---------- */
  const ESC = 0x1B;
  const GS = 0x1D;
  const LF = 0x0A;

  const CMD_INIT = [ESC, 0x40];
  const CMD_ALIGN_LEFT = [ESC, 0x61, 0x00];
  const CMD_ALIGN_CENTER = [ESC, 0x61, 0x01];
  const CMD_ALIGN_RIGHT = [ESC, 0x61, 0x02];
  const CMD_BOLD_ON = [ESC, 0x45, 0x01];
  const CMD_BOLD_OFF = [ESC, 0x45, 0x00];
  const CMD_CUT = [GS, 0x56, 0x41, 0x10]; // partial cut

  function textToBytes(text) {
    const encoder = new TextEncoder();
    return Array.from(encoder.encode(text));
  }

  function createESCPOSBuffer(transaction, settings) {
    let bytes = [];
    
    // Config
    const charsPerLine = settings.printerSize === '80' ? 48 : 32;

    const storeName = settings.storeName || 'Toko Aksesoris HP';
    const storeAddress = settings.storeAddress || '';
    const storePhone = settings.storePhone || '';
    const footer = settings.receiptFooter || 'Terima kasih!';

    // Helper to format row text
    function createRow(left, right) {
      const space = charsPerLine - left.length - right.length;
      if (space > 0) {
        return left + ' '.repeat(space) + right;
      } else {
        // Truncate left if too long
        return left.substring(0, charsPerLine - right.length - 1) + ' ' + right;
      }
    }

    // Builder
    bytes.push(...CMD_INIT);
    bytes.push(...CMD_ALIGN_CENTER);
    bytes.push(...CMD_BOLD_ON);
    bytes.push(...textToBytes(storeName + '\n'));
    bytes.push(...CMD_BOLD_OFF);

    if (storeAddress) bytes.push(...textToBytes(storeAddress + '\n'));
    if (storePhone) bytes.push(...textToBytes('Telp: ' + storePhone + '\n'));
    
    bytes.push(...CMD_ALIGN_LEFT);
    bytes.push(...textToBytes('-'.repeat(charsPerLine) + '\n'));
    
    const d = new Date(transaction.timestamp);
    const dateStr = d.toLocaleDateString('id-ID') + ' ' + d.toLocaleTimeString('id-ID', {hour:'2-digit', minute:'2-digit'});
    bytes.push(...textToBytes(createRow(dateStr, transaction.cashierName) + '\n'));
    bytes.push(...textToBytes('No: ' + transaction.receiptNo + '\n'));
    bytes.push(...textToBytes('-'.repeat(charsPerLine) + '\n'));

    // Items
    transaction.items.forEach(item => {
      // Name
      bytes.push(...textToBytes(item.name + '\n'));
      // Brand & Variant detail
      let detail = [];
      if (item.brand) detail.push(`Merk: ${item.brand}`);
      if (item.variant) detail.push(`Warna: ${item.variant}`);
      if (detail.length > 0) {
        bytes.push(...textToBytes(`  (${detail.join(', ')})\n`));
      }
      // Qty x Price     Total
      const left = `  ${item.qty} x ${item.price.toLocaleString('id-ID')}`;
      const right = item.lineTotal.toLocaleString('id-ID');
      bytes.push(...textToBytes(createRow(left, right) + '\n'));
      // Discount
      if (item.discountValue > 0) {
        const dStr = item.discountType === 'percent' ? `${item.discountValue}%` : item.discountValue.toLocaleString('id-ID');
        bytes.push(...textToBytes(`  (Diskon ${dStr})\n`));
      }
    });

    bytes.push(...textToBytes('-'.repeat(charsPerLine) + '\n'));

    // Summary
    bytes.push(...textToBytes(createRow('Subtotal', transaction.subtotal.toLocaleString('id-ID')) + '\n'));
    if (transaction.discount > 0) {
      bytes.push(...textToBytes(createRow('Diskon', '- ' + transaction.discount.toLocaleString('id-ID')) + '\n'));
    }
    if (transaction.tax > 0) {
      bytes.push(...textToBytes(createRow('Pajak', transaction.tax.toLocaleString('id-ID')) + '\n'));
    }

    bytes.push(...CMD_BOLD_ON);
    bytes.push(...textToBytes(createRow('TOTAL', transaction.total.toLocaleString('id-ID')) + '\n'));
    bytes.push(...CMD_BOLD_OFF);

    bytes.push(...textToBytes(createRow('Metode', transaction.paymentMethod) + '\n'));
    
    if (transaction.paymentMethod === 'Tunai') {
      bytes.push(...textToBytes(createRow('Tunai', transaction.received.toLocaleString('id-ID')) + '\n'));
      bytes.push(...textToBytes(createRow('Kembalian', transaction.change.toLocaleString('id-ID')) + '\n'));
    }

    bytes.push(...textToBytes('-'.repeat(charsPerLine) + '\n'));
    bytes.push(...CMD_ALIGN_CENTER);
    bytes.push(...textToBytes(footer + '\n'));
    bytes.push(...textToBytes('\n\n\n')); // Feed paper

    return new Uint8Array(bytes);
  }

  /* ---------- Bluetooth Connection & Print ---------- */
  async function connectBluetooth() {
    if (!navigator.bluetooth) {
      throw new Error('Web Bluetooth API tidak didukung di browser ini. Gunakan Chrome/Edge (Android/PC) atau pastikan koneksi menggunakan HTTPS.');
    }

    // Jika sudah terhubung dan masih aktif
    if (btDevice && btDevice.gatt.connected && btCharacteristic) {
      return;
    }

    // Mencari printer ESC/POS. UUID '000018f0-0000-1000-8000-00805f9b34fb' adalah UUID standar printer bluetooth
    btDevice = await navigator.bluetooth.requestDevice({
      filters: [
        { services: ['000018f0-0000-1000-8000-00805f9b34fb'] }
      ],
      optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2']
    });

    btDevice.addEventListener('gattserverdisconnected', () => {
      console.log('Printer terputus');
    });

    btServer = await btDevice.gatt.connect();
    
    // Cari service ESC/POS
    const services = await btServer.getPrimaryServices();
    if (services.length === 0) throw new Error('Service tidak ditemukan');
    
    // Ambil service pertama yang ditemukan
    btService = services[0];
    
    const characteristics = await btService.getCharacteristics();
    // Cari characteristic yang mendukung 'write' atau 'writeWithoutResponse'
    btCharacteristic = characteristics.find(c => c.properties.write || c.properties.writeWithoutResponse);
    
    if (!btCharacteristic) {
      throw new Error('Gagal menemukan characteristic untuk menulis data ke printer.');
    }
  }

  async function printBluetooth(transaction, settings) {
    const btn = document.getElementById('btn-print-bt');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = '⏳ Menyambungkan...';

    try {
      await connectBluetooth();
      
      btn.textContent = '🖨 Mencetak...';
      const data = createESCPOSBuffer(transaction, settings);
      
      // Kirim data ke printer (dengan chunking jika data besar, krn batas BLE biasanya 512 bytes atau kurang)
      const CHUNK_SIZE = 100;
      for (let i = 0; i < data.length; i += CHUNK_SIZE) {
        const chunk = data.slice(i, i + CHUNK_SIZE);
        await btCharacteristic.writeValue(chunk);
      }

      showToast('Struk berhasil dicetak via Bluetooth', 'success');
    } catch (err) {
      console.error('Bluetooth Print Error:', err);
      showToast('Gagal mencetak: ' + err.message, 'error');
      // Reset state if failed to connect
      if (btDevice && btDevice.gatt.connected) {
        btDevice.gatt.disconnect();
      }
      btDevice = null;
    } finally {
      btn.disabled = false;
      btn.innerHTML = originalText;
    }
  }


  /* ---------- Web/Browser Print (Fallback) ---------- */
  function show(transaction, settings) {
    const html = buildReceiptHTML(transaction, settings);
    document.getElementById('receipt-content').innerHTML = html;
    App.openModal('modal-receipt');

    document.getElementById('btn-print-receipt').onclick = () => printWeb(transaction, settings);
    document.getElementById('btn-print-bt').onclick = () => printBluetooth(transaction, settings);
  }

  function buildReceiptHTML(t, settings) {
    const storeName = settings.storeName || 'Toko Aksesoris HP';
    const storeAddress = settings.storeAddress || '';
    const storePhone = settings.storePhone || '';
    const footer = settings.receiptFooter || 'Terima kasih!';

    const itemsHTML = t.items.map(item => {
      let discountText = '';
      if (item.discountValue > 0) {
        const dStr = item.discountType === 'percent'
          ? `Diskon ${item.discountValue}%`
          : `Diskon ${formatRupiah(item.discountValue)}`;
        discountText = `<div style="font-size:10px;color:#666;padding-left:4px">  (${dStr})</div>`;
      }
      let detailText = '';
      let detail = [];
      if (item.brand) detail.push(`Merk: ${item.brand}`);
      if (item.variant) detail.push(`Warna: ${item.variant}`);
      if (detail.length > 0) {
        detailText = `<div style="font-size:10px;color:#666;padding-left:4px">  (${escapeHtml(detail.join(', '))})</div>`;
      }
      return `
        <div class="r-item-name">${escapeHtml(item.name)}</div>
        ${detailText}
        <div class="r-row" style="font-size:11px">
          <span>  ${item.qty} x ${formatRupiah(item.price)}</span>
          <span>${formatRupiah(item.lineTotal)}</span>
        </div>
        ${discountText}
      `;
    }).join('');

    const taxRow = t.tax > 0
      ? `<div class="r-row"><span>Pajak</span><span>${formatRupiah(t.tax)}</span></div>`
      : '';

    const changeRow = t.paymentMethod === 'Tunai'
      ? `<div class="r-row"><span>Uang Diterima</span><span>${formatRupiah(t.received)}</span></div>
         <div class="r-row"><span>Kembalian</span><span>${formatRupiah(t.change)}</span></div>`
      : '';

    return `
      <div class="r-center r-bold">${escapeHtml(storeName)}</div>
      ${storeAddress ? `<div class="r-center" style="font-size:11px">${escapeHtml(storeAddress)}</div>` : ''}
      ${storePhone ? `<div class="r-center" style="font-size:11px">Telp: ${escapeHtml(storePhone)}</div>` : ''}
      <div class="r-line"></div>
      <div class="r-row" style="font-size:11px">
        <span>${formatDate(t.timestamp)}</span>
        <span>${escapeHtml(t.cashierName)}</span>
      </div>
      <div style="font-size:11px">No: <strong>${escapeHtml(t.receiptNo)}</strong></div>
      <div class="r-line"></div>
      ${itemsHTML}
      <div class="r-line"></div>
      <div class="r-row"><span>Subtotal</span><span>${formatRupiah(t.subtotal)}</span></div>
      ${t.discount > 0 ? `<div class="r-row"><span>Diskon</span><span>- ${formatRupiah(t.discount)}</span></div>` : ''}
      ${taxRow}
      <div class="r-row r-bold" style="font-size:14px;margin:4px 0"><span>TOTAL</span><span>${formatRupiah(t.total)}</span></div>
      <div class="r-row" style="font-size:11px"><span>Metode</span><span>${escapeHtml(t.paymentMethod)}</span></div>
      ${changeRow}
      <div class="r-line"></div>
      <div class="r-center" style="font-size:11px">${escapeHtml(footer)}</div>
    `;
  }

  function printWeb(t, settings) {
    const printerWidth = settings.printerSize === '80' ? '80mm' : '58mm';
    const html = `
      <!DOCTYPE html><html><head>
      <meta charset="UTF-8">
      <style>
        @media print { body { width:${printerWidth}; margin:0; } }
        body { font-family:'Courier New',monospace; font-size:11px; width:${printerWidth};
               margin:0 auto; padding:4px; line-height:1.5; }
        .r-center { text-align:center; }
        .r-bold { font-weight:700; }
        .r-line { border-top:1px dashed #000; margin:6px 0; }
        .r-row { display:flex; justify-content:space-between; }
        .r-item-name { font-weight:600; }
      </style>
      </head><body>
      ${buildReceiptHTML(t, settings)}
      </body></html>
    `;
    const win = window.open('', '_blank', 'width=400,height=600');
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); win.close(); }, 300);
  }

  return { show };
})();
