-- Migration 03: Apply role-aware READ permission to Dashboard RPCs.
-- Existing function signatures, response payloads, and business logic are preserved.
-- Only the authorization guard changes from wms_require_admin() to
-- wms_require_permission('dashboard', 'READ').

CREATE OR REPLACE FUNCTION public.wms_get_dashboard_analytics(
    p_days integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_days INTEGER;
    v_today DATE;
    v_start_date DATE;
    v_transaction_trend JSONB;
    v_stock_status JSONB;
    v_unit_status JSONB;
BEGIN
    -- Dashboard is readable by SUPER_ADMIN, ADMIN, and VIEWER.
    PERFORM public.wms_require_permission('dashboard', 'READ');

    -- Batasi periode analitik
    v_days := LEAST(GREATEST(COALESCE(p_days, 30), 7), 90);

    v_today := (now() AT TIME ZONE 'Asia/Jakarta')::DATE;
    v_start_date := v_today - (v_days - 1);

    -- 1. TRANSACTION ACTIVITY TREND
    WITH calendar AS (
        SELECT generate_series(
            v_start_date::TIMESTAMP,
            v_today::TIMESTAMP,
            INTERVAL '1 day'
        )::DATE AS activity_date
    ),
    daily_transactions AS (
        SELECT
            (t.posted_at AT TIME ZONE 'Asia/Jakarta')::DATE AS activity_date,
            COUNT(*) FILTER (
                WHERE t.transaction_type = 'RECEIVING'
            ) AS receiving,
            COUNT(*) FILTER (
                WHERE t.transaction_type = 'ISSUE'
            ) AS issue,
            COUNT(*) FILTER (
                WHERE t.transaction_type = 'RETURN'
            ) AS return_count,
            COUNT(*) FILTER (
                WHERE t.transaction_type = 'TRANSFER'
            ) AS transfer,
            COUNT(*) FILTER (
                WHERE t.transaction_type = 'ADJUSTMENT'
            ) AS adjustment
        FROM public.transactions t
        WHERE t.transaction_status = 'POSTED'
          AND t.posted_at >= (
              v_start_date::TIMESTAMP AT TIME ZONE 'Asia/Jakarta'
          )
          AND t.posted_at < (
              (v_today + 1)::TIMESTAMP AT TIME ZONE 'Asia/Jakarta'
          )
        GROUP BY 1
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'date', to_char(c.activity_date, 'YYYY-MM-DD'),
                'receiving', COALESCE(d.receiving, 0),
                'issue', COALESCE(d.issue, 0),
                'return', COALESCE(d.return_count, 0),
                'transfer', COALESCE(d.transfer, 0),
                'adjustment', COALESCE(d.adjustment, 0),
                'total',
                    COALESCE(d.receiving, 0)
                    + COALESCE(d.issue, 0)
                    + COALESCE(d.return_count, 0)
                    + COALESCE(d.transfer, 0)
                    + COALESCE(d.adjustment, 0)
            )
            ORDER BY c.activity_date
        ),
        '[]'::JSONB
    )
    INTO v_transaction_trend
    FROM calendar c
    LEFT JOIN daily_transactions d
        ON d.activity_date = c.activity_date;

    -- 2. INVENTORY BY STOCK STATUS
    WITH statuses AS (
        SELECT unnest(ARRAY[
            'AVAILABLE',
            'RESERVED',
            'QUARANTINE',
            'IN_TRANSIT'
        ]) AS stock_status
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'status', s.stock_status,
                'quantity', COALESCE(b.total_quantity, 0),
                'balanceRecords', COALESCE(b.balance_records, 0)
            )
            ORDER BY s.stock_status
        ),
        '[]'::JSONB
    )
    INTO v_stock_status
    FROM statuses s
    LEFT JOIN (
        SELECT
            stock_status,
            SUM(quantity_on_hand) AS total_quantity,
            COUNT(*) AS balance_records
        FROM public.inventory_balance
        GROUP BY stock_status
    ) b ON b.stock_status = s.stock_status;

    -- 3. INDIVIDUAL UNIT STATUS
    WITH statuses AS (
        SELECT unnest(ARRAY[
            'IN_STOCK',
            'ASSIGNED',
            'IN_REPAIR',
            'LOST',
            'DISPOSED'
        ]) AS unit_status
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'status', s.unit_status,
                'units', COALESCE(u.total_units, 0)
            )
            ORDER BY s.unit_status
        ),
        '[]'::JSONB
    )
    INTO v_unit_status
    FROM statuses s
    LEFT JOIN (
        SELECT
            unit_status,
            COUNT(*) AS total_units
        FROM public.unit_register
        GROUP BY unit_status
    ) u ON u.unit_status = s.unit_status;

    -- 4. FINAL RESPONSE
    RETURN jsonb_build_object(
        'ok', TRUE,
        'periodDays', v_days,
        'fromDate', to_char(v_start_date, 'YYYY-MM-DD'),
        'toDate', to_char(v_today, 'YYYY-MM-DD'),
        'transactionTrend', v_transaction_trend,
        'stockStatus', v_stock_status,
        'unitStatus', v_unit_status,
        'generatedAt', to_char(
            now() AT TIME ZONE 'Asia/Jakarta',
            'YYYY-MM-DD"T"HH24:MI:SS'
        )
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.wms_get_dashboard_data()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_total_items INTEGER := 0;
    v_tracked_units INTEGER := 0;
    v_assigned_units INTEGER := 0;
    v_low_stock_items INTEGER := 0;
    v_recent_tx JSONB := '[]'::jsonb;
    v_low_stock_preview JSONB := '[]'::jsonb;
BEGIN
    -- Dashboard is readable by SUPER_ADMIN, ADMIN, and VIEWER.
    PERFORM public.wms_require_permission('dashboard', 'READ');

    SELECT COUNT(*)
    INTO v_total_items
    FROM public.items
    WHERE is_active = true;

    SELECT COUNT(*)
    INTO v_tracked_units
    FROM public.unit_register
    WHERE unit_status <> 'DISPOSED';

    SELECT COUNT(*)
    INTO v_assigned_units
    FROM public.unit_register
    WHERE unit_status = 'ASSIGNED';

    WITH qty_avail AS (
        SELECT
            i.item_id,
            i.item_code,
            i.item_name,
            i.minimum_stock,
            COALESCE(
                SUM(b.quantity_on_hand) FILTER (
                    WHERE b.stock_status = 'AVAILABLE'
                ),
                0
            ) AS available_qty
        FROM public.items i
        LEFT JOIN public.inventory_balance b
            ON b.item_id = i.item_id
        WHERE i.is_active = true
          AND i.tracking_method = 'QUANTITY'
        GROUP BY
            i.item_id,
            i.item_code,
            i.item_name,
            i.minimum_stock
    ),
    low_rows AS (
        SELECT *
        FROM qty_avail
        WHERE minimum_stock > 0
          AND available_qty <= minimum_stock
        ORDER BY
            (available_qty - minimum_stock) ASC,
            item_name ASC
    )
    SELECT
        (SELECT COUNT(*) FROM low_rows),
        COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'itemName', item_name,
                        'itemCode', item_code,
                        'availableQty', available_qty,
                        'minimumStock', minimum_stock
                    )
                )
                FROM (
                    SELECT *
                    FROM low_rows
                    LIMIT 8
                ) lr
            ),
            '[]'::jsonb
        )
    INTO
        v_low_stock_items,
        v_low_stock_preview;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'transactionNo', transaction_no,
                'type', transaction_type,
                'date', public.wms_fmt_dt(
                    transaction_date,
                    'DD Mon YYYY'
                ),
                'status', transaction_status,
                'createdBy', COALESCE(
                    NULLIF(created_by, ''),
                    NULLIF(posted_by, ''),
                    '-'
                )
            )
        ),
        '[]'::jsonb
    )
    INTO v_recent_tx
    FROM (
        SELECT
            transaction_no,
            transaction_type,
            transaction_date,
            transaction_status,
            created_by,
            posted_by
        FROM public.transactions
        ORDER BY
            transaction_date DESC,
            created_at DESC
        LIMIT 8
    ) tx;

    RETURN jsonb_build_object(
        'ok', true,
        'metrics', jsonb_build_object(
            'totalItems', v_total_items,
            'trackedUnits', v_tracked_units,
            'lowStockItems', v_low_stock_items,
            'assignedUnits', v_assigned_units
        ),
        'recentTransactions', v_recent_tx,
        'lowStockPreview', v_low_stock_preview,
        'generatedAt', to_char(
            now() AT TIME ZONE 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS"Z"'
        )
    );
END;
$function$;

COMMENT ON FUNCTION public.wms_get_dashboard_data()
IS 'Returns dashboard summary data after enforcing dashboard READ permission.';

COMMENT ON FUNCTION public.wms_get_dashboard_analytics(integer)
IS 'Returns dashboard analytics after enforcing dashboard READ permission.';
