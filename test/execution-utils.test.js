import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import { CollectorUtils, createCollectorRuntime } from "../src/index.js";

const artifact = await readFile(new URL("../dist/tibu-collector-sdk.js", import.meta.url), "utf8");
const data = { configuration: {}, settings: {}, previousAccounts: [], previousRecurringPayments: [] };
const uuid = "550e8400-e29b-41d4-a716-446655440000";

for (const mode of ["modules", "standalone"]) {
  const create = host => {
    if (mode === "modules") {
      return createCollectorRuntime(host);
    }
    const sandbox = vm.createContext({ __tibuHostCall: host.call, __tibuShouldStop: host.shouldStop });
    vm.runInContext(artifact, sandbox);
    return sandbox.__tibuRuntime;
  };

  test(`${mode}: CollectorUtils execution methods preserve protocol, results and legacy aliases`, async () => {
    const calls = [];
    const values = { "runtime.randomUUID": uuid, "runtime.startOfDay": 1768431600000, "runtime.sleep": null };
    const runtime = create({
      shouldStop: () => false,
      call: async request => {
        const invocation = JSON.parse(request);
        calls.push(invocation);
        return JSON.stringify({ ok: true, value: values[invocation.method] });
      }
    });
    const utils = runtime.utilities.CollectorUtils;
    runtime.load({
      async initialize(context) {
        assert.equal(await utils.randomUUID(), uuid);
        assert.equal(await utils.startOfDay("2026-01-15", "Europe/Paris"), 1768431600000);
        assert.equal(await utils.sleep(1000), null);
        assert.equal(await context.runtimeTools.randomUUID(), uuid);
        assert.equal(await context.runtimeTools.startOfDay("2026-01-15", "Europe/Paris"), 1768431600000);
        assert.equal(await context.runtimeTools.sleep(1000), null);
        assert.equal(utils.hash("abc"), "900150983cd24fb0d6963f7d28e17f72");
      },
      collect() {
        return true;
      }
    });
    assert.equal(JSON.parse(await runtime.initialize(data)).ok, true);
    const expected = [
      { method: "runtime.randomUUID", arguments: [] },
      { method: "runtime.startOfDay", arguments: ["2026-01-15", "Europe/Paris"] },
      { method: "runtime.sleep", arguments: [1000] }
    ];
    assert.deepEqual(calls, [...expected, ...expected]);
  });

  test(`${mode}: execution services remain isolated across concurrent runtimes`, async () => {
    const runtimes = ["first", "second"].map(value => {
      const runtime = create({
        shouldStop: () => false,
        call: async () => JSON.stringify({ ok: true, value })
      });
      runtime.load({ initialize() {}, collect() { return true; } });
      return runtime;
    });
    await Promise.all(runtimes.map(runtime => runtime.initialize(data)));
    assert.notEqual(runtimes[0].utilities.CollectorUtils, runtimes[1].utilities.CollectorUtils);
    assert.deepEqual(await Promise.all(runtimes.map(runtime => runtime.utilities.CollectorUtils.randomUUID())), ["first", "second"]);
    assert.equal(await runtimes[0].utilities.CollectorUtils.randomUUID(), "first");
  });

  test(`${mode}: execution utilities preserve service failures and deliver stop once`, async () => {
    let requested = false;
    let stops = 0;
    const runtime = create({
      shouldStop: () => requested,
      call: async () => JSON.stringify({ ok: false, error: {
        name: "ParameterError", message: "Invalid delay", messageKey: "error.delay", fieldName: "milliseconds", messageArguments: [-1]
      } })
    });
    runtime.load({
      initialize() {},
      collect() { return true; },
      stop() { stops += 1; }
    });
    await runtime.initialize(data);
    requested = true;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await assert.rejects(runtime.utilities.CollectorUtils.sleep(-1), error => {
        assert.equal(error.name, "ParameterError");
        assert.equal(error.messageKey, "error.delay");
        assert.equal(error.fieldName, "milliseconds");
        assert.equal(error.messageArguments[0], -1);
        return true;
      });
    }
    assert.equal(stops, 1);
  });
}

test("unbound execution methods reject without binding the shared utility class", async () => {
  for (const invoke of [() => CollectorUtils.randomUUID(), () => CollectorUtils.startOfDay("2026-01-15", "Europe/Paris"), () => CollectorUtils.sleep(1)]) {
    await assert.rejects(invoke(), /execution services are unavailable outside a collector runtime/);
  }
});
