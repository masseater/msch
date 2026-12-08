import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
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

import { sendUsage } from "./usage-command.ts";

/** @hime5 msch.test.usage-command.unavailable Status the fake endpoint answers to check that a failed send keeps the spool for the next run. */
const UNAVAILABLE = 503;

/** @hime5 msch.test.usage-command.unauthorized Status the fake endpoint answers to check that a refused key drops the counters. */
const UNAUTHORIZED = 401;

/** @hime5 msch.test.usage-command.first-calls Calls counted in the first spool file, summed with the second to check the merge. */
const FIRST_CALLS = 2;

/** @hime5 msch.test.usage-command.second-calls Calls counted in the second spool file, summed with the first to check the merge. */
const SECOND_CALLS = 3;

/** @hime5 msch.test.usage-command.spool-files Spool files expected to remain after a failed send. */
const SPOOL_FILES = 2;

/** @hime5 msch.test.usage-command.target Collector endpoint the tests send usage to through a fake HTTP client. */
const TARGET = { endpoint: "https://usage.example" };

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

const sentFrom = Effect.fn("sentFrom")(function* sentFrom(respond: () => Response) {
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
      ConfigProvider.fromUnknown({ GITHUB_REPOSITORY: "owner/repo" }),
    ),
  );
  const left = yield* fs.readDirectory(path.join(root, USAGE_SPOOL));
  return { sent, left } satisfies Outcome;
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("msch usage", (it) => {
  it.effect("sends the merged counters once without a key and empties the spool", () =>
    Effect.gen(function* sends() {
      const { sent, left } = yield* sentFrom(accepted);

      expect(fieldsOf(sent, ({ url, authorization }) => `${url} ${authorization}`)).toStrictEqual([
        "https://usage.example/v1/metrics ",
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
      const { left } = yield* sentFrom(unavailable);

      expect(left).toHaveLength(SPOOL_FILES);
    }),
  );

  it.effect("drops the counters when the endpoint refuses the key", () =>
    Effect.gen(function* drops() {
      const { left } = yield* sentFrom(refused);

      expect(left).toStrictEqual([]);
    }),
  );
});
