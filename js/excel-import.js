(function () {
  "use strict";

  const MAX_ROWS = 500;
  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  const MAX_PREVIEW_ROWS = 500;

  const FIELDS = [
    { key: "employee_id", label: "Employee ID", headerKey: "employeeid", maxLength: 80, required: false },
    { key: "person_name", label: "Person Name", headerKey: "personname", maxLength: 150, required: true },
    { key: "department_name", label: "Department Name", headerKey: "departmentname", maxLength: 120, required: false },
    { key: "vendor_name", label: "Vendor Name", headerKey: "vendorname", maxLength: 120, required: false },
    { key: "person_type", label: "Person Type", headerKey: "persontype", maxLength: 60, required: true }
  ];

  const state = {
    previewRows: [],
    validRows: [],
    finalErrors: [],
    isBusy: false,
    fileName: ""
  };

  let modal = null;
  let observer = null;

  function normalizeHeader(value) {
    return String(value == null ? "" : value)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }

  function normalizeEmployeeId(value) {
    return String(value == null ? "" : value).trim().toLowerCase();
  }

  function getXlsx() {
    if (!window.XLSX || !window.XLSX.utils) {
      throw new Error("Library pembaca Excel belum berhasil dimuat. Muat ulang halaman dan coba kembali.");
    }
    return window.XLSX;
  }

  function syncImportButton() {
    const addButton = document.getElementById("master-add-button");
    const actions = addButton && addButton.closest(".master-actions");
    if (!addButton || !actions) return;

    let button = document.getElementById("wms-import-persons-trigger");
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.id = "wms-import-persons-trigger";
      button.className = "btn btn-secondary wms-xlsx-import-trigger";
      button.textContent = "⇧ Import Excel";
      button.title = "Import data pegawai dari file Excel";
      addButton.insertAdjacentElement("afterend", button);
    }

    const personsTab = document.querySelector('[data-master-tab="persons"]');
    button.hidden = !(personsTab && personsTab.classList.contains("active"));
  }

  function createModal() {
    if (modal && document.body.contains(modal)) return modal;

    modal = document.createElement("div");
    modal.id = "wms-person-import-modal";
    modal.className = "wms-xlsx-backdrop";
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    modal.innerHTML = [
      '<section class="wms-xlsx-dialog" role="dialog" aria-modal="true" aria-labelledby="wms-xlsx-title">',
      '  <header class="wms-xlsx-header">',
      '    <div><div class="wms-xlsx-eyebrow">MASTER DATA · PERSONS</div><h2 id="wms-xlsx-title">Import Pegawai dari Excel</h2><p>Upload file, periksa hasil validasi, lalu konfirmasi penyimpanan.</p></div>',
      '    <button type="button" class="wms-xlsx-icon-button" data-xlsx-close aria-label="Tutup">×</button>',
      '  </header>',
      '  <div class="wms-xlsx-content">',
      '    <div class="wms-xlsx-toolbar">',
      '      <button type="button" class="btn btn-secondary" id="wms-xlsx-download-template">↓ Download Template</button>',
      '      <label class="wms-xlsx-file-label" for="wms-xlsx-file">Pilih file .xlsx</label>',
      '      <input id="wms-xlsx-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">',
      '    </div>',
      '    <div class="wms-xlsx-guidance">Gunakan header dari template. Person Name dan Person Type wajib diisi. Employee ID boleh kosong, tetapi tidak boleh duplikat. Maksimal 500 baris per file. Data yang sudah ada tidak akan ditimpa.</div>',
      '    <div id="wms-xlsx-status" class="wms-xlsx-status" role="status" aria-live="polite">Download template atau pilih file Excel untuk memulai.</div>',
      '    <div id="wms-xlsx-summary" class="wms-xlsx-summary" hidden></div>',
      '    <div id="wms-xlsx-preview" class="wms-xlsx-preview"></div>',
      '    <div id="wms-xlsx-result" class="wms-xlsx-result" hidden></div>',
      '  </div>',
      '  <footer class="wms-xlsx-footer">',
      '    <button type="button" class="btn btn-secondary" data-xlsx-close>Tutup</button>',
      '    <button type="button" class="btn btn-primary" id="wms-xlsx-import-submit" disabled>Import Data Valid</button>',
      '  </footer>',
      '</section>'
    ].join("");

    document.body.appendChild(modal);

    modal.addEventListener("click", function (event) {
      if (event.target === modal) closeModal();
    });

    modal.querySelectorAll("[data-xlsx-close]").forEach(function (button) {
      button.addEventListener("click", closeModal);
    });

    modal.querySelector("#wms-xlsx-download-template").addEventListener("click", downloadTemplate);
    modal.querySelector("#wms-xlsx-file").addEventListener("change", handleFileSelection);
    modal.querySelector("#wms-xlsx-import-submit").addEventListener("click", importValidRows);

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && modal && !modal.hidden) closeModal();
    });

    return modal;
  }

  function openModal() {
    const current = createModal();
    resetState();
    current.hidden = false;
    current.setAttribute("aria-hidden", "false");
    const input = current.querySelector("#wms-xlsx-file");
    if (input) input.focus();
  }

  function closeModal() {
    if (!modal || state.isBusy) return;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }

  function resetState() {
    state.previewRows = [];
    state.validRows = [];
    state.finalErrors = [];
    state.fileName = "";

    const input = modal.querySelector("#wms-xlsx-file");
    const status = modal.querySelector("#wms-xlsx-status");
    const summary = modal.querySelector("#wms-xlsx-summary");
    const preview = modal.querySelector("#wms-xlsx-preview");
    const result = modal.querySelector("#wms-xlsx-result");
    const importButton = modal.querySelector("#wms-xlsx-import-submit");

    if (input) input.value = "";
    if (status) {
      status.className = "wms-xlsx-status";
      status.textContent = "Download template atau pilih file Excel untuk memulai.";
    }
    if (summary) {
      summary.hidden = true;
      summary.replaceChildren();
    }
    if (preview) preview.replaceChildren();
    if (result) {
      result.hidden = true;
      result.replaceChildren();
    }
    if (importButton) {
      importButton.disabled = true;
      importButton.textContent = "Import Data Valid";
    }
    state.isBusy = false;
    setCloseButtonsDisabled(false);
  }

  function setCloseButtonsDisabled(disabled) {
    if (!modal) return;
    modal.querySelectorAll("[data-xlsx-close]").forEach(function (button) {
      button.disabled = Boolean(disabled);
    });
  }

  function setStatus(message, type) {
    const element = modal && modal.querySelector("#wms-xlsx-status");
    if (!element) return;
    element.className = "wms-xlsx-status" + (type ? " " + type : "");
    element.textContent = String(message || "");
  }

  function downloadTemplate() {
    try {
      const XLSX = getXlsx();
      const workbook = XLSX.utils.book_new();

      const employeeSheet = XLSX.utils.aoa_to_sheet([
        ["Employee ID", "Person Name", "Department Name", "Vendor Name", "Person Type"]
      ]);
      employeeSheet["!cols"] = [
        { wch: 20 },
        { wch: 30 },
        { wch: 24 },
        { wch: 24 },
        { wch: 20 }
      ];
      employeeSheet["!autofilter"] = { ref: "A1:E1" };
      XLSX.utils.book_append_sheet(workbook, employeeSheet, "Pegawai");

      const instructionSheet = XLSX.utils.aoa_to_sheet([
        ["PETUNJUK IMPORT PEGAWAI"],
        [""],
        ["Kolom", "Wajib", "Maksimal", "Keterangan"],
        ["Employee ID", "Tidak", "80 karakter", "ID pegawai harus unik. Simpan sebagai Text agar angka nol di depan tidak hilang."],
        ["Person Name", "Ya", "150 karakter", "Nama lengkap pegawai."],
        ["Department Name", "Tidak", "120 karakter", "Nama departemen."],
        ["Vendor Name", "Tidak", "120 karakter", "Isi bila pegawai berasal dari vendor."],
        ["Person Type", "Ya", "60 karakter", "Contoh: EMPLOYEE, CONTRACTOR, VENDOR. Gunakan istilah standar perusahaan."],
        [""],
        ["ATURAN IMPORT"],
        ["1", "Isi data pada sheet Pegawai. Jangan ubah nama header."],
        ["2", "Baris kosong akan diabaikan."],
        ["3", "Maksimal 500 baris data dalam satu file."],
        ["4", "Employee ID yang sudah terdaftar atau berulang dalam file akan ditolak."],
        ["5", "Data yang sudah ada tidak ditimpa. Import hanya menambahkan pegawai baru."],
        ["6", "Person ID, status ACTIVE, dan timestamp dibuat otomatis oleh WMS."],
        ["7", "Periksa preview dan hasil validasi sebelum menekan tombol Import."]
      ]);
      instructionSheet["!cols"] = [
        { wch: 24 },
        { wch: 16 },
        { wch: 18 },
        { wch: 92 }
      ];
      XLSX.utils.book_append_sheet(workbook, instructionSheet, "Petunjuk");

      XLSX.writeFile(workbook, "Template_Import_Pegawai_WMS.xlsx", { compression: true });
      setStatus("Template Excel berhasil dibuat.", "success");
    } catch (error) {
      setStatus(error.message || "Template gagal dibuat.", "error");
    }
  }

  function readCellText(sheet, rowIndex, columnIndex) {
    const address = getXlsx().utils.encode_cell({ r: rowIndex, c: columnIndex });
    const cell = sheet[address];
    if (!cell) return "";
    const value = cell.w !== undefined ? cell.w : cell.v;
    return value == null ? "" : String(value).trim();
  }

  function readCell(sheet, rowIndex, columnIndex) {
    const address = getXlsx().utils.encode_cell({ r: rowIndex, c: columnIndex });
    return sheet[address] || null;
  }

  async function loadExistingEmployeeIds() {
    const auth = window.WMS_AUTH;
    if (!auth || !auth.client) {
      throw new Error("Koneksi Supabase tidak tersedia. Silakan login ulang.");
    }

    const response = await auth.client.rpc("wms_get_persons_catalog");
    if (response.error) {
      throw new Error(response.error.message || "Gagal memeriksa data pegawai yang sudah ada.");
    }

    const data = response.data;
    if (!data || data.ok !== true || !Array.isArray(data.persons)) {
      throw new Error("Respons katalog pegawai tidak valid.");
    }

    const existing = new Set();
    data.persons.forEach(function (person) {
      const key = normalizeEmployeeId(person && person.employee_id);
      if (key) existing.add(key);
    });
    return existing;
  }

  async function handleFileSelection(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    resetPreviewOnly();

    if (!/\.xlsx$/i.test(file.name)) {
      setStatus("Format file harus .xlsx. Silakan download template WMS.", "error");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setStatus("Ukuran file melebihi batas 5 MB.", "error");
      return;
    }

    try {
      setStatus("Membaca file Excel dan memeriksa data pegawai...", "loading");
      state.fileName = file.name;

      const XLSX = getXlsx();
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array", cellDates: false });
      const sheetName = workbook.SheetNames && workbook.SheetNames[0];
      if (!sheetName) throw new Error("Workbook tidak memiliki sheet.");
      const sheet = workbook.Sheets[sheetName];
      if (!sheet || !sheet["!ref"]) throw new Error("Sheet pertama kosong.");

      const range = XLSX.utils.decode_range(sheet["!ref"]);
      if (range.e.r - range.s.r > 2000 || range.e.c - range.s.c > 100) {
        throw new Error("Area data Excel terlalu besar. Gunakan template WMS tanpa baris atau kolom tambahan yang tidak diperlukan.");
      }

      const headerIndexes = {};
      const duplicateHeaders = [];
      for (let column = range.s.c; column <= range.e.c; column += 1) {
        const key = normalizeHeader(readCellText(sheet, range.s.r, column));
        if (!key) continue;
        const field = FIELDS.find(function (item) { return item.headerKey === key; });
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

      const missingHeaders = FIELDS.filter(function (field) {
        return !Object.prototype.hasOwnProperty.call(headerIndexes, field.key);
      });
      if (missingHeaders.length) {
        throw new Error("Kolom template belum lengkap: " + missingHeaders.map(function (field) { return field.label; }).join(", "));
      }

      const parsedRows = [];
      for (let rowIndex = range.s.r + 1; rowIndex <= range.e.r; rowIndex += 1) {
        const values = {};
        const formulaFields = [];

        FIELDS.forEach(function (field) {
          const columnIndex = headerIndexes[field.key];
          const cell = readCell(sheet, rowIndex, columnIndex);
          if (cell && cell.f) formulaFields.push(field.label);
          values[field.key] = readCellText(sheet, rowIndex, columnIndex);
        });

        const isBlank = FIELDS.every(function (field) {
          return !values[field.key];
        });
        if (isBlank) continue;

        parsedRows.push({
          row: rowIndex + 1,
          values: values,
          formulaFields: formulaFields
        });
      }

      if (!parsedRows.length) throw new Error("Tidak ada baris data pegawai pada sheet pertama.");
      if (parsedRows.length > MAX_ROWS) {
        throw new Error("File berisi " + parsedRows.length + " baris data. Maksimal " + MAX_ROWS + " baris per file.");
      }

      const existingIds = await loadExistingEmployeeIds();
      buildPreview(parsedRows, existingIds);
    } catch (error) {
      setStatus(error.message || "File Excel gagal dibaca.", "error");
    }
  }

  function resetPreviewOnly() {
    state.previewRows = [];
    state.validRows = [];
    state.finalErrors = [];
    const summary = modal.querySelector("#wms-xlsx-summary");
    const preview = modal.querySelector("#wms-xlsx-preview");
    const result = modal.querySelector("#wms-xlsx-result");
    const importButton = modal.querySelector("#wms-xlsx-import-submit");
    if (summary) {
      summary.hidden = true;
      summary.replaceChildren();
    }
    if (preview) preview.replaceChildren();
    if (result) {
      result.hidden = true;
      result.replaceChildren();
    }
    if (importButton) importButton.disabled = true;
  }

  function buildPreview(parsedRows, existingIds) {
    const counts = new Map();
    parsedRows.forEach(function (row) {
      const key = normalizeEmployeeId(row.values.employee_id);
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    });

    state.previewRows = parsedRows.map(function (row) {
      const values = row.values;
      const errors = [];

      if (row.formulaFields.length) {
        errors.push("Formula tidak diizinkan pada: " + row.formulaFields.join(", "));
      }

      FIELDS.forEach(function (field) {
        const value = values[field.key] || "";
        if (field.required && !value) {
          errors.push(field.label + " wajib diisi.");
        }
        if (value.length > field.maxLength) {
          errors.push(field.label + " melebihi " + field.maxLength + " karakter.");
        }
      });

      const employeeKey = normalizeEmployeeId(values.employee_id);
      if (employeeKey && (counts.get(employeeKey) || 0) > 1) {
        errors.push("Employee ID duplikat di dalam file.");
      } else if (employeeKey && existingIds.has(employeeKey)) {
        errors.push("Employee ID sudah terdaftar di WMS.");
      }

      return {
        row: row.row,
        values: values,
        errors: errors,
        valid: errors.length === 0
      };
    });

    state.validRows = state.previewRows.filter(function (row) { return row.valid; });

    renderPreview();
    const invalidCount = state.previewRows.length - state.validRows.length;
    setStatus(
      "File " + state.fileName + " berhasil dibaca. Periksa seluruh baris sebelum import.",
      invalidCount ? "warning" : "success"
    );
  }

  function renderPreview() {
    const summary = modal.querySelector("#wms-xlsx-summary");
    const preview = modal.querySelector("#wms-xlsx-preview");
    const importButton = modal.querySelector("#wms-xlsx-import-submit");
    if (!summary || !preview || !importButton) return;

    summary.hidden = false;
    summary.replaceChildren();

    const validCount = state.validRows.length;
    const invalidCount = state.previewRows.length - validCount;

    [
      { label: "Total baris", value: state.previewRows.length, kind: "" },
      { label: "Valid", value: validCount, kind: "is-valid" },
      { label: "Bermasalah", value: invalidCount, kind: invalidCount ? "is-invalid" : "" }
    ].forEach(function (metric) {
      const card = document.createElement("div");
      card.className = "wms-xlsx-metric " + metric.kind;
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
    const headRow = document.createElement("tr");
    ["Baris", "Employee ID", "Person Name", "Department", "Vendor", "Person Type", "Validasi"].forEach(function (label) {
      const th = document.createElement("th");
      th.textContent = label;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    state.previewRows.slice(0, MAX_PREVIEW_ROWS).forEach(function (row) {
      const tr = document.createElement("tr");
      const values = [
        row.row,
        row.values.employee_id,
        row.values.person_name,
        row.values.department_name,
        row.values.vendor_name,
        row.values.person_type
      ];
      values.forEach(function (value) {
        const td = document.createElement("td");
        td.textContent = String(value == null ? "" : value);
        tr.appendChild(td);
      });
      const statusCell = document.createElement("td");
      statusCell.className = row.valid ? "wms-xlsx-cell-valid" : "wms-xlsx-cell-invalid";
      statusCell.textContent = row.valid ? "Siap import" : row.errors.join(" ");
      tr.appendChild(statusCell);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrapper.appendChild(table);
    preview.appendChild(wrapper);

    importButton.disabled = validCount === 0 || state.isBusy;
    importButton.textContent = validCount
      ? "Import " + validCount + " Pegawai Valid"
      : "Tidak Ada Data Valid";
  }

  async function importValidRows() {
    if (state.isBusy || !state.validRows.length) return;

    const invalidCount = state.previewRows.length - state.validRows.length;
    const message = "Import " + state.validRows.length + " pegawai valid? " +
      invalidCount + " baris bermasalah akan dilewati. Data lama tidak ditimpa.";
    if (!window.confirm(message)) return;

    const auth = window.WMS_AUTH;
    if (!auth || !auth.client) {
      setStatus("Koneksi Supabase tidak tersedia. Silakan login ulang.", "error");
      return;
    }

    state.isBusy = true;
    setCloseButtonsDisabled(true);
    const importButton = modal.querySelector("#wms-xlsx-import-submit");
    if (importButton) {
      importButton.disabled = true;
      importButton.textContent = "Mengimport...";
    }
    setStatus("Mengirim data valid ke Supabase. Jangan tutup halaman...", "loading");

    const payload = state.validRows.map(function (row) {
      return {
        _row_number: row.row,
        id: "",
        employee_id: row.values.employee_id,
        person_name: row.values.person_name,
        department_name: row.values.department_name,
        vendor_name: row.values.vendor_name,
        person_type: row.values.person_type
      };
    });

    let completed = false;
    try {
      const response = await auth.client.rpc("wms_import_persons", { p_rows: payload });
      if (response.error) {
        throw new Error(response.error.message || "RPC import pegawai gagal.");
      }

      const result = response.data;
      if (!result || result.ok !== true) {
        throw new Error("Respons import dari server tidak valid.");
      }

      state.finalErrors = state.previewRows
        .filter(function (row) { return !row.valid; })
        .map(function (row) {
          return {
            row: row.row,
            employee_id: row.values.employee_id,
            person_name: row.values.person_name,
            error: row.errors.join(" ")
          };
        })
        .concat(Array.isArray(result.errors) ? result.errors : []);

      showImportResult(result, invalidCount);
      completed = true;

      const reloadButton = document.getElementById("master-reload");
      if (reloadButton) reloadButton.click();
    } catch (error) {
      setStatus(error.message || "Import pegawai gagal.", "error");
    } finally {
      state.isBusy = false;
      setCloseButtonsDisabled(false);
      if (importButton) {
        importButton.disabled = completed || state.validRows.length === 0;
        importButton.textContent = completed ? "Import Selesai" : "Coba Import Lagi";
      }
    }
  }

  function showImportResult(result, skippedCount) {
    const resultBox = modal.querySelector("#wms-xlsx-result");
    if (!resultBox) return;

    resultBox.hidden = false;
    resultBox.replaceChildren();

    const title = document.createElement("strong");
    title.textContent = "Hasil Import";
    resultBox.appendChild(title);

    const summary = document.createElement("p");
    summary.textContent =
      "Berhasil: " + Number(result.inserted || 0) +
      " · Dilewati saat validasi: " + Number(skippedCount || 0) +
      " · Gagal saat penyimpanan: " + Number(result.failed || 0);
    resultBox.appendChild(summary);

    if (Number(result.audit_warnings || 0) > 0) {
      const warning = document.createElement("p");
      warning.className = "wms-xlsx-warning";
      warning.textContent =
        "Perhatian: " + Number(result.audit_warnings) +
        " data tersimpan, tetapi penulisan Audit Log gagal. Periksa Audit Log sebelum melanjutkan.";
      resultBox.appendChild(warning);
    }

    if (state.finalErrors.length) {
      const reportButton = document.createElement("button");
      reportButton.type = "button";
      reportButton.className = "btn btn-secondary";
      reportButton.textContent = "↓ Download Laporan Baris Bermasalah";
      reportButton.addEventListener("click", downloadErrorReport);
      resultBox.appendChild(reportButton);
    }

    setStatus(
      Number(result.failed || 0) || Number(skippedCount || 0)
        ? "Import selesai dengan sebagian baris dilewati atau gagal. Periksa ringkasan dan laporan."
        : "Import pegawai berhasil diselesaikan.",
      Number(result.audit_warnings || 0) > 0 ? "warning" :
        (Number(result.failed || 0) || Number(skippedCount || 0) ? "warning" : "success")
    );
  }

  function downloadErrorReport() {
    if (!state.finalErrors.length) return;
    try {
      const XLSX = getXlsx();
      const rows = [
        ["Excel Row", "Employee ID", "Person Name", "Reason"]
      ];
      state.finalErrors.forEach(function (item) {
        rows.push([
          item.row || "",
          item.employee_id || "",
          item.person_name || "",
          item.error || "Tidak diketahui"
        ]);
      });
      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet(rows);
      sheet["!cols"] = [
        { wch: 12 },
        { wch: 20 },
        { wch: 30 },
        { wch: 80 }
      ];
      XLSX.utils.book_append_sheet(workbook, sheet, "Baris Bermasalah");
      XLSX.writeFile(workbook, "Laporan_Import_Pegawai_Bermasalah.xlsx", { compression: true });
    } catch (error) {
      setStatus(error.message || "Laporan gagal dibuat.", "error");
    }
  }

  function bindGlobalEvents() {
    document.addEventListener("click", function (event) {
      const trigger = event.target.closest("#wms-import-persons-trigger");
      if (trigger) {
        event.preventDefault();
        openModal();
        return;
      }

      const tab = event.target.closest("[data-master-tab]");
      if (tab) window.setTimeout(syncImportButton, 0);
    });

    const pageContent = document.getElementById("page-content");
    if (pageContent && window.MutationObserver) {
      observer = new MutationObserver(syncImportButton);
      observer.observe(pageContent, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class"]
      });
    }

    syncImportButton();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindGlobalEvents, { once: true });
  } else {
    bindGlobalEvents();
  }

  window.WMS_EXCEL_IMPORT = {
    version: "1.0.0",
    getPreviewCount: function () {
      return {
        total: state.previewRows.length,
        valid: state.validRows.length,
        invalid: state.previewRows.length - state.validRows.length
      };
    }
  };
})();