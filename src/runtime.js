import { DOMParser, parseHTML } from "./dom.js";
import { NextJSUtils } from "./nextjs-utils.js";
import { SDK_VERSION } from "./version.js";
import { CollectorUtils } from "./utils.js";
import { CollectError, AccessDeny, ConnectionFailure, TemporaryUnavailable, ParameterError } from "./errors.js";

/**
 * Creates an isolated collector runtime using only the supplied host bindings.
 * Create one instance per execution; discard it and release host resources afterwards.
 * No Node.js, browser, network or filesystem APIs are installed by this function.
 * @param {HostBindings} host Platform transport and synchronous stop flag.
 * @returns {CollectorRuntime} Runtime driven by the application.
 */
export function createCollectorRuntime(host) {
  let collector;
  let initialization;
  let stopDelivered = false;

  const errors = { CollectError, AccessDeny, ConnectionFailure, TemporaryUnavailable, ParameterError };

  /**
   * Preserves translated failure details across the JSON boundary.
   * @param {*} error Thrown value.
   * @param {number} depth Number of parent causes already described.
   * @returns {Object} Serializable error descriptor.
   */
  function describeError(error, depth = 0) {
    return {
      name: error?.name ?? "Error",
      message: error?.message ?? String(error),
      messageKey: error?.messageKey ?? error?.message ?? String(error),
      fieldName: error?.fieldName ?? null,
      messageArguments: error?.messageArguments ?? [],
      stack: typeof error?.stack === "string" ? error.stack : null,
      // Limit causes so cyclic error chains can still cross the JSON boundary.
      cause: error?.cause != null && depth < 8 ? describeError(error.cause, depth + 1) : null
    };
  }

  /**
   * Delivers cooperative stop at most once, after provider calls or lifecycle completion.
   * Synchronous infinite loops cannot be interrupted by this mechanism.
   * @returns {Promise<void>}
   */
  async function deliverStop() {
    if (!stopDelivered && host.shouldStop()) {
      stopDelivered = true;
      if (typeof collector.stop === "function") {
        await collector.stop();
      }
    }
  }

  /**
   * Dispatches a provider operation and reconstructs rejected host errors.
   * @param {string} method Protocol operation name.
   * @param {Array<*>} args Positional JSON arguments.
   * @returns {Promise<*>} Host response value.
   */
  async function call(method, args) {
    const response = JSON.parse(await host.call(JSON.stringify({ method, arguments: args })));
    await deliverStop();
    if (!response.ok) {
      const detail = response.error;
      const error = new Error(detail.message);
      Object.assign(error, detail);
      throw error;
    }
    return response.value;
  }

  /**
   * Utility class bound to this execution's transport and cooperative stop handling.
   * Never bind the shared module class: multiple runtimes may execute concurrently.
   * @private
   */
  class RuntimeCollectorUtils extends CollectorUtils {
    /**
     * @private
     * @param {string} method Operation name.
     * @param {Array<*>} args Positional arguments.
     * @returns {Promise<*>} Host result.
     */
    static callRuntimeOperation(method, args) {
      return call(method, args);
    }
  }

  /**
   * Reads a synchronous getter or its property fallback; nullish results use the default.
   * @param {string} method Getter name.
   * @param {string} property Property name.
   * @param {*} fallback Default value.
   * @returns {*} Snapshot value.
   */
  function read(method, property, fallback) {
    const value = typeof collector[method] === "function" ? collector[method]() : collector[property];
    if (value && typeof value.then === "function") {
      throw new TypeError("Collector result getters must be synchronous");
    }
    return value ?? fallback;
  }

  /**
   * Captures collector results after a successful lifecycle operation.
   * Host DTO decoding remains responsible for enum, date, file and progress validation.
   * @returns {Object} Portable result snapshot.
   */
  function snapshot() {
    return {
      accounts: read("getAccounts", "accounts", []),
      recurringPayments: read("getRecurringPayments", "recurringPayments", []),
      transactions: read("getTransactions", "transactions", []),
      settings: read("getSettings", "settings", initialization.settings),
      configurationName: read("getConfigurationName", "configurationName", null),
      configurationIdHash: read("getConfigurationIdHash", "configurationIdHash", null),
      progress: read("getProgress", "progress", 0),
      openIdJSONConfiguration: read("getOpenIdJSONConfiguration", "openIdJSONConfiguration", null),
      datadomeClientId: read("getDatadomeClientId", "datadomeClientId", null)
    };
  }

  return {
    errors,
    SDK_VERSION,
    utilities: { CollectorUtils: RuntimeCollectorUtils, NextJSUtils, DOMParser, parseHTML },
    /**
     * Loads a collector object or constructs its default-exported class without arguments.
     * @param {Object|Function} exportedCollector Collector with initialize and collect methods.
     * @throws {TypeError} When required lifecycle methods are absent.
     */
    load(exportedCollector) {
      collector = typeof exportedCollector === "function" ? new exportedCollector() : exportedCollector;
      if (!collector || typeof collector.initialize !== "function" || typeof collector.collect !== "function") {
        throw new TypeError("A collector must export a class or object implementing initialize(context) and collect()");
      }
    },
    /**
     * Installs providers and invokes collector initialization with copied host data.
     * @param {InitializationData} data Configuration, persisted settings and previous results.
     * @returns {Promise<string>} JSON success envelope with snapshot, or error envelope.
     */
    async initialize(data) {
      initialization = data;
      const context = {
        ...data,
        sdkVersion: SDK_VERSION,
        internetProvider: Object.freeze({
          get: (url, headers = null) => call("internet.get", [url, headers]),
          post: (url, body, contentType, headers = null) => call("internet.post", [url, body, contentType, headers]),
          /**
           * Downloads with GET, or POST when body and body content type are supplied.
           * Successful response bodies are execution-scoped opaque tibu-file references.
           * Never persist file references or interpret them as local filesystem paths.
           * @param {string} url Destination URL.
           * @param {Object<string,string>|null} [headers=null] Request headers.
           * @param {string|null} [forceContentType=null] Override response content type.
           * @param {...string} postArguments Exactly body and bodyContentType for POST.
           * @returns {Promise<InternetResponse>}
           */
          downloadFile(url, headers = null, forceContentType = null, ...postArguments) {
            return call("internet.downloadFile", [url, headers, forceContentType, ...postArguments]);
          }
        }),
        counterpartyProvider: Object.freeze({ find: (key, value) => call("counterparty.find", [key, value]) }),
        otpProvider: Object.freeze({
          Channel: Object.freeze({ SMS: "SMS", EMAIL: "EMAIL", TOTP: "TOTP" }),
          PATTERN_4_DIGIT: "\\d{4}",
          PATTERN_6_DIGIT: "\\d{6}",
          getCode: (channel, keyword, pattern, prompt) => call("otp.getCode", [channel, keyword, pattern, prompt])
        }),
        pdfToolsProvider: Object.freeze({
          createFile: base64 => call("pdf.createFile", [base64]),
          extractText: reference => call("pdf.extractText", [reference])
        }),
        runtimeTools: Object.freeze({
          randomUUID: () => RuntimeCollectorUtils.randomUUID(),
          startOfDay: (date, timeZoneId) => RuntimeCollectorUtils.startOfDay(date, timeZoneId),
          sleep: milliseconds => RuntimeCollectorUtils.sleep(milliseconds)
        }),
        isStopRequested: () => host.shouldStop()
      };
      return this.run("initialize", context);
    },
    /**
     * Runs a lifecycle method and returns its serialized result and completed snapshot.
     * validate defaults to []; collect must return boolean; initConnection must return string.
     * Result getters must remain synchronous. Failed operations do not return a snapshot.
     * @param {"initialize"|"validate"|"collect"|"initConnection"} method Lifecycle operation.
     * @param {*} [argument] Context for initialize or callback URI for initConnection.
     * @returns {Promise<string>} JSON envelope containing ok and value/snapshot or error.
     */
    async run(method, argument) {
      try {
        let value;
        if (method === "initialize") {
          value = await collector.initialize(argument);
        } else if (method === "validate") {
          value = typeof collector.validate === "function" ? await collector.validate() : [];
          if (!Array.isArray(value)) {
            throw new TypeError("validate() must return an array of messages");
          }
          value = value.map(message => ({ ...message, messageArguments: message.messageArguments ?? [] }));
        } else if (method === "collect") {
          value = await collector.collect();
          if (typeof value !== "boolean") {
            throw new TypeError("collect() must return a completion boolean");
          }
        } else if (method === "initConnection") {
          if (typeof collector.initConnection !== "function") {
            throw new TypeError("This collector does not implement initConnection(uri)");
          }
          value = await collector.initConnection(argument);
          if (typeof value !== "string") {
            throw new TypeError("initConnection() must return a configuration title");
          }
        } else {
          throw new TypeError("Unknown collector lifecycle method");
        }
        await deliverStop();
        return JSON.stringify({ ok: true, value: value ?? null, snapshot: snapshot() });
      } catch (error) {
        return JSON.stringify({ ok: false, error: describeError(error) });
      }
    }
  };
}
