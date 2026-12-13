// Seed mirroring 828 Event Decor (Wheeling, IL) so she can preview exactly
// what she would get migrating from Linktree + Jotform. Runs on staging too.
// Usage: SEED_828_PASSWORD=<set-in-env> node scripts/seed-828.mjs
// (idempotent; recreates the seller). Password comes from the environment
// only — never hardcode it, this repo is public. Hub: /828eventdecor
// NOTE: contact email 828@twigigi.demo is a placeholder; swap in her real
// email before she relies on it for order/quote notifications.
import { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";
import path from "node:path";
import { randomBytes } from "node:crypto";

const seedPassword = process.env.SEED_828_PASSWORD || "";
if (seedPassword.length < 12) {
  console.error("SEED_828_PASSWORD must be set (min 12 chars). Refusing to seed with a default password.");
  process.exit(1);
}

const db = new DatabaseSync(path.join(process.cwd(), "data", "twigigi.db"));
db.exec("PRAGMA journal_mode = WAL");

// Make sure parity columns exist even if the app has not booted since the update.
const add = (table, column, definition) => {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!rows.some((r) => r.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
};
add("users", "hub_json", "hub_json TEXT NOT NULL DEFAULT '{}'");
add("users", "bio", "bio TEXT NOT NULL DEFAULT ''");
add("users", "public_id", "public_id TEXT NOT NULL DEFAULT ''");
for (const [col, def] of [
  ["addons_json", "addons_json TEXT NOT NULL DEFAULT '[]'"],
  ["title_es", "title_es TEXT NOT NULL DEFAULT ''"],
  ["description_es", "description_es TEXT NOT NULL DEFAULT ''"],
  ["button_label_es", "button_label_es TEXT NOT NULL DEFAULT ''"],
  ["pickup_note_es", "pickup_note_es TEXT NOT NULL DEFAULT ''"],
  ["fee_exempt_until", "fee_exempt_until TEXT NOT NULL DEFAULT ''"],
  ["fee_exempt", "fee_exempt INTEGER NOT NULL DEFAULT 0"],
  ["quote_fee_exempt", "quote_fee_exempt INTEGER NOT NULL DEFAULT 0"],
  ["demo", "demo INTEGER NOT NULL DEFAULT 0"],
  ["billing_status", "billing_status TEXT NOT NULL DEFAULT ''"],
  ["auto_renew", "auto_renew INTEGER NOT NULL DEFAULT 1"],
  ["pickup_lead_hours", "pickup_lead_hours INTEGER NOT NULL DEFAULT 0"],
  ["custom_product", "custom_product INTEGER NOT NULL DEFAULT 0"],
  ["buyer_upload", "buyer_upload INTEGER NOT NULL DEFAULT 0"],
  ["personalization_json", "personalization_json TEXT NOT NULL DEFAULT ''"],
]) add("products", col, def);
db.exec(`CREATE TABLE IF NOT EXISTS seller_feedback (
  id TEXT PRIMARY KEY, seller_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', event_date TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL DEFAULT '', rating INTEGER NOT NULL DEFAULT 0,
  loved TEXT NOT NULL DEFAULT '', improve TEXT NOT NULL DEFAULT '',
  recommend TEXT NOT NULL DEFAULT '', photos_json TEXT NOT NULL DEFAULT '[]',
  signup_email TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`);

const now = new Date().toISOString();
const until = new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString();
const USER = "usr_828demo";

db.exec("BEGIN IMMEDIATE");
try {
  db.prepare("DELETE FROM products WHERE user_id = ?").run(USER);
  db.prepare("DELETE FROM seller_feedback WHERE seller_id = ?").run(USER);
  db.prepare("DELETE FROM users WHERE id = ?").run(USER);

  const hub = {
    accent: "#a98a5b", background: "#f4efe8", buttonStyle: "rounded",
    bioEs: "Todo está en los detalles ✨", avatarUrl: "",
    instagram: "828eventdecor",
    facebook: "https://www.facebook.com/profile.php?id=100093498848778",
    tiktok: "828eventdecor",
    links: [{ title: "TikTok", titleEs: "TikTok", url: "https://www.tiktok.com/@828eventdecor" }],
    showFeedback: true,
  };
  let publicId = "";
  do { publicId = `u${randomBytes(6).toString("hex")}`; }
  while (db.prepare("SELECT 1 FROM users WHERE lower(public_id) = ? OR lower(username) = ?").get(publicId, publicId));
  db.prepare(`INSERT INTO users (id, email, password_hash, username, public_id, display_name, role, bio, hub_json, created_at)
    VALUES (?, '828@twigigi.demo', ?, '828eventdecor', ?, '828 Event Decor', 'seller', ?, ?, ?)`)
    .run(USER, bcrypt.hashSync(seedPassword, 10), publicId, "it's all about the details ✨", JSON.stringify(hub), now);

  // ---- Grab & Go garland (Buy Now, USD, sizes as variants, priced add-ons) ----
  const sizes = ["4 ft", "5 ft", "6 ft"];
  const sizePrice = { "4 ft": 9500, "5 ft": 11000, "6 ft": 12500 };
  const options = [{ name: "Size", values: sizes }];
  const variants = sizes.map((s) => ({ key: s, priceCents: sizePrice[s], available: true, sku: "" }));
  const addons = [
    { id: "foil", label: "Foil Balloons", labelEs: "Globos de Aluminio (Foil)", priceCents: 800, perEach: true, maxQty: 20 },
    { id: "vinyl", label: "Custom Vinyl Text", labelEs: "Texto Personalizado en Vinilo", priceCents: 1500, perEach: false, maxQty: 1 },
    { id: "clusters", label: "Balloon Clusters", labelEs: "Grupos de Globos (Clusters)", priceCents: 2000, perEach: false, maxQty: 1 },
    { id: "extra-ft", label: "Extra 1 ft", labelEs: "1 pie Extra", priceCents: 2500, perEach: false, maxQty: 1 },
  ];
  const garlandDesc = [
    "Beautiful, ready-to-hang balloon garlands — perfect for any celebration!",
    "",
    "4 ft — $95 · 5 ft — $110 · 6 ft — $125. Tell us your colors / theme in the order notes.",
    "",
    "Pickup in Wheeling, IL (exact address provided after payment). Please allow 2–3 days for invoice processing. Orders are not confirmed until payment is received.",
    "",
    "Garlands stay fresh for up to 5 days indoors. For best results, pick up within 24 hours of your event.",
  ].join("\n");
  const garlandDescEs = [
    "Hermosas guirnaldas de globos listas para colgar, ¡perfectas para cualquier celebración!",
    "",
    "4 pies — $95 · 5 pies — $110 · 6 pies — $125. Indíquenos sus colores / tema en las notas del pedido.",
    "",
    "Recogida en Wheeling, IL (dirección exacta proporcionada después del pago). Por favor permita de 2 a 3 días para el procesamiento de la factura. Los pedidos no se confirman hasta recibir el pago.",
    "",
    "Las guirnaldas se mantienen frescas hasta 5 días en interiores. Para mejores resultados, recoja dentro de las 24 horas de su evento.",
  ].join("\n");
  db.prepare(`INSERT INTO products (
    id, user_id, slug, title, title_es, description, description_es, price_cents, currency, location,
    pickup_enabled, pickup_note, pickup_note_es, pickup_time, pickup_lead_hours, cta, contact_email,
    status, images_json, button_label, button_label_es, has_options, same_price, options_json, variants_json,
    addons_json, payment_methods, venmo_username, zelle_mode, zelle_contact,
    category_kind, category_group, category, require_name, require_email, require_phone,
    seller_contact_mode, seller_contact, demo, fee_exempt, quote_fee_exempt, fee_exempt_until,
    billing_status, auto_renew, created_at, updated_at
  ) VALUES (
    'prd_828_garland', ?, 'grab-and-go-garland', 'Grab & Go Balloon Garland', 'Guirnalda Grab & Go', ?, ?, 9500, 'USD', 'Wheeling, IL, US',
    1, 'Pickup in Wheeling, IL (exact address provided after payment).', 'Recogida en Wheeling, IL (dirección exacta proporcionada después del pago).',
    'Weekdays, between 4:00 PM and 7:00 PM | Weekends, anytime (8am - 8pm)', 48, 'buy', '828@twigigi.demo',
    'published', ?, 'Order Grab & Go', 'Pedir Grab & Go', 1, 0, ?, ?, ?,
    ?, '828eventdecor', 'email', '828@twigigi.demo',
    'product', 'handmade-custom', 'handmade-crafts', 1, 1, 1,
    'email', '828@twigigi.demo', 0, 1, 1, ?,
    'active', 0, ?, ?
  )`).run(USER, garlandDesc, garlandDescEs, JSON.stringify(["/seed/balloons/blush.png"]),
    JSON.stringify(options), JSON.stringify(variants), JSON.stringify(addons),
    JSON.stringify(["venmo", "zelle", "paypal", "cash"]), until, now, now);

  // ---- Full-service quote page (her 15 questions, EN + ES) ----
  const services = ["Balloon Garland / Arch", "Balloon Columns / Towers", "Balloon Centerpieces",
    "Backdrop Rental (Chiara Wall, Greenery Wall, etc.)", "Marquee Numbers / Letters",
    "Table & Chair Rentals", "Table Linens", "Centerpieces (Non-Balloon)", "Floral Arrangements",
    "Custom Signage / Vinyl Decals", "Full Event Styling / Setup", "Other"];
  const servicesEs = ["Guirnalda / Arco de Globos", "Columnas / Torres de Globos", "Centros de Mesa con Globos",
    "Alquiler de Fondo (Pared Chiara de 5, 6 o 7 pies, Pared de Vegetación, etc.)", "Números / Letras Marquesina",
    "Alquiler de Mesas y Sillas", "Manteles", "Centros de Mesa (Sin Globos)", "Arreglos Florales",
    "Letreros Personalizados / Calcomanías de Vinilo", "Decoración Completa del Evento / Montaje", "Otro"];
  const q = (id, label, labelEs, required, answer, choices = [], choicesEs = []) =>
    ({ id, label, labelEs, required, answer, choices, choicesEs });
  const quoteForm = {
    askName: true, askPhone: true, askCompany: false, askAddress: false, askQuantity: false, items: [],
    terms: "Thank you! We will respond within 24–48 hours to confirm your date and deposit. This request does not reserve the date.",
    termsEs: "¡Gracias! Responderemos dentro de 24 a 48 horas para confirmar su fecha y depósito. Esta solicitud no reserva la fecha.",
    questions: [
      q("contact-method", "Preferred Method of Contact", "Método de Contacto Preferido", true, "choice",
        ["Text Message", "Email", "WhatsApp", "Instagram DM", "Facebook Messenger"],
        ["Mensaje de Texto", "Correo Electrónico", "WhatsApp", "Instagram DM", "Facebook Messenger"]),
      q("event-date", "Event Date", "Fecha del Evento", true, "date"),
      q("event-type", "Event Type (e.g. birthday, baby shower, corporate event)", "Tipo de Evento (ej. cumpleaños, baby shower, boda, evento corporativo)", true, "text"),
      q("venue-type", "Event Venue Type", "Tipo de Lugar del Evento", true, "choice",
        ["Home / Backyard", "Banquet Hall / Event Space", "Restaurant", "Clubhouse", "Office / Corporate Space", "Church", "Park / Outdoor Space", "Other"],
        ["Casa / Patio", "Salón de Banquetes / Espacio para Eventos", "Restaurante", "Clubhouse", "Oficina / Espacio Corporativo", "Iglesia", "Parque / Espacio al Aire Libre", "Otro"]),
      q("venue-name", "Venue Name (if applicable)", "Nombre del Lugar (si aplica)", false, "text"),
      q("event-address", "Event Address (City & State, e.g. Chicago, IL)", "Dirección del Evento (Ciudad y Estado, ej. Chicago, IL)", true, "text"),
      q("services", "What services are you interested in?", "¿Qué servicios le interesan?", true, "checks", services, servicesEs),
      q("theme", "Event Theme & Color Palette (e.g. pastel pink & gold, boho neutral tones)", "Tema del Evento y Paleta de Colores", false, "text"),
      q("budget", "Estimated Budget (e.g. $500–$800)", "Presupuesto Estimado (ej. $500–$800)", false, "text"),
      q("details", "Additional Details / Inspiration", "Detalles Adicionales / Inspiración", false, "text"),
      q("photos", "Upload Inspiration Photos (Optional)", "Subir Fotos de Inspiración (Opcional)", false, "file"),
      q("heard", "How did you hear about us?", "¿Cómo supo de nosotros?", true, "choice",
        ["Instagram", "Facebook", "TikTok", "Google Search", "Referral / Word of Mouth", "Previous Client", "Other"],
        ["Instagram", "Facebook", "TikTok", "Búsqueda en Google", "Referencia / Recomendación", "Cliente Anterior", "Otro"]),
    ],
  };
  const quoteDesc = "Full-service event decor in the Northwest Suburbs of Chicago — balloon garlands and arches, backdrops, marquee numbers, rentals and complete event styling. Tell us about your event and we will prepare an accurate quote. We respond within 24–48 hours.";
  const quoteDescEs = "Decoración completa de eventos en los suburbios del noroeste de Chicago: guirnaldas y arcos de globos, fondos, números marquesina, alquileres y decoración completa. Cuéntenos sobre su evento y prepararemos una cotización precisa. Respondemos dentro de 24 a 48 horas.";
  db.prepare(`INSERT INTO products (
    id, user_id, slug, title, title_es, description, description_es, price_cents, currency, location,
    pickup_enabled, delivery_enabled, onsite_enabled, cta, contact_email, quote_form_json,
    status, images_json, button_label, button_label_es,
    category_kind, category_group, category, require_name, require_email, require_phone,
    seller_contact_mode, seller_contact, demo, fee_exempt, quote_fee_exempt, fee_exempt_until,
    billing_status, auto_renew, created_at, updated_at
  ) VALUES (
    'prd_828_quote', ?, 'full-service-booking', 'Quote / Booking Inquiry — Full Service', 'Formulario de Cotización y Reserva',
    ?, ?, NULL, 'USD', 'Wheeling, IL, US',
    0, 1, 1, 'quote', '828@twigigi.demo', ?,
    'published', ?, 'Get a quote', 'Solicitar cotización',
    'service', 'events', 'event-planning', 1, 1, 1,
    'email', '828@twigigi.demo', 0, 1, 1, ?,
    'active', 0, ?, ?
  )`).run(USER, quoteDesc, quoteDescEs, JSON.stringify(quoteForm),
    JSON.stringify(["/seed/events/blush.jpg"]), until, now, now);

  db.exec("COMMIT");
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
console.log("Seeded 828 Event Decor.");
console.log("  Hub:      /828eventdecor        ES: /828eventdecor?lang=es");
console.log("  Garland:  /828eventdecor/grab-and-go-garland");
console.log("  Quote:    /828eventdecor/full-service-booking/quote");
console.log("  Feedback: /828eventdecor/feedback");
console.log("  Login:    828@twigigi.demo / (password from SEED_828_PASSWORD)");
console.log("  WARNING:  contact email is a placeholder — swap in her real email before she relies on notifications.");
console.log(`  Fee exemption until: ${until}`);
