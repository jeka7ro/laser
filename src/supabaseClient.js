// Supabase Client & Data Adapters for Laser Magic
import { createClient } from '@supabase/supabase-js';

const metaEnv = (typeof import.meta !== 'undefined' && import.meta.env) ? import.meta.env : {};
const supabaseUrl = (metaEnv.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (metaEnv.VITE_SUPABASE_ANON_KEY || '').trim();

const isAuditOffline = typeof window !== 'undefined' && Boolean(window.__LASER_AUDIT_OFFLINE__);

export const isSupabaseConfigured = Boolean(
  !isAuditOffline &&
  supabaseUrl &&
  supabaseAnonKey &&
  supabaseUrl.startsWith('http') &&
  !supabaseUrl.includes('your-project') &&
  supabaseAnonKey.length > 20
);

export const TABLE_BOOKINGS = 'laser_bookings';
export const TABLE_CLIENTS = 'laser_clients';
export const TABLE_SETTINGS = 'laser_app_settings';

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    },
    realtime: {
      params: {
        eventsPerSecond: 10
      }
    }
  })
  : null;

export async function getAdminSession() {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session || null;
  } catch {
    return null;
  }
}

export async function getAccessToken() {
  const session = await getAdminSession();
  return session?.access_token || null;
}

export async function signInAdmin(email, password) {
  if (!isSupabaseConfigured || !supabase) {
    return { error: { message: 'Supabase non configuré (.env).' }, data: null };
  }
  return await supabase.auth.signInWithPassword({ email, password });
}

export async function signOutAdmin() {
  if (!isSupabaseConfigured || !supabase) return { error: null };
  return await supabase.auth.signOut();
}

export async function resetAdminPassword(email) {
  if (!isSupabaseConfigured || !supabase) {
    return { error: { message: 'Supabase non configuré.' } };
  }
  return await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: typeof window !== 'undefined' ? `${window.location.origin}/` : undefined
  });
}

export function onAdminAuthChange(callback) {
  if (!isSupabaseConfigured || !supabase) return { data: { subscription: null } };
  return supabase.auth.onAuthStateChange((_event, session) => {
    callback(session || null);
  });
}

// Converteste un obiect booking din JS in format rand Supabase
export function bookingToSupabaseRow(b) {
  if (!b) return null;
  const timeSlot = b.timeSlot || (b.startTime ? `${b.startTime} - ${b.endTime || ''}` : '14:00 - 16:00');
  const startTime = b.startTime || (timeSlot ? timeSlot.split(' - ')[0]?.trim() : '14:00');
  let endTime = b.endTime || (timeSlot ? timeSlot.split(' - ')[1]?.trim() : '16:00');
  if (!endTime) {
    const sH = parseInt((startTime || '14:00').split(':')[0]) || 14;
    endTime = `${String(sH + 2).padStart(2, '0')}:00`;
  }
  const payload = {
    ...(b.payload || b),
    startTime,
    endTime,
    arena: b.arena || 'jungle',
    tableNumber: b.tableNumber ? Number(b.tableNumber) : 1
  };
  return {
    id: b.id,
    order_number: b.orderNumber || null,
    order_code: b.orderCode || null,
    date: b.date || null,
    time_slot: timeSlot,
    status: b.status || 'pending',
    customer_name: b.customerName || null,
    email: b.email || null,
    phone: b.phone || null,
    players: Number(b.players || 0),
    table_number: b.tableNumber ? Number(b.tableNumber) : null,
    package_id: b.packageId || null,
    package_name: b.packageName || null,
    total_amount: Number(b.totalAmount || 0),
    deposit_paid: Number(b.depositPaid || 0),
    balance_due: Number(b.balanceDue || 0),
    payment_method: b.paymentMethod || null,
    payment_status: b.paymentStatus || null,
    bar_tab_total: Number(b.barTabTotal || 0),
    lang: b.lang || 'fr',
    access_token: b.accessToken || b.payload?.accessToken || null,
    payload: payload,
    updated_at: new Date().toISOString()
  };
}

function sanitizeCloudText(val) {
  if (typeof val !== 'string') return val;
  return val.replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function sanitizeCloudObj(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeCloudObj);
  const clean = { ...obj };
  for (const [k, v] of Object.entries(clean)) {
    if (typeof v === 'string') clean[k] = sanitizeCloudText(v);
    else if (v && typeof v === 'object') clean[k] = sanitizeCloudObj(v);
  }
  return clean;
}

// Reconstituie obiectul JS complet dintr-un rand Supabase
export function supabaseRowToBooking(row) {
  if (!row) return null;
  const base = (row.payload && typeof row.payload === 'object') ? sanitizeCloudObj(row.payload) : {};
  const timeSlot = sanitizeCloudText(row.time_slot ?? base.timeSlot ?? '14:00 - 16:00');
  let startTime = base.startTime;
  let endTime = base.endTime;
  if (!startTime && timeSlot) {
    const parts = timeSlot.split(' - ');
    startTime = parts[0]?.trim();
    endTime = parts[1]?.trim();
  }
  if (!startTime) startTime = '14:00';
  if (!endTime) {
    const sH = parseInt(startTime.split(':')[0]) || 14;
    endTime = `${String(sH + 2).padStart(2, '0')}:00`;
  }
  const tableNum = row.table_number != null ? Number(row.table_number) : (base.tableNumber != null ? Number(base.tableNumber) : 1);

  return {
    ...base,
    id: sanitizeCloudText(row.id),
    orderNumber: row.order_number ?? base.orderNumber,
    orderCode: sanitizeCloudText(row.order_code ?? base.orderCode),
    date: sanitizeCloudText(row.date ?? base.date),
    timeSlot: timeSlot,
    startTime: startTime,
    endTime: endTime,
    arena: base.arena || 'jungle',
    tableNumber: tableNum,
    status: sanitizeCloudText(row.status ?? base.status ?? 'pending'),
    customerName: sanitizeCloudText(row.customer_name ?? base.customerName ?? 'Client'),
    email: sanitizeCloudText(row.email ?? base.email ?? ''),
    phone: sanitizeCloudText(row.phone ?? base.phone ?? ''),
    players: row.players != null ? Number(row.players) : (base.players || 10),
    packageId: sanitizeCloudText(row.package_id ?? base.packageId ?? 'standard2'),
    packageName: sanitizeCloudText(row.package_name ?? base.packageName ?? 'Formule Standard'),
    totalAmount: Number(row.total_amount ?? base.totalAmount ?? 0),
    depositPaid: Number(row.deposit_paid ?? base.depositPaid ?? 0),
    balanceDue: Number(row.balance_due ?? base.balanceDue ?? 0),
    paymentMethod: sanitizeCloudText(row.payment_method ?? base.paymentMethod ?? 'onsite'),
    paymentStatus: sanitizeCloudText(row.payment_status ?? base.paymentStatus ?? 'pending'),
    barTabTotal: Number(row.bar_tab_total ?? base.barTabTotal ?? 0),
    lang: sanitizeCloudText(row.lang ?? base.lang ?? 'fr'),
    accessToken: sanitizeCloudText(row.access_token ?? base.accessToken ?? '')
  };
}

// Converteste un obiect client din JS in format rand Supabase
export function clientToSupabaseRow(c) {
  if (!c) return null;
  return {
    id: c.id,
    customer_name: c.customerName || null,
    phone: c.phone || null,
    email: c.email || null,
    lang: c.lang || 'fr',
    is_corporate: Boolean(c.isCorporate),
    company_name: c.companyName || null,
    vat_number: c.vatNumber || null,
    first_seen: c.firstSeen || null,
    last_seen: c.lastSeen || null,
    bookings_count: Number(c.bookingsCount || 1),
    total_spent: Number(c.totalSpent || 0),
    total_deposit: Number(c.totalDeposit || 0),
    source: c.source || 'direct',
    payload: c,
    updated_at: new Date().toISOString()
  };
}

// Reconstituie obiectul client dintr-un rand Supabase
export function supabaseRowToClient(row) {
  if (!row) return null;
  const base = (row.payload && typeof row.payload === 'object') ? sanitizeCloudObj(row.payload) : {};
  return {
    ...base,
    id: sanitizeCloudText(row.id),
    customerName: sanitizeCloudText(row.customer_name ?? base.customerName),
    phone: sanitizeCloudText(row.phone ?? base.phone),
    email: sanitizeCloudText(row.email ?? base.email),
    lang: sanitizeCloudText(row.lang ?? base.lang),
    isCorporate: row.is_corporate != null ? Boolean(row.is_corporate) : base.isCorporate,
    companyName: sanitizeCloudText(row.company_name ?? base.companyName),
    vatNumber: sanitizeCloudText(row.vat_number ?? base.vatNumber),
    firstSeen: sanitizeCloudText(row.first_seen ?? base.firstSeen),
    lastSeen: sanitizeCloudText(row.last_seen ?? base.lastSeen),
    bookingsCount: Number(row.bookings_count ?? base.bookingsCount ?? 1),
    totalSpent: Number(row.total_spent ?? base.totalSpent ?? 0),
    totalDeposit: Number(row.total_deposit ?? base.totalDeposit ?? 0),
    source: sanitizeCloudText(row.source ?? base.source ?? 'direct')
  };
}
