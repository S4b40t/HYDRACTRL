import { expect, test } from "bun:test";
import { beginRun, resetOutputs } from "./lifecycle.js";
import { executeSketch } from "./sketchRunner.js";
test("replaced source textures and late media are released", () => {
  let released = 0,
    finish;
  const texture = () => ({
    destroy() {
      released++;
    },
  });
  const source = {
    tex: texture(),
    clear() {
      this.tex = texture();
    },
    initImage() {
      finish = () => {
        this.tex = texture();
      };
    },
  };
  const h = {
    s: [source],
    hush() {
      source.clear();
    },
  };
  resetOutputs(h);
  source.initImage();
  resetOutputs(h);
  const current = source.tex;
  finish();
  expect(released).toBe(3);
  expect(source.tex).toBe(current);
});
test("B1 both framebuffer halves, target only", () => {
  function fake() {
    return {
      hush() {},
      o: Array.from({ length: 4 }, () => ({
        fbos: [{}, {}],
        regl: {
          clear({ framebuffer, color }) {
            framebuffer.color = color;
          },
        },
      })),
    };
  }
  const a = fake(),
    b = fake();
  resetOutputs(a);
  expect(a.o.flatMap((o) => o.fbos.map((f) => f.color))).toEqual(Array(8).fill([0, 0, 0, 0]));
  expect(b.o[0].fbos[0].color).toBeUndefined();
});
test("B2 B3 stale guards, shader reuse and partial cleanup", async () => {
  let n = 0;
  const h = {
    hush() {},
    synth: {
      setFunction() {
        n++;
      },
    },
  };
  const first = beginRun(h);
  first.setFunction({ name: "x" });
  const old = first.runtime.guard(() => n++);
  for (let i = 0; i < 100; i++) beginRun(h).setFunction({ name: "x" });
  old();
  expect(n).toBe(1);
  expect(() => beginRun(h).setFunction({ name: "x", glsl: "other" })).toThrow();
  await executeSketch(h, {
    main: 'hydractrl.runtime.onDispose(()=>hydra.cleaned=true); throw Error("fixture")',
  });
  expect(h.cleaned).toBe(true);
});
