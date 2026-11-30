(function () {
  "use strict";

  const MAX_ROWS = 500;
  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  const MAX_PREVIEW_ROWS = 500;
  const FIELDS = [
    { key: "action", label: "Action", header: "action" },
    { key: "item_code", label: "Item Code", header: "itemcode", required: true, max: 80 },
    { key: "item_name", label: "Item Name", header: "itemname", required: true, max: 150 },
    { key: "category_code", label: "Category Code", header: "categorycode", required: true, max: 80 },
    { key: "item_type", label: "Item Type", header: "itemtype", required: true, max: 40 },
    { key: "base_uom_code", label: "Base UOM Code", header: "baseuomcode", required: true, max: 80 },
    { key: "brand", label: "Brand", header: "brand", max: 100 },
    { key: "specification", label: "Specification", header: "specification", max: 1000 },
    { key: "minimum_stock", label: "Minimum Stock", header: "minimumstock" },
    { key: "reorder_quantity", label: "Reorder Quantity", header: "reorderquantity" },
    { key: "serial_required", label: "Serial Required", header: "serialrequired" }
  ];

  const state = {
    rows: [],
    validRows: [],
    errors: [],
    finalErrors: [],
    categories: [],
    uoms: [],
    items: [],
    isBusy: false,
    fileName: ""
  };

  let modal = null;
  let observer = null;

  function getXlsx() {
    if (!window.XLSX || !window.XLSX.utils) {
      throw new Error("Library Excel belum dimuat. Muat ulang halaman WMS.");
    }
    return window.XLSX;
  }

  function normalizeHeader(value) {
    return String(value == null ? "" : value).trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function normalizeCode(value) {
    return String(value == null ? "" : value).trim().toUpperCase();
  }

  function readCell(sheet, rowIndex, columnIndex) {
    return sheet[getXlsx().utils.encode_cell({ r: rowIndex, c: columnIndex })] || null;
  }

  function readCellText(sheet, rowIndex, columnIndex) {
    const cell = readCell(sheet, rowIndex, columnIndex);
    if (!cell) return "";
    const value = cell.w !== undefined ? cell.w : cell.v;
    return value == null ? "" : String(value).trim();
  }

  function syncImportButton() {
    const addButton = document.getElementById("master-add-button");
    const actions = addButton && addButton.closest(".master-actions");
    if (!addButton || !actions) return;

    let button = document.getElementById("wms-import-items-trigger");
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.id = "wms-import-items-trigger";
      button.className = "btn btn-secondary wms-xlsx-import-trigger";
      button.textContent = "⇧ Import Excel";
      button.title = "Import dan update master Items dari Excel";
      addButton.insertAdjacentElement("afterend", button);
    }
    const itemsTab = document.querySelector('[data-master-tab="items"]');
    button.hidden = !(itemsTab && itemsTab.classList.contains("active"));
  }

  function createModal() {
    if (modal && document.body.contains(modal)) return modal;
    modal = document.createElement("div");
    modal.id = "wms-item-import-modal";
    modal.className = "wms-xlsx-backdrop";
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    modal.innerHTML = [
      '<section class="wms-xlsx-dialog" role="dialog" aria-modal="true" aria-labelledby="wms-item-xlsx-title">',
      ' <header class="wms-xlsx-header"><div><div class="wms-xlsx-eyebrow">MASTER DATA · ITEMS</div><h2 id="wms-item-xlsx-title">Import & Update Items dari Excel</h2><p>Periksa data dan hasil validasi sebelum menyimpan ke WMS.</p></div><button type="button" class="wms-xlsx-icon-button" data-item-xlsx-close aria-label="Tutup">×</button></header>',
      ' <div class="wms-xlsx-content">',
      '  <div class="wms-xlsx-toolbar"><button type="button" class="btn btn-secondary" id="wms-item-xlsx-template">↓ Download Template</button><label class="wms-xlsx-file-label" for="wms-item-xlsx-file">Pilih file .xlsx</label><input id="wms-item-xlsx-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></div>',
      '  <div class="wms-xlsx-guidance">Action INSERT hanya menambah kode baru; UPDATE hanya memperbarui kode yang sudah ada; AUTO menambah jika belum ada dan memperbarui jika sudah ada. Item Code menjadi kunci pencocokan. Kolom opsional yang kosong akan dikosongkan saat update; angka kosong menjadi 0 dan Serial Required kosong menjadi FALSE. Status aktif tidak diubah oleh import.</div>',
      '  <div id="wms-item-xlsx-status" class="wms-xlsx-status" role="status" aria-live="polite">Download template atau pilih file Excel untuk memulai.</div>',
      '  <div id="wms-item-xlsx-summary" class="wms-xlsx-summary" hidden></div>',
      '  <div id="wms-item-xlsx-preview" class="wms-xlsx-preview"></div>',
      '  <div id="wms-item-xlsx-result" class="wms-xlsx-result" hidden></div>',
      ' </div>',
      ' <footer class="wms-xlsx-footer"><button type="button" class="btn btn-secondary" data-item-xlsx-close>Tutup</button><button type="button" class="btn btn-primary" id="wms-item-xlsx-submit" disabled>Import Data Valid</button></footer>',
      '</section>'
    ].join("");
    document.body.appendChild(modal);

    modal.addEventListener("click", function (event) {
      if (event.target === modal) closeModal();
    });
    modal.querySelectorAll("[data-item-xlsx-close]").forEach(function (button) {
      button.addEventListener("click", closeModal);
    });
    modal.querySelector("#wms-item-xlsx-template").addEventListener("click", downloadTemplate);
    modal.querySelector("#wms-item-xlsx-file").addEventListener("change", handleFileSelection);
    modal.querySelector("#wms-item-xlsx-submit").addEventListener("click", importValidRows);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && modal && !modal.hidden) closeModal();
    });
    return modal;
  }

  function setStatus(message, type) {
    const el = modal && modal.querySelector("#wms-item-xlsx-status");
    if (!el) return;
    el.className = "wms-xlsx-status" + (type ? " " + type : "");
    el.textContent = String(message || "");
  }

  function setBusy(busy) {
    state.isBusy = Boolean(busy);
    if (!modal) return;
    modal.querySelectorAll("[data-item-xlsx-close]").forEach(function (button) { button.disabled = state.isBusy; });
    const submit = modal.querySelector("#wms-item-xlsx-submit");
    if (submit && state.isBusy) {
      submit.disabled = true;
      submit.textContent = "Mengimport...";
    }
  }

  function resetState() {
    state.rows = [];
    state.validRows = [];
    state.errors = [];
    state.finalErrors = [];
    state.categories = [];
    state.uoms = [];
    state.items = [];
    state.fileName = "";
    const input = modal.querySelector("#wms-item-xlsx-file");
    const status = modal.querySelector("#wms-item-xlsx-status");
    const summary = modal.querySelector("#wms-item-xlsx-summary");
    const preview = modal.querySelector("#wms-item-xlsx-preview");
    const result = modal.querySelector("#wms-item-xlsx-result");
    const submit = modal.querySelector("#wms-item-xlsx-submit");
    if (input) input.value = "";
    if (status) {
      status.className = "wms-xlsx-status";
      status.textContent = "Memuat referensi Categories, UOM, dan Items...";
    }
    if (summary) { summary.hidden = true; summary.replaceChildren(); }
    if (preview) preview.replaceChildren();
    if (result) { result.hidden = true; result.replaceChildren(); }
    if (submit) { submit.disabled = true; submit.textContent = "Import Data Valid"; }
    state.isBusy = false;
  }

  async function loadReferenceData() {
    const auth = window.WMS_AUTH;
    if (!auth || !auth.client) throw new Error("Koneksi Supabase tidak tersedia. Silakan login ulang.");
    const responses = await Promise.all([
      auth.client.rpc("wms_get_master_data_catalog"),
      auth.client.rpc("wms_get_items_catalog")
    ]);
    if (responses[0].error) throw new Error(responses[0].error.message || "Gagal memuat Categories dan UOM.");
    if (responses[1].error) throw new Error(responses[1].error.message || "Gagal memuat Items.");
    const master = responses[0].data;
    const items = responses[1].data;
    if (!master || master.ok !== true || !Array.isArray(master.categories) || !Array.isArray(master.uoms)) {
      throw new Error("Respons katalog Categories/UOM tidak valid.");
    }
    if (!items || items.ok !== true || !Array.isArray(items.items)) {
      throw new Error("Respons katalog Items tidak valid.");
    }
    state.categories = master.categories;
    state.uoms = master.uoms;
    state.items = items.items;
  }

  async function openModal() {
    const current = createModal();
    resetState();
    current.hidden = false;
    current.setAttribute("aria-hidden", "false");
    try {
      await loadReferenceData();
      setStatus("Referensi berhasil dimuat. Gunakan template terbaru agar kode kategori dan satuan sesuai.", "success");
    } catch (error) {
      setStatus(error.message || "Gagal memuat referensi.", "error");
    }
  }

  function closeModal() {
    if (!modal || state.isBusy) return;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }

  function downloadTemplate() {
    try {
      const XLSX = getXlsx();
      if (!state.categories.length || !state.uoms.length) {
        throw new Error("Referensi Categories dan UOM belum tersedia. Tutup lalu buka kembali Import Items.");
      }
      const workbook = XLSX.utils.book_new();
      const categoryById = new Map(state.categories.map(function (row) {
        return [String(row.category_id || ""), row];
      }));
      const uomById = new Map(state.uoms.map(function (row) {
        return [String(row.uom_id || ""), row];
      }));
      const itemRows = [[
        "Action", "Item Code", "Item Name", "Category Code", "Item Type",
        "Base UOM Code", "Brand", "Specification", "Minimum Stock",
        "Reorder Quantity", "Serial Required"
      ]];

      state.items.forEach(function (item) {
        const category = categoryById.get(String(item.category_id || "")) || {};
        const uom = uomById.get(String(item.base_uom_id || "")) || {};
        itemRows.push([
          "AUTO",
          String(item.item_code || ""),
          String(item.item_name || ""),
          String(item.category_code || category.category_code || ""),
          String(item.item_type || ""),
          String(item.base_uom_code || uom.uom_code || ""),
          String(item.brand || ""),
          String(item.specification || ""),
          item.minimum_stock == null ? 0 : item.minimum_stock,
          item.reorder_quantity == null ? 0 : item.reorder_quantity,
          item.serial_required === true ? "TRUE" : "FALSE"
        ]);
      });

      const itemSheet = XLSX.utils.aoa_to_sheet(itemRows);
      itemSheet["!cols"] = [
        { wch: 14 }, { wch: 20 }, { wch: 30 }, { wch: 20 }, { wch: 22 },
        { wch: 18 }, { wch: 22 }, { wch: 42 }, { wch: 16 }, { wch: 18 }, { wch: 18 }
      ];
      itemSheet["!autofilter"] = { ref: "A1:K" + itemRows.length };
      XLSX.utils.book_append_sheet(workbook, itemSheet, "Items");

      const instructions = XLSX.utils.aoa_to_sheet([
        ["PETUNJUK IMPORT & UPDATE ITEMS WMS"], [""],
        ["Kolom", "Wajib", "Keterangan"],
        ["Action", "Tidak", "INSERT = tambah jika Item Code belum ada; UPDATE = perbarui jika sudah ada; AUTO = tambah jika belum ada, perbarui jika sudah ada. Kosong berarti AUTO."],
        ["Item Code", "Ya", "Kode unik barang dari sistem lama. Menjadi kunci pencocokan. UPDATE tidak mengubah Item Code."],
        ["Item Name", "Ya", "Nama item, maksimal 150 karakter."],
        ["Category Code", "Ya", "Harus sesuai Category Code pada sheet Referensi. Untuk item baru harus aktif; item lama boleh mempertahankan kategori nonaktif yang sama. "],
        ["Item Type", "Ya", "CONSUMABLE, NON_CONSUMABLE, atau FIXED_ASSET."],
        ["Base UOM Code", "Ya", "Harus sesuai UOM Code pada sheet Referensi. Untuk item baru harus aktif; item lama boleh mempertahankan UOM nonaktif yang sama."],
        ["Brand", "Tidak", "Maksimal 100 karakter. Kosong saat UPDATE akan menghapus nilai Brand."],
        ["Specification", "Tidak", "Maksimal 1000 karakter. Kosong saat UPDATE akan menghapus Specification."],
        ["Minimum Stock", "Tidak", "Angka >= 0. Kosong dianggap 0."],
        ["Reorder Quantity", "Tidak", "Angka >= 0. Kosong dianggap 0."],
        ["Serial Required", "Tidak", "TRUE atau FALSE. Kosong dianggap FALSE. Tidak boleh TRUE untuk CONSUMABLE."],
        [""], ["ATURAN PENTING"],
        ["1", "Maksimal 500 baris data dalam satu file. Baris kosong diabaikan."],
        ["2", "Item ID tidak diisi dan tidak berubah saat UPDATE."],
        ["3", "Status aktif item yang sudah ada tidak diubah. Item baru dibuat aktif."],
        ["4", "Item Type tidak dapat diubah jika item sudah memiliki unit, saldo, ledger, atau riwayat transaksi."],
        ["5", "Import hanya mengubah master Items. Unit, saldo, ledger, dan transaksi historis tidak diubah."],
        ["6", "Periksa preview. Hanya baris valid yang dikirim ke server. Baris gagal dapat diunduh sebagai laporan."],
        ["7", "Simpan kode seperti 00123 sebagai Text agar nol di depan tidak hilang."]
      ]);
      instructions["!cols"] = [{ wch: 25 }, { wch: 16 }, { wch: 115 }];
      XLSX.utils.book_append_sheet(workbook, instructions, "Petunjuk");

      const referenceRows = [["Category Code", "Category Name", "Status"]];
      state.categories.forEach(function (row) {
        referenceRows.push([row.category_code || "", row.category_name || "", row.is_active ? "ACTIVE" : "INACTIVE"]);
      });
      referenceRows.push([""], ["UOM Code", "UOM Name", "Status"]);
      state.uoms.forEach(function (row) {
        referenceRows.push([row.uom_code || "", row.uom_name || "", row.is_active ? "ACTIVE" : "INACTIVE"]);
      });
      const reference = XLSX.utils.aoa_to_sheet(referenceRows);
      reference["!cols"] = [{ wch: 24 }, { wch: 38 }, { wch: 16 }];
      XLSX.utils.book_append_sheet(workbook, reference, "Referensi");
      XLSX.writeFile(workbook, "Template_Import_Update_Items_WMS.xlsx", { compression: true });
      setStatus("Template berhasil dibuat dengan " + state.items.length + " data Items dari database. Setiap baris existing menggunakan Action AUTO; sheet Referensi berisi Category Code dan UOM Code.", "success");
    } catch (error) {
      setStatus(error.message || "Template gagal dibuat.", "error");
    }
  }

  async function handleFileSelection(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    resetPreviewOnly();
    if (!/\.xlsx$/i.test(file.name)) {
      setStatus("Format file harus .xlsx. Gunakan template WMS.", "error");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setStatus("Ukuran file melebihi batas 5 MB.", "error");
      return;
    }
    try {
      if (!state.categories.length || !state.uoms.length) await loadReferenceData();
      setStatus("Membaca file Excel dan memvalidasi data Items...", "loading");
      state.fileName = file.name;
      const XLSX = getXlsx();
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
      const sheetName = workbook.SheetNames && workbook.SheetNames[0];
      if (!sheetName) throw new Error("Workbook tidak memiliki sheet.");
      const sheet = workbook.Sheets[sheetName];
      if (!sheet || !sheet["!ref"]) throw new Error("Sheet Items kosong.");
      const range = XLSX.utils.decode_range(sheet["!ref"]);
      if (range.e.r - range.s.r > 2000 || range.e.c - range.s.c > 100) {
        throw new Error("Area Excel terlalu besar. Gunakan template WMS.");
      }
      const indexes = {};
      const duplicates = [];
      for (let col = range.s.c; col <= range.e.c; col += 1) {
        const header = normalizeHeader(readCellText(sheet, range.s.r, col));
        const field = FIELDS.find(function (item) { return item.header === header; });
        if (!field) continue;
        if (Object.prototype.hasOwnProperty.call(indexes, field.key)) duplicates.push(field.label);
        else indexes[field.key] = col;
      }
      if (duplicates.length) throw new Error("Header duplikat: " + duplicates.join(", "));
      const missing = FIELDS.filter(function (field) {
        return field.key !== "action" && !Object.prototype.hasOwnProperty.call(indexes, field.key);
      });
      if (missing.length) throw new Error("Kolom wajib template belum lengkap: " + missing.map(function (field) { return field.label; }).join(", "));

      const parsed = [];
      for (let rowIndex = range.s.r + 1; rowIndex <= range.e.r; rowIndex += 1) {
        const values = {};
        const formulaFields = [];
        FIELDS.forEach(function (field) {
          const col = Object.prototype.hasOwnProperty.call(indexes, field.key) ? indexes[field.key] : -1;
          const cell = col >= 0 ? readCell(sheet, rowIndex, col) : null;
          if (cell && cell.f) formulaFields.push(field.label);
          values[field.key] = col >= 0 ? readCellText(sheet, rowIndex, col) : "";
        });
        if (FIELDS.every(function (field) { return !values[field.key]; })) continue;
        parsed.push({ row: rowIndex + 1, values: values, formulaFields: formulaFields });
      }
      if (!parsed.length) throw new Error("Tidak ada baris data pada sheet pertama.");
      if (parsed.length > MAX_ROWS) throw new Error("Maksimal " + MAX_ROWS + " baris data per file.");
      buildPreview(parsed);
    } catch (error) {
      setStatus(error.message || "File Excel gagal dibaca.", "error");
    }
  }

  function resetPreviewOnly() {
    state.rows = [];
    state.validRows = [];
    state.errors = [];
    state.finalErrors = [];
    const summary = modal.querySelector("#wms-item-xlsx-summary");
    const preview = modal.querySelector("#wms-item-xlsx-preview");
    const result = modal.querySelector("#wms-item-xlsx-result");
    const submit = modal.querySelector("#wms-item-xlsx-submit");
    if (summary) { summary.hidden = true; summary.replaceChildren(); }
    if (preview) preview.replaceChildren();
    if (result) { result.hidden = true; result.replaceChildren(); }
    if (submit) submit.disabled = true;
  }

  function buildPreview(parsedRows) {
    const codeCounts = new Map();
    parsedRows.forEach(function (row) {
      const key = normalizeCode(row.values.item_code);
      if (key) codeCounts.set(key, (codeCounts.get(key) || 0) + 1);
    });
    const categoryMap = new Map(state.categories.map(function (row) { return [normalizeCode(row.category_code), row]; }));
    const uomMap = new Map(state.uoms.map(function (row) { return [normalizeCode(row.uom_code), row]; }));
    const itemMap = new Map(state.items.map(function (row) { return [normalizeCode(row.item_code), row]; }));

    state.rows = parsedRows.map(function (row) {
      const v = row.values;
      const errors = [];
      if (row.formulaFields.length) errors.push("Formula tidak diizinkan pada: " + row.formulaFields.join(", "));
      const action = String(v.action || "AUTO").trim().toUpperCase();
      const type = String(v.item_type || "").trim().toUpperCase();
      const code = normalizeCode(v.item_code);
      const existing = itemMap.get(code);
      if (!["INSERT", "UPDATE", "AUTO"].includes(action)) errors.push("Action harus INSERT, UPDATE, atau AUTO.");
      FIELDS.forEach(function (field) {
        const value = String(v[field.key] == null ? "" : v[field.key]).trim();
        if (field.required && !value) errors.push(field.label + " wajib diisi.");
        if (field.max && value.length > field.max) errors.push(field.label + " melebihi " + field.max + " karakter.");
      });
      if (code && codeCounts.get(code) > 1) errors.push("Item Code duplikat di dalam file.");
      if (action === "INSERT" && existing) errors.push("Item Code sudah terdaftar. Gunakan UPDATE atau AUTO.");
      if (action === "UPDATE" && !existing) errors.push("Item Code belum terdaftar. Gunakan INSERT atau AUTO.");
      const category = categoryMap.get(normalizeCode(v.category_code));
      if (!category) errors.push("Category Code tidak ditemukan.");
      else if (category.is_active !== true) errors.push("Category tidak aktif.");
      const uom = uomMap.get(normalizeCode(v.base_uom_code));
      if (!uom) errors.push("Base UOM Code tidak ditemukan.");
      else if (uom.is_active !== true) errors.push("Base UOM tidak aktif.");
      if (!["CONSUMABLE", "NON_CONSUMABLE", "FIXED_ASSET"].includes(type)) errors.push("Item Type tidak valid.");
      if (type === "CONSUMABLE" && ["TRUE", "YES", "Y", "1"].includes(String(v.serial_required).trim().toUpperCase())) {
        errors.push("Serial Required tidak boleh TRUE untuk CONSUMABLE.");
      }
      ["minimum_stock", "reorder_quantity"].forEach(function (key) {
        const raw = String(v[key] || "").trim();
        if (raw && (!Number.isFinite(Number(raw)) || Number(raw) < 0)) {
          errors.push((key === "minimum_stock" ? "Minimum Stock" : "Reorder Quantity") + " harus angka >= 0.");
        }
      });
      const serial = String(v.serial_required || "").trim().toUpperCase();
      if (serial && !["TRUE", "FALSE", "YES", "NO", "Y", "N", "1", "0"].includes(serial)) {
        errors.push("Serial Required harus TRUE atau FALSE.");
      }
      return {
        row: row.row,
        values: v,
        action: action,
        existing: existing || null,
        errors: errors,
        valid: errors.length === 0
      };
    });
    state.validRows = state.rows.filter(function (row) { return row.valid; });
    renderPreview();
    const invalid = state.rows.length - state.validRows.length;
    setStatus("File " + state.fileName + " berhasil dibaca. Periksa hasil validasi sebelum import.", invalid ? "warning" : "success");
  }

  function renderPreview() {
    const summary = modal.querySelector("#wms-item-xlsx-summary");
    const preview = modal.querySelector("#wms-item-xlsx-preview");
    const submit = modal.querySelector("#wms-item-xlsx-submit");
    summary.hidden = false;
    summary.replaceChildren();
    [
      { label: "Total baris", value: state.rows.length, cls: "" },
      { label: "Valid", value: state.validRows.length, cls: "is-valid" },
      { label: "Bermasalah", value: state.rows.length - state.validRows.length, cls: "is-invalid" }
    ].forEach(function (metric) {
      const card = document.createElement("div");
      card.className = "wms-xlsx-metric " + metric.cls;
      const label = document.createElement("span");
      label.textContent = metric.label;
      const value = document.createElement("strong");
      value.textContent = String(metric.value);
      card.appendChild(label);
      card.appendChild(value);
      summary.appendChild(card);
    });

    preview.replaceChildren();
    const title = document.createElement("div");
    title.className = "wms-xlsx-preview-title";
    title.textContent = "Preview data (maksimal " + MAX_PREVIEW_ROWS + " baris)";
    preview.appendChild(title);
    const wrapper = document.createElement("div");
    wrapper.className = "wms-xlsx-table-wrap";
    const table = document.createElement("table");
    table.className = "wms-xlsx-table";
    const thead = document.createElement("thead");
    const head = document.createElement("tr");
    ["Baris", "Action", "Item Code", "Item Name", "Category", "Type", "UOM", "Validasi"].forEach(function (name) {
      const th = document.createElement("th"); th.textContent = name; head.appendChild(th);
    });
    thead.appendChild(head); table.appendChild(thead);
    const tbody = document.createElement("tbody");
    state.rows.slice(0, MAX_PREVIEW_ROWS).forEach(function (row) {
      const tr = document.createElement("tr");
      [row.row, row.action, row.values.item_code, row.values.item_name, row.values.category_code, row.values.item_type, row.values.base_uom_code].forEach(function (value) {
        const td = document.createElement("td"); td.textContent = String(value == null ? "" : value); tr.appendChild(td);
      });
      const status = document.createElement("td");
      status.className = row.valid ? "wms-xlsx-cell-valid" : "wms-xlsx-cell-invalid";
      status.textContent = row.valid ? (row.existing ? "Siap UPDATE" : "Siap INSERT") : row.errors.join(" ");
      tr.appendChild(status); tbody.appendChild(tr);
    });
    table.appendChild(tbody); wrapper.appendChild(table); preview.appendChild(wrapper);
    submit.disabled = state.validRows.length === 0 || state.isBusy;
    submit.textContent = state.validRows.length ? "Import " + state.validRows.length + " Item Valid" : "Tidak Ada Data Valid";
  }

  async function importValidRows() {
    if (state.isBusy || !state.validRows.length) return;
    const invalidCount = state.rows.length - state.validRows.length;
    if (!window.confirm("Proses " + state.validRows.length + " item valid? " + invalidCount + " baris bermasalah akan dilewati. Item Code lama dipertahankan saat UPDATE.")) return;
    const auth = window.WMS_AUTH;
    if (!auth || !auth.client) { setStatus("Koneksi Supabase tidak tersedia. Silakan login ulang.", "error"); return; }
    setBusy(true);
    setStatus("Mengirim data Items ke Supabase. Jangan tutup halaman...", "loading");
    const payload = state.validRows.map(function (row) {
      const v = row.values;
      return {
        _row_number: row.row,
        action: row.action,
        item_code: String(v.item_code || "").trim(),
        item_name: String(v.item_name || "").trim(),
        category_code: String(v.category_code || "").trim(),
        item_type: String(v.item_type || "").trim().toUpperCase(),
        base_uom_code: String(v.base_uom_code || "").trim(),
        brand: String(v.brand || "").trim(),
        specification: String(v.specification || "").trim(),
        minimum_stock: String(v.minimum_stock || "").trim(),
        reorder_quantity: String(v.reorder_quantity || "").trim(),
        serial_required: String(v.serial_required || "").trim()
      };
    });
    let completed = false;
    try {
      const response = await auth.client.rpc("wms_import_items", { p_rows: payload });
      if (response.error) throw new Error(response.error.message || "RPC Import Items gagal.");
      const result = response.data;
      if (!result || result.ok !== true) throw new Error("Respons Import Items dari server tidak valid.");
      state.finalErrors = state.rows.filter(function (row) { return !row.valid; }).map(function (row) {
        return { row: row.row, item_code: row.values.item_code, item_name: row.values.item_name, error: row.errors.join(" ") };
      }).concat(Array.isArray(result.errors) ? result.errors : []);
      showResult(result, invalidCount);
      completed = true;
      const reload = document.getElementById("master-reload");
      if (reload) reload.click();
    } catch (error) {
      setStatus(error.message || "Import Items gagal.", "error");
    } finally {
      state.isBusy = false;
      modal.querySelectorAll("[data-item-xlsx-close]").forEach(function (button) { button.disabled = false; });
      const submit = modal.querySelector("#wms-item-xlsx-submit");
      if (submit) {
        submit.disabled = completed || state.validRows.length === 0;
        submit.textContent = completed ? "Import Selesai" : "Coba Import Lagi";
      }
    }
  }

  function showResult(result, skipped) {
    const box = modal.querySelector("#wms-item-xlsx-result");
    box.hidden = false;
    box.replaceChildren();
    const title = document.createElement("strong"); title.textContent = "Hasil Import"; box.appendChild(title);
    const summary = document.createElement("p");
    summary.textContent = "Ditambahkan: " + Number(result.inserted || 0) +
      " · Diperbarui: " + Number(result.updated || 0) +
      " · Dilewati saat validasi: " + Number(skipped || 0) +
      " · Gagal saat penyimpanan: " + Number(result.failed || 0);
    box.appendChild(summary);
    if (Number(result.audit_warnings || 0) > 0) {
      const warning = document.createElement("p"); warning.className = "wms-xlsx-warning";
      warning.textContent = Number(result.audit_warnings) + " item tersimpan tetapi Audit Log gagal ditulis. Periksa Audit Log.";
      box.appendChild(warning);
    }
    if (state.finalErrors.length) {
      const button = document.createElement("button");
      button.type = "button"; button.className = "btn btn-secondary";
      button.textContent = "↓ Download Laporan Baris Bermasalah";
      button.addEventListener("click", downloadErrorReport);
      box.appendChild(button);
    }
    const hasErrors = Number(result.failed || 0) || Number(skipped || 0);
    setStatus(hasErrors ? "Import selesai dengan sebagian baris dilewati atau gagal. Periksa laporan." : "Import Items berhasil diselesaikan.", Number(result.audit_warnings || 0) ? "warning" : (hasErrors ? "warning" : "success"));
  }

  function downloadErrorReport() {
    if (!state.finalErrors.length) return;
    try {
      const XLSX = getXlsx();
      const rows = [["Excel Row", "Item Code", "Item Name", "Reason"]];
      state.finalErrors.forEach(function (item) {
        rows.push([item.row || "", item.item_code || "", item.item_name || "", item.error || "Tidak diketahui"]);
      });
      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet(rows);
      sheet["!cols"] = [{ wch: 12 }, { wch: 22 }, { wch: 34 }, { wch: 90 }];
      XLSX.utils.book_append_sheet(workbook, sheet, "Baris Bermasalah");
      XLSX.writeFile(workbook, "Laporan_Import_Items_Bermasalah.xlsx", { compression: true });
    } catch (error) {
      setStatus(error.message || "Laporan gagal dibuat.", "error");
    }
  }

  function bindGlobalEvents() {
    document.addEventListener("click", function (event) {
      const trigger = event.target.closest("#wms-import-items-trigger");
      if (trigger) {
        event.preventDefault();
        openModal();
        return;
      }
      if (event.target.closest("[data-master-tab]")) window.setTimeout(syncImportButton, 0);
    });
    const page = document.getElementById("page-content");
    if (page && window.MutationObserver) {
      observer = new MutationObserver(syncImportButton);
      observer.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    }
    syncImportButton();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindGlobalEvents, { once: true });
  } else {
    bindGlobalEvents();
  }

  window.WMS_ITEM_EXCEL_IMPORT = {
    version: "1.0.0",
    getCounts: function () {
      return { total: state.rows.length, valid: state.validRows.length, invalid: state.rows.length - state.validRows.length };
    }
  };
})();
