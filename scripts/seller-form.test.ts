import assert from "node:assert/strict";
import test from "node:test";
import { normalizeQuoteForm } from "../lib/quote-form.ts";
import { openMinutes, pickupChoiceProblem, readPickupLeadHours } from "../lib/pickup.ts";

test("quote questions keep date, single choice, file, and the reply message", () => {
  const form = normalizeQuoteForm({
    terms: "The seller will reply to confirm the date and the deposit. This request does not reserve the date.",
    questions: [
      { id: "date", label: "Event date", required: true, answer: "date" },
      { id: "type", label: "Event type", required: true, answer: "choice", choices: ["Wedding", ""] },
      { id: "photos", label: "Reference photos", required: false, answer: "file" },
      { id: "notes", label: "Notes", answer: "text" },
    ],
  });
  assert.equal(form.questions[0]?.answer, "date");
  assert.equal(form.questions[1]?.answer, "choice");
  assert.deepEqual(form.questions[1]?.choices, ["Wedding"]);
  assert.equal(form.questions[2]?.answer, "file");
  assert.equal(form.questions[3]?.answer, "text");
  assert.match(form.terms, /does not reserve the date/);
});

test("a 48 hour notice hides earlier pickup times", () => {
  const schedule = "Weekdays, between 4:00 PM and 7:00 PM";
  const now = new Date("2026-12-02T22:00:00.000Z");
  assert.deepEqual(openMinutes([schedule], 2026, 12, 3, { year: 2026, month: 12, day: 2, minutes: 15 * 60 }, 48), []);
  assert.deepEqual(openMinutes([schedule], 2026, 12, 4, { year: 2026, month: 12, day: 2, minutes: 15 * 60 }, 48), [16 * 60, 16 * 60 + 15, 16 * 60 + 30, 16 * 60 + 45, 17 * 60, 17 * 60 + 15, 17 * 60 + 30, 17 * 60 + 45, 18 * 60, 18 * 60 + 15, 18 * 60 + 30, 18 * 60 + 45, 19 * 60]);
  assert.match(pickupChoiceProblem([schedule], "2026-12-03T16:00", now, 48) ?? "", /48 hours/);
  assert.equal(pickupChoiceProblem([schedule], "2026-12-04T16:00", now, 48), null);
  assert.equal(readPickupLeadHours("").hours, 0);
  assert.equal(readPickupLeadHours("48").hours, 48);
  assert.match(readPickupLeadHours("999").error, /336/);
});
