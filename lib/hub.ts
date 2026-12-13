export type HubLink = { title: string; titleEs: string; url: string };
export type HubSettings = {
  accent: string;
  background: string;
  buttonStyle: "rounded" | "pill" | "square";
  bioEs: string;
  avatarUrl: string;
  instagram: string;
  facebook: string;
  tiktok: string;
  links: HubLink[];
  showFeedback: boolean;
};

export const HUB_BACKGROUNDS = [
  { id: "", label: "Twigigi paper", value: "" },
  { id: "beige", label: "Warm beige", value: "#f4efe8" },
  { id: "grey", label: "Light grey", value: "#f2f2f2" },
  { id: "blush", label: "Blush", value: "#fbf1ee" },
  { id: "sage", label: "Sage", value: "#eef2e8" },
  { id: "sky", label: "Sky", value: "#eaf2f8" },
  { id: "white", label: "White", value: "#ffffff" },
  { id: "ink", label: "Charcoal", value: "#23201c" },
];

export function blankHub(): HubSettings {
  return { accent: "", background: "", buttonStyle: "rounded", bioEs: "", avatarUrl: "", instagram: "", facebook: "", tiktok: "", links: [], showFeedback: true };
}

function hex(value: unknown) {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim().toLowerCase() : "";
}
function text(value: unknown, max = 300) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
export function safeExternalUrl(value: unknown) {
  const raw = text(value, 500);
  if (!raw) return "";
  try {
    const url = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch { return ""; }
}
export function socialUrl(kind: "instagram" | "facebook" | "tiktok", value: string) {
  const raw = text(value, 300);
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw) || raw.includes(".")) return safeExternalUrl(raw);
  const handle = raw.replace(/^@/, "").replace(/[^a-zA-Z0-9._-]/g, "");
  if (!handle) return "";
  if (kind === "instagram") return `https://www.instagram.com/${handle}`;
  if (kind === "facebook") return `https://www.facebook.com/${handle}`;
  return `https://www.tiktok.com/@${handle}`;
}

export function normalizeHub(value: unknown): HubSettings {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const links = Array.isArray(row.links) ? row.links : [];
  return {
    accent: hex(row.accent),
    background: hex(row.background),
    buttonStyle: row.buttonStyle === "pill" || row.buttonStyle === "square" ? row.buttonStyle : "rounded",
    bioEs: text(row.bioEs, 500),
    avatarUrl: text(row.avatarUrl, 500).startsWith("/") ? text(row.avatarUrl, 500) : safeExternalUrl(row.avatarUrl),
    instagram: text(row.instagram),
    facebook: text(row.facebook),
    tiktok: text(row.tiktok),
    links: links.slice(0, 12).map((item) => {
      const r = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      return { title: text(r.title, 80), titleEs: text(r.titleEs, 80), url: safeExternalUrl(r.url) };
    }).filter((l) => l.title && l.url),
    showFeedback: row.showFeedback !== false,
  };
}
export function parseHub(raw: string): HubSettings {
  try { return normalizeHub(JSON.parse(raw || "{}")); } catch { return blankHub(); }
}
export function hubButtonClass(style: HubSettings["buttonStyle"]) {
  return style === "pill" ? "rounded-full" : style === "square" ? "rounded-md" : "rounded-2xl";
}
export function hubIsDark(background: string) {
  if (!/^#[0-9a-f]{6}$/i.test(background)) return false;
  const n = parseInt(background.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum < 0.45;
}

// Twigigi palette (forest / clay / warm earth) — white monogram text stays
// readable on every entry. Derived from the username so the same seller
// always gets the same colour, with no upload required.
export const MONOGRAM_COLOURS = [
  "#1b4332", "#2d6a4f", "#386641", "#c4552a",
  "#9c4a1f", "#8a5a2b", "#7a4a3a", "#5f6c37",
];

export function monogramColour(username: string, accent?: string) {
  if (accent && /^#[0-9a-fA-F]{6}$/.test(accent)) return accent;
  let hash = 5381;
  for (const ch of username.toLowerCase()) hash = ((hash << 5) + hash + ch.charCodeAt(0)) >>> 0;
  return MONOGRAM_COLOURS[hash % MONOGRAM_COLOURS.length];
}
