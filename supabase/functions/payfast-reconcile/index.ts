import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createHash } from "node:crypto";
import { z } from "npm:zod@3";

// Admin-only: compares orders still awaiting payment with Payfast's own
// transaction history and marks the ones Payfast received money for as paid.

const Body = z.object({
  apply: z.boolean().default(false),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function phpUrlencode(value: string): string {
  return encodeURIComponent(value)
    .replace(/%[0-9a-f]{2}/g, (m) => m.toUpperCase())
    .replace(/%20/g, "+")
    .replace(/[!*'()~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}

async function fetchHistory(merchantId: string, passphrase: string, from: string, to: string) {
  const timestamp = new Date().toISOString().slice(0, 19);
  const params: Record<string, string> = { from, "merchant-id": merchantId, passphrase, timestamp, to, version: "v1" };
  const signature = createHash("md5")
    .update(Object.keys(params).sort().map((k) => `${k}=${phpUrlencode(params[k])}`).join("&"))
    .digest("hex");
  const res = await fetch(`https://api.payfast.co.za/transactions/history?from=${from}&to=${to}`, {
    headers: { "merchant-id": merchantId, version: "v1", timestamp, signature },
  });
  return { status: res.status, text: await res.text() };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: userData } = await admin.auth.getUser(token);
    if (!userData?.user) return json({ error: "Not signed in" }, 401);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", userData.user.id);
    if (!roles?.some((r) => r.role === "admin" || r.role === "super_admin")) return json({ error: "Admins only" }, 403);

    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);

    const merchantId = Deno.env.get("PAYFAST_MERCHANT_ID");
    const passphrase = Deno.env.get("PAYFAST_PASSPHRASE") ?? "";
    if (!merchantId) return json({ error: "Payfast not configured" }, 500);

    const { data: orders, error } = await admin
      .from("orders")
      .select("id, total, customer_name, created_at")
      .eq("payment_provider", "payfast")
      .eq("payment_status", "pending")
      .order("created_at");
    if (error) return json({ error: "Could not load orders" }, 500);
    if (!orders.length) return json({ pending: 0, matched: [] });

    const from = parsed.data.from ?? orders[0].created_at.slice(0, 10);
    const to = parsed.data.to ?? new Date().toISOString().slice(0, 10);
    const history = await fetchHistory(merchantId, passphrase, from, to);
    if (history.status !== 200) {
      console.error("Payfast history failed", history.status, history.text.slice(0, 300));
      return json({ error: "Payfast history request failed", status: history.status, detail: history.text.slice(0, 300) }, 502);
    }

    const rows = parseCsv(history.text);
    const headers = (rows[0] ?? []).map((h) => h.trim());
    const grossIdx = headers.findIndex((h) => /gross/i.test(h));
    const pfIdx = headers.findIndex((h) => /pf.?payment.?id/i.test(h));
    const byId = new Map(orders.map((o) => [o.id, o]));

    const matched: Record<string, unknown>[] = [];
    const mismatched: Record<string, unknown>[] = [];
    for (const row of rows.slice(1)) {
      const order = row.map((c) => byId.get(c.trim())).find(Boolean);
      if (!order) continue;
      const gross = grossIdx >= 0 ? parseFloat(row[grossIdx].replace(/[^0-9.-]/g, "")) : NaN;
      const entry = { id: order.id, customer: order.customer_name, total: Number(order.total), gross, reference: pfIdx >= 0 ? row[pfIdx].trim() : null };
      if (gross > 0 && Math.abs(gross - Number(order.total)) <= 0.01) {
        if (!matched.some((m) => m.id === order.id)) matched.push(entry);
      } else mismatched.push(entry);
    }

    let updated = 0;
    if (parsed.data.apply) {
      for (const m of matched) {
        const { error: upErr } = await admin
          .from("orders")
          .update({ payment_status: "paid", status: "processing", payment_reference: m.reference })
          .eq("id", m.id as string)
          .eq("payment_status", "pending");
        if (upErr) console.error("Reconcile update failed", m.id, upErr);
        else updated++;
      }
    }

    return json({ from, to, headers, historyRows: rows.length - 1, pending: orders.length, matched, mismatched, updated });
  } catch (e) {
    console.error("payfast-reconcile error:", e);
    return json({ error: "Unexpected error" }, 500);
  }
});
