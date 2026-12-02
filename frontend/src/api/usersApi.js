import { supabase } from '../lib/supabaseClient';
import bcrypt from 'bcryptjs';
import api from './client';
import {
  getActiveHotelId,
  isMissingColumnError,
  requireClientRole,
  schemaCapabilities,
} from '../lib/tenant';

const SAFE_USER_COLS = 'id, email, first_name, last_name, phone, document_id, role, is_active, created_at, updated_at';

export const usersApi = {
  getUsers: async (params = {}) => {
    requireClientRole(['admin'], 'consultar los usuarios del sistema');
    const hotelId = getActiveHotelId();

    const runQuery = async (withHotel) => {
      const cols = withHotel && schemaCapabilities.hasHotelId ? `${SAFE_USER_COLS}, hotel_id` : SAFE_USER_COLS;
      let query = supabase.from('users').select(cols).order('id');
      if (withHotel && schemaCapabilities.hasHotelId) query = query.eq('hotel_id', hotelId);
      if (params.role) query = query.eq('role', params.role);
      return query;
    };

    try {
      let { data, error } = await runQuery(true);
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await runQuery(false));
      }
      if (error) throw error;

      let list = data || [];
      if (params.search) {
        const term = params.search.toLowerCase().trim();
        list = list.filter(
          (u) =>
            u.email?.toLowerCase().includes(term) ||
            `${u.first_name || ''} ${u.last_name || ''}`.toLowerCase().includes(term) ||
            u.document_id?.toLowerCase().includes(term)
        );
      }

      return { success: true, data: list };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      return api.get('/users/', { params });
    }
  },

  getUserById: async (id) => {
    requireClientRole(['admin', 'staff'], 'consultar ficha de usuario');
    const hotelId = getActiveHotelId();
    try {
      let query = supabase.from('users').select(SAFE_USER_COLS).eq('id', id);
      if (schemaCapabilities.hasHotelId) query = query.eq('hotel_id', hotelId);
      let { data, error } = await query.single();
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data, error } = await supabase.from('users').select(SAFE_USER_COLS).eq('id', id).single());
      }
      if (error) throw error;
      return { success: true, data };
    } catch (err) {
      if (err.message?.includes('permisos')) throw err;
      return api.get(`/users/${id}`);
    }
  },

  updateUser: async (id, data) => {
    const actor = requireClientRole(['admin'], 'modificar cuentas de usuarios');
    const hotelId = getActiveHotelId();

    if (Number(id) === Number(actor.id) && data.is_active === false) {
      throw new Error('No puedes desactivar tu propia cuenta de administrador.');
    }

    try {
      const payload = { ...data };
      // Prevent changing hotel_id arbitrarily from client
      delete payload.hotel_id;

      if (payload.password) {
        payload.hashed_password = bcrypt.hashSync(payload.password, 10);
        delete payload.password;
      }

      let query = supabase.from('users').update(payload).eq('id', id);
      if (schemaCapabilities.hasHotelId) query = query.eq('hotel_id', hotelId);
      let { data: user, error } = await query.select(SAFE_USER_COLS).single();
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data: user, error } = await supabase
          .from('users')
          .update(payload)
          .eq('id', id)
          .select(SAFE_USER_COLS)
          .single());
      }
      if (error) throw error;
      return { success: true, data: user };
    } catch (err) {
      if (err.message?.includes('permisos') || err.message?.includes('propia cuenta')) throw err;
      return api.patch(`/users/${id}`, data);
    }
  },

  createStaff: async (data) => {
    requireClientRole(['admin'], 'registrar empleados de recepción');
    const hotelId = getActiveHotelId();

    try {
      const password = data.password || 'HotelWork2025!';
      const hashed_password = bcrypt.hashSync(password, 10);
      const payload = {
        ...(schemaCapabilities.hasHotelId ? { hotel_id: hotelId } : {}),
        email: data.email.toLowerCase().trim(),
        hashed_password,
        first_name: data.first_name,
        last_name: data.last_name,
        phone: data.phone || null,
        document_id: data.document_id || null,
        role: 'staff',
        is_active: true,
      };
      let { data: user, error } = await supabase
        .from('users')
        .insert(payload)
        .select(SAFE_USER_COLS)
        .single();
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        const { hotel_id, ...rest } = payload;
        ({ data: user, error } = await supabase
          .from('users')
          .insert(rest)
          .select(SAFE_USER_COLS)
          .single());
      }
      if (error) {
        if (error.code === '23505') {
          throw new Error('Ya existe un usuario registrado con ese correo electrónico.');
        }
        throw error;
      }
      return { success: true, data: user };
    } catch (err) {
      if (err.message?.includes('permisos') || err.message?.includes('Ya existe')) throw err;
      return api.post('/users/staff', data);
    }
  },

  deleteUser: async (id) => {
    const actor = requireClientRole(['admin'], 'eliminar usuarios');
    if (Number(id) === Number(actor.id)) {
      throw new Error('No puedes eliminar tu propia cuenta de administrador.');
    }
    const hotelId = getActiveHotelId();
    try {
      let query = supabase.from('users').delete().eq('id', id);
      if (schemaCapabilities.hasHotelId) query = query.eq('hotel_id', hotelId);
      let { error } = await query;
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ error } = await supabase.from('users').delete().eq('id', id));
      }
      if (error) throw error;
      return { success: true };
    } catch (err) {
      if (err.message?.includes('permisos') || err.message?.includes('propia cuenta')) throw err;
      return api.delete(`/users/${id}`);
    }
  },
};
