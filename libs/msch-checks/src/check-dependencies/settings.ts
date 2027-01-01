import { Schema } from "effect";

/** @hime5 msch.dependency-settings.globs */
const GlobsSchema = Schema.Array(Schema.String);

/** @hime5 msch.dependency-settings.settings */
export const SettingsSchema = Schema.Struct({
  banned: Schema.optionalKey(Schema.Record(Schema.String, GlobsSchema)),
  exactDependencies: Schema.optionalKey(Schema.Record(Schema.String, GlobsSchema)),
});

/**
 * @hime5 msch.dependency-settings.allowed-dependencies
 * @internal
 */
export interface AllowedDependencies {
  readonly workspaces: readonly string[];
  readonly dependencies: readonly string[];
}

/**
 * @hime5 msch.check-dependencies.rules
 * @internal
 */
export type DependencyRules = typeof SettingsSchema.Type & {
  readonly allowed?: Readonly<Record<string, AllowedDependencies>>;
};
