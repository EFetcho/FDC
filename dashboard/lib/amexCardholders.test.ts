import assert from "node:assert/strict";
import test from "node:test";
import {
  AMEX_CARDHOLDERS,
  amexCardLabelFromText,
  amexCardholderLabel,
  extractAmexLast4,
  lastFourDigits,
} from "./amexCardholders.ts";

test("Amex last-4 extraction reads additional-card alerts and sheet notes", () => {
  assert.equal(lastFourDigits("992093"), "2093");
  assert.equal(lastFourDigits("92002"), "2002");
  assert.equal(extractAmexLast4("Additional Card ending 992093"), "2093");
  assert.equal(
    extractAmexLast4(
      "Account Ending: 92002 There was a large purchase on your Additional Card ending 992093",
    ),
    "2093",
  );
  assert.equal(extractAmexLast4("Account Ending: 92002"), "2002");
  assert.equal(extractAmexLast4("Alert: The Car Park Tampa (card 2093); cardholder: Nathan Ochoa (2093)"), "2093");
  assert.equal(extractAmexLast4("Pirate Ship postage, card 1012; cardholder: Loren Barile (1012)"), "1012");
  assert.equal(extractAmexLast4("cardholder: card 991103 (not in card map)"), "1103");
  assert.equal(extractAmexLast4("Amtrak BAL→PHL 11/4 on card 2077"), "2077");
  assert.equal(extractAmexLast4("Card 992028 (John Nix)"), "2028");
  assert.equal(extractAmexLast4("AMEX **2077"), "2077");
  assert.equal(extractAmexLast4("Meijer fuel day after strike, could be local"), null);
  assert.equal(extractAmexLast4("cardholder: ?"), null);
  assert.equal(extractAmexLast4("cardholder: Eric Fetcho"), null);
});

test("cardholder labels use the static last-4 map", () => {
  assert.equal(AMEX_CARDHOLDERS["2093"]?.name, "Nathan Ochoa");
  assert.equal(amexCardholderLabel("2093"), "Card: Nathan Ochoa (AV) ••2093");
  assert.equal(amexCardholderLabel("2002"), "Card: Eric Fetcho (AV) ••2002");
  assert.equal(amexCardholderLabel("1012"), "Card: Loren Barile (Emergency) ••1012");
  assert.equal(amexCardholderLabel("1103"), "Card: Roby (Emergency) ••1103");
  assert.equal(amexCardholderLabel("2077"), "Card ••2077 (unknown holder)");
  assert.equal(amexCardholderLabel(null), null);
  assert.equal(amexCardLabelFromText("Additional Card ending 992093"), "Card: Nathan Ochoa (AV) ••2093");
  assert.equal(amexCardLabelFromText("no card info"), null);
});
