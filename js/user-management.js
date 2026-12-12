(function () {
  "use strict";

  function textValue(value) {
    return value == null || value === "" ? "—" : String(value);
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

    let allUsers = [];
    let selectedUser = null;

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
        <div id="um-view"></div>
      </section>`;

    const search = document.getElementById("um-search");
    const role = document.getElementById("um-role-filter");
    const status = document.getElementById("um-status-filter");
    const refresh = document.getElementById("um-refresh");
    const view = document.getElementById("um-view");
    const notice = document.getElementById("um-notice");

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
          textValue(user.display_name).toLowerCase().includes(query) ||
          textValue(user.email).toLowerCase().includes(query);
        return matchesQuery &&
          (!selectedRole || user.role === selectedRole) &&
          (!selectedStatus || user.status === selectedStatus);
      });

      view.innerHTML = `
        <div class="um-list-info">
          <div><strong>Daftar Pengguna</strong><span class="master-count">${users.length} dari ${allUsers.length} pengguna</span></div>
        </div>
        <div class="table-wrapper">
          <table class="data-table um-table">
            <thead><tr>
              <th>Nama</th><th>Email</th><th>Role</th><th>Status</th><th>Terakhir Diperbarui</th>
            </tr></thead>
            <tbody id="um-table-body"></tbody>
          </table>
        </div>`;

      const tbody = view.querySelector("#um-table-body");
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
        row.className = "um-user-row";
        row.tabIndex = 0;
        row.setAttribute("role", "button");
        row.setAttribute("aria-label", "Lihat detail " + textValue(user.display_name));

        [user.display_name, user.email].forEach(function (value) {
          const cell = document.createElement("td");
          cell.textContent = textValue(value);
          row.appendChild(cell);
        });

        const roleCell = document.createElement("td");
        const roleLabel = document.createElement("span");
        roleLabel.className = "um-role";
        roleLabel.textContent = textValue(user.role).replaceAll("_", " ");
        roleCell.appendChild(roleLabel);
        row.appendChild(roleCell);

        const statusCell = document.createElement("td");
        const statusLabel = document.createElement("span");
        statusLabel.className = statusClass(user.status);
        statusLabel.textContent = textValue(user.status);
        statusCell.appendChild(statusLabel);
        row.appendChild(statusCell);

        const updatedCell = document.createElement("td");
        updatedCell.textContent = formatDate(user.updated_at);
        row.appendChild(updatedCell);

        row.addEventListener("click", function () {
          selectedUser = user;
          renderDetail();
        });
        row.addEventListener("keydown", function (event) {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            selectedUser = user;
            renderDetail();
          }
        });

        tbody.appendChild(row);
      });
    }

    function addDetailField(container, label, value) {
      const item = document.createElement("div");
      item.className = "um-detail-field";
      const title = document.createElement("span");
      title.className = "um-detail-label";
      title.textContent = label;
      const contentValue = document.createElement("strong");
      contentValue.className = "um-detail-value";
      contentValue.textContent = textValue(value);
      item.append(title, contentValue);
      container.appendChild(item);
    }

    function renderDetail() {
      if (!selectedUser) {
        renderRows();
        return;
      }

      const user = selectedUser;
      view.innerHTML = `
        <div class="um-detail-toolbar">
          <button id="um-back" type="button" class="btn btn-secondary">← Kembali ke Daftar Pengguna</button>
        </div>
        <div class="um-detail-header">
          <div class="um-avatar" aria-hidden="true"></div>
          <div class="um-detail-identity">
            <h2 id="um-detail-name"></h2>
            <p id="um-detail-email"></p>
            <div class="um-detail-badges"><span id="um-detail-role" class="um-role"></span><span id="um-detail-status"></span></div>
          </div>
        </div>
        <section class="um-detail-section">
          <h3>Informasi Akun</h3>
          <div id="um-detail-fields" class="um-detail-grid"></div>
        </section>
        <p class="um-detail-note">Informasi akun ditampilkan dalam mode baca. Pengelolaan akun akan tersedia setelah fungsi undangan dan perubahan akun selesai dibuat.</p>`;

      view.querySelector("#um-back").addEventListener("click", function () {
        selectedUser = null;
        renderRows();
      });

      const initials = textValue(user.display_name).trim().split(/\\s+/).slice(0, 2)
        .map(function (part) { return part.charAt(0); }).join("").toUpperCase();
      view.querySelector(".um-avatar").textContent = initials || "U";
      view.querySelector("#um-detail-name").textContent = textValue(user.display_name);
      view.querySelector("#um-detail-email").textContent = textValue(user.email);

      const roleBadge = view.querySelector("#um-detail-role");
      roleBadge.textContent = textValue(user.role).replaceAll("_", " ");
      const statusBadge = view.querySelector("#um-detail-status");
      statusBadge.className = statusClass(user.status);
      statusBadge.textContent = textValue(user.status);

      const fields = view.querySelector("#um-detail-fields");
      addDetailField(fields, "Nama Lengkap", user.display_name);
      addDetailField(fields, "Email", user.email);
      addDetailField(fields, "Role", textValue(user.role).replaceAll("_", " "));
      addDetailField(fields, "Status Akun", user.status);
      addDetailField(fields, "Dibuat Pada", formatDate(user.created_at));
      addDetailField(fields, "Terakhir Diperbarui", formatDate(user.updated_at));
      addDetailField(fields, "Undangan Dikirim", formatDate(user.invited_at));
      addDetailField(fields, "Masa Berlaku Undangan", formatDate(user.invitation_expires_at));
      addDetailField(fields, "Undangan Diterima", formatDate(user.invitation_accepted_at));
    }

    function loadUsers() {
      refresh.disabled = true;
      refresh.textContent = "Memuat...";
      view.innerHTML = '<div class="um-loading">Memuat daftar pengguna...</div>';
      notice.classList.add("hidden");
      selectedUser = null;

      google.script.run
        .withSuccessHandler(function (result) {
          refresh.disabled = false;
          refresh.textContent = "↻ Refresh";
          if (!result || result.ok !== true || !Array.isArray(result.users)) {
            allUsers = [];
            renderRows();
            showNotice((result && result.message) || "Respons daftar pengguna tidak sesuai.", true);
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