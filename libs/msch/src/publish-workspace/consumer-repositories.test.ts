import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import {
  consumersOf,
  mentionsAny,
  remoteOf,
  repositoriesOf,
  visibleConsumers,
} from "./consumer-repositories.ts";

/** @hime5 msch.test.consumer-repositories.runs */
const RUNS = 100;

/** @hime5 msch.test.consumer-repositories.zero */
const ZERO = 0;

/** @hime5 msch.test.consumer-repositories.one */
const ONE = 1;

/** @hime5 msch.test.consumer-repositories.max-entries */
const MAX_ENTRIES = 8;

/** @hime5 msch.test.consumer-repositories.max-packages */
const MAX_PACKAGES = 4;

/** @hime5 msch.test.consumer-repositories.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.consumer-repositories.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.consumer-repositories.remote-format */
type RemoteFormat = "https" | "https-git" | "proxy" | "ssh" | "invalid";

/** @hime5 msch.test.consumer-repositories.line-entry */
interface LineEntry {
  readonly valid: boolean;
  readonly owner: string;
  readonly repo: string;
  readonly archived: boolean;
  readonly fork: boolean;
}

/** @hime5 msch.test.consumer-repositories.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

/** @hime5 msch.test.consumer-repositories.owner-arb */
const ownerArb = constantFrom("owner", "other", "sample-org");

/** @hime5 msch.test.consumer-repositories.repo-arb */
const repoArb = constantFrom("app", "old", "copy", "toolchain", "site");

/** @hime5 msch.test.consumer-repositories.package-arb */
const packageArb = constantFrom("@scope/alpha", "@scope/beta", "@scope/gamma", "@scope/delta");

/** @hime5 msch.test.consumer-repositories.entry-arb */
const entryArb = record({
  valid: boolean(),
  owner: ownerArb,
  repo: repoArb,
  archived: boolean(),
  fork: boolean(),
});

/** @hime5 msch.test.consumer-repositories.consumers-plan-arb */
const consumersPlanArb = record({
  entries: array(entryArb, { minLength: ZERO, maxLength: MAX_ENTRIES }),
  selfOwner: ownerArb,
  selfRepo: repoArb,
});

/** @hime5 msch.test.consumer-repositories.remote-plan-arb */
const remotePlanArb = record({
  format: constantFrom<RemoteFormat>("https", "https-git", "proxy", "ssh", "invalid"),
  owner: ownerArb,
  repo: repoArb,
});

/** @hime5 msch.test.consumer-repositories.mentions-plan-arb */
const mentionsPlanArb = record({
  present: array(packageArb, { minLength: ZERO, maxLength: MAX_PACKAGES }),
  queried: array(packageArb, { minLength: ZERO, maxLength: MAX_PACKAGES }),
});

const formatEntry = (entry: LineEntry): string => {
  if (entry.valid) {
    return `{"full_name":"${entry.owner}/${entry.repo}","archived":${String(entry.archived)},"fork":${String(entry.fork)}}`;
  }
  return "not json";
};

const formatLines = (entries: readonly LineEntry[]): string =>
  pipe(entries, Arr.map(formatEntry), Arr.join("\n"));

const formatRemote = (format: RemoteFormat, owner: string, repo: string): string => {
  if (format === "https") {
    return `https://github.com/${owner}/${repo}`;
  }
  if (format === "https-git") {
    return `https://github.com/${owner}/${repo}.git`;
  }
  if (format === "proxy") {
    return `http://local_proxy@127.0.0.1:41541/git/${owner}/${repo}`;
  }
  if (format === "ssh") {
    return `git@github.com:${owner}/${repo}.git`;
  }
  return "single-segment";
};

const expectedRemote = (format: RemoteFormat, owner: string, repo: string): string => {
  if (format === "invalid") {
    return "none";
  }
  return `${owner}/${repo}`;
};

oracleProperty({
  id: "msch.publish-workspace.repositories-and-consumers",
  owns: [
    "src/publish-workspace/consumer-repositories.ts#repositoriesOf",
    "src/publish-workspace/consumer-repositories.ts#consumersOf",
    "src/publish-workspace/consumer-repositories.ts#visibleConsumers",
  ],
  law: {
    statement:
      "repositoriesOf keeps valid non-archived non-fork entries; consumersOf filters them to the same owner excluding self; visibleConsumers returns none when no consumer remains.",
    authority: AUTHORITY,
    limits: "Evaluated on NDJSON lines containing valid repository objects and invalid lines.",
  },
  histories: {
    arbitrary: consumersPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const self = `${plan.selfOwner}/${plan.selfRepo}`;
    const repositories = pipe(
      plan.entries,
      Arr.filter((entry) => entry.valid && !entry.archived && !entry.fork),
      Arr.map((entry) => ({ fullName: `${entry.owner}/${entry.repo}` })),
    );
    const consumers = pipe(
      repositories,
      Arr.filter(
        ({ fullName }) => Str.startsWith(`${plan.selfOwner}/`)(fullName) && fullName !== self,
      ),
    );
    return {
      repositories,
      consumers,
      visibleFound: Arr.isReadonlyArrayNonEmpty(consumers),
    };
  },
  driver: (plan, observe) => {
    const self = `${plan.selfOwner}/${plan.selfRepo}`;
    const repositories = repositoriesOf(formatLines(plan.entries));
    const consumers = consumersOf(repositories)(self);
    const visible = visibleConsumers(repositories)(self);
    observe("repositories", [...repositories]);
    observe("consumers", [...consumers]);
    observe("visibleFound", Option.isSome(visible));
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "repositories",
        law: "repositoriesOf filtering",
        expected: expected.repositories,
      }),
      checkField({
        observations,
        checkpoint: "consumers",
        law: "consumersOf owner and self filtering",
        expected: expected.consumers,
      }),
      checkField({
        observations,
        checkpoint: "visibleFound",
        law: "visibleConsumers non-empty option",
        expected: expected.visibleFound,
      }),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.remote-of",
  owns: ["src/publish-workspace/consumer-repositories.ts#remoteOf"],
  law: {
    statement:
      "remoteOf extracts owner/repo from HTTPS, proxy, and SSH remote URLs (stripping a trailing .git suffix) and returns none when fewer than two path segments exist.",
    authority: AUTHORITY,
    limits: "Evaluated on generated HTTPS, proxy, SSH, and single-segment remote strings.",
  },
  histories: {
    arbitrary: remotePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    remote: expectedRemote(plan.format, plan.owner, plan.repo),
  }),
  driver: (plan, observe) => {
    const url = formatRemote(plan.format, plan.owner, plan.repo);
    const parsed = pipe(
      remoteOf(url),
      Option.getOrElse(() => "none"),
    );
    observe("remote", parsed);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "remote",
      law: "remoteOf URL parsing",
      expected: expected.remote,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.mentions-any",
  owns: ["src/publish-workspace/consumer-repositories.ts#mentionsAny"],
  law: {
    statement:
      "mentionsAny returns true if and only if at least one queried package name appears in the manifest text.",
    authority: AUTHORITY,
    limits:
      "Evaluated on pairwise non-overlapping scoped package names in JSON/YAML manifest text.",
  },
  histories: {
    arbitrary: mentionsPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    mentioned: pipe(
      plan.queried,
      Arr.some((name) => Arr.contains(plan.present, name)),
    ),
  }),
  driver: (plan, observe) => {
    const entries = pipe(
      plan.present,
      Arr.map((name) => `"${name}":"1.0.0"`),
      Arr.join(","),
    );
    const manifests = `{"devDependencies":{${entries}}}\ncatalog:\n  other: 1.0.0`;
    observe("mentioned", mentionsAny(plan.queried)(manifests));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "mentioned",
      law: "mentionsAny substring match",
      expected: expected.mentioned,
    }),
});
