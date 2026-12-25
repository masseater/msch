import { Option, Record as Rec, String as Str, pipe } from "effect";

/** @hime5 msch.oxlint-rule-name.core-plugin */
const CORE = "eslint";

/** @hime5 msch.oxlint-rule-name.plugin-aliases */
const PLUGIN_ALIASES: Readonly<Record<string, string>> = {
  "@typescript-eslint": "typescript",
  "typescript-eslint": "typescript",
  typescript_eslint: "typescript",
  "import-x": "import",
  "react-hooks": "react",
  react_hooks: "react",
  deepscan: "oxc",
  jsx_a11y: "jsx-a11y",
  "jsx-a11y-x": "jsx-a11y",
  "jsx_a11y-x": "jsx-a11y",
  react_perf: "react-perf",
};

/** @hime5 msch.oxlint-rule-name.start */
const START = 0;

/** @hime5 msch.oxlint-rule-name.separator */
const SEPARATOR = "/";

/** @hime5 msch.oxlint-rule-name.rule-name */
export interface RuleName {
  readonly plugin: string;
  readonly rule: string;
}

const separatorIn = (name: string): Option.Option<number> => {
  if (Str.startsWith("@")(name)) {
    return Str.lastIndexOf(SEPARATOR)(name);
  }
  return Str.indexOf(SEPARATOR)(name);
};

export const ruleNameOf = (name: string): RuleName =>
  Option.match(separatorIn(name), {
    onNone: () => ({ plugin: CORE, rule: name }),
    onSome: (at) => {
      const plugin = Str.slice(START, at)(name);
      return {
        plugin: pipe(
          Rec.get(PLUGIN_ALIASES, plugin),
          Option.getOrElse(() => plugin),
        ),
        rule: Str.slice(at + SEPARATOR.length)(name),
      };
    },
  });

export const canonicalRule = (name: string): string => {
  const { plugin, rule } = ruleNameOf(name);
  return `${plugin}${SEPARATOR}${rule}`;
};
