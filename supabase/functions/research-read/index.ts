// QR on the printed research evaluation form (owner, 24 Dec 2026): GET ?f=<work id> opens that research PDF WITHOUT sign-in.
// The random work id (uuid v4) is the key: only a SENT work's own PDF, nothing else is returned; no list, no names.
// Deployed with verify_jwt off on purpose (a phone camera has no token).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2.45.4";

const head = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" };
const no = (status: number, text: string) => new Response(text, { status, headers: { ...head, "Content-Type": "text/plain; charset=utf-8" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "GET" && req.method !== "HEAD") return no(405, "method");
  const id = new URL(req.url).searchParams.get("f") ?? "";
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return no(404, "ไม่พบงานวิจัย");
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: w, error } = await admin.from("rs_works").select("file").eq("id", id).eq("status", "sent").maybeSingle();
  if (error) { console.error(error.message); return no(500, "เปิดไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง"); }
  if (!w?.file?.path) return no(404, "ไม่พบงานวิจัย");
  const { data: s, error: e2 } = await admin.storage.from("research").createSignedUrl(w.file.path, 600);
  if (e2 || !s) { console.error(e2?.message); return no(500, "เปิดไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง"); }
  return new Response(null, { status: 302, headers: { ...head, Location: s.signedUrl } });
});
