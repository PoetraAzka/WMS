-- Migration: Apply role-aware WRITE permission to Master Data mutation RPCs.
-- This migration preserves each existing function body and changes only its
-- authorization guard from wms_require_admin() to the Master Data WRITE check.
-- Run after the Master Data READ permission migration.

DO $migration$
DECLARE
    v_function RECORD;
    v_definition TEXT;
    v_old_guard TEXT := 'PERFORM public.wms_require_admin();';
    v_new_guard TEXT := 'PERFORM public.wms_require_permission(''master_data'', ''WRITE'');';
    v_guard_count INTEGER;
    v_expected TEXT[] := ARRAY[
        'wms_save_category',
        'wms_save_item',
        'wms_save_location',
        'wms_save_person',
        'wms_save_uom',
        'wms_set_item_active',
        'wms_set_location_active',
        'wms_set_person_active',
        'wms_set_master_record_active',
        'wms_import_items',
        'wms_import_persons'
    ];
    v_found TEXT[] := ARRAY[]::TEXT[];
BEGIN
    FOR v_function IN
        SELECT
            p.oid,
            p.proname
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = ANY(v_expected)
          AND p.prokind = 'f'
        ORDER BY p.proname
    LOOP
        v_definition := pg_get_functiondef(v_function.oid);

        v_guard_count :=
            (
                length(v_definition)
                - length(replace(v_definition, v_old_guard, ''))
            ) / length(v_old_guard);

        IF v_guard_count <> 1 THEN
            RAISE EXCEPTION
                'Expected exactly one legacy authorization guard in %, found %.',
                v_function.proname,
                v_guard_count;
        END IF;

        v_definition := replace(v_definition, v_old_guard, v_new_guard);

        EXECUTE v_definition;

        v_found := array_append(v_found, v_function.proname);
    END LOOP;

    IF cardinality(v_found) <> cardinality(v_expected) THEN
        RAISE EXCEPTION
            'Expected % Master Data WRITE functions, but found %. Found: %',
            cardinality(v_expected),
            cardinality(v_found),
            v_found;
    END IF;
END;
$migration$;

COMMENT ON FUNCTION public.wms_save_category(jsonb) IS
'Create or update categories. Requires master_data WRITE permission.';
COMMENT ON FUNCTION public.wms_save_item(jsonb) IS
'Create or update items. Requires master_data WRITE permission.';
COMMENT ON FUNCTION public.wms_save_location(jsonb) IS
'Create or update locations. Requires master_data WRITE permission.';
COMMENT ON FUNCTION public.wms_save_person(jsonb) IS
'Create or update persons. Requires master_data WRITE permission.';
COMMENT ON FUNCTION public.wms_save_uom(jsonb) IS
'Create or update units of measure. Requires master_data WRITE permission.';
COMMENT ON FUNCTION public.wms_set_item_active(jsonb) IS
'Activate or deactivate items. Requires master_data WRITE permission.';
COMMENT ON FUNCTION public.wms_set_location_active(jsonb) IS
'Activate or deactivate locations. Requires master_data WRITE permission.';
COMMENT ON FUNCTION public.wms_set_person_active(jsonb) IS
'Activate or deactivate persons. Requires master_data WRITE permission.';
COMMENT ON FUNCTION public.wms_set_master_record_active(jsonb) IS
'Activate or deactivate categories and units of measure. Requires master_data WRITE permission.';
COMMENT ON FUNCTION public.wms_import_items(jsonb) IS
'Import or update items from structured rows. Requires master_data WRITE permission.';
COMMENT ON FUNCTION public.wms_import_persons(jsonb) IS
'Import persons from structured rows. Requires master_data WRITE permission.';
