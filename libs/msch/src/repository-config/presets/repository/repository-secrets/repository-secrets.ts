import { recommended } from "@r_masseater/h56m-rules";
import { Array as Arr, pipe } from "effect";
import type { UserConfig } from "vite-plus";

/** @hime5 msch.repository-secrets.public-lines */
const PUBLIC_LINES = [
  String.raw`\b\w*DISCORD_\w*ID = "[0-9]{17,20}"`,
  String.raw`untrusted comment: minisign public key: [0-9A-F]{16}`,
];

/** @hime5 msch.repository-secrets.exempt-paths */
const EXEMPT_PATHS = [String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor|patches/crates)/`];

const anyOf =
  (subject: string) =>
  (patterns: readonly string[]): readonly string[] => {
    if (Arr.isReadonlyArrayEmpty(patterns)) {
      return [];
    }
    const listed = pipe(
      patterns,
      Arr.map((pattern) => `\`${pattern}\``),
      Arr.join(", "),
    );
    return [`matchesAny(${subject}, [${listed}])`];
  };

/** @internal */
export const SECRETS: NonNullable<UserConfig["h56m"]> = {
  extends: [recommended()],
  filter: pipe(
    [...anyOf("finding.line")(PUBLIC_LINES), ...anyOf(`attributes["path"]`)(EXEMPT_PATHS)],
    Arr.join(" || "),
  ),
};
