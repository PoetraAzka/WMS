(function () {
  "use strict";

  function escapeText(value) {
    return String(value == null ? "" : value);
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  }

  function statusClass(status) {
    return "um-status um-status-" + String(status || "").toLowerCase();
  }

  function initWmsUserManagementPage() {
    const content = document.getElementById("page-content");
    if (!content) return;

    content.innerHTML = `
      <section class="page-heading">
        <div>
          <div class="eyebrow">SYSTEM SETTINGS</div>
          <h1>User Management</h1>
          <p>Kelola akun, role, dan status akses pengguna WMS.</p>
        </div>
      </section>
      <section class="panel um-panel">
        <div class="um-toolbar">
          <div class="um-filters">
            <input id="um-search" class="master-search" type="search" placeholder="Cari nama atau email..." autocomplete="off">
            <select id="um-role-filter" class="um-select" aria-label="Filter role">
              <option value="">Semua Role</option>
              <option value="SUPER_ADMIN">Super Admin</option>
              <option value="ADMIN">Admin</option>
              <option value="VIEWER">Viewer</option>
            </select>
            <select id="um-status-filter" class="um-select" aria-label="Filter status">
              <option value="">Semua Status</option>
              <option value="ACTIVE">Active</option>
              <option value="INVITED">Invited</option>
              <option value="DISABLED">Disabled</option>
              <option value="EXPIRED">Expired</option>
            </select>
          </div>
          <button id="um-refresh" type="button" class="btn btn-secondary">↻ Refresh</button>
        </div>
        <div id="um-notice" class="um-notice hidden" role="status" aria-live="polite"></div>
        <div class="um-list-info">
          <div><strong>Daftar Pengguna</strong><span id="um-total" class="master-count">Memuat...</span></div>
        </div>
        <div class="table-wrapper">
          <table class="data-table um-table">
            <thead><tr>
              <th>Nama</th><th>Email</th><th>Role</th><th>Status</th><th>Terakhir Diperbarui</th>
            </tr></thead>
            <tbody id="um-table-body"><tr><td colspan="5" class="empty-state">Memuat daftar pengguna...</td></tr></tbody>
          </table>
        </div>
      </section>`;

    const search = document.getElementById("um-search");
    const role = document.getElementById("um-role-filter");
    const status = document.getElementById("um-status-filter");
    const refresh = document.getElementById("um-refresh");
    const tbody = document.getElementById("um-table-body");
    const total = document.getElementById("um-total");
    const notice = document.getElementById("um-notice");
    let allUsers = [];

    function showNotice(message, isError) {
      notice.textContent = message;
      notice.classList.remove("hidden", "um-notice-error", "um-notice-success");
      notice.classList.add(isError ? "um-notice-error" : "um-notice-success");
    }

    function renderRows() {
      const query = search.value.trim().toLowerCase();
      const selectedRole = role.value;
      const selectedStatus = status.value;
      const users = allUsers.filter(function (user) {
        const matchesQuery = !query ||
          escapeText(user.display_name).toLowerCase().includes(query) ||
          escapeText(user.email).toLowerCase().includes(query);
        return matchesQuery &&
          (!selectedRole || user.role === selectedRole) &&
          (!selectedStatus || user.status === selectedStatus);
      });

      total.textContent = users.length + " dari " + allUsers.length + " pengguna";
      tbody.replaceChildren();

      if (!users.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.className = "empty-state";
        cell.textContent = allUsers.length ? "Tidak ada pengguna yang sesuai dengan filter." : "Belum ada data pengguna.";
        row.appendChild(cell);
        tbody.appendChild(row);
        return;
      }

      users.forEach(function (user) {
        const row = document.createElement("tr");
        [user.display_name || "—", user.email || "—"].forEach(function (value) {
          const cell = document.createElement("td");
          cell.textContent = escapeText(value);
          row.appendChild(cell);
        });

        const roleCell = document.createElement("td");
        const roleLabel = document.createElement("span");
        roleLabel.className = "um-role";
        roleLabel.textContent = escapeText(user.role || "—").replaceAll("_", " ");
        roleCell.appendChild(roleLabel);
        row.appendChild(roleCell);

        const statusCell = document.createElement("td");
        const statusLabel = document.createElement("span");
        statusLabel.className = statusClass(user.status);
        statusLabel.textContent = escapeText(user.status || "—");
        statusCell.appendChild(statusLabel);
        row.appendChild(statusCell);

        const updatedCell = document.createElement("td");
        updatedCell.textContent = formatDate(user.updated_at);
        row.appendChild(updatedCell);
        tbody.appendChild(row);
      });
    }

    function loadUsers() {
      refresh.disabled = true;
      refresh.textContent = "Memuat...";
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Memuat daftar pengguna...</td></tr>';
      notice.classList.add("hidden");

      google.script.run
        .withSuccessHandler(function (result) {
          refresh.disabled = false;
          refresh.textContent = "↻ Refresh";
          if (!result || result.ok !== true || !Array.isArray(result.users)) {
            showNotice((result && result.message) || "Respons daftar pengguna tidak sesuai.", true);
            allUsers = [];
            renderRows();
            return;
          }
          allUsers = result.users;
          renderRows();
        })
        .withFailureHandler(function (error) {
          refresh.disabled = false;
          refresh.textContent = "↻ Refresh";
          allUsers = [];
          renderRows();
          showNotice(error && error.message ? error.message : "Gagal memuat daftar pengguna.", true);
        })
        .getUserManagementList({
          p_search: search.value.trim(),
          p_role: role.value,
          p_status: status.value
        });
    }

    search.addEventListener("input", renderRows);
    role.addEventListener("change", loadUsers);
    status.addEventListener("change", loadUsers);
    refresh.addEventListener("click", loadUsers);
    loadUsers();
  }

  window.initWmsUserManagementPage = initWmsUserManagementPage;
})();
