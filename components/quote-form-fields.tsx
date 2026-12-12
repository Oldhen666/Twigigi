"use client";

import { useEffect, useRef, useState } from "react";
import { blankQuoteForm } from "@/lib/quote-form";
import type { QuoteForm, QuoteFormQuestion } from "@/lib/types";
import { ghostClass, inputClass } from "@/components/ui";

const MAX_FIELDS = 20;
const MAX_CHOICES = 16;
const EXAMPLE_FIELD = "Can you describe the scope of your work?";
const ANSWERS: { value: QuoteFormQuestion["answer"]; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "checks", label: "Checkboxes" },
  { value: "choice", label: "Single choice" },
  { value: "date", label: "Date" },
  { value: "file", label: "File upload" },
];

export function QuoteFormFields({ value, onChange }: { value?: QuoteForm | null; onChange?: () => void }) {
  const [form, setForm] = useState<QuoteForm>(() => editorForm(value));
  const [seq, setSeq] = useState(20);
  const ready = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!ready.current) {
      ready.current = true;
      return;
    }
    onChangeRef.current?.();
  }, [form]);

  function nextId() {
    const id = `q-${seq}`;
    setSeq((current) => current + 1);
    return id;
  }

  function updateQuestion(id: string, patch: Partial<QuoteForm["questions"][number]>) {
    setForm({
      ...form,
      questions: form.questions.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    });
  }

  const saved = { ...form, items: [], terms: form.terms.trim().slice(0, 1000), termsEs: (form.termsEs ?? "").trim().slice(0, 1000) };
  const fileTaken = form.questions.some((question) => question.answer === "file");

  return (
    <section className="mt-8">
      <h2 className="font-serif text-2xl">Quotation Form</h2>
      <p className="mt-2 text-sm text-muted">Build your own quote request form. Each question can be text, checkboxes, one choice, a date, or a file upload.</p>
      <input type="hidden" name="quoteFormJson" value={JSON.stringify(saved)} />

      <div className="mt-4 space-y-3 rounded-2xl border border-line bg-white p-4">
        <p className="text-sm font-medium">Customer</p>
        <Check label="Name" checked={form.askName} onChange={(askName) => setForm({ ...form, askName })} />
        <Check label="Email" checked disabled onChange={() => undefined} />
        <Check label="Phone" checked={form.askPhone} onChange={(askPhone) => setForm({ ...form, askPhone })} />
        <Check label="Company" checked={form.askCompany} onChange={(askCompany) => setForm({ ...form, askCompany })} />
        <Check label="Address" checked={form.askAddress} onChange={(askAddress) => setForm({ ...form, askAddress })} />
        <Check label="Quantity" checked={form.askQuantity} onChange={(askQuantity) => setForm({ ...form, askQuantity })} />
      </div>

      <div className="mt-4 rounded-2xl border border-line bg-white p-4">
        <p className="text-sm font-medium">Custom field (What should the customer answer?)</p>
        <div className="mt-3 space-y-3">
          {form.questions.map((question, index) => (
            <div key={question.id} className="space-y-2 border-t border-line pt-3 first:border-t-0 first:pt-0">
              <div className="flex items-center gap-2">
                <input
                  value={question.label}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      questions: form.questions.map((row) => (row.id === question.id ? { ...row, label: event.target.value.slice(0, 120) } : row)),
                    })
                  }
                  placeholder={index === 0 ? "Can you describe the scope of your work?" : "custom field *"}
                  aria-label="Custom field"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => setForm({ ...form, questions: form.questions.filter((row) => row.id !== question.id) })}
                  className="shrink-0 text-sm text-danger"
                >
                  Remove
                </button>
              </div>
              <input
                value={question.labelEs ?? ""}
                onChange={(event) => updateQuestion(question.id, { labelEs: event.target.value.slice(0, 160) })}
                placeholder="Pregunta en español (opcional)"
                aria-label="Question in Spanish (optional)"
                className={inputClass}
              />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={question.required}
                    onChange={(event) => updateQuestion(question.id, { required: event.target.checked })}
                    className="h-5 w-5 accent-forest"
                  />
                  Required
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <span>Answer</span>
                  <select
                    value={question.answer}
                    aria-label="Answer type"
                    onChange={(event) => setAnswer(question.id, event.target.value as QuoteFormQuestion["answer"])}
                    className="h-10 rounded-xl border border-line bg-white px-3 text-sm"
                  >
                    {ANSWERS.filter((item) => item.value !== "file" || question.answer === "file" || !fileTaken).map((item) => (
                      <option key={item.value} value={item.value}>{item.label}</option>
                    ))}
                  </select>
                </label>
              </div>
              {question.answer === "checks" || question.answer === "choice" ? (
                <div className="space-y-2 pl-1">
                  {question.choices.map((choice, choiceIndex) => (
                    <div key={`${question.id}-${choiceIndex}`} className="flex items-center gap-2">
                      <input type={question.answer === "choice" ? "radio" : "checkbox"} disabled className="h-5 w-5 accent-forest" />
                      <input
                        value={choice}
                        onChange={(event) =>
                          updateQuestion(question.id, {
                            choices: question.choices.map((row, rowIndex) => (rowIndex === choiceIndex ? event.target.value.slice(0, 80) : row)),
                          })
                        }
                        placeholder="Option"
                        aria-label={`Option ${choiceIndex + 1}`}
                        className={inputClass}
                      />
                      <input
                        value={question.choicesEs?.[choiceIndex] ?? ""}
                        onChange={(event) => {
                          const choicesEs = [...(question.choicesEs ?? [])];
                          while (choicesEs.length < question.choices.length) choicesEs.push("");
                          choicesEs[choiceIndex] = event.target.value.slice(0, 80);
                          updateQuestion(question.id, { choicesEs });
                        }}
                        placeholder="Opción en español"
                        aria-label={`Option ${choiceIndex + 1} in Spanish`}
                        className={inputClass}
                      />
                      {question.choices.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => updateQuestion(question.id, { choices: question.choices.filter((_, rowIndex) => rowIndex !== choiceIndex) })}
                          className="shrink-0 text-sm text-danger"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  ))}
                  {question.choices.length < MAX_CHOICES ? (
                    <button
                      type="button"
                      onClick={() => updateQuestion(question.id, { choices: [...question.choices, ""] })}
                      className="text-sm text-forest"
                    >
                      Add new
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
        {form.questions.length < MAX_FIELDS ? (
          <button
            type="button"
            onClick={() => setForm({ ...form, questions: [...form.questions, blankQuestion(nextId())] })}
            className={`${ghostClass} mt-3 w-full bg-card`}
          >
            Add field
          </button>
        ) : null}
      </div>

      <div className="mt-4 rounded-2xl border border-line bg-white p-4">
        <p className="text-sm font-medium">{fileTaken ? "File upload" : "Additional documentation"}</p>
        <p className="mt-1 text-sm text-muted">
          {fileTaken
            ? "Customers upload on the question marked File upload. PNG, JPG, Word, or PDF. Up to 4 files, 5 MB each."
            : "Customers can choose a photo from their gallery, take one with the camera, or attach a PNG, JPG, Word, or PDF file. Up to 4 files, 5 MB each. Add a File upload question if you want to name it and place it with the other questions."}
        </p>
      </div>

      <label className="mt-4 block">
        <span className="text-sm font-medium">Message after the request is sent</span>
        <textarea
          value={form.terms}
          onChange={(event) => setForm({ ...form, terms: event.target.value.slice(0, 1000) })}
          rows={3}
          maxLength={1000}
          placeholder="The seller will reply to confirm the date and the deposit. This request does not reserve the date."
          className={`${inputClass} mt-2 h-auto py-3`}
        />
        <span className="mt-1 block text-sm text-muted">Shown on the form and after the customer sends it. Leave blank for the standard reply notice.</span>
      </label>
      <label className="mt-4 block">
        <span className="text-sm font-medium">Mensaje en español (opcional)</span>
        <textarea
          value={form.termsEs ?? ""}
          onChange={(event) => setForm({ ...form, termsEs: event.target.value.slice(0, 1000) })}
          rows={3}
          maxLength={1000}
          placeholder="Responderemos dentro de 24 a 48 horas para confirmar la fecha y el depósito."
          className={`${inputClass} mt-2 h-auto py-3`}
        />
      </label>
    </section>
  );

  function setAnswer(id: string, answer: QuoteFormQuestion["answer"]) {
    setForm({
      ...form,
      questions: form.questions.map((row) => {
        if (answer === "file" && row.answer === "file" && row.id !== id) return { ...row, answer: "text", choices: [] };
        if (row.id !== id) return row;
        if (answer === "checks" || answer === "choice") {
          return { ...row, answer, choices: row.choices.length > 0 ? row.choices : [""] };
        }
        return { ...row, answer, choices: [] };
      }),
    });
  }
}

function editorForm(value?: QuoteForm | null): QuoteForm {
  const base = value ?? blankQuoteForm();
  return {
    ...base,
    items: [],
    terms: base.terms,
    questions: base.questions.length > 0 ? base.questions.map(readyQuestion) : [exampleQuestion("q-1")],
  };
}

function exampleQuestion(id: string): QuoteForm["questions"][number] {
  return { id, label: EXAMPLE_FIELD, labelEs: "", required: false, answer: "text", choices: [], choicesEs: [] };
}

function blankQuestion(id: string): QuoteForm["questions"][number] {
  return { id, label: "", labelEs: "", required: false, answer: "text", choices: [], choicesEs: [] };
}

function readyQuestion(question: QuoteForm["questions"][number]): QuoteForm["questions"][number] {
  const choices = Array.isArray(question.choices) ? question.choices : [];
  const answer = question.answer === "checks" || question.answer === "choice" || question.answer === "date" || question.answer === "file"
    ? question.answer
    : "text";
  return {
    id: question.id,
    label: question.label,
    labelEs: question.labelEs ?? "",
    choicesEs: question.choicesEs ?? [],
    required: question.required === true,
    answer,
    choices: answer === "checks" || answer === "choice" ? (choices.length > 0 ? choices : [""]) : [],
  };
}

function Check({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-3 text-base">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-5 w-5 accent-forest"
      />
      {label}
    </label>
  );
}
