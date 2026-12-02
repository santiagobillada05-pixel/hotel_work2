import { supabase } from '../lib/supabaseClient';
import api from './client';
import {
  getActiveHotelId,
  isMissingColumnError,
  requireClientRole,
  schemaCapabilities,
} from '../lib/tenant';

export const paymentsApi = {
  registerOrConfirmPayment: async ({
    reservationId,
    paymentId,
    amount,
    payment_method = 'cash',
    transaction_ref,
    notes = '',
    userId = null,
  }) => {
    requireClientRole(['staff', 'admin'], 'registrar o confirmar cobros en recepción');
    const hotelId = getActiveHotelId();

    if (Number(amount) <= 0 || Number.isNaN(Number(amount))) {
      throw new Error('El monto del pago debe ser mayor a $0 COP.');
    }

    try {
      const payload = {
        ...(schemaCapabilities.hasHotelId ? { hotel_id: hotelId } : {}),
        reservation_id: reservationId,
        amount: Number(amount) || 0,
        payment_method: payment_method,
        payment_type: 'full_payment',
        status: 'completed',
        transaction_reference: transaction_ref || `RC-${Date.now().toString().slice(-6)}`,
        notes: notes || `Pago registrado en recepción vía ${payment_method}`,
        paid_at: new Date().toISOString(),
      };

      let paymentResult = null;

      if (paymentId) {
        const { hotel_id, ...updatePayload } = payload;
        const { data, error } = await supabase
          .from('payments')
          .update(updatePayload)
          .eq('id', paymentId)
          .select()
          .single();
        if (!error && data) {
          paymentResult = data;
        }
      }

      if (!paymentResult) {
        const { data: existing } = await supabase
          .from('payments')
          .select('id')
          .eq('reservation_id', reservationId)
          .limit(1);

        if (existing && existing.length > 0) {
          const { hotel_id, ...updatePayload } = payload;
          const { data, error } = await supabase
            .from('payments')
            .update(updatePayload)
            .eq('id', existing[0].id)
            .select()
            .single();
          if (error) throw error;
          paymentResult = data;
        } else {
          let { data, error } = await supabase
            .from('payments')
            .insert(payload)
            .select()
            .single();
          if (error && isMissingColumnError(error, 'hotel_id')) {
            schemaCapabilities.hasHotelId = false;
            const { hotel_id, ...fallbackPayload } = payload;
            ({ data, error } = await supabase
              .from('payments')
              .insert(fallbackPayload)
              .select()
              .single());
          }
          if (error) throw error;
          paymentResult = data;
        }
      }

      try {
        let targetUserId = userId;
        if (!targetUserId && reservationId) {
          const { data: resData } = await supabase
            .from('reservations')
            .select('user_id')
            .eq('id', reservationId)
            .single();
          targetUserId = resData?.user_id;
        }

        if (targetUserId) {
          const methodLabels = {
            cash: 'Efectivo',
            transfer: 'Transferencia bancaria',
            credit_card: 'Tarjeta de crédito',
            debit_card: 'Tarjeta de débito',
          };
          const methodText = methodLabels[payment_method] || payment_method;

          const notifPayload = {
            ...(schemaCapabilities.hasHotelId ? { hotel_id: hotelId } : {}),
            user_id: targetUserId,
            title: 'Pago Confirmado en Recepción',
            message: `Tu pago de $${Number(amount).toLocaleString('es-CO')} COP por la reserva #${reservationId} fue registrado exitosamente mediante ${methodText}. ¡Tu Check-out está habilitado!`,
            type: 'payment',
            is_read: false,
          };
          const { error: nErr } = await supabase.from('notifications').insert(notifPayload);
          if (nErr && isMissingColumnError(nErr, 'hotel_id')) {
            schemaCapabilities.hasHotelId = false;
            const { hotel_id, ...rest } = notifPayload;
            await supabase.from('notifications').insert(rest);
          }
        }
      } catch (notifErr) {
        console.warn('Non-fatal notification insert error:', notifErr);
      }

      return { success: true, data: paymentResult };
    } catch (err) {
      if (err.message?.includes('permisos') || err.message?.includes('monto')) throw err;
      console.warn('registerOrConfirmPayment fallback to API:', err);
      if (paymentId) {
        return api.patch(`/payments/${paymentId}/confirm`, {
          amount,
          payment_method,
          transaction_ref,
          notes,
        });
      }
      throw err;
    }
  },

  confirmPayment: async (paymentId, data = {}) => {
    requireClientRole(['staff', 'admin'], 'confirmar pagos');
    try {
      const payload = {
        status: 'completed',
        payment_method: data.payment_method || 'transfer',
        transaction_reference: data.transaction_ref || null,
        notes: data.notes || '',
        paid_at: new Date().toISOString(),
      };
      if (data.amount) {
        payload.amount = Number(data.amount);
      }

      const { data: res, error } = await supabase
        .from('payments')
        .update(payload)
        .eq('id', paymentId)
        .select()
        .single();
      if (error) throw error;
      return { success: true, data: res };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      return api.patch(`/payments/${paymentId}/confirm`, data);
    }
  },

  getPaymentsForReservation: async (reservationId) => {
    try {
      const { data, error } = await supabase
        .from('payments')
        .select('*')
        .eq('reservation_id', reservationId);
      if (error) throw error;
      return { success: true, data: data || [] };
    } catch {
      return api.get(`/payments/reservation/${reservationId}`);
    }
  },
};
