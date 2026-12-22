import { DEPENDENCY_SECTIONS } from "@r_masseater/glossary";
import { Schema } from "effect";

/** @hime5 msch.dependency-settings.globs */
const GlobsSchema = Schema.Array(Schema.String);

/** @hime5 msch.dependency-settings.fields */
const FieldsSchema = Schema.Array(Schema.Literals(DEPENDENCY_SECTIONS));

/** @hime5 msch.dependency-settings.allowed-dependencies */
const AllowedDependenciesSchema = Schema.Struct({
  workspaces: GlobsSchema,
  dependencies: GlobsSchema,
  fields: Schema.optionalKey(FieldsSchema),
});

/** @hime5 msch.dependency-settings.settings */
export const SettingsSchema = Schema.Struct({
  allowed: Schema.optionalKey(Schema.Record(Schema.String, AllowedDependenciesSchema)),
  banned: Schema.optionalKey(Schema.Record(Schema.String, GlobsSchema)),
  exactDependencies: Schema.optionalKey(Schema.Record(Schema.String, GlobsSchema)),
});

/** @internal */
export type AllowedDependencies = typeof AllowedDependenciesSchema.Type;

/** @internal */
export type DependencyRules = typeof SettingsSchema.Type;
