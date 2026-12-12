-- WMS User Management: Super Admin authentication foundation
-- Phase 2:
-- - SUPER_ADMIN and ADMIN may enter the operational WMS.
-- - VIEWER remains blocked from session authorization until read-only RPCs
--   and frontend navigation are migrated in a coordinated follow-up.
-- - No existing account role is changed by this migration.
-- - Existing function grants are preserved by CREATE OR REPLACE.

BEGIN;

CREATE OR REPLACE FUNCTION public.wms_get_session_info()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
    v_admin public.admin_users;
    v_role text;
BEGIN
    IF v_email = '' THEN
        RETURN jsonb_build_object(
            'authorized', false,
            'needsLogin', true,
            'message', 'Silakan login menggunakan akun WMS Anda.'
        );
    END IF;

    SELECT *
      INTO v_admin
    FROM public.admin_users
    WHERE lower(trim(email)) = v_email
      AND is_active = true
      AND upper(trim(coalesce(role, ''))) IN ('SUPER_ADMIN', 'ADMIN')
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'authorized', false,
            'needsLogin', false,
            'email', v_email,
            'message',
              'Akun ' || v_email ||
              ' belum memiliki role SUPER_ADMIN atau ADMIN yang aktif. Akses VIEWER akan diaktifkan setelah migrasi akses baca selesai.'
        );
    END IF;

    v_role := upper(trim(coalesce(v_admin.role, '')));

    RETURN jsonb_build_object(
        'authorized', true,
        'email', v_admin.email,
        'displayName',
          coalesce(nullif(trim(v_admin.display_name), ''), v_admin.email),
        'role', v_role
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.wms_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.admin_users a
        WHERE lower(trim(a.email)) =
              lower(trim(coalesce(auth.jwt() ->> 'email', '')))
          AND a.is_active = true
          AND upper(trim(coalesce(a.role, ''))) IN ('SUPER_ADMIN', 'ADMIN')
    );
$function$;

CREATE OR REPLACE FUNCTION public.wms_require_admin()
RETURNS public.admin_users
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
    v_admin public.admin_users;
BEGIN
    IF v_email = '' THEN
        RAISE EXCEPTION
            'Sesi login tidak ditemukan. Silakan login terlebih dahulu.'
            USING ERRCODE = '42501';
    END IF;

    SELECT *
      INTO v_admin
    FROM public.admin_users
    WHERE lower(trim(email)) = v_email
      AND is_active = true
      AND upper(trim(coalesce(role, ''))) IN ('SUPER_ADMIN', 'ADMIN')
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Akses ditolak: akun % bukan SUPER_ADMIN atau ADMIN WMS aktif.',
            v_email
            USING ERRCODE = '42501';
    END IF;

    RETURN v_admin;
END;
$function$;

COMMENT ON FUNCTION public.wms_get_session_info() IS
  'Returns WMS session profile for active SUPER_ADMIN and ADMIN accounts. VIEWER login is enabled after read-only RPC migration.';
COMMENT ON FUNCTION public.wms_is_admin() IS
  'True for active SUPER_ADMIN or ADMIN accounts.';
COMMENT ON FUNCTION public.wms_require_admin() IS
  'Requires an active SUPER_ADMIN or ADMIN account for legacy operational RPCs.';

COMMIT;

-- Verification after applying this migration:
-- SELECT public.wms_get_session_info();
-- SELECT public.wms_is_admin();
-- SELECT has_function_privilege('anon', 'public.wms_get_session_info()', 'EXECUTE') AS anon_can_execute,
--        has_function_privilege('authenticated', 'public.wms_get_session_info()', 'EXECUTE') AS authenticated_can_execute;
