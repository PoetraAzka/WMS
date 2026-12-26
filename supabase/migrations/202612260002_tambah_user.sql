-- Fungsi tambah user WMS (hanya Super Admin aktif).
-- Jalankan seluruh isi file ini sekali di Supabase SQL Editor.

CREATE OR REPLACE FUNCTION public.wms_admin_add_user(
  p_email text,
  p_display_name text,
  p_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name  text := trim(coalesce(p_display_name, ''));
  v_role  text := upper(trim(coalesce(p_role, '')));
BEGIN
  PERFORM public.wms_require_permission('user_management', 'MANAGE');

  IF v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Email tidak valid.';
  END IF;
  IF length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'Nama harus 2 sampai 100 karakter.';
  END IF;
  IF v_role NOT IN ('SUPER_ADMIN', 'ADMIN') THEN
    RAISE EXCEPTION 'Role tidak valid.';
  END IF;

  PERFORM pg_advisory_xact_lock(742019261);

  IF EXISTS (SELECT 1 FROM public.admin_users WHERE lower(trim(email)) = v_email) THEN
    RAISE EXCEPTION 'Email sudah terdaftar.';
  END IF;

  INSERT INTO public.admin_users (email, display_name, role, is_active, updated_at)
  VALUES (v_email, v_name, v_role, true, now());

  PERFORM public.wms_write_audit(
    'USER_CREATED', 'USER', v_email, NULL,
    jsonb_build_object('email', v_email, 'display_name', v_name, 'role', v_role),
    '', 'User added by Super Admin.'
  );

  RETURN jsonb_build_object('ok', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.wms_admin_add_user(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.wms_admin_add_user(text, text, text) TO authenticated;
