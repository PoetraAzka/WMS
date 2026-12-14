/**
 * Cloudflare Pages Function
 * Route: POST /api/user-management/status
 *
 * Required Cloudflare bindings:
 * - SUPABASE_URL
 * - SUPABASE_ANON_KEY
 * - SUPABASE_SERVICE_ROLE_KEY (Secret)
 *
 * The caller's JWT is used for the WMS RPC so database permissions remain
 * authoritative. The Service Role key is used only for Supabase Auth Admin API.
 */

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });

const normalizeUrl = (value) => String(value || "").trim().replace(/\/+$/, "");

async function readJson(response) {
  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch (_) {
    data = { message: raw || "Respons server tidak valid." };
  }
  return { data, raw };
}

async function findAuthUserByEmail(baseUrl, serviceKey, email) {
  const perPage = 1000;
  const maxPages = 100;

  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL(baseUrl + "/auth/v1/admin/users");
    url.searchParams.set("page", String(page));
    url.searchParams.set("per_page", String(perPage));

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        apikey: serviceKey,
        Authorization: "Bearer " + serviceKey
      }
    });

    const { data } = await readJson(response);
    if (!response.ok) {
      throw new Error(
        (data && (data.msg || data.message || data.error_description)) ||
        "Gagal mencari akun pada Supabase Auth."
      );
    }

    const users = Array.isArray(data && data.users) ? data.users : [];
    const match = users.find(
      (user) => String(user.email || "").trim().toLowerCase() === email
    );
    if (match) return match;
    if (users.length < perPage) return null;
  }

  throw new Error("Pencarian akun melewati batas halaman yang diizinkan.");
}

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== "POST") {
    return json({ ok: false, message: "Method tidak diizinkan." }, 405);
  }

  const baseUrl = normalizeUrl(env.SUPABASE_URL);
  const anonKey = String(env.SUPABASE_ANON_KEY || "").trim();
  const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  if (!baseUrl || !anonKey || !serviceKey) {
    return json({
      ok: false,
      message: "Konfigurasi Supabase pada Cloudflare Pages belum lengkap."
    }, 500);
  }

  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ ok: false, message: "Origin request tidak diizinkan." }, 403);
  }

  const authorization = request.headers.get("Authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) {
    return json({ ok: false, message: "Sesi login tidak ditemukan. Silakan login kembali." }, 401);
  }
  const accessToken = tokenMatch[1].trim();

  let payload;
  try {
    payload = await request.json();
  } catch (_) {
    return json({ ok: false, message: "Payload request tidak valid." }, 400);
  }

  const email = String(payload && payload.email || "").trim().toLowerCase();
  const isActive = payload && payload.is_active;

  if (!email || email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ ok: false, message: "Email pengguna tidak valid." }, 400);
  }
  if (typeof isActive !== "boolean") {
    return json({ ok: false, message: "Status akun harus berupa boolean." }, 400);
  }

  // Validate the caller's access token with Supabase Auth.
  const callerResponse = await fetch(baseUrl + "/auth/v1/user", {
    method: "GET",
    headers: {
      apikey: anonKey,
      Authorization: "Bearer " + accessToken
    }
  });
  const callerResult = await readJson(callerResponse);
  if (!callerResponse.ok || !callerResult.data || !callerResult.data.id) {
    return json({ ok: false, message: "Sesi login tidak valid atau sudah kedaluwarsa." }, 401);
  }

  // Resolve the target Auth UUID before changing the WMS database.
  let targetUser;
  try {
    targetUser = await findAuthUserByEmail(baseUrl, serviceKey, email);
  } catch (error) {
    return json({
      ok: false,
      message: error && error.message ? error.message : "Gagal memeriksa akun Supabase Auth."
    }, 502);
  }

  if (!targetUser || !targetUser.id) {
    return json({
      ok: false,
      message: "Akun Auth untuk email tersebut tidak ditemukan. Status WMS tidak diubah."
    }, 404);
  }

  // This RPC enforces SUPER_ADMIN + permission checks and writes the audit log.
  const rpcResponse = await fetch(baseUrl + "/rest/v1/rpc/wms_admin_set_user_active", {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      p_email: email,
      p_is_active: isActive
    })
  });
  const rpcResult = await readJson(rpcResponse);

  if (!rpcResponse.ok || !rpcResult.data || rpcResult.data.ok !== true) {
    const message = rpcResult.data &&
      (rpcResult.data.message || rpcResult.data.error || rpcResult.data.msg);
    return json({
      ok: false,
      message: message || "Perubahan status ditolak oleh database WMS."
    }, rpcResponse.status === 401 || rpcResponse.status === 403 ? rpcResponse.status : 400);
  }

  // Sync Supabase Auth sign-in ban/unban after the WMS database is updated.
  // A failure here does not restore WMS access: is_active in the database is
  // the authoritative gate for protected WMS RPCs.
  const authResponse = await fetch(
    baseUrl + "/auth/v1/admin/users/" + encodeURIComponent(targetUser.id),
    {
      method: "PUT",
      headers: {
        apikey: serviceKey,
        Authorization: "Bearer " + serviceKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        ban_duration: isActive ? "none" : "876000h"
      })
    }
  );
  const authResult = await readJson(authResponse);

  if (!authResponse.ok) {
    return json({
      ok: false,
      partial: true,
      database_updated: true,
      auth_updated: false,
      is_active: isActive,
      message:
        "Status WMS sudah diperbarui, tetapi sinkronisasi blokir login Supabase Auth gagal. " +
        ((authResult.data && (authResult.data.msg || authResult.data.message)) ||
          "Silakan periksa konfigurasi Cloudflare dan Supabase Auth.")
    }, 502);
  }

  return json({
    ok: true,
    partial: false,
    database_updated: true,
    auth_updated: true,
    email,
    is_active: isActive,
    message: isActive
      ? "Akun berhasil diaktifkan."
      : "Akun berhasil dinonaktifkan. Akses ke fungsi WMS yang dilindungi akan ditolak."
  });
}
