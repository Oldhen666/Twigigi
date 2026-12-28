"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { createPortal } from "react-dom";
import { removeProduct } from "@/lib/actions";
import { nextDraftKey, rememberDraftKey } from "@/lib/draft-session";
import { captureDraft, readDraftImage, type DraftImage, type NewPageDraft } from "@/lib/new-page-draft";
import type { Cta, FormState, Product, QuoteForm } from "@/lib/types";
import { BuyOfferFields, consumeStripePopup, type PaymentDefaults } from "@/components/buy-offer-fields";
import { CategoryFields } from "@/components/category-fields";
import { FileLinkFields } from "@/components/file-link-fields";
import { PagePreview, readPagePreview, type PagePreviewDraft } from "@/components/page-preview";
import { PhotoFrame } from "@/components/photo-frame";
import { PublishAccount } from "@/components/publish-account";
import { QuoteFormFields } from "@/components/quote-form-fields";
import { AddonsEditor } from "@/components/addons-editor";
import { QuotePriceFields } from "@/components/quote-price-fields";
import { DescriptionEditor } from "@/components/description-editor";
import { buttonClass, ghostClass, inputClass, labelClass } from "@/components/ui";
import { categoryProblem } from "@/lib/categories";
import { parseFileLinks } from "@/lib/files";
import { PROVINCES, joinLocation, lookupCurrentPlace, placeProblem, splitLocation } from "@/lib/places";
import { cardLinkProblem, cashDepositProblem, interacEmailProblem, isTransferMethod, parsePaymentMethods, paypalMeProblem, safeEmail, sellerContactProblem, venmoUsernameProblem } from "@/lib/payments";
import { descriptionPlain } from "@/lib/rich-text";
import { digitalRightsDue } from "@/lib/copyright";
import { FOLLOWUP_DRAFT_LINE } from "@/lib/quote-followup";
import { productUrl } from "@/lib/format";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

type ListingPhoto =
  | { id: string; kind: "kept"; src: string }
  | { id: string; kind: "new"; src: string; file: File };

type FrameRequest = {
  src: string;
  revoke: boolean;
  replaceId: string | null;
  pending: File[];
  index: number;
  total: number;
};

type ProfileImage = { id: string; src: string; kept: boolean; file?: File };

const QUOTE_STEPS = ["Business profile", "Listing details", "Inquiry form", "Follow-up tools"] as const;
const PROFILE_PHOTO_TYPES: Record<string, boolean> = { "image/jpeg": true, "image/png": true, "image/webp": true };
const PROFILE_PHOTO_BYTES = 5 * 1024 * 1024;
const PROFILE_PHOTO_HELP = "JPG, PNG, or WebP, under 5 MB.";
const PORTFOLIO_LIMIT = 4;

function profilePhotoProblem(file: File) {
  if (!PROFILE_PHOTO_TYPES[file.type]) return "Use JPG, PNG, or WebP photos.";
  if (file.size > PROFILE_PHOTO_BYTES) return "Each photo must be under 5 MB.";
  return "";
}

function assignFiles(input: HTMLInputElement | null, files: File[]) {
  if (!input) return;
  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);
  input.files = transfer.files;
}

export function ProductForm({
  action,
  product,
  defaultEmail,
  cta,
  sellerName,
  username = "",
  guest = false,
  stripeReady = false,
  stripeStarted = false,
  stripeCountry = "CA",
  stripeNotice = "",
  stripeReason = "",
  paymentDefaults,
  initialStep = 1,
  sellerBio = "",
  quoteSettings = null,
  businessPresets = [],
  announceSaved = false,
}: {
  action: Action;
  product?: Product;
  defaultEmail: string;
  cta: Cta;
  sellerName: string;
  username?: string;
  guest?: boolean;
  stripeReady?: boolean;
  stripeStarted?: boolean;
  stripeCountry?: "CA" | "US";
  stripeNotice?: "" | "setup" | "error";
  stripeReason?: string;
  paymentDefaults?: PaymentDefaults;
  initialStep?: 1 | 2 | 3 | 4;
  sellerBio?: string;
  quoteSettings?: {
    businessName: string;
    businessBio: string;
    businessLogo: string;
    caseImages: string[];
    profileSkipped: boolean;
    visitEnabled: boolean;
    offerEnabled: boolean;
    invoiceEnabled: boolean;
  } | null;
  businessPresets?: { id: string; name: string; bio: string; logo: string; photos: string[] }[];
  announceSaved?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const refreshRef = useRef<(form: HTMLFormElement) => void>(() => {});
  const restoredFiles = useRef<File[]>([]);
  const imageDraft = useRef<DraftImage[]>([]);
  const latest = useRef<NewPageDraft | null>(null);
  const savedRecord = useRef<{ productId?: string; slug?: string; savedImages?: string[] }>({
    productId: product?.id,
    slug: product?.slug,
    savedImages: product?.images,
  });
  const seenSave = useRef(0);
  const skipSave = useRef(false);
  const openedStripe = useRef("");
  const [stripeFallback, setStripeFallback] = useState("");
  const [state, formAction, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    for (const file of restoredFiles.current) formData.append("images", file);
    return action(prev, formData);
  }, {} as FormState);
  const [photos, setPhotos] = useState<ListingPhoto[]>(() => (product?.images ?? []).map((src) => ({ id: src, kind: "kept" as const, src })));
  const [framing, setFraming] = useState<FrameRequest | null>(null);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(initialStep);
  const [profileSkipped, setProfileSkipped] = useState(quoteSettings?.profileSkipped ?? false);
  const savedBusinessName = quoteSettings?.profileSkipped ? "" : (quoteSettings?.businessName ?? "").trim();
  const matchedPreset = businessPresets.find((item) => item.name.trim().toLowerCase() === savedBusinessName.toLowerCase()) ?? null;
  const [addingName, setAddingName] = useState(businessPresets.length === 0 || (savedBusinessName.length > 0 && !matchedPreset));
  const [chosenName, setChosenName] = useState(matchedPreset?.name ?? savedBusinessName);
  const [profileEpoch, setProfileEpoch] = useState(0);
  const savedNameRef = useRef(matchedPreset?.name ?? "");
  const [logoImage, setLogoImage] = useState<ProfileImage | null>(
    matchedPreset
      ? matchedPreset.logo ? { id: matchedPreset.logo, src: matchedPreset.logo, kept: true } : null
      : quoteSettings?.businessLogo && !quoteSettings.profileSkipped ? { id: "logo", src: quoteSettings.businessLogo, kept: true } : null,
  );
  const [portfolio, setPortfolio] = useState<ProfileImage[]>(
    matchedPreset
      ? matchedPreset.photos.map((src) => ({ id: src, src, kept: true }))
      : quoteSettings && !quoteSettings.profileSkipped ? quoteSettings.caseImages.map((src) => ({ id: src, src, kept: true })) : [],
  );
  const [profileCopy, setProfileCopy] = useState({
    name: matchedPreset?.name ?? savedBusinessName,
    bio: matchedPreset ? matchedPreset.bio : quoteSettings?.profileSkipped ? "" : quoteSettings?.businessBio || sellerBio,
  });
  const logoInput = useRef<HTMLInputElement>(null);
  const portfolioInput = useRef<HTMLInputElement>(null);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<PagePreviewDraft | null>(null);
  const [draft, setDraft] = useState<NewPageDraft | null>(null);
  const [savedId, setSavedId] = useState(product?.id ?? "");
  const [draftKey, setDraftKey] = useState(product?.draftKey ?? "");
  const [savedSlug, setSavedSlug] = useState(product?.slug ?? "");
  const [notice, setNotice] = useState<"saved" | null>(announceSaved ? "saved" : null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [accountIntent, setAccountIntent] = useState<"draft" | "publish">("publish");
  const [confirmClear, setConfirmClear] = useState(false);
  const [seller, setSeller] = useState(sellerName);
  const [needsAccount, setNeedsAccount] = useState(guest);
  const [accountOpen, setAccountOpen] = useState(false);
  const [ready] = useState(true);
  const [resetKey, setResetKey] = useState(0);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [live, setLive] = useState<Record<string, string>>({});
  const [photoOpen, setPhotoOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [photoNote, setPhotoNote] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const keptCount = useRef(0);
  const photosSynced = useRef(false);
  const published = product?.status === "published";
  const retired = product?.status === "deactivated";
  const [reactivateOpen, setReactivateOpen] = useState(false);
  const buy = cta === "buy";
  const file = cta === "file";
  const priced = buy || file;
  const quote = cta === "quote";
  const stepped = priced || quote;
  const fresh = !product;
  keptCount.current = photos.filter((photo) => photo.kind === "kept").length;

  useEffect(() => {
    const errors = state.fieldErrors;
    if (!errors) return;
    const productKeys = Object.keys(errors).filter((key) => !ACCOUNT_FIELDS.has(key));
    if (productKeys.length === 0) return;
    setAccountOpen(false);
    setPreviewing(false);
    const details = ["title", "description", "videoUrl", "images", "category", "fileLinks", "digitalRights"].some((key) => errors[key]);
    if (quote) {
      if (["businessName", "businessBio", "businessLogo", "caseImages"].some((key) => errors[key])) setStep(1);
      else if (details || ["location", "fulfillment", "contactEmail", "contactPhone", "shippingNote", "sellerContact", "quotePriceAmount", "quotePriceMin", "quotePriceMax", "quotePriceUnitName"].some((key) => errors[key])) setStep(2);
      else setStep(3);
      return;
    }
    if (!priced) return;
    if (details) setStep(1);
    else setStep(2);
  }, [priced, quote, state.fieldErrors]);

  useEffect(() => {
    if (state.productId && (state.stripeUrl || state.error)) setSavedId(state.productId);
    if (state.slug && (state.stripeUrl || state.error)) setSavedSlug(state.slug);
    if (state.stripeUrl) {
      if (openedStripe.current === state.stripeUrl) return;
      openedStripe.current = state.stripeUrl;
      const popup = consumeStripePopup();
      if (popup && !popup.closed) {
        popup.location.href = state.stripeUrl;
        return;
      }
      setStripeFallback(state.stripeUrl);
      return;
    }
    if (state.error) {
      const popup = consumeStripePopup();
      popup?.close();
    }
  }, [state.error, state.productId, state.slug, state.stripeUrl]);

  useEffect(() => {
    if (state.displayName) setSeller(state.displayName);
    if (state.signedIn) {
      setNeedsAccount(false);
      setAccountOpen(false);
    }
  }, [state.displayName, state.signedIn]);

  const editing = Boolean(product);
  useEffect(() => {
    if (product?.id) setSavedId(product.id);
    if (product?.draftKey) {
      rememberDraftKey(product.draftKey);
      setDraftKey(product.draftKey);
    }
  }, [product?.id, product?.draftKey]);

  useEffect(() => {
    if (editing) return;
    setDraftKey((current) => current || nextDraftKey());
  }, [editing]);

  useEffect(() => {
    if (!state.saved || !state.productId || state.savedAt == null || seenSave.current === state.savedAt) return;
    seenSave.current = state.savedAt;
    const images = state.images ?? [];
    savedRecord.current = { productId: state.productId, slug: state.slug, savedImages: images };
    setSavedId(state.productId);
    setSavedSlug(state.slug ?? "");
    setPhotos((current) => {
      for (const photo of current) {
        if (photo.kind === "new") URL.revokeObjectURL(photo.src);
      }
      restoredFiles.current = [];
      return images.map((src) => ({ id: src, kind: "kept" as const, src }));
    });
    if (!product) {
      imageDraft.current = [];
      latest.current = {
        ...(latest.current ?? { fields: {}, checks: {}, images: [] }),
        productId: state.productId,
        slug: state.slug,
        savedImages: images,
        images: [],
      };
    }
    setNotice("saved");
  }, [product, state]);

  function remember() {
    const form = formRef.current;
    if (!form || product || skipSave.current) return;
    const next = captureDraft(form, imageDraft.current);
    next.productId = savedRecord.current.productId;
    next.slug = savedRecord.current.slug;
    next.savedImages = savedRecord.current.savedImages;
    latest.current = next;
  }

  useEffect(() => {
    if (!ready || product) return;
    const images = imageDraft.current;
    let cancel = false;
    if (!images.length) {
      restoredFiles.current = [];
      return;
    }
    void Promise.all(
      images.map(async (image) => {
        const blob = await (await fetch(image.dataUrl)).blob();
        return new File([blob], image.name || "photo", { type: image.type || blob.type });
      }),
    ).then((files) => {
      if (cancel) return;
      setPhotos((current) => {
        if (current.some((photo) => photo.kind === "new")) return current;
        const next = [
          ...current,
          ...files.map((file) => ({ id: crypto.randomUUID(), kind: "new" as const, src: URL.createObjectURL(file), file })),
        ];
        restoredFiles.current = next.flatMap((photo) => (photo.kind === "new" ? [photo.file] : []));
        return next;
      });
    });
    return () => {
      cancel = true;
    };
  }, [ready, product, resetKey]);

  useEffect(() => {
    const files = photos.flatMap((photo) => (photo.kind === "new" ? [photo.file] : []));
    restoredFiles.current = files;
    if (!photosSynced.current) {
      photosSynced.current = true;
      return;
    }
    let cancel = false;
    void Promise.all(files.map(readDraftImage))
      .then((drafts) => {
        if (cancel) return;
        imageDraft.current = drafts;
        remember();
      })
      .catch(() => {
        if (!cancel) imageDraft.current = [];
      });
    return () => {
      cancel = true;
    };
    // remember reads the form; photos is the only changing input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos]);

  useEffect(() => {
    if (product || !ready) return;
    const form = formRef.current;
    if (!form) return;
    const onInput = () => remember();
    form.addEventListener("input", onInput);
    form.addEventListener("change", onInput);
    form.addEventListener("click", onInput);
    return () => {
      form.removeEventListener("input", onInput);
      form.removeEventListener("change", onInput);
      form.removeEventListener("click", onInput);
    };
    // remember reads refs; rebinding only when the form remounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, ready, resetKey, cta]);

  useEffect(() => {
    if (product || !ready) return;
    const form = formRef.current;
    const onReset = () => {
      const saved = latest.current;
      if (!form || !saved || skipSave.current) return;
      window.setTimeout(() => restoreDraft(form, saved), 0);
    };
    form?.addEventListener("reset", onReset);
    return () => form?.removeEventListener("reset", onReset);
  }, [product, ready, resetKey]);

  const stepSeen = useRef(false);
  useEffect(() => {
    if (product || !ready) return;
    if (!stepSeen.current) {
      stepSeen.current = true;
      return;
    }
    remember();
    // Hidden buy fields update without an input event when the step changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, ready, step]);

  useEffect(() => {
    const form = formRef.current;
    if (form) refreshRef.current(form);
  }, [photos, state.fieldErrors, localErrors]);

  function fieldValue(form: HTMLFormElement, name: string) {
    const field = form.elements.namedItem(name);
    if (field instanceof RadioNodeList) return field.value.trim();
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) return field.value.trim();
    return "";
  }

  function activeProblem(form: HTMLFormElement, name: string) {
    const value = fieldValue(form, name);
    if (name === "title") {
      if (value.length < 2) return "Enter a product name.";
      if (value.length > 80) return "Keep the name under 80 characters.";
      return null;
    }
    if (name === "category") {
      if (cta === "contact" || cta === "file") return null;
      const kind = fieldValue(form, "categoryKind");
      return categoryProblem(kind, fieldValue(form, "categoryGroup"), value, cta === "buy" || cta === "quote");
    }
    if (name === "description") {
      const visible = descriptionPlain(value);
      if (visible.length > 2000) return `Keep the description under 2,000 characters (${visible.length.toLocaleString("en-US")} so far).`;
      return null;
    }
    if (name === "videoUrl") {
      if (!value) return null;
      try {
        const url = new URL(value);
        if (url.protocol === "http:" || url.protocol === "https:") return null;
      } catch {
        return "Enter a full http(s) video link.";
      }
      return "Enter a full http(s) video link.";
    }
    if (name === "fileLinks" || name === "fileLinksJson") {
      if (cta !== "file") return null;
      return parseFileLinks(fieldValue(form, "fileLinksJson")).error;
    }
    if (name === "price") {
      if (!value) return "Enter a price of at least $0.50.";
      if (!/^\d+(\.\d{1,2})?$/.test(value)) return "Enter a price like 128 or 128.50.";
      if (Math.round(Number(value) * 100) < 50) return "Enter a price of at least $0.50.";
      return null;
    }
    if (name === "salePrice") {
      if (!value) return null;
      if (!/^\d+(\.\d{1,2})?$/.test(value)) return "Enter a sale price like 99 or 99.50.";
      if (Math.round(Number(value) * 100) < 50) return "Enter a sale price of at least $0.50.";
      const regular = fieldValue(form, "price");
      if (/^\d+(\.\d{1,2})?$/.test(regular) && Math.round(Number(value) * 100) >= Math.round(Number(regular) * 100)) {
        return "Enter a sale price lower than the regular price.";
      }
      return null;
    }
    if (name === "location") {
      if (cta === "file") return null;
      return cta === "buy" ? placeProblem(value) : value.length >= 2 ? null : "Add a public location, such as a city.";
    }
    if (name === "contentRights") {
      return rightsConfirmed(form) ? null : "Confirm that you own or have permission to use the content in this listing.";
    }
    if (name === "paymentMethods") {
      if (cta === "file") return null;
      if (cta !== "buy") return null;
      const country = splitLocation(fieldValue(form, "location")).country;
      if (!country) return "Choose a country before choosing how buyers pay.";
      const methods = parsePaymentMethods(value || "[]", country);
      if (methods.length === 0) return "Choose at least one way buyers can pay.";
      const ships = ["shippingEnabled", "deliveryEnabled"].some((item) => {
        const field = form.elements.namedItem(item);
        return field instanceof HTMLInputElement && field.checked;
      });
      if (ships && !methods.some((id) => isTransferMethod(id))) {
        return "Add a transfer method for delivery and shipping, such as Interac, PayPal, or Venmo.";
      }
      const depositRaw = fieldValue(form, "pickupDeposit").trim() || "0";
      const depositCents = /^\d+(\.\d{1,2})?$/.test(depositRaw) ? Math.round(Number(depositRaw) * 100) : 0;
      return cashDepositProblem(methods, depositCents, stripeReady, fieldValue(form, "allowCardDeposit") !== "0");
    }
    if (name === "pickupDeposit") {
      if (cta !== "buy") return null;
      if (!value) return null;
      if (!/^\d+(\.\d{1,2})?$/.test(value)) return "Enter a deposit like 10 or 0.";
      const price = fieldValue(form, "price");
      if (/^\d+(\.\d{1,2})?$/.test(price) && Math.round(Number(value) * 100) > Math.round(Number(price) * 100)) {
        return "Keep the deposit at or below the item price.";
      }
      return null;
    }
    if (name === "cardPaymentUrl") {
      if (cta === "file") return null;
      if (cta !== "buy") return null;
      const methods = parsePaymentMethods(fieldValue(form, "paymentMethods") || "[]", splitLocation(fieldValue(form, "location")).country);
      if (!methods.includes("card")) return null;
      return cardLinkProblem(value);
    }
    if (name === "interacEmail") {
      if (cta !== "buy" && cta !== "file") return null;
      const methods = parsePaymentMethods(fieldValue(form, "paymentMethods") || "[]", splitLocation(fieldValue(form, "location")).country);
      if (!methods.includes("interac")) return null;
      return interacEmailProblem(value);
    }
    if (name === "venmoUsername") {
      if (cta !== "buy" && cta !== "file") return null;
      const methods = parsePaymentMethods(fieldValue(form, "paymentMethods") || "[]", splitLocation(fieldValue(form, "location")).country);
      if (!methods.includes("venmo")) return null;
      return venmoUsernameProblem(value);
    }
    if (name === "paypalEmail") {
      if (cta !== "file") return null;
      if (!value.trim()) return null;
      return safeEmail(value) ? null : "Enter a PayPal email like name@email.com.";
    }
    if (name === "paypalMe") {
      if (cta !== "buy") return null;
      const methods = parsePaymentMethods(fieldValue(form, "paymentMethods") || "[]", splitLocation(fieldValue(form, "location")).country);
      if (!methods.includes("paypal")) return null;
      return paypalMeProblem(value);
    }
    if (name === "sellerContact") {
      if (cta !== "buy" && cta !== "file") return null;
      return sellerContactProblem(fieldValue(form, "sellerContactMode") || "email", value);
    }
    if (name === "contactEmail") {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? null : cta === "quote" ? "Enter a contact email." : "Enter an email for buyer replies.";
    }
    if (name === "quantityAvailable") {
      const mode = form.elements.namedItem("quantityMode");
      if (!(mode instanceof RadioNodeList) || mode.value !== "limited") return null;
      return /^\d{1,4}$/.test(value) ? null : "Enter how many you can sell, or choose Unlimited.";
    }
    if (name === "pickupNote") return value.length >= 2 ? null : "Add the pickup address.";
    if (name === "shippingNote") {
      if (cta !== "buy") return null;
      const ship = form.elements.namedItem("shippingEnabled");
      if (!(ship instanceof HTMLInputElement) || !ship.checked) return null;
      return value.trim().length >= 2 ? null : "Enter the delivery area.";
    }
    if (name === "shippingFee") return !value || /^\d+(\.\d{1,2})?$/.test(value) ? null : "Enter a shipping fee like 20 or leave it blank.";
    if (name === "freeShippingOver") {
      if (!value) return null;
      if (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) <= 0) return "Enter an amount like 50, or leave it blank.";
      return null;
    }
    if (name === "deliveryFee") return !value || /^\d+(\.\d{1,2})?$/.test(value) ? null : "Enter a delivery fee like 18 or 0.";
    if (name === "deliveryRadiusKm") return /^\d{1,4}$/.test(value) ? null : "Enter a radius in kilometres.";
    if (name === "images") {
      const count = keptCount.current + restoredFiles.current.length;
      if (count > 6) return "Use up to 6 photos.";
      if (count < 1) return "Add at least one photo.";
      return null;
    }
    if (name === "fulfillment") {
      const names = cta === "buy"
        ? ["pickupEnabled", "shippingEnabled"]
        : ["pickupEnabled", "deliveryEnabled", "shippingEnabled", "onsiteEnabled", "remoteEnabled", "atLocationEnabled"];
      const chosen = names.some((item) => {
        const field = form.elements.namedItem(item);
        return field instanceof HTMLInputElement && field.checked;
      });
      if (chosen) return null;
      return cta === "buy" ? "Choose pickup, delivery, or shipping." : "Choose how you will provide it.";
    }
    return undefined;
  }

  function detailProblems() {
    const form = formRef.current;
    const errors: Record<string, string> = {};
    if (!form) return errors;
    for (const key of cta === "contact" ? ["title", "description"] : cta === "file" ? ["title", "description", "fileLinks"] : ["title", "description", "category"]) {
      const problem = activeProblem(form, key);
      if (problem) errors[key] = problem;
    }
    return errors;
  }

  function refreshHints(form: HTMLFormElement, fieldName = "") {
    setLive((current) => {
      const names = new Set([...Object.keys(state.fieldErrors ?? {}), ...Object.keys(localErrors), ...Object.keys(current)]);
      if (fieldName) names.add(fieldName);
      if (names.size === 0) return current;
      const next = { ...current };
      let changed = false;
      for (const name of names) {
        const problem = activeProblem(form, name);
        if (problem === undefined) continue;
        const value = problem ?? "";
        if (next[name] !== value) {
          next[name] = value;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }

  function hintFrom(event: React.FormEvent<HTMLFormElement>) {
    const target = event.target;
    const name = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement ? target.name : "";
    if (name === "shippingEnabled" || name === "deliveryEnabled") {
      refreshHints(event.currentTarget, "paymentMethods");
      refreshHints(event.currentTarget, "shippingNote");
    }
    if (name === "categoryKind" || name === "categoryGroup") {
      setLocalErrors((current) => {
        if (!current.category) return current;
        const next = { ...current };
        delete next.category;
        return next;
      });
      setLive((current) => (current.category ? { ...current, category: "" } : current));
    }
    if (name === "category") refreshHints(event.currentTarget, "category");
    refreshHints(event.currentTarget, name);
  }
  refreshRef.current = refreshHints;

  function showStep(next: 1 | 2 | 3 | 4) {
    const leavingDetails = quote && step === 2 && next > 2;
    if (leavingDetails) {
      const errors = detailProblems();
      if (Object.keys(errors).length > 0) {
        setLive((current) => {
          const copy = { ...current };
          let changed = false;
          for (const key of Object.keys(errors)) {
            if (key in copy) {
              delete copy[key];
              changed = true;
            }
          }
          return changed ? copy : current;
        });
        setLocalErrors(errors);
        setPreviewing(false);
        return;
      }
    }
    setLocalErrors({});
    setPreviewing(false);
    setStep(next);
    window.scrollTo({ top: 0 });
  }

  function formText(formData: FormData, key: string) {
    const value = formData.get(key);
    return typeof value === "string" ? value.trim() : "";
  }

  function replaceProfileImages(logo: string, photos: string[]) {
    if (logoInput.current) logoInput.current.value = "";
    if (portfolioInput.current) portfolioInput.current.value = "";
    setLogoImage((current) => {
      if (current && !current.kept) URL.revokeObjectURL(current.src);
      return logo ? { id: logo, src: logo, kept: true } : null;
    });
    setPortfolio((current) => {
      for (const photo of current) if (!photo.kept) URL.revokeObjectURL(photo.src);
      return photos.map((src) => ({ id: src, src, kept: true as const }));
    });
  }

  function applyPreset(name: string) {
    const preset = businessPresets.find((item) => item.name === name);
    const nextName = preset?.name ?? name;
    setChosenName(nextName);
    if (nextName) savedNameRef.current = nextName;
    setProfileCopy({ name: nextName, bio: preset?.bio ?? "" });
    replaceProfileImages(preset?.logo ?? "", preset?.photos ?? []);
    setProfileEpoch((value) => value + 1);
  }

  function startNewName() {
    savedNameRef.current = chosenName;
    setAddingName(true);
    setChosenName("");
    setProfileCopy({ name: "", bio: "" });
    replaceProfileImages("", []);
    setProfileEpoch((value) => value + 1);
  }

  function showSavedNames() {
    setAddingName(false);
    const restore = businessPresets.find((item) => item.name === savedNameRef.current);
    applyPreset(restore?.name ?? "");
  }

  function openPreview(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    const form = formRef.current;
    if (!form) return;
    const previewForm = new FormData(form);
    const displayName = cta === "quote" && previewForm.get("profileSkipped") !== "1" ? formText(previewForm, "businessName") : "";
    const next = readPagePreview(previewForm, photos.map((photo) => photo.src), cta, displayName || seller);
    remember();
    // Wait until this click finishes. Replacing the button immediately can submit the form.
    window.setTimeout(() => {
      setPreview(next);
      setPreviewing(true);
      window.scrollTo({ top: 0 });
    }, 0);
  }

  function fileRightsDue(form: HTMLFormElement) {
    let links: string[] = [];
    try {
      const parsed = JSON.parse(fieldValue(form, "fileLinksJson")) as unknown;
      if (Array.isArray(parsed)) links = parsed.filter((item): item is string => typeof item === "string");
    } catch {
      links = [];
    }
    return digitalRightsDue({
      confirmed: Boolean(product?.rightsConfirmed),
      confirmedVersion: product?.rightsContentVersion ?? "",
      confirmedPolicy: product?.rightsIpVersion ?? "",
      fileLinks: links,
      images: photos.filter((photo) => photo.kind === "kept").map((photo) => photo.src),
      imagesChanged: photos.some((photo) => photo.kind === "new"),
    });
  }

  function ensureIdentity(form: HTMLFormElement) {
    const id = savedId || product?.id || "";
    if (id) hiddenInput(form, "id").value = id;
    const key = (product?.draftKey || draftKey || (product ? "" : nextDraftKey())).toLowerCase();
    if (key && key !== draftKey) setDraftKey(key);
    if (key) hiddenInput(form, "draftKey").value = key;
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const intent = submitter instanceof HTMLButtonElement && submitter.name === "intent" ? submitter.value : "";
    if (intent === "draft" || intent === "publish" || intent === "stripe") ensureIdentity(event.currentTarget);
    if (intent !== "draft" && intent !== "publish" && intent !== "stripe") {
      event.preventDefault();
      consumeStripePopup()?.close();
      return;
    }
    if (intent === "stripe" && !file) {
      event.preventDefault();
      consumeStripePopup()?.close();
      return;
    }
    if (intent !== "draft" && intent !== "stripe" && blockedOffer()) {
      event.preventDefault();
      return;
    }
    if (intent === "publish" && blockedPayments()) {
      event.preventDefault();
      return;
    }
    if (intent === "publish" && file) {
      const form = formRef.current;
      if (form && fileRightsDue(form) && !boxCheckedByName(form, "digitalRights")) {
        event.preventDefault();
        setPreviewing(false);
        setStep(1);
        setLive((current) => ({ ...current, digitalRights: "Confirm that you own this content or have permission to sell and distribute it." }));
        return;
      }
      setLive((current) => (current.digitalRights ? { ...current, digitalRights: "" } : current));
    } else if (intent === "publish") {
      const form = formRef.current;
      if (!form || !rightsConfirmed(form)) {
        event.preventDefault();
        setLive((current) => ({ ...current, contentRights: "Confirm that you own or have permission to use the content in this listing." }));
        return;
      }
      setLive((current) => (current.contentRights ? { ...current, contentRights: "" } : current));
    }
    if (needsAccount && !accountOpen) {
      event.preventDefault();
      consumeStripePopup()?.close();
      setAccountIntent(intent === "publish" ? "publish" : "draft");
      setAccountOpen(true);
      return;
    }
    if (intent === "stripe") {
      event.preventDefault();
      remember();
      setStripeFallback("");
      const data = new FormData(event.currentTarget);
      data.set("connectStripe", "1");
      data.set("intent", "stripe");
      startTransition(() => {
        formAction(data);
      });
      return;
    }
    remember();
  }

  function blockedOffer() {
    const form = formRef.current;
    if (!form || (cta !== "buy" && cta !== "file")) return false;
    const problems: Record<string, string> = {};
    for (const key of cta === "file" ? ["price", "salePrice"] : ["price", "salePrice", "location"]) {
      const problem = activeProblem(form, key);
      if (problem) problems[key] = problem;
    }
    if (Object.keys(problems).length === 0) return false;
    setLive((current) => ({ ...current, ...problems }));
    setPreviewing(false);
    setStep(2);
    window.scrollTo({ top: 0 });
    return true;
  }

  function blockedPayments() {
    const form = formRef.current;
    if (!form || (cta !== "buy" && cta !== "file")) return false;
    const problems: Record<string, string> = {};
    for (const key of ["paymentMethods", "cardPaymentUrl", "interacEmail", "venmoUsername", "paypalMe", "paypalEmail", "sellerContact", "shippingNote", "pickupDeposit"]) {
      const problem = activeProblem(form, key);
      if (problem) problems[key] = problem;
    }
    if (Object.keys(problems).length === 0) return false;
    setLive((current) => ({ ...current, ...problems }));
    setPreviewing(false);
    setStep(2);
    const anchor = problems.shippingNote ? "[name=shippingNote]" : problems.sellerContact ? "[data-seller-contact]" : "[data-payment-methods]";
    document.querySelector(anchor)?.scrollIntoView({ block: "center" });
    return true;
  }

  function openAccount(intent: "draft" | "publish") {
    if (intent === "publish" && blockedOffer()) return;
    if (intent === "publish" && blockedPayments()) return;
    remember();
    setAccountIntent(intent);
    setAccountOpen(true);
  }

  const PHOTO_TYPES: Record<string, boolean> = { "image/jpeg": true, "image/png": true, "image/webp": true };

  function rememberFiles(next: ListingPhoto[]) {
    restoredFiles.current = next.flatMap((photo) => (photo.kind === "new" ? [photo.file] : []));
    return next;
  }

  function placeFramed(file: File, replaceId: string | null) {
    const src = URL.createObjectURL(file);
    const photo: ListingPhoto = { id: crypto.randomUUID(), kind: "new", src, file };
    setPhotos((current) => {
      if (replaceId) {
        const next = current.map((item) => {
          if (item.id !== replaceId) return item;
          if (item.kind === "new") URL.revokeObjectURL(item.src);
          return photo;
        });
        return rememberFiles(next);
      }
      if (current.length >= 6) {
        URL.revokeObjectURL(src);
        return current;
      }
      return rememberFiles([...current, photo]);
    });
  }

  function advanceFrame(current: FrameRequest): FrameRequest | null {
    if (current.revoke) URL.revokeObjectURL(current.src);
    const [next, ...rest] = current.pending;
    if (!next) return null;
    return {
      src: URL.createObjectURL(next),
      revoke: true,
      replaceId: null,
      pending: rest,
      index: current.index + 1,
      total: current.total,
    };
  }

  function closeFrame() {
    setFraming((current) => {
      if (current?.revoke) URL.revokeObjectURL(current.src);
      return null;
    });
  }

  function acceptFrame(file: File) {
    if (!framing) return;
    placeFramed(file, framing.replaceId);
    setFraming(advanceFrame(framing));
  }

  function skipFrame() {
    if (!framing) return;
    setFraming(advanceFrame(framing));
  }

  function editPhoto(photo: ListingPhoto) {
    setFraming({ src: photo.src, revoke: false, replaceId: photo.id, pending: [], index: 1, total: 1 });
  }

  function addImageFiles(incoming: File[]) {
    const images = incoming.filter((file) => PHOTO_TYPES[file.type]);
    if (images.length < incoming.length) setPhotoNote("Use JPG, PNG, or WebP photos.");
    else setPhotoNote("");
    const room = Math.max(0, 6 - photos.length);
    if (room === 0) {
      setPhotoNote("Use up to 6 photos.");
      return;
    }
    const accepted = images.slice(0, room);
    if (images.length > room) setPhotoNote("Use up to 6 photos.");
    const [first, ...rest] = accepted;
    if (!first) return;
    setFraming({
      src: URL.createObjectURL(first),
      revoke: true,
      replaceId: null,
      pending: rest,
      index: 1,
      total: accepted.length,
    });
    setPhotoOpen(false);
  }

  function onFiles(event: React.ChangeEvent<HTMLInputElement>) {
    addImageFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  }

  function chooseLogo(file: File) {
    const problem = profilePhotoProblem(file);
    if (problem) {
      assignFiles(logoInput.current, logoImage?.file ? [logoImage.file] : []);
      setLocalErrors((current) => ({ ...current, businessLogo: problem }));
      return;
    }
    setLogoImage((current) => {
      if (current && !current.kept) URL.revokeObjectURL(current.src);
      return { id: crypto.randomUUID(), src: URL.createObjectURL(file), kept: false, file };
    });
    assignFiles(logoInput.current, [file]);
    setLocalErrors((current) => ({ ...current, businessLogo: "" }));
  }

  function removeLogo() {
    setLogoImage((current) => {
      if (current && !current.kept) URL.revokeObjectURL(current.src);
      return null;
    });
    if (logoInput.current) logoInput.current.value = "";
    setLocalErrors((current) => ({ ...current, businessLogo: "" }));
  }

  function addPortfolio(files: File[]) {
    const next = [...portfolio];
    let problem = "";
    for (const file of files) {
      if (next.length >= PORTFOLIO_LIMIT) {
        problem = "Use up to 4 photos.";
        break;
      }
      const issue = profilePhotoProblem(file);
      if (issue) {
        problem = issue;
        continue;
      }
      next.push({ id: crypto.randomUUID(), src: URL.createObjectURL(file), kept: false, file });
    }
    setPortfolio(next);
    assignFiles(portfolioInput.current, next.flatMap((photo) => (photo.file ? [photo.file] : [])));
    setLocalErrors((current) => ({ ...current, caseImages: problem }));
  }

  function removePortfolio(id: string) {
    const next = portfolio.filter((photo) => photo.id !== id);
    const removed = portfolio.find((photo) => photo.id === id);
    if (removed && !removed.kept) URL.revokeObjectURL(removed.src);
    setPortfolio(next);
    assignFiles(portfolioInput.current, next.flatMap((photo) => (photo.file ? [photo.file] : [])));
    setLocalErrors((current) => ({ ...current, caseImages: "" }));
  }

  function closeSaved() {
    setNotice(null);
    if (!announceSaved) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("saved")) return;
    url.searchParams.delete("saved");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function clearAll() {
    skipSave.current = true;
    latest.current = null;
    imageDraft.current = [];
    restoredFiles.current = [];
    savedRecord.current = {};
    setSavedId("");
    setSavedSlug("");
    setNotice(null);
    setPhotos((current) => {
      for (const photo of current) {
        if (photo.kind === "new") URL.revokeObjectURL(photo.src);
      }
      return [];
    });
    setFraming((current) => {
      if (current?.revoke) URL.revokeObjectURL(current.src);
      return null;
    });
    setDraft(null);
    setStep(1);
    setPreviewing(false);
    setPreview(null);
    setResetKey((key) => key + 1);
    setLocalErrors({});
    setLive({});
    setPhotoOpen(false);
    setPhotoNote("");
    setProfileSkipped(false);
    setLogoImage((current) => {
      if (current && !current.kept) URL.revokeObjectURL(current.src);
      return null;
    });
    setPortfolio((current) => {
      for (const photo of current) if (!photo.kept) URL.revokeObjectURL(photo.src);
      return [];
    });
    window.setTimeout(() => {
      skipSave.current = false;
    }, 300);
  }

  function removePhoto(id: string) {
    setPhotos((current) => {
      const photo = current.find((item) => item.id === id);
      if (photo?.kind === "new") URL.revokeObjectURL(photo.src);
      return rememberFiles(current.filter((item) => item.id !== id));
    });
  }

  function move(index: number, direction: -1 | 1) {
    setPhotos((current) => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      const [item] = next.splice(index, 1);
      if (!item) return current;
      next.splice(target, 0, item);
      return rememberFiles(next);
    });
  }

  if (fresh && !ready) return null;

  const visibleErrors = { ...(state.fieldErrors ?? {}), ...localErrors };
  for (const [key, value] of Object.entries(live)) {
    if (value) visibleErrors[key] = value;
    else delete visibleErrors[key];
  }

  const draftButton =
    published || retired ? null : needsAccount ? (
      <button type="button" onClick={() => openAccount("draft")} className={`${ghostClass} flex-1`}>
        Save draft
      </button>
    ) : (
      <button
        name="intent"
        value="draft"
        disabled={pending}
        onMouseDown={() => {
          if (formRef.current) ensureIdentity(formRef.current);
        }}
        className={`${ghostClass} flex-1`}
      >
        Save draft
      </button>
    );
  const publishButton = needsAccount ? (
    <button type="button" onClick={() => openAccount("publish")} className={`${buttonClass} flex-1`}>
      Publish
    </button>
  ) : retired ? (
    <button type="button" onClick={() => setReactivateOpen(true)} disabled={pending} className={`${buttonClass} flex-1`}>
      Reactivate
    </button>
  ) : (
    <button name="intent" value="publish" disabled={pending} className={`${buttonClass} flex-1`}>
      {pending ? "Saving…" : published ? "Update Twig" : "Publish"}
    </button>
  );

  return (
    <form
      ref={formRef}
      action={formAction}
      noValidate
      onSubmit={onSubmit}
      onInput={hintFrom}
      onChange={hintFrom}
      className="pb-36"
    >
      {framing ? (
        <PhotoFrame
          key={framing.src}
          src={framing.src}
          progress={framing.replaceId === null ? `Photo ${framing.index} of ${framing.total}.` : ""}
          onCancel={closeFrame}
          onSkip={framing.replaceId === null ? skipFrame : undefined}
          onUse={acceptFrame}
        />
      ) : null}
      {photoOpen ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 px-5" onClick={() => setPhotoOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="add-photo-title" className="w-full max-w-sm rounded-[28px] border border-line bg-card p-6 shadow-lg" onClick={(event) => event.stopPropagation()}>
            <h2 id="add-photo-title" className="font-serif text-3xl">Add a photo</h2>
            <div
              data-photo-drop
              tabIndex={0}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                addImageFiles(Array.from(event.dataTransfer.files));
              }}
              onPaste={(event) => {
                const files = Array.from(event.clipboardData.files);
                if (files.length === 0) return;
                event.preventDefault();
                addImageFiles(files);
              }}
              className={`mt-4 grid h-28 place-items-center rounded-2xl border border-dashed px-4 text-center text-sm text-muted outline-none ${dragging ? "border-forest bg-moss" : "border-line bg-white"}`}
            >
              Drag photos here, or paste a copied image.
            </div>
            <button type="button" className={`${buttonClass} mt-4 w-full`} onClick={() => fileInput.current?.click()}>
              Choose files
            </button>
            <button type="button" className={`${ghostClass} mt-2 w-full`} onClick={() => cameraInput.current?.click()}>
              Camera
            </button>
            <button type="button" className={`${ghostClass} mt-2 w-full`} onClick={() => setPhotoOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {confirmClear ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 px-5" onClick={() => setConfirmClear(false)} onKeyDown={(event) => { if (event.key === "Escape") setConfirmClear(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="clear-all-title" className="w-full max-w-sm rounded-[28px] border border-line bg-card p-6 text-center shadow-lg" onClick={(event) => event.stopPropagation()}>
            <h2 id="clear-all-title" className="font-serif text-3xl">{quote ? "Clear this draft" : "Clear all"}</h2>
            <p className="mt-2 text-sm text-muted">{quote ? "This clears the business profile, listing details, inquiry form, and follow-up tools on this page. A draft already saved in your account stays until you save again." : "Are you sure to clear all info?"}</p>
            <button
              type="button"
              className={`${buttonClass} mt-5 w-full`}
              onClick={() => {
                setConfirmClear(false);
                clearAll();
              }}
            >
              {quote ? "Clear draft" : "Clear all"}
            </button>
            <button type="button" className={`${ghostClass} mt-2 w-full`} onClick={() => setConfirmClear(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {notice ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 px-5" onClick={closeSaved} onKeyDown={(event) => { if (event.key === "Escape") closeSaved(); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="draft-saved-title" className="w-full max-w-sm rounded-[28px] border border-line bg-card p-6 text-center shadow-lg" onClick={(event) => event.stopPropagation()}>
            <h2 id="draft-saved-title" className="font-serif text-3xl">Draft saved</h2>
            <p className="mt-2 text-sm text-muted">Your Twig is saved to your account. You can keep editing.</p>
            <button type="button" autoFocus className={`${buttonClass} mt-5 w-full`} onClick={closeSaved}>
              OK
            </button>
          </div>
        </div>
      ) : null}
      {savedId ? <input type="hidden" name="id" value={savedId} /> : null}
      {draftKey ? <input type="hidden" name="draftKey" value={draftKey} /> : null}
      {savedSlug ? <input type="hidden" name="slug" value={savedSlug} /> : null}
      <input type="hidden" name="cta" value={cta} />
      <input type="hidden" name="editorStep" value={step} />
      {photos.map((photo) => (
        <input key={`slot-${photo.id}`} type="hidden" name="photoSlot" value={photo.kind === "kept" ? photo.src : "file"} />
      ))}
      {photos.map((photo) => (
        photo.kind === "kept" ? <input key={photo.id} type="hidden" name="kept" value={photo.src} /> : null
      ))}
      {state.error ? <p className="mb-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-danger">{state.error}</p> : null}
      {stripeFallback ? <p className="mb-4 text-sm"><a href={stripeFallback} target="_blank" rel="noopener noreferrer" className="font-medium text-forest">Open Stripe in a new page</a></p> : null}
      {fresh && !previewing && quote ? (
        <div className="mt-4 flex justify-end">
          <details className="relative">
            <summary className="cursor-pointer list-none rounded-full px-3 py-2 text-sm text-muted hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest">More</summary>
            <div className="absolute right-0 z-10 mt-1 w-44 rounded-2xl border border-line bg-card p-1">
              <button type="button" className="w-full rounded-xl px-3 py-2 text-left text-sm text-danger hover:bg-paper" onClick={() => setConfirmClear(true)}>
                Clear draft
              </button>
            </div>
          </details>
        </div>
      ) : fresh && !previewing ? (
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={() => setConfirmClear(true)} className="text-sm text-danger">
            Clear all
          </button>
        </div>
      ) : null}
      <div key={resetKey} className={previewing ? "hidden" : undefined}>
      {priced ? (
        <div className="mt-6 grid grid-cols-2 gap-2 rounded-full bg-paper-deep p-1">
          <button type="button" onClick={() => showStep(1)} className={`h-11 rounded-full text-sm font-medium ${step === 1 ? "bg-forest text-card" : "text-muted"}`}>
            1 · Details
          </button>
          <button type="button" onClick={() => showStep(2)} className={`h-11 rounded-full text-sm font-medium ${step === 2 ? "bg-forest text-card" : "text-muted"}`}>
            2 · Price
          </button>
        </div>
      ) : null}
      {quote ? (
        <QuoteProgress
          step={step}
          onStep={(next) => {
            if (step === 1 && next !== 1) setProfileSkipped(false);
            showStep(next);
          }}
        />
      ) : null}

      {quote ? (
        <div className={step === 1 ? "mt-8 space-y-4" : "hidden"}>
          <input type="hidden" name="profileSkipped" value={profileSkipped ? "1" : "0"} />
          <div className="flex items-baseline gap-2">
            <h2 className="font-serif text-2xl">Business profile</h2>
            <span className="text-sm text-muted">Optional</span>
          </div>
          <p className="text-sm leading-6 text-muted">Choose one display name for this Twig. Add a new name, or pick one you saved before. The logo, bio, and photos show on your seller profile. If you skip, the listing uses your account name.</p>
          <Field label="Display name">
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                {addingName ? (
                  <input key={`name-${profileEpoch}`} name="businessName" defaultValue={chosenName} placeholder="North Yard Studio" maxLength={80} className={inputClass} />
                ) : (
                  <select name="businessName" value={chosenName} onChange={(event) => { const name = event.target.value; applyPreset(name); }} className={inputClass}>
                    <option value="">Choose a saved name</option>
                    {businessPresets.map((preset) => (
                      <option key={preset.id} value={preset.name}>{preset.name}</option>
                    ))}
                  </select>
                )}
              </div>
              {businessPresets.length > 0 ? (
                <button type="button" className={`${ghostClass} shrink-0 px-4`} onClick={addingName ? showSavedNames : startNewName}>
                  {addingName ? "Saved" : "Add"}
                </button>
              ) : null}
            </div>
          </Field>
          <Field label="About your business">
            <textarea key={`bio-${profileEpoch}`} name="businessBio" defaultValue={profileCopy.bio} rows={3} placeholder="We embroider names and logos on shirts and hats." onInput={(event) => { const bio = event.currentTarget.value; setProfileCopy((current) => ({ ...current, bio })); }} className={`${inputClass} h-auto py-3`} />
          </Field>
          <div>
            <span className={labelClass}>Logo</span>
            <div className="flex items-center gap-3">
              {logoImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoImage.src} alt="" className="size-16 rounded-xl border border-line bg-white object-contain" />
              ) : null}
              <button type="button" className={`${ghostClass} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest`} onClick={() => logoInput.current?.click()}>{logoImage ? "Replace logo" : "Upload logo"}</button>
              {logoImage ? <button type="button" className="text-sm font-medium text-danger" onClick={removeLogo}>Remove</button> : null}
            </div>
            {logoImage?.kept ? <input type="hidden" name="businessLogoKept" value={logoImage.src} /> : null}
            <input ref={logoInput} name="businessLogo" type="file" accept="image/jpeg,image/png,image/webp" tabIndex={-1} className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) chooseLogo(file); }} />
            <p className="mt-2 text-sm text-muted">{PROFILE_PHOTO_HELP}</p>
            {visibleErrors.businessLogo ? <p className="mt-1 text-sm text-danger">{visibleErrors.businessLogo}</p> : null}
          </div>
          <div>
            <span className={labelClass}>Portfolio photos</span>
            {portfolio.length > 0 ? (
              <ul className="mb-3 grid grid-cols-4 gap-2">
                {portfolio.map((photo) => (
                  <li key={photo.id} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.src} alt="" className="aspect-square w-full rounded-xl border border-line object-cover" />
                    <button type="button" className="mt-1 text-sm font-medium text-danger" onClick={() => removePortfolio(photo.id)}>Remove</button>
                    {photo.kept ? <input type="hidden" name="caseKept" value={photo.src} /> : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {portfolio.length < PORTFOLIO_LIMIT ? (
              <button type="button" className={`${ghostClass} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest`} onClick={() => portfolioInput.current?.click()}>Add photos</button>
            ) : null}
            <input ref={portfolioInput} name="caseImages" type="file" accept="image/jpeg,image/png,image/webp" multiple tabIndex={-1} className="sr-only" onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; addPortfolio(files); }} />
            <p className="mt-2 text-sm text-muted">{PROFILE_PHOTO_HELP} Up to {PORTFOLIO_LIMIT}.</p>
            {visibleErrors.caseImages ? <p className="mt-1 text-sm text-danger">{visibleErrors.caseImages}</p> : null}
          </div>
        </div>
      ) : null}

      <div className={quote ? (step === 2 ? undefined : "hidden") : stepped && step !== 1 ? "hidden" : undefined}>
      <Section title={cta === "quote" ? "Service or Product" : cta === "contact" ? "What can they ask about?" : ""} required={cta === "quote"}>
        <Field label={cta === "quote" ? "" : "Product Title"} required={cta !== "quote"} error={visibleErrors.title}>
          <input name="title" defaultValue={textValue(draft, "title", product?.title)} placeholder="Cedar planter box (at least 2 characters)" aria-label={cta === "quote" ? "Product/Service Title" : undefined} className={inputClass} />
        </Field>
        {cta === "contact" ? null : file ? (
          <div>
            <span className={labelClass}>Product category</span>
            <input value="Digital file" disabled aria-label="Product category" className={`${inputClass} disabled:cursor-not-allowed disabled:bg-paper-deep disabled:opacity-70`} />
            <input type="hidden" name="categoryKind" value="product" />
            <input type="hidden" name="categoryGroup" value="digital-file" />
            <input type="hidden" name="category" value="digital-file" />
            <Field label="Brand" optional>
              <input name="brand" defaultValue={textValue(draft, "brand", product?.brand)} placeholder="(optional)" className={inputClass} />
            </Field>
          </div>
        ) : (
          <>
            <CategoryFields
              kind={textValue(draft, "categoryKind", product?.categoryKind)}
              group={textValue(draft, "categoryGroup", product?.categoryGroup)}
              item={textValue(draft, "category", product?.category)}
              error={visibleErrors.category}
            />
            <Field label="Brand" optional>
              <input name="brand" defaultValue={textValue(draft, "brand", product?.brand)} placeholder="(optional)" className={inputClass} />
            </Field>
          </>
        )}
        <div>
          <span className={labelClass}>
            Short description
            <span className="ml-1 font-normal text-muted"> (optional)</span>
          </span>
          <DescriptionEditor
            value={textValue(draft, "description", product?.description)}
            placeholder={file ? "What the buyer is getting:\n- File types, such as STL, 3MF, or STEP\n- Layer height, material, supports" : "Description for your product/service:\n-Size / Dimensions\n-Material\n-Color\n-Capacity\n-Weight\n-What's included"}
          />
          {visibleErrors.description ? <span className="mt-1 block text-sm text-danger">{visibleErrors.description}</span> : null}
        </div>
        <Field label="Video link" error={visibleErrors.videoUrl}>
          <input name="videoUrl" defaultValue={textValue(draft, "videoUrl", product?.videoUrl ?? "")} placeholder="https://youtu.be/… (http or https)" className={inputClass} />
        </Field>
        <details className="rounded-2xl border border-line bg-white p-4">
          <summary className="cursor-pointer text-sm font-medium">Spanish version (opcional)</summary>
          <p className="mt-2 text-sm text-muted">Shown when a customer switches your page to ES. Anything left blank falls back to English.</p>
          <div className="mt-3 space-y-3">
            <Field label="Título en español">
              <input name="titleEs" defaultValue={product?.titleEs ?? ""} placeholder="Título del producto/servicio" className={inputClass} />
            </Field>
            <Field label="Descripción en español">
              <textarea name="descriptionEs" defaultValue={product?.descriptionEs ?? ""} rows={4} placeholder="Descripción…" className={`${inputClass} h-auto py-3`} />
            </Field>
            <Field label="Texto del botón en español">
              <input name="buttonLabelEs" defaultValue={product?.buttonLabelEs ?? ""} placeholder="Pedir ahora" className={inputClass} />
            </Field>
            <Field label="Nota de recogida en español">
              <input name="pickupNoteEs" defaultValue={product?.pickupNoteEs ?? ""} placeholder="Recogida en…" className={inputClass} />
            </Field>
          </div>
        </details>
      </Section>

      <Section title={file ? "Display photos" : "Photos"}>
        <p className="text-sm text-muted">{file ? "Preview photos only. The file link stays hidden until the order is paid. The first photo is the cover. Up to 6." : "The first photo is the cover and the social preview. Up to 6."}</p>
        {visibleErrors.images ? <p className="text-sm text-danger">{visibleErrors.images}</p> : null}
        {photoNote ? <p className="text-sm text-danger">{photoNote}</p> : null}
        <ul className="space-y-2">
          {photos.map((photo, index) => (
            <li key={photo.id} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-2">
              <button type="button" onClick={() => editPhoto(photo)} className="shrink-0" aria-label={`Adjust ${index === 0 ? "cover" : `photo ${index + 1}`}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.src} alt="" className="h-16 w-16 rounded-xl object-cover" />
              </button>
              <span className="text-sm text-muted">{index === 0 ? "Cover" : `Photo ${index + 1}`}</span>
              <span className="ml-auto flex gap-2 text-sm">
                <button type="button" onClick={() => editPhoto(photo)} className="text-forest">Adjust</button>
                <button type="button" onClick={() => move(index, -1)} className="text-forest">Up</button>
                <button type="button" onClick={() => move(index, 1)} className="text-forest">Down</button>
                <button type="button" onClick={() => removePhoto(photo.id)} className="text-danger">Remove</button>
              </span>
            </li>
          ))}
        </ul>
        {photos.length < 6 ? (
          <button
            type="button"
            aria-label="Add photos"
            onClick={() => setPhotoOpen(true)}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              addImageFiles(Array.from(event.dataTransfer.files));
            }}
            className={`grid h-16 w-full place-items-center rounded-2xl border border-dashed bg-white text-4xl leading-none text-ink ${dragging ? "border-forest bg-moss" : "border-line"}`}
          >
            +
          </button>
        ) : null}
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={onFiles} className="sr-only" />
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" onChange={onFiles} className="sr-only" />
        <p className="text-sm text-muted">
          {photos.some((photo) => photo.kind === "new")
            ? `${photos.filter((photo) => photo.kind === "new").length} ${photos.filter((photo) => photo.kind === "new").length === 1 ? "photo" : "photos"} selected. JPG, PNG, or WebP.`
            : "JPG, PNG, or WebP. Drag, paste, or use the camera. Adjust a photo to choose the square customers see."}
        </p>
      </Section>
      {file ? (
        <FileLinkFields
          links={fileLinkSeed(draft, product)}
          password={textValue(draft, "filePassword", product?.filePassword)}
          error={visibleErrors.fileLinks}
          rightsError={visibleErrors.digitalRights}
        />
      ) : null}
      </div>

      {priced ? (
        <div className={step !== 2 ? "hidden" : undefined}>
          <BuyOfferFields product={product} errors={visibleErrors} seed={fresh ? draft : null} onChange={fresh ? remember : undefined} digital={file} stripeReady={stripeReady} stripeStarted={stripeStarted} stripeCountry={stripeCountry} stripeNotice={stripeNotice} stripeReason={stripeReason} pending={pending} paymentDefaults={paymentDefaults} twigUrl={username && (savedSlug || product?.slug) ? productUrl(username, savedSlug || product?.slug || "") : ""} />
          {file ? null : <AddonsEditor initial={product?.addons ?? []} />}
          <Section title="Order email">
            <Field label="Email for new orders" error={visibleErrors.contactEmail}>
              <input name="contactEmail" type="email" defaultValue={emailValue(draft, product, defaultEmail)} placeholder="name@email.com (email)" className={inputClass} />
              <span className="mt-1.5 block text-sm font-normal text-muted">We’ll notify you at this email address whenever a customer places an order.</span>
            </Field>
          </Section>
        </div>
      ) : null}

      {quote ? (
        <div className={step !== 2 ? "hidden" : undefined}>
          <Section title="Fulfillment area">
            <LocationField location={draft ? (draft.fields.location ?? "") : product?.location} error={visibleErrors.location} />
          </Section>
          <Section title="How will you provide it?">
            {visibleErrors.fulfillment ? <p className="text-sm text-danger">{visibleErrors.fulfillment}</p> : null}
            <ProvideChoice name="pickupEnabled" checked={boxChecked(draft, "pickupEnabled", product?.pickupEnabled)} title="Local pickup" detail="Customer picks it up" />
            <ProvideChoice name="deliveryEnabled" checked={boxChecked(draft, "deliveryEnabled", product?.deliveryEnabled)} title="Local delivery" detail="You deliver to the customer" />
            <ProvideChoice name="shippingEnabled" checked={boxChecked(draft, "shippingEnabled", product?.shippingEnabled)} title="Shipping" detail="Ship by mail or courier" />
            <ProvideChoice name="onsiteEnabled" checked={boxChecked(draft, "onsiteEnabled", product?.onsiteEnabled)} title="On-site service" detail="You go to the customer's location" />
            <ProvideChoice name="remoteEnabled" checked={boxChecked(draft, "remoteEnabled", product?.remoteEnabled)} title="Remote service" detail="Provided online or remotely" />
            <ProvideChoice name="atLocationEnabled" checked={boxChecked(draft, "atLocationEnabled", product?.atLocationEnabled)} title="At my location" detail="Customer comes to your business/location" />
          </Section>
          <Section title="Pricing & contact">
            <QuotePriceFields product={product} errors={visibleErrors} />
            <Field label="Contact email" required error={visibleErrors.contactEmail}>
              <input name="contactEmail" type="email" defaultValue={emailValue(draft, product, defaultEmail)} placeholder="name@email.com (email)" className={inputClass} />
              <span className="mt-1 block text-xs text-muted">Twigigi will send the quote request to this email.</span>
            </Field>
            <Field label="Phone, optional" error={visibleErrors.contactPhone}>
              <input name="contactPhone" defaultValue={textValue(draft, "contactPhone", product?.contactPhone)} placeholder="(optional)" className={inputClass} />
            </Field>
          </Section>
        </div>
      ) : null}

      {quote ? (
        <div className={step !== 3 ? "hidden" : undefined}>
          <QuoteFormFields value={quoteDraft(draft, product)} onChange={remember} />
        </div>
      ) : null}

      {quote ? (
        <div className={step !== 4 ? "hidden" : undefined}>
          <Section title="Follow-up Tools">
            <p className="text-sm text-muted">Optional. You can receive the inquiry and contact the customer yourself. After an inquiry arrives, send any enabled tool from that inquiry. They do not have to be used in order.</p>
            <p className="text-sm text-muted">{FOLLOWUP_DRAFT_LINE}</p>
            <ProvideChoice name="visitEnabled" checked={quoteSettings?.visitEnabled} title="Schedule a Site Visit" detail="Propose a date and time" />
            <ProvideChoice name="offerEnabled" checked={quoteSettings ? quoteSettings.offerEnabled : false} title="Send a Quote" detail="Send a price and scope" />
            <ProvideChoice name="invoiceEnabled" checked={quoteSettings?.invoiceEnabled} title="Send an Invoice" detail="Send an amount and payment instructions" />
          </Section>
        </div>
      ) : null}

      {cta === "contact" ? (
        <>
          <Section title="Place">
            <LocationField location={draft ? (draft.fields.location ?? "") : product?.location} error={visibleErrors.location} />
          </Section>
          <Section title="How buyers reach you">
            <Field label="Reply email" error={visibleErrors.contactEmail}>
              <input name="contactEmail" type="email" defaultValue={emailValue(draft, product, defaultEmail)} placeholder="name@email.com (email)" className={inputClass} />
            </Field>
            <Field label="Phone, optional" error={visibleErrors.contactPhone}>
              <input name="contactPhone" defaultValue={textValue(draft, "contactPhone", product?.contactPhone)} placeholder="(optional)" className={inputClass} />
            </Field>
          </Section>
        </>
      ) : null}
      </div>

      {previewing && preview ? <PagePreview draft={preview} /> : null}

      {previewing && !reactivateOpen && !file ? (
        <div className="mt-6">
          <label className="flex items-start gap-3 text-sm leading-6">
            <input type="checkbox" name="contentRights" value="yes" className="mt-1 h-4 w-4 accent-forest" />
            <span>I confirm that I own or have permission to use the content in this listing and that my listing does not knowingly violate third-party intellectual property rights or applicable law.</span>
          </label>
          {visibleErrors.contentRights ? <p className="mt-2 text-sm text-danger">{visibleErrors.contentRights}</p> : null}
        </div>
      ) : null}

      {previewing ? (
        <div key="preview-actions" className="sticky bottom-3 mt-8 flex gap-2 rounded-full border border-line bg-card p-2 shadow-lg">
          <button type="button" onClick={() => setPreviewing(false)} className={ghostClass}>
            Back
          </button>
          {draftButton}
          {publishButton}
        </div>
      ) : quote && step === 1 ? (
        <div className="sticky bottom-3 z-10 mt-8 flex flex-col gap-2 rounded-[28px] border border-line bg-card p-2 shadow-lg sm:flex-row sm:items-center">
          <button type="button" onClick={() => { setProfileSkipped(true); showStep(2); }} className="order-3 h-12 px-4 text-sm font-medium text-muted hover:text-ink sm:order-1">Skip for now</button>
          {draftButton}
          <button type="button" onClick={() => { setProfileSkipped(false); showStep(2); }} className={`${buttonClass} order-1 w-full sm:order-2 sm:w-auto`}>Continue to listing details</button>
        </div>
      ) : stepped && step === 1 ? (
        <div className="sticky bottom-3 z-10 mt-8 flex gap-2 rounded-full border border-line bg-card p-2 shadow-lg [&_button]:!px-2.5 [&_button]:text-sm">
          {draftButton}
          <button type="button" onClick={() => showStep(2)} className={`${buttonClass} min-w-0 flex-1`}>
            Next
          </button>
        </div>
      ) : quote && step === 2 ? (
        <div className="sticky bottom-3 mt-8 flex gap-2 rounded-full border border-line bg-card p-2 shadow-lg [&_button]:!px-2.5 [&_button]:text-sm">
          <button type="button" onClick={() => showStep(1)} className={`${ghostClass} min-w-0 flex-1`}>Back</button>
          {draftButton}
          <button type="button" onClick={() => showStep(3)} className={`${buttonClass} min-w-0 flex-1`}>Next</button>
        </div>
      ) : quote && step === 3 ? (
        <div className="sticky bottom-3 mt-8 flex gap-2 rounded-full border border-line bg-card p-2 shadow-lg [&_button]:!px-2.5 [&_button]:text-sm">
          <button type="button" onClick={() => showStep(2)} className={`${ghostClass} min-w-0 flex-1`}>Back</button>
          {draftButton}
          <button type="button" onClick={() => showStep(4)} className={`${buttonClass} min-w-0 flex-1`}>Next</button>
        </div>
      ) : (
      <div key="edit-actions" className="sticky bottom-3 mt-8 flex gap-1.5 rounded-full border border-line bg-card p-1.5 shadow-lg [&_button]:!px-2.5 [&_button]:text-sm">
        {stepped ? (
          <button type="button" onClick={() => showStep(quote ? 3 : 1)} className={`${ghostClass} min-w-0 flex-1`}>
            Back
          </button>
        ) : null}
        {draftButton}
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={openPreview} className={`${buttonClass} flex-1`}>
          Preview
        </button>
        {product && !published ? (
          <button type="button" onClick={() => setDiscardOpen(true)} className="inline-flex h-12 min-w-0 flex-1 items-center justify-center rounded-full bg-danger px-2.5 text-sm font-medium text-white">
            Discard
          </button>
        ) : null}
      </div>
      )}
      {discardOpen && product ? createPortal(
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 px-5" onClick={() => setDiscardOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="delete-twig-title" className="w-full max-w-sm rounded-[28px] border border-line bg-card p-6 shadow-lg" onClick={(event) => event.stopPropagation()}>
            <h2 id="delete-twig-title" className="font-serif text-3xl">{retired ? "Delete this Twig" : "Delete this draft"}</h2>
            {retired ? (
              <div className="mt-2 space-y-2 text-sm text-muted">
                <p>This permanently deletes the Twig. It cannot be recovered.</p>
                <p>The deactivation payment terms are canceled. Any time already paid is not refunded, and this Twig cannot be turned back on.</p>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted">This permanently deletes the draft. It cannot be undone.</p>
            )}
            <button
              type="button"
              className="mt-5 inline-flex h-12 w-full items-center justify-center rounded-full bg-danger px-5 text-base font-medium text-white"
              onClick={() => {
                const data = new FormData();
                data.set("id", product.id);
                startTransition(() => {
                  void removeProduct(data);
                });
              }}
            >
              {retired ? "Delete Twig" : "Delete draft"}
            </button>
            <button type="button" onClick={() => setDiscardOpen(false)} className={`${ghostClass} mt-2 w-full`}>
              Not now
            </button>
          </div>
        </div>,
        document.body,
      ) : null}
      <PublishAccount open={accountOpen} pending={pending} state={state} intent={accountIntent} onClose={() => setAccountOpen(false)} />
      {reactivateOpen ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 px-5" onClick={() => setReactivateOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="reactivate-title" className="w-full max-w-sm rounded-[28px] border border-line bg-card p-6 shadow-lg" onClick={(event) => event.stopPropagation()}>
            <h2 id="reactivate-title" className="font-serif text-3xl">Reactivate this Twig</h2>
            <p className="mt-2 text-sm text-muted">This publishes the Twig again and the link works. The 30-day permanent deletion is canceled.</p>
            <label className="mt-4 flex items-start gap-3 text-sm leading-6">
              <input type="checkbox" name={file ? "digitalRights" : "contentRights"} value="yes" className="mt-1 h-4 w-4 accent-forest" />
              <span>{file ? "I confirm that I own this content or have all permissions necessary to list, sell, and distribute it, including its preview images and any linked files." : "I confirm that I own or have permission to use the content in this listing and that my listing does not knowingly violate third-party intellectual property rights or applicable law."}</span>
            </label>
            {file && visibleErrors.digitalRights ? <p className="mt-2 text-sm text-danger">{visibleErrors.digitalRights}</p> : null}
            {!file && visibleErrors.contentRights ? <p className="mt-2 text-sm text-danger">{visibleErrors.contentRights}</p> : null}
            <button name="intent" value="publish" disabled={pending} className={`${buttonClass} mt-5 w-full`}>
              {pending ? "Saving…" : "Reactivate"}
            </button>
            <button type="button" onClick={() => setReactivateOpen(false)} className={`${ghostClass} mt-2 w-full`}>
              Not now
            </button>
          </div>
        </div>
      ) : null}
    </form>
  );
}

const ACCOUNT_FIELDS = new Set(["displayName", "username", "email", "password"]);

function hiddenInput(form: HTMLFormElement, name: string) {
  const found = form.querySelector(`input[type="hidden"][name="${name}"]`);
  if (found instanceof HTMLInputElement) return found;
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = name;
  form.appendChild(input);
  return input;
}

function boxCheckedByName(form: HTMLFormElement, name: string) {
  const field = form.elements.namedItem(name);
  const boxes = field instanceof RadioNodeList ? [...field] : field instanceof HTMLInputElement ? [field] : [];
  return boxes.some((item) => item instanceof HTMLInputElement && item.checked);
}

function rightsConfirmed(form: HTMLFormElement) {
  const field = form.elements.namedItem("contentRights");
  const boxes = field instanceof RadioNodeList ? [...field] : field instanceof HTMLInputElement ? [field] : [];
  return boxes.some((item) => item instanceof HTMLInputElement && item.checked);
}

function restoreDraft(form: HTMLFormElement, draft: NewPageDraft) {
  form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input[name], textarea[name], select[name]").forEach((field) => {
    if (field instanceof HTMLInputElement && (field.type === "file" || field.type === "hidden" || field.type === "submit" || field.type === "button")) return;
    if (field instanceof HTMLInputElement && field.type === "checkbox") {
      if (Object.prototype.hasOwnProperty.call(draft.checks, field.name)) field.checked = draft.checks[field.name];
      return;
    }
    if (field instanceof HTMLInputElement && field.type === "radio") {
      if (draft.fields[field.name] != null) field.checked = field.value === draft.fields[field.name];
      return;
    }
    const value = draft.fields[field.name];
    if (value != null) field.value = value;
  });
}

function textValue(draft: NewPageDraft | null, key: string, fallback = "") {
  if (!draft) return fallback;
  return draft.fields[key] ?? "";
}

function fileLinkSeed(draft: NewPageDraft | null, product?: Product) {
  const raw = draft?.fields.fileLinksJson;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string") && parsed.length > 0) return parsed;
    } catch {
      return product?.fileLinks.length ? product.fileLinks : [""];
    }
  }
  return product?.fileLinks.length ? product.fileLinks : [""];
}

function emailValue(draft: NewPageDraft | null, product: Product | undefined, defaultEmail: string) {
  if (draft) return draft.fields.contactEmail ?? "";
  return product?.contactEmail || defaultEmail;
}

function boxChecked(draft: NewPageDraft | null, name: string, fallback?: boolean) {
  if (draft && Object.prototype.hasOwnProperty.call(draft.checks, name)) return draft.checks[name];
  return fallback;
}

function quoteDraft(draft: NewPageDraft | null, product?: Product): QuoteForm | null {
  if (!draft) return product?.quoteForm ?? null;
  const raw = draft.fields.quoteFormJson;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as QuoteForm;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function QuoteProgress({ step, onStep }: { step: number; onStep: (step: 1 | 2 | 3 | 4) => void }) {
  const label = QUOTE_STEPS[step - 1] ?? QUOTE_STEPS[0];
  return (
    <div className="mt-6">
      <p className="text-sm text-muted sm:sr-only">Step {step} of 4</p>
      <p className="mt-1 font-medium sm:hidden">{label}</p>
      <div className="hidden gap-2 sm:grid sm:grid-cols-4">
        {QUOTE_STEPS.map((name, index) => {
          const number = (index + 1) as 1 | 2 | 3 | 4;
          const current = number === step;
          return (
            <button
              key={name}
              type="button"
              onClick={() => onStep(number)}
              aria-current={current ? "step" : undefined}
              className={`rounded-lg px-1 py-1 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest ${current ? "font-medium text-ink" : "text-muted"}`}
            >
              {number} {name}
            </button>
          );
        })}
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-line" aria-hidden="true">
        <div className="h-full rounded-full bg-forest" style={{ width: `${(step / QUOTE_STEPS.length) * 100}%` }} />
      </div>
    </div>
  );
}

function Section({ title, required, children }: { title?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      {title ? (
        <h2 className="font-serif text-2xl">
          {title}
          {required ? (
            <>
              <span className="text-danger"> *</span>
              <span className="ml-2 align-middle font-sans text-sm font-normal text-muted">Required</span>
            </>
          ) : null}
        </h2>
      ) : null}
      <div className={title ? "mt-4 space-y-4" : "space-y-4"}>{children}</div>
    </section>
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

function LocationField({ location, error }: { location?: string; error?: string }) {
  const initial = splitLocation(location ?? "");
  const [city, setCity] = useState(initial.city);
  const [province, setProvince] = useState(initial.province);
  const [country, setCountry] = useState(initial.country);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState("");
  const hiddenRef = useRef<HTMLInputElement>(null);
  const provinces = PROVINCES[country] ?? {};
  const joined = joinLocation(city, province, country);
  const seen = useRef(false);

  useEffect(() => {
    if (!seen.current) {
      seen.current = true;
      return;
    }
    hiddenRef.current?.dispatchEvent(new Event("input", { bubbles: true }));
  }, [joined]);

  async function locate() {
    setLocating(true);
    setLocateError("");
    try {
      const place = await lookupCurrentPlace();
      setCity(place.city);
      setCountry(place.country);
      setProvince(place.province);
    } catch (reason) {
      setLocateError(reason instanceof Error ? reason.message : "Could not find this location.");
    } finally {
      setLocating(false);
    }
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-ink">Location</span>
        <button type="button" onClick={locate} disabled={locating} className="text-sm text-forest disabled:opacity-60">
          {locating ? "Locating…" : "Use my location"}
        </button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_5.25rem_4.75rem] gap-2">
        <label className="block min-w-0">
          <span className={labelClass}>City</span>
          <input value={city} onChange={(event) => setCity(event.target.value)} placeholder="Edmonton (city)" aria-label="City" className={inputClass} />
        </label>
        <label className="block">
          <span className={`${labelClass} whitespace-nowrap`}>Province</span>
          <select
            value={provinces[province] ? province : ""}
            disabled={!country}
            onChange={(event) => setProvince(event.target.value)}
            aria-label="Province"
            className={`${inputClass} px-2`}
          >
            <option value="">—</option>
            {Object.keys(provinces).map((code) => (
              <option key={code} value={code} title={provinces[code]}>
                {code}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={`${labelClass} whitespace-nowrap`}>Country</span>
          <select
            value={country}
            onChange={(event) => {
              const next = event.target.value;
              setCountry(next);
              if (!PROVINCES[next]?.[province]) setProvince("");
            }}
            aria-label="Country"
            className={`${inputClass} px-2`}
          >
            <option value="">—</option>
            <option value="US">US</option>
            <option value="CA">CA</option>
          </select>
        </label>
      </div>
      <input ref={hiddenRef} type="hidden" name="location" value={joined} />
      <span className="mt-2 block text-xs text-muted">City, province, and country. Do not put a private street address here.</span>
      {locateError ? <span className="mt-1 block text-sm text-danger">{locateError}</span> : null}
      {error ? <span className="mt-1 block text-sm text-danger">{error}</span> : null}
    </div>
  );
}

function ProvideChoice({ name, checked, title, detail }: { name: string; checked?: boolean; title: string; detail: string }) {
  return (
    <label className="flex items-start gap-3 text-base">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-1 h-5 w-5 accent-forest" />
      <span>
        <span className="font-medium">{title}</span>
        <span className="text-muted"> — {detail}</span>
      </span>
    </label>
  );
}
