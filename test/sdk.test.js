import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import * as sdk from "../src/index.js";
import { CollectorUtils, SDK_VERSION, createCollectorRuntime } from "../src/index.js";

const packageData = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

test("SDK metadata and utility class reach collectors through source and standalone runtime", async () => {
  const sandbox = vm.createContext({
    __tibuHostCall: async () => '{"ok":true,"value":null}',
    __tibuShouldStop: () => false
  });
  vm.runInContext(await readFile(new URL("../dist/tibu-collector-sdk.js", import.meta.url), "utf8"), sandbox);
  assert.equal(SDK_VERSION, packageData.version);
  for (const name of ["md5", "hash", "nameUUIDFromString", "maskEmail", "encodeForm"]) {
    assert.equal(name in sdk, false);
    assert.equal(vm.runInContext(`typeof ${name}`, sandbox), "undefined");
  }
  for (const runtime of [createCollectorRuntime({ shouldStop: () => false }), sandbox.__tibuRuntime]) {
    assert.equal(runtime.SDK_VERSION, packageData.version);
    assert.deepEqual(Object.keys(runtime.utilities), ["CollectorUtils", "NextJSUtils", "DOMParser", "parseHTML"]);
    const pushes = runtime.utilities.NextJSUtils.extractNextFlightPushes({
      querySelectorAll: () => [{ textContent: 'self.__next_f.push([1,"{\\\"rows\\\":[1]}"])' }]
    });
    assert.equal(runtime.utilities.NextJSUtils.extractListByKey(pushes, "rows")[0], 1);
    const utils = runtime.utilities.CollectorUtils;
    assert.equal(utils.maskName("jean-pierre dupont"), "J.-P. D.");
    assert.equal(utils.maskToken("O'Neil"), "O'N.");
    assert.equal(utils.normalizeLabel("  e\u0301picerie\n du coin "), "Épicerie du coin");
    assert.equal(utils.htmlToText("<b>A</b> &amp; B", true), "A & B");
    assert.equal(utils.truncateString("hello world", 8), "hello...");
    const parsedAmount = utils.elementToAmount({ textContent: "1 234,56 €" }, "fr-FR");
    assert.equal(parsedAmount.amount, 1234.56);
    assert.equal(parsedAmount.currencyCode, "EUR");
    assert.equal(utils.elementToInteger({ textContent: "Count: -42" }), -42);
    assert.equal(utils.elementToInteger(null, null), null);
    assert.equal(utils.elementToText({ textContent: "  A &amp; B  " }), "A & B");
    assert.throws(() => utils.elementToText(null), { name: "CollectError" });
    assert.equal(utils.md5("abc"), "900150983cd24fb0d6963f7d28e17f72");
    assert.equal(utils.hash(" \t"), null);
    assert.equal(utils.nameUUIDFromString("tibu:maison-demo"), "9cf79555-9ec2-364a-884d-b6b1cf01b152");
    assert.equal(utils.maskEmail("camille@example.test"), "camille@***.**");
    assert.equal(utils.encodeForm({ note: "a b" }), "note=a+b");
    let receivedVersion;
    runtime.load({
      initialize(context) {
        receivedVersion = context.sdkVersion;
      },
      collect() {
        return true;
      }
    });
    const result = JSON.parse(await runtime.initialize({ settings: {}, sdkVersion: "host-supplied" }));
    assert.equal(result.ok, true);
    assert.equal(receivedVersion, packageData.version);
  }
  assert.equal(typeof CollectorUtils.hash, "function");
});
