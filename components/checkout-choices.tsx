"use client";

import { useEffect } from "react";

import { PickupCalendar } from "@/components/pickup-calendar";
import { formatMoney } from "@/lib/format";
import { depositPayMethods, isCashMethod, methodLabel, paypalMeUrl, safeCardUrl, venmoProfileUrl } from "@/lib/payments";
import { buttonClass } from "@/components/ui";

export function PickupFacts({
  location,
  schedules,
  summary,
  selectedTime,
  onTime,
  error = "",
  leadHours = 0,
}: {
  location: string;
  schedules: string[];
  summary: string[];
  selectedTime: string;
  onTime: (value: string) => void;
  error?: string;
  leadHours?: number;
}) {
  return (
    <div className="mt-2 space-y-3 pl-6 text-sm" onClick={(event) => event.stopPropagation()}>
      <p>
        <span className="block text-xs font-medium uppercase tracking-[0.14em] text-muted">Pickup location</span>
        <span className="mt-1 block">{location || "The seller has not added a pickup location."}</span>
      </p>
      <PickupCalendar schedules={schedules} summary={summary} selectedTime={selectedTime} onTime={onTime} error={error} leadHours={leadHours} />
    </div>
  );
}

export function PayChoice({
  methods,
  selected,
  onSelect,
  cardPaymentUrl = "",
  interacEmail = "",
  interacQuestion = "",
  interacPassword = "",
  venmoUsername = "",
  paypalMe = "",
  amountCents = 0,
  currency = "CAD",
  error = "",
  empty = "",
  showPayLink = true,
  depositCents = 0,
  depositMethod = "",
  onDepositMethod,
  depositStripeReady = false,
  allowCardDeposit = true,
}: {
  methods: string[];
  selected: string;
  onSelect: (id: string) => void;
  cardPaymentUrl?: string;
  interacEmail?: string;
  interacQuestion?: string;
  interacPassword?: string;
  venmoUsername?: string;
  paypalMe?: string;
  amountCents?: number;
  currency?: string;
  error?: string;
  empty?: string;
  showPayLink?: boolean;
  depositCents?: number;
  depositMethod?: string;
  onDepositMethod?: (id: string) => void;
  depositStripeReady?: boolean;
  allowCardDeposit?: boolean;
}) {
  const cashDeposit = isCashMethod(selected) && depositCents > 0;
  const dueNow = cashDeposit ? depositCents : amountCents;
  const payMethod = cashDeposit ? depositMethod : selected;
  const venmo = payMethod === "venmo" ? venmoProfileUrl(venmoUsername) : "";
  const paypal = payMethod === "paypal" ? paypalMeUrl(paypalMe, { amountCents: dueNow, currency }) : "";
  const card = selected === "card" ? safeCardUrl(cardPaymentUrl) : "";
  const prepaid = depositPayMethods(methods, depositStripeReady, allowCardDeposit);
  const prepaidKey = prepaid.join("|");
  useEffect(() => {
    if (cashDeposit && prepaid.length > 0 && !prepaid.some((id) => id === depositMethod)) onDepositMethod?.(prepaid[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cashDeposit, prepaidKey, depositMethod]);
  if (methods.length === 0) return empty ? <p className="text-sm text-danger">{empty}</p> : null;
  return (
    <fieldset id="pay-choice">
      <legend className="mb-1.5 block text-sm font-medium text-ink">How do you want to pay?</legend>
      <div className="space-y-2">
        {methods.map((id) => {
          const cash = isCashMethod(id);
          const amount = cash && depositCents > 0 ? depositCents : amountCents;
          const note = cash
            ? depositCents > 0
              ? `Deposit ${formatMoney(depositCents, currency)} now · ${formatMoney(Math.max(0, amountCents - depositCents), currency)} cash at pickup`
              : `${formatMoney(amountCents, currency)} cash at pickup`
            : formatMoney(amountCents, currency);
          return (
          <label key={id} className={`block rounded-2xl border px-4 py-3 ${selected === id ? "border-forest bg-moss" : "border-line"}`}>
            <input type="radio" name="paymentMethod" value={id} checked={selected === id} onChange={() => onSelect(id)} className="mr-2" />
            <span className="font-medium">{cash && depositCents > 0 ? "Book pickup — deposit + cash" : methodLabel(id)}</span>
            <span className="mt-1 block pl-6 text-sm text-muted">{note}{cash && depositCents > 0 ? " · Locks this item for you" : ""}</span>
            <span className="sr-only">{formatMoney(amount, currency)}</span>
          </label>
          );
        })}
      </div>
      {cashDeposit ? (
        <div className="mt-3 space-y-2">
          <p className="text-sm font-medium">Pay the deposit first</p>
          {prepaid.length === 0 ? <p className="text-sm text-danger">This seller needs e-Transfer, PayPal, Venmo, or Stripe card payments to collect the deposit.</p> : null}
          {prepaid.map((id) => (
            <label key={id} className={`block rounded-2xl border px-4 py-3 ${depositMethod === id ? "border-forest bg-moss" : "border-line"}`}>
              <input type="radio" name="depositMethod" value={id} checked={depositMethod === id} onChange={() => onDepositMethod?.(id)} className="mr-2" />
              <span className="font-medium">{methodLabel(id)}</span>
              <span className="mt-1 block pl-6 text-sm text-muted">{formatMoney(depositCents, currency)}{id === "card" ? " · Pay by card now" : ""}</span>
            </label>
          ))}
        </div>
      ) : (
        <input type="hidden" name="depositMethod" value="" />
      )}
      {error ? <p className="mt-1 text-sm text-danger">{error}</p> : null}
      {showPayLink && venmo ? (
        <a href={venmo} target="_blank" rel="noreferrer" className={`${buttonClass} mt-3 w-full`}>
          Pay {formatMoney(dueNow, currency)} with Venmo
        </a>
      ) : null}
      {showPayLink && payMethod === "paypal" ? (
        paypal ? (
          <a href={paypal} target="_blank" rel="noreferrer" className={`${buttonClass} mt-3 w-full`}>
            Pay {formatMoney(dueNow, currency)} with PayPal
          </a>
        ) : (
          <p className="mt-3 text-sm text-muted">The seller has not added a PayPal.Me link.</p>
        )
      ) : null}
      {card ? (
        <a href={card} target="_blank" rel="noreferrer" className={`${buttonClass} mt-3 w-full`}>
          Pay by card
        </a>
      ) : null}
    </fieldset>
  );
}
