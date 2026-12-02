import { supabase } from '../lib/supabaseClient';
import api from './client';
import {
  getActiveHotelId,
  getCurrentUserFromStorage,
  isMissingColumnError,
  schemaCapabilities,
} from '../lib/tenant';

const syncReservationTotalWithExtras = async (reservationId) => {
  try {
    const [{ data: resRow }, { data: exRows }] = await Promise.all([
      supabase.from('reservations').select('id, base_total, tax_amount, discount_amount').eq('id', reservationId).single(),
      supabase.from('reservation_extras').select('subtotal').eq('reservation_id', reservationId),
    ]);
    if (!resRow) return;
    const base = Number(resRow.base_total) || 0;
    const tax = Number(resRow.tax_amount) || 0;
    const discount = Number(resRow.discount_amount) || 0;
    const extrasSum = (exRows || []).reduce((sum, e) => sum + (Number(e.subtotal) || 0), 0);
    const updatedTotal = Math.max(0, base + tax - discount + extrasSum);
    await supabase.from('reservations').update({ final_total: updatedTotal }).eq('id', reservationId);
  } catch (err) {
    console.warn('Non-fatal syncReservationTotalWithExtras error:', err);
  }
};

export const extrasApi = {
  getAllExtras: async () => {
    const hotelId = getActiveHotelId();
    try {
      let query = supabase
        .from('extra_services')
        .select('*')
        .eq('is_active', true)
        .order('price');
      if (schemaCapabilities.hasHotelId) query = query.eq('hotel_id', hotelId);

      let { data, error } = await query;
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await supabase
          .from('extra_services')
          .select('*')
          .eq('is_active', true)
          .order('price'));
      }
      if (error) throw error;

      const seen = new Set();
      const unique = [];
      for (const item of data || []) {
        const key = item.name.toLowerCase().trim();
        if (!seen.has(key)) {
          seen.add(key);
          unique.push(item);
        }
      }
      return { success: true, data: unique };
    } catch {
      return api.get('/extras/');
    }
  },

  addExtraToReservation: async (reservationId, data) => {
    const user = getCurrentUserFromStorage();
    if (!user) throw new Error('Debes iniciar sesión para agregar servicios.');

    try {
      // Look up authoritative price from extra_services
      const { data: svc } = await supabase
        .from('extra_services')
        .select('id, price')
        .eq('id', data.extra_service_id)
        .single();

      const unitPrice = Number(svc?.price !== undefined ? svc.price : data.unit_price) || 0;
      const qty = Math.max(1, Number(data.quantity) || 1);

      const payload = {
        reservation_id: reservationId,
        extra_service_id: data.extra_service_id,
        quantity: qty,
        unit_price: unitPrice,
        subtotal: qty * unitPrice,
        notes: data.notes || '',
      };
      const { data: res, error } = await supabase
        .from('reservation_extras')
        .insert(payload)
        .select('*, extra_service:extra_services(*)')
        .single();
      if (error) throw error;

      await syncReservationTotalWithExtras(reservationId);
      return { success: true, data: res };
    } catch {
      return api.post(`/extras/reservation/${reservationId}`, data);
    }
  },

  removeExtraFromReservation: async (reservationId, extraId) => {
    const user = getCurrentUserFromStorage();
    if (!user) throw new Error('Debes iniciar sesión para quitar servicios.');

    try {
      const { error } = await supabase.from('reservation_extras').delete().eq('id', extraId);
      if (error) throw error;

      await syncReservationTotalWithExtras(reservationId);
      return { success: true };
    } catch {
      return api.delete(`/extras/reservation/${reservationId}/${extraId}`);
    }
  },

  getReservationExtras: async (reservationId) => {
    try {
      const { data, error } = await supabase
        .from('reservation_extras')
        .select('*, extra_service:extra_services(*)')
        .eq('reservation_id', reservationId);
      if (error) throw error;
      return { success: true, data: data || [] };
    } catch {
      return api.get(`/extras/reservation/${reservationId}`);
    }
  },
};
