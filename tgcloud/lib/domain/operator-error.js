export class OperatorError extends Error {
  constructor(code, message, field = null) {
    super(message);
    this.name = code;
    this.code = code;
    if (field) this.field = field;
  }
}

export function invalidInput(field) {
  return new OperatorError('INVALID_INPUT', `Invalid operator input at ${field}`, field);
}

export function asOperatorError(error) {
  if (error instanceof OperatorError) return error;
  return new OperatorError('OPERATOR_STORE_FAILED', 'Operator task failed');
}
