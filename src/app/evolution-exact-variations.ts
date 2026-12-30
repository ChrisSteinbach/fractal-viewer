/** Exact crossover checks for one variation entry of a transform. */
import { VARIATION_TYPES, type Variation } from "../fractal/types";
import { MAX_VARIATION_WEIGHT } from "./persist-variations";
import {
  enumeration,
  finite,
  finiteOptional,
  object,
  required,
  type Fields,
} from "./evolution-exact-wire";

const VARIATION_FIELDS = {
  type: true,
  weight: true,
  minRadius: true,
  fixedRadius: true,
  boxLimit: true,
  julianPower: true,
  julianDist: true,
  juliascopePower: true,
  juliascopeDist: true,
  curlC1: true,
  curlC2: true,
  bipolarShift: true,
  pdjA: true,
  pdjB: true,
  pdjC: true,
  pdjD: true,
  rectanglesX: true,
  rectanglesY: true,
  rings2Val: true,
  radialBlurAngle: true,
  perspectiveAngle: true,
  perspectiveDist: true,
  superShapeRnd: true,
  superShapeM: true,
  superShapeN1: true,
  superShapeN2: true,
  superShapeN3: true,
  superShapeHoles: true,
  parabolaHeight: true,
  parabolaWidth: true,
  waves2ScaleX: true,
  waves2ScaleY: true,
  waves2FreqX: true,
  waves2FreqY: true,
  disc2Rot: true,
  disc2Twist: true,
  flowerPetals: true,
  flowerHoles: true,
  blobLow: true,
  blobHigh: true,
  blobWaves: true,
  ngonSides: true,
  ngonPower: true,
  ngonCorners: true,
  ngonCircle: true,
  fan2X: true,
  fan2Y: true,
  pieSlices: true,
  pieRotation: true,
  pieThickness: true,
  conicEccentricity: true,
  conicHoles: true,
  splitXSize: true,
  splitYSize: true,
  bent2X: true,
  bent2Y: true,
  wedgeSphAngle: true,
  wedgeSphHole: true,
  wedgeSphCount: true,
  wedgeSphSwirl: true,
  cellSize: true,
  escherBeta: true,
  modulusX: true,
  modulusY: true,
  splitsX: true,
  splitsY: true,
  stripesSpace: true,
  stripesWarp: true,
  whorlInside: true,
  whorlOutside: true,
  fluxSpread: true,
  cpowR: true,
  cpowI: true,
  cpowPower: true,
  curveXAmp: true,
  curveYAmp: true,
  curveXLength: true,
  curveYLength: true,
  lazysusanSpace: true,
  lazysusanTwist: true,
  lazysusanSpin: true,
  lazysusanX: true,
  lazysusanY: true,
  oscilloscopeSeparation: true,
  oscilloscopeFrequency: true,
  oscilloscopeAmplitude: true,
  oscilloscopeDamping: true,
  popcorn2X: true,
  popcorn2Y: true,
  popcorn2C: true,
  separationX: true,
  separationXInside: true,
  separationY: true,
  separationYInside: true,
  wedgeAngle: true,
  wedgeHole: true,
  wedgeCount: true,
  wedgeSwirl: true,
  wedgeJuliaPower: true,
  wedgeJuliaDist: true,
  wedgeJuliaCount: true,
  wedgeJuliaAngle: true,
  augerFreq: true,
  augerWeight: true,
  augerSym: true,
  augerScale: true,
  mobiusReA: true,
  mobiusImA: true,
  mobiusReB: true,
  mobiusImB: true,
  mobiusReC: true,
  mobiusImC: true,
  mobiusReD: true,
  mobiusImD: true,
} satisfies Fields<Variation>;

export function variation(value: unknown, path: string): string {
  const entry = object(value, path, VARIATION_FIELDS);
  const type = enumeration(
    required(entry, "type", path),
    VARIATION_TYPES,
    `${path}.type`,
  );
  const weight = finite(required(entry, "weight", path), `${path}.weight`);
  if (weight < -MAX_VARIATION_WEIGHT || weight > MAX_VARIATION_WEIGHT) {
    throw new RangeError(`${path}.weight is outside its document domain`);
  }
  finiteOptional(entry, "minRadius", path);
  finiteOptional(entry, "fixedRadius", path);
  finiteOptional(entry, "boxLimit", path);
  finiteOptional(entry, "julianPower", path);
  finiteOptional(entry, "julianDist", path);
  finiteOptional(entry, "juliascopePower", path);
  finiteOptional(entry, "juliascopeDist", path);
  finiteOptional(entry, "curlC1", path);
  finiteOptional(entry, "curlC2", path);
  finiteOptional(entry, "bipolarShift", path);
  finiteOptional(entry, "pdjA", path);
  finiteOptional(entry, "pdjB", path);
  finiteOptional(entry, "pdjC", path);
  finiteOptional(entry, "pdjD", path);
  finiteOptional(entry, "rectanglesX", path);
  finiteOptional(entry, "rectanglesY", path);
  finiteOptional(entry, "rings2Val", path);
  finiteOptional(entry, "radialBlurAngle", path);
  finiteOptional(entry, "perspectiveAngle", path);
  finiteOptional(entry, "perspectiveDist", path);
  finiteOptional(entry, "superShapeRnd", path);
  finiteOptional(entry, "superShapeM", path);
  finiteOptional(entry, "superShapeN1", path);
  finiteOptional(entry, "superShapeN2", path);
  finiteOptional(entry, "superShapeN3", path);
  finiteOptional(entry, "superShapeHoles", path);
  finiteOptional(entry, "parabolaHeight", path);
  finiteOptional(entry, "parabolaWidth", path);
  finiteOptional(entry, "waves2ScaleX", path);
  finiteOptional(entry, "waves2ScaleY", path);
  finiteOptional(entry, "waves2FreqX", path);
  finiteOptional(entry, "waves2FreqY", path);
  finiteOptional(entry, "disc2Rot", path);
  finiteOptional(entry, "disc2Twist", path);
  finiteOptional(entry, "flowerPetals", path);
  finiteOptional(entry, "flowerHoles", path);
  finiteOptional(entry, "blobLow", path);
  finiteOptional(entry, "blobHigh", path);
  finiteOptional(entry, "blobWaves", path);
  finiteOptional(entry, "ngonSides", path);
  finiteOptional(entry, "ngonPower", path);
  finiteOptional(entry, "ngonCorners", path);
  finiteOptional(entry, "ngonCircle", path);
  finiteOptional(entry, "fan2X", path);
  finiteOptional(entry, "fan2Y", path);
  finiteOptional(entry, "pieSlices", path);
  finiteOptional(entry, "pieRotation", path);
  finiteOptional(entry, "pieThickness", path);
  finiteOptional(entry, "conicEccentricity", path);
  finiteOptional(entry, "conicHoles", path);
  finiteOptional(entry, "splitXSize", path);
  finiteOptional(entry, "splitYSize", path);
  finiteOptional(entry, "bent2X", path);
  finiteOptional(entry, "bent2Y", path);
  finiteOptional(entry, "wedgeSphAngle", path);
  finiteOptional(entry, "wedgeSphHole", path);
  finiteOptional(entry, "wedgeSphCount", path);
  finiteOptional(entry, "wedgeSphSwirl", path);
  finiteOptional(entry, "cellSize", path);
  finiteOptional(entry, "escherBeta", path);
  finiteOptional(entry, "modulusX", path);
  finiteOptional(entry, "modulusY", path);
  finiteOptional(entry, "splitsX", path);
  finiteOptional(entry, "splitsY", path);
  finiteOptional(entry, "stripesSpace", path);
  finiteOptional(entry, "stripesWarp", path);
  finiteOptional(entry, "whorlInside", path);
  finiteOptional(entry, "whorlOutside", path);
  finiteOptional(entry, "fluxSpread", path);
  finiteOptional(entry, "cpowR", path);
  finiteOptional(entry, "cpowI", path);
  finiteOptional(entry, "cpowPower", path);
  finiteOptional(entry, "curveXAmp", path);
  finiteOptional(entry, "curveYAmp", path);
  finiteOptional(entry, "curveXLength", path);
  finiteOptional(entry, "curveYLength", path);
  finiteOptional(entry, "lazysusanSpace", path);
  finiteOptional(entry, "lazysusanTwist", path);
  finiteOptional(entry, "lazysusanSpin", path);
  finiteOptional(entry, "lazysusanX", path);
  finiteOptional(entry, "lazysusanY", path);
  finiteOptional(entry, "oscilloscopeSeparation", path);
  finiteOptional(entry, "oscilloscopeFrequency", path);
  finiteOptional(entry, "oscilloscopeAmplitude", path);
  finiteOptional(entry, "oscilloscopeDamping", path);
  finiteOptional(entry, "popcorn2X", path);
  finiteOptional(entry, "popcorn2Y", path);
  finiteOptional(entry, "popcorn2C", path);
  finiteOptional(entry, "separationX", path);
  finiteOptional(entry, "separationXInside", path);
  finiteOptional(entry, "separationY", path);
  finiteOptional(entry, "separationYInside", path);
  finiteOptional(entry, "wedgeAngle", path);
  finiteOptional(entry, "wedgeHole", path);
  finiteOptional(entry, "wedgeCount", path);
  finiteOptional(entry, "wedgeSwirl", path);
  finiteOptional(entry, "wedgeJuliaPower", path);
  finiteOptional(entry, "wedgeJuliaDist", path);
  finiteOptional(entry, "wedgeJuliaCount", path);
  finiteOptional(entry, "wedgeJuliaAngle", path);
  finiteOptional(entry, "augerFreq", path);
  finiteOptional(entry, "augerWeight", path);
  finiteOptional(entry, "augerSym", path);
  finiteOptional(entry, "augerScale", path);
  finiteOptional(entry, "mobiusReA", path);
  finiteOptional(entry, "mobiusImA", path);
  finiteOptional(entry, "mobiusReB", path);
  finiteOptional(entry, "mobiusImB", path);
  finiteOptional(entry, "mobiusReC", path);
  finiteOptional(entry, "mobiusImC", path);
  finiteOptional(entry, "mobiusReD", path);
  finiteOptional(entry, "mobiusImD", path);
  return type;
}
