/* ============================================================
   db.js — Database layer menggunakan Supabase
   Semua operasi async (return Promise)
   ============================================================ */

const DB = (() => {

  /* ---------- UUID generator ---------- */
  function uid() {
    return crypto.randomUUID ? crypto.randomUUID() : 
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
      });
  }

  /* ---------- Users ---------- */
  async function getUsers() {
    const { data, error } = await window.supabase.from('users').select('*').order('created_at');
    if (error) { console.error('getUsers error:', error); return []; }
    return data || [];
  }

  async function saveUser(user) {
    if (user.id) {
      const { error } = await window.supabase.from('users').update({
        username: user.username,
        password: user.password,
        fullname: user.fullname,
        role: user.role,
      }).eq('id', user.id);
      if (error) console.error('updateUser error:', error);
    } else {
      const { data, error } = await window.supabase.from('users').insert({
        username: user.username,
        password: user.password,
        fullname: user.fullname,
        role: user.role,
      }).select().single();
      if (error) console.error('insertUser error:', error);
      return data;
    }
  }

  async function deleteUser(id) {
    const { error } = await window.supabase.from('users').delete().eq('id', id);
    if (error) console.error('deleteUser error:', error);
  }

  /* ---------- Products ---------- */
  async function getProducts() {
    const { data, error } = await window.supabase.from('products').select('*').order('created_at');
    if (error) { console.error('getProducts error:', error); return []; }
    return (data || []).map(p => ({
      ...p,
      compatible: Array.isArray(p.compatible) ? p.compatible : [],
      cost: Number(p.cost),
      price: Number(p.price),
    }));
  }

  async function saveProduct(product) {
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
      if (error) console.error('updateProduct error:', error);
    } else {
      const { data, error } = await window.supabase.from('products').insert(row).select().single();
      if (error) console.error('insertProduct error:', error);
      return data;
    }
  }

  async function updateProductStock(id, newStock) {
    const { error } = await window.supabase.from('products').update({ stock: newStock, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) console.error('updateProductStock error:', error);
  }

  async function deleteProduct(id) {
    const { error } = await window.supabase.from('products').delete().eq('id', id);
    if (error) console.error('deleteProduct error:', error);
  }

  /* ---------- Sales ---------- */
  async function getSales() {
    const { data, error } = await window.supabase.from('sales').select('*').order('timestamp', { ascending: false });
    if (error) { console.error('getSales error:', error); return []; }
    return (data || []).map(s => ({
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
    }));
  }

  async function insertSale(sale) {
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
    if (error) console.error('insertSale error:', error);
    return data;
  }

  async function getSalesCount() {
    const { count, error } = await window.supabase.from('sales').select('*', { count: 'exact', head: true });
    if (error) { console.error('getSalesCount error:', error); return 0; }
    return count || 0;
  }

  /* ---------- Stock Log ---------- */
  async function getStockLog() {
    const { data, error } = await window.supabase.from('stock_log').select('*').order('timestamp', { ascending: false });
    if (error) { console.error('getStockLog error:', error); return []; }
    return (data || []).map(s => ({
      ...s,
      timestamp: Number(s.timestamp)
    }));
  }

  async function insertStockLog(entry) {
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

  /* ---------- Settings ---------- */
  async function getSettings() {
    const { data, error } = await window.supabase.from('settings').select('*').eq('id', 1).single();
    if (error) { console.error('getSettings error:', error); return getDefaultSettings(); }
    if (!data) return getDefaultSettings();
    return {
      storeName: data.store_name,
      storeAddress: data.store_address,
      storePhone: data.store_phone,
      receiptFooter: data.receipt_footer,
      printerSize: data.printer_size,
      taxEnabled: data.tax_enabled,
      taxPercent: Number(data.tax_percent),
      minStockDefault: data.min_stock_default,
    };
  }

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

  async function saveSettings(settings) {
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
    if (error) console.error('saveSettings error:', error);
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
    getUsers, saveUser, deleteUser,
    getProducts, saveProduct, updateProductStock, deleteProduct,
    getSales, insertSale, getSalesCount,
    getStockLog, insertStockLog,
    getSettings, saveSettings,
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
