import { Array as Arr, Config, Effect, Option, Schema, String as Str, pipe } from "effect";
import { Base64 } from "effect/encoding";
import { HttpClient, HttpClientResponse } from "effect/http";

/**
 * npm registry endpoint that lists the signed attestations published with a package version.
 * @hime5 msch.provenance.attestations-url
 */
const ATTESTATIONS = "https://registry.npmjs.org/-/npm/v1/attestations/";

/**
 * Recognizes the predicate type of an SLSA build provenance attestation among the others npm
 * stores.
 * @hime5 msch.provenance.slsa-predicate
 */
const SLSA = /slsa\.dev\/provenance/u;

/** Hash part of a resolved build input, carrying the git commit it was built from. */
const Digest = Schema.Struct({ gitCommit: Schema.String });

/** A build input recorded in provenance: its source URI and the commit digest. */
const Dependency = Schema.Struct({ uri: Schema.String, digest: Digest });

/** Part of the provenance predicate that lists the resolved inputs of the build. */
const BuildDefinition = Schema.Struct({ resolvedDependencies: Schema.Array(Dependency) });

/** Body of an SLSA provenance statement, read only for its build definition. */
const Predicate = Schema.Struct({ buildDefinition: BuildDefinition });

/** In-toto statement decoded from the JSON text inside a DSSE payload. */
const Statement = Schema.fromJsonString(Schema.Struct({ predicate: Predicate }));

/** DSSE envelope holding the base64 statement that was signed. */
const Envelope = Schema.Struct({ payload: Schema.String });

/** Sigstore bundle of one attestation, read only for its envelope. */
const Bundle = Schema.Struct({ dsseEnvelope: Envelope });

/** One attestation npm stores for a package version, with its predicate type and signed bundle. */
const Attestation = Schema.Struct({ predicateType: Schema.String, bundle: Bundle });

/** Response of the npm attestations endpoint for a package version. */
const Attestations = Schema.Struct({ attestations: Schema.Array(Attestation) });

/**
 * A published package release, named by package and version.
 * @internal
 */
export interface Version {
  readonly name: string;
  readonly version: string;
}

/**
 * Reads the git commit a provenance payload says was built, when the build came from the given
 * repository.
 * @internal
 */
export const commitOf =
  (repository: string) =>
  (payload: string): Effect.Effect<Option.Option<string>> =>
    pipe(
      Base64.decodeString(payload),
      Effect.fromResult,
      Effect.flatMap(Schema.decodeEffect(Statement)),
      Effect.map(({ predicate }) =>
        pipe(
          Arr.head(predicate.buildDefinition.resolvedDependencies),
          Option.filter(({ uri }) => Str.includes(`github.com/${repository}@`)(uri)),
          Option.map(({ digest }) => digest.gitCommit),
        ),
      ),
      Effect.orElseSucceed(() => Option.none<string>()),
    );

/**
 * Looks up which commit of the current GitHub repository a published package version was built
 * from, through its npm provenance.
 * @internal
 */
export const provenanceCommit = Effect.fn("publish.provenanceCommit")(function* provenanceCommit({
  name,
  version,
}: Version) {
  const client = yield* HttpClient.HttpClient;
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  const url = `${ATTESTATIONS}${Str.replace("/", "%2f")(name)}@${version}`;
  const found = yield* HttpClient.filterStatusOk(client)
    .get(url)
    .pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(Attestations)),
      Effect.map(({ attestations }) =>
        Arr.findFirst(attestations, ({ predicateType }) => SLSA.test(predicateType)),
      ),
      Effect.orElseSucceed(() => Option.none<(typeof Attestations.Type.attestations)[number]>()),
    );
  if (Option.isNone(found)) {
    return Option.none<string>();
  }
  return yield* commitOf(repository)(found.value.bundle.dsseEnvelope.payload);
});
