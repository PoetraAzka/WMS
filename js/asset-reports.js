(function () {
  "use strict";

  const PAGE_SIZE = 100;
  const state = { data: null, page: 0, requestId: 0, filters: {} };
  const STATUS_LABELS = {
    IN_STOCK: "In Stock", ASSIGNED: "Assigned", IN_REPAIR: "In Repair",
    LOST: "Lost", DISPOSED: "Disposed"
  };
  const WARRANTY_LABELS = {
    ACTIVE: "Active", EXPIRING: "Expiring", EXPIRED: "Expired",
    NO_DATE: "No Warranty Date", NONE: "No Warranty Date"
  };

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }
  function num(value) {
    return (Number(value) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
  }
  function labelStatus(value) {
    const key = String(value || "").toUpperCase();
    return STATUS_LABELS[key] || key.replace(/_/g, " ") || "-";
  }
  function labelWarranty(value) {
    const key = String(value || "").toUpperCase();
    return WARRANTY_LABELS[key] || key.replace(/_/g, " ") || "-";
  }
  function client() {
    const c = window.WMS_AUTH && window.WMS_AUTH.client;
    if (!c) throw new Error("Koneksi Supabase tidak tersedia. Silakan login ulang.");
    return c;
  }
  async function rpc(params) {
    const result = await client().rpc("wms_get_asset_report", params);
    if (result.error) throw new Error(result.error.message || "Gagal mengambil Asset Reports.");
    if (!result.data || result.data.ok === false) {
      throw new Error((result.data && result.data.message) || "Respons Asset Reports tidak valid.");
    }
    return result.data;
  }

  function init() {
    const root = $("page-content");
    if (!root) return;
    state.page = 0;
    state.filters = {};
    root.innerHTML =
      '<section class="wms-ar-page">' +
        '<header class="wms-ar-heading">' +
          '<div><div class="wms-ar-eyebrow">REPORTING · ASSET MANAGEMENT</div><h1>Asset Reports</h1>' +
          '<p>Register aset individual, distribusi status dan kondisi, lokasi, custodian, serta monitoring garansi. Data bersifat read-only.</p></div>' +
          '<div class="wms-ar-actions"><button type="button" class="wms-ar-button" id="ar-back">← Inventory Reports</button><button type="button" class="wms-ar-button primary" id="ar-refresh">↻ Refresh Report</button></div>' +
        '</header>' +
        '<div id="ar-error" class="wms-ar-alert hidden" role="alert"></div>' +
        '<div id="ar-loading" class="wms-ar-loading">Mengambil data aset...</div>' +
        '<section class="wms-ar-kpis">' +
          '<article><span>Total Registered Units</span><strong id="ar-kpi-total">—</strong><small>Seluruh unit individual</small></article>' +
          '<article><span>In Stock</span><strong id="ar-kpi-stock">—</strong><small>Unit tersedia di lokasi</small></article>' +
          '<article><span>Assigned</span><strong id="ar-kpi-assigned">—</strong><small>Unit dengan custodian</small></article>' +
          '<article class="attention"><span>Warranty Expiring</span><strong id="ar-kpi-expiring">—</strong><small>Perlu ditindaklanjuti</small></article>' +
        '</section>' +
        '<section class="wms-ar-panel">' +
          '<div class="wms-ar-panel-head"><div><h2>Asset Register & Monitoring</h2><p>Filter daftar aset dan lihat posisi terkini setiap unit.</p></div><span class="wms-ar-readonly">READ ONLY</span></div>' +
          '<div class="wms-ar-filters">' +
            '<label class="ar-search">Pencarian<input id="ar-search" type="search" placeholder="Kode unit, item, serial, asset tag..." autocomplete="off"></label>' +
            '<label>Status Unit<select id="ar-status"><option value="">Semua status</option></select></label>' +
            '<label>Condition<select id="ar-condition"><option value="">Semua kondisi</option></select></label>' +
            '<label>Lokasi<select id="ar-location"><option value="">Semua lokasi</option></select></label>' +
            '<label>Custodian<select id="ar-custodian"><option value="">Semua custodian</option></select></label>' +
            '<label>Status Garansi<select id="ar-warranty"><option value="">Semua status garansi</option></select></label>' +
            '<label>Acquisition From<input id="ar-from" type="date"></label>' +
            '<label>Acquisition To<input id="ar-to" type="date"></label>' +
            '<div class="wms-ar-filter-actions"><button type="button" class="wms-ar-button primary" id="ar-apply">Terapkan Filter</button><button type="button" class="wms-ar-button" id="ar-reset">Reset</button></div>' +
          '</div>' +
          '<div class="wms-ar-table-meta"><span id="ar-count">0 records</span><span id="ar-updated">Menunggu data</span></div>' +
          '<div class="wms-ar-table-wrap"><table class="wms-ar-table" id="ar-table"><thead><tr>' +
            '<th>Unit Code</th><th>Item</th><th>Serial Number</th><th>Asset Tag</th><th>Status</th><th>Condition</th><th>Location</th><th>Custodian</th><th>Warranty</th>' +
          '</tr></thead><tbody id="ar-rows"><tr><td class="empty" colspan="9">Memuat data...</td></tr></tbody></table></div>' +
          '<div class="wms-ar-pagination"><button type="button" class="wms-ar-button" id="ar-prev">← Previous</button><span id="ar-page-label">Page 1</span><button type="button" class="wms-ar-button" id="ar-next">Next →</button><button type="button" class="wms-ar-button" id="ar-export">Export CSV</button><button type="button" class="wms-ar-button" id="ar-print">Print</button></div>' +
          '<div class="wms-ar-footnote">Sumber: unit_register, items, locations, persons, dan unit_movements. Laporan ini menampilkan kondisi aset terkini; histori pergerakan individual tersedia pada detail Asset Management.</div>' +
        '</section>' +
        '<section class="wms-ar-breakdowns">' +
          '<article class="wms-ar-panel"><div class="wms-ar-panel-head"><div><h2>By Unit Status</h2><p>Distribusi unit berdasarkan status saat ini.</p></div></div><div id="ar-by-status" class="wms-ar-breakdown"></div></article>' +
          '<article class="wms-ar-panel"><div class="wms-ar-panel-head"><div><h2>By Condition</h2><p>Ringkasan kondisi fisik aset.</p></div></div><div id="ar-by-condition" class="wms-ar-breakdown"></div></article>' +
          '<article class="wms-ar-panel"><div class="wms-ar-panel-head"><div><h2>Warranty Monitoring</h2><p>Status masa garansi aset.</p></div></div><div id="ar-by-warranty" class="wms-ar-breakdown"></div></article>' +
          '<article class="wms-ar-panel"><div class="wms-ar-panel-head"><div><h2>Top Locations</h2><p>Jumlah unit pada setiap lokasi.</p></div></div><div id="ar-by-location" class="wms-ar-breakdown"></div></article>' +
          '<article class="wms-ar-panel"><div class="wms-ar-panel-head"><div><h2>Top Custodians</h2><p>Jumlah unit berdasarkan pemegang aset.</p></div></div><div id="ar-by-custodian" class="wms-ar-breakdown"></div></article>' +
        '</section>' +
      '</section>';

    $("ar-back").addEventListener("click", function () {
      if (typeof window.initWmsInventoryReportsPage === "function") window.initWmsInventoryReportsPage();
    });
    $("ar-refresh").addEventListener("click", function () { load(false); });
    $("ar-apply").addEventListener("click", function () { state.page = 0; load(true); });
    $("ar-reset").addEventListener("click", resetFilters);
    $("ar-prev").addEventListener("click", function () { if (state.page > 0) { state.page--; load(true); } });
    $("ar-next").addEventListener("click", function () {
      if (state.data && (state.page + 1) * PAGE_SIZE < Number(state.data.totalRows || 0)) { state.page++; load(true); }
    });
    $("ar-export").addEventListener("click", exportCsv);
    $("ar-print").addEventListener("click", function () { if (window.WMS_REPORT_OUTPUT) window.WMS_REPORT_OUTPUT.printTable({ tableId: "ar-table", title: "Asset Reports", subtitle: $("ar-count").textContent + " · " + $("ar-updated").textContent }); });
    load(true);
  }

  function readFilters() {
    return {
      p_search: $("ar-search").value.trim(),
      p_unit_status: $("ar-status").value,
      p_condition_status: $("ar-condition").value,
      p_location_id: $("ar-location").value,
      p_custodian_person_id: $("ar-custodian").value,
      p_warranty_status: $("ar-warranty").value,
      p_acquired_from: $("ar-from").value || null,
      p_acquired_to: $("ar-to").value || null
    };
  }

  function resetFilters() {
    ["ar-search", "ar-status", "ar-condition", "ar-location", "ar-custodian", "ar-warranty", "ar-from", "ar-to"].forEach(function (id) {
      $(id).value = "";
    });
    state.page = 0;
    load(true);
  }

  async function load(applyFilters) {
    const requestId = ++state.requestId;
    const error = $("ar-error"), loading = $("ar-loading"), refresh = $("ar-refresh");
    if (applyFilters) state.filters = readFilters();
    if (error) { error.textContent = ""; error.classList.add("hidden"); }
    if (loading) { loading.textContent = "Mengambil data aset..."; loading.classList.remove("hidden"); }
    if (refresh) { refresh.disabled = true; refresh.textContent = "Loading..."; }
    try {
      const params = Object.assign({}, state.filters, { p_limit: PAGE_SIZE, p_offset: state.page * PAGE_SIZE });
      const data = await rpc(params);
      if (requestId !== state.requestId || !$("ar-rows")) return;
      state.data = data;
      render(data);
      if (loading) loading.classList.add("hidden");
    } catch (err) {
      if (requestId !== state.requestId) return;
      if (loading) loading.classList.add("hidden");
      if (error) { error.textContent = err.message || "Gagal memuat Asset Reports."; error.classList.remove("hidden"); }
      $("ar-rows").innerHTML = '<tr><td class="empty" colspan="9">Data laporan belum dapat dimuat.</td></tr>';
    } finally {
      if (requestId === state.requestId && refresh) { refresh.disabled = false; refresh.textContent = "↻ Refresh Report"; }
    }
  }

  function setOptions(id, items, valueKey, labelFn, firstLabel) {
    const select = $(id), previous = select.value;
    const options = ['<option value="">' + esc(firstLabel) + '</option>'];
    (items || []).forEach(function (item) {
      const value = item[valueKey];
      if (value == null || value === "") return;
      options.push('<option value="' + esc(value) + '">' + esc(labelFn(item)) + '</option>');
    });
    select.innerHTML = options.join("");
    if (Array.from(select.options).some(function (option) { return option.value === previous; })) select.value = previous;
  }

  function populateFilters(data) {
    setOptions("ar-status", data.byStatus, "status", function (x) { return labelStatus(x.status); }, "Semua status");
    setOptions("ar-condition", data.byCondition, "condition", function (x) { return x.condition || "Tidak diketahui"; }, "Semua kondisi");
    setOptions("ar-location", data.byLocation, "locationId", function (x) { return [x.locationCode, x.locationName].filter(Boolean).join(" · ") || x.locationId; }, "Semua lokasi");
    setOptions("ar-custodian", data.byCustodian, "custodianId", function (x) { return x.custodianName || "Tanpa nama"; }, "Semua custodian");
    setOptions("ar-warranty", data.byWarranty, "status", function (x) { return labelWarranty(x.status); }, "Semua status garansi");
  }

  function renderKpis(summary) {
    $("ar-kpi-total").textContent = num(summary.totalUnits);
    $("ar-kpi-stock").textContent = num(summary.inStock);
    $("ar-kpi-assigned").textContent = num(summary.assigned);
    $("ar-kpi-expiring").textContent = num(summary.warrantyExpiring);
  }

  function renderBreakdown(id, rows, key, labelFn) {
    const target = $(id);
    if (!rows || !rows.length) {
      target.innerHTML = '<div class="wms-ar-empty">Tidak ada data.</div>';
      return;
    }
    target.innerHTML = rows.map(function (row) {
      return '<div class="wms-ar-breakdown-row"><span>' + esc(labelFn(row)) + '</span><strong>' + num(row.units) + '</strong></div>';
    }).join("");
  }

  function renderRows(rows) {
    if (!rows || !rows.length) {
      $("ar-rows").innerHTML = '<tr><td class="empty" colspan="9">Tidak ada aset yang sesuai dengan filter.</td></tr>';
      return;
    }
    $("ar-rows").innerHTML = rows.map(function (r) {
      const location = [r.locationCode, r.locationName].filter(Boolean).join(" · ") || "-";
      const custodian = r.custodianName || "-";
      const warranty = labelWarranty(r.warrantyStatus);
      return '<tr>' +
        '<td class="mono"><strong>' + esc(r.unitCode) + '</strong></td>' +
        '<td><strong>' + esc(r.itemCode) + '</strong><small>' + esc(r.itemName) + '</small></td>' +
        '<td class="mono">' + esc(r.serialNumber || "-") + '</td>' +
        '<td class="mono">' + esc(r.assetTag || "-") + '</td>' +
        '<td><span class="ar-pill status-' + esc(String(r.unitStatus || "").toLowerCase()) + '">' + esc(labelStatus(r.unitStatus)) + '</span></td>' +
        '<td>' + esc(r.conditionStatus || "-") + '</td>' +
        '<td>' + esc(location) + '</td>' +
        '<td>' + esc(custodian) + (r.custodianDepartment ? '<small>' + esc(r.custodianDepartment) + '</small>' : '') + '</td>' +
        '<td><span class="ar-pill warranty-' + esc(String(r.warrantyStatus || "").toLowerCase()) + '">' + esc(warranty) + '</span><small>' + esc(r.warrantyExpiry || "—") + '</small></td>' +
      '</tr>';
    }).join("");
  }

  function render(data) {
    const s = data.summary || {};
    renderKpis(s);
    populateFilters(data);
    renderRows(data.rows || []);
    renderBreakdown("ar-by-status", data.byStatus, "status", function (x) { return labelStatus(x.status); });
    renderBreakdown("ar-by-condition", data.byCondition, "condition", function (x) { return x.condition || "Tidak diketahui"; });
    renderBreakdown("ar-by-warranty", data.byWarranty, "status", function (x) { return labelWarranty(x.status); });
    renderBreakdown("ar-by-location", data.byLocation, "location", function (x) { return [x.locationCode, x.locationName].filter(Boolean).join(" · ") || x.locationId || "-"; });
    renderBreakdown("ar-by-custodian", data.byCustodian, "custodian", function (x) { return x.custodianName || "Tanpa custodian"; });
    const total = Number(data.totalRows || 0), start = total ? state.page * PAGE_SIZE + 1 : 0;
    const end = Math.min((state.page + 1) * PAGE_SIZE, total);
    $("ar-count").textContent = start + "–" + end + " dari " + num(total) + " aset";
    $("ar-page-label").textContent = "Page " + (state.page + 1) + " · " + num(total) + " records";
    $("ar-prev").disabled = state.page <= 0;
    $("ar-next").disabled = (state.page + 1) * PAGE_SIZE >= total;
    $("ar-export").disabled = !(data.rows && data.rows.length);
    $("ar-updated").textContent = data.generatedAt ? "Dibuat " + new Date(data.generatedAt).toLocaleString("id-ID") : "Data diperbarui";
  }

  function exportCsv() {
    if (!state.data || !state.data.rows || !state.data.rows.length) return;
    const cols = [
      ["unitCode","Unit Code"],["itemCode","Item Code"],["itemName","Item Name"],
      ["serialNumber","Serial Number"],["assetTag","Asset Tag"],["unitStatus","Unit Status"],
      ["conditionStatus","Condition"],["locationCode","Location Code"],["locationName","Location"],
      ["custodianName","Custodian"],["custodianEmployeeId","Employee ID"],
      ["custodianDepartment","Department"],["custodianVendor","Vendor"],
      ["acquisitionDate","Acquisition Date"],["acquisitionCost","Acquisition Cost"],
      ["warrantyExpiry","Warranty Expiry"],["warrantyStatus","Warranty Status"],["notes","Notes"]
    ];
    const quote = function (value) { return '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"'; };
    const csv = [cols.map(function (x) { return quote(x[1]); }).join(",")].concat(
      state.data.rows.map(function (row) { return cols.map(function (x) { return quote(row[x[0]]); }).join(","); })
    ).join("\r\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "asset-report-page-" + (state.page + 1) + ".csv";
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }

  window.initWmsAssetReportsPage = init;
})();