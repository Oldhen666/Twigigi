import Link from "next/link";
import type { Lang } from "@/lib/i18n";

export function LangToggle({ path, lang, className = "" }: { path: string; lang: Lang; className?: string }) {
  const base = path.split("?")[0];
  return (
    <span className={`inline-flex overflow-hidden rounded-full border border-line bg-white text-xs font-medium ${className}`} aria-label="Language / Idioma">
      <Link href={base} aria-current={lang === "en" ? "true" : undefined} className={`px-3 py-1.5 ${lang === "en" ? "bg-forest text-card" : "text-muted"}`}>EN</Link>
      <Link href={`${base}?lang=es`} aria-current={lang === "es" ? "true" : undefined} className={`px-3 py-1.5 ${lang === "es" ? "bg-forest text-card" : "text-muted"}`}>ES</Link>
    </span>
  );
}
