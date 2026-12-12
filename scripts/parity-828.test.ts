import assert from "node:assert/strict";
import test from "node:test";
import { addonsTotalCents, normalizeAddons, selectAddons } from "../lib/addons.ts";
import { addMonthsIso, feeExemptActive } from "../lib/fee-exempt.ts";
import { normalizeHub, socialUrl } from "../lib/hub.ts";
import { normalizeQuoteForm } from "../lib/quote-form.ts";

test("add-ons: per-each quantity is clamped and priced from the product", () => {
  const addons = normalizeAddons([
    { id: "foil", label: "Foil Balloons", labelEs: "Globos de Aluminio", priceCents: 800, perEach: true, maxQty: 10 },
    { id: "vinyl", label: "Custom Vinyl Text", priceCents: 1500, perEach: false, maxQty: 1 },
    { id: "clusters", label: "Balloon Clusters", priceCents: 2000 },
  ]);
  const form = new Map([["addon_foil", "1"], ["addonqty_foil", "25"], ["addon_vinyl", "1"]]);
  const lines = selectAddons(addons, (name) => form.get(name) ?? null);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].quantity, 10);
  assert.equal(addonsTotalCents(lines), 800 * 10 + 1500);
});

test("add-ons: blank labels dropped, prices sanitized", () => {
  const addons = normalizeAddons([{ label: "  ", priceCents: -5 }, { label: "Extra 1 ft", priceCents: 2500.6 }]);
  assert.equal(addons.length, 1);
  assert.equal(addons[0].priceCents, 2501);
});

test("fee exemption: expiry resumes billing, empty until is permanent", () => {
  const now = new Date("2026-12-11T00:00:00Z");
  assert.equal(feeExemptActive(true, "", now), true);
  assert.equal(feeExemptActive(true, "2027-03-11T00:00:00Z", now), true);
  assert.equal(feeExemptActive(true, "2026-12-01T00:00:00Z", now), false);
  assert.equal(feeExemptActive(false, "2027-03-11T00:00:00Z", now), false);
  assert.equal(addMonthsIso(new Date("2026-12-11T00:00:00Z"), 3), "2027-03-11T00:00:00.000Z");
  assert.equal(addMonthsIso(new Date("2026-01-31T00:00:00Z"), 1), "2026-02-28T00:00:00.000Z");
});

test("quote form: 15 questions and 12 choices survive, Spanish kept", () => {
  const questions = Array.from({ length: 15 }, (_, i) => ({
    id: `q-${i + 1}`,
    label: `Question ${i + 1}`,
    labelEs: `Pregunta ${i + 1}`,
    required: i === 0,
    answer: i === 9 ? "checks" : "text",
    choices: i === 9 ? Array.from({ length: 12 }, (_, c) => `Service ${c + 1}`) : [],
    choicesEs: i === 9 ? Array.from({ length: 12 }, (_, c) => `Servicio ${c + 1}`) : [],
  }));
  const form = normalizeQuoteForm({ questions, terms: "Reply in 24-48h", termsEs: "Responderemos en 24 a 48 horas" });
  assert.equal(form.questions.length, 15);
  assert.equal(form.questions[9].choices.length, 12);
  assert.equal(form.questions[9].choicesEs?.[0], "Servicio 1");
  assert.equal(form.questions[0].labelEs, "Pregunta 1");
  assert.equal(form.termsEs, "Responderemos en 24 a 48 horas");
});

test("hub: links/socials normalized, unsafe URLs dropped", () => {
  const hub = normalizeHub({
    accent: "#C9A227", background: "#f4efe8", buttonStyle: "pill",
    instagram: "@828eventdecor", tiktok: "828eventdecor",
    links: [
      { title: "TikTok", titleEs: "TikTok", url: "https://www.tiktok.com/@828eventdecor" },
      { title: "Bad", url: "javascript:alert(1)" },
    ],
  });
  assert.equal(hub.accent, "#c9a227");
  assert.equal(hub.links.length, 1);
  assert.equal(socialUrl("instagram", hub.instagram), "https://www.instagram.com/828eventdecor");
  assert.equal(socialUrl("tiktok", hub.tiktok), "https://www.tiktok.com/@828eventdecor");
});
