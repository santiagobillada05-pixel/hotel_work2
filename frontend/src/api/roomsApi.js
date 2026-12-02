import { supabase } from '../lib/supabaseClient';
import api from './client';
import { getRoomStatusMeta } from '../lib/roomStatus';
import {
  getActiveHotelId,
  isMissingColumnError,
  isMissingTableError,
  requireClientRole,
  schemaCapabilities,
} from '../lib/tenant';

const getTodayLocal = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const normalizeRoom = (r, options = {}) => {
  if (!r) return r;
  let amenities = [];
  if (Array.isArray(r.amenities)) {
    amenities = r.amenities;
  } else if (typeof r.amenities === 'string') {
    try {
      const p = JSON.parse(r.amenities);
      amenities = Array.isArray(p) ? p : [p];
    } catch {
      amenities = r.amenities.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }

  let imageUrls = [];
  if (Array.isArray(r.image_urls)) {
    imageUrls = r.image_urls;
  } else if (typeof r.image_urls === 'string') {
    try {
      const p = JSON.parse(r.image_urls);
      imageUrls = Array.isArray(p) ? p : [p];
    } catch {
      imageUrls = [r.image_urls];
    }
  } else if (r.image_url) {
    imageUrls = [r.image_url];
  }

  const statusMeta = getRoomStatusMeta(r.status);
  const activeFlag = r.is_active === undefined || Boolean(r.is_active);
  const defaultBookable =
    activeFlag && (r.status === 'available' || r.status === 'reserved');

  const isBookable =
    options.availableForSearchedDates !== undefined
      ? Boolean(options.availableForSearchedDates) && activeFlag && r.status !== 'maintenance'
      : r.is_room_bookable !== undefined
      ? Boolean(r.is_room_bookable)
      : defaultBookable;

  return {
    ...r,
    amenities,
    image_urls: imageUrls,
    image_url: imageUrls[0] || r.image_url || '',
    status_meta: statusMeta,
    guest_status_label: statusMeta.label,
    is_room_bookable: isBookable,
    available_for_searched_dates: Boolean(options.availableForSearchedDates),
  };
};

export const roomsApi = {
  getAvailableRooms: async (params = {}) => {
    const hotelId = getActiveHotelId();
    const today = getTodayLocal();

    const fetchRoomsQuery = async (withHotel) => {
      let query = supabase
        .from('rooms')
        .select('*')
        .eq('is_active', true)
        .neq('status', 'maintenance');

      if (withHotel && schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }
      if (params.room_type) query = query.eq('room_type', params.room_type);
      if (params.max_price) query = query.lte('price_per_night', params.max_price);
      if (params.capacity) query = query.gte('capacity', params.capacity);

      return query.order('room_number');
    };

    try {
      let { data: rooms, error } = await fetchRoomsQuery(true);
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data: rooms, error } = await fetchRoomsQuery(false));
      }
      if (error) throw error;

      if (params.check_in && params.check_out) {
        if (params.check_out <= params.check_in) {
          return { success: true, data: [] };
        }

        // 1. Overlapping active reservations (pending, confirmed, checked_in)
        let resQuery = supabase
          .from('reservations')
          .select('room_id, status, check_in_date, check_out_date, created_at')
          .in('status', ['pending', 'confirmed', 'checked_in'])
          .lt('check_in_date', params.check_out)
          .gt('check_out_date', params.check_in);

        if (schemaCapabilities.hasHotelId) {
          resQuery = resQuery.eq('hotel_id', hotelId);
        }

        let { data: booked, error: bErr } = await resQuery;
        if (bErr && isMissingColumnError(bErr, 'hotel_id')) {
          schemaCapabilities.hasHotelId = false;
          ({ data: booked } = await supabase
            .from('reservations')
            .select('room_id, status, check_in_date, check_out_date, created_at')
            .in('status', ['pending', 'confirmed', 'checked_in'])
            .lt('check_in_date', params.check_out)
            .gt('check_out_date', params.check_in));
        }

        const bookedIds = new Set((booked || []).map((r) => r.room_id));

        // 2. Overlapping room_blocks (maintenance / season)
        const blockedIds = new Set();
        if (schemaCapabilities.hasRoomBlocks) {
          let blkQuery = supabase
            .from('room_blocks')
            .select('room_id')
            .eq('is_active', true)
            .lt('start_date', params.check_out)
            .gt('end_date', params.check_in);

          if (schemaCapabilities.hasHotelId) {
            blkQuery = blkQuery.eq('hotel_id', hotelId);
          }

          let { data: blocks, error: blkErr } = await blkQuery;
          if (blkErr && isMissingColumnError(blkErr, 'hotel_id')) {
            schemaCapabilities.hasHotelId = false;
            ({ data: blocks, error: blkErr } = await supabase
              .from('room_blocks')
              .select('room_id')
              .eq('is_active', true)
              .lt('start_date', params.check_out)
              .gt('end_date', params.check_in));
          }
          if (blkErr && isMissingTableError(blkErr, 'room_blocks')) {
            schemaCapabilities.hasRoomBlocks = false;
          } else if (blocks) {
            blocks.forEach((b) => blockedIds.add(b.room_id));
          }
        }

        const isSameDaySearch = params.check_in <= today;
        const filtered = (rooms || []).filter((r) => {
          if (bookedIds.has(r.id) || blockedIds.has(r.id)) return false;
          if (r.status === 'maintenance') return false;
          if (isSameDaySearch && (r.status === 'occupied' || r.status === 'cleaning')) {
            return false;
          }
          return true;
        });

        return {
          success: true,
          data: filtered.map((r) => normalizeRoom(r, { availableForSearchedDates: true })),
        };
      }

      return { success: true, data: (rooms || []).map((r) => normalizeRoom(r)) };
    } catch (err) {
      console.warn('Supabase rooms fallback to API:', err);
      const res = await api.get('/rooms/available', { params });
      return {
        ...res,
        data: Array.isArray(res?.data) ? res.data.map((r) => normalizeRoom(r)) : res?.data,
      };
    }
  },

  getAllRooms: async (params = {}) => {
    const hotelId = getActiveHotelId();
    const runQuery = async (withHotel) => {
      let query = supabase.from('rooms').select('*');
      if (withHotel && schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }
      if (!params.include_inactive) {
        query = query.eq('is_active', true);
      }
      return query.order('room_number');
    };

    try {
      let { data, error } = await runQuery(true);
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await runQuery(false));
      }
      if (error) throw error;
      return { success: true, data: (data || []).map((r) => normalizeRoom(r)) };
    } catch (err) {
      const res = await api.get('/rooms/', { params });
      return {
        ...res,
        data: Array.isArray(res?.data) ? res.data.map((r) => normalizeRoom(r)) : res?.data,
      };
    }
  },

  getRoomById: async (id) => {
    const hotelId = getActiveHotelId();
    try {
      let query = supabase.from('rooms').select('*').eq('id', id);
      if (schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }
      let { data, error } = await query.single();
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await supabase.from('rooms').select('*').eq('id', id).single());
      }
      if (error) throw error;
      return { success: true, data: normalizeRoom(data) };
    } catch (err) {
      const res = await api.get(`/rooms/${id}`);
      return {
        ...res,
        data: normalizeRoom(res?.data),
      };
    }
  },

  createRoom: async (roomData) => {
    requireClientRole(['admin'], 'crear habitaciones');
    const hotelId = getActiveHotelId();

    const payload = {
      ...roomData,
      ...(schemaCapabilities.hasHotelId ? { hotel_id: hotelId } : {}),
      image_url: Array.isArray(roomData.image_urls) ? roomData.image_urls[0] || '' : roomData.image_url || '',
    };

    try {
      let { data, error } = await supabase.from('rooms').insert(payload).select().single();
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        const { hotel_id, ...rest } = payload;
        ({ data, error } = await supabase.from('rooms').insert(rest).select().single());
      }
      if (error) {
        if (error.code === '23505') {
          throw new Error(`Ya existe una habitación con el número ${roomData.room_number}.`);
        }
        throw error;
      }
      return { success: true, data: normalizeRoom(data) };
    } catch (err) {
      if (err.message?.includes('Ya existe') || err.message?.includes('permisos')) throw err;
      return api.post('/rooms/', roomData);
    }
  },

  updateRoom: async (id, roomData) => {
    requireClientRole(['admin'], 'modificar habitaciones o tarifas');
    const hotelId = getActiveHotelId();

    const payload = {
      ...roomData,
      ...(Array.isArray(roomData.image_urls) && roomData.image_urls.length > 0
        ? { image_url: roomData.image_urls[0] }
        : {}),
    };

    try {
      let query = supabase.from('rooms').update(payload).eq('id', id);
      if (schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }
      let { data, error } = await query.select().single();
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await supabase.from('rooms').update(payload).eq('id', id).select().single());
      }
      if (error) throw error;
      return { success: true, data: normalizeRoom(data) };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      return api.put(`/rooms/${id}`, roomData);
    }
  },

  updateRoomStatus: async (id, status) => {
    requireClientRole(['admin', 'staff'], 'cambiar el estado operativo de una habitación');
    const hotelId = getActiveHotelId();

    const allowed = ['available', 'reserved', 'occupied', 'cleaning', 'maintenance'];
    if (!allowed.includes(status)) {
      throw new Error(`Estado operativo inválido: ${status}`);
    }

    try {
      let query = supabase.from('rooms').update({ status }).eq('id', id);
      if (schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }
      let { data, error } = await query.select().single();
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await supabase.from('rooms').update({ status }).eq('id', id).select().single());
      }
      if (error) throw error;
      return { success: true, data: normalizeRoom(data) };
    } catch (err) {
      if (err.message?.includes('permisos') || err.message?.includes('inválido')) throw err;
      return api.patch(`/rooms/${id}/status`, { status });
    }
  },

  deleteRoom: async (id) => {
    requireClientRole(['admin'], 'desactivar habitaciones');
    const hotelId = getActiveHotelId();

    try {
      // Soft-delete to preserve historical reservations & receipts
      let query = supabase.from('rooms').update({ is_active: false }).eq('id', id);
      if (schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }
      let { error } = await query;
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ error } = await supabase.from('rooms').update({ is_active: false }).eq('id', id));
      }
      if (error) throw error;
      return { success: true };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      return api.delete(`/rooms/${id}`);
    }
  },
};
