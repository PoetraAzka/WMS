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
          <h1>Manajemen Pengguna</h1>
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
              <option value="ACTIVE">Aktif</option>
              <option value="INVITED">Invited</option>
              <option value="DISABLED">Disabled</option>
              <option value="EXPIRED">Expired</option>
            </select>
          </div>
          <button id="um-add" type="button" class="btn btn-primary">+ Tambah User</button>
          <button id="um-refresh" type="button" class="btn btn-secondary">↻ Muat Ulang</button>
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
  `;

      view.querySelector("#um-back").addEventListener("click", function () {
        selectedUser = null;
        renderRows();
      });

      const initials = textValue(user.display_name).trim().split(/\s+/).slice(0, 2)
        .map(function (part) { return part.charAt(0); }).join("").toUpperCase();
      view.querySelector(".um-avatar").textContent = initials || "U";
      view.querySelector("#um-detail-name").textContent = textValue(user.display_name);
      view.querySelector("#um-detail-email").textContent = textValue(user.email);

      const roleBadge = view.querySelector("#um-detail-role");
      roleBadge.textContent = textValue(user.role).replaceAll("_", " ");
      const statusBadge = view.querySelector("#um-detail-status");
      statusBadge.className = statusClass(user.status);
      statusBadge.textContent = textValue(user.status);

      const actions = document.createElement("section");
      actions.className = "um-actions-section";
      const actionsHeader = document.createElement("div");
      actionsHeader.className = "um-actions-heading";
      const actionsTitle = document.createElement("div");
      const actionsHeading = document.createElement("h3");
      actionsHeading.textContent = "Pengelolaan Akun";
      const actionsDescription = document.createElement("p");
      actionsDescription.textContent = "Ubah profil, role, dan status akses pengguna.";
      actionsTitle.append(actionsHeading, actionsDescription);
      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.className = "btn btn-primary";
      editButton.textContent = "Ubah Pengguna";
      const statusButton = document.createElement("button");
      statusButton.type = "button";
      statusButton.className = user.status === "ACTIVE" ? "btn btn-secondary" : "btn btn-primary";
      statusButton.textContent = user.status === "ACTIVE" ? "Nonaktifkan Pengguna" : "Aktifkan Pengguna";
      statusButton.disabled = !["ACTIVE", "DISABLED"].includes(user.status);
      actionsHeader.append(actionsTitle, editButton, statusButton);
      const editPanel = document.createElement("div");
      editPanel.className = "um-edit-panel hidden";
      actions.append(actionsHeader, editPanel);
      view.appendChild(actions);

      statusButton.addEventListener("click", function () {
        const nextActive = user.status !== "ACTIVE";
        const actionLabel = nextActive ? "mengaktifkan" : "menonaktifkan";
        if (!window.confirm("Yakin ingin " + actionLabel + " akun " + textValue(user.email) + "?")) return;
        statusButton.disabled = true;
        statusButton.textContent = "Memproses...";
        google.script.run
          .withSuccessHandler(function (result) {
            if (!result || result.ok !== true) {
              statusButton.disabled = false;
              statusButton.textContent = nextActive ? "Aktifkan Pengguna" : "Nonaktifkan Pengguna";
              showNotice((result && result.message) || "Perubahan status gagal.", true);
              return;
            }
            showNotice(result.message || "Status akun berhasil diperbarui.", false);
            loadUsers(user.email);
          })
          .withFailureHandler(function (error) {
            statusButton.disabled = false;
            statusButton.textContent = nextActive ? "Aktifkan Pengguna" : "Nonaktifkan Pengguna";
            showNotice(error && error.message ? error.message : "Gagal mengubah status akun.", true);
          })
          .setUserActive({ email: user.email, is_active: nextActive });
      });

      editButton.addEventListener("click", function () {
        editPanel.classList.toggle("hidden");
        if (editPanel.childElementCount) return;
        const form = document.createElement("form");
        form.className = "um-edit-form";
        const fieldsWrap = document.createElement("div");
        fieldsWrap.className = "um-edit-fields";

        const nameLabel = document.createElement("label");
        nameLabel.textContent = "Nama Lengkap";
        const nameInput = document.createElement("input");
        nameInput.type = "text";
        nameInput.minLength = 2;
        nameInput.maxLength = 100;
        nameInput.required = true;
        nameInput.value = user.display_name || "";
        nameLabel.appendChild(nameInput);

        const roleLabel = document.createElement("label");
        roleLabel.textContent = "Role";
        const roleSelect = document.createElement("select");
        ["SUPER_ADMIN", "ADMIN", "VIEWER"].forEach(function (value) {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = value.replaceAll("_", " ");
          roleSelect.appendChild(option);
        });
        roleSelect.value = user.role || "ADMIN";
        roleLabel.appendChild(roleSelect);
        fieldsWrap.append(nameLabel, roleLabel);

        const footer = document.createElement("div");
        footer.className = "um-edit-footer";
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "btn btn-secondary";
        cancel.textContent = "Batal";
        const save = document.createElement("button");
        save.type = "submit";
        save.className = "btn btn-primary";
        save.textContent = "Simpan Perubahan";
        footer.append(cancel, save);
        const feedback = document.createElement("p");
        feedback.className = "um-edit-feedback";
        form.append(fieldsWrap, footer, feedback);
        editPanel.appendChild(form);

        cancel.addEventListener("click", function () {
          editPanel.classList.add("hidden");
          editPanel.replaceChildren();
        });
        form.addEventListener("submit", function (event) {
          event.preventDefault();
          const displayName = nameInput.value.trim();
          if (displayName.length < 2 || displayName.length > 100) {
            feedback.textContent = "Nama harus terdiri dari 2 sampai 100 karakter.";
            feedback.classList.add("um-edit-error");
            return;
          }
          save.disabled = true;
          save.textContent = "Menyimpan...";
          google.script.run
            .withSuccessHandler(function (result) {
              if (!result || result.ok !== true) {
                save.disabled = false;
                save.textContent = "Simpan Perubahan";
                feedback.textContent = (result && result.message) || "Perubahan gagal disimpan.";
                feedback.classList.add("um-edit-error");
                return;
              }
              showNotice("Data pengguna berhasil diperbarui.", false);
              loadUsers(user.email);
            })
            .withFailureHandler(function (error) {
              save.disabled = false;
              save.textContent = "Simpan Perubahan";
              feedback.textContent = error && error.message ? error.message : "Gagal menyimpan perubahan.";
              feedback.classList.add("um-edit-error");
            })
            .updateAdminUser({
              email: user.email,
              display_name: displayName,
              role: roleSelect.value
            });
        });
      });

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

    function loadUsers(selectedEmail) {
      refresh.disabled = true;
      refresh.textContent = "Memuat...";
      view.innerHTML = '<div class="um-loading">Memuat daftar pengguna...</div>';
      notice.classList.add("hidden");
      selectedUser = null;

      google.script.run
        .withSuccessHandler(function (result) {
          refresh.disabled = false;
          refresh.textContent = "↻ Muat Ulang";
          if (!result || result.ok !== true || !Array.isArray(result.users)) {
            allUsers = [];
            renderRows();
            showNotice((result && result.message) || "Respons daftar pengguna tidak sesuai.", true);
            return;
          }
          allUsers = result.users;
          if (selectedEmail) {
            selectedUser = allUsers.find(function (item) { return item.email === selectedEmail; }) || null;
            if (selectedUser) renderDetail();
            else renderRows();
          } else {
            renderRows();
          }
        })
        .withFailureHandler(function (error) {
          refresh.disabled = false;
          refresh.textContent = "↻ Muat Ulang";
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


    function renderAddForm() {
      selectedUser = null;
      notice.classList.add("hidden");
      view.innerHTML = `
        <form id="um-add-form" class="um-edit-form">
          <h3>Tambah User Baru</h3>
          <div class="um-edit-fields">
            <label>Nama Lengkap
              <input id="um-add-name" type="text" minlength="2" maxlength="100" required autocomplete="off">
            </label>
            <label>Email
              <input id="um-add-email" type="email" maxlength="150" required autocomplete="off">
            </label>
            <label>Role
              <select id="um-add-role">
                <option value="ADMIN">Admin</option>
                <option value="SUPER_ADMIN">Super Admin</option>
              </select>
            </label>
          </div>
          <div class="um-edit-fields">
            <label>Password
              <input id="um-add-password" type="password" minlength="8" maxlength="72" required autocomplete="new-password">
            </label>
            <label>Ulangi Password
              <input id="um-add-confirm" type="password" minlength="8" maxlength="72" required autocomplete="new-password">
            </label>
          </div>
          <label><input id="um-add-show" type="checkbox"> Tampilkan password</label>
          <div class="um-edit-footer">
            <button id="um-add-cancel" type="button" class="btn btn-secondary">Batal</button>
            <button id="um-add-save" type="submit" class="btn btn-primary">Simpan User</button>
          </div>
        </form>`;

      view.querySelector("#um-add-cancel").addEventListener("click", function () {
        renderRows();
      });

      view.querySelector("#um-add-show").addEventListener("change", function (event) {
        const type = event.target.checked ? "text" : "password";
        view.querySelector("#um-add-password").type = type;
        view.querySelector("#um-add-confirm").type = type;
      });

      view.querySelector("#um-add-form").addEventListener("submit", async function (event) {
        event.preventDefault();
        const save = view.querySelector("#um-add-save");
        const email = view.querySelector("#um-add-email").value.trim().toLowerCase();
        const password = view.querySelector("#um-add-password").value;
        if (password !== view.querySelector("#um-add-confirm").value) {
          showNotice("Ulangi Password tidak sama dengan Password.", true);
          return;
        }
        save.disabled = true;
        save.textContent = "Menyimpan...";

        try {
          const response = await window.WMS_AUTH.client.functions.invoke("admin-create-user", {
            body: {
              email: email,
              password: password,
              display_name: view.querySelector("#um-add-name").value.trim(),
              role: view.querySelector("#um-add-role").value
            }
          });
          if (response.error) {
            throw new Error("Edge Function admin-create-user gagal dipanggil: " + response.error.message);
          }
          if (!response.data || response.data.ok !== true) {
            throw new Error((response.data && response.data.message) || "Gagal menambahkan user.");
          }

          renderRows();
          showNotice(response.data.message, false);
          loadUsers();
        } catch (error) {
          save.disabled = false;
          save.textContent = "Simpan User";
          showNotice(error && error.message ? error.message : "Gagal menambahkan user.", true);
        }
      });
    }

    document.getElementById("um-add").addEventListener("click", renderAddForm);

    search.addEventListener("input", renderRows);
    role.addEventListener("change", loadUsers);
    status.addEventListener("change", loadUsers);
    refresh.addEventListener("click", loadUsers);
    loadUsers();
  }

  window.initWmsUserManagementPage = initWmsUserManagementPage;
})();
