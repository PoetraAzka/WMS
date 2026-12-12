-- WMS User Management: additive authorization foundation
-- This migration deliberately does not promote an existing account.
-- Select the initial SUPER_ADMIN separately after reviewing the account list.
-- Existing operational RPC guards remain unchanged in this first migration.

BEGIN;

ALTER TABLE public.admin_users
  ADD COLUMN IF NOT EXISTS invited_at timestamptz,
  ADD COLUMN IF NOT EXISTS invitation_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS invitation_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS invitation_cancelled_at timestamptz;

-- Existing accounts keep their current role (ADMIN). New supported roles are
-- SUPER_ADMIN, ADMIN, and VIEWER.
ALTER TABLE public.admin_users
  DROP CONSTRAINT IF EXISTS admin_users_role_check;

ALTER TABLE public.admin_users
  ADD CONSTRAINT admin_users_role_check
  CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'VIEWER')) NOT VALID;

ALTER TABLE public.admin_users
  VALIDATE CONSTRAINT admin_users_role_check;

COMMENT ON COLUMN public.admin_users.invited_at IS
  'Timestamp when the current invitation was sent.';
COMMENT ON COLUMN public.admin_users.invitation_expires_at IS
  'Invitation expiration timestamp; invitation validity is 7 days.';
COMMENT ON COLUMN public.admin_users.invitation_accepted_at IS
  'Timestamp when the invited user completed account activation.';
COMMENT ON COLUMN public.admin_users.invitation_cancelled_at IS
  'Timestamp when the current pending invitation was cancelled.';

-- Central role/module/action authorization primitive.
-- This is additive in this migration; legacy RPCs are migrated in a later
-- controlled step after their individual read/write requirements are mapped.
CREATE OR REPLACE FUNCTION public.wms_require_permission(
  p_module text,
  p_action text
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_email text;
  v_role text;
  v_is_active boolean;
  v_module text := lower(trim(coalesce(p_module, '')));
  v_action text := upper(trim(coalesce(p_action, '')));
  v_allowed boolean := false;
BEGIN
  v_email := public.wms_actor_email();

  IF coalesce(v_email, '') = '' THEN
    RAISE EXCEPTION 'WMS_AUTH_REQUIRED'
      USING ERRCODE = '42501';
  END IF;

  SELECT au.role, au.is_active
    INTO v_role, v_is_active
  FROM public.admin_users au
  WHERE lower(trim(au.email)) = lower(trim(v_email))
  LIMIT 1;

  IF NOT FOUND OR coalesce(v_is_active, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'WMS_ACCOUNT_INACTIVE_OR_NOT_REGISTERED'
      USING ERRCODE = '42501';
  END IF;

  -- Reject unknown modules/actions even for SUPER_ADMIN. This keeps typos
  -- fail-closed and prevents accidental authorization of undefined actions.
  IF v_module NOT IN (
    'dashboard',
    'master_data',
    'inventory',
    'transactions',
    'assets',
    'item_request',
    'reports',
    'user_management',
    'access_permissions',
    'system_configuration',
    'audit_log'
  ) OR v_action NOT IN ('READ', 'WRITE', 'APPROVE', 'REJECT', 'MANAGE') THEN
    RAISE EXCEPTION 'WMS_PERMISSION_DENIED'
      USING ERRCODE = '42501';
  END IF;

  IF v_role = 'SUPER_ADMIN' THEN
    v_allowed := true;

  ELSIF v_role = 'ADMIN' THEN
    v_allowed :=
      (
        v_module = 'dashboard' AND v_action = 'READ'
      )
      OR (
        v_module IN (
          'master_data',
          'inventory',
          'transactions',
          'assets',
          'reports'
        )
        AND v_action IN ('READ', 'WRITE')
      )
      OR (
        v_module = 'item_request'
        AND v_action IN ('READ', 'WRITE', 'APPROVE', 'REJECT')
      );

  ELSIF v_role = 'VIEWER' THEN
    v_allowed :=
      v_module IN (
        'dashboard',
        'master_data',
        'inventory',
        'transactions',
        'assets',
        'item_request',
        'reports'
      )
      AND v_action = 'READ';
  END IF;

  IF NOT coalesce(v_allowed, false) THEN
    RAISE EXCEPTION 'WMS_PERMISSION_DENIED'
      USING ERRCODE = '42501';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.wms_require_permission(text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.wms_require_permission(text, text)
  TO authenticated;

COMMIT;

-- Post-migration verification:
-- SELECT email, role, is_active, invited_at, invitation_expires_at,
--        invitation_accepted_at, invitation_cancelled_at
-- FROM public.admin_users ORDER BY email;
-- SELECT has_function_privilege('anon',
--   'public.wms_require_permission(text,text)', 'EXECUTE') AS anon_can_execute,
--        has_function_privilege('authenticated',
--   'public.wms_require_permission(text,text)', 'EXECUTE') AS authenticated_can_execute;
