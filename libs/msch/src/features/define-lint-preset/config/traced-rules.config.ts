/** @hime5 msch.traced-rules.traced-rules Rules that make deployed server code run its Elysia handlers and Effect programs inside traces, so production work is observable. */
export const tracedRules = {
  "msch-lint/traced-elysia": "error",
  "msch-lint/traced-effect-run": "error",
} as const;
