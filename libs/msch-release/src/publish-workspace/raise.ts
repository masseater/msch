import type { Edit, Moved } from "./crate-versions.ts";
import { withVersion } from "./json-field.ts";
import type { Package } from "./release-package.ts";

/**
 * @hime5 msch.publish.version-raise
 * @internal
 */
export interface Raise extends Moved {
  readonly name: string;
  readonly manifest: Edit;
  readonly reasons: readonly string[];
}

/** @internal */
export const raiseFor =
  (pack: Package, reasons: readonly string[]) =>
  (to: string): Raise => ({
    name: pack.name,
    directory: pack.directory,
    from: pack.version,
    to,
    reasons,
    manifest: { path: pack.file, text: withVersion(pack.text, to) },
  });
