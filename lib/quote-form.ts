import type { QuoteForm, QuoteFormQuestion } from "@/lib/types";

export const MAX_QUOTE_QUESTIONS = 20;
export const MAX_QUOTE_ITEMS = 8;
export const MAX_QUOTE_CHOICES = 16;
const MAX_LINES = MAX_QUOTE_ITEMS;

export function blankQuoteForm(): QuoteForm {
  return {
    askName: true,
    askPhone: true,
    askCompany: false,
    askAddress: false,
    askQuantity: true,
    items: [],
    questions: [],
    terms: "",
  };
}

export function parseQuoteForm(raw: string): QuoteForm | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    return normalizeQuoteForm(JSON.parse(text));
  } catch {
    return null;
  }
}

export function normalizeQuoteForm(value: unknown): QuoteForm {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const items = Array.isArray(row.items) ? row.items : [];
  const questions = Array.isArray(row.questions) ? row.questions : [];
  return {
    askName: row.askName !== false,
    askPhone: row.askPhone !== false,
    askCompany: row.askCompany === true,
    askAddress: row.askAddress === true,
    askQuantity: row.askQuantity !== false,
    items: items
      .slice(0, MAX_LINES)
      .map((item, index) => cleanItem(item, index))
      .filter((item) => item.description),
    questions: questions
      .slice(0, MAX_QUOTE_QUESTIONS)
      .map((item, index) => cleanQuestion(item, index))
      .filter((item) => item.label),
    terms: typeof row.terms === "string" ? row.terms.trim().slice(0, 1000) : "",
    termsEs: typeof row.termsEs === "string" ? row.termsEs.trim().slice(0, 1000) : "",
  };
}

function cleanItem(item: unknown, index: number) {
  const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
  return {
    id: typeof record.id === "string" && record.id ? record.id.slice(0, 40) : `line-${index + 1}`,
    description: typeof record.description === "string" ? record.description.trim().slice(0, 120) : "",
  };
}

function cleanQuestion(item: unknown, index: number): QuoteFormQuestion {
  const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
  const choices = Array.isArray(record.choices)
    ? record.choices
        .filter((choice): choice is string => typeof choice === "string")
        .map((choice) => choice.trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, MAX_QUOTE_CHOICES)
    : [];
  const id = typeof record.id === "string" && record.id ? record.id.slice(0, 40) : `q-${index + 1}`;
  const label = typeof record.label === "string" ? record.label.trim().slice(0, 160) : "";
  const labelEs = typeof record.labelEs === "string" ? record.labelEs.trim().slice(0, 160) : "";
  const choicesEs = Array.isArray(record.choicesEs)
    ? record.choicesEs.map((c) => (typeof c === "string" ? c.trim().slice(0, 80) : "")).slice(0, MAX_QUOTE_CHOICES)
    : [];
  const required = record.required === true;
  const answer = questionAnswer(record.answer);
  if (answer === "date" || answer === "file") {
    return { id, label, labelEs, required, answer, choices: [], choicesEs: [] };
  }
  if ((answer === "checks" || answer === "choice") && choices.length > 0) {
    return { id, label, labelEs, required, answer, choices, choicesEs };
  }
  return { id, label, labelEs, required, answer: "text", choices: [], choicesEs: [] };
}

function questionAnswer(value: unknown): QuoteFormQuestion["answer"] {
  if (value === "checks" || value === "choice" || value === "date" || value === "file") return value;
  return "text";
}
