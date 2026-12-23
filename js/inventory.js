/* ============================================================
   inventory.js — Manajemen Inventaris (Admin Only) - Optimized Async Supabase
   CRUD produk, update stok, low-stock alerts, kompresi foto
   ============================================================ */

const Inventory = (() => {
  let editingId = null;
  let allProducts = [];
  let inventoryProducts = [];
  let inventoryPage = 1;
  const itemsPerPage = 10;
  let _eventsBound = false;

  function applyFilter() {
    const searchEl = document.getElementById('inv-search');
    const query = searchEl ? searchEl.value.trim().toLowerCase() : '';
    if (!query) {
      inventoryProducts = allProducts;
    } else {
      inventoryProducts = allProducts.filter(p => {
        const hay = `${p.name} ${p.category} ${p.brand || ''} ${(p.compatible || []).join(' ')}`.toLowerCase();
        return hay.includes(query);
      });
    }
  }

  function drawTable() {
    const tbody = document.getElementById('inventory-tbody');
    if (!tbody) return;

    if (inventoryProducts.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--text-muted);padding:30px">Tidak ada produk ditemukan</td></tr>';
      document.getElementById('inventory-page-info').textContent = 'Halaman 1 dari 1';
      document.getElementById('btn-inventory-prev').disabled = true;
      document.getElementById('btn-inventory-next').disabled = true;
      return;
    }

    const totalPages = Math.ceil(inventoryProducts.length / itemsPerPage) || 1;
    if (inventoryPage > totalPages) inventoryPage = totalPages;
    if (inventoryPage < 1) inventoryPage = 1;

    const startIdx = (inventoryPage - 1) * itemsPerPage;
    const paginatedProducts = inventoryProducts.slice(startIdx, startIdx + itemsPerPage);

    const rowsHtml = paginatedProducts.map(p => {
      const minStock = p.min_stock || p.minStock || 5;
      let stockBadge = '';
      if (p.stock <= 0)
        stockBadge = `<span class="badge badge-out">Habis</span>`;
      else if (p.stock <= minStock)
        stockBadge = `<span class="badge badge-low">Menipis</span>`;
      else
        stockBadge = `<span class="badge badge-ok">OK</span>`;

      const thumb = p.image_url
        ? `<img src="${escapeHtml(p.image_url)}" decoding="async" onerror="this.style.display='none'" style="width:36px;height:36px;border-radius:6px;object-fit:cover;vertical-align:middle;margin-right:8px;flex-shrink:0;">`
        : `<div style="display:inline-block;width:36px;height:36px;border-radius:6px;background:#f1f5f9;text-align:center;line-height:36px;margin-right:8px;vertical-align:middle;color:#94a3b8;font-size:16px;flex-shrink:0;">📦</div>`;

      return `
        <tr>
          <td>
            <div style="display:flex;align-items:center;">
              ${thumb}
              <div>
                <strong>${escapeHtml(p.name)}</strong>${p.variant ? '<br><small style="color:var(--text-muted)">' + escapeHtml(p.variant) + '</small>' : ''}
              </div>
            </div>
          </td>
          <td>${escapeHtml(p.category)}</td>
          <td>${escapeHtml(p.brand || '-')}</td>
          <td style="max-width:150px;font-size:12px">${escapeHtml((p.compatible || []).join(', ') || '-')}</td>
          <td>${formatRupiah(p.cost)}</td>
          <td>${formatRupiah(p.price)}</td>
          <td>${p.stock} ${stockBadge}</td>
          <td>${minStock}</td>
          <td>
            <div class="row-actions">
              <button class="icon-btn" title="Edit" data-edit="${escapeHtml(p.id)}">✏️</button>
              <button class="icon-btn" title="Update Stok" data-stock="${escapeHtml(p.id)}">📦</button>
              <button class="icon-btn danger" title="Hapus" data-delete="${escapeHtml(p.id)}">🗑</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    tbody.innerHTML = rowsHtml;

    document.getElementById('inventory-page-info').textContent = `Halaman ${inventoryPage} dari ${totalPages}`;
    document.getElementById('btn-inventory-prev').disabled = inventoryPage <= 1;
    document.getElementById('btn-inventory-next').disabled = inventoryPage >= totalPages;
  }

  /* ---------- Render Table ---------- */
  async function render(resetPage = true, forceRefresh = false) {
    if (resetPage) {
      inventoryPage = 1;
    }

    const tbody = document.getElementById('inventory-tbody');
    const cached = DB.getProductsCached();

    if (cached.length > 0 && !forceRefresh) {
      allProducts = cached;
      applyFilter();
      drawTable();
      // Sinkronkan di background bila cache TTL habis
      DB.getProducts().then(fresh => {
        if (fresh !== allProducts) {
          allProducts = fresh;
          applyFilter();
          drawTable();
        }
      }).catch(() => {});
      return;
    }

    if (allProducts.length === 0 && tbody) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--text-muted);padding:30px"><div class="spinner-sm"></div> Memuat data...</td></tr>';
    }

    allProducts = await DB.getProducts({ forceRefresh });
    applyFilter();
    drawTable();
  }

  /* ---------- Product Modal ---------- */
  function openAddModal() {
    editingId = null;
    document.getElementById('product-modal-title').textContent = 'Tambah Produk';
    document.getElementById('prod-id').value = '';
    document.getElementById('prod-name').value = '';
    document.getElementById('prod-category').value = 'Casing';
    document.getElementById('prod-brand').value = '';
    document.getElementById('prod-compat').value = '';
    document.getElementById('prod-variant').value = '';
    document.getElementById('prod-cost').value = '';
    document.getElementById('prod-price').value = '';
    document.getElementById('prod-stock').value = '';
    const settings = DB.getSettingsCached();
    document.getElementById('prod-minstock').value = settings.minStockDefault || 5;
    document.getElementById('prod-image-url').value = '';
    document.getElementById('prod-image-file').value = '';
    document.getElementById('prod-image-preview').innerHTML = '<span style="font-size:24px;color:#cbd5e1;">📷</span>';
    App.openModal('modal-product');
    document.getElementById('prod-name').focus();
  }

  function openEditModal(id) {
    const p = DB.getProductById(id) || allProducts.find(item => String(item.id) === String(id));
    if (!p) return;
    editingId = p.id;
    document.getElementById('product-modal-title').textContent = 'Edit Produk';
    document.getElementById('prod-id').value = p.id;
    document.getElementById('prod-name').value = p.name;
    document.getElementById('prod-category').value = p.category;
    document.getElementById('prod-brand').value = p.brand || '';
    document.getElementById('prod-compat').value = (p.compatible || []).join(', ');
    document.getElementById('prod-variant').value = p.variant || '';
    document.getElementById('prod-cost').value = p.cost;
    document.getElementById('prod-price').value = p.price;
    document.getElementById('prod-stock').value = p.stock;
    document.getElementById('prod-minstock').value = p.min_stock || p.minStock || 5;
    document.getElementById('prod-image-url').value = p.image_url || '';
    document.getElementById('prod-image-file').value = '';
    if (p.image_url) {
      document.getElementById('prod-image-preview').innerHTML = `<img src="${escapeHtml(p.image_url)}" style="width:100%;height:100%;object-fit:cover;">`;
    } else {
      document.getElementById('prod-image-preview').innerHTML = '<span style="font-size:24px;color:#cbd5e1;">📷</span>';
    }
    App.openModal('modal-product');
    document.getElementById('prod-name').focus();
  }

  async function saveProduct() {
    const name = document.getElementById('prod-name').value.trim();
    const cost = parseFloat(document.getElementById('prod-cost').value);
    const price = parseFloat(document.getElementById('prod-price').value);
    const stock = parseInt(document.getElementById('prod-stock').value, 10);

    if (!name) return showToast('Nama produk wajib diisi', 'error');
    if (isNaN(cost) || cost < 0) return showToast('Harga beli tidak valid', 'error');
    if (isNaN(price) || price < 0) return showToast('Harga jual tidak valid', 'error');
    if (isNaN(stock) || stock < 0) return showToast('Stok tidak valid', 'error');

    const compatRaw = document.getElementById('prod-compat').value;
    const compatible = compatRaw ? compatRaw.split(',').map(s => s.trim()).filter(Boolean) : [];
    const minStock = parseInt(document.getElementById('prod-minstock').value, 10) || 5;
    const imageUrl = document.getElementById('prod-image-url').value;

    const btnSave = document.getElementById('btn-save-product');
    btnSave.disabled = true;
    btnSave.textContent = '⏳ Menyimpan...';

    try {
      const productData = {
        name,
        category: document.getElementById('prod-category').value,
        brand: document.getElementById('prod-brand').value.trim(),
        compatible,
        variant: document.getElementById('prod-variant').value.trim(),
        cost,
        price,
        stock,
        minStock,
        imageUrl,
      };

      if (editingId) {
        const prev = DB.getProductById(editingId);
        const prevStock = prev ? prev.stock : stock;
        productData.id = editingId;

        const ops = [DB.saveProduct(productData)];
        if (stock !== prevStock) {
          const diff = stock - prevStock;
          ops.push(DB.insertStockLog({
            productId: editingId,
            productName: name,
            type: diff > 0 ? 'in' : 'adjust',
            change: diff,
            note: 'Penyesuaian manual via edit produk',
            timestamp: Date.now(),
          }));
        }
        await Promise.all(ops);
      } else {
        await DB.saveProduct(productData);
      }

      App.closeModal('modal-product');
      await render(false);
      await POS.refresh(false);
      showToast(editingId ? 'Produk berhasil diperbarui' : 'Produk berhasil ditambahkan', 'success');
    } catch (err) {
      console.error('Save product error:', err);
      showToast('Gagal menyimpan produk', 'error');
    } finally {
      btnSave.disabled = false;
      btnSave.textContent = 'Simpan';
    }
  }

  async function deleteProduct(id) {
    const p = DB.getProductById(id) || allProducts.find(item => String(item.id) === String(id));
    if (!p) return;
    if (!confirm(`Hapus produk "${p.name}"? Data tidak dapat dipulihkan.`)) return;

    try {
      await DB.deleteProduct(p.id);
      await render(false);
      await POS.refresh(false);
      showToast('Produk dihapus', '');
    } catch (err) {
      console.error('Delete product error:', err);
      showToast('Gagal menghapus produk', 'error');
    }
  }

  /* ---------- Stock Adjustment Modal ---------- */
  function openStockModal(id) {
    const p = DB.getProductById(id) || allProducts.find(item => String(item.id) === String(id));
    if (!p) return;
    document.getElementById('stock-prod-id').value = p.id;
    document.getElementById('stock-prod-name').textContent = p.name;
    document.getElementById('stock-current').value = p.stock + ' pcs';
    document.getElementById('stock-type').value = 'in';
    document.getElementById('stock-amount').value = 0;
    document.getElementById('stock-note').value = '';
    App.openModal('modal-stock');
    document.getElementById('stock-amount').focus();
  }

  async function saveStockAdjustment() {
    const id = document.getElementById('stock-prod-id').value;
    const type = document.getElementById('stock-type').value;
    const amount = parseInt(document.getElementById('stock-amount').value, 10) || 0;
    const note = document.getElementById('stock-note').value.trim();

    if (amount < 0) return showToast('Jumlah tidak boleh negatif', 'error');

    const btnSave = document.getElementById('btn-save-stock');
    btnSave.disabled = true;
    btnSave.textContent = '⏳ Menyimpan...';

    try {
      const product = DB.getProductById(id) || allProducts.find(item => String(item.id) === String(id));
      if (!product) return;

      const prevStock = product.stock;
      let newStock, change;

      if (type === 'in') {
        newStock = prevStock + amount;
        change = amount;
      } else {
        newStock = amount;
        change = amount - prevStock;
      }

      newStock = Math.max(0, newStock);

      await Promise.all([
        DB.updateProductStock(id, newStock),
        DB.insertStockLog({
          productId: id,
          productName: product.name,
          type,
          change,
          note: note || (type === 'in' ? 'Restok barang masuk' : 'Penyesuaian stok manual'),
          timestamp: Date.now(),
        }),
      ]);

      App.closeModal('modal-stock');
      await render(false);
      await POS.refresh(false);
      showToast('Stok berhasil diperbarui', 'success');
    } catch (err) {
      console.error('Stock adjustment error:', err);
      showToast('Gagal memperbarui stok', 'error');
    } finally {
      btnSave.disabled = false;
      btnSave.textContent = 'Simpan';
    }
  }

  /* ---------- Image compression helper ---------- */
  function compressImageToDataUrl(file, maxSize = 320, quality = 0.75) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = () => resolve(ev.target.result);
        img.onload = () => {
          let { width, height } = img;
          if (width > maxSize || height > maxSize) {
            if (width > height) {
              height = Math.round((height * maxSize) / width);
              width = maxSize;
            } else {
              width = Math.round((width * maxSize) / height);
              height = maxSize;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed.length < ev.target.result.length ? compressed : ev.target.result);
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------- Init ---------- */
  function init() {
    if (_eventsBound) return;
    _eventsBound = true;

    document.getElementById('btn-add-product').addEventListener('click', openAddModal);
    document.getElementById('btn-save-product').addEventListener('click', saveProduct);
    document.getElementById('btn-save-stock').addEventListener('click', saveStockAdjustment);

    // Event delegation pada tabel inventaris
    document.getElementById('inventory-tbody').addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-edit]');
      if (editBtn) { openEditModal(editBtn.dataset.edit); return; }
      const stockBtn = e.target.closest('[data-stock]');
      if (stockBtn) { openStockModal(stockBtn.dataset.stock); return; }
      const delBtn = e.target.closest('[data-delete]');
      if (delBtn) { deleteProduct(delBtn.dataset.delete); }
    });

    // Pencarian lokal instan (tanpa fetch DB ulang)
    let searchTimer;
    document.getElementById('inv-search').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        inventoryPage = 1;
        applyFilter();
        drawTable();
      }, 150);
    });

    // Inventory pagination
    document.getElementById('btn-inventory-prev').addEventListener('click', () => {
      if (inventoryPage > 1) {
        inventoryPage--;
        drawTable();
      }
    });
    document.getElementById('btn-inventory-next').addEventListener('click', () => {
      const totalPages = Math.ceil(inventoryProducts.length / itemsPerPage) || 1;
      if (inventoryPage < totalPages) {
        inventoryPage++;
        drawTable();
      }
    });

    document.getElementById('prod-image-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 3 * 1024 * 1024) {
        showToast('Ukuran file maksimal 3MB', 'error');
        e.target.value = '';
        return;
      }
      try {
        const base64 = await compressImageToDataUrl(file);
        document.getElementById('prod-image-url').value = base64;
        document.getElementById('prod-image-preview').innerHTML = `<img src="${base64}" style="width:100%;height:100%;object-fit:cover;">`;
      } catch (err) {
        showToast('Gagal memproses gambar', 'error');
      }
    });
  }

  return { init, render };
})();
