import { layer } from "@effect/vitest";
import type { AgentQuery, AgentRequest } from "@r_masseater/node-repo/agent-query";
import type { Problem } from "@r_masseater/repo-kit/problem";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  directoryWith,
  FixtureFiles,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Ref, String as Str, pipe } from "effect";
import type { Scope } from "effect";
import { expect } from "vite-plus/test";

import type { AgentCheck } from "./agent-checks.ts";
import { checkWithAgents } from "./check-with-agents.ts";
import { investigateViewpoint } from "./swarm.ts";

/** @hime5 msch.test.check-with-agents.quote */
const QUOTE = "Run the deploy by hand after merging.";

/** @hime5 msch.test.check-with-agents.violation-line */
const VIOLATION_LINE = 3;

/** @hime5 msch.test.check-with-agents.rejected-attempts */
const REJECTED_ATTEMPTS = 2;

/** @hime5 msch.test.check-with-agents.place */
interface Place {
  readonly root: string;
  readonly state: string;
}

/** @hime5 msch.test.check-with-agents.run */
interface Run {
  readonly root: string;
  readonly problems: readonly Problem[];
  readonly prompts: readonly string[];
}

/** @hime5 msch.test.check-with-agents.fixture-files */
const REPOSITORY = {
  "AGENTS.md": "# Repo\n\nDeploys run from CI only.\n",
  "plugins/style/skills/style/SKILL.md":
    "---\nname: style\ndescription: The ideal state.\n---\n\n# style\n\nEverything runs from code.\n",
  "docs/release.md": `# Release\n\n${QUOTE}\n`,
};

/** @hime5 msch.test.check-with-agents.check */
const CHECK: AgentCheck = {
  id: "unchecked-convention",
  run: investigateViewpoint({ id: "unchecked-convention", focus: "Rules that no check catches." }),
};

/** @hime5 msch.test.check-with-agents.script */
interface Script {
  readonly quote: string;
  readonly upheld: boolean;
}

const answerOf =
  (script: Script, planned: Ref.Ref<boolean>) =>
  (request: AgentRequest): Effect.Effect<unknown> =>
    Effect.gen(function* answering() {
      if (Str.startsWith("You plan")(request.prompt)) {
        const already = yield* Ref.getAndSet(planned, true);
        if (already) {
          return { hypotheses: [] };
        }
        return {
          hypotheses: [{ paths: ["docs"], question: "Does a document ask for a manual deploy?" }],
        };
      }
      if (Str.startsWith("You investigate")(request.prompt)) {
        return {
          findings: [
            {
              file: "docs/release.md",
              quote: script.quote,
              problem: "The release document asks for a manual deploy.",
              evidence: "AGENTS.md says deploys run from CI only.",
              fix: "Delete the manual step.",
              check: "",
            },
          ],
        };
      }
      return { upheld: script.upheld, reason: "Checked." };
    });

/** @hime5 msch.test.check-with-agents.repository-place */
const repository: Effect.Effect<Place, never, FixtureFiles | RepositoryFiles | Scope.Scope> =
  Effect.gen(function* repository() {
    const fixtures = yield* FixtureFiles;
    const root = yield* directoryWith(REPOSITORY);
    yield* fixtures.commitAll(root);
    yield* fixtures.commit(root);
    const state = yield* fixtures.makeTempDirectory;
    return { root, state };
  });

const runIn = (
  script: Script,
  { root, state }: Place,
): Effect.Effect<Run, never, RepositoryFiles> =>
  Effect.gen(function* running() {
    const planned = yield* Ref.make(false);
    const prompts = yield* Ref.make<readonly string[]>([]);
    const answer = answerOf(script, planned);
    const query: AgentQuery = (request) =>
      Ref.update(prompts, Arr.append(request.prompt)).pipe(Effect.andThen(answer(request)));
    const problems = yield* checkWithAgents(root, {
      query,
      stateDirectory: state,
      checks: [CHECK],
    });
    return { root, problems, prompts: yield* Ref.get(prompts) };
  });

const runWith = (
  script: Script,
): Effect.Effect<Run, never, FixtureFiles | RepositoryFiles | Scope.Scope> =>
  repository.pipe(Effect.flatMap((place) => runIn(script, place)));

/** @hime5 msch.test.check-with-agents.resumes-from-saved-steps */
const resumesFromSavedSteps = Effect.gen(function* resumesFromSavedSteps() {
  const place = yield* repository;
  const first = yield* runIn({ quote: QUOTE, upheld: true }, place);
  const second = yield* runIn({ quote: QUOTE, upheld: true }, place);

  expect(second.problems).toStrictEqual(first.problems);
  expect(second.prompts).toStrictEqual([]);
});

/** @hime5 msch.test.check-with-agents.reports-an-upheld-finding */
const reportsAnUpheldFinding = Effect.gen(function* reportsAnUpheldFinding() {
  const { root, problems, prompts } = yield* runWith({ quote: QUOTE, upheld: true });

  expect(
    pipe(
      problems,
      Arr.map(({ file, line, rule, message }) => ({
        file,
        line,
        rule,
        message,
      })),
    ),
  ).toStrictEqual([
    {
      file: `${root}/docs/release.md`,
      line: VIOLATION_LINE,
      rule: "unchecked-convention",
      message: "The release document asks for a manual deploy. Fix: Delete the manual step.",
    },
  ]);

  const [plan] = prompts;

  expect(plan).toContain("Deploys run from CI only.");
  expect(plan).toContain("Everything runs from code.");
  expect(plan).toContain("docs/release.md");
});

/** @hime5 msch.test.check-with-agents.drops-a-refuted-finding */
const dropsARefutedFinding = Effect.gen(function* dropsARefutedFinding() {
  const { problems } = yield* runWith({ quote: QUOTE, upheld: false });

  expect(problems).toStrictEqual([]);
});

/** @hime5 msch.test.check-with-agents.stops-on-an-invented-quote */
const stopsOnAnInventedQuote = Effect.gen(function* stopsOnAnInventedQuote() {
  const { problems, prompts } = yield* runWith({ quote: "Text that no file holds.", upheld: true });

  expect(
    pipe(
      problems,
      Arr.map(({ rule }) => rule),
    ),
  ).toStrictEqual(["agent-check-failed"]);

  const retried = pipe(prompts, Arr.filter(Str.includes("Your previous answer was rejected")));

  expect(retried).toHaveLength(REJECTED_ATTEMPTS);
});

layer(fixtureLayer)("checkWithAgents", (it) => {
  it.effect(
    "reports a finding that survives the rebuttal at its quoted line",
    () => reportsAnUpheldFinding,
  );

  it.effect("resumes from the steps a previous run saved", () => resumesFromSavedSteps);

  it.effect("drops a finding the rebuttal refutes", () => dropsARefutedFinding);

  it.effect("retries and then stops when a quote is not in the file", () => stopsOnAnInventedQuote);
});
