import { glassCamera } from "../fractal/glass-optics";
import { lightFrom } from "../fractal/vec";
import { glassLens, glassRoom } from "./glass-room";
import { initialState, setGlass, type AppState } from "./state";

const ball = { center: [0, 0, 0] as [number, number, number], extent: 2 };
const camera = glassCamera([0, 0, 5], [0, 0, 0], [0, 1, 0], 60);

/** A scene whose light, fog and backdrop are all its own. */
function authored(surroundings: "studio" | "scene"): AppState {
  const state = setGlass(initialState(true), { surroundings });
  return {
    ...state,
    fogDensity: 1.5,
    fogTint: "#ff0000",
    fogTintStrength: 0.4,
    surface: {
      ...state.surface,
      lightAzimuth: -40,
      lightElevation: 12,
      ambient: 0.6,
      envLight: 0.9,
    },
  };
}

function withLens(focus?: [number, number, number]): AppState {
  const state = initialState(true);
  return {
    ...state,
    surface: { ...state.surface, depthOfField: true, focus },
  };
}

describe("what stands around rounded glass", () => {
  it("keeps the studio's own light, fog and sky whatever the scene has", () => {
    const plain = setGlass(initialState(true), {});
    expect(glassRoom(authored("studio"), ball)).toEqual(glassRoom(plain, ball));
    expect(glassRoom(plain, ball).light).toBeUndefined();
    expect(glassRoom(plain, ball).fog).toBeUndefined();
  });

  it("stands in the scene's light and fog with its own surroundings", () => {
    const { light, fog } = glassRoom(authored("scene"), ball);
    expect(light).toEqual({
      direction: lightFrom(-40, 12),
      ambient: 0.6,
      environment: 0.9,
    });
    expect(fog).toEqual({ density: 1.5, tint: [1, 0, 0], strength: 0.4 });
  });
});

describe("the lens in front of rounded glass", () => {
  it("is a pinhole until the scene has Depth of Field", () => {
    expect(glassLens(initialState(true), camera, ball.center)).toBeUndefined();
  });

  it("is sharp at the middle of the shape, or at the picked place", () => {
    expect(glassLens(withLens(), camera, ball.center)?.focus).toBeCloseTo(5);
    expect(
      glassLens(withLens([0.5, 0, 2]), camera, ball.center)?.focus,
    ).toBeCloseTo(3);
  });

  it("blurs what is far off by the same share of the picture from anywhere", () => {
    const blur = (focus: [number, number, number]) => {
      const lens = glassLens(withLens(focus), camera, ball.center)!;
      return lens.radius / lens.focus;
    };
    expect(blur([0, 0, 4])).toBeCloseTo(blur([0, 0, -20]), 12);
  });

  it("closes for a place behind the camera", () => {
    expect(glassLens(withLens([0, 0, 9]), camera, ball.center)).toBeUndefined();
  });
});
