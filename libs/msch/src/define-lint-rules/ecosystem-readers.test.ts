import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { ecosystemReaders } from "./ecosystem-readers.ts";

RuleTester.describe = (text, run): void => {
  describe(text, () => {
    run();
  });
};
RuleTester.it = (text, run): void => {
  it(text, () => {
    run();
  });
};

/** @hime5 msch.test.ecosystem-readers.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.ecosystem-readers.one-error */
const ONE_ERROR = 1;

const reported = (code: string): { readonly code: string; readonly errors: number } => ({
  code,
  errors: ONE_ERROR,
});

tester.run("ecosystem-readers", ecosystemReaders, {
  valid: [
    'import { readWorkspaceManifest } from "@r_masseater/node-repo/kestrion/pnpm";\nconst file = "pnpm-workspace.yaml";\n',
    'import { readPackageJson } from "@r_masseater/node-repo/kestrion/npm";\nconst file = "package.json";\nconst ok = /^[a-z0-9-]+$/u.test(pkg.name);\n',
    'import { parse } from "yaml";\nconst file = ".github/workflows/verify.yml";\n',
    'import { parse } from "smol-toml";\nconst file = "pnpm-workspace.yaml";\n',
    'import { parse } from "vite-plus";\nconst file = "vite.config.ts";\n',
    'const message = "Set cargo in pnpm-workspace.yaml.";\nconst matched = text.match(/foo/u);\n',
    'import { Option } from "effect";\nconst file = "pnpm-workspace.yaml";\nconst value = Option.match(opt, { onNone: () => 0, onSome: (n) => n });\n',
  ],
  invalid: [
    reported('import { parse } from "yaml";\nconst file = "pnpm-workspace.yaml";\n'),
    reported(`import { parse } from "yaml";\nconst file = \`\${root}/pnpm-lock.yaml\`;\n`),
    reported('import { parse } from "smol-toml";\nconst file = "./Cargo.toml";\n'),
    reported('const file = "tsconfig.build.json";\nconst config = JSON.parse(text);\n'),
    reported('const file = "package.json";\nconst pkg = JSON.parse(text);\n'),
    reported('import ts from "typescript";\nconst file = "vite.config.ts";\n'),
    reported('const file = "Cargo.toml";\nconst hit = raw.match(/version\\s*=\\s*"([^"]+)"/u);\n'),
    reported('const file = "pnpm-lock.yaml";\nconst hits = [...raw.matchAll(/packages:/gu)];\n'),
    reported('const file = "package.json";\nconst has = /"workspaces"/u.test(raw);\n'),
    reported(
      'const file = "Cargo.lock";\nconst NAME = /^name = "([^"]+)"/mu;\nconst m = NAME.exec(raw);\n',
    ),
    reported(
      'const file = "pnpm-workspace.yaml";\nconst next = raw.replace(/catalog:/u, "catalog:\\n");\n',
    ),
    reported(
      'const file = "Cargo.toml";\nconst next = raw.replaceAll(/version = "1\\.0\\.0"/gu, "version = \\"1.0.1\\"");\n',
    ),
    reported('const file = "vite.config.ts";\nconst parts = raw.split(/export\\s+default/u);\n'),
    reported('const file = "tsconfig.json";\nconst idx = raw.search(/"extends"/u);\n'),
    reported(
      'import { String as Str } from "effect";\nconst file = "Cargo.toml";\nconst next = Str.replace(new RegExp("version = \\"1\\"", "mu"), "version = \\"2\\"")(raw);\n',
    ),
    reported(
      'import { readPackageJson } from "@r_masseater/node-repo/kestrion/npm";\nconst file = "package.json";\nconst raw = readFileSync(file, "utf8");\nconst hit = raw.match(/"name"/u);\n',
    ),
  ],
});
