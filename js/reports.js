/* ============================================================
   reports.js — Laporan & Analitik + Ekspor CSV / PDF - Optimized Async Supabase
   ============================================================ */

const Reports = (() => {
  let historySales = [];
  let historyPage = 1;
  const itemsPerPage = 10;
  let _eventsBound = false;

  /* ---------- Date helpers ---------- */
  function startOfDay(ts) {
    const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime();
  }
  function endOfDay(ts) {
    const d = new Date(ts); d.setHours(23, 59, 59, 999); return d.getTime();
  }
  function todayStart() { return startOfDay(Date.now()); }
  function weekStart() {
    const d = new Date(); d.setDate(d.getDate() - 6); d.setHours(0, 0, 0, 0); return d.getTime();
  }
  function monthStart() {
    const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime();
  }
  function dateValToTs(str, endOf = false) {
    if (!str) return null;
    const parts = str.split('-');
    const d = parts.length === 3
      ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
      : new Date(str);
    if (endOf) d.setHours(23, 59, 59, 999);
    else d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  function dateLabel(ts) {
    return new Date(ts).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit' });
  }

  function getRange() {
    const period = document.getElementById('report-period').value;
    let from, to = endOfDay(Date.now());
    if (period === 'today') from = todayStart();
    else if (period === 'week') from = weekStart();
    else if (period === 'month') from = monthStart();
    else {
      from = dateValToTs(document.getElementById('report-date-from').value) || todayStart();
      to = dateValToTs(document.getElementById('report-date-to').value, true) || to;
    }
    return { from, to };
  }

  /* ---------- Render ---------- */
  async function render() {
    ['stat-revenue', 'stat-transactions', 'stat-profit', 'stat-avg'].forEach(id => {
      document.getElementById(id).innerHTML = '<span class="stat-loading">...</span>';
    });

    const { from, to } = getRange();
    // Fetch paralel + filter rentang tanggal langsung di Supabase
    const [sales, products] = await Promise.all([
      DB.getSales({ from, to }),
      DB.getProducts(),
    ]);

    let revenue = 0;
    let profit = 0;
    for (let i = 0; i < sales.length; i++) {
      const t = sales[i];
      revenue += t.total;
      for (let j = 0; j < t.items.length; j++) {
        const item = t.items[j];
        profit += (item.price - item.cost) * item.qty;
      }
    }
    const avg = sales.length ? revenue / sales.length : 0;

    document.getElementById('stat-revenue').textContent = formatRupiah(revenue);
    document.getElementById('stat-transactions').textContent = sales.length;
    document.getElementById('stat-profit').textContent = formatRupiah(profit);
    document.getElementById('stat-avg').textContent = formatRupiah(avg);

    renderRevenueChart(sales, from, to);
    renderTopProducts(sales);
    renderSlowMoving(sales, products);
  }

  function renderRevenueChart(sales, from, to) {
    const days = [];
    const dayMap = new Map();
    const cur = new Date(from);
    cur.setHours(0, 0, 0, 0);
    const end = new Date(to);

    while (cur <= end) {
      const ts = cur.getTime();
      const entry = { label: dateLabel(ts), ts, total: 0 };
      days.push(entry);
      cur.setDate(cur.getDate() + 1);
    }

    const displayDays = days.slice(-14);
    for (let i = 0; i < displayDays.length; i++) {
      dayMap.set(displayDays[i].ts, displayDays[i]);
    }

    for (let i = 0; i < sales.length; i++) {
      const s = sales[i];
      const dayKey = startOfDay(s.timestamp);
      const bucket = dayMap.get(dayKey);
      if (bucket) bucket.total += s.total;
    }

    const maxVal = Math.max(...displayDays.map(d => d.total), 1);

    const wrap = document.getElementById('chart-revenue');
    const barsHtml = displayDays.map(d => {
      const heightPct = (d.total / maxVal) * 100;
      return `
        <div class="bar-col">
          <div class="bar" style="height:${Math.max(heightPct, 2)}%" data-tooltip="${formatRupiah(d.total)}"></div>
          <div class="bar-label">${d.label}</div>
        </div>
      `;
    }).join('');
    wrap.innerHTML = `<div class="bar-chart">${barsHtml}</div>`;
  }

  function renderTopProducts(sales) {
    const tally = {};
    for (let i = 0; i < sales.length; i++) {
      const items = sales[i].items;
      for (let j = 0; j < items.length; j++) {
        const item = items[j];
        tally[item.name] = (tally[item.name] || 0) + item.qty;
      }
    }

    const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const maxQty = sorted.length ? sorted[0][1] : 1;

    const wrap = document.getElementById('chart-top-products');
    if (sorted.length === 0) {
      wrap.innerHTML = '<div class="empty-state" style="padding:20px 0">Belum ada data penjualan</div>';
      return;
    }

    wrap.innerHTML = sorted.map(([name, qty]) => {
      const pct = (qty / maxQty) * 100;
      return `
        <div class="hbar-row">
          <div class="hbar-label" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
          <div class="hbar-track"><div class="hbar-fill" style="width:${pct}%"></div></div>
          <div class="hbar-val">${qty}</div>
        </div>
      `;
    }).join('');
  }

  function renderSlowMoving(sales, products) {
    const tally = {};
    for (let i = 0; i < sales.length; i++) {
      const items = sales[i].items;
      for (let j = 0; j < items.length; j++) {
        const item = items[j];
        tally[item.productId] = (tally[item.productId] || 0) + item.qty;
      }
    }

    const slow = products
      .map(p => ({ ...p, sold: tally[p.id] || 0 }))
      .filter(p => p.sold === 0 || p.sold < 2)
      .sort((a, b) => a.sold - b.sold)
      .slice(0, 20);

    const tbody = document.getElementById('slowmoving-tbody');
    if (slow.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:20px">Semua produk terjual dengan baik!</td></tr>';
      return;
    }

    tbody.innerHTML = slow.map(p => `
      <tr>
        <td>${escapeHtml(p.name)}</td>
        <td>${escapeHtml(p.category)}</td>
        <td>${p.stock}</td>
        <td>${p.sold}</td>
      </tr>
    `).join('');
  }

  /* ---------- History View ---------- */
  function drawHistoryTable() {
    const tbody = document.getElementById('history-tbody');
    if (!tbody) return;

    if (historySales.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:30px">Belum ada transaksi</td></tr>';
      document.getElementById('history-page-info').textContent = 'Halaman 1 dari 1';
      document.getElementById('btn-history-prev').disabled = true;
      document.getElementById('btn-history-next').disabled = true;
      return;
    }

    const totalPages = Math.ceil(historySales.length / itemsPerPage) || 1;
    if (historyPage > totalPages) historyPage = totalPages;
    if (historyPage < 1) historyPage = 1;

    const startIdx = (historyPage - 1) * itemsPerPage;
    const paginatedSales = historySales.slice(startIdx, startIdx + itemsPerPage);

    tbody.innerHTML = paginatedSales.map(s => `
      <tr>
        <td><strong>${escapeHtml(s.receiptNo)}</strong></td>
        <td>${formatDate(s.timestamp)}</td>
        <td>${escapeHtml(s.cashierName)}</td>
        <td>${s.items.length} item</td>
        <td><strong>${formatRupiah(s.total)}</strong></td>
        <td>${escapeHtml(s.paymentMethod)}</td>
        <td>
          <button class="btn btn-sm btn-secondary" data-view-receipt="${escapeHtml(s.id)}">🧾 Struk</button>
        </td>
      </tr>
    `).join('');

    document.getElementById('history-page-info').textContent = `Halaman ${historyPage} dari ${totalPages}`;
    document.getElementById('btn-history-prev').disabled = historyPage <= 1;
    document.getElementById('btn-history-next').disabled = historyPage >= totalPages;
  }

  async function renderHistory(resetPage = true) {
    if (resetPage) {
      historyPage = 1;
    } else if (historySales.length > 0) {
      drawHistoryTable();
      return;
    }

    const tbody = document.getElementById('history-tbody');
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:30px"><div class="spinner-sm"></div> Memuat riwayat...</td></tr>';

    const from = dateValToTs(document.getElementById('history-date-from').value) || 0;
    const to = dateValToTs(document.getElementById('history-date-to').value, true) || Date.now() + 86400000;
    historySales = await DB.getSales({ from, to });

    drawHistoryTable();
  }

  /* ---------- Export CSV ---------- */
  async function exportCSV() {
    const { from, to } = getRange();
    const sales = await DB.getSales({ from, to });

    if (sales.length === 0) return showToast('Tidak ada data untuk diekspor', 'error');

    const header = ['No Struk', 'Tanggal', 'Kasir', 'Item', 'Subtotal', 'Diskon', 'Pajak', 'Total', 'Metode Bayar'];
    const rows = sales.map(s => [
      s.receiptNo,
      formatDate(s.timestamp),
      s.cashierName,
      s.items.map(i => `${i.name} x${i.qty}`).join(' | '),
      s.subtotal,
      s.discount,
      s.tax || 0,
      s.total,
      s.paymentMethod,
    ]);

    const csvContent = [header, ...rows]
      .map(row => row.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(','))
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-penjualan-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('CSV berhasil diekspor', 'success');
  }

  /* ---------- Export PDF (print-based) ---------- */
  async function exportPDF() {
    const { from, to } = getRange();
    const sales = await DB.getSales({ from, to });
    if (sales.length === 0) return showToast('Tidak ada data untuk diekspor', 'error');

    const settings = DB.getSettingsCached();
    let revenue = 0;
    let profit = 0;
    for (let i = 0; i < sales.length; i++) {
      const t = sales[i];
      revenue += t.total;
      for (let j = 0; j < t.items.length; j++) {
        const item = t.items[j];
        profit += (item.price - item.cost) * item.qty;
      }
    }

    const rows = sales.map(s => `
      <tr>
        <td>${escapeHtml(s.receiptNo)}</td>
        <td>${formatDate(s.timestamp)}</td>
        <td>${escapeHtml(s.cashierName)}</td>
        <td>${s.items.length} item</td>
        <td>${formatRupiah(s.total)}</td>
        <td>${escapeHtml(s.paymentMethod)}</td>
      </tr>
    `).join('');

    const html = `
      <!DOCTYPE html><html><head>
      <meta charset="UTF-8">
      <title>Laporan Penjualan</title>
      <style>
        body{font-family:Arial,sans-serif;font-size:12px;margin:24px;}
        h1{font-size:18px;margin-bottom:2px;}
        .summary{display:flex;gap:24px;margin:12px 0;padding:12px;background:#f3f4f6;border-radius:6px;}
        .stat{flex:1;} .stat .label{font-size:11px;color:#666;} .stat .val{font-size:16px;font-weight:700;}
        table{width:100%;border-collapse:collapse;margin-top:14px;}
        th{background:#e5e7eb;padding:7px 10px;text-align:left;font-size:11px;}
        td{padding:6px 10px;border-bottom:1px solid #e5e7eb;}
        .footer{margin-top:14px;font-size:11px;color:#666;}
      </style>
      </head><body>
      <h1>${escapeHtml(settings.storeName || 'Toko')}</h1>
      <div style="color:#666;font-size:12px">Laporan Penjualan — Dicetak ${formatDate(Date.now())}</div>
      <div class="summary">
        <div class="stat"><div class="label">Total Pendapatan</div><div class="val">${formatRupiah(revenue)}</div></div>
        <div class="stat"><div class="label">Jumlah Transaksi</div><div class="val">${sales.length}</div></div>
        <div class="stat"><div class="label">Laba Bersih</div><div class="val">${formatRupiah(profit)}</div></div>
      </div>
      <table>
        <thead><tr><th>No Struk</th><th>Tanggal</th><th>Kasir</th><th>Item</th><th>Total</th><th>Metode</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="footer">Laporan dibuat otomatis oleh AksesorisPOS</div>
      </body></html>
    `;

    const win = window.open('', '_blank');
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); win.close(); }, 300);
  }

  /* ---------- Init ---------- */
  function init() {
    if (_eventsBound) return;
    _eventsBound = true;

    document.getElementById('report-period').addEventListener('change', () => {
      const isCustom = document.getElementById('report-period').value === 'custom';
      document.getElementById('report-date-from').style.display = isCustom ? 'block' : 'none';
      document.getElementById('report-date-to').style.display = isCustom ? 'block' : 'none';
      render();
    });
    document.getElementById('report-date-from').addEventListener('change', render);
    document.getElementById('report-date-to').addEventListener('change', render);
    document.getElementById('btn-export-csv').addEventListener('click', exportCSV);
    document.getElementById('btn-export-pdf').addEventListener('click', exportPDF);

    // History filter & delegation
    document.getElementById('btn-history-filter').addEventListener('click', () => renderHistory(true));
    document.getElementById('history-tbody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-view-receipt]');
      if (!btn) return;
      const sale = historySales.find(s => String(s.id) === String(btn.dataset.viewReceipt));
      if (sale) {
        Receipt.show(sale, DB.getSettingsCached());
      }
    });

    // History pagination
    document.getElementById('btn-history-prev').addEventListener('click', () => {
      if (historyPage > 1) {
        historyPage--;
        drawHistoryTable();
      }
    });
    document.getElementById('btn-history-next').addEventListener('click', () => {
      const totalPages = Math.ceil(historySales.length / itemsPerPage) || 1;
      if (historyPage < totalPages) {
        historyPage++;
        drawHistoryTable();
      }
    });

    // Set default dates
    const today = new Date().toISOString().slice(0, 10);
    document.getElementById('history-date-from').value = today;
    document.getElementById('history-date-to').value = today;
    document.getElementById('report-date-from').value = today;
    document.getElementById('report-date-to').value = today;
  }

  return { init, render, renderHistory };
})();
