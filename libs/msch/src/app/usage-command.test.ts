import { layer } from "@effect/vitest";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Predicate,
  pipe,
} from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpBody, HttpClientRequest } from "effect/http";
import { expect } from "vite-plus/test";

import { USAGE_SPOOL } from "#/shared/config/index.ts";
import { nodeServicesLayer } from "#/shared/lib/repository-files.ts";
import { directoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { sendUsage } from "./usage-command.ts";

const UNAVAILABLE = 503;
const UNAUTHORIZED = 401;
const FIRST_CALLS = 2;
const SECOND_CALLS = 3;
const SPOOL_FILES = 2;

const TARGET = { endpoint: "https://usage.example", apiKeyEnv: Option.some("USAGE_KEY") };
const KEYED = { USAGE_KEY: "secret" };

interface Sent {
  readonly url: string;
  readonly authorization: string;
  readonly text: string;
}

interface Outcome {
  readonly sent: readonly Sent[];
  readonly left: readonly string[];
}

const fieldsOf = (sent: readonly Sent[], pick: (one: Sent) => string): readonly string[] =>
  pipe(sent, Arr.map(pick));

const tallyText = (calls: number): string =>
  `[{"library":"@r_masseater/kit","version":"1.0.0","kind":"rule","name":"a","calls":${String(calls)}}]`;

const textOf = (body: HttpBody.HttpBody): string =>
  pipe(
    Option.liftPredicate(body, Predicate.hasProperty("body")),
    Option.map(({ body: bytes }) => bytes),
    Option.filter(Predicate.isUint8Array),
    Option.map((bytes) => new TextDecoder().decode(bytes)),
    Option.getOrElse(() => ""),
  );

const accepted = (): Response => new Response("{}");

const unavailable = (): Response => new Response("", { status: UNAVAILABLE });

const refused = (): Response => new Response("", { status: UNAUTHORIZED });

const sentFrom = Effect.fn("sentFrom")(function* sentFrom(
  respond: () => Response,
  env: Readonly<Record<string, string>>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* directoryWith({
    [`${USAGE_SPOOL}/1-1.json`]: tallyText(FIRST_CALLS),
    [`${USAGE_SPOOL}/2-1.json`]: tallyText(SECOND_CALLS),
  });
  const sent: Sent[] = [];
  const client = HttpClient.make((request: HttpClientRequest.HttpClientRequest) =>
    Effect.sync(() => {
      sent.push({
        url: request.url,
        authorization: request.headers["authorization"] ?? "",
        text: textOf(request.body),
      });
      return HttpClientResponse.fromWeb(request, respond());
    }),
  );
  yield* sendUsage(root, TARGET).pipe(
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({ ...env, GITHUB_REPOSITORY: "owner/repo" }),
    ),
  );
  const left = yield* fs.readDirectory(path.join(root, USAGE_SPOOL));
  return { sent, left } satisfies Outcome;
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("msch usage", (it) => {
  it.effect("sends the merged counters once with the key and empties the spool", () =>
    Effect.gen(function* sends() {
      const { sent, left } = yield* sentFrom(accepted, KEYED);

      expect(fieldsOf(sent, ({ url, authorization }) => `${url} ${authorization}`)).toStrictEqual([
        "https://usage.example/v1/metrics Bearer secret",
      ]);
      expect(
        Arr.join(
          fieldsOf(sent, ({ text }) => text),
          "",
        ),
      ).toContain('"asInt":"5"');
      expect(left).toStrictEqual([]);
    }),
  );

  it.effect("keeps the spool for the next run when the endpoint fails", () =>
    Effect.gen(function* keeps() {
      const { left } = yield* sentFrom(unavailable, KEYED);

      expect(left).toHaveLength(SPOOL_FILES);
    }),
  );

  it.effect("sends without a key so that a proxy can add it", () =>
    Effect.gen(function* sendsBare() {
      const { sent, left } = yield* sentFrom(accepted, {});

      expect(fieldsOf(sent, ({ authorization }) => authorization)).toStrictEqual([""]);
      expect(left).toStrictEqual([]);
    }),
  );

  it.effect("drops the counters when the endpoint refuses the key", () =>
    Effect.gen(function* drops() {
      const { left } = yield* sentFrom(refused, {});

      expect(left).toStrictEqual([]);
    }),
  );
});
