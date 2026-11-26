# Development guidelines

- Write code, comments, and technical documentation in English.
- Keep runtime code in plain JavaScript with JSDoc contracts.
- Do not introduce Node.js or browser dependencies into portable runtime modules.
- Keep control-flow bodies on separate lines and prefer clear, focused functions.
- Document classes, exported functions, and non-obvious compatibility constraints.
- Preserve existing collector behavior when extracting functionality from Android.
- Use deterministic fixtures and fixed dates in tests.
- Test portable artifacts in the actual supported JavaScript engines before claiming compatibility.
- Keep the package private until publication is explicitly requested.
