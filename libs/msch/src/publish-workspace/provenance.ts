import {
  Array as Arr,
  Config,
  Effect,
  Option,
  Schedule,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { Base64 } from "effect/encoding";
import { HttpClientResponse } from "effect/http";

import { repositoryOf } from "./existence.ts";
import { claimsRepository, npmAnswer, publishedManifest } from "./npm-lookup.ts";
import type { Version } from "./npm-lookup.ts";

/** @hime5 msch.provenance.attestations-url */
const ATTESTATIONS = "https://registry.npmjs.org/-/npm/v1/attestations/";

/** @hime5 msch.provenance.slsa-predicate */
const SLSA = "slsa.dev/provenance";

/** @hime5 msch.provenance.show-interval */
const SHOW_INTERVAL = "30 seconds";

/** @hime5 msch.provenance.show-tries */
const SHOW_TRIES = 24;

/** @hime5 msch.provenance.digest */
const Digest = Schema.Struct({ gitCommit: Schema.String });

/** @hime5 msch.provenance.dependency */
const Dependency = Schema.Struct({ uri: Schema.String, digest: Digest });

/** @hime5 msch.provenance.internal-parameters */
const InternalParameters = Schema.Struct({
  github: Schema.Struct({ repository_id: Schema.String }),
});

/** @hime5 msch.provenance.build-definition */
const BuildDefinition = Schema.Struct({
  resolvedDependencies: Schema.Array(Dependency),
  internalParameters: Schema.optionalKey(InternalParameters),
});

/** @hime5 msch.provenance.predicate */
const Predicate = Schema.Struct({ buildDefinition: BuildDefinition });

/** @hime5 msch.provenance.statement */
const Statement = Schema.fromJsonString(Schema.Struct({ predicate: Predicate }));

/** @hime5 msch.provenance.envelope */
const Envelope = Schema.Struct({ payload: Schema.String });

/** @hime5 msch.provenance.bundle */
const Bundle = Schema.Struct({ dsseEnvelope: Envelope });

/** @hime5 msch.provenance.attestation */
const Attestation = Schema.Struct({ predicateType: Schema.String, bundle: Bundle });

/** @hime5 msch.provenance.attestations */
const Attestations = Schema.Struct({ attestations: Schema.Array(Attestation) });

const taggedError = Schema.TaggedError;

/** @internal */
export class ProvenanceNotShown extends taggedError<
  ProvenanceNotShown,
  { readonly brand: unique symbol }
>()("ProvenanceNotShown", { message: Schema.String }) {}

/** @internal */
export const untilShown = <Value, Failure, Needs>(
  effect: Effect.Effect<Value, Failure, Needs>,
): Effect.Effect<Value, Failure, Needs> =>
  effect.pipe(
    Effect.retry({
      schedule: Schedule.spaced(SHOW_INTERVAL),
      times: SHOW_TRIES,
      while: Schema.is(ProvenanceNotShown),
    }),
  );

const builtInRepository =
  (repositoryId: Option.Option<string>) =>
  ({ internalParameters }: typeof BuildDefinition.Type): boolean =>
    Option.match(repositoryId, {
      onNone: () => true,
      onSome: (id) =>
        pipe(
          Option.fromUndefinedOr(internalParameters),
          Option.exists(({ github }) => github.repository_id === id),
        ),
    });

/** @internal */
export const commitOf = Effect.fn(function* commitOf(
  repository: string,
  repositoryId: Option.Option<string>,
  payload: string,
) {
  const text = yield* Effect.fromResult(Base64.decodeString(payload));
  const { predicate } = yield* Schema.decodeEffect(Statement)(text);
  return pipe(
    Arr.head(predicate.buildDefinition.resolvedDependencies),
    Option.filter(({ uri }) => Str.includes(`github.com/${repository}@`)(uri)),
    Option.filter(() => builtInRepository(repositoryId)(predicate.buildDefinition)),
    Option.map(({ digest }) => digest.gitCommit),
  );
});

/** @internal */
export const provenanceCommit = Effect.fn(function* provenanceCommit({ name, version }: Version) {
  const repository = yield* repositoryOf;
  const repositoryId = yield* Config.option(Config.String("GITHUB_REPOSITORY_ID"));
  const answer = yield* npmAnswer(`${ATTESTATIONS}${Str.replace("/", "%2f")(name)}@${version}`);
  if (Option.isNone(answer)) {
    return yield* ProvenanceNotShown.make({
      message: `npm says that ${name}@${version} has a provenance attestation but does not show it yet`,
    });
  }
  const { attestations } = yield* HttpClientResponse.schemaBodyJson(Attestations)(answer.value);
  const provenance = Arr.findFirst(attestations, ({ predicateType }) =>
    Str.includes(SLSA)(predicateType),
  );
  if (Option.isNone(provenance)) {
    return Option.none<string>();
  }
  return yield* commitOf(repository, repositoryId, provenance.value.bundle.dsseEnvelope.payload);
});

/** @internal */
export const builtCommit = Effect.fn(function* builtCommit(wanted: Version) {
  const repository = yield* repositoryOf;
  const published = yield* publishedManifest(wanted);
  if (!Option.exists(published, claimsRepository(repository))) {
    return Option.none<string>();
  }
  return yield* provenanceCommit(wanted);
});
