import type { DependencyRules } from "./settings.ts";

/** @hime5 msch.retired-packages.retired */
const RETIRED: NonNullable<DependencyRules["banned"]> = {
  "it is no longer published. Import from @r_masseater/node-repo, repo-kit, workers-otel or desktop-shell":
    ["@r_masseater/masseater-utils"],
  "it is no longer published. Write hooks with @r_masseater/agent-effect-plugins": [
    "@r_masseater/cc-effect-hooks",
  ],
  "it is no longer published. Build the root vite.config.ts with defineConfig of @r_masseater/msch":
    ["@r_masseater/vite-plus-adopt"],
  "it is no longer published. Draw with the parts of @r_masseater/plover/ui or @r_masseater/dorvelin, and take browserTest from @r_masseater/msch/browser-test":
    ["@r_masseater/react-ui"],
  "it is no longer published and nothing replaces it": [
    "@r_masseater/kogane",
    "@r_masseater/yohaku-protocol",
  ],
};

/** @internal */
export const withRetiredPackages = (rules: DependencyRules): DependencyRules => ({
  ...rules,
  banned: { ...RETIRED, ...rules.banned },
});
