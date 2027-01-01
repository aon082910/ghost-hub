import { randomUUID } from "node:crypto";

/** Something that has a mailbox to itself: a scan, or a disconnect that no scan may overlap. */
export type Running = {
  scanId: string;
  controller: AbortController;
  /** Settles once the slot is free again. Never rejects. */
  done: Promise<void>;
  /** Give the slot back. Call exactly once, when nothing more will be written for this mailbox. */
  release: () => void;
};

// One holder per mailbox at a time. Kept on globalThis so dev hot reloads don't lose track of running scans.
const g = globalThis as unknown as { __ghostHubScans?: Map<string, Running> };
const running = () => (g.__ghostHubScans ??= new Map());

export const currentRun = (mailbox: string): Running | undefined => running().get(mailbox);

/** Take a mailbox's slot. Synchronous, so check `currentRun` and claim with no await in between. */
export function claimRun(mailbox: string): Running {
  let settle!: () => void;
  const done = new Promise<void>((r) => (settle = r));
  const entry: Running = {
    scanId: randomUUID(),
    controller: new AbortController(),
    done,
    release: () => {
      running().delete(mailbox);
      settle();
    },
  };
  running().set(mailbox, entry);
  return entry;
}

/**
 * Stop whatever is scanning this mailbox, wait until it has written its last row, and keep the slot so no scan can
 * start until the caller releases it.
 */
export async function stopAndClaim(mailbox: string): Promise<Running> {
  for (let r = currentRun(mailbox); r; r = currentRun(mailbox)) {
    r.controller.abort();
    await r.done;
  }
  return claimRun(mailbox);
}
