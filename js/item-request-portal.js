(function () {
  "use strict";

  const root = document.getElementById("irp-root");
  const cfg = window.WMS_CONFIG || {};
  const tokenFromUrl = new URLSearchParams(window.location.search).get("token") || "";
  const cart = new Map();
  let supabaseClient = null;
  let departments = [];
  let currentRequest = null;
  let currentToken = "";
  let editMode = false;
  let reviewOpen = false;
  let pendingSubmission = null;
  let searchTimer = null;

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }

  function showLoading(message) {
    root.innerHTML = '<section class="irp-loading"><span class="irp-spinner"></span><p>' +
      escapeHtml(message || "Memuat...") + '</p></section>';
  }

  function showError(message) {
    const node = document.getElementById("irp-notice");
    if (!node) return;
    node.className = "irp-notice error";
    node.textContent = message || "Terjadi kesalahan. Silakan coba kembali.";
    node.hidden = false;
  }

  function showNotice(message, type) {
    const node = document.getElementById("irp-notice");
    if (!node) return;
    node.className = "irp-notice " + (type || "");
    node.textContent = message;
    node.hidden = false;
  }

  async function rpc(name, args) {
    if (!supabaseClient) throw new Error("Koneksi Request Portal belum siap. Periksa konfigurasi Supabase.");
    const result = await supabaseClient.rpc(name, args || {});
    if (result.error) throw new Error(result.error.message || "Permintaan ke server gagal.");
    if (result.data && result.data.ok === false) throw new Error(result.data.message || "Permintaan tidak dapat diproses.");
    return result.data || {};
  }

  function randomHex(bytes) {
    const values = new Uint8Array(bytes);
    window.crypto.getRandomValues(values);
    return Array.from(values).map(function (v) { return v.toString(16).padStart(2, "0"); }).join("");
  }

  function randomUuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    const b = new Uint8Array(16);
    window.crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b).map(v => v.toString(16).padStart(2, "0")).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(date);
  }

  function statusLabel(status) {
    const labels = {
      "SUBMITTED": "Menunggu Review",
      "UNDER REVIEW": "Sedang Direview",
      "APPROVED": "Disetujui",
      "ISSUED": "Menunggu Konfirmasi Penerimaan",
      "DELIVERY_ISSUE": "Ada Masalah Penyerahan",
      "COMPLETED": "Selesai",
      "REJECTED": "Ditolak"
    };
    return labels[status] || status || "—";
  }

  function statusClass(status) {
    return String(status || "").toLowerCase().replace(/[^a-z]+/g, "-");
  }

  function renderIntro(title, description) {
    return '<section class="irp-intro"><div class="irp-eyebrow">WMS · EMPLOYEE SELF SERVICE</div><h1>' +
      escapeHtml(title) + '</h1><p>' + escapeHtml(description) + '</p></section>';
  }

  async function loadDepartments() {
    const data = await rpc("wms_get_item_request_departments");
    departments = Array.isArray(data.departments) ? data.departments : [];
    return departments;
  }

  function renderComposer(options) {
    options = options || {};
    const isEdit = Boolean(options.edit);
    const request = options.request || null;
    const departmentOptions = departments.map(function (d) {
      return '<option value="' + escapeHtml(d.department_id) + '"' +
        (request && request.department_id === d.department_id ? " selected" : "") + '>' +
        escapeHtml(d.department_name) + '</option>';
    }).join("");

    root.innerHTML = renderIntro(
      isEdit ? "Perbarui Item Request" : "Ajukan Permintaan Barang",
      isEdit
        ? "Request masih menunggu review Admin. Anda dapat memperbarui daftar barang sebelum request dibuka oleh Admin."
        : "Gunakan portal ini untuk mengajukan kebutuhan barang warehouse. Pengajuan akan masuk ke antrean Admin."
    ) +
    '<div id="irp-notice" class="irp-notice" hidden></div>' +
    '<section class="irp-panel">' +
      '<div class="irp-panel-head"><div><h2>Informasi Pemohon</h2><p>Identitas digunakan untuk mengenali pengajuan Anda.</p></div><span class="irp-step">01</span></div>' +
      '<div class="irp-fields">' +
        '<div class="irp-field"><label for="irp-name">Nama Lengkap <span style="color:#bd3c4d">*</span></label><input id="irp-name" maxlength="150" autocomplete="name" placeholder="Masukkan nama lengkap" value="' + escapeHtml(request ? request.requestor_name : "") + '"' + (isEdit ? " disabled" : "") + '></div>' +
        '<div class="irp-field"><label for="irp-employee">Employee ID <span class="optional">(Opsional)</span></label><input id="irp-employee" maxlength="80" placeholder="Masukkan Employee ID jika ada" value="' + escapeHtml(request ? request.employee_id || "" : "") + '"' + (isEdit ? " disabled" : "") + '></div>' +
        '<div class="irp-field full"><label for="irp-department">Department <span style="color:#bd3c4d">*</span></label><select id="irp-department"' + (isEdit ? " disabled" : "") + '><option value="">Pilih Department</option>' + departmentOptions + '</select></div>' +
      '</div>' +
    '</section>' +
    '<section class="irp-panel">' +
      '<div class="irp-panel-head"><div><h2>Pilih Barang</h2><p>Cari berdasarkan nama barang. Barang dengan tracking individual tidak tersedia di portal ini.</p></div><span class="irp-step">02</span></div>' +
      '<div class="irp-search-row"><input id="irp-search" class="irp-search-input" type="search" autocomplete="off" placeholder="Ketik nama barang yang dibutuhkan..."><button id="irp-search-btn" class="irp-btn irp-btn-secondary" type="button">Cari Barang</button></div>' +
      '<div id="irp-results" class="irp-search-results"></div>' +
    '</section>' +
    '<section class="irp-panel">' +
      '<div class="irp-panel-head"><div><h2>Keranjang Request</h2><p>Jika barang yang sama ditambahkan kembali, jumlahnya akan digabung.</p></div><span class="irp-step">03</span></div>' +
      '<div id="irp-cart" class="irp-cart-list"></div>' +
      '<div id="irp-cart-total" class="irp-cart-total"><span>Belum ada barang dipilih</span><strong>0 item</strong></div>' +
    '</section>' +
    '<section class="irp-panel">' +
      '<div class="irp-panel-head"><div><h2>Alasan Permintaan</h2><p>Satu alasan untuk seluruh barang yang diajukan.</p></div><span class="irp-step">04</span></div>' +
      '<div class="irp-field"><label for="irp-reason">Alasan / Keterangan <span style="color:#bd3c4d">*</span></label><textarea id="irp-reason" maxlength="2000" placeholder="Jelaskan kebutuhan barang yang diajukan..."' + (isEdit ? " disabled" : "") + '>' + escapeHtml(request ? request.reason : "") + '</textarea></div>' +
      (isEdit ? '<div class="irp-hint">Identitas pemohon dan alasan tidak dapat diubah saat mengedit daftar barang.</div>' : '') +
      '<div id="irp-review" class="irp-review" hidden></div>' +
      '<div class="irp-actions">' +
        (isEdit ? '<button id="irp-edit-back" type="button" class="irp-btn irp-btn-secondary">Kembali</button><button id="irp-save-edit" type="button" class="irp-btn irp-btn-primary">Simpan Perubahan</button>' :
          '<button id="irp-review-btn" type="button" class="irp-btn irp-btn-primary">Tinjau Request</button>') +
      '</div>' +
    '</section>';

    if (isEdit && Array.isArray(options.items)) {
      options.items.forEach(function (item) {
        cart.set(item.item_id, {
          item_id: item.item_id, item_code: item.item_code,
          item_name: item.item_name, uom_name: item.uom_name,
          quantity: Number(item.quantity)
        });
      });
    }
    renderCart();
    bindComposerEvents(isEdit);
  }

  async function searchItems() {
    const input = document.getElementById("irp-search");
    const results = document.getElementById("irp-results");
    if (!input || !results) return;
    const query = input.value.trim();
    if (query.length < 2) {
      results.innerHTML = '<div class="irp-empty">Ketik minimal 2 huruf untuk mencari barang.</div>';
      return;
    }
    results.innerHTML = '<div class="irp-empty"><span class="irp-spinner"></span><br> Mencari barang...</div>';
    try {
      const data = await rpc("wms_get_item_request_catalog", { p_search: query });
      const items = Array.isArray(data.items) ? data.items : [];
      if (!items.length) {
        results.innerHTML = '<div class="irp-empty">Barang tidak ditemukan. Coba kata kunci lain.</div>';
        return;
      }
      results.innerHTML = items.map(function (item) {
        return '<article class="irp-result"><div class="irp-result-main"><div class="irp-result-name">' + escapeHtml(item.item_name) +
          '</div><div class="irp-result-meta">' + escapeHtml(item.item_code) + ' · Satuan: ' + escapeHtml(item.uom_name) +
          '</div></div><button class="irp-btn irp-btn-secondary" type="button" data-add-item="' + escapeHtml(item.item_id) + '">+ Tambah</button></article>';
      }).join("");
      results.dataset.items = JSON.stringify(items);
    } catch (error) {
      results.innerHTML = '<div class="irp-empty">' + escapeHtml(error.message) + '</div>';
    }
  }

  function addItem(itemId) {
    const results = document.getElementById("irp-results");
    let items = [];
    try { items = JSON.parse(results.dataset.items || "[]"); } catch (_) {}
    const item = items.find(x => String(x.item_id) === String(itemId));
    if (!item) return;
    const existing = cart.get(item.item_id);
    if (existing) existing.quantity += 1;
    else cart.set(item.item_id, {
      item_id: item.item_id, item_code: item.item_code,
      item_name: item.item_name, uom_name: item.uom_name, quantity: 1
    });
    const search = document.getElementById("irp-search");
    if (search) search.value = "";
    results.innerHTML = '<div class="irp-empty">Barang ditambahkan. Cari barang berikutnya.</div>';
    results.dataset.items = "[]";
    renderCart();
  }

  function renderCart() {
    const list = document.getElementById("irp-cart");
    const total = document.getElementById("irp-cart-total");
    if (!list || !total) return;
    const items = Array.from(cart.values());
    if (!items.length) {
      list.innerHTML = '<div class="irp-empty">Keranjang masih kosong. Cari dan tambahkan barang yang dibutuhkan.</div>';
      total.innerHTML = '<span>Belum ada barang dipilih</span><strong>0 item</strong>';
      return;
    }
    list.innerHTML = items.map(function (item) {
      return '<div class="irp-cart-row"><div><div class="irp-cart-name">' + escapeHtml(item.item_name) +
        '</div><div class="irp-cart-meta">' + escapeHtml(item.item_code) + ' · ' + escapeHtml(item.uom_name) +
        '</div></div><input class="irp-qty-input" type="number" min="0.0001" step="any" inputmode="decimal" aria-label="Jumlah ' +
        escapeHtml(item.item_name) + '" value="' + escapeHtml(item.quantity) + '" data-cart-qty="' + escapeHtml(item.item_id) +
        '"><button class="irp-remove" type="button" aria-label="Hapus ' + escapeHtml(item.item_name) +
        '" data-remove-item="' + escapeHtml(item.item_id) + '">×</button></div>';
    }).join("");
    const quantity = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    total.innerHTML = '<span>' + items.length + ' jenis barang</span><strong>Total kuantitas: ' + escapeHtml(quantity) + '</strong>';
  }

  function collectItems() {
    return Array.from(cart.values()).map(function (item) {
      return { item_id: item.item_id, quantity: Number(item.quantity) };
    });
  }

  function validateCart() {
    if (!cart.size) throw new Error("Tambahkan minimal satu barang ke keranjang.");
    for (const item of cart.values()) {
      if (!Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0) {
        throw new Error("Jumlah setiap barang harus lebih besar dari nol.");
      }
    }
  }

  function buildReview() {
    const box = document.getElementById("irp-review");
    const name = document.getElementById("irp-name");
    const employee = document.getElementById("irp-employee");
    const department = document.getElementById("irp-department");
    const reason = document.getElementById("irp-reason");
    if (!box) return;
    validateCart();
    if (!editMode) {
      if (!name.value.trim()) throw new Error("Nama lengkap wajib diisi.");
      if (!department.value) throw new Error("Silakan pilih Department.");
      if (!reason.value.trim()) throw new Error("Alasan permintaan wajib diisi.");
    }
    const selectedDepartment = departments.find(d => d.department_id === (department && department.value)) ||
      (currentRequest && { department_name: currentRequest.department_name });
    const lines = Array.from(cart.values()).map(item =>
      '<li>' + escapeHtml(item.item_name) + ' — ' + escapeHtml(item.quantity) + ' ' + escapeHtml(item.uom_name) + '</li>'
    ).join("");
    box.innerHTML = '<h3>Periksa kembali sebelum dikirim</h3>' +
      '<p><strong>Pemohon:</strong> ' + escapeHtml(name ? name.value : currentRequest.requestor_name) + '</p>' +
      '<p><strong>Employee ID:</strong> ' + escapeHtml(employee ? employee.value || "Tidak diisi" : currentRequest.employee_id || "Tidak diisi") + '</p>' +
      '<p><strong>Department:</strong> ' + escapeHtml(selectedDepartment ? selectedDepartment.department_name : "—") + '</p>' +
      '<p><strong>Alasan:</strong> ' + escapeHtml(reason ? reason.value : currentRequest.reason) + '</p>' +
      '<ul class="irp-review-list">' + lines + '</ul>' +
      '<div class="irp-actions"><button id="irp-review-close" class="irp-btn irp-btn-secondary" type="button">Kembali Edit</button>' +
      (editMode ? '<button id="irp-save-edit-confirm" class="irp-btn irp-btn-primary" type="button">Konfirmasi Perubahan</button>' :
        '<button id="irp-submit-confirm" class="irp-btn irp-btn-primary" type="button">Kirim Request</button>') +
      '</div>';
    box.hidden = false;
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function bindComposerEvents(isEdit) {
    const search = document.getElementById("irp-search");
    const searchBtn = document.getElementById("irp-search-btn");
    if (searchBtn) searchBtn.addEventListener("click", searchItems);
    if (search) {
      search.addEventListener("keydown", function (event) {
        if (event.key === "Enter") { event.preventDefault(); searchItems(); }
      });
      search.addEventListener("input", function () {
        window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(function () {
          if (search.value.trim().length >= 2) searchItems();
          else document.getElementById("irp-results").innerHTML = "";
        }, 350);
      });
    }
    root.addEventListener("change", function (event) {
      const input = event.target.closest("[data-cart-qty]");
      if (!input) return;
      const item = cart.get(input.dataset.cartQty);
      if (!item) return;
      const value = Number(input.value);
      if (!Number.isFinite(value) || value <= 0) {
        showNotice("Jumlah harus lebih besar dari nol.", "error");
        input.value = item.quantity;
        return;
      }
      item.quantity = value;
      renderCart();
    });
    const review = document.getElementById("irp-review-btn");
    if (review) review.addEventListener("click", function () {
      try { editMode = false; buildReview(); } catch (error) { showNotice(error.message, "error"); }
    });
    const saveEdit = document.getElementById("irp-save-edit");
    if (saveEdit) saveEdit.addEventListener("click", function () {
      try { buildReview(); } catch (error) { showNotice(error.message, "error"); }
    });
    const back = document.getElementById("irp-edit-back");
    if (back) back.addEventListener("click", function () { editMode = false; renderRequestView(currentRequest, currentToken); });
  }

  function handleRootClick(event) {
    const add = event.target.closest("[data-add-item]");
    if (add) addItem(add.dataset.addItem);
    const remove = event.target.closest("[data-remove-item]");
    if (remove) { cart.delete(remove.dataset.removeItem); renderCart(); }
    const close = event.target.closest("#irp-review-close");
    if (close) document.getElementById("irp-review").hidden = true;
    const submit = event.target.closest("#irp-submit-confirm");
    if (submit) submitRequest();
    const save = event.target.closest("#irp-save-edit-confirm");
    if (save) saveRequestEdit();
  }

  async function submitRequest() {
    const button = document.getElementById("irp-submit-confirm");
    if (button) { button.disabled = true; button.textContent = "Mengirim..."; }
    try {
      validateCart();
      if (!pendingSubmission) {
        pendingSubmission = { access_token: randomHex(32), idempotency_key: randomUuid() };
      }
      const payload = {
        requestor_name: document.getElementById("irp-name").value.trim(),
        employee_id: document.getElementById("irp-employee").value.trim(),
        department_id: document.getElementById("irp-department").value,
        reason: document.getElementById("irp-reason").value.trim(),
        items: collectItems(),
        access_token: pendingSubmission.access_token,
        idempotency_key: pendingSubmission.idempotency_key
      };
      const result = await rpc("wms_create_item_request", { p_payload: payload });
      const link = window.location.origin + window.location.pathname + "?token=" + encodeURIComponent(result.access_token);
      root.innerHTML = renderIntro("Request Berhasil Dikirim", "Pengajuan Anda sudah tercatat dan masuk ke antrean Admin.") +
        '<section class="irp-success-card"><div class="irp-success-icon">✓</div><h2>Terima kasih!</h2>' +
        '<p>Simpan tautan aman di bawah ini. Tautan tersebut digunakan untuk melihat status request dan mengubah atau membatalkan pengajuan selama belum direview Admin.</p>' +
        '<div class="irp-request-no">' + escapeHtml(result.request_no) + '</div>' +
        '<div class="irp-link-box"><input id="irp-request-link" readonly value="' + escapeHtml(link) + '">' +
        '<button id="irp-copy-link" class="irp-btn irp-btn-primary" type="button">Salin Link</button></div>' +
        '<div id="irp-copy-notice" class="irp-hint">Jangan bagikan link ini kepada orang lain karena siapa pun yang memilikinya dapat mengakses request Anda.</div>' +
        '<div class="irp-actions" style="justify-content:center"><a class="irp-btn irp-btn-secondary" href="' + escapeHtml(link) + '">Buka Request Saya</a>' +
        '<a class="irp-btn irp-btn-primary" href="request.html">Buat Request Baru</a></div></section>';
      pendingSubmission = null;
      const copy = document.getElementById("irp-copy-link");
      copy.addEventListener("click", async function () {
        const input = document.getElementById("irp-request-link");
        try { await navigator.clipboard.writeText(input.value); copy.textContent = "Tersalin ✓"; }
        catch (_) { input.select(); document.execCommand("copy"); copy.textContent = "Tersalin ✓"; }
      });
    } catch (error) {
      showNotice(error.message, "error");
      if (button) { button.disabled = false; button.textContent = "Kirim Request"; }
    }
  }

  async function saveRequestEdit() {
    const button = document.getElementById("irp-save-edit-confirm");
    if (button) { button.disabled = true; button.textContent = "Menyimpan..."; }
    try {
      validateCart();
      await rpc("wms_update_item_request_public", {
        p_token: currentToken,
        p_payload: { items: collectItems() }
      });
      editMode = false;
      await loadPublicRequest();
    } catch (error) {
      showNotice(error.message, "error");
      if (button) { button.disabled = false; button.textContent = "Konfirmasi Perubahan"; }
    }
  }

  function renderRequestView(data, token) {
    currentRequest = data.request;
    currentToken = token;
    const request = data.request;
    const items = Array.isArray(data.items) ? data.items : [];
    const permissions = data.permissions || {};
    const itemRows = items.map(item =>
      '<li><strong>' + escapeHtml(item.item_name) + '<small style="display:block;color:#9297aa;font-size:9px;font-weight:500;margin-top:3px">' +
      escapeHtml(item.item_code) + ' · ' + escapeHtml(item.uom_name) + '</small></strong><span>' +
      escapeHtml(item.quantity) + ' ' + escapeHtml(item.uom_name) + '</span></li>'
    ).join("");
    root.innerHTML = renderIntro("Detail Item Request", "Gunakan halaman ini untuk melihat perkembangan pengajuan Anda. Simpan link aman ini.") +
      '<div id="irp-notice" class="irp-notice" hidden></div>' +
      '<section class="irp-panel"><div class="irp-panel-head"><div><h2>' + escapeHtml(request.request_no) +
      '</h2><p>Diajukan pada ' + escapeHtml(formatDate(request.submitted_at)) + '</p></div><span class="irp-status-pill ' +
      statusClass(request.status) + '">' + escapeHtml(statusLabel(request.status)) + '</span></div>' +
      '<div class="irp-detail-grid">' +
        '<div class="irp-detail-box"><small>Nama Pemohon</small><strong>' + escapeHtml(request.requestor_name) + '</strong></div>' +
        '<div class="irp-detail-box"><small>Employee ID</small><strong>' + escapeHtml(request.employee_id || "Tidak diisi") + '</strong></div>' +
        '<div class="irp-detail-box"><small>Department</small><strong>' + escapeHtml(request.department_name || "—") + '</strong></div>' +
        '<div class="irp-detail-box"><small>Status</small><strong>' + escapeHtml(statusLabel(request.status)) + '</strong></div>' +
      '</div></section>' +
      '<section class="irp-panel"><div class="irp-panel-head"><div><h2>Barang yang Diminta</h2><p>' + items.length + ' jenis barang</p></div></div>' +
      '<ul class="irp-detail-items">' + (itemRows || '<li>Belum ada detail barang.</li>') + '</ul>' +
      '<div class="irp-notice" style="margin-top:14px"><strong>Alasan:</strong><br>' + escapeHtml(request.reason) + '</div></section>' +
      (request.status === "REJECTED" ? '<section class="irp-panel"><div class="irp-panel-head"><div><h2>Alasan Penolakan</h2></div></div><p class="irp-notice error">' +
        escapeHtml(request.rejection_explanation || request.rejection_category || "Request ditolak.") + '</p></section>' : '') +
      (request.status === "ISSUED" ? '<section class="irp-panel irp-confirm-panel"><div class="irp-panel-head"><div><h2>Konfirmasi Penerimaan</h2><p>Admin telah memproses pengeluaran barang. Periksa seluruh barang di atas sebelum memberikan konfirmasi.</p></div></div><div class="irp-confirm-note">Konfirmasi hanya jika Anda sudah menerima seluruh barang sesuai jumlah yang tercantum.</div><div class="irp-actions" style="justify-content:flex-start"><button id="irp-confirm-receipt" class="irp-btn irp-btn-primary" type="button">Saya Sudah Menerima Semua Barang</button></div></section>' : '') +
      '<section class="irp-panel"><div class="irp-panel-head"><div><h2>Aksi Request</h2><p>' +
      (permissions.can_edit ? "Request belum direview Admin. Anda masih dapat mengubah barang atau membatalkan request." : "Request tidak dapat diedit atau dibatalkan setelah Admin memulai review.") +
      '</p></div></div><div class="irp-actions" style="justify-content:flex-start">' +
      (permissions.can_edit ? '<button id="irp-edit-request" class="irp-btn irp-btn-primary" type="button">Ubah Daftar Barang</button>' : '') +
      (permissions.can_cancel ? '<button id="irp-cancel-request" class="irp-btn irp-btn-danger" type="button">Batalkan Request</button>' : '') +
      '<button id="irp-copy-current-link" class="irp-btn irp-btn-secondary" type="button">Salin Link Aman</button>' +
      '</div></section>';

    const confirmReceipt = document.getElementById("irp-confirm-receipt");
    if (confirmReceipt) confirmReceipt.addEventListener("click", confirmRequestReceipt);
    const edit = document.getElementById("irp-edit-request");
    if (edit) edit.addEventListener("click", function () {
      editMode = true;
      cart.clear();
      renderComposer({ edit: true, request: request, items: items });
    });
    const cancel = document.getElementById("irp-cancel-request");
    if (cancel) cancel.addEventListener("click", cancelRequest);
    const copy = document.getElementById("irp-copy-current-link");
    if (copy) copy.addEventListener("click", async function () {
      try { await navigator.clipboard.writeText(window.location.href); copy.textContent = "Tersalin ✓"; }
      catch (_) { showNotice("Salin URL dari address bar browser.", ""); }
    });
  }

  async function confirmRequestReceipt() {
    const button = document.getElementById("irp-confirm-receipt");
    if (!currentToken || !button || button.disabled) return;
    if (!window.confirm("Konfirmasi bahwa Anda telah menerima seluruh barang sesuai daftar dan jumlah pada request ini?")) return;
    button.disabled = true;
    button.textContent = "Menyimpan konfirmasi...";
    try {
      await rpc("wms_confirm_item_request_completion", { p_token: currentToken });
      showNotice("Penerimaan berhasil dikonfirmasi. Request sekarang berstatus Selesai.", "success");
      await loadPublicRequest();
    } catch (error) {
      showNotice(error.message || "Konfirmasi penerimaan gagal disimpan.", "error");
      button.disabled = false;
      button.textContent = "Saya Sudah Menerima Semua Barang";
    }
  }

  async function cancelRequest() {
    if (!window.confirm("Batalkan request ini? Request akan dihapus permanen dan tidak dapat dipulihkan.")) return;
    try {
      await rpc("wms_cancel_item_request_public", { p_token: currentToken });
      root.innerHTML = renderIntro("Request Dibatalkan", "Pengajuan Anda sudah dibatalkan dan dihapus sesuai ketentuan.") +
        '<section class="irp-success-card"><div class="irp-success-icon">✓</div><h2>Request dibatalkan</h2>' +
        '<p>Anda dapat membuat pengajuan baru jika masih membutuhkan barang.</p><a class="irp-btn irp-btn-primary" href="request.html">Buat Request Baru</a></section>';
    } catch (error) { showNotice(error.message, "error"); }
  }

  async function loadPublicRequest() {
    showLoading("Memuat detail request...");
    try {
      const data = await rpc("wms_get_item_request_public", { p_token: currentToken });
      if (!data.request) throw new Error("Data request tidak ditemukan.");
      await loadDepartments();
      const department = departments.find(d => d.department_id === data.request.department_id);
      data.request.department_name = department ? department.department_name : "—";
      renderRequestView(data, currentToken);
    } catch (error) {
      root.innerHTML = renderIntro("Link Request Tidak Valid", "Link mungkin salah, sudah tidak berlaku, atau request telah dibatalkan.") +
        '<div class="irp-notice error">' + escapeHtml(error.message) + '</div>' +
        '<a class="irp-btn irp-btn-primary" href="request.html">Buat Request Baru</a>';
    }
  }

  async function start() {
    try {
      const url = String(cfg.SUPABASE_URL || "").trim();
      const key = String(cfg.SUPABASE_ANON_KEY || "").trim();
      if (!url || !key || !window.supabase || typeof window.supabase.createClient !== "function") {
        throw new Error("Konfigurasi Supabase belum tersedia. Hubungi Admin WMS.");
      }
      supabaseClient = window.supabase.createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      });
      if (tokenFromUrl) {
        currentToken = tokenFromUrl;
        await loadPublicRequest();
        return;
      }
      showLoading("Memuat Department...");
      await loadDepartments();
      renderComposer();
      const results = document.getElementById("irp-results");
      if (results) results.innerHTML = '<div class="irp-empty">Ketik minimal 2 huruf untuk mencari barang.</div>';
    } catch (error) {
      root.innerHTML = renderIntro("Request Portal Belum Siap", "Portal tidak dapat terhubung ke database WMS.") +
        '<div class="irp-notice error">' + escapeHtml(error.message) + '</div>';
    }
  }

  root.addEventListener("click", handleRootClick);
  start();
})();
