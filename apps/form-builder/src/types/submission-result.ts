export type SubmissionResult =
  // paymentId and totalMicros when the submission created a payment.
  // isPayerUnproven: the payer is a known person the visitor pointed at without
  // knowing the email address, so that address is not shown to them.
  | { ok: true; paymentId?: string; totalMicros?: number; isPayerUnproven?: true }
  // hasWritten: records were written and removed again before the refusal.
  | { ok: false; status: 422 | 500; errors: string[]; hasWritten?: true };
