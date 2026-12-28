"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type RefObject } from "react";
import { centsToInput } from "@/lib/format";
import type { NewPageDraft } from "@/lib/new-page-draft";
import type { Product, ProductOption, ProductVariant } from "@/lib/types";
import { MAX_VALUES, OPTION_NAMES, normalizeVariants, variantLabel } from "@/lib/variants";
import { buttonClass, ghostClass, inputClass, labelClass } from "@/components/ui";
import { PersonalizationEditor } from "@/components/personalization-editor";
import { readPersonalization } from "@/lib/personalization";
import { CA_PROVINCES, US_STATES, joinLocation, lookupCurrentPlace, lookupIpPlace, splitLocation } from "@/lib/places";
import { cashDepositProblem, isCashMethod, parsePaymentMethods, paymentsForCountry, paymentsForDigitalFile, paypalMeName, venmoProfileUrl, venmoUsernameFrom } from "@/lib/payments";

let pendingStripePopup: Window | null = null;

export function holdStripePopup(popup: Window | null) {
  if (pendingStripePopup && pendingStripePopup !== popup) pendingStripePopup.close();
  pendingStripePopup = popup;
}

export function consumeStripePopup() {
  const popup = pendingStripePopup;
  pendingStripePopup = null;
  return popup;
}

export type PaymentDefaults = {
  interac: string;
  venmo: string;
  paypalMe: string;
  paypalEmail: string;
};

function readOptions(seed: NewPageDraft | null, product?: Product): ProductOption[] {
  let saved: ProductOption[] = [];
  if (seed) {
    try {
      saved = JSON.parse(seed.fields.optionsJson || "[]") as ProductOption[];
    } catch {
      saved = [];
    }
  } else {
    saved = product?.options ?? [];
  }
  return OPTION_NAMES.map((name) => ({
    name,
    values: saved.find((item) => item.name.toLowerCase() === name.toLowerCase())?.values.slice(0, MAX_VALUES) ?? [],
  }));
}

function readVariants(seed: NewPageDraft | null, product?: Product): ProductVariant[] {
  if (!seed) return product?.variants ?? [];
  try {
    const parsed = JSON.parse(seed.fields.variantsJson || "[]") as ProductVariant[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function StripeSetupLink({ url, live }: { url: string; live: boolean }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!url) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      const field = document.createElement("textarea");
      field.value = url;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.left = "-9999px";
      document.body.append(field);
      field.select();
      ok = document.execCommand("copy");
      field.remove();
    }
    setCopied(ok);
    if (ok) window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className="mt-3">
      {url ? (
        <button type="button" onClick={() => void copy()} className={`${ghostClass} w-full sm:w-auto`}>
          <span>{copied ? "Copied" : "Copy link for setting up"}</span>
        </button>
      ) : (
        <p className="text-sm text-muted">Save this draft to get the Twig link.</p>
      )}
      {url ? <p className="mt-2 break-all text-sm text-ink">{url}</p> : null}
      <p className="mt-2 text-sm text-muted">Paste this link into Stripe’s Your website field.</p>
      <Image src="/help/stripe-website-field.png" alt="Stripe’s Your website field. Paste the Twig link into this box." width={468} height={135} className="mt-2 h-auto w-full rounded-xl border border-line" />
      {url && !live ? <p className="mt-2 text-sm text-muted">Publish this Twig so Stripe can open the page.</p> : null}
    </div>
  );
}

export function BuyOfferFields({
  product,
  errors,
  seed = null,
  onChange,
  digital = false,
  stripeReady = false,
  stripeStarted = false,
  stripeCountry = "CA",
  stripeNotice = "",
  stripeReason = "",
  pending = false,
  paymentDefaults,
  twigUrl = "",
}: {
  product?: Product;
  errors?: Record<string, string>;
  seed?: NewPageDraft | null;
  onChange?: () => void;
  digital?: boolean;
  stripeReady?: boolean;
  stripeStarted?: boolean;
  stripeCountry?: "CA" | "US";
  stripeNotice?: "" | "setup" | "error";
  stripeReason?: string;
  pending?: boolean;
  paymentDefaults?: PaymentDefaults;
  twigUrl?: string;
}) {
  const seededOptions = readOptions(seed, product);
  const [price, setPrice] = useState(seed?.fields.price ?? centsToInput(product?.priceCents ?? null));
  const [salePrice, setSalePrice] = useState(seed?.fields.salePrice ?? centsToInput(product?.salePriceCents ?? null));
  const [unlimited, setUnlimited] = useState(seed ? seed.fields.quantityMode !== "limited" : product?.quantityAvailable == null);
  const [samePrice, setSamePrice] = useState(seed ? seed.fields.samePrice !== "0" : (product?.samePrice ?? true));
  const [options, setOptions] = useState<ProductOption[]>(seededOptions);
  const [variants, setVariants] = useState<ProductVariant[]>(() => readVariants(seed, product));
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(seededOptions.map((option) => [option.name, option.values.length > 0])),
  );
  const [variable, setVariable] = useState(seed ? seed.fields.hasOptions === "1" : Boolean(product?.hasOptions && product.options.some((item) => item.values.length > 0)));
  const personalization = readPersonalization(
    seed?.fields.personalizationJson || (product ? JSON.stringify(product.personalization) : ""),
    seed ? seed.fields.customProduct === "1" && (seed.checks.buyerUpload === true || seed.fields.buyerUpload === "1") : Boolean(product?.buyerUpload),
  );
  const [pickup, setPickup] = useState(seed ? (seed.checks.pickupEnabled ?? true) : (product?.pickupEnabled ?? true));
  const [leadHoursInput, setLeadHoursInput] = useState(seed?.fields.pickupLeadHours ?? (product?.pickupLeadHours ? String(product.pickupLeadHours) : ""));
  const [bufferHoursInput, setBufferHoursInput] = useState(seed?.fields.paymentBufferHours ?? (product?.paymentBufferHours ? String(product.paymentBufferHours) : ""));
  const leadHoursValue = leadHoursInput.trim() === "" ? 0 : /^\d+$/.test(leadHoursInput.trim()) ? Number(leadHoursInput.trim()) : null;
  const bufferHoursValue = bufferHoursInput.trim() === "" ? 0 : /^\d+$/.test(bufferHoursInput.trim()) ? Number(bufferHoursInput.trim()) : null;
  const bufferConflict = bufferHoursValue != null && bufferHoursValue > 0 && leadHoursValue != null && leadHoursValue <= bufferHoursValue;
  const [ship, setShip] = useState(seed ? seed.checks.shippingEnabled === true : Boolean(product?.deliveryEnabled || product?.shippingEnabled));
  const initialLocation = digital ? "" : seed?.fields.location ?? product?.location ?? "";
  const [payCountry, setPayCountry] = useState(() => splitLocation(initialLocation).country);
  const [methods, setMethods] = useState(() =>
    parsePaymentMethods(seed?.fields.paymentMethods ?? JSON.stringify(product?.paymentMethods ?? []), splitLocation(initialLocation).country, digital),
  );
  const [cardUrl, setCardUrl] = useState(seed?.fields.cardPaymentUrl ?? product?.cardPaymentUrl ?? "");
  const [interacEmail, setInteracEmail] = useState(seed?.fields.interacEmail ?? product?.interacEmail ?? "");
  const [interacQuestion, setInteracQuestion] = useState(seed?.fields.interacQuestion ?? product?.interacQuestion ?? "");
  const [interacPassword, setInteracPassword] = useState(seed?.fields.interacPassword ?? product?.interacPassword ?? "");
  const [venmoUsername, setVenmoUsername] = useState(seed?.fields.venmoUsername ?? product?.venmoUsername ?? "");
  const [paypalEmail, setPaypalEmail] = useState(() => {
    if (seed) return seed.fields.paypalEmail ?? "";
    if (product) return product.paypalEmail ?? "";
    return digital ? paymentDefaults?.paypalEmail ?? "" : "";
  });
  const [pickupDeposit, setPickupDeposit] = useState(seed?.fields.pickupDeposit ?? (centsToInput(product?.pickupDepositCents ?? 0) || "0"));
  const [allowCardDeposit, setAllowCardDeposit] = useState(seed?.fields.allowCardDeposit ? seed.fields.allowCardDeposit !== "0" : (product?.allowCardDeposit ?? true));
  const [paypalMe, setPaypalMe] = useState(() => {
    const saved = seed?.fields.paypalMe ?? product?.paypalMe ?? "";
    if (paypalMeName(saved)) return saved;
    if (!digital) return saved;
    const fromCard = seed?.fields.cardPaymentUrl ?? product?.cardPaymentUrl ?? "";
    return paypalMeName(fromCard) ? fromCard : "";
  });
  const [deliveryArea, setDeliveryArea] = useState(seed?.fields.shippingNote ?? product?.shippingNote ?? "");
  const [sellerMode, setSellerMode] = useState<"phone" | "email">(() => {
    if (seed) return seed.fields.sellerContactMode === "phone" ? "phone" : "email";
    return product?.sellerContactMode === "phone" ? "phone" : "email";
  });
  const [sellerContact, setSellerContact] = useState(seed?.fields.sellerContact ?? product?.sellerContact ?? "");
  const methodsRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLInputElement>(null);
  const interacRef = useRef<HTMLInputElement>(null);
  const venmoRef = useRef<HTMLInputElement>(null);
  const paypalRef = useRef<HTMLInputElement>(null);
  const sellerRef = useRef<HTMLInputElement>(null);
  const poke = useRef(false);
  const pokeCard = useRef(false);
  const pokeInterac = useRef(false);
  const pokeVenmo = useRef(false);
  const pokePaypal = useRef(false);
  const notify = useRef(onChange);
  notify.current = onChange;
  const seen = useRef(false);
  useEffect(() => {
    if (!seen.current) {
      seen.current = true;
      return;
    }
    notify.current?.();
  }, [price, salePrice, unlimited, samePrice, options, variants, enabled, variable, pickup, ship, leadHoursInput, bufferHoursInput, methods, cardUrl, interacEmail, interacQuestion, interacPassword, venmoUsername, paypalMe, paypalEmail, deliveryArea, sellerContact, sellerMode, pickupDeposit, allowCardDeposit]);
  useEffect(() => {
    const allowed = new Set((digital ? paymentsForDigitalFile() : paymentsForCountry(payCountry)).map((method) => method.id));
    setMethods((current) => {
      const next = current.filter((id) => allowed.has(id));
      return next.length === current.length ? current : next;
    });
  }, [payCountry, digital]);
  useEffect(() => {
    if (pickup || digital) return;
    setMethods((current) => {
      const next = current.filter((id) => !isCashMethod(id));
      if (next.length === current.length) return current;
      poke.current = true;
      return next;
    });
  }, [pickup, digital]);
  useEffect(() => {
    if (!poke.current) return;
    poke.current = false;
    methodsRef.current?.dispatchEvent(new Event("input", { bubbles: true }));
    if (pokeCard.current) {
      pokeCard.current = false;
      cardRef.current?.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (pokeInterac.current) {
      pokeInterac.current = false;
      interacRef.current?.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (pokeVenmo.current) {
      pokeVenmo.current = false;
      venmoRef.current?.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (pokePaypal.current) {
      pokePaypal.current = false;
      paypalRef.current?.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }, [methods]);
  const sellerModeSeen = useRef(sellerMode);
  useEffect(() => {
    if (sellerModeSeen.current === sellerMode) return;
    sellerModeSeen.current = sellerMode;
    sellerRef.current?.dispatchEvent(new Event("input", { bubbles: true }));
  }, [sellerMode]);

  function chooseSeller(mode: "phone" | "email") {
    setSellerMode(mode);
    setSellerContact("");
  }

  const defaultsRef = useRef(paymentDefaults);
  defaultsRef.current = paymentDefaults;

  function fillSavedPayment(id: string) {
    const defaults = defaultsRef.current;
    if (!defaults) return;
    if (id === "interac") setInteracEmail((current) => (current.trim() ? current : defaults.interac));
    if (id === "venmo") setVenmoUsername((current) => (current.trim() ? current : defaults.venmo));
    if (id === "paypal" && !digital) setPaypalMe((current) => (current.trim() ? current : defaults.paypalMe));
    if (id === "paypal" && digital) setPaypalEmail((current) => (current.trim() ? current : defaults.paypalEmail));
  }

  useEffect(() => {
    if (digital) return;
    if (methods.includes("interac")) fillSavedPayment("interac");
    if (methods.includes("venmo")) fillSavedPayment("venmo");
    if (methods.includes("paypal")) fillSavedPayment("paypal");
    // Fill an already selected method once. Later edits stay under the seller's control.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleMethod(id: string) {
    if (!pickup && isCashMethod(id)) return;
    const turningOn = !methods.includes(id);
    poke.current = true;
    if (id === "card") pokeCard.current = true;
    if (id === "interac") pokeInterac.current = true;
    if (id === "venmo") pokeVenmo.current = true;
    if (id === "paypal") pokePaypal.current = true;
    if (turningOn) fillSavedPayment(id);
    setMethods((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }
  const baseCents = parseDollars(price) ?? product?.priceCents ?? 0;
  const filled = options.filter((option) => enabled[option.name] && option.values.length > 0);
  const active = variable ? filled : [];
  const rows = normalizeVariants(active, variants, baseCents);
  const needsAddress = ship;

  function updateOptions(next: ProductOption[], nextEnabled = enabled) {
    setOptions(next);
    const active = next.filter((option) => nextEnabled[option.name] && option.values.length > 0);
    setVariants(normalizeVariants(active, variants, baseCents).map((item) => (samePrice ? { ...item, priceCents: baseCents, available: true } : item)));
  }

  function showDifferentPrices() {
    const next = normalizeVariants(filled, variants, baseCents);
    const prices = new Set(next.map((item) => item.priceCents));
    setVariants(prices.size <= 1 ? next.map((item) => ({ ...item, priceCents: baseCents })) : next);
    setSamePrice(false);
  }

  return (
    <section className="mt-8">
      <div className="space-y-4">
        <Field label="price" required error={errors?.price}>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-ink" aria-hidden="true">$</span>
            <input name="price" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="129.00 (at least 0.50)" aria-label="price" className={`${inputClass} pl-6`} />
          </div>
        </Field>

        <Field label="sale price" optional error={errors?.salePrice}>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-ink" aria-hidden="true">$</span>
            <input name="salePrice" inputMode="decimal" value={salePrice} onChange={(event) => setSalePrice(event.target.value)} placeholder="99.00 (optional)" aria-label="sale price" className={`${inputClass} pl-6`} />
          </div>
          {(() => {
            const regular = parseDollars(price);
            const sale = parseDollars(salePrice);
            if (regular == null || sale == null || regular <= 0 || sale >= regular) {
              return <p className="mt-1 text-sm text-muted">Optional. Leave blank for no sale — buyers see the regular price only. With a sale, every combination is discounted by the same percent.</p>;
            }
            const off = Math.round((1 - sale / regular) * 100);
            return <p className="mt-1 text-sm text-muted">That is {off}% off. Buyers pay the sale price and still see the regular price crossed out.</p>;
          })()}
        </Field>

        <fieldset>
          <legend className={labelClass}>Quantity available</legend>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2">
              <input type="radio" name="quantityMode" value="unlimited" checked={unlimited} onChange={() => setUnlimited(true)} />
              Unlimited
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="quantityMode" value="limited" checked={!unlimited} onChange={() => setUnlimited(false)} />
              Limited
            </label>
          </div>
          {unlimited ? null : (
            <input
              name="quantityAvailable"
              inputMode="numeric"
              defaultValue={seed?.fields.quantityAvailable ?? product?.quantityAvailable ?? ""}
              placeholder="12 (whole number)"
              className={`${inputClass} mt-3`}
            />
          )}
          {errors?.quantityAvailable ? <p className="mt-1 text-sm text-danger">{errors.quantityAvailable}</p> : null}
        </fieldset>

        {digital ? <input type="hidden" name="location" value="" /> : <PlaceFields location={initialLocation} error={errors?.location} onCountry={setPayCountry} />}

        {digital ? (
          <>
            <input type="hidden" name="hasOptions" value="0" />
            <input type="hidden" name="samePrice" value="1" />
            <input type="hidden" name="optionsJson" value="[]" />
            <input type="hidden" name="variantsJson" value="[]" />
            <p className="text-sm text-muted">There is no pickup or shipping. Twigigi emails the file link and password after the payment is confirmed.</p>
          </>
        ) : (
        <div>
          <div className="grid grid-cols-2 gap-2 rounded-full bg-paper-deep p-1">
            <button type="button" onClick={() => setVariable(false)} className={`h-11 rounded-full text-sm font-medium ${variable ? "text-muted" : "bg-forest text-card"}`}>
              Simple product
            </button>
            <button type="button" onClick={() => setVariable(true)} className={`h-11 rounded-full text-sm font-medium ${variable ? "bg-forest text-card" : "text-muted"}`}>
              Variable product
            </button>
          </div>
          <input type="hidden" name="hasOptions" value={active.length > 0 ? "1" : "0"} />
          <input type="hidden" name="samePrice" value={active.length === 0 || samePrice ? "1" : "0"} />
          <input type="hidden" name="optionsJson" value={JSON.stringify(active)} />
          <input type="hidden" name="variantsJson" value={JSON.stringify(active.length > 0 ? rows : [])} />
          {errors?.options ? <p className="mb-3 mt-3 text-sm text-danger">{errors.options}</p> : null}
          {variable ? (
          <div className="mt-4 space-y-4">
            {options.map((option) => (
              <OptionEditor
                key={option.name}
                option={option}
                enabled={Boolean(enabled[option.name])}
                onToggle={(checked) => {
                  const nextEnabled = { ...enabled, [option.name]: checked };
                  setEnabled(nextEnabled);
                  updateOptions(options, nextEnabled);
                }}
                onChange={(next) => updateOptions(options.map((item) => (item.name === option.name ? next : item)))}
              />
            ))}
            {rows.length > 0 ? (
              <label className="flex items-center gap-3 text-base">
                <input
                  type="checkbox"
                  checked={samePrice}
                  onChange={(event) => {
                    if (event.target.checked) setSamePrice(true);
                    else showDifferentPrices();
                  }}
                  className="h-5 w-5 accent-forest"
                />
                Same price for all options
              </label>
            ) : null}
            {samePrice || rows.length === 0 ? null : (
              <div>
                <p className={labelClass}>Variant prices</p>
                {errors?.variants ? <p className="mb-2 text-sm text-danger">{errors.variants}</p> : null}
                <div className="overflow-x-auto rounded-2xl border border-line">
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead className="bg-paper text-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Variant</th>
                        <th className="px-3 py-2 font-medium">Price</th>
                        <th className="px-3 py-2 font-medium">Available</th>
                        <th className="px-3 py-2 font-medium">SKU</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.key} className="border-t border-line">
                          <td className="px-3 py-2">{variantLabel(row.key)}</td>
                          <td className="px-3 py-2">
                            <PriceCell
                              cents={row.priceCents}
                              onChange={(priceCents) => setVariants(rows.map((item) => (item.key === row.key ? { ...item, priceCents } : item)))}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={row.available}
                              onChange={(event) => setVariants(rows.map((item) => (item.key === row.key ? { ...item, available: event.target.checked } : item)))}
                              aria-label={`${variantLabel(row.key)} available`}
                              className="h-5 w-5 accent-forest"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              value={row.sku}
                              onChange={(event) => setVariants(rows.map((item) => (item.key === row.key ? { ...item, sku: event.target.value.slice(0, 40) } : item)))}
                              placeholder="Optional"
                              aria-label={`${variantLabel(row.key)} SKU`}
                              className={`${inputClass} h-10`}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          ) : null}
          <PersonalizationEditor initial={personalization} />
          {errors?.personalization ? <p className="mt-2 text-sm text-danger">{errors.personalization}</p> : null}
        </div>
        )}
      </div>

      {digital ? null : (
      <>
      <h2 className="mt-8 font-serif text-2xl">Delivery Method</h2>
      <div className="mt-4 space-y-3">
        {errors?.fulfillment ? <p className="text-sm text-danger">{errors.fulfillment}</p> : null}
        <div className="rounded-2xl border border-line bg-white p-4">
          <label className="flex items-center gap-3 text-base">
            <input type="checkbox" name="pickupEnabled" checked={pickup} onChange={(event) => setPickup(event.target.checked)} className="h-5 w-5 accent-forest" />
            Local Pickup
          </label>
          {pickup ? (
            <div className="mt-4 space-y-3 border-t border-line pt-4">
              <Field label="Address" error={errors?.pickupNote}>
                <input name="pickupNote" defaultValue={seed?.fields.pickupNote ?? product?.pickupNote} placeholder="123 Street, Edmonton (street address)" className={inputClass} />
              </Field>
              <PickupTimeField value={seed?.fields.pickupTime ?? product?.pickupTime ?? ""} onChange={onChange} />
              <Field label="Minimum notice" optional error={errors?.pickupLeadHours}>
                <input
                  name="pickupLeadHours"
                  inputMode="numeric"
                  value={leadHoursInput}
                  onChange={(event) => setLeadHoursInput(event.target.value)}
                  placeholder="48 (optional)"
                  className={inputClass}
                />
                <span className="mt-1 block text-sm font-normal text-muted">Hours ahead a buyer must order. Leave blank if any open time is fine.</span>
              </Field>
              <Field label="Payment buffer (hours before pickup)" optional error={errors?.paymentBufferHours ?? (bufferConflict ? "Minimum notice must be longer than the payment buffer, so buyers have time to pay before pickup." : undefined)}>
                <input
                  name="paymentBufferHours"
                  inputMode="numeric"
                  value={bufferHoursInput}
                  onChange={(event) => setBufferHoursInput(event.target.value)}
                  placeholder="24 (optional)"
                  className={inputClass}
                />
                <span className="mt-1 block text-sm font-normal text-muted">Buyers must send payment at least this many hours before pickup. Leave blank for no payment deadline.</span>
              </Field>
            </div>
          ) : null}
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <label className="flex items-center gap-3 text-base">
            <input type="checkbox" name="shippingEnabled" checked={ship} onChange={(event) => setShip(event.target.checked)} className="h-5 w-5 accent-forest" />
            Delivery/Shipping
          </label>
          {ship ? (
            <div className="mt-4 space-y-3 border-t border-line pt-4">
              <Field label="Fee" error={errors?.shippingFee}>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-ink" aria-hidden="true">$</span>
                  <input name="shippingFee" inputMode="decimal" defaultValue={seed?.fields.shippingFee ?? centsToInput(product?.shippingFeeCents ?? product?.deliveryFeeCents ?? null)} placeholder="0 (optional)" aria-label="Fee" className={`${inputClass} pl-6`} />
                </div>
              </Field>
              <Field label="Free shipping over" optional error={errors?.freeShippingOver}>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-ink" aria-hidden="true">$</span>
                  <input name="freeShippingOver" inputMode="decimal" defaultValue={seed?.fields.freeShippingOver ?? centsToInput(product?.freeShippingOverCents ?? null)} placeholder="50 (optional)" aria-label="Free shipping over" className={`${inputClass} pl-6`} />
                </div>
                <span className="mt-1 block text-sm font-normal text-muted">Shipping is free when the item total reaches this amount.</span>
              </Field>
              <Field label="Delivery area" required error={errors?.shippingNote}>
                <input
                  name="shippingNote"
                  value={deliveryArea}
                  onChange={(event) => setDeliveryArea(event.target.value)}
                  placeholder="Edmonton and nearby (area this fee covers)"
                  className={inputClass}
                />
              </Field>
            </div>
          ) : (
            <input type="hidden" name="shippingNote" value={deliveryArea} />
          )}
        </div>
      </div>
      </>
      )}

      <h2 className="mt-8 font-serif text-2xl">Buyer information required</h2>
      <div className="mt-4 space-y-3">
        <Check name="requireName" defaultChecked={seed ? seed.checks.requireName !== false : (product?.requireName ?? true)} label="Name" />
        <Check name="requireEmail" defaultChecked disabled label="Email" />
        <Check name="requirePhone" defaultChecked={seed ? seed.checks.requirePhone !== false : (product?.requirePhone ?? true)} label="Phone" />
        <p className="text-sm text-muted">
          {digital
            ? "Email is required. Twigigi emails the file link and password there after the payment is confirmed."
            : needsAddress
              ? "Address is required when Delivery/Shipping is turned on."
              : "Address is asked only when the buyer chooses Delivery/Shipping."}
        </p>
      </div>

      <div className="mt-8" data-seller-contact>
        <h2 className="font-serif text-2xl">
          Seller contact
          <span className="text-base text-danger"> *</span>
          <span className="ml-1 font-sans text-base font-normal text-muted">Required</span>
        </h2>
        <div className="mt-4 space-y-3">
          <div className="flex gap-4">
            <label className="flex items-center gap-2">
              <input type="radio" name="sellerContactMode" value="email" checked={sellerMode === "email"} onChange={() => chooseSeller("email")} className="accent-forest" />
              Email
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="sellerContactMode" value="phone" checked={sellerMode === "phone"} onChange={() => chooseSeller("phone")} className="accent-forest" />
              Phone
            </label>
          </div>
          <Field label={sellerMode === "phone" ? "Phone" : "Email"} required error={errors?.sellerContact}>
            <input
              ref={sellerRef}
              name="sellerContact"
              type={sellerMode === "phone" ? "tel" : "email"}
              value={sellerContact}
              onChange={(event) => setSellerContact(event.target.value)}
              placeholder={sellerMode === "phone" ? "5551234567 (phone)" : "name@email.com (email)"}
              className={inputClass}
            />
          </Field>
          {digital ? <p className="text-sm text-muted">Buyers receive this with the payment confirmation email.</p> : null}
        </div>
      </div>

      <div className="mt-8" data-payment-methods>
        <h2 className="font-serif text-2xl">
          How buyers pay
          <span className="text-base text-danger"> *</span>
          <span className="ml-1 font-sans text-base font-normal text-muted">Required</span>
        </h2>
        <PaymentChoices
          country={payCountry}
          digital={digital}
          methods={methods}
          cardUrl={cardUrl}
          interacEmail={interacEmail}
          interacQuestion={interacQuestion}
          interacPassword={interacPassword}
          venmoUsername={venmoUsername}
          paypalMe={paypalMe}
          paypalEmail={paypalEmail}
          methodsRef={methodsRef}
          cardRef={cardRef}
          interacRef={interacRef}
          venmoRef={venmoRef}
          paypalRef={paypalRef}
          error={errors?.paymentMethods}
          cardError={errors?.cardPaymentUrl}
          interacError={errors?.interacEmail}
          venmoError={errors?.venmoUsername}
          paypalError={digital ? errors?.paypalEmail : errors?.paypalMe}
          stripeReady={stripeReady}
          stripeStarted={stripeStarted}
          stripeCountry={stripeCountry}
          stripeNotice={stripeNotice}
          stripeReason={stripeReason}
          pending={pending}
          pickup={pickup}
          pickupDeposit={pickupDeposit}
          allowCardDeposit={allowCardDeposit}
          priceCents={parseDollars(salePrice) ?? parseDollars(price) ?? product?.priceCents ?? 0}
          depositError={errors?.pickupDeposit}
          twigUrl={twigUrl}
          twigLive={product?.status === "published"}
          onToggle={toggleMethod}
          onCardUrl={setCardUrl}
          onInteracEmail={setInteracEmail}
          onInteracQuestion={setInteracQuestion}
          onInteracPassword={setInteracPassword}
          onVenmoUsername={setVenmoUsername}
          onPaypalMe={setPaypalMe}
          onPaypalEmail={setPaypalEmail}
          onPickupDeposit={setPickupDeposit}
          onAllowCardDeposit={setAllowCardDeposit}
        />
      </div>

    </section>
  );
}

function PaymentChoices({
  country,
  digital = false,
  methods,
  cardUrl,
  interacEmail,
  interacQuestion,
  interacPassword,
  venmoUsername,
  paypalMe,
  paypalEmail,
  methodsRef,
  cardRef,
  interacRef,
  venmoRef,
  paypalRef,
  error,
  cardError,
  interacError,
  venmoError,
  paypalError,
  stripeReady = false,
  stripeStarted = false,
  stripeCountry = "CA",
  stripeNotice = "",
  stripeReason = "",
  pending = false,
  pickup = true,
  pickupDeposit = "0",
  allowCardDeposit = true,
  priceCents = 0,
  depositError,
  twigUrl = "",
  twigLive = false,
  onToggle,
  onCardUrl,
  onInteracEmail,
  onInteracQuestion,
  onInteracPassword,
  onVenmoUsername,
  onPaypalMe,
  onPaypalEmail,
  onPickupDeposit,
  onAllowCardDeposit,
}: {
  country: string;
  digital?: boolean;
  methods: string[];
  cardUrl: string;
  interacEmail: string;
  interacQuestion: string;
  interacPassword: string;
  venmoUsername: string;
  paypalMe: string;
  paypalEmail: string;
  methodsRef: RefObject<HTMLInputElement | null>;
  cardRef: RefObject<HTMLInputElement | null>;
  interacRef: RefObject<HTMLInputElement | null>;
  venmoRef: RefObject<HTMLInputElement | null>;
  paypalRef: RefObject<HTMLInputElement | null>;
  error?: string;
  cardError?: string;
  interacError?: string;
  venmoError?: string;
  paypalError?: string;
  stripeReady?: boolean;
  stripeStarted?: boolean;
  stripeCountry?: "CA" | "US";
  stripeNotice?: "" | "setup" | "error";
  stripeReason?: string;
  pending?: boolean;
  pickup?: boolean;
  pickupDeposit?: string;
  allowCardDeposit?: boolean;
  priceCents?: number;
  depositError?: string;
  twigUrl?: string;
  twigLive?: boolean;
  onToggle: (id: string) => void;
  onCardUrl: (value: string) => void;
  onInteracEmail: (value: string) => void;
  onInteracQuestion: (value: string) => void;
  onInteracPassword: (value: string) => void;
  onVenmoUsername: (value: string) => void;
  onPaypalMe: (value: string) => void;
  onPaypalEmail: (value: string) => void;
  onPickupDeposit: (value: string) => void;
  onAllowCardDeposit: (value: boolean) => void;
}) {
  const choices = paymentsForCountry(country);
  const [methodEpoch, setMethodEpoch] = useState(0);
  useEffect(() => {
    const form = methodsRef.current?.form;
    if (!form) return;
    const onReset = () => window.setTimeout(() => setMethodEpoch((epoch) => epoch + 1), 0);
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [methodsRef]);
  if (digital) {
    return (
      <div className="mt-4 space-y-3">
        <input type="hidden" name="paymentMethods" value='["paypal"]' />
        <input type="hidden" name="cardPaymentUrl" value="" />
        <Field label="PayPal email" required={!stripeReady} optional={stripeReady} error={paypalError}>
          <input
            ref={paypalRef}
            name="paypalEmail"
            type="email"
            value={paypalEmail}
            onChange={(event) => onPaypalEmail(event.target.value)}
            placeholder="name@email.com"
            autoComplete="off"
            className={inputClass}
          />
          <span className="mt-1 block text-sm text-muted">
            {stripeReady
              ? "Add this to also accept PayPal. Leave it blank and buyers pay by card only."
              : "Buyers pay this PayPal account. Twigigi emails the file when PayPal confirms the payment."}
          </span>
        </Field>
        <div className="rounded-2xl border border-line bg-white px-4 py-3">
          <input type="hidden" name="stripeCountry" value={stripeCountry} />
          <p className="font-medium text-ink">Accept card payments</p>
          <p className="mt-1 text-sm text-muted">Optional. Connect Stripe to let buyers pay by credit or debit card.</p>
          {stripeReady ? (
            <p className="mt-3 text-sm font-medium text-forest">Card payments enabled</p>
          ) : (
            <button
              type="button"
              disabled={pending}
              className={`${buttonClass} mt-3 w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest sm:w-auto`}
              onClick={(event) => {
                const form = event.currentTarget.closest("form");
                if (!form) return;
                let submitter = form.querySelector<HTMLButtonElement>("[data-stripe-connect]");
                if (!submitter) {
                  submitter = document.createElement("button");
                  submitter.type = "submit";
                  submitter.name = "intent";
                  submitter.value = "stripe";
                  submitter.hidden = true;
                  submitter.dataset.stripeConnect = "1";
                  form.append(submitter);
                }
                const marker = document.createElement("input");
                marker.type = "hidden";
                marker.name = "connectStripe";
                marker.value = "1";
                form.append(marker);
                holdStripePopup(window.open("about:blank", "_blank"));
                form.requestSubmit(submitter);
                marker.remove();
              }}
            >
              {stripeStarted ? "Finish Stripe setup" : "Connect Stripe"}
            </button>
          )}
          <StripeSetupLink url={twigUrl} live={twigLive} />
          {stripeNotice === "setup" ? <p className="mt-3 text-sm text-danger">Stripe is not set up on this server yet.</p> : null}
          {stripeNotice === "error" ? <p className="mt-3 text-sm text-danger">{stripeReason || "Stripe could not open the connection page. Try again in a moment."}</p> : null}
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-medium text-forest focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest">How do I set up card payments?</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-muted">
              <li>Select “Connect Stripe” or “Finish Stripe setup” to open the setup in a new page.</li>
              <li>When Stripe asks for your website, paste the Twig link into the Your website field shown above.</li>
              <li>Follow Stripe’s prompts to provide the requested account details and add a bank account for payouts.</li>
              <li>Return to Twigigi and check your status. Once card payments are enabled, buyers can choose card at checkout.</li>
            </ol>
          </details>
        </div>
      </div>
    );
  }
  const cardOn = methods.includes("card");
  const interacOn = methods.includes("interac");
  const venmoOn = methods.includes("venmo");
  const paypalOn = methods.includes("paypal");
  const venmoBase = venmoProfileUrl(venmoUsernameFrom(venmoUsername));
  const paypalTest = paypalMeName(paypalMe) ? `https://paypal.me/${paypalMeName(paypalMe)}` : "";
  return (
    <div className="mt-4 space-y-3">
      {choices.length === 0 ? <p className="text-sm text-muted">Choose a country above to see payment methods.</p> : null}
      {choices.map((method) => {
        const cashLocked = !pickup && isCashMethod(method.id);
        return (
        <div key={method.id}>
          <label className={`flex items-center gap-3 text-base ${cashLocked ? "cursor-not-allowed text-muted" : ""}`}>
            <input
              key={`${method.id}-${methodEpoch}`}
              type="checkbox"
              checked={!cashLocked && methods.includes(method.id)}
              disabled={cashLocked}
              onChange={() => onToggle(method.id)}
              className="h-5 w-5 accent-forest disabled:cursor-not-allowed disabled:opacity-40"
            />
            {method.label}
          </label>
          {isCashMethod(method.id) && !cashLocked && methods.includes(method.id) ? (
            <div className="mt-3 pl-8">
              <Field label="Deposit" error={depositError}>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-ink" aria-hidden="true">$</span>
                  <input
                    name="pickupDeposit"
                    inputMode="decimal"
                    value={pickupDeposit}
                    onChange={(event) => onPickupDeposit(event.target.value)}
                    placeholder="0"
                    aria-label="Deposit"
                    className={`${inputClass} pl-6`}
                  />
                </div>
                <label className={`mt-3 flex items-center gap-3 text-base font-normal ${stripeReady ? "" : "text-muted"}`}>
                  <input
                    type="checkbox"
                    checked={stripeReady && allowCardDeposit}
                    disabled={!stripeReady}
                    onChange={(event) => onAllowCardDeposit(event.target.checked)}
                    className="h-5 w-5 accent-forest disabled:cursor-not-allowed disabled:opacity-40"
                  />
                  Accept credit card for deposit (Stripe)
                </label>
                <input type="hidden" name="allowCardDeposit" value={allowCardDeposit ? "1" : "0"} />
                {!stripeReady ? (
                  <span className="mt-1 block text-sm font-normal text-muted">
                    Connect Stripe to turn this on.{" "}
                    <a href="/dashboard/payments" className="font-medium text-forest underline">Connect Stripe</a>
                  </span>
                ) : null}
                <span className="mt-1 block text-sm font-normal text-muted">
                  {stripeReady
                    ? "0 keeps cash at pickup. Any other amount is paid first by e-Transfer, PayPal, Venmo, or credit card — Stripe is connected, so buyers can pay the deposit by card. Card deposits cost you about 2.9% + $0.30 per payment in Stripe fees; buyers are not charged extra."
                    : "0 keeps cash at pickup. Any other amount is paid first by e-Transfer, PayPal, or Venmo — or by credit card if you connect Stripe in Payment settings. Card deposits cost you about 2.9% + $0.30 per payment in Stripe fees; buyers are not charged extra."}
                </span>
                {(() => { const dep = Math.round(Number(pickupDeposit || "0") * 100) || 0; return dep > 0 && priceCents > dep ? (
                  <span className="mt-2 block rounded-xl bg-moss px-3 py-2 text-sm font-medium text-forest">
                    Buyers pay ${(dep / 100).toFixed(2)} deposit to book pickup + ${((priceCents - dep) / 100).toFixed(2)} cash at pickup.
                  </span>
                ) : null; })()}
                {!stripeReady && (Math.round(Number(pickupDeposit || "0") * 100) || 0) > 0 ? (
                  <span className="mt-2 block rounded-xl bg-[#f4e7d4] px-3 py-2 text-sm text-[#8a5a2b]">
                    Connect Stripe so buyers can pay the deposit by card — card deposits convert better than e-Transfer.{" "}
                    <a href="/dashboard/payments" className="font-medium underline">Connect Stripe</a>
                  </span>
                ) : null}
                {cashDepositProblem(methods, Math.round(Number(pickupDeposit || "0") * 100) || 0, stripeReady, allowCardDeposit) ? (
                  <span className="mt-1 block text-sm text-danger">{cashDepositProblem(methods, Math.round(Number(pickupDeposit || "0") * 100) || 0, stripeReady, allowCardDeposit)}</span>
                ) : null}
              </Field>
            </div>
          ) : null}
          {method.id === "interac" && interacOn ? (
            <div className="mt-3 space-y-3 pl-8">
              <Field label="Email" required error={interacError}>
                <input
                  ref={interacRef}
                  name="interacEmail"
                  type="email"
                  value={interacEmail}
                  onChange={(event) => onInteracEmail(event.target.value)}
                  placeholder="name@email.com (email)"
                  className={inputClass}
                />
              </Field>
              <Field label="Security question">
                <input
                  name="interacQuestion"
                  value={interacQuestion}
                  onChange={(event) => onInteracQuestion(event.target.value)}
                  maxLength={120}
                  placeholder="If applicable"
                  className={inputClass}
                />
              </Field>
              <Field label="Password">
                <input
                  name="interacPassword"
                  value={interacPassword}
                  onChange={(event) => onInteracPassword(event.target.value)}
                  maxLength={80}
                  placeholder="If applicable"
                  className={inputClass}
                />
                <span className="mt-1 block text-sm text-muted">If applicable. Buyers use this question and password to deposit the e-Transfer.</span>
              </Field>
            </div>
          ) : null}
          {method.id === "venmo" && venmoOn ? (
            <div className="mt-3 pl-8">
              <Field label="Venmo username" required error={venmoError}>
                <input
                  ref={venmoRef}
                  name="venmoUsername"
                  value={venmoUsername}
                  onChange={(event) => onVenmoUsername(event.target.value)}
                  placeholder="johnsmith"
                  autoComplete="off"
                  className={inputClass}
                />
                <span className="mt-1 block text-sm text-muted">
                  Create yours at{" "}
                  <a href="https://account.venmo.com/settings/profile" target="_blank" rel="noreferrer" className="text-forest">
                    https://account.venmo.com/settings/profile
                  </a>
                  , then enter your username here.{venmoBase ? <> Your Venmo link: {venmoBase}.</> : <> Example: johnsmith.</>}
                </span>
                {venmoBase ? (
                  <a href={venmoBase} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-medium text-forest">
                    Test payment link
                  </a>
                ) : null}
              </Field>
            </div>
          ) : null}
          {method.id === "paypal" && paypalOn ? (
            <div className="mt-3 pl-8">
              <label htmlFor="paypal-me-link" className={labelClass}>
                PayPal.Me link
                <span className="text-danger"> *</span>
                <span className="ml-1 font-normal text-muted"> Required</span>
              </label>
              <div className="mb-3 rounded-2xl border border-forest/30 bg-moss px-3 py-3 text-sm text-ink">
                <p className="font-semibold">How to get your PayPal.Me link</p>
                <ol className="mt-2 list-decimal space-y-1.5 pl-5 leading-6">
                  <li>Create a PayPal account, or sign in to the one you already use.</li>
                  <li>
                    Open{" "}
                    <a href="https://www.paypal.com/paypalme/" target="_blank" rel="noreferrer" className="font-medium text-forest underline">
                      paypal.com/paypalme
                    </a>
                    .
                  </li>
                  <li>Choose a PayPal.Me name if PayPal asks. Your link looks like https://paypal.me/yourname.</li>
                  <li>Copy that link and paste it below. Leave off any amount or currency.</li>
                </ol>
              </div>
              <input
                id="paypal-me-link"
                ref={paypalRef}
                name="paypalMe"
                value={paypalMe}
                onChange={(event) => onPaypalMe(event.target.value)}
                placeholder="https://paypal.me/yourname"
                inputMode="url"
                className={inputClass}
              />
              <p className="mt-2 rounded-xl bg-paper-deep px-3 py-2 text-sm font-medium leading-6 text-ink">
                Create yours at{" "}
                <a href="https://www.paypal.com/paypalme/" target="_blank" rel="noreferrer" className="font-semibold text-forest underline">
                  https://www.paypal.com/paypalme/
                </a>
                , then paste it here. Example: https://paypal.me/yourname. Do not add an amount or a currency.
              </p>
              {paypalError ? <p className="mt-1 text-sm text-danger">{paypalError}</p> : null}
              {paypalTest ? (
                <a href={paypalTest} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-medium text-forest">
                  Test payment link
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
        );
      })}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <input ref={methodsRef} type="hidden" name="paymentMethods" value={JSON.stringify(methods)} />
      {interacOn ? null : (
        <>
          <input ref={interacRef} type="hidden" name="interacEmail" value={interacEmail} />
          <input type="hidden" name="interacQuestion" value={interacQuestion} />
          <input type="hidden" name="interacPassword" value={interacPassword} />
        </>
      )}
      {venmoOn ? null : <input ref={venmoRef} type="hidden" name="venmoUsername" value={venmoUsername} />}
      {paypalOn ? null : <input ref={paypalRef} type="hidden" name="paypalMe" value={paypalMe} />}
      {methods.some((id) => isCashMethod(id)) ? null : (<><input type="hidden" name="pickupDeposit" value="0" /><input type="hidden" name="allowCardDeposit" value={allowCardDeposit ? "1" : "0"} /></>)}
      {cardOn ? (
        <Field label="Credit card payment link" required error={cardError}>
          <input
            ref={cardRef}
            name="cardPaymentUrl"
            value={cardUrl}
            onChange={(event) => onCardUrl(event.target.value)}
            placeholder="https://buy.stripe.com/… (http or https)"
            className={inputClass}
          />
          <span className="mt-1 block text-sm text-muted">Paste a Stripe Payment Link, Square link, or PayPal checkout link.</span>
        </Field>
      ) : (
        <input ref={cardRef} type="hidden" name="cardPaymentUrl" value={cardUrl} />
      )}
    </div>
  );
}

function OptionEditor({
  option,
  enabled,
  onToggle,
  onChange,
}: {
  option: ProductOption;
  enabled: boolean;
  onToggle: (checked: boolean) => void;
  onChange: (option: ProductOption) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");

  function addValues(raw: string) {
    const parts = raw
      .split(/[,\n·]/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const values = [...option.values];
    for (const part of parts) {
      if (values.length >= MAX_VALUES) break;
      if (values.some((value) => value.toLowerCase() === part.toLowerCase())) continue;
      values.push(part.slice(0, 40));
    }
    onChange({ ...option, values });
    setDraft("");
    setAdding(false);
  }

  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <label className="flex items-center gap-3 text-base">
        <input type="checkbox" checked={enabled} onChange={(event) => onToggle(event.target.checked)} className="h-5 w-5 accent-forest" />
        {option.name}
      </label>
      {enabled ? (
        <div className="mt-3">
          {option.values.length > 0 ? (
            <ul className="mb-2 flex flex-wrap gap-2">
              {option.values.map((value) => (
                <li key={value}>
                  <button
                    type="button"
                    onClick={() => onChange({ ...option, values: option.values.filter((item) => item !== value) })}
                    className="rounded-full bg-moss px-3 py-1 text-sm text-forest"
                  >
                    {value} <span aria-hidden="true">×</span>
                    <span className="sr-only">Remove {value}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {adding ? (
            <div>
              <input
                autoFocus
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === ",") {
                    event.preventDefault();
                    addValues(draft);
                  }
                }}
                onBlur={() => {
                  if (draft.trim()) addValues(draft);
                  else setAdding(false);
                }}
                placeholder={option.name === "Color" ? "Black, White" : option.name === "Type" ? "Planter, Bench" : "Small, Medium, Large"}
                aria-describedby={`${option.name}-add-hint`}
                className={inputClass}
              />
              <p id={`${option.name}-add-hint`} className="mt-1.5 text-sm text-muted">Press Enter to add.</p>
            </div>
          ) : option.values.length >= MAX_VALUES ? (
            <p className="text-sm text-muted">5 values maximum</p>
          ) : (
            <button type="button" onClick={() => setAdding(true)} aria-label={`Add ${option.name}`} className="grid h-10 w-10 place-items-center rounded-full border border-line bg-white text-lg text-ink">
              +
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

function PriceCell({ cents, onChange }: { cents: number; onChange: (cents: number) => void }) {
  const [text, setText] = useState(centsToInput(cents));
  useEffect(() => {
    setText((current) => {
      const parsed = parseDollars(current);
      if (parsed == null || parsed === cents) return current;
      return centsToInput(cents);
    });
  }, [cents]);
  return (
    <input
      inputMode="decimal"
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const parsed = parseDollars(next);
        if (parsed != null) onChange(parsed);
      }}
      aria-label="Variant price"
      className={`${inputClass} h-10 w-28`}
    />
  );
}

function parseDollars(value: string) {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  return Math.round(Number(trimmed) * 100);
}

const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] as const;
const WEEKEND_NAMES = ["Saturday", "Sunday"] as const;
const DAY_NAMES = [...WEEKDAY_NAMES, ...WEEKEND_NAMES] as const;
const DAY_SHORT: Record<(typeof DAY_NAMES)[number], string> = {
  Monday: "Mon",
  Tuesday: "Tue",
  Wednesday: "Wed",
  Thursday: "Thu",
  Friday: "Fri",
  Saturday: "Sat",
  Sunday: "Sun",
};

type TimeMode = "anytime" | "before" | "after" | "between";

type PickupSlot = {
  key: string;
  days: string[];
  mode: TimeMode;
  start: string;
  end: string;
  custom: string;
};

const MAX_PICKUP_TIMES = 3;

function PickupTimeField({ value, onChange }: { value: string; onChange?: () => void }) {
  const [slots, setSlots] = useState<PickupSlot[]>(() => slotsFrom(value));
  const [seq, setSeq] = useState(slots.length + 1);
  const sentence = slots.map(slotSentence).filter(Boolean).join(" | ");
  const notify = useRef(onChange);
  notify.current = onChange;
  const seen = useRef(false);

  useEffect(() => {
    if (!seen.current) {
      seen.current = true;
      return;
    }
    notify.current?.();
  }, [sentence]);

  function update(key: string, patch: Partial<PickupSlot>) {
    setSlots((current) => current.map((slot) => (slot.key === key ? { ...slot, ...patch, custom: "" } : slot)));
  }

  function addSlot() {
    const key = `t${seq}`;
    setSeq((current) => current + 1);
    setSlots((current) => (current.length >= MAX_PICKUP_TIMES ? current : [...current, blankSlot(key)]));
  }

  function removeSlot(key: string) {
    setSlots((current) => (current.length === 1 ? current : current.filter((slot) => slot.key !== key)));
  }

  return (
    <div>
      {slots.map((slot, index) => (
        <div key={slot.key} className={index === 0 ? undefined : "mt-4 border-t border-line pt-4"}>
          <div className="mb-2 flex items-center justify-between gap-3">
            <span className="text-sm font-medium">Pickup time{slots.length > 1 ? ` ${index + 1}` : ""}</span>
            {slots.length > 1 ? (
              <button type="button" onClick={() => removeSlot(slot.key)} className="text-sm text-danger">
                Remove
              </button>
            ) : null}
          </div>
          <PickupTimeSlot slot={slot} onChange={(patch) => update(slot.key, patch)} />
          {slotSentence(slot) ? <p className="mt-2 text-sm text-muted">{slotSentence(slot)}</p> : null}
        </div>
      ))}
      {slots.length < MAX_PICKUP_TIMES ? (
        <button type="button" onClick={addSlot} className="mt-3 h-10 w-full rounded-xl border border-dashed border-line text-sm text-muted">
          Add pickup time
        </button>
      ) : null}
      <input type="hidden" name="pickupTime" value={sentence} />
    </div>
  );
}

function PickupTimeSlot({ slot, onChange }: { slot: PickupSlot; onChange: (patch: Partial<PickupSlot>) => void }) {
  const weekdaysOn = WEEKDAY_NAMES.every((day) => slot.days.includes(day));
  const weekendsOn = WEEKEND_NAMES.every((day) => slot.days.includes(day));

  function chooseGroup(group: readonly string[]) {
    const allOn = group.every((day) => slot.days.includes(day));
    const next = allOn ? slot.days.filter((day) => !group.includes(day)) : [...slot.days, ...group];
    onChange({ days: DAY_NAMES.filter((day) => next.includes(day)) });
  }

  function chooseDay(day: string) {
    const next = slot.days.includes(day) ? slot.days.filter((item) => item !== day) : [...slot.days, day];
    onChange({ days: DAY_NAMES.filter((item) => next.includes(item)) });
  }

  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        <GroupButton pressed={weekdaysOn} onClick={() => chooseGroup(WEEKDAY_NAMES)}>Weekdays</GroupButton>
        <GroupButton pressed={weekendsOn} onClick={() => chooseGroup(WEEKEND_NAMES)}>Weekends</GroupButton>
      </div>
      <div className="mt-2 grid grid-cols-7 gap-1">
        {DAY_NAMES.map((day) => (
          <button
            key={day}
            type="button"
            aria-label={day}
            aria-pressed={slot.days.includes(day)}
            onClick={() => chooseDay(day)}
            className={`h-10 rounded-xl text-xs font-medium sm:text-sm ${slot.days.includes(day) ? "bg-forest text-card" : "border border-line bg-white text-ink"}`}
          >
            {DAY_SHORT[day]}
          </button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1 rounded-full bg-paper-deep p-1">
        {(["before", "after", "between", "anytime"] as const).map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={slot.mode === item}
            onClick={() => onChange({ mode: item })}
            className={`flex h-12 items-center justify-center rounded-full px-1 text-xs font-medium leading-tight sm:text-sm ${slot.mode === item ? "bg-forest text-card" : "text-muted"}`}
          >
            {item === "anytime" ? (
              <span>Anytime<span className="mt-0.5 block text-[10px] font-normal sm:text-xs">8am - 8pm</span></span>
            ) : (
              item[0].toUpperCase() + item.slice(1)
            )}
          </button>
        ))}
      </div>
      {slot.mode !== "anytime" ? (
        <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <input
            type="time"
            aria-label={slot.mode === "between" ? "From" : slot.mode === "before" ? "Before" : "After"}
            value={slot.start}
            onChange={(event) => onChange({ start: event.target.value })}
            className={inputClass}
          />
          <span className={`text-sm text-muted ${slot.mode === "between" ? "" : "invisible"}`}>to</span>
          <input
            type="time"
            aria-label="To"
            value={slot.end}
            disabled={slot.mode !== "between"}
            onChange={(event) => onChange({ end: event.target.value })}
            className={`${inputClass} ${slot.mode === "between" ? "" : "invisible"}`}
          />
        </div>
      ) : null}
    </div>
  );
}

function blankSlot(key: string): PickupSlot {
  return { key, days: [], mode: "anytime", start: "", end: "", custom: "" };
}

function slotsFrom(value: string): PickupSlot[] {
  const parts = value
    .split("|")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, MAX_PICKUP_TIMES);
  if (parts.length === 0) return [blankSlot("t1")];
  return parts.map((part, index) => ({ key: `t${index + 1}`, ...parsePickupTime(part) }));
}

function slotSentence(slot: PickupSlot) {
  return slot.custom || composePickupTime(slot.days, slot.mode, slot.start, slot.end);
}

function GroupButton({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={`h-10 rounded-xl border text-sm font-medium ${pressed ? "border-forest bg-forest text-card" : "border-line bg-white text-ink"}`}>
      {children}
    </button>
  );
}

function composePickupTime(days: string[], mode: TimeMode, start: string, end: string) {
  const parts: string[] = [];
  const phrase = dayPhrase(days);
  if (phrase) parts.push(phrase);
  const from = formatClock(start);
  const to = formatClock(end);
  if (mode === "anytime" && phrase) parts.push("anytime (8am - 8pm)");
  if (mode === "before" && from) parts.push(`before ${from}`);
  if (mode === "after" && from) parts.push(`after ${from}`);
  if (mode === "between" && from && to) parts.push(`between ${from} and ${to}`);
  return parts.join(", ");
}

function dayPhrase(days: string[]) {
  const week = WEEKDAY_NAMES.every((day) => days.includes(day));
  const end = WEEKEND_NAMES.every((day) => days.includes(day));
  if (week && end) return "Every day";
  const parts: string[] = [];
  if (week) parts.push("Weekdays");
  else parts.push(...WEEKDAY_NAMES.filter((day) => days.includes(day)));
  if (end) parts.push("Weekends");
  else parts.push(...WEEKEND_NAMES.filter((day) => days.includes(day)));
  return parts.join(", ");
}

function parsePickupTime(value: string) {
  const trimmed = value.trim();
  const empty = { days: [] as string[], mode: "anytime" as TimeMode, start: "", end: "", custom: "" };
  if (!trimmed) return empty;
  let rest = trimmed;
  let mode: TimeMode = "anytime";
  let start = "";
  let end = "";
  const between = rest.match(/,\s*between\s+(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s+and\s+(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*$/i);
  const before = rest.match(/,\s*before\s+(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*$/i);
  const after = rest.match(/,\s*after\s+(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*$/i);
  const anytime = rest.match(/,\s*anytime(?:\s*\([^)]*\))?\s*$/i);
  const range = rest.match(/,\s*(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})\s*(AM|PM)?\s*$/i);
  const hit = between ?? before ?? after ?? anytime ?? range;
  if (between) {
    mode = "between";
    start = to24(between[1]);
    end = to24(between[2]);
  } else if (before) {
    mode = "before";
    start = to24(before[1]);
  } else if (after) {
    mode = "after";
    start = to24(after[1]);
  } else if (anytime) {
    mode = "anytime";
  } else if (range) {
    mode = "between";
    const suffix = range[3] ?? "";
    start = to24(`${range[1]} ${suffix}`.trim());
    end = to24(`${range[2]} ${suffix}`.trim());
  }
  if (hit?.index != null) rest = rest.slice(0, hit.index).trim();
  const days = expandDays(rest);
  if (!days) return { ...empty, custom: trimmed };
  if ((mode === "before" || mode === "after") && !start) return { ...empty, custom: trimmed };
  if (mode === "between" && (!start || !end)) return { ...empty, custom: trimmed };
  return { days, mode: mode || "anytime", start, end, custom: "" };
}

function expandDays(value: string) {
  if (!value) return [] as string[];
  const known = new Map<string, readonly string[]>([
    ["every day", DAY_NAMES],
    ["weekdays", WEEKDAY_NAMES],
    ["weekends", WEEKEND_NAMES],
    ...DAY_NAMES.map((day) => [day.toLowerCase(), [day]] as const),
  ]);
  const selected = new Set<string>();
  for (const token of value.split(",").map((item) => item.trim()).filter(Boolean)) {
    const days = known.get(token.toLowerCase());
    if (!days) return null;
    days.forEach((day) => selected.add(day));
  }
  return DAY_NAMES.filter((day) => selected.has(day));
}

function formatClock(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return "";
  const hour24 = Number(match[1]);
  const minute = match[2];
  if (hour24 > 23) return "";
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour = hour24 % 12 || 12;
  return `${hour}:${minute} ${suffix}`;
}

function to24(value: string) {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(value.trim());
  if (!match) return "";
  let hour = Number(match[1]);
  const suffix = match[3]?.toUpperCase();
  if (suffix === "PM" && hour < 12) hour += 12;
  if (suffix === "AM" && hour === 12) hour = 0;
  if (hour > 23) return "";
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

function PlaceFields({ location, error, onCountry }: { location?: string; error?: string; onCountry?: (country: string) => void }) {
  const parsed = splitLocation(location ?? "");
  const [city, setCity] = useState(parsed.city);
  const [country, setCountry] = useState(parsed.country);
  const [province, setProvince] = useState(parsed.province);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState("");
  const hiddenRef = useRef<HTMLInputElement>(null);
  const seen = useRef(false);
  const provinces = country === "US" ? US_STATES : country === "CA" ? CA_PROVINCES : {};
  const joined = joinLocation(city, provinces[province] ?? "", country);

  useEffect(() => {
    if (!seen.current) {
      seen.current = true;
      return;
    }
    hiddenRef.current?.dispatchEvent(new Event("input", { bubbles: true }));
  }, [joined]);

  useEffect(() => {
    onCountry?.(country);
  }, [country, onCountry]);

  useEffect(() => {
    if (parsed.city || parsed.country) return;
    let cancel = false;
    lookupIpPlace()
      .then((place) => {
        if (cancel) return;
        setCountry(place.country);
        setProvince(place.province);
        setCity(place.city);
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, [parsed.city, parsed.country]);

  async function locate() {
    setLocating(true);
    setLocateError("");
    try {
      const place = await lookupCurrentPlace();
      setCountry(place.country);
      setProvince(place.province);
      setCity(place.city);
    } catch (reason) {
      setLocateError(reason instanceof Error ? reason.message : "Could not find this location.");
    } finally {
      setLocating(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className={labelClass}>
          Location
          <span className="text-danger"> *</span>
          <span className="ml-1 font-normal text-muted"> Required</span>
        </span>
        <button type="button" onClick={locate} disabled={locating} className="text-sm text-forest disabled:opacity-60">
          {locating ? "Locating…" : "Use my location"}
        </button>
      </div>
      <label className="mt-3 block">
        <span className={labelClass}>Country</span>
        <select
          value={country}
          onChange={(event) => {
            const next = event.target.value;
            setCountry(next);
            if (!(next === "US" ? US_STATES : CA_PROVINCES)[province]) setProvince("");
          }}
          aria-label="Country"
          className={inputClass}
        >
          {country ? null : <option value="" hidden />}
          <option value="CA">Canada</option>
          <option value="US">United States</option>
        </select>
      </label>
      <label className="mt-3 block">
        <span className={labelClass}>Province</span>
        <select value={provinces[province] ? province : ""} disabled={!country} onChange={(event) => setProvince(event.target.value)} aria-label="Province" className={inputClass}>
          <option value="">Province</option>
          {Object.entries(provinces).map(([code, name]) => (
            <option key={code} value={code}>{name}</option>
          ))}
        </select>
      </label>
      <label className="mt-3 block">
        <span className={labelClass}>City or town</span>
        <input value={city} onChange={(event) => setCity(event.target.value)} placeholder="Edmonton (city or town)" aria-label="City or town" className={inputClass} />
      </label>
      <input ref={hiddenRef} type="hidden" name="location" value={joined} />
      {locateError ? <span className="mt-1 block text-sm text-danger">{locateError}</span> : null}
      {error ? <span className="mt-1 block text-sm text-danger">{error}</span> : null}
    </div>
  );
}

function Field({ label, error, required, optional, children }: { label: string; error?: string; required?: boolean; optional?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      {label ? (
        <span className={labelClass}>
          {label}
          {required ? (
            <>
              <span className="text-danger"> *</span>
              <span className="ml-1 font-normal text-muted"> Required</span>
            </>
          ) : null}
          {optional ? <span className="ml-1 font-normal text-muted"> Optional</span> : null}
        </span>
      ) : null}
      {children}
      {error ? <span className="mt-1 block text-sm text-danger">{error}</span> : null}
    </label>
  );
}

function Check({ name, label, defaultChecked, disabled }: { name: string; label: string; defaultChecked?: boolean; disabled?: boolean }) {
  return (
    <label className="flex items-center gap-3 text-base">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} disabled={disabled} className="h-5 w-5 accent-forest" />
      {label}
    </label>
  );
}
