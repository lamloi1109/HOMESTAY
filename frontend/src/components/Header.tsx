"use client";

import Link from "next/link";
import React, { useEffect, useState } from "react";
import { useLanguage, type LanguageCode } from "@/context/LanguageContext";
import { Icon } from "./gaoji/Icon";
import { InquiryModal } from "./gaoji/InquiryModal";
import { Logo } from "./gaoji/Logo";

const HEADER_LABELS: Record<
  LanguageCode,
  {
    navAria: string;
    menuAria: string;
    langAria: string;
    navUnits: string;
    navLoc: string;
    navAmen: string;
    navFaq: string;
    btnBook: string;
    navCall: string;
    mTypes: string[];
  }
> = {
  vi: {
    navAria: "Điều hướng chính",
    menuAria: "Mở menu",
    langAria: "Ngôn ngữ",
    navUnits: "Căn Hộ & Giá Thuê",
    navLoc: "Vị Trí",
    navAmen: "Tiện Ích",
    navFaq: "FAQ",
    btnBook: "Đặt Phòng Ngay",
    navCall: "Gọi 088 923 7833",
    mTypes: ["1 Phòng Ngủ", "2 Phòng Ngủ", "Penthouse Duplex", "Chưa Xác Định"],
  },
  en: {
    navAria: "Main navigation",
    menuAria: "Open menu",
    langAria: "Language",
    navUnits: "Apartments & Rates",
    navLoc: "Location",
    navAmen: "Amenities",
    navFaq: "FAQ",
    btnBook: "Book Now",
    navCall: "Call 088 923 7833",
    mTypes: ["1 Bedroom", "2 Bedrooms", "Penthouse Duplex", "Not Decided Yet"],
  },
  cn: {
    navAria: "主导航",
    menuAria: "打开菜单",
    langAria: "语言",
    navUnits: "公寓与房价",
    navLoc: "地理位置",
    navAmen: "配套设施",
    navFaq: "常见问题",
    btnBook: "立即预订",
    navCall: "致电 088 923 7833",
    mTypes: ["一房", "两房", "顶层复式", "尚未确定"],
  },
  tw: {
    navAria: "主導航",
    menuAria: "打開選單",
    langAria: "語言",
    navUnits: "公寓與房價",
    navLoc: "地理位置",
    navAmen: "配套設施",
    navFaq: "常見問題",
    btnBook: "立即預訂",
    navCall: "致電 088 923 7833",
    mTypes: ["一房", "兩房", "頂層複式", "尚未確定"],
  },
};

const LANGS: { code: LanguageCode; label: string }[] = [
  { code: "vi", label: "VI" },
  { code: "en", label: "EN" },
  { code: "cn", label: "简体" },
  { code: "tw", label: "繁體" },
];

export function Header() {
  const { lang, setLang } = useLanguage();
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [inquiryOpen, setInquiryOpen] = useState(false);

  const t = HEADER_LABELS[lang] || HEADER_LABELS.vi;

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 15);
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const navLinks = [
    { label: t.navUnits, href: "/#units" },
    { label: t.navLoc, href: "/#location" },
    { label: t.navAmen, href: "/#amenities" },
    { label: t.navFaq, href: "/#faq" },
  ];

  return (
    <>
      {/* ── Main Clean Sticky Header ── */}
      <header
        className="sticky top-0 z-50 transition-all duration-300 border-b"
        style={{
          background: "rgba(255, 255, 255, 0.97)",
          backdropFilter: "blur(16px)",
          borderColor: "#EAE4D7",
          boxShadow: scrolled ? "0 4px 20px rgba(0,0,0,0.06)" : "0 1px 3px rgba(0,0,0,0.02)",
          padding: scrolled ? "8px 0" : "14px 0",
        }}
      >
        <div className="max-w-[1600px] mx-auto px-[clamp(20px,4vw,56px)] flex items-center justify-between gap-[clamp(16px,3vw,40px)]">
          {/* Brand Logo */}
          <Link
            href="/#top"
            className="inline-flex border-0 no-underline shrink-0"
            aria-label="Gao Ji House · Trang chủ"
          >
            <Logo size="sm" showTagline={false} />
          </Link>

          {/* Nav Links (Desktop) - 100% High Contrast */}
          <nav
            aria-label={t.navAria}
            className="hidden lg:flex items-center gap-[clamp(16px,2vw,32px)]"
          >
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={(event) => {
                  if (link.href === "/#faq" && window.location.pathname === "/") {
                    event.preventDefault();
                    window.dispatchEvent(new Event("gaoji:open-faq"));
                  }
                }}
                className="font-sans text-[0.8125rem] font-semibold tracking-[0.08em] uppercase text-[#1A1A1A] hover:text-[#9C721D] transition-colors py-2 border-b-2 border-transparent hover:border-[#D4AF37] no-underline"
              >
                {link.label}
              </a>
            ))}
          </nav>

          {/* Right Action Cluster */}
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            {/* Language Switcher with Crisp Contrast */}
            <div
              role="group"
              aria-label={t.langAria}
              className="hidden sm:flex gap-px bg-[#DCD6C8] border border-[#DCD6C8] shadow-xs"
            >
              {LANGS.map((l) => {
                const on = lang === l.code;
                return (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => setLang(l.code)}
                    aria-pressed={on}
                    className="min-h-[38px] px-3.5 py-1.5 font-sans text-[0.75rem] font-bold tracking-wider uppercase transition-colors cursor-pointer border-0"
                    style={{
                      backgroundColor: on ? "#1F3A2E" : "#FFFFFF",
                      color: on ? "#FAF3EA" : "#1A1A1A",
                    }}
                  >
                    {l.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-label={t.menuAria}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-main-navigation"
              className="inline-flex size-11 items-center justify-center border border-[#DCD6C8] bg-white text-[#1F3A2E] transition-colors hover:border-[#D4AF37] hover:bg-[#FAF8F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] lg:hidden"
            >
              <Icon
                name={mobileMenuOpen ? "x" : "menu"}
                size={22}
                color="currentColor"
              />
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <nav
            id="mobile-main-navigation"
            aria-label={t.navAria}
            className="lg:hidden mt-3 border-t border-[#E8E4DB] bg-[#FAF8F5] flex flex-col divide-y divide-[#E8E4DB]"
          >
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={(event) => {
                  setMobileMenuOpen(false);
                  if (link.href === "/#faq" && window.location.pathname === "/") {
                    event.preventDefault();
                    window.dispatchEvent(new Event("gaoji:open-faq"));
                  }
                }}
                className="px-6 py-3.5 font-sans text-[0.875rem] font-semibold tracking-[0.08em] uppercase text-[#1A1A1A] hover:bg-white no-underline"
              >
                {link.label}
              </a>
            ))}

            <a
              href="tel:+84889237833"
              className="px-6 py-3.5 font-sans text-[0.875rem] font-semibold tracking-[0.08em] uppercase text-[#9C721D] flex items-center gap-2 no-underline"
            >
              <Icon name="phone" size={16} color="currentColor" />
              {t.navCall}
            </a>

            {/* Mobile Language Selector */}
            <div className="px-6 py-3.5 flex gap-1.5 bg-[#F6F3EB]">
              {LANGS.map((l) => {
                const on = lang === l.code;
                return (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => {
                      setLang(l.code);
                      setMobileMenuOpen(false);
                    }}
                    className="min-h-[38px] px-3.5 py-1.5 font-sans text-[0.75rem] font-bold tracking-wider uppercase border cursor-pointer"
                    style={{
                      backgroundColor: on ? "#1F3A2E" : "#FFFFFF",
                      color: on ? "#FAF3EA" : "#1A1A1A",
                      borderColor: on ? "#1F3A2E" : "#DCD6C8",
                    }}
                  >
                    {l.label}
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      {/* ── Global Inquiry Modal ── */}
      <InquiryModal
        open={inquiryOpen}
        onClose={() => setInquiryOpen(false)}
        unitTypes={t.mTypes}
      />

    </>
  );
}

export default Header;
