import { Array as Arr, Config, Effect, Option, Schema, String as Str, pipe } from "effect";
import { Base64 } from "effect/encoding";
import { HttpClient, HttpClientResponse } from "effect/http";

/** @hime5 msch.provenance.attestations-url */
const ATTESTATIONS = "https://registry.npmjs.org/-/npm/v1/attestations/";

/** @hime5 msch.provenance.slsa-predicate */
const SLSA = "slsa.dev/provenance";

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

/**
 * @hime5 msch.provenance.version
 * @internal
 */
export interface Version {
  readonly name: string;
  readonly version: string;
}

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
export const commitOf =
  (repository: string, repositoryId: Option.Option<string>) =>
  (payload: string): Effect.Effect<Option.Option<string>> =>
    pipe(
      Base64.decodeString(payload),
      Effect.fromResult,
      Effect.flatMap(Schema.decodeEffect(Statement)),
      Effect.map(({ predicate }) =>
        pipe(
          Arr.head(predicate.buildDefinition.resolvedDependencies),
          Option.filter(({ uri }) => Str.includes(`github.com/${repository}@`)(uri)),
          Option.filter(() => builtInRepository(repositoryId)(predicate.buildDefinition)),
          Option.map(({ digest }) => digest.gitCommit),
        ),
      ),
      Effect.orElseSucceed(() => Option.none<string>()),
    );

/** @internal */
export const provenanceCommit = Effect.fn(function* provenanceCommit({ name, version }: Version) {
  const client = yield* HttpClient.HttpClient;
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  const repositoryId = yield* Config.option(Config.String("GITHUB_REPOSITORY_ID"));
  const url = `${ATTESTATIONS}${Str.replace("/", "%2f")(name)}@${version}`;
  const found = yield* HttpClient.filterStatusOk(client)
    .get(url)
    .pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(Attestations)),
      Effect.map(({ attestations }) =>
        Arr.findFirst(attestations, ({ predicateType }) => Str.includes(SLSA)(predicateType)),
      ),
      Effect.orElseSucceed(() => Option.none<(typeof Attestations.Type.attestations)[number]>()),
    );
  if (Option.isNone(found)) {
    return Option.none<string>();
  }
  return yield* commitOf(repository, repositoryId)(found.value.bundle.dsseEnvelope.payload);
});
