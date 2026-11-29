(function () {
  "use strict";
  const PAGE_SIZE = 100;
  const state = { page: 0, requestId: 0, report: null, catalogLoaded: false };
  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
  const num = value => (Number(value) || 0).toLocaleString("id-ID", { maximumFractionDigits: 3 });
  function today() { return new Intl.DateTimeFormat("en-CA", { timeZone:"Asia/Jakarta", year:"numeric", month:"2-digit", day:"2-digit" }).format(new Date()); }
  function dateOffset(days) { const d = new Date(today() + "T12:00:00+07:00"); d.setDate(d.getDate() - days); return new Intl.DateTimeFormat("en-CA", { timeZone:"Asia/Jakarta", year:"numeric", month:"2-digit", day:"2-digit" }).format(d); }
  function client() { const c = window.WMS_AUTH && window.WMS_AUTH.client; if (!c) throw new Error("Koneksi Supabase tidak tersedia. Silakan login ulang."); return c; }
  async function rpc(name, params) { const r = await client().rpc(name, params); if (r.error) throw new Error(r.error.message || "Gagal mengambil Transaction Reports."); if (!r.data || r.data.ok === false) throw new Error((r.data && r.data.message) || "Respons Transaction Reports tidak valid."); return r.data; }

  function init() {
    const root = $("page-content"); if (!root) return;
    state.page = 0; state.report = null; state.catalogLoaded = false;
    root.innerHTML =
      '<section class="wms-tr-page">' +
      '<header class="wms-tr-heading"><div><div class="wms-tr-eyebrow">REPORTING · TRANSACTIONS</div><h1>Transaction Reports</h1><p>Riwayat dokumen transaksi, status, item, kuantitas, dan lokasi. Mencakup Draft maupun transaksi Posted.</p></div><div class="wms-tr-actions"><button type="button" class="wms-tr-button" id="tr-back">← Inventory Reports</button><button type="button" class="wms-tr-button primary" id="tr-refresh">↻ Refresh Report</button></div></header>' +
      '<div id="tr-error" class="wms-tr-alert hidden" role="alert"></div>' +
      '<section class="wms-tr-panel"><div class="wms-tr-filters">' +
      '<label>Dari tanggal<input id="tr-from" type="date" value="' + dateOffset(29) + '"></label><label>Sampai tanggal<input id="tr-to" type="date" value="' + today() + '"></label>' +
      '<label>Jenis transaksi<select id="tr-type"><option value="">Semua jenis</option><option value="RECEIVING">Receiving</option><option value="ISSUE">Issue</option><option value="RETURN">Return</option><option value="TRANSFER">Transfer</option><option value="ADJUSTMENT">Adjustment</option></select></label>' +
      '<label>Status transaksi<select id="tr-status"><option value="">Semua status</option><option value="DRAFT">Draft</option><option value="POSTED">Posted</option><option value="CANCELLED">Cancelled</option></select></label>' +
      '<label>Item<select id="tr-item"><option value="">Semua item</option></select></label><label>Lokasi<select id="tr-location"><option value="">Semua lokasi</option></select></label>' +
      '<label class="tr-search">Pencarian<input id="tr-search" type="search" placeholder="No. transaksi, referensi, item, serial, atau pembuat..." autocomplete="off"></label>' +
      '<div class="wms-tr-filter-actions"><button type="button" class="wms-tr-button primary" id="tr-apply">Terapkan Filter</button><button type="button" class="wms-tr-button" id="tr-reset">Reset</button></div></div></section>' +
      '<section class="wms-tr-kpis"><article><span>Total Transactions</span><strong id="tr-kpi-total">—</strong><small>Seluruh dokumen dalam filter</small></article><article><span>Posted</span><strong id="tr-kpi-posted">—</strong><small>Sudah diposting</small></article><article><span>Draft</span><strong id="tr-kpi-draft">—</strong><small>Belum memengaruhi stok</small></article><article><span>Cancelled</span><strong id="tr-kpi-cancelled">—</strong><small>Dokumen dibatalkan</small></article></section>' +
      '<section class="wms-tr-breakdowns"><article class="wms-tr-panel"><div class="wms-tr-panel-head"><div><h2>By Transaction Type</h2><p>Jumlah dokumen dan kuantitas detail per jenis</p></div></div><div id="tr-by-type" class="wms-tr-breakdown-body">Memuat...</div></article><article class="wms-tr-panel"><div class="wms-tr-panel-head"><div><h2>By Transaction Status</h2><p>Distribusi status dokumen</p></div></div><div id="tr-by-status" class="wms-tr-breakdown-body">Memuat...</div></article></section>' +
      '<section class="wms-tr-panel"><div class="wms-tr-panel-head"><div><h2>Transaction Register</h2><p>Gunakan tombol Detail untuk membuka rincian item pada dokumen</p></div><span class="wms-tr-readonly">READ ONLY</span></div><div class="wms-tr-meta"><span id="tr-count">Menunggu data...</span><span id="tr-period"></span></div>' +
      '<div class="wms-tr-table-wrap"><table class="wms-tr-table" id="tr-table"><thead><tr><th>Tanggal</th><th>No. Transaksi</th><th>Jenis</th><th>Status</th><th>Referensi</th><th>Tujuan</th><th class="num">Baris</th><th class="num">Kuantitas</th><th>Dibuat Oleh</th><th>Posted At</th><th></th></tr></thead><tbody id="tr-body"><tr><td colspan="11" class="empty">Memuat laporan...</td></tr></tbody></table></div>' +
      '<footer class="wms-tr-footer"><span id="tr-page-label">Page 1</span><div><button type="button" class="wms-tr-button" id="tr-prev" disabled>← Sebelumnya</button><button type="button" class="wms-tr-button" id="tr-next" disabled>Berikutnya →</button><button type="button" class="wms-tr-button" id="tr-export" disabled>Export CSV</button><button type="button" class="wms-tr-button" id="tr-print">Print</button></div></footer>' +
      '<p class="wms-tr-note">Laporan bersifat read-only. Kuantitas mengikuti nilai quantity pada transaction details; unit individual ditampilkan terpisah pada rincian. Export CSV mencakup transaksi pada halaman yang sedang dibuka.</p></section></section>';

    $("tr-back").addEventListener("click", () => { if (typeof window.initWmsInventoryReportsPage === "function") window.initWmsInventoryReportsPage(); });
    $("tr-refresh").addEventListener("click", load);
    $("tr-apply").addEventListener("click", () => { state.page = 0; load(); });
    $("tr-reset").addEventListener("click", () => { $("tr-from").value = dateOffset(29); $("tr-to").value = today(); ["tr-type","tr-status","tr-item","tr-location","tr-search"].forEach(id => $(id).value = ""); state.page = 0; load(); });
    $("tr-prev").addEventListener("click", () => { if (state.page > 0) { state.page--; load(); } });
    $("tr-next").addEventListener("click", () => { state.page++; load(); });
    $("tr-export").addEventListener("click", exportCsv);
    $("tr-print").addEventListener("click", function () { if (window.WMS_REPORT_OUTPUT) window.WMS_REPORT_OUTPUT.printTable({ tableId: "tr-table", title: "Transaction Reports", subtitle: $("tr-period").textContent + " · " + $("tr-count").textContent }); });
    $("tr-body").addEventListener("click", event => {
      const button = event.target.closest("[data-tr-detail]"); if (!button) return;
      const panel = $("tr-detail-" + button.getAttribute("data-tr-detail")); if (!panel) return;
      const opening = panel.classList.contains("hidden"); panel.classList.toggle("hidden", !opening); button.textContent = opening ? "Tutup" : "Detail";
    });
    loadCatalog().then(load).catch(showError);
  }

  async function loadCatalog() {
    if (state.catalogLoaded) return;
    const results = await Promise.all([rpc("wms_get_items_catalog"), rpc("wms_get_inventory_management_catalog")]);
    $("tr-item").innerHTML = '<option value="">Semua item</option>' + (results[0].items || []).map(x => '<option value="' + esc(x.item_id) + '">' + esc((x.item_code || "") + " · " + (x.item_name || "")) + '</option>').join("");
    $("tr-location").innerHTML = '<option value="">Semua lokasi</option>' + (results[1].locations || []).map(x => '<option value="' + esc(x.location_id) + '">' + esc((x.location_code || "") + " · " + (x.location_name || "")) + '</option>').join("");
    state.catalogLoaded = true;
  }
  async function load() {
    const id = ++state.requestId, button = $("tr-refresh"); if (!button) return;
    button.disabled = true; button.textContent = "Memuat..."; $("tr-error").classList.add("hidden"); $("tr-error").textContent = "";
    $("tr-body").innerHTML = '<tr><td colspan="11" class="empty">Mengambil data transaksi...</td></tr>';
    try {
      await loadCatalog();
      const data = await rpc("wms_get_transaction_report", {
        p_from_date: $("tr-from").value || null, p_to_date: $("tr-to").value || null,
        p_transaction_type: $("tr-type").value, p_transaction_status: $("tr-status").value,
        p_item_id: $("tr-item").value, p_location_id: $("tr-location").value,
        p_search: $("tr-search").value.trim(), p_limit: PAGE_SIZE, p_offset: state.page * PAGE_SIZE
      });
      if (id !== state.requestId || !$("tr-body")) return;
      state.report = data; render(data);
    } catch (error) { if (id === state.requestId) showError(error); }
    finally { if (id === state.requestId && $("tr-refresh")) { button.disabled = false; button.textContent = "↻ Refresh Report"; } }
  }
  function showError(error) { const box = $("tr-error"); if (!box) return; box.textContent = error && error.message ? error.message : String(error); box.classList.remove("hidden"); $("tr-body").innerHTML = '<tr><td colspan="11" class="empty">Laporan gagal dimuat. Periksa pesan error di atas.</td></tr>'; }
  function breakdown(id, rows, key, detail) {
    $(id).innerHTML = rows.length ? rows.map(row => '<div class="wms-tr-breakdown-row"><strong>' + esc(String(row[key] || "UNKNOWN").replace(/_/g, " ")) + '</strong><span>' + esc(detail(row)) + '</span></div>').join("") : '<div class="wms-tr-empty">Tidak ada data.</div>';
  }
  function render(data) {
    const s = data.summary || {}, rows = Array.isArray(data.rows) ? data.rows : [];
    $("tr-kpi-total").textContent = num(s.totalTransactions); $("tr-kpi-posted").textContent = num(s.postedTransactions);
    $("tr-kpi-draft").textContent = num(s.draftTransactions); $("tr-kpi-cancelled").textContent = num(s.cancelledTransactions);
    breakdown("tr-by-type", data.byType || [], "transactionType", x => num(x.transactions) + " transaksi · " + num(x.totalQuantity) + " qty");
    breakdown("tr-by-status", data.byStatus || [], "transactionStatus", x => num(x.transactions) + " transaksi");
    $("tr-body").innerHTML = rows.length ? rows.map(rowHtml).join("") : '<tr><td colspan="11" class="empty">Tidak ada transaksi pada periode/filter yang dipilih.</td></tr>';
    const total = Number(data.totalRows || 0), start = total ? state.page * PAGE_SIZE + 1 : 0, end = Math.min((state.page + 1) * PAGE_SIZE, total);
    $("tr-count").textContent = start + "–" + end + " dari " + num(total) + " transaksi";
    $("tr-period").textContent = (data.fromDate || $("tr-from").value) + " — " + (data.toDate || $("tr-to").value);
    $("tr-page-label").textContent = "Page " + (state.page + 1) + " · " + num(total) + " records";
    $("tr-prev").disabled = state.page <= 0; $("tr-next").disabled = (state.page + 1) * PAGE_SIZE >= total; $("tr-export").disabled = !rows.length;
  }
  function rowHtml(row) {
    const details = Array.isArray(row.details) ? row.details : [];
    const detailRows = details.map(d => {
      const item = [d.itemCode, d.itemName].filter(Boolean).join(" · ") || d.itemId || "—";
      const unit = [d.unitCode, d.serialNumber ? "SN " + d.serialNumber : "", d.assetTag ? "Tag " + d.assetTag : ""].filter(Boolean).join(" · ");
      return '<tr><td>' + num(d.lineNo) + '</td><td><strong>' + esc(item) + '</strong>' + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</td><td class="num">' + num(d.quantity) + '</td><td>' + esc(d.uomId || "—") + '</td><td>' + esc(d.fromLocationName || d.fromLocationId || "—") + '</td><td>' + esc(d.toLocationName || d.toLocationId || "—") + '</td><td>' + esc(d.fromStockStatus || "—") + ' → ' + esc(d.toStockStatus || "—") + '</td><td>' + esc(d.conditionStatus || "—") + '</td></tr>';
    }).join("");
    const status = String(row.transactionStatus || "").toLowerCase(), id = esc(row.transactionId);
    return '<tr><td>' + esc(row.transactionDate || "—") + '</td><td><strong class="mono">' + esc(row.transactionNo || "—") + '</strong></td><td>' + esc(String(row.transactionType || "—").replace(/_/g, " ")) + '</td><td><span class="wms-tr-status ' + esc(status) + '">' + esc(row.transactionStatus || "—") + '</span></td><td>' + esc(row.referenceNo || "—") + '</td><td>' + esc(row.purpose || "—") + '</td><td class="num">' + num(row.detailCount) + '</td><td class="num">' + num(row.totalQuantity) + '</td><td>' + esc(row.createdBy || "—") + '</td><td>' + esc(row.postedAt || "—") + '</td><td><button type="button" class="wms-tr-detail-button" data-tr-detail="' + id + '">Detail</button></td></tr>' +
      '<tr id="tr-detail-' + id + '" class="wms-tr-detail-row hidden"><td colspan="11"><div class="wms-tr-detail-wrap"><div class="wms-tr-detail-heading"><strong>Detail Items</strong><span>' + num(details.length) + ' baris</span></div><div class="wms-tr-detail-table-wrap"><table><thead><tr><th>Line</th><th>Item / Unit</th><th>Qty</th><th>UOM ID</th><th>From</th><th>To</th><th>Stock Status</th><th>Condition</th></tr></thead><tbody>' + (detailRows || '<tr><td colspan="8" class="empty">Tidak ada detail item.</td></tr>') + '</tbody></table></div><div class="wms-tr-detail-meta">Created: ' + esc(row.createdAt || "—") + ' · Posted By: ' + esc(row.postedBy || "—") + ' · Notes: ' + esc(row.notes || "—") + '</div></div></td></tr>';
  }
  function exportCsv() {
    const data = state.report; if (!data || !Array.isArray(data.rows) || !data.rows.length) return;
    const cols = [["transactionNo","Transaction No"],["transactionType","Transaction Type"],["transactionStatus","Status"],["transactionDate","Transaction Date"],["referenceNo","Reference No"],["purpose","Purpose"],["createdBy","Created By"],["createdAt","Created At"],["postedBy","Posted By"],["postedAt","Posted At"],["detailCount","Detail Lines"],["totalQuantity","Total Quantity"]];
    const quote = value => '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
    const lines = [cols.map(c => quote(c[1])).join(",")];
    data.rows.forEach(row => lines.push(cols.map(c => quote(row[c[0]])).join(",")));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type:"text/csv;charset=utf-8;" }), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "transaction-report-" + (data.fromDate || "report") + "-page-" + (state.page + 1) + ".csv";
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }
  window.initWmsTransactionReportsPage = init;
})();