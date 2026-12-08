import type { UserConfig } from "vite-plus";

type LintRules = NonNullable<NonNullable<UserConfig["lint"]>["rules"]>;

/** @hime5 msch.web-guidance.rules Accessibility rule settings that let lists and tab panels keep roles and tab stops the web guidance recommends. */
export const webGuidanceRules = {
  "jsx-a11y/no-redundant-roles": ["error", { ul: ["list"], ol: ["list"] }],
  "jsx-a11y/no-noninteractive-tabindex": ["error", { tags: ["section"], roles: ["tabpanel"] }],
} satisfies LintRules;
