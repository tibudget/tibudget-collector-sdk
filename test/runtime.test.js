import assert from "node:assert/strict";
import test from "node:test";
import { createCollectorRuntime, AccessDeny } from "../src/index.js";

const data = () => ({ configuration: {}, settings: { checkpoint: "saved" }, previousAccounts: [], previousRecurringPayments: [] });

test("PDF creation returns a file capability usable for extraction and attachments", async () => {
  const calls = [];
  const runtime = createCollectorRuntime({
    shouldStop: () => false,
    call: async request => {
      const invocation = JSON.parse(request);
      calls.push(invocation);
      return JSON.stringify({ ok: true, value: invocation.method === "pdf.createFile" ? "tibu-file:created" : "Synthetic invoice" });
    }
  });
  runtime.load({
    initialize(context) { this.context = context; },
    async collect() {
      const file = await this.context.pdfToolsProvider.createFile("JVBERi1zeW50aGV0aWM=");
      this.settings = { text: await this.context.pdfToolsProvider.extractText(file) };
      this.transactions = [{ files: [{ file }] }];
      return true;
    }
  });
  await runtime.initialize(data());
  const result = JSON.parse(await runtime.run("collect"));
  assert.equal(result.ok, true);
  assert.deepEqual(result.snapshot.settings, { text: "Synthetic invoice" });
  assert.equal(result.snapshot.transactions[0].files[0].file, "tibu-file:created");
  assert.deepEqual(calls, [
    { method: "pdf.createFile", arguments: ["JVBERi1zeW50aGV0aWM="] },
    { method: "pdf.extractText", arguments: ["tibu-file:created"] }
  ]);
});

test("providers preserve positional protocol arguments, values and typed rejections", async () => {
  const calls = [];
  const runtime = createCollectorRuntime({
    shouldStop: () => false,
    call: async request => {
      const invocation = JSON.parse(request);
      calls.push(invocation);
      return JSON.stringify(invocation.method === "pdf.extractText"
        ? { ok: false, error: { name: "CollectError", message: "invalid PDF", messageKey: "error.pdf", fieldName: null, messageArguments: [] } }
        : { ok: true, value: null });
    }
  });
  runtime.load({
    initialize(context) { this.context = context; },
    async collect() {
      const context = this.context;
      await context.internetProvider.get("https://example.test");
      await context.internetProvider.post("https://example.test", "payload", "text/plain");
      await context.internetProvider.downloadFile("https://example.test");
      await context.internetProvider.downloadFile("https://example.test", null, "application/pdf", "payload", "text/plain");
      await context.counterpartyProvider.find("siret", "00123");
      await context.counterpartyProvider.find("numeric", 42.5);
      await context.otpProvider.getCode(context.otpProvider.Channel.EMAIL, null, context.otpProvider.PATTERN_6_DIGIT, null);
      await assert.rejects(context.pdfToolsProvider.extractText("tibu-file:test"), { name: "CollectError", messageKey: "error.pdf" });
      return true;
    }
  });
  assert.equal(JSON.parse(await runtime.initialize(data())).ok, true);
  const result = JSON.parse(await runtime.run("collect"));
  assert.equal(result.ok, true);
  assert.equal(result.value, true);
  assert.deepEqual(result.snapshot.settings, { checkpoint: "saved" });
  assert.deepEqual(calls, [
    { method: "internet.get", arguments: ["https://example.test", null] },
    { method: "internet.post", arguments: ["https://example.test", "payload", "text/plain", null] },
    { method: "internet.downloadFile", arguments: ["https://example.test", null, null] },
    { method: "internet.downloadFile", arguments: ["https://example.test", null, "application/pdf", "payload", "text/plain"] },
    { method: "counterparty.find", arguments: ["siret", "00123"] },
    { method: "counterparty.find", arguments: ["numeric", 42.5] },
    { method: "otp.getCode", arguments: ["EMAIL", null, "\\d{6}", null] },
    { method: "pdf.extractText", arguments: ["tibu-file:test"] }
  ]);
});

test("stop is delivered once and runtime instances remain independent", async () => {
  let requested = false;
  let stops = 0;
  const runtime = createCollectorRuntime({ call: async () => '{"ok":true,"value":null}', shouldStop: () => requested });
  runtime.load({
    initialize(context) { this.context = context; },
    async collect() {
      await this.context.internetProvider.get("https://example.test");
      return false;
    },
    stop() { stops += 1; }
  });
  await runtime.initialize(data());
  requested = true;
  await runtime.run("collect");
  await runtime.run("collect");
  assert.equal(stops, 1);
  const independent = createCollectorRuntime({ call: async () => '', shouldStop: () => false });
  independent.load({ initialize() {}, collect() { return true; } });
  await independent.initialize(data());
  assert.equal(JSON.parse(await independent.run("collect")).value, true);
});

test("lifecycle enforces results and serializes collector failures", async () => {
  const runtime = createCollectorRuntime({ call: async () => '', shouldStop: () => false });
  const collector = { initialize() {}, collect() { throw new AccessDeny("error.login", "Example"); } };
  runtime.load(collector);
  await runtime.initialize(data());
  assert.deepEqual(JSON.parse(await runtime.run("validate")).value, []);
  const rejected = JSON.parse(await runtime.run("collect"));
  assert.equal(rejected.error.name, "AccessDeny");
  assert.deepEqual(rejected.error.messageArguments, ["Example"]);
  assert.equal("snapshot" in rejected, false);
  collector.collect = () => undefined;
  assert.equal(JSON.parse(await runtime.run("collect")).error.name, "TypeError");
  collector.collect = () => true;
  collector.getAccounts = async () => [];
  assert.match(JSON.parse(await runtime.run("collect")).error.message, /synchronous/);
});


test("error diagnostics preserve stacks and causes without looping on cyclic causes", async () => {
  const runtime = createCollectorRuntime({ call: async () => '', shouldStop: () => false });
  const failure = new Error("Document download failed");
  failure.stack = "Error: Document download failed\n    at downloadDocument (main.js:12:3)";
  const cause = new Error("Connection reset");
  cause.stack = "Error: Connection reset\n    at request (main.js:8:3)";
  failure.cause = cause;
  runtime.load({ initialize() {}, collect() { throw failure; } });
  await runtime.initialize(data());
  const result = JSON.parse(await runtime.run("collect"));
  assert.equal(result.ok, false);
  assert.equal(result.error.stack, failure.stack);
  assert.equal(result.error.cause.message, cause.message);
  assert.equal(result.error.cause.stack, cause.stack);
  assert.equal(result.error.cause.cause, null);

  cause.cause = failure;
  const cyclic = JSON.parse(await runtime.run("collect"));
  let detail = cyclic.error;
  for (let depth = 0; depth < 8; depth += 1) {
    assert.ok(detail.cause);
    detail = detail.cause;
  }
  assert.equal(detail.cause, null);
});
