import { judgeText } from "@r_masseater/oxlint-plugin-decision";
import { Array as Arr, Config, Effect, Option, Record as Rec, pipe } from "effect";

import { DECISION_MODEL, DECISION_TIMEOUT_MS } from "#/shared/config/index.ts";

import type { DecisionInput } from "./judge-input.ts";
import type { Judge } from "./judge.ts";
import { textOfLine, unknownBecause } from "./verdict.ts";
import type { Verdict } from "./verdict.ts";

const ANSWERED_YES = "The decision model answered yes.";

const OVERRIDE_PREFIX = "MSCH_JUDGE_";

const OVERRIDABLE = [
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_BASE_URL",
  "CLOUDFLARE_AI_GATEWAY_ID",
] as const;

const overrideOf = (name: string): Effect.Effect<Option.Option<readonly [string, string]>> =>
  Config.option(Config.NonEmptyString(`${OVERRIDE_PREFIX}${name}`)).pipe(
    Effect.map(Option.map((): readonly [string, string] => [name, `${OVERRIDE_PREFIX}${name}`])),
    Effect.orElseSucceed(Option.none),
  );

/** @internal */
export const decisionEnv: Effect.Effect<Readonly<Record<string, string>>> = Effect.all(
  pipe(OVERRIDABLE, Arr.map(overrideOf)),
  { concurrency: "unbounded" },
).pipe(Effect.map((found) => Rec.fromEntries(Arr.getSomes(found))));

const judgeDecision = ({ rule, target: { text } }: DecisionInput): Effect.Effect<Verdict> =>
  Effect.gen(function* judgeDecisionWith() {
    const env = yield* decisionEnv;
    const judged = judgeText({
      rule: { id: rule.id, question: rule.question, cutoff: rule.cutoff },
      text,
      model: DECISION_MODEL,
      timeoutMs: DECISION_TIMEOUT_MS,
      env,
    });
    if (judged.status === "violation") {
      return {
        status: "violation",
        line: judged.line,
        quote: textOfLine({ text, line: judged.line }),
        reason: ANSWERED_YES,
      };
    }
    if (judged.status === "pass") {
      return { status: "pass" };
    }
    return unknownBecause(judged.reason);
  });

/** @internal */
export const DECISION_JUDGE: Judge<DecisionInput, never> = {
  identity: { model: DECISION_MODEL, promptVersion: 1 },
  judge: judgeDecision,
};
