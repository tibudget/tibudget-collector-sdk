/**
 * Base collector failure carrying a translation key and its formatting arguments.
 */
class CollectorError extends Error {
  /**
   * Creates a failure that can be serialized across the host bridge.
   * @param {string} messageKey Translation key displayed by the host.
   * @param {...*} messageArguments Arguments used to format the translated message.
   */
  constructor(messageKey, ...messageArguments) {
    super(messageKey);
    this.name = new.target.name;
    this.messageKey = messageKey;
    this.messageArguments = messageArguments;
  }
}

/**
 * Reports a collection or document processing failure.
 */
export class CollectError extends CollectorError {}

/**
 * Reports rejected authentication or access.
 */
export class AccessDeny extends CollectorError {}

/**
 * Reports a network communication failure.
 */
export class ConnectionFailure extends CollectorError {}

/**
 * Reports a temporarily unavailable service.
 */
export class TemporaryUnavailable extends CollectorError {}

/**
 * Reports invalid configuration associated with a specific field.
 */
export class ParameterError extends CollectorError {
  /**
   * Creates a configuration failure associated with a form field.
   * @param {string|null} fieldName Configuration field, or null for a general error.
   * @param {string} messageKey Translation key displayed by the host.
   * @param {...*} messageArguments Arguments used to format the translated message.
   */
  constructor(fieldName, messageKey, ...messageArguments) {
    super(messageKey, ...messageArguments);
    this.fieldName = fieldName;
  }
}
