(function () {
  "use strict";

  const MAX_ROWS = 100;
  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  const FIELDS = [
    { key: "serial_number", label: "Serial Number", header: "serialnumber", maxLength: 120 },
    { key: "asset_tag", label: "Asset Tag", header: "assettag", maxLength: 120 },
    { key: "notes", label: "Notes", header: "notes", maxLength: 500 }
  ];

  const state = {
    selectedItemId: "",
    rows: [],
    validRows: [],
    errors: [],
    fileName: "",
    applied: false
  };

  function getXlsx() {
    if (!window.XLSX || !window.XLSX.utils) {
      throw new Error("Library Excel belum dimuat. Muat ulang halaman WMS lalu coba kembali.");
    }
    return window.XLSX;
  }

  function getBridge() {
    const bridge = window.WMS_ASSET_IMPORT_BRIDGE;
    if (!bridge || typeof bridge.getContext !== "function" || typeof bridge.applyRows !== "function") {
      throw new Error("Integrasi Asset Management belum siap. Muat ulang halaman WMS.");
    }
    return bridge;
  }

  function getPreview() {
    return document.getElementById("asset-unit-import-preview");
  }

  function getContext() {
    const context = getBridge().getContext();
    if (!context.catalogLoaded) {
      throw new Error("Data Asset Management belum selesai dimuat. Klik Refresh lalu coba kembali.");
    }
    if (!context.itemId || !context.item) {
      throw new Error("Pilih Item terlebih dahulu pada form Receive Units sebelum mengimpor Excel.");
    }
    if (context.isReceiving) {
      throw new Error("Receiving sedang diproses. Tunggu sampai proses selesai.");
    }
    return context;
  }

  function normalizeHeader(value) {
    return String(value == null ? "" : value)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }

  function normalizeIdentifier(value) {
    return String(value == null ? "" : value).trim().toLowerCase();
  }

  function readCell(sheet, rowIndex, columnIndex) {
    const address = getXlsx().utils.encode_cell({ r: rowIndex, c: columnIndex });
    return sheet[address] || null;
  }

  function readCellText(sheet, rowIndex, columnIndex) {
    const cell = readCell(sheet, rowIndex, columnIndex);
    if (!cell) return "";
    const value = cell.w !== undefined ? cell.w : cell.v;
    return value == null ? "" : String(value).trim();
  }

  function downloadTemplate() {
    try {
      const XLSX = getXlsx();
      const workbook = XLSX.utils.book_new();

      const unitSheet = XLSX.utils.aoa_to_sheet([
        ["Serial Number", "Asset Tag", "Notes"],
        ["SN-EXAMPLE-001", "AST-EXAMPLE-001", "Contoh unit pertama"],
        ["SN-EXAMPLE-002", "AST-EXAMPLE-002", "Contoh unit kedua"]
      ]);
      unitSheet["!cols"] = [
        { wch: 28 },
        { wch: 26 },
        { wch: 48 }
      ];
      unitSheet["!autofilter"] = { ref: "A1:C1" };
      XLSX.utils.book_append_sheet(workbook, unitSheet, "Units");

      const instructionSheet = XLSX.utils.aoa_to_sheet([
        ["PETUNJUK IMPORT INDIVIDUAL UNIT WMS"],
        [""],
        ["Kolom", "Wajib", "Maksimal", "Keterangan"],
        ["Serial Number", "Sesuai Item Master", "120 karakter", "Wajib diisi jika Item Master mengaktifkan Serial Required. Disarankan simpan sebagai Text."],
        ["Asset Tag", "Tidak", "120 karakter", "Nomor/tag aset internal. Jika diisi harus unik di seluruh unit WMS."],
        ["Notes", "Tidak", "500 karakter", "Catatan khusus per unit."],
        [""],
        ["ATURAN IMPORT"],
        ["1", "Satu file hanya untuk satu Item. Pilih Item terlebih dahulu pada form Receive Units."],
        ["2", "Maksimal 100 unit dalam satu kali Receiving, mengikuti batas sistem saat ini."],
        ["3", "Lokasi Receiving, tanggal perolehan, biaya per unit, garansi, kondisi, Received By, Reference, dan Reason diisi sekali pada form Receiving."],
        ["4", "Serial Number harus unik untuk Item yang sama. Asset Tag harus unik di seluruh WMS."],
        ["5", "Baris kosong akan diabaikan. Data duplikat atau tidak valid tidak akan masuk ke form."],
        ["6", "Tombol Import Excel hanya mengisi daftar Unit Identification. Data belum tersimpan ke database."],
        ["7", "Periksa daftar unit dan informasi Receiving, lalu tekan Receive & Register Units untuk menyimpan."],
        ["8", "Unit Code, Unit ID, QR Token, nomor transaksi, dan nomor movement dibuat otomatis oleh WMS."],
        [""],
        ["PENTING"],
        ["Jangan mengubah nama header pada sheet Units. Hapus baris contoh sebelum memasukkan data sebenarnya."]
      ]);
      instructionSheet["!cols"] = [
        { wch: 24 },
        { wch: 22 },
        { wch: 18 },
        { wch: 110 }
      ];
      XLSX.utils.book_append_sheet(workbook, instructionSheet, "Petunjuk");

      XLSX.writeFile(workbook, "Template_Import_Individual_Units_WMS.xlsx", { compression: true });
      showStatus("Template Excel berhasil dibuat.", "success");
    } catch (error) {
      showStatus(error.message || "Template gagal dibuat.", "error");
    }
  }

  function showStatus(message, type) {
    const preview = getPreview();
    if (!preview) return;
    let status = preview.querySelector(".wms-unit-xlsx-status");
    if (!status) {
      status = document.createElement("div");
      status.className = "wms-unit-xlsx-status";
      preview.appendChild(status);
    }
    status.className = "wms-unit-xlsx-status" + (type ? " " + type : "");
    status.textContent = String(message || "");
    preview.hidden = false;
  }

  function resetPreview() {
    state.selectedItemId = "";
    state.rows = [];
    state.validRows = [];
    state.errors = [];
    state.fileName = "";
    state.applied = false;
    const preview = getPreview();
    if (preview) {
      preview.replaceChildren();
      preview.hidden = true;
    }
  }

  function handleTemplateClick() {
    downloadTemplate();
  }

  function handleOpenClick() {
    try {
      getContext();
      const input = document.getElementById("asset-unit-import-file");
      if (!input) throw new Error("Input file import tidak ditemukan pada form Receiving.");
      input.click();
    } catch (error) {
      showStatus(error.message || "Tidak dapat membuka import Excel.", "error");
    }
  }

  async function handleFileChange(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    resetPreview();
    try {
      const context = getContext();
      if (!/\.xlsx$/i.test(file.name)) {
        throw new Error("Format file harus .xlsx. Silakan gunakan template WMS.");
      }
      if (file.size > MAX_FILE_SIZE) {
        throw new Error("Ukuran file melebihi batas 5 MB.");
      }

      state.selectedItemId = context.itemId;
      state.fileName = file.name;
      showStatus("Membaca file dan memeriksa data unit...", "loading");

      const XLSX = getXlsx();
      const workbook = XLSX.read(await file.arrayBuffer(), {
        type: "array",
        cellDates: false
      });
      const sheetName = workbook.SheetNames && workbook.SheetNames[0];
      if (!sheetName) throw new Error("Workbook tidak memiliki sheet.");
      const sheet = workbook.Sheets[sheetName];
      if (!sheet || !sheet["!ref"]) throw new Error("Sheet pertama kosong.");

      const range = XLSX.utils.decode_range(sheet["!ref"]);
      if (range.e.c - range.s.c > 40 || range.e.r - range.s.r > 1200) {
        throw new Error("Area data Excel terlalu besar. Gunakan template WMS tanpa kolom atau baris tambahan.");
      }

      const headerIndexes = {};
      const duplicateHeaders = [];
      for (let column = range.s.c; column <= range.e.c; column += 1) {
        const key = normalizeHeader(readCellText(sheet, range.s.r, column));
        if (!key) continue;
        const field = FIELDS.find(function (entry) { return entry.header === key; });
        if (!field) continue;
        if (Object.prototype.hasOwnProperty.call(headerIndexes, field.key)) {
          duplicateHeaders.push(field.label);
        } else {
          headerIndexes[field.key] = column;
        }
      }

      if (duplicateHeaders.length) {
        throw new Error("Header berikut muncul lebih dari sekali: " + duplicateHeaders.join(", "));
      }
      if (!Object.prototype.hasOwnProperty.call(headerIndexes, "serial_number")) {
        throw new Error("Kolom Serial Number wajib tersedia pada header sheet pertama.");
      }

      const parsedRows = [];
      for (let rowIndex = range.s.r + 1; rowIndex <= range.e.r; rowIndex += 1) {
        const values = {};
        const formulaFields = [];

        FIELDS.forEach(function (field) {
          if (!Object.prototype.hasOwnProperty.call(headerIndexes, field.key)) {
            values[field.key] = "";
            return;
          }
          const cell = readCell(sheet, rowIndex, headerIndexes[field.key]);
          if (cell && cell.f) formulaFields.push(field.label);
          values[field.key] = readCellText(sheet, rowIndex, headerIndexes[field.key]);
        });

        if (FIELDS.every(function (field) { return !values[field.key]; })) continue;
        parsedRows.push({
          row: rowIndex + 1,
          values: values,
          formulaFields: formulaFields
        });
      }

      if (!parsedRows.length) throw new Error("Tidak ada baris unit pada sheet pertama.");
      if (parsedRows.length > MAX_ROWS) {
        throw new Error("File berisi " + parsedRows.length + " unit. Maksimal " + MAX_ROWS + " unit per satu kali Receiving.");
      }

      buildPreview(parsedRows, context);
    } catch (error) {
      showStatus(error.message || "File Excel gagal dibaca.", "error");
    } finally {
      // Resetting allows the same file to be selected again after corrections.
      event.target.value = "";
    }
  }

  function buildPreview(parsedRows, context) {
    const existingSerials = new Set();
    const existingTags = new Set();

    (context.units || []).forEach(function (unit) {
      const serial = normalizeIdentifier(unit.serial_number);
      const tag = normalizeIdentifier(unit.asset_tag);
      if (String(unit.item_id || "") === context.itemId && serial) existingSerials.add(serial);
      if (tag) existingTags.add(tag);
    });

    const serialCounts = new Map();
    const tagCounts = new Map();
    parsedRows.forEach(function (row) {
      const serial = normalizeIdentifier(row.values.serial_number);
      const tag = normalizeIdentifier(row.values.asset_tag);
      if (serial) serialCounts.set(serial, (serialCounts.get(serial) || 0) + 1);
      if (tag) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    });

    state.rows = parsedRows.map(function (row) {
      const errors = [];
      const values = row.values;

      if (row.formulaFields.length) {
        errors.push("Formula tidak diizinkan pada " + row.formulaFields.join(", ") + ".");
      }

      FIELDS.forEach(function (field) {
        const value = values[field.key] || "";
        if (value.length > field.maxLength) {
          errors.push(field.label + " melebihi " + field.maxLength + " karakter.");
        }
      });

      const serialKey = normalizeIdentifier(values.serial_number);
      const tagKey = normalizeIdentifier(values.asset_tag);

      if (context.item.serial_required && !serialKey) {
        errors.push("Serial Number wajib untuk item ini.");
      }
      if (serialKey && (serialCounts.get(serialKey) || 0) > 1) {
        errors.push("Serial Number duplikat di dalam file untuk item ini.");
      } else if (serialKey && existingSerials.has(serialKey)) {
        errors.push("Serial Number sudah terdaftar untuk item ini.");
      }

      if (tagKey && (tagCounts.get(tagKey) || 0) > 1) {
        errors.push("Asset Tag duplikat di dalam file.");
      } else if (tagKey && existingTags.has(tagKey)) {
        errors.push("Asset Tag sudah digunakan oleh unit lain.");
      }

      return {
        row: row.row,
        values: values,
        errors: errors,
        valid: errors.length === 0
      };
    });

    state.validRows = state.rows.filter(function (row) { return row.valid; });
    renderPreview(context);
  }

  function createTextCell(row, value, className) {
    const cell = document.createElement("td");
    cell.textContent = String(value == null ? "" : value);
    if (className) cell.className = className;
    row.appendChild(cell);
  }

  function renderPreview(context) {
    const preview = getPreview();
    if (!preview) return;
    preview.replaceChildren();
    preview.hidden = false;

    const invalidCount = state.rows.length - state.validRows.length;

    const head = document.createElement("div");
    head.className = "wms-unit-xlsx-preview-head";
    const copy = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = "Preview Import Unit · " + state.fileName;
    const description = document.createElement("p");
    description.textContent =
      [context.item.item_code, context.item.item_name].filter(Boolean).join(" · ") +
      (context.item.serial_required ? " — Serial Number wajib." : " — Serial Number opsional.");
    copy.appendChild(title);
    copy.appendChild(description);
    head.appendChild(copy);

    const actions = document.createElement("div");
    actions.className = "wms-unit-xlsx-preview-actions";

    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "wms-asset-btn primary small";
    apply.id = "asset-unit-import-apply";
    apply.textContent = "Gunakan " + state.validRows.length + " Unit Valid";
    apply.disabled = state.validRows.length === 0;
    apply.addEventListener("click", applyValidRows);
    actions.appendChild(apply);

    if (invalidCount) {
      const report = document.createElement("button");
      report.type = "button";
      report.className = "wms-asset-btn secondary small";
      report.textContent = "↓ Laporan Error";
      report.addEventListener("click", downloadErrorReport);
      actions.appendChild(report);
    }

    head.appendChild(actions);
    preview.appendChild(head);

    const summary = document.createElement("div");
    summary.className = "wms-unit-xlsx-summary";
    [
      { label: "Total baris", value: state.rows.length, className: "" },
      { label: "Valid", value: state.validRows.length, className: "valid" },
      { label: "Bermasalah", value: invalidCount, className: "invalid" }
    ].forEach(function (metric) {
      const card = document.createElement("div");
      if (metric.className) card.className = metric.className;
      const label = document.createElement("span");
      label.textContent = metric.label;
      const value = document.createElement("strong");
      value.textContent = String(metric.value);
      card.appendChild(label);
      card.appendChild(value);
      summary.appendChild(card);
    });
    preview.appendChild(summary);

    const tableWrap = document.createElement("div");
    tableWrap.className = "wms-unit-xlsx-table-wrap";
    const table = document.createElement("table");
    table.className = "wms-unit-xlsx-table";
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    ["Baris", "Serial Number", "Asset Tag", "Notes", "Validasi"].forEach(function (label) {
      const th = document.createElement("th");
      th.textContent = label;
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    state.rows.forEach(function (row) {
      const tr = document.createElement("tr");
      createTextCell(tr, row.row);
      createTextCell(tr, row.values.serial_number);
      createTextCell(tr, row.values.asset_tag);
      createTextCell(tr, row.values.notes);
      createTextCell(
        tr,
        row.valid ? "Siap digunakan" : row.errors.join(" "),
        row.valid ? "wms-unit-xlsx-cell-valid" : "wms-unit-xlsx-cell-invalid"
      );
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    preview.appendChild(tableWrap);

    const status = document.createElement("div");
    status.className = "wms-unit-xlsx-status " + (invalidCount ? "warning" : "success");
    status.textContent = invalidCount
      ? "Baris valid dapat digunakan. Baris bermasalah akan dilewati dan tidak dimasukkan ke form Receiving."
      : "Semua baris lolos validasi. Klik Gunakan Unit Valid untuk mengisi form Receiving.";
    preview.appendChild(status);
  }

  function applyValidRows() {
    if (!state.validRows.length || state.applied) return;

    try {
      const context = getContext();
      if (context.itemId !== state.selectedItemId) {
        throw new Error("Item pada form berubah setelah file dibaca. Upload ulang file agar validasi sesuai Item yang dipilih.");
      }

      if (context.receivingRowsCount > 0) {
        const confirmed = window.confirm(
          "Daftar unit yang sudah ada pada form akan diganti dengan " +
          state.validRows.length + " unit valid dari Excel. Lanjutkan?"
        );
        if (!confirmed) return;
      }

      const rows = state.validRows.map(function (row) {
        return {
          serial_number: row.values.serial_number,
          asset_tag: row.values.asset_tag,
          notes: row.values.notes
        };
      });

      const result = getBridge().applyRows(rows);
      state.applied = true;

      const preview = getPreview();
      const status = preview && preview.querySelector(".wms-unit-xlsx-status");
      const apply = preview && preview.querySelector("#asset-unit-import-apply");
      if (apply) {
        apply.disabled = true;
        apply.textContent = "Unit sudah dimasukkan ke form";
      }
      if (status) {
        status.className = "wms-unit-xlsx-status success";
        status.textContent =
          result.count + " unit valid sudah dimasukkan ke daftar Unit Identification. " +
          "Periksa kembali item, lokasi, tanggal, biaya, garansi, kondisi, dan reason. " +
          "Data belum tersimpan sampai tombol Receive & Register Units ditekan.";
      }
    } catch (error) {
      showStatus(error.message || "Tidak dapat mengisi daftar Receiving.", "error");
    }
  }

  function downloadErrorReport() {
    const invalidRows = state.rows.filter(function (row) { return !row.valid; });
    if (!invalidRows.length) return;

    try {
      const XLSX = getXlsx();
      const output = [["Excel Row", "Serial Number", "Asset Tag", "Notes", "Reason"]];
      invalidRows.forEach(function (row) {
        output.push([
          row.row,
          row.values.serial_number,
          row.values.asset_tag,
          row.values.notes,
          row.errors.join(" ")
        ]);
      });
      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet(output);
      sheet["!cols"] = [
        { wch: 12 },
        { wch: 26 },
        { wch: 26 },
        { wch: 42 },
        { wch: 75 }
      ];
      XLSX.utils.book_append_sheet(workbook, sheet, "Unit Bermasalah");
      XLSX.writeFile(workbook, "Laporan_Import_Unit_Bermasalah.xlsx", { compression: true });
    } catch (error) {
      showStatus(error.message || "Laporan error gagal dibuat.", "error");
    }
  }

  document.addEventListener("click", function (event) {
    const templateButton = event.target.closest("#asset-unit-import-template");
    if (templateButton) {
      event.preventDefault();
      handleTemplateClick();
      return;
    }

    const openButton = event.target.closest("#asset-unit-import-open");
    if (openButton) {
      event.preventDefault();
      handleOpenClick();
    }
  });

  document.addEventListener("change", function (event) {
    if (event.target && event.target.id === "asset-unit-import-file") {
      handleFileChange(event);
    }
  });

  window.WMS_ASSET_EXCEL_IMPORT = {
    version: "1.0.0",
    getPreviewCount: function () {
      return {
        total: state.rows.length,
        valid: state.validRows.length,
        invalid: state.rows.length - state.validRows.length,
        applied: state.applied
      };
    }
  };
})();