# Regression tests

Run `npm run build && npm test` to check source modules and the generated standalone
artifact under Node. These checks do not establish compatibility with a native host
engine or validate a DOM implementation: fixtures supply the `textContent` and
`querySelectorAll` contracts used by the utilities.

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
