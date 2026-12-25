import { deriveEvolutionSeed } from "./evolution-seed";

describe("deriveEvolutionSeed", () => {
  it("keeps the seed a retained child was made with", () => {
    expect(
      deriveEvolutionSeed([
        "crossover-v1",
        "primary",
        "secondary",
        0x51a7cafe,
        3,
        2,
        "geometry",
        "slot:0",
      ]),
    ).toBe(3898342118);
  });

  it("tells lists apart that read alike when joined", () => {
    expect(deriveEvolutionSeed(["ab", "c"])).not.toBe(
      deriveEvolutionSeed(["a", "bc"]),
    );
  });
});
