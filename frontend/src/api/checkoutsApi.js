import { supabase } from '../lib/supabaseClient';
import api from './client';
import {
  getActiveHotelId,
  isMissingColumnError,
  requireClientRole,
  schemaCapabilities,
} from '../lib/tenant';
import { normalizeReservation } from './reservationsApi';

const normalizeCheckoutRecord = (c) => {
  if (!c) return c;
  const reservation = c.reservation ? normalizeReservation(c.reservation) : null;
  const guest = reservation?.user;
  const guestName =
    c.guest_name ||
    (guest
      ? `${guest.first_name || ''} ${guest.last_name || ''}`.trim() || guest.email
      : `Huésped #${reservation?.user_id || c.reservation_id}`);

  const roomNumber =
    c.room_number ||
    c.room?.room_number ||
    reservation?.room?.room_number ||
    `#${c.room_id || reservation?.room_id || 'N/A'}`;

  const totalAmount =
    c.total_amount !== undefined
      ? Number(c.total_amount)
      : Number(c.total_charged || reservation?.grand_total || reservation?.final_total || 0);

  const paymentMethod =
    c.payment_method ||
    reservation?.completed_payment?.payment_method ||
    'recepción';

  return {
    ...c,
    reservation,
    guest_name: guestName,
    room_number: roomNumber,
    check_in_date: c.check_in_date || reservation?.check_in_date || '-',
    check_out_date: c.check_out_date || reservation?.check_out_date || '-',
    total_amount: totalAmount,
    payment_method: paymentMethod,
    checked_out_at: c.checked_out_at || reservation?.checked_out_at || c.created_at,
    counting_status: c.counting_status || c.status || 'pending',
  };
};

export const checkoutsApi = {
  getCheckouts: async (params = {}) => {
    requireClientRole(['staff', 'admin'], 'consultar la lista de pagados');
    const hotelId = getActiveHotelId();

    const runQuery = async (withHotel) => {
      let query = supabase
        .from('checkout_records')
        .select(
          '*, reservation:reservations(*, room:rooms(*), user:users(id, email, first_name, last_name, phone, document_id), extras:reservation_extras(*, extra_service:extra_services(*)), payments:payments(*)), room:rooms(*), staff:users(id, first_name, last_name, email)'
        )
        .order('created_at', { ascending: false });

      if (withHotel && schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }
      return query;
    };

    try {
      let { data, error } = await runQuery(true);
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await runQuery(false));
      }
      if (error) throw error;

      let normalized = (data || [])
        .filter((row) => row.reservation?.status !== 'cancelled')
        .map(normalizeCheckoutRecord);

      if (params.status && params.status !== 'all') {
        normalized = normalized.filter((item) => item.counting_status === params.status);
      }

      return { success: true, data: normalized };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      return api.get('/checkouts/', { params });
    }
  },

  updateStatus: async (id, status) => {
    requireClientRole(['admin'], 'actualizar el conteo de caja');
    const hotelId = getActiveHotelId();

    try {
      let query = supabase
        .from('checkout_records')
        .update({ counting_status: status })
        .eq('id', id);
      if (schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }
      let { data, error } = await query.select().single();

      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await supabase
          .from('checkout_records')
          .update({ counting_status: status })
          .eq('id', id)
          .select()
          .single());
      }

      if (error && isMissingColumnError(error, 'counting_status')) {
        schemaCapabilities.hasCountingStatus = false;
        throw new Error(
          'La columna counting_status aún no está creada en Supabase. Ejecuta el script SQL de migración para guardar estados de arqueo.'
        );
      }

      if (error) throw error;
      return { success: true, data: normalizeCheckoutRecord(data) };
    } catch (err) {
      if (err.message?.includes('permisos') || err.message?.includes('counting_status')) throw err;
      return api.patch(`/checkouts/${id}/status`, { status });
    }
  },

  deleteCheckout: async (id) => {
    requireClientRole(['admin'], 'eliminar registros del conteo de caja');
    const hotelId = getActiveHotelId();

    try {
      // Soft-remove from cash counting when counting_status column exists
      if (schemaCapabilities.hasCountingStatus) {
        let q = supabase
          .from('checkout_records')
          .update({ counting_status: 'removed' })
          .eq('id', id);
        if (schemaCapabilities.hasHotelId) q = q.eq('hotel_id', hotelId);
        let { data, error } = await q.select().single();

        if (error && isMissingColumnError(error, 'hotel_id')) {
          schemaCapabilities.hasHotelId = false;
          ({ data, error } = await supabase
            .from('checkout_records')
            .update({ counting_status: 'removed' })
            .eq('id', id)
            .select()
            .single());
        }

        if (!error) {
          return { success: true, data: normalizeCheckoutRecord(data) };
        }
        if (isMissingColumnError(error, 'counting_status')) {
          schemaCapabilities.hasCountingStatus = false;
        } else {
          throw error;
        }
      }

      // Fallback hard delete if counting_status isn't migrated yet
      const { error } = await supabase.from('checkout_records').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      return api.delete(`/checkouts/${id}`);
    }
  },
};
