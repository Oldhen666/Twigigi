import { randomBytes, randomUUID } from "node:crypto";
import { updateTag } from "next/cache";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import { DatabaseSync } from "node:sqlite";
import {
  journalBalances,
  moneyBucket,
  paymentJournal,
  payoutCompletedJournal,
  payoutJournal,
  splitPayment,
  type LedgerAccount,
  type LedgerDraft,
  type LedgerEntryType,
  type MoneyBucket,
  type OwnerKind,
} from "@/lib/ledger";
import { MARKETPLACE_GMV_SQL, PLATFORM_REVENUE_SQL, SELLER_SALES_SQL, paymentFlowOf } from "@/lib/order-money";
import { isCashMethod, readPickupDeposit } from "@/lib/payments";
import { listingPickupPlace, parsePickupChoice, parsePickupMessages, parsePickupOptions, paymentBufferHours, pickupLeadHours } from "@/lib/pickup";
import { fulfillmentDone, orderCanComplete, paymentNeedsConfirm } from "@/lib/order-flow";
import { readStoredFileLinks } from "@/lib/files";
import { parseQuoteForm } from "@/lib/quote-form";
import { parseHub, normalizeHub, type HubSettings } from "@/lib/hub";
import { parseAddons, parseOrderAddons, normalizeAddons, type OrderAddonLine } from "@/lib/addons";
import { feeExemptActive, addMonthsIso } from "@/lib/fee-exempt";
import { readPersonalization, readSnapshot } from "@/lib/personalization";
import { DEACTIVATION_GRACE_DAYS, RESERVED_USERNAMES, USERNAME_PATTERN, addDays, isPrivateUsername, slugify } from "@/lib/format";
import { saleCurrency } from "@/lib/billing";
import { quotePriceMode, quotePriceUnit } from "@/lib/quote-price";
import { splitLocation } from "@/lib/places";
import { BILLING_CONSENT_VERSION } from "@/lib/billing-auth";
import { firstCoverage } from "@/lib/billing-calendar";
import { graceDeadline } from "@/lib/listing-cycle";
import { applyPaymentResult, claimCollectionCharge, claimCollectionCheckout, collectionOwner, ensurePaymentLedger, noteCollectionHold, readCollection, releaseCollectionClaim, saveCollectionCheckout, saveCollectionPaymentId, readOpenBuyPlanCheckout, readOpenListingCheckout, stageBuyPlanCollection, stageDigitalPlanCollection, stageFeeCollection, type PaymentNotice } from "@/lib/payment-ledger";
import {
  accrueBuyRenewal,
  cancelBuyRenewal,
  claimBuyPublish,
  commitBuyChange,
  ensureBuyStore,
  legacyBuyListingBilling,
  readBuySubscriptionRow,
  type BuyCommit,
  type BuyPublishResult,
} from "@/lib/buy-store";
import type { BuySubscription } from "@/lib/buy-plans";
import {
  ensureQuoteFollowup,
  followupFeeCovered,
  listFollowupFeeLines,
  listOpenFollowupFees,
  listQuoteFollowups,
  lockQuoteListingRate,
  markFollowupSent,
  markInvoicePaid,
  readFollowupByToken,
  readQuoteSettings,
  reconcileFollowupFees,
  recordFollowupFee,
  saveFollowupDraft,
  saveQuoteSettings,
  setFollowupStatus,
  listBusinessProfiles as readBusinessProfileList,
  sellerBusinessProfiles as readSellerBusinessProfiles,
  upsertBusinessProfile,
} from "@/lib/quote-followup-store";
import type { QuoteTool } from "@/lib/quote-followup";
import {
  accruePlanRenewal,
  cancelPlanRenewal,
  claimFilePublish,
  commitPlanChange,
  ensureDigitalStore,
  legacyDigitalFileBilling,
  readDigitalSubscriptionRow,
  type FilePublishResult,
  type PlanCommit,
} from "@/lib/digital-store";
import type { DigitalSubscription } from "@/lib/digital-plans";
import { optionCombinations, readStoredOptions, readStoredVariants, variantKey } from "@/lib/variants";
import {
  PROTECTION_DAYS,
  type Cta,
  type Fulfillment,
  type MessageRecord,
  type OrderLine,
  type OrderRecord,
  type OrderStatus,
  type PaymentStatus,
  type PayoutStatus,
  type Product,
  type ProductInput,
  type ProtectionStatus,
  type PublicProduct,
  type PublicSeller,
  type QuoteRecord,
  type SellerStats,
  type User,
  type UserRole,
} from "@/lib/types";

type Row = Record<string, unknown>;

const globalForDb = globalThis as unknown as { twigigiDb?: DatabaseSync };

function openDatabase() {
  // TWIGIGI_DATA_DIR must point OUTSIDE the deployed app tree in production
  // (e.g. Cloudways private_html): deploys replace the app directory, and a
  // database inside it is wiped on every deploy.
  // During `next build` page-data collection the real data directory may be
  // outside the build workspace and unwritable; use a throwaway temp dir so
  // the build never touches (or depends on) the production database.
  const isBuild = process.env.NEXT_PHASE === "phase-production-build";
  const directory = isBuild
    ? path.join(os.tmpdir(), `twigigi-build-data-${process.pid}`)
    : process.env.TWIGIGI_DATA_DIR || path.join(process.cwd(), "data");
  fs.mkdirSync(directory, { recursive: true });
  console.log("[twigigi-db] directory:", directory, "cwd:", process.cwd(), "env set:", Boolean(process.env.TWIGIGI_DATA_DIR));
  const db = new DatabaseSync(path.join(directory, "twigigi.db"));
  // busy_timeout first: parallel build workers opening a fresh DB race on
  // journal_mode/migrations and otherwise fail with "database is locked".
  db.exec("PRAGMA busy_timeout = 10000");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'seller',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      brand TEXT NOT NULL DEFAULT '',
      category_kind TEXT NOT NULL DEFAULT '',
      category_group TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      price_cents INTEGER,
      currency TEXT NOT NULL DEFAULT 'CAD',
      location TEXT NOT NULL DEFAULT '',
      video_url TEXT,
      pickup_enabled INTEGER NOT NULL DEFAULT 0,
      pickup_note TEXT NOT NULL DEFAULT '',
      pickup_time TEXT NOT NULL DEFAULT '',
      delivery_enabled INTEGER NOT NULL DEFAULT 0,
      delivery_radius_km INTEGER,
      delivery_fee_cents INTEGER,
      shipping_enabled INTEGER NOT NULL DEFAULT 0,
      shipping_fee_cents INTEGER,
      free_shipping_over_cents INTEGER,
      shipping_note TEXT NOT NULL DEFAULT '',
      onsite_enabled INTEGER NOT NULL DEFAULT 0,
      remote_enabled INTEGER NOT NULL DEFAULT 0,
      at_location_enabled INTEGER NOT NULL DEFAULT 0,
      quote_form_json TEXT NOT NULL DEFAULT '',
      cta TEXT NOT NULL DEFAULT 'quote',
      contact_email TEXT NOT NULL DEFAULT '',
      contact_phone TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      images_json TEXT NOT NULL DEFAULT '[]',
      quantity_available INTEGER,
      button_label TEXT NOT NULL DEFAULT 'Buy now',
      has_options INTEGER NOT NULL DEFAULT 0,
      same_price INTEGER NOT NULL DEFAULT 1,
      options_json TEXT NOT NULL DEFAULT '[]',
      variants_json TEXT NOT NULL DEFAULT '[]',
      require_name INTEGER NOT NULL DEFAULT 1,
      require_email INTEGER NOT NULL DEFAULT 1,
      require_phone INTEGER NOT NULL DEFAULT 1,
      payment_methods TEXT NOT NULL DEFAULT '[]',
      card_payment_url TEXT NOT NULL DEFAULT '',
      interac_email TEXT NOT NULL DEFAULT '',
      venmo_username TEXT NOT NULL DEFAULT '',
      zelle_mode TEXT NOT NULL DEFAULT 'phone',
      zelle_contact TEXT NOT NULL DEFAULT '',
      seller_contact_mode TEXT NOT NULL DEFAULT 'email',
      seller_contact TEXT NOT NULL DEFAULT '',
      file_links TEXT NOT NULL DEFAULT '[]',
      file_password TEXT NOT NULL DEFAULT '',
      view_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deactivates_at TEXT,
      deactivated_at TEXT,
      UNIQUE(user_id, slug)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS users_username_nocase ON users(lower(username));

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      public_ref TEXT NOT NULL DEFAULT '',
      product_id TEXT NOT NULL REFERENCES products(id),
      seller_id TEXT NOT NULL DEFAULT '',
      buyer_id TEXT,
      buyer_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      fulfillment TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      amount_cents INTEGER NOT NULL,
      subtotal INTEGER NOT NULL DEFAULT 0,
      shipping INTEGER NOT NULL DEFAULT 0,
      tax INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL,
      status TEXT NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      payment_provider TEXT NOT NULL DEFAULT '',
      provider_payment_id TEXT NOT NULL DEFAULT '',
      paid_at TEXT,
      protection_status TEXT NOT NULL DEFAULT 'pending',
      protection_started_at TEXT,
      protection_days INTEGER NOT NULL DEFAULT 21,
      payout_eligible_at TEXT,
      payout_status TEXT NOT NULL DEFAULT 'none',
      payout_amount INTEGER NOT NULL DEFAULT 0,
      provider_transfer_id TEXT NOT NULL DEFAULT '',
      payout_created_at TEXT,
      payout_completed_at TEXT,
      refund_status TEXT NOT NULL DEFAULT 'none',
      dispute_status TEXT NOT NULL DEFAULT 'none',
      stripe_session_id TEXT,
      src TEXT NOT NULL DEFAULT 'direct',
      variant_label TEXT NOT NULL DEFAULT '',
      file_links TEXT NOT NULL DEFAULT '[]',
      file_password TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quotes (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL REFERENCES products(id),
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL,
      project_details TEXT NOT NULL DEFAULT '',
      documents_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'new',
      src TEXT NOT NULL DEFAULT 'direct',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL REFERENCES products(id),
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new',
      src TEXT NOT NULL DEFAULT 'direct',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS page_views (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id TEXT NOT NULL,
      src TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_products_user ON products(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_product ON orders(product_id);
    CREATE INDEX IF NOT EXISTS idx_quotes_product ON quotes(product_id);
    CREATE INDEX IF NOT EXISTS idx_messages_product ON messages(product_id);
    CREATE INDEX IF NOT EXISTS idx_views_product ON page_views(product_id);
  `);
  return db;
}

function addFileSentAt(database: DatabaseSync) {
  const rows = database.prepare(`PRAGMA table_info(orders)`).all() as Array<{ name: string }>;
  if (rows.length === 0 || rows.some((row) => row.name === "file_sent_at")) return;
  database.exec(`ALTER TABLE orders ADD COLUMN file_sent_at TEXT`);
  database.exec(
    `UPDATE orders SET file_sent_at = COALESCE(NULLIF(paid_at, ''), created_at)
     WHERE fulfillment = 'digital' AND (payment_status = 'paid' OR status IN ('paid', 'fulfilled'))`,
  );
}

function ensureColumns(database: DatabaseSync) {
  const add = (table: string, column: string, definition: string) => {
    const rows = database.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    // Table not created yet (fresh DB, CREATE TABLE further down): skip the
    // ALTER — the CREATE TABLE below must carry the column itself.
    if (rows.length === 0) return;
    if (rows.some((row) => row.name === column)) return;
    try {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
    } catch (error) {
      // Parallel build workers can both pass the PRAGMA check on a fresh DB.
      if (!String(error).includes("duplicate column")) throw error;
    }
  };
  add("products", "quantity_available", "quantity_available INTEGER");
  add("products", "sale_price_cents", "sale_price_cents INTEGER");
  add("products", "button_label", "button_label TEXT NOT NULL DEFAULT 'Buy now'");
  add("products", "has_options", "has_options INTEGER NOT NULL DEFAULT 0");
  add("products", "same_price", "same_price INTEGER NOT NULL DEFAULT 1");
  add("products", "options_json", "options_json TEXT NOT NULL DEFAULT '[]'");
  add("products", "variants_json", "variants_json TEXT NOT NULL DEFAULT '[]'");
  add("products", "require_name", "require_name INTEGER NOT NULL DEFAULT 1");
  add("products", "require_email", "require_email INTEGER NOT NULL DEFAULT 1");
  add("products", "require_phone", "require_phone INTEGER NOT NULL DEFAULT 1");
  add("products", "pickup_time", "pickup_time TEXT NOT NULL DEFAULT ''");
  add("products", "pickup_lead_hours", "pickup_lead_hours INTEGER NOT NULL DEFAULT 0");
  add("products", "payment_buffer_hours", "payment_buffer_hours INTEGER NOT NULL DEFAULT 0");
  add("products", "pickup_deposit_cents", "pickup_deposit_cents INTEGER NOT NULL DEFAULT 0");
  add("products", "allow_card_deposit", "allow_card_deposit INTEGER NOT NULL DEFAULT 1");
  add("products", "onsite_enabled", "onsite_enabled INTEGER NOT NULL DEFAULT 0");
  add("products", "remote_enabled", "remote_enabled INTEGER NOT NULL DEFAULT 0");
  add("products", "at_location_enabled", "at_location_enabled INTEGER NOT NULL DEFAULT 0");
  add("products", "quote_form_json", "quote_form_json TEXT NOT NULL DEFAULT ''");
  add("products", "brand", "brand TEXT NOT NULL DEFAULT ''");
  add("products", "category_kind", "category_kind TEXT NOT NULL DEFAULT ''");
  add("products", "category_group", "category_group TEXT NOT NULL DEFAULT ''");
  add("products", "category", "category TEXT NOT NULL DEFAULT ''");
  add("products", "payment_methods", "payment_methods TEXT NOT NULL DEFAULT '[]'");
  add("products", "card_payment_url", "card_payment_url TEXT NOT NULL DEFAULT ''");
  add("products", "interac_email", "interac_email TEXT NOT NULL DEFAULT ''");
  add("products", "interac_question", "interac_question TEXT NOT NULL DEFAULT ''");
  add("products", "interac_password", "interac_password TEXT NOT NULL DEFAULT ''");
  add("products", "venmo_username", "venmo_username TEXT NOT NULL DEFAULT ''");
  add("products", "paypal_me", "paypal_me TEXT NOT NULL DEFAULT ''");
  add("products", "paypal_email", "paypal_email TEXT NOT NULL DEFAULT ''");
  add("orders", "paypal_order_id", "paypal_order_id TEXT NOT NULL DEFAULT ''");
  add("orders", "stripe_account_id", "stripe_account_id TEXT NOT NULL DEFAULT ''");
  add("products", "zelle_mode", "zelle_mode TEXT NOT NULL DEFAULT 'phone'");
  add("products", "zelle_contact", "zelle_contact TEXT NOT NULL DEFAULT ''");
  add("products", "seller_contact_mode", "seller_contact_mode TEXT NOT NULL DEFAULT 'email'");
  add("products", "seller_contact", "seller_contact TEXT NOT NULL DEFAULT ''");
  add("products", "free_shipping_over_cents", "free_shipping_over_cents INTEGER");
  add("products", "file_links", "file_links TEXT NOT NULL DEFAULT '[]'");
  add("products", "file_password", "file_password TEXT NOT NULL DEFAULT ''");
  add("products", "draft_key", "draft_key TEXT NOT NULL DEFAULT ''");
  database.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS products_owner_draft_key
     ON products(user_id, draft_key)
     WHERE draft_key != '' AND status = 'draft'`,
  );
  add("orders", "file_links", "file_links TEXT NOT NULL DEFAULT '[]'");
  add("orders", "file_password", "file_password TEXT NOT NULL DEFAULT ''");
  add("orders", "file_issue", "file_issue TEXT NOT NULL DEFAULT ''");
  addFileSentAt(database);
  add("orders", "lines_json", "lines_json TEXT NOT NULL DEFAULT '[]'");
  add("orders", "buyer_payment", "buyer_payment TEXT NOT NULL DEFAULT ''");
  add("orders", "deposit_cents", "deposit_cents INTEGER NOT NULL DEFAULT 0");
  add("orders", "deposit_method", "deposit_method TEXT NOT NULL DEFAULT ''");
  add("orders", "deposit_status", "deposit_status TEXT NOT NULL DEFAULT ''");
  add("orders", "pickup_window", "pickup_window TEXT NOT NULL DEFAULT ''");
  add("orders", "pickup_confirmed_at", "pickup_confirmed_at TEXT");
  add("orders", "pickup_proposed_by", "pickup_proposed_by TEXT NOT NULL DEFAULT ''");
  add("orders", "pickup_options", "pickup_options TEXT NOT NULL DEFAULT ''");
  add("orders", "pickup_messages", "pickup_messages TEXT NOT NULL DEFAULT ''");
  add("orders", "pickup_place", "pickup_place TEXT NOT NULL DEFAULT ''");
  add("orders", "custom_images", "custom_images TEXT NOT NULL DEFAULT '[]'");
  add("orders", "paypal_me", "paypal_me TEXT NOT NULL DEFAULT ''");
  add("orders", "venmo_username", "venmo_username TEXT NOT NULL DEFAULT ''");
  add("orders", "payment_frozen", "payment_frozen INTEGER NOT NULL DEFAULT 0");
  database.exec(`
    UPDATE orders
    SET paypal_me = COALESCE((SELECT paypal_me FROM products WHERE products.id = orders.product_id), ''),
        venmo_username = COALESCE((SELECT venmo_username FROM products WHERE products.id = orders.product_id), ''),
        payment_frozen = 1
    WHERE payment_frozen = 0;
    CREATE TABLE IF NOT EXISTS payment_link_events (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      previous_value TEXT NOT NULL DEFAULT '',
      next_value TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);
  add("orders", "delivery_note", "delivery_note TEXT NOT NULL DEFAULT ''");
  add("orders", "buyer_note", "buyer_note TEXT NOT NULL DEFAULT ''");
  add("orders", "review_state", "review_state TEXT NOT NULL DEFAULT 'requested'");
  add("orders", "proposal_note", "proposal_note TEXT NOT NULL DEFAULT ''");
  add("orders", "proposal_cents", "proposal_cents INTEGER NOT NULL DEFAULT 0");
  add("orders", "fulfillment_state", "fulfillment_state TEXT NOT NULL DEFAULT ''");
  add("orders", "ready_at", "ready_at TEXT");
  add("orders", "buyer_received_at", "buyer_received_at TEXT");
  add("orders", "interac_question", "interac_question TEXT NOT NULL DEFAULT ''");
  add("orders", "interac_password", "interac_password TEXT NOT NULL DEFAULT ''");
  add("orders", "ship_carrier", "ship_carrier TEXT NOT NULL DEFAULT ''");
  add("orders", "ship_tracking", "ship_tracking TEXT NOT NULL DEFAULT ''");
  add("orders", "platform_fee_bps", "platform_fee_bps INTEGER NOT NULL DEFAULT 0");
  add("orders", "platform_fee_cents", "platform_fee_cents INTEGER NOT NULL DEFAULT 0");
  add("orders", "platform_fee_collected", "platform_fee_collected INTEGER NOT NULL DEFAULT 0");
  add("users", "auto_confirm_orders", "auto_confirm_orders INTEGER NOT NULL DEFAULT 0");
  database.exec(`
    UPDATE orders SET review_state = 'accepted'
    WHERE review_state = 'requested' AND status IN ('paid', 'fulfilled');
    UPDATE orders SET review_state = 'declined'
    WHERE status = 'canceled' AND review_state = 'requested';
    UPDATE orders SET
      fulfillment_state = CASE WHEN fulfillment = 'pickup' THEN 'ready' ELSE 'sent' END,
      ready_at = COALESCE(NULLIF(ready_at, ''), NULLIF(paid_at, ''), created_at)
    WHERE status = 'fulfilled' AND (fulfillment_state IS NULL OR fulfillment_state = '');
    UPDATE orders SET
      fulfillment_state = 'sent',
      ready_at = COALESCE(NULLIF(ready_at, ''), NULLIF(file_sent_at, ''), NULLIF(paid_at, ''), created_at)
    WHERE fulfillment = 'digital' AND file_sent_at IS NOT NULL AND file_sent_at != ''
      AND (fulfillment_state IS NULL OR fulfillment_state = '');
  `);
  add("products", "deactivates_at", "deactivates_at TEXT");
  add("products", "deactivated_at", "deactivated_at TEXT");
  add("products", "billing_started_at", "billing_started_at TEXT");
  add("products", "paid_until", "paid_until TEXT NOT NULL DEFAULT ''");
  add("products", "next_renewal_at", "next_renewal_at TEXT NOT NULL DEFAULT ''");
  add("products", "auto_renew", "auto_renew INTEGER NOT NULL DEFAULT 1");
  add("products", "grace_until", "grace_until TEXT NOT NULL DEFAULT ''");
  add("products", "billing_status", "billing_status TEXT NOT NULL DEFAULT ''");
  add("products", "billing_currency", "billing_currency TEXT NOT NULL DEFAULT ''");
  add("products", "billing_version", "billing_version INTEGER NOT NULL DEFAULT 0");
  add("products", "billing_anchor_day", "billing_anchor_day INTEGER NOT NULL DEFAULT 0");
  add("products", "fee_exempt", "fee_exempt INTEGER NOT NULL DEFAULT 0");
  add("products", "demo", "demo INTEGER NOT NULL DEFAULT 0");
  add("products", "quote_fee_exempt", "quote_fee_exempt INTEGER NOT NULL DEFAULT 0");
  add("products", "quote_price_mode", "quote_price_mode TEXT NOT NULL DEFAULT ''");
  add("products", "quote_price_max_cents", "quote_price_max_cents INTEGER");
  add("products", "quote_price_unit", "quote_price_unit TEXT NOT NULL DEFAULT ''");
  add("products", "quote_price_unit_custom", "quote_price_unit_custom TEXT NOT NULL DEFAULT ''");
  add("users", "role", "role TEXT NOT NULL DEFAULT 'seller'");
  add("users", "billing_method", "billing_method TEXT NOT NULL DEFAULT ''");
  add("users", "payout_interac", "payout_interac TEXT NOT NULL DEFAULT ''");
  add("users", "payout_venmo", "payout_venmo TEXT NOT NULL DEFAULT ''");
  add("users", "payout_zelle", "payout_zelle TEXT NOT NULL DEFAULT ''");
  add("users", "payout_paypal_me", "payout_paypal_me TEXT NOT NULL DEFAULT ''");
  add("users", "payout_paypal_email", "payout_paypal_email TEXT NOT NULL DEFAULT ''");
  add("users", "stripe_account_id", "stripe_account_id TEXT NOT NULL DEFAULT ''");
  add("users", "stripe_customer_id", "stripe_customer_id TEXT NOT NULL DEFAULT ''");
  add("users", "billing_ready", "billing_ready INTEGER NOT NULL DEFAULT 0");
  add("users", "billing_auto_pay", "billing_auto_pay INTEGER NOT NULL DEFAULT 0");
  add("users", "billing_consent_at", "billing_consent_at TEXT NOT NULL DEFAULT ''");
  add("users", "billing_consent_version", "billing_consent_version TEXT NOT NULL DEFAULT ''");
  add("users", "billing_auth_status", "billing_auth_status TEXT NOT NULL DEFAULT ''");
  add("users", "billing_pm_id", "billing_pm_id TEXT NOT NULL DEFAULT ''");
  add("users", "billing_card_brand", "billing_card_brand TEXT NOT NULL DEFAULT ''");
  add("users", "billing_card_last4", "billing_card_last4 TEXT NOT NULL DEFAULT ''");
  add("users", "paypal_billing_id", "paypal_billing_id TEXT NOT NULL DEFAULT ''");
  add("users", "stripe_charges_enabled", "stripe_charges_enabled INTEGER NOT NULL DEFAULT 0");
  add("users", "public_id", "public_id TEXT NOT NULL DEFAULT ''");
  add("users", "bio", "bio TEXT NOT NULL DEFAULT ''");
  add("users", "hub_json", "hub_json TEXT NOT NULL DEFAULT '{}'");
  add("users", "fee_exempt_until", "fee_exempt_until TEXT NOT NULL DEFAULT ''");
  add("products", "addons_json", "addons_json TEXT NOT NULL DEFAULT '[]'");
  add("products", "title_es", "title_es TEXT NOT NULL DEFAULT ''");
  add("products", "description_es", "description_es TEXT NOT NULL DEFAULT ''");
  add("products", "button_label_es", "button_label_es TEXT NOT NULL DEFAULT ''");
  add("products", "pickup_note_es", "pickup_note_es TEXT NOT NULL DEFAULT ''");
  add("products", "fee_exempt_until", "fee_exempt_until TEXT NOT NULL DEFAULT ''");
  add("orders", "addons_json", "addons_json TEXT NOT NULL DEFAULT '[]'");
  database.exec(`CREATE TABLE IF NOT EXISTS seller_feedback (
    id TEXT PRIMARY KEY, seller_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '', event_date TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL DEFAULT '', rating INTEGER NOT NULL DEFAULT 0,
    loved TEXT NOT NULL DEFAULT '', improve TEXT NOT NULL DEFAULT '',
    recommend TEXT NOT NULL DEFAULT '', photos_json TEXT NOT NULL DEFAULT '[]',
    signup_email TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
  ); CREATE INDEX IF NOT EXISTS idx_feedback_seller ON seller_feedback(seller_id);`);
  database.exec(`CREATE TABLE IF NOT EXISTS username_aliases (
    alias TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL
  ); CREATE INDEX IF NOT EXISTS idx_username_aliases_user ON username_aliases(user_id);`);
  database.exec(`CREATE TABLE IF NOT EXISTS twig_bills (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'CAD',
      method TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'listing',
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`);
  add("twig_bills", "kind", "kind TEXT NOT NULL DEFAULT 'listing'");
  add("twig_bills", "charge_key", "charge_key TEXT NOT NULL DEFAULT ''");
  add("twig_bills", "billing_period_key", "billing_period_key TEXT NOT NULL DEFAULT ''");
  add("twig_bills", "event_key", "event_key TEXT NOT NULL DEFAULT ''");
  add("twig_bills", "quote_id", "quote_id TEXT NOT NULL DEFAULT ''");
  add("twig_bills", "due_at", "due_at TEXT NOT NULL DEFAULT ''");
  add("twig_bills", "paid_at", "paid_at TEXT NOT NULL DEFAULT ''");
  add("twig_bills", "collection_id", "collection_id TEXT NOT NULL DEFAULT ''");
  db.exec("CREATE TABLE IF NOT EXISTS schema_flags (name TEXT PRIMARY KEY)");
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS twig_bills_listing_period
     ON twig_bills(product_id, billing_period_key)
     WHERE kind = 'listing' AND billing_period_key != ''`,
  );
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS twig_bills_quote_event
     ON twig_bills(event_key)
     WHERE kind = 'quote' AND event_key != ''`,
  );
  migrateListingCycles(database, new Date().toISOString());
  ensurePaymentLedger(database);
  ensureDigitalStore(database);
  ensureBuyStore(database);
  ensureQuoteFollowup(database);
  database.prepare(`UPDATE twig_bills SET status = 'pending' WHERE kind = 'quote' AND status IN ('accrued', 'recorded', 'due')`).run();
  add("quotes", "documents_json", "documents_json TEXT NOT NULL DEFAULT '[]'");
  add("quotes", "billable", "billable INTEGER NOT NULL DEFAULT 1");
  add("quotes", "request_key", "request_key TEXT NOT NULL DEFAULT ''");
  add("quotes", "fee_reason", "fee_reason TEXT NOT NULL DEFAULT ''");
  add("quotes", "offer_kind", "offer_kind TEXT NOT NULL DEFAULT ''");
  add("quotes", "offer_cents", "offer_cents INTEGER NOT NULL DEFAULT 0");
  add("quotes", "offer_scope", "offer_scope TEXT NOT NULL DEFAULT ''");
  add("quotes", "offer_timeline", "offer_timeline TEXT NOT NULL DEFAULT ''");
  add("quotes", "offer_note", "offer_note TEXT NOT NULL DEFAULT ''");
  add("quotes", "offer_valid_days", "offer_valid_days INTEGER NOT NULL DEFAULT 0");
  add("quotes", "offer_sent_at", "offer_sent_at TEXT");
  database.exec(`UPDATE twig_bills SET status = 'accrued' WHERE kind = 'quote' AND status = 'recorded'`);
  const missingQuoteKeys = database.prepare("SELECT id, email, project_details FROM quotes WHERE request_key = ''").all() as Array<{
    id: string;
    email: string;
    project_details: string;
  }>;
  const setQuoteKey = database.prepare("UPDATE quotes SET request_key = ? WHERE id = ?");
  for (const row of missingQuoteKeys) {
    const key = `${String(row.email ?? "").trim().toLowerCase()}\n${String(row.project_details ?? "").trim().toLowerCase().replace(/\s+/g, " ")}`;
    setQuoteKey.run(key, row.id);
  }
  add("orders", "public_ref", "public_ref TEXT NOT NULL DEFAULT ''");
  add("orders", "seller_id", "seller_id TEXT NOT NULL DEFAULT ''");
  add("orders", "buyer_id", "buyer_id TEXT");
  add("orders", "subtotal", "subtotal INTEGER NOT NULL DEFAULT 0");
  add("orders", "shipping", "shipping INTEGER NOT NULL DEFAULT 0");
  add("orders", "tax", "tax INTEGER NOT NULL DEFAULT 0");
  add("orders", "total", "total INTEGER NOT NULL DEFAULT 0");
  add("orders", "payment_status", "payment_status TEXT NOT NULL DEFAULT 'unpaid'");
  add("orders", "payment_provider", "payment_provider TEXT NOT NULL DEFAULT ''");
  add("orders", "provider_payment_id", "provider_payment_id TEXT NOT NULL DEFAULT ''");
  add("orders", "paid_at", "paid_at TEXT");
  add("orders", "protection_status", "protection_status TEXT NOT NULL DEFAULT 'pending'");
  add("orders", "protection_started_at", "protection_started_at TEXT");
  add("orders", "protection_days", "protection_days INTEGER NOT NULL DEFAULT 21");
  add("orders", "payout_eligible_at", "payout_eligible_at TEXT");
  add("orders", "payout_status", "payout_status TEXT NOT NULL DEFAULT 'none'");
  add("orders", "payout_amount", "payout_amount INTEGER NOT NULL DEFAULT 0");
  add("orders", "provider_transfer_id", "provider_transfer_id TEXT NOT NULL DEFAULT ''");
  add("orders", "payout_created_at", "payout_created_at TEXT");
  add("orders", "payout_completed_at", "payout_completed_at TEXT");
  add("orders", "refund_status", "refund_status TEXT NOT NULL DEFAULT 'none'");
  add("orders", "dispute_status", "dispute_status TEXT NOT NULL DEFAULT 'none'");
  add("page_views", "user_id", "user_id TEXT");
  database.exec("CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_id)");
  database.exec(`
    CREATE TABLE IF NOT EXISTS ledger_entries (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      order_id TEXT,
      seller_id TEXT NOT NULL DEFAULT '',
      buyer_id TEXT,
      account TEXT NOT NULL,
      entry_type TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL,
      owner_kind TEXT NOT NULL,
      owner_id TEXT NOT NULL DEFAULT '',
      available_at TEXT,
      memo TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_ledger_order ON ledger_entries(order_id);
    CREATE INDEX IF NOT EXISTS idx_ledger_seller ON ledger_entries(seller_id, account);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_once
      ON ledger_entries(order_id, account, entry_type)
      WHERE entry_type IN ('PAYMENT', 'STRIPE_FEE', 'TWIGIGI_FEE', 'SELLER_PAYABLE', 'PAYOUT', 'PAYOUT_COMPLETED');
  `);
  add("orders", "payment_flow", "payment_flow TEXT NOT NULL DEFAULT 'seller_direct'");
  backfillOrders(database);
  ensureOrderNumbers(database);
  database.exec(`
    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT
    );
  `);
  database.exec(`
    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL REFERENCES users(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS follows (
      follower_id TEXT NOT NULL REFERENCES users(id),
      seller_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      PRIMARY KEY (follower_id, seller_id)
    );

    CREATE TABLE IF NOT EXISTS likes (
      user_id TEXT NOT NULL REFERENCES users(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS guest_likes (
      visitor_id TEXT NOT NULL,
      product_id TEXT NOT NULL REFERENCES products(id),
      created_at TEXT NOT NULL,
      PRIMARY KEY (visitor_id, product_id)
    );

  `);
  migrateCommerce(database);
  database.prepare(`UPDATE users SET role = 'user' WHERE role NOT IN ('admin', 'user')`).run();
  promoteAdmins(database);
  const paid = database.prepare(`SELECT id, payment_flow FROM orders WHERE payment_status = 'paid' OR status IN ('paid', 'fulfilled')`).all() as Array<{ id: string; payment_flow: string }>;
  for (const row of paid) {
    if (paymentFlowOf(row.payment_flow) === "twigigi_checkout") postPaymentLedger(database, row.id);
  }
  add("users", "suspended", "suspended INTEGER NOT NULL DEFAULT 0");
  add("products", "moderation_status", "moderation_status TEXT NOT NULL DEFAULT ''");
  add("products", "rights_confirmed", "rights_confirmed INTEGER NOT NULL DEFAULT 0");
  add("products", "rights_confirmed_at", "rights_confirmed_at TEXT");
  add("products", "rights_user_id", "rights_user_id TEXT NOT NULL DEFAULT ''");
  add("products", "rights_terms_version", "rights_terms_version TEXT NOT NULL DEFAULT ''");
  add("products", "rights_ip_version", "rights_ip_version TEXT NOT NULL DEFAULT ''");
  add("products", "rights_content_version", "rights_content_version TEXT NOT NULL DEFAULT ''");
  add("products", "file_access", "file_access TEXT NOT NULL DEFAULT ''");
  add("products", "custom_product", "custom_product INTEGER NOT NULL DEFAULT 0");
  add("products", "buyer_upload", "buyer_upload INTEGER NOT NULL DEFAULT 0");
  add("products", "personalization_json", "personalization_json TEXT NOT NULL DEFAULT ''");
  add("orders", "personalization_json", "personalization_json TEXT NOT NULL DEFAULT ''");
  add("users", "publish_restricted", "publish_restricted INTEGER NOT NULL DEFAULT 0");
  add("users", "banned", "banned INTEGER NOT NULL DEFAULT 0");
  add("content_reports", "rights_holder", "rights_holder TEXT NOT NULL DEFAULT ''");
  add("content_reports", "relationship", "relationship TEXT NOT NULL DEFAULT ''");
  database.exec(`
    CREATE TABLE IF NOT EXISTS seller_notices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      product_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      kind TEXT NOT NULL,
      body TEXT NOT NULL,
      deadline TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_seller_notices_user ON seller_notices(user_id, created_at);
    CREATE TABLE IF NOT EXISTS copyright_appeals (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      user_id TEXT NOT NULL,
      product_id TEXT NOT NULL DEFAULT '',
      statement TEXT NOT NULL,
      evidence TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'submitted',
      admin_note TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_copyright_appeals_status ON copyright_appeals(status, created_at);
  `);
  database.exec(`
    CREATE TABLE IF NOT EXISTS legal_acceptances (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      document TEXT NOT NULL,
      version TEXT NOT NULL,
      accepted_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_legal_acceptances_user ON legal_acceptances(user_id, document, version);

    CREATE TABLE IF NOT EXISTS content_reports (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'submitted',
      reporter_user_id TEXT,
      reporter_name TEXT NOT NULL,
      reporter_email TEXT NOT NULL,
      company TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      right_type TEXT NOT NULL DEFAULT '',
      protected_work TEXT NOT NULL DEFAULT '',
      content_url TEXT NOT NULL DEFAULT '',
      product_id TEXT,
      owner_user_id TEXT,
      description TEXT NOT NULL DEFAULT '',
      evidence TEXT NOT NULL DEFAULT '',
      signature TEXT NOT NULL DEFAULT '',
      accurate INTEGER NOT NULL DEFAULT 0,
      policy_version TEXT NOT NULL DEFAULT '',
      admin_note TEXT NOT NULL DEFAULT '',
      rights_holder TEXT NOT NULL DEFAULT '',
      relationship TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_content_reports_status ON content_reports(status, created_at);

    CREATE TABLE IF NOT EXISTS moderation_events (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      action TEXT NOT NULL,
      target_kind TEXT NOT NULL,
      target_id TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      from_status TEXT NOT NULL DEFAULT '',
      to_status TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_moderation_events_target ON moderation_events(target_kind, target_id, created_at);
  `);
}

function backfillOrders(database: DatabaseSync) {
  database.prepare(
    `UPDATE orders SET seller_id = (
       SELECT user_id FROM products WHERE products.id = orders.product_id
     ) WHERE seller_id = ''`,
  ).run();
  database.prepare(
    `UPDATE orders SET buyer_id = (
       SELECT id FROM users WHERE lower(users.email) = lower(orders.email)
     ) WHERE buyer_id IS NULL
       AND EXISTS (SELECT 1 FROM users WHERE lower(users.email) = lower(orders.email))`,
  ).run();
  database.prepare(
    `UPDATE orders
     SET subtotal = amount_cents, total = amount_cents
     WHERE subtotal = 0 AND total = 0 AND amount_cents > 0`,
  ).run();
  const paid = database
    .prepare(
      `SELECT id, created_at, stripe_session_id, payment_flow FROM orders
       WHERE status IN ('paid', 'fulfilled') AND (paid_at IS NULL OR paid_at = '')`,
    )
    .all() as Array<{ id: string; created_at: string; stripe_session_id: string | null; payment_flow: string }>;
  const fillDirect = database.prepare(`UPDATE orders SET payment_status = 'paid', paid_at = ? WHERE id = ?`);
  const fillCheckout = database.prepare(
    `UPDATE orders SET
       payment_status = 'paid',
       payment_provider = CASE WHEN ? != '' THEN 'stripe' ELSE payment_provider END,
       provider_payment_id = CASE WHEN provider_payment_id = '' THEN ? ELSE provider_payment_id END,
       paid_at = ?,
       protection_status = 'active',
       protection_started_at = ?,
       protection_days = ?,
       payout_eligible_at = ?,
       payout_status = CASE WHEN payout_status = 'none' THEN 'held' ELSE payout_status END
     WHERE id = ?`,
  );
  for (const row of paid) {
    const started = row.created_at;
    if (paymentFlowOf(row.payment_flow) !== "twigigi_checkout") {
      fillDirect.run(started, row.id);
      continue;
    }
    const eligible = new Date(new Date(started).getTime() + PROTECTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const sessionId = row.stripe_session_id ?? "";
    fillCheckout.run(sessionId, sessionId, started, started, PROTECTION_DAYS, eligible, row.id);
  }
}

function ensureOrderNumbers(database: DatabaseSync) {
  database.exec(`CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL)`);
  database.prepare(`INSERT INTO counters (name, value) VALUES ('order', 10000) ON CONFLICT(name) DO NOTHING`).run();
  const missing = database.prepare(`SELECT id FROM orders WHERE public_ref = '' ORDER BY created_at ASC`).all() as Array<{ id: string }>;
  const assign = database.prepare(`UPDATE orders SET public_ref = ? WHERE id = ?`);
  for (const row of missing) assign.run(nextOrderRef(database), row.id);
}

function nextOrderRef(database: DatabaseSync) {
  const row = database.prepare(`UPDATE counters SET value = value + 1 WHERE name = 'order' RETURNING value`).get() as { value: number } | undefined;
  return `TW-${row?.value ?? 10001}`;
}

function nextCounter(database: DatabaseSync, name: string, prefix: string) {
  database.exec(`CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL)`);
  database.prepare(`INSERT INTO counters (name, value) VALUES (?, 10000) ON CONFLICT(name) DO NOTHING`).run(name);
  const row = database.prepare(`UPDATE counters SET value = value + 1 WHERE name = ? RETURNING value`).get(name) as { value: number } | undefined;
  return `${prefix}${row?.value ?? 10001}`;
}

function freshId(prefix: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return `${prefix}_${Buffer.from(bytes).toString("base64url")}`;
}

function migrateCommerce(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS interactions (
      id TEXT PRIMARY KEY,
      public_ref TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      source_id TEXT NOT NULL UNIQUE,
      product_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      buyer_id TEXT,
      buyer_email TEXT NOT NULL,
      buyer_confirmed_at TEXT,
      seller_confirmed_at TEXT,
      created_at TEXT NOT NULL
    );
  `);
  const insert = database.prepare(
    `INSERT INTO interactions (
      id, public_ref, kind, source_id, product_id, seller_id, buyer_id, buyer_email, buyer_confirmed_at, seller_confirmed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
  );
  const orders = database.prepare(
    `SELECT id, product_id, seller_id, buyer_id, email, created_at FROM orders
     WHERE seller_id != '' AND NOT EXISTS (SELECT 1 FROM interactions i WHERE i.source_id = orders.id)`,
  ).all() as Row[];
  for (const row of orders) {
    insert.run(freshId("int"), nextCounter(database, "interaction", "IX-"), "order", str(row.id), str(row.product_id), str(row.seller_id), row.buyer_id ? str(row.buyer_id) : null, str(row.email).toLowerCase(), str(row.created_at));
  }
  const quotes = database.prepare(
    `SELECT q.id, q.product_id, p.user_id AS seller_id, q.email, q.created_at,
       (SELECT u.id FROM users u WHERE lower(u.email) = lower(q.email)) AS buyer_id
     FROM quotes q JOIN products p ON p.id = q.product_id
     WHERE NOT EXISTS (SELECT 1 FROM interactions i WHERE i.source_id = q.id)`,
  ).all() as Row[];
  for (const row of quotes) {
    insert.run(freshId("int"), nextCounter(database, "interaction", "IX-"), "quote", str(row.id), str(row.product_id), str(row.seller_id), row.buyer_id ? str(row.buyer_id) : null, str(row.email).toLowerCase(), str(row.created_at));
  }
  const existing = database.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'reviews'`).get() as { name: string } | undefined;
  const columns = existing ? (database.prepare(`PRAGMA table_info(reviews)`).all() as Array<{ name: string }>) : [];
  if (columns.some((column) => column.name === "interaction_id")) return;
  database.exec(`
    CREATE TABLE reviews_next (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      interaction_id TEXT NOT NULL UNIQUE,
      overall INTEGER NOT NULL,
      as_described INTEGER NOT NULL,
      communication INTEGER NOT NULL,
      reliability INTEGER NOT NULL,
      quality INTEGER,
      body TEXT NOT NULL DEFAULT '',
      images_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );
  `);
  if (existing) {
    const old = database.prepare(`SELECT * FROM reviews`).all() as Row[];
    const copy = database.prepare(
      `INSERT INTO reviews_next (
        id, user_id, seller_id, product_id, interaction_id, overall, as_described, communication, reliability, quality, body, images_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, '[]', ?)`,
    );
    for (const row of old) {
      const interaction = database.prepare(`SELECT id, seller_id FROM interactions WHERE source_id = ?`).get(str(row.order_id)) as Row | undefined;
      if (!interaction) continue;
      const score = num(row.rating);
      copy.run(str(row.id), str(row.user_id), str(interaction.seller_id), str(row.product_id), str(interaction.id), score, score, score, score, str(row.body), str(row.created_at));
    }
    database.exec(`DROP TABLE reviews`);
  }
  database.exec(`ALTER TABLE reviews_next RENAME TO reviews`);
}

function migrateListingCycles(database: DatabaseSync, now: string) {
  database.exec("CREATE TABLE IF NOT EXISTS schema_flags (name TEXT PRIMARY KEY)");
  const done = database.prepare("SELECT name FROM schema_flags WHERE name = 'listing_30_day'").get();
  if (done) return;
  database.prepare(
    `UPDATE products
     SET billing_status = 'active', auto_renew = 0, billing_version = 1
     WHERE fee_exempt = 1 AND billing_status = ''`,
  ).run();
  database.prepare(
    `UPDATE products
     SET paid_until = (
       SELECT period_end FROM twig_bills
       WHERE twig_bills.product_id = products.id AND kind = 'listing' AND status = 'paid'
       ORDER BY period_end DESC LIMIT 1
     ),
     billing_currency = (
       SELECT currency FROM twig_bills
       WHERE twig_bills.product_id = products.id AND kind = 'listing' AND status = 'paid'
       ORDER BY period_end DESC LIMIT 1
     )
     WHERE billing_status = ''
       AND EXISTS (
         SELECT 1 FROM twig_bills
         WHERE twig_bills.product_id = products.id AND kind = 'listing' AND status = 'paid'
       )`,
  ).run();
  database.prepare(
    `UPDATE products
     SET billing_status = 'active', auto_renew = 1, next_renewal_at = paid_until, billing_version = 1
     WHERE billing_status = '' AND paid_until != '' AND paid_until > ?`,
  ).run(now);
  database.prepare(
    `UPDATE products
     SET billing_status = 'legacy_review', auto_renew = 0, billing_version = 1
     WHERE billing_status = '' AND status = 'published' AND fee_exempt = 0`,
  ).run();
  database.prepare(
    `UPDATE twig_bills
     SET status = 'void'
     WHERE kind = 'listing' AND status = 'due' AND billing_period_key = ''
       AND product_id IN (SELECT id FROM products WHERE billing_status = 'legacy_review')`,
  ).run();
  database.prepare("INSERT INTO schema_flags (name) VALUES ('listing_30_day')").run();
}

function adminEmails() {
  const emails = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (!emails.includes("ava@twigigi.demo")) emails.push("ava@twigigi.demo");
  if (!emails.includes("chenk@dybridge.com")) emails.push("chenk@dybridge.com");
  return emails;
}

function promoteAdmins(database: DatabaseSync) {
  const emails = adminEmails();
  const update = database.prepare(`UPDATE users SET role = 'admin' WHERE email = ?`);
  for (const email of emails) update.run(email);
  database.prepare(`UPDATE users SET role = 'admin' WHERE username = 'oldhem'`).run();
  const test = database.prepare(`SELECT id FROM users WHERE id = 'usr_test' OR lower(email) = 'test@twigigi.demo' OR username = 'test'`).get();
  if (!test) database.prepare(`INSERT INTO users (id,email,password_hash,username,display_name,role,created_at) VALUES (?,?,?,?,?,'admin',?)`).run('usr_test','test@twigigi.demo',bcrypt.hashSync('test',10),'test','Test',new Date().toISOString());
}

function ledgerId() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return `led_${Buffer.from(bytes).toString("base64url")}`;
}

function appendLedger(database: DatabaseSync, input: { orderId: string; sellerId: string; buyerId: string | null; currency: string; lines: LedgerDraft[] }) {
  if (journalBalances(input.lines) !== 0) throw new Error("Unbalanced ledger");
  const insert = database.prepare(
    `INSERT INTO ledger_entries (
      id, created_at, order_id, seller_id, buyer_id, account, entry_type, amount_cents, currency, owner_kind, owner_id, available_at, memo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const now = new Date().toISOString();
  for (const line of input.lines) {
    insert.run(
      ledgerId(),
      now,
      input.orderId,
      input.sellerId,
      input.buyerId,
      line.account,
      line.entryType,
      line.amountCents,
      input.currency,
      line.ownerKind,
      line.ownerKind === "seller" ? input.sellerId : line.ownerKind === "buyer" ? input.buyerId ?? "" : "",
      line.availableAt,
      line.memo,
    );
  }
}

function postPaymentLedger(database: DatabaseSync, orderId: string) {
  const existing = database.prepare(`SELECT id FROM ledger_entries WHERE order_id = ? AND account = 'processor' AND entry_type = 'PAYMENT' LIMIT 1`).get();
  if (existing) return;
  const order = database.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId) as Row | undefined;
  if (!order || paymentFlowOf(str(order.payment_flow)) !== "twigigi_checkout") return;
  const paid = num(order.total) || num(order.amount_cents);
  if (paid <= 0) return;
  const split = splitPayment(paid);
  const lines = paymentJournal(split, order.payout_eligible_at ? str(order.payout_eligible_at) : null);
  try {
    database.exec("BEGIN");
    appendLedger(database, {
      orderId,
      sellerId: str(order.seller_id),
      buyerId: order.buyer_id ? str(order.buyer_id) : null,
      currency: str(order.currency || "CAD"),
      lines,
    });
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    const message = error instanceof Error ? error.message : "";
    if (!message.includes("UNIQUE")) throw error;
  }
}

const db = globalForDb.twigigiDb ?? openDatabase();
globalForDb.twigigiDb = db;

// Serialize first-boot migrations + demo seeds across processes. Next build
// collects page data in parallel workers, each importing this module; on a
// fresh DB they otherwise race (database is locked / duplicate column /
// duplicate seed rows). Lock file in the data dir; stale after 120s.
const dbInitLockPath = path.join(process.cwd(), "data", ".init.lock");
let dbInitLockHeld = false;
{
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    try {
      const fd = fs.openSync(dbInitLockPath, "wx");
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      dbInitLockHeld = true;
      break;
    } catch {
      try {
        if (Date.now() - fs.statSync(dbInitLockPath).mtimeMs > 120_000) {
          fs.unlinkSync(dbInitLockPath);
          continue;
        }
      } catch { /* lock vanished; retry */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}
ensureColumns(db);

function str(value: unknown) {
  return String(value ?? "");
}

function num(value: unknown) {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableNum(value: unknown) {
  if (value == null || value === "") return null;
  return num(value);
}

function one(sql: string, ...params: Array<string | number | null>) {
  return db.prepare(sql).get(...params) as Row | undefined;
}

function many(sql: string, ...params: Array<string | number | null>) {
  return db.prepare(sql).all(...params) as Row[];
}

function readCustomImages(raw: string) {
  try {
    const parsed = JSON.parse(raw || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && /^\/uploads\/[a-zA-Z0-9._-]+$/.test(item));
  } catch {
    return [];
  }
}

function parseStoredMethods(raw: string) {
  try {
    const parsed = JSON.parse(raw || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item !== "zelle");
  } catch {
    return [];
  }
}

function billingStatus(value: unknown): Product["billingStatus"] {
  const status = str(value);
  if (status === "active" || status === "grace" || status === "paused" || status === "canceled" || status === "legacy_review") return status;
  return "";
}

function mapProduct(row: Row): Product {
  let images: string[] = [];
  try {
    const parsed = JSON.parse(str(row.images_json));
    if (Array.isArray(parsed)) images = parsed.filter((item) => typeof item === "string");
  } catch {
    images = [];
  }
  const cta: Cta = row.cta === "buy" || row.cta === "contact" || row.cta === "file" ? row.cta : "quote";
  const options = readStoredOptions(str(row.options_json));
  const priceCents = nullableNum(row.price_cents);
  return {
    id: str(row.id),
    draftKey: str(row.draft_key),
    userId: str(row.user_id),
    slug: str(row.slug),
    title: str(row.title),
    brand: str(row.brand),
    categoryKind: row.category_kind === "service" ? "service" : row.category_kind === "product" ? "product" : "",
    categoryGroup: str(row.category_group),
    category: str(row.category),
    description: str(row.description),
    priceCents,
    salePriceCents: nullableNum(row.sale_price_cents),
    quotePriceMode: quotePriceMode(row.quote_price_mode),
    quotePriceMaxCents: nullableNum(row.quote_price_max_cents),
    quotePriceUnit: quotePriceUnit(row.quote_price_unit),
    quotePriceUnitCustom: str(row.quote_price_unit_custom),
    currency: saleCurrency({ cta, location: str(row.location) }),
    location: str(row.location),
    videoUrl: row.video_url ? str(row.video_url) : null,
    pickupEnabled: num(row.pickup_enabled) === 1,
    pickupNote: str(row.pickup_note),
    pickupTime: str(row.pickup_time),
    pickupLeadHours: pickupLeadHours(row.pickup_lead_hours),
    paymentBufferHours: paymentBufferHours(row.payment_buffer_hours),
    pickupDepositCents: readPickupDeposit(row.pickup_deposit_cents),
    allowCardDeposit: row.allow_card_deposit == null ? true : num(row.allow_card_deposit) === 1,
    deliveryEnabled: num(row.delivery_enabled) === 1,
    deliveryRadiusKm: nullableNum(row.delivery_radius_km),
    deliveryFeeCents: nullableNum(row.delivery_fee_cents),
    shippingEnabled: num(row.shipping_enabled) === 1,
    shippingFeeCents: nullableNum(row.shipping_fee_cents),
    freeShippingOverCents: nullableNum(row.free_shipping_over_cents),
    shippingNote: str(row.shipping_note),
    onsiteEnabled: num(row.onsite_enabled) === 1,
    remoteEnabled: num(row.remote_enabled) === 1,
    atLocationEnabled: num(row.at_location_enabled) === 1,
    cta,
    contactEmail: str(row.contact_email),
    contactPhone: str(row.contact_phone),
    status: row.status === "published" ? "published" : row.status === "deactivated" ? "deactivated" : "draft",
    images,
    quantityAvailable: row.quantity_available == null || row.quantity_available === "" ? null : num(row.quantity_available),
    buttonLabel: str(row.button_label) || "Buy now",
    hasOptions: num(row.has_options) === 1,
    samePrice: row.same_price == null ? true : num(row.same_price) === 1,
    options,
    variants: readStoredVariants(str(row.variants_json), options, priceCents ?? 0),
    requireName: row.require_name == null ? true : num(row.require_name) === 1,
    requireEmail: true,
    requirePhone: row.require_phone == null ? true : num(row.require_phone) === 1,
    quoteForm: parseQuoteForm(str(row.quote_form_json)),
    paymentMethods: parseStoredMethods(str(row.payment_methods)),
    cardPaymentUrl: str(row.card_payment_url),
    interacEmail: str(row.interac_email),
    interacQuestion: str(row.interac_question),
    interacPassword: str(row.interac_password),
    venmoUsername: str(row.venmo_username),
    paypalMe: str(row.paypal_me),
    paypalEmail: str(row.paypal_email),
    zelleMode: row.zelle_mode === "email" ? "email" : "phone",
    zelleContact: str(row.zelle_contact),
    sellerContactMode: row.seller_contact_mode === "phone" ? "phone" : "email",
    sellerContact: str(row.seller_contact),
    fileLinks: readStoredFileLinks(str(row.file_links)),
    filePassword: str(row.file_password),
    customProduct: num(row.custom_product) === 1,
    buyerUpload: num(row.custom_product) === 1 && num(row.buyer_upload) === 1,
    personalization: readPersonalization(str(row.personalization_json), num(row.custom_product) === 1 && num(row.buyer_upload) === 1),
    viewCount: num(row.view_count),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
    deactivatesAt: row.deactivates_at ? str(row.deactivates_at) : null,
    deactivatedAt: row.deactivated_at ? str(row.deactivated_at) : null,
    billingStartedAt: row.billing_started_at ? str(row.billing_started_at) : null,
    billingAnchorDay: num(row.billing_anchor_day) === 28 ? 28 : num(row.billing_anchor_day) === 15 ? 15 : 0,
    paidUntil: row.paid_until ? str(row.paid_until) : null,
    nextRenewalAt: row.next_renewal_at ? str(row.next_renewal_at) : null,
    autoRenew: row.auto_renew == null ? true : num(row.auto_renew) === 1,
    graceUntil: row.grace_until ? str(row.grace_until) : null,
    billingStatus: billingStatus(row.billing_status),
    billingCurrency: str(row.billing_currency),
    // Resolved active flag: an expired timed exemption reads as not exempt everywhere.
    feeExempt: feeExemptActive(num(row.fee_exempt) === 1, str(row.fee_exempt_until)),
    feeExemptUntil: str(row.fee_exempt_until),
    addons: parseAddons(str(row.addons_json)),
    titleEs: str(row.title_es),
    descriptionEs: str(row.description_es),
    buttonLabelEs: str(row.button_label_es),
    pickupNoteEs: str(row.pickup_note_es),
    quoteFeeExempt: feeExemptActive(num(row.quote_fee_exempt) === 1, str(row.fee_exempt_until)),
    demo: num(row.demo) === 1,
    moderationStatus: str(row.moderation_status) === "restricted" ? "restricted" : "",
    rightsConfirmed: num(row.rights_confirmed) === 1,
    rightsConfirmedAt: row.rights_confirmed_at ? str(row.rights_confirmed_at) : null,
    rightsUserId: str(row.rights_user_id),
    rightsTermsVersion: str(row.rights_terms_version),
    rightsIpVersion: str(row.rights_ip_version),
    rightsContentVersion: str(row.rights_content_version),
    fileAccess: str(row.file_access) === "restricted" ? "restricted" : "",
  };
}

export function settleDeactivations(now = new Date().toISOString()) {
  db.prepare(
    `UPDATE products
     SET status = 'deactivated',
         deactivated_at = CASE WHEN deactivated_at IS NULL OR deactivated_at = '' THEN deactivates_at ELSE deactivated_at END,
         updated_at = ?
     WHERE status = 'published'
       AND deactivates_at IS NOT NULL
       AND deactivates_at != ''
       AND deactivates_at <= ?`,
  ).run(now, now);
  db.prepare(
    `UPDATE products
     SET deactivated_at = updated_at
     WHERE status = 'deactivated' AND (deactivated_at IS NULL OR deactivated_at = '')`,
  ).run();
  const expired = many(
    `SELECT id, deactivated_at FROM products
     WHERE status = 'deactivated' AND deactivated_at IS NOT NULL AND deactivated_at != ''`,
  );
  const nowTime = Date.parse(now);
  for (const row of expired) {
    const due = Date.parse(addDays(str(row.deactivated_at), DEACTIVATION_GRACE_DAYS));
    if (Number.isFinite(due) && due <= nowTime) eraseProduct(str(row.id));
  }
}

function clearProductRows(id: string) {
  db.prepare("DELETE FROM favorites WHERE product_id = ?").run(id);
  db.prepare("DELETE FROM likes WHERE product_id = ?").run(id);
  db.prepare("DELETE FROM guest_likes WHERE product_id = ?").run(id);
  db.prepare("DELETE FROM reviews WHERE product_id = ?").run(id);
  db.prepare("DELETE FROM page_views WHERE product_id = ?").run(id);
  db.prepare("DELETE FROM quotes WHERE product_id = ?").run(id);
  db.prepare("DELETE FROM messages WHERE product_id = ?").run(id);
}

function removeProductRow(id: string, userId?: string) {
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    const result = userId
      ? db.prepare("DELETE FROM products WHERE id = ? AND user_id = ?").run(id, userId)
      : db.prepare("DELETE FROM products WHERE id = ?").run(id);
    return result.changes > 0;
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

function eraseProduct(id: string) {
  clearProductRows(id);
  removeProductRow(id);
}

function mapPublic(row: Row): PublicProduct {
  return { ...mapProduct(row), draftKey: "", paypalEmail: "", username: str(row.username), publicId: str(row.public_id), displayName: str(row.display_name) };
}

function mapUser(row: Row): User {
  const role: UserRole = row.role === "admin" ? "admin" : "user";
  return {
    id: str(row.id),
    email: str(row.email),
    username: str(row.username),
    publicId: str(row.public_id),
    displayName: str(row.display_name),
    role,
    createdAt: str(row.created_at),
    billingMethod: row.billing_method === "card" || row.billing_method === "paypal" || row.billing_method === "stripe" ? row.billing_method : "",
    billingReady: num(row.billing_ready) === 1,
    billingAutoPay: num(row.billing_auto_pay) === 1,
    stripeCustomerId: str(row.stripe_customer_id),
    paypalBillingId: str(row.paypal_billing_id),
    billingConsentAt: str(row.billing_consent_at),
    billingConsentVersion: str(row.billing_consent_version),
    billingAuthStatus: str(row.billing_auth_status),
    billingPmId: str(row.billing_pm_id),
    billingCardBrand: str(row.billing_card_brand),
    billingCardLast4: str(row.billing_card_last4),
    payoutInterac: str(row.payout_interac),
    payoutVenmo: str(row.payout_venmo),
    payoutZelle: str(row.payout_zelle),
    payoutPaypalMe: str(row.payout_paypal_me),
    payoutPaypalEmail: str(row.payout_paypal_email),
    stripeAccountId: str(row.stripe_account_id),
    stripeChargesEnabled: num(row.stripe_charges_enabled) === 1,
    autoConfirmOrders: num(row.auto_confirm_orders) === 1,
    suspended: num(row.suspended) === 1,
    banned: num(row.banned) === 1,
    publishRestricted: num(row.publish_restricted) === 1,
    bio: str(row.bio),
    hub: parseHub(str(row.hub_json)),
  };
}

const ORDER_SELECT = `
  SELECT o.*,
    COALESCE(p.title, 'Removed Twig') AS product_title,
    COALESCE(p.slug, '') AS product_slug,
    COALESCE(p.location, '') AS product_location,
    u.username,
    u.public_id,
    u.display_name
  FROM orders o
  JOIN users u ON u.id = o.seller_id
  LEFT JOIN products p ON p.id = o.product_id
`;

function mapOrder(row: Row): OrderRecord {
  const fulfillment: Fulfillment =
    row.fulfillment === "delivery" || row.fulfillment === "shipping" || row.fulfillment === "digital" ? row.fulfillment : "pickup";
  const status: OrderStatus =
    row.status === "paid" || row.status === "fulfilled" || row.status === "canceled" ? row.status : "unpaid";
  const paymentStatus: PaymentStatus = row.payment_status === "paid" ? "paid" : row.payment_status === "verifying" ? "verifying" : "unpaid";
  const protectionStatus: ProtectionStatus = row.protection_status === "active" ? "active" : "pending";
  const payoutStatus: PayoutStatus =
    row.payout_status === "held" || row.payout_status === "processing" || row.payout_status === "paid" ? row.payout_status : "none";
  return {
    id: str(row.id),
    publicRef: str(row.public_ref),
    productId: str(row.product_id),
    sellerId: str(row.seller_id),
    buyerId: row.buyer_id ? str(row.buyer_id) : null,
    productSlug: str(row.product_slug),
    productTitle: str(row.product_title),
    productLocation: str(row.product_location),
    username: str(row.username),
    publicId: str(row.public_id),
    displayName: str(row.display_name),
    buyerName: str(row.buyer_name),
    email: str(row.email),
    phone: str(row.phone),
    quantity: num(row.quantity),
    fulfillment,
    address: str(row.address),
    buyerPayment: str(row.buyer_payment),
    depositCents: readPickupDeposit(row.deposit_cents),
    depositMethod: str(row.deposit_method),
    depositStatus: row.deposit_status === "paid" ? "paid" : row.deposit_status === "verifying" ? "verifying" : readPickupDeposit(row.deposit_cents) > 0 ? "unpaid" : "",
    pickupWindow: str(row.pickup_window),
    pickupConfirmedAt: row.pickup_confirmed_at ? str(row.pickup_confirmed_at) : null,
    pickupProposedBy: row.pickup_proposed_by === "seller" || row.pickup_proposed_by === "buyer" ? row.pickup_proposed_by : "",
    pickupOptions: parsePickupOptions(str(row.pickup_options)),
    pickupMessages: parsePickupMessages(str(row.pickup_messages)),
    pickupPlace: str(row.pickup_place),
    deliveryNote: str(row.delivery_note),
    buyerNote: str(row.buyer_note),
    paypalMe: str(row.paypal_me),
    venmoUsername: str(row.venmo_username),
    amountCents: num(row.amount_cents),
    subtotalCents: num(row.subtotal),
    shippingCents: num(row.shipping),
    taxCents: num(row.tax),
    totalCents: num(row.total),
    currency: str(row.currency),
    variantLabel: str(row.variant_label),
    status,
    paymentStatus,
    paymentFlow: paymentFlowOf(str(row.payment_flow)),
    paymentProvider: str(row.payment_provider),
    providerPaymentId: str(row.provider_payment_id),
    paidAt: row.paid_at ? str(row.paid_at) : null,
    protectionStatus,
    protectionStartedAt: row.protection_started_at ? str(row.protection_started_at) : null,
    protectionDays: num(row.protection_days) || PROTECTION_DAYS,
    payoutEligibleAt: row.payout_eligible_at ? str(row.payout_eligible_at) : null,
    payoutStatus,
    payoutAmountCents: num(row.payout_amount),
    providerTransferId: str(row.provider_transfer_id),
    payoutCreatedAt: row.payout_created_at ? str(row.payout_created_at) : null,
    payoutCompletedAt: row.payout_completed_at ? str(row.payout_completed_at) : null,
    refundStatus: str(row.refund_status) || "none",
    disputeStatus: str(row.dispute_status) || "none",
    stripeSessionId: row.stripe_session_id ? str(row.stripe_session_id) : null,
    stripeAccountId: str(row.stripe_account_id),
    src: str(row.src),
    fileLinks: readStoredFileLinks(str(row.file_links)),
    filePassword: str(row.file_password),
    customImages: readCustomImages(str(row.custom_images)),
    personalization: readSnapshot(str(row.personalization_json)),
    fileSentAt: row.file_sent_at ? str(row.file_sent_at) : null,
    fileIssue: str(row.file_issue),
    lines: parseOrderLines(str(row.lines_json)),
    addons: parseOrderAddons(str(row.addons_json)),
    reviewState: row.review_state === "accepted" || row.review_state === "changes" || row.review_state === "declined" ? row.review_state : "requested",
    proposalNote: str(row.proposal_note),
    proposalCents: num(row.proposal_cents),
    fulfillmentState: row.fulfillment_state === "ready" || row.fulfillment_state === "sent" || row.fulfillment_state === "handed" ? row.fulfillment_state : "",
    readyAt: row.ready_at ? str(row.ready_at) : null,
    buyerReceivedAt: row.buyer_received_at ? str(row.buyer_received_at) : null,
    interacQuestion: str(row.interac_question),
    interacPassword: str(row.interac_password),
    shipCarrier: str(row.ship_carrier),
    shipTracking: str(row.ship_tracking),
    platformFeeBps: num(row.platform_fee_bps),
    platformFeeCents: num(row.platform_fee_cents),
    platformFeeCollected: num(row.platform_fee_collected) === 1,
    createdAt: str(row.created_at),
  };
}

function parseOrderLines(raw: string): OrderLine[] {
  try {
    const value = JSON.parse(raw || "[]") as unknown;
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const productId = str(row.productId);
      const title = str(row.title);
      if (!productId || !title) return [];
      return [{
        productId,
        title,
        slug: str(row.slug),
        variantLabel: str(row.variantLabel),
        quantity: num(row.quantity),
        unitCents: num(row.unitCents),
        subtotalCents: num(row.subtotalCents),
      }];
    });
  } catch {
    return [];
  }
}

function mapQuote(row: Row): QuoteRecord {
  const status = row.status === "contacted" || row.status === "closed" ? row.status : "new";
  return {
    id: str(row.id),
    productId: str(row.product_id),
    productSlug: str(row.product_slug),
    productTitle: str(row.product_title),
    username: str(row.username),
    publicId: str(row.public_id),
    name: str(row.name),
    email: str(row.email),
    phone: str(row.phone),
    message: str(row.message),
    quantity: num(row.quantity),
    projectDetails: str(row.project_details),
    documents: parseQuoteDocuments(str(row.documents_json)),
    status,
    src: str(row.src),
    createdAt: str(row.created_at),
    billable: num(row.billable) !== 0,
    feeReason: str(row.fee_reason),
    offerKind: row.offer_kind === "estimate" || row.offer_kind === "fixed" ? row.offer_kind : "",
    offerCents: num(row.offer_cents),
    offerScope: str(row.offer_scope),
    offerNote: str(row.offer_note),
    offerTimeline: str(row.offer_timeline),
    offerValidDays: num(row.offer_valid_days),
    offerSentAt: row.offer_sent_at ? str(row.offer_sent_at) : null,
  };
}

function parseQuoteDocuments(raw: string) {
  let parsed: unknown = [];
  try {
    parsed = JSON.parse(raw || "[]");
  } catch {
    parsed = [];
  }
  if (!Array.isArray(parsed)) return [];
  const documents: { path: string; name: string }[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const filePath = typeof record.path === "string" ? record.path : "";
    const name = typeof record.name === "string" ? record.name.trim().slice(0, 80) : "";
    if (!/^\/uploads\/[a-zA-Z0-9._-]+$/.test(filePath)) continue;
    documents.push({ path: filePath, name: name || "file" });
    if (documents.length === 4) break;
  }
  return documents;
}

function mapMessage(row: Row): MessageRecord {
  const status = row.status === "read" || row.status === "closed" ? row.status : "new";
  return {
    id: str(row.id),
    productId: str(row.product_id),
    productSlug: str(row.product_slug),
    productTitle: str(row.product_title),
    username: str(row.username),
    publicId: str(row.public_id),
    name: str(row.name),
    email: str(row.email),
    phone: str(row.phone),
    message: str(row.message),
    status,
    src: str(row.src),
    createdAt: str(row.created_at),
  };
}

export function findUserById(id: string) {
  const row = one("SELECT * FROM users WHERE id = ?", id);
  return row ? mapUser(row) : null;
}

export function findUserByEmail(email: string) {
  const row = one("SELECT * FROM users WHERE email = ?", email.toLowerCase());
  if (!row) return null;
  return { ...mapUser(row), passwordHash: str(row.password_hash) };
}

export function findUserByUsername(username: string) {
  const key = username.toLowerCase();
  const row = one(
    `SELECT id FROM users WHERE lower(username) = ? OR lower(public_id) = ?
     UNION SELECT user_id AS id FROM username_aliases WHERE lower(alias) = ? LIMIT 1`,
    key, key, key,
  );
  return row ? str(row.id) : null;
}

export function allocatePublicId() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = `u${randomBytes(6).toString("hex")}`;
    if (!RESERVED_USERNAMES.has(id) && !findUserByUsername(id)) return id;
  }
  throw new Error("Could not assign a user ID.");
}

export function resolveSellerRoute(segment: string) {
  const key = segment.toLowerCase();
  const byName = one("SELECT username, public_id FROM users WHERE lower(username) = ?", key);
  if (byName) {
    const username = str(byName.username);
    return { username, publicId: str(byName.public_id), redirect: segment !== username };
  }
  const byId = one("SELECT username, public_id FROM users WHERE lower(public_id) = ?", key);
  if (byId) return { username: str(byId.username), publicId: str(byId.public_id), redirect: true };
  const byAlias = one(
    `SELECT u.username, u.public_id FROM username_aliases a JOIN users u ON u.id = a.user_id
     WHERE lower(a.alias) = ?`,
    key,
  );
  if (byAlias) return { username: str(byAlias.username), publicId: str(byAlias.public_id), redirect: true };
  return null;
}

export function createUser(input: {
  id: string;
  email: string;
  passwordHash: string;
  username: string;
  publicId: string;
  displayName: string;
}) {
  const role = adminEmails().includes(input.email.toLowerCase()) ? "admin" : "user";
  db.prepare(
    "INSERT INTO users (id, email, password_hash, username, public_id, display_name, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(input.id, input.email.toLowerCase(), input.passwordHash, input.username, input.publicId, input.displayName, role, new Date().toISOString());
}

export function updateUsername(id: string, username: string) {
  const current = one("SELECT username FROM users WHERE id = ?", id);
  const previous = current ? str(current.username).toLowerCase() : "";
  const next = username.toLowerCase();
  if (previous === next) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    // Reclaiming one of your own old names: the alias row goes away.
    db.prepare("DELETE FROM username_aliases WHERE lower(alias) = ? AND user_id = ?").run(next, id);
    if (previous) {
      db.prepare(
        "INSERT OR REPLACE INTO username_aliases (alias, user_id, created_at) VALUES (?, ?, ?)",
      ).run(previous, id, new Date().toISOString());
    }
    db.prepare("UPDATE users SET username = ? WHERE id = ?").run(next, id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function userHasTwigs(userId: string) {
  return Boolean(one("SELECT 1 AS n FROM products WHERE user_id = ? LIMIT 1", userId));
}

export function listUsers() {
  return many(
    `SELECT u.*,
      (SELECT COUNT(*) FROM products p WHERE p.user_id = u.id) AS product_count,
      (SELECT COUNT(*) FROM orders o WHERE o.buyer_id = u.id) AS order_count
     FROM users u
     ORDER BY u.created_at ASC`,
  ).map((row) => ({ ...mapUser(row), productCount: num(row.product_count), orderCount: num(row.order_count) }));
}

export function updateUserRole(id: string, role: UserRole) {
  db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
}

export function setUserSuspended(id: string, suspended: boolean) {
  db.prepare("UPDATE users SET suspended = ? WHERE id = ?").run(suspended ? 1 : 0, id);
}

export function deleteUserAccount(userId: string) {
  const person = one("SELECT id, username, public_id FROM users WHERE id = ?", userId);
  if (!person) return null;
  const slugs = many("SELECT slug FROM products WHERE user_id = ?", userId).map((row) => str(row.slug));
  const owned = "SELECT id FROM products WHERE user_id = ?";
  const has = (table: string) => Boolean(one("SELECT 1 AS n FROM sqlite_master WHERE type = 'table' AND name = ?", table));
  const run = (table: string, sql: string, params: string[]) => {
    if (!has(table)) return;
    db.prepare(sql).run(...params);
  };
  db.exec("BEGIN IMMEDIATE");
  try {
    run("quote_followups", `DELETE FROM quote_followups WHERE user_id = ? OR quote_id IN (SELECT id FROM quotes WHERE product_id IN (${owned}))`, [userId, userId]);
    run("quote_followup_fees", `DELETE FROM quote_followup_fees WHERE user_id = ? OR product_id IN (${owned})`, [userId, userId]);
    run("quote_twig_settings", `DELETE FROM quote_twig_settings WHERE product_id IN (${owned})`, [userId]);
    run("favorites", `DELETE FROM favorites WHERE user_id = ? OR product_id IN (${owned})`, [userId, userId]);
    run("likes", `DELETE FROM likes WHERE user_id = ? OR product_id IN (${owned})`, [userId, userId]);
    run("guest_likes", `DELETE FROM guest_likes WHERE product_id IN (${owned})`, [userId]);
    run("follows", "DELETE FROM follows WHERE follower_id = ? OR seller_id = ?", [userId, userId]);
    run("reviews", `DELETE FROM reviews WHERE user_id = ? OR seller_id = ? OR product_id IN (${owned})`, [userId, userId, userId]);
    run("page_views", `DELETE FROM page_views WHERE user_id = ? OR product_id IN (${owned})`, [userId, userId]);
    run("payment_link_events", `DELETE FROM payment_link_events WHERE user_id = ? OR product_id IN (${owned})`, [userId, userId]);
    run("messages", `DELETE FROM messages WHERE product_id IN (${owned})`, [userId]);
    run("ledger_entries", "UPDATE ledger_entries SET buyer_id = NULL WHERE buyer_id = ? AND seller_id != ?", [userId, userId]);
    run("ledger_entries", `DELETE FROM ledger_entries WHERE seller_id = ? OR order_id IN (SELECT id FROM orders WHERE seller_id = ? OR product_id IN (${owned}))`, [userId, userId, userId]);
    run("interactions", "UPDATE interactions SET buyer_id = NULL WHERE buyer_id = ? AND seller_id != ?", [userId, userId]);
    run("interactions", `DELETE FROM interactions WHERE seller_id = ? OR product_id IN (${owned})`, [userId, userId]);
    run("orders", "UPDATE orders SET buyer_id = NULL WHERE buyer_id = ? AND seller_id != ?", [userId, userId]);
    run("orders", `DELETE FROM orders WHERE seller_id = ? OR product_id IN (${owned})`, [userId, userId]);
    run("quotes", `DELETE FROM quotes WHERE product_id IN (${owned})`, [userId]);
    run("twig_bills", `DELETE FROM twig_bills WHERE user_id = ? OR product_id IN (${owned})`, [userId, userId]);
    run("seller_notices", "DELETE FROM seller_notices WHERE user_id = ?", [userId]);
    run("copyright_appeals", "DELETE FROM copyright_appeals WHERE user_id = ?", [userId]);
    run("legal_acceptances", "DELETE FROM legal_acceptances WHERE user_id = ?", [userId]);
    run("password_resets", "DELETE FROM password_resets WHERE user_id = ?", [userId]);
    run("billing_notices", "DELETE FROM billing_notices WHERE user_id = ?", [userId]);
    run("fee_collections", "DELETE FROM fee_collections WHERE user_id = ?", [userId]);
    run("provider_payments", "DELETE FROM provider_payments WHERE user_id = ?", [userId]);
    run("buy_subscriptions", "DELETE FROM buy_subscriptions WHERE user_id = ?", [userId]);
    run("digital_subscriptions", "DELETE FROM digital_subscriptions WHERE user_id = ?", [userId]);
    run("content_reports", `DELETE FROM content_reports WHERE product_id IN (${owned})`, [userId]);
    run("content_reports", "UPDATE content_reports SET reporter_user_id = NULL WHERE reporter_user_id = ?", [userId]);
    run("content_reports", "UPDATE content_reports SET owner_user_id = NULL WHERE owner_user_id = ?", [userId]);
    db.prepare("UPDATE products SET rights_user_id = '' WHERE rights_user_id = ? AND user_id != ?").run(userId, userId);
    run("username_aliases", "DELETE FROM username_aliases WHERE user_id = ?", [userId]);
    db.prepare("DELETE FROM products WHERE user_id = ?").run(userId);
    const removed = db.prepare("DELETE FROM users WHERE id = ?").run(userId);
    if (removed.changes < 1) throw new Error("account was not removed");
    db.exec("COMMIT");
    return { username: str(person.username), publicId: str(person.public_id), slugs };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function setProductModeration(id: string, status: "" | "restricted") {
  db.prepare("UPDATE products SET moderation_status = ?, updated_at = ? WHERE id = ?").run(status, new Date().toISOString(), id);
}

export function confirmListingRights(id: string, userId: string, termsVersion: string, ipVersion: string) {
  db.prepare(
    `UPDATE products
     SET rights_confirmed = 1, rights_confirmed_at = ?, rights_user_id = ?, rights_terms_version = ?, rights_ip_version = ?
     WHERE id = ?`,
  ).run(new Date().toISOString(), userId, termsVersion, ipVersion, id);
}

export function confirmDigitalRights(id: string, userId: string, termsVersion: string, policyVersion: string, contentVersion: string) {
  db.prepare(
    `UPDATE products
     SET rights_confirmed = 1, rights_confirmed_at = ?, rights_user_id = ?, rights_terms_version = ?, rights_ip_version = ?, rights_content_version = ?
     WHERE id = ?`,
  ).run(new Date().toISOString(), userId, termsVersion, policyVersion, contentVersion, id);
}

export function setProductFileAccess(id: string, access: "" | "restricted") {
  db.prepare("UPDATE products SET file_access = ?, updated_at = ? WHERE id = ?").run(access, new Date().toISOString(), id);
}

export function setUserPublishRestricted(id: string, restricted: boolean) {
  db.prepare("UPDATE users SET publish_restricted = ? WHERE id = ?").run(restricted ? 1 : 0, id);
}

export function setUserBanned(id: string, banned: boolean) {
  db.prepare("UPDATE users SET banned = ?, suspended = CASE WHEN ? = 1 THEN 1 ELSE suspended END WHERE id = ?").run(banned ? 1 : 0, banned ? 1 : 0, id);
  if (!banned) db.prepare("UPDATE users SET suspended = 0 WHERE id = ? AND banned = 0").run(id);
}

export function insertSellerNotice(input: { userId: string; productId?: string; kind: string; body: string; deadline?: string }) {
  db.prepare(
    `INSERT INTO seller_notices (id, user_id, product_id, created_at, kind, body, deadline)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(`ntc_${randomBytes(9).toString("base64url")}`, input.userId, input.productId ?? "", new Date().toISOString(), input.kind, input.body, input.deadline ?? "");
}

export function listSellerNotices(userId: string) {
  return many("SELECT * FROM seller_notices WHERE user_id = ? ORDER BY created_at DESC LIMIT 8", userId).map((row) => ({
    id: str(row.id),
    productId: str(row.product_id),
    createdAt: str(row.created_at),
    kind: str(row.kind),
    body: str(row.body),
    deadline: str(row.deadline),
  }));
}

export function insertCopyrightAppeal(input: { userId: string; productId: string; statement: string; evidence: string }) {
  const id = `apl_${randomBytes(9).toString("base64url")}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO copyright_appeals (id, created_at, updated_at, user_id, product_id, statement, evidence, status, admin_note)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'submitted', '')`,
  ).run(id, now, now, input.userId, input.productId, input.statement, input.evidence);
  return id;
}

export function listCopyrightAppeals() {
  return many(
    `SELECT a.*, COALESCE(u.display_name, '') AS seller_name, COALESCE(u.email, '') AS seller_email, COALESCE(p.title, '') AS product_title
     FROM copyright_appeals a
     LEFT JOIN users u ON u.id = a.user_id
     LEFT JOIN products p ON p.id = a.product_id
     ORDER BY a.created_at DESC`,
  ).map(mapAppeal);
}

export function getCopyrightAppeal(id: string) {
  const row = one(
    `SELECT a.*, COALESCE(u.display_name, '') AS seller_name, COALESCE(u.email, '') AS seller_email, COALESCE(p.title, '') AS product_title
     FROM copyright_appeals a
     LEFT JOIN users u ON u.id = a.user_id
     LEFT JOIN products p ON p.id = a.product_id
     WHERE a.id = ?`,
    id,
  );
  return row ? mapAppeal(row) : null;
}

function mapAppeal(row: Row) {
  return {
    id: str(row.id),
    createdAt: str(row.created_at),
    userId: str(row.user_id),
    productId: str(row.product_id),
    statement: str(row.statement),
    evidence: str(row.evidence),
    status: str(row.status),
    adminNote: str(row.admin_note),
    sellerName: str(row.seller_name),
    sellerEmail: str(row.seller_email),
    productTitle: str(row.product_title),
  };
}

export function updateCopyrightAppeal(id: string, status: string, adminNote: string) {
  db.prepare("UPDATE copyright_appeals SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?").run(status, adminNote, new Date().toISOString(), id);
}

export function recordLegalAcceptance(userId: string, document: string, version: string) {
  const id = `acc_${randomBytes(9).toString("base64url")}`;
  db.prepare("INSERT INTO legal_acceptances (id, user_id, document, version, accepted_at) VALUES (?, ?, ?, ?, ?)").run(
    id,
    userId,
    document,
    version,
    new Date().toISOString(),
  );
}

export type ContentReportInput = {
  kind: "listing" | "ip";
  reporterUserId: string | null;
  reporterName: string;
  reporterEmail: string;
  company: string;
  reason: string;
  rightType: string;
  protectedWork: string;
  contentUrl: string;
  productId: string | null;
  ownerUserId: string | null;
  description: string;
  evidence: string;
  signature: string;
  policyVersion: string;
  rightsHolder?: string;
  relationship?: string;
};

export function findListingByPath(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let pathname = trimmed;
  try {
    pathname = new URL(trimmed, "https://twigigi.com").pathname;
  } catch {
    pathname = trimmed;
  }
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] === "legal" || parts.length < 2) return null;
  const seller = parts[0].toLowerCase();
  const slug = parts[1].toLowerCase();
  const row = one(
    `SELECT p.id, p.user_id, p.title, p.slug, u.username, u.display_name, u.email
     FROM products p JOIN users u ON u.id = p.user_id
     WHERE lower(p.slug) = ? AND (lower(u.public_id) = ? OR lower(u.username) = ?)`,
    slug,
    seller,
    seller,
  );
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    title: str(row.title),
    slug: str(row.slug),
    username: str(row.username),
    displayName: str(row.display_name),
    email: str(row.email),
  };
}

export function insertContentReport(input: ContentReportInput) {
  const id = `rpt_${randomBytes(9).toString("base64url")}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO content_reports (
      id, created_at, updated_at, kind, status, reporter_user_id, reporter_name, reporter_email, company,
      reason, right_type, protected_work, content_url, product_id, owner_user_id, description, evidence,
      signature, accurate, policy_version, admin_note, rights_holder, relationship
    ) VALUES (?, ?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, '', ?, ?)`,
  ).run(
    id,
    now,
    now,
    input.kind,
    input.reporterUserId,
    input.reporterName,
    input.reporterEmail,
    input.company,
    input.reason,
    input.rightType,
    input.protectedWork,
    input.contentUrl,
    input.productId,
    input.ownerUserId,
    input.description,
    input.evidence,
    input.signature,
    input.policyVersion,
    input.rightsHolder ?? "",
    input.relationship ?? "",
  );
  return id;
}

export type ContentReport = {
  id: string;
  createdAt: string;
  updatedAt: string;
  kind: "listing" | "ip";
  status: string;
  reporterUserId: string | null;
  reporterName: string;
  reporterEmail: string;
  company: string;
  reason: string;
  rightType: string;
  protectedWork: string;
  contentUrl: string;
  productId: string | null;
  ownerUserId: string | null;
  description: string;
  evidence: string;
  signature: string;
  policyVersion: string;
  adminNote: string;
  rightsHolder: string;
  relationship: string;
  productTitle: string;
  productSlug: string;
  ownerName: string;
  ownerEmail: string;
  username: string;
  moderationStatus: string;
};

function mapReport(row: Row): ContentReport {
  return {
    id: str(row.id),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
    kind: row.kind === "ip" ? "ip" : "listing",
    status: str(row.status),
    reporterUserId: row.reporter_user_id ? str(row.reporter_user_id) : null,
    reporterName: str(row.reporter_name),
    reporterEmail: str(row.reporter_email),
    company: str(row.company),
    reason: str(row.reason),
    rightType: str(row.right_type),
    protectedWork: str(row.protected_work),
    contentUrl: str(row.content_url),
    productId: row.product_id ? str(row.product_id) : null,
    ownerUserId: row.owner_user_id ? str(row.owner_user_id) : null,
    description: str(row.description),
    evidence: str(row.evidence),
    signature: str(row.signature),
    policyVersion: str(row.policy_version),
    adminNote: str(row.admin_note),
    rightsHolder: str(row.rights_holder),
    relationship: str(row.relationship),
    productTitle: str(row.product_title),
    productSlug: str(row.product_slug),
    ownerName: str(row.owner_name),
    ownerEmail: str(row.owner_email),
    username: str(row.owner_username),
    moderationStatus: str(row.moderation_status),
  };
}

const REPORT_SELECT = `
  SELECT r.*,
    COALESCE(p.title, '') AS product_title,
    COALESCE(p.slug, '') AS product_slug,
    COALESCE(owner.display_name, '') AS owner_name,
    COALESCE(owner.email, '') AS owner_email,
    COALESCE(owner.username, '') AS owner_username,
    COALESCE(p.moderation_status, '') AS moderation_status
  FROM content_reports r
  LEFT JOIN products p ON p.id = r.product_id
  LEFT JOIN users owner ON owner.id = r.owner_user_id
`;

export function listContentReports(status = "") {
  const rows = status
    ? many(`${REPORT_SELECT} WHERE r.status = ? ORDER BY r.created_at DESC`, status)
    : many(`${REPORT_SELECT} ORDER BY r.created_at DESC`);
  return rows.map(mapReport);
}

export function getContentReport(id: string) {
  const row = one(`${REPORT_SELECT} WHERE r.id = ?`, id);
  return row ? mapReport(row) : null;
}

export function updateContentReport(id: string, patch: { status?: string; adminNote?: string }) {
  const current = one("SELECT status, admin_note FROM content_reports WHERE id = ?", id);
  if (!current) return null;
  const status = patch.status ?? str(current.status);
  const note = patch.adminNote ?? str(current.admin_note);
  db.prepare("UPDATE content_reports SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?").run(status, note, new Date().toISOString(), id);
  return { fromStatus: str(current.status), status, note };
}

export function insertModerationEvent(input: {
  actorId: string;
  action: string;
  targetKind: string;
  targetId: string;
  note?: string;
  fromStatus?: string;
  toStatus?: string;
}) {
  db.prepare(
    `INSERT INTO moderation_events (id, created_at, actor_id, action, target_kind, target_id, note, from_status, to_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `mod_${randomBytes(9).toString("base64url")}`,
    new Date().toISOString(),
    input.actorId,
    input.action,
    input.targetKind,
    input.targetId,
    input.note ?? "",
    input.fromStatus ?? "",
    input.toStatus ?? "",
  );
}

export function listModerationEvents(targetKind: string, targetId: string) {
  return many(
    `SELECT e.*, u.display_name
     FROM moderation_events e LEFT JOIN users u ON u.id = e.actor_id
     WHERE e.target_kind = ? AND e.target_id = ?
     ORDER BY e.created_at ASC`,
    targetKind,
    targetId,
  ).map((row) => ({
    id: str(row.id),
    createdAt: str(row.created_at),
    actorId: str(row.actor_id),
    actorName: str(row.display_name),
    action: str(row.action),
    note: str(row.note),
    fromStatus: str(row.from_status),
    toStatus: str(row.to_status),
  }));
}

export function updatePassword(userId: string, passwordHash: string) {
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, userId);
}

export function replacePasswordReset(id: string, userId: string, tokenHash: string, expiresAt: string) {
  db.prepare("DELETE FROM password_resets WHERE user_id = ?").run(userId);
  db.prepare("INSERT INTO password_resets (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)").run(id, userId, tokenHash, expiresAt);
}

export function takePasswordReset(tokenHash: string) {
  const row = one("SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?", tokenHash);
  if (!row || row.used_at) return null;
  if (Date.parse(str(row.expires_at)) <= Date.now()) return null;
  db.prepare("UPDATE password_resets SET used_at = ? WHERE id = ?").run(new Date().toISOString(), str(row.id));
  return str(row.user_id);
}

export function claimBuyerOrders(userId: string, email: string) {
  const normalized = email.toLowerCase();
  db.prepare("UPDATE orders SET buyer_id = ? WHERE buyer_id IS NULL AND lower(email) = ?").run(userId, normalized);
  db.prepare("UPDATE interactions SET buyer_id = ? WHERE buyer_id IS NULL AND lower(buyer_email) = ?").run(userId, normalized);
}

export function getProductById(id: string) {
  settleDeactivations();
  const row = one("SELECT * FROM products WHERE id = ?", id);
  return row ? mapProduct(row) : null;
}

export function getPublishedProduct(username: string, slug: string) {
  const row = one(
    `SELECT p.*, u.username, u.public_id, u.display_name
     FROM products p JOIN users u ON u.id = p.user_id
     WHERE (lower(u.username) = ? OR lower(u.public_id) = ?) AND p.slug = ? AND p.status = 'published'`,
    username.toLowerCase(),
    username.toLowerCase(),
    slug,
  );
  return row ? mapPublic(row) : null;
}

export function getSellerWithProducts(username: string): PublicSeller | null {
  const user = one("SELECT id, username, public_id, display_name, role FROM users WHERE lower(username) = ? OR lower(public_id) = ?", username.toLowerCase(), username.toLowerCase());
  if (!user) return null;
  const products = many(
    `SELECT p.*, u.username, u.public_id, u.display_name
     FROM products p JOIN users u ON u.id = p.user_id
     WHERE p.user_id = ? AND p.status = 'published'
     ORDER BY p.updated_at DESC`,
    str(user.id),
  ).map(mapPublic);
  const rating = sellerReviewSummary(str(user.id));
  return { username: str(user.username), publicId: str(user.public_id), displayName: str(user.display_name), products, ratingAverage: rating.average, ratingCount: rating.count };
}

export function listPublishedMatching(filter: { kind?: string; category?: string; subcategory?: string; query?: string }) {
  settleDeactivations();
  const where = ["p.status = 'published'"];
  const params: Array<string | number | null> = [];
  if (filter.kind === "product" || filter.kind === "service") {
    where.push("p.category_kind = ?");
    params.push(filter.kind);
  }
  if (filter.category) {
    where.push("p.category_group = ?");
    params.push(filter.category);
  }
  if (filter.subcategory) {
    where.push("p.category = ?");
    params.push(filter.subcategory);
  }
  const query = filter.query?.trim().slice(0, 80).replace(/[%_]/g, "") ?? "";
  if (query) {
    where.push("(p.title LIKE ? OR p.description LIKE ? OR p.brand LIKE ?)");
    const like = `%${query}%`;
    params.push(like, like, like);
  }
  return many(
    `SELECT p.*, u.username, u.public_id, u.display_name
     FROM products p JOIN users u ON u.id = p.user_id
     WHERE ${where.join(" AND ")}
     ORDER BY p.updated_at DESC`,
    ...params,
  ).map(mapPublic);
}

export function listPublishedParams() {
  return many(
    `SELECT u.username AS username, p.slug AS product, p.cta AS cta
     FROM products p JOIN users u ON u.id = p.user_id
     WHERE p.status = 'published'`,
  ).map((row) => ({
    username: str(row.username),
    product: str(row.product),
    cta: (row.cta === "buy" || row.cta === "contact" ? row.cta : "quote") as Cta,
  }));
}

export function listPublishedDemos() {
  return many(
    `SELECT p.*, u.username, u.public_id, u.display_name
     FROM products p JOIN users u ON u.id = p.user_id
     WHERE p.status = 'published' AND p.demo = 1
     ORDER BY lower(u.username), p.slug`,
  ).map(mapPublic);
}

export function slugTaken(userId: string, slug: string, exceptId?: string) {
  const row = exceptId
    ? one("SELECT id FROM products WHERE user_id = ? AND slug = ? AND id != ?", userId, slug, exceptId)
    : one("SELECT id FROM products WHERE user_id = ? AND slug = ?", userId, slug);
  return Boolean(row);
}

export function uniqueSlug(userId: string, base: string, exceptId?: string) {
  // "feedback" and "cart" are seller-level routes under /[username]/.
  const root = !base || base === "feedback" || base === "cart" ? `${base || "item"}-page` : base;
  let slug = root;
  let n = 2;
  while (slugTaken(userId, slug, exceptId)) {
    slug = `${root}-${n}`;
    n += 1;
  }
  return slug;
}

function duplicateTitle(title: string) {
  const suffix = " (copy)";
  const stripped = title.replace(/ \(copy(?: \d+)?\)$/, "").trim();
  return `${stripped.slice(0, 80 - suffix.length).trimEnd()}${suffix}`;
}

export function duplicateProduct(sourceId: string, id: string) {
  const product = getProductById(sourceId);
  if (!product) return null;
  const title = duplicateTitle(product.title);
  const slug = uniqueSlug(product.userId, slugify(title));
  insertProduct(id, product.userId, { ...product, title, slug, status: "draft" });
  db.prepare("UPDATE products SET draft_key = ? WHERE id = ?").run(randomUUID(), id);
  if (product.currency && product.currency !== "CAD") {
    db.prepare("UPDATE products SET currency = ? WHERE id = ?").run(product.currency, id);
  }
  if (product.cta === "quote") {
    const settings = readQuoteTwigSettings(sourceId);
    if (settings) {
      writeQuoteTwigSettings({
        productId: id,
        businessName: settings.businessName,
        businessBio: settings.businessBio,
        businessLogo: settings.businessLogo,
        caseImages: settings.caseImages,
        profileSkipped: settings.profileSkipped,
        visitEnabled: settings.visitEnabled,
        offerEnabled: settings.offerEnabled,
        invoiceEnabled: settings.invoiceEnabled,
      });
    }
  }
  return { id, userId: product.userId, slug, title };
}

export function getDraftByKey(userId: string, draftKey: string) {
  if (!draftKey) return null;
  const row = one(
    "SELECT id FROM products WHERE user_id = ? AND draft_key = ? AND status = 'draft' LIMIT 1",
    userId,
    draftKey,
  );
  if (!row) return null;
  return getProductById(str(row.id));
}

export function getRecentDraftByTitle(userId: string, cta: string, title: string, withinMs = 120_000) {
  const trimmed = title.trim();
  if (trimmed.length < 2) return null;
  const row = one(
    `SELECT id, updated_at FROM products
     WHERE user_id = ? AND cta = ? AND status = 'draft' AND lower(trim(title)) = lower(trim(?))
     ORDER BY updated_at DESC LIMIT 1`,
    userId,
    cta,
    trimmed,
  );
  if (!row) return null;
  const age = Date.now() - Date.parse(str(row.updated_at));
  if (!Number.isFinite(age) || age > withinMs) return null;
  return getProductById(str(row.id));
}

function collapseDraftCopies(userId: string) {
  const rows = many(
    `SELECT id, cta, title, draft_key, updated_at FROM products
     WHERE user_id = ? AND status = 'draft'
     ORDER BY updated_at DESC, id DESC`,
    userId,
  );
  const kept = new Map<string, { id: string; draftKey: string }>();
  const extras: string[] = [];
  for (const row of rows) {
    const identity = `${str(row.cta)}\n${str(row.title).trim().toLowerCase()}`;
    const key = str(row.draft_key);
    const previous = kept.get(identity);
    if (!previous) {
      kept.set(identity, { id: str(row.id), draftKey: key });
      continue;
    }
    const sameSave = key === "" || key === previous.draftKey;
    if (sameSave && !productHasActivity(str(row.id))) extras.push(str(row.id));
  }
  for (const id of extras) {
    clearProductRows(id);
    removeProductRow(id, userId);
  }
}

export function claimDraftKey(id: string, userId: string, draftKey: string, onConflict: "keep" | "drop-new") {
  if (!draftKey) return id;
  try {
    db.prepare("UPDATE products SET draft_key = ? WHERE id = ? AND user_id = ? AND draft_key = ''").run(draftKey, id, userId);
    return id;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!/UNIQUE/i.test(message)) throw error;
    if (onConflict === "keep") return id;
    deleteProduct(id, userId);
    const winner = getDraftByKey(userId, draftKey);
    if (!winner) throw error;
    return winner.id;
  }
}

function writeQuotePrice(id: string, userId: string | null, input: ProductInput) {
  const quote = input.cta === "quote";
  const mode = quote ? input.quotePriceMode : "";
  const max = quote && input.quotePriceMode === "range" ? input.quotePriceMaxCents : null;
  const unit = quote && input.quotePriceMode !== "custom" ? input.quotePriceUnit : "";
  const custom = quote && input.quotePriceMode !== "custom" && input.quotePriceUnit === "custom" ? input.quotePriceUnitCustom : "";
  if (userId) {
    db.prepare(
      `UPDATE products SET quote_price_mode = ?, quote_price_max_cents = ?, quote_price_unit = ?, quote_price_unit_custom = ? WHERE id = ? AND user_id = ?`,
    ).run(mode, max, unit, custom, id, userId);
    return;
  }
  db.prepare(
    `UPDATE products SET quote_price_mode = ?, quote_price_max_cents = ?, quote_price_unit = ?, quote_price_unit_custom = ? WHERE id = ?`,
  ).run(mode, max, unit, custom, id);
}

export function insertProduct(id: string, userId: string, input: ProductInput) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO products (
      id, user_id, slug, title, brand, description, price_cents, currency, location, video_url,
      pickup_enabled, pickup_note, pickup_time, delivery_enabled, delivery_radius_km, delivery_fee_cents,
      shipping_enabled, shipping_fee_cents, free_shipping_over_cents, shipping_note, onsite_enabled, remote_enabled, at_location_enabled,
      quote_form_json, cta, contact_email, contact_phone,
      status, images_json, view_count, created_at, updated_at,
      quantity_available, button_label, has_options, same_price, options_json, variants_json,
      require_name, require_email, require_phone, payment_methods, card_payment_url, interac_email,
      interac_question, interac_password,
      venmo_username, paypal_me, zelle_mode, zelle_contact, seller_contact_mode, seller_contact,
      category_kind, category_group, category, file_links, file_password
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    userId,
    input.slug,
    input.title,
    input.brand,
    input.description,
    input.priceCents,
    saleCurrency(input),
    input.location,
    input.videoUrl,
    input.pickupEnabled ? 1 : 0,
    input.pickupNote,
    input.pickupTime,
    input.deliveryEnabled ? 1 : 0,
    input.deliveryRadiusKm,
    input.deliveryFeeCents,
    input.shippingEnabled ? 1 : 0,
    input.shippingFeeCents,
    input.freeShippingOverCents,
    input.shippingNote,
    input.onsiteEnabled ? 1 : 0,
    input.remoteEnabled ? 1 : 0,
    input.atLocationEnabled ? 1 : 0,
    input.quoteForm ? JSON.stringify(input.quoteForm) : "",
    input.cta,
    input.contactEmail,
    input.contactPhone,
    input.status,
    JSON.stringify(input.images),
    now,
    now,
    input.quantityAvailable,
    input.buttonLabel || "Buy now",
    input.hasOptions ? 1 : 0,
    input.samePrice ? 1 : 0,
    JSON.stringify(input.options),
    JSON.stringify(input.variants),
    input.requireName ? 1 : 0,
    1,
    input.requirePhone ? 1 : 0,
    JSON.stringify(input.paymentMethods),
    input.cardPaymentUrl,
    input.interacEmail,
    input.interacQuestion,
    input.interacPassword,
    input.venmoUsername,
    input.paypalMe,
    input.zelleMode,
    input.zelleContact,
    input.sellerContactMode,
    input.sellerContact,
    input.categoryKind,
    input.categoryGroup,
    input.category,
    JSON.stringify(input.fileLinks),
    input.filePassword,
  );
  db.prepare("UPDATE products SET sale_price_cents = ? WHERE id = ?").run(input.salePriceCents, id);
  db.prepare("UPDATE products SET paypal_email = ? WHERE id = ?").run(input.paypalEmail || "", id);
  db.prepare("UPDATE products SET custom_product = ?, buyer_upload = ?, personalization_json = ? WHERE id = ?").run(
    input.customProduct ? 1 : 0,
    input.customProduct && input.buyerUpload ? 1 : 0,
    JSON.stringify(input.personalization),
    id,
  );
  db.prepare("UPDATE products SET auto_renew = 0 WHERE id = ?").run(id);
  const sellerGrant = one("SELECT fee_exempt_until FROM users WHERE id = ?", userId);
  const grantUntil = str(sellerGrant?.fee_exempt_until);
  if (grantUntil && feeExemptActive(true, grantUntil)) {
    db.prepare("UPDATE products SET fee_exempt = 1, quote_fee_exempt = 1, fee_exempt_until = ? WHERE id = ?")
      .run(grantUntil.startsWith("9999") ? "" : grantUntil, id);
  }
  writeQuotePrice(id, null, input);
  writePickupLead(id, null, input.pickupLeadHours);
  writePaymentBuffer(id, null, input.paymentBufferHours);
  writeAddonsI18n(id, null, input);
  writePickupDeposit(id, null, input.pickupDepositCents);
  writeAllowCardDeposit(id, null, input.allowCardDeposit);
}

export function updateProduct(id: string, userId: string, input: ProductInput) {
  const result = db
    .prepare(
      `UPDATE products SET
        slug = ?, title = ?, brand = ?, description = ?, price_cents = ?, sale_price_cents = ?, currency = ?, location = ?, video_url = ?,
        pickup_enabled = ?, pickup_note = ?, pickup_time = ?, delivery_enabled = ?, delivery_radius_km = ?, delivery_fee_cents = ?,
        shipping_enabled = ?, shipping_fee_cents = ?, free_shipping_over_cents = ?, shipping_note = ?,
        onsite_enabled = ?, remote_enabled = ?, at_location_enabled = ?, quote_form_json = ?,
        cta = ?, contact_email = ?, contact_phone = ?,
        status = ?, images_json = ?, updated_at = ?,
        quantity_available = ?, button_label = ?, has_options = ?, same_price = ?,
        options_json = ?, variants_json = ?, require_name = ?, require_email = ?, require_phone = ?,
        payment_methods = ?, card_payment_url = ?, interac_email = ?,
        interac_question = ?, interac_password = ?,
        venmo_username = ?, paypal_me = ?, zelle_mode = ?, zelle_contact = ?, seller_contact_mode = ?, seller_contact = ?,
        category_kind = ?, category_group = ?, category = ?,
        file_links = ?, file_password = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(
      input.slug,
      input.title,
      input.brand,
      input.description,
      input.priceCents,
      input.salePriceCents,
      saleCurrency(input),
      input.location,
      input.videoUrl,
      input.pickupEnabled ? 1 : 0,
      input.pickupNote,
      input.pickupTime,
      input.deliveryEnabled ? 1 : 0,
      input.deliveryRadiusKm,
      input.deliveryFeeCents,
      input.shippingEnabled ? 1 : 0,
      input.shippingFeeCents,
      input.freeShippingOverCents,
      input.shippingNote,
      input.onsiteEnabled ? 1 : 0,
      input.remoteEnabled ? 1 : 0,
      input.atLocationEnabled ? 1 : 0,
      input.quoteForm ? JSON.stringify(input.quoteForm) : "",
      input.cta,
      input.contactEmail,
      input.contactPhone,
      input.status,
      JSON.stringify(input.images),
      new Date().toISOString(),
      input.quantityAvailable,
      input.buttonLabel || "Buy now",
      input.hasOptions ? 1 : 0,
      input.samePrice ? 1 : 0,
      JSON.stringify(input.options),
      JSON.stringify(input.variants),
      input.requireName ? 1 : 0,
      1,
      input.requirePhone ? 1 : 0,
      JSON.stringify(input.paymentMethods),
      input.cardPaymentUrl,
      input.interacEmail,
      input.interacQuestion,
      input.interacPassword,
      input.venmoUsername,
      input.paypalMe,
      input.zelleMode,
      input.zelleContact,
      input.sellerContactMode,
      input.sellerContact,
      input.categoryKind,
      input.categoryGroup,
      input.category,
      JSON.stringify(input.fileLinks),
      input.filePassword,
      id,
      userId,
    );
  if (result.changes > 0) {
    db.prepare("UPDATE products SET paypal_email = ? WHERE id = ? AND user_id = ?").run(input.paypalEmail || "", id, userId);
    db.prepare("UPDATE products SET custom_product = ?, buyer_upload = ?, personalization_json = ? WHERE id = ? AND user_id = ?").run(
      input.customProduct ? 1 : 0,
      input.customProduct && input.buyerUpload ? 1 : 0,
      JSON.stringify(input.personalization),
      id,
      userId,
    );
    writeQuotePrice(id, userId, input);
    writePickupLead(id, userId, input.pickupLeadHours);
    writePaymentBuffer(id, userId, input.paymentBufferHours);
    writeAddonsI18n(id, userId, input);
    writePickupDeposit(id, userId, input.pickupDepositCents);
    writeAllowCardDeposit(id, userId, input.allowCardDeposit);
  }
  return result.changes > 0;
}

function writeAddonsI18n(id: string, userId: string | null, input: ProductInput) {
  const values = [JSON.stringify(normalizeAddons(input.addons ?? [])), (input.titleEs ?? "").trim().slice(0, 160),
    (input.descriptionEs ?? "").trim().slice(0, 5000), (input.buttonLabelEs ?? "").trim().slice(0, 60),
    (input.pickupNoteEs ?? "").trim().slice(0, 1000)];
  if (userId) {
    db.prepare("UPDATE products SET addons_json = ?, title_es = ?, description_es = ?, button_label_es = ?, pickup_note_es = ? WHERE id = ? AND user_id = ?").run(...values, id, userId);
  } else {
    db.prepare("UPDATE products SET addons_json = ?, title_es = ?, description_es = ?, button_label_es = ?, pickup_note_es = ? WHERE id = ?").run(...values, id);
  }
}

function writePaymentBuffer(id: string, userId: string | null, hours: number) {
  const buffer = paymentBufferHours(hours);
  if (userId) {
    db.prepare("UPDATE products SET payment_buffer_hours = ? WHERE id = ? AND user_id = ?").run(buffer, id, userId);
    return;
  }
  db.prepare("UPDATE products SET payment_buffer_hours = ? WHERE id = ?").run(buffer, id);
}

function writePickupLead(id: string, userId: string | null, hours: number) {
  const lead = pickupLeadHours(hours);
  if (userId) {
    db.prepare("UPDATE products SET pickup_lead_hours = ? WHERE id = ? AND user_id = ?").run(lead, id, userId);
    return;
  }
  db.prepare("UPDATE products SET pickup_lead_hours = ? WHERE id = ?").run(lead, id);
}

function writeAllowCardDeposit(id: string, userId: string | null, allow: boolean) {
  if (userId) {
    db.prepare("UPDATE products SET allow_card_deposit = ? WHERE id = ? AND user_id = ?").run(allow ? 1 : 0, id, userId);
    return;
  }
  db.prepare("UPDATE products SET allow_card_deposit = ? WHERE id = ?").run(allow ? 1 : 0, id);
}

function writePickupDeposit(id: string, userId: string | null, cents: number) {
  const deposit = readPickupDeposit(cents);
  if (userId) {
    db.prepare("UPDATE products SET pickup_deposit_cents = ? WHERE id = ? AND user_id = ?").run(deposit, id, userId);
    return;
  }
  db.prepare("UPDATE products SET pickup_deposit_cents = ? WHERE id = ?").run(deposit, id);
}

export function setDeactivatesAt(id: string, userId: string, at: string | null) {
  const result = db
    .prepare(
      `UPDATE products SET deactivates_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND status = 'published'`,
    )
    .run(at, new Date().toISOString(), id, userId);
  return result.changes > 0;
}

export function clearDeactivatesAt(id: string, userId: string) {
  db.prepare("UPDATE products SET deactivates_at = NULL WHERE id = ? AND user_id = ?").run(id, userId);
}

export function clearDeactivatedAt(id: string, userId: string) {
  db.prepare("UPDATE products SET deactivated_at = NULL WHERE id = ? AND user_id = ?").run(id, userId);
}

export function resumePublished(id: string, userId: string) {
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE products
     SET status = 'published', deactivates_at = NULL, deactivated_at = NULL, updated_at = ?
     WHERE id = ? AND user_id = ? AND status = 'deactivated'`,
  ).run(now, id, userId);
}

export function reactivateProduct(id: string, userId: string) {
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE products
     SET status = 'published', deactivates_at = NULL, deactivated_at = NULL, billing_started_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ? AND status = 'deactivated'`,
  ).run(now, now, id, userId);
}

export function deactivateNow(id: string, userId: string) {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `UPDATE products
       SET status = 'deactivated', deactivated_at = ?, deactivates_at = NULL, updated_at = ?
       WHERE id = ? AND user_id = ? AND status = 'published'`,
    )
    .run(now, now, id, userId);
  return result.changes > 0;
}

export function publishDraft(id: string, userId: string) {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `UPDATE products
       SET status = 'published', deactivates_at = NULL, deactivated_at = NULL, billing_started_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND status = 'draft'`,
    )
    .run(now, now, id, userId);
  return result.changes > 0;
}

export function setBillingStarted(id: string, userId: string) {
  db.prepare("UPDATE products SET billing_started_at = ? WHERE id = ? AND user_id = ?").run(new Date().toISOString(), id, userId);
}

export function setListingFeeExempt(id: string, exempt: boolean) {
  db.prepare("UPDATE products SET fee_exempt = ?, updated_at = ? WHERE id = ?").run(exempt ? 1 : 0, new Date().toISOString(), id);
  voidWaivedOpenFees(id);
}

export function setQuoteFeeExempt(id: string, exempt: boolean) {
  db.prepare("UPDATE products SET quote_fee_exempt = ?, updated_at = ? WHERE id = ?").run(exempt ? 1 : 0, new Date().toISOString(), id);
  voidWaivedOpenFees(id);
}

export function voidWaivedOpenFees(productId = "") {
  const scope = productId ? " AND product_id = ?" : "";
  const params = productId ? [productId] : [];
  db.prepare(
    `UPDATE twig_bills
     SET status = 'void'
     WHERE status IN ('pending', 'accrued', 'due', 'recorded')
       AND kind = 'listing'${scope}
       AND product_id IN (SELECT id FROM products WHERE fee_exempt = 1 AND (fee_exempt_until = '' OR fee_exempt_until > ?))`,
  ).run(...params, new Date().toISOString());
  db.prepare(
    `UPDATE twig_bills
     SET status = 'void'
     WHERE status IN ('pending', 'accrued', 'due', 'recorded')
       AND kind = 'quote'${scope}
       AND product_id IN (SELECT id FROM products WHERE quote_fee_exempt = 1 AND (fee_exempt_until = '' OR fee_exempt_until > ?))`,
  ).run(...params, new Date().toISOString());
}


export function grantFeeExemptionMonths(sellerId: string, months: number, now = new Date()) {
  const until = months > 0 ? addMonthsIso(now, months) : "";
  db.prepare("UPDATE users SET fee_exempt_until = ? WHERE id = ?").run(until || "9999-12-31T00:00:00.000Z", sellerId);
  const result = db.prepare(
    "UPDATE products SET fee_exempt = 1, quote_fee_exempt = 1, fee_exempt_until = ?, updated_at = ? WHERE user_id = ?",
  ).run(until, now.toISOString(), sellerId);
  voidWaivedOpenFees();
  return { until, listings: Number(result.changes) };
}
export function productFeeExemptActive(product: Pick<Product, "feeExempt" | "feeExemptUntil">, now = new Date()) {
  return feeExemptActive(product.feeExempt, product.feeExemptUntil, now);
}
export function saveHubSettings(userId: string, hub: HubSettings) {
  db.prepare("UPDATE users SET hub_json = ? WHERE id = ?").run(JSON.stringify(normalizeHub(hub)), userId);
}
export type FeedbackRecord = {
  id: string; sellerId: string; name: string; email: string; eventDate: string; eventType: string;
  rating: number; loved: string; improve: string; recommend: string; photos: string[];
  signupEmail: string; createdAt: string;
};
export function insertFeedback(input: Omit<FeedbackRecord, "id" | "createdAt">) {
  const id = `fb_${randomUUID()}`;
  db.prepare(`INSERT INTO seller_feedback (id, seller_id, name, email, event_date, event_type, rating, loved, improve, recommend, photos_json, signup_email, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, input.sellerId, input.name, input.email, input.eventDate, input.eventType, input.rating,
    input.loved, input.improve, input.recommend, JSON.stringify(input.photos), input.signupEmail, new Date().toISOString());
  return id;
}
export function listFeedback(sellerId: string): FeedbackRecord[] {
  return many("SELECT * FROM seller_feedback WHERE seller_id = ? ORDER BY created_at DESC LIMIT 200", sellerId).map((row) => {
    let photos: string[] = [];
    try { const v = JSON.parse(str(row.photos_json)); if (Array.isArray(v)) photos = v.filter((x) => typeof x === "string"); } catch { photos = []; }
    return { id: str(row.id), sellerId: str(row.seller_id), name: str(row.name), email: str(row.email),
      eventDate: str(row.event_date), eventType: str(row.event_type), rating: num(row.rating),
      loved: str(row.loved), improve: str(row.improve), recommend: str(row.recommend), photos,
      signupEmail: str(row.signup_email), createdAt: str(row.created_at) };
  });
}
export function listEmailSignups(sellerId: string) {
  return many("SELECT signup_email, name, created_at FROM seller_feedback WHERE seller_id = ? AND signup_email != '' ORDER BY created_at DESC", sellerId)
    .map((row) => ({ email: str(row.signup_email), name: str(row.name), createdAt: str(row.created_at) }));
}

export function setBillingMethod(userId: string, method: string) {
  const result = db.prepare("UPDATE users SET billing_method = ? WHERE id = ?").run(method, userId);
  return Number(result.changes);
}

export function rememberStripeCustomer(userId: string, customerId: string) {
  db.prepare("UPDATE users SET stripe_customer_id = ? WHERE id = ?").run(customerId, userId);
}

export function setBillingAuthorization(userId: string, input: { method: "card" | "paypal"; ready: boolean; stripeCustomerId?: string; paypalBillingId?: string }) {
  db.prepare(
    `UPDATE users
     SET billing_method = ?, billing_ready = ?, stripe_customer_id = COALESCE(?, stripe_customer_id), paypal_billing_id = COALESCE(?, paypal_billing_id)
     WHERE id = ?`,
  ).run(input.method, input.ready ? 1 : 0, input.stripeCustomerId ?? null, input.paypalBillingId ?? null, userId);
}

export function recordBillingConsent(userId: string, version: string, now = new Date().toISOString()) {
  if (version !== BILLING_CONSENT_VERSION) return false;
  db.prepare(
    `UPDATE users
     SET billing_consent_version = ?, billing_consent_at = ?,
         billing_auth_status = CASE WHEN billing_auth_status = 'authorized' THEN billing_auth_status ELSE 'pending' END
     WHERE id = ?`,
  ).run(version, now, userId);
  return true;
}

export function saveCardAuthorization(userId: string, input: { customerId: string; paymentMethodId: string; brand: string; last4: string; consentVersion: string }) {
  if (input.consentVersion !== BILLING_CONSENT_VERSION || !input.paymentMethodId.startsWith("pm_") || !input.customerId.startsWith("cus_")) return false;
  const current = one("SELECT billing_consent_version FROM users WHERE id = ?", userId);
  if (str(current?.billing_consent_version) !== input.consentVersion) return false;
  const brand = input.brand.replace(/[^a-z0-9 ]/gi, "").slice(0, 20);
  const last4 = /^\d{4}$/.test(input.last4) ? input.last4 : "";
  db.prepare(
    `UPDATE users
     SET billing_method = 'card', billing_ready = 1, stripe_customer_id = ?, billing_pm_id = ?,
         billing_card_brand = ?, billing_card_last4 = ?, billing_auth_status = 'authorized',
         billing_auto_pay = 1
     WHERE id = ?`,
  ).run(input.customerId, input.paymentMethodId, brand, last4, userId);
  return true;
}

export function markCardActionRequired(userId: string, customerId: string) {
  db.prepare(
    `UPDATE users SET billing_ready = 0, billing_auth_status = 'action_required', stripe_customer_id = COALESCE(NULLIF(?, ''), stripe_customer_id) WHERE id = ?`,
  ).run(customerId, userId);
}

export function revokeCardAuthorization(userId: string) {
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE users SET billing_ready = 0, billing_auth_status = 'revoked' WHERE id = ?`,
  ).run(userId);
  db.prepare(
    `UPDATE products SET auto_renew = 0, updated_at = ? WHERE user_id = ? AND billing_status != 'legacy_review'`,
  ).run(now, userId);
}

export function setBillingAutoPay(userId: string, enabled: boolean) {
  db.prepare("UPDATE users SET billing_auto_pay = ? WHERE id = ?").run(enabled ? 1 : 0, userId);
}

export function resumeCardAuthorization(userId: string) {
  const row = one(
    "SELECT billing_pm_id, billing_consent_version, stripe_customer_id FROM users WHERE id = ?",
    userId,
  );
  if (!row) return false;
  if (str(row.billing_pm_id).startsWith("pm_") && str(row.billing_consent_version) === BILLING_CONSENT_VERSION && str(row.stripe_customer_id).startsWith("cus_")) {
    db.prepare(`UPDATE users SET billing_method = 'card', billing_ready = 1, billing_auth_status = 'authorized', billing_consent_at = ? WHERE id = ?`).run(new Date().toISOString(), userId);
    return true;
  }
  return false;
}

export function listBillingListings(userId: string) {
  return many(
    "SELECT id, title, cta, location, status, fee_exempt, fee_exempt_until, paid_until, next_renewal_at, grace_until, billing_status, auto_renew, billing_anchor_day, billing_currency FROM products WHERE user_id = ? AND status IN ('published', 'deactivated')",
    userId,
  ).map((row) => ({
    id: str(row.id),
    title: str(row.title),
    status: str(row.status),
    cta: str(row.cta),
    location: str(row.location),
    feeExempt: num(row.fee_exempt) === 1,
    feeExemptUntil: str(row.fee_exempt_until),
    paidUntil: str(row.paid_until),
    nextRenewalAt: str(row.next_renewal_at),
    graceUntil: str(row.grace_until),
    billingStatus: billingStatus(row.billing_status),
    autoRenew: num(row.auto_renew) === 1,
    anchorDay: num(row.billing_anchor_day),
    billingCurrency: str(row.billing_currency),
  }));
}

export function quotePeriodCounts(userId: string, since: string) {
  return many(
    `SELECT COALESCE(p.location, '') AS location, q.billable AS billable, COUNT(*) AS n
     FROM quotes q JOIN products p ON p.id = q.product_id
     WHERE p.user_id = ? AND q.created_at >= ?
     GROUP BY location, q.billable`,
    userId,
    since,
  ).map((row) => ({ location: str(row.location), billable: num(row.billable) === 1, count: num(row.n) }));
}

const PAYOUT_FIELDS = {
  interac: "payout_interac",
  venmo: "payout_venmo",
  zelle: "payout_zelle",
  paypal: "payout_paypal_me",
  paypalEmail: "payout_paypal_email",
} as const;

export function setPayoutField(userId: string, kind: keyof typeof PAYOUT_FIELDS, value: string) {
  const column = PAYOUT_FIELDS[kind];
  db.prepare(`UPDATE users SET ${column} = ? WHERE id = ?`).run(value, userId);
}

export function applyListingPayout(userId: string, kind: "interac" | "venmo" | "paypal" | "paypal-file", value: string) {
  const now = new Date().toISOString();
  const slugs: string[] = [];
  for (const row of many("SELECT id, slug, cta, location, payment_methods FROM products WHERE user_id = ?", userId)) {
    const offer = str(row.cta);
    const unitedStates = splitLocation(str(row.location)).country === "US";
    if (kind === "paypal-file") {
      if (offer !== "file") continue;
    } else if (offer !== "buy") {
      continue;
    } else if (kind === "interac" && unitedStates) {
      continue;
    } else if (kind === "venmo" && !unitedStates) {
      continue;
    }
    const methodId = kind === "interac" ? "interac" : kind === "venmo" ? "venmo" : "paypal";
    const column = kind === "interac" ? "interac_email" : kind === "venmo" ? "venmo_username" : kind === "paypal" ? "paypal_me" : "paypal_email";
    const current = parseStoredMethods(str(row.payment_methods));
    const methods = value ? (current.includes(methodId) ? current : [...current, methodId]) : current.filter((item) => item !== methodId);
    db.prepare(`UPDATE products SET ${column} = ?, payment_methods = ?, updated_at = ? WHERE id = ? AND user_id = ?`).run(
      value,
      JSON.stringify(methods),
      now,
      str(row.id),
      userId,
    );
    slugs.push(str(row.slug));
  }
  return slugs;
}

export function setAutoConfirm(userId: string, enabled: boolean) {
  db.prepare("UPDATE users SET auto_confirm_orders = ? WHERE id = ?").run(enabled ? 1 : 0, userId);
}

export function listSellerBills(userId: string) {
  return many(
    `SELECT b.id, b.product_id, b.amount_cents, b.currency, b.method, b.kind, b.status, b.created_at, b.period_start, b.period_end,
            b.collection_id, b.paid_at, b.billing_period_key, b.due_at,
            COALESCE(p.title, 'Removed Twig') AS title,
            COALESCE(c.status, '') AS collection_status
     FROM twig_bills b
     LEFT JOIN products p ON p.id = b.product_id
     LEFT JOIN fee_collections c ON c.id = b.collection_id
     WHERE b.user_id = ?
     ORDER BY b.created_at DESC`,
    userId,
  ).map((row) => ({
    id: str(row.id),
    productId: str(row.product_id),
    title: str(row.title),
    amountCents: num(row.amount_cents),
    currency: str(row.currency) || "CAD",
    method: str(row.method),
    kind: str(row.kind),
    status: str(row.status),
    createdAt: str(row.created_at),
    periodStart: str(row.period_start),
    periodEnd: str(row.period_end),
    collectionId: str(row.collection_id),
    paidAt: str(row.paid_at),
    billingPeriodKey: str(row.billing_period_key),
    dueAt: str(row.due_at),
    collectionStatus: str(row.collection_status),
  }));
}

export function recordTwigBill(input: {
  id: string;
  userId: string;
  productId: string;
  amountCents: number;
  currency: string;
  method: string;
  kind: "listing" | "quote";
  periodStart: string;
  periodEnd: string;
  status: string;
  billingPeriodKey?: string;
  eventKey?: string;
  quoteId?: string;
  dueAt?: string;
  paidAt?: string;
}) {
  try {
    db.prepare(
      `INSERT INTO twig_bills (
         id, user_id, product_id, amount_cents, currency, method, kind, period_start, period_end, status, created_at,
         billing_period_key, event_key, quote_id, due_at, paid_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.id,
      input.userId,
      input.productId,
      input.amountCents,
      input.currency,
      input.method,
      input.kind,
      input.periodStart,
      input.periodEnd,
      input.status,
      new Date().toISOString(),
      input.billingPeriodKey || "",
      input.eventKey || "",
      input.quoteId || "",
      input.dueAt || "",
      input.paidAt || "",
    );
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("UNIQUE")) return false;
    throw error;
  }
}

export function activatePaidListing(id: string, userId: string, paidAt: string, currency: string) {
  const product = one("SELECT paid_until, billing_anchor_day FROM products WHERE id = ? AND user_id = ?", id, userId);
  if (!product) return null;
  const anchor = num(product.billing_anchor_day);
  const hasAnchor = anchor === 15 || anchor === 28;
  const coverage = hasAnchor ? null : firstCoverage(paidAt);
  const paidUntil = hasAnchor ? str(product.paid_until) : coverage?.periodEnd || "";
  if (!paidUntil) return null;
  db.prepare(
    `UPDATE products
     SET paid_until = ?, next_renewal_at = ?, grace_until = '', billing_status = 'active', billing_currency = ?,
         billing_anchor_day = CASE WHEN billing_anchor_day IN (15, 28) THEN billing_anchor_day ELSE ? END,
         billing_version = 1, billing_started_at = COALESCE(NULLIF(billing_started_at, ''), ?), updated_at = ?
     WHERE id = ? AND user_id = ?`,
  ).run(paidUntil, paidUntil, currency, coverage?.anchor || anchor, paidAt, new Date().toISOString(), id, userId);
  return { periodKey: hasAnchor ? str(product.paid_until) : `first:${id}`, periodStart: paidAt, periodEnd: paidUntil, paidUntil };
}

export function markRenewalFailed(id: string, failedAt: string) {
  db.prepare(
    `UPDATE products SET billing_status = 'grace', grace_until = ?, updated_at = ?
     WHERE id = ? AND billing_status = 'active'`,
  ).run(graceDeadline(failedAt), new Date().toISOString(), id);
}

export function pauseExpiredGrace(now = new Date().toISOString()) {
  ensureDigitalStore(db);
  ensureBuyStore(db);
  const covered = `NOT (
    (cta = 'file' AND user_id IN (
      SELECT user_id FROM digital_subscriptions
      WHERE (status = 'active' AND (auto_renew = 1 OR paid_until > ?))
         OR (status = 'grace' AND grace_until > ?)
    ))
    OR (cta = 'buy' AND user_id IN (
      SELECT user_id FROM buy_subscriptions
      WHERE (status = 'active' AND (auto_renew = 1 OR paid_until > ?))
         OR (status = 'grace' AND grace_until > ?)
    ))
  )`;
  const due = many(
    `SELECT id, user_id, title FROM products
     WHERE billing_status = 'grace' AND grace_until != '' AND grace_until <= ? AND ${covered}`,
    now,
    now,
    now,
    now,
    now,
  );
  db.prepare(
    `UPDATE products SET billing_status = 'paused', updated_at = ?
     WHERE billing_status = 'grace' AND grace_until != '' AND grace_until <= ? AND ${covered}`,
  ).run(now, now, now, now, now, now);
  return due.map((row) => ({ id: str(row.id), userId: str(row.user_id), title: str(row.title) }));
}

export function readDigitalSubscription(userId: string): DigitalSubscription | null {
  return readDigitalSubscriptionRow(db, userId);
}

export function chargeableFileSales(userId: string, sinceIso: string): { currency: string; cents: number; orders: number } | null {
  const rows = db.prepare(
    `SELECT o.currency AS currency,
            COALESCE(SUM(CASE WHEN o.total > 0 THEN o.total ELSE o.amount_cents END), 0) AS cents,
            COUNT(*) AS n
     FROM orders o
     JOIN products p ON p.id = o.product_id
     WHERE o.seller_id = ?
       AND p.cta = 'file'
       AND p.user_id = ?
       AND o.payment_flow = 'twigigi_checkout'
       AND o.refund_status = 'none'
       AND (o.payment_status = 'paid' OR o.status IN ('paid', 'fulfilled'))
       AND o.created_at >= ?
     GROUP BY o.currency`,
  ).all(userId, userId, sinceIso) as Array<{ currency: string; cents: number; n: number }>;
  const positive = rows.filter((row) => num(row.cents) > 0);
  if (positive.length !== 1) return null;
  return { currency: str(positive[0].currency) || "CAD", cents: num(positive[0].cents), orders: num(positive[0].n) };
}

export function claimDigitalFilePublish(productId: string, userId: string, now = new Date().toISOString()): FilePublishResult {
  return claimFilePublish(db, productId, userId, now);
}

export function commitDigitalPlan(input: { id: string; userId: string; planId: string; copies: number; now?: string }): PlanCommit {
  return commitPlanChange(db, { ...input, now: input.now || new Date().toISOString() });
}

export function cancelDigitalPlan(userId: string, now = new Date().toISOString()) {
  cancelPlanRenewal(db, userId, now);
}

export function renewDigitalPlan(userId: string, now = new Date()) {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return accruePlanRenewal(db, { id: `bill_${Buffer.from(bytes).toString("base64url")}`, userId, now: now.toISOString() });
}

export function stageDigitalPlan(userId: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return stageDigitalPlanCollection(db, { id: `col_${Buffer.from(bytes).toString("base64url")}`, userId, now: new Date().toISOString() });
}

export function readBuySubscription(userId: string): BuySubscription | null {
  return readBuySubscriptionRow(db, userId);
}

export function claimBuyNowPublish(productId: string, userId: string, now = new Date().toISOString()): BuyPublishResult {
  return claimBuyPublish(db, productId, userId, now);
}

export function commitBuyPlan(input: { id: string; userId: string; planId: string; extraSlots: number; now?: string }): BuyCommit {
  return commitBuyChange(db, { ...input, now: input.now || new Date().toISOString() });
}

export function cancelBuyPlan(userId: string, now = new Date().toISOString()) {
  cancelBuyRenewal(db, userId, now);
}

export function renewBuyPlan(userId: string, now = new Date()) {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return accrueBuyRenewal(db, { id: `bill_${Buffer.from(bytes).toString("base64url")}`, userId, now: now.toISOString() });
}

export function stageBuyPlan(userId: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return stageBuyPlanCollection(db, { id: `col_${Buffer.from(bytes).toString("base64url")}`, userId, now: new Date().toISOString() });
}

export function openBuyPlanCheckout(userId: string) {
  return readOpenBuyPlanCheckout(db, userId);
}

export function openListingCheckout(userId: string) {
  return readOpenListingCheckout(db, userId);
}

export function legacyBuyBilling(userId = "") {
  return legacyBuyListingBilling(db, userId);
}

export function readQuoteTwigSettings(productId: string) {
  return readQuoteSettings(db, productId);
}

export function writeQuoteTwigSettings(input: {
  productId: string;
  businessName: string;
  businessBio: string;
  businessLogo: string;
  caseImages: string[];
  profileSkipped: boolean;
  visitEnabled: boolean;
  offerEnabled: boolean;
  invoiceEnabled: boolean;
}) {
  saveQuoteSettings(db, { ...input, now: new Date().toISOString() });
}

export function listBusinessProfiles(userId: string) {
  return readBusinessProfileList(db, userId);
}

export function saveBusinessProfile(input: { userId: string; name: string; bio: string; logo: string; photos: string[] }) {
  return upsertBusinessProfile(db, { ...input, now: new Date().toISOString() });
}

export function sellerBusinessProfiles(userId: string, publicProductIds: string[] | null) {
  return readSellerBusinessProfiles(db, userId, publicProductIds);
}

export function readQuoteListingCharge(productId: string) {
  return lockQuoteListingRate(db, productId);
}

export function reconcileQuoteFollowupFees(userId: string, now = new Date()) {
  const stamp = now.toISOString();
  return reconcileFollowupFees(db, userId, () => {
    const bytes = crypto.getRandomValues(new Uint8Array(9));
    return `bill_${Buffer.from(bytes).toString("base64url")}`;
  }, stamp);
}

export function openFollowupFees(userId: string) {
  return listOpenFollowupFees(db, userId);
}

export function followupFeeLines(userId: string) {
  return listFollowupFeeLines(db, userId);
}

export function quoteFollowups(quoteId: string) {
  return listQuoteFollowups(db, quoteId);
}

export function quoteFollowupCovered(quoteId: string) {
  return followupFeeCovered(db, quoteId);
}

export function quoteFollowupByToken(token: string) {
  return readFollowupByToken(db, token);
}

export function draftQuoteFollowup(input: { id: string; quoteId: string; userId: string; kind: QuoteTool; payload: Record<string, string | number>; token: string }) {
  return saveFollowupDraft(db, { ...input, now: new Date().toISOString() });
}

export function sendQuoteFollowup(id: string) {
  return markFollowupSent(db, id, new Date().toISOString());
}

export function chargeQuoteFollowup(input: { quoteId: string; userId: string; productId: string; kind: QuoteTool; billId: string }) {
  return recordFollowupFee(db, { ...input, now: new Date().toISOString() });
}

export function answerQuoteFollowup(token: string, status: string) {
  return setFollowupStatus(db, token, status, new Date().toISOString());
}

export function payQuoteInvoice(id: string, userId: string) {
  return markInvoicePaid(db, id, userId, new Date().toISOString());
}

export function legacyDigitalBilling(userId = "") {
  return legacyDigitalFileBilling(db, userId);
}

export function setOrderPlatformFee(orderId: string, input: { feeBps: number; feeCents: number; collected: boolean }) {
  db.prepare(
    `UPDATE orders
     SET platform_fee_bps = ?, platform_fee_cents = ?, platform_fee_collected = ?
     WHERE id = ? AND platform_fee_bps = 0 AND platform_fee_cents = 0 AND platform_fee_collected = 0`,
  ).run(input.feeBps, input.feeCents, input.collected ? 1 : 0, orderId);
}

export function listGraceEndingSoon(now: string, until: string) {
  return many(
    `SELECT id, user_id, title, grace_until FROM products
     WHERE billing_status = 'grace' AND grace_until > ? AND grace_until <= ?`,
    now,
    until,
  ).map((row) => ({ id: str(row.id), userId: str(row.user_id), title: str(row.title), graceUntil: str(row.grace_until) }));
}

export function ensureListingFeeBill(input: {
  id: string;
  userId: string;
  productId: string;
  amountCents: number;
  currency: string;
  periodKey: string;
  periodEnd: string;
  dueAt?: string;
}) {
  const existing = one(
    `SELECT id, status FROM twig_bills
     WHERE product_id = ? AND user_id = ? AND kind = 'listing' AND billing_period_key = ? AND status != 'void'`,
    input.productId,
    input.userId,
    input.periodKey,
  );
  if (existing) return { id: str(existing.id), status: str(existing.status) };
  recordTwigBill({
    id: input.id,
    userId: input.userId,
    productId: input.productId,
    amountCents: input.amountCents,
    currency: input.currency,
    method: "",
    kind: "listing",
    periodStart: input.dueAt || input.periodKey,
    periodEnd: input.periodEnd,
    status: "due",
    billingPeriodKey: input.periodKey,
    dueAt: input.dueAt || input.periodKey,
  });
  return { id: input.id, status: "due" };
}

export function stageSellerCollection(userId: string, currency: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return stageFeeCollection(db, { id: `col_${Buffer.from(bytes).toString("base64url")}`, userId, currency, now: new Date().toISOString() });
}

export function rememberCollectionCheckout(input: { collectionId: string; userId: string; provider: string; orderId: string; url: string }) {
  saveCollectionCheckout(db, input);
}

export function claimSellerCheckout(collectionId: string, userId: string) {
  return claimCollectionCheckout(db, collectionId, userId);
}

export function releaseSellerCheckout(collectionId: string, userId: string) {
  releaseCollectionClaim(db, collectionId, userId);
}

export function collectionForSeller(collectionId: string, userId: string) {
  return readCollection(db, collectionId, userId);
}

export function collectionOwnerId(collectionId: string) {
  return collectionOwner(db, collectionId);
}

export function confirmProviderPayment(input: {
  provider: "stripe" | "paypal";
  transactionId: string;
  eventId?: string;
  userId: string;
  collectionId: string;
  paidAt: string;
  succeeded: boolean;
}) {
  const result = applyPaymentResult(db, input);
  for (const notice of result.notices) enqueueBillingNotice({ userId: input.userId, ...notice });
  return result;
}

export function enqueueBillingNotice(input: { userId: string } & PaymentNotice) {
  try {
    const bytes = crypto.getRandomValues(new Uint8Array(9));
    db.prepare(
      `INSERT INTO billing_notices (id, user_id, kind, dedupe_key, subject, body, status, attempts, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?)
       ON CONFLICT(dedupe_key) DO NOTHING`,
    ).run(`note_${Buffer.from(bytes).toString("base64url")}`, input.userId, input.kind, input.dedupeKey, input.subject, input.body, new Date().toISOString());
  } catch (error) {
    console.error("Billing notice was not saved.", error instanceof Error ? error.name : "");
  }
}

export function listPendingBillingNotices(limit = 20) {
  db.prepare(`UPDATE billing_notices SET status = 'pending' WHERE status = 'sending' AND attempts < 5`).run();
  return many(
    `SELECT n.id, n.subject, n.body, u.email
     FROM billing_notices n JOIN users u ON u.id = n.user_id
     WHERE n.status = 'pending' AND n.attempts < 5
     ORDER BY n.created_at ASC LIMIT ?`,
    limit,
  ).map((row) => ({ id: str(row.id), subject: str(row.subject), body: str(row.body), email: str(row.email) }));
}

export function markNoticeSending(id: string) {
  return db.prepare(`UPDATE billing_notices SET status = 'sending', attempts = attempts + 1 WHERE id = ? AND status = 'pending'`).run(id).changes > 0;
}

export function markNoticeResult(id: string, sent: boolean) {
  db.prepare(`UPDATE billing_notices SET status = ? WHERE id = ?`).run(sent ? "sent" : "pending", id);
}

export function listRenewalCollections() {
  return many(
    `SELECT id, user_id, currency, amount_cents, status, idempotency_key, provider_payment_id, provider_order_id
     FROM fee_collections WHERE status IN ('processing', 'unknown', 'action_required')
     ORDER BY created_at ASC`,
  ).map((row) => ({
    id: str(row.id),
    userId: str(row.user_id),
    currency: str(row.currency) || "CAD",
    amountCents: num(row.amount_cents),
    status: str(row.status),
    idempotencyKey: str(row.idempotency_key),
    paymentId: str(row.provider_payment_id),
    providerOrderId: str(row.provider_order_id),
  }));
}

export function listAttentionCollections(userId: string) {
  return listRenewalCollections().filter((row) => row.userId === userId && (row.status === "unknown" || row.status === "action_required"));
}

export function holdSellerCollection(input: { collectionId: string; userId: string; paymentId: string; status: "unknown" | "action_required" }) {
  return noteCollectionHold(db, input);
}

export function claimSellerCharge(collectionId: string, userId: string) {
  return claimCollectionCharge(db, collectionId, userId);
}

export function rememberCollectionPayment(collectionId: string, userId: string, paymentId: string) {
  saveCollectionPaymentId(db, collectionId, userId, paymentId);
}

export function setListingAutoRenew(id: string, userId: string, autoRenew: boolean) {
  if (autoRenew) {
    const product = one("SELECT billing_status FROM products WHERE id = ? AND user_id = ?", id, userId);
    if (str(product?.billing_status) === "legacy_review") return false;
  }
  db.prepare("UPDATE products SET auto_renew = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(
    autoRenew ? 1 : 0,
    new Date().toISOString(),
    id,
    userId,
  );
  return true;
}

export function listOpenFeeBills(userId: string) {
  return many(
    `SELECT id, product_id, amount_cents, currency, kind, status, created_at, due_at, billing_period_key
     FROM twig_bills
     WHERE user_id = ? AND status IN ('accrued', 'recorded', 'due', 'pending')
     ORDER BY created_at ASC`,
    userId,
  ).map((row) => ({
    id: str(row.id),
    productId: str(row.product_id),
    amountCents: num(row.amount_cents),
    currency: str(row.currency) || "CAD",
    kind: str(row.kind),
    status: str(row.status),
    createdAt: str(row.created_at),
    dueAt: str(row.due_at),
    periodKey: str(row.billing_period_key),
  }));
}

export function hasListingBillForPeriod(productId: string, periodKey: string) {
  return Boolean(one(
    `SELECT id FROM twig_bills
     WHERE product_id = ? AND kind = 'listing' AND billing_period_key = ? AND status IN ('due', 'recorded', 'paid')`,
    productId,
    periodKey,
  ));
}

export function listFeeListings(userId: string) {
  return many(
    `SELECT id, cta, location, fee_exempt, fee_exempt_until, paid_until, next_renewal_at, auto_renew, grace_until, billing_status, billing_currency, billing_anchor_day
     FROM products WHERE user_id = ? AND status = 'published'`,
    userId,
  ).map((row) => ({
    id: str(row.id),
    cta: str(row.cta),
    location: str(row.location),
    feeExempt: feeExemptActive(num(row.fee_exempt) === 1, str(row.fee_exempt_until)),
    feeExemptUntil: str(row.fee_exempt_until),
    paidUntil: str(row.paid_until) || null,
    nextRenewalAt: str(row.next_renewal_at) || null,
    autoRenew: num(row.auto_renew) === 1,
    graceUntil: str(row.grace_until) || null,
    billingStatus: billingStatus(row.billing_status),
    billingCurrency: str(row.billing_currency),
    anchorDay: num(row.billing_anchor_day),
  }));
}

export function unpaidListingIdsForCharge(chargeKey: string, userId: string) {
  return many(
    `SELECT DISTINCT product_id, currency FROM twig_bills
     WHERE charge_key = ? AND user_id = ? AND kind = 'listing' AND status != 'paid'`,
    chargeKey,
    userId,
  ).map((row) => ({ productId: str(row.product_id), currency: str(row.currency) || "CAD" }));
}

export function listUserIdsWithFees() {
  ensureDigitalStore(db);
  ensureBuyStore(db);
  const rows = many(
    `SELECT user_id AS id FROM products WHERE status = 'published'
     UNION
     SELECT user_id AS id FROM twig_bills WHERE status IN ('accrued', 'recorded', 'due')
     UNION
     SELECT user_id AS id FROM digital_subscriptions WHERE status IN ('active', 'grace')
     UNION
     SELECT user_id AS id FROM buy_subscriptions WHERE status IN ('active', 'grace')`,
  );
  return rows.map((row) => str(row.id)).filter(Boolean);
}

export function assignChargeKey(ids: string[], chargeKey: string, userId: string) {
  const statement = db.prepare("UPDATE twig_bills SET charge_key = ? WHERE id = ? AND user_id = ? AND status != 'paid'");
  for (const id of ids) statement.run(chargeKey, id, userId);
}

export function markChargePaid(chargeKey: string, userId: string) {
  const rows = many(
    "SELECT product_id, kind FROM twig_bills WHERE charge_key = ? AND user_id = ? AND status != 'paid'",
    chargeKey,
    userId,
  );
  db.prepare("UPDATE twig_bills SET status = 'paid' WHERE charge_key = ? AND user_id = ? AND status != 'paid'").run(chargeKey, userId);
  return rows.filter((row) => str(row.kind) === "listing").map((row) => str(row.product_id));
}

export function markBillsPaid(ids: string[], userId: string, chargeKey: string) {
  const statement = db.prepare("UPDATE twig_bills SET status = 'paid', charge_key = ? WHERE id = ? AND user_id = ? AND status != 'paid'");
  for (const id of ids) statement.run(chargeKey, id, userId);
  const listings = many(
    `SELECT product_id FROM twig_bills WHERE user_id = ? AND kind = 'listing' AND charge_key = ?`,
    userId,
    chargeKey,
  );
  return listings.map((row) => str(row.product_id));
}

export function holdAsDraft(id: string, userId: string) {
  db.prepare("UPDATE products SET status = 'draft', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'published'").run(new Date().toISOString(), id, userId);
}

export function quoteChargesSince(productId: string, since: string) {
  const row = one(
    `SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS cents
     FROM twig_bills WHERE product_id = ? AND kind = 'quote' AND created_at >= ?`,
    productId,
    since,
  );
  return { count: num(row?.n), cents: num(row?.cents) };
}

export function productHasActivity(productId: string) {
  const row = one(
    `SELECT
      (SELECT COUNT(*) FROM orders WHERE product_id = ?) +
      (SELECT COUNT(*) FROM quotes WHERE product_id = ?) +
      (SELECT COUNT(*) FROM messages WHERE product_id = ?) AS n`,
    productId,
    productId,
    productId,
  );
  return num(row?.n) > 0;
}

export function deleteProduct(id: string, userId: string) {
  const owned = one(
    "SELECT id, status, cta, title, draft_key FROM products WHERE id = ? AND user_id = ?",
    id,
    userId,
  );
  if (!owned) return false;
  const extras = str(owned.status) === "draft"
    ? many(
      `SELECT id, draft_key FROM products
       WHERE user_id = ? AND status = 'draft' AND cta = ? AND lower(trim(title)) = lower(trim(?)) AND id != ?`,
      userId,
      str(owned.cta),
      str(owned.title),
      id,
    ).flatMap((row) => {
      const key = str(row.draft_key);
      const sameSave = key === "" || key === str(owned.draft_key);
      return sameSave && !productHasActivity(str(row.id)) ? [str(row.id)] : [];
    })
    : [];
  clearProductRows(id);
  const removed = removeProductRow(id, userId);
  for (const extra of extras) {
    clearProductRows(extra);
    removeProductRow(extra, userId);
  }
  return removed;
}

export function adminDeleteProduct(id: string) {
  const row = one("SELECT id FROM products WHERE id = ?", id);
  if (!row) return false;
  clearProductRows(id);
  return removeProductRow(id);
}

export function transferProductOwner(productId: string, targetUserId: string) {
  const row = one(
    "SELECT id, user_id, slug, title, cta, demo, draft_key FROM products WHERE id = ?",
    productId,
  );
  if (!row) return { ok: false as const, reason: "missing" as const };
  if (num(row.demo) === 1) return { ok: false as const, reason: "demo" as const };
  const previousUserId = str(row.user_id);
  if (previousUserId === targetUserId) return { ok: false as const, reason: "same" as const };
  if (!one("SELECT id FROM users WHERE id = ?", targetUserId)) return { ok: false as const, reason: "target" as const };
  const previousSlug = str(row.slug);
  const slug = uniqueSlug(targetUserId, previousSlug);
  const now = new Date().toISOString();
  const draftKey = randomUUID();
  const settings = str(row.cta) === "quote" ? readQuoteTwigSettings(productId) : null;
  if (settings && !settings.profileSkipped && settings.businessName) listBusinessProfiles(targetUserId);
  db.exec("BEGIN");
  try {
    const collisions = many(
      `SELECT id FROM products
       WHERE user_id = ? AND status = 'draft' AND cta = ? AND lower(trim(title)) = lower(trim(?))
         AND (draft_key = '' OR draft_key = ?)`,
      targetUserId,
      str(row.cta),
      str(row.title),
      str(row.draft_key),
    );
    const separate = db.prepare("UPDATE products SET draft_key = ? WHERE id = ? AND user_id = ? AND status = 'draft'");
    for (const item of collisions) separate.run(randomUUID(), str(item.id), targetUserId);
    const moved = db.prepare(
      `UPDATE products SET
         user_id = ?, slug = ?, status = 'draft', fee_exempt = 0, quote_fee_exempt = 0,
         paid_until = '', next_renewal_at = '', grace_until = '', billing_status = '', auto_renew = 0,
         billing_anchor_day = 0, billing_started_at = NULL, deactivates_at = NULL, deactivated_at = NULL,
         draft_key = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    ).run(targetUserId, slug, draftKey, now, productId, previousUserId);
    if (moved.changes !== 1) throw new Error("Could not transfer this Twig.");
    db.prepare(
      `UPDATE twig_bills
       SET status = CASE WHEN status = 'paid' THEN status ELSE 'void' END,
           billing_period_key = CASE WHEN billing_period_key = '' THEN '' ELSE 'transferred:' || id END
       WHERE product_id = ? AND kind = 'listing' AND status != 'void'`,
    ).run(productId);
    if (settings && !settings.profileSkipped && settings.businessName) {
      saveBusinessProfile({
        userId: targetUserId,
        name: settings.businessName,
        bio: settings.businessBio,
        logo: settings.businessLogo,
        photos: settings.caseImages,
      });
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { ok: true as const, previousUserId, previousSlug, slug, userId: targetUserId };
}

export function sellerProducts(userId: string) {
  settleDeactivations();
  collapseDraftCopies(userId);
  return many("SELECT * FROM products WHERE user_id = ? ORDER BY updated_at DESC", userId).map(mapProduct);
}

export function recordView(productId: string, src: string, userId: string | null) {
  const now = new Date().toISOString();
  db.prepare("INSERT INTO page_views (product_id, src, created_at, user_id) VALUES (?, ?, ?, ?)").run(productId, src, now, userId);
  db.prepare("UPDATE products SET view_count = view_count + 1 WHERE id = ?").run(productId);
}

export function sellerStats(userId: string): SellerStats {
  const views = one(
    "SELECT COUNT(*) AS n FROM page_views v JOIN products p ON p.id = v.product_id WHERE p.user_id = ?",
    userId,
  );
  const orders = one(
    `SELECT COUNT(*) AS n,
            COALESCE(SUM(CASE WHEN o.status IN ('paid', 'fulfilled') THEN o.amount_cents ELSE 0 END), 0) AS revenue
     FROM orders o WHERE o.seller_id = ?`,
    userId,
  );
  const quotes = one(
    "SELECT COUNT(*) AS n FROM quotes q JOIN products p ON p.id = q.product_id WHERE p.user_id = ?",
    userId,
  );
  const messages = one(
    "SELECT COUNT(*) AS n FROM messages m JOIN products p ON p.id = m.product_id WHERE p.user_id = ?",
    userId,
  );
  const sources = many(
    `SELECT v.src AS src, COUNT(*) AS n
     FROM page_views v JOIN products p ON p.id = v.product_id
     WHERE p.user_id = ?
     GROUP BY v.src
     ORDER BY n DESC`,
    userId,
  );
  return {
    views: num(views?.n),
    orders: num(orders?.n),
    revenueCents: num(orders?.revenue),
    quotes: num(quotes?.n),
    messages: num(messages?.n),
    sources: sources.map((row) => ({ src: str(row.src), count: num(row.n) })),
  };
}

export function sellerSales(userId: string) {
  return many(SELLER_SALES_SQL, userId).flatMap((row) => {
    const salesCents = num(row.sales);
    const paidCents = num(row.paid);
    const awaitingCents = num(row.awaiting);
    if (salesCents === 0 && paidCents === 0 && awaitingCents === 0) return [];
    return [{ currency: str(row.currency || "CAD"), salesCents, paidCents, awaitingCents }];
  });
}

export function marketplaceGmv() {
  return many(MARKETPLACE_GMV_SQL).flatMap((row) => {
    const gmvCents = num(row.gmv);
    const paidCents = num(row.paid_gmv);
    const unpaidCents = num(row.unpaid_gmv);
    if (gmvCents === 0 && paidCents === 0 && unpaidCents === 0) return [];
    return [{ currency: str(row.currency || "CAD"), gmvCents, paidCents, unpaidCents }];
  });
}

export function platformRevenue() {
  return many(PLATFORM_REVENUE_SQL).flatMap((row) => {
    const cents = num(row.revenue);
    if (cents <= 0) return [];
    return [{ currency: str(row.currency || "CAD"), cents }];
  });
}

export function listSellerSales() {
  return many(
    `SELECT u.id, u.display_name, u.email,
            COALESCE(NULLIF(o.currency, ''), 'CAD') AS currency,
            COALESCE(SUM(CASE WHEN o.id IS NOT NULL AND o.status != 'canceled' THEN CASE WHEN o.total > 0 THEN o.total ELSE o.amount_cents END ELSE 0 END), 0) AS sales,
            COALESCE(SUM(CASE WHEN o.id IS NOT NULL AND o.status != 'canceled' AND (o.payment_status = 'paid' OR o.status IN ('paid', 'fulfilled')) THEN CASE WHEN o.total > 0 THEN o.total ELSE o.amount_cents END ELSE 0 END), 0) AS paid,
            COALESCE(SUM(CASE WHEN o.id IS NOT NULL AND o.status NOT IN ('canceled', 'paid', 'fulfilled') AND o.payment_status != 'paid' THEN CASE WHEN o.total > 0 THEN o.total ELSE o.amount_cents END ELSE 0 END), 0) AS awaiting
     FROM users u
     LEFT JOIN orders o ON o.seller_id = u.id
     GROUP BY u.id, COALESCE(NULLIF(o.currency, ''), 'CAD')
     ORDER BY u.display_name ASC`,
  ).map((row) => ({
    id: str(row.id),
    displayName: str(row.display_name),
    email: str(row.email),
    currency: str(row.currency || "CAD"),
    salesCents: num(row.sales),
    paidCents: num(row.paid),
    awaitingCents: num(row.awaiting),
  }));
}

export function listMarketplaceOrders() {
  return many(`${ORDER_SELECT} ORDER BY o.created_at DESC LIMIT 200`).map(mapOrder);
}

export function listOpenDisputes() {
  return many(`${ORDER_SELECT} WHERE o.dispute_status = 'open' ORDER BY o.created_at DESC`).map(mapOrder);
}

export function sellerViewSources(userId: string) {
  const rows = many(
    `SELECT v.product_id AS product_id, v.src AS src, COUNT(*) AS n
     FROM page_views v JOIN products p ON p.id = v.product_id
     WHERE p.user_id = ?
     GROUP BY v.product_id, v.src
     ORDER BY n DESC`,
    userId,
  );
  const byProduct = new Map<string, { src: string; count: number }[]>();
  for (const row of rows) {
    const id = str(row.product_id);
    const list = byProduct.get(id) ?? [];
    list.push({ src: str(row.src), count: num(row.n) });
    byProduct.set(id, list);
  }
  return byProduct;
}

export function insertOrder(input: {
  id: string;
  productId: string;
  sellerId: string;
  buyerId: string | null;
  buyerName: string;
  email: string;
  phone: string;
  quantity: number;
  fulfillment: Fulfillment;
  address: string;
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  src: string;
  variantLabel: string;
  fileLinks: string[];
  filePassword: string;
  lines?: OrderLine[];
  addons?: OrderAddonLine[];
}) {
  db.prepare(
    `INSERT INTO orders (
      id, public_ref, product_id, seller_id, buyer_id, buyer_name, email, phone, quantity, fulfillment, address,
      amount_cents, subtotal, shipping, tax, total, currency, status,
      payment_status, payment_provider, provider_payment_id,
      protection_status, protection_days, payout_status, payout_amount,
      refund_status, dispute_status,
      stripe_session_id, src, variant_label, file_links, file_password, lines_json, addons_json, created_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, 'unpaid',
      'unpaid', '', '',
      'pending', ?, 'none', ?,
      'none', 'none',
      NULL, ?, ?, ?, ?, ?, ?, ?
    )`,
  ).run(
    input.id,
    nextOrderRef(db),
    input.productId,
    input.sellerId,
    input.buyerId,
    input.buyerName,
    input.email,
    input.phone,
    input.quantity,
    input.fulfillment,
    input.address,
    input.totalCents,
    input.subtotalCents,
    input.shippingCents,
    input.taxCents,
    input.totalCents,
    input.currency,
    0,
    0,
    input.src,
    input.variantLabel,
    JSON.stringify(input.fileLinks),
    input.filePassword,
    JSON.stringify(input.lines ?? []),
    JSON.stringify(input.addons ?? []),
    new Date().toISOString(),
  );
}

export function setOrderPersonalization(id: string, snapshot: unknown) {
  db.prepare("UPDATE orders SET personalization_json = ? WHERE id = ?").run(JSON.stringify(snapshot), id);
}

export function setOrderCustomImages(id: string, images: string[]) {
  const saved = images.filter((item) => /^\/uploads\/[a-zA-Z0-9._-]+$/.test(item)).slice(0, 3);
  db.prepare("UPDATE orders SET custom_images = ? WHERE id = ?").run(JSON.stringify(saved), id);
}

export function setInteracPrompt(id: string, question: string, password: string) {
  db.prepare("UPDATE orders SET interac_question = ?, interac_password = ? WHERE id = ?").run(question, password, id);
}

export function setOrderPaymentSnapshot(id: string, input: { paypalMe: string; venmoUsername: string }) {
  db.prepare("UPDATE orders SET paypal_me = ?, venmo_username = ?, payment_frozen = 1 WHERE id = ?").run(
    input.paypalMe,
    input.venmoUsername,
    id,
  );
}

export function recordPaymentLinkChange(id: string, input: { productId: string; userId: string; kind: "paypal" | "venmo"; previous: string; next: string }) {
  db.prepare(
    `INSERT INTO payment_link_events (id, product_id, user_id, kind, previous_value, next_value, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, input.productId, input.userId, input.kind, input.previous, input.next, new Date().toISOString());
}

export function setOrderChoices(id: string, payment: string, pickupWindow: string, deliveryNote = "", buyerNote = "") {
  db.prepare(
    `UPDATE orders SET buyer_payment = ?, pickup_window = ?, delivery_note = ?, buyer_note = ?,
       pickup_proposed_by = CASE WHEN ? != '' THEN 'buyer' ELSE '' END
     WHERE id = ?`,
  ).run(payment, pickupWindow, deliveryNote, buyerNote, pickupWindow, id);
}

export function setOrderDeposit(id: string, depositCents: number, depositMethod: string) {
  const cents = readPickupDeposit(depositCents);
  const method = cents > 0 ? depositMethod : "";
  db.prepare(
    `UPDATE orders SET deposit_cents = ?, deposit_method = ?, deposit_status = ? WHERE id = ?`,
  ).run(cents, method, cents > 0 ? "unpaid" : "", id);
}

export function setOrderDepositMethod(id: string, method: string) {
  const order = getOrder(id);
  if (!order || order.depositCents < 1 || order.depositStatus === "paid") return false;
  if (order.status === "canceled" || order.status === "fulfilled") return false;
  const result = db.prepare(
    `UPDATE orders SET deposit_method = ?, deposit_status = 'unpaid' WHERE id = ? AND deposit_status != 'paid'`,
  ).run(method, id);
  return result.changes > 0;
}

export function markOrderDepositPaid(id: string, sessionId: string, paymentId = "") {
  const order = getOrder(id);
  if (!order || order.depositCents < 1) return false;
  if (order.status === "canceled" || order.status === "fulfilled") return false;
  if (order.depositStatus === "paid") return true;
  const result = db.prepare(
    `UPDATE orders SET deposit_status = 'paid', deposit_method = 'card', stripe_session_id = ?,
       pickup_confirmed_at = CASE WHEN fulfillment = 'pickup' AND pickup_confirmed_at IS NULL AND pickup_options = '' THEN ? ELSE pickup_confirmed_at END
     WHERE id = ? AND deposit_status != 'paid'`,
  ).run(sessionId, new Date().toISOString(), id);
  void paymentId;
  return result.changes > 0;
}

export function confirmOrderDepositReceived(id: string, sellerId: string) {
  const order = getOrder(id);
  if (!order || order.sellerId !== sellerId) return false;
  if (order.depositCents < 1 || order.reviewState !== "accepted" || order.status === "canceled" || order.status === "fulfilled") return false;
  if (order.depositStatus === "paid") return true;
  const result = db.prepare(`UPDATE orders SET deposit_status = 'paid', pickup_confirmed_at = CASE WHEN fulfillment = 'pickup' AND pickup_confirmed_at IS NULL AND pickup_options = '' THEN ? ELSE pickup_confirmed_at END WHERE id = ? AND seller_id = ?`).run(new Date().toISOString(), id, sellerId);
  return result.changes > 0;
}

export function reserveStock(productId: string, quantity: number) {
  const row = one("SELECT quantity_available AS n FROM products WHERE id = ?", productId);
  if (!row) return false;
  if (row.n == null) return true;
  const result = db
    .prepare(
      `UPDATE products SET quantity_available = quantity_available - ?
       WHERE id = ? AND quantity_available >= ?`,
    )
    .run(quantity, productId, quantity);
  return result.changes > 0;
}

export function releaseStock(productId: string, quantity: number) {
  db.prepare(
    `UPDATE products SET quantity_available = quantity_available + ?
     WHERE id = ? AND quantity_available IS NOT NULL`,
  ).run(quantity, productId);
}

export function attachStripeSession(orderId: string, sessionId: string) {
  db.prepare(
    `UPDATE orders SET
       stripe_session_id = ?,
       payment_provider = 'stripe',
       provider_payment_id = CASE WHEN provider_payment_id = '' THEN ? ELSE provider_payment_id END
     WHERE id = ?`,
  ).run(sessionId, sessionId, orderId);
}

export function markOrderPaid(orderId: string, sessionId: string, providerPaymentId = "") {
  const row = one("SELECT payment_flow FROM orders WHERE id = ?", orderId);
  if (!row || paymentFlowOf(str(row.payment_flow)) !== "twigigi_checkout") return false;
  const paymentId = providerPaymentId || sessionId;
  db.prepare(
    `UPDATE orders SET
       status = 'paid',
       stripe_session_id = ?,
       payment_provider = 'stripe',
       provider_payment_id = ?
     WHERE id = ? AND status = 'unpaid'`,
  ).run(sessionId, paymentId, orderId);
  return beginPaymentProtection(orderId);
}

function beginPaymentProtection(orderId: string) {
  const row = one("SELECT payment_flow FROM orders WHERE id = ?", orderId);
  if (!row) return false;
  const paidAt = new Date().toISOString();
  if (paymentFlowOf(str(row.payment_flow)) !== "twigigi_checkout") {
    const result = db
      .prepare(
        `UPDATE orders SET payment_status = 'paid', paid_at = ?
         WHERE id = ? AND (paid_at IS NULL OR paid_at = '')`,
      )
      .run(paidAt, orderId);
    return result.changes > 0;
  }
  const result = db
    .prepare(
      `UPDATE orders SET
       payment_status = 'paid',
       paid_at = ?,
       protection_status = 'active',
       protection_started_at = ?,
       protection_days = ?,
       payout_eligible_at = ?,
       payout_status = CASE WHEN payout_status = 'none' THEN 'held' ELSE payout_status END
     WHERE id = ? AND (paid_at IS NULL OR paid_at = '')`,
    )
    .run(paidAt, paidAt, 0, paidAt, orderId);
  if (result.changes > 0) postPaymentLedger(db, orderId);
  return result.changes > 0;
}

export function getOrder(id: string) {
  const row = one(`${ORDER_SELECT} WHERE o.id = ?`, id);
  return row ? mapOrder(row) : null;
}

export function listOrders(userId: string) {
  return many(`${ORDER_SELECT} WHERE o.seller_id = ? ORDER BY o.created_at DESC LIMIT 100`, userId).map(mapOrder);
}

export function listBuyerOrders(userId: string, email: string) {
  return many(
    `${ORDER_SELECT} WHERE o.buyer_id = ? OR lower(o.email) = ? ORDER BY o.created_at DESC LIMIT 100`,
    userId,
    email.toLowerCase(),
  ).map(mapOrder);
}

export function soldCount(productId: string) {
  const row = one(
    `SELECT COUNT(*) AS n
     FROM orders
     WHERE status = 'fulfilled'
       AND (
         product_id = ?
         OR EXISTS (
           SELECT 1
           FROM json_each(CASE WHEN json_valid(lines_json) THEN lines_json ELSE '[]' END)
           WHERE json_extract(value, '$.productId') = ?
         )
       )`,
    productId,
    productId,
  );
  return num(row?.n);
}

export function likeCount(productId: string) {
  const row = one(
    `SELECT
       (SELECT COUNT(*) FROM likes WHERE product_id = ?) +
       (SELECT COUNT(*) FROM guest_likes WHERE product_id = ?) AS n`,
    productId,
    productId,
  );
  return num(row?.n);
}

export function listingLikes(productIds: string[], userId: string, visitorId: string) {
  const ids = [...new Set(productIds.filter(Boolean))];
  if (ids.length === 0) return [] as Array<{ id: string; count: number; liked: boolean }>;
  const marks = ids.map(() => "?").join(", ");
  const counts = many(
    `SELECT product_id, COUNT(*) AS n FROM (
       SELECT product_id FROM likes WHERE product_id IN (${marks})
       UNION ALL
       SELECT product_id FROM guest_likes WHERE product_id IN (${marks})
     ) AS all_likes
     GROUP BY product_id`,
    ...ids,
    ...ids,
  );
  const likedRows = userId
    ? many(`SELECT product_id FROM likes WHERE user_id = ? AND product_id IN (${marks})`, userId, ...ids)
    : visitorId
      ? many(`SELECT product_id FROM guest_likes WHERE visitor_id = ? AND product_id IN (${marks})`, visitorId, ...ids)
      : [];
  const countById = new Map(counts.map((row) => [str(row.product_id), num(row.n)]));
  const liked = new Set(likedRows.map((row) => str(row.product_id)));
  return ids.map((id) => ({ id, count: countById.get(id) ?? 0, liked: liked.has(id) }));
}

export function isGuestLiked(visitorId: string, productId: string) {
  if (!visitorId) return false;
  return Boolean(one("SELECT 1 AS n FROM guest_likes WHERE visitor_id = ? AND product_id = ?", visitorId, productId));
}

export function toggleGuestLike(visitorId: string, productId: string) {
  if (isGuestLiked(visitorId, productId)) {
    db.prepare("DELETE FROM guest_likes WHERE visitor_id = ? AND product_id = ?").run(visitorId, productId);
    return false;
  }
  db.prepare("INSERT INTO guest_likes (visitor_id, product_id, created_at) VALUES (?, ?, ?)").run(visitorId, productId, new Date().toISOString());
  return true;
}

export function isLiked(userId: string, productId: string) {
  return Boolean(one("SELECT 1 AS n FROM likes WHERE user_id = ? AND product_id = ?", userId, productId));
}

export function toggleLike(userId: string, productId: string) {
  if (isLiked(userId, productId)) {
    db.prepare("DELETE FROM likes WHERE user_id = ? AND product_id = ?").run(userId, productId);
    return false;
  }
  db.prepare("INSERT INTO likes (user_id, product_id, created_at) VALUES (?, ?, ?)").run(userId, productId, new Date().toISOString());
  return true;
}

export function isFavorite(userId: string, productId: string) {
  return Boolean(one("SELECT 1 AS n FROM favorites WHERE user_id = ? AND product_id = ?", userId, productId));
}

export function toggleFavorite(userId: string, productId: string) {
  if (isFavorite(userId, productId)) {
    db.prepare("DELETE FROM favorites WHERE user_id = ? AND product_id = ?").run(userId, productId);
    return false;
  }
  db.prepare("INSERT INTO favorites (user_id, product_id, created_at) VALUES (?, ?, ?)").run(userId, productId, new Date().toISOString());
  return true;
}

export function listFavorites(userId: string) {
  return many(
    `SELECT p.*, u.username, u.public_id, u.display_name, f.created_at AS saved_at
     FROM favorites f
     JOIN products p ON p.id = f.product_id
     JOIN users u ON u.id = p.user_id
     WHERE f.user_id = ?
     ORDER BY f.created_at DESC`,
    userId,
  ).map((row) => ({ ...mapPublic(row), savedAt: str(row.saved_at) }));
}

export function isFollowing(followerId: string, sellerId: string) {
  return Boolean(one("SELECT 1 AS n FROM follows WHERE follower_id = ? AND seller_id = ?", followerId, sellerId));
}

export function followerCount(sellerId: string) {
  return num(one("SELECT COUNT(*) AS n FROM follows WHERE seller_id = ?", sellerId)?.n);
}

export function toggleFollow(followerId: string, sellerId: string) {
  if (!followerId || !sellerId || followerId === sellerId) return false;
  if (isFollowing(followerId, sellerId)) {
    db.prepare("DELETE FROM follows WHERE follower_id = ? AND seller_id = ?").run(followerId, sellerId);
    return false;
  }
  db.prepare("INSERT INTO follows (follower_id, seller_id, created_at) VALUES (?, ?, ?)").run(followerId, sellerId, new Date().toISOString());
  return true;
}

export function listFollowing(followerId: string) {
  return many(
    `SELECT u.username, u.public_id, u.display_name, f.created_at AS followed_at,
            (SELECT COUNT(*) FROM products p WHERE p.user_id = u.id AND p.status = 'published') AS listings
     FROM follows f
     JOIN users u ON u.id = f.seller_id
     WHERE f.follower_id = ?
     ORDER BY f.created_at DESC`,
    followerId,
  ).map((row) => ({
    username: str(row.username),
    displayName: str(row.display_name),
    followedAt: str(row.followed_at),
    listings: num(row.listings),
  }));
}

export type InteractionKind = "order" | "quote";

export type InteractionRecord = {
  id: string;
  publicRef: string;
  kind: InteractionKind;
  sourceId: string;
  productId: string;
  sellerId: string;
  buyerId: string | null;
  buyerEmail: string;
  buyerConfirmedAt: string | null;
  sellerConfirmedAt: string | null;
  createdAt: string;
  productTitle: string;
  username: string;
  sellerName: string;
};

export type ReviewRecord = {
  id: string;
  userId: string;
  sellerId: string;
  productId: string;
  interactionId: string;
  overall: number;
  asDescribed: number;
  communication: number;
  reliability: number;
  quality: number | null;
  body: string;
  images: string[];
  createdAt: string;
  displayName: string;
  productTitle: string;
  productSlug: string;
  publicRef: string;
  kind: InteractionKind;
};

function mapInteraction(row: Row): InteractionRecord {
  const kind: InteractionKind = row.kind === "quote" ? "quote" : "order";
  return {
    id: str(row.id),
    publicRef: str(row.public_ref),
    kind,
    sourceId: str(row.source_id),
    productId: str(row.product_id),
    sellerId: str(row.seller_id),
    buyerId: row.buyer_id ? str(row.buyer_id) : null,
    buyerEmail: str(row.buyer_email),
    buyerConfirmedAt: row.buyer_confirmed_at ? str(row.buyer_confirmed_at) : null,
    sellerConfirmedAt: row.seller_confirmed_at ? str(row.seller_confirmed_at) : null,
    createdAt: str(row.created_at),
    productTitle: str(row.product_title),
    username: str(row.username),
    sellerName: str(row.seller_name),
  };
}

const INTERACTION_SELECT = `
  SELECT i.*,
    COALESCE(p.title, 'Removed Twig') AS product_title,
    COALESCE(u.username, '') AS username,
    COALESCE(u.display_name, '') AS seller_name
  FROM interactions i
  LEFT JOIN products p ON p.id = i.product_id
  LEFT JOIN users u ON u.id = i.seller_id
`;

export function openInteraction(input: {
  kind: InteractionKind;
  sourceId: string;
  productId: string;
  sellerId: string;
  buyerId: string | null;
  buyerEmail: string;
  createdAt?: string;
}) {
  const existing = one("SELECT id, public_ref FROM interactions WHERE source_id = ?", input.sourceId);
  if (existing) return { id: str(existing.id), publicRef: str(existing.public_ref) };
  const id = freshId("int");
  const publicRef = nextCounter(db, "interaction", "IX-");
  db.prepare(
    `INSERT INTO interactions (
      id, public_ref, kind, source_id, product_id, seller_id, buyer_id, buyer_email, buyer_confirmed_at, seller_confirmed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
  ).run(id, publicRef, input.kind, input.sourceId, input.productId, input.sellerId, input.buyerId, input.buyerEmail.toLowerCase(), input.createdAt ?? new Date().toISOString());
  return { id, publicRef };
}

export function getInteraction(id: string) {
  const row = one(`${INTERACTION_SELECT} WHERE i.id = ?`, id);
  return row ? mapInteraction(row) : null;
}

export function getInteractionBySource(sourceId: string) {
  const row = one(`${INTERACTION_SELECT} WHERE i.source_id = ?`, sourceId);
  return row ? mapInteraction(row) : null;
}

export function listSellerInteractions(sellerId: string) {
  return many(`${INTERACTION_SELECT} WHERE i.seller_id = ? ORDER BY i.created_at DESC LIMIT 20`, sellerId).map(mapInteraction);
}

export function listBuyerInteractions(userId: string, email: string) {
  return many(
    `${INTERACTION_SELECT} WHERE i.buyer_id = ? OR lower(i.buyer_email) = ? ORDER BY i.created_at DESC LIMIT 50`,
    userId,
    email.toLowerCase(),
  ).map(mapInteraction);
}

export function listAllInteractions() {
  return many(`${INTERACTION_SELECT} ORDER BY i.created_at DESC LIMIT 100`).map(mapInteraction);
}

export function confirmInteractionParty(id: string, userId: string, email: string, side: "buyer" | "seller") {
  const row = one("SELECT * FROM interactions WHERE id = ?", id);
  if (!row) return false;
  const now = new Date().toISOString();
  if (side === "seller") {
    if (str(row.seller_id) !== userId) return false;
    db.prepare("UPDATE interactions SET seller_confirmed_at = COALESCE(seller_confirmed_at, ?) WHERE id = ?").run(now, id);
    return true;
  }
  const owns = (row.buyer_id && str(row.buyer_id) === userId) || str(row.buyer_email) === email.toLowerCase();
  if (!owns) return false;
  db.prepare("UPDATE interactions SET buyer_id = ?, buyer_confirmed_at = COALESCE(buyer_confirmed_at, ?) WHERE id = ?").run(userId, now, id);
  return true;
}

export function adminSetConfirmation(id: string, side: "buyer" | "seller", on: boolean) {
  const column = side === "buyer" ? "buyer_confirmed_at" : "seller_confirmed_at";
  const result = db.prepare(`UPDATE interactions SET ${column} = ? WHERE id = ?`).run(on ? new Date().toISOString() : null, id);
  return result.changes > 0;
}

export function sellerReviewSummary(sellerId: string) {
  const row = one("SELECT AVG(overall) AS average, COUNT(*) AS n FROM reviews WHERE seller_id = ?", sellerId);
  const count = num(row?.n);
  return { average: count > 0 ? num(row?.average) : null, count };
}

function readImages(value: unknown) {
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function mapReview(row: Row): ReviewRecord {
  const kind: InteractionKind = row.kind === "quote" ? "quote" : "order";
  return {
    id: str(row.id),
    userId: str(row.user_id),
    sellerId: str(row.seller_id),
    productId: str(row.product_id),
    interactionId: str(row.interaction_id),
    overall: num(row.overall),
    asDescribed: num(row.as_described),
    communication: num(row.communication),
    reliability: num(row.reliability),
    quality: row.quality == null || row.quality === "" ? null : num(row.quality),
    body: str(row.body),
    images: readImages(row.images_json),
    createdAt: str(row.created_at),
    displayName: str(row.display_name),
    productTitle: str(row.product_title),
    productSlug: str(row.product_slug),
    publicRef: str(row.public_ref),
    kind,
  };
}

const REVIEW_SELECT = `
  SELECT r.*, u.display_name, COALESCE(p.title, '') AS product_title, COALESCE(p.slug, '') AS product_slug, COALESCE(i.public_ref, '') AS public_ref, COALESCE(i.kind, 'order') AS kind
  FROM reviews r
  JOIN users u ON u.id = r.user_id
  LEFT JOIN products p ON p.id = r.product_id
  LEFT JOIN interactions i ON i.id = r.interaction_id
`;

export function listProductReviews(productId: string) {
  return many(`${REVIEW_SELECT} WHERE r.product_id = ? ORDER BY r.created_at DESC`, productId).map(mapReview);
}

export function listSellerReviews(sellerId: string) {
  return many(`${REVIEW_SELECT} WHERE r.seller_id = ? ORDER BY r.created_at DESC`, sellerId).map(mapReview);
}

export function listUserReviews(userId: string) {
  return many(`${REVIEW_SELECT} WHERE r.user_id = ? ORDER BY r.created_at DESC`, userId).map(mapReview);
}

export function listAllReviews() {
  return many(`${REVIEW_SELECT} ORDER BY r.created_at DESC LIMIT 100`).map(mapReview);
}

export function listReviewableInteractions(userId: string, email: string) {
  return many(
    `${INTERACTION_SELECT}
     WHERE i.buyer_confirmed_at IS NOT NULL
       AND (i.buyer_id = ? OR lower(i.buyer_email) = ?)
       AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.interaction_id = i.id)
     ORDER BY i.buyer_confirmed_at DESC`,
    userId,
    email.toLowerCase(),
  ).map(mapInteraction);
}

export function insertReview(input: {
  id: string;
  userId: string;
  sellerId: string;
  productId: string;
  interactionId: string;
  overall: number;
  asDescribed: number;
  communication: number;
  reliability: number;
  quality: number | null;
  body: string;
  images: string[];
}) {
  db.prepare(
    `INSERT INTO reviews (
      id, user_id, seller_id, product_id, interaction_id, overall, as_described, communication, reliability, quality, body, images_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.userId,
    input.sellerId,
    input.productId,
    input.interactionId,
    input.overall,
    input.asDescribed,
    input.communication,
    input.reliability,
    input.quality,
    input.body,
    JSON.stringify(input.images),
    new Date().toISOString(),
  );
}

export function updateReview(id: string, input: { overall: number; asDescribed: number; communication: number; reliability: number; quality: number | null; body: string }) {
  const result = db.prepare(
    `UPDATE reviews SET overall = ?, as_described = ?, communication = ?, reliability = ?, quality = ?, body = ? WHERE id = ?`,
  ).run(input.overall, input.asDescribed, input.communication, input.reliability, input.quality, input.body, id);
  return result.changes > 0;
}

export function reviewPlacement(id: string) {
  const row = one(
    `SELECT seller.username AS username, COALESCE(p.slug, '') AS slug
     FROM reviews r
     JOIN users seller ON seller.id = r.seller_id
     LEFT JOIN products p ON p.id = r.product_id
     WHERE r.id = ?`,
    id,
  );
  return row ? { username: str(row.username), slug: str(row.slug) } : null;
}

export function deleteReview(id: string) {
  const result = db.prepare("DELETE FROM reviews WHERE id = ?").run(id);
  return result.changes > 0;
}

export function updateDisplayName(id: string, displayName: string) {
  db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(displayName, id);
}

export function updateUserBio(id: string, bio: string) {
  db.prepare("UPDATE users SET bio = ? WHERE id = ?").run(bio, id);
}

export function listBrowseHistory(userId: string) {
  return many(
    `SELECT p.*, u.username, u.public_id, u.display_name, MAX(v.created_at) AS seen_at
     FROM page_views v
     JOIN products p ON p.id = v.product_id
     JOIN users u ON u.id = p.user_id
     WHERE v.user_id = ? AND p.user_id != ?
     GROUP BY p.id
     ORDER BY seen_at DESC
     LIMIT 30`,
    userId,
    userId,
  ).map((row) => ({ product: mapPublic(row), seenAt: str(row.seen_at) }));
}

export function listAllProducts() {
  settleDeactivations();
  return many(
    `SELECT p.*, u.username, u.public_id, u.display_name, u.email FROM products p JOIN users u ON u.id = p.user_id ORDER BY p.updated_at DESC`,
  ).map((row) => ({ ...mapProduct(row), username: str(row.username), publicId: str(row.public_id), displayName: str(row.display_name), email: str(row.email) }));
}

export type StoredLedgerEntry = {
  id: string;
  createdAt: string;
  orderId: string | null;
  sellerId: string;
  buyerId: string | null;
  account: LedgerAccount;
  entryType: LedgerEntryType;
  amountCents: number;
  currency: string;
  ownerKind: OwnerKind;
  ownerId: string;
  availableAt: string | null;
  memo: string;
};

export type MoneyOrder = {
  id: string;
  publicRef: string;
  sellerId: string;
  sellerName: string;
  buyerName: string;
  buyerPaidCents: number;
  stripeFeeCents: number;
  twigigiFeeCents: number;
  sellerNetCents: number;
  currency: string;
  paidAt: string | null;
  payoutEligibleAt: string | null;
  payoutCreatedAt: string | null;
  payoutCompletedAt: string | null;
  disputeStatus: string;
  bucket: MoneyBucket;
};

export type SellerBooks = {
  currency: string;
  buckets: Record<MoneyBucket, { cents: number; orders: MoneyOrder[] }>;
};

const EMPTY_BUCKETS = (): SellerBooks["buckets"] => ({
  protected: { cents: 0, orders: [] },
  available: { cents: 0, orders: [] },
  transit: { cents: 0, orders: [] },
  paid: { cents: 0, orders: [] },
});

function loadMoneyOrders(sellerId: string) {
  const rows = many(
    `SELECT o.id, o.public_ref, o.seller_id, o.buyer_name, o.currency, o.paid_at, o.payout_eligible_at,
            o.payout_created_at, o.payout_completed_at, o.dispute_status, o.payment_status, o.status,
            u.display_name AS seller_name,
            COALESCE(SUM(CASE WHEN l.account = 'processor' AND l.entry_type = 'PAYMENT' THEN l.amount_cents ELSE 0 END), 0) AS buyer_paid,
            COALESCE(SUM(CASE WHEN l.account = 'stripe' AND l.entry_type = 'STRIPE_FEE' THEN l.amount_cents ELSE 0 END), 0) AS stripe_fee,
            COALESCE(SUM(CASE WHEN l.account = 'operating' AND l.entry_type = 'TWIGIGI_FEE' THEN l.amount_cents ELSE 0 END), 0) AS twigigi_fee,
            COALESCE(SUM(CASE WHEN l.account = 'safeguarded' AND l.entry_type = 'SELLER_PAYABLE' THEN l.amount_cents ELSE 0 END), 0) AS seller_net
     FROM orders o
     JOIN users u ON u.id = o.seller_id
     LEFT JOIN ledger_entries l ON l.order_id = o.id
     WHERE (? = '' OR o.seller_id = ?)
       AND o.payment_flow = 'twigigi_checkout'
     GROUP BY o.id
     ORDER BY o.paid_at DESC`,
    sellerId,
    sellerId,
  );
  const now = Date.now();
  const orders: MoneyOrder[] = [];
  for (const row of rows) {
    const sellerNetCents = num(row.seller_net);
    if (sellerNetCents <= 0 && num(row.buyer_paid) <= 0) continue;
    const bucket = moneyBucket({
      paid: row.payment_status === "paid" || row.status === "paid" || row.status === "fulfilled",
      disputeOpen: str(row.dispute_status) === "open",
      payoutCreatedAt: row.payout_created_at ? str(row.payout_created_at) : null,
      payoutCompletedAt: row.payout_completed_at ? str(row.payout_completed_at) : null,
      payoutEligibleAt: row.payout_eligible_at ? str(row.payout_eligible_at) : null,
      now,
    });
    if (!bucket) continue;
    orders.push({
      id: str(row.id),
      publicRef: str(row.public_ref),
      sellerId: str(row.seller_id),
      sellerName: str(row.seller_name),
      buyerName: str(row.buyer_name),
      buyerPaidCents: num(row.buyer_paid),
      stripeFeeCents: num(row.stripe_fee),
      twigigiFeeCents: num(row.twigigi_fee),
      sellerNetCents,
      currency: str(row.currency || "CAD"),
      paidAt: row.paid_at ? str(row.paid_at) : null,
      payoutEligibleAt: row.payout_eligible_at ? str(row.payout_eligible_at) : null,
      payoutCreatedAt: row.payout_created_at ? str(row.payout_created_at) : null,
      payoutCompletedAt: row.payout_completed_at ? str(row.payout_completed_at) : null,
      disputeStatus: str(row.dispute_status) || "none",
      bucket,
    });
  }
  return orders;
}

function groupBooks(orders: MoneyOrder[]): SellerBooks {
  const buckets = EMPTY_BUCKETS();
  for (const order of orders) {
    buckets[order.bucket].orders.push(order);
    buckets[order.bucket].cents += order.sellerNetCents;
  }
  return { currency: orders[0]?.currency ?? "CAD", buckets };
}

export function sellerBooks(sellerId: string) {
  return groupBooks(loadMoneyOrders(sellerId));
}

export function allMoneyOrders() {
  return loadMoneyOrders("");
}

export function listLedger(orderId: string): StoredLedgerEntry[] {
  return many(`SELECT * FROM ledger_entries WHERE order_id = ? ORDER BY created_at ASC, id ASC`, orderId).map((row) => ({
    id: str(row.id),
    createdAt: str(row.created_at),
    orderId: row.order_id ? str(row.order_id) : null,
    sellerId: str(row.seller_id),
    buyerId: row.buyer_id ? str(row.buyer_id) : null,
    account: str(row.account) as LedgerAccount,
    entryType: str(row.entry_type) as LedgerEntryType,
    amountCents: num(row.amount_cents),
    currency: str(row.currency),
    ownerKind: str(row.owner_kind) as OwnerKind,
    ownerId: str(row.owner_id),
    availableAt: row.available_at ? str(row.available_at) : null,
    memo: str(row.memo),
  }));
}

export function platformBooks() {
  const rows = many(
    `SELECT l.account, COALESCE(SUM(l.amount_cents), 0) AS n, MAX(l.currency) AS currency
     FROM ledger_entries l
     JOIN orders o ON o.id = l.order_id AND o.payment_flow = 'twigigi_checkout'
     GROUP BY l.account`,
  );
  const byAccount: Record<string, number> = {};
  let currency = "CAD";
  for (const row of rows) {
    byAccount[str(row.account)] = num(row.n);
    if (row.currency) currency = str(row.currency);
  }
  return {
    currency,
    operatingCents: byAccount.operating ?? 0,
    safeguardedCents: byAccount.safeguarded ?? 0,
    transitCents: byAccount.transit ?? 0,
    paidOutCents: byAccount.external ?? 0,
    stripeFeeCents: byAccount.stripe ?? 0,
  };
}

export function listSellerAccounts() {
  const people = many(`SELECT id, display_name, email, username FROM users ORDER BY display_name ASC`);
  const orders = loadMoneyOrders("");
  return people.map((person) => {
    const id = str(person.id);
    return {
      id,
      displayName: str(person.display_name),
      email: str(person.email),
      username: str(person.username),
      books: groupBooks(orders.filter((order) => order.sellerId === id)),
    };
  });
}

function orderSellerNet(orderId: string) {
  const row = one(
    `SELECT COALESCE(SUM(amount_cents), 0) AS n FROM ledger_entries
     WHERE order_id = ? AND account = 'safeguarded' AND entry_type = 'SELLER_PAYABLE'`,
    orderId,
  );
  return num(row?.n);
}

export function startPayout(orderId: string) {
  const order = getOrder(orderId);
  if (!order) return { ok: false as const, error: "Order not found." };
  if (order.paymentFlow !== "twigigi_checkout") return { ok: false as const, error: "Payout does not apply. The seller received this payment directly." };
  if (order.paymentStatus !== "paid") return { ok: false as const, error: "This order is not paid." };
  if (order.disputeStatus === "open") return { ok: false as const, error: "A dispute is open. The payout stays held." };
  if (order.payoutCreatedAt) return { ok: false as const, error: "Payout already started." };
  if (!order.payoutEligibleAt || Date.parse(order.payoutEligibleAt) > Date.now()) {
    return { ok: false as const, error: "Protection has not ended yet." };
  }
  const net = orderSellerNet(orderId);
  if (net <= 0) return { ok: false as const, error: "Nothing to pay out." };
  try {
    db.exec("BEGIN");
    appendLedger(db, { orderId, sellerId: order.sellerId, buyerId: order.buyerId, currency: order.currency, lines: payoutJournal(net) });
    const result = db.prepare(
      `UPDATE orders SET payout_status = 'processing', payout_created_at = ?, payout_amount = ?
       WHERE id = ? AND payout_created_at IS NULL`,
    ).run(new Date().toISOString(), net, orderId);
    if (result.changes !== 1) throw new Error("Payout was already recorded.");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    const message = error instanceof Error ? error.message : "";
    if (message.includes("UNIQUE") || message.includes("already recorded")) return { ok: false as const, error: "Payout was already recorded." };
    return { ok: false as const, error: "Could not record the payout." };
  }
  return { ok: true as const };
}

export function completePayout(orderId: string) {
  const order = getOrder(orderId);
  if (!order) return { ok: false as const, error: "Order not found." };
  if (order.paymentFlow !== "twigigi_checkout") return { ok: false as const, error: "Payout does not apply. The seller received this payment directly." };
  if (!order.payoutCreatedAt || order.payoutCompletedAt) return { ok: false as const, error: "This payout is not on the way." };
  const net = orderSellerNet(orderId);
  if (net <= 0) return { ok: false as const, error: "Nothing to pay out." };
  try {
    db.exec("BEGIN");
    appendLedger(db, { orderId, sellerId: order.sellerId, buyerId: order.buyerId, currency: order.currency, lines: payoutCompletedJournal(net) });
    const result = db.prepare(
      `UPDATE orders SET payout_status = 'paid', payout_completed_at = ? WHERE id = ? AND payout_completed_at IS NULL`,
    ).run(new Date().toISOString(), orderId);
    if (result.changes !== 1) throw new Error("Payout was already completed.");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    const message = error instanceof Error ? error.message : "";
    if (message.includes("UNIQUE") || message.includes("already completed")) return { ok: false as const, error: "Payout was already completed." };
    return { ok: false as const, error: "Could not record the payout." };
  }
  return { ok: true as const };
}

export function setDispute(orderId: string, open: boolean) {
  const order = getOrder(orderId);
  if (!order) return { ok: false as const, error: "Order not found." };
  if (order.paymentFlow === "twigigi_checkout" && order.payoutCreatedAt) return { ok: false as const, error: "The payout has already left safeguarded funds." };
  const next = open ? "open" : "none";
  const current = open ? "none" : "open";
  try {
    db.exec("BEGIN");
    const result = db.prepare(`UPDATE orders SET dispute_status = ? WHERE id = ? AND dispute_status = ?`).run(next, orderId, current);
    if (result.changes !== 1) throw new Error("Dispute status did not change.");
    if (order.paymentFlow === "twigigi_checkout") {
      const lines: LedgerDraft[] = [
        {
          account: "safeguarded",
          entryType: open ? "DISPUTE_OPENED" : "DISPUTE_CLOSED",
          amountCents: 0,
          ownerKind: "seller",
          availableAt: order.payoutEligibleAt,
          memo: open ? "Dispute opened. Seller payout stays held." : "Dispute closed.",
        },
      ];
      appendLedger(db, { orderId, sellerId: order.sellerId, buyerId: order.buyerId, currency: order.currency, lines });
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    return { ok: false as const, error: error instanceof Error && error.message.includes("did not change") ? "That dispute is already recorded." : "Could not record the dispute." };
  }
  return { ok: true as const };
}

export function markFileSent(id: string, userId: string) {
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE orders SET file_sent_at = ?, fulfillment_state = 'sent', ready_at = COALESCE(NULLIF(ready_at, ''), ?)
     WHERE id = ? AND seller_id = ?`,
  ).run(now, now, id, userId);
}

export function setOrderFileIssue(id: string, issue: string) {
  db.prepare("UPDATE orders SET file_issue = ? WHERE id = ? AND fulfillment = 'digital'").run(issue.slice(0, 160), id);
}

export function setPaypalOrderId(orderId: string, paypalOrderId: string) {
  db.prepare("UPDATE orders SET paypal_order_id = ? WHERE id = ?").run(paypalOrderId, orderId);
}

export function setStripeAccount(userId: string, accountId: string, chargesEnabled: boolean) {
  db.prepare("UPDATE users SET stripe_account_id = ?, stripe_charges_enabled = ? WHERE id = ?").run(accountId, chargesEnabled ? 1 : 0, userId);
}

export function setOrderStripeAccount(orderId: string, accountId: string) {
  db.prepare("UPDATE orders SET stripe_account_id = ?, payment_provider = 'stripe' WHERE id = ?").run(accountId, orderId);
}

export function recordDirectFilePayment(orderId: string, provider: "paypal" | "stripe", paymentId: string) {
  const order = getOrder(orderId);
  if (!order || order.fulfillment !== "digital" || order.status === "canceled") return false;
  const paid = order.paymentStatus === "paid" || order.status === "paid" || order.status === "fulfilled";
  if (paid) return true;
  const paidAt = new Date().toISOString();
  const result = db.prepare(
    `UPDATE orders SET
       payment_status = 'paid',
       status = 'paid',
       paid_at = ?,
       review_state = 'accepted',
       payment_provider = ?,
       provider_payment_id = ?,
       buyer_payment = CASE WHEN ? = 'stripe' THEN 'card' ELSE 'paypal' END,
       payment_flow = 'seller_direct'
     WHERE id = ? AND status != 'canceled' AND (paid_at IS NULL OR paid_at = '')`,
  ).run(paidAt, provider, paymentId, provider, orderId);
  return result.changes > 0;
}

export function recordSellerPaypalPayment(orderId: string, captureId: string) {
  return recordDirectFilePayment(orderId, "paypal", captureId);
}

export function cancelUnpaidDigitalOrder(orderId: string) {
  const order = getOrder(orderId);
  if (!order || order.fulfillment !== "digital") return false;
  if (order.paymentStatus === "paid" || order.status === "paid" || order.status === "canceled") return false;
  const result = db.prepare(
    `UPDATE orders SET status = 'canceled', review_state = 'declined'
     WHERE id = ? AND payment_status != 'paid' AND status != 'canceled'`,
  ).run(orderId);
  if (result.changes > 0) releaseStock(order.productId, order.quantity);
  return result.changes > 0;
}

export function sellerReviewOrder(
  id: string,
  sellerId: string,
  decision: "accept" | "propose" | "decline",
  note = "",
  cents = 0,
) {
  const order = getOrder(id);
  if (!order || order.sellerId !== sellerId) return false;
  if (order.status === "fulfilled" || order.status === "canceled" || order.reviewState === "declined") return false;
  if (decision === "decline") {
    const result = db.prepare(`UPDATE orders SET review_state = 'declined', status = 'canceled' WHERE id = ? AND seller_id = ?`).run(id, sellerId);
    return result.changes > 0;
  }
  if (order.reviewState === "accepted" || fulfillmentDone(order.fulfillmentState)) return false;
  if (decision === "propose") {
    const result = db
      .prepare(`UPDATE orders SET review_state = 'changes', proposal_note = ?, proposal_cents = ? WHERE id = ? AND seller_id = ?`)
      .run(note, cents, id, sellerId);
    return result.changes > 0;
  }
  const result = db
    .prepare(`UPDATE orders SET review_state = 'accepted', proposal_note = '', proposal_cents = 0 WHERE id = ? AND seller_id = ?`)
    .run(id, sellerId);
  return result.changes > 0;
}

export function acceptOrderProposal(id: string) {
  const order = getOrder(id);
  if (!order || order.reviewState !== "changes" || order.status === "canceled") return false;
  if (order.proposalCents > 0) {
    const result = db
      .prepare(`UPDATE orders SET review_state = 'accepted', amount_cents = ?, total = ? WHERE id = ?`)
      .run(order.proposalCents, order.proposalCents, id);
    return result.changes > 0;
  }
  const result = db.prepare(`UPDATE orders SET review_state = 'accepted' WHERE id = ?`).run(id);
  return result.changes > 0;
}

export function acceptPlacedOrder(id: string) {
  db.prepare(`UPDATE orders SET review_state = 'accepted' WHERE id = ? AND review_state = 'requested'`).run(id);
}

function rollbackCashPickup(id: string, sellerId: string, order: OrderRecord) {
  if (order.status === "fulfilled" || order.fulfillmentState === "handed") {
    const next = order.paymentStatus === "paid" ? "paid" : "unpaid";
    const result = db
      .prepare(
        `UPDATE orders SET status = ?, fulfillment_state = 'ready'
         WHERE id = ? AND seller_id = ? AND (status = 'fulfilled' OR fulfillment_state = 'handed')`,
      )
      .run(next, id, sellerId);
    if (result.changes < 1) return false;
    db.prepare(`UPDATE interactions SET seller_confirmed_at = NULL WHERE source_id = ?`).run(id);
    return true;
  }
  if (order.fulfillmentState === "ready") {
    const result = db
      .prepare(
        `UPDATE orders SET fulfillment_state = '', ready_at = NULL, ship_carrier = '', ship_tracking = ''
         WHERE id = ? AND seller_id = ? AND fulfillment_state = 'ready'`,
      )
      .run(id, sellerId);
    return result.changes > 0;
  }
  if (order.pickupConfirmedAt) {
    const result = db.prepare(`UPDATE orders SET pickup_confirmed_at = NULL WHERE id = ? AND seller_id = ?`).run(id, sellerId);
    return result.changes > 0;
  }
  return false;
}

export function setSellerPickupTime(id: string, sellerId: string, pickupWindow: string, reschedule: boolean) {
  const order = getOrder(id);
  if (!order || order.sellerId !== sellerId) return false;
  if (!isCashMethod(order.buyerPayment) || order.fulfillment !== "pickup") return false;
  if (order.status === "canceled" || order.status === "fulfilled" || order.reviewState === "declined" || order.fulfillmentState === "handed") return false;
  if (!parsePickupChoice(pickupWindow)) return false;
  if (reschedule) {
    if (order.fulfillmentState !== "ready") return false;
  } else if (order.pickupConfirmedAt || order.fulfillmentState === "ready") {
    return false;
  }
  const result = db
    .prepare(
      `UPDATE orders SET
         pickup_window = ?,
         pickup_options = '',
         pickup_proposed_by = 'seller',
         pickup_confirmed_at = NULL,
         fulfillment_state = CASE WHEN ? = 1 THEN '' ELSE fulfillment_state END,
         ready_at = CASE WHEN ? = 1 THEN NULL ELSE ready_at END
       WHERE id = ? AND seller_id = ?`,
    )
    .run(pickupWindow, reschedule ? 1 : 0, reschedule ? 1 : 0, id, sellerId);
  return result.changes > 0;
}

export function confirmBuyerPickupTime(id: string, choice = "") {
  const order = getOrder(id);
  if (!order || order.pickupProposedBy !== "seller" || order.pickupConfirmedAt) return false;
  if (order.fulfillment !== "pickup" || order.status === "canceled" || order.status === "fulfilled" || order.reviewState === "declined") return false;
  if (order.fulfillmentState === "ready" || order.fulfillmentState === "handed") return false;
  const window = order.pickupOptions.length > 0 ? choice : order.pickupWindow;
  if (!parsePickupChoice(window)) return false;
  if (order.pickupOptions.length > 0 && !order.pickupOptions.includes(window)) return false;
  const result = db
    .prepare(
      `UPDATE orders SET pickup_window = ?, pickup_options = '', pickup_confirmed_at = ?, pickup_place = ?
       WHERE id = ? AND pickup_proposed_by = 'seller' AND pickup_confirmed_at IS NULL`,
    )
    .run(window, new Date().toISOString(), agreedPickupPlace(order.productId), id);
  return result.changes > 0;
}

export function setSellerPickupOptions(id: string, sellerId: string, times: string[]) {
  const order = getOrder(id);
  if (!order || order.sellerId !== sellerId) return false;
  if (!isCashMethod(order.buyerPayment) || order.fulfillment !== "pickup") return false;
  if (order.status === "canceled" || order.status === "fulfilled" || order.reviewState === "declined" || order.fulfillmentState === "handed" || order.fulfillmentState === "ready") return false;
  if (order.pickupConfirmedAt) return false;
  const unique = [...new Set(times.filter((time) => parsePickupChoice(time)))].slice(0, 6);
  if (unique.length < 1) return false;
  const result = db
    .prepare(
      `UPDATE orders SET pickup_options = ?, pickup_proposed_by = 'seller', pickup_confirmed_at = NULL
       WHERE id = ? AND seller_id = ? AND pickup_confirmed_at IS NULL`,
    )
    .run(JSON.stringify(unique), id, sellerId);
  return result.changes > 0;
}

export function requestAnotherPickupTime(id: string, pickupWindow: string) {
  const order = getOrder(id);
  if (!order || order.pickupProposedBy !== "seller" || order.pickupConfirmedAt) return false;
  if (order.fulfillment !== "pickup" || order.status === "canceled" || order.status === "fulfilled" || order.reviewState === "declined") return false;
  if (order.fulfillmentState === "ready" || order.fulfillmentState === "handed") return false;
  if (!parsePickupChoice(pickupWindow)) return false;
  const result = db
    .prepare(
      `UPDATE orders SET pickup_window = ?, pickup_options = '', pickup_proposed_by = 'buyer', pickup_confirmed_at = NULL
       WHERE id = ? AND pickup_proposed_by = 'seller' AND pickup_confirmed_at IS NULL`,
    )
    .run(pickupWindow, id);
  return result.changes > 0;
}

export function addPickupMessage(id: string, by: "buyer" | "seller", body: string) {
  const order = getOrder(id);
  if (!order || order.fulfillment !== "pickup") return false;
  if (order.status === "canceled" || order.status === "fulfilled" || order.reviewState === "declined") return false;
  const text = body.trim().slice(0, 500);
  if (text.length < 1) return false;
  const notes = [...order.pickupMessages, { by, body: text, createdAt: new Date().toISOString() }].slice(-20);
  const result = db.prepare("UPDATE orders SET pickup_messages = ? WHERE id = ?").run(JSON.stringify(notes), id);
  return result.changes > 0;
}

function agreedPickupPlace(productId: string) {
  const product = getProductById(productId);
  return listingPickupPlace(product?.pickupNote ?? "", product?.location ?? "");
}

export function confirmCashHandover(id: string, sellerId: string, requirePaid = false) {
  const order = getOrder(id);
  if (!order || order.sellerId !== sellerId) return false;
  if (!isCashMethod(order.buyerPayment) || order.fulfillment !== "pickup") return false;
  if (order.status === "canceled" || order.status === "fulfilled" || order.reviewState === "declined") return false;
  if (order.fulfillmentState !== "ready") return false;
  const paid = order.paymentStatus === "paid" || order.status === "paid";
  if (requirePaid && !paid) return false;
  const now = new Date().toISOString();
  if (!paid) {
    db.prepare(`UPDATE orders SET status = 'paid' WHERE id = ? AND seller_id = ? AND status = 'unpaid'`).run(id, sellerId);
    beginPaymentProtection(id);
  }
  const result = db
    .prepare(
      `UPDATE orders SET fulfillment_state = 'handed', status = 'fulfilled', ready_at = COALESCE(NULLIF(ready_at, ''), ?)
       WHERE id = ? AND seller_id = ?`,
    )
    .run(now, id, sellerId);
  if (result.changes < 1) return false;
  const interaction = one("SELECT id FROM interactions WHERE source_id = ?", id);
  if (interaction) db.prepare(`UPDATE interactions SET seller_confirmed_at = COALESCE(seller_confirmed_at, ?) WHERE id = ?`).run(now, str(interaction.id));
  return true;
}

export function rollbackOrderStatus(id: string, sellerId: string) {
  const order = getOrder(id);
  if (!order || order.sellerId !== sellerId) return false;
  if (order.status === "canceled" || order.reviewState === "declined") return false;
  if (isCashMethod(order.buyerPayment) && order.fulfillment === "pickup") return rollbackCashPickup(id, sellerId, order);
  if (order.status === "fulfilled") {
    const next = order.paymentStatus === "paid" ? "paid" : "unpaid";
    const result = db.prepare(`UPDATE orders SET status = ? WHERE id = ? AND seller_id = ? AND status = 'fulfilled'`).run(next, id, sellerId);
    if (result.changes < 1) return false;
    db.prepare(`UPDATE interactions SET seller_confirmed_at = NULL WHERE source_id = ?`).run(id);
    return true;
  }
  if (order.buyerReceivedAt) {
    const result = db.prepare(`UPDATE orders SET buyer_received_at = NULL WHERE id = ? AND seller_id = ?`).run(id, sellerId);
    if (result.changes < 1) return false;
    db.prepare(`UPDATE interactions SET buyer_confirmed_at = NULL WHERE source_id = ?`).run(id);
    return true;
  }
  if (order.fulfillmentState || order.fileSentAt) {
    const result = db
      .prepare(
        `UPDATE orders SET
           fulfillment_state = '',
           ship_carrier = '',
           ship_tracking = '',
           file_sent_at = NULL,
           pickup_confirmed_at = CASE WHEN pickup_confirmed_at IS NOT NULL AND pickup_confirmed_at = ready_at THEN NULL ELSE pickup_confirmed_at END,
           ready_at = NULL
         WHERE id = ? AND seller_id = ?`,
      )
      .run(id, sellerId);
    return result.changes > 0;
  }
  const paid = order.paymentStatus === "paid" || order.status === "paid";
  if (paid && paymentNeedsConfirm(order.buyerPayment)) {
    if (order.paymentFlow === "twigigi_checkout") return false;
    const result = db
      .prepare(
        `UPDATE orders SET
           status = CASE WHEN status = 'paid' THEN 'unpaid' ELSE status END,
           payment_status = 'unpaid',
           paid_at = NULL
         WHERE id = ? AND seller_id = ? AND payment_flow != 'twigigi_checkout'`,
      )
      .run(id, sellerId);
    return result.changes > 0;
  }
  return false;
}

export function confirmOrderPickupTime(id: string, sellerId: string) {
  const order = getOrder(id);
  if (!order || order.sellerId !== sellerId) return false;
  if (order.fulfillment !== "pickup" || order.status === "canceled" || order.reviewState === "declined") return false;
  if (order.pickupProposedBy === "seller") return false;
  if (order.pickupConfirmedAt) return true;
  const result = db
    .prepare(
      `UPDATE orders SET pickup_confirmed_at = ?, pickup_place = ?, pickup_options = ''
       WHERE id = ? AND seller_id = ? AND pickup_confirmed_at IS NULL`,
    )
    .run(new Date().toISOString(), agreedPickupPlace(order.productId), id, sellerId);
  return result.changes > 0;
}

export function confirmOrderPaymentReceived(id: string, sellerId: string) {
  const order = getOrder(id);
  if (!order || order.sellerId !== sellerId) return false;
  if (order.reviewState !== "accepted" || order.status === "canceled" || order.status === "fulfilled") return false;
  if (order.paymentStatus === "paid" || order.status === "paid") return true;
  db.prepare(`UPDATE orders SET status = 'paid' WHERE id = ? AND seller_id = ? AND status = 'unpaid'`).run(id, sellerId);
  beginPaymentProtection(id);
  return true;
}

export function setBuyerPaymentMethod(id: string, method: string) {
  const order = getOrder(id);
  if (!order || order.status === "canceled" || order.status === "fulfilled" || order.reviewState === "declined") return false;
  if (order.paymentStatus === "paid" || order.status === "paid") return false;
  const result = db
    .prepare(
      `UPDATE orders SET buyer_payment = ?, payment_status = 'unpaid'
       WHERE id = ? AND payment_status != 'paid' AND status NOT IN ('paid', 'fulfilled', 'canceled')`,
    )
    .run(method, id);
  return result.changes > 0;
}

export function recordBuyerPayment(id: string, method: string) {
  const order = getOrder(id);
  if (!order || order.status === "canceled" || order.status === "fulfilled" || order.reviewState === "declined") return false;
  if (order.depositCents > 0 && isCashMethod(order.buyerPayment)) {
    if (method === "card") return false;
    if (order.depositStatus === "paid" || order.depositStatus === "verifying") return false;
    if (order.depositMethod && order.depositMethod !== method) return false;
    const result = db.prepare(`UPDATE orders SET deposit_status = 'verifying', deposit_method = ? WHERE id = ? AND deposit_status != 'paid'`).run(method, id);
    return result.changes > 0;
  }
  if (isCashMethod(method) || isCashMethod(order.buyerPayment)) return false;
  if (order.paymentStatus === "paid" || order.paymentStatus === "verifying" || order.status === "paid") return false;
  if (order.buyerPayment && order.buyerPayment !== method) return false;
  if (!order.buyerPayment) db.prepare("UPDATE orders SET buyer_payment = ? WHERE id = ?").run(method, id);
  const result = db.prepare(`UPDATE orders SET payment_status = 'verifying' WHERE id = ? AND payment_status = 'unpaid'`).run(id);
  return result.changes > 0;
}

export function markOrderFulfillment(
  id: string,
  sellerId: string,
  state: "ready" | "sent",
  shipment?: { carrier: string; tracking: string },
) {
  const order = getOrder(id);
  if (!order || order.sellerId !== sellerId) return false;
  if (order.reviewState !== "accepted" || order.status === "canceled" || order.status === "fulfilled") return false;
  if (order.fulfillment === "digital") return false;
  if (state === "ready" && order.fulfillment !== "pickup") return false;
  if (state === "ready" && isCashMethod(order.buyerPayment) && !order.pickupConfirmedAt) return false;
  if (state === "ready" && order.depositCents > 0 && order.depositStatus !== "paid") return false;
  if (state === "sent" && !ships(order.fulfillment)) return false;
  const paid = order.paymentStatus === "paid" || order.status === "paid";
  if (paymentNeedsConfirm(order.buyerPayment) && !paid) return false;
  const now = new Date().toISOString();
  if (state === "sent") {
    const carrier = shipment?.carrier.trim() ?? "";
    const tracking = shipment?.tracking.trim() ?? "";
    if (carrier.length < 2 || tracking.length < 4) return false;
    const result = db
      .prepare(
        `UPDATE orders SET fulfillment_state = ?, ready_at = COALESCE(NULLIF(ready_at, ''), ?), ship_carrier = ?, ship_tracking = ?
         WHERE id = ? AND seller_id = ?`,
      )
      .run(state, now, carrier.slice(0, 40), tracking.slice(0, 40), id, sellerId);
    return result.changes > 0;
  }
  const result = db
    .prepare(
      `UPDATE orders SET fulfillment_state = ?, ready_at = COALESCE(NULLIF(ready_at, ''), ?), pickup_confirmed_at = COALESCE(pickup_confirmed_at, ?)
       WHERE id = ? AND seller_id = ?`,
    )
    .run(state, now, now, id, sellerId);
  return result.changes > 0;
}

function ships(fulfillment: string) {
  return fulfillment === "delivery" || fulfillment === "shipping";
}

export function confirmBuyerReceipt(id: string) {
  const order = getOrder(id);
  if (!order || order.status === "canceled" || order.reviewState === "declined") return false;
  const digitalReady = order.fulfillment === "digital" && order.fileLinks.length > 0 && (order.paymentStatus === "paid" || order.status === "paid" || order.status === "fulfilled");
  if (!fulfillmentDone(order.fulfillmentState) && !digitalReady) return false;
  const now = new Date().toISOString();
  db.prepare(`UPDATE orders SET buyer_received_at = COALESCE(NULLIF(buyer_received_at, ''), ?) WHERE id = ?`).run(now, id);
  db.prepare(`UPDATE interactions SET buyer_confirmed_at = COALESCE(buyer_confirmed_at, ?) WHERE source_id = ?`).run(now, id);
  return true;
}

export function completeSellerOrder(id: string, sellerId: string) {
  const order = getOrder(id);
  if (!order || order.sellerId !== sellerId || !orderCanComplete(order)) return false;
  const result = db.prepare(`UPDATE orders SET status = 'fulfilled' WHERE id = ? AND seller_id = ? AND status != 'fulfilled'`).run(id, sellerId);
  if (result.changes < 1) return false;
  const interaction = one("SELECT id FROM interactions WHERE source_id = ?", id);
  if (interaction) {
    db.prepare(`UPDATE interactions SET seller_confirmed_at = COALESCE(seller_confirmed_at, ?) WHERE id = ?`).run(new Date().toISOString(), str(interaction.id));
  }
  return true;
}

export function hasReview(interactionId: string) {
  return Boolean(one("SELECT id FROM reviews WHERE interaction_id = ?", interactionId));
}

export function updateOrderStatus(id: string, userId: string, status: OrderStatus) {
  const result = db
    .prepare(
      `UPDATE orders SET status = ?
       WHERE id = ? AND product_id IN (SELECT id FROM products WHERE user_id = ?)`,
    )
    .run(status, id, userId);
  const justPaid = result.changes > 0 && (status === "paid" || status === "fulfilled") ? beginPaymentProtection(id) : false;
  return { updated: result.changes > 0, justPaid };
}

export function quoteRequestKey(email: string, details: string) {
  return `${email.trim().toLowerCase()}\n${details.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

export function hasBillableQuote(productId: string, requestKey: string) {
  if (!requestKey.trim()) return false;
  return Boolean(one("SELECT 1 AS n FROM quotes WHERE product_id = ? AND request_key = ? AND billable = 1", productId, requestKey));
}

export function insertQuote(input: {
  id: string;
  productId: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  quantity: number;
  projectDetails: string;
  documents: { path: string; name: string }[];
  src: string;
  billable: boolean;
  requestKey: string;
  feeReason: string;
}) {
  db.prepare(
    `INSERT INTO quotes (
      id, product_id, name, email, phone, message, quantity, project_details, documents_json, status, src, created_at,
      billable, request_key, fee_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.productId,
    input.name,
    input.email,
    input.phone,
    input.message,
    input.quantity,
    input.projectDetails,
    JSON.stringify(input.documents),
    input.src,
    new Date().toISOString(),
    input.billable ? 1 : 0,
    input.requestKey,
    input.feeReason,
  );
}

const QUOTE_SELECT = `
  SELECT q.*, p.title AS product_title, p.slug AS product_slug, u.username, u.public_id
  FROM quotes q
  JOIN products p ON p.id = q.product_id
  JOIN users u ON u.id = p.user_id
`;

export function getQuote(id: string) {
  const row = one(`${QUOTE_SELECT} WHERE q.id = ?`, id);
  return row ? mapQuote(row) : null;
}

export function listBuyerQuotes(email: string) {
  return many(`${QUOTE_SELECT} WHERE lower(q.email) = ? ORDER BY q.created_at DESC LIMIT 100`, email.toLowerCase()).map(mapQuote);
}

export function listQuotes(userId: string, limit = 100) {
  const cap = Math.min(Math.max(Math.floor(limit), 1), 1000);
  return many(`${QUOTE_SELECT} WHERE p.user_id = ? ORDER BY q.created_at DESC LIMIT ?`, userId, cap).map(mapQuote);
}

export function saveQuoteOffer(
  id: string,
  userId: string,
  offer: { kind: "fixed" | "estimate"; cents: number; scope: string; note: string; timeline: string; validDays: number },
) {
  const sentAt = new Date().toISOString();
  const result = db
    .prepare(
      `UPDATE quotes SET offer_kind = ?, offer_cents = ?, offer_scope = ?, offer_note = ?, offer_timeline = ?, offer_valid_days = ?, offer_sent_at = ?, status = 'contacted'
       WHERE id = ? AND product_id IN (SELECT id FROM products WHERE user_id = ?)`,
    )
    .run(offer.kind, offer.cents, offer.scope, offer.note, offer.timeline, offer.validDays, sentAt, id, userId);
  return result.changes > 0;
}

export function updateQuoteStatus(id: string, userId: string, status: QuoteRecord["status"]) {
  const result = db
    .prepare(
      `UPDATE quotes SET status = ?
       WHERE id = ? AND product_id IN (SELECT id FROM products WHERE user_id = ?)`,
    )
    .run(status, id, userId);
  return result.changes > 0;
}

export function insertMessage(input: {
  id: string;
  productId: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  src: string;
}) {
  db.prepare(
    `INSERT INTO messages (id, product_id, name, email, phone, message, status, src, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
  ).run(
    input.id,
    input.productId,
    input.name,
    input.email,
    input.phone,
    input.message,
    input.src,
    new Date().toISOString(),
  );
}

const MESSAGE_SELECT = `
  SELECT m.*, p.title AS product_title, p.slug AS product_slug, u.username, u.public_id
  FROM messages m
  JOIN products p ON p.id = m.product_id
  JOIN users u ON u.id = p.user_id
`;

export function getMessage(id: string) {
  const row = one(`${MESSAGE_SELECT} WHERE m.id = ?`, id);
  return row ? mapMessage(row) : null;
}

export function listMessages(userId: string) {
  return many(`${MESSAGE_SELECT} WHERE p.user_id = ? ORDER BY m.created_at DESC LIMIT 12`, userId).map(mapMessage);
}

export function updateMessageStatus(id: string, userId: string, status: MessageRecord["status"]) {
  const result = db
    .prepare(
      `UPDATE messages SET status = ?
       WHERE id = ? AND product_id IN (SELECT id FROM products WHERE user_id = ?)`,
    )
    .run(status, id, userId);
  return result.changes > 0;
}

function seedIfEmpty() {
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = one("SELECT id FROM users WHERE id = 'usr_ava'");
    if (existing) {
      db.exec("COMMIT");
      return;
    }
    const now = "2026-10-01T15:00:00.000Z";
    const passwordHash = bcrypt.hashSync("planter-demo", 10);
    db.prepare(
      "INSERT INTO users (id, email, password_hash, username, public_id, display_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("usr_ava", "ava@twigigi.demo", passwordHash, "ava", allocatePublicId(), "Ava Chen", now);

    const insert = db.prepare(
      `INSERT INTO products (
        id, user_id, slug, title, description, price_cents, currency, location, video_url,
        pickup_enabled, pickup_note, delivery_enabled, delivery_radius_km, delivery_fee_cents,
        shipping_enabled, shipping_fee_cents, shipping_note, cta, contact_email, contact_phone,
        status, images_json, view_count, created_at, updated_at
      ) VALUES (?, 'usr_ava', ?, ?, ?, ?, 'CAD', 'Edmonton, Alberta', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    );

    insert.run(
      "prd_cedar",
      "cedar-planter",
      "Cedar planter box",
      "A solid cedar planter, 36 inches long, built for Alberta winters. Untreated wood with a linseed finish and drainage included. Made to order in small batches.",
      12800,
      1,
      "Pickup in Windermere. We'll text a two-hour window after you order. The street address stays private.",
      1,
      25,
      1800,
      0,
      null,
      "",
      "buy",
      "ava@twigigi.demo",
      "780-555-0148",
      "published",
      JSON.stringify(["/seed/cedar-1.jpg", "/seed/cedar-2.jpg"]),
      now,
      now,
    );

    insert.run(
      "prd_bench",
      "landscape",
      "Landscape service",
      "Seasonal lawn care, garden beds, and planting for Edmonton yards. Tell me the lot size and what you want done.",
      null,
      0,
      "",
      0,
      null,
      null,
      0,
      null,
      "",
      "quote",
      "ava@twigigi.demo",
      "780-555-0148",
      "published",
      JSON.stringify(["/seed/deck-1.jpg"]),
      now,
      "2026-10-08T15:00:00.000Z",
    );

    insert.run(
      "prd_wreath",
      "wreath-workshop",
      "Holiday wreath workshop",
      "A two-hour evening workshop for cedar and dried-flower wreaths. Still a draft.",
      4500,
      1,
      "Southwest Edmonton. Address shared after you write.",
      0,
      null,
      null,
      0,
      null,
      "",
      "contact",
      "ava@twigigi.demo",
      "780-555-0148",
      "draft",
      JSON.stringify(["/seed/wreath-1.jpg"]),
      now,
      "2026-10-18T15:00:00.000Z",
    );
    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The statement error may already have ended the transaction.
    }
    const message = error instanceof Error ? error.message : "";
    if (message.includes("UNIQUE") || message.includes("constraint")) return;
    throw error;
  }
}

function ensureDemoFile() {
  if (one("SELECT id FROM products WHERE id = 'prd_consult' AND user_id = 'usr_ava'")) {
    db.prepare("DELETE FROM twig_bills WHERE product_id = 'prd_consult'").run();
    eraseProduct("prd_consult");
  }
  if (!one("SELECT id FROM users WHERE id = 'usr_ava'")) return;
  const now = "2026-10-12T15:00:00.000Z";
  const file = "https://twigigi.com/seed/garden-bed-plan.pdf";
  if (!one("SELECT id FROM products WHERE id = 'prd_plan'")) {
    db.prepare(
      `INSERT INTO products (
        id, user_id, slug, title, description, price_cents, currency, location,
        cta, status, images_json, button_label, payment_methods, paypal_email,
        category_kind, category_group, category, file_links,
        require_name, require_phone, seller_contact_mode, seller_contact,
        demo, billing_status, auto_renew, created_at, updated_at
      ) VALUES (
        'prd_plan', 'usr_ava', 'garden-bed-plan', ?, ?, 1200, 'CAD', '',
        'file', 'published', ?, 'Get the file', ?, 'ava@twigigi.demo',
        'product', 'digital-file', 'digital-file', ?,
        0, 0, 'email', 'ava@twigigi.demo',
        1, 'legacy_review', 0, ?, ?
      )`,
    ).run(
      "Garden bed plan",
      "A one-page layout for a home garden bed: sun, spacing, and what to plant together. The file is emailed after payment.",
      JSON.stringify(["/seed/consult-1.jpg"]),
      JSON.stringify(["paypal"]),
      JSON.stringify([file]),
      now,
      now,
    );
  }
  db.prepare(
    `UPDATE products SET
      slug = 'garden-bed-plan',
      title = 'Garden bed plan',
      description = ?,
      price_cents = 1200,
      currency = 'CAD',
      location = '',
      cta = 'file',
      status = 'published',
      images_json = ?,
      button_label = 'Get the file',
      payment_methods = ?,
      paypal_email = 'ava@twigigi.demo',
      category_kind = 'product',
      category_group = 'digital-file',
      category = 'digital-file',
      file_links = ?,
      file_password = '',
      require_name = 0,
      require_phone = 0,
      pickup_enabled = 0,
      delivery_enabled = 0,
      shipping_enabled = 0,
      onsite_enabled = 0,
      seller_contact_mode = 'email',
      seller_contact = 'ava@twigigi.demo',
      zelle_contact = '',
      demo = 1,
      fee_exempt = 0,
      updated_at = ?
     WHERE id = 'prd_plan' AND user_id = 'usr_ava'`,
  ).run(
    "A one-page layout for a home garden bed: sun, spacing, and what to plant together. The file is emailed after payment.",
    JSON.stringify(["/seed/consult-1.jpg"]),
    JSON.stringify(["paypal"]),
    JSON.stringify([file]),
    new Date().toISOString(),
  );
  const ava = one("SELECT username FROM users WHERE id = 'usr_ava'");
  const publicId = str(ava?.username).toLowerCase();
  if (!publicId) return;
  try {
    updateTag(`seller:${publicId}`);
    updateTag(`product:${publicId}:garden-consult`);
    updateTag(`product:${publicId}:garden-bed-plan`);
  } catch {
    // Cache tags are not ready while the database module is loading.
  }
}

function ensureDemoReviews() {
  const product = (slug: string) =>
    one(
      `SELECT p.id AS id, p.user_id AS seller_id
       FROM products p JOIN users u ON u.id = p.user_id
       WHERE lower(u.username) = 'ava' AND p.slug = ?`,
      slug,
    );
  const cedar = product("cedar-planter");
  const bench = product("landscape") ?? product("garden-bench");
  if (!cedar && !bench) return;
  const expected = (cedar ? 3 : 0) + (bench ? 2 : 0);
  const seeded = one("SELECT COUNT(*) AS n FROM reviews WHERE id LIKE 'rev_demo_%'");
  if (num(seeded?.n) >= expected) return;
  const passwordHash = bcrypt.hashSync(`${crypto.randomUUID()}${crypto.randomUUID()}`, 10);
  const people = [
    ["usr_demo_maya", "maya.hale@twigigi.demo", "maya-hale", "Maya Hale", "2026-09-02T15:00:00.000Z"],
    ["usr_demo_owen", "owen.park@twigigi.demo", "owen-park", "Owen Park", "2026-09-04T15:00:00.000Z"],
    ["usr_demo_lina", "lina.cho@twigigi.demo", "lina-cho", "Lina Cho", "2026-09-06T15:00:00.000Z"],
    ["usr_demo_noah", "noah.reid@twigigi.demo", "noah-reid", "Noah Reid", "2026-09-08T15:00:00.000Z"],
    ["usr_demo_priya", "priya.shah@twigigi.demo", "priya-shah", "Priya Shah", "2026-09-10T15:00:00.000Z"],
  ] as const;
  const insertUser = db.prepare(
    `INSERT INTO users (id, email, password_hash, username, public_id, display_name, role, created_at)
     SELECT ?, ?, ?, ?, ?, ?, 'user', ?
     WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = ? OR lower(email) = lower(?) OR lower(username) = lower(?))`,
  );
  for (const [id, email, username, displayName, createdAt] of people) {
    insertUser.run(id, email, passwordHash, username, allocatePublicId(), displayName, createdAt, id, email, username);
  }
  const insertInteraction = db.prepare(
    `INSERT INTO interactions (
      id, public_ref, kind, source_id, product_id, seller_id, buyer_id, buyer_email, buyer_confirmed_at, seller_confirmed_at, created_at
    ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM interactions WHERE id = ? OR source_id = ? OR public_ref = ?)`,
  );
  const insertReview = db.prepare(
    `INSERT INTO reviews (
      id, user_id, seller_id, product_id, interaction_id, overall, as_described, communication, reliability, quality, body, images_json, created_at
    ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?
      WHERE NOT EXISTS (SELECT 1 FROM reviews WHERE id = ? OR interaction_id = ?)`,
  );
  const reviews = [
    cedar && {
      id: "rev_demo_cedar_1",
      userId: "usr_demo_maya",
      email: "maya.hale@twigigi.demo",
      productId: str(cedar.id),
      sellerId: str(cedar.seller_id),
      interactionId: "int_demo_cedar_1",
      publicRef: "IX-D01",
      kind: "order",
      overall: 5,
      asDescribed: 5,
      communication: 5,
      reliability: 5,
      quality: null,
      body: "Solid cedar, and the drainage actually works. It sat outside through a wet week and the wood still looks clean.",
      at: "2026-09-14T18:00:00.000Z",
    },
    cedar && {
      id: "rev_demo_cedar_2",
      userId: "usr_demo_owen",
      email: "owen.park@twigigi.demo",
      productId: str(cedar.id),
      sellerId: str(cedar.seller_id),
      interactionId: "int_demo_cedar_2",
      publicRef: "IX-D02",
      kind: "order",
      overall: 5,
      asDescribed: 5,
      communication: 5,
      reliability: 4,
      quality: null,
      body: "Exactly as described. Pickup was easy, and Ava answered the size questions the same day.",
      at: "2026-09-28T18:00:00.000Z",
    },
    cedar && {
      id: "rev_demo_cedar_3",
      userId: "usr_demo_lina",
      email: "lina.cho@twigigi.demo",
      productId: str(cedar.id),
      sellerId: str(cedar.seller_id),
      interactionId: "int_demo_cedar_3",
      publicRef: "IX-D03",
      kind: "order",
      overall: 4,
      asDescribed: 4,
      communication: 5,
      reliability: 5,
      quality: null,
      body: "Beautiful planter. A little heavier than I expected, but the finish is even and it fits the entry.",
      at: "2026-10-09T18:00:00.000Z",
    },
    bench && {
      id: "rev_demo_bench_1",
      userId: "usr_demo_noah",
      email: "noah.reid@twigigi.demo",
      productId: str(bench.id),
      sellerId: str(bench.seller_id),
      interactionId: "int_demo_bench_1",
      publicRef: "IX-D04",
      kind: "quote",
      overall: 5,
      asDescribed: 5,
      communication: 5,
      reliability: 5,
      quality: 5,
      body: "Built to the length I asked for. Communication stayed clear from the quote through pickup.",
      at: "2026-09-20T18:00:00.000Z",
    },
    bench && {
      id: "rev_demo_bench_2",
      userId: "usr_demo_priya",
      email: "priya.shah@twigigi.demo",
      productId: str(bench.id),
      sellerId: str(bench.seller_id),
      interactionId: "int_demo_bench_2",
      publicRef: "IX-D05",
      kind: "quote",
      overall: 5,
      asDescribed: 5,
      communication: 5,
      reliability: 5,
      quality: 5,
      body: "Sturdy, and the wood choice was explained properly. It has lived outside since the week it arrived.",
      at: "2026-10-16T18:00:00.000Z",
    },
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const review of reviews) {
      const buyer = one("SELECT id FROM users WHERE id = ?", review.userId);
      if (!buyer) continue;
      insertInteraction.run(
        review.interactionId,
        review.publicRef,
        review.kind,
        review.interactionId,
        review.productId,
        review.sellerId,
        review.userId,
        review.email,
        review.at,
        review.at,
        review.at,
        review.interactionId,
        review.interactionId,
        review.publicRef,
      );
      insertReview.run(
        review.id,
        review.userId,
        review.sellerId,
        review.productId,
        review.interactionId,
        review.overall,
        review.asDescribed,
        review.communication,
        review.reliability,
        review.quality,
        review.body,
        review.at,
        review.id,
        review.interactionId,
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The statement error may already have ended the transaction.
    }
    throw error;
  }
}

function ensureLandscapeDemo() {
  db.prepare(
    `UPDATE products SET
      slug = 'landscape',
      title = 'Landscape service',
      description = ?,
      images_json = ?,
      pickup_enabled = 0,
      delivery_enabled = 0,
      onsite_enabled = 1,
      pickup_note = '',
      category_kind = 'service',
      category_group = 'lawn-outdoor-services',
      category = 'landscaping'
     WHERE id = 'prd_bench' AND (title = 'Custom garden bench' OR slug = 'garden-bench')`,
  ).run(
    "Seasonal lawn care, garden beds, and planting for Edmonton yards. Tell me the lot size and what you want done.",
    JSON.stringify(["/seed/consult-1.jpg"]),
  );
  db.prepare(
    `UPDATE products SET onsite_enabled = 1, category_kind = 'service', category_group = 'lawn-outdoor-services', category = 'landscaping'
     WHERE id = 'prd_bench' AND slug = 'landscape' AND (category_kind IS NULL OR category_kind = '' OR category_kind = 'product')`,
  ).run();
  db.prepare(
    `UPDATE products SET images_json = ?
     WHERE id = 'prd_bench' AND slug = 'landscape' AND images_json = ?`,
  ).run(JSON.stringify(["/seed/deck-1.jpg"]), JSON.stringify(["/seed/consult-1.jpg"]));
}

function ensureAvaDemoDetails() {
  const pickup = "Weekdays, between 4:00 PM and 7:00 PM | Weekends, anytime (8am - 8pm)";
  db.prepare("UPDATE products SET pickup_time = ? WHERE id = 'prd_cedar' AND user_id = 'usr_ava' AND pickup_time = ''").run(pickup);
  db.prepare(
    `UPDATE products SET
      payment_methods = ?,
      interac_email = 'ava@twigigi.demo',
      interac_question = 'What city is pickup in?',
      interac_password = 'Edmonton'
     WHERE id = 'prd_cedar' AND user_id = 'usr_ava' AND (payment_methods = '[]' OR payment_methods = '' OR payment_methods IS NULL)`,
  ).run(JSON.stringify(["interac", "cash_pickup"]));
  db.prepare(
    `UPDATE products SET seller_contact = 'ava@twigigi.demo', seller_contact_mode = 'email'
     WHERE user_id = 'usr_ava' AND (seller_contact IS NULL OR seller_contact = '')`,
  ).run();
  db.prepare(
    "UPDATE products SET pickup_time = ? WHERE id = 'prd_wreath' AND user_id = 'usr_ava' AND pickup_enabled = 1 AND pickup_time = ''",
  ).run("Thursday, between 6:00 PM and 8:00 PM");
  db.prepare(
    `UPDATE products SET pickup_note = ?
     WHERE id = 'prd_cedar' AND user_id = 'usr_ava' AND pickup_note = ?`,
  ).run(
    "Pickup in Windermere. The street address stays private until the order is confirmed.",
    "Pickup in Windermere. We'll text a two-hour window after you order. The street address stays private.",
  );
}

function ensureAvaTee() {
  if (!one("SELECT id FROM users WHERE id = 'usr_ava'")) return;
  const now = "2026-10-20T15:00:00.000Z";
  const description = "A cotton T-shirt printed with the name you enter. Choose a size, then pick local pickup in Edmonton or shipping within Canada.";
  const personalization = JSON.stringify({
    enabled: true,
    proof: false,
    fields: [{ id: "name", kind: "text", label: "Name to print", help: "The name to print on the shirt.", required: true, maxLength: 40 }],
  });
  const images = JSON.stringify(["/seed/tee-1.jpg", "/seed/tee-2.jpg", "/seed/tee-3.jpg"]);
  const options = JSON.stringify([{ name: "Size", values: ["S", "M", "L", "XL", "XXL"] }]);
  const methods = JSON.stringify(["interac", "cash_pickup"]);
  const pickup = "Weekdays, between 4:00 PM and 7:00 PM | Weekends, anytime (8am - 8pm)";
  if (!one("SELECT id FROM products WHERE id = 'prd_tee'") && !one("SELECT id FROM products WHERE user_id = 'usr_ava' AND lower(slug) = 'custom-t-shirt'")) {
    db.prepare(
      `INSERT INTO products (
        id, user_id, slug, title, description, price_cents, currency, location,
        pickup_enabled, pickup_note, pickup_time, cta, contact_email,
        status, button_label, has_options, same_price, options_json,
        payment_methods, interac_email, interac_question, interac_password,
        category_kind, category_group, category,
        require_name, require_email, require_phone, seller_contact_mode, seller_contact,
        demo, billing_status, auto_renew, created_at, updated_at
      ) VALUES (
        'prd_tee', 'usr_ava', 'custom-t-shirt', 'Custom T-shirt', ?, 4200, 'CAD', 'Edmonton, Alberta',
        1, ?, ?, 'buy', 'ava@twigigi.demo',
        'published', 'Buy now', 1, 1, ?,
        ?, 'ava@twigigi.demo', 'What city is pickup in?', 'Edmonton',
        'product', 'handmade-custom', 'custom-clothing',
        1, 1, 1, 'email', 'ava@twigigi.demo',
        1, 'legacy_review', 0, ?, ?
      )`,
    ).run(
      description,
      "Pickup in southwest Edmonton. The street address stays private until the order is confirmed.",
      pickup,
      options,
      methods,
      now,
      now,
    );
  }
  db.prepare(
    `UPDATE products SET
      slug = 'custom-t-shirt',
      title = 'Custom T-shirt',
      description = ?,
      price_cents = 4200,
      currency = 'CAD',
      location = 'Edmonton, Alberta',
      pickup_enabled = 1,
      pickup_note = ?,
      pickup_time = ?,
      delivery_enabled = 0,
      shipping_enabled = 1,
      shipping_fee_cents = 800,
      shipping_note = 'Ships within Canada.',
      onsite_enabled = 0,
      cta = 'buy',
      contact_email = 'ava@twigigi.demo',
      status = 'published',
      images_json = ?,
      button_label = 'Buy now',
      has_options = 1,
      same_price = 1,
      options_json = ?,
      payment_methods = ?,
      interac_email = 'ava@twigigi.demo',
      interac_question = 'What city is pickup in?',
      interac_password = 'Edmonton',
      category_kind = 'product',
      category_group = 'handmade-custom',
      category = 'custom-clothing',
      require_name = 1,
      require_email = 1,
      require_phone = 1,
      seller_contact_mode = 'email',
      seller_contact = 'ava@twigigi.demo',
      zelle_contact = '',
      demo = 1,
      fee_exempt = 0,
      billing_status = 'legacy_review',
      auto_renew = 0,
      custom_product = 1,
      buyer_upload = 0,
      personalization_json = ?
     WHERE id = 'prd_tee' AND user_id = 'usr_ava'`,
  ).run(
    description,
    "Pickup in southwest Edmonton. The street address stays private until the order is confirmed.",
    pickup,
    images,
    options,
    methods,
    personalization,
  );
  const ava = one("SELECT username FROM users WHERE id = 'usr_ava'");
  const publicId = str(ava?.username).toLowerCase();
  if (!publicId) return;
  try {
    updateTag(`seller:${publicId}`);
    updateTag(`product:${publicId}:custom-t-shirt`);
  } catch {
    // Cache tags are not ready while the database module is loading.
  }
}

function ensureAvaDesk() {
  if (!one("SELECT id FROM users WHERE id = 'usr_ava'")) return;
  const now = "2026-10-22T15:00:00.000Z";
  const description = "A light oak office desk for local pickup in Edmonton. The street address stays private until the order is confirmed.";
  const images = JSON.stringify(["/seed/desk-1.jpg"]);
  const methods = JSON.stringify(["interac", "cash_pickup"]);
  const pickup = "Weekdays, between 4:00 PM and 7:00 PM | Weekends, anytime (8am - 8pm)";
  if (!one("SELECT id FROM products WHERE id = 'prd_desk'") && !one("SELECT id FROM products WHERE user_id = 'usr_ava' AND lower(slug) = 'office-desk'")) {
    db.prepare(
      `INSERT INTO products (
        id, user_id, slug, title, description, price_cents, currency, location,
        pickup_enabled, pickup_note, pickup_time, cta, contact_email,
        status, images_json, button_label, payment_methods, interac_email, interac_question, interac_password,
        category_kind, category_group, category,
        require_name, require_email, require_phone, seller_contact_mode, seller_contact,
        demo, billing_status, auto_renew, created_at, updated_at
      ) VALUES (
        'prd_desk', 'usr_ava', 'office-desk', 'Office desk', ?, 18000, 'CAD', 'Edmonton, Alberta',
        1, ?, ?, 'buy', 'ava@twigigi.demo',
        'published', ?, 'Buy now', ?, 'ava@twigigi.demo', 'What city is pickup in?', 'Edmonton',
        'product', 'office-business', 'office-furniture',
        1, 1, 1, 'email', 'ava@twigigi.demo',
        1, 'legacy_review', 0, ?, ?
      )`,
    ).run(
      description,
      "Pickup in southwest Edmonton. The street address stays private until the order is confirmed.",
      pickup,
      images,
      methods,
      now,
      now,
    );
  }
  db.prepare(
    `UPDATE products SET
      slug = 'office-desk',
      title = 'Office desk',
      description = ?,
      price_cents = 18000,
      currency = 'CAD',
      location = 'Edmonton, Alberta',
      pickup_enabled = 1,
      pickup_note = ?,
      pickup_time = ?,
      delivery_enabled = 0,
      shipping_enabled = 0,
      shipping_fee_cents = NULL,
      shipping_note = '',
      onsite_enabled = 0,
      remote_enabled = 0,
      cta = 'buy',
      contact_email = 'ava@twigigi.demo',
      status = 'published',
      images_json = ?,
      button_label = 'Buy now',
      has_options = 0,
      options_json = '[]',
      payment_methods = ?,
      interac_email = 'ava@twigigi.demo',
      interac_question = 'What city is pickup in?',
      interac_password = 'Edmonton',
      category_kind = 'product',
      category_group = 'office-business',
      category = 'office-furniture',
      require_name = 1,
      require_email = 1,
      require_phone = 1,
      seller_contact_mode = 'email',
      seller_contact = 'ava@twigigi.demo',
      custom_product = 0,
      buyer_upload = 0,
      personalization_json = '',
      demo = 1,
      fee_exempt = 0,
      billing_status = 'legacy_review',
      auto_renew = 0
     WHERE id = 'prd_desk' AND user_id = 'usr_ava'`,
  ).run(
    description,
    "Pickup in southwest Edmonton. The street address stays private until the order is confirmed.",
    pickup,
    images,
    methods,
  );
}

function ensureBalloonGarlandDemo() {
  if (!one("SELECT id FROM users WHERE id = 'usr_ava'")) return;
  const now = "2026-10-26T15:00:00.000Z";
  const description = [
    "Order at least 48 hours ahead.",
    "",
    "A ready-to-hang balloon garland for local pickup. Choose a size, then tap a color.",
    "",
    "Small is about 4 feet ($75). Medium is about 6 feet ($100). Large is about 8 feet ($125).",
    "",
    "Pay with Interac e-Transfer. The money goes straight to the seller.",
  ].join("\n");
  const images = JSON.stringify(["/seed/balloons/blush.png"]);
  const options = [
    { name: "Size", values: ["Small", "Medium", "Large"] },
    { name: "Color", values: ["Blush", "Sage", "Cream", "Gold", "Navy"] },
  ];
  const sizePrice: Record<string, number> = { Small: 7500, Medium: 10000, Large: 12500 };
  const variants = optionCombinations(options).map((values) => ({
    key: variantKey(values),
    priceCents: sizePrice[values[0]] ?? 7500,
    available: true,
    sku: "",
  }));
  const optionsJson = JSON.stringify(options);
  const variantsJson = JSON.stringify(variants);
  const methods = JSON.stringify(["interac"]);
  const pickupNote = "Pickup in southwest Edmonton. The street address stays private until the order is confirmed.";
  const pickup = "Weekdays, between 4:00 PM and 7:00 PM | Weekends, anytime (8am - 8pm)";
  if (!one("SELECT id FROM products WHERE id = 'prd_garland'") && !one("SELECT id FROM products WHERE user_id = 'usr_ava' AND lower(slug) = 'balloon-garland'")) {
    db.prepare(
      `INSERT INTO products (
        id, user_id, slug, title, description, price_cents, currency, location,
        pickup_enabled, pickup_note, pickup_time, cta, contact_email,
        status, images_json, button_label, has_options, same_price, options_json, variants_json,
        payment_methods, interac_email, interac_question, interac_password,
        category_kind, category_group, category,
        require_name, require_email, require_phone, seller_contact_mode, seller_contact,
        demo, billing_status, auto_renew, created_at, updated_at
      ) VALUES (
        'prd_garland', 'usr_ava', 'balloon-garland', 'Grab & Go balloon garland', ?, 7500, 'CAD', 'Edmonton, Alberta',
        1, ?, ?, 'buy', 'ava@twigigi.demo',
        'published', ?, 'Buy now', 1, 0, ?, ?,
        ?, 'ava@twigigi.demo', 'What city is pickup in?', 'Edmonton',
        'product', 'handmade-custom', 'handmade-crafts',
        1, 1, 1, 'email', 'ava@twigigi.demo',
        1, 'legacy_review', 0, ?, ?
      )`,
    ).run(description, pickupNote, pickup, images, optionsJson, variantsJson, methods, now, now);
  }
  db.prepare(
    `UPDATE products SET
      slug = 'balloon-garland',
      title = 'Grab & Go balloon garland',
      description = ?,
      price_cents = 7500,
      currency = 'CAD',
      location = 'Edmonton, Alberta',
      pickup_enabled = 1,
      pickup_note = ?,
      pickup_time = ?,
      pickup_lead_hours = 48,
      delivery_enabled = 0,
      shipping_enabled = 0,
      shipping_fee_cents = NULL,
      shipping_note = '',
      onsite_enabled = 0,
      remote_enabled = 0,
      at_location_enabled = 0,
      cta = 'buy',
      contact_email = 'ava@twigigi.demo',
      status = 'published',
      images_json = ?,
      button_label = 'Buy now',
      has_options = 1,
      same_price = 0,
      options_json = ?,
      variants_json = ?,
      payment_methods = ?,
      interac_email = 'ava@twigigi.demo',
      interac_question = 'What city is pickup in?',
      interac_password = 'Edmonton',
      category_kind = 'product',
      category_group = 'handmade-custom',
      category = 'handmade-crafts',
      require_name = 1,
      require_email = 1,
      require_phone = 1,
      seller_contact_mode = 'email',
      seller_contact = 'ava@twigigi.demo',
      custom_product = 0,
      buyer_upload = 0,
      personalization_json = '',
      demo = 1,
      fee_exempt = 0,
      billing_status = 'legacy_review',
      auto_renew = 0
     WHERE id = 'prd_garland' AND user_id = 'usr_ava'`,
  ).run(description, pickupNote, pickup, images, optionsJson, variantsJson, methods);
  const ava = one("SELECT username FROM users WHERE id = 'usr_ava'");
  const publicId = str(ava?.username).toLowerCase();
  if (!publicId) return;
  try {
    updateTag(`seller:${publicId}`);
    updateTag(`product:${publicId}:balloon-garland`);
  } catch {
    // Cache tags are not ready while the database module is loading.
  }
}

function ensureMobileHomeDemo() {
  if (!one("SELECT id FROM users WHERE id = 'usr_ava'")) return;
  const now = "2026-10-24T15:00:00.000Z";
  const description = "A manufactured home for an Edmonton-area lot. Share the size you need and where it should be set up. The quote covers the home, delivery, and setup.";
  const images = JSON.stringify(["/seed/mobile-home-1.jpg"]);
  const form = JSON.stringify({
    askName: true,
    askPhone: true,
    askCompany: false,
    askAddress: true,
    askQuantity: false,
    items: [],
    questions: [
      { id: "size", label: "What size of home do you need?", required: true, answer: "text", choices: [] },
      { id: "site", label: "Where should it be delivered?", required: true, answer: "text", choices: [] },
    ],
    terms: "",
  });
  if (!one("SELECT id FROM products WHERE id = 'prd_mobile'") && !one("SELECT id FROM products WHERE user_id = 'usr_ava' AND lower(slug) = 'mobile-home'")) {
    db.prepare(
      `INSERT INTO products (
        id, user_id, slug, title, description, price_cents, currency, location,
        delivery_enabled, onsite_enabled, cta, contact_email, contact_phone,
        status, images_json, button_label, quote_form_json,
        category_kind, category_group, category,
        require_name, require_email, require_phone, seller_contact_mode, seller_contact,
        demo, quote_fee_exempt, billing_status, auto_renew, created_at, updated_at
      ) VALUES (
        'prd_mobile', 'usr_ava', 'mobile-home', 'Mobile home', ?, 8900000, 'CAD', 'Edmonton, Alberta',
        1, 1, 'quote', 'ava@twigigi.demo', '780-555-0148',
        'published', ?, 'Request a Quote', ?,
        'service', 'property-real-estate', 'other-property-services',
        1, 1, 1, 'email', 'ava@twigigi.demo',
        1, 1, 'legacy_review', 0, ?, ?
      )`,
    ).run(description, images, form, now, now);
  }
  db.prepare(
    `UPDATE products SET
      slug = 'mobile-home',
      title = 'Mobile home',
      description = ?,
      price_cents = 8900000,
      currency = 'CAD',
      location = 'Edmonton, Alberta',
      pickup_enabled = 0,
      delivery_enabled = 1,
      shipping_enabled = 0,
      onsite_enabled = 1,
      remote_enabled = 0,
      at_location_enabled = 0,
      cta = 'quote',
      contact_email = 'ava@twigigi.demo',
      contact_phone = '780-555-0148',
      status = 'published',
      images_json = ?,
      button_label = 'Request a Quote',
      quote_form_json = ?,
      category_kind = 'service',
      category_group = 'property-real-estate',
      category = 'other-property-services',
      payment_methods = '[]',
      require_name = 1,
      require_email = 1,
      require_phone = 1,
      seller_contact_mode = 'email',
      seller_contact = 'ava@twigigi.demo',
      quote_price_mode = 'starting',
      quote_price_max_cents = NULL,
      quote_price_unit = 'custom',
      quote_price_unit_custom = 'home',
      demo = 1,
      fee_exempt = 0,
      quote_fee_exempt = 1,
      billing_status = 'legacy_review',
      auto_renew = 0
     WHERE id = 'prd_mobile' AND user_id = 'usr_ava'`,
  ).run(description, images, form);
  const ava = one("SELECT username FROM users WHERE id = 'usr_ava'");
  const publicId = str(ava?.username).toLowerCase();
  if (!publicId) return;
  try {
    updateTag(`seller:${publicId}`);
    updateTag(`product:${publicId}:mobile-home`);
  } catch {
    // Cache tags are not ready while the database module is loading.
  }
}

function ensureCustomStylingDemo() {
  if (!one("SELECT id FROM users WHERE id = 'usr_ava'")) return;
  const now = "2026-10-28T15:00:00.000Z";
  const description = [
    "Custom balloon styling for an event in Edmonton. Share the date, the venue, and the look you want.",
    "",
    "The seller replies to confirm the date and the deposit. Sending this request does not reserve the date.",
  ].join("\n");
  const images = JSON.stringify(["/seed/events/blush.jpg", "/seed/events/sage.jpg", "/seed/events/navy.jpg"]);
  const form = JSON.stringify({
    askName: true,
    askPhone: true,
    askCompany: false,
    askAddress: false,
    askQuantity: false,
    items: [],
    questions: [
      { id: "date", label: "Event date", required: true, answer: "date", choices: [] },
      { id: "type", label: "Event type", required: true, answer: "choice", choices: ["Birthday", "Wedding", "Baby shower", "Corporate event", "Other"] },
      { id: "venue", label: "Venue", required: true, answer: "text", choices: [] },
      { id: "needs", label: "What do you need?", required: true, answer: "checks", choices: ["Balloon garland", "Balloon arch", "Backdrop", "Centerpieces", "Welcome sign", "Ceiling install"] },
      { id: "theme", label: "Color or theme", required: true, answer: "text", choices: [] },
      { id: "photos", label: "Reference photos", required: false, answer: "file", choices: [] },
      { id: "budget", label: "Budget", required: true, answer: "choice", choices: ["$250–$400", "$400–$700", "$700–$1,200", "$1,200 and up"] },
    ],
    terms: "The seller will reply to confirm the date and the deposit. This request does not reserve the date.",
  });
  if (!one("SELECT id FROM products WHERE id = 'prd_styling'") && !one("SELECT id FROM products WHERE user_id = 'usr_ava' AND lower(slug) = 'custom-styling'")) {
    db.prepare(
      `INSERT INTO products (
        id, user_id, slug, title, description, price_cents, currency, location,
        onsite_enabled, cta, contact_email, contact_phone,
        status, images_json, button_label, quote_form_json,
        category_kind, category_group, category,
        require_name, require_email, require_phone, seller_contact_mode, seller_contact,
        demo, quote_fee_exempt, billing_status, auto_renew, created_at, updated_at
      ) VALUES (
        'prd_styling', 'usr_ava', 'custom-styling', 'Custom event styling', ?, NULL, 'CAD', 'Edmonton, Alberta',
        1, 'quote', 'ava@twigigi.demo', '780-555-0148',
        'published', ?, 'Request a Quote', ?,
        'service', 'events-entertainment', 'decoration',
        1, 1, 1, 'email', 'ava@twigigi.demo',
        1, 1, 'legacy_review', 0, ?, ?
      )`,
    ).run(description, images, form, now, now);
  }
  db.prepare(
    `UPDATE products SET
      slug = 'custom-styling',
      title = 'Custom event styling',
      description = ?,
      price_cents = NULL,
      currency = 'CAD',
      location = 'Edmonton, Alberta',
      pickup_enabled = 0,
      delivery_enabled = 0,
      shipping_enabled = 0,
      onsite_enabled = 1,
      remote_enabled = 0,
      at_location_enabled = 0,
      cta = 'quote',
      contact_email = 'ava@twigigi.demo',
      contact_phone = '780-555-0148',
      status = 'published',
      images_json = ?,
      button_label = 'Request a Quote',
      quote_form_json = ?,
      category_kind = 'service',
      category_group = 'events-entertainment',
      category = 'decoration',
      payment_methods = '[]',
      require_name = 1,
      require_email = 1,
      require_phone = 1,
      seller_contact_mode = 'email',
      seller_contact = 'ava@twigigi.demo',
      quote_price_mode = 'custom',
      quote_price_max_cents = NULL,
      quote_price_unit = '',
      quote_price_unit_custom = '',
      demo = 1,
      fee_exempt = 0,
      quote_fee_exempt = 1,
      billing_status = 'legacy_review',
      auto_renew = 0
     WHERE id = 'prd_styling' AND user_id = 'usr_ava'`,
  ).run(description, images, form);
  const ava = one("SELECT username FROM users WHERE id = 'usr_ava'");
  const publicId = str(ava?.username).toLowerCase();
  if (!publicId) return;
  try {
    updateTag(`seller:${publicId}`);
    updateTag(`product:${publicId}:custom-styling`);
  } catch {
    // Cache tags are not ready while the database module is loading.
  }
}

function ensureCurrentDemoTwigs() {
  const ids = ["prd_cedar", "prd_bench", "prd_wreath", "prd_plan", "prd_tee", "prd_desk", "prd_mobile", "prd_garland", "prd_styling"];
  const mark = db.prepare("UPDATE products SET demo = 1 WHERE id = ? AND user_id = 'usr_ava'");
  for (const id of ids) mark.run(id);
  db.prepare(
    `UPDATE products SET
      cta = 'buy',
      category_kind = 'product',
      category_group = 'garden-outdoor',
      category = 'planters-gardening',
      payment_methods = ?,
      interac_email = 'ava@twigigi.demo',
      zelle_contact = '',
      seller_contact_mode = 'email',
      seller_contact = 'ava@twigigi.demo',
      pickup_enabled = 1
     WHERE id = 'prd_cedar' AND user_id = 'usr_ava'`,
  ).run(JSON.stringify(["interac", "cash_pickup"]));
  db.prepare(
    `UPDATE products SET
      interac_question = 'What city is pickup in?',
      interac_password = 'Edmonton'
     WHERE id = 'prd_cedar' AND user_id = 'usr_ava' AND interac_question = ''`,
  ).run();
  db.prepare(
    `UPDATE products SET
      cta = 'quote',
      category_kind = 'service',
      category_group = 'lawn-outdoor-services',
      category = 'landscaping',
      onsite_enabled = 1,
      pickup_enabled = 0,
      delivery_enabled = 0,
      shipping_enabled = 0,
      payment_methods = '[]',
      zelle_contact = '',
      seller_contact_mode = 'email',
      seller_contact = 'ava@twigigi.demo',
      quote_fee_exempt = 1,
      quote_form_json = ?
     WHERE id = 'prd_bench' AND user_id = 'usr_ava'`,
  ).run(JSON.stringify({
    askName: true,
    askPhone: true,
    askCompany: false,
    askAddress: true,
    askQuantity: false,
    items: [],
    questions: [
      { id: "postal", label: "Postal code", required: true, answer: "text", choices: [] },
      { id: "scope", label: "What should the quote cover?", required: true, answer: "text", choices: [] },
    ],
    terms: "",
  }));
  db.prepare(
    `UPDATE products SET
      seller_contact_mode = 'email',
      seller_contact = 'ava@twigigi.demo',
      zelle_contact = ''
     WHERE id = 'prd_wreath' AND user_id = 'usr_ava'`,
  ).run();
  db.prepare(
    `UPDATE products SET billing_status = 'legacy_review', auto_renew = 0
     WHERE user_id = 'usr_ava' AND demo = 1 AND status = 'published' AND fee_exempt = 0
       AND NOT EXISTS (
         SELECT 1 FROM twig_bills
         WHERE twig_bills.product_id = products.id AND kind = 'listing' AND status = 'paid'
       )`,
  ).run();
}

function ensureDemoCategories() {
  const rows = [
    ["prd_cedar", "product", "garden-outdoor", "planters-gardening"],
    ["prd_bench", "service", "lawn-outdoor-services", "landscaping"],
  ];
  for (const [id, kind, group, item] of rows) {
    db.prepare(
      `UPDATE products SET category_kind = ?, category_group = ?, category = ?
       WHERE id = ? AND (category_group IS NULL OR category_group = '')`,
    ).run(kind, group, item, id);
  }
}

function fitsUsername(value: string) {
  return USERNAME_PATTERN.test(value) && !isPrivateUsername(value) && !RESERVED_USERNAMES.has(value);
}

function freshPublicId(taken: Set<string>) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = `u${randomBytes(6).toString("hex")}`;
    if (!taken.has(id)) {
      taken.add(id);
      return id;
    }
  }
  throw new Error("Could not assign a user ID.");
}

function freshUsername(displayName: string, taken: Set<string>) {
  const base = slugify(displayName).slice(0, 24);
  let candidate = fitsUsername(base) ? base : "member";
  let n = 2;
  while (taken.has(candidate)) {
    candidate = `${(fitsUsername(base) ? base : "member").slice(0, 26)}${n}`;
    n += 1;
  }
  taken.add(candidate);
  return candidate;
}

function ensurePublicIds() {
  const rows = many("SELECT id, username, display_name, public_id FROM users");
  const taken = new Set<string>();
  for (const row of rows) {
    const username = str(row.username).toLowerCase();
    const publicId = str(row.public_id).toLowerCase();
    if (username) taken.add(username);
    if (publicId) taken.add(publicId);
  }
  for (const row of rows) {
    if (str(row.public_id)) continue;
    const id = str(row.id);
    const username = str(row.username).toLowerCase();
    if (isPrivateUsername(username)) {
      const handle = freshUsername(str(row.display_name), taken);
      db.prepare("UPDATE users SET public_id = ?, username = ? WHERE id = ?").run(username, handle, id);
    } else {
      const publicId = freshPublicId(taken);
      db.prepare("UPDATE users SET public_id = ? WHERE id = ?").run(publicId, id);
    }
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_public_id_nocase ON users(lower(public_id))");
}

seedIfEmpty();
ensureDemoFile();
ensureLandscapeDemo();
ensureDemoReviews();
ensureDemoCategories();
ensureAvaDemoDetails();
ensureAvaTee();
ensureAvaDesk();
ensureBalloonGarlandDemo();
ensureMobileHomeDemo();
ensureCustomStylingDemo();
ensureCurrentDemoTwigs();
ensurePublicIds();
voidWaivedOpenFees();
if (dbInitLockHeld) {
  try { fs.unlinkSync(dbInitLockPath); } catch { /* already gone */ }
}
