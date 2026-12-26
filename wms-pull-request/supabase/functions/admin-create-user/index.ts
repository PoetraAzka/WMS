import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";


function reply(ok: boolean, message: string) {
  return new Response(JSON.stringify({ ok, message }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function secretKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keys) return JSON.parse(keys)["default"];
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authorization = req.headers.get("Authorization") ?? "";
    const apikey = req.headers.get("apikey") ?? "";
    if (!authorization || !apikey) return reply(false, "Sesi login tidak ditemukan.");

    const body = await req.json();
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    if (password.length < 8 || password.length > 72) {
      return reply(false, "Password harus 8 sampai 72 karakter.");
    }

    const url = Deno.env.get("SUPABASE_URL")!;

    // Dijalankan dengan sesi pemanggil: database menolak selain Super Admin aktif.
    const caller = createClient(url, apikey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const added = await caller.rpc("wms_admin_add_user", {
      p_email: email,
      p_display_name: String(body.display_name ?? ""),
      p_role: String(body.role ?? ""),
    });

    // "Sudah terdaftar" hanya muncul setelah cek Super Admin lolos.
    // Dalam kasus itu, lanjutkan untuk membuat akun login yang belum ada.
    const alreadyListed = added.error?.message === "Email sudah terdaftar.";
    if (added.error && !alreadyListed) return reply(false, added.error.message);

    const admin = createClient(url, secretKey(), { auth: { persistSession: false } });
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (created.error) {
      if (created.error.code === "email_exists") {
        return reply(
          !alreadyListed,
          "Akun login " + email + " sudah ada sebelumnya. Password lama tetap berlaku, tidak diganti.",
        );
      }
      // Batalkan baris yang baru saja dibuat agar tidak menggantung.
      if (!alreadyListed) {
        await admin.from("admin_users").delete().eq("email", email);
      }
      return reply(false, "Akun login gagal dibuat: " + created.error.message);
    }

    return reply(
      true,
      alreadyListed
        ? "Akun login untuk " + email + " berhasil dibuat. Nama dan role lama tidak diubah."
        : "User " + email + " berhasil dibuat dan sudah bisa login.",
    );
  } catch (error) {
    return reply(false, error instanceof Error ? error.message : "Terjadi kesalahan.");
  }
});
