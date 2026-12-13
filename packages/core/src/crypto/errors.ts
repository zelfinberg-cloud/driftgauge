/** Error raised for any protocol-level violation. The code is stable and machine-readable. */
export class DgError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "DgError";
    this.code = code;
  }
}
