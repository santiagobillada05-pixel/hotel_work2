import { supabase } from '../lib/supabaseClient';
import {
  getActiveHotelId,
  isMissingColumnError,
  isMissingTableError,
  requireClientRole,
  schemaCapabilities,
} from '../lib/tenant';

export const roomBlocksApi = {
  getRoomBlocks: async ({ roomId = null, activeOnly = true } = {}) => {
    if (!schemaCapabilities.hasRoomBlocks) {
      return { success: true, data: [], tableMissing: true };
    }

    const hotelId = getActiveHotelId();

    const runQuery = async (withHotel) => {
      let query = supabase
        .from('room_blocks')
        .select('*, room:rooms(id, room_number, room_type, floor)')
        .order('start_date', { ascending: true });

      if (withHotel && schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }
      if (roomId) {
        query = query.eq('room_id', roomId);
      }
      if (activeOnly) {
        query = query.eq('is_active', true);
      }
      return query;
    };

    try {
      let { data, error } = await runQuery(true);
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await runQuery(false));
      }
      if (error) {
        if (isMissingTableError(error, 'room_blocks')) {
          schemaCapabilities.hasRoomBlocks = false;
          return { success: true, data: [], tableMissing: true };
        }
        throw error;
      }
      return { success: true, data: data || [] };
    } catch (err) {
      console.warn('roomBlocksApi.getRoomBlocks:', err);
      return { success: true, data: [], tableMissing: !schemaCapabilities.hasRoomBlocks };
    }
  },

  getBlocksForRoom: async (roomId) => {
    return roomBlocksApi.getRoomBlocks({ roomId, activeOnly: true });
  },

  createRoomBlock: async ({
    room_id,
    start_date,
    end_date,
    block_type = 'maintenance',
    reason = '',
    apply_to_all = false,
  }) => {
    const actor = requireClientRole(['admin', 'staff'], 'bloquear fechas de habitaciones');

    if (!start_date || !end_date) {
      throw new Error('Debes indicar la fecha de inicio y la fecha de fin del bloqueo.');
    }
    if (end_date <= start_date) {
      throw new Error('La fecha de fin del bloqueo debe ser posterior a la fecha de inicio.');
    }

    const hotelId = getActiveHotelId();
    let targetRoomIds = [];

    if (apply_to_all) {
      let roomQ = supabase.from('rooms').select('id, room_number').eq('is_active', true);
      if (schemaCapabilities.hasHotelId) {
        roomQ = roomQ.eq('hotel_id', hotelId);
      }
      let { data: allRooms, error: rErr } = await roomQ;
      if (rErr && isMissingColumnError(rErr, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data: allRooms, error: rErr } = await supabase
          .from('rooms')
          .select('id, room_number')
          .eq('is_active', true));
      }
      if (rErr) throw rErr;
      targetRoomIds = (allRooms || []).map((r) => Number(r.id));
    } else {
      if (!room_id) throw new Error('Selecciona una habitación para bloquear.');
      targetRoomIds = [Number(room_id)];
    }

    if (targetRoomIds.length === 0) {
      throw new Error('No hay habitaciones activas para aplicar el bloqueo.');
    }

    // Check against active reservations before blocking
    let conflictQ = supabase
      .from('reservations')
      .select('id, room_id, check_in_date, check_out_date, status, room:rooms(room_number)')
      .in('room_id', targetRoomIds)
      .in('status', ['pending', 'confirmed', 'checked_in'])
      .lt('check_in_date', end_date)
      .gt('check_out_date', start_date);

    if (schemaCapabilities.hasHotelId) {
      conflictQ = conflictQ.eq('hotel_id', hotelId);
    }

    let { data: conflicts, error: cErr } = await conflictQ;
    if (cErr && isMissingColumnError(cErr, 'hotel_id')) {
      schemaCapabilities.hasHotelId = false;
      ({ data: conflicts, error: cErr } = await supabase
        .from('reservations')
        .select('id, room_id, check_in_date, check_out_date, status, room:rooms(room_number)')
        .in('room_id', targetRoomIds)
        .in('status', ['pending', 'confirmed', 'checked_in'])
        .lt('check_in_date', end_date)
        .gt('check_out_date', start_date));
    }
    if (cErr) throw cErr;

    if (conflicts && conflicts.length > 0) {
      const first = conflicts[0];
      const roomLabel = first.room?.room_number ? `Hab. ${first.room.room_number}` : `#${first.room_id}`;
      throw new Error(
        `No se puede bloquear esas fechas: ${roomLabel} tiene una reserva activa (#${first.id}, ${first.check_in_date} al ${first.check_out_date}). Cancela o reubica la reserva primero.`
      );
    }

    const baseRows = targetRoomIds.map((rid) => ({
      ...(schemaCapabilities.hasHotelId ? { hotel_id: hotelId } : {}),
      room_id: rid,
      start_date,
      end_date,
      block_type,
      reason: (reason || '').trim() || null,
      created_by: actor.id,
      is_active: true,
    }));

    let { data, error } = await supabase
      .from('room_blocks')
      .insert(baseRows)
      .select('*, room:rooms(id, room_number, room_type, floor)');

    if (error && isMissingColumnError(error, 'hotel_id')) {
      schemaCapabilities.hasHotelId = false;
      const fallbackRows = baseRows.map(({ hotel_id, ...rest }) => rest);
      ({ data, error } = await supabase
        .from('room_blocks')
        .insert(fallbackRows)
        .select('*, room:rooms(id, room_number, room_type, floor)'));
    }

    if (error) {
      if (isMissingTableError(error, 'room_blocks')) {
        schemaCapabilities.hasRoomBlocks = false;
        throw new Error(
          'La tabla room_blocks aún no existe en Supabase. Ejecuta el script SQL de migración en Supabase Dashboard > SQL Editor para habilitar los bloqueos por fechas.'
        );
      }
      throw error;
    }

    return { success: true, data: data || [] };
  },

  deleteRoomBlock: async (blockId) => {
    requireClientRole(['admin', 'staff'], 'desbloquear fechas de habitaciones');

    const hotelId = getActiveHotelId();
    let query = supabase
      .from('room_blocks')
      .update({ is_active: false })
      .eq('id', blockId);

    if (schemaCapabilities.hasHotelId) {
      query = query.eq('hotel_id', hotelId);
    }

    let { error } = await query;
    if (error && isMissingColumnError(error, 'hotel_id')) {
      schemaCapabilities.hasHotelId = false;
      ({ error } = await supabase
        .from('room_blocks')
        .update({ is_active: false })
        .eq('id', blockId));
    }

    if (error) throw error;
    return { success: true };
  },
};
