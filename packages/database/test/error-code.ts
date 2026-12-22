/** PostgreSQL's own error code; Drizzle wraps the driver error as the cause. */
export const errorCode = (promise: Promise<unknown>) =>
  promise.then(
    () => "no error",
    (error: { code?: string; cause?: { code?: string } }) => error.cause?.code ?? error.code,
  );

export const INSUFFICIENT_PRIVILEGE = "42501";
