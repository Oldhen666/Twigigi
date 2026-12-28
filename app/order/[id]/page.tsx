import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CopyOrderNumber } from "@/components/copy-order-number";
import { DigitalFileAccess } from "@/components/digital-file-access";
import { PrintReceipt } from "@/components/print-receipt";
import { SellerContactButton } from "@/components/seller-contact";
import { InteractionLine } from "@/components/interaction-line";
import { PayMethods } from "@/components/pay-methods";
import { BuyerPay } from "@/components/buyer-pay";
import { ReviewSeller } from "@/components/review-seller";
import { Stage } from "@/components/stage";
import { PersonalizationFacts } from "@/components/personalization-facts";
import { ProofPanel } from "@/components/proof-panel";
import { buttonClass } from "@/components/ui";
import { ReloadForm } from "@/components/reload-form";
import { acceptSellerChange, changeDepositMethod, changeOrderPayment, confirmBuyerPickup, confirmReceipt, leavePickupNote, payDepositByCard, payDigitalFile, requestAnotherPickup } from "@/lib/actions";
import { getCurrentUser } from "@/lib/auth";
import { findUserById, getInteractionBySource, getOrder, getProductById, hasReview } from "@/lib/db";
import { twigigiFileHeld } from "@/lib/copyright";
import { formatFeeRate } from "@/lib/digital-plans";
import { formatDate, formatMoney, orderHeading, pickupTimes } from "@/lib/format";
import { AnotherPickupTime, PickupAgreementReminder } from "@/components/pickup-arrangement";
import { formatPickupChoice, formatClockMinutes, listingPickupPlace, parsePickupChoice, paymentDeadline } from "@/lib/pickup";
import { buyerOrderCopy, buyerPlacement, fulfillmentDone } from "@/lib/order-flow";
import { buyerPayUrl, depositPayMethods, digitalPayMethods, isCashMethod, methodLabel, methodsForFulfillment, safeEmail, safePhone } from "@/lib/payments";
import { confirmStripeSession } from "@/lib/stripe";

async function OrderView({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { id } = await params;
  const query = await searchParams;
  const sessionId = typeof query.session_id === "string" ? query.session_id : null;
  if (sessionId) await confirmStripeSession(id, sessionId);
  const order = getOrder(id);
  if (!order) notFound();
  const account = await getCurrentUser();
  const interaction = getInteractionBySource(order.id);
  const product = getProductById(order.productId);
  const fileSeller = product ? findUserById(product.userId) : null;
  const fileMethods = digitalPayMethods({ paypalEmail: product?.paypalEmail ?? "", stripeReady: Boolean(fileSeller?.stripeChargesEnabled) });
  const seller = findUserById(order.sellerId);
  const paid = order.paymentStatus === "paid" || order.status === "paid" || order.status === "fulfilled";
  const canceled = order.status === "canceled" || order.reviewState === "declined";
  const digital = product?.cta === "file" || order.fulfillment === "digital";
  const fileHeld = digital && twigigiFileHeld(product, fileSeller ?? seller);
  const filePage = digital && paid && (order.fileLinks.length > 0 || Boolean(order.fileSentAt));
  const payFulfillment = order.fulfillment === "delivery" || order.fulfillment === "shipping" ? order.fulfillment : "pickup";
  const offeredPayments = !digital && product ? methodsForFulfillment(product.paymentMethods, payFulfillment) : [];
  const depositStripeReady = Boolean(seller?.stripeChargesEnabled && seller.stripeAccountId);
  const offeredDepositMethods = product ? depositPayMethods(product.paymentMethods, depositStripeReady, product.allowCardDeposit) : [];
  const depositMethods = order.depositMethod && !offeredDepositMethods.includes(order.depositMethod)
    ? [order.depositMethod, ...offeredDepositMethods]
    : offeredDepositMethods;
  const choosingPayment = false; void query;
  const otherPaymentHref = ""; void offeredPayments;
  const copy = buyerOrderCopy(order);
  const question = order.interacQuestion || (order.buyerPayment === "interac" ? product?.interacQuestion ?? "" : "");
  const password = order.interacPassword || (order.buyerPayment === "interac" ? product?.interacPassword ?? "" : "");
  const buyerOwns = Boolean(account && (account.id === order.buyerId || account.email.toLowerCase() === order.email.toLowerCase() || (interaction && (account.id === interaction.buyerId || account.email.toLowerCase() === interaction.buyerEmail))));
  const orderNumber = order.publicRef || interaction?.publicRef || "";
  const itemCount = order.lines.length > 0 ? order.lines.reduce((sum, line) => sum + line.quantity, 0) : order.quantity;
  const fulfillmentLabel = digital
    ? "Digital file"
    : order.fulfillment === "pickup"
      ? "Local pickup"
      : order.fulfillment === "delivery"
        ? "Local delivery"
        : "Shipping";
  const place = order.fulfillment === "pickup" ? (order.pickupPlace || product?.pickupNote.trim() || "") : order.address
  const when = order.fulfillment === "pickup" ? pickupWhen(order.pickupWindow, product?.pickupTime ?? "") : "";
  const trackHref = account
    ? "/orders"
    : `/signup?email=${encodeURIComponent(order.email)}&next=${encodeURIComponent("/orders")}`;
  const contact = sellerContact(product, seller?.email ?? "", digital);
  const shopHref = seller?.username ? `/${seller.username}` : "/";
  const depositUnpaid = !paid && Boolean(product) && isCashMethod(order.buyerPayment) && order.depositCents > 0 && order.depositStatus !== "paid";
  const placement = !canceled && order.reviewState !== "changes" && (digital || order.buyerPayment) ? buyerPlacement(order) : null;
  const showPlaced = Boolean(placement);
  const title = placement?.title ?? copy.title;
  const badge = placement?.badge ?? copy.badge;
  const intro = placement?.intro ?? copy.intro;
  const summaryLines = showPlaced
    ? order.lines.length > 0
      ? order.lines.map((line) => ({
          key: `${line.productId}-${line.variantLabel}`,
          title: line.variantLabel ? `${line.title} · ${line.variantLabel}` : line.title,
          quantity: line.quantity,
          amount: formatMoney(line.subtotalCents, order.currency),
          image: lineImage(line.productId, product),
        }))
      : [{
          key: order.productId,
          title: order.variantLabel ? `${order.productTitle} · ${order.variantLabel}` : order.productTitle,
          quantity: order.quantity,
          amount: formatMoney(order.totalCents || order.amountCents, order.currency),
          image: product?.images[0] ?? "",
        }]
    : [];
  const whenLabel = order.fulfillment === "pickup" ? shortPickup(order.pickupWindow, product?.pickupTime ?? "") : "";
  const pickupAt = order.fulfillment === "pickup" ? cashPickupAt(order.pickupWindow) : "";
  const cashPickup = isCashMethod(order.buyerPayment) && order.fulfillment === "pickup";
  const delivered = order.fulfillmentState === "handed" || order.status === "fulfilled";
  const readyForPickup = delivered || order.fulfillmentState === "ready";
  const pickupConfirmed = Boolean(order.pickupConfirmedAt) || readyForPickup;
  const awaitingBuyerPickup = cashPickup && !canceled && !readyForPickup && !order.pickupConfirmedAt && order.pickupProposedBy === "seller";
  const scheduleIds = [...new Set((order.lines.length > 0 ? order.lines.map((line) => line.productId) : [order.productId]).filter(Boolean))];
  const buyerProducts = scheduleIds.map((productId) => (productId === product?.id ? product : getProductById(productId)));
  const buyerSchedules = buyerProducts.map((item) => item?.pickupTime ?? "");
  const buyerLeadHours = buyerProducts.reduce((max, item) => Math.max(max, item?.pickupLeadHours ?? 0), 0);
  const bufferHours = buyerProducts.reduce((max, item) => Math.max(max, item?.paymentBufferHours ?? 0), 0);
  const buffer = order.fulfillment === "pickup" && !isCashMethod(order.buyerPayment) ? paymentDeadline(order.pickupWindow, bufferHours) : null;
  const paymentBuffer = buffer ? { deadlineLabel: buffer.label, passed: buffer.passed } : null;
  const paymentReported = order.paymentStatus === "verifying";
  const bufferBanner = buffer && !canceled && !delivered && !(paid && pickupConfirmed)
    ? paid
      ? { tone: "bg-moss text-forest", text: "Payment confirmed. Please don't come for pickup until the seller confirms your pickup time." }
      : paymentReported
        ? { tone: "bg-moss text-forest", text: "Payment sent — waiting for the seller to confirm your payment and pickup time. Please don't come for pickup until they confirm both." }
        : buffer.passed
          ? { tone: "bg-[#f4e7d4] text-[#8a5a2b]", text: `The payment deadline (${buffer.label}) has passed. Please contact the seller to arrange a new pickup time, and don't come for pickup until the seller confirms your payment and pickup time.` }
          : { tone: "bg-[#f4e7d4] text-[#8a5a2b]", text: `Please send payment by ${buffer.label}. Don't come for pickup until the seller confirms your payment and pickup time.` }
    : null;
  const buyerScheduleLists = buyerSchedules.map((schedule) => pickupTimes(schedule));
  const buyerPickupSummary = buyerScheduleLists.every((list) => list.join("|") === (buyerScheduleLists[0]?.join("|") ?? "")) ? buyerScheduleLists[0] ?? [] : [];
  const currentStep = placement?.steps.find((step) => step.state === "current");
  const nextLine = !placement
    ? ""
    : awaitingBuyerPickup
      ? order.pickupOptions.length > 1
        ? "Choose a time below, then confirm it with the location."
        : "Confirm the time and location below."
      : cashPickup && !pickupConfirmed
        ? "Waiting for the seller to confirm your pickup time."
      : cashPickup && !readyForPickup
        ? pickupAt
          ? `Pickup is scheduled for ${pickupAt}.`
          : "The seller confirmed the pickup time."
        : cashPickup && !delivered
          ? paid
            ? "The seller confirmed the cash. Pick up the item when it is handed over."
            : "The seller is ready. Pay in cash when you pick it up."
          : currentStep
            ? `Next step: ${currentStep.detail}`
            : "";
  const receiptRows = [
    { label: "Status", value: badge },
    ...summaryLines.map((line) => ({
      label: "Item",
      value: `${line.title} · Qty ${line.quantity} · ${line.amount}`,
    })),
    ...order.addons.map((addon) => ({
      label: "Add-on",
      value: `${addon.label} · Qty ${addon.quantity} · ${formatMoney(addon.subtotalCents, order.currency)}`,
    })),
    { label: "Fulfillment", value: fulfillmentLabel },
    { label: "Payment", value: methodLabel(order.buyerPayment) },
    { label: "Location", value: place },
    { label: "Time", value: whenLabel },
    { label: "Delivery instructions", value: order.deliveryNote },
    { label: "Note to seller", value: order.buyerNote },
    { label: "Seller", value: order.displayName },
    { label: "Buyer", value: order.buyerName },
    { label: "Ordered", value: formatDate(order.createdAt, order.productLocation) },
  ].filter((row) => row.value);
  return (
    <Stage>
      <div className={showPlaced ? "px-4 py-6" : "bg-card px-5 py-8 sm:rounded-[28px] sm:px-6"}>
        <Link href={shopHref} className="mb-4 inline-block text-sm text-muted">← Back to shop</Link>
        {bufferBanner ? (
          <p role="alert" className={`mb-4 rounded-2xl px-4 py-3 text-sm font-medium leading-6 ${bufferBanner.tone}`}>{bufferBanner.text}</p>
        ) : null}
        {showPlaced && placement ? (
          <>
            <h1 className="sr-only">{title}</h1>
            {digital && !paid ? (
              <section className="mt-4 rounded-3xl border border-line bg-white px-4 py-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-semibold">Pay the seller</h2>
                  <p className="text-sm text-muted">{fileMethods.includes("card") && fileMethods.includes("paypal") ? "PayPal or card" : fileMethods.includes("card") ? "Card" : "PayPal"}</p>
                </div>
                {query.canceled === "1" ? <p className="mt-3 text-sm text-clay">Payment canceled. You can try again.</p> : null}
                {query.paypal === "setup" ? <p className="mt-3 text-sm text-clay">This payment is not set up yet.</p> : null}
                {query.paypal === "error" ? <p className="mt-3 text-sm text-clay">The payment could not be confirmed.</p> : null}
                <div className="mt-4 space-y-2">
                  {fileMethods.includes("paypal") ? (
                    <form action={payDigitalFile}>
                      <input type="hidden" name="id" value={order.id} />
                      <input type="hidden" name="method" value="paypal" />
                      <button className={`${buttonClass} w-full`}>Pay with PayPal</button>
                    </form>
                  ) : null}
                  {fileMethods.includes("card") ? (
                    <form action={payDigitalFile}>
                      <input type="hidden" name="id" value={order.id} />
                      <input type="hidden" name="method" value="card" />
                      <button className={`${buttonClass} w-full`}>Pay by card</button>
                    </form>
                  ) : null}
                </div>
              </section>
            ) : null}
            {choosingPayment ? (
              <form action={changeOrderPayment} className="mt-4 rounded-3xl border border-line bg-white px-4 py-4">
                <h2 className="font-semibold">How will you pay?</h2>
                <input type="hidden" name="id" value={order.id} />
                <div className="mt-4 space-y-2">
                  {offeredPayments.map((id) => (
                    <label key={id} className="block rounded-2xl border border-line px-4 py-3">
                      <input type="radio" name="method" value={id} defaultChecked={id === order.buyerPayment} className="mr-2" />
                      <span className="font-medium">{methodLabel(id)}</span>
                    </label>
                  ))}
                </div>
                <button className={`${buttonClass} mt-4 w-full`}>Continue</button>
                <Link href={`/order/${order.id}`} className="mt-3 block text-center text-sm text-muted">Back</Link>
              </form>
            ) : null}
            {!choosingPayment && !paid && product && isCashMethod(order.buyerPayment) && order.depositCents > 0 && order.depositStatus !== "paid" ? (
              <>
                {query.canceled === "1" ? <p className="mt-4 text-sm text-clay">Card payment canceled. Your card was not charged. You can try again or pay another way.</p> : null}
                {query.deposit === "error" ? <p className="mt-4 text-sm text-clay">Card checkout could not start. Try again or pay the deposit another way.</p> : null}
                {order.depositMethod === "card" ? (
                  <section className="mt-4 rounded-3xl border border-line bg-white px-4 py-4">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="font-semibold">Pay the deposit</h2>
                      <p className="text-sm text-muted">Credit card</p>
                    </div>
                    <p className="mt-3 text-sm leading-6">Pay the {formatMoney(order.depositCents, order.currency)} deposit by card now, then {formatMoney(Math.max(0, (order.totalCents || order.amountCents) - order.depositCents), order.currency)} in cash at pickup.</p>
                    <p className="mt-2 text-sm text-muted">The deposit is not refunded if you don&apos;t show up.</p>
                    <form action={payDepositByCard} className="mt-4">
                      <input type="hidden" name="id" value={order.id} />
                      <button className={`${buttonClass} w-full`}>Pay {formatMoney(order.depositCents, order.currency)} by card</button>
                    </form>
                  </section>
                ) : (
                  <BuyerPay
                    orderId={order.id}
                    methods={[order.depositMethod || "interac"]}
                    cardPaymentUrl=""
                    interacEmail={product.interacEmail}
                    interacQuestion={order.interacQuestion || product.interacQuestion}
                    interacPassword={order.interacPassword || product.interacPassword}
                    venmoUsername={order.venmoUsername}
                    paypalMe={order.paypalMe}
                    amountCents={order.depositCents}
                    currency={order.currency}
                    orderNote={order.publicRef ? `Order ${order.publicRef} deposit` : "Deposit"}
                    orderRef={order.publicRef}
                    variant="sheet"
                    reported={order.depositStatus === "verifying"}
                    otherPaymentHref=""
                  />
                )}
                {order.depositMethod !== "card" ? (
                  <p className="mt-3 px-1 text-sm text-muted">Then {formatMoney(Math.max(0, (order.totalCents || order.amountCents) - order.depositCents), order.currency)} in cash at pickup. The deposit is not refunded if you don&apos;t show up.</p>
                ) : null}
                {depositMethods.length > 1 ? (
                  <details className="mt-3 px-1">
                    <summary className="cursor-pointer text-sm text-muted">Pay the deposit another way</summary>
                    <form action={changeDepositMethod} className="mt-3">
                      <input type="hidden" name="id" value={order.id} />
                      <div className="space-y-2">
                        {depositMethods.map((id) => (
                          <label key={id} className="block rounded-2xl border border-line bg-white px-4 py-3">
                            <input type="radio" name="method" value={id} defaultChecked={id === (order.depositMethod || "interac")} className="mr-2" />
                            <span className="font-medium">{methodLabel(id)}</span>
                          </label>
                        ))}
                      </div>
                      <button className="mt-3 w-full rounded-full border border-line bg-white px-4 py-3 text-sm font-medium">Continue</button>
                    </form>
                  </details>
                ) : null}
              </>
            ) : null}
            {!choosingPayment && !paid && product && isCashMethod(order.buyerPayment) && !depositUnpaid ? (
              <section className="mt-4 rounded-3xl border border-line bg-white px-4 py-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-semibold">Pay the seller</h2>
                  <p className="text-sm text-muted">Cash on pickup</p>
                </div>
                <p className="mt-3 text-sm leading-6">
                  {order.depositCents > 0
                    ? order.depositStatus === "paid"
                      ? `Deposit confirmed. Pay ${formatMoney(Math.max(0, (order.totalCents || order.amountCents) - order.depositCents), order.currency)} in cash at pickup.`
                      : `Pay the ${formatMoney(order.depositCents, order.currency)} deposit first, then ${formatMoney(Math.max(0, (order.totalCents || order.amountCents) - order.depositCents), order.currency)} in cash at pickup.`
                    : `Pay ${formatMoney(order.totalCents || order.amountCents, order.currency)} in cash at pickup.`}
                </p>
                {order.depositCents > 0 && order.depositStatus !== "paid" ? (
                  <p className="mt-2 text-sm text-muted">The deposit is not refunded if you don&apos;t show up.</p>
                ) : null}
                {otherPaymentHref ? (
                  <Link href={otherPaymentHref} className="mt-3 block text-center text-sm font-medium text-forest">Use other payment</Link>
                ) : null}
              </section>
            ) : null}
            {!choosingPayment && !digital && !paid && product && !isCashMethod(order.buyerPayment) ? (
              <BuyerPay
                orderId={order.id}
                methods={[order.buyerPayment]}
                cardPaymentUrl={buyerPayUrl(product.cardPaymentUrl, {
                  amountCents: order.totalCents || order.amountCents,
                  currency: order.currency,
                  itemName: order.productTitle,
                })}
                interacEmail={product.interacEmail}
                interacQuestion={order.interacQuestion || product.interacQuestion}
                interacPassword={order.interacPassword || product.interacPassword}
                venmoUsername={order.venmoUsername}
                paypalMe={order.paypalMe}
                amountCents={order.totalCents || order.amountCents}
                currency={order.currency}
                orderNote={order.publicRef ? `Order ${order.publicRef}` : ""}
                orderRef={order.publicRef}
                variant="sheet"
                reported={order.paymentStatus === "verifying"}
                otherPaymentHref={otherPaymentHref}
                paymentBuffer={paymentBuffer}
              />
            ) : null}

            <section className="mt-4 rounded-3xl border border-line bg-white px-4 py-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted">{order.publicRef ? `Order #${order.publicRef}` : "Order"}</p>
                {interaction && interaction.publicRef !== order.publicRef ? <p className="text-[11px] text-muted">Confirmation {interaction.publicRef}</p> : null}
                <span className="shrink-0 rounded-full bg-[#f4e7d4] px-2.5 py-1 text-xs font-medium text-[#8a5a2b]">{badge}</span>
              </div>
              <div className="mt-4 space-y-4">
                {summaryLines.map((line) => (
                  <div key={line.key} className="flex gap-3">
                    {line.image ? (
                      <img src={line.image} alt="" className="size-16 shrink-0 rounded-2xl border border-line object-cover" />
                    ) : (
                      <span className="size-16 shrink-0 rounded-2xl border border-line bg-paper-deep" />
                    )}
                    <div className="min-w-0">
                      <p className="font-medium leading-5">{line.title}</p>
                      <p className="mt-1 text-sm text-muted">Qty {line.quantity} · {fulfillmentLabel}</p>
                      <p className="mt-1 text-lg font-semibold">{line.amount}</p>
                    </div>
                  </div>
                ))}
              </div>
              {order.addons.length > 0 ? (
                <ul className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
                  {order.addons.map((addon) => (
                    <li key={addon.id} className="flex items-center justify-between gap-3">
                      <span>+ {addon.label} · Qty {addon.quantity}</span>
                      <span className="font-medium">{formatMoney(addon.subtotalCents, order.currency)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {order.personalization ? <PersonalizationFacts snapshot={order.personalization} variantLabel={order.variantLabel} /> : null}
              <div className="mt-4 flex items-center justify-between gap-4 border-t border-line pt-4 text-sm text-muted">
                {filePage ? (
                  <p className="font-medium text-forest">Payment confirmed</p>
                ) : (
                  <div className="space-y-3">
                    {place ? <p className="flex items-start gap-2"><PinIcon /><span><span className="block text-xs uppercase tracking-[0.14em]">Pickup location</span><span className="font-medium text-ink">{place}</span></span></p> : null}
                    {whenLabel ? <p className="flex items-start gap-2"><CalendarIcon /><span><span className="block text-xs uppercase tracking-[0.14em]">Pickup time</span><span className="font-medium text-ink">{parsePickupChoice(order.pickupWindow) ? formatPickupChoice(order.pickupWindow) : whenLabel}</span></span></p> : null}
                    {parsePickupChoice(order.pickupWindow) ? <p><a className="font-medium text-forest" target="_blank" rel="noreferrer" href={`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(`Pickup: ${order.productTitle}`)}&dates=${calendarStamp(order.pickupWindow)}/${calendarStamp(order.pickupWindow, 30)}&location=${encodeURIComponent(place)}`}>Add to calendar</a></p> : null}
                    {order.deliveryNote ? <p>Delivery instructions: {order.deliveryNote}</p> : null}
                    {order.buyerNote ? <p>Note to seller: {order.buyerNote}</p> : null}
                  </div>
                )}
                <PrintReceipt orderNumber={orderNumber} rows={receiptRows} label={filePage ? "View receipt" : "Print receipt"} />
              </div>
            </section>
            <ProofPanel orderId={order.id} snapshot={order.personalization} role="buyer" paid={order.paymentStatus === "paid" || order.status === "paid" || order.status === "fulfilled"} />

            {filePage ? (
              <DigitalFileAccess
                orderId={order.id}
                orderNumber={orderNumber}
                links={fileHeld ? [] : order.fileLinks}
                password={fileHeld ? "" : order.filePassword}
                held={fileHeld}
                accessConfirmed={Boolean(order.buyerReceivedAt)}
                issue={order.fileIssue}
                helpSent={query.file === "help"}
                contactMode={contact.mode}
                contactValue={contact.value}
                interactionId={buyerOwns && interaction ? interaction.id : ""}
                productTitle={orderHeading(order)}
                reviewed={interaction ? hasReview(interaction.id) : false}
              />
            ) : (
            <>
            <section className="mt-4 rounded-3xl border border-line bg-white px-4 py-5">
              <h2 className="font-semibold">Order progress</h2>
              <ol className="mt-5 grid grid-cols-3 text-center">
                {placement.steps.map((step) => (
                  <li key={step.title} className="flex flex-col items-center gap-2">
                    <ProgressMark state={step.state} />
                    <span className={`text-sm ${step.state === "upcoming" ? "text-muted" : "font-medium"}`}>{shortStep(step.title)}</span>
                  </li>
                ))}
              </ol>
              {nextLine ? <p className="mt-4 text-center text-sm text-muted">{nextLine}</p> : null}
              {cashPickup && !canceled && !delivered ? (
                <BuyerPickupAgreement
                  orderId={order.id}
                  options={order.pickupOptions}
                  proposedBy={order.pickupProposedBy}
                  confirmed={Boolean(order.pickupConfirmedAt)}
                  ready={readyForPickup}
                  place={order.pickupPlace || listingPickupPlace(product?.pickupNote ?? "", order.productLocation || product?.location || "")}
                  when={parsePickupChoice(order.pickupWindow) ? formatPickupChoice(order.pickupWindow) : ""}
                  notes={order.pickupMessages}
                  schedules={buyerSchedules}
                  summary={buyerPickupSummary}
                  leadHours={buyerLeadHours}
                />
              ) : null}
            </section>

            {!paid ? (
              <p className="mt-4 flex gap-2 text-sm leading-6 text-muted">
                <AlertIcon />
                <span>
                  {digital
                    ? "You pay the seller directly. Twigigi emails the file when the payment is confirmed."
                    : isCashMethod(order.buyerPayment)
                      ? "Cash payments are made directly to the seller, not through Twigigi."
                      : "You pay the seller directly. Twigigi does not hold or guarantee payments. Be cautious when paying before receiving an item."}
                </span>
              </p>
            ) : null}
            <div className="mt-4 flex items-center justify-center gap-3">
              <SellerContactButton mode={contact.mode} value={contact.value} variant="link" />
              {orderNumber ? <span className="text-muted" aria-hidden>·</span> : null}
              {orderNumber ? <CopyOrderNumber value={orderNumber} variant="link" /> : null}
            </div>
            </>
            )}
          </>
        ) : (
          <>
        <p className="inline-flex items-center gap-2 rounded-full bg-ink px-3 py-1.5 text-sm font-medium text-card">
          <span className="grid size-5 shrink-0 place-items-center rounded-full bg-forest text-card" aria-hidden>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2.5 6.2 4.8 8.5 9.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          {title}
        </p>
        <p className="mt-4 text-sm leading-6 text-ink">{intro}</p>
        <section className="mt-4 rounded-2xl bg-ink px-4 py-4 text-card">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-card/70">{orderNumber ? `Order #${orderNumber}` : "Order"}</p>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${canceled ? "bg-card/15 text-card" : order.reviewState === "requested" || order.reviewState === "changes" ? "bg-clay/20 text-clay" : "bg-moss text-forest"}`}>{badge}</span>
          </div>
          <h1 className="mt-4 font-serif text-2xl leading-tight">{orderHeading(order)}</h1>
          {order.lines.length > 1 ? (
            <div className="mt-3 space-y-1 text-sm text-card/80">
              {order.lines.map((line) => (
                <p key={`${line.productId}-${line.variantLabel}`}>
                  {line.title}{line.variantLabel ? ` · ${line.variantLabel}` : ""} · {line.quantity}
                </p>
              ))}
            </div>
          ) : order.variantLabel ? <p className="mt-2 text-sm text-card/70">{order.variantLabel}</p> : null}
          {order.personalization ? <div className="text-card"><PersonalizationFacts snapshot={order.personalization} variantLabel={order.variantLabel} /></div> : order.customImages.length > 0 ? (
            <div className="mt-4">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-card/70">Your image</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {order.customImages.map((src) => (
                  <a key={src} href={src} target="_blank" rel="noreferrer" className="block h-24 w-24 overflow-hidden rounded-xl">
                    <img src={src} alt="Image you uploaded" className="h-full w-full object-cover" />
                  </a>
                ))}
              </div>
            </div>
          ) : null}
          <p className="mt-3 flex items-baseline justify-between gap-3 text-sm">
            <span className="text-card/80">{itemCount === 1 ? "1 item" : `${itemCount} items`} · {fulfillmentLabel}</span>
            <span className="text-base">{formatMoney(order.totalCents || order.amountCents, order.currency)}</span>
          </p>
          {digital && order.platformFeeCents > 0 ? (
            <p className="mt-2 text-sm leading-6 text-card/80">
              Twigigi platform fee {formatFeeRate(order.platformFeeBps)}: {formatMoney(order.platformFeeCents, "CAD")}. This is not added to the amount you pay the seller. Stripe or PayPal payment processing fees are separate.
            </p>
          ) : null}
          {digital && order.platformFeeCents < 1 ? (
            <p className="mt-2 text-sm leading-6 text-card/80">No Twigigi platform fee is added to this order. Payment processing fees from Stripe or PayPal are separate.</p>
          ) : null}
          {place || when || order.deliveryNote || order.buyerNote ? (
            <div className="mt-4 space-y-2 border-t border-card/15 pt-4 text-sm text-card/90">
              {place ? <p className="flex gap-2"><PinIcon /><span>{place}</span></p> : null}
              {when ? <p className="flex gap-2"><CalendarIcon /><span>{when}</span></p> : null}
              {order.deliveryNote ? <p>Delivery instructions: {order.deliveryNote}</p> : null}
              {order.buyerNote ? <p>Note to seller: {order.buyerNote}</p> : null}
            </div>
          ) : null}
        </section>
        <ProofPanel orderId={order.id} snapshot={order.personalization} role="buyer" paid={order.paymentStatus === "paid" || order.status === "paid" || order.status === "fulfilled"} />

        {copy.next.length > 0 ? (
          <section className="mt-6">
            <h2 className="font-serif text-2xl">What happens next?</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6">
              {copy.next.map((step) => <li key={step}>{step}</li>)}
            </ol>
          </section>
        ) : null}
          </>
        )}

        {order.reviewState === "changes" && !canceled ? (
          <section className="mt-6 rounded-2xl border border-line p-4 text-sm">
            <h2 className="font-serif text-2xl">Proposed change</h2>
            <p className="mt-2">{order.proposalNote}</p>
            {order.proposalCents > 0 ? <p className="mt-2">New total: {formatMoney(order.proposalCents, order.currency)}</p> : <p className="mt-2 text-muted">The total stays {formatMoney(order.totalCents || order.amountCents, order.currency)}.</p>}
            <form action={acceptSellerChange} className="mt-3">
              <input type="hidden" name="id" value={order.id} />
              <button className={buttonClass}>Accept change</button>
            </form>
          </section>
        ) : null}

        {filePage && !showPlaced ? (
          <DigitalFileAccess
            orderId={order.id}
            orderNumber={orderNumber}
            links={fileHeld ? [] : order.fileLinks}
            password={fileHeld ? "" : order.filePassword}
            held={fileHeld}
            accessConfirmed={Boolean(order.buyerReceivedAt)}
            issue={order.fileIssue}
            helpSent={query.file === "help"}
            contactMode={contact.mode}
            contactValue={contact.value}
            interactionId={buyerOwns && interaction ? interaction.id : ""}
            productTitle={orderHeading(order)}
            reviewed={interaction ? hasReview(interaction.id) : false}
          />
        ) : null}

        {fulfillmentDone(order.fulfillmentState) && !order.buyerReceivedAt && !canceled && !digital ? (
          <form action={confirmReceipt} className="mt-4">
            <input type="hidden" name="id" value={order.id} />
            <button className={`${buttonClass} w-full`}>Confirm item received</button>
            {account ? null : <p className="mt-2 text-center text-sm text-muted">Sign in with this email afterwards to review the seller.</p>}
          </form>
        ) : null}

        {interaction && buyerOwns && fulfillmentDone(order.fulfillmentState) && !digital ? (
          <ReviewSeller
            interactionId={interaction.id}
            kind="order"
            productTitle={orderHeading(order)}
            reviewed={hasReview(interaction.id)}
          />
        ) : null}

        {!paid && !canceled && order.reviewState === "accepted" && product && !order.buyerPayment && !digital ? (
          <BuyerPay
            orderId={order.id}
            methods={methodsForFulfillment(product.paymentMethods, order.fulfillment === "delivery" || order.fulfillment === "shipping" ? order.fulfillment : "pickup")}
            cardPaymentUrl={buyerPayUrl(product.cardPaymentUrl, {
              amountCents: order.totalCents || order.amountCents,
              currency: order.currency,
              itemName: order.productTitle,
            })}
            interacEmail={product.interacEmail}
            interacQuestion={product.interacQuestion}
            interacPassword={product.interacPassword}
            venmoUsername={order.venmoUsername}
            paypalMe={order.paypalMe}
            amountCents={order.totalCents || order.amountCents}
            currency={order.currency}
            orderNote={order.publicRef ? `Order ${order.publicRef}` : ""}
            reported={order.paymentStatus === "verifying"}
            paymentBuffer={paymentBuffer}
          />
        ) : null}
        {!paid && !canceled && !digital && order.reviewState === "accepted" && product && order.buyerPayment && !showPlaced ? (
          <PayMethods
            methods={(() => {
              const fulfillment = order.fulfillment === "delivery" || order.fulfillment === "shipping" ? order.fulfillment : "pickup";
              const offered = methodsForFulfillment(product.paymentMethods, fulfillment);
              return order.buyerPayment && offered.includes(order.buyerPayment) ? [order.buyerPayment] : offered;
            })()}
            cardPaymentUrl={buyerPayUrl(product.cardPaymentUrl, {
              amountCents: order.totalCents || order.amountCents,
              currency: order.currency,
              itemName: order.productTitle,
            })}
            interacEmail={product.interacEmail}
            interacQuestion={question}
            interacPassword={password}
            venmoUsername={order.venmoUsername}
            paypalMe={order.paypalMe}
            amountCents={order.totalCents || order.amountCents}
            currency={order.currency}
            orderNote={order.publicRef ? `Order ${order.publicRef}` : ""}
            showContacts
          />
        ) : null}

        {interaction && buyerOwns && !showPlaced ? (
          <div className="mt-6">
            <InteractionLine
              item={interaction}
              nextPath={`/order/${order.id}`}
              side="buyer"
              showReview={false}
              allowConfirm={false}
            />
          </div>
        ) : null}

        {order.shipTracking ? (
          <p className="mt-4 text-sm">Shipped with {order.shipCarrier}. Tracking number: {order.shipTracking}</p>
        ) : null}
        {showPlaced ? null : (
          <>
            {orderNumber ? <div className="mt-6"><CopyOrderNumber value={orderNumber} /></div> : null}
            <Link href={trackHref} className={`${buttonClass} mt-3 w-full`}>Track your order</Link>
            {!account ? (
              <p className="mt-2 text-center text-sm text-muted">
                Use this email to find the order in your account. Already have one?{" "}
                <Link href={`/login?next=${encodeURIComponent("/orders")}`} className="text-forest">Log in</Link>
              </p>
            ) : null}
            <SellerContactButton mode={contact.mode} value={contact.value} />
          </>
        )}
      </div>
    </Stage>
  );
}

export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<p className="p-8 text-muted">Loading order…</p>}>
      <OrderView params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function BuyerPickupAgreement({
  orderId,
  options,
  proposedBy,
  confirmed,
  ready,
  place,
  when,
  notes,
  schedules,
  summary,
  leadHours = 0,
}: {
  orderId: string;
  options: string[];
  proposedBy: "" | "buyer" | "seller";
  confirmed: boolean;
  ready: boolean;
  place: string;
  when: string;
  notes: { by: "buyer" | "seller"; body: string; createdAt: string }[];
  schedules: string[];
  summary: string[];
  leadHours?: number;
}) {
  const choosing = !confirmed && !ready && proposedBy === "seller";
  return (
    <div className="mt-4 space-y-3 text-left text-sm">
      <PickupAgreementReminder place={place} when={options.length > 0 ? "" : when} agreed={confirmed} />
      {choosing && options.length > 0 ? (
        <ReloadForm action={confirmBuyerPickup} className="space-y-2">
          <input type="hidden" name="id" value={orderId} />
          {options.map((time) => (
            <label key={time} className="flex items-center gap-2 rounded-2xl border border-line px-3 py-2">
              <input type="radio" name="pickupTime" value={time} />
              <span>{formatPickupChoice(time)}</span>
            </label>
          ))}
          <textarea name="note" rows={2} maxLength={500} placeholder="Note for the seller" className="w-full rounded-2xl border border-line px-3 py-2" />
          <button className={`${buttonClass} w-full`}>Confirm this time and location</button>
        </ReloadForm>
      ) : null}
      {choosing && options.length === 0 ? (
        <ReloadForm action={confirmBuyerPickup} className="space-y-2">
          <input type="hidden" name="id" value={orderId} />
          <textarea name="note" rows={2} maxLength={500} placeholder="Note for the seller" className="w-full rounded-2xl border border-line px-3 py-2" />
          <button className={`${buttonClass} w-full`}>Confirm this time and location</button>
        </ReloadForm>
      ) : null}
      {choosing ? (
        <details className="rounded-2xl border border-line px-4 py-3">
          <summary className="cursor-pointer font-medium">Another time</summary>
          <ReloadForm action={requestAnotherPickup} className="mt-3 space-y-2">
            <input type="hidden" name="id" value={orderId} />
            <AnotherPickupTime schedules={schedules} summary={summary} leadHours={leadHours} />
            <button className={`${buttonClass} w-full`}>Send this time</button>
          </ReloadForm>
        </details>
      ) : null}
      <div className="rounded-2xl border border-line px-4 py-3">
        <p className="font-medium">Notes</p>
        {notes.length > 0 ? (
          <ul className="mt-2 space-y-2">
            {notes.map((note, index) => (
              <li key={`${note.createdAt}-${index}`}>
                <p className="text-xs uppercase tracking-[0.14em] text-muted">{note.by === "seller" ? "Seller" : "You"}</p>
                <p className="whitespace-pre-wrap">{note.body}</p>
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-muted">Leave a note if none of the times work, or if the location needs a comment.</p>}
        <ReloadForm action={leavePickupNote} className="mt-3 space-y-2">
          <input type="hidden" name="id" value={orderId} />
          <textarea name="note" rows={2} maxLength={500} placeholder="Note for the seller" className="w-full rounded-2xl border border-line px-3 py-2" />
          <button className="w-full rounded-full border border-line px-4 py-2">Send note</button>
        </ReloadForm>
      </div>
    </div>
  );
}

function pickupWhen(chosen: string, offered: string) {
  if (parsePickupChoice(chosen)) return formatPickupChoice(chosen);
  const sentence = chosen.trim() || offered.split("|").map((item) => item.trim()).filter(Boolean).join(" · ");
  return sentence ? `${sentence} · Exact time pending` : "";
}

function shortPickup(chosen: string, offered: string) {
  const parsed = parsePickupChoice(chosen);
  if (!parsed) return pickupWhen(chosen, offered);
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  const label = date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${label} · ${formatClockMinutes(parsed.minutes)}`;
}

function cashPickupAt(chosen: string) {
  const parsed = parsePickupChoice(chosen);
  if (!parsed) return "";
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  const label = date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${label} at ${formatClockMinutes(parsed.minutes)}`;
}

function lineImage(productId: string, product: { id: string; images: string[] } | null) {
  if (product?.id === productId) return product.images[0] ?? "";
  return getProductById(productId)?.images[0] ?? "";
}

function shortStep(title: string) {
  const labels: Record<string, string> = {
    "Order placed": "Placed",
    "Pay the seller": "Payment",
    "Payment sent": "Payment",
    "Payment confirmed": "Payment",
    "Seller verification": "Verified",
    "Cash received": "Payment",
    "Cash at pickup": "Cash",
    Pickup: "Pickup",
    "Pickup requested": "Pickup requested",
    "Confirm pickup": "Confirm time",
    Complete: "Complete",
    Fulfillment: "Delivery",
    Delivered: "Delivered",
    "File emailed": "Emailed",
  };
  return labels[title] ?? title;
}

function ProgressMark({ state }: { state: "done" | "current" | "upcoming" }) {
  const tone = state === "done" ? "bg-forest text-card" : state === "current" ? "bg-[#f4e7d4] text-[#8a5a2b]" : "bg-paper-deep text-muted";
  return (
    <span className={`grid size-9 place-items-center rounded-full ${tone}`} aria-hidden>
      {state === "current" ? (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <rect x="2.2" y="3.4" width="11.6" height="9.2" rx="1.6" stroke="currentColor" strokeWidth="1.4" />
          <path d="M2.2 6.2h11.6" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M3.5 8.2 6.4 11 12.5 4.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}

function AlertIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden className="mt-0.5 shrink-0">
      <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 4.8v3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="8" cy="10.8" r="0.7" fill="currentColor" />
    </svg>
  );
}

function sellerContact(
  product: { cta: string; sellerContactMode: "phone" | "email"; sellerContact: string } | null,
  sellerEmail: string,
  digital: boolean,
) {
  const mode = digital && product && !product.sellerContact.trim() ? "email" : product?.sellerContactMode ?? "email";
  const contact = digital ? product?.sellerContact.trim() || sellerEmail : product?.sellerContact ?? "";
  const email = mode === "email" ? safeEmail(contact) : "";
  const phone = mode === "phone" ? safePhone(contact) : "";
  if (email) return { mode: "email" as const, value: email };
  if (phone) return { mode: "phone" as const, value: phone };
  return { mode: "" as const, value: "" };
}

function PinIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden className="mt-0.5 shrink-0">
      <path d="M8 14s4.5-4.1 4.5-7.2A4.5 4.5 0 0 0 3.5 6.8C3.5 9.9 8 14 8 14Z" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="8" cy="6.7" r="1.4" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden className="mt-0.5 shrink-0">
      <rect x="2.2" y="3.2" width="11.6" height="10.2" rx="1.6" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.2 6.4h11.6M5.2 2.2v2.2M10.8 2.2v2.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export const metadata = { title: "Order", robots: { index: false, follow: false } };

function calendarStamp(window: string, addMinutes = 0) {
  const parsed = parsePickupChoice(window);
  if (!parsed) return "";
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 0, parsed.minutes + addMinutes));
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "");
}
