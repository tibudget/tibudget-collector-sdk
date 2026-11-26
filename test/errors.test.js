import assert from "node:assert/strict";
import test from "node:test";
import { AccessDeny, CollectError, ConnectionFailure, ParameterError, TemporaryUnavailable } from "../src/index.js";

test("collector failures preserve the existing bridge error envelope", () => {
  for (const Failure of [AccessDeny, CollectError, ConnectionFailure, TemporaryUnavailable]) {
    const failure = new Failure("error.service", "Example");
    assert.ok(failure instanceof Error);
    assert.equal(failure.name, Failure.name);
    assert.equal(failure.message, "error.service");
    assert.deepEqual(JSON.parse(JSON.stringify(failure)), {
      name: Failure.name,
      messageKey: "error.service",
      messageArguments: ["Example"]
    });
  }
});

test("configuration failures retain the field and formatting arguments", () => {
  const invalidLogin = new ParameterError("login", "form.error.login", "Example");
  assert.equal(invalidLogin.name, "ParameterError");
  assert.equal(invalidLogin.fieldName, "login");
  assert.equal(invalidLogin.messageKey, "form.error.login");
  assert.deepEqual(invalidLogin.messageArguments, ["Example"]);
});
