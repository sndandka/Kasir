window.SUPABASE_URL = 'https://fzljsggytzqkapdyranp.supabase.co';
window.SUPABASE_ANON_KEY = 'sb_publishable_xW87oh3QQB6yW0SLb99fbg_sCqSYpae';

window.isSupabaseConfigured = function() {
  return window.SUPABASE_URL && window.SUPABASE_ANON_KEY && !window.SUPABASE_URL.includes('YOUR_PROJECT_ID');
};

(() => {
  let _client = null;
  let _settled = false;
  const _waiters = [];

  function resolveWaiters(ok) {
    _settled = true;
    while (_waiters.length) {
      const fn = _waiters.shift();
      fn(ok);
    }
  }

  function tryInitClient() {
    if (_client) return true;
    try {
      if (window.supabase && typeof window.supabase.createClient === 'function') {
        _client = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
        window.supabase = _client;
        resolveWaiters(true);
        return true;
      }
      if (window.supabase && typeof window.supabase.from === 'function') {
        _client = window.supabase;
        resolveWaiters(true);
        return true;
      }
    } catch (error) {
      console.error('Error saat inisialisasi Supabase:', error);
      resolveWaiters(false);
    }
    return false;
  }

  if (!tryInitClient()) {
    if (window._supabaseCdnFailed) {
      resolveWaiters(false);
    } else {
      const cdnScript = document.getElementById('supabase-cdn');
      if (cdnScript) {
        cdnScript.addEventListener('load', () => {
          if (!tryInitClient()) resolveWaiters(false);
        }, { once: true });
        cdnScript.addEventListener('error', () => {
          console.error('Supabase CDN gagal dimuat. Mode offline aktif.');
          resolveWaiters(false);
        }, { once: true });
      } else {
        resolveWaiters(false);
      }
    }
  }

  window.ensureSupabaseReady = function(timeoutMs = 3500) {
    if (_client || tryInitClient()) return Promise.resolve(true);
    if (_settled) return Promise.resolve(false);
    return new Promise(resolve => {
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          resolve(false);
        }
      }, timeoutMs);
      _waiters.push(ok => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(ok);
        }
      });
    });
  };
})();
