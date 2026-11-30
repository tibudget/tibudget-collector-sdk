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

Starting with SDK 0.1.1, handle `pdf.createFile` with one standard base64 argument.
For the PDF-only 0.1.1 contract, validate the PDF header and 50 MiB limit.
For 0.1.2, accept generic bytes within that size limit, write a temporary file and
return a granted opaque reference. `pdf.extractText` continues to accept references
only. Delete unused created files on disposal; keep files decoded into returned DTOs
available to the importing host. Never expose a filesystem path as the capability.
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
Synchronize the application's bundled resource explicitly after building. Automatic
application dependency integration is not configured. Publish only when explicitly requested.

Generated API documentation starts at `docs/api/index.html`. 
Passing Node tests alone does not establish compatibility with a native host engine; test
the generated artifact in each supported engine before claiming compatibility.


## Publishing to npm

The `.github/workflows/publish.yml` workflow publishes stable versions when a `v*`
tag is pushed. The tag must exactly match `v` followed by the version in
`package.json` (for example, `v0.1.0`). Prerelease versions are rejected.
The workflow runs on a GitHub-hosted runner with Node.js 24 and npm 11, installs
locked dependencies, and publishes through npm Trusted Publishing (OIDC).
The existing `prepack` hook builds the artifact, checks syntax, runs all tests
(including QuickJS WebAssembly), and regenerates API documentation before upload.
These checks do not replace validation in the native mobile engine.

### One-time npm setup

If the package does not exist on npm yet, publish its first version locally with
`npm login` followed by `npm publish --access public`. Trusted Publishing is
configured in the existing package's settings; do not trigger the workflow for
that already published version.

In the npm package settings, add a GitHub Actions trusted publisher with:

- Organization or user: `tibudget`
- Repository: `tibudget-collector-sdk`
- Workflow filename: `publish.yml`
- Environment name: leave empty
- Allowed actions: enable direct publishing with `npm publish`, if shown

No npm token or GitHub secret is needed. Complete the first automated publication
within the activation window shown by npm; recreate an expired configuration.
See https://docs.npmjs.com/trusted-publishers/ for the current setup requirements.

### Release a new version

Commit all intended changes, then update the version and create its Git tag:

```sh
npm version patch
npm pack --dry-run
git push origin HEAD
git push origin v0.1.1
```

Replace `v0.1.1` with the tag created by `npm version`. Use `minor` or `major`
instead of `patch` when appropriate. Inspect the Publish to npm workflow run on
GitHub. A failed run can be rerun after correcting external configuration, as long
as that version has not already been published. Published versions cannot be reused.
This workflow does not create a GitHub Release.


### Generic temporary files (SDK 0.1.2)

`PDFToolsProvider.createFile(base64)` also accepts non-PDF bytes, including UTF-8 text
attachments. The host decodes standard base64 without a data URL prefix, enforces
50 MiB and returns an opaque reference to a temporary file. It does not infer or
convert a document format; the file DTO must declare the real MIME type. Only PDF
content can be passed to `extractText`. Unused created files are cleaned up on close;
returned attachments remain available for import. The 0.1.1 local archive remains
unchanged for PDF-only consumers. SDK 0.1.2 is built locally and not published.
