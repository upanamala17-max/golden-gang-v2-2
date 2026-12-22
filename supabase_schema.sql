-- ========================================================
-- GOLDEN GANG SYNDICATE - SUPABASE DATABASE SCHEMA (FIXED)
-- ========================================================
-- Jalankan seluruh script SQL ini di:
-- Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ========================================================

-- 1. Table Pengguna (users)
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  ic_name TEXT DEFAULT '',
  password TEXT NOT NULL,
  role TEXT DEFAULT 'member',
  status TEXT DEFAULT 'pending',
  white_money NUMERIC DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Table Brankas & Barang (items)
CREATE TABLE IF NOT EXISTS public.items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'ITEM',
  vault TEXT DEFAULT 'Brankas Utama',
  stock INTEGER DEFAULT 0,
  in_shop BOOLEAN DEFAULT false,
  price NUMERIC DEFAULT 0,
  image TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Table Transaksi & Mutasi Ledger (transactions)
CREATE TABLE IF NOT EXISTS public.transactions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  "user" TEXT NOT NULL,
  asset TEXT,
  details TEXT,
  items TEXT,
  amount NUMERIC DEFAULT 0,
  total_price NUMERIC DEFAULT 0,
  payment_method TEXT,
  status TEXT DEFAULT 'pending',
  note TEXT,
  created_at_ms BIGINT DEFAULT (extract(epoch from now()) * 1000)::bigint,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  approved_by TEXT,
  rejected_by TEXT
);

-- 4. Table Kas & Statistik Faksi (gang_stats)
CREATE TABLE IF NOT EXISTS public.gang_stats (
  id TEXT PRIMARY KEY DEFAULT 'main',
  dirty_money NUMERIC DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Inisialisasi kas awal (Rp 0 / Bersih) tanpa bergantung pada constraint ON CONFLICT
INSERT INTO public.gang_stats (id, dirty_money)
SELECT 'main', 0
WHERE NOT EXISTS (SELECT 1 FROM public.gang_stats WHERE id = 'main');

-- 5. Nonaktifkan RLS agar Anon API Key bebas membaca & menulis data
ALTER TABLE public.users DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.items DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.gang_stats DISABLE ROW LEVEL SECURITY;

-- 6. Daftarkan tabel ke Realtime Replication
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'users') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.users;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'items') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.items;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'transactions') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.transactions;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'gang_stats') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.gang_stats;
  END IF;
END $$;

-- 7. Index & View Log Transaksi Terurut (Terbaru -> Terlama, format YYYY-MM-DD WIB agar Sort Descending selalu benar)
CREATE INDEX IF NOT EXISTS idx_transactions_created_at_ms
  ON public.transactions (created_at_ms DESC NULLS LAST);

CREATE OR REPLACE VIEW public.log_transaksi_web AS
SELECT
  t.id,
  to_char(
    COALESCE(
      CASE WHEN t.created_at_ms IS NOT NULL AND t.created_at_ms > 0 THEN to_timestamp(t.created_at_ms / 1000.0) END,
      t.created_at
    ) AT TIME ZONE 'Asia/Jakarta',
    'YYYY-MM-DD • HH24:MI'
  ) AS waktu_pencatatan_wib,
  COALESCE(
    (
      SELECT NULLIF(u.ic_name, '')
      FROM public.users u
      WHERE lower(replace(u.username, '@', '')) = lower(replace(t."user", '@', ''))
         OR lower(u.ic_name) = lower(t."user")
      LIMIT 1
    ),
    replace(t."user", '@', '')
  ) AS nama,
  CASE t.type
    WHEN 'SHOP_PURCHASE' THEN 'Pembelian Toko'
    WHEN 'DEPOSIT' THEN 'Deposit Masuk'
    WHEN 'WITHDRAW' THEN 'Withdraw Keluar'
    ELSE t.type
  END AS kategori_ops,
  COALESCE(NULLIF(t.details, ''), NULLIF(t.items, ''), '-') AS barang_aset,
  COALESCE(NULLIF(t.total_price, 0), t.amount, 0) AS total_nilai,
  CASE
    WHEN lower(COALESCE(t.payment_method, '')) = 'uang_merah' OR lower(COALESCE(t.asset, '')) = 'uang_merah' THEN 'Uang Merah'
    WHEN lower(COALESCE(t.payment_method, '')) = 'uang_putih' OR lower(COALESCE(t.asset, '')) = 'uang_putih' THEN 'Uang Putih'
    ELSE COALESCE(NULLIF(t.payment_method, ''), '-')
  END AS jenis_uang,
  UPPER(COALESCE(t.status, 'approved')) AS status_validasi,
  t.note AS keterangan,
  t.approved_by,
  t.rejected_by,
  t.created_at_ms,
  t.created_at
FROM public.transactions t
ORDER BY
  COALESCE(NULLIF(t.created_at_ms, 0), (extract(epoch from t.created_at) * 1000)::bigint) DESC NULLS LAST,
  t.created_at DESC NULLS LAST,
  t.id DESC;

-- 8. View Khusus Transaksi Hari Ini (Zona Waktu WIB)
CREATE OR REPLACE VIEW public.log_transaksi_hari_ini AS
SELECT *
FROM public.log_transaksi_web
WHERE left(waktu_pencatatan_wib, 10) = to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD');

-- 9. View Tracking Mutasi & Saldo Uang Putih (Sebelum -> Sesudah)
CREATE OR REPLACE VIEW public.tracking_uang_putih AS
WITH white_tx AS (
  SELECT
    t.id,
    to_char(
      COALESCE(
        CASE WHEN t.created_at_ms IS NOT NULL AND t.created_at_ms > 0 THEN to_timestamp(t.created_at_ms / 1000.0) END,
        t.created_at
      ) AT TIME ZONE 'Asia/Jakarta',
      'YYYY-MM-DD • HH24:MI'
    ) AS waktu_wib,
    t."user" AS pemohon,
    t.type,
    COALESCE(NULLIF(t.details, ''), NULLIF(t.items, ''), '-') AS barang_aset,
    t.note,
    CASE
      WHEN t.type = 'WITHDRAW' THEN -COALESCE(NULLIF(t.total_price, 0), t.amount, 0)
      ELSE COALESCE(NULLIF(t.total_price, 0), t.amount, 0)
    END AS mutasi,
    COALESCE(NULLIF(t.created_at_ms, 0), (extract(epoch from t.created_at) * 1000)::bigint) AS sort_ms
  FROM public.transactions t
  WHERE lower(COALESCE(t.status, 'approved')) = 'approved'
    AND (
      (t.type = 'SHOP_PURCHASE' AND lower(COALESCE(t.payment_method, '')) <> 'uang_merah' AND lower(COALESCE(t.note, '')) NOT LIKE '%merah%')
      OR (
        t.type IN ('DEPOSIT', 'WITHDRAW')
        AND lower(COALESCE(t.asset, '')) <> 'barang'
        AND lower(COALESCE(t.asset, '')) <> 'uang_merah'
        AND lower(COALESCE(t.payment_method, '')) <> 'uang_merah'
        AND (
          lower(COALESCE(t.asset, '')) = 'uang_putih'
          OR lower(COALESCE(t.payment_method, '')) = 'uang_putih'
          OR lower(COALESCE(t.details, '')) LIKE '%uang putih%'
          OR lower(COALESCE(t.note, '')) LIKE '%uang putih%'
          OR lower(COALESCE(t.note, '')) LIKE '%rek:%'
        )
      )
    )
),
cur_total AS (
  SELECT COALESCE(SUM(white_money), 0) AS total_saat_ini
  FROM public.users
  WHERE role = 'admin' AND status = 'approved'
)
SELECT
  w.id,
  w.waktu_wib,
  w.pemohon,
  w.type AS kategori,
  w.barang_aset,
  w.mutasi,
  (ct.total_saat_ini - COALESCE(SUM(w.mutasi) OVER (ORDER BY w.sort_ms DESC, w.id DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)) - w.mutasi AS total_uang_putih_sebelum,
  (ct.total_saat_ini - COALESCE(SUM(w.mutasi) OVER (ORDER BY w.sort_ms DESC, w.id DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)) AS total_uang_putih_sesudah,
  w.note AS keterangan,
  w.sort_ms AS created_at_ms
FROM white_tx w
CROSS JOIN cur_total ct
ORDER BY w.sort_ms DESC, w.id DESC;
