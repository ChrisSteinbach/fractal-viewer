/**
 * A fake `GPUDevice` that the Flame backend's whole build runs over, for the
 * startup tests: every object is opaque, only the calls that decide a failure
 * or a teardown are observable.
 */
import { vi } from "vitest";

/** The WebGPU flag globals the build reads, which Node does not have. */
export function installWebGpuFlags(): void {
  globalThis.GPUBufferUsage = {
    MAP_READ: 0x0001,
    MAP_WRITE: 0x0002,
    COPY_SRC: 0x0004,
    COPY_DST: 0x0008,
    INDEX: 0x0010,
    VERTEX: 0x0020,
    UNIFORM: 0x0040,
    STORAGE: 0x0080,
    INDIRECT: 0x0100,
    QUERY_RESOLVE: 0x0200,
  };
  globalThis.GPUShaderStage = { VERTEX: 0x1, FRAGMENT: 0x2, COMPUTE: 0x4 };
}

export interface FakeFlameDeviceOptions {
  limits?: Partial<
    Record<"maxStorageBufferBindingSize" | "maxBufferSize", number>
  >;
  /** Message the out-of-memory scope pops with. */
  outOfMemory?: string;
  /** Message the validation scope pops with. */
  validation?: string;
  /** Label of the shader module that reports a compile error. */
  compileError?: string;
}

export interface FakeFlameDevice {
  device: GPUDevice;
  createBuffer: ReturnType<typeof vi.fn>;
  submit: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  /** Error scopes pushed and not yet popped. */
  openScopes: () => number;
}

export function fakeFlameDevice(
  options: FakeFlameDeviceOptions = {},
): FakeFlameDevice {
  const scopes: GPUErrorFilter[] = [];
  const messages: Record<GPUErrorFilter, string | undefined> = {
    "out-of-memory": options.outOfMemory,
    validation: options.validation,
    internal: undefined,
  };
  const createBuffer = vi.fn(() => ({}));
  const submit = vi.fn();
  const destroy = vi.fn();
  const device = {
    limits: {
      maxStorageBufferBindingSize: 1 << 27,
      maxBufferSize: 1 << 28,
      ...options.limits,
    },
    lost: new Promise<never>(() => {}),
    onuncapturederror: null,
    pushErrorScope: (filter: GPUErrorFilter) => scopes.push(filter),
    popErrorScope: () => {
      const message = messages[scopes.pop()!];
      return Promise.resolve(message === undefined ? null : { message });
    },
    queue: {
      writeBuffer: () => {},
      submit,
      onSubmittedWorkDone: () => Promise.resolve(),
    },
    createBuffer,
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createShaderModule: ({ label }: GPUShaderModuleDescriptor) => ({
      getCompilationInfo: () =>
        Promise.resolve({
          messages:
            label === options.compileError
              ? [{ type: "error", lineNum: 1, linePos: 1, message: "broken" }]
              : [],
        }),
    }),
    createComputePipeline: () => ({}),
    createBindGroup: () => ({}),
    createCommandEncoder: () => ({
      beginComputePass: () => ({
        setPipeline: () => {},
        setBindGroup: () => {},
        dispatchWorkgroups: () => {},
        end: () => {},
      }),
      finish: () => ({}),
    }),
    destroy,
  } as unknown as GPUDevice;
  return {
    device,
    createBuffer,
    submit,
    destroy,
    openScopes: () => scopes.length,
  };
}
