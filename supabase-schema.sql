-- ============================================================
-- Supabase Schema untuk POS Kasir Aksesoris HP
-- Jalankan SQL ini di Supabase Dashboard > SQL Editor
-- ============================================================

-- 1. Tabel Users
CREATE TABLE IF NOT EXISTS users (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  fullname TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'kasir' CHECK (role IN ('admin', 'kasir')),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Tabel Products
CREATE TABLE IF NOT EXISTS products (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT DEFAULT '',
  compatible JSONB DEFAULT '[]'::jsonb,
  variant TEXT DEFAULT '',
  cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  min_stock INTEGER NOT NULL DEFAULT 5,
  image_url TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Tabel Sales
CREATE TABLE IF NOT EXISTS sales (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  receipt_no TEXT NOT NULL,
  timestamp BIGINT NOT NULL,
  cashier_id UUID,
  cashier_name TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'Tunai',
  received NUMERIC(12,2) NOT NULL DEFAULT 0,
  change NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 4. Tabel Stock Log
CREATE TABLE IF NOT EXISTS stock_log (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  type TEXT NOT NULL,
  change INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  timestamp BIGINT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. Tabel Settings (singleton row)
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  store_name TEXT DEFAULT 'Toko Aksesoris Hp Jaya',
  store_address TEXT DEFAULT 'Jl. Mawar No. 10, Surabaya',
  store_phone TEXT DEFAULT '0812-3456-7890',
  receipt_footer TEXT DEFAULT 'Barang yang sudah dibeli tidak dapat ditukar. Terima kasih!',
  printer_size TEXT DEFAULT '58',
  tax_enabled BOOLEAN DEFAULT false,
  tax_percent NUMERIC(5,2) DEFAULT 0,
  min_stock_default INTEGER DEFAULT 5
);

-- ============================================================
-- Row Level Security (RLS)
-- Menggunakan anon key, semua operasi diizinkan
-- (autentikasi dihandle di level aplikasi)
-- ============================================================

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;

-- Users policies
CREATE POLICY "Allow all on users" ON users FOR ALL USING (true) WITH CHECK (true);

-- Products policies
CREATE POLICY "Allow all on products" ON products FOR ALL USING (true) WITH CHECK (true);

-- Sales policies
CREATE POLICY "Allow all on sales" ON sales FOR ALL USING (true) WITH CHECK (true);

-- Stock log policies
CREATE POLICY "Allow all on stock_log" ON stock_log FOR ALL USING (true) WITH CHECK (true);

-- Settings policies
CREATE POLICY "Allow all on settings" ON settings FOR ALL USING (true) WITH CHECK (true);

-- ============================================================
-- Seed Data
-- ============================================================

-- Default Users
INSERT INTO users (username, password, fullname, role) VALUES
  ('admin', 'admin123', 'Admin Toko', 'admin'),
  ('kasir', 'kasir123', 'Kasir 1', 'kasir')
ON CONFLICT (username) DO NOTHING;

-- Default Settings
INSERT INTO settings (id, store_name, store_address, store_phone, receipt_footer, printer_size, tax_enabled, tax_percent, min_stock_default)
VALUES (1, 'Toko Aksesoris Hp Jaya', 'Jl. Mawar No. 10, Surabaya', '0812-3456-7890', 'Barang yang sudah dibeli tidak dapat ditukar. Terima kasih!', '58', false, 0, 5)
ON CONFLICT (id) DO NOTHING;

-- Sample Products
INSERT INTO products (name, category, brand, compatible, variant, cost, price, stock, min_stock) VALUES
  ('Casing Silicone Candy - Merah', 'Casing', 'Generic', '["iPhone 13", "iPhone 13 Pro"]', 'Merah', 15000, 35000, 20, 5),
  ('Casing Silicone Candy - Biru', 'Casing', 'Generic', '["iPhone 13", "iPhone 13 Pro"]', 'Biru', 15000, 35000, 18, 5),
  ('Casing iPhone 13 Pro Max - Hitam', 'Casing', 'Generic', '["iPhone 13 Pro Max"]', 'Hitam', 20000, 45000, 4, 5),
  ('Casing Samsung A54 - Transparan', 'Casing', 'Generic', '["Samsung A54"]', 'Transparan', 12000, 30000, 25, 5),
  ('Tempered Glass iPhone 11', 'Tempered Glass', 'Generic', '["iPhone 11"]', '', 8000, 25000, 30, 8),
  ('Tempered Glass iPhone 13 / 13 Pro', 'Tempered Glass', 'Generic', '["iPhone 13", "iPhone 13 Pro"]', '', 9000, 25000, 2, 8),
  ('Tempered Glass Samsung A54', 'Tempered Glass', 'Generic', '["Samsung A54"]', '', 8000, 22000, 15, 8),
  ('Charger Fast Charging 20W', 'Charger', 'Anker', '["Universal"]', '', 65000, 120000, 10, 3),
  ('Charger Kepala 2A', 'Charger', 'Generic', '["Universal"]', '', 18000, 35000, 0, 5),
  ('Kabel Data USB-C', 'Kabel Data', 'Generic', '["Universal"]', '', 12000, 25000, 40, 10),
  ('Kabel Data Lightning', 'Kabel Data', 'Generic', '["iPhone"]', '', 15000, 30000, 22, 10),
  ('Earphone Kabel 3.5mm', 'Audio', 'Generic', '["Universal"]', '', 10000, 22000, 14, 5),
  ('TWS Bluetooth Earbuds', 'Audio', 'Generic', '["Universal"]', '', 45000, 95000, 6, 3),
  ('Gantungan Kunci Karakter Lucu', 'Gantungan Kunci', 'Generic', '["Universal"]', 'Random', 3000, 10000, 50, 10),
  ('Popsocket Polos', 'Lainnya', 'Generic', '["Universal"]', '', 5000, 15000, 12, 5);
