# Guide for AI agents developing collectors

This SDK targets collectors for the Tibu mobile application, developed by
[tibudget.com](https://tibudget.com). Compatible simulators support development and testing.

Use this guide when creating or updating a collector. Write plain JavaScript with
JSDoc contracts. Read the collector project's instructions, existing collectors and
[SDK README](../README.md) before editing. Use the SDK's public methods and preserve
existing collection behavior and stored identities.

## Import the collector API

Import the classes you need from `tibu`, the module provided during execution:

```javascript
import { CollectorUtils, NextJSUtils, CollectError, ParameterError } from "tibu";
```

Call utility methods on their classes; do not instantiate `CollectorUtils` or
`NextJSUtils`. Do not copy SDK implementations into the collector, import SDK source
paths, call private helpers, or create a collector runtime. Application integration
belongs in the [integration guide](host-integration.md).

## Prefer CollectorUtils

Before implementing a helper, check this table and the method's JSDoc in
[src/utils.js](../src/utils.js) or the generated [API documentation](api/CollectorUtils.html).
Use an existing SDK method whenever its behavior matches the required operation.

| Need | Preferred method | Important behavior |
| --- | --- | --- |
| Parse an HTML response | `parseHTML(html)` | Synchronous; returns an isolated `Document` with CSS selectors. |
| Read an element's text | `elementToText(element[, defaultValue])` | Cleans `textContent`; missing required elements raise `CollectError`. |
| Read an integer | `elementToInteger(element[, defaultValue])` | First signed integer, within signed 32-bit limits. |
| Read a monetary amount | `elementToAmount(element[, locale[, defaultValue]])` | Returns `{ amount, currencyCode }`; currency may be `null`. |
| Clean an HTML string | `htmlToText(text[, normalizeWhitespace])` | Removes markup and decodes common named entities; pass `true` to collapse whitespace. |
| Normalize a label | `normalizeLabel(text)` | Composes accents, cleans spacing and uppercases the first character. |
| Limit display text | `truncateString(text, maxLength[, allowWordCut])` | Includes `...` in the limit; `true` prefers a space in the retained prefix. |
| Mask a name or token | `maskName(text)`, `maskToken(text)` | Preserves supported name separators. |
| Mask an email domain | `maskEmail(email)` | Preserves the local part. |
| Hash a configuration identifier | `hash(text)` | Returns `null` for absent or blank identifiers. |
| Compute a compatibility digest | `md5(text)` | UTF-8 MD5; use for compatibility, never security. |
| Derive a stable UUID | `nameUUIDFromString(text)` | Deterministic version 3 UUID, without a namespace prefix. |
| Create a fresh UUID | `await randomUUID()` | Secure version 4 UUID; use only when a fresh identity is required. |
| Resolve a date in a time zone | `await startOfDay(date, timeZoneId)` | ISO local date plus IANA time zone; returns epoch milliseconds. |
| Wait between operations | `await sleep(milliseconds)` | Cancellable delay, integer from 0 to 60000. |
| Encode a form body | `encodeForm(fields)` | application/x-www-form-urlencoded; null field values become empty strings. |

### Required and optional values

Pass actual DOM elements from `querySelector`, not HTML strings, to `elementTo*`.
Use `CollectorUtils.parseHTML(response.body)` to create a document with the SDK's
bundled LinkeDOM parser. Do not install another DOM library or implement HTML parsing
with regular expressions. Use `htmlToText` when only string cleanup is needed.
Do not assume a global browser `document`; keep each parsed document local to its task.
Parsing does not execute page scripts or fetch resources.

```javascript
const document = CollectorUtils.parseHTML(response.body);
const title = CollectorUtils.elementToText(document.querySelector("h1"));
const optionalSubtitle = CollectorUtils.elementToText(document.querySelector(".subtitle"), "");
const count = CollectorUtils.elementToInteger(document.querySelector(".count"));
const optionalCount = CollectorUtils.elementToInteger(document.querySelector(".optional-count"), null);
const price = CollectorUtils.elementToAmount(document.querySelector(".price"), "fr-FR");
const optionalPrice = CollectorUtils.elementToAmount(document.querySelector(".optional-price"), "fr-FR", null);
```

Here `response` is the HTTP response returned by `internetProvider`. Omitting a default makes extraction
strict. A text default applies only when the element is absent; integer and amount
defaults also apply when parsing fails. Use defaults only for fields that are actually
optional. Do not silently turn a missing required price into zero or hide a changed
page structure behind empty values.

Integer extraction stops at decimal or grouping separators: `"12.50"` yields `12`.
For amounts, the last comma or dot is the decimal separator: `"1 234,56 €"` yields
`{ amount: 1234.56, currencyCode: "EUR" }`, while `"1,234"` yields `1.234`.
Select an element containing a single amount. The locale hints currency detection;
it does not change the numeric separator rules. Handle unknown currencies explicitly
rather than inventing a currency. Amounts use floating-point numbers.

`htmlToText` is lightweight cleanup, not a full HTML parser or sanitizer. Unknown and
numeric entities remain unchanged. Read the JSDoc before adding cleanup that could
change labels or identifiers. Truncation limits must be non-negative integers and at
least 3 when truncation is needed.

### Asynchronous utilities

Always await UUID creation, zoned date conversion and delays, and call them within
the collector lifecycle:

```javascript
const newId = await CollectorUtils.randomUUID();
const timestamp = await CollectorUtils.startOfDay("2026-01-15", "Europe/Paris");
await CollectorUtils.sleep(1000);
```

Use these methods instead of direct `crypto` calls, local-time `Date` calculations,
`setTimeout`, busy waiting or custom transport calls. Prefer them over the legacy
`context.runtimeTools` aliases. Service failures reject the promise; preserve those
errors unless you have a specific recovery strategy. Do not assume every date starts
at midnight: `startOfDay` accounts for timezone changes.

Preserve existing UUIDs and the collector's established identity scheme. For records
that need repeatable identities, derive them from stable source identifiers rather
than creating a fresh UUID on every collection.

## Implement the lifecycle

`main.js` default-exports a class constructed without arguments, or an object.
`initialize(context)` and `collect()` are required. The following is a lifecycle
skeleton, not a complete data importer:

```javascript
import { CollectorUtils } from "tibu";

export default class ExampleCollector {
  /** @param {Object} context Configuration, previous results and services. */
  initialize(context) {
    this.configuration = context.configuration;
    this.settings = context.settings;
    this.accounts = context.previousAccounts;
    this.recurringPayments = context.previousRecurringPayments;
    this.transactions = [];
    this.internetProvider = context.internetProvider;
    this.isStopRequested = context.isStopRequested;
    this.sdkVersion = context.sdkVersion;
  }

  /** @returns {Promise<boolean>} Whether collection has finished. */
  async collect() {
    if (this.isStopRequested()) {
      return false;
    }
    this.configurationIdHash = CollectorUtils.hash(this.configuration.login);
    // Add the source-specific requests and data mapping here.
    return true;
  }
}
```

Keep service calls inside lifecycle methods, not module-level code or constructors.
Optional `validate()` returns an array of validation messages; use the project's
existing message schema. `collect()` must return a boolean: `true` means finished,
`false` means another run is needed. It does not schedule another run automatically.
Optional `initConnection(uri)` returns a configuration title. Optional `stop()` should
release collector-owned resources. Check `isStopRequested()` in long processing loops.

Result getters must remain synchronous. Alternatively expose result properties such
as `accounts`, `recurringPayments`, `transactions`, `settings` and `progress` directly.
Use the project's existing DTO contracts; do not invent account or transaction fields.
Dates are epoch milliseconds, enum values use exact API names, progress is 0–100 and
settings values are strings. Preserve previous account UUIDs and user choices.

## Use the supplied services

Use `context.internetProvider` for `get`, `post` and `downloadFile`,
`counterpartyProvider.find` for counterparty lookup, `otpProvider.getCode` for
verification codes and `pdfToolsProvider.extractText` for downloaded PDFs.
SDK 0.1.1 also provides `await pdfToolsProvider.createFile(base64)` for APIs returning
inline PDFs. Pass standard base64 without a data URL prefix; the decoded PDF must
not exceed 50 MiB. The returned execution-scoped reference can be used with
`extractText` and as a file DTO's `file` value. Hosts clean up unused created files
and preserve returned attachments for import. A supporting host is required; do not
implement filesystem access or persist capabilities in a collector.
Read their signatures in [src/contracts.js](../src/contracts.js).

Await service calls and check HTTP response codes. An HTTP failure is response data;
a service failure rejects the promise. For forms, use `CollectorUtils.encodeForm`
and the appropriate content type. Downloaded file references are opaque and valid
only during the execution: do not persist them or interpret them as filesystem paths.
Do not introduce Node APIs, direct filesystem access, `fetch` or browser-only globals
unless the target environment explicitly supports the needed capability.

Use the project's translation keys with SDK error classes. Constructors are
`(messageKey, ...messageArguments)`, except
`ParameterError(fieldName, messageKey, ...messageArguments)`. Choose `AccessDeny`,
`ConnectionFailure`, `TemporaryUnavailable`, `ParameterError` or `CollectError`
according to the actual failure. Do not catch all failures and return a successful
empty collection. Do not add logging of credentials, tokens or full response payloads;
use masking helpers for approved display values and avoid logging sensitive values.

## Read Next.js data with NextJSUtils

Prefer the SDK's extraction helpers over regex-only parsers or script evaluation:

```javascript
const document = CollectorUtils.parseHTML(response.body);
const pushes = NextJSUtils.extractNextFlightPushes(document);
const invoices = NextJSUtils.extractListByKey(pushes, "invoices");
```

`document` is an already parsed DOM document. The first method returns a
`Map<number, string[]>`; the second returns ordinary JSON values from the first
matching array. It joins fragments within each channel and handles nested arrays,
quoted delimiters and escaped keys. Missing keys return `[]`; malformed data raises
`SyntaxError`. Validate required data at the collector level. Flight references,
binary frames and arbitrary script expressions are not resolved. Never evaluate
page scripts to extract data.

## Verify the collector

Use deterministic fixtures and fixed dates. Cover successful responses, required
and optional missing fields, malformed values, currency and timezone handling,
service failures, stop requests and repeated collection without identity changes.
Use the project's test harness and supported simulator or engine. Do not claim target
engine compatibility from Node tests alone. When testing asynchronous utility methods
outside collector execution, use the existing harness or mock the `tibu` module;
do not replace the SDK's execution binding with global mutable state.

Before finishing, confirm that the implementation uses available SDK helpers, obeys
the lifecycle and DTO contracts, preserves stored identities and has passed the
relevant checks. Report concrete validation results and any environment limitations.


### Generic temporary files (SDK 0.1.2)

`PDFToolsProvider.createFile(base64)` also accepts non-PDF bytes, including UTF-8 text
attachments. The host decodes standard base64 without a data URL prefix, enforces
50 MiB and returns an opaque reference to a temporary file. It does not infer or
convert a document format; the file DTO must declare the real MIME type. Only PDF
content can be passed to `extractText`. Unused created files are cleaned up on close;
returned attachments remain available for import. The 0.1.1 local archive remains
unchanged for PDF-only consumers. SDK 0.1.2 is built locally and not published.
