import { SurfaceComputeReadback } from "./surface-compute-readback";

beforeAll(() => {
  vi.stubGlobal("GPUMapMode", { READ: 1 });
  vi.stubGlobal("GPUBufferUsage", { MAP_READ: 1, COPY_DST: 8 });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

function stagingBuffer(mapping: () => Promise<void> = async () => {}) {
  const calls: string[] = [];
  const buffer = {
    mapAsync: (_mode: number, offset: number, bytes: number) => {
      calls.push(`map ${offset} ${bytes}`);
      return mapping();
    },
    getMappedRange: (_offset: number, bytes: number) => new ArrayBuffer(bytes),
    unmap: () => calls.push("unmap"),
    destroy: () => calls.push("destroy"),
  } as unknown as GPUBuffer;
  return { buffer, calls };
}

function gpu(created: GPUBuffer = stagingBuffer().buffer) {
  const copies: unknown[][] = [];
  const submit = vi.fn();
  const device = {
    createCommandEncoder: () => ({
      copyBufferToBuffer: (...args: unknown[]) => copies.push(args),
      finish: () => ({}),
    }),
    createBuffer: () => created,
    queue: { submit, onSubmittedWorkDone: async () => {} },
  } as unknown as GPUDevice;
  return { device, copies, submit };
}

const color = "color" as unknown as GPUBuffer;
const layer = "layer" as unknown as GPUBuffer;

it("reads color and layer from one submission", async () => {
  const { device, submit } = gpu();
  const readback = new SurfaceComputeReadback(device, false);
  const [c, l] = await readback.frame(
    color,
    stagingBuffer().buffer,
    layer,
    stagingBuffer().buffer,
    8,
  );
  expect([c.byteLength, l.byteLength]).toEqual([8, 8]);
  // An empty submission only makes the browser look (gpu-wait.ts).
  expect(submit.mock.calls.filter(([list]) => list.length > 0)).toHaveLength(1);
});

it.each([
  [false, 12],
  [true, 48],
])(
  "offsets a sample arena by its color stride, lit %s",
  async (lit, colorOffset) => {
    const { device, copies } = gpu();
    const readback = new SurfaceComputeReadback(device, lit);
    await readback.frame(
      color,
      stagingBuffer().buffer,
      layer,
      stagingBuffer().buffer,
      8,
      8,
      3,
    );
    expect(copies.map((c) => c[1])).toEqual([colorOffset, 12]);
  },
);

it("destroys a one-off staging buffer after its read", async () => {
  const staging = stagingBuffer();
  const { device } = gpu(staging.buffer);
  await new SurfaceComputeReadback(device, false).once(color, 4, "once");
  expect(staging.calls).toEqual(["map 0 4", "unmap", "destroy"]);
});

it("destroys a one-off staging buffer when its map is refused", async () => {
  const staging = stagingBuffer(() => Promise.reject(new Error("lost")));
  const { device } = gpu(staging.buffer);
  await expect(
    new SurfaceComputeReadback(device, false).once(color, 4, "once"),
  ).rejects.toThrow("lost");
  expect(staging.calls.filter((c) => c === "destroy")).toHaveLength(1);
});

it("submits nothing to time no passes", async () => {
  const { device, submit } = gpu();
  const readback = new SurfaceComputeReadback(device, false);
  await expect(
    readback.passDurations(
      {
        querySet: {} as GPUQuerySet,
        resolveBuf: {} as GPUBuffer,
        readBuf: stagingBuffer().buffer,
      },
      0,
      0,
    ),
  ).resolves.toEqual([]);
  expect(submit).not.toHaveBeenCalled();
});
