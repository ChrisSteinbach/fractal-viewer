#!/usr/bin/env node
/**
 * The 4D lifts' browser gate — the escape chain's, the ground plane's and
 * the balloon's, one dimension up — not an npm script, because it drives a
 * real build in a real browser and the three things it checks are exactly
 * the three no unit test reaches.
 *
 *   npm run build && npm run preview &
 *   node scripts/surface-4d-lift.verify.mjs [--display=:0] [--url=…] [--settle=ms] [--force] [--tier=fast]
 *
 * THE FRAME CACHE (wired 2026-10-02): the thickness scenes' THICK frame —
 * the completed cover settle at h=0.2 that dominates this gate's wall — is
 * memoized under the exact key (bundle, document, driven thickness as the
 * pose, samples, device, engine; scripts/lib/frame-cache-gate.mjs,
 * docs/gate-velocity.md). On a hit the drive machinery STILL runs live —
 * the row-availability read, the `landed` commit, the latch-clear
 * observation, the drive back to zero and its completed h=0 settle — and
 * the zero-thickness identity stays a FRESH entry-vs-reset byte compare
 * (the cached frame never stands in for either side, so the claim cannot
 * become a cached frame agreeing with itself). What the hit skips is only
 * the expensive h=0.2 settle itself; the reset drive's latch-clear, which a
 * skipped h=0.2 settle would make a vacuous poll, is carried by the
 * completed h=0 settle plus the identity check (which fails if the capture
 * were the h=0.2 frame). Entry frames and the preset phase are deliberately
 * NOT cached — their settles are ~2s class on this box, and keeping them
 * live is what makes the thick drive's latch-clear observation meaningful.
 * `--force` never looks up; a store error degrades the run to uncached and
 * is noted, never fatal. The frame is recorded only from a completed settle
 * whose engine matches the key's, never from a timed-out one. MEASURED
 * (AMD RX 7900 XTX, real driver --display=:0, 2026-10-02): 87.5s cold ->
 * 83.7s warm on THIS box — the cover settles it caches are 0.5-1.3s here,
 * so the wiring pays on the Iris-class machines the header documents
 * (~60 s/sample), where the hit skips the run's dominant term.
 *
 * THE FAST TIER (`--tier=fast`, scripts/lib/fast-tier.mjs,
 * docs/gate-velocity.md): the development loop renders every scene under
 * the app's own `?surfacemaxrays` device-ceiling stand-in (the live pane
 * FITS under the cap and blits up to an unchanged 1024x640 canvas — the
 * page, the panel and every DOM interaction stay exactly the full tier's;
 * a half-size viewport was measured and rejected, the app's panel
 * collapsing behind its ☰ toggle below its 640px breakpoint) with
 * `?surfacesamples=1` on EVERY scene (the app's own page-load override;
 * full keeps its own per-scene conventions, cover scenes included), so
 * every question — enter, settle, draw, engine, the thickness row, the
 * thick settle and the zero-thickness identity — is asked of fast frames
 * compared against fast frames of the same build. The byte-exact identity
 * bar and the relative coverage bar are tier-free by construction; the
 * settle latch is untouched. The frame cache keys the tier (the env
 * field), so a fast entry never replays into a full run. THE
 * PILOT: one full-resolution sample, the `escape4` scene re-rendered with
 * no tier params after the fast loop, asserting the same predicates its
 * fast pass asserted — the run's fast-vs-full correspondence, disclosed
 * in the verdict line and FAILING the run on a divergence (fast passed
 * where full failed, or the reverse). This gate's pilot is live-only: the
 * cache deliberately holds thick frames only, so there is no full-tier
 * entry to refresh. Every PASS/FAIL line carries
 * `tier=<label>` — a green fast line is never mistakable for a
 * full-quality pass. MEASURED (AMD RX 7900 XTX, real driver --display=:0,
 * 2026-10-02): full 87.9s -> fast 62.6s (--force) — 1.4x HERE, where the
 * settles are ~1s and per-scene navigation overhead dominates; the cap is
 * verified engaged (the app traces 512x320 for a 1024x640 raster). The
 * leverage is the Iris-class machines above (~60 s/sample cover settles),
 * where the raster x samples cut reaches ~32x on the settle term. All
 * predicates held on both tiers; the pilot agreed.
 *
 * TWO PHASES: the hash-borne SCENES (minimal documents, no preset table
 * involved, so the gate survives one changing under it), then the three
 * shipped 4D escape-time PRESETS loaded FROM THE MENU — the only place
 * that checks what a user's first contact with them does, since
 * `escape-family.verify.mjs` reads the Escape-time group and these live in
 * the 4D one.
 *
 * TWO KINDS OF SCENE. The lift scenes ask the questions below. FOUR further
 * scenes carry a `thickness` value: after the first settle they set the
 * panel's slice-thickness slider (asserting the row is ENABLED — the
 * nonlinear-fold availability this phase exists for), wait for a SECOND
 * completed settle at that thickness, then re-ask DRAW and ENGINE; finally
 * they set the slider back to ZERO and require the fresh settle to reproduce
 * the pre-thickness frame byte for byte — the cover's zero-thickness
 * identity, which is a point query by construction and measured here as
 * PIXELS rather than argued from the CPU oracle. All four are nonlinear 4D
 * IFS documents (a recursive spherefold pair, a mandelbox FINAL over a
 * pentatope base, the Hyperbox KIFS's sixteen box-fold maps, and a POSED
 * pair with AUTHORED fold radii and a map post under a pinned camera) that the bounded midpoint cover answers, so a
 * regression in routing, the cover kernel or the panel gate fails here. The
 * posed fixture is deliberately LENS-FREE BY MEASURED COST: mixing its
 * nonlinear base with a fold lens left the entry settle unfinished ~6
 * minutes in at `surfacesamples=1` (the run was stopped there), where the
 * same maps and pose without the lens settle in 1.9 s — and the lens class
 * is already gated by `coverMandelFinal4` above.
 *
 * EVERY SCENE'S SETTLE BUDGET IS ITS OWN where it carries `settleMs` —
 * entry included, as well as both thickness phases. A heavier fixture can
 * then carry a longer budget without slowing the gate for every other
 * scene.
 *
 * WHAT IT ASKS, per scene, of a session it drives FROM THE UI:
 *
 *   1. does the session ENTER at all (the eligibility gate admits it), and
 *      does it reach a COMPLETED settle (`window.__surfaceState().settled`,
 *      the settle latch — not "pixels stopped changing", which strip pacing
 *      and measured pass sizing both make a lie);
 *   2. does it DRAW something — the blank-frame notice's evidence, a hit
 *      fraction over `SURFACE_BLANK_HIT_FRACTION`, read here as the share
 *      of non-backdrop pixels in a downscaled frame so the check is
 *      engine-agnostic;
 *   3. WHICH ENGINE took it (`__surfaceState().engine`), which is what keeps
 *      `core: "escape4"` from being dead code and what proves the
 *      compute-only routing decision is the one that actually happened.
 *
 * A `thickness` scene re-asks 2 and 3 after the slider move, and asserts the
 * row was not disabled — the panel's availability answer, not the routing's.
 * The cover scenes pin `surfacesamples=1` for the page (the gate's own wall
 * clock; production spends the persisted preference, default 8) and then
 * wait for a COMPLETED settle at the thicker view (~60 s/sample at
 * 1024x640 on Iris Xe; docs/surface-slice-thickness.md). The zero-thickness
 * identity gate is `maxDelta === 0` over every scene pixel (not the
 * coverage helper's 128px downscale), so a cover whose h=0 path is merely
 * close to the point kernel fails.
 *
 * THE THICK FRAME MUST BE LIT (`lit=`): its bright side is compared with the
 * same object's at thickness 0. A shading probe with no slope keeps the
 * silhouette and the colors and loses only the light, which every other
 * question here passes. MEASURED (RX 7900 XTX, --display=:0, 2026-12-17) on a
 * build with that defect and on the fixed one: coverBoxKifs4 0.50 -> 1.00,
 * coverMandelFinal4 0.66 -> 1.46, coverSpherePair4 1.07 -> 1.34 and
 * coverPosedAuthored4 0.96 -> 1.13 (too small and too varied to fail alone).
 *
 * The scene documents are built into this file as `#v1=` hashes (produced
 * by `persist.ts`'s own encoder; the posed cover scene is shared with the
 * slab gate through `scripts/lib/surface-cover-scene.mjs`), so the gate
 * needs no preset to exist and survives a preset table that changes under
 * it.
 *
 * Exit 0 = every scene entered, settled, drew and took the expected engine.
 * Exit 1 = a harness/setup failure. Exit 3 = a scene FAILED one of the
 * three questions (the numbers are printed per scene either way).
 *
 * `--display=:0` runs headed against a real X display and a real GPU
 * driver, which is the mode that answers question 3 honestly; without it
 * Chrome's new headless mode still exposes WebGPU on some stacks and falls
 * back on others, so the engine column is reported rather than gated.
 */
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import {
  createFrameCache,
  gateKeyFields,
  readDeviceSignature,
} from "./lib/frame-cache-gate.mjs";
import { contendedReason, quietBaseline } from "./lib/machine-quiet.mjs";
import {
  COVER4_BOX_KIFS_HASH,
  COVER4_POSED_HASH,
} from "./lib/surface-cover-scene.mjs";
import {
  parseTierArg,
  tierCorrespondence,
  tierLabel,
  tierUrlParams,
} from "./lib/fast-tier.mjs";

/** Scene documents, `#v1=` payloads from `persist.ts`'s encoder. Each is a
 * MINIMAL document for one lift — no preset, no side table. */
const SCENES = [
  {
    name: "escape4",
    what: "a w-rotated mandelbox chained with a boxfold — the 4D chain's headline shape",
    engine: "compute",
    hash: "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAsMCwwXSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMSwxLDFdLCJ2YXJpYXRpb25zIjpbeyJ0eXBlIjoibWFuZGVsYm94Iiwid2VpZ2h0IjoyfV0sInciOnsicm90YXRpb24iOnsieHciOjAuNH19fSx7InBvc2l0aW9uIjpbMCwwLDBdLCJyb3RhdGlvbiI6WzAsMCwwXSwic2NhbGUiOlsxLDEsMV0sInZhcmlhdGlvbnMiOlt7InR5cGUiOiJib3hmb2xkIiwid2VpZ2h0IjoxLjZ9XX1dLCJudW1Qb2ludHMiOjEwMDAwMCwicG9pbnRTaXplIjoxLCJjb2xvck1vZGUiOiJ0cmFuc2Zvcm0iLCJjb2xvckdhbW1hIjoxLCJyYW1wUGFsZXR0ZUlkIjoibGVnYWN5IiwiZm91ckRDb2xvciI6IndCbHVlT3JhbmdlIiwiZm91ckREZXB0aEZhZGUiOmZhbHNlLCJyZW5kZXJTdHlsZSI6ImRlcHRoRmFkZSIsInNob3dHdWlkZXMiOnRydWUsImZsYW1lIjp7ImV4cG9zdXJlIjoxLCJpdGVyYXRpb25zIjoyMDAwMDAwMCwiZ2FtbWEiOjIuNCwidmlicmFuY3kiOjEsInN1cGVyc2FtcGxlIjoyLCJlc3RpbWF0b3JSYWRpdXMiOjYsImVzdGltYXRvck1pbmltdW1SYWRpdXMiOjAsImVzdGltYXRvckN1cnZlIjowLjQsInBhbGV0dGVJZCI6InNwZWN0cnVtIn0sInNvbGlkIjp7InJlc29sdXRpb24iOjE5MiwiaXRlcmF0aW9ucyI6MjAwMDAwMDAsInRocmVzaG9sZCI6MC4zLCJsaWdodEF6aW11dGgiOjEzNSwibGlnaHRFbGV2YXRpb24iOjUwLCJhbWJpZW50IjowLjI1LCJwYWxldHRlSWQiOiJzcGVjdHJ1bSJ9LCJzdXJmYWNlIjp7ImxpZ2h0QXppbXV0aCI6MTM1LCJsaWdodEVsZXZhdGlvbiI6NTAsImFtYmllbnQiOjAuMjUsImNvbG9yU291cmNlIjoidHJhbnNmb3JtIiwicGFsZXR0ZUlkIjoic3BlY3RydW0iLCJjb2xvclNwZWVkIjowLjV9LCJzeW1tZXRyeSI6eyJvcmRlciI6MSwicGxhbmUiOiJ4eiJ9LCJnbG93QnJpZ2h0bmVzcyI6MSwiYmFsbG9vbkVjaG8iOmZhbHNlLCJiYWxsb29uUmFkaXVzIjoxLjYsImZvZ0RlbnNpdHkiOjEsImZvZ1RpbnQiOiIjZmZmZmZmIiwiZm9nVGludFN0cmVuZ3RoIjowLCJncm91bmRQbGFuZSI6ZmFsc2V9",
  },
  {
    name: "escape4kaleido",
    what: "the same chain under an xw-plane kaleidoscope — the fold 3D cannot do",
    engine: "compute",
    hash: "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAsMCwwXSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMSwxLDFdLCJ2YXJpYXRpb25zIjpbeyJ0eXBlIjoibWFuZGVsYm94Iiwid2VpZ2h0IjoyfV0sInciOnsicm90YXRpb24iOnsieHciOjAuMjV9fX0seyJwb3NpdGlvbiI6WzAsMCwwXSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMSwxLDFdLCJ2YXJpYXRpb25zIjpbeyJ0eXBlIjoiYm94Zm9sZCIsIndlaWdodCI6MS42fV19XSwibnVtUG9pbnRzIjoxMDAwMDAsInBvaW50U2l6ZSI6MSwiY29sb3JNb2RlIjoidHJhbnNmb3JtIiwiY29sb3JHYW1tYSI6MSwicmFtcFBhbGV0dGVJZCI6ImxlZ2FjeSIsImZvdXJEQ29sb3IiOiJ3Qmx1ZU9yYW5nZSIsImZvdXJERGVwdGhGYWRlIjpmYWxzZSwicmVuZGVyU3R5bGUiOiJkZXB0aEZhZGUiLCJzaG93R3VpZGVzIjp0cnVlLCJmbGFtZSI6eyJleHBvc3VyZSI6MSwiaXRlcmF0aW9ucyI6MjAwMDAwMDAsImdhbW1hIjoyLjQsInZpYnJhbmN5IjoxLCJzdXBlcnNhbXBsZSI6MiwiZXN0aW1hdG9yUmFkaXVzIjo2LCJlc3RpbWF0b3JNaW5pbXVtUmFkaXVzIjowLCJlc3RpbWF0b3JDdXJ2ZSI6MC40LCJwYWxldHRlSWQiOiJzcGVjdHJ1bSJ9LCJzb2xpZCI6eyJyZXNvbHV0aW9uIjoxOTIsIml0ZXJhdGlvbnMiOjIwMDAwMDAwLCJ0aHJlc2hvbGQiOjAuMywibGlnaHRBemltdXRoIjoxMzUsImxpZ2h0RWxldmF0aW9uIjo1MCwiYW1iaWVudCI6MC4yNSwicGFsZXR0ZUlkIjoic3BlY3RydW0ifSwic3VyZmFjZSI6eyJsaWdodEF6aW11dGgiOjEzNSwibGlnaHRFbGV2YXRpb24iOjUwLCJhbWJpZW50IjowLjI1LCJjb2xvclNvdXJjZSI6InRyYW5zZm9ybSIsInBhbGV0dGVJZCI6InNwZWN0cnVtIiwiY29sb3JTcGVlZCI6MC41fSwic3ltbWV0cnkiOnsib3JkZXIiOjUsInBsYW5lIjoieHcifSwiZ2xvd0JyaWdodG5lc3MiOjEsImJhbGxvb25FY2hvIjpmYWxzZSwiYmFsbG9vblJhZGl1cyI6MS42LCJmb2dEZW5zaXR5IjoxLCJmb2dUaW50IjoiI2ZmZmZmZiIsImZvZ1RpbnRTdHJlbmd0aCI6MCwiZ3JvdW5kUGxhbmUiOmZhbHNlfQ",
  },
  {
    name: "escape4plane",
    what: "that chain with the FLOOR on — the 4D chain and the 4D floor composed",
    engine: "compute",
    hash: "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAsMCwwXSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMSwxLDFdLCJ2YXJpYXRpb25zIjpbeyJ0eXBlIjoibWFuZGVsYm94Iiwid2VpZ2h0IjoyfV0sInciOnsicm90YXRpb24iOnsieHciOjAuNH19fSx7InBvc2l0aW9uIjpbMCwwLDBdLCJyb3RhdGlvbiI6WzAsMCwwXSwic2NhbGUiOlsxLDEsMV0sInZhcmlhdGlvbnMiOlt7InR5cGUiOiJib3hmb2xkIiwid2VpZ2h0IjoxLjZ9XX1dLCJudW1Qb2ludHMiOjEwMDAwMCwicG9pbnRTaXplIjoxLCJjb2xvck1vZGUiOiJ0cmFuc2Zvcm0iLCJjb2xvckdhbW1hIjoxLCJyYW1wUGFsZXR0ZUlkIjoibGVnYWN5IiwiZm91ckRDb2xvciI6IndCbHVlT3JhbmdlIiwiZm91ckREZXB0aEZhZGUiOmZhbHNlLCJyZW5kZXJTdHlsZSI6ImRlcHRoRmFkZSIsInNob3dHdWlkZXMiOnRydWUsImZsYW1lIjp7ImV4cG9zdXJlIjoxLCJpdGVyYXRpb25zIjoyMDAwMDAwMCwiZ2FtbWEiOjIuNCwidmlicmFuY3kiOjEsInN1cGVyc2FtcGxlIjoyLCJlc3RpbWF0b3JSYWRpdXMiOjYsImVzdGltYXRvck1pbmltdW1SYWRpdXMiOjAsImVzdGltYXRvckN1cnZlIjowLjQsInBhbGV0dGVJZCI6InNwZWN0cnVtIn0sInNvbGlkIjp7InJlc29sdXRpb24iOjE5MiwiaXRlcmF0aW9ucyI6MjAwMDAwMDAsInRocmVzaG9sZCI6MC4zLCJsaWdodEF6aW11dGgiOjEzNSwibGlnaHRFbGV2YXRpb24iOjUwLCJhbWJpZW50IjowLjI1LCJwYWxldHRlSWQiOiJzcGVjdHJ1bSJ9LCJzdXJmYWNlIjp7ImxpZ2h0QXppbXV0aCI6MTM1LCJsaWdodEVsZXZhdGlvbiI6NTAsImFtYmllbnQiOjAuMjUsImNvbG9yU291cmNlIjoidHJhbnNmb3JtIiwicGFsZXR0ZUlkIjoic3BlY3RydW0iLCJjb2xvclNwZWVkIjowLjV9LCJzeW1tZXRyeSI6eyJvcmRlciI6MSwicGxhbmUiOiJ4eiJ9LCJnbG93QnJpZ2h0bmVzcyI6MSwiYmFsbG9vbkVjaG8iOmZhbHNlLCJiYWxsb29uUmFkaXVzIjoxLjYsImZvZ0RlbnNpdHkiOjEsImZvZ1RpbnQiOiIjZmZmZmZmIiwiZm9nVGludFN0cmVuZ3RoIjowLCJncm91bmRQbGFuZSI6dHJ1ZX0",
  },
  {
    name: "ifs4plane",
    what: "a 4D IFS attractor with the floor — the floor's 4D lift on the compute arm",
    engine: "compute",
    hash: "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAuNSwwLjUsMC41XSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41LDAuNSwwLjVdLCJ3Ijp7InBvc2l0aW9uIjowLjMsInJvdGF0aW9uIjp7Inh3IjowLjR9fX0seyJwb3NpdGlvbiI6Wy0wLjUsMC41LC0wLjVdLCJyb3RhdGlvbiI6WzAsMCwwXSwic2NhbGUiOlswLjUsMC41LDAuNV19LHsicG9zaXRpb24iOlswLjUsLTAuNSwtMC41XSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41LDAuNSwwLjVdLCJ3Ijp7InJvdGF0aW9uIjp7Inl3IjowLjI1fX19LHsicG9zaXRpb24iOlstMC41LC0wLjUsMC41XSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41LDAuNSwwLjVdfV0sIm51bVBvaW50cyI6MTAwMDAwLCJwb2ludFNpemUiOjEsImNvbG9yTW9kZSI6InRyYW5zZm9ybSIsImNvbG9yR2FtbWEiOjEsInJhbXBQYWxldHRlSWQiOiJsZWdhY3kiLCJmb3VyRENvbG9yIjoid0JsdWVPcmFuZ2UiLCJmb3VyRERlcHRoRmFkZSI6ZmFsc2UsInJlbmRlclN0eWxlIjoiZGVwdGhGYWRlIiwic2hvd0d1aWRlcyI6dHJ1ZSwiZmxhbWUiOnsiZXhwb3N1cmUiOjEsIml0ZXJhdGlvbnMiOjIwMDAwMDAwLCJnYW1tYSI6Mi40LCJ2aWJyYW5jeSI6MSwic3VwZXJzYW1wbGUiOjIsImVzdGltYXRvclJhZGl1cyI6NiwiZXN0aW1hdG9yTWluaW11bVJhZGl1cyI6MCwiZXN0aW1hdG9yQ3VydmUiOjAuNCwicGFsZXR0ZUlkIjoic3BlY3RydW0ifSwic29saWQiOnsicmVzb2x1dGlvbiI6MTkyLCJpdGVyYXRpb25zIjoyMDAwMDAwMCwidGhyZXNob2xkIjowLjMsImxpZ2h0QXppbXV0aCI6MTM1LCJsaWdodEVsZXZhdGlvbiI6NTAsImFtYmllbnQiOjAuMjUsInBhbGV0dGVJZCI6InNwZWN0cnVtIn0sInN1cmZhY2UiOnsibGlnaHRBemltdXRoIjoxMzUsImxpZ2h0RWxldmF0aW9uIjo1MCwiYW1iaWVudCI6MC4yNSwiY29sb3JTb3VyY2UiOiJ0cmFuc2Zvcm0iLCJwYWxldHRlSWQiOiJzcGVjdHJ1bSIsImNvbG9yU3BlZWQiOjAuNX0sInN5bW1ldHJ5Ijp7Im9yZGVyIjoxLCJwbGFuZSI6Inh6In0sImdsb3dCcmlnaHRuZXNzIjoxLCJiYWxsb29uRWNobyI6ZmFsc2UsImJhbGxvb25SYWRpdXMiOjEuNiwiZm9nRGVuc2l0eSI6MSwiZm9nVGludCI6IiNmZmZmZmYiLCJmb2dUaW50U3RyZW5ndGgiOjAsImdyb3VuZFBsYW5lIjp0cnVlfQ",
  },
  {
    name: "ifs4balloon",
    what: "the same attractor with the balloon — the balloon's 4D lift on the compute arm",
    engine: "compute",
    hash: "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAuNSwwLjUsMC41XSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41LDAuNSwwLjVdLCJ3Ijp7InBvc2l0aW9uIjowLjMsInJvdGF0aW9uIjp7Inh3IjowLjR9fX0seyJwb3NpdGlvbiI6Wy0wLjUsMC41LC0wLjVdLCJyb3RhdGlvbiI6WzAsMCwwXSwic2NhbGUiOlswLjUsMC41LDAuNV19LHsicG9zaXRpb24iOlswLjUsLTAuNSwtMC41XSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41LDAuNSwwLjVdLCJ3Ijp7InJvdGF0aW9uIjp7Inl3IjowLjI1fX19LHsicG9zaXRpb24iOlstMC41LC0wLjUsMC41XSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41LDAuNSwwLjVdfV0sIm51bVBvaW50cyI6MTAwMDAwLCJwb2ludFNpemUiOjEsImNvbG9yTW9kZSI6InRyYW5zZm9ybSIsImNvbG9yR2FtbWEiOjEsInJhbXBQYWxldHRlSWQiOiJsZWdhY3kiLCJmb3VyRENvbG9yIjoid0JsdWVPcmFuZ2UiLCJmb3VyRERlcHRoRmFkZSI6ZmFsc2UsInJlbmRlclN0eWxlIjoiZGVwdGhGYWRlIiwic2hvd0d1aWRlcyI6dHJ1ZSwiZmxhbWUiOnsiZXhwb3N1cmUiOjEsIml0ZXJhdGlvbnMiOjIwMDAwMDAwLCJnYW1tYSI6Mi40LCJ2aWJyYW5jeSI6MSwic3VwZXJzYW1wbGUiOjIsImVzdGltYXRvclJhZGl1cyI6NiwiZXN0aW1hdG9yTWluaW11bVJhZGl1cyI6MCwiZXN0aW1hdG9yQ3VydmUiOjAuNCwicGFsZXR0ZUlkIjoic3BlY3RydW0ifSwic29saWQiOnsicmVzb2x1dGlvbiI6MTkyLCJpdGVyYXRpb25zIjoyMDAwMDAwMCwidGhyZXNob2xkIjowLjMsImxpZ2h0QXppbXV0aCI6MTM1LCJsaWdodEVsZXZhdGlvbiI6NTAsImFtYmllbnQiOjAuMjUsInBhbGV0dGVJZCI6InNwZWN0cnVtIn0sInN1cmZhY2UiOnsibGlnaHRBemltdXRoIjoxMzUsImxpZ2h0RWxldmF0aW9uIjo1MCwiYW1iaWVudCI6MC4yNSwiY29sb3JTb3VyY2UiOiJ0cmFuc2Zvcm0iLCJwYWxldHRlSWQiOiJzcGVjdHJ1bSIsImNvbG9yU3BlZWQiOjAuNX0sInN5bW1ldHJ5Ijp7Im9yZGVyIjoxLCJwbGFuZSI6Inh6In0sImdsb3dCcmlnaHRuZXNzIjoxLCJiYWxsb29uRWNobyI6dHJ1ZSwiYmFsbG9vblJhZGl1cyI6MS42LCJmb2dEZW5zaXR5IjoxLCJmb2dUaW50IjoiI2ZmZmZmZiIsImZvZ1RpbnRTdHJlbmd0aCI6MCwiZ3JvdW5kUGxhbmUiOmZhbHNlfQ",
  },
  {
    name: "ifs4kaleidoPlane",
    what: "kaleidoscope-4D with the floor — compute since the shade-sizer width fix's 12x re-measurement (the fragment arm was its brief earlier home and stays its fallback; this row expected webgl until a later sweep caught the drift). 2 maps at order 3: the DE's order cost is superlinear, and a four-map order-5 system settles neither with the floor NOR without it on this hardware — measured, so the fixture is lighter than its subject",
    engine: "compute",
    hash: "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAuNDUsMC40NSwwXSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41MiwwLjUyLDAuNTJdLCJ3Ijp7InBvc2l0aW9uIjowLjI1LCJyb3RhdGlvbiI6eyJ4dyI6MC4zNX19fSx7InBvc2l0aW9uIjpbLTAuNDUsLTAuNDUsMF0sInJvdGF0aW9uIjpbMCwwLDBdLCJzY2FsZSI6WzAuNTIsMC41MiwwLjUyXSwidyI6eyJyb3RhdGlvbiI6eyJ5dyI6MC4yfX19XSwibnVtUG9pbnRzIjoxMDAwMDAsInBvaW50U2l6ZSI6MSwiY29sb3JNb2RlIjoidHJhbnNmb3JtIiwiY29sb3JHYW1tYSI6MSwicmFtcFBhbGV0dGVJZCI6ImxlZ2FjeSIsImZvdXJEQ29sb3IiOiJ3Qmx1ZU9yYW5nZSIsImZvdXJERGVwdGhGYWRlIjpmYWxzZSwicmVuZGVyU3R5bGUiOiJkZXB0aEZhZGUiLCJzaG93R3VpZGVzIjp0cnVlLCJmbGFtZSI6eyJleHBvc3VyZSI6MSwiaXRlcmF0aW9ucyI6MjAwMDAwMDAsImdhbW1hIjoyLjQsInZpYnJhbmN5IjoxLCJzdXBlcnNhbXBsZSI6MiwiZXN0aW1hdG9yUmFkaXVzIjo2LCJlc3RpbWF0b3JNaW5pbXVtUmFkaXVzIjowLCJlc3RpbWF0b3JDdXJ2ZSI6MC40LCJwYWxldHRlSWQiOiJzcGVjdHJ1bSJ9LCJzb2xpZCI6eyJyZXNvbHV0aW9uIjoxOTIsIml0ZXJhdGlvbnMiOjIwMDAwMDAwLCJ0aHJlc2hvbGQiOjAuMywibGlnaHRBemltdXRoIjoxMzUsImxpZ2h0RWxldmF0aW9uIjo1MCwiYW1iaWVudCI6MC4yNSwicGFsZXR0ZUlkIjoic3BlY3RydW0ifSwic3VyZmFjZSI6eyJsaWdodEF6aW11dGgiOjEzNSwibGlnaHRFbGV2YXRpb24iOjUwLCJhbWJpZW50IjowLjI1LCJjb2xvclNvdXJjZSI6InRyYW5zZm9ybSIsInBhbGV0dGVJZCI6InNwZWN0cnVtIiwiY29sb3JTcGVlZCI6MC41fSwic3ltbWV0cnkiOnsib3JkZXIiOjMsInBsYW5lIjoieHoifSwiZ2xvd0JyaWdodG5lc3MiOjEsImJhbGxvb25FY2hvIjpmYWxzZSwiYmFsbG9vblJhZGl1cyI6MS42LCJmb2dEZW5zaXR5IjoxLCJmb2dUaW50IjoiI2ZmZmZmZiIsImZvZ1RpbnRTdHJlbmd0aCI6MCwiZ3JvdW5kUGxhbmUiOnRydWV9",
  },
  {
    name: "ifs4kaleidoBalloon",
    what: "kaleidoscope-4D with the balloon — compute since that same fix, like its floor sibling above",
    engine: "compute",
    hash: "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAuNDUsMC40NSwwXSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41MiwwLjUyLDAuNTJdLCJ3Ijp7InBvc2l0aW9uIjowLjI1LCJyb3RhdGlvbiI6eyJ4dyI6MC4zNX19fSx7InBvc2l0aW9uIjpbLTAuNDUsLTAuNDUsMF0sInJvdGF0aW9uIjpbMCwwLDBdLCJzY2FsZSI6WzAuNTIsMC41MiwwLjUyXSwidyI6eyJyb3RhdGlvbiI6eyJ5dyI6MC4yfX19XSwibnVtUG9pbnRzIjoxMDAwMDAsInBvaW50U2l6ZSI6MSwiY29sb3JNb2RlIjoidHJhbnNmb3JtIiwiY29sb3JHYW1tYSI6MSwicmFtcFBhbGV0dGVJZCI6ImxlZ2FjeSIsImZvdXJEQ29sb3IiOiJ3Qmx1ZU9yYW5nZSIsImZvdXJERGVwdGhGYWRlIjpmYWxzZSwicmVuZGVyU3R5bGUiOiJkZXB0aEZhZGUiLCJzaG93R3VpZGVzIjp0cnVlLCJmbGFtZSI6eyJleHBvc3VyZSI6MSwiaXRlcmF0aW9ucyI6MjAwMDAwMDAsImdhbW1hIjoyLjQsInZpYnJhbmN5IjoxLCJzdXBlcnNhbXBsZSI6MiwiZXN0aW1hdG9yUmFkaXVzIjo2LCJlc3RpbWF0b3JNaW5pbXVtUmFkaXVzIjowLCJlc3RpbWF0b3JDdXJ2ZSI6MC40LCJwYWxldHRlSWQiOiJzcGVjdHJ1bSJ9LCJzb2xpZCI6eyJyZXNvbHV0aW9uIjoxOTIsIml0ZXJhdGlvbnMiOjIwMDAwMDAwLCJ0aHJlc2hvbGQiOjAuMywibGlnaHRBemltdXRoIjoxMzUsImxpZ2h0RWxldmF0aW9uIjo1MCwiYW1iaWVudCI6MC4yNSwicGFsZXR0ZUlkIjoic3BlY3RydW0ifSwic3VyZmFjZSI6eyJsaWdodEF6aW11dGgiOjEzNSwibGlnaHRFbGV2YXRpb24iOjUwLCJhbWJpZW50IjowLjI1LCJjb2xvclNvdXJjZSI6InRyYW5zZm9ybSIsInBhbGV0dGVJZCI6InNwZWN0cnVtIiwiY29sb3JTcGVlZCI6MC41fSwic3ltbWV0cnkiOnsib3JkZXIiOjMsInBsYW5lIjoieHoifSwiZ2xvd0JyaWdodG5lc3MiOjEsImJhbGxvb25FY2hvIjp0cnVlLCJiYWxsb29uUmFkaXVzIjoxLjYsImZvZ0RlbnNpdHkiOjEsImZvZ1RpbnQiOiIjZmZmZmZmIiwiZm9nVGludFN0cmVuZ3RoIjowLCJncm91bmRQbGFuZSI6ZmFsc2V9",
  },
  {
    name: "escape3plane",
    what: "the classic 3D Mandelbox with the floor — the regression control",
    engine: "compute",
    hash: "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAsMCwwXSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMSwxLDFdLCJ2YXJpYXRpb25zIjpbeyJ0eXBlIjoibWFuZGVsYm94Iiwid2VpZ2h0IjoyfV19XSwibnVtUG9pbnRzIjoxMDAwMDAsInBvaW50U2l6ZSI6MSwiY29sb3JNb2RlIjoidHJhbnNmb3JtIiwiY29sb3JHYW1tYSI6MSwicmFtcFBhbGV0dGVJZCI6ImxlZ2FjeSIsImZvdXJEQ29sb3IiOiJ3Qmx1ZU9yYW5nZSIsImZvdXJERGVwdGhGYWRlIjpmYWxzZSwicmVuZGVyU3R5bGUiOiJkZXB0aEZhZGUiLCJzaG93R3VpZGVzIjp0cnVlLCJmbGFtZSI6eyJleHBvc3VyZSI6MSwiaXRlcmF0aW9ucyI6MjAwMDAwMDAsImdhbW1hIjoyLjQsInZpYnJhbmN5IjoxLCJzdXBlcnNhbXBsZSI6MiwiZXN0aW1hdG9yUmFkaXVzIjo2LCJlc3RpbWF0b3JNaW5pbXVtUmFkaXVzIjowLCJlc3RpbWF0b3JDdXJ2ZSI6MC40LCJwYWxldHRlSWQiOiJzcGVjdHJ1bSJ9LCJzb2xpZCI6eyJyZXNvbHV0aW9uIjoxOTIsIml0ZXJhdGlvbnMiOjIwMDAwMDAwLCJ0aHJlc2hvbGQiOjAuMywibGlnaHRBemltdXRoIjoxMzUsImxpZ2h0RWxldmF0aW9uIjo1MCwiYW1iaWVudCI6MC4yNSwicGFsZXR0ZUlkIjoic3BlY3RydW0ifSwic3VyZmFjZSI6eyJsaWdodEF6aW11dGgiOjEzNSwibGlnaHRFbGV2YXRpb24iOjUwLCJhbWJpZW50IjowLjI1LCJjb2xvclNvdXJjZSI6InRyYW5zZm9ybSIsInBhbGV0dGVJZCI6InNwZWN0cnVtIiwiY29sb3JTcGVlZCI6MC41fSwic3ltbWV0cnkiOnsib3JkZXIiOjEsInBsYW5lIjoieHoifSwiZ2xvd0JyaWdodG5lc3MiOjEsImJhbGxvb25FY2hvIjpmYWxzZSwiYmFsbG9vblJhZGl1cyI6MS42LCJmb2dEZW5zaXR5IjoxLCJmb2dUaW50IjoiI2ZmZmZmZiIsImZvZ1RpbnRTdHJlbmd0aCI6MCwiZ3JvdW5kUGxhbmUiOnRydWV9",
  },
  {
    name: "coverSpherePair4",
    what: "a recursive spherefold pair — the bounded midpoint cover's fold4 case; thickness set after the first settle, then a completed cover settle is required",
    engine: "compute",
    thickness: 0.2,
    samples: 1,
    settleMs: 600000,
    hash: "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAuMywwLjEsMF0sInJvdGF0aW9uIjpbMC4zLDAuMiwwXSwic2NhbGUiOlswLjEyLDAuMTIsMC4xMl0sInZhcmlhdGlvbnMiOlt7InR5cGUiOiJzcGhlcmVmb2xkIiwid2VpZ2h0IjowLjl9XSwidyI6eyJyb3RhdGlvbiI6eyJ4dyI6MC40NX19fSx7InBvc2l0aW9uIjpbLTAuMjUsLTAuMiwwLjJdLCJyb3RhdGlvbiI6WzAsMC41LDAuMV0sInNjYWxlIjpbMC4xMSwwLjExLDAuMTFdLCJ2YXJpYXRpb25zIjpbeyJ0eXBlIjoic3BoZXJlZm9sZCIsIndlaWdodCI6MS4xfV0sInciOnsicm90YXRpb24iOnsieXciOjAuNH19fV0sIm51bVBvaW50cyI6MTAwMDAwLCJwb2ludFNpemUiOjEsImNvbG9yTW9kZSI6InRyYW5zZm9ybSIsImNvbG9yR2FtbWEiOjEsInJhbXBQYWxldHRlSWQiOiJsZWdhY3kiLCJmb3VyRENvbG9yIjoid0JsdWVPcmFuZ2UiLCJmb3VyRERlcHRoRmFkZSI6ZmFsc2UsInJlbmRlclN0eWxlIjoiZGVwdGhGYWRlIiwic2hvd0d1aWRlcyI6dHJ1ZSwiZmxhbWUiOnsiZXhwb3N1cmUiOjEsIml0ZXJhdGlvbnMiOjIwMDAwMDAwLCJnYW1tYSI6Mi40LCJ2aWJyYW5jeSI6MSwic3VwZXJzYW1wbGUiOjIsImVzdGltYXRvclJhZGl1cyI6NiwiZXN0aW1hdG9yTWluaW11bVJhZGl1cyI6MCwiZXN0aW1hdG9yQ3VydmUiOjAuNCwicGFsZXR0ZUlkIjoic3BlY3RydW0ifSwic29saWQiOnsicmVzb2x1dGlvbiI6MTkyLCJpdGVyYXRpb25zIjoyMDAwMDAwMCwidGhyZXNob2xkIjowLjMsImxpZ2h0QXppbXV0aCI6MTM1LCJsaWdodEVsZXZhdGlvbiI6NTAsImFtYmllbnQiOjAuMjUsImVudkxpZ2h0IjowLCJmbG9vckVuYWJsZWQiOmZhbHNlLCJmbG9vclBhdHRlcm4iOiJzb2xpZCIsImZsb29yVGlsZVNjYWxlIjowLjY0LCJmbG9vckVtaXNzaW9uIjowLCJwYWxldHRlSWQiOiJzcGVjdHJ1bSJ9LCJzdXJmYWNlIjp7ImxpZ2h0QXppbXV0aCI6MTM1LCJsaWdodEVsZXZhdGlvbiI6NTAsImFtYmllbnQiOjAuMjUsImNvbG9yU291cmNlIjoidHJhbnNmb3JtIiwicGFsZXR0ZUlkIjoic3BlY3RydW0iLCJjb2xvclNwZWVkIjowLjUsImVudkxpZ2h0IjowLjM1LCJmbG9vclBhdHRlcm4iOiJzb2xpZCIsImZsb29yVGlsZVNjYWxlIjowLjY0LCJmbG9vckVtaXNzaW9uIjowfSwic3ltbWV0cnkiOnsib3JkZXIiOjEsInBsYW5lIjoieHoifSwiZ2xvd0JyaWdodG5lc3MiOjEsImJhbGxvb25FY2hvIjpmYWxzZSwiYmFsbG9vblJhZGl1cyI6MS42LCJiYWxsb29uVGludCI6IiMwMDAwMDAiLCJiYWxsb29uVGludFN0cmVuZ3RoIjowLCJmb2dEZW5zaXR5IjoxLCJmb2dUaW50IjoiI2ZmZmZmZiIsImZvZ1RpbnRTdHJlbmd0aCI6MCwiZ3JvdW5kUGxhbmUiOmZhbHNlfQ",
  },
  {
    name: "coverPosedAuthored4",
    what: "a POSED recursive spherefold pair with AUTHORED fold radii and a map POST, under a pinned camera and a non-identity rotor/slice — thickness set after the first settle, then a completed cover settle and the zero-thickness identity are required. Lens-free BY MEASURED COST: mixing a nonlinear base with the fold lens could not complete one cover sample in any practical budget, and the lens class is gated by coverMandelFinal4",
    engine: "compute",
    thickness: 0.2,
    samples: 1,
    settleMs: 600000,
    hash: COVER4_POSED_HASH,
  },
  {
    name: "coverBoxKifs4",
    what: "the Hyperbox KIFS's sixteen maps at thickness 0.25 — the cover's widest fold fans, the scene whose march used to outrun the driver's submission deadline and lose the device; a completed cover settle on the same live session is the whole claim",
    engine: "compute",
    thickness: 0.25,
    samples: 1,
    settleMs: 600000,
    hash: COVER4_BOX_KIFS_HASH,
  },
  {
    name: "coverMandelFinal4",
    what: "a mandelbox FINAL over a pentatope base — the cover's affine4+lens case, the class one descent per shading tap makes affordable (hours -> ~60 s/sample at 1024x640 on Iris Xe); thickness set after the first settle, then a completed cover settle is required",
    engine: "compute",
    thickness: 0.2,
    samples: 1,
    settleMs: 600000,
    hash: "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAuMjc5NSwwLjI3OTUsMC4yNzk1XSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41LDAuNSwwLjVdLCJ3Ijp7InBvc2l0aW9uIjotMC4xMjV9fSx7InBvc2l0aW9uIjpbMC4yNzk1LC0wLjI3OTUsLTAuMjc5NV0sInJvdGF0aW9uIjpbMCwwLDBdLCJzY2FsZSI6WzAuNSwwLjUsMC41XSwidyI6eyJwb3NpdGlvbiI6LTAuMTI1fX0seyJwb3NpdGlvbiI6Wy0wLjI3OTUsMC4yNzk1LC0wLjI3OTVdLCJyb3RhdGlvbiI6WzAsMCwwXSwic2NhbGUiOlswLjUsMC41LDAuNV0sInciOnsicG9zaXRpb24iOi0wLjEyNX19LHsicG9zaXRpb24iOlstMC4yNzk1LC0wLjI3OTUsMC4yNzk1XSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41LDAuNSwwLjVdLCJ3Ijp7InBvc2l0aW9uIjotMC4xMjV9fSx7InBvc2l0aW9uIjpbMCwwLDBdLCJyb3RhdGlvbiI6WzAsMCwwXSwic2NhbGUiOlswLjUsMC41LDAuNV0sInciOnsicG9zaXRpb24iOjAuNX19XSwibnVtUG9pbnRzIjoxMDAwMDAsInBvaW50U2l6ZSI6MSwiY29sb3JNb2RlIjoidHJhbnNmb3JtIiwiY29sb3JHYW1tYSI6MSwicmFtcFBhbGV0dGVJZCI6ImxlZ2FjeSIsImZvdXJEQ29sb3IiOiJ3Qmx1ZU9yYW5nZSIsImZvdXJERGVwdGhGYWRlIjpmYWxzZSwicmVuZGVyU3R5bGUiOiJkZXB0aEZhZGUiLCJzaG93R3VpZGVzIjp0cnVlLCJmbGFtZSI6eyJleHBvc3VyZSI6MSwiaXRlcmF0aW9ucyI6MjAwMDAwMDAsImdhbW1hIjoyLjQsInZpYnJhbmN5IjoxLCJzdXBlcnNhbXBsZSI6MiwiZXN0aW1hdG9yUmFkaXVzIjo2LCJlc3RpbWF0b3JNaW5pbXVtUmFkaXVzIjowLCJlc3RpbWF0b3JDdXJ2ZSI6MC40LCJwYWxldHRlSWQiOiJzcGVjdHJ1bSJ9LCJzb2xpZCI6eyJyZXNvbHV0aW9uIjoxOTIsIml0ZXJhdGlvbnMiOjIwMDAwMDAwLCJ0aHJlc2hvbGQiOjAuMywibGlnaHRBemltdXRoIjoxMzUsImxpZ2h0RWxldmF0aW9uIjo1MCwiYW1iaWVudCI6MC4yNSwiZW52TGlnaHQiOjAsImZsb29yRW5hYmxlZCI6ZmFsc2UsImZsb29yUGF0dGVybiI6InNvbGlkIiwiZmxvb3JUaWxlU2NhbGUiOjAuNjQsImZsb29yRW1pc3Npb24iOjAsInBhbGV0dGVJZCI6InNwZWN0cnVtIn0sInN1cmZhY2UiOnsibGlnaHRBemltdXRoIjoxMzUsImxpZ2h0RWxldmF0aW9uIjo1MCwiYW1iaWVudCI6MC4yNSwiY29sb3JTb3VyY2UiOiJ0cmFuc2Zvcm0iLCJwYWxldHRlSWQiOiJzcGVjdHJ1bSIsImNvbG9yU3BlZWQiOjAuNSwiZW52TGlnaHQiOjAuMzUsImZsb29yUGF0dGVybiI6InNvbGlkIiwiZmxvb3JUaWxlU2NhbGUiOjAuNjQsImZsb29yRW1pc3Npb24iOjB9LCJzeW1tZXRyeSI6eyJvcmRlciI6MSwicGxhbmUiOiJ4eiJ9LCJnbG93QnJpZ2h0bmVzcyI6MSwiYmFsbG9vbkVjaG8iOmZhbHNlLCJiYWxsb29uUmFkaXVzIjoxLjYsImJhbGxvb25UaW50IjoiIzAwMDAwMCIsImJhbGxvb25UaW50U3RyZW5ndGgiOjAsImZvZ0RlbnNpdHkiOjEsImZvZ1RpbnQiOiIjZmZmZmZmIiwiZm9nVGludFN0cmVuZ3RoIjowLCJnbG93QnJpZ2h0bmVzcyI6MSwiZ3JvdW5kUGxhbmUiOmZhbHNlLCJmaW5hbFRyYW5zZm9ybSI6eyJwb3NpdGlvbiI6WzAuMSwwLjA1LC0wLjFdLCJyb3RhdGlvbiI6WzAuMTUsLTAuMiwwLjI1XSwic2NhbGUiOlswLjg1LDAuODUsMC44NV0sInZhcmlhdGlvbnMiOlt7InR5cGUiOiJtYW5kZWxib3giLCJ3ZWlnaHQiOjEuMX1dLCJ3Ijp7InBvc2l0aW9uIjotMC4wOCwicm90YXRpb24iOnsieXciOi0wLjJ9fX19",
  },
];

function parseArgs(argv) {
  const out = {
    url: "https://localhost:4173",
    display: undefined,
    settleMs: 120000,
    force: false,
    tier: parseTierArg(argv),
  };
  for (const raw of argv) {
    const [key, value] = raw.replace(/^--/, "").split("=");
    if (key === "url" && value) out.url = value.replace(/\/+$/, "");
    else if (key === "display") out.display = value ?? ":0";
    else if (key === "settle" && value) out.settleMs = Number(value);
    else if (key === "force")
      out.force = value === undefined || value !== "false";
  }
  return out;
}

/** The shipped 4D escape-time presets, by their menu VALUE — the
 * `PRESET_RENDER_HINTS` route sends all three straight to Surface, so
 * loading one and pressing Surface is a user's whole first contact. */
const PRESETS_4D = [
  {
    value: "mandelboxBrick",
    what: "mandelboxCube turned 1 rad in xw — the cube stretched into a wide brick",
  },
  {
    value: "mandelboxColumn",
    what: "the same map turned in yw instead — the rotation plane picks the long axis",
  },
  {
    value: "hybridChainShells",
    what: "hybridChainQuaternion with the rotation on its POWER link — the one position that costs no rays",
  },
];

const NON_BACKDROP_TOL = 10;

/** The least a thick frame's bright side may be of the same object's at
 * thickness 0 (see {@link litLuma}; measured figures in the header). */
const THICK_LIT_MIN = 0.8;

/** The canvas's SCENE pixels, as a PNG: everything left of the panel, which
 * is painted OVER the canvas and so is part of any plain screenshot of it.
 * Left in, the panel alone reads as 37% "drawn" and its white text as the
 * brightest thing in the frame, and neither check below can fail. */
async function canvasShot(page) {
  const clip = await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    if (!canvas) return null;
    const c = canvas.getBoundingClientRect();
    const p = document.getElementById("panel")?.getBoundingClientRect();
    const right = p && p.width > 0 ? Math.min(c.right, p.left - 4) : c.right;
    return { x: c.left, y: c.top, width: right - c.left, height: c.height };
  });
  if (!clip || clip.width < 64) return null;
  return page.screenshot({ type: "png", clip });
}

/** Share of canvas pixels that differ from the frame's own corners. */
async function frameCoverage(page, shot) {
  return page.evaluate(
    async ({ bytes, tol }) => {
      const blob = new Blob([new Uint8Array(bytes)], { type: "image/png" });
      const bitmap = await createImageBitmap(blob);
      const w = 128;
      const h = Math.max(1, Math.round((bitmap.height / bitmap.width) * w));
      const off = document.createElement("canvas");
      off.width = w;
      off.height = h;
      const ctx = off.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0, w, h);
      const { data } = ctx.getImageData(0, 0, w, h);
      const at = (x, y) => {
        const i = (y * w + x) * 4;
        return [data[i], data[i + 1], data[i + 2]];
      };
      const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
      let n = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const p = at(x, y);
          const backdrop = corners.some(
            (c) =>
              Math.abs(c[0] - p[0]) <= tol &&
              Math.abs(c[1] - p[1]) <= tol &&
              Math.abs(c[2] - p[2]) <= tol,
          );
          if (!backdrop) n++;
        }
      }
      return n / (w * h);
    },
    { bytes: Array.from(shot), tol: NON_BACKDROP_TOL },
  );
}

/** Mean luma of the brightest tenth of a frame's non-backdrop pixels — how
 * brightly the LIT side of the object is drawn. A thick slice whose lighting
 * samples find no surface to measure loses its normal and its light at once
 * and keeps only the ambient term, with silhouette and color still right, so
 * neither the coverage check nor the zero-thickness identity can see it. */
async function litLuma(page, shot) {
  return page.evaluate(
    async ({ bytes, tol }) => {
      const blob = new Blob([new Uint8Array(bytes)], { type: "image/png" });
      const bitmap = await createImageBitmap(blob);
      const off = document.createElement("canvas");
      off.width = bitmap.width;
      off.height = bitmap.height;
      const ctx = off.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0);
      const { width: w, height: h } = off;
      const { data } = ctx.getImageData(0, 0, w, h);
      const lumas = [];
      for (let y = 0; y < h; y++) {
        // The backdrop is a vertical gradient: each row's own edge is it.
        const e = y * w * 4;
        for (let x = 0; x < w; x++) {
          const i = e + x * 4;
          if (
            Math.abs(data[i] - data[e]) <= tol &&
            Math.abs(data[i + 1] - data[e + 1]) <= tol &&
            Math.abs(data[i + 2] - data[e + 2]) <= tol
          ) {
            continue;
          }
          lumas.push(
            0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2],
          );
        }
      }
      if (lumas.length === 0) return null;
      lumas.sort((a, b) => b - a);
      const top = lumas.slice(0, Math.max(1, Math.round(lumas.length / 10)));
      return top.reduce((sum, v) => sum + v, 0) / top.length;
    },
    { bytes: Array.from(shot), tol: NON_BACKDROP_TOL },
  );
}

/** FULL-RESOLUTION difference between two canvas screenshots — the
 * zero-thickness identity check's instrument. `changedFraction` counts
 * pixels with ANY channel difference, so 0 is exactly "byte-identical" and
 * there is no threshold to argue about; `maxDelta` is the strongest single
 * channel move, which is the number the identity claim is stated in. Same
 * arithmetic as `explorer-balloon-4d.verify.mjs`'s `imageDiff`, minus its
 * panel-region slicing — there is no panel in a canvas screenshot. */
async function imageDiff(page, aPng, bPng) {
  return page.evaluate(
    async ({ a64, b64 }) => {
      const bitmap = async (encoded) => {
        const raw = atob(encoded);
        const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
        return createImageBitmap(new Blob([bytes], { type: "image/png" }));
      };
      const [a, b] = await Promise.all([bitmap(a64), bitmap(b64)]);
      if (a.width !== b.width || a.height !== b.height) {
        return {
          changedFraction: 1,
          meanAbs: 255,
          maxDelta: 255,
          width: 0,
          height: 0,
        };
      }
      const pixels = (image) => {
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height).data;
      };
      const pa = pixels(a);
      const pb = pixels(b);
      let changed = 0;
      let sum = 0;
      let maxDelta = 0;
      for (let i = 0; i < pa.length; i += 4) {
        const dr = Math.abs(pa[i] - pb[i]);
        const dg = Math.abs(pa[i + 1] - pb[i + 1]);
        const db = Math.abs(pa[i + 2] - pb[i + 2]);
        const delta = Math.max(dr, dg, db);
        if (delta > 0) changed++;
        sum += dr + dg + db;
        maxDelta = Math.max(maxDelta, delta);
      }
      const count = pa.length / 4;
      return {
        changedFraction: changed / count,
        meanAbs: sum / (count * 3),
        maxDelta,
        width: a.width,
        height: a.height,
      };
    },
    { a64: aPng.toString("base64"), b64: bPng.toString("base64") },
  );
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const fast = args.tier === "fast";
  // The fast tier's raster rides the app's own `?surfacemaxrays` device
  // ceiling stand-in (scripts/lib/fast-tier.mjs): the live pane FITS under
  // the cap and blits up to an UNCHANGED 1024x640 canvas, so the page, the
  // panel and every DOM interaction stay exactly the full tier's. A
  // half-size viewport was measured and rejected — the app's panel
  // collapses behind its ☰ toggle below its 640px breakpoint.
  await guardFreshDist({ url: args.url });
  // The frame cache (docs/gate-velocity.md), wired to the THICK frame of the
  // thickness scenes only — the one settle that dominates this gate's wall
  // (the cover's h=0.2 work; entry and reset settles are ~2s class). The
  // drive machinery stays live in both paths: the slider row's availability,
  // the `landed` commit and the latch-clear observation all still run, and
  // the zero-thickness identity stays a FRESH entry-vs-reset byte compare.
  // What a hit skips is only the expensive completed settle at h=0.2 — the
  // frame it would produce is memoized evidence under the exact key
  // (document + driven thickness + samples + device + engine). The reset
  // drive's latch-clear, which a skipped h=0.2 settle would make a vacuous
  // poll, is on the cached path implied by its completed h=0 settle plus the
  // identity check backstopping that the capture is the h=0 frame.
  // `--force` never looks up; a store error degrades to uncached.
  const cache = createFrameCache({
    gate: "surface-4d-lift",
    force: args.force,
    log: (line) => console.error(line),
  });
  const bundleHash = await cache.bundleHash(
    path.resolve(
      fileURLToPath(new URL(".", import.meta.url)),
      "..",
      "dist",
      "app",
    ),
  );
  const flags = [
    "--enable-unsafe-webgpu",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
  ];
  if (args.display !== undefined) flags.push("--no-sandbox");
  else flags.push("--headless=new");
  // The machine's conditions, before this gate puts its own browser on the
  // GPU: the engine column is a measurement, so the run carries its own
  // conditions rather than asserting "a quiet machine" in prose.
  const quiet = await quietBaseline(console.error);
  const contended = contendedReason(quiet);
  if (contended) {
    console.error(
      `UNCERTIFIED: another process was already on the GPU — ${contended};` +
        " do not read this run's engine/timing rows.",
    );
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
    headless: false,
    args: flags,
    ...(args.display !== undefined
      ? { env: { ...process.env, DISPLAY: args.display } }
      : {}),
  });
  let failed = false;
  process.stdout.write(
    `tier=${tierLabel(args.tier)}` +
      (fast
        ? ` samples=1 maxrays=${tierUrlParams("fast").surfacemaxrays}`
        : "") +
      "\n",
  );
  try {
    const page = await browser.newPage({
      ignoreHTTPSErrors: true,
      viewport: { width: 1024, height: 640 },
    });
    page.on("pageerror", (e) => {
      process.stderr.write(`[page:uncaught] ${e.message}\n`);
    });
    // The key's device field asks the BROWSER which adapter it renders
    // with — the page is on the app's origin after its first goto (a
    // secure context, which about:blank is not), and the probe is memoized
    // per engine.
    const deviceSigs = new Map();
    const deviceFor = async (wanted) => {
      if (!deviceSigs.has(wanted)) {
        deviceSigs.set(wanted, await readDeviceSignature(page, wanted));
      }
      return deviceSigs.get(wanted);
    };
    const envFor = (scene) => ({
      surfacestate: "1",
      // The fast tier's URL params (one antialiasing pass + the ray cap)
      // are the key's env — the tiers' cache entries are separate by it.
      ...tierUrlParams(args.tier),
      // The cover scenes pin 1 at every tier; the fast tier pins 1 on
      // every scene. They agree at 1 either way.
      ...(scene.samples !== undefined
        ? { surfacesamples: String(scene.samples) }
        : {}),
    });
    const keyFieldsFor = async (scene, pose) =>
      cache.disabled || bundleHash === null
        ? null
        : gateKeyFields({
            bundle: bundleHash,
            document: scene.hash,
            ...(pose === undefined ? {} : { pose }),
            engine: scene.engine,
            viewport: { width: 1024, height: 640, scale: 1 },
            device: await deviceFor(scene.engine),
            env: envFor(scene),
          });
    // Per-scene frame-pure predicates, for the fast tier's pilot compare
    // (the pilot re-asserts the same predicates of the FIRST scene at full
    // resolution and the run fails if the two tiers disagree).
    const scenePredicates = new Map();
    for (const scene of SCENES) {
      // A unique query per scene, because navigating to a URL that differs
      // only in its FRAGMENT does not reload — and this app reads the
      // scene hash exactly once, at boot. Without it every scene after the
      // first renders the first one (measured: three different documents,
      // three identical hit counts).
      const url =
        `${args.url}/?surfacestate&scene=${scene.name}` +
        // The cover scenes pin 1 at every tier; the fast tier pins 1 on
        // every scene. One param either way.
        `${scene.samples !== undefined || fast ? `&surfacesamples=${String(scene.samples ?? 1)}` : ""}` +
        // The tier's own params (the ray cap at fast) ride every page.
        Object.entries(tierUrlParams(args.tier))
          .map(([k, v]) => `&${k}=${v}`)
          .join("") +
        `#${scene.hash}`;
      await page.goto(url, { waitUntil: "load" });
      // Mutter only sends frame callbacks to VISIBLE surfaces, and the
      // settle latch this loop polls is present-gated — an occluded window
      // parks it at a deterministic percent (measured 64%/99%
      // stalls in the sibling balloon gate). Keep the window on top before
      // anything waits on it.
      await page.bringToFront();
      await page.waitForFunction(
        () => typeof window.__surfaceState === "function",
        {
          timeout: 30000,
        },
      );
      // Enter surface mode FROM THE UI, exactly as a user would — the
      // routing under test is the session start's, not a direct call.
      const enterStart = Date.now();
      await page.click("#modeSurfaceBtn");
      let state = null;
      // The scene's own budget, entry included — see the header's note on
      // the posed authored scene.
      const settleBudget = scene.settleMs ?? args.settleMs;
      const deadline = Date.now() + settleBudget;
      let entered = false;
      while (Date.now() < deadline) {
        state = await page.evaluate(() => window.__surfaceState?.() ?? null);
        if (state && state.mode !== "surface") break;
        if (state && state.firstFrame) entered = true;
        if (state && state.settled) break;
        await page.waitForTimeout(250);
      }
      const settled = Boolean(state && state.settled);
      const engine = state ? state.engine : null;
      const entrySettleMs = Date.now() - enterStart;
      // Coverage: the share of pixels that differ from the frame's own
      // corner backdrop. Engine-agnostic, and the same question the
      // blank-frame notice asks of its hit counts.
      // Coverage from a real SCREENSHOT of the canvas, not a readback:
      // a WebGL context without preserveDrawingBuffer reads back empty
      // outside its own rAF, which measures 0% for a frame that is plainly
      // there. The share of pixels differing from the frame's own corner
      // backdrop is the same question the blank-frame notice asks of
      // its hit counts, and it is engine-agnostic.
      const entryShot = await canvasShot(page);
      const drawn = entryShot ? await frameCoverage(page, entryShot) : null;
      let thicknessOk = true;
      let thicknessNote = "";
      if (scene.thickness !== undefined) {
        // The panel's availability answer: for a nonlinear system the
        // bounded midpoint cover now answers, the row must be ENABLED —
        // the exact user-visible regression this phase exists for.
        const rowEnabled = await page.evaluate(() => {
          const el = document.getElementById("fourDSliceThicknessSlider");
          return el instanceof HTMLInputElement && !el.disabled;
        });
        // Drive the panel's own live-edit pair to a value and observe the
        // settle latch CLEAR — a latch that never clears means nothing new
        // was asked for (a vacuous pass). The completed settle that follows
        // is the caller's business, so the cached path can skip exactly
        // that while the drive's own observations stay live.
        const driveThickness = async (value) => {
          const landed = await page.evaluate((value) => {
            const el = document.getElementById("fourDSliceThicknessSlider");
            if (!(el instanceof HTMLInputElement)) return false;
            el.value = String(value);
            // `input` stores the value (no cloud meaning, so it
            // deliberately skips the slice push), and `change` is the
            // commit-on-release that re-arms the tracer.
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
            return true;
          }, value);
          // The slider stores the value synchronously, but the tracer reads
          // it in the animation loop's per-frame `setSurface4View` push, so
          // the settle latch clears a frame or two later. Poll for that
          // clear — a latch that never clears means nothing new was asked
          // for (a vacuous pass).
          let invalidated = false;
          const invalidateDeadline = Date.now() + 10000;
          while (!invalidated && Date.now() < invalidateDeadline) {
            invalidated = await page.evaluate(() => {
              const state = window.__surfaceState?.();
              return Boolean(
                state && state.mode === "surface" && !state.settled,
              );
            });
            if (!invalidated) await page.waitForTimeout(100);
          }
          return { landed, invalidated };
        };
        const awaitSettle = async (budgetMs) => {
          const settleStart = Date.now();
          const deadline = Date.now() + budgetMs;
          let next = null;
          while (Date.now() < deadline) {
            next = await page.evaluate(() => window.__surfaceState?.() ?? null);
            if (next && next.settled) break;
            await page.waitForTimeout(250);
          }
          return {
            settled: Boolean(next && next.settled),
            engine: next ? next.engine : null,
            settleMs: Date.now() - settleStart,
          };
        };
        // The thick frame's key states the gate-driven thickness as the
        // pose (the drive persists it into the session's fourD pose — the
        // slab gate's share-link payload is the proof).
        const thickFields = await keyFieldsFor(scene, {
          sliceThickness: scene.thickness,
        });
        const thickHit = thickFields
          ? await cache.lookup(thickFields, `${scene.name}@thick`)
          : null;
        if (thickHit) {
          console.error(
            `[frame-cache] ${scene.name}: thick settle skipped — frame recorded ${new Date(thickHit.entry.meta.createdAtMs).toISOString()}`,
          );
        }
        const thick = await driveThickness(scene.thickness);
        let thickShot = null;
        let thickDrawn = null;
        let thickSettled = false;
        let thickSettleMs = null;
        let thickEngine = null;
        let thickCached = false;
        if (thick.landed && thick.invalidated && thickHit) {
          // The cached path: the h=0.2 cover settle — this gate's wall —
          // is skipped; the recorded frame answers DRAW, and the engine it
          // was rendered by is the key's own (verified against the live
          // session at record time).
          thickCached = true;
          thickShot = thickHit.png;
          thickSettled = true;
          thickEngine =
            (thickHit.entry.verdict && thickHit.entry.verdict.engine) ||
            scene.engine;
        } else if (thick.landed && thick.invalidated) {
          const settle020 = await awaitSettle(settleBudget);
          thickSettled = settle020.settled;
          thickSettleMs = settle020.settleMs;
          thickEngine = settle020.engine;
          if (thickSettled) {
            thickShot = await canvasShot(page);
            if (thickShot && thickFields && thickEngine === scene.engine) {
              thickDrawn = await frameCoverage(page, thickShot);
              await cache.record(thickFields, {
                scenario: `${scene.name}@thick`,
                png: thickShot,
                verdict: { engine: thickEngine, drawn: thickDrawn },
                wallMs: settle020.settleMs,
              });
            }
          }
        }
        if (
          thick.landed &&
          thick.invalidated &&
          thickShot &&
          thickDrawn === null
        ) {
          thickDrawn = await frameCoverage(page, thickShot);
        }
        // ZERO THICKNESS IS THE IDENTITY, measured as PIXELS: back to 0 on
        // the same slider, then a full-resolution diff of the fresh settle
        // against the pre-thickness frame. The compute renderer is
        // bit-reproducible once settled and the h=0 path is the point
        // kernel by construction, so the bar is exact equality — the one
        // form of this claim a shading difference cannot sneak past. Both
        // sides stay FRESH renders in both paths (the cached thick frame
        // never stands in for either side), so the identity claim is never
        // a cached frame agreeing with itself.
        const reset = await driveThickness(0);
        const settleZero = await awaitSettle(settleBudget);
        // On the cached-thick path the h=0.2 settle never completed, so the
        // reset drive's own latch-clear poll would be vacuous; the
        // completed h=0 settle plus the identity check below — which fails
        // if the capture were the h=0.2 frame — carry that observation.
        const resetInvalidated = thickCached
          ? settleZero.settled
          : reset.invalidated;
        const resetShot =
          resetInvalidated && settleZero.settled
            ? await canvasShot(page)
            : null;
        const identity =
          entryShot && resetShot
            ? await imageDiff(page, entryShot, resetShot)
            : null;
        // THE THICK FRAME IS LIT: its bright side against the entry frame's
        // own, same object, same light.
        const entryLuma = entryShot ? await litLuma(page, entryShot) : null;
        const thickLuma = thickShot ? await litLuma(page, thickShot) : null;
        const lit =
          entryLuma !== null && thickLuma !== null ? thickLuma / entryLuma : 0;
        thicknessOk =
          lit >= THICK_LIT_MIN &&
          rowEnabled &&
          thick.landed &&
          thick.invalidated &&
          thickSettled &&
          thickDrawn !== null &&
          thickDrawn > 0.005 &&
          resetInvalidated &&
          settleZero.settled &&
          identity !== null &&
          identity.maxDelta === 0;
        thicknessNote =
          `  tier=${tierLabel(args.tier)} ` +
          `thickness=${scene.thickness} samples=${scene.samples ?? (fast ? 1 : "default")} ` +
          `rowEnabled=${String(rowEnabled).padEnd(5)} ` +
          `invalidated=${String(thick.invalidated).padEnd(5)} ` +
          `reSettled=${String(thickSettled).padEnd(5)}${thickCached ? "(cached)" : ""} ` +
          `thick=${thickCached ? "cached" : ((thickSettleMs ?? 0) / 1000).toFixed(1) + "s"} ` +
          `reDrawn=${thickDrawn === null ? "n/a" : (thickDrawn * 100).toFixed(1) + "%"} ` +
          `lit=${lit.toFixed(2)} (min ${THICK_LIT_MIN}) ` +
          `zeroReset=${String(settleZero.settled).padEnd(5)} ` +
          `reset=${(settleZero.settleMs / 1000).toFixed(1)}s ` +
          `identity=${
            identity === null
              ? "n/a"
              : `max${identity.maxDelta} changed ${(identity.changedFraction * 100).toFixed(3)}%`
          }`;
      }
      const ok =
        entered &&
        settled &&
        drawn !== null &&
        drawn > 0.005 &&
        engine !== null &&
        thicknessOk;
      scenePredicates.set(scene.name, {
        entered,
        settled,
        drew: drawn !== null && drawn > 0.005,
        engineOk: args.display === undefined || engine === scene.engine,
      });
      if (!ok) failed = true;
      const enginePass =
        args.display === undefined || engine === scene.engine
          ? ""
          : "  ENGINE MISMATCH";
      process.stdout.write(
        `${ok ? "PASS" : "FAIL"}  ${scene.name.padEnd(20)} ` +
          `tier=${tierLabel(args.tier)} ` +
          `entered=${String(entered).padEnd(5)} settled=${String(settled).padEnd(5)} ` +
          `settle=${(entrySettleMs / 1000).toFixed(1)}s ` +
          `engine=${String(engine).padEnd(8)} (want ${scene.engine}) ` +
          `drawn=${drawn === null ? "n/a" : (drawn * 100).toFixed(1) + "%"}` +
          `${enginePass}${thicknessNote}\n  ${scene.what}\n`,
      );
      if (args.display !== undefined && engine !== scene.engine) failed = true;
      // Back to the explorer so the next scene's entry is a fresh session.
      await page.click("#modePointsBtn").catch(() => {});
    }

    // PHASE 2: the shipped 4D escape-time presets, loaded FROM
    // THE MENU rather than as a hash — which is the only way to check
    // what a user's first contact with them actually does, and what
    // `escape-family.verify.mjs` does for the 3D group it covers (this
    // group is the 4D one, which that script does not read). Unit tests
    // pin the gate and the fill; nothing but this pins that the option
    // exists, loads, and draws.
    for (const preset of PRESETS_4D) {
      await page.goto(`${args.url}/?surfacestate&preset=${preset.value}`, {
        waitUntil: "load",
      });
      await page.bringToFront();
      await page.waitForFunction(
        () => typeof window.__surfaceState === "function",
        { timeout: 30000 },
      );
      await page.selectOption("#presetSelect", preset.value);
      await page.click("#modeSurfaceBtn");
      let state = null;
      const deadline = Date.now() + args.settleMs;
      let entered = false;
      while (Date.now() < deadline) {
        state = await page.evaluate(() => window.__surfaceState?.() ?? null);
        if (state && state.mode !== "surface") break;
        if (state && state.firstFrame) entered = true;
        if (state && state.settled) break;
        await page.waitForTimeout(250);
      }
      const settled = Boolean(state && state.settled);
      const engine = state ? state.engine : null;
      const presetShot = await canvasShot(page);
      const drawn = presetShot ? await frameCoverage(page, presetShot) : null;
      const ok =
        entered &&
        settled &&
        drawn !== null &&
        drawn > 0.005 &&
        engine !== null;
      if (!ok) failed = true;
      if (args.display !== undefined && engine !== "compute") failed = true;
      process.stdout.write(
        `${ok ? "PASS" : "FAIL"}  preset:${preset.value.padEnd(13)} ` +
          `tier=${tierLabel(args.tier)} ` +
          `entered=${String(entered).padEnd(5)} settled=${String(settled).padEnd(5)} ` +
          `engine=${String(engine).padEnd(8)} (want compute) ` +
          `drawn=${drawn === null ? "n/a" : (drawn * 100).toFixed(1) + "%"}` +
          `\n  ${preset.what}\n`,
      );
      await page.click("#modePointsBtn").catch(() => {});
    }

    // THE PILOT (fast runs only): one full-resolution sample — the FIRST
    // scene, re-rendered at the full viewport with the default samples —
    // asserting the same predicates its fast pass asserted. This is the
    // run's fast-vs-full correspondence (scripts/lib/fast-tier.mjs): a
    // divergence fails the run with the predicates named, because a fast
    // tier that stopped tracking the full one is a lying green line. This
    // gate's pilot is deliberately live-only: the cache holds thick frames
    // only, so there is no full-tier entry to refresh here. A full run has
    // no pilot — the whole run is the anchor.
    if (fast) {
      const pilotScene = SCENES[0];
      const fastPredicates = scenePredicates.get(pilotScene.name);
      const pilotPage = await browser.newPage({
        ignoreHTTPSErrors: true,
        viewport: { width: 1024, height: 640 },
      });
      pilotPage.on("pageerror", (e) => {
        process.stderr.write(`[page:uncaught] ${e.message}\n`);
      });
      try {
        // The full tier's own URL convention for this scene: no samples
        // override (the scene carries none, so the persisted detent rules).
        const pilotUrl =
          `${args.url}/?surfacestate&scene=${pilotScene.name}` +
          `#${pilotScene.hash}`;
        await pilotPage.goto(pilotUrl, { waitUntil: "load" });
        await pilotPage.bringToFront();
        await pilotPage.waitForFunction(
          () => typeof window.__surfaceState === "function",
          { timeout: 30000 },
        );
        await pilotPage.click("#modeSurfaceBtn");
        let state = null;
        const deadline = Date.now() + args.settleMs;
        let entered = false;
        while (Date.now() < deadline) {
          state = await pilotPage.evaluate(
            () => window.__surfaceState?.() ?? null,
          );
          if (state && state.mode !== "surface") break;
          if (state && state.firstFrame) entered = true;
          if (state && state.settled) break;
          await pilotPage.waitForTimeout(250);
        }
        const settled = Boolean(state && state.settled);
        const engine = state ? state.engine : null;
        const shot = await canvasShot(pilotPage);
        const drawn = shot ? await frameCoverage(pilotPage, shot) : null;
        const pilotPredicates = {
          entered,
          settled,
          drew: drawn !== null && drawn > 0.005,
          engineOk: args.display === undefined || engine === pilotScene.engine,
        };
        const corr = tierCorrespondence(fastPredicates ?? {}, pilotPredicates);
        const pilotOk =
          settled &&
          engine !== null &&
          corr.agree &&
          Object.values(pilotPredicates).every(Boolean);
        if (!pilotOk) failed = true;
        process.stdout.write(
          `${pilotOk ? "PASS" : "FAIL"}  pilot:${pilotScene.name.padEnd(13)} ` +
            `tier=fast vs tier=full ` +
            `${corr.agree ? "agree" : `DIVERGED ${corr.diverged.join(",")}`} ` +
            `settled=${String(settled).padEnd(5)} ` +
            `engine=${String(engine).padEnd(8)} (want ${pilotScene.engine}) ` +
            `drawn=${drawn === null ? "n/a" : (drawn * 100).toFixed(1) + "%"}\n` +
            `  ${pilotScene.what}\n`,
        );
      } finally {
        await pilotPage.close().catch(() => {});
      }
    }
  } finally {
    await cache.prune();
    await browser.close();
  }
  process.exit(failed ? 3 : 0);
}

run().catch((e) => {
  process.stderr.write(
    `[surface-4d-lift] ${e instanceof Error ? e.stack : String(e)}\n`,
  );
  process.exit(1);
});
