(function () {
  "use strict";
  const state = { page: 0, limit: 100, requestId: 0, catalog: false, report: null };
  const $ = function (id) { return document.getElementById(id); };
  const nf = function (v) { return (Number(v) || 0).toLocaleString("id-ID", { maximumFractionDigits: 3 }); };
  const esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };
  function today() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
  function dateOffset(days) { const d = new Date(today() + "T12:00:00+07:00"); d.setDate(d.getDate() - days); return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(d); }
  function client() { const c = window.WMS_AUTH && window.WMS_AUTH.client; if (!c) throw new Error("Koneksi Supabase tidak tersedia. Silakan login ulang."); return c; }
  async function rpc(name, params) { const res = await client().rpc(name, params); if (res.error) throw new Error(res.error.message || "Gagal mengambil data laporan."); if (!res.data || res.data.ok === false) throw new Error((res.data && res.data.message) || "Respons laporan tidak valid."); return res.data; }

  function init() {
    const root = $("page-content"); if (!root) return;
    state.page = 0;
    root.innerHTML =
      '<section class="wms-imr-page">' +
        '<header class="wms-imr-heading"><div><div class="wms-imr-eyebrow">REPORTING · INVENTORY MOVEMENT</div><h1>Inventory Movement Reports</h1><p>Histori pergerakan stok Quantity Tracking dan unit Individual Tracking. Data transaksi POSTED, bersifat read-only.</p></div>' +
        '<div class="wms-imr-actions"><button type="button" class="wms-imr-button" id="imr-back">← Inventory Reports</button><button type="button" class="wms-imr-button primary" id="imr-refresh">↻ Refresh</button></div></header>' +
        '<div id="imr-error" class="wms-imr-alert hidden" role="alert"></div>' +
        '<section class="wms-imr-panel"><div class="wms-imr-filter-grid">' +
          '<label>Dari tanggal<input id="imr-from" type="date" value="' + dateOffset(29) + '"></label>' +
          '<label>Sampai tanggal<input id="imr-to" type="date" value="' + today() + '"></label>' +
          '<label>Jenis transaksi<select id="imr-type"><option value="">Semua jenis</option><option value="RECEIVING">Receiving</option><option value="ISSUE">Issue</option><option value="RETURN">Return</option><option value="TRANSFER">Transfer</option><option value="ADJUSTMENT">Adjustment</option></select></label>' +
          '<label>Item<select id="imr-item"><option value="">Semua item</option></select></label>' +
          '<label>Lokasi<select id="imr-location"><option value="">Semua lokasi</option></select></label>' +
          '<label>Status stok<select id="imr-status"><option value="">Semua status</option><option value="AVAILABLE">Available</option><option value="RESERVED">Reserved</option><option value="QUARANTINE">Quarantine</option><option value="IN_TRANSIT">In Transit</option></select></label>' +
          '<label class="imr-search">Pencarian<input id="imr-search" type="search" placeholder="No. transaksi, item, serial, movement..." autocomplete="off"></label>' +
          '<div class="wms-imr-filter-actions"><button type="button" class="wms-imr-button primary" id="imr-apply">Terapkan Filter</button><button type="button" class="wms-imr-button" id="imr-reset">Reset</button></div>' +
        '</div></section>' +
        '<section class="wms-imr-kpis"><article><span>Total Entries</span><strong id="imr-kpi-entries">—</strong><small>Baris pergerakan dalam periode/filter</small></article>' +
        '<article><span>Transactions</span><strong id="imr-kpi-transactions">—</strong><small>Dokumen transaksi POSTED</small></article>' +
        '<article><span>Quantity In / Out</span><strong id="imr-kpi-quantity">—</strong><small id="imr-kpi-net">Net movement: —</small></article>' +
        '<article><span>Individual Units Moved</span><strong id="imr-kpi-units">—</strong><small id="imr-kpi-individual">Individual movements: —</small></article></section>' +
        '<section class="wms-imr-panel"><div class="wms-imr-panel-head"><div><h2>Movement History</h2><p>Gabungan ledger kuantitas dan histori unit individual.</p></div><span class="wms-imr-readonly">READ ONLY</span></div>' +
        '<div class="wms-imr-meta"><span id="imr-count">Menunggu data...</span><span id="imr-period"></span></div>' +
        '<div class="wms-imr-table-wrap"><table class="wms-imr-table" id="imr-table"><thead><tr><th>Posted At</th><th>Transaction</th><th>Movement</th><th>Item / Unit</th><th>Location</th><th>Tracking</th><th class="num">Qty / Units</th><th>Stock / Unit Status</th><th>Posted By</th></tr></thead><tbody id="imr-body"><tr><td colspan="9" class="empty">Memuat laporan...</td></tr></tbody></table></div>' +
        '<footer class="wms-imr-footer"><span id="imr-page-label">Page 1</span><div><button type="button" class="wms-imr-button" id="imr-prev" disabled>← Sebelumnya</button><button type="button" class="wms-imr-button" id="imr-next" disabled>Berikutnya →</button><button type="button" class="wms-imr-button" id="imr-export">Export CSV</button><button type="button" class="wms-imr-button" id="imr-print">Print</button></div></footer>' +
        '<p class="wms-imr-note">Quantity Tracking dihitung dari inventory ledger. Individual Tracking dihitung sebagai unit, bukan kuantitas ledger; karena itu nilai Quantity In/Out dapat tetap 0 ketika periode hanya berisi pergerakan unit individual. Filter tanggal menggunakan waktu posting (posted_at).</p></section></section>';

    $("imr-back").addEventListener("click", function () { if (typeof window.initWmsInventoryReportsPage === "function") window.initWmsInventoryReportsPage(); });
    $("imr-refresh").addEventListener("click", load);
    $("imr-apply").addEventListener("click", function () { state.page = 0; load(); });
    $("imr-reset").addEventListener("click", function () {
      $("imr-from").value = dateOffset(29); $("imr-to").value = today(); $("imr-type").value = ""; $("imr-item").value = ""; $("imr-location").value = ""; $("imr-status").value = ""; $("imr-search").value = ""; state.page = 0; load();
    });
    $("imr-prev").addEventListener("click", function () { if (state.page > 0) { state.page--; load(); } });
    $("imr-next").addEventListener("click", function () { state.page++; load(); });
    $("imr-export").addEventListener("click", exportCsv);
    $("imr-print").addEventListener("click", function () { if (window.WMS_REPORT_OUTPUT) window.WMS_REPORT_OUTPUT.printTable({ tableId: "imr-table", title: "Inventory Movement Reports", subtitle: $("imr-period").textContent + " · " + $("imr-count").textContent }); });
    loadCatalog().then(load).catch(showError);
  }
  async function loadCatalog() {
    const results = await Promise.all([rpc("wms_get_items_catalog"), rpc("wms_get_inventory_management_catalog")]);
    const items = results[0].items || [], locations = results[1].locations || [];
    $("imr-item").innerHTML = '<option value="">Semua item</option>' + items.map(function (x) { return '<option value="' + esc(x.item_id) + '">' + esc((x.item_code || "") + " · " + (x.item_name || "")) + '</option>'; }).join("");
    $("imr-location").innerHTML = '<option value="">Semua lokasi</option>' + locations.map(function (x) { return '<option value="' + esc(x.location_id) + '">' + esc((x.location_code || "") + " · " + (x.location_name || "")) + '</option>'; }).join("");
    state.catalog = true;
  }
  async function load() {
    const id = ++state.requestId, btn = $("imr-refresh"), error = $("imr-error");
    if (!btn) return;
    btn.disabled = true; btn.textContent = "Memuat..."; error.classList.add("hidden"); error.textContent = "";
    $("imr-body").innerHTML = '<tr><td colspan="9" class="empty">Mengambil histori pergerakan...</td></tr>';
    try {
      if (!state.catalog) await loadCatalog();
      const params = {
        p_from_date: $("imr-from").value || null, p_to_date: $("imr-to").value || null,
        p_transaction_type: $("imr-type").value, p_item_id: $("imr-item").value,
        p_location_id: $("imr-location").value, p_stock_status: $("imr-status").value,
        p_search: $("imr-search").value.trim(), p_limit: state.limit, p_offset: state.page * state.limit
      };
      const data = await rpc("wms_get_inventory_movement_report", params);
      if (id !== state.requestId || !$("imr-body")) return;
      state.report = data; render(data);
    } catch (err) { if (id === state.requestId) showError(err); }
    finally { if (id === state.requestId && $("imr-refresh")) { btn.disabled = false; btn.textContent = "↻ Refresh"; } }
  }
  function showError(err) {
    const box = $("imr-error"); if (!box) return;
    box.textContent = err && err.message ? err.message : String(err); box.classList.remove("hidden");
    $("imr-body").innerHTML = '<tr><td colspan="9" class="empty">Laporan gagal dimuat. Periksa pesan error di atas.</td></tr>';
  }
  function render(data) {
    const s = data.summary || {}, rows = Array.isArray(data.rows) ? data.rows : [];
    $("imr-kpi-entries").textContent = nf(s.totalEntries);
    $("imr-kpi-transactions").textContent = nf(s.totalTransactions);
    $("imr-kpi-quantity").textContent = nf(s.quantityIn) + " / " + nf(s.quantityOut);
    $("imr-kpi-net").textContent = "Net movement: " + nf(s.netMovement);
    $("imr-kpi-units").textContent = nf(s.individualUnitsMoved);
    $("imr-kpi-individual").textContent = "Individual movements: " + nf(s.individualMovements);
    $("imr-count").textContent = nf(data.totalRows) + " total records · " + nf(rows.length) + " ditampilkan";
    $("imr-period").textContent = (data.fromDate || $("imr-from").value) + " — " + (data.toDate || $("imr-to").value);
    $("imr-page-label").textContent = "Page " + (state.page + 1);
    $("imr-prev").disabled = state.page <= 0;
    $("imr-next").disabled = (state.page + 1) * state.limit >= Number(data.totalRows || 0);
    $("imr-body").innerHTML = rows.length ? rows.map(rowHtml).join("") : '<tr><td colspan="9" class="empty">Tidak ada pergerakan pada periode/filter yang dipilih.</td></tr>';
  }
  function rowHtml(r) {
    const individual = String(r.trackingMethod || r.sourceType || "").toUpperCase() === "INDIVIDUAL";
    const txNo = r.transactionNo || r.movementNo || "-", move = r.movementType || r.transactionType || "-";
    const item = [r.itemCode, r.itemName].filter(Boolean).join(" · ") || "-";
    const unit = [r.unitCode, r.serialNumber ? "SN " + r.serialNumber : ""].filter(Boolean).join(" · ");
    const location = r.locationName || r.toLocationName || r.fromLocationName || "-";
    const qty = individual ? nf(r.unitCount || 1) + " unit" : nf(r.quantityDelta);
    const status = r.stockStatus || r.toStockStatus || r.toStatus || "-";
    return "<tr><td>" + esc(r.postedAt || r.eventAt || "-") + "</td><td><strong>" + esc(txNo) + "</strong><small>" + esc(r.transactionType || "-") + "</small></td><td>" + esc(move) + "</td><td><strong>" + esc(item) + "</strong>" + (unit ? "<small>" + esc(unit) + "</small>" : "") + "</td><td>" + esc(location) + "</td><td><span class='imr-chip " + (individual ? "individual" : "quantity") + "'>" + (individual ? "INDIVIDUAL" : "QUANTITY") + "</span></td><td class='num'>" + esc(qty) + "</td><td>" + esc(status) + "</td><td>" + esc(r.postedBy || r.recordedBy || "-") + "</td></tr>";
  }
  function exportCsv() {
    const data = state.report;
    if (!data || !Array.isArray(data.rows) || !data.rows.length) { showError(new Error("Tidak ada baris pada halaman ini untuk diekspor.")); return; }
    const cols = ["postedAt","transactionNo","transactionType","movementNo","movementType","trackingMethod","itemCode","itemName","unitCode","serialNumber","locationCode","locationName","stockStatus","quantityDelta","unitCount","postedBy","purpose"];
    const quote = function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; };
    const csv = [cols.join(","), ...data.rows.map(function (r) { return cols.map(function (k) { return quote(r[k]); }).join(","); })].join("\r\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" }), url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "inventory-movement-" + (data.fromDate || "report") + "-page-" + (state.page + 1) + ".csv";
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }
  window.initWmsInventoryMovementReportsPage = init;
})();