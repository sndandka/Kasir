window.SUPABASE_URL = 'https://fzljsggytzqkapdyranp.supabase.co';
window.SUPABASE_ANON_KEY = 'sb_publishable_xW87oh3QQB6yW0SLb99fbg_sCqSYpae';

try {
  if (typeof window.supabase !== 'undefined') {
    window.supabase = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  } else {
    console.error("Supabase CDN gagal dimuat. Pastikan Anda terkoneksi dengan internet.");
  }
} catch (error) {
  console.error("Error saat inisialisasi Supabase:", error);
}

window.isSupabaseConfigured = function() {
  return window.SUPABASE_URL && window.SUPABASE_ANON_KEY && !window.SUPABASE_URL.includes('YOUR_PROJECT_ID');
};
