export class EngineeringError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = 'EngineeringError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
