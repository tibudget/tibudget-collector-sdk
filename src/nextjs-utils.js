/**
 * Reads inline Next.js Flight JSON payloads without executing script content.
 * Preserves channel and chunk order. References and binary frames are not resolved.
 * Supports direct self.__next_f.push calls with JSON arguments, not arbitrary expressions.
 */
export class NextJSUtils {
  /**
   * Extracts script payloads grouped by channel, in insertion order.
   * Bootstrap calls without a payload are ignored. Malformed calls raise SyntaxError.
   * @param {Document|null|undefined} document DOM document containing script elements.
   * @returns {Map<number, string[]>} Decoded chunks by channel.
   */
  static extractNextFlightPushes(document) {
    const result = new Map();
    if (document == null) {
      return result;
    }
    const push = /self\s*\.\s*__next_f\s*\.\s*push\s*\(/y;
    for (const script of document.querySelectorAll("script")) {
      const source = script.textContent ?? "";
      for (let cursor = 0; cursor < source.length;) {
        const character = source[cursor];
        if (character === '"' || character === "'" || character === "`") {
          cursor = NextJSUtils.stringEnd(source, cursor) + 1;
        } else if (source.startsWith("//", cursor)) {
          const newline = source.indexOf("\n", cursor + 2);
          cursor = newline < 0 ? source.length : newline + 1;
        } else if (source.startsWith("/*", cursor)) {
          const end = source.indexOf("*/", cursor + 2);
          cursor = end < 0 ? source.length : end + 2;
        } else {
          push.lastIndex = cursor;
          const call = (cursor === 0 || !/[\p{ID_Continue}$\u200c\u200d]/u.test(source[cursor - 1]))
            ? push.exec(source) : null;
          if (call == null) {
            cursor += 1;
            continue;
          }
          const start = NextJSUtils.skipWhitespace(source, push.lastIndex);
          if (source[start] !== "[") {
            throw new SyntaxError("Next.js Flight push must have a JSON array argument");
          }
          const end = NextJSUtils.arrayEnd(source, start);
          const close = NextJSUtils.skipWhitespace(source, end + 1);
          if (source[close] !== ")") {
            throw new SyntaxError("Invalid Next.js Flight push ending");
          }
          const args = NextJSUtils.parseJSON(source.slice(start, end + 1));
          const channel = args[0];
          if (!Number.isInteger(channel) || channel < -2147483648 || channel > 2147483647) {
            throw new SyntaxError("Next.js Flight channel must be an integer");
          }
          if (args.length > 1) {
            const chunk = typeof args[1] === "string" ? args[1] : JSON.stringify(args[1]);
            if (!result.has(channel)) {
              result.set(channel, []);
            }
            result.get(channel).push(chunk);
          }
          cursor = close + 1;
        }
      }
    }
    return result;
  }

  /**
   * Finds the first inline JSON array assigned to an exact property name.
   * Joins chunks within each channel, allowing keys and escapes to span pushes.
   * Returns ordinary JSON values. An absent key returns []; malformed data raises SyntaxError.
   * @param {Map<number, string[]>|null|undefined} pushes Chunks grouped by channel.
   * @param {string} key Exact property name.
   * @returns {Array<*>} Parsed array.
   */
  static extractListByKey(pushes, key) {
    if (typeof key !== "string") {
      throw new TypeError("Next.js array key must be a string");
    }
    if (pushes == null) {
      return [];
    }
    for (const chunks of pushes.values()) {
      const source = chunks.join("");
      for (let cursor = 0; cursor < source.length;) {
        if (source[cursor] !== '"') {
          cursor += 1;
          continue;
        }
        const end = NextJSUtils.stringEnd(source, cursor);
        const colon = NextJSUtils.skipWhitespace(source, end + 1);
        if (source[colon] === ":" && NextJSUtils.parseJSON(source.slice(cursor, end + 1)) === key) {
          const start = NextJSUtils.skipWhitespace(source, colon + 1);
          if (source[start] === "[") {
            const arrayEnd = NextJSUtils.arrayEnd(source, start);
            return NextJSUtils.parseJSON(source.slice(start, arrayEnd + 1));
          }
        }
        cursor = end + 1;
      }
    }
    return [];
  }

  /**
   * @private
   * @param {string} source Input.
   * @param {number} cursor Offset.
   * @returns {number} Next non-whitespace offset.
   */
  static skipWhitespace(source, cursor) {
    while (cursor < source.length && /\s/.test(source[cursor])) {
      cursor += 1;
    }
    return cursor;
  }

  /**
   * @private
   * @param {string} source Input.
   * @param {number} start Opening quote.
   * @returns {number} Closing quote.
   */
  static stringEnd(source, start) {
    const quote = source[start];
    for (let cursor = start + 1; cursor < source.length; cursor += 1) {
      if (source[cursor] === "\\") {
        cursor += 1;
      } else if (source[cursor] === quote) {
        return cursor;
      }
    }
    throw new SyntaxError("Unterminated string in Next.js data");
  }

  /**
   * @private
   * @param {string} source Input.
   * @param {number} start Opening bracket.
   * @returns {number} Closing bracket.
   */
  static arrayEnd(source, start) {
    let depth = 0;
    for (let cursor = start; cursor < source.length; cursor += 1) {
      if (source[cursor] === '"') {
        cursor = NextJSUtils.stringEnd(source, cursor);
      } else if (source[cursor] === "[") {
        depth += 1;
      } else if (source[cursor] === "]") {
        depth -= 1;
        if (depth === 0) {
          return cursor;
        }
      }
    }
    throw new SyntaxError("Unterminated array in Next.js data");
  }

  /**
   * @private
   * @param {string} source JSON input.
   * @returns {*} Parsed value.
   */
  static parseJSON(source) {
    try {
      return JSON.parse(source);
    } catch {
      // Engine error messages may include personal data from the payload.
      throw new SyntaxError("Invalid JSON in Next.js data");
    }
  }
}
