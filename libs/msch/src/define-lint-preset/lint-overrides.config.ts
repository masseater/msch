/** @hime5 msch.lint-overrides.resource-rules */
export const resourceRules = {
  "msch-lint/worker-logpush": "error",
  "msch-lint/worker-cpu-limit": "error",
  "msch-lint/attributed-model-call": "error",
  "msch-lint/gated-model-call": "error",
  "msch-lint/gated-model-request": "error",
  "msch-lint/workers-ai-through-runner": "error",
  "msch-lint/ai-gateway-logs": "error",
  "msch-lint/ai-gateway-spend-limit": "error",
  "msch-lint/ai-gateway-cache": "error",
} as const;

/** @hime5 msch.lint-overrides.removal-policy */
export const removalPolicyOverride: {
  files: string[];
  excludeFiles: string[];
  rules: Readonly<Record<string, "error">>;
} = {
  files: ["**/*.ts"],
  excludeFiles: ["**/*.test.ts"],
  rules: { "msch-lint/protected-storage": "error" },
};

/** @hime5 msch.lint-overrides.app-stack */
export const appStackOverride: {
  files: string[];
  excludeFiles: string[];
  rules: Readonly<Record<string, "error">>;
} = {
  files: ["**/*.ts"],
  excludeFiles: ["**/*.test.ts"],
  rules: {
    "msch-lint/stack-named-by-app": "error",
    "msch-lint/stack-checks-app-prefix": "error",
  },
};

/** @hime5 msch.lint-overrides.commands */
export const commandsOverride: {
  files: string[];
  rules: Readonly<Record<string, "error">>;
} = {
  files: ["**/bin/**"],
  rules: {
    "msch-lint/wiring-only-commands": "error",
  },
};

/** @hime5 msch.lint-overrides.alchemy-runtime-class-rules */
export const alchemyRuntimeClassRules = {
  "import/no-default-export": "off",
  "effecttsgo/api-stability-leak": "off",
  "effecttsgo/strict-effect-provide": "off",
} as const;
