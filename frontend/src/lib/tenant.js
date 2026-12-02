// Multi-establishment (multi-tenant) context & Supabase schema compatibility helpers

const DEFAULT_HOTEL_ID = Number(import.meta.env.VITE_HOTEL_ID) || 1;

export const DEFAULT_HOTEL_PROFILE = {
  id: DEFAULT_HOTEL_ID,
  slug: 'hotelwork-principal',
  name: import.meta.env.VITE_HOTEL_NAME || 'HotelWork',
  nit: import.meta.env.VITE_HOTEL_NIT || '900.123.456-7',
  email: import.meta.env.VITE_HOTEL_EMAIL || 'contacto@hotelwork.com',
  phone: import.meta.env.VITE_HOTEL_PHONE || '+57 300 000 0000',
  address: import.meta.env.VITE_HOTEL_ADDRESS || 'Colombia',
  currency: 'COP',
  tax_rate: 0.19,
};

// Runtime flags so queries degrade cleanly if the SQL v2 migration hasn't been applied yet
export const schemaCapabilities = {
  hasHotelId: import.meta.env.VITE_MULTI_TENANT === 'true',
  hasRoomBlocks: true,
  hasCountingStatus: true,
  hasRpcs: true,
};

export function getCurrentUserFromStorage() {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getActiveHotelId() {
  const user = getCurrentUserFromStorage();
  if (user?.hotel_id) {
    return Number(user.hotel_id);
  }
  try {
    const urlHotel = new URLSearchParams(window.location.search).get('hotel_id');
    if (urlHotel && /^\d+$/.test(urlHotel)) {
      localStorage.setItem('hotelwork_hotel_id', urlHotel);
      return Number(urlHotel);
    }
    const stored = localStorage.getItem('hotelwork_hotel_id');
    if (stored && /^\d+$/.test(stored)) {
      return Number(stored);
    }
  } catch {
    // Ignore SSR / storage errors
  }
  return DEFAULT_HOTEL_ID;
}

export function getActiveHotelInfo() {
  try {
    const cached = localStorage.getItem('hotelwork_hotel_profile');
    if (cached) {
      return { ...DEFAULT_HOTEL_PROFILE, ...JSON.parse(cached) };
    }
  } catch {
    // Ignore
  }
  return { ...DEFAULT_HOTEL_PROFILE, id: getActiveHotelId() };
}

export function isMissingColumnError(error, columnName = '') {
  if (!error) return false;
  const msg = String(error.message || error.details || '').toLowerCase();
  const code = String(error.code || '');
  if (code === '42703' || code === 'PGRST204') {
    return !columnName || msg.includes(columnName.toLowerCase());
  }
  return (
    msg.includes('does not exist') &&
    (!columnName || msg.includes(columnName.toLowerCase()))
  );
}

export function isMissingTableError(error, tableName = '') {
  if (!error) return false;
  const msg = String(error.message || error.details || '').toLowerCase();
  const code = String(error.code || '');
  if (code === '42P01' || code === 'PGRST205') {
    return !tableName || msg.includes(tableName.toLowerCase());
  }
  return (
    (msg.includes('could not find the table') || msg.includes('does not exist')) &&
    (!tableName || msg.includes(tableName.toLowerCase()))
  );
}

export function isMissingRpcError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('function') && msg.includes('does not exist')
  );
}

export function isDemoAccount(user) {
  if (!user?.email) return false;
  return [
    'admin@hotelwork.com',
    'staff@hotelwork.com',
    'guest@hotelwork.com',
  ].includes(user.email.toLowerCase().trim());
}

export function requireClientRole(allowedRoles, actionLabel = 'realizar esta acción') {
  const user = getCurrentUserFromStorage();
  if (!user) {
    throw new Error(`Debes iniciar sesión para ${actionLabel}.`);
  }
  if (!allowedRoles.includes(user.role)) {
    throw new Error(`No tienes permisos (${user.role}) para ${actionLabel}.`);
  }
  return user;
}
