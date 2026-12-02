import { supabase } from '../lib/supabaseClient';
import api from './client';
import {
  getActiveHotelId,
  getCurrentUserFromStorage,
  isMissingColumnError,
  isMissingRpcError,
  isMissingTableError,
  requireClientRole,
  schemaCapabilities,
} from '../lib/tenant';

export const parseArrivalTimeToHourMinute = (timeStr) => {
  if (!timeStr) return { hours: 15, minutes: 0, label: '15:00' };
  const str = String(timeStr).trim();

  const match12 = str.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (match12) {
    let h = parseInt(match12[1], 10);
    const m = parseInt(match12[2], 10);
    const meridian = match12[3].toUpperCase();
    if (meridian === 'PM' && h < 12) h += 12;
    if (meridian === 'AM' && h === 12) h = 0;
    return {
      hours: h,
      minutes: m,
      label: `${match12[1]}:${match12[2]} ${meridian}`,
    };
  }

  const match24 = str.match(/(\d{1,2}):(\d{2})/);
  if (match24) {
    const h = parseInt(match24[1], 10);
    const m = parseInt(match24[2], 10);
    const meridian = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return {
      hours: h,
      minutes: m,
      label: `${h12}:${m < 10 ? '0' : ''}${m} ${meridian}`,
    };
  }

  if (str.toLowerCase().includes('madrugada')) {
    return { hours: 3, minutes: 0, label: '3:00 AM' };
  }

  return { hours: 15, minutes: 0, label: '3:00 PM' };
};

export const getLocalDateString = (d = new Date()) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const getFutureLocalDateString = (daysAhead = 1) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return getLocalDateString(d);
};

export const getReservationDeadline = (checkInDateStr, arrivalTimeStr, createdAtStr = null) => {
  if (!checkInDateStr) return null;
  const parts = checkInDateStr.split('-');
  const cY = parseInt(parts[0], 10);
  const cM = parseInt(parts[1], 10);
  const cD = parseInt(parts[2], 10);
  const timeInfo = parseArrivalTimeToHourMinute(arrivalTimeStr);

  const checkInDateTime = new Date(cY, cM - 1, cD, timeInfo.hours, timeInfo.minutes, 0, 0);
  const createdAt = createdAtStr ? new Date(createdAtStr) : new Date();

  let deadlineDateTime = new Date(checkInDateTime.getTime() - 24 * 60 * 60 * 1000);

  if (deadlineDateTime.getTime() <= createdAt.getTime()) {
    const fourHoursBefore = new Date(checkInDateTime.getTime() - 4 * 60 * 60 * 1000);
    if (fourHoursBefore.getTime() > createdAt.getTime()) {
      deadlineDateTime = fourHoursBefore;
    } else {
      deadlineDateTime = checkInDateTime;
    }
  }

  return {
    checkInDateTime,
    deadlineDateTime,
    timeLabel: timeInfo.label,
  };
};

export const autoCancelExpiredReservations = async (reservations = []) => {
  if (!reservations || reservations.length === 0) return reservations;

  const now = new Date();
  const expiredIds = [];

  for (const r of reservations) {
    if (r.status === 'pending' && r.check_in_date) {
      const createdAt = r.created_at ? new Date(r.created_at) : null;
      if (createdAt && now.getTime() - createdAt.getTime() < 15 * 60 * 1000) {
        continue;
      }

      const arrivalMatch = r.special_requests?.match(/\[Llegada estimada:\s*([^\]]+)\]/i);
      const estimatedArrival = r.estimated_arrival_time || (arrivalMatch ? arrivalMatch[1].trim() : null);

      const deadlineInfo = getReservationDeadline(r.check_in_date, estimatedArrival, r.created_at);
      if (deadlineInfo && now.getTime() >= deadlineInfo.deadlineDateTime.getTime()) {
        expiredIds.push(r.id);
      }
    }
  }

  if (expiredIds.length > 0) {
    try {
      await supabase
        .from('reservations')
        .update({ status: 'cancelled' })
        .in('id', expiredIds);

      for (const id of expiredIds) {
        const res = reservations.find((item) => item.id === id);
        if (res && res.user_id) {
          const timeInfo = parseArrivalTimeToHourMinute(res.estimated_arrival_time);
          const notifPayload = {
            ...(schemaCapabilities.hasHotelId ? { hotel_id: res.hotel_id || getActiveHotelId() } : {}),
            user_id: res.user_id,
            title: `Reserva #${res.id} Cancelada por falta de confirmación`,
            message: `Su reserva #${res.id} para el ${res.check_in_date} fue cancelada automáticamente debido a que el plazo límite de confirmación (24 horas antes de su hora de llegada: ${timeInfo.label}) expiró sin confirmación de asistencia.`,
            type: 'cancellation',
            is_read: false,
          };
          const { error: nErr } = await supabase.from('notifications').insert(notifPayload);
          if (nErr && isMissingColumnError(nErr, 'hotel_id')) {
            schemaCapabilities.hasHotelId = false;
            const { hotel_id, ...rest } = notifPayload;
            await supabase.from('notifications').insert(rest);
          }
        }
      }
    } catch (cancelErr) {
      console.warn('Auto-cancel non-fatal error:', cancelErr);
    }

    return reservations.map((r) => (expiredIds.includes(r.id) ? { ...r, status: 'cancelled' } : r));
  }

  return reservations;
};

export const normalizeReservation = (r) => {
  if (!r) return r;

  const rawFinal = Number(r.final_total !== undefined ? r.final_total : r.total_amount || 0);
  const rawBase = Number(r.base_total !== undefined ? r.base_total : r.room_subtotal || 0);
  const rawTax = Number(r.tax_amount || 0);
  const rawDiscount = Number(r.discount_amount || 0);

  const isLegacyUsd = rawFinal > 0 && rawFinal < 2000;
  const mult = isLegacyUsd ? 4000 : 1;

  const baseTotal = Math.round(rawBase * mult);
  const taxAmount = Math.round(rawTax * mult);
  const discountAmount = Math.round(rawDiscount * mult);
  const storedFinalTotal = Math.round(rawFinal * mult);

  const extrasList = Array.isArray(r.extras)
    ? r.extras
    : Array.isArray(r.reservation_extras)
    ? r.reservation_extras
    : [];

  const extrasTotal = extrasList.reduce(
    (sum, item) => sum + (Number(item.subtotal !== undefined ? item.subtotal : (item.unit_price || 0) * (item.quantity || 1)) || 0),
    0
  );

  // Room total (base + IVA 19% - descuento), evitando doble conteo de extras
  const roomTotalWithTax = baseTotal > 0
    ? Math.max(0, baseTotal + taxAmount - discountAmount)
    : Math.max(0, storedFinalTotal - extrasTotal);

  const grandTotal = baseTotal > 0 ? roomTotalWithTax + extrasTotal : Math.max(storedFinalTotal, extrasTotal);

  const paymentsList = Array.isArray(r.payments) ? r.payments : [];
  const completedPayment = paymentsList.find((p) => p.status === 'completed');
  const isPaid = Boolean(completedPayment) || Boolean(r.is_paid);
  const paymentMethod = completedPayment?.payment_method || null;

  const arrivalMatch = r.special_requests?.match(/\[Llegada estimada:\s*([^\]]+)\]/i);
  const estimatedArrivalTime = arrivalMatch ? arrivalMatch[1].trim() : null;
  const cleanRequests = r.special_requests
    ? r.special_requests.replace(/\[Llegada estimada:[^\]]+\]\s*/gi, '').trim()
    : '';

  // Strip hashed_password if user was joined
  let safeUser = r.user || null;
  if (safeUser && safeUser.hashed_password !== undefined) {
    const { hashed_password, ...restUser } = safeUser;
    safeUser = restUser;
  }

  return {
    ...r,
    user: safeUser,
    final_total: storedFinalTotal,
    room_total_with_tax: roomTotalWithTax,
    extras_total: extrasTotal,
    grand_total: grandTotal,
    total_amount: grandTotal,
    base_total: baseTotal,
    room_subtotal: baseTotal,
    tax_amount: taxAmount,
    discount_amount: discountAmount,
    is_paid: isPaid,
    completed_payment: completedPayment || null,
    payment_method: paymentMethod,
    estimated_arrival_time: estimatedArrivalTime,
    clean_special_requests: cleanRequests,
    extras: extrasList,
  };
};

const SAFE_RESERVATION_SELECT =
  '*, room:rooms(*), user:users(id, email, first_name, last_name, phone, document_id, role, is_active), extras:reservation_extras(*, extra_service:extra_services(*)), payments:payments(*)';

export const reservationsApi = {
  /**
   * Strict availability & overlap check combining:
   * 1. Room status / active state
   * 2. Active reservations (pending, confirmed, checked_in)
   * 3. Room date blocks (maintenance, season, private_event)
   * 4. Optional Supabase RPC check_room_availability_v2 when deployed
   */
  checkRoomAvailability: async (roomId, checkInDate, checkOutDate, excludeReservationId = null) => {
    if (!roomId || !checkInDate || !checkOutDate) {
      return {
        available: false,
        reason: 'Debes seleccionar habitación y fechas válidas de entrada y salida.',
        conflictingReservations: [],
        conflictingBlocks: [],
      };
    }

    if (checkOutDate <= checkInDate) {
      return {
        available: false,
        reason: 'La fecha de salida debe ser posterior a la fecha de entrada.',
        conflictingReservations: [],
        conflictingBlocks: [],
      };
    }

    const hotelId = getActiveHotelId();
    const today = getLocalDateString();

    // 1. Check room state
    let roomQuery = supabase.from('rooms').select('*').eq('id', roomId);
    if (schemaCapabilities.hasHotelId) {
      roomQuery = roomQuery.eq('hotel_id', hotelId);
    }
    let { data: room, error: rErr } = await roomQuery.single();
    if (rErr && isMissingColumnError(rErr, 'hotel_id')) {
      schemaCapabilities.hasHotelId = false;
      ({ data: room, error: rErr } = await supabase.from('rooms').select('*').eq('id', roomId).single());
    }

    if (rErr || !room || room.is_active === false) {
      return {
        available: false,
        reason: 'La habitación no está disponible o fue desactivada.',
        conflictingReservations: [],
        conflictingBlocks: [],
      };
    }

    if (room.status === 'maintenance') {
      return {
        available: false,
        reason: `La Habitación ${room.room_number} se encuentra en Mantenimiento y no admite reservas en este momento.`,
        conflictingReservations: [],
        conflictingBlocks: [],
      };
    }

    if (checkInDate <= today && room.status === 'cleaning') {
      return {
        available: false,
        reason: `La Habitación ${room.room_number} está En Limpieza hoy. Selecciona una fecha posterior o elige otra habitación.`,
        conflictingReservations: [],
        conflictingBlocks: [],
      };
    }

    if (checkInDate <= today && room.status === 'occupied') {
      return {
        available: false,
        reason: `La Habitación ${room.room_number} se encuentra Ocupada actualmente para la fecha de hoy.`,
        conflictingReservations: [],
        conflictingBlocks: [],
      };
    }

    // 2. Check active reservations overlap (pending, confirmed, checked_in)
    let resQuery = supabase
      .from('reservations')
      .select('id, check_in_date, check_out_date, status, special_requests, created_at, user_id')
      .eq('room_id', roomId)
      .in('status', ['pending', 'confirmed', 'checked_in'])
      .lt('check_in_date', checkOutDate)
      .gt('check_out_date', checkInDate);

    if (schemaCapabilities.hasHotelId) {
      resQuery = resQuery.eq('hotel_id', hotelId);
    }

    let { data: overlappingRes, error: oErr } = await resQuery;
    if (oErr && isMissingColumnError(oErr, 'hotel_id')) {
      schemaCapabilities.hasHotelId = false;
      ({ data: overlappingRes, error: oErr } = await supabase
        .from('reservations')
        .select('id, check_in_date, check_out_date, status, special_requests, created_at, user_id')
        .eq('room_id', roomId)
        .in('status', ['pending', 'confirmed', 'checked_in'])
        .lt('check_in_date', checkOutDate)
        .gt('check_out_date', checkInDate));
    }
    if (oErr) throw oErr;

    // Auto-expire stale pending reservations before checking conflict
    const checkedRes = await autoCancelExpiredReservations(overlappingRes || []);
    const activeConflicts = checkedRes.filter(
      (r) =>
        ['pending', 'confirmed', 'checked_in'].includes(r.status) &&
        (!excludeReservationId || Number(r.id) !== Number(excludeReservationId))
    );

    if (activeConflicts.length > 0) {
      const c = activeConflicts[0];
      return {
        available: false,
        reason: `Las fechas seleccionadas se cruzan con otra reserva activa (#${c.id}: del ${c.check_in_date} al ${c.check_out_date}). Por favor elige otras fechas.`,
        conflictingReservations: activeConflicts,
        conflictingBlocks: [],
      };
    }

    // 3. Check room_blocks overlap (maintenance / season)
    let conflictingBlocks = [];
    if (schemaCapabilities.hasRoomBlocks) {
      let blkQuery = supabase
        .from('room_blocks')
        .select('id, start_date, end_date, block_type, reason')
        .eq('room_id', roomId)
        .eq('is_active', true)
        .lt('start_date', checkOutDate)
        .gt('end_date', checkInDate);

      if (schemaCapabilities.hasHotelId) {
        blkQuery = blkQuery.eq('hotel_id', hotelId);
      }

      let { data: blocks, error: blkErr } = await blkQuery;
      if (blkErr && isMissingColumnError(blkErr, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data: blocks, error: blkErr } = await supabase
          .from('room_blocks')
          .select('id, start_date, end_date, block_type, reason')
          .eq('room_id', roomId)
          .eq('is_active', true)
          .lt('start_date', checkOutDate)
          .gt('end_date', checkInDate));
      }
      if (blkErr && isMissingTableError(blkErr, 'room_blocks')) {
        schemaCapabilities.hasRoomBlocks = false;
      } else if (blocks && blocks.length > 0) {
        conflictingBlocks = blocks;
      }
    }

    if (conflictingBlocks.length > 0) {
      const b = conflictingBlocks[0];
      const reasonText = b.reason ? ` (${b.reason})` : '';
      return {
        available: false,
        reason: `La habitación está bloqueada del ${b.start_date} al ${b.end_date}${reasonText}. Selecciona otro rango de fechas.`,
        conflictingReservations: [],
        conflictingBlocks,
      };
    }

    // 4. Optional DB RPC double-check when SQL v2 is installed
    if (schemaCapabilities.hasRpcs) {
      try {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('check_room_availability_v2', {
          p_room_id: Number(roomId),
          p_check_in: checkInDate,
          p_check_out: checkOutDate,
          p_exclude_reservation_id: excludeReservationId ? Number(excludeReservationId) : null,
          p_hotel_id: hotelId,
        });
        if (rpcErr) {
          if (isMissingRpcError(rpcErr)) {
            schemaCapabilities.hasRpcs = false;
          }
        } else if (rpcData && rpcData.available === false) {
          return {
            available: false,
            reason: rpcData.reason || 'La habitación no está disponible en las fechas seleccionadas.',
            conflictingReservations: [],
            conflictingBlocks: [],
          };
        }
      } catch {
        // Non-fatal fallback
      }
    }

    return {
      available: true,
      reason: null,
      conflictingReservations: [],
      conflictingBlocks: [],
    };
  },

  /**
   * Fetches upcoming occupied / blocked date ranges for calendar hints in the UI
   */
  getRoomUnavailableRanges: async (roomId) => {
    if (!roomId) return { reservations: [], blocks: [] };
    const hotelId = getActiveHotelId();
    const today = getLocalDateString();

    let reservations = [];
    let blocks = [];

    try {
      let rQ = supabase
        .from('reservations')
        .select('id, check_in_date, check_out_date, status')
        .eq('room_id', roomId)
        .in('status', ['pending', 'confirmed', 'checked_in'])
        .gte('check_out_date', today)
        .order('check_in_date', { ascending: true });

      if (schemaCapabilities.hasHotelId) rQ = rQ.eq('hotel_id', hotelId);

      let { data: rData, error: rErr } = await rQ;
      if (rErr && isMissingColumnError(rErr, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data: rData } = await supabase
          .from('reservations')
          .select('id, check_in_date, check_out_date, status')
          .eq('room_id', roomId)
          .in('status', ['pending', 'confirmed', 'checked_in'])
          .gte('check_out_date', today)
          .order('check_in_date', { ascending: true }));
      }
      reservations = rData || [];
    } catch {
      reservations = [];
    }

    if (schemaCapabilities.hasRoomBlocks) {
      try {
        let bQ = supabase
          .from('room_blocks')
          .select('id, start_date, end_date, block_type, reason')
          .eq('room_id', roomId)
          .eq('is_active', true)
          .gte('end_date', today)
          .order('start_date', { ascending: true });

        if (schemaCapabilities.hasHotelId) bQ = bQ.eq('hotel_id', hotelId);

        let { data: bData, error: bErr } = await bQ;
        if (bErr && isMissingColumnError(bErr, 'hotel_id')) {
          schemaCapabilities.hasHotelId = false;
          ({ data: bData, error: bErr } = await supabase
            .from('room_blocks')
            .select('id, start_date, end_date, block_type, reason')
            .eq('room_id', roomId)
            .eq('is_active', true)
            .gte('end_date', today)
            .order('start_date', { ascending: true }));
        }
        if (bErr && isMissingTableError(bErr, 'room_blocks')) {
          schemaCapabilities.hasRoomBlocks = false;
        } else {
          blocks = bData || [];
        }
      } catch {
        blocks = [];
      }
    }

    return { reservations, blocks };
  },

  createReservation: async (data) => {
    try {
      const user = getCurrentUserFromStorage();
      if (!user) throw new Error('Debes iniciar sesión para realizar una reserva.');

      if (user.role === 'admin' || user.role === 'staff') {
        throw new Error(
          'Las cuentas de Administrador y Personal de Recepción no pueden reservar habitaciones. Inicie sesión como huésped para realizar una reserva.'
        );
      }

      const today = getLocalDateString();
      if (!data.check_in_date || !data.check_out_date) {
        throw new Error('Debes seleccionar fechas válidas de entrada y salida.');
      }
      if (data.check_in_date < today) {
        throw new Error('La fecha de entrada no puede ser anterior a hoy.');
      }
      if (data.check_out_date <= data.check_in_date) {
        throw new Error('La fecha de salida debe ser posterior a la fecha de entrada.');
      }

      const hotelId = getActiveHotelId();

      // Strict overlap & availability pre-check
      const availability = await reservationsApi.checkRoomAvailability(
        data.room_id,
        data.check_in_date,
        data.check_out_date
      );
      if (!availability.available) {
        throw new Error(availability.reason || 'La habitación no está disponible en esas fechas.');
      }

      // Fetch room details
      const { data: room, error: rErr } = await supabase
        .from('rooms')
        .select('*')
        .eq('id', data.room_id)
        .single();
      if (rErr || !room) throw new Error('Habitación no encontrada.');

      const checkIn = new Date(data.check_in_date);
      const checkOut = new Date(data.check_out_date);
      const diff = checkOut - checkIn;
      const nights = Math.max(1, Math.ceil(diff / (1000 * 60 * 60 * 24)));

      const price =
        Number(room.price_per_night) > 0 && Number(room.price_per_night) < 2000
          ? Number(room.price_per_night) * 4000
          : Number(room.price_per_night);

      const roomSubtotal = nights * price;
      const taxAmount = Math.round(roomSubtotal * 0.19);

      const selectedExtras = Array.isArray(data.selected_extras) ? data.selected_extras : [];
      const extrasTotal = selectedExtras.reduce((sum, item) => {
        const qty = Number(item.quantity) || 1;
        const uPrice = Number(item.price !== undefined ? item.price : item.unit_price) || 0;
        return sum + qty * uPrice;
      }, 0);

      const finalTotal = roomSubtotal + taxAmount + extrasTotal;

      let specialRequestsContent = data.special_requests || null;
      if (data.estimated_arrival_time) {
        specialRequestsContent = `[Llegada estimada: ${data.estimated_arrival_time}] ${specialRequestsContent || ''}`.trim();
      }

      const payload = {
        ...(schemaCapabilities.hasHotelId ? { hotel_id: hotelId } : {}),
        user_id: user.id,
        room_id: data.room_id,
        check_in_date: data.check_in_date,
        check_out_date: data.check_out_date,
        num_guests: data.num_guests || 1,
        status: 'pending',
        base_total: roomSubtotal,
        tax_amount: taxAmount,
        discount_amount: 0,
        final_total: finalTotal,
        special_requests: specialRequestsContent,
      };

      let { data: reservation, error } = await supabase
        .from('reservations')
        .insert(payload)
        .select('*, room:rooms(*), user:users(id, email, first_name, last_name, phone, document_id, role, is_active)')
        .single();

      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        const { hotel_id, ...rest } = payload;
        ({ data: reservation, error } = await supabase
          .from('reservations')
          .insert(rest)
          .select('*, room:rooms(*), user:users(id, email, first_name, last_name, phone, document_id, role, is_active)')
          .single());
      }

      if (error) {
        if (error.code === '23P01' || error.code === 'P0001') {
          throw new Error(error.message || 'La habitación ya está reservada o bloqueada en esas fechas.');
        }
        throw error;
      }

      let savedExtras = [];
      if (selectedExtras.length > 0) {
        const extraRows = selectedExtras.map((item) => {
          const qty = Number(item.quantity) || 1;
          const uPrice = Number(item.price !== undefined ? item.price : item.unit_price) || 0;
          return {
            reservation_id: reservation.id,
            extra_service_id: item.extra_service_id || item.id,
            quantity: qty,
            unit_price: uPrice,
            subtotal: qty * uPrice,
            notes: item.notes || 'Incluido al reservar',
          };
        });

        const { data: insertedEx, error: exErr } = await supabase
          .from('reservation_extras')
          .insert(extraRows)
          .select('*, extra_service:extra_services(*)');

        if (!exErr && insertedEx) {
          savedExtras = insertedEx;
        }
      }

      try {
        const notifPayload = {
          ...(schemaCapabilities.hasHotelId ? { hotel_id: hotelId } : {}),
          user_id: user.id,
          title: 'Reserva Registrada',
          message: `Tu reserva #${reservation.id} para la habitación ${room.room_number} fue creada exitosamente.`,
          type: 'info',
          is_read: false,
        };
        const { error: nErr } = await supabase.from('notifications').insert(notifPayload);
        if (nErr && isMissingColumnError(nErr, 'hotel_id')) {
          schemaCapabilities.hasHotelId = false;
          const { hotel_id, ...rest } = notifPayload;
          await supabase.from('notifications').insert(rest);
        }
      } catch (notifErr) {
        console.warn('Non-fatal notification insert error:', notifErr);
      }

      const normalized = normalizeReservation({
        ...reservation,
        extras: savedExtras,
      });

      return { success: true, data: normalized };
    } catch (err) {
      console.error('createReservation failed:', err);
      throw new Error(err.message || 'Error al procesar la reserva en la base de datos.');
    }
  },

  getMyReservations: async () => {
    try {
      const user = getCurrentUserFromStorage();
      if (!user) return { success: true, data: [] };

      const hotelId = getActiveHotelId();
      let query = supabase
        .from('reservations')
        .select(SAFE_RESERVATION_SELECT)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }

      let { data, error } = await query;
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await supabase
          .from('reservations')
          .select(SAFE_RESERVATION_SELECT)
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }));
      }
      if (error) throw error;
      const normalized = (data || []).map(normalizeReservation);
      const checked = await autoCancelExpiredReservations(normalized);
      return { success: true, data: checked };
    } catch (err) {
      console.warn('Supabase getMyReservations fallback to API:', err);
      const res = await api.get('/reservations/my');
      return {
        ...res,
        data: Array.isArray(res?.data) ? res.data.map(normalizeReservation) : res?.data,
      };
    }
  },

  getAllReservations: async (params = {}) => {
    requireClientRole(['staff', 'admin'], 'consultar el listado general de reservas');
    const hotelId = getActiveHotelId();

    try {
      const runQuery = async (withHotel) => {
        let query = supabase
          .from('reservations')
          .select(SAFE_RESERVATION_SELECT)
          .order('created_at', { ascending: false });

        if (withHotel && schemaCapabilities.hasHotelId) query = query.eq('hotel_id', hotelId);
        if (params.status) query = query.eq('status', params.status);
        if (params.room_id) query = query.eq('room_id', params.room_id);
        return query;
      };

      let { data, error } = await runQuery(true);
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await runQuery(false));
      }
      if (error) throw error;
      const normalized = (data || []).map(normalizeReservation);
      const checked = await autoCancelExpiredReservations(normalized);
      return { success: true, data: checked };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      const res = await api.get('/reservations/', { params });
      return {
        ...res,
        data: Array.isArray(res?.data) ? res.data.map(normalizeReservation) : res?.data,
      };
    }
  },

  getReservationById: async (id) => {
    const user = getCurrentUserFromStorage();
    if (!user) throw new Error('Debes iniciar sesión para ver esta reserva.');
    const hotelId = getActiveHotelId();

    try {
      let query = supabase
        .from('reservations')
        .select(SAFE_RESERVATION_SELECT)
        .eq('id', id);

      if (schemaCapabilities.hasHotelId) query = query.eq('hotel_id', hotelId);
      if (user.role === 'guest') query = query.eq('user_id', user.id);

      let { data, error } = await query.single();
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        let q2 = supabase.from('reservations').select(SAFE_RESERVATION_SELECT).eq('id', id);
        if (user.role === 'guest') q2 = q2.eq('user_id', user.id);
        ({ data, error } = await q2.single());
      }
      if (error) throw error;
      return { success: true, data: normalizeReservation(data) };
    } catch (err) {
      const res = await api.get(`/reservations/${id}`);
      return {
        ...res,
        data: normalizeReservation(res?.data),
      };
    }
  },

  updateReservation: async (id, data) => {
    const user = getCurrentUserFromStorage();
    if (!user) throw new Error('Debes iniciar sesión para actualizar una reserva.');

    try {
      const { data: existing, error: eErr } = await supabase
        .from('reservations')
        .select('*')
        .eq('id', id)
        .single();
      if (eErr || !existing) throw new Error('Reserva no encontrada.');

      if (user.role === 'guest' && Number(existing.user_id) !== Number(user.id)) {
        throw new Error('No tienes permisos para modificar la reserva de otro usuario.');
      }

      if (data.check_in_date || data.check_out_date || data.room_id) {
        const availability = await reservationsApi.checkRoomAvailability(
          data.room_id || existing.room_id,
          data.check_in_date || existing.check_in_date,
          data.check_out_date || existing.check_out_date,
          id
        );
        if (!availability.available) {
          throw new Error(availability.reason || 'Las nuevas fechas se cruzan con otra reserva o bloqueo.');
        }
      }

      const { data: res, error } = await supabase
        .from('reservations')
        .update(data)
        .eq('id', id)
        .select(SAFE_RESERVATION_SELECT)
        .single();
      if (error) throw error;
      return { success: true, data: normalizeReservation(res) };
    } catch (err) {
      if (err.message?.includes('permisos') || err.message?.includes('cruzan') || err.message?.includes('bloqueada')) {
        throw err;
      }
      return api.put(`/reservations/${id}`, data);
    }
  },

  cancelReservation: async (id) => {
    const user = getCurrentUserFromStorage();
    if (!user) throw new Error('Debes iniciar sesión para cancelar una reserva.');

    try {
      const { data: existing, error: eErr } = await supabase
        .from('reservations')
        .select('id, user_id, room_id, status')
        .eq('id', id)
        .single();
      if (eErr || !existing) throw new Error('Reserva no encontrada.');

      if (user.role === 'guest' && Number(existing.user_id) !== Number(user.id)) {
        throw new Error('No tienes permisos para cancelar la reserva de otro huésped.');
      }

      const { data, error } = await supabase
        .from('reservations')
        .update({ status: 'cancelled' })
        .eq('id', id)
        .select(SAFE_RESERVATION_SELECT)
        .single();
      if (error) throw error;

      // If room was marked 'reserved' and has no other active confirmed/checked_in reservations, revert to 'available'
      if (data?.room_id && data?.room?.status === 'reserved') {
        const { data: otherConfirmed } = await supabase
          .from('reservations')
          .select('id')
          .eq('room_id', data.room_id)
          .in('status', ['confirmed', 'checked_in'])
          .neq('id', id)
          .limit(1);

        if (!otherConfirmed || otherConfirmed.length === 0) {
          await supabase.from('rooms').update({ status: 'available' }).eq('id', data.room_id);
        }
      }

      return { success: true, data: normalizeReservation(data) };
    } catch (err) {
      if (err.message?.includes('permisos') || err.message?.includes('encontrada')) throw err;
      return api.patch(`/reservations/${id}/cancel`);
    }
  },

  checkIn: async (id) => {
    requireClientRole(['staff', 'admin'], 'registrar entrada (check-in)');
    try {
      const { data: res, error } = await supabase
        .from('reservations')
        .update({ status: 'checked_in', checked_in_at: new Date().toISOString() })
        .eq('id', id)
        .select(SAFE_RESERVATION_SELECT)
        .single();
      if (error) throw error;
      if (res.room_id) {
        await supabase.from('rooms').update({ status: 'occupied' }).eq('id', res.room_id);
      }
      return { success: true, data: normalizeReservation(res) };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      return api.patch(`/reservations/${id}/check-in`);
    }
  },

  checkOut: async (id) => {
    const staffUser = requireClientRole(['staff', 'admin'], 'registrar salida (check-out)');
    const hotelId = getActiveHotelId();

    try {
      // Verify payment is completed before allowing check-out
      const { data: existingRes, error: exErr } = await supabase
        .from('reservations')
        .select('id, status, payments:payments(id, status)')
        .eq('id', id)
        .single();
      if (exErr || !existingRes) throw new Error('Reserva no encontrada.');
      const hasPaid = (existingRes.payments || []).some((p) => p.status === 'completed');
      if (!hasPaid) {
        throw new Error('Debe registrar el pago en recepción antes de completar el Check-out.');
      }

      const { data: res, error } = await supabase
        .from('reservations')
        .update({ status: 'checked_out', checked_out_at: new Date().toISOString() })
        .eq('id', id)
        .select(SAFE_RESERVATION_SELECT)
        .single();
      if (error) throw error;

      // Al hacer check-out, la habitación pasa a 'cleaning' (En limpieza) para su alistamiento
      if (res.room_id) {
        await supabase.from('rooms').update({ status: 'cleaning' }).eq('id', res.room_id);
      }

      const normalized = normalizeReservation(res);

      // Registrar en checkout_records para Lista de Pagados / Conteo de Caja
      try {
        const checkoutPayload = {
          ...(schemaCapabilities.hasHotelId ? { hotel_id: hotelId } : {}),
          ...(schemaCapabilities.hasCountingStatus ? { counting_status: 'pending' } : {}),
          reservation_id: res.id,
          staff_id: staffUser?.id || null,
          room_id: res.room_id,
          total_charged: normalized.grand_total || res.final_total || 0,
          damage_charges: 0,
          room_condition_notes: 'Check-out completado en recepción con pago verificado.',
        };
        let { error: cErr } = await supabase.from('checkout_records').insert(checkoutPayload);
        if (cErr && (isMissingColumnError(cErr, 'hotel_id') || isMissingColumnError(cErr, 'counting_status'))) {
          if (isMissingColumnError(cErr, 'hotel_id')) schemaCapabilities.hasHotelId = false;
          if (isMissingColumnError(cErr, 'counting_status')) schemaCapabilities.hasCountingStatus = false;
          const { hotel_id, counting_status, ...fallbackPayload } = checkoutPayload;
          await supabase.from('checkout_records').insert(fallbackPayload);
        }
      } catch (cErr) {
        console.warn('Checkout record creation warning:', cErr);
      }

      try {
        if (res.user_id) {
          const notifPayload = {
            ...(schemaCapabilities.hasHotelId ? { hotel_id: hotelId } : {}),
            user_id: res.user_id,
            title: 'Check-out Realizado',
            message: `Has completado tu salida de la Habitación ${res.room?.room_number || ''}. ¡Muchas gracias por alojarte con nosotros!`,
            type: 'info',
            is_read: false,
          };
          const { error: nErr } = await supabase.from('notifications').insert(notifPayload);
          if (nErr && isMissingColumnError(nErr, 'hotel_id')) {
            schemaCapabilities.hasHotelId = false;
            const { hotel_id, ...rest } = notifPayload;
            await supabase.from('notifications').insert(rest);
          }
        }
      } catch (nErr) {
        console.warn('Notification insert error:', nErr);
      }

      return { success: true, data: normalized };
    } catch (err) {
      if (err.message?.includes('permisos') || err.message?.includes('pago') || err.message?.includes('encontrada')) {
        throw err;
      }
      return api.patch(`/reservations/${id}/check-out`);
    }
  },

  updateArrivalTime: async (id, timeStr) => {
    const user = getCurrentUserFromStorage();
    if (!user) throw new Error('Debes iniciar sesión para registrar tu hora de llegada.');

    try {
      const { data: existing, error: eErr } = await supabase
        .from('reservations')
        .select('user_id, special_requests')
        .eq('id', id)
        .single();
      if (eErr) throw eErr;

      if (user.role === 'guest' && Number(existing.user_id) !== Number(user.id)) {
        throw new Error('No tienes permisos para modificar esta reserva.');
      }

      const existingMatch = existing?.special_requests?.match(/\[Llegada estimada:\s*([^\]]+)\]/i);
      if (existingMatch && existingMatch[1] && existingMatch[1].trim()) {
        throw new Error(
          'La hora estimada de llegada ya fue registrada para esta reserva y es de carácter definitivo.'
        );
      }

      const baseRequests = (existing?.special_requests || '')
        .replace(/\[Llegada estimada:[^\]]+\]\s*/gi, '')
        .trim();

      const newSpecialRequests = `[Llegada estimada: ${timeStr}] ${baseRequests}`.trim();

      const { data: updated, error: uErr } = await supabase
        .from('reservations')
        .update({ special_requests: newSpecialRequests })
        .eq('id', id)
        .select(SAFE_RESERVATION_SELECT)
        .single();
      if (uErr) throw uErr;

      return { success: true, data: normalizeReservation(updated) };
    } catch (err) {
      console.warn('updateArrivalTime error:', err);
      throw err;
    }
  },

  confirmReservation: async (id) => {
    const user = getCurrentUserFromStorage();
    if (!user) throw new Error('Debes iniciar sesión para confirmar una reserva.');

    try {
      const { data: existing, error: eErr } = await supabase
        .from('reservations')
        .select('*, room:rooms(*)')
        .eq('id', id)
        .single();
      if (eErr || !existing) throw new Error('Reserva no encontrada.');

      if (user.role === 'guest' && Number(existing.user_id) !== Number(user.id)) {
        throw new Error('No tienes permisos para confirmar la reserva de otro usuario.');
      }

      if (existing.status === 'cancelled') {
        throw new Error('Esta reserva ya fue cancelada y no puede confirmarse.');
      }

      // Strict overlap & block check excluding this reservation itself
      const availability = await reservationsApi.checkRoomAvailability(
        existing.room_id,
        existing.check_in_date,
        existing.check_out_date,
        existing.id
      );
      if (!availability.available) {
        throw new Error(
          availability.reason ||
            'No se puede confirmar esta reserva porque las fechas se cruzan con otra reserva o bloqueo activo.'
        );
      }

      const { data, error } = await supabase
        .from('reservations')
        .update({ status: 'confirmed' })
        .eq('id', id)
        .select(SAFE_RESERVATION_SELECT)
        .single();

      if (error) {
        if (error.code === '23P01' || error.code === 'P0001') {
          throw new Error(error.message || 'No se puede confirmar: conflicto de fechas en esta habitación.');
        }
        throw error;
      }

      // Reflect 'reserved' status on room when currently 'available'
      if (data?.room_id && data?.room?.status === 'available') {
        await supabase.from('rooms').update({ status: 'reserved' }).eq('id', data.room_id);
      }

      return { success: true, data: normalizeReservation(data) };
    } catch (err) {
      if (
        err.message?.includes('permisos') ||
        err.message?.includes('cruzan') ||
        err.message?.includes('bloqueada') ||
        err.message?.includes('conflicto') ||
        err.message?.includes('cancelada') ||
        err.message?.includes('disponible')
      ) {
        throw err;
      }
      return api.patch(`/reservations/${id}/confirm`);
    }
  },
};
