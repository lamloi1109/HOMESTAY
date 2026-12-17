"use client";

import React, { useState } from "react";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { Input } from "./Input";
import { Select } from "./Select";
import { useLanguage } from "@/context/LanguageContext";
import { GUEST_COUNT_VALUES, INQUIRY_TEXT, inquiryProblem, RENTAL_TERM_VALUES, replyChannel } from "@/lib/guestText";

export interface InquiryModalProps {
  open: boolean;
  onClose: () => void;
  initialUnitCode?: string;
  initialUnit?: string;
  unitTypes?: string[];
  unitOptions?: { value: string; label: string }[];
}

export function InquiryModal({
  open,
  onClose,
  initialUnitCode,
  initialUnit,
  unitTypes,
  unitOptions,
}: InquiryModalProps) {
  const { lang } = useLanguage();
  const t = INQUIRY_TEXT[lang] ?? INQUIRY_TEXT.vi;
  const [guestName, setGuestName] = useState("");
  const [phone, setPhone] = useState("");
  const [wechat, setWechat] = useState("");
  const [email, setEmail] = useState("");
  const [unitCode, setUnitCode] = useState(initialUnit || initialUnitCode || "");
  const [checkinDate, setCheckinDate] = useState("");
  const [rentalTerm, setRentalTerm] = useState(RENTAL_TERM_VALUES[0]);
  const [guestCount, setGuestCount] = useState(2);
  const [note, setNote] = useState("");
  // Honeypot: hidden from people, bots that fill every field get a fake success from the API.
  const [website, setWebsite] = useState("");

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successCode, setSuccessCode] = useState<string | null>(null);

  // Compute options
  const computedOptions =
    unitOptions ||
    (unitTypes
      ? unitTypes.map((u) => ({ value: u, label: u }))
      : [
          { value: "", label: t.unitAny },
          { value: "L1.29.08", label: "L1.29.08 · Landmark 1 (2PN · 82 m²)" },
          { value: "L3.44.09", label: "L3.44.09 · Landmark 3 (3PN · 108 m²)" },
          { value: "L81.07.12", label: "L81.07.12 · Landmark 81 (1PN · 54 m²)" },
          { value: "P1.27.10", label: "P1.27.10 · Park 1 (2PN · 85 m²)" },
          { value: "P3.42.12", label: "P3.42.12 · Park 3 (Duplex 3PN · 140 m²)" },
        ]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = inquiryProblem(guestName, { phone, wechat });
    if (problem) {
      setErrorMsg(t[problem]);
      return;
    }

    setLoading(true);
    setErrorMsg("");

    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
      const res = await fetch(`${apiBase}/api/v1/inquiries`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guest_name: guestName.trim(),
          phone: phone.trim() || null,
          wechat: wechat.trim() || null,
          language: lang,
          email: email.trim() || null,
          unit_code: unitCode || null,
          checkin_date: checkinDate || null,
          rental_term: rentalTerm,
          guest_count: Number(guestCount),
          note: note.trim() || null,
          channel: "web_form",
          website,
        }),
      });

      if (res.status === 429) {
        throw new Error(t.tooMany);
      }
      if (res.status === 422) {
        throw new Error(phone.trim() ? t.needWechatOrPhone : t.needContact);
      }
      if (!res.ok) {
        throw new Error(t.failed);
      }

      const data = await res.json();
      setSuccessCode(data.inquiry_id ? `GJH-${data.inquiry_id.slice(0, 8).toUpperCase()}` : "GJH-SUCCESS");
    } catch (err: unknown) {
      const msg = err instanceof Error && err.message ? err.message : t.failed;
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setSuccessCode(null);
    setErrorMsg("");
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
    >
      <div className="w-full max-w-[560px] max-h-[90vh] overflow-y-auto bg-[var(--canvas-warm)] border border-[var(--gold-700)] shadow-2xl p-6 sm:p-8 rounded-none">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--hairline)]">
          <div className="grid gap-1">
            <span className="font-sans text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-[var(--gold-900)]">
              {t.eyebrow}
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-normal text-[var(--ink-900)]">
              {successCode ? t.sentTitle : t.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleReset}
            aria-label={t.close}
            className="p-2 text-[var(--text-muted)] hover:text-[var(--ink-900)] transition-colors cursor-pointer"
          >
            <Icon name="x" size={20} />
          </button>
        </div>

        {/* Content */}
        {successCode ? (
          <div className="pt-6 grid gap-5">
            <div className="flex items-center gap-3 text-[var(--success)]">
              <Icon name="badge-check" size={28} />
              <span className="font-sans font-semibold text-lg">{t.sentOk}</span>
            </div>
            <p className="font-sans text-base leading-relaxed text-[var(--text-body)]">
              {t.sentBody(replyChannel({ phone, wechat }, lang))}
            </p>
            <div className="p-4 bg-[var(--surface-raised)] border border-[var(--gold-700)]">
              <span className="font-sans text-[0.6875rem] font-semibold uppercase tracking-[0.15em] text-[var(--gold-900)] block">
                {t.code}
              </span>
              <span className="font-display text-2xl text-[var(--jade-700)] font-medium tracking-wide">
                {successCode}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <Button variant="gold" full as="a" href="https://zalo.me/0889237833" target="_blank">
                {t.chatZalo}
              </Button>
              <Button variant="outline" full onClick={handleReset}>
                {t.closeWindow}
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="pt-5 grid gap-4">
            <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
              <label>
                Website
                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </label>
            </div>
            {errorMsg && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-700 font-sans text-sm">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t.name}
                required
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder={t.namePlaceholder}
              />
              <Input
                label={t.phone}
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t.phonePlaceholder}
              />
            </div>

            <Input
              label={t.wechat}
              value={wechat}
              onChange={(e) => setWechat(e.target.value)}
              placeholder={t.wechatPlaceholder}
              hint={t.contactHint}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label={t.unit}
                value={unitCode}
                onChange={(e) => setUnitCode(e.target.value)}
                options={computedOptions}
              />
              <Select
                label={t.term}
                value={rentalTerm}
                onChange={(e) => setRentalTerm(e.target.value)}
                options={RENTAL_TERM_VALUES.map((value, index) => ({ value, label: t.terms[index] }))}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t.checkin}
                type="date"
                value={checkinDate}
                onChange={(e) => setCheckinDate(e.target.value)}
              />
              <Select
                label={t.guests}
                value={String(guestCount)}
                onChange={(e) => setGuestCount(Number(e.target.value))}
                options={GUEST_COUNT_VALUES.map((value, index) => ({ value, label: t.guestOptions[index] }))}
              />
            </div>

            <Input
              label={t.email}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="guest@example.com"
            />

            <Input
              label={t.note}
              as="textarea"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.notePlaceholder}
            />

            <p className="font-sans text-[0.75rem] text-[var(--text-muted)] leading-normal">
              {t.privacy}
            </p>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <Button variant="gold" type="submit" full disabled={loading}>
                {loading ? t.sending : t.submit}
              </Button>
              <Button
                variant="outline"
                type="button"
                full
                as="a"
                href="https://zalo.me/0889237833"
                target="_blank"
              >
                {t.chatZalo}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default InquiryModal;
