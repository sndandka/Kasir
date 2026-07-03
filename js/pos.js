/* ============================================================
   pos.js — Kasir / Point-of-Sale (Async Supabase)
   Produk grid, keranjang belanja, checkout, struk
   ============================================================ */

const POS = (() => {
  let products = [];
  let cart = [];
  let activeCategory = 'Semua';

  /* ---------- Init ---------- */
  async function init() {
    await refresh();
    bindEvents();
  }

  async function refresh() {
    products = await DB.getProducts();
    renderCategories();
    renderProducts();
  }

  /* ---------- Category Tabs ---------- */
  function renderCategories() {
    const categories = ['Semua', ...new Set(products.map(p => p.category).filter(Boolean))];
    const wrap = document.getElementById('category-tabs');
    wrap.innerHTML = '';
    categories.forEach(cat => {
      const btn = document.createElement('button');
      btn.className = 'category-tab' + (cat === activeCategory ? ' active' : '');
      btn.textContent = cat;
      btn.addEventListener('click', () => {
        activeCategory = cat;
        renderCategories();
        renderProducts();
      });
      wrap.appendChild(btn);
    });
  }

  /* ---------- Product Grid ---------- */
  function renderProducts() {
    const query = document.getElementById('pos-search').value.toLowerCase();
    const grid = document.getElementById('product-grid');

    let filtered = products.filter(p => p.stock > 0);

    if (activeCategory !== 'Semua') {
      filtered = filtered.filter(p => p.category === activeCategory);
    }

    if (query) {
      filtered = filtered.filter(p => {
        const hay = [p.name, p.category, p.brand, ...(p.compatible || [])].join(' ').toLowerCase();
        return hay.includes(query);
      });
    }

    // Show out-of-stock too for completeness (greyed out)
    let outOfStock = products.filter(p => p.stock <= 0);
    if (activeCategory !== 'Semua') outOfStock = outOfStock.filter(p => p.category === activeCategory);
    if (query) outOfStock = outOfStock.filter(p => {
      const hay = [p.name, p.category, p.brand, ...(p.compatible || [])].join(' ').toLowerCase();
      return hay.includes(query);
    });

    grid.innerHTML = '';

    if (filtered.length === 0 && outOfStock.length === 0) {
      grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1">Tidak ada produk tersedia</div>';
      return;
    }

    const allProducts = [...filtered, ...outOfStock];

    allProducts.forEach(p => {
      const imgHtml = p.image_url
        ? `<div class="pc-image"><img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy"></div>`
        : `<div class="pc-image placeholder"><span>📱</span></div>`;

      const stockClass = p.stock <= 0 ? 'zero' : (p.stock <= (p.min_stock || 5) ? 'low' : '');
      const outOfStockClass = p.stock <= 0 ? ' out-of-stock' : '';

      const card = document.createElement('div');
      card.className = 'product-card' + outOfStockClass;
      card.innerHTML = `
        ${imgHtml}
        <div class="pc-body">
          <div class="pc-name">${escapeHtml(p.name)}</div>
          <div class="pc-price">${formatRupiah(p.price)}</div>
          <div class="pc-stock ${stockClass}">Stok: ${p.stock}</div>
        </div>
        ${p.stock > 0 ? `<button class="pc-add-btn" title="Tambah ke keranjang">+</button>` : ''}
      `;
      if (p.stock > 0) {
        const addBtn = card.querySelector('.pc-add-btn');
        addBtn.addEventListener('click', (e) => { e.stopPropagation(); addToCart(p); });
        card.addEventListener('click', () => addToCart(p));
      }
      grid.appendChild(card);
    });
  }

  /* ---------- Cart ---------- */
  function addToCart(product) {
    const defaultBrand = product.brand || '';
    const defaultColor = '';
    const existing = cart.find(i => i.productId === product.id && i.discountValue === 0 && i.selectedBrand === defaultBrand && i.selectedColor === defaultColor);
    if (existing) {
      if (existing.qty >= product.stock) {
        showToast('Stok tidak mencukupi', 'error');
        return;
      }
      existing.qty++;
      existing.lineTotal = calcLineTotal(existing);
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
    }
    renderCart();
  }

  function calcLineTotal(item) {
    const base = item.price * item.qty;
    let disc = 0;
    if (item.discountType === 'percent') {
      disc = base * (item.discountValue / 100);
    } else {
      disc = item.discountValue;
    }
    return Math.max(0, base - disc);
  }

  function renderCart() {
    const wrap = document.getElementById('cart-items');
    wrap.innerHTML = '';

    if (cart.length === 0) {
      wrap.innerHTML = '<div class="empty-state">Keranjang masih kosong</div>';
      updateSummary();
      return;
    }

    cart.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'cart-item';

      // Find product image
      const prod = products.find(p => p.id === item.productId);
      const thumbHtml = prod && prod.image_url
        ? `<div class="ci-thumb"><img src="${escapeHtml(prod.image_url)}" alt=""></div>`
        : `<div class="ci-thumb">📱</div>`;

      // Get variants from product (comma separated string)
      const variants = prod && prod.variant ? prod.variant.split(',').map(v => v.trim()).filter(Boolean) : [];

      row.innerHTML = `
        <div class="ci-main-row" style="display:flex; align-items:center; gap:10px; width:100%;">
          ${thumbHtml}
          <div class="ci-info" style="flex:1; min-width:0;">
            <div class="ci-name" style="font-weight:600; font-size:12.5px; line-height:1.3; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
            <div class="ci-price" style="font-size:11.5px; color:var(--text-muted); font-weight:500; margin-top:2px;">${formatRupiah(item.price)}</div>
          </div>
          <div class="ci-qty-group">
            <button class="ci-qty-btn" data-dec="${idx}">−</button>
            <span class="ci-qty-val">${item.qty}</span>
            <button class="ci-qty-btn" data-inc="${idx}">+</button>
          </div>
          <div class="ci-subtotal" style="font-size:13px; font-weight:700; color:var(--text); min-width:60px; text-align:right;">${formatRupiah(item.lineTotal)}</div>
          <button class="ci-remove" data-remove="${idx}" title="Hapus">✕</button>
        </div>
        <div class="ci-meta-row" style="display:flex; gap:8px; width:100%; padding-left:50px;">
          <input type="text" class="ci-brand-input" data-idx="${idx}" placeholder="Merk..." value="${escapeHtml(item.selectedBrand || '')}" style="flex:1; min-width:0; padding:6px 10px; font-size:11px; border-radius:6px; border:1px solid var(--border); background:#fff;">
          <input list="colors-${idx}" class="ci-color-input" data-idx="${idx}" placeholder="Warna..." value="${escapeHtml(item.selectedColor || '')}" style="flex:1; min-width:0; padding:6px 10px; font-size:11px; border-radius:6px; border:1px solid var(--border); background:#fff;">
          <datalist id="colors-${idx}">
            ${variants.map(v => `<option value="${escapeHtml(v)}">`).join('')}
          </datalist>
        </div>
      `;
      wrap.appendChild(row);
    });

    // Bind controls
    wrap.querySelectorAll('[data-dec]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.dataset.dec);
        if (cart[i].qty > 1) { cart[i].qty--; cart[i].lineTotal = calcLineTotal(cart[i]); }
        else cart.splice(i, 1);
        renderCart();
      });
    });
    wrap.querySelectorAll('[data-inc]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.dataset.inc);
        if (cart[i].qty < cart[i].maxStock) { cart[i].qty++; cart[i].lineTotal = calcLineTotal(cart[i]); }
        else showToast('Stok tidak mencukupi', 'error');
        renderCart();
      });
    });
    wrap.querySelectorAll('[data-remove]').forEach(btn => {
      btn.addEventListener('click', () => {
        cart.splice(parseInt(btn.dataset.remove), 1);
        renderCart();
      });
    });

    // Bind brand and color updates (using input event for real-time state tracking)
    wrap.querySelectorAll('.ci-brand-input').forEach(input => {
      input.addEventListener('input', () => {
        const idx = parseInt(input.dataset.idx);
        cart[idx].selectedBrand = input.value;
      });
    });

    wrap.querySelectorAll('.ci-color-input').forEach(input => {
      input.addEventListener('input', () => {
        const idx = parseInt(input.dataset.idx);
        cart[idx].selectedColor = input.value;
      });
    });

    // Update mobile cart count badge
    const elMCartCount = document.getElementById('m-cart-count');
    if (elMCartCount) {
      const totalQty = cart.reduce((sum, item) => sum + item.qty, 0);
      elMCartCount.textContent = totalQty;
    }

    updateSummary();
  }

  function updateSummary() {
    const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
    const itemDiscount = cart.reduce((s, i) => s + (i.price * i.qty - i.lineTotal), 0);

    const discVal = parseFloat(document.getElementById('cart-discount-value').value) || 0;
    const discType = document.getElementById('cart-discount-type').value;
    let cartDiscount = 0;
    if (discType === 'percent') cartDiscount = (subtotal - itemDiscount) * (discVal / 100);
    else cartDiscount = discVal;

    const totalDiscount = itemDiscount + cartDiscount;
    const afterDiscount = Math.max(0, subtotal - totalDiscount);

    // Tax (read from settings async – for display, skip tax here, show at checkout)
    const totalBayar = afterDiscount;

    // Update summary elements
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
    cart.forEach(item => { item.lineTotal = calcLineTotal(item); });
    renderCart();
  }

  /* ---------- Checkout ---------- */
  async function openCheckout() {
    if (cart.length === 0) return showToast('Keranjang kosong', 'error');
    const settings = await DB.getSettings();

    const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
    const itemDiscount = cart.reduce((s, i) => s + (i.price * i.qty - i.lineTotal), 0);
    const discVal = parseFloat(document.getElementById('cart-discount-value').value) || 0;
    const discType = document.getElementById('cart-discount-type').value;
    let cartDiscount = discType === 'percent' ? (subtotal - itemDiscount) * (discVal / 100) : discVal;
    const totalDiscount = itemDiscount + cartDiscount;
    const afterDiscount = Math.max(0, subtotal - totalDiscount);
    const tax = settings.taxEnabled ? afterDiscount * (settings.taxPercent / 100) : 0;
    const total = afterDiscount + tax;

    document.getElementById('co-subtotal').textContent = formatRupiah(subtotal);
    document.getElementById('co-discount').textContent = '− ' + formatRupiah(totalDiscount);
    document.getElementById('co-tax').textContent = formatRupiah(tax);
    document.getElementById('co-total').textContent = formatRupiah(total);
    document.getElementById('co-received').value = '';
    document.getElementById('co-change').textContent = formatRupiah(0);

    App.openModal('modal-checkout');
    document.getElementById('co-received').focus();
  }

  async function processCheckout() {
    const settings = await DB.getSettings();
    const method = document.getElementById('co-method').value;
    const received = parseFloat(document.getElementById('co-received').value) || 0;

    const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
    const itemDiscount = cart.reduce((s, i) => s + (i.price * i.qty - i.lineTotal), 0);
    const discVal = parseFloat(document.getElementById('cart-discount-value').value) || 0;
    const discType = document.getElementById('cart-discount-type').value;
    let cartDiscount = discType === 'percent' ? (subtotal - itemDiscount) * (discVal / 100) : discVal;
    const totalDiscount = itemDiscount + cartDiscount;
    const afterDiscount = Math.max(0, subtotal - totalDiscount);
    const tax = settings.taxEnabled ? afterDiscount * (settings.taxPercent / 100) : 0;
    const total = afterDiscount + tax;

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

      const sale = {
        receiptNo,
        timestamp: Date.now(),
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

      await DB.insertSale(sale);

      // Update stock
      for (const item of cart) {
        const product = products.find(p => p.id === item.productId);
        if (product) {
          const newStock = Math.max(0, product.stock - item.qty);
          await DB.updateProductStock(item.productId, newStock);
          await DB.insertStockLog({
            productId: item.productId,
            productName: item.name,
            type: 'out',
            change: -item.qty,
            note: `Terjual - ${receiptNo}`,
            timestamp: Date.now(),
          });
        }
      }

      App.closeModal('modal-checkout');
      cart = [];
      document.getElementById('cart-discount-value').value = 0;

      await refresh();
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

  /* ---------- Events ---------- */
  function bindEvents() {
    // Search
    let searchTimer;
    document.getElementById('pos-search').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderProducts, 200);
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
