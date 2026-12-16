// THK-Academic files in Google Drive only (owner, 12 Dec 2026). Buckets sv-photos / lesson-plans / acad-news are a short stop.
//  POST {action:'put', bucket, path}  (user token) — copy the file to Drive through THK-Academic's OWN Apps Script, then remove the bucket copy
//  POST {action:'get', bucket, path}  (user token) — return the file bytes (from Drive, or from the bucket while it is still there)
//  POST with header x-acad-secret      (pg_cron, private.acad_drive_kick) — move leftovers (≤ 10 per run, one by one)
// The caller's right is decided by public.acad_file_read() run with the caller's own token (their RLS). The Apps Script URL and
// secret live in private.acad_drive_config (never in this file). Deployed with verify_jwt off (pg_net has no JWT); user calls need a valid token.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2.45.4";
import { decodeBase64, encodeBase64 } from "jsr:@std/encoding@1/base64";

const BUCKETS = ["sv-photos", "lesson-plans", "acad-news", "ss-signs"];
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "method" });
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: cfgRows } = await admin.rpc("acad_drive_cfg");
  const cfg = Array.isArray(cfgRows) ? cfgRows[0] : null;

  const sweep = req.headers.get("x-acad-secret");
  if (sweep) {
    const { data: items } = await admin.rpc("acad_drive_take", { p_secret: sweep });
    if (!Array.isArray(items)) return reply(403, { error: "forbidden" });
    let done = 0;
    for (const it of items) { if ((await move(admin, cfg, it.bucket, it.path, it.owner)).ok) done++; }
    return reply(200, { ok: true, tried: items.length, done });
  }

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return reply(401, { error: "auth" });
  let body: { action?: string; bucket?: string; path?: string };
  try { body = await req.json(); } catch { return reply(400, { error: "bad_request" }); }
  const bucket = String(body.bucket ?? ""), path = String(body.path ?? ""), action = String(body.action ?? "");
  if (!BUCKETS.includes(bucket) || !/^[\w.\-\/]{3,200}$/.test(path) || path.includes("..")) return reply(400, { error: "bad_request" });

  const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } }, auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: who } = await user.auth.getUser();
  if (!who?.user) return reply(401, { error: "auth" });
  const { data: ok } = await user.rpc("acad_file_read", { p_bucket: bucket, p_path: path });
  if (ok !== true) return reply(403, { error: "forbidden" });

  if (action === "put") {
    const { data: up } = await admin.rpc("acad_drive_owner", { p_bucket: bucket, p_path: path });
    if (!up) return reply(200, { ok: true, moved: false }); // already in Drive (or gone): nothing to do
    if (up !== who.user.id) return reply(403, { error: "forbidden" }); // only the uploader moves their own file
    const r = await move(admin, cfg, bucket, path, up);
    return reply(r.ok ? 200 : r.status, r);
  }
  if (action === "get") {
    // type from the name, never from what was stored: only PDFs and JPEGs live in these buckets; nosniff stops guessing
    const fileHeaders = { ...cors, "Content-Type": /\.pdf$/i.test(path) ? "application/pdf" : "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3000" };
    const { data: found } = await admin.rpc("acad_drive_find", { p_bucket: bucket, p_path: path });
    const f = Array.isArray(found) ? found[0] : null;
    if (f?.file_id && cfg?.script_url) {
      const out = await script(cfg, { action: "get", id: f.file_id });
      if (out.ok && out.data) return new Response(decodeBase64(out.data), { headers: fileHeaders });
      return reply(502, { error: "drive" });
    }
    const { data: file } = await admin.storage.from(bucket).download(path);
    if (!file) return reply(404, { error: "not_found" });
    return new Response(file, { headers: fileHeaders });
  }
  return reply(400, { error: "bad_request" });
});

async function script(cfg: { script_url: string; secret: string }, payload: Record<string, unknown>) {
  try {
    const res = await fetch(cfg.script_url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ secret: cfg.secret, ...payload }), redirect: "follow" });
    const text = await res.text();
    try { return JSON.parse(text); } catch { return { ok: false, error: `apps script replied ${res.status}` }; }
  } catch (e) { return { ok: false, error: String(e) }; }
}

// copy one stored file to Drive, remember its Drive id, then remove the bucket copy; never throws
async function move(admin: ReturnType<typeof createClient>, cfg: { script_url: string; secret: string } | null, bucket: string, path: string, owner: string | null) {
  if (!cfg?.script_url) return { ok: false, status: 503, error: "not_configured" }; // the file stays in the bucket and still opens
  // already in Drive (an earlier bucket remove failed): only take the bucket copy away, never upload it twice
  const { data: done } = await admin.rpc("acad_drive_find", { p_bucket: bucket, p_path: path });
  if (Array.isArray(done) && done[0]?.file_id) return await dropCopy(admin, bucket, path, null);
  const { data: file } = await admin.storage.from(bucket).download(path);
  if (!file) return { ok: false, status: 404, error: "not_found" };
  const { data: target } = await admin.rpc("drive_sync_target", { p_bucket: bucket, p_path: path });
  const t = Array.isArray(target) ? target[0] : null;
  if (!t) return { ok: false, status: 404, error: "no_target" };
  const folders = [t.app, t.year, t.room];
  const mime = file.type || (bucket === "lesson-plans" || path.endsWith(".pdf") ? "application/pdf" : "image/jpeg");
  const out = await script(cfg, {
    action: "put", folders, name: t.file_name, numbered: t.numbered, replace: !t.numbered, source: `${bucket}/${path}`, mime,
    data: encodeBase64(new Uint8Array(await file.arrayBuffer())),
  });
  if (!out.ok || !out.id) return { ok: false, status: 502, error: "drive" };
  const drivePath = [...folders, out.name ?? t.file_name].join(" › ");
  const { error: de } = await admin.rpc("acad_drive_done", { p_bucket: bucket, p_path: path, p_file_id: out.id, p_drive_path: drivePath, p_owner: owner, p_mime: mime, p_size: file.size });
  if (de) return { ok: false, status: 500, error: "record" }; // keep the bucket copy: the site could not find the Drive one
  return await dropCopy(admin, bucket, path, drivePath);
}

// remove the bucket copy of a file that is in Drive; a failed remove is logged and retried by the next sweep (Drive is not touched again)
async function dropCopy(admin: ReturnType<typeof createClient>, bucket: string, path: string, drivePath: string | null) {
  const { data, error } = await admin.storage.from(bucket).remove([path]);
  if (error || !Array.isArray(data) || !data.length) console.error("acad-drive: bucket copy not removed", bucket, path, error?.message ?? "nothing removed");
  return { ok: true, status: 200, drivePath };
}
