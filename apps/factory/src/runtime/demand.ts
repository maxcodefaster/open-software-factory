import { nativeLifecycleWindowMS } from "#runtime-domain/timing";

export function runtimeDocumentRequest(request: Request) {
  return request.method === "GET" && request.headers.get("sec-fetch-mode") === "navigate";
}

// Only a deliberate App open or trusted App activity calls this command.
// Polling, health reads and socket reconnects continue to observe without waking.
export function createRuntimeDemand(
  runtime: {
    get(attemptID: string): Promise<{ state: string; failure: string | null } | null>;
    resumeForApp(attemptID: string, userID: string): Promise<unknown>;
  },
  hub: {
    use(attemptID: string): boolean;
    waitForUpdate?(attemptID: string, timeoutMS: number): Promise<void>;
  },
  sleep?: (ms: number) => Promise<unknown>,
  now = () => performance.now(),
) {
  return async (attemptID: string, userID: string) => {
    const deadline = now() + nativeLifecycleWindowMS;
    let requested = false;
    let delayMS = 200;
    while (now() < deadline) {
      const current = await runtime.get(attemptID);
      if (!current || current.failure) return false;
      if (current.state === "ready") return hub.use(attemptID);
      if (["pausing", "paused", "resuming"].includes(current.state) && !requested) {
        requested = true;
        await runtime.resumeForApp(attemptID, userID);
        continue;
      }
      if (!["create-intended", "starting", "pausing", "resuming"].includes(current.state))
        return false;
      // Resume is requested on the first read above; wait for the Connector event or bounded backoff.
      if (sleep) await sleep(delayMS);
      else if (hub.waitForUpdate) await hub.waitForUpdate(attemptID, delayMS);
      else await Bun.sleep(delayMS);
      delayMS = Math.min(delayMS * 2, 1_500);
    }
    return false;
  };
}
