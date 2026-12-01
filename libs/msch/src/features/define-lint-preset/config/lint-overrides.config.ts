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

export const removalPolicyOverride: {
  files: string[];
  excludeFiles: string[];
  rules: Readonly<Record<string, "error">>;
} = {
  files: ["**/*.ts"],
  excludeFiles: ["**/*.test.ts"],
  rules: { "msch-lint/protected-storage": "error" },
};

export const alchemyOverride: {
  files: string[];
  rules: Readonly<Record<string, "error">>;
} = {
  files: ["**/alchemy.run.ts"],
  rules: {
    "msch-lint/stack-named-by-app": "error",
    "msch-lint/stack-checks-app-prefix": "error",
  },
};

export const commandsOverride: {
  files: string[];
  rules: Readonly<Record<string, "off">>;
} = {
  files: ["bin/**"],
  rules: {
    "node/no-process-env": "off",
    "node/no-sync": "off",
    "effecttsgo/node-builtin-import": "off",
  },
};
