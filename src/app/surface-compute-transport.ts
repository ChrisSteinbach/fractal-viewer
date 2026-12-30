/** Replay decisions for the optical transport lane. Each chunk must finish
 * before its successor can use the status or continuation slots. The GPU
 * executor owns buffers, submissions, timing and session generations. */
import { DIELECTRIC_REPLAY_PASSES } from "../fractal/surface-dielectric";
import {
  FINITE_TRANSPORT_RUNNING,
  SPHERE_INVERSION_POOL_FRESH_BIT,
  SPHERE_INVERSION_POOL_SPEC_BIT,
  SPHERE_INVERSION_POOL_PASS_MASK,
  SPHERE_INVERSION_POOL_RAY_BITS,
  SPHERE_INVERSION_POOL_RAY_MASK,
  sphereInversionPoolWord,
  SPHERE_INVERSION_TRANSPORT_LOG_SLOTS,
} from "../fractal/finite-transport-work";
import {
  SURFACE_GPU_TRANSPORT_COMPLETE,
  SURFACE_GPU_TRANSPORT_INVALID,
  SURFACE_GPU_TRANSPORT_PENDING,
  SURFACE_GPU_TRANSPORT_RESIDUAL,
  SURFACE_GPU_TRANSPORT_SKIPPED,
  SURFACE_GPU_TRANSPORT_UNRESOLVED,
} from "../fractal/surface-de-gpu-layout";
import {
  SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS,
  SURFACE_COMPUTE_WORKGROUP_SIZE,
  shadeHitBatchSize,
  type ShadeHitCost,
  type ShadeSizerState,
  initialShadeHitCost,
  SURFACE_COMPUTE_SHADE_HIT_CAP_START,
  nextShadeBatchSize,
  nextShadeHitCost,
} from "./surface-compute-batches";
/** {@link shadeHitBatchSize} for the transport lane: the same model and
 * floor, with the predicted total held under
 * {@link SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS}. Pure, tested. */
export function transportBatchSize(cost: ShadeHitCost, cap: number): number {
  const room =
    SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS * 1000 - cost.interceptUs;
  const byCeiling = Math.floor(
    Math.max(0, room) / Math.max(1, cost.marginalUs),
  );
  return Math.max(
    SURFACE_COMPUTE_WORKGROUP_SIZE,
    Math.min(shadeHitBatchSize(cost, cap), byCeiling),
  );
}

/**
 * The sphere-inversion transport POOL's slot capacity: its continuation
 * buffer's slots and the most rays one pool chunk dispatches. Larger than
 * {@link SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH}, which is where the pool
 * pinned on the RX 7900 XTX: 4,096 rays is well under one wave per compute
 * unit, and every chunk's width still climbs the lane's own ladder against
 * {@link SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS}. At 2,352 B a slot
 * the buffer is 36.8 MiB, inside the envelope's 128 MiB of additional state
 * with the export raster's transport records.
 */
export const SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS = 16384;

/**
 * The share of a transport pool's predicted pending pixels (the speculative
 * replay passes' prediction, the pool's doc) that must go pending again for
 * the next pool at that raster to speculate. A steady view repeats its
 * pending set exactly; a moving one shifts it, and every wrongly speculated
 * lane slows the chunks the real rays run in (measured: 64 lanes that never
 * went pending took a 4D preview 0.57 -> 0.96 s).
 */
export const SURFACE_COMPUTE_TRANSPORT_SPEC_MIN_OVERLAP = 0.5;

/**
 * How many replay passes a ray that has GONE PENDING keeps speculated ahead
 * of its real one (the pool's doc), for rays the prediction did not seed: a
 * session's first frame at a raster has no prediction. The evidence is the
 * ray's own pending outcome, not a guess about other rays, so a session that
 * never goes pending (a 4D starter) never speculates. Pass 0 still runs
 * alone and the rest side by side: the cost sheet's worst critical path is
 * 119,747 evaluations in order against 79,021 (at 64 px; 142,712 against
 * 86,850 at 192 px), and no traced ray ran past pass 3, so one pass ahead
 * reaches nearly all of it and wastes at most one lane per pending ray.
 * MEASURED (RX 7900 XTX, pixel-identical): the 3D starter's cold 4-spp
 * settle 4.8-4.9 -> 4.1-4.3 s; its cold PREVIEW unchanged, because that
 * frame's tail is the path guard's traces, not pending chains ("Cold frames"
 * in docs/sphere-inversion-family.md). A PREDICTED ray never chains: past
 * its known depth the extra lane is pure loss, measured as the warm repeat
 * 0.82 -> 1.02 s before the exclusion.
 */
export const SURFACE_COMPUTE_TRANSPORT_SPEC_AHEAD = 1;
/**
 * The sphere-inversion continuation's per-submission TARGET (ms) for a
 * chunk whose quantum the ladder has grown — an eighth of
 * {@link SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS}, a thirtieth of the
 * AMD box's ~2.0 s job cut.
 *
 * WHY A LADDER. A trace that rides the processed-path guard is 2,048
 * paths, 64 chunks at the base quantum of 32, and once the pool's queue has
 * drained those few traces are all that run: each chunk is a few rays'
 * worth of work behind a ~4 ms status round trip (measured under fixed
 * batches on the curved-glass starter's settle, RX 7900 XTX: chunks entered
 * with under a tenth of the batch still running were ~45% of the
 * transport's wall time). The base quantum exists to bound a FULL-width
 * chunk, and a draining pool no longer needs it. It grows only while the
 * pool cannot widen (the pool loop's width-first rule).
 *
 * WHY IT IS SAFE: TWO INDEPENDENT GUARDS. A chunk's rays are a subset of
 * the previous chunk's (a finished slot never restarts inside its batch),
 * so doubling the quantum at most doubles a chunk's cost at a stationary
 * per-path price, and the ladder doubles only after a chunk measured under
 * HALF this target; a chunk over the target halves the quantum, one over
 * twice it drops to the base. But a measured chunk is an AVERAGE over its
 * paths, and one path's cost spans its march's whole step budget, so a
 * lane that turns from cheap paths to a streak of expensive ones could
 * outrun any average. Hence the second guard, {@link transportQuantumCap}:
 * a FULL-width base chunk runs thousands of lanes at the base quantum, so
 * its time is the slowest of their base-quantum paths, and the quantum may
 * never grow past the multiple of the base at which the latest such
 * chunk's per-path price would reach half the transport ceiling. A subject
 * whose full-width chunk is already heavy (the 600-cell, ~0.5 s) never
 * grows.
 * Every chunk stays its own submission, so the watchdog's unit is
 * unchanged. A pause moves no pixel at any quantum
 * (`finite-transport-work.ts`), which the bench's chunk-identity rows pin.
 */
export const SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS = 64;

/** The pool's quantum ceiling from its latest full-width base chunk (the
 * target's doc, second guard): the largest multiple of `base` at which that
 * chunk's per-path price stays under half
 * {@link SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS}, never below `base`
 * and never above `maxProcessed`, past which no trace can pause. Pure,
 * tested. */
export function transportQuantumCap(
  base: number,
  fullChunkMs: number,
  maxProcessed: number,
): number {
  const multiple = Math.floor(
    SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS /
      2 /
      Math.max(1, Number.isFinite(fullChunkMs) ? fullChunkMs : Infinity),
  );
  return Math.max(base, Math.min(maxProcessed, base * Math.max(1, multiple)));
}

/** The next chunk's quantum from the last chunk's measured work (the
 * target's doc, first guard). Never below `base`, never above `max` — the
 * pool's {@link transportQuantumCap}. Pure, tested. */
export function nextTransportQuantum(
  current: number,
  base: number,
  lastChunkMs: number,
  max: number,
): number {
  if (!(lastChunkMs <= SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS * 2))
    return base;
  if (lastChunkMs > SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS)
    return Math.max(base, Math.floor(current / 2));
  if (lastChunkMs < SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS / 2)
    return Math.min(Math.max(base, max), current * 2);
  return current;
}
/** One sample's transport tally from the joint pool. */
export interface JointTransportTally {
  resolved: number;
  unresolved: number;
  invalid: number;
  passes: number;
  /** Unresolved traces by failure/reason class, the trace feed's detail. */
  failures: Map<string, number>;
}

export interface TransportPrediction {
  width: number;
  height: number;
  passes: Map<number, number>;
  /** Whether the prediction before it came true
   * ({@link SURFACE_COMPUTE_TRANSPORT_SPEC_MIN_OVERLAP}). */
  stable: boolean;
}

export function newTransportTally() {
  return {
    resolved: 0,
    unresolved: 0,
    invalid: 0,
    skipped: 0,
    passes: 0,
    continuationChunks: 0,
    batchMs: [] as number[],
    failures: new Map<string, number>(),
    tailCut: undefined as "budget" | "yielded" | undefined,
  };
}
interface ReplayInputs {
  rays: number;
  transportQueue: number[];
  maxDispatchRays: number;
  maxProcessed: number;
  chunkPaths: number;
  fenceMs: number;
  tr: (line: string) => void;
  tally: ReturnType<typeof newTransportTally>;
}
interface Checks {
  frameCancelled: () => boolean;
  expired: () => boolean;
  present: (done: number, total: number) => Promise<boolean>;
}
// Its OWN two-term model: a transport ray's cost is nothing like a
// shade hit's, and sharing a sizer would let the two lanes' shapes
// fight. Starts zeroed like the shade sizer does, and — like it — at
// ONE WORKGROUP of capacity, climbing the shade lane's own ladder
// against the transport ceiling: an empty model asks for everything,
// so a cap started at the maximum made the "pilot" a 4,096-ray
// dispatch, which on the 600-cell glass subject ran 2.05 s and lost
// the device on its first submission (AMD, 2026-09-23).

function freshSizer(): ShadeSizerState {
  return {
    cost: initialShadeHitCost(),
    cap: SURFACE_COMPUTE_SHADE_HIT_CAP_START,
  };
}

export async function runTransportPool(
  input: ReplayInputs & {
    width: number;
    height: number;
    sampleIndex: number;
    jointStride: number;
    joint?: { slots: number; words: number[]; tallies: JointTransportTally[] };
    speculate: boolean;
    previous: TransportPrediction | null;
    endTail?: () => boolean;
    logSlots: number;
  },
  io: Checks & {
    writeLog: (
      values: Uint32Array<ArrayBuffer>,
      offset: number,
      count: number,
    ) => void;
    dispatch: (
      words: Uint32Array<ArrayBuffer>,
      quantum: number,
    ) => Promise<{ statusCopy: Uint32Array; wallMs: number } | null>;
  },
) {
  const {
    width,
    height,
    rays,
    joint,
    jointStride,
    sampleIndex,
    maxDispatchRays,
    transportQueue,
    chunkPaths: base,
    maxProcessed,
    speculate,
    previous,
    endTail,
    logSlots,
    fenceMs,
    tr,
    tally,
  } = input;
  const { frameCancelled } = io;
  const transportSizer = freshSizer();
  let truncated = false;
  // THE REFILL POOL (the sphere-inversion lane's adaptive schedule,
  // `finite-transport-work.ts`'s slot word): a fixed batch ran chunk
  // after chunk until its slowest trace finished and every pass
  // waited for its slowest ray, so one serial ~1 s trace trailed
  // every batch and every pass. Here a slot that finishes takes the
  // next queued ray at once, and a ray whose trace came back PENDING
  // re-enters the queue at its next replay pass, so those traces run
  // BESIDE the rest of the frame and the only drain is the frame's
  // own end. A ray's arithmetic is its own at every schedule, so no
  // pixel moves. Every chunk is still one submission, sized as the
  // fixed batches were: its width by the lane's two-term model on
  // base-quantum chunks, its quantum by the ladder under its
  // per-width cap.

  const guardChunks = Math.ceil(maxProcessed / base) + 1;
  const logOn = logSlots > 0;
  const capacity = Math.min(
    rays,
    SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS,
    maxDispatchRays,
  );
  const queue: number[] = [
    ...(joint?.words ?? []),
    ...transportQueue.map((ray) =>
      sphereInversionPoolWord(sampleIndex * jointStride + ray, 0, false),
    ),
  ];
  // The rays still owed a pool slot or running in one, over every
  // sample of a joint frame: its progress counts them all.
  const poolRays = (joint?.slots ?? 1) * rays;
  const tallyOf = (word: number): JointTransportTally | undefined => {
    if (!joint) return undefined;
    const sample = Math.floor(
      (word & SPHERE_INVERSION_POOL_RAY_MASK) / jointStride,
    );
    return sample === sampleIndex ? undefined : joint.tallies[sample];
  };
  let queueHead = 0;
  const slotWord: number[] = [];
  const slotLive: boolean[] = [];
  const slotChunks: number[] = [];
  // A pinned slot's next pass re-dispatches FRESH: the flag must
  // survive to the words loop, so it is pool state, not a refill
  // local (a refill re-arms it beside slotChunks's reset).
  const slotFresh: boolean[] = [];
  // THE SPECULATIVE REPLAY PASSES (finite-transport-work.ts's SPEC
  // bit). A pending ray re-traces from scratch, so in order its passes
  // cost their SUM, and the few rays that go pending are a frame's
  // longest traces: its critical path (the cost sheet's critical-path
  // line: 24 of 2,137 glass hits, worst 119,747 evaluations in order
  // against 52,262 side by side). So a pixel that went pending in the
  // session's last pool at this raster has its later passes, up to the
  // deepest it reached, queued right beside its pass 0, and they run
  // together from the start. A speculative trace writes nothing: it
  // stores its result in its slot, however early it finishes (a later
  // pass can FAIL before its predecessor finishes — its stack fills
  // sooner, or a path only it keeps is refused — which the real
  // driver showed; only a success needs the whole superset). It is
  // HELD until its predecessor's outcome: pending promotes it to the
  // ray's real pass (a finished one commits its stored result on the
  // next dispatch, a running one writes when it finishes); anything
  // final kills it, unwritten. A pass's arithmetic is its own, so the
  // ray ends exactly as in order. Keys are the plain pool word of
  // (ray, pass).
  const slotSpec: boolean[] = [];
  /** Per ray, its outstanding speculative passes, ascending. */
  const specPasses = new Map<number, number[]>();
  /** Speculative keys waiting in the queue; cancelled keys to skip. */
  const queuedSpec = new Set<number>();
  const cancelled = new Set<number>();
  /** Running speculative keys by slot. */
  const specSlotOf = new Map<number, number>();
  /** Speculative traces that finished, held for their predecessor. */
  const heldSpec = new Set<number>();
  /** Promoted finished traces whose next dispatch commits them. */
  const committing = new Set<number>();
  /** This pool's own record for the next one: per pixel that went
   * pending, the deepest pass it reached. */
  const pendingPixels = new Map<number, number>();
  /** Rays whose passes the prediction seeded: its depth is their
   * evidence, so they never chain (SPEC_AHEAD's doc). */
  const predictedRays = new Set<number>();
  let specLaunched = 0;
  let specPromoted = 0;
  let specKilled = 0;
  const keyRay = (key: number) => key & SPHERE_INVERSION_POOL_RAY_MASK;
  // THE PENDING CHAIN'S REPLAY LOG (transportLogOn): the log rides
  // the SLOT — a pass writes its region there and its pinned
  // successor consumes it — so the pool assigns log slots to pool
  // slots and keeps the assignment until the ray finals. The arming
  // rule is the TAIL: the queue drains while the frame's long
  // traces are still live, and those are the chains the log exists
  // for. A slot the free list cannot arm traces exactly as today.
  const logFree: number[] = [];
  const slotLog: (number | undefined)[] = new Array<number | undefined>(
    capacity,
  );

  const logIndexMirror = new Uint32Array(logSlots);
  let logDirtyFrom = -1;
  let logDirtyTo = -1;
  let armedDrain = false;
  const logMarkDirty = (slot: number): void => {
    if (logDirtyFrom < 0 || slot < logDirtyFrom) logDirtyFrom = slot;
    if (logDirtyFrom < 0 || slot > logDirtyTo) logDirtyTo = slot;
  };
  const logFlush = (): void => {
    if (!logOn || logDirtyFrom < 0 || logDirtyTo < logDirtyFrom) return;

    io.writeLog(logIndexMirror, logDirtyFrom, logDirtyTo - logDirtyFrom + 1);
    logDirtyFrom = -1;
    logDirtyTo = -1;
  };
  const logArm = (slot: number): void => {
    if (!logOn || slotLog[slot] !== undefined) return;
    if (logFree.length === 0) return;
    const log = logFree.pop() as number;
    slotLog[slot] = log;
    logIndexMirror[slot] = log;
    logMarkDirty(slot);
  };
  const logRelease = (slot: number): void => {
    const log = slotLog[slot];
    if (log === undefined) return;
    slotLog[slot] = undefined;
    logFree.push(log);
    logIndexMirror[slot] = 0xffffffff;
    logMarkDirty(slot);
  };
  const killSpecs = (ray: number): void => {
    for (const pass of specPasses.get(ray) ?? []) {
      const k = sphereInversionPoolWord(ray, pass, false);
      specKilled++;
      if (queuedSpec.delete(k)) {
        cancelled.add(k);
        continue;
      }
      const s = specSlotOf.get(k);
      if (s === undefined) continue;
      specSlotOf.delete(k);
      heldSpec.delete(k);
      // Parked on a word the kernel's bounds guard refuses without
      // touching any ray, until the refill takes the slot.
      slotLive[s] = false;
      slotSpec[s] = false;
      slotWord[s] = SPHERE_INVERSION_POOL_RAY_MASK;
      logRelease(s);
    }
    specPasses.delete(ray);
  };
  // Seed the prediction: every predicted ray's later passes follow its
  // pass 0 in the queue. Only at the raster it was recorded at, and
  // never where nothing went pending (a 4D starter never does), since
  // every chunk waits for its slowest lane and a speculated lane
  // slows each real ray it runs beside (measured: speculating every
  // long runner took the 4D preview 0.57 -> 0.91 s).
  const prediction =
    speculate &&
    previous?.stable === true &&
    previous.width === width &&
    previous.height === height
      ? previous.passes
      : null;
  if (prediction && prediction.size > 0) {
    for (const word of queue.splice(0)) {
      queue.push(word);
      const ray = keyRay(word);
      const upto = Math.min(
        prediction.get(jointStride > 0 ? ray % jointStride : ray) ?? 0,
        DIELECTRIC_REPLAY_PASSES - 1,
      );
      if (upto < 1) continue;
      predictedRays.add(ray);
      const specs: number[] = [];
      for (let pass = 1; pass <= upto; pass++) {
        const k = sphereInversionPoolWord(ray, pass, false);
        queue.push(k);
        queuedSpec.add(k);
        specs.push(pass);
        specLaunched++;
      }
      specPasses.set(ray, specs);
    }
  }
  let quantum = base;
  let quantumCap = base;
  let maxPass = 0;
  let poolChunks = 0;
  tally.passes = 1;
  if (logOn) {
    // Every pool slot starts UNARMED (the kernel recomputes whole),
    // and the log slots are all free. One write per pool run: the
    // mirror is the source of truth the flush keeps current.
    logIndexMirror.fill(0xffffffff);
    for (let i = 0; i < SPHERE_INVERSION_TRANSPORT_LOG_SLOTS; i++)
      logFree.push(i);

    io.writeLog(logIndexMirror, 0, logIndexMirror.length);
    logDirtyFrom = -1;
    logDirtyTo = -1;
  }
  for (;;) {
    if (frameCancelled()) return null;
    if (io.expired()) {
      truncated = true;
      // Every ray already had its slot: what the budget cut was the
      // pool's serial tail, whose length no raster changes.
      const tail =
        queue.length - queueHead - queuedSpec.size - cancelled.size === 0;
      if (tail) tally.tailCut = "budget";
      tr(`budget truncated (transport pool) tail=${tail}`);
      break;
    }
    if (
      endTail &&
      queue.length - queueHead - queuedSpec.size - cancelled.size === 0 &&
      endTail()
    ) {
      truncated = true;
      tally.tailCut = "yielded";
      tr("tail yielded (transport pool)");
      break;
    }
    // Refill up to the width the model asks for; a slot past it
    // drains without a successor.
    const wanted = Math.min(
      transportBatchSize(transportSizer.cost, transportSizer.cap),
      capacity,
    );
    const queueEmpty =
      queue.length - queueHead - queuedSpec.size - cancelled.size === 0;
    if (logOn && !armedDrain && queueEmpty) {
      // THE DRAIN ARM: the queue's real work is gone while live
      // slots still trace — the tail, whose chains are the frame's
      // end. Arm every live slot now; a pass armed mid-flight
      // latches its log's base ordinal at its next chunk, and the
      // pre-arm pops recompute (the header's base is the design).
      armedDrain = true;
      for (let i = 0; i < capacity; i++) {
        if (slotLive[i]) logArm(i);
      }
    }
    for (let i = 0; i < wanted && queueHead < queue.length; i++) {
      if (slotLive[i]) continue;
      let next = queue[queueHead++];
      while (cancelled.delete(next)) {
        if (queueHead >= queue.length) {
          next = -1;
          break;
        }
        next = queue[queueHead++];
      }
      if (next < 0) break;
      slotWord[i] = next;
      slotLive[i] = true;
      slotChunks[i] = 0;
      slotFresh[i] = true;
      slotSpec[i] = queuedSpec.delete(next);
      if (slotSpec[i]) specSlotOf.set(next, i);
      if (logOn && armedDrain) logArm(i);
    }
    const width = slotLive.lastIndexOf(true) + 1;
    if (width === 0) break;
    let live = 0;
    const words = new Uint32Array(width);
    for (let i = 0; i < width; i++) {
      // A drained slot inside the width is re-dispatched on its old
      // word: the kernel keeps its final status and returns.
      const word = slotSpec[i]
        ? (slotWord[i] | SPHERE_INVERSION_POOL_SPEC_BIT) >>> 0
        : slotWord[i];
      words[i] = slotFresh[i]
        ? (word | SPHERE_INVERSION_POOL_FRESH_BIT) >>> 0
        : word;
      slotFresh[i] = false;
      if (slotLive[i]) live++;
    }
    logFlush();

    const measured = await io.dispatch(words, quantum);
    if (!measured || frameCancelled()) return null;
    const { statusCopy, wallMs } = measured;
    tally.batchMs.push(wallMs);
    const workMs = Math.max(0, wallMs - fenceMs);
    let running = 0;
    // Which slots ran SPECULATIVE in this chunk, and which of those
    // finished: every one is known before any real slot resolves, so
    // a promotion sees a same-chunk finish whatever the slot order.
    const wasSpec = slotSpec.slice(0, width);
    for (let i = 0; i < width; i++)
      if (
        slotLive[i] &&
        wasSpec[i] &&
        (statusCopy[i] & 0xff) !== FINITE_TRANSPORT_RUNNING
      )
        heldSpec.add(slotWord[i]);
    for (let i = 0; i < width; i++) {
      if (!slotLive[i]) continue;
      const packedStatus = statusCopy[i];
      const st = packedStatus & 0xff;
      if (st === FINITE_TRANSPORT_RUNNING) {
        running++;
        if (++slotChunks[i] > guardChunks)
          throw new Error(
            "Surface compute: transport continuation did not terminate",
          );
        continue;
      }
      // Finished speculatively, nothing written: held above, decided
      // by its predecessor.
      if (wasSpec[i]) continue;
      committing.delete(slotWord[i]);
      slotLive[i] = false;
      // A joint pool's other samples tally into their own records.
      const other = tallyOf(slotWord[i]);
      if (other)
        other.passes = Math.max(
          other.passes,
          ((slotWord[i] >>> SPHERE_INVERSION_POOL_RAY_BITS) &
            SPHERE_INVERSION_POOL_PASS_MASK) +
            1,
        );
      if (st === SURFACE_GPU_TRANSPORT_PENDING) {
        const pass =
          (slotWord[i] >>> SPHERE_INVERSION_POOL_RAY_BITS) &
          SPHERE_INVERSION_POOL_PASS_MASK;
        if (pass + 1 >= DIELECTRIC_REPLAY_PASSES)
          throw new Error(
            "Surface compute: a transport trace stayed pending past the last replay pass",
          );
        const ray = keyRay(slotWord[i]);
        const pixel = jointStride > 0 ? ray % jointStride : ray;
        pendingPixels.set(
          pixel,
          Math.max(pendingPixels.get(pixel) ?? 0, pass + 1),
        );
        const nextKey = sphereInversionPoolWord(ray, pass + 1, false);
        const specs = specPasses.get(ray);
        if (specs?.[0] === pass + 1) {
          // The next pass is already speculated: it becomes real.
          specs.shift();
          if (specs.length === 0) specPasses.delete(ray);
          specPromoted++;
          if (!queuedSpec.delete(nextKey)) {
            const s = specSlotOf.get(nextKey);
            if (s === undefined)
              throw new Error(
                "Surface compute: a speculative pass lost its slot",
              );
            specSlotOf.delete(nextKey);
            slotSpec[s] = false;
            if (heldSpec.delete(nextKey)) committing.add(nextKey);
          } else if (logOn) {
            // The speculated pass never got a slot: it becomes real
            // HERE, in the slot that just traced its predecessor,
            // so its consumption reads this slot's own log.
            const qi = queue.indexOf(nextKey, queueHead);
            if (qi >= 0) queue.splice(qi, 1);
            slotLive[i] = true;
            slotWord[i] = nextKey;
            slotSpec[i] = false;
            slotFresh[i] = true;
            slotChunks[i] = 0;
            logArm(i);
          }
        } else if (logOn) {
          // THE CHAIN'S SLOT: the ray's next real pass takes the
          // slot that just traced its predecessor — the log rides
          // the slot, and the chain starts without a FIFO wait.
          slotLive[i] = true;
          slotWord[i] = nextKey;
          slotSpec[i] = false;
          slotFresh[i] = true;
          slotChunks[i] = 0;
          logArm(i);
        } else {
          queue.push(nextKey);
        }
        // Keep SPEC_AHEAD passes speculated beyond the real one: the
        // ray's own pending outcome is the evidence (the constant's
        // doc), so a cold frame's pending rays run their later passes
        // side by side too.
        if (speculate && !predictedRays.has(ray)) {
          const ahead = specPasses.get(ray) ?? [];
          const lastPass =
            ahead.length > 0 ? ahead[ahead.length - 1] : pass + 1;
          for (
            let p = lastPass + 1;
            p <= pass + 1 + SURFACE_COMPUTE_TRANSPORT_SPEC_AHEAD &&
            p < DIELECTRIC_REPLAY_PASSES;
            p++
          ) {
            const k = sphereInversionPoolWord(ray, p, false);
            queue.push(k);
            queuedSpec.add(k);
            ahead.push(p);
            specLaunched++;
          }
          if (ahead.length > 0) specPasses.set(ray, ahead);
        }
        if (other) other.passes = Math.max(other.passes, pass + 2);
        else maxPass = Math.max(maxPass, pass + 1);
      } else if (
        st === SURFACE_GPU_TRANSPORT_COMPLETE ||
        st === SURFACE_GPU_TRANSPORT_RESIDUAL
      ) {
        if (other) other.resolved++;
        else tally.resolved++;
      } else if (st === SURFACE_GPU_TRANSPORT_UNRESOLVED) {
        if (other) other.unresolved++;
        else tally.unresolved++;
        const failure = (packedStatus >>> 8) & 0xff;
        const reason = (packedStatus >>> 16) & 0xff;
        const key = `f${failure}/r${reason}`;
        const failures = other ? other.failures : tally.failures;
        failures.set(key, (failures.get(key) ?? 0) + 1);
      } else if (st === SURFACE_GPU_TRANSPORT_INVALID) {
        if (other) other.invalid++;
        else tally.invalid++;
      } else if (st === SURFACE_GPU_TRANSPORT_SKIPPED) {
        if (!other) tally.skipped++;
      } else {
        throw new Error("Surface compute: unknown chunked transport status");
      }
      // SKIPPED: a classic slot — shadeRays owns the pixel.
      // Anything but pending is the ray's last word: its speculative
      // successors die unwritten, and the slot's log assignment
      // returns to the free list.
      if (st !== SURFACE_GPU_TRANSPORT_PENDING) {
        killSpecs(keyRay(slotWord[i]));
        logRelease(i);
      }
    }
    logFlush();
    if (running > 0) tally.continuationChunks++;
    tally.passes = maxPass + 1;
    const firstPoolChunk = poolChunks === 0;
    poolChunks++;
    // The width model and its capacity ladder price the base-quantum
    // chunks, the ones whose cost the width governs. A full-width one
    // re-caps the quantum ladder (transportQuantumCap's doc), and so
    // does the pool's first chunk, the widest a frame whose every
    // ray fits in it will ever dispatch.
    if (quantum === base) {
      transportSizer.cost = nextShadeHitCost(
        transportSizer.cost,
        live,
        workMs * 1000,
      );
      const grown = nextShadeBatchSize(
        transportSizer.cap,
        workMs,
        SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS,
        SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS,
      );
      transportSizer.cap =
        live < wanted ? Math.min(transportSizer.cap, grown) : grown;
      if (live >= wanted || firstPoolChunk)
        quantumCap = transportQuantumCap(base, workMs, maxProcessed);
    }
    // WIDTH BEFORE DEPTH: the quantum grows only while the pool
    // cannot widen — its queue drained, or its width at capacity.
    // A grown quantum starves the width ladder of the base-quantum
    // chunks it learns from (measured: the pool pinned at 256 rays,
    // a few waves on a 96-CU card, and the 3D settle doubled).
    const chunkQuantum = quantum;
    // Speculative entries are not work the width holds back: counted,
    // they pinned the quantum at the base through a tail of few lanes
    // (measured: the 4D preview 0.57 -> 0.96 s at 32-path chunks).
    const widthLimited =
      queue.length - queueHead - queuedSpec.size - cancelled.size > 0 &&
      Math.min(
        transportBatchSize(transportSizer.cost, transportSizer.cap),
        capacity,
      ) < capacity;
    quantum = widthLimited
      ? base
      : nextTransportQuantum(quantum, base, workMs, quantumCap);
    tr(
      `transport pool width=${width} wanted=${wanted} live=${live} queued=${queue.length - queueHead} running=${running} wallMs=${wallMs.toFixed(1)} workMs=${workMs.toFixed(1)} quantum=${chunkQuantum} maxPass=${maxPass} spec=${specLaunched}/${specPromoted}/${specKilled} cost=${transportSizer.cost.interceptUs.toFixed(0)}+n*${transportSizer.cost.marginalUs.toFixed(1)}us`,
    );
    if (
      !(await io.present(
        poolRays -
          (queue.length - queueHead - queuedSpec.size - cancelled.size) -
          (slotLive.filter(Boolean).length - specSlotOf.size),
        poolRays,
      ))
    )
      return null;
  }
  // A budget-truncated pool records too: what went pending is true
  // whatever did not finish, so its evidence merges into the last
  // pool's at this raster rather than replacing it.
  // The prediction is kept only while it keeps coming true: a view
  // that moves shifts which pixels go pending, and a wrong guess is a
  // slow lane beside real ones. A first record at a raster is trusted
  // once.
  const last = previous;
  const sameRaster = last?.width === width && last.height === height;
  let stable = true;
  if (sameRaster && last.passes.size > 0) {
    let cameTrue = 0;
    for (const pixel of last.passes.keys())
      if (pendingPixels.has(pixel)) cameTrue++;
    stable =
      cameTrue >= SURFACE_COMPUTE_TRANSPORT_SPEC_MIN_OVERLAP * last.passes.size;
  }
  if (truncated && sameRaster)
    for (const [pixel, pass] of last.passes)
      pendingPixels.set(pixel, Math.max(pendingPixels.get(pixel) ?? 0, pass));

  return {
    truncated,
    prediction: { width, height, passes: pendingPixels, stable },
  };
}

export async function runTransportBatches(
  input: ReplayInputs & {
    sphereInversion: boolean;
    continuation: boolean;
  },
  io: Checks & {
    beginPass: (pass: number) => void;
    beginBatch: (slice: Uint32Array<ArrayBuffer>) => Promise<boolean>;
    dispatch: (options: {
      offset: number;
      count: number;
      chunk: number;
    }) => Promise<{ wallMs: number; running: number } | null>;
    statuses: (count: number) => Promise<Uint32Array>;
  },
) {
  const {
    rays,
    transportQueue,
    maxDispatchRays,
    chunkPaths,
    maxProcessed,
    fenceMs,
    tr,
    tally,
    continuation,
  } = input;
  const { frameCancelled } = io;
  const transportSizer = freshSizer();
  let truncated = false;
  let pending = transportQueue;
  let transportPass = 0;
  transportLane: while (
    pending.length > 0 &&
    transportPass < DIELECTRIC_REPLAY_PASSES
  ) {
    if (frameCancelled()) {
      return null;
    }
    if (io.expired()) {
      truncated = true;
      tr("budget truncated (transport)");
      break;
    }
    tally.passes++;

    io.beginPass(transportPass);
    const nextPending: number[] = [];
    for (let offset = 0; offset < pending.length;) {
      if (frameCancelled()) {
        return null;
      }
      if (io.expired()) {
        truncated = true;
        tr("budget truncated (transport batch)");
        break transportLane;
      }
      const wanted = transportBatchSize(
        transportSizer.cost,
        transportSizer.cap,
      );
      const batch = Math.min(wanted, pending.length - offset, maxDispatchRays);
      // The sphere-inversion kernel reads the pool's slot word (ray,
      // pass, fresh bit); a fixed batch starts every slot through the
      // header's initialize and carries the batch-wide pass.
      const slice = Uint32Array.from(
        pending.slice(offset, offset + batch),
        input.sphereInversion
          ? (ray) => sphereInversionPoolWord(ray, transportPass, false)
          : (ray) => ray,
      );

      if (!(await io.beginBatch(slice))) return null;
      let chunk = 0;
      let running = slice.length;
      let worstChunkWorkMs = 0;
      const quantum = chunkPaths;
      // Hold this exact list and slot mapping until the replay completes.
      // A paused trace resumes at the SAME theta; only the outer PENDING
      // queue starts a new trace at the next replay threshold.
      do {
        if (frameCancelled()) return null;
        if (io.expired()) {
          truncated = true;
          tr("budget truncated (transport chunk)");
          break transportLane;
        }
        if (continuation) {
          // Every invocation either finishes or advances the bounded
          // processed-path counter. One extra chunk reaches a guard at
          // the exact cap. Refuse a broken continuation that never drains.
          if (chunk >= Math.ceil(maxProcessed / chunkPaths) + 1)
            throw new Error(
              "Surface compute: transport continuation did not terminate",
            );
        }
        const measured = await io.dispatch({
          offset,
          count: slice.length,
          chunk,
        });
        if (!measured || frameCancelled()) return null;
        const { wallMs } = measured;
        if (measured.running > running)
          throw new Error(
            "Surface compute: invalid transport continuation running count",
          );
        running = measured.running;
        if (running > 0) tally.continuationChunks++;
        tally.batchMs.push(wallMs);
        const workMs = Math.max(0, wallMs - fenceMs);
        worstChunkWorkMs = Math.max(worstChunkWorkMs, workMs);
        if (running === 0) {
          // Price the batch by its largest individual submission.
          transportSizer.cost = nextShadeHitCost(
            transportSizer.cost,
            slice.length,
            worstChunkWorkMs * 1000,
          );
          // The capacity ladder, judged against the transport ceiling.
          // A queue-limited batch may shrink it but never grow it (the
          // shade lane's probe-width rule).
          const grown = nextShadeBatchSize(
            transportSizer.cap,
            worstChunkWorkMs,
            SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS,
          );
          transportSizer.cap =
            slice.length < wanted ? Math.min(transportSizer.cap, grown) : grown;
        }
        tr(
          `transport pass=${transportPass} batch=${slice.length} wallMs=${wallMs.toFixed(1)} workMs=${workMs.toFixed(1)} cost=${transportSizer.cost.interceptUs.toFixed(0)}+n*${transportSizer.cost.marginalUs.toFixed(1)}us` +
            (continuation
              ? ` chunk=${chunk} running=${running} quantum=${quantum}`
              : ""),
        );
        chunk++;
      } while (running > 0);
      offset += batch;
    }
    // One readback per PASS (not per batch): every batch's copy
    // landed at its own slot window.

    const statusCopy = await io.statuses(pending.length);
    if (frameCancelled()) {
      return null;
    }
    for (let slot = 0; slot < pending.length; slot++) {
      const packedStatus = statusCopy[slot];
      const s = packedStatus & 0xff;
      if (chunkPaths > 0 && s === FINITE_TRANSPORT_RUNNING)
        throw new Error(
          "Surface compute: running transport trace escaped its batch",
        );
      if (s === SURFACE_GPU_TRANSPORT_PENDING) {
        nextPending.push(pending[slot]);
      } else if (
        s === SURFACE_GPU_TRANSPORT_COMPLETE ||
        s === SURFACE_GPU_TRANSPORT_RESIDUAL
      ) {
        tally.resolved++;
      } else if (s === SURFACE_GPU_TRANSPORT_UNRESOLVED) {
        tally.unresolved++;
        const failure = (packedStatus >>> 8) & 0xff;
        const reason = (packedStatus >>> 16) & 0xff;
        const key = `f${failure}/r${reason}`;
        tally.failures.set(key, (tally.failures.get(key) ?? 0) + 1);
      } else if (s === SURFACE_GPU_TRANSPORT_INVALID) {
        tally.invalid++;
      } else if (s === SURFACE_GPU_TRANSPORT_SKIPPED) {
        tally.skipped++;
      } else if (chunkPaths > 0) {
        throw new Error("Surface compute: unknown chunked transport status");
      }
      // SKIPPED: a classic slot — shadeRays owns the pixel; not
      // transport work to count or re-dispatch.
    }
    // Accepted and unresolved rays leave the pending queue exactly once.
    // These cumulative terminal counts are the final frame partition.

    if (!(await io.present(rays - pending.length, rays))) return null;
    pending = nextPending;
    transportPass++;
  }
  // Rays still PENDING here were truncated mid-schedule: they keep
  // their seed pixels under the documented truncation contract, and
  // `truncated` above discloses the incompleteness. The full
  // schedule's own exit classifies every ray — the kernel's last-pass
  // write leaves no PENDING status behind.

  return { truncated };
}
