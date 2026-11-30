"use client";
// app/thanks/ThanksNext.tsx - reads ?src and ?ref, and says what happens now, when, and what is the one next step.
// Copy lives here per source. Write it with the client: the reply time is a promise, only write one they keep.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { waLink } from "@/lib/lead";

// ---- edit per project (or import from lib/content.ts) ----
const OWNER = "מיכל";
const REPLY = "תוך יום עסקים";
const WHATSAPP = "050-0000000";
const PREPARE = ["תלוש שכר אחרון, או שומה אם אתם עצמאים", "אישור עקרוני מהבנק, אם כבר יש", "מה הכי מטריד אתכם במשכנתא"];
const NEXT = { href: "/calculator/", label: "בינתיים: לשחק עם התמהיל במחשבון" };
// ----------------------------------------------------------

type Src = "form" | "quiz" | "wa";
const SOURCES: Src[] = ["form", "quiz", "wa"];

const TITLE: Record<Src, string> = {
  form: `תודה. הפרטים אצל ${OWNER}.`,
  quiz: `תודה. התשובות שלכם אצל ${OWNER}.`,
  wa: "כמעט סיימנו: נשאר לשלוח בוואטסאפ.",
};

const LEAD: Record<Src, string> = {
  form: `${OWNER} תחזור אליכם ${REPLY}.`,
  quiz: `${OWNER} תעבור על התשובות ותחזור אליכם ${REPLY}, כבר עם מספרים ראשונים.`,
  wa: "הפרטים שמורים אצלנו. אם הוואטסאפ לא נפתח או שלא לחצתם שליחה, אפשר מכאן.",
};

export default function ThanksNext() {
  const q = useSearchParams();
  const raw = q.get("src") as Src | null;
  const src: Src = raw && SOURCES.includes(raw) ? raw : "form"; // whitelist: the param never reaches the page as text
  const ref = /^[a-f0-9]{8}$/.test(q.get("ref") ?? "") ? q.get("ref")! : "";
  return <ThanksBody src={src} refId={ref} />;
}

export function ThanksBody({ src, refId = "" }: { src: Src; refId?: string }) {
  const waMsg = `היי ${OWNER}, השארתי פרטים באתר${refId ? ` (מספר פנייה ${refId})` : ""}.`;
  return (
    <div className="flex max-w-[44rem] flex-col items-start gap-[var(--s-group,2.5rem)]">
      <div role="status">
        <p className="meta">{refId ? `מספר פנייה ${refId}` : "התקבל"}</p>
        <h1 className="t1 mt-4 max-w-[16ch]">{TITLE[src]}</h1>
        <p className="t3 mt-6 max-w-[38ch] !font-normal opacity-75">{LEAD[src]}</p>
        {src !== "wa" && (
          <p className="mt-3 opacity-75">
            {/* a phone number inside Hebrew text must be isolated, or the dash flips it */}
            השיחה תגיע מהמספר <bdi dir="ltr" className="num">{WHATSAPP}</bdi>
          </p>
        )}
      </div>

      {src === "wa" ? (
        <a href={waLink(WHATSAPP, waMsg)} target="_blank" rel="noopener noreferrer" className="btn" data-cta="thanks-wa">
          פתיחת וואטסאפ עם ההודעה
        </a>
      ) : (
        <section aria-labelledby="prep" className="w-full border-t border-[var(--line)] pt-6">
          <h2 id="prep" className="t4">מה כדאי שיהיה לידכם בשיחה</h2>
          <ul className="mt-4 grid gap-2">
            {PREPARE.map((p) => (
              <li key={p} className="flex gap-3">
                <span aria-hidden className="text-[var(--accent)]">·</span>
                {p}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Link href={NEXT.href} className="link font-medium">
          {NEXT.label}
        </Link>
        <Link href="/" className="link opacity-75">
          חזרה לאתר
        </Link>
      </div>
    </div>
  );
}
