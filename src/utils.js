import { DOMParser } from "./dom.js";
import { CollectError } from "./errors.js";

/** Portable collector helpers, implemented as static methods without an instance. */
export class CollectorUtils {
  /**
   * Parses HTML into an isolated DOM document with CSS selectors and textContent.
   * Parsing does not execute scripts, load resources or install browser globals.
   * @param {string} html HTML response body or fragment.
   * @returns {Document} Parsed document.
   * @example
   * const document = CollectorUtils.parseHTML(response.body);
   * const title = CollectorUtils.elementToText(document.querySelector("h1"));
   */
  static parseHTML(html) {
    if (typeof html !== "string") {
      throw new TypeError("parseHTML: html must be a string");
    }
    return new DOMParser().parseFromString(html, "text/html");
  }

  /**
   * Creates a secure random version 4 UUID.
   * Available during collector execution; always await the result.
   * @returns {Promise<string>} Fresh UUID string.
   * @throws {Error} If execution services are unavailable or UUID creation fails.
   * @example
   * const id = await CollectorUtils.randomUUID();
   */
  static async randomUUID() {
    return this.callRuntimeOperation("runtime.randomUUID", []);
  }

  /**
   * Returns the first valid instant on a local date in the requested time zone.
   * Accounts for timezone changes, including dates whose first valid time is after midnight.
   * Available during collector execution; always await the result.
   * @param {string} date ISO local date in YYYY-MM-DD format.
   * @param {string} timeZoneId IANA time zone, for example "Europe/Paris".
   * @returns {Promise<number>} Start of the date as epoch milliseconds.
   * @throws {Error} If the date or time zone is invalid, or execution services are unavailable.
   * @example
   * const timestamp = await CollectorUtils.startOfDay("2026-01-15", "Europe/Paris");
   */
  static async startOfDay(date, timeZoneId) {
    return this.callRuntimeOperation("runtime.startOfDay", [date, timeZoneId]);
  }

  /**
   * Waits without blocking collector execution. The wait can be cancelled when stopping.
   * Available during collector execution; always await the result.
   * @param {number} milliseconds Integer delay between 0 and 60000 inclusive.
   * @returns {Promise<null>} Resolves when the delay completes.
   * @throws {Error} If the delay is invalid, cancelled or execution services are unavailable.
   * @example
   * await CollectorUtils.sleep(1000);
   */
  static async sleep(milliseconds) {
    return this.callRuntimeOperation("runtime.sleep", [milliseconds]);
  }

  /**
   * Dispatches an execution service. Each runtime supplies its own implementation.
   * @private
   * @param {string} method Operation name.
   * @param {Array<*>} args Positional arguments.
   * @returns {Promise<*>} Operation result.
   */
  static async callRuntimeOperation(method, args) {
    throw new Error("CollectorUtils execution services are unavailable outside a collector runtime");
  }

  /**
   * Masks each whitespace-separated name token while preserving hyphens and apostrophes.
   * Composes accents and trims surrounding control characters and spaces.
   * @param {?string} name Name to mask; absent or blank input is returned unchanged.
   * @returns {?string} Masked name, for example "J.-P. D.".
   */
  static maskName(name) {
    if (name == null || /^[\u0000-\u0020]*$/.test(name)) {
      return name;
    }
    const normalized = name.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "").normalize("NFC");
    return normalized.split(/[ \t\n\x0b\f\r]+/).map(part => CollectorUtils.maskToken(part)).join(" ");
  }

  /**
   * Replaces a token with its uppercase initial and a dot.
   * Hyphens take priority over straight apostrophes as separators. Separated one-letter
   * parts keep their initial without a dot; trailing empty parts are discarded.
   * @param {?string} token Token to mask; absent or blank input is returned unchanged.
   * @returns {?string} Masked token, for example "J.-P." or "O'N.".
   */
  static maskToken(token) {
    if (token == null || /^[\u0000-\u0020]*$/.test(token)) {
      return token;
    }
    const separator = token.includes("-") ? "-" : token.includes("'") ? "'" : null;
    const parts = separator == null ? [token] : token.split(separator);
    if (separator != null) {
      while (parts.length > 0 && parts[parts.length - 1] === "") {
        parts.pop();
      }
    }
    return parts.map(part => {
      if (/^[\u0000-\u0020]*$/.test(part)) {
        return separator == null ? part : "";
      }
      const initial = part.charAt(0);
      const uppercase = initial.toUpperCase();
      // Keep initials to one UTF-16 code unit even when case conversion expands them.
      const letter = uppercase.length === 1 ? uppercase : initial;
      return letter + (separator == null || part.length > 1 ? "." : "");
    }).join(separator ?? "");
  }

  /**
   * Cleans a transaction or item label and uppercases its first character.
   * Composes accents, replaces line breaks, tabs and non-breaking spaces, collapses
   * repeated spaces and trims surrounding characters U+0000–U+0020.
   * @param {?string} input Label to clean; absent input is returned as null.
   * @returns {?string} Cleaned label.
   */
  static normalizeLabel(input) {
    if (input == null) {
      return null;
    }
    const text = input.normalize("NFC")
      .replace(/[\r\n\t]+/g, " ")
      .replace(/[\u00a0\u202f]/g, " ")
      .replace(/[ \t\n\x0b\f\r]{2,}/g, " ")
      .replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "");
    return text.length === 0 ? text : text.charAt(0).toUpperCase() + text.slice(1);
  }

  /**
   * Reads an amount from a DOM element's cleaned textContent.
   * The last comma or dot is the decimal separator; spaces and apostrophes group digits.
   * An explicit currency code takes priority over symbols and the locale's region.
   * Locale is a language tag with a region (for example "fr-FR" or "en-CA").
   * Unknown currencies are returned as null. Currency data is bundled; Intl is not required.
   * @param {Element|null|undefined} element DOM element to read.
   * @param {string|null} [locale=null] Currency detection hint.
   * @param {{amount: number, currencyCode: ?string}|null} [defaultValue] Fallback for absent or invalid amounts.
   * @returns {{amount: number, currencyCode: ?string}|null} Parsed amount or supplied default.
   * @throws {CollectError} If the element is absent or invalid and no default was supplied.
   */
  static elementToAmount(element, locale = null, defaultValue) {
    const hasDefault = arguments.length > 2;
    if (element == null) {
      if (hasDefault) {
        return defaultValue;
      }
      throw new CollectError("elementToAmount: element is null");
    }
    const text = CollectorUtils.elementToText(element).replace(/’/g, "'");
    const numeric = text.replace(/[^0-9,.'+-]/g, "");
    const decimalIndex = Math.max(numeric.lastIndexOf(","), numeric.lastIndexOf("."));
    const normalized = decimalIndex < 0 ? numeric.replace(/[^0-9+-]/g, "")
      : numeric.slice(0, decimalIndex).replace(/[^0-9+-]/g, "") + "."
        + numeric.slice(decimalIndex + 1).replace(/[^0-9]/g, "");
    const amount = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(normalized)
      ? Number(normalized) : NaN;
    if (!Number.isFinite(amount)) {
      if (hasDefault) {
        return defaultValue;
      }
      throw new CollectError("elementToAmount: element text is not a valid amount");
    }
    return { amount, currencyCode: CollectorUtils.detectAmountCurrency(text, locale) };
  }

  /**
   * Resolves explicit currency codes, common symbols and regional currency hints.
   * @private
   * @param {string} text Cleaned amount text.
   * @param {string|null} locale Language tag with an optional region.
   * @returns {?string} Detected currency code.
   */
  static detectAmountCurrency(text, locale) {
    const codes = "ADP AED AFA AFN ALL AMD ANG AOA ARS ATS AUD AWG AYM AZM AZN BAM BBD BDT BEF BGL BGN BHD BIF BMD BND BOB BOV BRL BSD BTN BWP BYB BYN BYR BZD CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CSD CUC CUP CVE CYP CZK DEM DJF DKK DOP DZD EEK EGP ERN ESP ETB EUR FIM FJD FKP FRF GBP GEL GHC GHS GIP GMD GNF GRD GTQ GWP GYD HKD HNL HRK HTG HUF IDR IEP ILS INR IQD IRR ISK ITL JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LTL LUF LVL LYD MAD MDL MGA MGF MKD MMK MNT MOP MRO MRU MTL MUR MVR MWK MXN MXV MYR MZM MZN NAD NGN NIO NLG NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PTE PYG QAR ROL RON RSD RUB RUR RWF SAR SBD SCR SDD SDG SEK SGD SHP SIT SKK SLE SLL SOS SRD SRG SSP STD STN SVC SYP SZL THB TJS TMM TMT TND TOP TPE TRL TRY TTD TWD TZS UAH UGX USD USN USS UYI UYU UZS VEB VED VEF VES VND VUV WST XAD XAF XAG XAU XBA XBB XBC XBD XCD XCG XDR XFO XFU XOF XPD XPF XPT XSU XTS XUA XXX YER YUM ZAR ZMK ZMW ZWD ZWG ZWL ZWN ZWR".split(" ");
    const explicit = /\b[A-Z]{3}\b/.exec(text);
    if (explicit != null && codes.includes(explicit[0])) {
      return explicit[0];
    }
    const regions = {"AD": "EUR", "AE": "AED", "AF": "AFN", "AG": "XCD", "AI": "XCD", "AL": "ALL", "AM": "AMD", "AO": "AOA", "AR": "ARS", "AS": "USD", "AT": "EUR", "AU": "AUD", "AW": "AWG", "AX": "EUR", "AZ": "AZN", "BA": "BAM", "BB": "BBD", "BD": "BDT", "BE": "EUR", "BF": "XOF", "BG": "EUR", "BH": "BHD", "BI": "BIF", "BJ": "XOF", "BL": "EUR", "BM": "BMD", "BN": "BND", "BO": "BOB", "BQ": "USD", "BR": "BRL", "BS": "BSD", "BT": "BTN", "BV": "NOK", "BW": "BWP", "BY": "BYN", "BZ": "BZD", "CA": "CAD", "CC": "AUD", "CD": "CDF", "CF": "XAF", "CG": "XAF", "CH": "CHF", "CI": "XOF", "CK": "NZD", "CL": "CLP", "CM": "XAF", "CN": "CNY", "CO": "COP", "CR": "CRC", "CU": "CUP", "CV": "CVE", "CW": "XCG", "CX": "AUD", "CY": "EUR", "CZ": "CZK", "DE": "EUR", "DJ": "DJF", "DK": "DKK", "DM": "XCD", "DO": "DOP", "DZ": "DZD", "EC": "USD", "EE": "EUR", "EG": "EGP", "EH": "MAD", "ER": "ERN", "ES": "EUR", "ET": "ETB", "FI": "EUR", "FJ": "FJD", "FK": "FKP", "FM": "USD", "FO": "DKK", "FR": "EUR", "GA": "XAF", "GB": "GBP", "GD": "XCD", "GE": "GEL", "GF": "EUR", "GG": "GBP", "GH": "GHS", "GI": "GIP", "GL": "DKK", "GM": "GMD", "GN": "GNF", "GP": "EUR", "GQ": "XAF", "GR": "EUR", "GS": "GBP", "GT": "GTQ", "GU": "USD", "GW": "XOF", "GY": "GYD", "HK": "HKD", "HM": "AUD", "HN": "HNL", "HR": "EUR", "HT": "HTG", "HU": "HUF", "ID": "IDR", "IE": "EUR", "IL": "ILS", "IM": "GBP", "IN": "INR", "IO": "USD", "IQ": "IQD", "IR": "IRR", "IS": "ISK", "IT": "EUR", "JE": "GBP", "JM": "JMD", "JO": "JOD", "JP": "JPY", "KE": "KES", "KG": "KGS", "KH": "KHR", "KI": "AUD", "KM": "KMF", "KN": "XCD", "KP": "KPW", "KR": "KRW", "KW": "KWD", "KY": "KYD", "KZ": "KZT", "LA": "LAK", "LB": "LBP", "LC": "XCD", "LI": "CHF", "LK": "LKR", "LR": "LRD", "LS": "LSL", "LT": "EUR", "LU": "EUR", "LV": "EUR", "LY": "LYD", "MA": "MAD", "MC": "EUR", "MD": "MDL", "ME": "EUR", "MF": "EUR", "MG": "MGA", "MH": "USD", "MK": "MKD", "ML": "XOF", "MM": "MMK", "MN": "MNT", "MO": "MOP", "MP": "USD", "MQ": "EUR", "MR": "MRU", "MS": "XCD", "MT": "EUR", "MU": "MUR", "MV": "MVR", "MW": "MWK", "MX": "MXN", "MY": "MYR", "MZ": "MZN", "NA": "NAD", "NC": "XPF", "NE": "XOF", "NF": "AUD", "NG": "NGN", "NI": "NIO", "NL": "EUR", "NO": "NOK", "NP": "NPR", "NR": "AUD", "NU": "NZD", "NZ": "NZD", "OM": "OMR", "PA": "PAB", "PE": "PEN", "PF": "XPF", "PG": "PGK", "PH": "PHP", "PK": "PKR", "PL": "PLN", "PM": "EUR", "PN": "NZD", "PR": "USD", "PS": "ILS", "PT": "EUR", "PW": "USD", "PY": "PYG", "QA": "QAR", "RE": "EUR", "RO": "RON", "RS": "RSD", "RU": "RUB", "RW": "RWF", "SA": "SAR", "SB": "SBD", "SC": "SCR", "SD": "SDG", "SE": "SEK", "SG": "SGD", "SH": "SHP", "SI": "EUR", "SJ": "NOK", "SK": "EUR", "SL": "SLE", "SM": "EUR", "SN": "XOF", "SO": "SOS", "SR": "SRD", "SS": "SSP", "ST": "STN", "SV": "SVC", "SX": "XCG", "SY": "SYP", "SZ": "SZL", "TC": "USD", "TD": "XAF", "TF": "EUR", "TG": "XOF", "TH": "THB", "TJ": "TJS", "TK": "NZD", "TL": "USD", "TM": "TMT", "TN": "TND", "TO": "TOP", "TR": "TRY", "TT": "TTD", "TV": "AUD", "TW": "TWD", "TZ": "TZS", "UA": "UAH", "UG": "UGX", "UM": "USD", "US": "USD", "UY": "UYU", "UZ": "UZS", "VA": "EUR", "VC": "XCD", "VE": "VES", "VG": "USD", "VI": "USD", "VN": "VND", "VU": "VUV", "WF": "XPF", "WS": "WST", "YE": "YER", "YT": "EUR", "ZA": "ZAR", "ZM": "ZMW", "ZW": "ZWG"};
    // Stop before extensions, whose subtags may look like region codes.
    const parts = typeof locale === "string" ? locale.replace(/_/g, "-").split("-").slice(1) : [];
    let region = null;
    for (const part of parts) {
      if (part.length === 1) {
        break;
      }
      if (/^[a-z]{2}$/i.test(part)) {
        region = part.toUpperCase();
        break;
      }
    }
    const localeCurrency = Object.prototype.hasOwnProperty.call(regions, region) ? regions[region] : null;
    const symbols = {
      "$": ["USD", "EUR", "CAD", "AUD", "NZD", "SGD", "HKD", "MXN"],
      "€": ["EUR"], "£": ["GBP"], "¥": ["JPY", "CNY"], "₹": ["INR"],
      "₩": ["KRW"], "₽": ["RUB"], "₺": ["TRY"], "₫": ["VND"]
    };
    for (const [symbol, candidates] of Object.entries(symbols)) {
      if (text.includes(symbol)) {
        return candidates.includes(localeCurrency) ? localeCurrency : candidates[0];
      }
    }
    return localeCurrency;
  }

  /**
   * Reads the first signed integer from an element's cleaned textContent.
   * Surrounding text is ignored; decimal and grouping separators end the match.
   * Values must be within the signed 32-bit range (-2147483648 to 2147483647).
   * @param {Element|null|undefined} element DOM element to read.
   * @param {number|null} [defaultValue] Returned for absent elements or invalid integers.
   * @returns {number|null} First integer, or the supplied default value.
   * @throws {CollectError} If the element is absent or invalid and no default was supplied.
   */
  static elementToInteger(element, defaultValue) {
    const hasDefault = arguments.length > 1;
    if (element == null && hasDefault) {
      return defaultValue;
    }
    const text = CollectorUtils.elementToText(element);
    const match = /[+-]?[0-9]+/.exec(text);
    if (match == null) {
      if (hasDefault) {
        return defaultValue;
      }
      throw new CollectError("elementToInteger: no integer found in element text");
    }
    const value = Number(match[0]);
    if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) {
      if (hasDefault) {
        return defaultValue;
      }
      throw new CollectError("elementToInteger: element text is not a valid integer");
    }
    return value === 0 ? 0 : value;
  }

  /**
   * Reads a DOM element's textContent and cleans residual markup and named entities.
   * Replaces non-breaking spaces and collapses spaces, tabs and line breaks.
   * Trims leading/trailing characters U+0000–U+0020; other Unicode spaces are preserved.
   * @param {Element|null|undefined} element DOM element to read.
   * @param {string|null} [defaultValue] Returned for an absent element when supplied.
   * @returns {string|null} Cleaned text, or the supplied default value.
   * @throws {CollectError} If the element is absent and no default was supplied.
   */
  static elementToText(element, defaultValue) {
    if (element == null) {
      if (arguments.length > 1) {
        return defaultValue;
      }
      throw new CollectError("elementToText: element is null");
    }
    return CollectorUtils.htmlToText(element.textContent, true);
  }

  /**
   * Removes markup, decodes common named entities and trims surrounding text.
   * Non-breaking spaces become ordinary spaces. Unknown and numeric entities remain unchanged.
   * This is a lightweight text cleanup, not an HTML parser or sanitizer.
   * @param {string|null|undefined} content HTML or plain text; absent values produce an empty string.
   * @param {boolean} [normalizeWhitespace=false] Collapse spaces, tabs and line breaks.
   * @returns {string} Cleaned text.
   */
  static htmlToText(content, normalizeWhitespace = false) {
    if (content == null || content === "") {
      return "";
    }
    let text = content.replace(/<[^>]*>/g, " ");
    // Entity replacement is sequential; keep the decoding order stable.
    const entities = {"&baht;": "฿", "&tugrik;": "₮", "&apos;": "'", "&reg;": "®", "&times;": "×", "&divide;": "÷", "&won;": "₩", "&kip;": "₭", "&pound;": "£", "&rupee;": "₹", "&lira;": "₤", "&euro;": "€", "&peso;": "₱", "&cent;": "¢", "&amp;": "&", "&gt;": ">", "&iexcl;": "¡", "&lt;": "<", "&tenge;": "₸", "&quot;": "\"", "&trade;": "™", "&yen;": "¥", "&nbsp;": " ", "&dollar;": "$", "&franc;": "₣", "&riel;": "៛", "&copy;": "©"};
    for (const [entity, value] of Object.entries(entities)) {
      text = text.split(entity).join(value);
    }
    text = text.replace(/[\u00a0\u202f]/g, " ")
      .replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "");
    if (normalizeWhitespace) {
      text = text.replace(/[ \t\n\x0b\f\r]+/g, " ");
    }
    return text;
  }

  /**
   * Shortens text to maxLength UTF-16 code units, including the trailing "...".
   * @param {string|null|undefined} text Input text; absent values produce an empty string.
   * @param {number} maxLength Non-negative integer; at least 3 when truncation is needed.
   * @param {boolean} [allowWordCut=false] Prefer the last space within the retained prefix.
   * @returns {string} Original text or truncated text ending in "...".
   * @throws {RangeError} If maxLength is invalid or cannot fit the truncation suffix.
   */
  static truncateString(text, maxLength, allowWordCut = false) {
    if (text == null) {
      return "";
    }
    if (!Number.isInteger(maxLength) || maxLength < 0) {
      throw new RangeError("truncateString: maxLength must be a non-negative integer");
    }
    if (text.length <= maxLength) {
      return text;
    }
    if (maxLength < 3) {
      throw new RangeError("truncateString: maxLength must be at least 3 to truncate text");
    }
    let truncated = text.slice(0, maxLength - 3);
    if (allowWordCut) {
      const lastSpaceIndex = truncated.lastIndexOf(" ");
      if (lastSpaceIndex > 0) {
        truncated = truncated.slice(0, lastSpaceIndex);
      }
    }
    return truncated + "...";
  }

  /**
   * Computes MD5 over UTF-8 text without Node.js, Web Crypto or TextEncoder.
   * Intended for compatibility identifiers, never password storage or authentication.
   * @param {string} text Text to hash, including the empty string.
   * @returns {string} Lowercase 32-character hexadecimal digest.
   */
  static md5(text) {
    const bytes = [];
    for (const character of text) {
      const code = character.codePointAt(0);
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
      } else if (code < 0x10000) {
        const value = code >= 0xd800 && code <= 0xdfff ? 0x3f : code;
        if (value === 0x3f) {
          bytes.push(value);
        } else {
          bytes.push(0xe0 | (value >> 12), 0x80 | ((value >> 6) & 63), 0x80 | (value & 63));
        }
      } else {
        bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
      }
    }
    const bitLength = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) {
      bytes.push(0);
    }
    for (let index = 0; index < 8; index += 1) {
      bytes.push(Math.floor(bitLength / 2 ** (8 * index)) & 255);
    }
    const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
    const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (let offset = 0; offset < bytes.length; offset += 64) {
      const words = [];
      for (let index = 0; index < 16; index += 1) {
        const position = offset + index * 4;
        words.push(bytes[position] | (bytes[position + 1] << 8) | (bytes[position + 2] << 16) | (bytes[position + 3] << 24));
      }
      let [a, b, c, d] = state;
      for (let index = 0; index < 64; index += 1) {
        const round = Math.floor(index / 16);
        const mixed = round === 0 ? (b & c) | (~b & d)
          : round === 1 ? (d & b) | (~d & c)
          : round === 2 ? b ^ c ^ d : c ^ (b | ~d);
        const position = round === 0 ? index : round === 1 ? (5 * index + 1) % 16
          : round === 2 ? (3 * index + 5) % 16 : (7 * index) % 16;
        const value = (a + mixed + Math.floor(Math.abs(Math.sin(index + 1)) * 2 ** 32) + words[position]) | 0;
        const shift = shifts[round * 4 + index % 4];
        [a, b, c, d] = [d, (b + ((value << shift) | (value >>> (32 - shift)))) | 0, b, c];
      }
      for (const [index, value] of [a, b, c, d].entries()) {
        state[index] = (state[index] + value) | 0;
      }
    }
    return state.flatMap(value => [0, 8, 16, 24].map(shift => ((value >>> shift) & 255).toString(16).padStart(2, "0"))).join("");
  }

  /**
   * Hashes a configuration identifier, returning null for absent or blank input.
   * Non-breaking spaces are treated as identifier characters.
   * @param {?string} value Configuration identifier.
   * @returns {?string} MD5 digest, or null for absent/blank input.
   */
  static hash(value) {
    return value == null || /^[\u0009-\u000d\u001c-\u0020\u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]*$/.test(value) ? null : CollectorUtils.md5(value);
  }

  /**
   * Creates a version 3 UUID from UTF-8 text, without a namespace prefix.
   * @param {string} text Stable identity text.
   * @returns {string} Version 3 UUID.
   */
  static nameUUIDFromString(text) {
    const characters = CollectorUtils.md5(text).split("");
    characters[12] = "3";
    characters[16] = ((parseInt(characters[16], 16) & 3) | 8).toString(16);
    const hex = characters.join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  /**
   * Masks an email domain exactly as CollectorUtils.maskEmail does.
   * @param {?string} email Login to display.
   * @returns {?string} Local part followed by @***.**, or unchanged input when invalid.
   */
  static maskEmail(email) {
    const at = email?.indexOf("@") ?? -1;
    return at > 0 && at < email.length - 1 ? `${email.slice(0, at)}@***.**` : email;
  }

  /**
   * Encodes form fields as UTF-8 application/x-www-form-urlencoded data.
   * @param {Object<string,*>} fields Form values; null values become empty strings.
   * @returns {string} Request body.
   */
  static encodeForm(fields) {
    const encode = value => encodeURIComponent(String(value ?? ""))
      .replace(/[!'()~]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
      .replace(/%20/g, "+");
    return Object.entries(fields).map(([key, value]) => `${encode(key)}=${encode(value)}`).join("&");
  }
}
