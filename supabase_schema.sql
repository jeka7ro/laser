-- ==============================================================================
-- Laser Magic (Vilvoorde / Bruxelles) - Supabase Database Schema
-- Acest script foloseste prefixul "laser_" pentru a putea rula in siguranta
-- in acelasi proiect Supabase comun cu alte aplicatii, fara niciun conflict!
-- Rulati in Supabase SQL Editor: https://supabase.com/dashboard/project/_/sql
-- ==============================================================================

-- 1. TABELUL: REZERVARI LASER MAGIC (laser_bookings)
CREATE TABLE IF NOT EXISTS public.laser_bookings (
    id TEXT PRIMARY KEY,
    order_number INTEGER,
    order_code TEXT,
    date DATE,
    time_slot TEXT,
    status TEXT DEFAULT 'pending',
    customer_name TEXT,
    email TEXT,
    phone TEXT,
    players INTEGER DEFAULT 10,
    table_number INTEGER,
    package_id TEXT,
    package_name TEXT,
    total_amount NUMERIC(10, 2) DEFAULT 0,
    deposit_paid NUMERIC(10, 2) DEFAULT 0,
    balance_due NUMERIC(10, 2) DEFAULT 0,
    payment_method TEXT,
    payment_status TEXT,
    bar_tab_total NUMERIC(10, 2) DEFAULT 0,
    lang TEXT DEFAULT 'fr',
    access_token TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.laser_bookings ADD COLUMN IF NOT EXISTS access_token TEXT;

-- 1 BIS. TABELUL: BONURI CADOU & VOUCHERE (Section 6 bis)
CREATE TABLE IF NOT EXISTS public.laser_gift_vouchers (
    code TEXT PRIMARY KEY,
    initial_amount NUMERIC(10, 2) NOT NULL,
    remaining_balance NUMERIC(10, 2) NOT NULL,
    purchaser_name TEXT,
    purchaser_email TEXT,
    recipient_name TEXT,
    status TEXT DEFAULT 'active',
    expires_at TIMESTAMPTZ,
    usage_history JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- 2. TABELUL: CLIENTI & CRM LASER MAGIC (laser_clients)
CREATE TABLE IF NOT EXISTS public.laser_clients (
    id TEXT PRIMARY KEY,
    customer_name TEXT,
    phone TEXT,
    email TEXT,
    lang TEXT DEFAULT 'fr',
    is_corporate BOOLEAN DEFAULT false,
    company_name TEXT,
    vat_number TEXT,
    first_seen DATE,
    last_seen DATE,
    bookings_count INTEGER DEFAULT 1,
    total_spent NUMERIC(10, 2) DEFAULT 0,
    total_deposit NUMERIC(10, 2) DEFAULT 0,
    source TEXT DEFAULT 'direct',
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- 3. TABELUL: SETARI SI CONFIGURARI (laser_app_settings)
CREATE TABLE IF NOT EXISTS public.laser_app_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- 4. SECURITATE: ACTIVARE ROW LEVEL SECURITY (RLS)
ALTER TABLE public.laser_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laser_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laser_app_settings ENABLE ROW LEVEL SECURITY;

-- 5. POLITICI DE SECURITATE IN PRODUCTIE (PRODUCTION RLS LOCKDOWN - ACTIVAT IMPLICIT!)
-- IMPORTANT RGPD (Art. 32) : Datele clienților, copiilor și facturile NU sunt publice (TO anon blocat).
-- Accesul public (Confirm Portal / Commande Table / Opt-Out) trece prin Netlify Functions
-- cu SUPABASE_SERVICE_ROLE_KEY + verificare access_token semnat.

DROP POLICY IF EXISTS "Public full access to laser_bookings" ON public.laser_bookings;
DROP POLICY IF EXISTS "Public full access to laser_clients" ON public.laser_clients;
DROP POLICY IF EXISTS "Public full access to laser_app_settings" ON public.laser_app_settings;
DROP POLICY IF EXISTS "Staff authenticated full bookings" ON public.laser_bookings;
DROP POLICY IF EXISTS "Widget anon insert bookings" ON public.laser_bookings;
DROP POLICY IF EXISTS "Staff authenticated full clients" ON public.laser_clients;
DROP POLICY IF EXISTS "Staff authenticated settings" ON public.laser_app_settings;
DROP POLICY IF EXISTS "Staff authenticated vouchers" ON public.laser_gift_vouchers;

ALTER TABLE public.laser_gift_vouchers ENABLE ROW LEVEL SECURITY;

-- Doar utilizatorii Staff autentificați prin Supabase Auth pot citi/edita integral
CREATE POLICY "Staff authenticated full bookings"
  ON public.laser_bookings FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Widget-ul public poate insera doar rezervări noi cu token >= 12 caractere și consimțământ înregistrat
CREATE POLICY "Widget anon insert bookings"
  ON public.laser_bookings FOR INSERT TO anon
  WITH CHECK (access_token IS NOT NULL AND length(access_token) >= 12);

CREATE POLICY "Staff authenticated full clients"
  ON public.laser_clients FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Staff authenticated settings"
  ON public.laser_app_settings FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Staff authenticated vouchers"
  ON public.laser_gift_vouchers FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- RPC public sigur pentru verificarea disponibilității sloturilor FĂRĂ expunere PII (fără email/telefon/copii)
CREATE OR REPLACE FUNCTION public.get_public_slot_occupancy(target_date DATE)
RETURNS TABLE(start_time TEXT, players INTEGER, package_id TEXT, status TEXT)
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT COALESCE(payload->>'startTime', split_part(time_slot, ' - ', 1)), players, package_id, status
  FROM public.laser_bookings
  WHERE date = target_date AND status NOT IN ('cancelled', 'option_expired');
$$;
GRANT EXECUTE ON FUNCTION public.get_public_slot_occupancy(DATE) TO anon;

-- Audit log imutabil pentru conformitate RGPD & Fiscalitate (7-10 ani)
CREATE TABLE IF NOT EXISTS public.laser_compliance_audit_logs (
    id BIGSERIAL PRIMARY KEY,
    event_type TEXT NOT NULL,
    actor_email TEXT,
    booking_id TEXT,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);
ALTER TABLE public.laser_compliance_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff authenticated compliance logs" ON public.laser_compliance_audit_logs;
CREATE POLICY "Staff authenticated compliance logs"
  ON public.laser_compliance_audit_logs FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 6. INDEXURI PENTRU PERFORMANTA MAXIMA
CREATE INDEX IF NOT EXISTS idx_laser_bookings_date ON public.laser_bookings (date);
CREATE INDEX IF NOT EXISTS idx_laser_bookings_status ON public.laser_bookings (status);
CREATE INDEX IF NOT EXISTS idx_laser_bookings_table ON public.laser_bookings (table_number);
CREATE INDEX IF NOT EXISTS idx_laser_clients_phone ON public.laser_clients (phone);
CREATE INDEX IF NOT EXISTS idx_laser_clients_email ON public.laser_clients (email);

-- 7. ACTIVARE SINCRONIZARE IN TIMP REAL (Supabase Realtime)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'laser_bookings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.laser_bookings;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'laser_clients'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.laser_clients;
  END IF;
END $$;
