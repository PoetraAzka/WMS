(function () {
  "use strict";

  const STATUS_LABELS = {
    AVAILABLE: "Available",
    RESERVED: "Reserved",
    QUARANTINE: "Quarantine",
    IN_TRANSIT: "In Transit"
  };
  const STATUS_KEYS = ["AVAILABLE", "RESERVED", "QUARANTINE", "IN_TRANSIT"];
  const state = { data: null, tab: "summary", requestId: 0 };

  function el(id) { return document.getElementById(id); }
  function number(value) {
    return (Number(value) || 0).toLocaleString("id-ID", { maximumFractionDigits: 3 });
  }
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }
  function rpc(name) {
    const client = window.WMS_AUTH && window.WMS_AUTH.client;
    if (!client) return Promise.reject(new Error("Koneksi Supabase belum tersedia. Silakan login ulang."));
    return client.rpc(name).then(function (res) {
      if (res.error) throw new Error(res.error.message || "Gagal mengambil data laporan.");
      if (!res.data || res.data.ok === false) throw new Error((res.data && res.data.message) || "Respons data laporan tidak valid.");
      return res.data;
    });
  }

  function init() {
    const content = el("page-content");
    if (!content) return;
    content.innerHTML = `
      <section class="wms-ir-page">
        <div class="wms-ir-heading">
          <div>
            <div class="wms-ir-eyebrow">REPORTING · INVENTORY</div>
            <h1>Inventory Reports</h1>
            <p>Laporan posisi persediaan berdasarkan item, kategori, lokasi, dan status stok. Data bersifat read-only.</p>
          </div>
          <div class="wms-ir-heading-actions"><button type="button" class="wms-ir-button" id="ir-movement">↗ Movement History</button><button type="button" class="wms-ir-button" id="ir-assets">▧ Asset Reports</button><button type="button" class="wms-ir-button" id="ir-transactions">⇄ Transaction Reports</button><button type="button" class="wms-ir-button" id="ir-export">Export CSV</button><button type="button" class="wms-ir-button" id="ir-print">Print</button><button type="button" class="wms-ir-button primary" id="ir-refresh">↻ Refresh Report</button></div>
        </div>
        <div class="wms-ir-alert hidden" id="ir-error" role="alert"></div>
        <div class="wms-ir-loading" id="ir-loading">Mengambil data inventory...</div>
        <div class="wms-ir-kpis">
          <article><span>Active Quantity Items</span><strong id="ir-kpi-items">—</strong><small>Item aktif dengan Quantity Tracking</small></article>
          <article><span>Total Quantity on Hand</span><strong id="ir-kpi-total">—</strong><small>Seluruh stock status</small></article>
          <article><span>Available Stock</span><strong id="ir-kpi-available">—</strong><small>Status AVAILABLE</small></article>
          <article class="attention"><span>Items Need Attention</span><strong id="ir-kpi-alerts">—</strong><small>Stok Available nol atau di bawah minimum</small></article>
        </div>
        <section class="wms-ir-panel">
          <div class="wms-ir-panel-head">
            <div><h2>Inventory Report Detail</h2><p id="ir-report-caption">Stock Summary · Ringkasan stok per item</p></div>
            <span class="wms-ir-readonly">READ ONLY</span>
          </div>
          <div class="wms-ir-filters">
            <input id="ir-search" type="search" placeholder="Cari kode atau nama item..." autocomplete="off">
            <select id="ir-category" aria-label="Filter kategori"><option value="ALL">Semua Kategori</option></select>
            <select id="ir-location" aria-label="Filter lokasi"><option value="ALL">Semua Lokasi</option></select>
            <select id="ir-status" aria-label="Filter status stok">
              <option value="ALL">Semua Status</option>
              <option value="AVAILABLE">Available</option><option value="RESERVED">Reserved</option>
              <option value="QUARANTINE">Quarantine</option><option value="IN_TRANSIT">In Transit</option>
            </select>
          </div>
          <div class="wms-ir-tabs" role="tablist" aria-label="Jenis laporan">
            <button type="button" class="active" data-ir-tab="summary">Stock Summary</button>
            <button type="button" data-ir-tab="category">By Category</button>
            <button type="button" data-ir-tab="location">By Location</button>
            <button type="button" data-ir-tab="low">Low / Zero Stock</button>
          </div>
          <div class="wms-ir-table-meta"><span id="ir-row-count">0 records</span><span id="ir-as-of">Menunggu data</span></div>
          <div class="wms-ir-table-wrap"><table class="wms-ir-table" id="ir-table"><thead id="ir-thead"></thead><tbody id="ir-tbody"><tr><td class="empty" colspan="8">Memuat data...</td></tr></tbody></table></div>
          <div class="wms-ir-footnote">Sumber data: inventory_balance dan master items. Saldo nol tidak disimpan sebagai baris balance; item aktif tetap ditampilkan pada Stock Summary dan Low / Zero Stock. Laporan ini menunjukkan posisi stok terkini, bukan histori saldo.</div>
        </section>
      </section>`;
    state.tab = "summary";
    el("ir-refresh").addEventListener("click", load);
    el("ir-export").addEventListener("click", function () { if (window.WMS_REPORT_OUTPUT) window.WMS_REPORT_OUTPUT.exportTable({ tableId: "ir-table", title: "Inventory Reports - " + el("ir-report-caption").textContent, filename: "inventory-report-" + state.tab }); });
    el("ir-print").addEventListener("click", function () { if (window.WMS_REPORT_OUTPUT) window.WMS_REPORT_OUTPUT.printTable({ tableId: "ir-table", title: "Inventory Reports - " + el("ir-report-caption").textContent, subtitle: el("ir-as-of").textContent }); });
    el("ir-transactions").addEventListener("click", function () {
      if (typeof window.initWmsTransactionReportsPage === "function") window.initWmsTransactionReportsPage();
      else { const content = el("page-content"); if (content) content.innerHTML = '<div class="error-banner">Transaction Reports controller tidak berhasil dimuat.</div>'; }
    });
    el("ir-assets").addEventListener("click", function () {
      if (typeof window.initWmsAssetReportsPage === "function") window.initWmsAssetReportsPage();
      else { const content = el("page-content"); if (content) content.innerHTML = '<div class="error-banner">Asset Reports controller tidak berhasil dimuat.</div>'; }
    });
    el("ir-movement").addEventListener("click", function () {
      if (typeof window.initWmsInventoryMovementReportsPage === "function") window.initWmsInventoryMovementReportsPage();
      else { const content = el("page-content"); if (content) content.innerHTML = '<div class="error-banner">Inventory Movement Reports controller tidak berhasil dimuat.</div>'; }
    });
    ["ir-search", "ir-category", "ir-location", "ir-status"].forEach(function (id) {
      el(id).addEventListener(id === "ir-search" ? "input" : "change", render);
    });
    document.querySelectorAll("[data-ir-tab]").forEach(function (button) {
      button.addEventListener("click", function () {
        state.tab = button.dataset.irTab;
        document.querySelectorAll("[data-ir-tab]").forEach(function (b) {
          b.classList.toggle("active", b === button);
          b.setAttribute("aria-selected", b === button ? "true" : "false");
        });
        render();
      });
    });
    load();
  }

  async function load() {
    const requestId = ++state.requestId;
    const loading = el("ir-loading");
    const refresh = el("ir-refresh");
    const error = el("ir-error");
    if (loading) { loading.textContent = "Mengambil data inventory..."; loading.classList.remove("hidden"); }
    if (refresh) { refresh.disabled = true; refresh.textContent = "Loading..."; }
    if (error) { error.textContent = ""; error.classList.add("hidden"); }
    try {
      const results = await Promise.all([
        rpc("wms_get_inventory_management_catalog"),
        rpc("wms_get_items_catalog"),
        rpc("wms_get_master_data_catalog")
      ]);
      if (requestId !== state.requestId || !el("ir-tbody")) return;
      const inventory = results[0], masterItems = results[1], master = results[2];
      const itemDetails = new Map((masterItems.items || []).map(function (item) { return [String(item.item_id), item]; }));
      const items = (inventory.items || []).map(function (item) {
        return Object.assign({}, itemDetails.get(String(item.item_id)) || {}, item);
      });
      state.data = {
        items: items,
        balances: inventory.balances || [],
        categories: master.categories || [],
        locations: inventory.locations || [],
        uoms: master.uoms || [],
        generatedAt: new Date()
      };
      populateFilters();
      renderKpis();
      render();
      if (loading) loading.classList.add("hidden");
    } catch (err) {
      if (requestId !== state.requestId) return;
      if (loading) loading.classList.add("hidden");
      if (error) { error.textContent = err.message || "Gagal memuat Inventory Reports."; error.classList.remove("hidden"); }
      el("ir-thead").innerHTML = "";
      el("ir-tbody").innerHTML = '<tr><td class="empty" colspan="8">Data laporan belum dapat dimuat.</td></tr>';
    } finally {
      if (requestId === state.requestId && refresh) { refresh.disabled = false; refresh.textContent = "↻ Refresh Report"; }
    }
  }

  function populateFilters() {
    const data = state.data;
    const category = el("ir-category"), location = el("ir-location");
    const oldCategory = category.value, oldLocation = location.value;
    category.innerHTML = '<option value="ALL">Semua Kategori</option>' + data.categories.map(function (c) {
      return '<option value="' + esc(c.category_id) + '">' + esc(c.category_name) + '</option>';
    }).join("");
    const locations = new Map(data.locations.map(function (l) { return [String(l.location_id), l]; }));
    data.balances.forEach(function (b) {
      if (!locations.has(String(b.location_id))) locations.set(String(b.location_id), {
        location_id: b.location_id, location_name: b.location_name || b.location_id
      });
    });
    location.innerHTML = '<option value="ALL">Semua Lokasi</option>' + Array.from(locations.values()).map(function (l) {
      return '<option value="' + esc(l.location_id) + '">' + esc(l.location_code ? l.location_code + " · " : "") + esc(l.location_name) + '</option>';
    }).join("");
    if (Array.from(category.options).some(function (o) { return o.value === oldCategory; })) category.value = oldCategory;
    if (Array.from(location.options).some(function (o) { return o.value === oldLocation; })) location.value = oldLocation;
  }

  function computedItems() {
    const data = state.data;
    const byItem = new Map();
    data.items.forEach(function (item) {
      byItem.set(String(item.item_id), {
        item: item, available: 0, reserved: 0, quarantine: 0, inTransit: 0, total: 0
      });
    });
    data.balances.forEach(function (balance) {
      const row = byItem.get(String(balance.item_id));
      if (!row) return;
      const qty = Number(balance.quantity_on_hand) || 0;
      row.total += qty;
      const status = String(balance.stock_status || "").toUpperCase();
      if (status === "AVAILABLE") row.available += qty;
      if (status === "RESERVED") row.reserved += qty;
      if (status === "QUARANTINE") row.quarantine += qty;
      if (status === "IN_TRANSIT") row.inTransit += qty;
    });
    return Array.from(byItem.values()).map(function (row) {
      const minimum = Number(row.item.minimum_stock) || 0;
      row.minimum = minimum;
      row.reorder = Number(row.item.reorder_quantity) || 0;
      row.health = row.available <= 0 ? "ZERO" : (minimum > 0 && row.available <= minimum ? "LOW" : "HEALTHY");
      return row;
    });
  }

  function renderKpis() {
    const rows = computedItems();
    const balances = state.data.balances;
    const total = balances.reduce(function (sum, b) { return sum + (Number(b.quantity_on_hand) || 0); }, 0);
    const available = balances.reduce(function (sum, b) {
      return String(b.stock_status).toUpperCase() === "AVAILABLE" ? sum + (Number(b.quantity_on_hand) || 0) : sum;
    }, 0);
    el("ir-kpi-items").textContent = number(rows.length);
    el("ir-kpi-total").textContent = number(total);
    el("ir-kpi-available").textContent = number(available);
    el("ir-kpi-alerts").textContent = number(rows.filter(function (r) { return r.health !== "HEALTHY"; }).length);
  }

  function filteredItems() {
    const query = el("ir-search").value.trim().toLowerCase();
    const category = el("ir-category").value;
    const location = el("ir-location").value;
    const status = el("ir-status").value;
    const itemIdsAtLocation = location === "ALL" ? null : new Set(state.data.balances.filter(function (b) {
      return String(b.location_id) === location;
    }).map(function (b) { return String(b.item_id); }));
    return computedItems(location).filter(function (r) {
      const item = r.item;
      const text = [item.item_code, item.item_name, item.category_name].join(" ").toLowerCase();
      if (query && !text.includes(query)) return false;
      if (category !== "ALL" && String(item.category_id || "") !== category) return false;
      if (itemIdsAtLocation && !itemIdsAtLocation.has(String(item.item_id))) return false;
      if (status !== "ALL" && (Number(r[status.toLowerCase() === "in_transit" ? "inTransit" : status.toLowerCase()]) || 0) <= 0) return false;
      return true;
    });
  }

  function render() {
    if (!state.data) return;
    const rows = filteredItems();
    const caption = {
      summary: "Stock Summary · Ringkasan stok per item",
      category: "Stock by Category · Rekap persediaan per kategori",
      location: "Stock by Location · Rincian saldo per lokasi",
      low: "Low / Zero Stock · Item yang memerlukan perhatian"
    };
    el("ir-report-caption").textContent = caption[state.tab];
    if (state.tab === "summary") renderSummary(rows);
    else if (state.tab === "category") renderCategory(rows);
    else if (state.tab === "location") renderLocation(rows);
    else renderLow(rows);
    el("ir-as-of").textContent = "Diperbarui " + state.data.generatedAt.toLocaleString("id-ID");
  }

  function setTable(headers, rows, emptyText) {
    el("ir-thead").innerHTML = "<tr>" + headers.map(function (h) { return "<th>" + h + "</th>"; }).join("") + "</tr>";
    el("ir-tbody").innerHTML = rows.length ? rows.join("") : '<tr><td class="empty" colspan="' + headers.length + '">' + esc(emptyText) + '</td></tr>';
    el("ir-row-count").textContent = number(rows.length) + " records";
  }

  function renderSummary(rows) {
    const headers = ["Item Code", "Item Name", "Category", "UOM", "Available", "Reserved", "Quarantine", "In Transit", "Total", "Minimum", "Reorder"];
    const data = rows.map(function (r) {
      const i = r.item;
      return "<tr><td class='mono'>" + esc(i.item_code) + "</td><td><strong>" + esc(i.item_name) + "</strong></td><td>" + esc(i.category_name || "-") + "</td><td>" + esc(i.base_uom_name || i.base_uom_id || "-") + "</td><td class='num'>" + number(r.available) + "</td><td class='num'>" + number(r.reserved) + "</td><td class='num'>" + number(r.quarantine) + "</td><td class='num'>" + number(r.inTransit) + "</td><td class='num strong'>" + number(r.total) + "</td><td class='num'>" + number(r.minimum) + "</td><td class='num'>" + number(r.reorder) + "</td></tr>";
    });
    setTable(headers, data, "Tidak ada item yang sesuai dengan filter.");
  }

  function renderCategory(rows) {
    const groups = new Map();
    rows.forEach(function (r) {
      const id = String(r.item.category_id || "UNCATEGORIZED");
      if (!groups.has(id)) groups.set(id, { name: r.item.category_name || "Tanpa Kategori", count: 0, available: 0, total: 0, alerts: 0 });
      const g = groups.get(id); g.count++; g.available += r.available; g.total += r.total;
      if (r.health !== "HEALTHY") g.alerts++;
    });
    const data = Array.from(groups.values()).sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (g) {
      return "<tr><td><strong>" + esc(g.name) + "</strong></td><td class='num'>" + number(g.count) + "</td><td class='num'>" + number(g.available) + "</td><td class='num strong'>" + number(g.total) + "</td><td class='num'>" + number(g.alerts) + "</td></tr>";
    });
    setTable(["Category", "Active Items", "Available", "Total on Hand", "Items Need Attention"], data, "Tidak ada kategori yang sesuai dengan filter.");
  }

  function renderLocation(rows) {
    const allowed = new Set(rows.map(function (r) { return String(r.item.item_id); }));
    const query = el("ir-search").value.trim().toLowerCase();
    const category = el("ir-category").value;
    const location = el("ir-location").value;
    const status = el("ir-status").value;
    const data = state.data.balances.filter(function (b) {
      const item = state.data.items.find(function (i) { return String(i.item_id) === String(b.item_id); });
      if (!item || !allowed.has(String(b.item_id))) return false;
      if (location !== "ALL" && String(b.location_id) !== location) return false;
      if (status !== "ALL" && String(b.stock_status).toUpperCase() !== status) return false;
      const text = [b.item_code, b.item_name, b.location_name].join(" ").toLowerCase();
      if (query && !text.includes(query)) return false;
      if (category !== "ALL" && String(item.category_id || "") !== category) return false;
      return true;
    }).sort(function (a, b) {
      return String(a.location_name).localeCompare(String(b.location_name)) || String(a.item_code).localeCompare(String(b.item_code));
    }).map(function (b) {
      return "<tr><td>" + esc(b.location_name || b.location_id) + "</td><td class='mono'>" + esc(b.item_code) + "</td><td><strong>" + esc(b.item_name) + "</strong></td><td><span class='status " + esc(String(b.stock_status).toLowerCase()) + "'>" + esc(STATUS_LABELS[b.stock_status] || b.stock_status) + "</span></td><td class='num strong'>" + number(b.quantity_on_hand) + "</td><td>" + esc(b.updated_at || "-") + "</td></tr>";
    });
    setTable(["Location", "Item Code", "Item Name", "Stock Status", "Quantity", "Last Updated"], data, "Belum ada saldo pada lokasi/filter yang dipilih.");
  }

  function renderLow(rows) {
    const data = rows.filter(function (r) { return r.health !== "HEALTHY"; }).sort(function (a, b) {
      return (a.available - a.minimum) - (b.available - b.minimum);
    }).map(function (r) {
      const i = r.item;
      const label = r.health === "ZERO" ? "Zero Available" : "Low Stock";
      return "<tr><td class='mono'>" + esc(i.item_code) + "</td><td><strong>" + esc(i.item_name) + "</strong></td><td>" + esc(i.category_name || "-") + "</td><td class='num'>" + number(r.available) + "</td><td class='num'>" + number(r.minimum) + "</td><td class='num'>" + number(r.reorder) + "</td><td><span class='health " + r.health.toLowerCase() + "'>" + label + "</span></td></tr>";
    });
    setTable(["Item Code", "Item Name", "Category", "Available", "Minimum", "Reorder Qty", "Condition"], data, "Tidak ada item dengan stok nol atau di bawah minimum.");
  }

  window.initWmsInventoryReportsPage = init;
})();