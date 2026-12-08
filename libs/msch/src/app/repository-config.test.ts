import type { Rule } from "@r_masseater/wism";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";
import { describe, expect, it } from "vite-plus/test";

import { exempt } from "#/shared/config/index.ts";

import { WORKSPACE } from "./repository-config.test.support.ts";
import { configOf } from "./repository-config.ts";
import type { DerivedOptions } from "./repository-config.ts";
import type { CargoInputs } from "./repository-tasks.ts";
import { secretsOf, TEXT_IGNORES } from "./repository-text.ts";

/** @hime5 msch.test.repository-config.no-cargo Absent Rust crate inputs, so the tested configs are built for a repository without Rust. */
const NO_CARGO = Option.none<CargoInputs>();

/** @hime5 msch.test.repository-config.units Units of a repository with only files outside every workspace. */
const UNITS = [{ name: ".", paths: ["README.md"] }];

/** @hime5 msch.test.repository-config.no-compat No workspace to check for publish compatibility, outside CI. */
const NO_COMPAT = { workspaces: [], inCi: false };

const builtWith = (
  options: Omit<DerivedOptions, "workspace" | "cargo" | "units" | "compat">,
): UserConfig =>
  configOf({ ...options, workspace: WORKSPACE, cargo: NO_CARGO, units: UNITS, compat: NO_COMPAT });

/** @hime5 msch.test.repository-config.config Reference config with proper nouns and an extra database check task, which most tests inspect. */
const config = builtWith({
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
    const shared = builtWith({ run: { remoteCache: "https://cache.example/projects/demo" } });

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
      ["run", "tasks", "check:.", "command"],
      "TSRS_LINT_RUN_EXTERNAL_CODE=1 vp check --deny-warnings --continue-on-error --no-error-on-unmatched-pattern 'README.md'",
    );
  });

  it("passes a unit that holds only files vp lint does not read, such as Markdown", () => {
    expect(config).toHaveProperty(
      ["run", "tasks", "check:.", "command"],
      expect.stringContaining("--no-error-on-unmatched-pattern"),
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

  it("fails only on msch refs and leaves msch agents to a session, since the daily audit reads the exits, the versions still off npm and the upstream releases from the log", () => {
    expect(config).toHaveProperty(
      ["run", "tasks", "daily", "command"],
      expect.stringMatching(
        /^msch exits; msch published --landed; GH_TOKEN="\$\{GITHUB_APP_TOKEN:-\$GH_TOKEN\}" msch upstream; GH_TOKEN="\$\{GITHUB_APP_TOKEN:-\$GH_TOKEN\}" msch refs$/u,
      ),
    );
  });

  it("builds the native addons first, because msch refs reads Markdown through y8", () => {
    const native = configOf({
      cargo: NO_CARGO,
      units: UNITS,
      compat: NO_COMPAT,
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
  it("runs no compat task in a repository without a package to check", () => {
    expect(config).toHaveProperty(["run", "tasks", "compat", "dependsOn"], []);
  });
});

/** @hime5 msch.test.repository-config.verify-dependencies Every root task verify must depend on, with test left out. */
const VERIFY_DEPENDENCIES = [
  "web#verify",
  "db-check-all",
  "check",
  "msch",
  "audit",
  "y8",
  "wism",
  "fu4",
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

  it("lets the proper nouns of the repository through every prose rule", () => {
    expect(config).toMatchObject({
      textlint: {
        ignores: TEXT_IGNORES,
        filters: {
          allowlist: {
            allow: [
              String.raw`/「(?:[^「」]|「[^「」]*」)*」|『(?:[^『』]|『[^『』]*』)*』/`,
              String.raw`/^:::[\w-]+\n[\s\S]*?\n:::$/m`,
              "個人情報保護法",
              "超かぐや姫!",
            ],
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
});

describe("repositoryConfig fallow", () => {
  it("hands fallow the main of every Alchemy stack, since fallow reads main only from alchemy.run.ts", () => {
    expect(config).toHaveProperty(
      ["fallow", "entry"],
      expect.arrayContaining(["apps/web/src/app/worker.ts"]),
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
    const withSources = builtWith({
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
    const kept = builtWith({
      textlint: { rules: { "@r_masseater/preset-ja": { "no-taigendome": false } } },
    });

    expect(kept).toHaveProperty(["textlint", "rules", "@r_masseater/preset-ja"], true);
  });

  it("keeps msch's tasks when the options pass a task of the same name", () => {
    const kept = builtWith({ run: { tasks: { check: "true" } } });

    expect(kept).not.toHaveProperty(["run", "tasks", "check", "command"], "true");
  });
});
