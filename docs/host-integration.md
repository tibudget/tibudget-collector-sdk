# Application and simulator integration

The generated `dist/tibu-collector-sdk.js` script is intended for the Tibu mobile
application, developed by [tibudget.com](https://tibudget.com). Compatible simulators
can embed the same script for collector development and testing.

This guide is for developers embedding the collector SDK in Tibu or a simulator.
The [collector guide](../README.md) documents the API used by collector authors.

## Host integration

```javascript
import { createCollectorRuntime } from "@tibudget/collector-sdk";

const runtime = createCollectorRuntime({
  call: request => platform.call(request),
  shouldStop: () => platform.shouldStop()
});
runtime.load(Collector);
const initialized = JSON.parse(await runtime.initialize({
  configuration: {}, settings: {}, previousAccounts: [], previousRecurringPayments: []
}));
if (!initialized.ok) {
  throw new Error(initialized.error.message);
}
const result = JSON.parse(await runtime.run("collect"));
```

Hosts supply the JSON provider transport and synchronous stop flag. Native code still owns
HTTP, permission checks, OTP, PDF processing, DTO decoding and file reference lifetime.
See the JSDoc `HostBindings` and provider contracts for arguments and response semantics.

`npm run build` produces `dist/tibu-collector-sdk.js`, a standalone script using the existing
Android globals `__tibuHostCall`, `__tibuShouldStop` and `__tibuRuntime`. It preserves the
`tibu` collector module contract. Hosts register the five error exports from `__tibuRuntime.errors` and utility exports
from `__tibuRuntime.utilities`, as Android does. Hosts should also expose
`SDK_VERSION` from `__tibuRuntime.SDK_VERSION` in the `tibu` module.

## Execution lifecycle

Create one runtime per execution and release application resources afterwards.
Serialize all calls into a runtime; do not enter the same engine context concurrently.

1. Load the collector entry module (`main.js`) and retrieve its default export.
2. Pass the exported class or object to `runtime.load`. Classes are constructed without arguments.
3. Call and await `runtime.initialize` with configuration, settings and previous results.
4. Call `runtime.run("validate")` when checking configuration. Missing validation returns `[]`.
5. Call `runtime.run("collect")` to collect data, or `runtime.run("initConnection", uri)` for a connection callback.
6. Decode the returned envelope. On success, validate and consume its snapshot.

`collect()` must return a boolean. `false` requests another application-driven run;
the runtime does not schedule retries. `initConnection()` must return a configuration
title. Result getters must be synchronous. Optional `stop()` is delivered at most once,
after provider calls or lifecycle completion. Cooperative stop cannot interrupt a
synchronous infinite loop; engine limits are an embedding responsibility.

## JSON transport

The host `call` binding accepts a serialized request:

```json
{"method":"internet.get","arguments":["https://example.test",null]}
```

Return a serialized success or failure envelope:

```json
{"ok":true,"value":null}
```

```json
{"ok":false,"error":{"name":"CollectError","message":"Request failed","messageKey":"error.request","fieldName":null,"messageArguments":[]}}
```

Transport failures may reject the promise. HTTP status errors remain provider response
data. The runtime reconstructs provider errors and serializes collector failures.
Successful lifecycle envelopes contain `ok`, `value` and `snapshot`; failed operations
contain `ok` and `error`, without a snapshot. Preserve positional arguments and nullable
values. See `src/contracts.js` for provider signatures and response fields.

The application owns HTTP dispatch, permissions including redirects, cookies, OTP,
PDF extraction, downloaded file capabilities and cleanup. Validate DTO fields, exact
enum names, epoch-millisecond dates and progress (0–100) before consuming results.
Settings contain strings. Full DTO schemas are defined by `tibudget-api`.

## Required runtime operations

Implement these operations through the same JSON transport as providers:

| Operation | Arguments | Result |
| --- | --- | --- |
| `runtime.randomUUID` | `[]` | Secure random version 4 UUID string. |
| `runtime.startOfDay` | `[ISO local date, IANA time zone]` | Epoch milliseconds at the first valid time on that date. |
| `runtime.sleep` | `[integer milliseconds, 0 to 60000]` | `null` after a nonblocking, cancellable delay. |

Use platform entropy, timezone data and delay facilities rather than assuming the
engine provides `crypto`, `Intl` or `setTimeout`. Runtime operations also deliver stop.
Downloads return opaque execution-scoped file references. Grant access only to files
created for that execution and release them afterwards.

## SDK exports and version

Register `CollectorUtils`, `NextJSUtils`, `DOMParser` and `parseHTML` from
`runtime.utilities`, all five error
constructors from `runtime.errors`, and `SDK_VERSION` from `runtime.SDK_VERSION` in
the collector's `tibu` module. Use the class from that specific runtime's `utilities`;
its asynchronous methods are bound to that execution's transport and stop handling.
Do not register the unbound `CollectorUtils` module export or share a bound class across
runtimes. Its pure helpers work without a runtime, but execution methods reject when
called on the unbound class. Individual utility functions are not exported.

Collector authors call `CollectorUtils.randomUUID()`, `startOfDay(date, timeZoneId)`
and `sleep(milliseconds)` and await their results. The transport operations above
remain required. `context.runtimeTools` is retained as a compatibility alias for
existing collectors; it uses the same bound methods.
The runtime also supplies the version as `context.sdkVersion` during initialization,
overriding any same-named initialization input.

The standalone script includes LinkeDOM's self-contained worker build. No separate
DOM script, Node module loader or browser globals are required. Collector authors can
use `CollectorUtils.parseHTML` to obtain a document, or the `DOMParser` and `parseHTML`
exports for DOM-style code. Do not install a second parser or global `window`/`document`.
The npm module entry uses the same pinned `linkedom/worker` dependency, installed
normally by npm. Keep `THIRD_PARTY_NOTICES.md` with redistributed artifacts; its full
text is also embedded in the standalone script. When updating LinkeDOM, review the
worker format, dependency license notices and engine compatibility tests.

## SDK development and artifacts

Runtime modules use plain ECMAScript and JSDoc. LinkeDOM is the DOM dependency; its
worker entry is embedded in the standalone artifact during the build. Build tooling
uses Node 20.6 or newer (`import.meta.resolve`).

```sh
npm install
npm run check
npm run build
npm test
npm run docs
npm pack --dry-run
```

`npm run build` synchronizes the version constant with `package.json` and creates the
standalone script. Before packaging, `prepack` runs the build, syntax checks, tests and
API documentation generation in that order. A failed step stops packaging.
Synchronize the application's bundled resource explicitly after building. Registry publication and automatic application dependency integration are
not configured. Keep the package private until publication is explicitly requested.

Generated API documentation starts at `docs/api/index.html`. 
Passing Node tests alone does not establish compatibility with a native host engine; test
the generated artifact in each supported engine before claiming compatibility.
