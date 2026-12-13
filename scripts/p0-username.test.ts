import assert from "node:assert/strict";
import test from "node:test";
import { RESERVED_USERNAMES, USERNAME_PATTERN, isPrivateUsername } from "../lib/format.ts";
import { MONOGRAM_COLOURS, monogramColour } from "../lib/hub.ts";

test("username pattern allows underscores (Instagram handles), rejects edge separators", () => {
  assert.equal(USERNAME_PATTERN.test("828eventdecor"), true);
  assert.equal(USERNAME_PATTERN.test("balloons_decor"), true);
  assert.equal(USERNAME_PATTERN.test("css-bynikita_2"), true);
  assert.equal(USERNAME_PATTERN.test("_balloons"), false);
  assert.equal(USERNAME_PATTERN.test("balloons_"), false);
  assert.equal(USERNAME_PATTERN.test("-balloons"), false);
  assert.equal(USERNAME_PATTERN.test("ab"), false);
  assert.equal(USERNAME_PATTERN.test("a".repeat(31)), false);
  assert.equal(USERNAME_PATTERN.test("Balloon.Decor"), false);
});

test("reserved words cover top-level routes; private ids stay unregistrable", () => {
  for (const word of ["dashboard", "admin", "pricing", "login", "billing", "legal", "terms", "following", "c", "q"]) {
    assert.equal(RESERVED_USERNAMES.has(word), true, word);
  }
  assert.equal(isPrivateUsername("uc58b1356d0e6"), true);
  assert.equal(isPrivateUsername("828eventdecor"), false);
});

test("monogram colour is deterministic per username and accent wins", () => {
  assert.equal(monogramColour("828eventdecor"), monogramColour("828EVENTDECOR"));
  assert.equal(MONOGRAM_COLOURS.includes(monogramColour("some_seller")), true);
  assert.equal(monogramColour("some_seller", "#b08968"), "#b08968");
  assert.equal(monogramColour("some_seller", "not-a-colour"), monogramColour("some_seller"));
});
