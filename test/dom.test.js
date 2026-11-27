import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import { getQuickJS } from "quickjs-emscripten";
import { CollectorUtils, NextJSUtils, DOMParser, parseHTML } from "../src/index.js";

const artifact = await readFile(new URL("../dist/tibu-collector-sdk.js", import.meta.url), "utf8");
const html = await readFile(new URL("./fixtures/nextjs-01.html", import.meta.url), "utf8");
const amounts = JSON.parse(await readFile(new URL("./fixtures/amount-parser-cases.json", import.meta.url), "utf8"));
const expected = JSON.parse(await readFile(new URL("./fixtures/nextjs-01-reference.json", import.meta.url), "utf8"));

/** Runs the same real-DOM scenarios in each engine without engine-specific bindings. */
function exercise(utilities, fixture, amounts) {
  const { CollectorUtils: utils, NextJSUtils: next, DOMParser, parseHTML } = utilities;
  const document = utils.parseHTML('<html><body><h1>Maison &eacute;t&eacute;</h1><p class="count">Count: +42</p><p class="price">1&nbsp;234,56 &euro;</p><script>globalThis.pageScriptExecuted = true;</script></body></html>');
  const other = utils.parseHTML('<html><body><h1>Other</h1></body></html>');
  const flight = next.extractNextFlightPushes(utils.parseHTML(fixture));
  const parsedAmounts = amounts.map(item => {
    if (item.html == null) {
      return utils.elementToAmount(null, item.locale, null);
    }
    const container = document.createElement("div");
    container.innerHTML = item.html;
    return utils.elementToAmount(container, item.locale, null);
  });
  return {
    title: utils.elementToText(document.querySelector("h1")),
    count: utils.elementToInteger(document.querySelector(".count")),
    price: utils.elementToAmount(document.querySelector(".price"), "fr-FR"),
    selectorCount: document.querySelectorAll("body > p.price, body > p.count").length,
    isolated: other.querySelectorAll(".count").length === 0,
    originalTitle: document.querySelector("h1").textContent,
    scriptExecuted: globalThis.pageScriptExecuted === true,
    parserText: new DOMParser().parseFromString("<p>Parser</p>", "text/html").querySelector("p").textContent,
    windowText: parseHTML("<p>Window</p>").document.querySelector("p").textContent,
    chunks: [...flight], invoices: next.extractListByKey(flight, "invoices"),
    lines: next.extractListByKey(flight, "lines"), parsedAmounts
  };
}

const expectedResult = {
  title: "Maison été", count: 42, price: { amount: 1234.56, currencyCode: "EUR" },
  selectorCount: 2, isolated: true, originalTitle: "Maison été", scriptExecuted: false,
  parserText: "Parser", windowText: "Window", chunks: expected.pushes,
  invoices: expected.invoices, lines: expected.lines, parsedAmounts: amounts.map(item => item.expected)
};

test("module DOM parser works with collector helpers, all amount fixtures and Flight data", () => {
  assert.deepEqual(exercise({ CollectorUtils, NextJSUtils, DOMParser, parseHTML }, html, amounts), expectedResult);
  assert.throws(() => CollectorUtils.parseHTML(null), TypeError);
});

test("standalone artifact includes DOM parsing without Node or browser globals", () => {
  const sandbox = vm.createContext({});
  vm.runInContext(artifact, sandbox);
  assert.equal(sandbox.document, undefined);
  assert.equal(sandbox.window, undefined);
  assert.equal(sandbox.DOMParser, undefined);
  const result = exercise(sandbox.__tibuRuntime.utilities, html, amounts);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), expectedResult);
});

test("standalone DOM and collector fixtures run in QuickJS WebAssembly", async () => {
  const QuickJS = await getQuickJS();
  const context = QuickJS.newContext();
  try {
    const source = `${artifact}\nJSON.stringify((${exercise.toString()})(__tibuRuntime.utilities, ${JSON.stringify(html)}, ${JSON.stringify(amounts)}))`;
    const result = context.evalCode(source);
    if (result.error) {
      const detail = context.dump(result.error);
      result.error.dispose();
      assert.fail(JSON.stringify(detail));
    }
    try {
      assert.deepEqual(JSON.parse(context.dump(result.value)), expectedResult);
    } finally {
      result.value.dispose();
    }
  } finally {
    context.dispose();
  }
});
