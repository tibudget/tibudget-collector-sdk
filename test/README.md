# Regression tests

Run `npm run build && npm test` to check source modules and the generated standalone
artifact under Node. `dom.test.js` also executes the standalone script in QuickJS
WebAssembly, using the bundled LinkeDOM parser and real DOM elements. This does not
replace validation in the mobile application's native engine and bridge. Other unit
tests use small fixtures for the `textContent` and `querySelectorAll` contracts.

## Coverage

`parity.test.js` checks the same expected results against module exports and the
standalone artifact in a Node VM. Parsed objects are compared as JSON data across
VM realms.

- All 34 amount parsing fixtures, with locale hints, currency detection, missing
  values, invalid values and default-value overloads.
- Integer extraction, mixed text, signed 32-bit limits and default-value overloads.
- HTML entity cleanup, whitespace handling, truncation and name masking.
- Next.js data extraction, preserving channels and chunk order, escaped keys,
  every chunk boundary, nested arrays, comments and quoted calls.
- Rejection of malformed Next.js data and separation of channel contents.
- Complete Next.js fixture results: 41 chunks, 11 invoices and 4 lines.

`utils.test.js` and `nextjs-utils.test.js` provide additional boundary cases,
including token masking, label normalization and invalid truncation limits.

## Fixtures

`fixtures/amount-parser-cases.json` contains HTML inputs, element text content,
locale tags and expected `{ amount, currencyCode }` results.

`fixtures/nextjs-01.html` contains a synthetic page fixture with no live account data or authentication tokens.
`fixtures/nextjs-01-reference.json` stores its script contents, ordered channel
chunks and expected invoice and line arrays. Keep these files consistent when
updating the fixture. Dates remain JSON strings. Application-specific conversion
is performed by callers with ordinary array mapping.

All fixtures are local and deterministic. Running these tests requires no network
access, separate project checkout or additional runtime.

## Bundled DOM verification

`dom.test.js` checks module and standalone DOM parsing, CSS selectors, decoded entity
text, isolation between documents and lack of script execution. All 34 amount fixtures
and the complete synthetic Flight page are parsed with real DOM elements. The same
scenarios run in QuickJS WebAssembly without Node or browser globals. QuickJS tooling
is a development dependency only and is not included in the distributed artifact.
