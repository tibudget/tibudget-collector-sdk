import assert from "node:assert/strict";
import test from "node:test";
import { NextJSUtils } from "../src/index.js";

const document = (...scripts) => ({ querySelectorAll: selector => {
  assert.equal(selector, "script");
  return scripts.map(textContent => ({ textContent }));
} });
const push = (chunk, channel = 1) => `self.__next_f.push(${JSON.stringify([channel, chunk])});`;

test("Flight extraction preserves channels, Unicode, payloads and script order", () => {
  const chunks = NextJSUtils.extractNextFlightPushes(document(
    'self.__next_f.push([0]);' + push('é😀 ]) \\"\n'),
    'self . __next_f . push ( [2,{"value":[1,2]}] );' + push("second") + push(null, 3)
  ));
  assert.deepEqual([...chunks], [[1, ['é😀 ]) \\"\n', "second"]], [2, ['{"value":[1,2]}']], [3, ["null"]]]);
  assert.equal(NextJSUtils.extractNextFlightPushes(null).size, 0);
});

test("Flight extraction ignores quoted and commented calls", () => {
  const fake = push("fake");
  const source = JSON.stringify(fake) + "; '" + fake + "'; `" + fake + "`; // " + fake
    + "\n/* " + fake + " */" + push("real");
  assert.deepEqual([...NextJSUtils.extractNextFlightPushes(document(source))], [[1, ["real"]]]);
});

test("array lookup works at every chunk boundary including escaped keys and nested arrays", () => {
  const source = '0:{"text":"\\\"rows\\\":[0] and ])", "otherrows":[0], "r\\u006fws" : [{"text":"escaped \\\"quote\\\" ]", "nested":[[1],[2,3]]}]}';
  for (let index = 0; index <= source.length; index += 1) {
    const pushes = NextJSUtils.extractNextFlightPushes(document(push(source.slice(0, index)) + push(source.slice(index))));
    assert.deepEqual(NextJSUtils.extractListByKey(pushes, "rows"), [{ text: 'escaped "quote" ]', nested: [[1], [2, 3]] }]);
  }
  assert.deepEqual(NextJSUtils.extractListByKey(null, "rows"), []);
  assert.deepEqual(NextJSUtils.extractListByKey(new Map([[1, ['{"rows":[]}']]]), "rows"), []);
  assert.deepEqual(NextJSUtils.extractListByKey(new Map([[1, ['{"other":[]}']]]), "rows"), []);
});

test("malformed pushes and arrays fail without exposing payloads", () => {
  for (const source of [
    'self.__next_f.push([1,"unfinished', 'self.__next_f.push([1,"x"]',
    'self.__next_f.push([1,undefined])', 'self.__next_f.push(["1","x"])',
    'self.__next_f.push([1.5,"x"])', 'self.__next_f.push([2147483648,"x"])',
    'self.__next_f.push([1,"\\q"])', 'self.__next_f.push({})'
  ]) {
    assert.throws(() => NextJSUtils.extractNextFlightPushes(document(source)), SyntaxError);
  }
  for (const source of ['{"rows":[{', '{"rows":[{"private":"SECRET", "value":oops}]}']) {
    assert.throws(() => NextJSUtils.extractListByKey(new Map([[1, [source]]]), "rows"), error => {
      assert.equal(error.name, "SyntaxError");
      assert.equal(error.message.includes("SECRET"), false);
      return true;
    });
  }
  assert.throws(() => NextJSUtils.extractListByKey(new Map([[2, ['{"ro']], [1, ['ws":[1]}']]]), "rows"), SyntaxError);
});
