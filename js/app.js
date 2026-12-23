/* ============================================================
   app.js — Main controller (Optimized Async Supabase)
   Instant entry, view routing, modal management, settings, user management
   ============================================================ */

/* ---------- Global escapeHtml (dipakai semua modul) ---------- */
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const App = (() => {
  let _initialized = false;
  let _globalBound = false;

  /* ---------- View routing ---------- */
  const VIEW_TITLES = {
    pos: 'Kasir',
    history: 'Riwayat Transaksi',
    inventory: 'Manajemen Inventaris',
    reports: 'Laporan & Analitik',
    settings: 'Pengaturan Toko',
    users: 'Manajemen User',
    customers: 'Data Pelanggan',
  };

  async function showView(viewId, { skipRefresh = false } = {}) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    const target = document.getElementById('view-' + viewId);
    if (target) target.classList.add('active');

    document.querySelectorAll('.nav-item').forEach(n => {
      n.classList.toggle('active', n.dataset.view === viewId);
    });
    document.querySelectorAll('.mobile-sheet-item').forEach(n => {
      n.classList.toggle('active', n.dataset.view === viewId);
    });
    const moreBtn = document.getElementById('btn-mobile-more');
    if (moreBtn) {
      moreBtn.classList.toggle('active', ['customers', 'settings', 'users'].includes(viewId));
    }

    const headerTitle = document.getElementById('header-title');
    if (headerTitle) headerTitle.textContent = VIEW_TITLES[viewId] || '';

    if (viewId === 'pos' && !skipRefresh) await POS.refresh(false);
    if (viewId === 'inventory') await Inventory.render(true, false);
    if (viewId === 'reports') await Reports.render();
    if (viewId === 'history') await Reports.renderHistory(true);
    if (viewId === 'settings') await loadSettings();
    if (viewId === 'users') await renderUsers();
  }

  /* ---------- Modals ---------- */
  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('active');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('active');
  }

  /* ---------- Settings ---------- */
  function populateSettingsForm(s) {
    document.getElementById('set-store-name').value = s.storeName || '';
    document.getElementById('set-store-address').value = s.storeAddress || '';
    document.getElementById('set-store-phone').value = s.storePhone || '';
    document.getElementById('set-receipt-footer').value = s.receiptFooter || '';
    document.getElementById('set-printer-size').value = s.printerSize || '58';
    document.getElementById('set-tax-enabled').checked = s.taxEnabled || false;
    document.getElementById('set-tax-percent').value = s.taxPercent || 0;
    document.getElementById('set-min-stock').value = s.minStockDefault || 5;
  }

  async function loadSettings() {
    populateSettingsForm(DB.getSettingsCached());
    const fresh = await DB.getSettings();
    populateSettingsForm(fresh);
  }

  async function saveSettings() {
    const btn = document.getElementById('btn-save-settings');
    btn.disabled = true;
    btn.textContent = '⏳ Menyimpan...';

    try {
      const settings = {
        storeName: document.getElementById('set-store-name').value.trim(),
        storeAddress: document.getElementById('set-store-address').value.trim(),
        storePhone: document.getElementById('set-store-phone').value.trim(),
        receiptFooter: document.getElementById('set-receipt-footer').value.trim(),
        printerSize: document.getElementById('set-printer-size').value,
        taxEnabled: document.getElementById('set-tax-enabled').checked,
        taxPercent: parseFloat(document.getElementById('set-tax-percent').value) || 0,
        minStockDefault: parseInt(document.getElementById('set-min-stock').value, 10) || 5,
      };
      await DB.saveSettings(settings);
      const msg = document.getElementById('settings-saved-msg');
      msg.textContent = '✓ Tersimpan';
      setTimeout(() => { msg.textContent = ''; }, 2000);
      showToast('Pengaturan disimpan', 'success');
    } catch (err) {
      console.error('Save settings error:', err);
      showToast('Gagal menyimpan pengaturan', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Simpan Pengaturan';
    }
  }

  /* ---------- User Management ---------- */
  function drawUsersTable(users) {
    const tbody = document.getElementById('users-tbody');
    if (!tbody) return;

    if (users.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:30px">Belum ada user</td></tr>';
      return;
    }

    const currentUser = Auth.currentUser();
    tbody.innerHTML = users.map(u => {
      const isSelf = currentUser && u.id === currentUser.id;
      return `
        <tr>
          <td><code>${escapeHtml(u.username)}</code></td>
          <td>${escapeHtml(u.fullname)}</td>
          <td><span class="badge ${u.role === 'admin' ? 'badge-ok' : ''}">${u.role === 'admin' ? 'Admin' : 'Kasir'}</span></td>
          <td>
            <div class="row-actions">
              <button class="icon-btn" data-user-edit="${escapeHtml(u.id)}">✏️</button>
              ${!isSelf ? `<button class="icon-btn danger" data-user-delete="${escapeHtml(u.id)}">🗑</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  async function renderUsers(forceRefresh = false) {
    const tbody = document.getElementById('users-tbody');
    const cached = DB.getUsersCached();
    if (cached.length > 0 && !forceRefresh) {
      drawUsersTable(cached);
    } else if (tbody) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:30px"><div class="spinner-sm"></div> Memuat data...</td></tr>';
    }

    const users = await DB.getUsers({ forceRefresh });
    drawUsersTable(users);
  }

  function openAddUserModal() {
    document.getElementById('user-modal-title').textContent = 'Tambah User';
    document.getElementById('user-id-edit').value = '';
    document.getElementById('user-fullname').value = '';
    document.getElementById('user-username').value = '';
    document.getElementById('user-password').value = '';
    document.getElementById('user-role-select').value = 'kasir';
    openModal('modal-user');
    document.getElementById('user-fullname').focus();
  }

  function openEditUserModal(id) {
    const users = DB.getUsersCached();
    const u = users.find(u => String(u.id) === String(id));
    if (!u) return;
    document.getElementById('user-modal-title').textContent = 'Edit User';
    document.getElementById('user-id-edit').value = u.id;
    document.getElementById('user-fullname').value = u.fullname;
    document.getElementById('user-username').value = u.username;
    document.getElementById('user-password').value = '';
    document.getElementById('user-role-select').value = u.role;
    openModal('modal-user');
  }

  async function saveUser() {
    const id = document.getElementById('user-id-edit').value;
    const fullname = document.getElementById('user-fullname').value.trim();
    const username = document.getElementById('user-username').value.trim();
    const password = document.getElementById('user-password').value;
    const role = document.getElementById('user-role-select').value;

    if (!fullname) return showToast('Nama lengkap wajib diisi', 'error');
    if (!username) return showToast('Username wajib diisi', 'error');
    if (!id && !password) return showToast('Password wajib diisi untuk user baru', 'error');

    const btnSave = document.getElementById('btn-save-user');
    btnSave.disabled = true;
    btnSave.textContent = '⏳ Menyimpan...';

    try {
      const users = DB.getUsersCached().length ? DB.getUsersCached() : await DB.getUsers();
      const duplicate = users.find(u => u.username === username && String(u.id) !== String(id));
      if (duplicate) {
        showToast('Username sudah digunakan', 'error');
        return;
      }

      if (id) {
        const userData = { id, fullname, username, role };
        if (password) userData.password = password;
        await DB.saveUser(userData);
      } else {
        await DB.saveUser({ username, password, fullname, role });
      }

      closeModal('modal-user');
      drawUsersTable(DB.getUsersCached());
      showToast(id ? 'User diperbarui' : 'User ditambahkan', 'success');
    } catch (err) {
      console.error('Save user error:', err);
      showToast('Gagal menyimpan user', 'error');
    } finally {
      btnSave.disabled = false;
      btnSave.textContent = 'Simpan';
    }
  }

  async function deleteUser(id) {
    const users = DB.getUsersCached();
    const u = users.find(u => String(u.id) === String(id));
    if (!u) return;
    if (!confirm(`Hapus user "${u.fullname}"?`)) return;

    try {
      await DB.deleteUser(id);
      drawUsersTable(DB.getUsersCached());
      showToast('User dihapus', '');
    } catch (err) {
      console.error('Delete user error:', err);
      showToast('Gagal menghapus user', 'error');
    }
  }

  /* ---------- Online/Offline indicator ---------- */
  function updateSyncStatus() {
    const dot = document.getElementById('sync-dot');
    const text = document.getElementById('sync-text');
    if (!dot || !text) return;
    if (navigator.onLine) {
      dot.className = 'sync-dot online';
      text.textContent = 'Terhubung ke Supabase';
    } else {
      dot.className = 'sync-dot offline';
      text.textContent = 'Offline';
    }
  }

  /* ---------- Loading overlay ---------- */
  function showLoading(msg = 'Memuat...') {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
      overlay.querySelector('.loading-text').textContent = msg;
      overlay.classList.add('active');
    }
  }

  function hideLoading() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) overlay.classList.remove('active');
  }

  /* ---------- Bootstrap ---------- */
  function init() {
    hideLoading();

    if (typeof window.isSupabaseConfigured !== 'function' || !window.isSupabaseConfigured()) {
      document.body.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:center;height:100vh;background:#0f172a;color:#e2e8f0;font-family:'Inter',sans-serif;text-align:center;padding:40px;">
          <div style="max-width:500px;">
            <div style="font-size:64px;margin-bottom:20px;">⚙️</div>
            <h1 style="font-size:24px;margin-bottom:12px;color:#f1f5f9;">Konfigurasi Supabase Diperlukan</h1>
            <p style="color:#94a3b8;line-height:1.7;margin-bottom:24px;">
              Buka file <code style="background:#1e293b;padding:4px 8px;border-radius:4px;color:#38bdf8;">js/supabase-config.js</code> dan isi:<br><br>
              1. <strong>SUPABASE_URL</strong> — URL project Supabase kamu<br>
              2. <strong>SUPABASE_ANON_KEY</strong> — Anon public key<br><br>
              Lalu jalankan file <code style="background:#1e293b;padding:4px 8px;border-radius:4px;color:#38bdf8;">supabase-schema.sql</code> di SQL Editor Supabase.
            </p>
            <a href="https://supabase.com" target="_blank" style="display:inline-block;background:#6366f1;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600;">Buka Supabase</a>
          </div>
        </div>
      `;
      return;
    }

    bindGlobalEvents();

    const session = Auth.currentUser();
    if (session) {
      // Langsung masuk aplikasi tanpa layar loading penuh
      showApp(session);
    } else {
      showLogin();
    }
  }

  function bindGlobalEvents() {
    if (_globalBound) return;
    _globalBound = true;

    // Login form
    document.getElementById('form-login').addEventListener('submit', async e => {
      e.preventDefault();
      const username = document.getElementById('login-username').value.trim();
      const password = document.getElementById('login-password').value;
      const loginBtn = document.querySelector('#form-login button[type="submit"]');
      loginBtn.disabled = true;
      loginBtn.textContent = '⏳ Memverifikasi...';
      document.getElementById('login-error').textContent = '';

      try {
        const user = await Auth.login(username, password);
        if (user) {
          // Langsung masuk aplikasi tanpa loading overlay yang lama
          showApp(user);
          if (user._offlineAuth) {
            showToast('Mode Offline: masuk dengan akun lokal', '');
          }
        } else {
          document.getElementById('login-error').textContent = 'Username atau password salah.';
        }
      } catch (err) {
        console.error('Login error:', err);
        document.getElementById('login-error').textContent = 'Gagal terhubung ke server. Periksa koneksi internet.';
      } finally {
        loginBtn.disabled = false;
        loginBtn.textContent = 'Masuk';
      }
    });

    // Logout
    const handleLogout = () => {
      if (confirm('Keluar dari aplikasi?')) {
        Auth.logout();
        showLogin();
      }
    };
    document.getElementById('btn-logout').addEventListener('click', handleLogout);
    const btnMobileLogout = document.getElementById('btn-mobile-logout');
    if (btnMobileLogout) {
      btnMobileLogout.addEventListener('click', handleLogout);
    }

    // Nav items
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.view;
        if (!view) return;
        if (!Auth.isAdmin() && ['inventory', 'reports', 'settings', 'users', 'customers'].includes(view)) {
          showToast('Akses ditolak', 'error');
          return;
        }
        showView(view);
      });
    });

    // Mobile "Menu" sheet for secondary admin views
    const mobileMoreSheet = document.getElementById('mobile-more-sheet');
    const btnMobileMore = document.getElementById('btn-mobile-more');
    const btnCloseMobileMore = document.getElementById('btn-close-mobile-more');

    const closeMobileMore = () => {
      if (mobileMoreSheet) mobileMoreSheet.classList.remove('active');
    };

    if (btnMobileMore && mobileMoreSheet) {
      btnMobileMore.addEventListener('click', () => {
        mobileMoreSheet.classList.add('active');
      });
    }
    if (btnCloseMobileMore) {
      btnCloseMobileMore.addEventListener('click', closeMobileMore);
    }
    if (mobileMoreSheet) {
      mobileMoreSheet.addEventListener('click', (e) => {
        if (e.target === mobileMoreSheet) closeMobileMore();
      });
      mobileMoreSheet.querySelectorAll('.mobile-sheet-item').forEach(btn => {
        btn.addEventListener('click', () => {
          const view = btn.dataset.view;
          closeMobileMore();
          if (!view) return;
          if (!Auth.isAdmin()) {
            showToast('Akses ditolak', 'error');
            return;
          }
          showView(view);
        });
      });
    }

    // Discount modal
    const btnOpenDiscount = document.getElementById('btn-open-discount');
    if (btnOpenDiscount) {
      btnOpenDiscount.addEventListener('click', () => {
        const discVal = document.getElementById('cart-discount-value');
        const discType = document.getElementById('cart-discount-type');
        const modalVal = document.getElementById('discount-modal-value');
        const modalType = document.getElementById('discount-modal-type');
        if (modalVal && discVal) modalVal.value = discVal.value;
        if (modalType && discType) modalType.value = discType.value;
        openModal('modal-discount');
      });
    }
    const btnApplyDiscount = document.getElementById('btn-apply-discount');
    if (btnApplyDiscount) {
      btnApplyDiscount.addEventListener('click', () => {
        const val = document.getElementById('discount-modal-value').value;
        const type = document.getElementById('discount-modal-type').value;
        const discVal = document.getElementById('cart-discount-value');
        const discType = document.getElementById('cart-discount-type');
        if (discVal) discVal.value = val;
        if (discType) discType.value = type;
        if (typeof POS !== 'undefined' && POS.recalculate) POS.recalculate();
        closeModal('modal-discount');
        showToast('Diskon diterapkan', 'success');
      });
    }

    // Last receipt button
    const btnLastReceipt = document.getElementById('btn-last-receipt');
    if (btnLastReceipt) {
      btnLastReceipt.addEventListener('click', () => {
        const receiptContent = document.getElementById('receipt-content');
        if (receiptContent && receiptContent.innerHTML.trim()) {
          openModal('modal-receipt');
        } else {
          showToast('Belum ada struk transaksi', 'error');
        }
      });
    }

    // Modal close buttons
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });

    // Close modal on overlay click
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', e => {
        if (e.target === overlay) closeModal(overlay.id);
      });
    });

    // Settings
    document.getElementById('btn-save-settings').addEventListener('click', saveSettings);

    // Users & event delegation
    document.getElementById('btn-add-user').addEventListener('click', openAddUserModal);
    document.getElementById('btn-save-user').addEventListener('click', saveUser);
    document.getElementById('users-tbody').addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-user-edit]');
      if (editBtn) { openEditUserModal(editBtn.dataset.userEdit); return; }
      const delBtn = e.target.closest('[data-user-delete]');
      if (delBtn) { deleteUser(delBtn.dataset.userDelete); }
    });

    // Online/Offline
    window.addEventListener('online', updateSyncStatus);
    window.addEventListener('offline', updateSyncStatus);
    updateSyncStatus();
  }

  function showLogin() {
    document.getElementById('page-login').classList.add('active');
    document.getElementById('page-app').classList.remove('active');
    document.getElementById('login-username').value = '';
    document.getElementById('login-password').value = '';
    document.getElementById('login-error').textContent = '';
    document.getElementById('login-username').focus();
  }

  function showApp(user) {
    document.getElementById('page-login').classList.remove('active');
    document.getElementById('page-app').classList.add('active');
    Auth.applyRoleVisibility();

    const avatarEl = document.getElementById('user-avatar');
    const nameEl = document.getElementById('user-name');
    const roleEl = document.getElementById('user-role');
    if (avatarEl) avatarEl.textContent = (user.fullname || user.username || 'U')[0].toUpperCase();
    if (nameEl) nameEl.textContent = user.fullname || user.username || 'User';
    if (roleEl) roleEl.textContent = user.role === 'admin' ? 'Admin' : 'Kasir';

    const headerAvatar = document.getElementById('header-avatar');
    const headerUserName = document.getElementById('header-user-name');
    const headerUserShift = document.getElementById('header-user-shift');
    if (headerAvatar) headerAvatar.textContent = (user.fullname || user.username || 'U')[0].toUpperCase();
    if (headerUserName) headerUserName.textContent = user.fullname || user.username || 'User';
    if (headerUserShift) headerUserShift.textContent = user.role === 'admin' ? 'Administrator' : 'Shift Kasir';

    const mobileUserBadge = document.getElementById('mobile-user-badge');
    const mobileSheetUser = document.getElementById('mobile-sheet-user');
    const mobileSheetRole = document.getElementById('mobile-sheet-role');
    if (mobileUserBadge) mobileUserBadge.textContent = user.role === 'admin' ? 'Admin' : 'Kasir';
    if (mobileSheetUser) mobileSheetUser.textContent = user.fullname || user.username || 'User';
    if (mobileSheetRole) mobileSheetRole.textContent = user.role === 'admin' ? 'Administrator' : 'Shift Kasir';

    if (!_initialized) {
      POS.init();
      Inventory.init();
      Reports.init();
      _initialized = true;
      showView('pos', { skipRefresh: true });
    } else {
      showView('pos', { skipRefresh: false });
    }
  }

  return { init, openModal, closeModal, showView };
})();

// Boot
document.addEventListener('DOMContentLoaded', () => App.init());
