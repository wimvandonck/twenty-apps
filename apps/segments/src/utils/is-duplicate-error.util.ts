// Whether Twenty refused a record because it exists already. The REST
// client puts Twenty's own message in the error's body.
export const isDuplicateError = (error: unknown): boolean => {
  if (!(error instanceof Error)) {
    return false;
  }

  const body = (error as { body?: unknown }).body;

  return /duplicate|unique/i.test(`${error.message} ${body === undefined ? '' : JSON.stringify(body)}`);
};
