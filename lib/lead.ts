// lib/lead.ts - client side of a lead: validate, build, send, never lose it. No dependencies.
//
// The rules (references/convert.md §6-7):
// - Save first, notify after. The endpoint stores the lead, then emails / messages the owner. A failed notification
//   never loses a lead.
// - Every lead has an id made in the browser. It is the idempotency key: a double click, a retry or a resend from the
//   outbox must not create a second row. The server ignores an id it already has (unique key / ON CONFLICT DO NOTHING).
// - If sending fails, the lead waits in localStorage and is sent again on the next visit (flushOutbox).
// - The lead carries where it came from (UTM, click ids, referrer, page) and the consent text the visitor agreed to.
//
// Usage in a form:
//   const lead = buildLead({ form: "contact", fields: { name, phone, topic }, consent: CONSENT_TEXT, trap: company });
//   const res = await submitLead(lead);
//   if (res.ok) router.push(`/thanks?src=form`); else setError(res.message);
// WhatsApp handoff without losing the lead (same click, so the browser does not block the new tab):
//   beaconLead(lead); window.open(waLink(WA_NUMBER, waText(lead)), "_blank", "noopener,noreferrer");

import { getAttribution, track, type Attribution } from "./track";

export type Lead = {
  id: string;
  createdAt: string;
  form: string; // "contact" | "quiz" | "wa" ... (which form on the site)
  page: string; // path the lead was sent from
  fields: Record<string, string | number | boolean>;
  phone?: string; // normalized 05XXXXXXXX, when the form has a phone
  consent: { text: string; marketing: boolean; at: string };
  attribution: Attribution;
  turnstile?: string; // Cloudflare Turnstile token, verified by the endpoint
  demo?: boolean;
};

export type Adapter = {
  url: string;
  headers?: Record<string, string>;
  encode?: (lead: Lead) => BodyInit;
  /** Cross-origin endpoints that cannot answer CORS (Apps Script): send no-cors, success = no network error. */
  opaque?: boolean;
};

export type Result = { ok: true; id: string } | { ok: false; id: string; message: string; queued: boolean };

/* ---------------- Israeli phone ---------------- */

/** Accepts anything people type: 050-123-4567, 050 1234567, +972 50-1234567, 972501234567. Returns 05XXXXXXXX or "". */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("+972")) d = "0" + d.slice(4);
  else if (d.startsWith("972")) d = "0" + d.slice(3);
  d = d.replace(/^00/, "0").replace(/\+/g, "");
  return /^0(5\d{8}|[2-489]\d{7}|7\d{8})$/.test(d) ? d : "";
}

/** Mobile 05X (10 digits), landline 02/03/04/08/09 (9 digits), VoIP 07X (10 digits). */
export const phoneOk = (raw: string) => normalizePhone(raw) !== "";
export const isMobile = (raw: string) => normalizePhone(raw).startsWith("05");

/** Hebrew error copy that says how to fix it (interface-guidelines §3). */
export function phoneError(raw: string): string | null {
  const v = raw.trim();
  if (!v) return "לאיזה מספר לחזור?";
  if (phoneOk(v)) return null;
  const digits = v.replace(/\D/g, "").replace(/^972/, "0");
  if (digits.startsWith("05") && digits.length < 10) return "חסרה ספרה, מספר נייד הוא 10 ספרות.";
  if (digits.length > 10) return "יש ספרה מיותרת. למשל 050-1234567.";
  return "המספר לא נראה תקין. למשל 050-1234567.";
}

/* ---------------- WhatsApp ---------------- */

/** wa.me wants the international number with no plus: 0501234567 -> 972501234567. */
export const toIntl = (local: string) => "972" + normalizePhone(local).slice(1);
export const waLink = (businessNumber: string, text?: string) => `https://wa.me/${toIntl(businessNumber)}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

/** A readable message for the business. Personal data goes only into the WhatsApp text, never into tracking. */
export function waText(lead: Lead, intro = "היי, השארתי פרטים באתר:", labels: Record<string, string> = { name: "שם", phone: "טלפון", topic: "נושא", message: "הודעה" }) {
  const lines = Object.entries(lead.fields)
    .filter(([, v]) => v !== "" && v !== false)
    .map(([k, v]) => `${labels[k] ?? k}: ${v}`);
  return [intro, ...lines, `(מספר פנייה ${lead.id.slice(0, 8)})`].join("\n");
}

/* ---------------- build + send ---------------- */

const OUTBOX = "leads.outbox.v1";
const TIMEOUT = 8000;
const isBrowser = () => typeof window !== "undefined";

/** Endpoint for this site. Default: our own function (Worker / Pages Function / Next route handler). */
export const ADAPTER: Adapter = endpoint(process.env.NEXT_PUBLIC_LEAD_ENDPOINT || "/api/lead");

type BuildInput = {
  form: string;
  fields: Record<string, string | number | boolean>;
  consent: string; // the exact sentence next to the checkbox
  marketing?: boolean; // separate, optional checkbox for newsletters / offers
  trap?: string; // honeypot value; filled = bot
  turnstile?: string;
  demo?: boolean;
};

/** Trims, caps and stamps the lead. Returns null for bots (filled honeypot): the caller shows success anyway. */
export function buildLead({ form, fields, consent, marketing = false, trap, turnstile, demo }: BuildInput): Lead | null {
  if (trap && trap.trim()) return null;
  const clean: Lead["fields"] = {};
  for (const [k, v] of Object.entries(fields)) clean[k] = typeof v === "string" ? v.trim().slice(0, k === "message" || k === "notes" ? 2000 : 200) : v;
  const phone = typeof fields.phone === "string" ? normalizePhone(fields.phone) : undefined;
  if (phone) clean.phone = phone;
  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    form,
    page: isBrowser() ? window.location.pathname : "",
    fields: clean,
    phone,
    consent: { text: consent, marketing, at: new Date().toISOString() },
    attribution: getAttribution(),
    turnstile,
    demo,
  };
}

async function send(lead: Lead, a: Adapter): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const res = await fetch(a.url, {
      method: "POST",
      mode: a.opaque ? "no-cors" : "cors",
      keepalive: true, // survives a navigation to /thanks
      signal: ctrl.signal,
      headers: a.opaque ? undefined : { "Content-Type": "application/json", "Idempotency-Key": lead.id, ...a.headers },
      body: a.encode ? a.encode(lead) : JSON.stringify(lead),
    });
    if (a.opaque) return true; // cannot read the answer; the server dedupes by id
    return res.ok || res.status === 409; // 409 = this id is already stored, which is success
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const readOutbox = (): Lead[] => {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX) || "[]") as Lead[];
  } catch {
    return [];
  }
};
const writeOutbox = (list: Lead[]) => {
  try {
    if (list.length) localStorage.setItem(OUTBOX, JSON.stringify(list.slice(-10)));
    else localStorage.removeItem(OUTBOX);
  } catch {
    /* storage blocked: nothing more we can do on this device */
  }
};
const queue = (lead: Lead) => writeOutbox([...readOutbox().filter((l) => l.id !== lead.id), lead]);

/** Sends once, retries once after a short pause, and on failure keeps the lead for the next visit. */
export async function submitLead(lead: Lead | null, adapter: Adapter = ADAPTER): Promise<Result> {
  if (!lead) return { ok: true, id: "trap" }; // a bot: pretend it worked, send nothing
  let ok = await send(lead, adapter);
  if (!ok) {
    await new Promise((r) => setTimeout(r, 1200));
    ok = await send(lead, adapter);
  }
  if (ok) {
    track("lead_submit", { form: lead.form, source: lead.attribution.utm_source || (lead.attribution.referrer ? "referral" : "direct") }, lead.id);
    return { ok: true, id: lead.id };
  }
  queue(lead);
  return { ok: false, id: lead.id, queued: true, message: "משהו השתבש בשליחה. הפרטים נשמרו אצלכם וננסה שוב, ואפשר גם לשלוח לנו וואטסאפ." };
}

/**
 * For the WhatsApp handoff: fire-and-forget that survives the tab switching to WhatsApp.
 * sendBeacon cannot set headers or read a reply, so the lead also waits in the outbox and is resent once on the next
 * visit; the server ignores the duplicate id. Call it in the same click handler that opens WhatsApp.
 */
export function beaconLead(lead: Lead | null, adapter: Adapter = ADAPTER) {
  if (!lead || !isBrowser()) return;
  const body = adapter.encode ? adapter.encode(lead) : JSON.stringify(lead);
  const sameOrigin = adapter.url.startsWith("/") || adapter.url.startsWith(window.location.origin);
  const sent = sameOrigin && navigator.sendBeacon?.(adapter.url, new Blob([body as string], { type: "application/json" }));
  if (!sent) void send(lead, adapter);
  queue(lead);
  track("lead_submit", { form: lead.form, source: lead.attribution.utm_source || "direct" }, lead.id);
}

/** Call once on load (same place as initTracking). Resends anything that did not make it. */
export async function flushOutbox(adapter: Adapter = ADAPTER) {
  if (!isBrowser()) return;
  const left: Lead[] = [];
  for (const lead of readOutbox()) if (!(await send(lead, adapter))) left.push(lead);
  writeOutbox(left);
}

/* ---------------- adapters, one per hosting tier ----------------
 * Pick one in ADAPTER above. Keys in NEXT_PUBLIC_* are public by definition: only ever a key that can INSERT, never read.
 */

/** Recommended on every tier: our own function stores, then notifies.
 *  Level 1 (Cloudflare, free): functions/api/lead.ts (Pages Function) -> D1 -> email (Resend / Email Routing).
 *  Level 2 (Cloudflare + Supabase): same function, inserts into Supabase with the service key from env.
 *  Level 3 (Vercel + Supabase): app/api/lead/route.ts -> Supabase; notify inside after() so the visitor does not wait.
 *  Sketch of the function body:
 *    const lead = await req.json();                                  // validate again here: never trust the browser
 *    if (!verifyTurnstile(lead.turnstile)) return new Response(null, { status: 403 });
 *    const { changes } = await env.DB.prepare("INSERT OR IGNORE INTO leads (id, created_at, data) VALUES (?, ?, ?)")
 *      .bind(lead.id, lead.createdAt, JSON.stringify(lead)).run();  // INSERT OR IGNORE = idempotent
 *    if (changes) ctx.waitUntil(notifyOwner(lead));                  // saved first, then notify
 *    return Response.json({ ok: true });
 */
export function endpoint(url: string): Adapter {
  return { url };
}

/** Supabase direct insert (Level 2 without a function, or Lovable). Needs, in SQL:
 *    create table leads (id uuid primary key, created_at timestamptz default now(), form text, page text,
 *      phone text, fields jsonb, consent jsonb, attribution jsonb, demo boolean default false, status text default 'new');
 *    alter table leads enable row level security;
 *    create policy "insert only" on leads for insert to anon with check (true);   -- no select / update / delete for anon
 *  A repeated id hits the primary key and returns 409, which submitLead treats as success.
 *  Notification: a Database Webhook or an Edge Function on insert. Spam: put Turnstile in front via a function instead.
 */
export function supabase(projectUrl: string, anonKey: string, table = "leads"): Adapter {
  return {
    url: `${projectUrl}/rest/v1/${table}`,
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Prefer: "return=minimal" },
    encode: (l) =>
      JSON.stringify({ id: l.id, created_at: l.createdAt, form: l.form, page: l.page, phone: l.phone, fields: l.fields, consent: l.consent, attribution: l.attribution, demo: !!l.demo }),
  };
}

/** Google Sheets through an Apps Script web app (Level 1, the student's first form). Deploy as "Anyone", then:
 *    function doPost(e) {
 *      const lead = JSON.parse(e.postData.contents);
 *      const sh = SpreadsheetApp.getActive().getSheetByName("leads");
 *      if (sh.createTextFinder(lead.id).findNext()) return ContentService.createTextOutput("dup");   // idempotent
 *      sh.appendRow([lead.createdAt, lead.id, lead.form, lead.phone, JSON.stringify(lead.fields), lead.attribution.utm_source || "", lead.page]);
 *      MailApp.sendEmail("owner@example.com", "ליד חדש מהאתר", JSON.stringify(lead.fields, null, 2));   // after the row
 *      return ContentService.createTextOutput("ok");
 *    }
 *  The answer cannot be read cross-origin, so success = the request left. Cells that start with = + - @ should be
 *  prefixed with ' before appendRow (formula injection), like toCSV in tamhil/lib/leads.ts.
 */
export function sheets(execUrl: string): Adapter {
  return { url: execUrl, opaque: true, encode: (l) => JSON.stringify(l) }; // sent as text/plain: no CORS preflight
}

/** Formspree-style form services (Formspree, Basin, Getform). Fastest to set up, but the data sits with a foreign
 *  processor: name it in the privacy policy (transfer abroad). Their dashboard is the "admin panel".
 */
export function formService(formUrl: string): Adapter {
  return {
    url: formUrl,
    headers: { Accept: "application/json" },
    encode: (l) => JSON.stringify({ _subject: `ליד חדש: ${l.form}`, id: l.id, ...l.fields, page: l.page, utm_source: l.attribution.utm_source ?? "" }),
  };
}
