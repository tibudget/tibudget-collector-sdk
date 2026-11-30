# Tibu Collector SDK

JavaScript SDK for collectors running in the Tibu mobile application, developed by
[tibudget.com](https://tibudget.com). The generated `dist/tibu-collector-sdk.js` script
is intended to be embedded in Tibu; compatible simulators can also use it to develop
and test collectors.

Plain ECMAScript modules and JSDoc; no TypeScript compilation. LinkeDOM is included
for DOM parsing, so collectors and applications do not need to integrate a second library.

The npm package is named `@tibudget/collector-sdk`. It provides the lifecycle, services
and utilities used to write Tibu collectors.
Import SDK classes from the `tibu` module supplied by the application or simulator:

```javascript
import { CollectorUtils, NextJSUtils, CollectError } from "tibu";
```

Start with the collector example below, then use the provider and utility sections
as needed. Generated API documentation starts at [docs/api/index.html](docs/api/index.html).
AI agents developing collectors should follow the [agent guide](docs/collector-agent-guide.md).
Application and simulator developers can use the separate
[integration guide](docs/host-integration.md).

## Release

Use `npm run release` to choose a version interactively, or
`npm run release -- 0.1.2` to supply it directly. The command verifies and packages
the SDK, then pushes the release commit and tag. GitHub Actions publishes to npm.
See [SDK releases](docs/releasing.md) for prerequisites and recovery instructions.

## Collector lifecycle

### Entry point: understanding `export default`

The collector entry file is `main.js`. In JavaScript, a file loaded as a module can
export values for other modules to import. `export default` identifies the module's
single default exported value. For a collector, that value must be a class or an object
implementing `initialize(context)` and `collect()`.

```javascript
// main.js
export default class ExampleCollector {
  /**
   * Receives configuration and services before collection starts.
   */
  initialize(context) {
    this.configuration = context.configuration;
    this.internetProvider = context.internetProvider;
    this.settings = context.settings;
    this.accounts = context.previousAccounts;
    this.recurringPayments = context.previousRecurringPayments;
    this.transactions = [];
  }

  /**
   * Performs collection; this minimal example finishes without importing any data.
   */
  async collect() {
    return true;
  }
}
```

`ExampleCollector` is an author-chosen class name, not a name imposed by the SDK.
The application or simulator loads it through the default export, conceptually using:

```javascript
import Collector from "./main.js";
```

Here `Collector` is the importing module's local name for that exported value.
`export default` does not call the class or make that line execute first. JavaScript
loads and evaluates the module and its dependencies, including any top-level code.
The application then retrieves the default export and, when it is a class, creates an instance
with `new Collector()` without arguments. Exporting an object skips this construction step.
Keep collection work inside lifecycle methods rather than top-level code or the constructor:
the services are supplied later through `initialize(context)`.

The application or simulator creates your collector, supplies its context through
`initialize(context)`, and calls `validate()` or `collect()` when needed. Put network
calls and data collection inside lifecycle methods. Importing the collector does not
start collection. Returning `false` from `collect()` indicates that another run is
needed; it does not start another run automatically.

### Lifecycle results

A collector default-exports a class constructed without arguments, or an object.
`initialize(context)` and `collect()` are required and may be asynchronous.
`validate()` is optional and defaults to an empty array. `collect()` must return a boolean:
true means finished, false means another run is needed. Optional `initConnection(uri)`
returns the configuration title. Optional `stop()` is delivered at most once.

Expose collected data through synchronous getters or the corresponding properties:

| Getter | Property | Default |
| --- | --- | --- |
| getAccounts | accounts | [] |
| getRecurringPayments | recurringPayments | [] |
| getTransactions | transactions | [] |
| getSettings | settings | Initialization settings |
| getConfigurationName | configurationName | null |
| getConfigurationIdHash | configurationIdHash | null |
| getProgress | progress | 0 |
| getOpenIdJSONConfiguration | openIdJSONConfiguration | null |
| getDatadomeClientId | datadomeClientId | null |

Nullish results use the defaults above. Use progress values between 0 and 100.
Dates use epoch milliseconds, enum values use exact API names, and settings values are strings.
Downloaded file references are valid only during the current execution. Do not persist
them in settings or interpret them as filesystem paths.

## Errors

Exports: `CollectError`, `AccessDeny`, `ConnectionFailure`, `TemporaryUnavailable`,
`ParameterError`. All take `(messageKey, ...messageArguments)`, except ParameterError,
which takes `(fieldName, messageKey, ...messageArguments)`.

## Context and services

`initialize(context)` receives your configuration, persisted settings, previous accounts
and previous recurring payments. Keep settings values as strings and preserve existing
account UUIDs and user choices when updating accounts. Full data schemas are defined
by `tibudget-api`.

Use the services supplied in the context for external operations:

| Context property | Usage |
| --- | --- |
| `internetProvider` | `get`, `post` and `downloadFile` for HTTP requests. |
| `counterpartyProvider` | `find(key, value)` to look up a counterparty UUID. |
| `otpProvider` | `getCode(channel, keyword, pattern, prompt)` to request an authentication code. |
| `pdfToolsProvider` | `createFile(base64)` to create a temporary PDF reference (SDK 0.1.1 and supporting host), then `extractText(reference)` to read it or a downloaded PDF. |
| `isStopRequested` | Synchronous function to check whether collection should stop. |
| `sdkVersion` | SDK version string available during this execution. |

Provider methods return promises. Await them and check HTTP response codes: HTTP errors
remain response data, while service failures reject the promise.

```javascript
const response = await this.internetProvider.get("https://example.test/accounts");
if (response.code !== 200) {
  throw new CollectError("error.accounts.unavailable");
}
```

### SDK version

Read `context.sdkVersion` in `initialize(context)` when you need the installed SDK
version, for example to include it in diagnostics.

## Collector utilities

`CollectorUtils.md5(text)` hashes UTF-8 text, `CollectorUtils.hash(text)` returns null
for absent or blank identifiers, and `CollectorUtils.nameUUIDFromString(text)` creates
a version 3 UUID from UTF-8 text without a namespace prefix.
`CollectorUtils.maskEmail(email)` masks the domain, and `CollectorUtils.encodeForm(fields)`
encodes form fields as application/x-www-form-urlencoded data.
Use the static class API:

```javascript
import { CollectorUtils } from "tibu";

const configurationIdHash = CollectorUtils.hash("example-login");
const digest = CollectorUtils.md5("example");
```

All utility methods are static: call them on `CollectorUtils` without creating an
instance. MD5 is intended for compatibility identifiers, not security.

### UUIDs, dates and delays

Use these asynchronous methods during collector execution. Always await the result:

```javascript
import { CollectorUtils } from "tibu";

const id = await CollectorUtils.randomUUID();
const timestamp = await CollectorUtils.startOfDay("2026-01-15", "Europe/Paris");
await CollectorUtils.sleep(1000);
```

| Method | Result |
| --- | --- |
| `randomUUID()` | Secure random version 4 UUID string. |
| `startOfDay(date, timeZoneId)` | Epoch milliseconds at the first valid time on the ISO local date in the IANA time zone. |
| `sleep(milliseconds)` | Cancellable delay from 0 to 60000 integer milliseconds; resolves to `null`. |

Invalid arguments, service failures and cancelled operations reject the promise.
`startOfDay` accounts for timezone changes; the first valid time may be after midnight.

### Parse HTML

Parse an HTTP response body with the bundled DOM parser:

```javascript
import { CollectorUtils } from "tibu";

const document = CollectorUtils.parseHTML(response.body);
const title = CollectorUtils.elementToText(document.querySelector("h1"));
const price = CollectorUtils.elementToAmount(document.querySelector(".price"), "fr-FR");
```

`CollectorUtils.parseHTML(html)` is synchronous and returns a new isolated `Document`.
CSS selectors, `textContent`, attributes and DOM traversal are available. Parsing does
not execute page scripts or load remote resources. No global `window` or `document`
is installed. LinkeDOM provides a DOM implementation for parsing; it does not provide
a browser's rendering or networking environment.

For existing DOM-style code, the `tibu` module also exports `DOMParser` and `parseHTML`.
`new DOMParser().parseFromString(html, "text/html")` returns a document;
`parseHTML(html)` returns a window-like object with a `.document` property.
Prefer `CollectorUtils.parseHTML` when developing new collectors.

### Text and element helpers

`CollectorUtils.elementToText(element[, defaultValue])` reads a DOM `Element` through
its `textContent` property. It removes residual markup, decodes common named entities,
replaces non-breaking spaces and collapses spaces, tabs and line breaks. Leading and
trailing characters U+0000–U+0020 are removed; other Unicode spaces are preserved.
An absent element raises `CollectError("elementToText: element is null")` unless a second
argument is supplied, in which case that default is returned (including `null`).

```javascript
const title = CollectorUtils.elementToText(document.querySelector("h1"));
const subtitle = CollectorUtils.elementToText(document.querySelector(".subtitle"), "");
```

`CollectorUtils.elementToInteger(element[, defaultValue])` extracts the first signed
integer from the element's cleaned `textContent`. Decimal and grouping separators end
the match: `"12.50"` yields `12`, and `"1,234"` yields `1`. The value must be between
-2147483648 and 2147483647. Missing elements, text without an integer and out-of-range
values raise `CollectError`, or return the default when a second argument is supplied.

```javascript
const count = CollectorUtils.elementToInteger(document.querySelector(".count"));
const optionalCount = CollectorUtils.elementToInteger(document.querySelector(".optional-count"), 0);
```

`CollectorUtils.elementToAmount(element[, locale[, defaultValue]])` returns an object
such as `{ amount: 1234.56, currencyCode: "EUR" }`. It reads the element's `textContent`
and accepts spaces or apostrophes between digit groups. The last comma or dot is the
decimal separator: `"1,234.56"` and `"1 234,56"` both yield `1234.56`, while `"1,234"`
yields `1.234`. Supply an element containing a single amount.

Currency detection prefers an explicit uppercase currency code, then a common symbol,
then the region in the optional locale tag (for example `"fr-FR"` or `"en-CA"`).
The locale also resolves ambiguous symbols: `$` defaults to USD, but yields CAD with
`"en-CA"`. Without a detected currency, `currencyCode` is `null`. Locale does not change
number separator rules. Currency lookup is bundled and does not require `Intl`.

Missing elements and invalid amounts raise `CollectError`. When a third argument is
supplied, it is returned instead, including when it is `null`. Amounts use standard
JavaScript numbers and their floating-point precision.

```javascript
const price = CollectorUtils.elementToAmount(document.querySelector(".price"), "fr-FR");
// For text "1 234,56 €": { amount: 1234.56, currencyCode: "EUR" }
const optionalPrice = CollectorUtils.elementToAmount(document.querySelector(".optional-price"), "fr-FR", null);
```

`CollectorUtils.htmlToText(htmlText[, normalizeWhitespace])` removes markup, decodes
common named entities, replaces non-breaking spaces and trims surrounding text.
Pass `true` as the second argument to also collapse spaces, tabs and line breaks;
otherwise internal whitespace is preserved. Missing input returns `""`. Unknown and
numeric entities remain unchanged. This helper performs lightweight text cleanup;
it is not a full HTML parser or sanitizer.

```javascript
CollectorUtils.htmlToText("<b>Hello</b> &amp; welcome", true); // "Hello & welcome"
```

`CollectorUtils.truncateString(text, maxLength[, allowWordCut])` shortens text and
appends `"..."`, keeping the total length within `maxLength`. Pass `true` as the third
argument to prefer the last space in the retained prefix. Missing text returns `""`;
text already within the limit is returned unchanged. Lengths use UTF-16 code units.
`maxLength` must be a non-negative integer and at least 3 when truncation is needed;
invalid limits raise `RangeError`.

```javascript
CollectorUtils.truncateString("hello world again", 12); // "hello wor..."
CollectorUtils.truncateString("hello world again", 12, true); // "hello..."
```

`CollectorUtils.maskName(name)` composes accents, trims the name and masks each
whitespace-separated token. `"jean-pierre dupont"` becomes `"J.-P. D."`.

`CollectorUtils.maskToken(token)` masks a single token while preserving hyphens or
straight apostrophes. `"jean-pierre"` becomes `"J.-P."` and `"O'Neil"` becomes `"O'N."`.
Separated one-letter parts keep their initial without a dot. If both separator types
occur, hyphens take priority. Trailing empty parts are discarded. Both masking methods
return absent or blank input unchanged.

`CollectorUtils.normalizeLabel(input)` composes accents, replaces line breaks, tabs and
non-breaking spaces, collapses repeated spaces, trims surrounding text and uppercases
the first character. The remaining case is preserved. For example, `"  épicerie du coin  "`
becomes `"Épicerie du coin"`. Absent input returns `null`; blank input returns `""`.

## Next.js data helpers

`NextJSUtils` provides static methods for reading inline Next.js Flight data from a
DOM document. Import it from `tibu` in a collector, alongside `CollectorUtils`.

```javascript
import { NextJSUtils } from "tibu";

const pushes = NextJSUtils.extractNextFlightPushes(document);
const rows = NextJSUtils.extractListByKey(pushes, "rows");
```

`extractNextFlightPushes(document)` reads script `textContent` and returns a
`Map<number, string[]>` of decoded chunks by channel, preserving insertion order.
Bootstrap pushes without a payload are ignored. Non-string JSON payloads become JSON
strings. A missing document returns an empty map.

`extractListByKey(pushes, key)` joins chunks within each channel and returns the first
JSON array assigned to that exact property name. Keys, escape sequences and nested
arrays may span chunks. The result contains ordinary JSON values; use `.map()` when
application-specific conversion is needed. Missing pushes or keys return `[]`.

These helpers read direct `self.__next_f.push(...)` calls with JSON arguments without
executing script content. Calls inside strings and comments are skipped. Malformed
calls or matching arrays raise `SyntaxError` with messages that omit payload contents.
Flight references, binary frames and arbitrary JavaScript expressions are not resolved.

## License

This SDK is licensed under the [MIT License](LICENSE). Bundled components retain
their own licenses; see [third-party notices](THIRD_PARTY_NOTICES.md).


### Generic temporary files (SDK 0.1.2)

`PDFToolsProvider.createFile(base64)` also accepts non-PDF bytes, including UTF-8 text
attachments. The host decodes standard base64 without a data URL prefix, enforces
50 MiB and returns an opaque reference to a temporary file. It does not infer or
convert a document format; the file DTO must declare the real MIME type. Only PDF
content can be passed to `extractText`. Unused created files are cleaned up on close;
returned attachments remain available for import. The 0.1.1 local archive remains
unchanged for PDF-only consumers. SDK 0.1.2 is built locally and not published.
