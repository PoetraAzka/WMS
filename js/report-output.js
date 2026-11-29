(function () {
  "use strict";

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }

  function getTable(tableId) {
    const table = document.getElementById(tableId);
    if (!table) throw new Error("Tabel laporan tidak ditemukan.");
    return table;
  }

  function visibleRows(table) {
    return Array.from(table.querySelectorAll("tbody tr")).filter(function (row) {
      return !row.hidden &&
        !row.classList.contains("hidden") &&
        !row.classList.contains("wms-tr-detail-row") &&
        !row.querySelector("td.empty");
    });
  }

  function cleanCell(cell) {
    if (!cell) return "";
    const clone = cell.cloneNode(true);
    clone.querySelectorAll("button, input, select, textarea").forEach(function (node) { node.remove(); });
    return (clone.innerText || clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  function getData(table) {
    const headerCells = Array.from(table.querySelectorAll("thead tr:last-child th"));
    const selected = headerCells.map(function (cell, index) { return { index: index, label: cleanCell(cell) }; })
      .filter(function (item) { return item.label; });
    const rows = visibleRows(table).map(function (row) {
      const cells = Array.from(row.children);
      return selected.map(function (item) { return cleanCell(cells[item.index] || null); });
    });
    return { headers: selected.map(function (item) { return item.label; }), rows: rows };
  }

  function safeName(value) {
    return String(value || "wms-report").toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-+|-+$/g, "") || "wms-report";
  }

  function exportTable(options) {
    try {
      const table = getTable(options.tableId);
      const data = getData(table);
      if (!data.rows.length) { window.alert("Tidak ada baris laporan yang dapat diekspor."); return; }
      const quote = function (value) { return '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"'; };
      const lines = [data.headers.map(quote).join(",")].concat(data.rows.map(function (row) { return row.map(quote).join(","); }));
      const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob), anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = safeName(options.filename || options.title) + ".csv";
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    } catch (error) {
      window.alert(error && error.message ? error.message : "Gagal menyiapkan file CSV.");
    }
  }

  function printTable(options) {
    let popup;
    try {
      const table = getTable(options.tableId);
      const data = getData(table);
      if (!data.rows.length) { window.alert("Tidak ada baris laporan yang dapat dicetak."); return; }
      popup = window.open("", "_blank", "width=1100,height=800");
      if (!popup) { window.alert("Jendela cetak diblokir browser. Izinkan pop-up untuk situs WMS lalu coba lagi."); return; }

      const clone = table.cloneNode(true);
      clone.querySelectorAll("tbody tr.hidden, tbody tr.wms-tr-detail-row").forEach(function (row) { row.remove(); });
      clone.querySelectorAll("button, input, select, textarea").forEach(function (node) { node.remove(); });
      const generated = new Date().toLocaleString("id-ID");
      popup.document.open();
      popup.document.write(
        '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>' + escapeHtml(options.title || "WMS Report") + '</title>' +
        '<style>' +
        '@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font:10px Arial,sans-serif;color:#172033;margin:0}' +
        'h1{font-size:19px;margin:0 0 5px}p{font-size:10px;color:#667085;margin:0 0 14px}.meta{font-size:9px;color:#667085;margin:0 0 12px}' +
        'table{width:100%;border-collapse:collapse;font-size:8px}th{background:#eef1f6!important;color:#344054;text-align:left;font-weight:700}' +
        'th,td{border:1px solid #d9dee8;padding:6px 7px;vertical-align:top;white-space:normal;overflow-wrap:anywhere}' +
        'tr{break-inside:avoid}thead{display:table-header-group}tfoot{display:table-footer-group}' +
        '.print-footer{margin-top:12px;font-size:8px;color:#667085}' +
        '</style></head><body><h1>' + escapeHtml(options.title || "WMS Report") + '</h1>' +
        '<p>' + escapeHtml(options.subtitle || "Laporan Warehouse Management System") + '</p>' +
        '<div class="meta">Dicetak: ' + escapeHtml(generated) + ' · ' + data.rows.length + ' baris pada tampilan saat ini</div>' +
        clone.outerHTML +
        '<div class="print-footer">Warehouse Management System · Dokumen laporan read-only</div>' +
        '<script>window.onload=function(){window.focus();window.print();};<\/script></body></html>'
      );
      popup.document.close();
    } catch (error) {
      if (popup && !popup.closed) popup.close();
      window.alert(error && error.message ? error.message : "Gagal menyiapkan tampilan cetak.");
    }
  }

  window.WMS_REPORT_OUTPUT = { exportTable: exportTable, printTable: printTable };
})();