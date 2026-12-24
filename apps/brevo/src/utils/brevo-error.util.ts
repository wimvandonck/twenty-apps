// A call Brevo refused, with what is needed to decide about trying again.
export class BrevoError extends Error {
  constructor(
    message: string,
    readonly status: number,
    // Seconds until Brevo's rate limit starts again, when Brevo says so.
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'BrevoError';
  }
}
