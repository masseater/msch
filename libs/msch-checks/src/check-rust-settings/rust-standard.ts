import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { Array as Arr, Predicate, pipe } from "effect";

/** @hime5 msch.rust-standard.deny */
const DENY = "deny";

/** @hime5 msch.rust-standard.allow */
const ALLOW = "allow";

/** @hime5 msch.rust-standard.group */
const GROUP = { level: DENY, priority: -1 } as const;

/** @hime5 msch.rust-standard.setting */
export type RustSetting =
  | string
  | number
  | boolean
  | readonly string[]
  | Readonly<{ level: string; priority: number }>;

/** @hime5 msch.rust-standard.table */
export interface RustTable {
  readonly path: readonly string[];
  readonly entries: Readonly<Record<string, RustSetting>>;
}

/** @hime5 msch.rust-standard.tables */
export const RUST_TABLES: readonly RustTable[] = [
  {
    path: ["workspace", "lints", "rust"],
    entries: {
      unsafe_code: DENY,
      ambiguous_negative_literals: DENY,
      elided_lifetimes_in_paths: DENY,
      explicit_outlives_requirements: DENY,
      macro_use_extern_crate: DENY,
      non_ascii_idents: DENY,
      redundant_imports: DENY,
      redundant_lifetimes: DENY,
      single_use_lifetimes: DENY,
      trivial_casts: DENY,
      trivial_numeric_casts: DENY,
      unit_bindings: DENY,
      unused_import_braces: DENY,
      unused_lifetimes: DENY,
      unused_qualifications: DENY,
    },
  },
  {
    path: ["workspace", "lints", "clippy"],
    entries: {
      pedantic: GROUP,
      nursery: GROUP,
      clone_on_ref_ptr: DENY,
      dbg_macro: DENY,
      get_unwrap: DENY,
      if_then_some_else_none: DENY,
      needless_raw_strings: DENY,
      rc_buffer: DENY,
      todo: DENY,
      unimplemented: DENY,
      unused_result_ok: DENY,
      missing_errors_doc: ALLOW,
      missing_panics_doc: ALLOW,
      suboptimal_flops: ALLOW,
    },
  },
  { path: ["profile", "dev"], entries: { debug: 0, incremental: false } },
  {
    path: ["profile", "release"],
    entries: { "codegen-units": 1, lto: "fat", strip: "symbols" },
  },
];

/** @hime5 msch.rust-standard.cargo-config */
export const CARGO_CONFIG_TABLES: readonly RustTable[] = [
  {
    path: ["env", "COMPILER_PATH"],
    entries: { value: `${NODE_MODULES_DIRECTORY}/.bin`, relative: true },
  },
  {
    path: ["target", 'cfg(target_os = "linux")'],
    entries: { rustflags: ["-Clink-arg=-fuse-ld=mold"] },
  },
];

export const settingText = (value: RustSetting): string => {
  if (Predicate.isString(value)) {
    return `"${value}"`;
  }
  if (Predicate.isNumber(value) || Predicate.isBoolean(value)) {
    return String(value);
  }
  if ("level" in value) {
    return `{ level = "${value.level}", priority = ${String(value.priority)} }`;
  }
  const entries = pipe(
    value,
    Arr.map((entry) => `"${entry}"`),
    Arr.join(", "),
  );
  return `[${entries}]`;
};
