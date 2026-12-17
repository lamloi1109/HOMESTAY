"use client";

import Link from "next/link";
import { useLanguage } from "@/context/LanguageContext";
import { POLICY_SECTIONS, POLICY_TEXT } from "@/lib/policyText";

/** Nội dung trang /policies theo ngôn ngữ khách chọn. */
export function PolicyContent() {
  const { lang } = useLanguage();
  const t = POLICY_TEXT[lang] ?? POLICY_TEXT.vi;

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-16">
      <h1 className="font-display text-4xl font-normal text-[var(--ink-900)]">{t.title}</h1>
      <p className="mt-3 font-sans text-base text-[var(--text-body)]">{t.intro}</p>

      <nav aria-label={t.contents} className="mt-8 border-y border-[var(--hairline)] py-4">
        <ol className="grid gap-2 font-sans text-sm">
          {POLICY_SECTIONS.map((section, index) => (
            <li key={section.id}>
              <a href={`#${section.id}`} className="text-[var(--jade-700)] hover:underline">
                {index + 1}. {section.title[lang] ?? section.title.vi}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {POLICY_SECTIONS.map((section, index) => {
        const body = section.body[lang] ?? null;
        return (
          <section key={section.id} id={section.id} className="mt-10 scroll-mt-24">
            <h2 className="font-display text-2xl font-normal text-[var(--ink-900)]">
              {index + 1}. {section.title[lang] ?? section.title.vi}
            </h2>
            {body && body.length > 0 ? (
              body.map((paragraph, i) => (
                <p key={i} className="mt-3 font-sans text-base leading-relaxed text-[var(--text-body)]">
                  {paragraph}
                </p>
              ))
            ) : (
              <p className="mt-3 font-sans text-base text-[var(--text-muted)]">{t.pending}</p>
            )}
            {section.id === "checkin" ? (
              <p className="mt-3 font-sans text-sm">
                <Link href="/#faq" className="text-[var(--jade-700)] hover:underline">
                  {t.houseRules}
                </Link>
              </p>
            ) : null}
          </section>
        );
      })}

      <p className="mt-12 border-t border-[var(--hairline)] pt-6 font-sans text-sm text-[var(--text-muted)]">{t.contact}</p>
    </main>
  );
}
