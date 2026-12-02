-- ============================================================================
-- HOTELWORK - MIGRACIÓN V2: DISPONIBILIDAD ESTRICTA, BLOQUEOS, MULTI-HOTEL Y RLS
-- Verificado contra las tablas reales en Supabase:
--   public.users (id, email, hashed_password, first_name, last_name, phone, document_id, role, is_active, created_at, updated_at)
--   public.rooms (id, room_number, room_type, price_per_night, currency, capacity, description, amenities, status, floor, image_url, image_urls, is_active, created_at, updated_at)
--   public.extra_services (id, name, description, price, currency, category, icon, is_active, created_at, updated_at)
--   public.reservations (id, user_id, room_id, check_in_date, check_out_date, num_guests, status, base_total, tax_amount, discount_amount, final_total, special_requests, checked_in_at, checked_out_at, created_at, updated_at)
--   public.reservation_extras (id, reservation_id, extra_service_id, quantity, unit_price, subtotal, notes, created_at)
--   public.payments (id, reservation_id, amount, payment_method, payment_type, status, transaction_reference, notes, paid_at, created_at)
--   public.notifications (id, user_id, title, message, type, is_read, created_at)
--   public.checkout_records (id, reservation_id, staff_id, room_id, total_charged, damage_charges, room_condition_notes, created_at)
--
-- Ejecutar en: Supabase Dashboard > SQL Editor > Run
-- Es idempotente: puede ejecutarse de forma segura sobre la base actual.
-- ============================================================================

-- 0. EXTENSIONES NECESARIAS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- ============================================================================
-- 1. TABLA DE ESTABLECIMIENTOS (MULTI-HOTEL / MULTI-TENANT)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.hotels (
    id BIGSERIAL PRIMARY KEY,
    slug VARCHAR(80) UNIQUE NOT NULL,
    name VARCHAR(150) NOT NULL,
    nit VARCHAR(50),
    email VARCHAR(255),
    phone VARCHAR(50),
    address TEXT,
    currency VARCHAR(10) NOT NULL DEFAULT 'COP',
    tax_rate NUMERIC(5, 4) NOT NULL DEFAULT 0.19,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.hotels (id, slug, name, nit, email, phone, address)
VALUES (1, 'hotelwork-principal', 'HotelWork', '900.123.456-7', 'contacto@hotelwork.com', '+57 300 000 0000', 'Colombia')
ON CONFLICT (id) DO NOTHING;

SELECT setval(
    pg_get_serial_sequence('public.hotels', 'id'),
    GREATEST(1, (SELECT COALESCE(MAX(id), 1) FROM public.hotels))
);

-- Agregar hotel_id a las tablas operativas existentes
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS hotel_id BIGINT NOT NULL DEFAULT 1 REFERENCES public.hotels(id);
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS hotel_id BIGINT NOT NULL DEFAULT 1 REFERENCES public.hotels(id);
ALTER TABLE public.extra_services ADD COLUMN IF NOT EXISTS hotel_id BIGINT NOT NULL DEFAULT 1 REFERENCES public.hotels(id);
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS hotel_id BIGINT NOT NULL DEFAULT 1 REFERENCES public.hotels(id);
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS hotel_id BIGINT NOT NULL DEFAULT 1 REFERENCES public.hotels(id);
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS hotel_id BIGINT NOT NULL DEFAULT 1 REFERENCES public.hotels(id);
ALTER TABLE public.checkout_records ADD COLUMN IF NOT EXISTS hotel_id BIGINT NOT NULL DEFAULT 1 REFERENCES public.hotels(id);

-- Permitir que distintos hoteles tengan el mismo número de habitación (ej. Hab. 101 en Hotel 1 y Hotel 2)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'rooms_room_number_key' AND conrelid = 'public.rooms'::regclass
    ) THEN
        ALTER TABLE public.rooms DROP CONSTRAINT rooms_room_number_key;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'No se pudo ajustar rooms_room_number_key: %', SQLERRM;
END $$;

-- Permitir que el mismo correo pueda registrarse de forma aislada por establecimiento
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'users_email_key' AND conrelid = 'public.users'::regclass
    ) THEN
        ALTER TABLE public.users DROP CONSTRAINT users_email_key;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'No se pudo ajustar users_email_key: %', SQLERRM;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_hotel_number_unique ON public.rooms(hotel_id, room_number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_hotel_email_unique ON public.users(hotel_id, lower(email));
CREATE INDEX IF NOT EXISTS idx_reservations_hotel_room_dates ON public.reservations(hotel_id, room_id, check_in_date, check_out_date);
CREATE INDEX IF NOT EXISTS idx_payments_hotel_status ON public.payments(hotel_id, status);
CREATE INDEX IF NOT EXISTS idx_notifications_hotel_user ON public.notifications(hotel_id, user_id);

-- ============================================================================
-- 2. ESTADOS DE HABITACIÓN Y TABLA DE BLOQUEOS POR FECHA (MANTENIMIENTO / TEMPORADA)
-- ============================================================================
DO $$
BEGIN
    UPDATE public.rooms
    SET status = 'available'
    WHERE status IS NULL OR status NOT IN ('available', 'reserved', 'occupied', 'cleaning', 'maintenance');

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'rooms_status_valid_chk' AND conrelid = 'public.rooms'::regclass
    ) THEN
        ALTER TABLE public.rooms
        ADD CONSTRAINT rooms_status_valid_chk
        CHECK (status IN ('available', 'reserved', 'occupied', 'cleaning', 'maintenance'));
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.room_blocks (
    id BIGSERIAL PRIMARY KEY,
    hotel_id BIGINT NOT NULL DEFAULT 1 REFERENCES public.hotels(id) ON DELETE CASCADE,
    room_id BIGINT NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    block_type VARCHAR(30) NOT NULL DEFAULT 'maintenance'
        CHECK (block_type IN ('maintenance', 'season', 'private_event', 'other')),
    reason TEXT,
    created_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT room_blocks_dates_chk CHECK (end_date > start_date)
);

CREATE INDEX IF NOT EXISTS idx_room_blocks_lookup
ON public.room_blocks(hotel_id, room_id, is_active, start_date, end_date);

-- Columna counting_status en public.checkout_records para arqueo de caja
ALTER TABLE public.checkout_records
ADD COLUMN IF NOT EXISTS counting_status VARCHAR(20) NOT NULL DEFAULT 'pending';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'checkout_records_counting_status_chk' AND conrelid = 'public.checkout_records'::regclass
    ) THEN
        ALTER TABLE public.checkout_records
        ADD CONSTRAINT checkout_records_counting_status_chk
        CHECK (counting_status IN ('pending', 'kept', 'removed'));
    END IF;
END $$;

-- ============================================================================
-- 3. VALIDACIÓN ATÓMICA CONTRA EMPALMES / CRUCES DE RESERVAS Y BLOQUEOS
-- ============================================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'reservations_dates_chk' AND conrelid = 'public.reservations'::regclass
    ) THEN
        ALTER TABLE public.reservations
        ADD CONSTRAINT reservations_dates_chk CHECK (check_out_date > check_in_date);
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'reservations_dates_chk omitido por datos históricos: %', SQLERRM;
END $$;

CREATE OR REPLACE FUNCTION public.prevent_reservation_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
DECLARE
    v_room RECORD;
    v_conflict_res RECORD;
    v_conflict_blk RECORD;
BEGIN
    IF NEW.status NOT IN ('pending', 'confirmed', 'checked_in') THEN
        RETURN NEW;
    END IF;

    IF NEW.check_out_date <= NEW.check_in_date THEN
        RAISE EXCEPTION 'La fecha de salida debe ser posterior a la fecha de entrada.'
            USING ERRCODE = 'P0001';
    END IF;

    -- Bloqueo transaccional por habitación para evitar condiciones de carrera simultáneas
    PERFORM pg_advisory_xact_lock(NEW.room_id);

    SELECT id, hotel_id, room_number, status, is_active
    INTO v_room
    FROM public.rooms
    WHERE id = NEW.room_id;

    IF NOT FOUND OR v_room.is_active = false THEN
        RAISE EXCEPTION 'La habitación seleccionada no existe o está inactiva.'
            USING ERRCODE = 'P0001';
    END IF;

    IF NEW.hotel_id IS DISTINCT FROM v_room.hotel_id THEN
        RAISE EXCEPTION 'La habitación no pertenece al establecimiento activo.'
            USING ERRCODE = 'P0001';
    END IF;

    IF v_room.status = 'maintenance' THEN
        RAISE EXCEPTION 'La Habitación % está en Mantenimiento y no admite reservas.', v_room.room_number
            USING ERRCODE = 'P0001';
    END IF;

    -- Verificar cruce con otra reserva activa de la misma habitación
    SELECT id, check_in_date, check_out_date
    INTO v_conflict_res
    FROM public.reservations
    WHERE room_id = NEW.room_id
      AND id <> COALESCE(NEW.id, -1)
      AND status IN ('pending', 'confirmed', 'checked_in')
      AND check_in_date < NEW.check_out_date
      AND check_out_date > NEW.check_in_date
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Las fechas se cruzan con otra reserva activa (#%: % al %).',
            v_conflict_res.id, v_conflict_res.check_in_date, v_conflict_res.check_out_date
            USING ERRCODE = 'P0001';
    END IF;

    -- Verificar cruce con bloqueos de fechas (mantenimiento / temporada)
    SELECT id, start_date, end_date, reason
    INTO v_conflict_blk
    FROM public.room_blocks
    WHERE room_id = NEW.room_id
      AND is_active = true
      AND start_date < NEW.check_out_date
      AND end_date > NEW.check_in_date
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'La habitación está bloqueada del % al % (%).',
            v_conflict_blk.start_date,
            v_conflict_blk.end_date,
            COALESCE(v_conflict_blk.reason, 'Bloqueo operativo')
            USING ERRCODE = 'P0001';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_reservation_overlap ON public.reservations;
CREATE TRIGGER trg_prevent_reservation_overlap
BEFORE INSERT OR UPDATE OF room_id, check_in_date, check_out_date, status
ON public.reservations
FOR EACH ROW
EXECUTE FUNCTION public.prevent_reservation_overlap();

-- Restricción física EXCLUSION CONSTRAINT adicional
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'no_overlapping_active_reservations'
          AND conrelid = 'public.reservations'::regclass
    ) THEN
        ALTER TABLE public.reservations
        ADD CONSTRAINT no_overlapping_active_reservations
        EXCLUDE USING gist (
            room_id WITH =,
            daterange(check_in_date, check_out_date, '[)') WITH &&
        )
        WHERE (status IN ('pending', 'confirmed', 'checked_in'));
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Restricción EXCLUDE omitida por datos históricos existentes (el trigger preventivo sigue activo): %', SQLERRM;
END $$;

-- ============================================================================
-- 4. FUNCIONES RPC SEGURAS (DISPONIBILIDAD Y AUTENTICACIÓN SIN EXPONER HASH)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.check_room_availability_v2(
    p_room_id BIGINT,
    p_check_in DATE,
    p_check_out DATE,
    p_exclude_reservation_id BIGINT DEFAULT NULL,
    p_hotel_id BIGINT DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_room RECORD;
    v_res RECORD;
    v_blk RECORD;
BEGIN
    IF p_check_out <= p_check_in THEN
        RETURN jsonb_build_object('available', false, 'reason', 'La fecha de salida debe ser posterior a la fecha de entrada.');
    END IF;

    SELECT id, hotel_id, room_number, status, is_active
    INTO v_room
    FROM public.rooms
    WHERE id = p_room_id AND hotel_id = p_hotel_id;

    IF NOT FOUND OR v_room.is_active = false THEN
        RETURN jsonb_build_object('available', false, 'reason', 'Habitación no disponible o inactiva.');
    END IF;

    IF v_room.status = 'maintenance' THEN
        RETURN jsonb_build_object('available', false, 'reason', format('La Habitación %s está en Mantenimiento.', v_room.room_number));
    END IF;

    SELECT id, check_in_date, check_out_date
    INTO v_res
    FROM public.reservations
    WHERE room_id = p_room_id
      AND hotel_id = p_hotel_id
      AND id <> COALESCE(p_exclude_reservation_id, -1)
      AND status IN ('pending', 'confirmed', 'checked_in')
      AND check_in_date < p_check_out
      AND check_out_date > p_check_in
    LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'available', false,
            'reason', format('Fechas ocupadas por reserva activa #%s (%s al %s).', v_res.id, v_res.check_in_date, v_res.check_out_date)
        );
    END IF;

    SELECT id, start_date, end_date, reason
    INTO v_blk
    FROM public.room_blocks
    WHERE room_id = p_room_id
      AND hotel_id = p_hotel_id
      AND is_active = true
      AND start_date < p_check_out
      AND end_date > p_check_in
    LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'available', false,
            'reason', format('Habitación bloqueada del %s al %s (%s).', v_blk.start_date, v_blk.end_date, COALESCE(v_blk.reason, 'Bloqueo operativo'))
        );
    END IF;

    RETURN jsonb_build_object('available', true, 'reason', NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_hotel_login(
    p_email TEXT,
    p_password TEXT,
    p_hotel_id BIGINT DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_user RECORD;
BEGIN
    SELECT id, hotel_id, email, hashed_password, first_name, last_name, phone, document_id, role, is_active, created_at, updated_at
    INTO v_user
    FROM public.users
    WHERE lower(trim(email)) = lower(trim(p_email))
      AND hotel_id = p_hotel_id
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Credenciales inválidas. Por favor verifica tu correo y contraseña.' USING ERRCODE = 'P0001';
    END IF;

    IF v_user.is_active = false THEN
        RAISE EXCEPTION 'Tu cuenta está inactiva. Contacta al administrador.' USING ERRCODE = 'P0001';
    END IF;

    IF crypt(p_password, v_user.hashed_password) <> v_user.hashed_password THEN
        RAISE EXCEPTION 'Contraseña incorrecta. Por favor intenta de nuevo.' USING ERRCODE = 'P0001';
    END IF;

    RETURN jsonb_build_object(
        'id', v_user.id,
        'hotel_id', v_user.hotel_id,
        'email', v_user.email,
        'first_name', v_user.first_name,
        'last_name', v_user.last_name,
        'phone', v_user.phone,
        'document_id', v_user.document_id,
        'role', v_user.role,
        'is_active', v_user.is_active,
        'created_at', v_user.created_at,
        'updated_at', v_user.updated_at
    );
END;
$$;

-- Mantener compatibilidad con la lectura/escritura directa actual de las nuevas tablas
ALTER TABLE public.hotels DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_blocks DISABLE ROW LEVEL SECURITY;

GRANT ALL ON public.hotels, public.room_blocks TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.check_room_availability_v2(BIGINT, DATE, DATE, BIGINT, BIGINT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_hotel_login(TEXT, TEXT, BIGINT) TO anon, authenticated, service_role;

-- Recargar caché de esquema de PostgREST inmediatamente
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- 5. POLÍTICAS RLS ESTRICTAS POR HOTEL, USUARIO Y ROL (PARA ACTIVAR CON SUPABASE AUTH)
-- ============================================================================
-- IMPORTANTE:
-- La aplicación actual autentica contra public.users usando la anon key (sin JWT de Supabase Auth).
-- Si activas ENABLE ROW LEVEL SECURITY con políticas basadas en auth.jwt() sin haber migrado
-- las sesiones a Supabase Auth (o a un endpoint backend con service_role),
-- las consultas directas con anon key devolverán vacío.
--
-- Cuando migres las sesiones a Supabase Auth (con claims hotel_id, app_role y app_user_id en JWT),
-- ejecuta el bloque comentado abajo para aislar estrictamente las 10 tablas en PostgreSQL:
/*
CREATE OR REPLACE FUNCTION public.jwt_hotel_id() RETURNS BIGINT LANGUAGE sql STABLE AS $$
  SELECT COALESCE((auth.jwt() ->> 'hotel_id')::bigint, 1);
$$;

CREATE OR REPLACE FUNCTION public.jwt_app_role() RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT COALESCE(auth.jwt() ->> 'app_role', 'guest');
$$;

CREATE OR REPLACE FUNCTION public.jwt_app_user_id() RETURNS BIGINT LANGUAGE sql STABLE AS $$
  SELECT NULLIF(auth.jwt() ->> 'app_user_id', '')::bigint;
$$;

ALTER TABLE public.hotels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extra_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservation_extras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY hotels_select_own ON public.hotels FOR SELECT
  USING (id = public.jwt_hotel_id());
CREATE POLICY hotels_admin_update ON public.hotels FOR UPDATE
  USING (id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin')
  WITH CHECK (id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin');

CREATE POLICY rooms_select_hotel ON public.rooms FOR SELECT
  USING (hotel_id = public.jwt_hotel_id());
CREATE POLICY rooms_admin_write ON public.rooms FOR ALL
  USING (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin')
  WITH CHECK (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin');
CREATE POLICY rooms_staff_status ON public.rooms FOR UPDATE
  USING (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() IN ('staff', 'admin'))
  WITH CHECK (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() IN ('staff', 'admin'));

CREATE POLICY extras_select_hotel ON public.extra_services FOR SELECT
  USING (hotel_id = public.jwt_hotel_id());
CREATE POLICY extras_admin_write ON public.extra_services FOR ALL
  USING (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin')
  WITH CHECK (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin');

CREATE POLICY blocks_select_hotel ON public.room_blocks FOR SELECT
  USING (hotel_id = public.jwt_hotel_id());
CREATE POLICY blocks_staff_admin_write ON public.room_blocks FOR ALL
  USING (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() IN ('staff', 'admin'))
  WITH CHECK (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() IN ('staff', 'admin'));

CREATE POLICY users_self_or_admin_select ON public.users FOR SELECT
  USING (hotel_id = public.jwt_hotel_id() AND (id = public.jwt_app_user_id() OR public.jwt_app_role() IN ('admin', 'staff')));
CREATE POLICY users_admin_manage ON public.users FOR ALL
  USING (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin')
  WITH CHECK (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin');

CREATE POLICY reservations_tenant_select ON public.reservations FOR SELECT
  USING (hotel_id = public.jwt_hotel_id() AND (user_id = public.jwt_app_user_id() OR public.jwt_app_role() IN ('staff', 'admin')));
CREATE POLICY reservations_guest_insert ON public.reservations FOR INSERT
  WITH CHECK (hotel_id = public.jwt_hotel_id() AND user_id = public.jwt_app_user_id() AND public.jwt_app_role() = 'guest');
CREATE POLICY reservations_owner_or_staff_update ON public.reservations FOR UPDATE
  USING (hotel_id = public.jwt_hotel_id() AND (user_id = public.jwt_app_user_id() OR public.jwt_app_role() IN ('staff', 'admin')))
  WITH CHECK (hotel_id = public.jwt_hotel_id());

CREATE POLICY res_extras_tenant_select ON public.reservation_extras FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.reservations r
    WHERE r.id = reservation_id AND r.hotel_id = public.jwt_hotel_id()
      AND (r.user_id = public.jwt_app_user_id() OR public.jwt_app_role() IN ('staff', 'admin'))
  ));
CREATE POLICY res_extras_tenant_write ON public.reservation_extras FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.reservations r
    WHERE r.id = reservation_id AND r.hotel_id = public.jwt_hotel_id()
      AND (r.user_id = public.jwt_app_user_id() OR public.jwt_app_role() IN ('staff', 'admin'))
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.reservations r
    WHERE r.id = reservation_id AND r.hotel_id = public.jwt_hotel_id()
      AND (r.user_id = public.jwt_app_user_id() OR public.jwt_app_role() IN ('staff', 'admin'))
  ));

CREATE POLICY payments_tenant_select ON public.payments FOR SELECT
  USING (hotel_id = public.jwt_hotel_id() AND (
    public.jwt_app_role() IN ('staff', 'admin')
    OR EXISTS (SELECT 1 FROM public.reservations r WHERE r.id = reservation_id AND r.user_id = public.jwt_app_user_id())
  ));
CREATE POLICY payments_staff_admin_write ON public.payments FOR ALL
  USING (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() IN ('staff', 'admin'))
  WITH CHECK (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() IN ('staff', 'admin'));

CREATE POLICY checkouts_staff_admin_select ON public.checkout_records FOR SELECT
  USING (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() IN ('staff', 'admin'));
CREATE POLICY checkouts_staff_insert ON public.checkout_records FOR INSERT
  WITH CHECK (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() IN ('staff', 'admin'));
CREATE POLICY checkouts_admin_update ON public.checkout_records FOR UPDATE
  USING (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin')
  WITH CHECK (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin');
CREATE POLICY checkouts_admin_delete ON public.checkout_records FOR DELETE
  USING (hotel_id = public.jwt_hotel_id() AND public.jwt_app_role() = 'admin');

CREATE POLICY notifications_owner_only ON public.notifications FOR ALL
  USING (hotel_id = public.jwt_hotel_id() AND user_id = public.jwt_app_user_id())
  WITH CHECK (hotel_id = public.jwt_hotel_id());
*/
