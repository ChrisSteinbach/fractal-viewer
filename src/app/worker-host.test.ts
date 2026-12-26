import { createWorkerHost } from "./worker-host";

it("a queued worker reply and error have no receiver after termination", () => {
  const worker = { terminate: vi.fn() } as unknown as Worker;
  const reply = vi.fn(),
    failure = vi.fn();
  const host = createWorkerHost(worker, reply, failure, failure);
  const message = worker.onmessage!,
    error = worker.onerror!,
    badReply = worker.onmessageerror!;
  message.call(worker, new MessageEvent("message", { data: 2 }));
  host.terminate();
  message.call(worker, new MessageEvent("message", { data: 3 }));
  error.call(worker, {} as ErrorEvent);
  badReply.call(worker, new MessageEvent("messageerror"));
  expect(reply.mock.calls).toEqual([[2]]);
  expect(failure).not.toHaveBeenCalled();
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(worker.onmessage).toBeNull();
});
