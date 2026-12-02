import { supabase } from '../lib/supabaseClient';
import bcrypt from 'bcryptjs';
import api from './client';
import {
  getActiveHotelId,
  isMissingColumnError,
  isMissingRpcError,
  schemaCapabilities,
} from '../lib/tenant';

const SAFE_USER_COLS = 'id, email, first_name, last_name, phone, document_id, role, is_active, created_at, updated_at';

export const authApi = {
  login: async (email, password) => {
    try {
      const cleanEmail = (email || '').trim().toLowerCase();
      const hotelId = getActiveHotelId();

      // 1. Prefer server-side RPC login if SQL v2 is installed (avoids exposing password hash)
      if (schemaCapabilities.hasRpcs) {
        try {
          const { data: rpcUser, error: rpcErr } = await supabase.rpc('verify_hotel_login', {
            p_email: cleanEmail,
            p_password: password,
            p_hotel_id: hotelId,
          });
          if (rpcErr) {
            if (isMissingRpcError(rpcErr)) {
              schemaCapabilities.hasRpcs = false;
            } else if (rpcErr.message) {
              throw new Error(rpcErr.message);
            }
          } else if (rpcUser) {
            const token = 'sb_token_' + btoa(unescape(encodeURIComponent(JSON.stringify(rpcUser))));
            return {
              success: true,
              data: {
                access_token: token,
                user: rpcUser,
              },
            };
          }
        } catch (rpcFlowErr) {
          if (
            rpcFlowErr.message?.includes('Credenciales') ||
            rpcFlowErr.message?.includes('Contraseña') ||
            rpcFlowErr.message?.includes('inactiva')
          ) {
            throw rpcFlowErr;
          }
        }
      }

      // 2. Fallback direct query (pre-RPC migration)
      let query = supabase.from('users').select('*').eq('email', cleanEmail);
      if (schemaCapabilities.hasHotelId) {
        query = query.eq('hotel_id', hotelId);
      }
      let { data: user, error } = await query.single();
      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        ({ data: user, error } = await supabase
          .from('users')
          .select('*')
          .eq('email', cleanEmail)
          .single());
      }

      if (error || !user) {
        throw new Error('Credenciales inválidas. Por favor verifica tu correo y contraseña.');
      }

      if (!user.is_active) {
        throw new Error('Tu cuenta está inactiva. Contacta al administrador.');
      }

      const isValid = bcrypt.compareSync(password, user.hashed_password);
      if (!isValid) {
        throw new Error('Contraseña incorrecta. Por favor intenta de nuevo.');
      }

      const { hashed_password, ...safeUser } = user;
      const token = 'sb_token_' + btoa(unescape(encodeURIComponent(JSON.stringify(safeUser))));

      return {
        success: true,
        data: {
          access_token: token,
          user: safeUser,
        },
      };
    } catch (err) {
      if (
        err.message &&
        (err.message.includes('Credenciales') ||
          err.message.includes('Contraseña') ||
          err.message.includes('inactiva'))
      ) {
        throw err;
      }
      try {
        return await api.post('/auth/login', { email, password });
      } catch {
        throw err;
      }
    }
  },

  register: async (userData) => {
    try {
      const cleanEmail = (userData.email || '').trim().toLowerCase();
      const hashedPassword = bcrypt.hashSync(userData.password, 10);
      const hotelId = getActiveHotelId();

      // Public registration ALWAYS creates a 'guest' role (prevents privilege escalation)
      const payload = {
        ...(schemaCapabilities.hasHotelId ? { hotel_id: hotelId } : {}),
        email: cleanEmail,
        hashed_password: hashedPassword,
        first_name: userData.first_name || '',
        last_name: userData.last_name || '',
        phone: userData.phone || null,
        document_id: userData.document_id || null,
        role: 'guest',
        is_active: true,
      };

      let { data: newUser, error } = await supabase
        .from('users')
        .insert(payload)
        .select(SAFE_USER_COLS + (schemaCapabilities.hasHotelId ? ', hotel_id' : ''))
        .single();

      if (error && isMissingColumnError(error, 'hotel_id')) {
        schemaCapabilities.hasHotelId = false;
        const { hotel_id, ...rest } = payload;
        ({ data: newUser, error } = await supabase
          .from('users')
          .insert(rest)
          .select(SAFE_USER_COLS)
          .single());
      }

      if (error) {
        if (error.code === '23505') {
          throw new Error('Ya existe una cuenta registrada con este correo electrónico.');
        }
        throw error;
      }

      const { hashed_password, ...safeUser } = newUser;
      return { success: true, data: safeUser };
    } catch (err) {
      if (err.message && err.message.includes('Ya existe')) throw err;
      try {
        return await api.post('/auth/register', userData);
      } catch {
        throw err;
      }
    }
  },

  getProfile: async () => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const parsed = JSON.parse(stored);
        const { data, error } = await supabase
          .from('users')
          .select(SAFE_USER_COLS)
          .eq('id', parsed.id)
          .single();
        if (!error && data) {
          return { success: true, data };
        }
      }
      return api.get('/users/me');
    } catch {
      return api.get('/users/me');
    }
  },

  updateProfile: async (userData) => {
    try {
      const stored = localStorage.getItem('user');
      const currentUser = stored ? JSON.parse(stored) : null;
      const userId = currentUser?.id;
      if (!userId) throw new Error('Usuario no identificado');

      // Only allow non-privileged profile fields
      const updateData = {
        ...(userData.first_name !== undefined ? { first_name: userData.first_name } : {}),
        ...(userData.last_name !== undefined ? { last_name: userData.last_name } : {}),
        ...(userData.phone !== undefined ? { phone: userData.phone } : {}),
        ...(userData.document_id !== undefined ? { document_id: userData.document_id } : {}),
      };

      const { data, error } = await supabase
        .from('users')
        .update(updateData)
        .eq('id', userId)
        .select(SAFE_USER_COLS)
        .single();

      if (error) throw error;
      const mergedUser = { ...currentUser, ...data };
      localStorage.setItem('user', JSON.stringify(mergedUser));
      return { success: true, data: mergedUser };
    } catch (err) {
      return api.put('/users/me', userData);
    }
  },
};
