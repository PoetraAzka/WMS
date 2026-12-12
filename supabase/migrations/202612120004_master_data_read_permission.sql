-- Migration: Apply role-aware READ permission to Master Data catalog RPCs
-- Existing response payloads and data-selection logic are intentionally preserved.
-- Access: SUPER_ADMIN, ADMIN, VIEWER (READ); inactive/unregistered users are denied.

CREATE OR REPLACE FUNCTION public.wms_get_items_catalog()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_items JSONB;
BEGIN
  PERFORM public.wms_require_permission('master_data', 'READ');

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'item_id', i.item_id,
        'item_code', i.item_code,
        'item_name', i.item_name,
        'category_id', i.category_id,
        'category_name', COALESCE(
          c.category_name,
          '(Category tidak ditemukan)'
        ),
        'item_type', i.item_type,
        'tracking_method', i.tracking_method,
        'base_uom_id', i.base_uom_id,
        'base_uom_name', COALESCE(
          u.uom_name,
          '(UOM tidak ditemukan)'
        ),
        'brand', i.brand,
        'specification', i.specification,
        'minimum_stock', i.minimum_stock,
        'reorder_quantity', i.reorder_quantity,
        'serial_required', i.serial_required,
        'is_active', i.is_active
      )
      ORDER BY lower(i.item_name)
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.items i
  LEFT JOIN public.categories c
    ON c.category_id = i.category_id
  LEFT JOIN public.uom u
    ON u.uom_id = i.base_uom_id;

  RETURN jsonb_build_object(
    'ok', true,
    'items', v_items
  );
END;
$function$;

COMMENT ON FUNCTION public.wms_get_items_catalog() IS
'Returns item catalog for users with master_data READ permission.';

CREATE OR REPLACE FUNCTION public.wms_get_locations_catalog()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_locations JSONB;
BEGIN
  PERFORM public.wms_require_permission('master_data', 'READ');

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'location_id', l.location_id,
    'location_code', l.location_code,
    'location_name', l.location_name,
    'parent_location_id', COALESCE(l.parent_location_id, ''),
    'parent_location_name', COALESCE(p.location_name, '-'),
    'parent_location_code', COALESCE(p.location_code, '-'),
    'location_type', l.location_type,
    'allow_quantity_stock', l.allow_quantity_stock,
    'allow_individual_units', l.allow_individual_units,
    'is_transaction_location', l.is_transaction_location,
    'allow_transactions', l.allow_transactions,
    'is_active', l.is_active,
    'has_children', EXISTS (
      SELECT 1
      FROM public.locations c
      WHERE c.parent_location_id = l.location_id
    ),
    'created_at', public.wms_fmt_dt(l.created_at, 'DD/MM/YYYY HH24:MI:SS'),
    'updated_at', public.wms_fmt_dt(l.updated_at, 'DD/MM/YYYY HH24:MI:SS'),
    'notes', l.notes
  ) ORDER BY l.location_code), '[]'::jsonb)
  INTO v_locations
  FROM public.locations l
  LEFT JOIN public.locations p
    ON p.location_id = l.parent_location_id;

  RETURN jsonb_build_object(
    'ok', true,
    'locations', v_locations,
    'total', jsonb_array_length(v_locations)
  );
END;
$function$;

COMMENT ON FUNCTION public.wms_get_locations_catalog() IS
'Returns location catalog for users with master_data READ permission.';

CREATE OR REPLACE FUNCTION public.wms_get_master_data_catalog()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_categories JSONB;
  v_uoms JSONB;
BEGIN
  PERFORM public.wms_require_permission('master_data', 'READ');

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'category_id', c.category_id,
    'category_code', c.category_code,
    'category_name', c.category_name,
    'description', c.description,
    'is_active', c.is_active,
    'created_at', public.wms_fmt_dt(c.created_at, 'DD/MM/YYYY HH24:MI:SS'),
    'updated_at', public.wms_fmt_dt(c.updated_at, 'DD/MM/YYYY HH24:MI:SS')
  ) ORDER BY lower(c.category_name)), '[]'::jsonb)
  INTO v_categories
  FROM public.categories c;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'uom_id', u.uom_id,
    'uom_code', u.uom_code,
    'uom_name', u.uom_name,
    'is_active', u.is_active,
    'created_at', public.wms_fmt_dt(u.created_at, 'DD/MM/YYYY HH24:MI:SS')
  ) ORDER BY lower(u.uom_name)), '[]'::jsonb)
  INTO v_uoms
  FROM public.uom u;

  RETURN jsonb_build_object(
    'ok', true,
    'categories', v_categories,
    'uoms', v_uoms
  );
END;
$function$;

COMMENT ON FUNCTION public.wms_get_master_data_catalog() IS
'Returns categories and UOM catalog for users with master_data READ permission.';

CREATE OR REPLACE FUNCTION public.wms_get_persons_catalog()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_persons JSONB;
BEGIN
  PERFORM public.wms_require_permission('master_data', 'READ');

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'person_id', p.person_id,
    'employee_id', p.employee_id,
    'person_name', p.person_name,
    'department_name', p.department_name,
    'vendor_name', p.vendor_name,
    'person_type', p.person_type,
    'is_active', p.is_active,
    'created_at', public.wms_fmt_dt(p.created_at, 'DD/MM/YYYY HH24:MI:SS'),
    'updated_at', public.wms_fmt_dt(p.updated_at, 'DD/MM/YYYY HH24:MI:SS')
  ) ORDER BY lower(p.person_name)), '[]'::jsonb)
  INTO v_persons
  FROM public.persons p;

  RETURN jsonb_build_object('ok', true, 'persons', v_persons);
END;
$function$;

COMMENT ON FUNCTION public.wms_get_persons_catalog() IS
'Returns persons catalog for users with master_data READ permission.';
