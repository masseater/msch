import { describe, expect, it } from "@effect/vitest";
import { ConfigProvider, Effect } from "effect";

import { decisionEnv } from "./decision-judge.ts";

const envFrom = (
  env: Readonly<Record<string, string>>,
): Effect.Effect<Readonly<Record<string, string>>> =>
  decisionEnv.pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(env)),
  );

describe("decisionEnv", () => {
  it.effect("reads the Cloudflare names as they are when no override is set", () =>
    Effect.gen(function* readsDefaults() {
      const env = yield* envFrom({
        CLOUDFLARE_API_TOKEN: "t",
        MSCH_JUDGE_CLOUDFLARE_API_TOKEN: "",
      });

      expect(env).toStrictEqual({});
    }),
  );

  it.effect("reads each name from its MSCH_JUDGE_ override when one is set", () =>
    Effect.gen(function* readsOverrides() {
      const env = yield* envFrom({
        MSCH_JUDGE_CLOUDFLARE_API_BASE_URL: "https://relay.example/v1",
        MSCH_JUDGE_CLOUDFLARE_ACCOUNT_ID: "agent",
      });

      expect(env).toStrictEqual({
        CLOUDFLARE_ACCOUNT_ID: "MSCH_JUDGE_CLOUDFLARE_ACCOUNT_ID",
        CLOUDFLARE_API_BASE_URL: "MSCH_JUDGE_CLOUDFLARE_API_BASE_URL",
      });
    }),
  );
});
