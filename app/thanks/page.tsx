// The page after a lead is saved (skill: references/convert.md §7). Its own URL, so it can be an ad goal.
// noindex; the conversion event fires when the lead is saved, not on page view. ?src is read on the client
// inside <Suspense>, so the page stays static for GitHub Pages.
import type { Metadata } from "next";
import { Suspense } from "react";
import Shell from "@/components/Shell";
import ThanksNext, { ThanksBody } from "./ThanksNext";

export const metadata: Metadata = {
  title: "תודה, הפנייה אצל מיכל",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <Shell>
      <div className="wrap grid min-h-[70svh] items-center py-[clamp(3rem,10vh,8rem)]">
        <Suspense fallback={<ThanksBody src="form" />}>
          <ThanksNext />
        </Suspense>
      </div>
    </Shell>
  );
}
