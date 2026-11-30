"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { initTracking, needsConsent, setConsent } from "@/lib/track";

/**
 * Starts measurement and asks for consent, once (references/convert.md §8).
 * Nothing loads before a yes. With no tracking ids in .env (as in this demo) the banner never shows.
 */
export default function Analytics() {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    initTracking();
    setAsk(needsConsent());
  }, []);

  if (!ask) return null;
  const answer = (yes: boolean) => {
    setConsent({ analytics: yes, ads: yes });
    setAsk(false);
  };

  return (
    <div role="dialog" aria-label="עוגיות ומדידה" className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] z-50 mx-auto max-w-xl rounded-[20px] bg-ink p-5 text-[var(--on-ink)] shadow-2xl md:bottom-6">
      <p className="text-[length:var(--t5)]">
        האתר משתמש בעוגיות כדי למדוד מה עובד ולשפר. אפשר לסרב, והאתר יעבוד בדיוק אותו דבר.{" "}
        <Link href="/privacy/" className="link">מדיניות הפרטיות</Link>
      </p>
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={() => answer(true)} className="btn btn-sm">מאשרים</button>
        <button type="button" onClick={() => answer(false)} className="btn btn-sm !bg-transparent !text-[var(--on-ink)] ring-1 ring-[var(--on-ink-15)]">רק הכרחיים</button>
      </div>
    </div>
  );
}
