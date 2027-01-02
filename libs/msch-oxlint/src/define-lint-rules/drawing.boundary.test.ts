import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Context, Layer, ManagedRuntime, Option, Record, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { afterAll, describe, it } from "vite-plus/test";

import { mschLintPlugin } from "./plugin.ts";

/** @hime5 msch.test.drawing.name */
const NAME = "plain-function-is-pure";

/** @hime5 msch.test.drawing.vector-library */
const VECTOR_LIBRARY = `export declare class Vector3 {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number): this;
  copy(from: Vector3): this;
}
export declare class BufferAttribute {
  readonly array: Float32Array;
  needsUpdate: boolean;
}
export declare class BufferGeometry {
  getAttribute(name: string): BufferAttribute;
}
export declare class Mesh {
  readonly geometry: BufferGeometry;
  readonly position: Vector3;
  visible: boolean;
}
export declare function deinterleaveGeometry(geometry: BufferGeometry): void;
`;

/** @hime5 msch.test.drawing.tsconfig */
const TSCONFIG =
  '{ "compilerOptions": { "strict": true, "module": "preserve", "moduleResolution": "bundler", "target": "esnext", "noEmit": true } }';

class FixtureRoot extends Context.Service<FixtureRoot, string>()(
  "@r_masseater/msch-oxlint/define-lint-rules/drawing.boundary.test/FixtureRoot",
) {}

/** @hime5 msch.test.drawing.live */
const live = Layer.effect(
  FixtureRoot,
  directoryWith({
    "tsconfig.json": TSCONFIG,
    "package.json": '{ "name": "garage" }',
    "node_modules/@types/three/package.json": '{ "name": "@types/three", "types": "index.d.ts" }',
    "node_modules/@types/three/index.d.ts": VECTOR_LIBRARY,
    "node_modules/engine/package.json": '{ "name": "engine", "types": "index.d.ts" }',
    "node_modules/engine/index.d.ts": "export declare class Motor { running: boolean; }\n",
    "libs/effect-three/tsconfig.json": TSCONFIG,
    "libs/effect-three/package.json": '{ "name": "@r_masseater/effect-three" }',
  }),
).pipe(Layer.provide(fixtureLayer));

/** @hime5 msch.test.drawing.runtime */
const runtime = ManagedRuntime.make(live);

/** @hime5 msch.test.drawing.root */
const ROOT = await runtime.runPromise(FixtureRoot);

afterAll(() => runtime.dispose());

RuleTester.describe = (text, run): void => {
  describe(text, () => {
    run();
  });
};
RuleTester.it = (text, run): void => {
  it(text, () => {
    run();
  });
};

/** @hime5 msch.test.drawing.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.drawing.declarations */
const DECLARATIONS = `import { Mesh, Vector3, deinterleaveGeometry } from "three";
import type { BufferGeometry } from "three";
import type { Motor } from "engine";
declare const Effect: {
  readonly void: object;
  readonly succeed: (value: boolean) => object;
  readonly runFork: (effect: object) => object;
  readonly runSync: (effect: object) => boolean;
};
interface Car { readonly body: { readonly mesh: Mesh }; shown: Mesh | undefined; speed: number }
interface Store { readonly save: (car: Car) => void; readonly state: { count: number } }
`;

const source = (code: string): string => `${DECLARATIONS}${code}\n`;

/** @hime5 msch.test.drawing.valid */
const VALID: Readonly<Record<string, string>> = {
  "a write to an object of three":
    "export const turn = (mesh: Mesh): void => { mesh.visible = true; mesh.position.x += 1; };",
  "a command of an object of three":
    "export function move(mesh: Mesh, to: Vector3): void { mesh.position.copy(to); }",
  "a function of three":
    "export const split = (geometry: BufferGeometry): void => { deinterleaveGeometry(geometry); };",
  "an object inside a type of its own":
    "export const steer = (car: Car): void => { car.body.mesh.position.set(car.speed, 0, 0); };",
  "a replaced object": "export const show = (car: Car): void => { car.shown = car.body.mesh; };",
  "a subclass": `class Wheel extends Mesh { readonly size: number = 1; }
export const roll = (wheel: Wheel): void => { wheel.position.x = wheel.size; };`,
  "the vertices of a geometry": `export const lift = (mesh: Mesh): void => {
  const attribute = mesh.geometry.getAttribute("position");
  const { array } = attribute;
  for (let index = 0; index < array.length; index += 1) { array[index] = 1; }
  attribute.needsUpdate = true;
};`,
  "each of many": `export const hide = (cars: readonly Car[]): void => {
  for (const { body } of cars) { body.mesh.visible = false; }
  cars.forEach(({ body }) => { body.mesh.visible = false; });
};`,
  "values of its own on the way": `export const place = (mesh: Mesh): void => {
  const seen = new Set<number>();
  let count = 0;
  count += 1;
  seen.add(count);
  const put = (x: number): void => { mesh.position.x = x; };
  put(seen.size);
};`,
  "a function that only passes the object on": `const turn = (mesh: Mesh): void => { mesh.visible = true; };
export const draw = (car: Car): void => { turn(car.body.mesh); };`,
  canvas:
    'export const paint = (canvas: HTMLCanvasElement, context: CanvasRenderingContext2D): void => { canvas.width = 2; context.fillStyle = "red"; context.fillRect(0, 0, 1, 1); };',
  WebGL:
    "export const clear = (gl: WebGL2RenderingContext | undefined): void => { gl?.clear(gl.COLOR_BUFFER_BIT); };",
  WebGPU:
    "export const send = (device: GPUDevice, buffer: GPUBuffer): void => { const data = new Float32Array(4); data.set([1]); device.queue.writeBuffer(buffer, 0, data); };",
};

/** @hime5 msch.test.drawing.invalid */
const INVALID: Readonly<
  Record<string, { readonly code: string; readonly messageIds: readonly string[] }>
> = {
  "a throw next to drawing": {
    code: 'export const turn = (mesh: Mesh): void => { if (mesh.visible) { throw new Error("shown"); } mesh.visible = true; };',
    messageIds: ["throws"],
  },
  "a null next to drawing": {
    code: "export const turn = (mesh: Mesh): Mesh | null => { mesh.visible = true; return null; };",
    messageIds: ["nullable"],
  },
  "a run next to drawing": {
    code: "export const turn = (mesh: Mesh): void => { mesh.visible = Effect.runSync(Effect.succeed(true)); };",
    messageIds: ["runsEffect"],
  },
  "a discarded run next to drawing": {
    code: "export const turn = (mesh: Mesh): void => { mesh.visible = true; Effect.runFork(Effect.void); };",
    messageIds: ["noValue", "runsEffect"],
  },
  "a read of an object of three": {
    code: "export const look = (mesh: Mesh): void => { mesh.position; };",
    messageIds: ["noValue"],
  },
  "a write to a type of its own next to drawing": {
    code: "export const drive = (car: Car): void => { car.speed = 1; car.body.mesh.visible = true; };",
    messageIds: ["noValue"],
  },
  "a write under another name next to drawing": {
    code: "export const drive = (car: Car): void => { const same = car; same.speed = 1; car.body.mesh.visible = true; };",
    messageIds: ["noValue"],
  },
  "a write to a given collection next to drawing": {
    code: "export const keep = (mesh: Mesh, seen: Map<string, Mesh>): void => { mesh.visible = true; seen.set('a', mesh); };",
    messageIds: ["noValue"],
  },
  "a command of its own next to drawing": {
    code: "export const keep = (car: Car, store: Store): void => { car.body.mesh.visible = true; store.save(car); };",
    messageIds: ["noValue"],
  },
  "a given function next to drawing": {
    code: "export const keep = (mesh: Mesh, save: (mesh: Mesh) => void): void => { mesh.visible = true; save(mesh); };",
    messageIds: ["noValue"],
  },
  "a command of the page next to drawing": {
    code: 'export const keep = (mesh: Mesh): void => { mesh.visible = true; localStorage.setItem("shown", "1"); };',
    messageIds: ["noValue"],
  },
  "a command of the page in a callback": {
    code: 'export const keep = (meshes: readonly Mesh[]): void => { meshes.forEach((mesh) => { mesh.visible = true; localStorage.setItem("shown", "1"); }); };',
    messageIds: ["noValue"],
  },
  "a change of the module next to drawing": {
    code: "let frame = 0;\nexport const tick = (mesh: Mesh): void => { frame += 1; mesh.position.x = frame; };",
    messageIds: ["noValue", "moduleState"],
  },
  "a listener on a drawn object": {
    code: 'export const watch = (canvas: HTMLCanvasElement, mesh: Mesh): void => { mesh.visible = true; canvas.addEventListener("click", () => {}); };',
    messageIds: ["noValue"],
  },
  "a method put on every canvas": {
    code: "export const patch = (canvas: HTMLCanvasElement): void => { canvas.width = 1; HTMLCanvasElement.prototype.getContext = canvas.getContext; };",
    messageIds: ["noValue"],
  },
  "another part of the page": {
    code: 'export const label = (canvas: HTMLCanvasElement, text: HTMLElement): void => { canvas.width = 1; text.textContent = "one"; };',
    messageIds: ["noValue"],
  },
  "a function that passes the object to another effect": {
    code: `const keep = (mesh: Mesh): void => { mesh.visible = true; localStorage.setItem("shown", "1"); };
export const draw = (mesh: Mesh): void => { mesh.visible = false; keep(mesh); };`,
    messageIds: ["noValue", "noValue"],
  },
  "an object of another package": {
    code: "export const start = (mesh: Mesh, motor: Motor): void => { mesh.visible = true; motor.running = true; };",
    messageIds: ["noValue"],
  },
  "a type of its own with the same name": {
    code: "interface Canvas { width: number }\nexport const widen = (canvas: Canvas): void => { canvas.width = 1; };",
    messageIds: ["noValue"],
  },
};

/** @hime5 msch.test.drawing.package-source */
const PACKAGE_SOURCE = "interface Node3 { visible: boolean }\n";

tester.run(
  NAME,
  pipe(
    Record.get(mschLintPlugin.rules, NAME),
    Option.getOrThrowWith(() => new Error(`rule ${NAME} is missing`)),
  ),
  {
    valid: [
      ...pipe(
        Record.toEntries(VALID),
        Arr.map(([name, code]) => ({ name, code: source(code), filename: `${ROOT}/file.ts` })),
      ),
      {
        name: "a type of effect-three inside its own package",
        code: `${PACKAGE_SOURCE}export const show = (node: Node3): void => { node.visible = true; };\n`,
        filename: `${ROOT}/libs/effect-three/file.ts`,
      },
    ],
    invalid: [
      ...pipe(
        Record.toEntries(INVALID),
        Arr.map(([name, { code, messageIds }]) => ({
          name,
          code: source(code),
          filename: `${ROOT}/file.ts`,
          errors: pipe(
            messageIds,
            Arr.map((messageId) => ({ messageId })),
          ),
        })),
      ),
      {
        name: "another effect inside the package of effect-three",
        code: `${PACKAGE_SOURCE}export const show = (node: Node3): void => { node.visible = true; localStorage.clear(); };\n`,
        filename: `${ROOT}/libs/effect-three/file.ts`,
        errors: [{ messageId: "noValue" }],
      },
    ],
  },
);
