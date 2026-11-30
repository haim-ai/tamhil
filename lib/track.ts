// lib/track.ts - consent-aware measurement for GA4, Google Ads and Meta. No dependencies.
//
// The rules (references/convert.md §8):
// - Nothing is loaded and nothing is sent until the visitor said yes. Before that, track() is a no-op.
// - Attribution (UTM, click ids, referrer, landing page) is kept in sessionStorage from the first page view.
//   It never leaves the device by itself: lead.ts copies it into the lead the visitor chooses to send.
// - Event params never carry personal data. Known PII keys are dropped even if passed by mistake.
//
// Wiring:
//   1. .env.local: NEXT_PUBLIC_GA_ID=G-XXXX  NEXT_PUBLIC_GADS_ID=AW-XXXX  NEXT_PUBLIC_GADS_LEAD_LABEL=abc123  NEXT_PUBLIC_META_PIXEL_ID=123
//      (all optional: an empty id means that vendor is skipped)
//   2. One client component in the root layout: useEffect(() => initTracking(), []).
//   3. The consent banner calls setConsent({ analytics: true, ads: true }) or setConsent({ analytics: false, ads: false }).
//      Two equal buttons ("רק הכרחיים" / "מאשרים"), a link to /privacy, and a way to reopen it from the footer.
//   4. Mark buttons with data-cta="hero" (or "pricing", "footer"...). tel:, wa.me and data-cta clicks are caught globally.

type Params = Record<string, string | number | boolean | undefined>;
export type Consent = { analytics: boolean; ads: boolean };
export type Attribution = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  fbclid?: string;
  referrer?: string;
  landing?: string;
  firstSeen?: string;
};

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    fbq?: ((...args: unknown[]) => void) & { callMethod?: unknown; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown };
    _fbq?: unknown;
  }
}

const GA_ID = process.env.NEXT_PUBLIC_GA_ID ?? "";
const GADS_ID = process.env.NEXT_PUBLIC_GADS_ID ?? "";
const GADS_LEAD_LABEL = process.env.NEXT_PUBLIC_GADS_LEAD_LABEL ?? "";
const META_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "";

const CONSENT_KEY = "consent.v1"; // localStorage: the choice outlives the session
const ATTR_KEY = "attr.v1"; // sessionStorage: attribution is per visit
const ATTR_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "gbraid", "wbraid", "fbclid"] as const;
const PII = /^(name|full_?name|first_?name|last_?name|phone|tel|mobile|email|e_?mail|message|notes?|address|id_?number|teudat)/i;

// Our event names -> the vendor's standard event (references/convert.md §8 table).
const META_MAP: Record<string, string> = { lead_submit: "Lead", wa_click: "Contact", tel_click: "Contact" };

let booted = false;
let consent: Consent = { analytics: false, ads: false };
const loaded = { ga: false, gads: false, meta: false };

const isBrowser = () => typeof window !== "undefined";
const safe = <T,>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback; // storage blocked (Safari private, embedded webviews): measurement is never worth an error
  }
};

/* ---------------- attribution ---------------- */

/** Reads UTM / click ids / referrer once per visit. A new campaign click in the same session replaces the old one. */
export function captureAttribution(): Attribution {
  if (!isBrowser()) return {};
  const url = new URL(window.location.href);
  const fromUrl: Attribution = {};
  for (const k of ATTR_PARAMS) {
    const v = url.searchParams.get(k);
    if (v) fromUrl[k] = v.slice(0, 150);
  }
  const prev = getAttribution();
  const hasCampaign = Object.keys(fromUrl).length > 0;
  if (prev.firstSeen && !hasCampaign) return prev;

  const ref = document.referrer && new URL(document.referrer).host !== window.location.host ? document.referrer : "";
  const next: Attribution = {
    ...fromUrl,
    referrer: ref ? ref.slice(0, 300) : prev.referrer,
    landing: window.location.pathname, // path only: query strings can hold personal data from other forms
    firstSeen: prev.firstSeen ?? new Date().toISOString(),
  };
  safe(() => sessionStorage.setItem(ATTR_KEY, JSON.stringify(next)), undefined);
  return next;
}

export function getAttribution(): Attribution {
  if (!isBrowser()) return {};
  return safe(() => JSON.parse(sessionStorage.getItem(ATTR_KEY) || "{}") as Attribution, {});
}

/* ---------------- consent ---------------- */

export function getConsent(): Consent | null {
  if (!isBrowser()) return null;
  return safe(() => {
    const raw = localStorage.getItem(CONSENT_KEY);
    return raw ? (JSON.parse(raw) as Consent) : null;
  }, null);
}

/** Called by the banner. Saves the choice, updates Consent Mode, and loads only what was allowed. */
export function setConsent(next: Consent) {
  consent = next;
  safe(() => localStorage.setItem(CONSENT_KEY, JSON.stringify({ ...next, at: new Date().toISOString() })), undefined);
  if (!isBrowser()) return;
  if (window.gtag) window.gtag("consent", "update", consentSignals(next));
  if (next.analytics || next.ads) loadGoogle();
  if (next.ads && GADS_ID && window.gtag && !loaded.gads) {
    loaded.gads = true; // the Ads tag is a marketing tag: configured only after an explicit yes
    window.gtag("config", GADS_ID);
  }
  if (next.ads) loadMeta();
  if (!next.ads && window.fbq) window.fbq("consent", "revoke");
}

const consentSignals = (c: Consent) => ({
  analytics_storage: c.analytics ? "granted" : "denied",
  ad_storage: c.ads ? "granted" : "denied",
  ad_user_data: c.ads ? "granted" : "denied",
  ad_personalization: c.ads ? "granted" : "denied",
});

/* ---------------- vendors (loaded only after consent) ---------------- */

function addScript(src: string) {
  const s = document.createElement("script");
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

function loadGoogle() {
  if (loaded.ga || (!GA_ID && !GADS_ID)) return;
  loaded.ga = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // gtag.js expects the arguments object itself, not an array
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("consent", "default", { ...consentSignals({ analytics: false, ads: false }), wait_for_update: 500 });
  window.gtag("consent", "update", consentSignals(consent));
  window.gtag("js", new Date());
  if (GA_ID) window.gtag("config", GA_ID, { anonymize_ip: true });
  addScript(`https://www.googletagmanager.com/gtag/js?id=${GA_ID || GADS_ID}`);
}

function loadMeta() {
  if (loaded.meta || !META_ID) return;
  loaded.meta = true;
  // the official stub, unminified: queue calls until fbevents.js arrives
  const fbq = function (...args: unknown[]) {
    if (fbq.callMethod) (fbq.callMethod as (...a: unknown[]) => void)(...args);
    else fbq.queue!.push(args);
  } as NonNullable<Window["fbq"]>;
  if (!window.fbq) {
    window.fbq = fbq;
    window._fbq = fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    addScript("https://connect.facebook.net/en_US/fbevents.js");
  }
  window.fbq!("consent", "grant");
  window.fbq!("init", META_ID);
  window.fbq!("track", "PageView");
}

/* ---------------- events ---------------- */

function clean(params: Params = {}): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || PII.test(k)) continue;
    if (typeof v === "string" && (/@/.test(v) || /\d{9,}/.test(v.replace(/[\s-]/g, "")))) continue; // looks like an email or a phone
    out[k] = typeof v === "string" ? v.slice(0, 100) : v;
  }
  return out;
}

/**
 * Sends one event to whatever the visitor allowed. Before consent: nothing.
 * eventId dedupes the browser event with a future server-side event (Meta CAPI); for leads pass the lead id.
 */
export function track(name: string, params?: Params, eventId?: string) {
  if (!isBrowser()) return;
  const p = clean(params);
  if (process.env.NODE_ENV !== "production") console.debug("[track]", name, p, consent);

  if (consent.analytics && GA_ID && window.gtag) window.gtag("event", name, p);

  if (!consent.ads) return;
  if (name === "lead_submit" && GADS_ID && GADS_LEAD_LABEL && window.gtag) {
    window.gtag("event", "conversion", { send_to: `${GADS_ID}/${GADS_LEAD_LABEL}`, transaction_id: eventId });
  }
  if (META_ID && window.fbq) {
    const std = META_MAP[name];
    const opts = eventId ? { eventID: eventId } : undefined;
    if (std) window.fbq("track", std, p, opts);
    else window.fbq("trackCustom", name, p, opts);
  }
}

/** Where on the page a click happened: the nearest data-cta-location, else the section id. */
function locationOf(el: Element) {
  return el.closest("[data-cta-location]")?.getAttribute("data-cta-location") || el.closest("section[id], header, footer")?.id || el.closest("header, footer")?.tagName.toLowerCase() || "page";
}

function onClick(e: MouseEvent) {
  const el = (e.target as Element | null)?.closest("a, button");
  if (!el) return;
  const href = el.getAttribute("href") || "";
  const location = el.getAttribute("data-cta") || locationOf(el);
  if (href.startsWith("tel:")) track("tel_click", { location });
  else if (/^https:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)\//.test(href)) track("wa_click", { location });
  else if (el.hasAttribute("data-cta")) track("cta_click", { cta: el.getAttribute("data-cta") || "", location: locationOf(el) });
}

/** Call once from the root layout. Safe to call again (StrictMode, route changes). */
export function initTracking() {
  if (!isBrowser() || booted) return;
  booted = true;
  captureAttribution();
  const saved = getConsent();
  if (saved) setConsent(saved);
  document.addEventListener("click", onClick, { capture: true });
}

/** For multi-step forms: one event name, the step as a param, so a GA4 funnel can read it. */
export const trackStep = (form: string, step: number) => track("form_step", { form, step });

/** For the banner: show it only when there is no saved choice yet. */
export const needsConsent = () => isBrowser() && getConsent() === null && Boolean(GA_ID || GADS_ID || META_ID);
