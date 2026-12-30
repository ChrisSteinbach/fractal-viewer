import { MENGER_TWIST_DEFAULTS } from "../fractal/menger-twist";
import { applyScalarControl } from "./control-spec-core";
import { SCALAR_CONTROLS } from "./control-spec";
import { initialState } from "./state-initial";
import { setMengerTwist } from "./state-subjects";

function slider(id: string) {
  const spec = SCALAR_CONTROLS.find((s) => s.id === id);
  if (spec?.kind !== "range") throw new Error("Missing range " + id);
  return spec;
}

describe.each(["chainTwist", "mengerTwist"] as const)(
  "%s coordinates",
  (subject) => {
    it("edits a single axis without changing the other two defaults", () => {
      const before = setMengerTwist(initialState(true), {});
      const rotation = slider(subject + "RotationZSlider");
      const updated = applyScalarControl(before, rotation, "0.25");
      const y =
        subject === "chainTwist" ? 0 : MENGER_TWIST_DEFAULTS.rotation[1];
      expect(updated[subject]?.rotation).toEqual([0, y, 0.25]);
      expect(rotation.numeric.read(updated)).toBe(0.25);
      expect(rotation.label?.text(updated)).toBe("0.25");
    });

    it("writes each 4D plane and offset with the same slider and exact input semantics", () => {
      let state = setMengerTwist(initialState(true), {});
      for (const [suffix, value] of [
        ["XW", 0.11],
        ["YW", 0.22],
        ["ZW", 0.33],
        ["WOffset", 0.44],
      ] as const) {
        const row = slider(subject + suffix + "Slider");
        const next = applyScalarControl(state, row, value, "number");
        expect(applyScalarControl(state, row, String(value))).toEqual(next);
        state = next;
      }
      expect(state[subject]?.w).toEqual({
        rotation: { xw: 0.11, yw: 0.22, zw: 0.33 },
        offset: 0.44,
      });
    });
  },
);

it("clears a neutral chain but keeps an enabled Menger sponge", () => {
  const initial = setMengerTwist(initialState(true), {});
  const chain = slider("chainTwistRotationYSlider");
  const twisted = applyScalarControl(initial, chain, "0.3");
  const flat = applyScalarControl(twisted, chain, "0");
  expect(flat.chainTwist).toBeUndefined();
  const sponge = applyScalarControl(
    flat,
    slider("mengerTwistRotationYSlider"),
    "0",
  );
  expect(sponge.mengerTwist?.rotation).toEqual([0, 0, 0]);
});
