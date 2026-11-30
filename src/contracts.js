/**
 * Platform bindings for one execution. call accepts JSON {method, arguments} and resolves
 * JSON {ok:true,value} or {ok:false,error:{name,message,messageKey,fieldName,messageArguments}}.
 * Provider failures use envelopes; transport failures may reject. Hosts own IO dispatch,
 * permissions (including redirects), cookies, file capabilities and resource cleanup.
 * @typedef {Object} HostBindings
 * @property {function(string): Promise<string>} call Asynchronous JSON transport.
 * @property {function(): boolean} shouldStop Synchronous cooperative stop flag.
 */

/**
 * Data copied into the collector. Defaults and saved values are resolved by the host.
 * Dates are epoch milliseconds, enums are exact API names, and files are granted references.
 * DTO field schemas are still defined by tibudget-api; this extraction does not replace them.
 * @typedef {Object} InitializationData
 * @property {Object<string,*>} configuration Saved input values.
 * @property {Object<string,string>} settings Persisted string values, copied into the snapshot.
 * @property {Array<Object>} previousAccounts Existing account DTOs; preserve UUIDs and user choices.
 * @property {Array<Object>} previousRecurringPayments Existing recurring payment DTOs.
 */

/**
 * HTTP status errors remain response data; provider failures reject the Promise.
 * @typedef {Object} InternetResponse
 * @property {number} code HTTP status.
 * @property {string|null} message Status description.
 * @property {string} method Request method.
 * @property {string} location Response location.
 * @property {string} protocol Protocol description.
 * @property {string|null} body Text, or an opaque granted reference for successful downloads.
 * @property {Object<string,string>} headers Response headers.
 */

/**
 * Network operations use host permissions and never expose direct sockets or fetch.
 * @typedef {Object} InternetProvider
 * @property {function(string, Object<string,string>=): Promise<InternetResponse>} get URL and optional nullable headers.
 * @property {function(string, string, string, Object<string,string>=): Promise<InternetResponse>} post URL, body, content type and optional nullable headers.
 * @property {function(string, Object<string,string>=, string=, ...string): Promise<InternetResponse>} downloadFile URL, nullable headers/content type, optionally POST body and body content type.
 */

/**
 * Counterparty lookup preserves string identifiers, including leading zeros.
 * @typedef {Object} CounterpartyProvider
 * @property {function(string, (string|number)): Promise<?string>} find Metadata key and value; resolves UUID or null.
 */

/**
 * Host-mediated code retrieval. Keyword, pattern and prompt may be null.
 * @typedef {Object} OTPProvider
 * @property {Object} Channel SMS, EMAIL and TOTP string constants.
 * @property {string} PATTERN_4_DIGIT Four-digit regular expression.
 * @property {string} PATTERN_6_DIGIT Six-digit regular expression.
 * @property {function(string, ?string, ?string, ?string): Promise<?string>} getCode Channel, keyword, pattern and prompt; resolves code or null.
 */

/**
 * File creation accepts standard base64 without a data URL prefix (50 MiB decoded maximum).
 * Created file references may be read and attached only during this execution.
 * Hosts clean up unused created files and keep returned attachments available for import.
 * @typedef {Object} PDFToolsProvider
 * @property {function(string): Promise<string>} createFile Creates a temporary file and returns an opaque reference. PDFs require SDK 0.1.1; generic bytes require SDK 0.1.2 and a supporting host.
 * @property {function(string): Promise<string>} extractText Extracts text from a granted file reference.
 */

/**
 * Collector initialization context extends the copied initialization data with providers.
 * All provider operations are asynchronous; isStopRequested is synchronous.
 * @typedef {InitializationData} CollectorContext
 * @property {string} sdkVersion SDK package version installed by the runtime.
 * @property {InternetProvider} internetProvider HTTP and downloads.
 * @property {CounterpartyProvider} counterpartyProvider Counterparty identification.
 * @property {OTPProvider} otpProvider User-mediated authentication codes.
 * @property {PDFToolsProvider} pdfToolsProvider Granted PDF text extraction.
 * @property {RuntimeTools} runtimeTools Compatibility aliases; prefer CollectorUtils.randomUUID, startOfDay and sleep.
 * @property {function():boolean} isStopRequested Cooperative stop status.
 */

/**
 * Host-facing runtime. Load once and initialize once per execution, then run lifecycle methods.
 * The host must serialize calls and must not enter the same JavaScript context concurrently.
 * @typedef {Object} CollectorRuntime
 * @property {string} SDK_VERSION SDK package version for the tibu module export.
 * @property {Object} utilities Utility exports: CollectorUtils, NextJSUtils, DOMParser and parseHTML.
 * @property {Object} errors Collector error constructors exposed by the tibu module.
 * @property {function((Object|Function)):void} load Loads the collector.
 * @property {function(InitializationData):Promise<string>} initialize Initializes and captures results.
 * @property {function(string, *=):Promise<string>} run Runs validate, collect or initConnection.
 */

/**
 * Platform operations unavailable in a bare JavaScript engine. These use the same
 * error envelopes and stop delivery rules as providers. All hosts must implement them.
 * @typedef {Object} RuntimeTools
 * @property {function():Promise<string>} randomUUID Fresh cryptographically random version 4 UUID.
 * @property {function(string,string):Promise<number>} startOfDay ISO local date and IANA zone to epoch milliseconds; use the zone's first valid time for DST gaps.
 * @property {function(number):Promise<null>} sleep Nonblocking delay, integral milliseconds from 0 to 60000; native cancellation must cancel the wait.
 */
