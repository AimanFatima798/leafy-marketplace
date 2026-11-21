export class ApplicationError extends Error {
  constructor({ code, message, status = 500, details, cause }) {
    super(message, { cause });
    this.name = 'ApplicationError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isApplicationError(error) {
  return error instanceof ApplicationError;
}
