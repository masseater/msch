import type { Rule } from "@r_masseater/wism";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";
import { exempt } from "#/shared/config/index.ts";

import { repositoryConfig, secretsOf } from "./repository-config.ts";
import { TEXT_IGNORES } from "./repository-text.ts";

const WORKSPACE: WorkspaceSettings = {
  lint: {
    overrides: [],
    shadcnUi: [],
    publicEntries: ["libs/kit/src/index.ts"],
    deployEntries: ["apps/web/src/app/worker.ts"],
    siteEntries: ["apps/docs/src/app/entry.server.ts"],
  },
  members: ["apps/web", "libs/kit"],
  ignoredDirectories: [{ pattern: "!**/dist", base: "workspace" }],
  testProjects: ["apps/web"],
  tasks: { verify: ["web#verify"], test: ["web#test"], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  articles: [],
};

const EXEMPT_PATHS = String.raw`(?:^|/)(?:fixtures|upstream)/`;

const config = repositoryConfig({
  workspace: WORKSPACE,
  textlint: { properNouns: ["個人情報保護法", "超かぐや姫!"] },
  run: { tasks: { "db-check-all": "vp run -r db:check" } },
});

const placementRule = (): Option.Option<Rule> =>
  pipe(
    Option.fromNullishOr(config.wism),
    Option.flatMap(({ plugins }) => Option.fromNullishOr(plugins)),
    Option.flatMap(Rec.get("structure")),
    Option.flatMap(({ rules }) => Option.fromNullishOr(rules)),
    Option.flatMap(Rec.get("placement")),
  );

const reportedByPlacement = (files: readonly string[]): readonly string[] => {
  const reportedBy = ({ check }: Rule): readonly string[] => {
    const found: string[] = [];
    check({
      root: "/repo",
      files,
      edges: [],
      options: {},
      report: ({ path }) => {
        found.push(path);
      },
    });
    return found;
  };
  return pipe(
    placementRule(),
    Option.map(reportedBy),
    Option.getOrElse((): readonly string[] => []),
  );
};

describe("repositoryConfig task cache", () => {
  it("caches tasks and scripts without a remote cache unless one is named", () => {
    expect(config).toMatchObject({ run: { cache: true } });
  });

  it("reads the remote task cache the repository names", () => {
    const shared = repositoryConfig({
      workspace: WORKSPACE,
      run: { remoteCache: "https://cache.example/projects/demo" },
    });
    expect(shared).toMatchObject({
      run: {
        cache: {
          scripts: true,
          tasks: true,
          remote: { url: "https://cache.example/projects/demo" },
        },
      },
    });
  });
});

describe("repositoryConfig check", () => {
  it("runs vp check directly on the tsrs that Vite+ bundles", () => {
    expect(config).toHaveProperty(
      ["run", "tasks", "check", "command"],
      "TSRS_LINT_RUN_EXTERNAL_CODE=1 msch changed --batch-sources 1000 -- vp check --deny-warnings --continue-on-error",
    );
  });
});

describe("repositoryConfig daily", () => {
  it("looks references and upstream releases up with GITHUB_APP_TOKEN when the workflow has one", () => {
    expect(config).toHaveProperty(
      ["run", "tasks", "daily", "command"],
      expect.stringContaining(`GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}" msch refs`),
    );
    expect(config).toHaveProperty(
      ["run", "tasks", "daily", "command"],
      expect.stringContaining(`GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}" msch upstream`),
    );
  });

  it("fails only on msch refs and msch agents, since the daily audit reads the exits and upstream releases from the log", () => {
    expect(config).toHaveProperty(
      ["run", "tasks", "daily", "command"],
      expect.stringMatching(
        /; GH_TOKEN="\$\{GITHUB_APP_TOKEN:-\$GH_TOKEN\}" msch refs; refs=\$\?; msch agents "\$\{RUNNER_TEMP:-\$\{TMPDIR:-\/tmp\}\}\/msch-agents" && exit "\$refs"$/u,
      ),
    );
  });

  it("builds the native addons first, because msch refs reads Markdown through y8", () => {
    const native = repositoryConfig({
      workspace: {
        ...WORKSPACE,
        tasks: { verify: [], test: [], native: ["@r_masseater/y8#native"] },
      },
    });
    expect(native).toHaveProperty(
      ["run", "tasks", "daily", "dependsOn"],
      ["@r_masseater/y8#native"],
    );
  });
});

describe("repositoryConfig compat task", () => {
  it("runs compat only for the workspaces whose inputs changed since it last passed", () => {
    expect(config).toHaveProperty(
      ["run", "tasks", "compat", "command"],
      "msch changed -- msch publish compat-changed",
    );
  });
});

describe("repositoryConfig dependency allowances", () => {
  it("allows a banned package only in the manifest field its reason names", () => {
    const allowance = { workspaces: ["apps/web"], dependencies: ["x"] };
    const RUNTIME_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"];
    const allowing = repositoryConfig({
      workspace: {
        ...WORKSPACE,
        devDependencies: { "apps/web: tests": allowance },
        dependencies: { "apps/web: screen": allowance },
      },
    });
    expect(allowing).toHaveProperty(["dependencyRules", "allowed"], {
      "apps/web: tests": { ...allowance, fields: ["devDependencies"] },
      "apps/web: screen": { ...allowance, fields: RUNTIME_FIELDS },
    });
  });
});

const VERIFY_DEPENDENCIES = [
  "web#verify",
  "db-check-all",
  "fallow",
  "check",
  "msch",
  "audit",
  "published",
  "compat",
];

describe("repositoryConfig", () => {
  it("makes verify depend on every root task but test, and ci run verify and every test", () => {
    expect(config).toMatchObject({
      run: {
        tasks: {
          verify: {
            command: [],
            dependsOn: VERIFY_DEPENDENCIES,
          },
          ci: { command: [], dependsOn: ["verify", "test", "web#test"] },
        },
      },
    });
  });

  it("lays out every member workspace with wism", () => {
    const reported = reportedByPlacement([
      "apps/web/package.json",
      "apps/web/stray.ts",
      "tools/x/package.json",
      "tools/x/stray.ts",
    ]);
    expect(config).toHaveProperty(["wism", "rules", "structure/placement"], "error");
    expect(reported).toStrictEqual(["apps/web/stray.ts"]);
  });

  it("adds the proper nouns of the repository to every rule that accepts names", () => {
    expect(config).toMatchObject({
      textlint: {
        ignores: TEXT_IGNORES,
        rules: {
          "preset-ja-technical-writing": {
            "max-kanji-continuous-len": { max: 6, allow: ["個人情報保護法", "超かぐや姫!"] },
            "no-exclamation-question-mark": {
              allow: [String.raw`/「[^」]*」/`, "個人情報保護法", "超かぐや姫!"],
            },
          },
        },
      },
    });
  });
});

describe("repositoryConfig exemptions", () => {
  it("exempts only generated files, checker fixtures and upstream code from every check", () => {
    expect(config).toMatchObject({
      lint: { ignorePatterns: exempt },
      fmt: { ignorePatterns: exempt },
      textlint: { ignores: TEXT_IGNORES },
    });
  });

  it("skips only checker fixtures and upstream code in the secret scan", () => {
    expect(config).toHaveProperty(
      ["h56m", "filter"],
      expect.stringContaining(`matchesAny(attributes["path"], [\`${EXEMPT_PATHS}\`])`),
    );
  });
});

describe("secretsOf", () => {
  it("returns the h56m section that repositoryConfig builds, for a repository that sets only that section", () => {
    expect(secretsOf()).toStrictEqual(config.h56m);
  });
});

describe("repositoryConfig default exports", () => {
  it("allows a default export in public, deploy and site entries", () => {
    const allowed = pipe(
      Option.fromNullishOr(config.lint),
      Option.flatMap(({ overrides }) => Option.fromNullishOr(overrides)),
      Option.toArray,
      Arr.flatten,
      Arr.filter(({ rules }) =>
        pipe(
          Option.fromNullishOr(rules),
          Option.exists((ruleMap) => ruleMap["import/no-default-export"] === "off"),
        ),
      ),
      Arr.flatMap(({ files }) => files),
    );
    expect(allowed).toStrictEqual(
      expect.arrayContaining([
        "libs/kit/src/index.ts",
        "apps/web/src/app/worker.ts",
        "apps/docs/src/app/entry.server.ts",
      ]),
    );
  });
});

describe("repositoryConfig text sources", () => {
  it("runs the same rules and the comment filter on every source as on Markdown", () => {
    const withSources = repositoryConfig({
      workspace: WORKSPACE,
      textlint: {
        rules: { prh: { rulePaths: ["./prh.yml"] } },
        sources: [{ files: ["**/*.ts"], plugins: { jsx: true } }],
      },
    });
    expect(withSources).toHaveProperty(["textlint", "rules", "prh"]);
    const rules = pipe(
      Option.fromNullishOr(withSources.textlint),
      Option.flatMap((textlint) => Option.fromNullishOr(textlint.rules)),
      Option.getOrElse(() => ({})),
    );
    expect(withSources).toMatchObject({
      textlint: {
        reportUnusedDirectives: true,
        filters: { comments: true },
        sources: [{ files: ["**/*.ts"], rules, filters: { comments: true } }],
      },
    });
  });
});

describe("repositoryConfig keeps what msch builds", () => {
  it("keeps msch's textlint rules when the options pass the same rule", () => {
    const kept = repositoryConfig({
      workspace: WORKSPACE,
      textlint: { rules: { "@r_masseater/preset-ja": { "no-taigendome": false } } },
    });
    expect(kept).toHaveProperty(["textlint", "rules", "@r_masseater/preset-ja"], true);
  });

  it("keeps msch's tasks when the options pass a task of the same name", () => {
    const kept = repositoryConfig({ workspace: WORKSPACE, run: { tasks: { check: "true" } } });
    expect(kept).not.toHaveProperty(["run", "tasks", "check", "command"], "true");
  });
});
