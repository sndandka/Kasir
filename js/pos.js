/* ============================================================
   pos.js — Kasir / Point-of-Sale (Optimized Async Supabase)
   Produk grid, keranjang belanja, checkout cepat, struk
   ============================================================ */

const POS = (() => {
  let products = [];
  let productMap = new Map();
  let cart = [];
  let activeCategory = 'Semua';
  let _eventsBound = false;
  let _lastSearchQuery = '';

  function setProducts(list) {
    products = list || [];
    productMap = new Map(products.map(p => [String(p.id), p]));
  }

  function hasProductDiff(prevList, nextList) {
    if (!prevList || prevList.length !== nextList.length) return true;
    for (let i = 0; i < nextList.length; i++) {
      const a = prevList[i];
      const b = nextList[i];
      if (
        !a ||
        a.id !== b.id ||
        a.name !== b.name ||
        a.category !== b.category ||
        a.brand !== b.brand ||
        a.variant !== b.variant ||
        a.stock !== b.stock ||
        a.price !== b.price ||
        a.image_url !== b.image_url ||
        a.updated_at !== b.updated_at
      ) {
        return true;
      }
    }
    return false;
  }

  /* ---------- Init ---------- */
  function init() {
    bindEvents();

    // Render instan dari cache jika tersedia agar langsung masuk tanpa tunggu jaringan
    const cached = DB.getProductsCached();
    if (cached.length > 0) {
      setProducts(cached);
      renderCategories();
      renderProducts();
    } else {
      const grid = document.getElementById('product-grid');
      if (grid) {
        grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1"><div class="spinner-sm"></div> Memuat produk...</div>';
      }
    }

    // Muat cache IndexedDB (berisi gambar lengkap bila localStorage penuh) sebelum sinkronisasi Supabase
    DB.getProductsFromIDB().then(idbProducts => {
      if (idbProducts && idbProducts.length > 0 && hasProductDiff(products, idbProducts)) {
        setProducts(idbProducts);
        renderCategories();
        renderProducts();
      }
    }).catch(() => {});

    // Sinkronisasi data terbaru di background (non-blocking)
    syncInBackground();
    DB.getSettings().catch(() => {});
  }

  async function syncInBackground() {
    try {
      const fresh = await DB.getProducts({ forceRefresh: true });
      if (hasProductDiff(products, fresh) || products.length === 0) {
        setProducts(fresh);
        renderCategories();
        renderProducts();
      }
    } catch (err) {
      console.error('POS background sync error:', err);
      if (products.length === 0) {
        renderProducts();
      }
    }
  }

  async function refresh(forceRefresh = false) {
    const cached = DB.getProductsCached();
    if (cached.length > 0 && products.length === 0) {
      setProducts(cached);
      renderCategories();
      renderProducts();
    }

    const data = await DB.getProducts({ forceRefresh });
    setProducts(data);
    renderCategories();
    renderProducts();
  }

  /* ---------- Category Tabs ---------- */
  function renderCategories() {
    const categories = ['Semua', ...new Set(products.map(p => p.category).filter(Boolean))];
    if (!categories.includes(activeCategory)) activeCategory = 'Semua';

    const wrap = document.getElementById('category-tabs');
    if (!wrap) return;

    const frag = document.createDocumentFragment();
    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      const btn = document.createElement('button');
      btn.className = 'category-tab' + (cat === activeCategory ? ' active' : '');
      btn.dataset.category = cat;
      btn.textContent = cat;
      frag.appendChild(btn);
    }
    wrap.replaceChildren(frag);
  }

  /* ---------- Product Grid ---------- */
  function renderProducts() {
    const searchEl = document.getElementById('pos-search');
    const query = searchEl ? searchEl.value.trim().toLowerCase() : '';
    _lastSearchQuery = query;

    const grid = document.getElementById('product-grid');
    if (!grid) return;

    const inStock = [];
    const outOfStock = [];

    for (let i = 0; i < products.length; i++) {
      const p = products[i];
      if (activeCategory !== 'Semua' && p.category !== activeCategory) continue;
      if (query) {
        const hay = `${p.name} ${p.category} ${p.brand || ''} ${(p.compatible || []).join(' ')}`.toLowerCase();
        if (!hay.includes(query)) continue;
      }
      if (p.stock > 0) inStock.push(p);
      else outOfStock.push(p);
    }

    if (inStock.length === 0 && outOfStock.length === 0) {
      grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1">Tidak ada produk tersedia</div>';
      return;
    }

    const allProducts = inStock.concat(outOfStock);
    const htmlParts = new Array(allProducts.length);

    for (let i = 0; i < allProducts.length; i++) {
      const p = allProducts[i];
      const imgHtml = p.image_url
        ? `<div class="pc-image"><img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" decoding="async" onerror="this.parentElement.classList.add('placeholder');this.parentElement.innerHTML='<span>📱</span>';"></div>`
        : `<div class="pc-image placeholder"><span>📱</span></div>`;

      const stockClass = p.stock <= 0 ? 'zero' : (p.stock <= (p.min_stock || 5) ? 'low' : '');
      const outOfStockClass = p.stock <= 0 ? ' out-of-stock' : '';

      htmlParts[i] = `
        <div class="product-card${outOfStockClass}" data-id="${escapeHtml(p.id)}">
          ${imgHtml}
          <div class="pc-body">
            <div class="pc-name">${escapeHtml(p.name)}</div>
            <div class="pc-price">${formatRupiah(p.price)}</div>
            <div class="pc-stock ${stockClass}">Stok: ${p.stock}</div>
          </div>
          ${p.stock > 0 ? `<button class="pc-add-btn" type="button" title="Tambah ke keranjang">+</button>` : ''}
        </div>
      `;
    }

    grid.innerHTML = htmlParts.join('');
  }

  /* ---------- Cart ---------- */
  function updateMobileCartCount() {
    const elMCartCount = document.getElementById('m-cart-count');
    if (elMCartCount) {
      let totalQty = 0;
      for (let i = 0; i < cart.length; i++) totalQty += cart[i].qty;
      elMCartCount.textContent = totalQty;
    }
  }

  function addToCart(product) {
    if (!product || product.stock <= 0) return;
    const defaultBrand = product.brand || '';
    const defaultColor = '';
    const existingIdx = cart.findIndex(i =>
      i.productId === product.id &&
      i.discountValue === 0 &&
      i.selectedBrand === defaultBrand &&
      i.selectedColor === defaultColor
    );

    if (existingIdx !== -1) {
      const existing = cart[existingIdx];
      if (existing.qty >= product.stock) {
        showToast('Stok tidak mencukupi', 'error');
        return;
      }
      existing.qty++;
      existing.lineTotal = calcLineTotal(existing);
      updateCartRowUI(existingIdx);
    } else {
      cart.push({
        productId: product.id,
        name: product.name,
        price: product.price,
        cost: product.cost,
        qty: 1,
        discountValue: 0,
        discountType: 'percent',
        lineTotal: product.price,
        maxStock: product.stock,
        selectedBrand: defaultBrand,
        selectedColor: defaultColor,
      });
      renderCart();
    }
  }

  function calcLineTotal(item) {
    const base = item.price * item.qty;
    const disc = item.discountType === 'percent'
      ? base * (item.discountValue / 100)
      : item.discountValue;
    return Math.max(0, base - disc);
  }

  function updateCartRowUI(idx) {
    const wrap = document.getElementById('cart-items');
    const row = wrap && wrap.children[idx];
    if (!row || !row.classList.contains('cart-item')) {
      renderCart();
      return;
    }
    const item = cart[idx];
    const qtyEl = row.querySelector('.ci-qty-val');
    const subEl = row.querySelector('.ci-subtotal');
    if (qtyEl) qtyEl.textContent = item.qty;
    if (subEl) subEl.textContent = formatRupiah(item.lineTotal);
    updateMobileCartCount();
    updateSummary();
  }

  function renderCart() {
    const wrap = document.getElementById('cart-items');
    if (!wrap) return;

    if (cart.length === 0) {
      wrap.innerHTML = '<div class="empty-state">Keranjang masih kosong</div>';
      updateMobileCartCount();
      updateSummary();
      return;
    }

    const htmlParts = new Array(cart.length);
    for (let idx = 0; idx < cart.length; idx++) {
      const item = cart[idx];
      const prod = productMap.get(String(item.productId));
      const thumbHtml = prod && prod.image_url
        ? `<div class="ci-thumb"><img src="${escapeHtml(prod.image_url)}" alt="" decoding="async"></div>`
        : `<div class="ci-thumb">📱</div>`;

      const variants = prod && prod.variant
        ? prod.variant.split(',').map(v => v.trim()).filter(Boolean)
        : [];

      htmlParts[idx] = `
        <div class="cart-item" data-idx="${idx}">
          <div class="ci-main-row">
            ${thumbHtml}
            <div class="ci-info">
              <div class="ci-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
              <div class="ci-price">${formatRupiah(item.price)}</div>
            </div>
            <div class="ci-qty-group">
              <button class="ci-qty-btn" type="button" data-dec="${idx}">−</button>
              <span class="ci-qty-val">${item.qty}</span>
              <button class="ci-qty-btn" type="button" data-inc="${idx}">+</button>
            </div>
            <div class="ci-subtotal">${formatRupiah(item.lineTotal)}</div>
            <button class="ci-remove" type="button" data-remove="${idx}" title="Hapus">✕</button>
          </div>
          <div class="ci-meta-row">
            <input type="text" class="ci-brand-input" data-idx="${idx}" placeholder="Merk..." value="${escapeHtml(item.selectedBrand || '')}">
            <input list="colors-${idx}" class="ci-color-input" data-idx="${idx}" placeholder="Warna..." value="${escapeHtml(item.selectedColor || '')}">
            <datalist id="colors-${idx}">
              ${variants.map(v => `<option value="${escapeHtml(v)}">`).join('')}
            </datalist>
          </div>
        </div>
      `;
    }

    wrap.innerHTML = htmlParts.join('');
    updateMobileCartCount();
    updateSummary();
  }

  function updateSummary() {
    let subtotal = 0;
    let itemDiscount = 0;
    for (let i = 0; i < cart.length; i++) {
      const item = cart[i];
      const base = item.price * item.qty;
      subtotal += base;
      itemDiscount += (base - item.lineTotal);
    }

    const discVal = parseFloat(document.getElementById('cart-discount-value').value) || 0;
    const discType = document.getElementById('cart-discount-type').value;
    const cartDiscount = discType === 'percent'
      ? (subtotal - itemDiscount) * (discVal / 100)
      : discVal;

    const totalDiscount = itemDiscount + cartDiscount;
    const afterDiscount = Math.max(0, subtotal - totalDiscount);
    const totalBayar = afterDiscount;

    const elSubtotal = document.getElementById('sum-subtotal');
    const elTotalAkhir = document.getElementById('sum-total-akhir');
    const elDiscount = document.getElementById('sum-discount');
    const elTotal = document.getElementById('sum-total');
    const elCheckoutTotal = document.getElementById('btn-checkout-total');

    if (elSubtotal) elSubtotal.textContent = formatRupiah(subtotal);
    if (elTotalAkhir) elTotalAkhir.textContent = formatRupiah(afterDiscount);
    if (elDiscount) elDiscount.textContent = totalDiscount > 0 ? '− ' + formatRupiah(totalDiscount) : formatRupiah(0);
    if (elTotal) elTotal.textContent = formatRupiah(totalBayar);
    if (elCheckoutTotal) elCheckoutTotal.textContent = formatRupiah(totalBayar);
  }

  function recalculate() {
    for (let i = 0; i < cart.length; i++) {
      cart[i].lineTotal = calcLineTotal(cart[i]);
    }
    renderCart();
  }

  /* ---------- Checkout ---------- */
  function computeCheckoutTotals(settings) {
    let subtotal = 0;
    let itemDiscount = 0;
    for (let i = 0; i < cart.length; i++) {
      const item = cart[i];
      const base = item.price * item.qty;
      subtotal += base;
      itemDiscount += (base - item.lineTotal);
    }
    const discVal = parseFloat(document.getElementById('cart-discount-value').value) || 0;
    const discType = document.getElementById('cart-discount-type').value;
    const cartDiscount = discType === 'percent' ? (subtotal - itemDiscount) * (discVal / 100) : discVal;
    const totalDiscount = itemDiscount + cartDiscount;
    const afterDiscount = Math.max(0, subtotal - totalDiscount);
    const tax = settings.taxEnabled ? afterDiscount * (settings.taxPercent / 100) : 0;
    const total = afterDiscount + tax;
    return { subtotal, totalDiscount, tax, total };
  }

  function openCheckout() {
    if (cart.length === 0) return showToast('Keranjang kosong', 'error');
    const settings = DB.getSettingsCached();
    const { subtotal, totalDiscount, tax, total } = computeCheckoutTotals(settings);

    document.getElementById('co-subtotal').textContent = formatRupiah(subtotal);
    document.getElementById('co-discount').textContent = '− ' + formatRupiah(totalDiscount);
    document.getElementById('co-tax').textContent = formatRupiah(tax);
    document.getElementById('co-total').textContent = formatRupiah(total);
    document.getElementById('co-received').value = '';
    document.getElementById('co-change').textContent = formatRupiah(0);

    App.openModal('modal-checkout');
    document.getElementById('co-received').focus();

    // Sinkronisasi settings jika belum terbaru tanpa memblokir modal
    DB.getSettings().then(freshSettings => {
      if (freshSettings.taxEnabled !== settings.taxEnabled || freshSettings.taxPercent !== settings.taxPercent) {
        const updated = computeCheckoutTotals(freshSettings);
        document.getElementById('co-tax').textContent = formatRupiah(updated.tax);
        document.getElementById('co-total').textContent = formatRupiah(updated.total);
      }
    }).catch(() => {});
  }

  async function processCheckout() {
    const settings = DB.getSettingsCached();
    const method = document.getElementById('co-method').value;
    const received = parseFloat(document.getElementById('co-received').value) || 0;

    const { subtotal, totalDiscount, tax, total } = computeCheckoutTotals(settings);

    if (method === 'Tunai' && received < total) {
      return showToast('Uang diterima kurang', 'error');
    }

    const btnPay = document.getElementById('btn-pay');
    btnPay.disabled = true;
    btnPay.textContent = '⏳ Memproses...';

    try {
      const user = Auth.currentUser();
      const count = await DB.getSalesCount();
      const receiptNo = 'TRX' + String(count + 1).padStart(5, '0');
      const now = Date.now();

      const sale = {
        receiptNo,
        timestamp: now,
        cashierId: user.id,
        cashierName: user.fullname,
        items: cart.map(i => ({
          productId: i.productId,
          name: i.name,
          price: i.price,
          cost: i.cost,
          qty: i.qty,
          discountValue: i.discountValue,
          discountType: i.discountType,
          lineTotal: i.lineTotal,
          brand: i.selectedBrand || '',
          variant: i.selectedColor || '',
        })),
        subtotal,
        discount: totalDiscount,
        tax,
        total,
        paymentMethod: method,
        received,
        change: Math.max(0, received - total),
      };

      const stockUpdates = [];
      const stockLogs = [];
      for (let i = 0; i < cart.length; i++) {
        const item = cart[i];
        const product = productMap.get(String(item.productId));
        if (product) {
          const newStock = Math.max(0, product.stock - item.qty);
          stockUpdates.push({ id: item.productId, stock: newStock });
          stockLogs.push({
            productId: item.productId,
            productName: item.name,
            type: 'out',
            change: -item.qty,
            note: `Terjual - ${receiptNo}`,
            timestamp: now,
          });
        }
      }

      // Jalankan insert sale, update stok, dan insert stock_log secara paralel!
      await Promise.all([
        DB.insertSale(sale),
        DB.updateProductsStockBatch(stockUpdates),
        DB.insertStockLogs(stockLogs),
      ]);

      App.closeModal('modal-checkout');
      cart = [];
      document.getElementById('cart-discount-value').value = 0;

      // Update UI langsung dari cache yang sudah diperbarui oleh updateProductsStockBatch
      setProducts(DB.getProductsCached());
      renderProducts();
      renderCart();

      // Show receipt
      Receipt.show(sale, settings);
      showToast('Transaksi berhasil!', 'success');
    } catch (err) {
      console.error('Checkout error:', err);
      showToast('Gagal memproses transaksi', 'error');
    } finally {
      btnPay.disabled = false;
      btnPay.textContent = '✓ Bayar Sekarang';
    }
  }

  /* ---------- Events (bound once via event delegation) ---------- */
  function bindEvents() {
    if (_eventsBound) return;
    _eventsBound = true;

    // Search
    let searchTimer;
    document.getElementById('pos-search').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderProducts, 150);
    });

    // Category tabs delegation
    document.getElementById('category-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.category-tab');
      if (!btn || !btn.dataset.category) return;
      activeCategory = btn.dataset.category;
      document.querySelectorAll('#category-tabs .category-tab').forEach(el => {
        el.classList.toggle('active', el.dataset.category === activeCategory);
      });
      renderProducts();
    });

    // Product grid delegation
    document.getElementById('product-grid').addEventListener('click', (e) => {
      const card = e.target.closest('.product-card');
      if (!card || card.classList.contains('out-of-stock')) return;
      const product = productMap.get(String(card.dataset.id));
      if (product) addToCart(product);
    });

    // Cart items delegation
    const cartWrap = document.getElementById('cart-items');
    cartWrap.addEventListener('click', (e) => {
      const decBtn = e.target.closest('[data-dec]');
      if (decBtn) {
        const i = parseInt(decBtn.dataset.dec, 10);
        if (!cart[i]) return;
        if (cart[i].qty > 1) {
          cart[i].qty--;
          cart[i].lineTotal = calcLineTotal(cart[i]);
          updateCartRowUI(i);
        } else {
          cart.splice(i, 1);
          renderCart();
        }
        return;
      }

      const incBtn = e.target.closest('[data-inc]');
      if (incBtn) {
        const i = parseInt(incBtn.dataset.inc, 10);
        if (!cart[i]) return;
        if (cart[i].qty < cart[i].maxStock) {
          cart[i].qty++;
          cart[i].lineTotal = calcLineTotal(cart[i]);
          updateCartRowUI(i);
        } else {
          showToast('Stok tidak mencukupi', 'error');
        }
        return;
      }

      const removeBtn = e.target.closest('[data-remove]');
      if (removeBtn) {
        const i = parseInt(removeBtn.dataset.remove, 10);
        cart.splice(i, 1);
        renderCart();
      }
    });

    cartWrap.addEventListener('input', (e) => {
      const target = e.target;
      if (target.classList.contains('ci-brand-input')) {
        const idx = parseInt(target.dataset.idx, 10);
        if (cart[idx]) cart[idx].selectedBrand = target.value;
      } else if (target.classList.contains('ci-color-input')) {
        const idx = parseInt(target.dataset.idx, 10);
        if (cart[idx]) cart[idx].selectedColor = target.value;
      }
    });

    // Clear cart
    document.getElementById('btn-clear-cart').addEventListener('click', () => {
      if (cart.length && confirm('Kosongkan keranjang?')) { cart = []; renderCart(); }
    });

    // Cart discount live update
    document.getElementById('cart-discount-value').addEventListener('input', updateSummary);
    document.getElementById('cart-discount-type').addEventListener('change', updateSummary);

    // Checkout button
    document.getElementById('btn-checkout').addEventListener('click', openCheckout);

    // Received input → auto change
    document.getElementById('co-received').addEventListener('input', () => {
      const received = parseFloat(document.getElementById('co-received').value) || 0;
      const totalText = document.getElementById('co-total').textContent;
      const total = parseFloat(totalText.replace(/[^0-9]/g, '')) || 0;
      const change = Math.max(0, received - total);
      document.getElementById('co-change').textContent = formatRupiah(change);
    });

    // Pay button
    document.getElementById('btn-pay').addEventListener('click', processCheckout);

    // Mobile Tabs
    const btnMProducts = document.getElementById('btn-m-products');
    const btnMCart = document.getElementById('btn-m-cart');
    const posLayout = document.querySelector('.pos-layout');

    if (btnMProducts && btnMCart && posLayout) {
      btnMProducts.addEventListener('click', () => {
        btnMProducts.classList.add('active');
        btnMCart.classList.remove('active');
        posLayout.classList.remove('show-cart');
      });

      btnMCart.addEventListener('click', () => {
        btnMCart.classList.add('active');
        btnMProducts.classList.remove('active');
        posLayout.classList.add('show-cart');
      });
    }
  }

  return { init, refresh, recalculate };
})();
