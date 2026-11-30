"use client";
// Phones only: WhatsApp, call, and the primary action at the thumb (references/convert.md §3).
// - Appears once the hero is behind you (the hero already shows the same buttons).
// - Hides while the form is on screen (two submit-like buttons on one screen confuse, and the bar covers "send"),
//   and while a field is focused (the keyboard is up and the bar would ride on top of it).
// - Hidden = `inert`: out of the tab order and the accessibility tree, not just moved off screen.
// - tel: / wa.me clicks are measured by lib/track.ts globally; data-cta marks the primary for cta_click.
// Page needs room for it: <main className="pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">, and
// html { scroll-padding-bottom: 5rem } so focused elements are not hidden under it (interface-guidelines §1).
// Colors are tokens from brand.md; the shape (pill, bar, floating) is the world's call, the behavior is not.
import Link from "next/link";
import { useEffect, useState } from "react";
import { waLink } from "@/lib/lead";

type Props = {
  phone: string; // as people read it: "050-123-4567"
  whatsapp: string; // business WhatsApp number, local format
  waText?: string; // prefilled message, say which page they came from
  primary: { href: string; label: string }; // the one main action, e.g. { href: "#lead-form", label: "לבדיקת התאמה" }
  heroId?: string; // default "top"
  formId?: string; // default "lead-form"
};

export default function MobileCtaBar({ phone, whatsapp, waText, primary, heroId = "top", formId = "lead-form" }: Props) {
  const [pastHero, setPastHero] = useState(false);
  const [atForm, setAtForm] = useState(false);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const hero = document.getElementById(heroId);
    const form = document.getElementById(formId);
    // no hero on this page (inner pages): show from the start
    if (!hero) setPastHero(true);
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.target === hero) setPastHero(!e.isIntersecting && e.boundingClientRect.top < 0);
        if (e.target === form) setAtForm(e.isIntersecting);
      }
    }, { threshold: 0 });
    if (hero) io.observe(hero);
    if (form) io.observe(form);

    const isField = (t: EventTarget | null) => t instanceof HTMLElement && t.matches("input, textarea, select, [contenteditable]");
    const onIn = (e: FocusEvent) => isField(e.target) && setTyping(true);
    const onOut = (e: FocusEvent) => isField(e.target) && setTyping(false);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      io.disconnect();
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, [heroId, formId]);

  const show = pastHero && !atForm && !typing;
  const tel = `tel:${phone.replace(/[^\d+]/g, "")}`;
  const isHash = primary.href.startsWith("#");

  return (
    <div
      inert={!show}
      data-cta-location="mobile-bar"
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] bg-[color-mix(in_oklab,var(--bg)_92%,transparent)] px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] backdrop-blur-md transition-transform duration-300 ease-out motion-reduce:transition-none md:hidden ${show ? "translate-y-0" : "translate-y-full"}`}
    >
      <div className="flex items-center gap-2">
        {isHash ? (
          <a href={primary.href} data-cta="mobile-bar" className="btn min-h-12 flex-1 justify-center">
            {primary.label}
          </a>
        ) : (
          <Link href={primary.href} data-cta="mobile-bar" className="btn min-h-12 flex-1 justify-center">
            {primary.label}
          </Link>
        )}
        <a
          href={waLink(whatsapp, waText)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="וואטסאפ"
          className="grid size-12 shrink-0 place-items-center rounded-full border border-[var(--line)] text-[var(--fg)] active:scale-[0.96]"
        >
          <ChatIcon />
        </a>
        <a href={tel} aria-label={`חיוג ל-${phone}`} className="grid size-12 shrink-0 place-items-center rounded-full border border-[var(--line)] text-[var(--fg)] active:scale-[0.96]">
          <PhoneIcon />
        </a>
      </div>
    </div>
  );
}

// Plain glyphs so the port has no icon dependency. Swap for the project's icon set (and the official WhatsApp mark if
// the brand allows it).
function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.2A8 8 0 1 1 20 11.5Z" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 4h3.5l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7L16 14l4 1.5V19a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4Z" />
    </svg>
  );
}
