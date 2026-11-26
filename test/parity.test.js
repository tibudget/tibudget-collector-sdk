import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import { CollectorUtils, NextJSUtils } from "../src/index.js";

const amounts = JSON.parse(await readFile(new URL("./fixtures/amount-parser-cases.json", import.meta.url), "utf8"));
const flight = JSON.parse(await readFile(new URL("./fixtures/nextjs-01-reference.json", import.meta.url), "utf8"));
const sandbox = vm.createContext({ __tibuShouldStop: () => false });
vm.runInContext(await readFile(new URL("../dist/tibu-collector-sdk.js", import.meta.url), "utf8"), sandbox);
const implementations = [
  ["modules", { CollectorUtils, NextJSUtils }],
  ["standalone", sandbox.__tibuRuntime.utilities]
];
// JSON results cross VM realms; compare their data rather than object prototypes.
const plain = value => JSON.parse(JSON.stringify(value));

for (const [engine, utilities] of implementations) {
  const utils = utilities.CollectorUtils;
  const next = utilities.NextJSUtils;

  for (const fixture of amounts) {
    test(`${engine}: amount parsing: ${fixture.test}`, () => {
      const element = fixture.textContent == null ? null : { textContent: fixture.textContent };
      assert.deepEqual(plain(utils.elementToAmount(element, fixture.locale, null)), fixture.expected);
      if (fixture.expected == null) {
        assert.throws(() => utils.elementToAmount(element, fixture.locale), { name: "CollectError" });
      } else {
        assert.deepEqual(plain(utils.elementToAmount(element, fixture.locale)), fixture.expected);
      }
    });
  }

  test(`${engine}: integer success and failure overloads`, () => {
    for (const [textContent, expected] of [
      ...["0", "+42", "-42", "2147483647", "-2147483648"].map(value => [` \u00a0 ${value} `, Number(value)]),
      ["Quantité : 2 · 18,00 € / article", 2], ["Variation : -12 articles", -12],
      ["Quantité : +3 articles", 3], ["1.5", 1], ["1 000", 1]
    ]) {
      assert.equal(utils.elementToInteger({ textContent }), expected);
      assert.equal(utils.elementToInteger({ textContent }, 7), expected);
    }
    for (const element of [null, ...["", "abc", "2147483648", "-2147483649", "Quantité : 2147483648 · 2 articles"].map(textContent => ({ textContent }))]) {
      assert.throws(() => utils.elementToInteger(element), { name: "CollectError" });
      assert.equal(utils.elementToInteger(element, 7), 7);
      assert.equal(utils.elementToInteger(element, null), null);
    }
  });

  test(`${engine}: amount success and failure overloads`, () => {
    const element = { textContent: "-1\u00a0234,56 €" };
    const expected = { amount: -1234.56, currencyCode: "EUR" };
    assert.deepEqual(plain(utils.elementToAmount(element, "fr-FR")), expected);
    assert.deepEqual(plain(utils.elementToAmount(element, "fr-FR", null)), expected);
    assert.equal(utils.elementToAmount({ textContent: "$42.50" }, "en-CA").currencyCode, "CAD");
    assert.deepEqual(plain(utils.elementToAmount({ textContent: "42" }, null)), { amount: 42, currencyCode: null });
    const fallback = { amount: 0, currencyCode: "EUR" };
    for (const element of [null, ...["", " ", "invalid", "--12,50 €"].map(textContent => ({ textContent }))]) {
      assert.throws(() => utils.elementToAmount(element, "fr-FR"), { name: "CollectError" });
      assert.equal(utils.elementToAmount(element, "fr-FR", fallback), fallback);
      assert.equal(utils.elementToAmount(element, "fr-FR", null), null);
    }
  });

  test(`${engine}: HTML cleanup and truncation`, () => {
    assert.equal(utils.htmlToText("&lt;div&gt;Hello &amp; welcome!&lt;/div&gt;"), "<div>Hello & welcome!</div>");
    assert.equal(utils.htmlToText("   Hello   &nbsp;   World   ", true), "Hello World");
    assert.equal(utils.htmlToText(null), "");
    assert.equal(utils.htmlToText(""), "");
    assert.equal(utils.truncateString("This is a long string that should be truncated.", 25, true), "This is a long string...");
    assert.equal(utils.truncateString("Short text", 50), "Short text");
    assert.equal(utils.truncateString(null, 10), "");
  });

  const names = [
    ["null_returnsNull", null, null], ["empty_returnsEmpty", "", ""],
    ["blank_returnsOriginal", "   ", "   "], ["simpleName", "Herry", "H."],
    ["lowercase", "herry", "H."], ["compoundWithSpaces", "De La Cruz", "D. L. C."],
    ["hyphenated", "Jean-Pierre", "J.-P."], ["apostrophe", "O'Connor", "O'C."],
    ["multipleSeparators", "Jean-Pierre Dupont", "J.-P. D."],
    ["extraSpaces", "  De   La   Cruz  ", "D. L. C."],
    ["internationalCharacters_L", "Łukasz", "Ł."], ["internationalCharacters_E", "Émile", "É."],
    ["internationalCharacters_C", "Çetin", "Ç."], ["alreadyMasked", "D. L. C.", "D. L. C."],
    ["singleLetter", "A", "A."], ["mixedCase", "mArIe DuPont", "M. D."]
  ];
  for (const [name, input, expected] of names) {
    test(`${engine}: name masking: ${name}`, () => {
      assert.equal(utils.maskName(input), expected);
    });
  }

  test(`${engine}: Next.js full fixture expected results`, () => {
    // Script textContent is supplied from the HTML fixture.
    const pushes = next.extractNextFlightPushes({ querySelectorAll: () => flight.scripts.map(textContent => ({ textContent })) });
    assert.equal(pushes.size, 1);
    assert.equal(pushes.get(1).length, 41);
    assert.deepEqual(plain([...pushes]), flight.pushes);
    const invoices = next.extractListByKey(pushes, "invoices");
    const lines = next.extractListByKey(pushes, "lines");
    assert.equal(invoices.length, 11);
    assert.equal(lines.length, 4);
    assert.deepEqual(plain(invoices), flight.invoices);
    assert.deepEqual(plain(lines), flight.lines);
  });
  test(`${engine}: Next.js robustness scenarios`, () => {
    const push = chunk => `self.__next_f.push(${JSON.stringify([1, chunk])});`;
    const extract = (...scripts) => next.extractNextFlightPushes({
      querySelectorAll: () => scripts.map(textContent => ({ textContent }))
    });
    const chunk = 'text ]) [ ] \\\" escaped \\ path\n\r\t\b\f été 😀';
    assert.deepEqual(plain(extract(push(chunk)).get(1)), [chunk]);
    assert.deepEqual(plain(extract('self.__next_f.push([1,"\\u00e9\\ud83d\\ude00"])').get(1)), ["é😀"]);
    const master = '0:{"text":"some ]) text"}\n1:{"lines":[{"isMaster":true,"state":"active"}]}\n';
    assert.deepEqual(plain(next.extractListByKey(extract(push(master)), "lines")), [{ isMaster: true, state: "active" }]);
    const pushes = extract('self.__next_f.push([0]);' + push("first")
      + 'self.__next_f.push([2,{"value":[1,2]}]);' + push("second") + 'self.__next_f.push([3,null]);');
    assert.deepEqual(plain([...pushes]), [[1, ["first", "second"]], [2, ['{"value":[1,2]}']], [3, ["null"]]]);
    assert.deepEqual(plain(extract('self . __next_f . push ( [1,"first"] )', push("second")).get(1)), ["first", "second"]);
    const fake = push("fake");
    assert.deepEqual(plain(extract(JSON.stringify(fake) + "; '" + fake + "'; `" + fake + "`; // " + fake
      + "\n/* " + fake + " */" + push("real")).get(1)), ["real"]);
    for (const script of ['self.__next_f.push([1,"unfinished', 'self.__next_f.push([1,"x"]',
      'self.__next_f.push([1,undefined]);', 'self.__next_f.push(["1","x"]);',
      'self.__next_f.push([1.5,"x"]);', 'self.__next_f.push([1,"\\q"]);']) {
      assert.throws(() => extract(script), { name: "SyntaxError" });
    }
    const source = '0:{"text":"a ]) marker","lines" : [ {"label":"escaped \\\"quote\\\" and ]","nested":[[1],[2,3]],"isMaster":true} ]}';
    for (let offset = 0; offset <= source.length; offset += 1) {
      const rows = next.extractListByKey(extract(push(source.slice(0, offset)) + push(source.slice(offset))), "lines");
      assert.deepEqual(plain(rows), [{ label: 'escaped "quote" and ]', nested: [[1], [2, 3]], isMaster: true }]);
    }
    const exact = '0:{"text":"\\\"lines\\\":[{\\\"label\\\":\\\"wrong\\\"}]","otherlines":[{"label":"wrong"}],"l\\u0069nes" : [{"label":"right"}]}';
    assert.deepEqual(plain(next.extractListByKey(extract(push(exact)), "lines")), [{ label: "right" }]);
    assert.throws(() => next.extractListByKey(new Map([[2, ['{"li']], [1, ['nes":[{}]}']]]), "lines"), { name: "SyntaxError" });
    for (const source of ['{}', '{"lines":[]}']) {
      assert.deepEqual(plain(next.extractListByKey(extract(push(source)), "lines")), []);
    }
    for (const source of ['{"lines":[{', '{"lines":[{"label":oops}]}']) {
      assert.throws(() => next.extractListByKey(extract(push(source)), "lines"), { name: "SyntaxError" });
    }
    // JSON values can be adapted by the caller with ordinary array mapping.
    assert.deepEqual(plain(next.extractListByKey(extract(push('{"lines":[{}]}')), "lines")
      .map(() => ({ label: "adapted" }))), [{ label: "adapted" }]);
    assert.equal(next.extractNextFlightPushes(null).size, 0);
    assert.equal(extract("").size, 0);
    assert.deepEqual(plain(next.extractListByKey(null, "lines")), []);
  });

}
