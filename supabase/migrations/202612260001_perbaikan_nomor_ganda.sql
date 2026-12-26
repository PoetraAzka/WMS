-- Perbaikan: nomor TRX / UMV bisa kembar jika dua admin menyimpan bersamaan.
-- Jalankan seluruh isi file ini sekali di Supabase SQL Editor.
-- Hanya menambah penguncian; logika lain dan hak akses fungsi tidak berubah.
-- Aman dijalankan ulang.

DO $migration$
DECLARE
  v_name  text;
  v_def   text;
  v_guard text := 'PERFORM public.wms_require_permission(''assets'', ''WRITE'');';
  v_locks text := $locks$
  -- WMS_NUMBER_LOCK: antre bersama sebelum membuat nomor TRX dan UMV
  PERFORM pg_advisory_xact_lock(hashtext(
    'wms_tx_no_TRX-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD') || '-'
  ));
  PERFORM pg_advisory_xact_lock(hashtext('wms_unit_move_lock'));$locks$;
BEGIN
  FOREACH v_name IN ARRAY ARRAY[
    'wms_receive_individual_units',
    'wms_record_individual_unit_movement'
  ]
  LOOP
    SELECT pg_get_functiondef(p.oid)
      INTO STRICT v_def
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = v_name;

    IF position('WMS_NUMBER_LOCK' in v_def) > 0 THEN
      RAISE NOTICE '% sudah diperbaiki, dilewati.', v_name;
      CONTINUE;
    END IF;

    IF position(v_guard in v_def) = 0 THEN
      RAISE EXCEPTION 'Baris hak akses tidak ditemukan di %. Tidak ada yang diubah.', v_name;
    END IF;

    EXECUTE replace(v_def, v_guard, v_guard || v_locks);
    RAISE NOTICE '% berhasil diperbaiki.', v_name;
  END LOOP;
END;
$migration$;

-- Cek apakah sudah ada nomor kembar di data (hasil kosong = aman).
SELECT 'transaksi' AS jenis, transaction_no AS nomor, count(*) AS jumlah
FROM public.transactions
GROUP BY transaction_no
HAVING count(*) > 1
UNION ALL
SELECT 'pergerakan unit', movement_no, count(*)
FROM public.unit_movements
GROUP BY movement_no
HAVING count(*) > 1;
