/* ============================================================
   db.js — Database layer menggunakan Supabase + Caching Cepat
   Semua operasi async (return Promise) dengan memory + localStorage cache
   ============================================================ */

const DB = (() => {
  const CACHE_KEYS = {
    products: 'pos_cache_products_v1',
    settings: 'pos_cache_settings_v1',
    authUsers: 'pos_cache_auth_users_v1',
  };
  const DEFAULT_TTL_MS = 30000; // 30 detik fresh cache
  const DEMO_USERS = [
    { id: '00000000-0000-0000-0000-000000000001', username: 'admin', password: 'admin123', fullname: 'Admin Toko', role: 'admin' },
    { id: '00000000-0000-0000-0000-000000000002', username: 'kasir', password: 'kasir123', fullname: 'Kasir 1', role: 'kasir' },
  ];

  let _productsCache = null;
  let _productsFetchedAt = 0;
  let _productsPromise = null;

  let _settingsCache = null;
  let _settingsFetchedAt = 0;
  let _settingsPromise = null;

  let _usersCache = null;
  let _usersFetchedAt = 0;
  let _usersPromise = null;

  /* ---------- IndexedDB cache (untuk gambar produk berukuran besar) ---------- */
  const IDB_NAME = 'kasirkita_cache_v1';
  const IDB_STORE = 'kv';
  let _idbPromise = null;

  function openIDB() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (_idbPromise) return _idbPromise;
    _idbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
    return _idbPromise;
  }

  async function readIDB(key) {
    const db = await openIDB();
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }

  async function writeIDB(key, value) {
    const db = await openIDB();
    if (!db) return;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) {
        resolve();
      }
    });
  }

  /* ---------- Safe localStorage helpers ---------- */
  function readCache(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeCache(key, value) {
    if (key === CACHE_KEYS.products) {
      writeIDB(key, value);
    }
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      // Jika melebihi quota localStorage (~5MB), simpan versi ringan di localStorage (gambar lengkap tetap aman di IndexedDB)
      if (key === CACHE_KEYS.products && Array.isArray(value)) {
        try {
          const lite = value.map(p => ({
            ...p,
            image_url: p.image_url && p.image_url.startsWith('data:') && p.image_url.length > 4096 ? '' : p.image_url,
          }));
          localStorage.setItem(key, JSON.stringify(lite));
        } catch (err) {
          // Abaikan jika storage penuh
        }
      }
    }
  }

  function hasClient() {
    return typeof window.supabase !== 'undefined' && window.supabase && typeof window.supabase.from === 'function';
  }

  async function ensureClient(timeoutMs = 3500) {
    if (hasClient()) return true;
    if (typeof window.ensureSupabaseReady === 'function') {
      await window.ensureSupabaseReady(timeoutMs);
    }
    return hasClient();
  }

  function withTimeout(promise, ms = 8000, label = 'Request timeout') {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), ms);
      }),
    ]).finally(() => clearTimeout(timer));
  }

  /* ---------- UUID generator ---------- */
  function uid() {
    return crypto.randomUUID ? crypto.randomUUID() :
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
      });
  }

  /* ---------- Normalizers ---------- */
  function normalizeProduct(p) {
    return {
      ...p,
      compatible: Array.isArray(p.compatible) ? p.compatible : [],
      image_url: typeof p.image_url === 'string' ? p.image_url.trim() : '',
      cost: Number(p.cost),
      price: Number(p.price),
      stock: Number(p.stock) || 0,
      min_stock: Number(p.min_stock ?? p.minStock ?? 5),
    };
  }

  function normalizeSale(s) {
    return {
      ...s,
      timestamp: Number(s.timestamp),
      receiptNo: s.receipt_no,
      cashierId: s.cashier_id,
      cashierName: s.cashier_name,
      paymentMethod: s.payment_method,
      subtotal: Number(s.subtotal),
      discount: Number(s.discount),
      tax: Number(s.tax),
      total: Number(s.total),
      received: Number(s.received),
      change: Number(s.change),
      items: Array.isArray(s.items) ? s.items : [],
    };
  }

  /* ---------- Users ---------- */
  function getUsersCached() {
    return _usersCache || [];
  }

  function rememberAuthUser(user, password) {
    const cached = readCache(CACHE_KEYS.authUsers) || [];
    const entry = {
      id: user.id,
      username: user.username,
      password,
      fullname: user.fullname,
      role: user.role,
    };
    const next = cached.filter(u => u.username !== user.username);
    next.push(entry);
    writeCache(CACHE_KEYS.authUsers, next);
  }

  function authenticateOffline(username, password) {
    const cached = readCache(CACHE_KEYS.authUsers);
    const pool = Array.isArray(cached) && cached.length > 0
      ? [...cached, ...DEMO_USERS.filter(d => !cached.some(c => c.username === d.username))]
      : DEMO_USERS;
    const match = pool.find(u => u.username === username && u.password === password);
    if (!match) return null;
    return {
      id: match.id,
      username: match.username,
      fullname: match.fullname,
      role: match.role,
      _offlineAuth: true,
    };
  }

  async function authenticateUser(username, password) {
    const ready = await ensureClient(3500);
    if (!ready) {
      return authenticateOffline(username, password);
    }

    try {
      const { data, error } = await withTimeout(
        window.supabase
          .from('users')
          .select('id, username, fullname, role')
          .eq('username', username)
          .eq('password', password)
          .limit(1),
        8000,
        'Login timeout'
      );

      if (error) {
        console.error('authenticateUser error:', error);
        const offlineUser = authenticateOffline(username, password);
        if (offlineUser) return offlineUser;
        throw error;
      }

      if (data && data.length > 0) {
        rememberAuthUser(data[0], password);
        return data[0];
      }
      return null;
    } catch (err) {
      console.warn('Supabase login fallback ke lokal:', err && err.message ? err.message : err);
      const offlineUser = authenticateOffline(username, password);
      if (offlineUser) return offlineUser;
      throw err;
    }
  }

  async function getUsers({ forceRefresh = false, maxAgeMs = DEFAULT_TTL_MS } = {}) {
    if (!forceRefresh && _usersCache && (Date.now() - _usersFetchedAt < maxAgeMs)) {
      return _usersCache;
    }
    if (_usersPromise) return _usersPromise;
    if (!(await ensureClient())) return _usersCache || [];

    _usersPromise = (async () => {
      try {
        const { data, error } = await withTimeout(
          window.supabase
            .from('users')
            .select('id, username, fullname, role, created_at')
            .order('created_at'),
          10000
        );
        if (error) {
          console.error('getUsers error:', error);
          return _usersCache || [];
        }
        _usersCache = data || [];
        _usersFetchedAt = Date.now();
        return _usersCache;
      } catch (err) {
        console.error('getUsers timeout/network error:', err);
        return _usersCache || [];
      } finally {
        _usersPromise = null;
      }
    })();

    return _usersPromise;
  }

  async function saveUser(user) {
    if (!hasClient()) return null;
    if (user.id) {
      const payload = {
        username: user.username,
        fullname: user.fullname,
        role: user.role,
      };
      if (user.password) payload.password = user.password;
      const { error } = await window.supabase.from('users').update(payload).eq('id', user.id);
      if (error) {
        console.error('updateUser error:', error);
        throw error;
      }
      if (_usersCache) {
        _usersCache = _usersCache.map(u => String(u.id) === String(user.id) ? { ...u, ...payload } : u);
      }
    } else {
      const { data, error } = await window.supabase.from('users').insert({
        username: user.username,
        password: user.password,
        fullname: user.fullname,
        role: user.role,
      }).select('id, username, fullname, role, created_at').single();
      if (error) {
        console.error('insertUser error:', error);
        throw error;
      }
      if (_usersCache && data) {
        _usersCache = [..._usersCache, data];
      }
      return data;
    }
  }

  async function deleteUser(id) {
    if (!hasClient()) return;
    const { error } = await window.supabase.from('users').delete().eq('id', id);
    if (error) {
      console.error('deleteUser error:', error);
      throw error;
    }
    if (_usersCache) {
      _usersCache = _usersCache.filter(u => String(u.id) !== String(id));
    }
  }

  /* ---------- Products ---------- */
  function getProductsCached() {
    if (_productsCache) return _productsCache;
    const stored = readCache(CACHE_KEYS.products);
    if (Array.isArray(stored)) {
      _productsCache = stored.map(normalizeProduct);
      return _productsCache;
    }
    return [];
  }

  async function getProductsFromIDB() {
    if (_productsFetchedAt > 0 && _productsCache) return _productsCache;
    const stored = await readIDB(CACHE_KEYS.products);
    if (Array.isArray(stored) && stored.length > 0) {
      const normalized = stored.map(normalizeProduct);
      if (!_productsFetchedAt) {
        _productsCache = normalized;
      }
      return normalized;
    }
    return getProductsCached();
  }

  function getProductById(id) {
    const list = getProductsCached();
    return list.find(p => String(p.id) === String(id)) || null;
  }

  async function getProducts({ forceRefresh = false, maxAgeMs = DEFAULT_TTL_MS } = {}) {
    if (!forceRefresh && _productsCache && _productsFetchedAt > 0 && (Date.now() - _productsFetchedAt < maxAgeMs)) {
      return _productsCache;
    }
    if (_productsPromise) return _productsPromise;
    if (!(await ensureClient())) return await getProductsFromIDB();

    _productsPromise = (async () => {
      try {
        const { data, error } = await withTimeout(
          window.supabase.from('products').select('*').order('created_at'),
          30000
        );
        if (error) {
          console.error('getProducts error:', error);
          return await getProductsFromIDB();
        }
        const normalized = (data || []).map(normalizeProduct);
        _productsCache = normalized;
        _productsFetchedAt = Date.now();
        writeCache(CACHE_KEYS.products, normalized);
        return normalized;
      } catch (err) {
        console.error('getProducts timeout/network error:', err);
        return await getProductsFromIDB();
      } finally {
        _productsPromise = null;
      }
    })();

    return _productsPromise;
  }

  async function saveProduct(product) {
    if (!hasClient()) return null;
    const row = {
      name: product.name,
      category: product.category,
      brand: product.brand || '',
      compatible: product.compatible || [],
      variant: product.variant || '',
      cost: product.cost,
      price: product.price,
      stock: product.stock,
      min_stock: product.minStock || product.min_stock || 5,
      image_url: product.imageUrl || product.image_url || '',
      updated_at: new Date().toISOString(),
    };

    if (product.id) {
      const { error } = await window.supabase.from('products').update(row).eq('id', product.id);
      if (error) {
        console.error('updateProduct error:', error);
        throw error;
      }
      if (_productsCache) {
        _productsCache = _productsCache.map(p => p.id === product.id ? normalizeProduct({ ...p, ...row }) : p);
        writeCache(CACHE_KEYS.products, _productsCache);
      }
    } else {
      const { data, error } = await window.supabase.from('products').insert(row).select().single();
      if (error) {
        console.error('insertProduct error:', error);
        throw error;
      }
      if (data) {
        const normalized = normalizeProduct(data);
        if (_productsCache) {
          _productsCache = [..._productsCache, normalized];
          writeCache(CACHE_KEYS.products, _productsCache);
        }
        return normalized;
      }
      return data;
    }
  }

  async function updateProductStock(id, newStock) {
    if (!hasClient()) return;
    const updatedAt = new Date().toISOString();
    const { error } = await window.supabase
      .from('products')
      .update({ stock: newStock, updated_at: updatedAt })
      .eq('id', id);
    if (error) {
      console.error('updateProductStock error:', error);
      throw error;
    }
    if (_productsCache) {
      _productsCache = _productsCache.map(p => p.id === id ? { ...p, stock: newStock, updated_at: updatedAt } : p);
      writeCache(CACHE_KEYS.products, _productsCache);
    }
  }

  async function updateProductsStockBatch(updates) {
    if (!hasClient() || !updates.length) return;
    const updatedAt = new Date().toISOString();
    await Promise.all(
      updates.map(({ id, stock }) =>
        window.supabase
          .from('products')
          .update({ stock, updated_at: updatedAt })
          .eq('id', id)
          .then(({ error }) => {
            if (error) {
              console.error('updateProductStock batch error:', error);
              throw error;
            }
          })
      )
    );
    if (_productsCache) {
      const map = new Map(updates.map(u => [u.id, u.stock]));
      _productsCache = _productsCache.map(p => map.has(p.id) ? { ...p, stock: map.get(p.id), updated_at: updatedAt } : p);
      writeCache(CACHE_KEYS.products, _productsCache);
    }
  }

  async function deleteProduct(id) {
    if (!hasClient()) return;
    const { error } = await window.supabase.from('products').delete().eq('id', id);
    if (error) {
      console.error('deleteProduct error:', error);
      throw error;
    }
    if (_productsCache) {
      _productsCache = _productsCache.filter(p => p.id !== id);
      writeCache(CACHE_KEYS.products, _productsCache);
    }
  }

  /* ---------- Sales ---------- */
  async function getSales({ from = null, to = null, limit = null } = {}) {
    if (!(await ensureClient())) return [];
    try {
      let query = window.supabase.from('sales').select('*').order('timestamp', { ascending: false });
      if (from != null) query = query.gte('timestamp', from);
      if (to != null) query = query.lte('timestamp', to);
      if (limit != null) query = query.limit(limit);
      const { data, error } = await withTimeout(query, 10000);
      if (error) { console.error('getSales error:', error); return []; }
      return (data || []).map(normalizeSale);
    } catch (err) {
      console.error('getSales timeout/network error:', err);
      return [];
    }
  }

  async function insertSale(sale) {
    if (!hasClient()) return null;
    const row = {
      receipt_no: sale.receiptNo,
      timestamp: sale.timestamp,
      cashier_id: sale.cashierId,
      cashier_name: sale.cashierName,
      items: sale.items,
      subtotal: sale.subtotal,
      discount: sale.discount,
      tax: sale.tax,
      total: sale.total,
      payment_method: sale.paymentMethod,
      received: sale.received,
      change: sale.change,
    };
    const { data, error } = await window.supabase.from('sales').insert(row).select().single();
    if (error) {
      console.error('insertSale error:', error);
      throw error;
    }
    return data;
  }

  async function getSalesCount() {
    if (!hasClient()) return 0;
    const { count, error } = await window.supabase.from('sales').select('*', { count: 'exact', head: true });
    if (error) { console.error('getSalesCount error:', error); return 0; }
    return count || 0;
  }

  /* ---------- Stock Log ---------- */
  async function getStockLog() {
    if (!hasClient()) return [];
    const { data, error } = await window.supabase.from('stock_log').select('*').order('timestamp', { ascending: false });
    if (error) { console.error('getStockLog error:', error); return []; }
    return (data || []).map(s => ({
      ...s,
      timestamp: Number(s.timestamp)
    }));
  }

  async function insertStockLog(entry) {
    if (!hasClient()) return;
    const row = {
      product_id: entry.productId,
      product_name: entry.productName,
      type: entry.type,
      change: entry.change,
      note: entry.note || '',
      timestamp: entry.timestamp,
    };
    const { error } = await window.supabase.from('stock_log').insert(row);
    if (error) console.error('insertStockLog error:', error);
  }

  async function insertStockLogs(entries) {
    if (!hasClient() || !entries || entries.length === 0) return;
    const rows = entries.map(entry => ({
      product_id: entry.productId,
      product_name: entry.productName,
      type: entry.type,
      change: entry.change,
      note: entry.note || '',
      timestamp: entry.timestamp,
    }));
    const { error } = await window.supabase.from('stock_log').insert(rows);
    if (error) console.error('insertStockLogs error:', error);
  }

  /* ---------- Settings ---------- */
  function getDefaultSettings() {
    return {
      storeName: 'Toko Aksesoris Hp Jaya',
      storeAddress: 'Jl. Mawar No. 10, Surabaya',
      storePhone: '0812-3456-7890',
      receiptFooter: 'Barang yang sudah dibeli tidak dapat ditukar. Terima kasih!',
      printerSize: '58',
      taxEnabled: false,
      taxPercent: 0,
      minStockDefault: 5,
    };
  }

  function getSettingsCached() {
    if (_settingsCache) return _settingsCache;
    const stored = readCache(CACHE_KEYS.settings);
    if (stored) {
      _settingsCache = stored;
      return _settingsCache;
    }
    return getDefaultSettings();
  }

  async function getSettings({ forceRefresh = false, maxAgeMs = 60000 } = {}) {
    if (!forceRefresh && _settingsCache && (Date.now() - _settingsFetchedAt < maxAgeMs)) {
      return _settingsCache;
    }
    if (_settingsPromise) return _settingsPromise;
    if (!(await ensureClient())) return getSettingsCached();

    _settingsPromise = (async () => {
      try {
        const { data, error } = await withTimeout(
          window.supabase.from('settings').select('*').eq('id', 1).single(),
          8000
        );
        if (error) {
          console.error('getSettings error:', error);
          return getSettingsCached();
        }
        const normalized = data ? {
          storeName: data.store_name,
          storeAddress: data.store_address,
          storePhone: data.store_phone,
          receiptFooter: data.receipt_footer,
          printerSize: data.printer_size,
          taxEnabled: data.tax_enabled,
          taxPercent: Number(data.tax_percent),
          minStockDefault: data.min_stock_default,
        } : getDefaultSettings();
        _settingsCache = normalized;
        _settingsFetchedAt = Date.now();
        writeCache(CACHE_KEYS.settings, normalized);
        return normalized;
      } catch (err) {
        console.error('getSettings timeout/network error:', err);
        return getSettingsCached();
      } finally {
        _settingsPromise = null;
      }
    })();

    return _settingsPromise;
  }

  async function saveSettings(settings) {
    if (!hasClient()) return;
    const row = {
      id: 1,
      store_name: settings.storeName,
      store_address: settings.storeAddress,
      store_phone: settings.storePhone,
      receipt_footer: settings.receiptFooter,
      printer_size: settings.printerSize,
      tax_enabled: settings.taxEnabled,
      tax_percent: settings.taxPercent,
      min_stock_default: settings.minStockDefault,
    };
    const { error } = await window.supabase.from('settings').upsert(row);
    if (error) {
      console.error('saveSettings error:', error);
      throw error;
    }
    _settingsCache = { ...settings };
    _settingsFetchedAt = Date.now();
    writeCache(CACHE_KEYS.settings, _settingsCache);
  }

  /* ---------- Session (tetap localStorage untuk kecepatan) ---------- */
  function getSession() {
    try {
      const raw = localStorage.getItem('pos_session');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function saveSession(session) {
    localStorage.setItem('pos_session', JSON.stringify(session));
  }

  function clearSession() {
    localStorage.removeItem('pos_session');
  }

  /* ---------- Public API ---------- */
  return {
    uid,
    authenticateUser, getUsers, getUsersCached, saveUser, deleteUser,
    getProducts, getProductsCached, getProductsFromIDB, getProductById, saveProduct, updateProductStock, updateProductsStockBatch, deleteProduct,
    getSales, insertSale, getSalesCount,
    getStockLog, insertStockLog, insertStockLogs,
    getSettings, getSettingsCached, saveSettings,
    getSession, saveSession, clearSession,
  };
})();

/* ---------- Formatting helpers ---------- */
function formatRupiah(num) {
  num = Math.round(num || 0);
  return 'Rp ' + num.toLocaleString('id-ID');
}

function formatDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function showToast(message, type = '') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = 'toast show ' + type;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { toast.className = 'toast'; }, 2500);
}
