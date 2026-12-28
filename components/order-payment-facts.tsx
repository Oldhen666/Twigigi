import { formatMoney } from "@/lib/format";
import { cardLinkProvider, orderIsPaid, orderPaymentMethodLabel, paymentFlowOf } from "@/lib/order-money";
import type { OrderRecord } from "@/lib/types";

export function OrderPaymentFacts({ order, cardPaymentUrl = "" }: { order: OrderRecord; cardPaymentUrl?: string }) {
  const flow = paymentFlowOf(order.paymentFlow);
  const paid = orderIsPaid(order.status, order.paymentStatus);
  const provider = order.buyerPayment === "card" ? cardLinkProvider(cardPaymentUrl) : "";
  const total = order.totalCents > 0 ? order.totalCents : order.amountCents;
  const status = order.status === "canceled" ? "Canceled" : paid ? "Paid" : "Unpaid";
  const rows = [
    ["Order total", `${formatMoney(total, order.currency)} ${order.currency}`],
    ["Payment method", orderPaymentMethodLabel(order.buyerPayment)],
    ...(order.depositCents > 0 ? [
      ["Deposit", `${formatMoney(order.depositCents, order.currency)} ${order.currency}`],
      ["Cash balance at pickup", `${formatMoney(Math.max(0, total - order.depositCents), order.currency)} ${order.currency}`],
    ] : []),
    ...(provider ? [["Payment provider", provider]] : []),
    ["Payment status", status],
    ...(flow === "seller_direct" ? [] : [
      ["Payment recipient", "Twigigi Checkout"],
    ]),
  ];
  return (
    <dl className="mt-4 space-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-1">
          <dt className="text-muted">{label}</dt>
          <dd className="text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
