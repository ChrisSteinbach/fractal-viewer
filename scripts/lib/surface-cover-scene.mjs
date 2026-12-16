/**
 * The posed cover fixture — ONE definition for the two browser gates that
 * drive it.
 *
 * A recursive spherefold pair with AUTHORED fold radii (0.8/1.2) and a map
 * post, under a pinned camera and a non-identity rotor/slice. It is the
 * nonlinear slab's POSED member: the lift gate's `coverPosedAuthored4`
 * thickness phase and the reload/capture gate both load exactly this
 * document, so the two gates cannot drift into testing different objects —
 * the reason `scripts/de-preview.ts` is shared between the harness sheets.
 *
 * Produced by `persist.ts`'s own encoder (a temp vitest importing
 * `encodeScene`/`toSnapshot`/`initialState`); `analyzeSurfaceSystem4`
 * reports it eligible and `slabSupported4` true. Lens-free by measured
 * cost — see `docs/surface-slice-thickness.md`.
 */
export const COVER4_POSED_HASH =
  "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAuMywwLjEsMF0sInJvdGF0aW9uIjpbMC4zLDAuMiwwXSwic2NhbGUiOlswLjEyLDAuMTIsMC4xMl0sInZhcmlhdGlvbnMiOlt7InR5cGUiOiJzcGhlcmVmb2xkIiwid2VpZ2h0IjowLjksIm1pblJhZGl1cyI6MC44LCJmaXhlZFJhZGl1cyI6MS4yfV0sInciOnsicm90YXRpb24iOnsieHciOjAuNDV9fX0seyJwb3NpdGlvbiI6Wy0wLjI1LC0wLjIsMC4yXSwicm90YXRpb24iOlswLDAuNSwwLjFdLCJzY2FsZSI6WzAuMTEsMC4xMSwwLjExXSwicG9zdCI6WzEsMCwwLDAsMSwwLDAsMCwxLDAuMDEsLTAuMDIsMC4wMDVdLCJ2YXJpYXRpb25zIjpbeyJ0eXBlIjoic3BoZXJlZm9sZCIsIndlaWdodCI6MS4xfV0sInciOnsicm90YXRpb24iOnsieXciOjAuNH19fV0sIm51bVBvaW50cyI6MTAwMDAwLCJwb2ludFNpemUiOjEsImNvbG9yTW9kZSI6InRyYW5zZm9ybSIsImNvbG9yR2FtbWEiOjEsInJhbXBQYWxldHRlSWQiOiJsZWdhY3kiLCJmb3VyRENvbG9yIjoid0JsdWVPcmFuZ2UiLCJmb3VyRERlcHRoRmFkZSI6ZmFsc2UsInJlbmRlclN0eWxlIjoiZGVwdGhGYWRlIiwic2hvd0d1aWRlcyI6dHJ1ZSwiZmxhbWUiOnsiZXhwb3N1cmUiOjEsIml0ZXJhdGlvbnMiOjIwMDAwMDAwLCJnYW1tYSI6Mi40LCJ2aWJyYW5jeSI6MSwic3VwZXJzYW1wbGUiOjIsImVzdGltYXRvclJhZGl1cyI6NiwiZXN0aW1hdG9yTWluaW11bVJhZGl1cyI6MCwiZXN0aW1hdG9yQ3VydmUiOjAuNCwicGFsZXR0ZUlkIjoic3BlY3RydW0ifSwic29saWQiOnsicmVzb2x1dGlvbiI6MTkyLCJpdGVyYXRpb25zIjoyMDAwMDAwMCwidGhyZXNob2xkIjowLjMsImxpZ2h0QXppbXV0aCI6MTM1LCJsaWdodEVsZXZhdGlvbiI6NTAsImFtYmllbnQiOjAuMjUsImVudkxpZ2h0IjowLCJmbG9vckVuYWJsZWQiOmZhbHNlLCJmbG9vclBhdHRlcm4iOiJzb2xpZCIsImZsb29yVGlsZVNjYWxlIjowLjY0LCJmbG9vckVtaXNzaW9uIjowLCJwYWxldHRlSWQiOiJzcGVjdHJ1bSJ9LCJzdXJmYWNlIjp7ImxpZ2h0QXppbXV0aCI6MTM1LCJsaWdodEVsZXZhdGlvbiI6NTAsImFtYmllbnQiOjAuMjUsImNvbG9yU291cmNlIjoidHJhbnNmb3JtIiwicGFsZXR0ZUlkIjoic3BlY3RydW0iLCJjb2xvclNwZWVkIjowLjUsImVudkxpZ2h0IjowLjM1LCJmbG9vclBhdHRlcm4iOiJzb2xpZCIsImZsb29yVGlsZVNjYWxlIjowLjY0LCJmbG9vckVtaXNzaW9uIjowfSwic3ltbWV0cnkiOnsib3JkZXIiOjEsInBsYW5lIjoieHoifSwiZ2xvd0JyaWdodG5lc3MiOjEsImJhbGxvb25FY2hvIjpmYWxzZSwiYmFsbG9vblJhZGl1cyI6MS42LCJiYWxsb29uVGludCI6IiMwMDAwMDAiLCJiYWxsb29uVGludFN0cmVuZ3RoIjowLCJmb2dEZW5zaXR5IjoxLCJmb2dUaW50IjoiI2ZmZmZmZiIsImZvZ1RpbnRTdHJlbmd0aCI6MCwiZ3JvdW5kUGxhbmUiOmZhbHNlLCJjYW1lcmEiOnsidGFyZ2V0IjpbMCwwLDBdLCJyYWRpdXMiOjIuNiwidGhldGEiOjAuOSwicGhpIjoxLjE1fSwiZm91ckQiOnsicCI6WzAuOTk3MiwtMC4wNzQ5LDAsMF0sInEiOlswLjk2MjQsMC4yNzE1LDAsMF0sInNsaWNlT24iOnRydWUsInNsaWNlQ2VudGVyIjowLjE1LCJzbGljZVRoaWNrbmVzcyI6MCwic2xpY2VSZWxDb2xvciI6ZmFsc2V9fQ";

/** The tesseract corners of one parity, in the preset's own order. */
const tesseractCorners = (flip) => {
  const out = [];
  for (const x of [1, -1])
    for (const y of [1, -1])
      for (const z of [1, -1])
        for (const w of [1, -1])
          if (x * y * z * w === 1) out.push([x, y, z, w].map((c) => c * flip));
  return out;
};

const cornerMap = ([x, y, z, w], reach, scale, variation) => ({
  position: [x * reach, y * reach, z * reach],
  rotation: [0, 0, 0],
  scale: [scale, scale, scale],
  variations: [variation],
  w: { position: w * reach },
});

/**
 * The Hyperbox KIFS preset's sixteen maps, spelled out so the gate survives
 * the preset table changing: the cover's FAN-HEAVY member, eight mandelbox
 * and eight boxfold branch fans. At thickness 0.25 this document's march
 * used to outrun the driver's submission deadline and take the GPU down
 * (`docs/surface-slice-thickness.md`).
 */
export const COVER4_BOX_KIFS_HASH = `v1=${Buffer.from(
  JSON.stringify({
    transforms: [
      ...tesseractCorners(1).map((corner) =>
        cornerMap(corner, 0.7, 0.19, { type: "mandelbox", weight: 1.2 }),
      ),
      ...tesseractCorners(-1).map((corner) =>
        cornerMap(corner, 0.62, 0.66, { type: "boxfold", weight: 1 }),
      ),
    ],
    numPoints: 100000,
    pointSize: 1,
    colorMode: "transform",
    renderStyle: "depthFade",
  }),
).toString("base64url")}`;
