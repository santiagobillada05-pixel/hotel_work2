import { supabase } from '../lib/supabaseClient';
import api from './client';
import {
  getActiveHotelId,
  isMissingColumnError,
  requireClientRole,
  schemaCapabilities,
} from '../lib/tenant';

export const reportsApi = {
  getSummary: async () => {
    requireClientRole(['admin', 'staff'], 'consultar reportes administrativos');
    const hotelId = getActiveHotelId();

    const fetchAll = async (withHotel) => {
      const qRooms = withHotel && schemaCapabilities.hasHotelId
        ? supabase.from('rooms').select('*').eq('hotel_id', hotelId).eq('is_active', true)
        : supabase.from('rooms').select('*').eq('is_active', true);

      const qRes = withHotel && schemaCapabilities.hasHotelId
        ? supabase.from('reservations').select('*').eq('hotel_id', hotelId)
        : supabase.from('reservations').select('*');

      const qUsers = withHotel && schemaCapabilities.hasHotelId
        ? supabase.from('users').select('id, role, is_active').eq('hotel_id', hotelId)
        : supabase.from('users').select('id, role, is_active');

      const qPayments = withHotel && schemaCapabilities.hasHotelId
        ? supabase.from('payments').select('*').eq('hotel_id', hotelId)
        : supabase.from('payments').select('*');

      return Promise.all([qRooms, qRes, qUsers, qPayments]);
    };

    try {
      let [rRooms, rRes, rUsers, rPayments] = await fetchAll(true);
      if (
        [rRooms.error, rRes.error, rUsers.error, rPayments.error].some((e) =>
          isMissingColumnError(e, 'hotel_id')
        )
      ) {
        schemaCapabilities.hasHotelId = false;
        [rRooms, rRes, rUsers, rPayments] = await fetchAll(false);
      }

      const allRooms = rRooms.data || [];
      const allRes = rRes.data || [];
      const allUsers = rUsers.data || [];
      const allPayments = rPayments.data || [];

      const totalRooms = allRooms.length;
      const occupiedRooms = allRooms.filter((r) => r.status === 'occupied').length;
      const reservedRooms = allRooms.filter((r) => r.status === 'reserved').length;
      const cleaningRooms = allRooms.filter((r) => r.status === 'cleaning').length;
      const maintenanceRooms = allRooms.filter((r) => r.status === 'maintenance').length;
      const availableRooms = allRooms.filter((r) => r.status === 'available').length;

      const occupancyRate = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

      const completedPayments = allPayments.filter((p) => p.status === 'completed');
      const totalRevenue = completedPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

      const activeRes = allRes.filter((r) => r.status === 'confirmed' || r.status === 'checked_in');
      const pendingBalance = allRes
        .filter((r) => r.status === 'pending' || r.status === 'confirmed' || r.status === 'checked_in')
        .reduce((sum, r) => sum + (Number(r.final_total || r.total_amount) || 0), 0);

      const guestUsers = allUsers.filter((u) => (u.role === 'guest' || !u.role) && u.is_active !== false);

      return {
        success: true,
        data: {
          kpis: {
            total_rooms: totalRooms,
            occupied_rooms: occupiedRooms,
            reserved_rooms: reservedRooms,
            cleaning_rooms: cleaningRooms,
            maintenance_rooms: maintenanceRooms,
            available_rooms: availableRooms,
            occupancy_rate: occupancyRate,
            total_revenue: totalRevenue,
            pending_balance: Math.max(0, pendingBalance - totalRevenue),
            total_reservations: allRes.length,
            active_reservations: activeRes.length,
            total_registered_guests: guestUsers.length,
          },
          room_status_breakdown: [
            { name: 'Disponibles', value: availableRooms, color: '#10B981' },
            { name: 'Reservadas', value: reservedRooms, color: '#F59E0B' },
            { name: 'Ocupadas', value: occupiedRooms, color: '#3B82F6' },
            { name: 'En limpieza', value: cleaningRooms, color: '#06B6D4' },
            { name: 'Mantenimiento', value: maintenanceRooms, color: '#F43F5E' },
          ],
        },
      };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      console.warn('getSummary fallback:', err);
      return api.get('/reports/summary');
    }
  },

  getRevenueReport: async () => {
    requireClientRole(['admin', 'staff'], 'consultar reporte de ingresos');
    const hotelId = getActiveHotelId();

    try {
      let query = supabase.from('payments').select('*').eq('status', 'completed');
      if (schemaCapabilities.hasHotelId) query = query.eq('hotel_id', hotelId);
      let { data: payments, error } = await query;
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data: payments } = await supabase.from('payments').select('*').eq('status', 'completed'));
      }

      const byMethod = {};
      for (const p of payments || []) {
        const m = p.payment_method || 'transfer';
        if (!byMethod[m]) {
          byMethod[m] = { method: m, total_amount: 0, transaction_count: 0 };
        }
        byMethod[m].total_amount += Number(p.amount) || 0;
        byMethod[m].transaction_count += 1;
      }

      return {
        success: true,
        data: Object.values(byMethod),
      };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      return api.get('/reports/revenue');
    }
  },

  getRecaudacion: async (period = 'week') => {
    requireClientRole(['admin', 'staff'], 'consultar recaudación');
    const hotelId = getActiveHotelId();

    try {
      let query = supabase
        .from('payments')
        .select('*, reservation:reservations(*, room:rooms(*), user:users(id, email, first_name, last_name))')
        .eq('status', 'completed')
        .order('paid_at', { ascending: false });
      if (schemaCapabilities.hasHotelId) query = query.eq('hotel_id', hotelId);

      let { data: payments, error } = await query;
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data: payments, error } = await supabase
          .from('payments')
          .select('*, reservation:reservations(*, room:rooms(*), user:users(id, email, first_name, last_name))')
          .eq('status', 'completed')
          .order('paid_at', { ascending: false }));
      }
      if (error) throw error;

      const now = new Date();
      const dayOfWeek = (now.getDay() + 6) % 7;
      const weekStart = new Date(now);
      weekStart.setDate(now.getDate() - dayOfWeek);
      weekStart.setHours(0, 0, 0, 0);
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekStart.getDate() + 6);
      weekEnd.setHours(23, 59, 59, 999);

      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
      const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

      const yearStart = new Date(now.getFullYear(), 0, 1, 0, 0, 0);
      const yearEnd = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);

      const all = payments || [];

      const calcTotal = (start, end) => {
        const inRange = all.filter((p) => {
          const t = new Date(p.paid_at || p.created_at);
          return t >= start && t <= end;
        });
        const amount = inRange.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
        return {
          amount,
          count: inRange.length,
          start: start.toISOString(),
          end: end.toISOString(),
        };
      };

      const weekTotals = calcTotal(weekStart, weekEnd);
      const monthTotals = calcTotal(monthStart, monthEnd);
      const yearTotals = calcTotal(yearStart, yearEnd);

      let rangeStart = weekStart;
      let rangeEnd = weekEnd;
      if (period === 'month') {
        rangeStart = monthStart;
        rangeEnd = monthEnd;
      } else if (period === 'year') {
        rangeStart = yearStart;
        rangeEnd = yearEnd;
      }

      const filteredPayments = all
        .filter((p) => {
          const t = new Date(p.paid_at || p.created_at);
          return t >= rangeStart && t <= rangeEnd;
        })
        .map((p) => {
          const user = p.reservation?.user;
          const room = p.reservation?.room;
          const guestName = user
            ? `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.email
            : 'Huésped';
          const roomNumber = room?.room_number
            ? `Hab. ${room.room_number}`
            : `Habitación #${p.reservation?.room_id || 'N/A'}`;
          return {
            id: p.id,
            paid_at: p.paid_at || p.created_at || new Date().toISOString(),
            guest_name: guestName,
            room_number: roomNumber,
            payment_method: p.payment_method || 'transfer',
            concept: p.payment_type === 'full_payment' ? 'Alojamiento & Servicios' : p.notes || 'Estadía',
            amount: Number(p.amount) || 0,
          };
        });

      return {
        success: true,
        data: {
          totals: {
            week: weekTotals,
            month: monthTotals,
            year: yearTotals,
          },
          payments: filteredPayments,
        },
      };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      console.warn('getRecaudacion fallback:', err);
      const now = new Date();
      return {
        success: true,
        data: {
          totals: {
            week: { amount: 0, count: 0, start: now.toISOString(), end: now.toISOString() },
            month: { amount: 0, count: 0, start: now.toISOString(), end: now.toISOString() },
            year: { amount: 0, count: 0, start: now.toISOString(), end: now.toISOString() },
          },
          payments: [],
        },
      };
    }
  },

  exportCsvFromSupabase: async (type = 'reservations') => {
    requireClientRole(['admin'], 'exportar reportes CSV');
    const hotelId = getActiveHotelId();

    const esc = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

    if (type === 'revenue') {
      let q = supabase
        .from('payments')
        .select('id, reservation_id, amount, payment_method, status, transaction_reference, paid_at')
        .order('paid_at', { ascending: false });
      if (schemaCapabilities.hasHotelId) q = q.eq('hotel_id', hotelId);
      let { data, error } = await q;
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await supabase
          .from('payments')
          .select('id, reservation_id, amount, payment_method, status, transaction_reference, paid_at')
          .order('paid_at', { ascending: false }));
      }
      if (error) throw error;

      const headers = ['ID Pago', 'ID Reserva', 'Monto COP', 'Método', 'Estado', 'Referencia', 'Fecha Pago'];
      const rows = (data || []).map((p) =>
        [p.id, p.reservation_id, p.amount, p.payment_method, p.status, p.transaction_reference, p.paid_at]
          .map(esc)
          .join(',')
      );
      return [headers.join(','), ...rows].join('\n');
    }

    let q = supabase
      .from('reservations')
      .select(
        'id, check_in_date, check_out_date, status, num_guests, base_total, tax_amount, final_total, room:rooms(room_number), user:users(first_name, last_name, email)'
      )
      .order('created_at', { ascending: false });
    if (schemaCapabilities.hasHotelId) q = q.eq('hotel_id', hotelId);
    let { data, error } = await q;
    if (error && isMissingColumnError(error, 'hotel_id')) {
      schemaCapabilities.hasHotelId = false;
      ({ data, error } = await supabase
        .from('reservations')
        .select(
          'id, check_in_date, check_out_date, status, num_guests, base_total, tax_amount, final_total, room:rooms(room_number), user:users(first_name, last_name, email)'
        )
        .order('created_at', { ascending: false }));
    }
    if (error) throw error;

    const headers = [
      'ID Reserva',
      'Habitación',
      'Huésped',
      'Email',
      'Entrada',
      'Salida',
      'Huéspedes',
      'Estado',
      'Subtotal COP',
      'IVA 19% COP',
      'Total COP',
    ];
    const rows = (data || []).map((r) =>
      [
        r.id,
        r.room?.room_number || '',
        `${r.user?.first_name || ''} ${r.user?.last_name || ''}`.trim(),
        r.user?.email || '',
        r.check_in_date,
        r.check_out_date,
        r.num_guests,
        r.status,
        r.base_total,
        r.tax_amount,
        r.final_total,
      ]
        .map(esc)
        .join(',')
    );
    return [headers.join(','), ...rows].join('\n');
  },
};
