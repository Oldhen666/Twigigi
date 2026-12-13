export type Lang = "en" | "es";
export function parseLang(value: string | string[] | undefined | null): Lang {
  return value === "es" ? "es" : "en";
}
export function pick(lang: Lang, en: string, es?: string | null) {
  return lang === "es" && es?.trim() ? es : en;
}
export function withLang(path: string, lang: Lang) {
  if (lang !== "es") return path;
  return `${path}${path.includes("?") ? "&" : "?"}lang=es`;
}
const STRINGS = {
  en: {
    order: "Order", getQuote: "Get a quote", contact: "Contact", download: "Download",
    feedback: "Booked with us before? We'd love your feedback!",
    reviews: "Reviews", noReviews: "No reviews yet", review: "review", reviewsPlural: "reviews",
    followers: "followers", follower: "follower", follow: "Follow", following: "Following",
    moreLinks: "More links", viewShop: "View full shop", viewShopButton: "View shop",
    poweredBy: "Powered by Twigigi", createYourPage: "Create your page", sold: "sold", from: "from", soldOut: "Sold out", share: "Share this Twig",
    listedBy: "Listed by", addOns: "Add-ons (optional)", each: "each", quantity: "Qty",
    total: "Total", subtotal: "Subtotal", pickup: "Pickup", delivery: "Delivery",
    name: "Full name", email: "Email", phone: "Phone number", notes: "Additional notes",
    placeOrder: "Place order", sendRequest: "Send request", eventDate: "Event date",
    yourFeedback: "Your feedback", rating: "How would you rate your overall experience?",
    loved: "What did you love most about our service?", improve: "Is there anything we could improve?",
    recommend: "Would you recommend us to others?", yes: "Yes", no: "No",
    eventType: "Type of event", photos: "Upload event photos (optional)",
    stayUpToDate: "Stay up to date!", signupHint: "Email address for occasional updates (optional)",
    sendFeedback: "Send feedback", thanks: "Thank you!", thanksBody: "Your feedback was sent to the seller.",
    backToSeller: "Back to seller page", choose: "Choose…", required: "required",
    orderAhead: (h: number) => `Order at least ${h} hours ahead.`,
  },
  es: {
    order: "Pedir", getQuote: "Solicitar cotización", contact: "Contacto", download: "Descargar",
    feedback: "¿Ya reservó con nosotros? ¡Nos encantaría su opinión!",
    reviews: "Reseñas", noReviews: "Aún no hay reseñas", review: "reseña", reviewsPlural: "reseñas",
    followers: "seguidores", follower: "seguidor", follow: "Seguir", following: "Siguiendo",
    moreLinks: "Más enlaces", viewShop: "Ver la tienda completa", viewShopButton: "Ver tienda",
    poweredBy: "Impulsado por Twigigi", createYourPage: "Crea tu página", sold: "vendidos", from: "desde", soldOut: "Agotado", share: "Compartir",
    listedBy: "Publicado por", addOns: "Extras (opcional)", each: "cada uno", quantity: "Cant.",
    total: "Total", subtotal: "Subtotal", pickup: "Recogida", delivery: "Entrega",
    name: "Nombre completo", email: "Correo electrónico", phone: "Número de teléfono", notes: "Notas adicionales",
    placeOrder: "Realizar pedido", sendRequest: "Enviar solicitud", eventDate: "Fecha del evento",
    yourFeedback: "Su opinión", rating: "¿Cómo calificaría su experiencia en general?",
    loved: "¿Qué fue lo que más le gustó de nuestro servicio?", improve: "¿Hay algo que podamos mejorar?",
    recommend: "¿Nos recomendaría a otras personas?", yes: "Sí", no: "No",
    eventType: "Tipo de evento", photos: "Subir fotos del evento (opcional)",
    stayUpToDate: "¡Manténgase al día!", signupHint: "Correo electrónico para novedades ocasionales (opcional)",
    sendFeedback: "Enviar opinión", thanks: "¡Gracias!", thanksBody: "Su opinión fue enviada al vendedor.",
    backToSeller: "Volver a la página del vendedor", choose: "Elegir…", required: "obligatorio",
    orderAhead: (h: number) => `Pida con al menos ${h} horas de anticipación.`,
  },
} as const;
export function ui(lang: Lang) { return STRINGS[lang]; }
