/**
 * `npm run dev` for a script that was given no server: started, waited for, and
 * taken down again.
 *
 * The port is the one that Vite says. Vite counts up from 5173 when something
 * holds that already, and a script that took 5173 for granted would measure a
 * stranger's server without noticing.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

const ROOT = path.resolve(import.meta.dirname, "../..");
const START_MS = 60_000;

/** The port in Vite's "Local: https://localhost:5173/", if the text has it. On
 * GitHub Vite colours that line, and the codes stand between the colon and the
 * digits. */
export function announcedPort(text: string): number | null {
  const local = /Local:\s+https?:\/\/[^/\s]+:(\d+)/.exec(
    stripVTControlCharacters(text),
  );
  return local ? Number(local[1]) : null;
}

export interface DevServer {
  /** Its address, without a slash at the end. */
  base: string;
  /** Takes it down, with every process it started. */
  stop: () => void;
}

/** What the server prints goes to this script's error output. Throws when it ends,
 * or has not said within a minute where it serves: then something is wrong, and
 * a guess would hide it. */
export async function startDevServer(
  [program, ...args]: readonly string[] = ["npm", "run", "dev"],
): Promise<DevServer> {
  // A process group of its own, so that stopping it reaches Vite and not only the
  // `npm` around it.
  const child = spawn(program, args, {
    cwd: ROOT,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stop = () => {
    if (child.pid === undefined) return;
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // It is gone already.
    }
  };
  let timer: NodeJS.Timeout | undefined;
  try {
    const port = await new Promise<number>((resolve, reject) => {
      let said = "";
      child.stdout.on("data", (chunk: Buffer) => {
        process.stderr.write(`[dev-server] ${chunk.toString()}`);
        said += chunk.toString();
        const announced = announcedPort(said);
        if (announced !== null) resolve(announced);
      });
      child.stderr.on("data", (chunk: Buffer) =>
        process.stderr.write(`[dev-server] ${chunk.toString()}`),
      );
      child.on("error", reject);
      child.on("exit", (code) =>
        reject(new Error(`the dev server ended (${String(code)})`)),
      );
      timer = setTimeout(
        () => reject(new Error("the dev server did not say where it serves")),
        START_MS,
      );
    });
    return { base: `https://localhost:${String(port)}`, stop };
  } catch (error) {
    stop();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
