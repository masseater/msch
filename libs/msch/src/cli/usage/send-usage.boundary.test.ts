import { SqliteClient } from "@effect/sql-sqlite-node";
import { layer } from "@effect/vitest";
import { USAGE_SPOOL } from "@r_masseater/msch-vocabulary";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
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
import { KeyValueStore } from "effect/persistence";
import { expect } from "vite-plus/test";

import { sendUsage } from "./send-usage.ts";

/** @hime5 msch.test.send-usage.unavailable */
const UNAVAILABLE = 503;

/** @hime5 msch.test.send-usage.unauthorized */
const UNAUTHORIZED = 401;

/** @hime5 msch.test.send-usage.first-calls */
const FIRST_CALLS = 2;

/** @hime5 msch.test.send-usage.second-calls */
const SECOND_CALLS = 3;

/** @hime5 msch.test.send-usage.spool-files */
const SPOOL_FILES = 2;

/** @hime5 msch.test.send-usage.target */
const TARGET = { endpoint: "https://usage.example" };

/** @hime5 msch.test.send-usage.sent */
interface Sent {
  readonly url: string;
  readonly authorization: string;
  readonly text: string;
}

/** @hime5 msch.test.send-usage.outcome */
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

const spoolLayer = (spool: string): Layer.Layer<KeyValueStore.KeyValueStore> => {
  const database = SqliteClient.layer({ filename: spool });
  return KeyValueStore.layerSql().pipe(Layer.provide(database), Layer.orDie);
};

const seededSpool = Effect.fn(function* seededSpool(spool: string) {
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(path.dirname(spool), { recursive: true });
  const seed = Effect.gen(function* seed() {
    const store = yield* KeyValueStore.KeyValueStore;
    yield* store.set("1-1", tallyText(FIRST_CALLS));
    yield* store.set("2-1", tallyText(SECOND_CALLS));
  });
  yield* seed.pipe(Effect.provide([spoolLayer(spool)]));
});

/** @hime5 msch.test.send-usage.keys-of */
const keysOf = KeyValueStore.KeyValueStore.pipe(Effect.flatMap((store) => store.keys));

const leftIn = Effect.fn(function* leftIn(spool: string) {
  return yield* keysOf.pipe(Effect.provide([spoolLayer(spool)]));
});

const sentFrom = Effect.fn(function* sentFrom(respond: () => Response) {
  const path = yield* Path.Path;
  const root = yield* directoryWith({});
  const spool = path.join(root, USAGE_SPOOL);
  yield* seededSpool(spool);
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
  const left = yield* leftIn(spool);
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
