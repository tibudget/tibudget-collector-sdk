import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { CollectorUtils, CollectError } from "../src/index.js";

test("UTF-8 MD5 matches standard digests across blocks and replaces unpaired surrogates", () => {
  for (const input of ["", "abc", "Maison démo", "🛒", "x".repeat(55), "x".repeat(56), "x".repeat(64), "é".repeat(1000)]) {
    assert.equal(CollectorUtils.md5(input), createHash("md5").update(input).digest("hex"));
  }
  assert.equal(CollectorUtils.md5("\ud800"), CollectorUtils.md5("?"));
  assert.equal(CollectorUtils.hash(null), null);
  assert.equal(CollectorUtils.hash(" \t\n"), null);
  assert.equal(CollectorUtils.hash("\u00a0"), CollectorUtils.md5("\u00a0"));
  assert.equal(CollectorUtils.nameUUIDFromString("tibu:maison-demo"), "9cf79555-9ec2-364a-884d-b6b1cf01b152");
});

test("display masking and form encoding handle Unicode and special characters", () => {
  assert.equal(CollectorUtils.maskEmail("camille@example.test"), "camille@***.**");
  assert.equal(CollectorUtils.maskEmail(null), null);
  assert.equal(CollectorUtils.maskEmail("login"), "login");
  assert.equal(CollectorUtils.encodeForm({ login: "camille+démo@example.test", note: "a b~!*", empty: null }),
    "login=camille%2Bd%C3%A9mo%40example.test&note=a+b%7E%21*&empty=");
});

test("elementToText reads DOM textContent and handles absent elements", () => {
  assert.throws(() => CollectorUtils.elementToText(null), {
    name: "CollectError", messageKey: "elementToText: element is null"
  });
  assert.throws(() => CollectorUtils.elementToText(undefined), CollectError);
  assert.equal(CollectorUtils.elementToText(null, "fallback"), "fallback");
  assert.equal(CollectorUtils.elementToText(null, null), null);
  assert.equal(CollectorUtils.elementToText({ textContent: "" }, "fallback"), "");
  assert.equal(CollectorUtils.elementToText({ textContent: "  A<b> B</b>\n&amp;\t&euro;\u00a0\u202f C  " }), "A B & € C");
  assert.equal(CollectorUtils.elementToText({ textContent: "&lt;b&gt;literal&lt;/b&gt; &unknown; &#65;" }), "<b>literal</b> &unknown; &#65;");
  assert.equal(CollectorUtils.elementToText({ textContent: "\u0000 X\u2003Y \u0000" }), "X\u2003Y");
});

test("elementToInteger extracts the first signed 32-bit integer", () => {
  for (const [textContent, expected] of [
    ["Count: +42 items", 42], ["Balance: -12.50", -12], ["1,234", 1],
    ["1 234", 1], ["2147483647", 2147483647], ["-2147483648", -2147483648],
    ["-0", 0], ["00000000000000000000000042", 42], ["<b>7</b>", 7]
  ]) {
    assert.equal(CollectorUtils.elementToInteger({ textContent }), expected);
  }
  for (const textContent of ["", "none", "１２", "2147483648 then 1", "-2147483649", "9".repeat(400)]) {
    assert.throws(() => CollectorUtils.elementToInteger({ textContent }), CollectError);
    assert.equal(CollectorUtils.elementToInteger({ textContent }, null), null);
    assert.equal(CollectorUtils.elementToInteger({ textContent }, 0), 0);
  }
  assert.throws(() => CollectorUtils.elementToInteger(null), {
    name: "CollectError", messageKey: "elementToText: element is null"
  });
  assert.equal(CollectorUtils.elementToInteger(undefined, 3), 3);
  assert.equal(CollectorUtils.elementToInteger(null, null), null);
  assert.equal(CollectorUtils.elementToInteger({ textContent: "5" }, 9), 5);
  assert.throws(() => CollectorUtils.elementToInteger({ textContent: "none" }), {
    name: "CollectError", messageKey: "elementToInteger: no integer found in element text"
  });
  assert.throws(() => CollectorUtils.elementToInteger({ textContent: "2147483648" }), {
    name: "CollectError", messageKey: "elementToInteger: element text is not a valid integer"
  });
});

test("elementToAmount parses localized amounts and resolves currencies", () => {
  const fixtures = [
    ["16,85\u00a0€", "fr-FR", 16.85, "EUR"],
    ["1 000", "fr-FR", 1000, "EUR"],
    ["100 USD", "fr-FR", 100, "USD"],
    ["$100 USD", "en-CA", 100, "USD"],
    ["$1,234.56", "en-CA", 1234.56, "CAD"],
    ["$100", null, 100, "USD"],
    ["¥1200", "zh-CN", 1200, "CNY"],
    ["¥1200", null, 1200, "JPY"],
    ["£75.50", "en-US", 75.5, "GBP"],
    ["-12,50 €", null, -12.5, "EUR"],
    ["1’234,56 €", null, 1234.56, "EUR"],
    ["1'234.56 CHF", null, 1234.56, "CHF"],
    ["1,234,56 €", null, 1234.56, "EUR"],
    ["1\u202f234,56 &euro;", null, 1234.56, "EUR"],
    [".99 €", null, 0.99, "EUR"],
    ["12.", "en-US", 12, "USD"],
    ["+99.99 USD", null, 99.99, "USD"],
    ["1000", null, 1000, null],
    ["1000", "fr", 1000, null],
    ["1000", "xx-YY", 1000, null],
    ["1000", "zh-Hant-TW", 1000, "TWD"],
    ["1000", "en_US", 1000, "USD"],
    ["1000", "en-u-ca-gregory", 1000, null],
    ["1000 AED", null, 1000, "AED"],
    ["₫100", null, 100, "VND"]
  ];
  for (const [textContent, locale, amount, currencyCode] of fixtures) {
    assert.deepEqual(CollectorUtils.elementToAmount({ textContent }, locale), { amount, currencyCode });
  }
});

test("elementToAmount reports invalid input or returns the supplied default", () => {
  const fallback = { amount: 0, currencyCode: "EUR" };
  for (const textContent of ["", "hello", "€", "EUR", "--12,50 €", "+", ".", "9".repeat(400)]) {
    assert.throws(() => CollectorUtils.elementToAmount({ textContent }), {
      name: "CollectError", messageKey: "elementToAmount: element text is not a valid amount"
    });
    assert.equal(CollectorUtils.elementToAmount({ textContent }, "fr-FR", fallback), fallback);
    assert.equal(CollectorUtils.elementToAmount({ textContent }, null, null), null);
  }
  assert.throws(() => CollectorUtils.elementToAmount(null), {
    name: "CollectError", messageKey: "elementToAmount: element is null"
  });
  assert.equal(CollectorUtils.elementToAmount(undefined, "fr-FR", fallback), fallback);
  assert.deepEqual(CollectorUtils.elementToAmount({ textContent: "2 €" }, null, fallback), {
    amount: 2, currencyCode: "EUR"
  });
});

test("htmlToText optionally normalizes whitespace without requiring a DOM", () => {
  assert.equal(CollectorUtils.htmlToText(null), "");
  assert.equal(CollectorUtils.htmlToText(undefined), "");
  assert.equal(CollectorUtils.htmlToText(""), "");
  assert.equal(CollectorUtils.htmlToText(" <b>A</b>  B\n C &amp; &euro; "), "A   B\n C & €");
  assert.equal(CollectorUtils.htmlToText(" <b>A</b>  B\n C &amp; &euro; ", true), "A B C & €");
  assert.equal(CollectorUtils.htmlToText("A\u00a0\u202fB"), "A  B");
  assert.equal(CollectorUtils.htmlToText("&lt;b&gt; &unknown; &#65;"), "<b> &unknown; &#65;");
});

test("truncateString reserves the suffix length and optionally prefers a space", () => {
  assert.equal(CollectorUtils.truncateString(null, 10), "");
  assert.equal(CollectorUtils.truncateString("short", 5), "short");
  assert.equal(CollectorUtils.truncateString("hello world again", 12), "hello wor...");
  assert.equal(CollectorUtils.truncateString("hello world again", 12, true), "hello...");
  assert.equal(CollectorUtils.truncateString("abcdefghijk", 7, true), "abcd...");
  assert.equal(CollectorUtils.truncateString("abcdef", 3), "...");
  assert.equal(CollectorUtils.truncateString("", 0), "");
  assert.equal(CollectorUtils.truncateString("ab", 2), "ab");
  for (const limit of [2, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => CollectorUtils.truncateString("abcdef", limit), RangeError);
  }
});

test("name masking normalizes accents and preserves supported separators", () => {
  assert.equal(CollectorUtils.maskName(null), null);
  assert.equal(CollectorUtils.maskName(" \t\n"), " \t\n");
  assert.equal(CollectorUtils.maskName("  jean-pierre\tdupont  "), "J.-P. D.");
  assert.equal(CollectorUtils.maskName("e\u0301lodie martin"), "É. M.");
  for (const [input, expected] of [
    [null, null], ["", ""], ["j", "J."], ["jean-pierre", "J.-P."],
    ["O'Neil", "O'N."], ["a-b", "A-B"], ["-jean--", "-J."],
    ["---", ""], ["jean-o'neil", "J.-O."], ["ßeta", "ß."],
    ["  ", "  "]
  ]) {
    assert.equal(CollectorUtils.maskToken(input), expected);
  }
});

test("normalizeLabel composes accents and cleans spacing without altering remaining case", () => {
  assert.equal(CollectorUtils.normalizeLabel(null), null);
  assert.equal(CollectorUtils.normalizeLabel(""), "");
  assert.equal(CollectorUtils.normalizeLabel(" \n\t "), "");
  assert.equal(CollectorUtils.normalizeLabel("  e\u0301picerie\n\tdu\u00a0\u202fQUARTIER  "), "Épicerie du QUARTIER");
  assert.equal(CollectorUtils.normalizeLabel("straße"), "Straße");
  assert.equal(CollectorUtils.normalizeLabel("a\u2003b"), "A\u2003b");
  assert.equal(CollectorUtils.normalizeLabel("ßeta"), "SSeta");
});
