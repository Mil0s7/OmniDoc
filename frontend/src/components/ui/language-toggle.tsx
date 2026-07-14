"use client";

import { useLang } from "@/lib/i18n";

// Windows browsers don't render flag emoji, hence inline SVGs
function FlagPL() {
  return (
    <svg viewBox="0 0 20 14" className="w-5 h-3.5" aria-hidden>
      <rect width="20" height="7" fill="#f5f5f5" />
      <rect y="7" width="20" height="7" fill="#dc363c" />
    </svg>
  );
}

function FlagUS() {
  return (
    <svg viewBox="0 0 20 14" className="w-5 h-3.5" aria-hidden>
      <rect width="20" height="14" fill="#f5f5f5" />
      {[1, 3, 5, 7, 9, 11, 13].map((y) => (
        <rect key={y} y={y} width="20" height="1" fill="#c8354a" />
      ))}
      <rect width="9" height="7" fill="#3c3b6e" />
    </svg>
  );
}

/** Single-flag toggle: shows the current language, click switches to the other. */
export function LanguageToggle() {
  const { lang, setLang } = useLang();

  return (
    <button
      className="btn-icon !w-8 !h-8"
      title={lang === "pl" ? "Switch to English" : "Przełącz na polski"}
      onClick={() => setLang(lang === "pl" ? "en" : "pl")}
      style={{ border: "1px solid var(--border)" }}
    >
      {lang === "pl" ? <FlagPL /> : <FlagUS />}
    </button>
  );
}
