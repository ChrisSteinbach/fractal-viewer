import { transformDraft, publishTransform } from "./editor-draft";
import type { Transform, Variation } from "../fractal/types";

const map: Transform = {
  id: 1,
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [-0.7, 0.5, 0.5],
};

it("detaches a W post from the original map and each published edit", () => {
  const source = { ...map, w: { post: { rotation: { xw: 0.1 } } } };
  const draft = transformDraft(source);
  draft.geometry.w!.post!.rotation!.xw = 0.2;
  const edit = publishTransform(draft, 1, []);
  draft.geometry.w!.post!.rotation!.xw = 0.3;
  expect(source.w.post.rotation.xw).toBe(0.1);
  expect(edit.geometry.w?.post?.rotation?.xw).toBe(0.2);
});

it("distinguishes removing a post from editing a flat map that has never had one", () => {
  const draft = transformDraft(map);
  expect(publishTransform(draft, 0, []).geometry).not.toHaveProperty("post");
  draft.postTouched = true;
  const edit = publishTransform(draft, 0, []);
  expect(edit.geometry).toHaveProperty("post", undefined);
  expect(edit.geometry).not.toHaveProperty("w");
});

it("publishes an independent final lens blend with only the lens fields", () => {
  const draft = transformDraft({
    ...map,
    opacity: 0.25,
    weight: 7,
    colorIndex: 0.6,
    colorSpeed: 0,
    finish: { specular: 0.1 },
  });
  const blend: Variation[] = [{ type: "swirl", weight: 2 }];
  const edit = publishTransform(draft, "final", blend);
  blend[0].weight = 3;
  expect(edit).toStrictEqual({
    target: "final",
    geometry: {
      position: map.position,
      rotation: map.rotation,
      scale: map.scale,
      shear: [0, 0, 0],
      colorIndex: 0.6,
      variations: [{ type: "swirl", weight: 2 }],
    },
  });
});
