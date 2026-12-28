import type { Edit, Moved } from "./crate-versions.ts";
import { withVersion } from "./json-field.ts";
import type { Package } from "./release-package.ts";

/**
 * @hime5 msch-release.publish.version-raise
 * @internal
 */
export interface Raise extends Moved {
  readonly name: string;
  readonly manifest: Edit;
}

/** @internal */
export const raiseFor =
  (pack: Package) =>
  (to: string): Raise => ({
    name: pack.name,
    directory: pack.directory,
    from: pack.version,
    to,
    manifest: { path: pack.file, text: withVersion(pack.text, to) },
  });
