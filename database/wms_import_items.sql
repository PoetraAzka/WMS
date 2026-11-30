-- WMS Excel Import Items
-- Run this migration as the database owner (postgres) in Supabase SQL Editor.

CREATE OR REPLACE FUNCTION public.wms_import_items(p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_rec RECORD;
    v_row JSONB;
    v_code TEXT;
    v_action TEXT;
    v_name TEXT;
    v_category_code TEXT;
    v_uom_code TEXT;
    v_category_id TEXT;
    v_uom_id TEXT;
    v_type TEXT;
    v_tracking TEXT;
    v_brand TEXT;
    v_spec TEXT;
    v_min NUMERIC;
    v_reorder NUMERIC;
    v_serial BOOLEAN;
    v_existing public.items%ROWTYPE;
    v_after public.items%ROWTYPE;
    v_has_existing BOOLEAN;
    v_error TEXT;
    v_excel_row INTEGER;
    v_total INTEGER := 0;
    v_inserted INTEGER := 0;
    v_updated INTEGER := 0;
    v_failed INTEGER := 0;
    v_audit_warnings INTEGER := 0;
    v_audit_ok BOOLEAN;
    v_successes JSONB := '[]'::JSONB;
    v_errors JSONB := '[]'::JSONB;
    v_duplicate_count INTEGER;
    v_ref_count INTEGER;
    v_match_count INTEGER;
BEGIN
    PERFORM public.wms_require_admin();

    IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Data import Items harus berupa JSON array.';
    END IF;

    v_total := jsonb_array_length(p_rows);

    IF v_total = 0 THEN
        RAISE EXCEPTION 'Tidak ada data Items untuk diimport.';
    END IF;

    IF v_total > 500 THEN
        RAISE EXCEPTION 'Maksimal 500 item dalam satu proses import.';
    END IF;

    FOR v_rec IN
        SELECT value, ordinality
        FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS x(value, ordinality)
    LOOP
        v_excel_row := v_rec.ordinality::INTEGER + 1;

        BEGIN
            IF jsonb_typeof(v_rec.value) IS DISTINCT FROM 'object' THEN
                RAISE EXCEPTION 'Format baris tidak valid.';
            END IF;

            v_excel_row := COALESCE(NULLIF(v_rec.value ->> '_row_number', '')::INTEGER, v_rec.ordinality::INTEGER + 1);
            v_row := v_rec.value;

            v_code := public.wms_clean_text(v_row ->> 'item_code', 80);
            v_action := upper(COALESCE(NULLIF(public.wms_clean_text(v_row ->> 'action', 20), ''), 'AUTO'));
            v_name := public.wms_clean_text(v_row ->> 'item_name', 150);
            v_category_code := public.wms_clean_text(v_row ->> 'category_code', 80);
            v_uom_code := public.wms_clean_text(v_row ->> 'base_uom_code', 80);
            v_type := upper(public.wms_clean_text(v_row ->> 'item_type', 40));
            v_brand := public.wms_clean_text(v_row ->> 'brand', 100);
            v_spec := public.wms_clean_text(v_row ->> 'specification', 1000);

            IF v_action NOT IN ('INSERT', 'UPDATE', 'AUTO') THEN
                RAISE EXCEPTION 'Action harus INSERT, UPDATE, atau AUTO.';
            END IF;
            IF COALESCE(v_code, '') = '' THEN RAISE EXCEPTION 'Item Code wajib diisi.'; END IF;
            IF COALESCE(v_name, '') = '' THEN RAISE EXCEPTION 'Item Name wajib diisi.'; END IF;
            IF COALESCE(v_category_code, '') = '' THEN RAISE EXCEPTION 'Category Code wajib diisi.'; END IF;
            IF COALESCE(v_uom_code, '') = '' THEN RAISE EXCEPTION 'Base UOM Code wajib diisi.'; END IF;
            IF v_type NOT IN ('CONSUMABLE', 'NON_CONSUMABLE', 'FIXED_ASSET') THEN
                RAISE EXCEPTION 'Item Type tidak valid. Gunakan CONSUMABLE, NON_CONSUMABLE, atau FIXED_ASSET.';
            END IF;

            IF NULLIF(trim(v_row ->> 'minimum_stock'), '') IS NULL THEN
                v_min := 0;
            ELSE
                v_min := (v_row ->> 'minimum_stock')::NUMERIC;
            END IF;
            IF NULLIF(trim(v_row ->> 'reorder_quantity'), '') IS NULL THEN
                v_reorder := 0;
            ELSE
                v_reorder := (v_row ->> 'reorder_quantity')::NUMERIC;
            END IF;
            IF v_min < 0 OR v_reorder < 0 THEN
                RAISE EXCEPTION 'Minimum Stock dan Reorder Quantity tidak boleh negatif.';
            END IF;

            IF NULLIF(trim(v_row ->> 'serial_required'), '') IS NULL THEN
                v_serial := FALSE;
            ELSIF upper(trim(v_row ->> 'serial_required')) IN ('TRUE', 'YES', 'Y', '1') THEN
                v_serial := TRUE;
            ELSIF upper(trim(v_row ->> 'serial_required')) IN ('FALSE', 'NO', 'N', '0') THEN
                v_serial := FALSE;
            ELSE
                RAISE EXCEPTION 'Serial Required harus TRUE atau FALSE.';
            END IF;

            IF v_type = 'CONSUMABLE' THEN
                v_tracking := 'QUANTITY';
                IF v_serial THEN RAISE EXCEPTION 'Serial Required hanya dapat TRUE untuk Item Individual Tracking.'; END IF;
            ELSE
                v_tracking := 'INDIVIDUAL';
            END IF;

            SELECT COUNT(*) INTO v_duplicate_count
            FROM jsonb_array_elements(p_rows) AS x(value)
            WHERE jsonb_typeof(x.value) = 'object'
              AND upper(trim(COALESCE(x.value ->> 'item_code', ''))) = upper(v_code);
            IF v_duplicate_count > 1 THEN
                RAISE EXCEPTION 'Item Code duplikat di dalam file Excel.';
            END IF;

            SELECT COUNT(*) INTO v_ref_count
            FROM public.categories
            WHERE upper(trim(category_code)) = upper(v_category_code);
            IF v_ref_count > 1 THEN
                RAISE EXCEPTION 'Category Code "%" ambigu karena lebih dari satu variasi huruf ditemukan.', v_category_code;
            END IF;
            SELECT c.category_id INTO v_category_id
            FROM public.categories c
            WHERE upper(trim(c.category_code)) = upper(v_category_code)
              AND (
                  c.is_active = TRUE
                  OR EXISTS (
                      SELECT 1 FROM public.items i
                      WHERE upper(trim(i.item_code)) = upper(v_code)
                        AND i.category_id = c.category_id
                  )
              )
            LIMIT 1;
            IF v_category_id IS NULL THEN
                RAISE EXCEPTION 'Category Code "%" tidak ditemukan atau tidak aktif.', v_category_code;
            END IF;

            SELECT COUNT(*) INTO v_ref_count
            FROM public.uom
            WHERE upper(trim(uom_code)) = upper(v_uom_code);
            IF v_ref_count > 1 THEN
                RAISE EXCEPTION 'Base UOM Code "%" ambigu karena lebih dari satu variasi huruf ditemukan.', v_uom_code;
            END IF;
            SELECT u.uom_id INTO v_uom_id
            FROM public.uom u
            WHERE upper(trim(u.uom_code)) = upper(v_uom_code)
              AND (
                  u.is_active = TRUE
                  OR EXISTS (
                      SELECT 1 FROM public.items i
                      WHERE upper(trim(i.item_code)) = upper(v_code)
                        AND i.base_uom_id = u.uom_id
                  )
              )
            LIMIT 1;
            IF v_uom_id IS NULL THEN
                RAISE EXCEPTION 'Base UOM Code "%" tidak ditemukan atau tidak aktif.', v_uom_code;
            END IF;

            SELECT COUNT(*) INTO v_match_count
            FROM public.items
            WHERE upper(trim(item_code)) = upper(v_code);
            IF v_match_count > 1 THEN
                RAISE EXCEPTION 'Item Code "%" ambigu karena terdapat lebih dari satu variasi huruf di database.', v_code;
            END IF;

            SELECT * INTO v_existing
            FROM public.items
            WHERE upper(trim(item_code)) = upper(v_code)
            LIMIT 1;
            v_has_existing := FOUND;

            IF v_action = 'INSERT' AND v_has_existing THEN
                RAISE EXCEPTION 'Item Code "%" sudah terdaftar. Gunakan UPDATE atau AUTO.', v_code;
            END IF;
            IF v_action = 'UPDATE' AND NOT v_has_existing THEN
                RAISE EXCEPTION 'Item Code "%" belum terdaftar. Gunakan INSERT atau AUTO.', v_code;
            END IF;

            IF v_has_existing THEN
                IF v_existing.item_type IS DISTINCT FROM v_type THEN
                    IF EXISTS (SELECT 1 FROM public.unit_register WHERE item_id = v_existing.item_id)
                       OR EXISTS (SELECT 1 FROM public.inventory_balance WHERE item_id = v_existing.item_id)
                       OR EXISTS (SELECT 1 FROM public.inventory_ledger WHERE item_id = v_existing.item_id)
                       OR EXISTS (SELECT 1 FROM public.transaction_details WHERE item_id = v_existing.item_id) THEN
                        RAISE EXCEPTION 'Item Type tidak dapat diubah karena item sudah memiliki unit, saldo, ledger, atau riwayat transaksi.';
                    END IF;
                END IF;

                IF EXISTS (
                    SELECT 1 FROM public.items i
                    WHERE i.item_id <> v_existing.item_id
                      AND lower(trim(i.item_name)) = lower(trim(v_name))
                      AND i.category_id = v_category_id
                      AND i.item_type = v_type
                      AND lower(trim(COALESCE(i.brand, ''))) = lower(trim(COALESCE(v_brand, '')))
                      AND lower(trim(COALESCE(i.specification, ''))) = lower(trim(COALESCE(v_spec, '')))
                ) THEN
                    RAISE EXCEPTION 'Kombinasi Item Name, Category, Item Type, Brand, dan Specification sudah digunakan item lain.';
                END IF;

                UPDATE public.items
                SET item_name = v_name,
                    category_id = v_category_id,
                    item_type = v_type,
                    tracking_method = v_tracking,
                    base_uom_id = v_uom_id,
                    brand = COALESCE(v_brand, ''),
                    specification = COALESCE(v_spec, ''),
                    minimum_stock = v_min,
                    reorder_quantity = v_reorder,
                    serial_required = v_serial,
                    updated_at = now()
                WHERE item_id = v_existing.item_id
                RETURNING * INTO v_after;

                v_audit_ok := public.wms_write_audit(
                    'UPDATE', 'ITEM', v_after.item_id,
                    to_jsonb(v_existing), to_jsonb(v_after), '',
                    'Excel Import Items; Action=' || v_action || '; Item Code=' || v_code
                );
                IF NOT COALESCE(v_audit_ok, FALSE) THEN v_audit_warnings := v_audit_warnings + 1; END IF;

                v_updated := v_updated + 1;
                v_successes := v_successes || jsonb_build_array(jsonb_build_object(
                    'row', v_excel_row, 'action', 'UPDATE',
                    'item_id', v_after.item_id, 'item_code', v_after.item_code,
                    'item_name', v_after.item_name
                ));
            ELSE
                IF EXISTS (
                    SELECT 1 FROM public.items i
                    WHERE lower(trim(i.item_name)) = lower(trim(v_name))
                      AND i.category_id = v_category_id
                      AND i.item_type = v_type
                      AND lower(trim(COALESCE(i.brand, ''))) = lower(trim(COALESCE(v_brand, '')))
                      AND lower(trim(COALESCE(i.specification, ''))) = lower(trim(COALESCE(v_spec, '')))
                ) THEN
                    RAISE EXCEPTION 'Kombinasi Item Name, Category, Item Type, Brand, dan Specification sudah digunakan item lain.';
                END IF;

                INSERT INTO public.items (
                    item_id, item_code, item_name, category_id, item_type,
                    tracking_method, base_uom_id, brand, specification,
                    minimum_stock, reorder_quantity, serial_required, is_active,
                    created_at, updated_at
                ) VALUES (
                    gen_random_uuid()::TEXT, v_code, v_name, v_category_id, v_type,
                    v_tracking, v_uom_id, COALESCE(v_brand, ''), COALESCE(v_spec, ''),
                    v_min, v_reorder, v_serial, TRUE, now(), now()
                )
                RETURNING * INTO v_after;

                v_audit_ok := public.wms_write_audit(
                    'CREATE', 'ITEM', v_after.item_id,
                    NULL, to_jsonb(v_after), '',
                    'Excel Import Items; Action=' || v_action || '; Item Code=' || v_code
                );
                IF NOT COALESCE(v_audit_ok, FALSE) THEN v_audit_warnings := v_audit_warnings + 1; END IF;

                v_inserted := v_inserted + 1;
                v_successes := v_successes || jsonb_build_array(jsonb_build_object(
                    'row', v_excel_row, 'action', 'INSERT',
                    'item_id', v_after.item_id, 'item_code', v_after.item_code,
                    'item_name', v_after.item_name
                ));
            END IF;

        EXCEPTION WHEN OTHERS THEN
            GET STACKED DIAGNOSTICS v_error = MESSAGE_TEXT;
            v_failed := v_failed + 1;
            v_errors := v_errors || jsonb_build_array(jsonb_build_object(
                'row', v_excel_row,
                'item_code', v_rec.value ->> 'item_code',
                'item_name', v_rec.value ->> 'item_name',
                'error', v_error
            ));
        END;
    END LOOP;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'total_rows', v_total,
        'inserted', v_inserted,
        'updated', v_updated,
        'failed', v_failed,
        'audit_warnings', v_audit_warnings,
        'successes', v_successes,
        'errors', v_errors,
        'message', v_inserted || ' item ditambahkan, ' || v_updated ||
                   ' item diperbarui, ' || v_failed || ' baris gagal.'
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.wms_import_items(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.wms_import_items(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.wms_import_items(jsonb) TO authenticated;
