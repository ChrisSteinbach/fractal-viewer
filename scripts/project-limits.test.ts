import {
  LONG_FUNCTION,
  measureProject,
  readSources,
  REPEATED_BLOCK,
} from "./source-measures.ts";

/**
 * WHAT HOLDS FOR THE PROJECT AS A WHOLE. Every change can be fine for what it is
 * meant to do while the project gets worse. When only the size of a file had a
 * limit, the files over 1,000 lines went from 35 to none in four days, and those
 * that import each other in a circle from 12 to 80, because nothing looked.
 *
 * So these limits judge the project and not the change. A change that goes over
 * one makes room in the same pull request, in the part it works on or in any
 * other. Raising a limit is for the owner to decide.
 * `source-size.test.ts` holds the size of each file, and `eslint.config.mjs`
 * which files may use Three.js, a package or the web page. The reasons are
 * in `docs/architecture.md` ("What holds for the whole project").
 */

/** The one circle left. Surface's drawing is one class, and the functions of
 * these seven other files work on the same changeable fields of it. Moving the
 * type they share would hide that and mend nothing. */
const SURFACE_DRAWING = [
  "src/surface/surface-scene-capture.ts",
  "src/surface/surface-scene-compute.ts",
  "src/surface/surface-scene-core.ts",
  "src/surface/surface-scene-preview.ts",
  "src/surface/surface-scene-pump.ts",
  "src/surface/surface-scene-settle.ts",
  "src/surface/surface-scene-systems.ts",
  "src/surface/surface-scene.ts",
];

/** Per cent of the code that may be inside a long function. */
const LONG_SHARE = 20.5;
/** Per cent of the code that may stand in two places. A 3D file and its 4D twin
 * may repeat each other, and that is not counted. */
const REPEATED_SHARE = 9;
/** How far a share may fall below its limit before the limit has to follow. */
const ROOM = 1.5;

const OWNER = "Raising the limit is for the owner to decide.";
const percent = (share: number) => `${share.toFixed(2)}%`;

// Here and not in a test, because it takes seconds and a test has a time limit.
const project = measureProject(readSources());

describe("the project as a whole", () => {
  it("has no files that import each other in a circle", () => {
    const known = SURFACE_DRAWING.join();
    const others = project.circles.filter(
      ({ files }) => files.join() !== known,
    );
    expect(
      others,
      "These files import each other in a circle, so none of them can be " +
        "changed, moved or tested without the others. A type counts too. Put " +
        "what both sides need into the lower file, or into one below both.",
    ).toEqual([]);
    expect(
      project.circles,
      "The circle of Surface's drawing is open: take SURFACE_DRAWING out of " +
        "this test, so that it stays open.",
    ).toHaveLength(1);
  });

  it("loads no file that leads back to itself", () => {
    expect(
      project.loadedCircles,
      "Loading one of these files loads the others and then itself again, " +
        "before it is ready.",
    ).toEqual([]);
  });

  it("takes each name from the file that defines it", () => {
    expect(
      project.passedOn,
      "These files pass on what another file defines, and whoever takes it from " +
        "them depends on all they load. Let each user import it from the file " +
        "that defines it.",
    ).toEqual([]);
  });

  it("takes nothing that is not there", () => {
    expect(
      project.notThere,
      "These files take, or replace in a test, a file or a name that is not " +
        "there. The type checker does not look at plain scripts, at the text of " +
        "a page that a script makes, or at what a test replaces.",
    ).toEqual([]);
  });

  it("exports nothing that nobody uses", () => {
    expect(project.unused, "Nobody uses these exports. Delete them.").toEqual(
      [],
    );
  });

  it("keeps the share of its code in long functions", () => {
    const { longShare, long } = project;
    expect(
      longShare,
      `${percent(longShare)} of the code is in functions of more than ` +
        `${String(LONG_FUNCTION)} lines, and ${percent(LONG_SHARE)} may be. ` +
        "Take a part out of the function you are working on, or of another " +
        `one. ${OWNER} The longest:\n` +
        long
          .slice(0, 10)
          .map(({ name, lines, path }) => `${String(lines)} ${name} (${path})`)
          .join("\n"),
    ).toBeLessThanOrEqual(LONG_SHARE);
    expect(
      longShare,
      `Only ${percent(longShare)} of the code is in long functions any more. ` +
        "Lower LONG_SHARE in this test to just above that, so that it stays so.",
    ).toBeGreaterThanOrEqual(LONG_SHARE - ROOM);
  });

  it("keeps the share of its code that stands in two places", () => {
    const { repeatedShare, repeated } = project;
    expect(
      repeatedShare,
      `${percent(repeatedShare)} of the code stands in two places, in blocks of ` +
        `${String(REPEATED_BLOCK)} lines or more, and ` +
        `${percent(REPEATED_SHARE)} may. Give the code you copied one home that ` +
        `both places import, or some other code. ${OWNER} The most is here:\n` +
        repeated
          .slice(0, 10)
          .map(({ files, lines }) => `${String(lines)} lines: ${files}`)
          .join("\n"),
    ).toBeLessThanOrEqual(REPEATED_SHARE);
    expect(
      repeatedShare,
      `Only ${percent(repeatedShare)} of the code stands in two places any ` +
        "more. Lower REPEATED_SHARE in this test to just above that, so that it " +
        "stays so.",
    ).toBeGreaterThanOrEqual(REPEATED_SHARE - ROOM);
  });
});
