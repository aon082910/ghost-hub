import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MailSource, MessageHeader, PagesOptions } from "./types";

/** Runs against a real Postgres. Skipped unless TEST_DATABASE_URL is set. */
const url = process.env.TEST_DATABASE_URL;
const ME = "me@gmail.com";

// A source that waits until released, so tests control when a scan finishes.
const gates = new Set<() => void>();
const release = () => {
  for (const open of gates) open();
  gates.clear();
};
let sourcesCreated = 0;
/** Makes the source behave like a mail server that has gone quiet: it only answers when released, whatever the signal says. */
let ignoresAbort = false;
let sinceSeen: Date | undefined | "unset" = "unset";
vi.mock("./sources", () => ({
  createSource: async (): Promise<MailSource> => {
    sourcesCreated++;
    const gate = new Promise<void>((r) => gates.add(r));
    return {
      total: async () => 1,
      pages: ({ signal, since }: PagesOptions) =>
        (async function* (): AsyncGenerator<MessageHeader[]> {
          sinceSeen = since;
          signal?.throwIfAborted(); // like the real sources: checks current state, not just future events
          if (ignoresAbort) await gate;
          else {
            await Promise.race([
              gate,
              new Promise((_, rej) => signal?.addEventListener("abort", () => rej(signal.reason), { once: true })),
            ]);
            signal?.throwIfAborted();
          }
          yield [{ id: "x1", date: new Date("2024-01-01"), fromEmail: "hello@svc.com", fromName: null, subject: "Welcome to Svc" }];
        })(),
      close: async () => {},
    };
  },
}));

describe.skipIf(!url)("scan registry (integration)", () => {
  let reg: typeof import("./registry");
  let mailboxes: typeof import("../mailboxes");
  let schema: typeof import("@/db/schema");
  let db: ReturnType<typeof import("@/db").getDb>;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.ADMIN_PASSWORD = "correct-horse";
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    process.env.GOOGLE_CLIENT_ID = "client-id";
    process.env.GOOGLE_CLIENT_SECRET = "client-secret";
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    db = (await import("@/db")).getDb();
    await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    schema = await import("@/db/schema");
    reg = await import("./registry");
    mailboxes = await import("../mailboxes");
  });

  const wipe = async () => {
    for (const t of [schema.accounts, schema.newsletters, schema.messagesSeen, schema.scans, schema.mailboxConnections]) await db.delete(t);
  };
  beforeEach(async () => {
    sourcesCreated = 0;
    ignoresAbort = false;
    sinceSeen = "unset";
    gates.clear();
    await wipe();
  });
  afterAll(wipe);

  const until = async (cond: () => Promise<boolean> | boolean) => {
    for (let i = 0; i < 100; i++) {
      if (await cond()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("timed out waiting for condition");
  };
  const statusOf = async (id: string) => (await db.select().from(schema.scans).where(eq(schema.scans.id, id)))[0].status;

  it("two simultaneous starts for one mailbox produce a single scan", async () => {
    const [a, b] = await Promise.all([reg.startScan(ME), reg.startScan(ME)]);
    expect(a.scanId).toBe(b.scanId);
    expect([a.alreadyRunning, b.alreadyRunning].sort()).toEqual([false, true]);
    expect(await db.select().from(schema.scans)).toHaveLength(1);
    expect(reg.isScanning(ME)).toBe(true);

    await until(() => sourcesCreated === 1);
    release();
    await until(() => !reg.isScanning(ME));
    expect(await statusOf(a.scanId)).toBe("done");
    expect(sourcesCreated).toBe(1);
  });

  it("remembers how far back a scan was asked to reach and passes it to the source", async () => {
    const since = new Date("2024-01-01T00:00:00Z");
    const { scanId } = await reg.startScan(ME, { since });
    await until(() => sourcesCreated === 1);
    release();
    await until(() => !reg.isScanning(ME));
    expect(sinceSeen).toEqual(since);
    expect((await db.select().from(schema.scans).where(eq(schema.scans.id, scanId)))[0].since).toEqual(since);

    const full = await reg.startScan(ME);
    await until(() => sourcesCreated === 2);
    release();
    await until(() => !reg.isScanning(ME));
    expect(sinceSeen).toBeUndefined();
    expect((await db.select().from(schema.scans).where(eq(schema.scans.id, full.scanId)))[0].since).toBeNull();
  });

  it("won't reset a mailbox's counts while it is being scanned, but will afterwards", async () => {
    const reset = await import("./reset");
    await reg.startScan(ME);
    await until(() => sourcesCreated === 1);
    expect(await reset.resetScanData(ME)).toBe(false);
    release();
    await until(() => !reg.isScanning(ME));
    expect(await reset.resetScanData(ME)).toBe(true);
    expect(await db.select().from(schema.messagesSeen)).toHaveLength(0);
  });

  it("different mailboxes scan independently, and a finished mailbox can scan again", async () => {
    const a = await reg.startScan("a@gmail.com");
    const b = await reg.startScan("b@gmail.com");
    expect(a.scanId).not.toBe(b.scanId);
    await until(() => sourcesCreated === 2);
    release();
    await until(() => !reg.isScanning("a@gmail.com") && !reg.isScanning("b@gmail.com"));

    const again = await reg.startScan("a@gmail.com");
    expect(again.alreadyRunning).toBe(false);
    await until(() => sourcesCreated === 3);
    release();
    await until(() => !reg.isScanning("a@gmail.com"));
  });

  it("cancelScan stops a running scan and reports whether there was one", async () => {
    expect(reg.cancelScan(ME)).toBe(false);
    const { scanId } = await reg.startScan(ME);
    await until(() => sourcesCreated === 1);
    expect(reg.cancelScan(ME)).toBe(true);
    await until(() => !reg.isScanning(ME));
    expect(await statusOf(scanId)).toBe("cancelled");
  });

  it("marks scans left running by a restart as failed, and leaves finished ones alone", async () => {
    const [orphan] = await db.insert(schema.scans).values({ mailbox: ME, status: "running" }).returning();
    const [done] = await db.insert(schema.scans).values({ mailbox: ME, status: "done" }).returning();
    await reg.markInterruptedScans();
    const o = (await db.select().from(schema.scans).where(eq(schema.scans.id, orphan.id)))[0];
    expect(o.status).toBe("failed");
    expect(o.error).toMatch(/Interrupted by a restart/);
    expect(o.finishedAt).not.toBeNull();
    expect(await statusOf(done.id)).toBe("done");
  });

  it("latestScan returns the newest scan for a mailbox, or null", async () => {
    expect(await reg.latestScan(ME)).toBeNull();
    await db.insert(schema.scans).values({ mailbox: ME, status: "done", startedAt: new Date("2024-01-01") });
    const [newer] = await db.insert(schema.scans).values({ mailbox: ME, status: "failed", startedAt: new Date("2025-01-01") }).returning();
    expect((await reg.latestScan(ME))?.id).toBe(newer.id);
    expect(await reg.latestScan("other@gmail.com")).toBeNull();
  });

  describe("disconnecting a mailbox that is being scanned", () => {
    const connectImap = () =>
      mailboxes.saveConnection({ provider: "imap", mailbox: ME, imap: { host: "imap.example.com", port: 993, user: ME, pass: "app-pass" } });
    /** Let anything the scan still had in flight reach the database before looking. */
    const settle = () => new Promise((r) => setTimeout(r, 200));
    const leftovers = async () => ({
      accounts: (await db.select().from(schema.accounts)).length,
      messagesSeen: (await db.select().from(schema.messagesSeen)).length,
      scans: (await db.select().from(schema.scans)).length,
    });

    afterEach(async () => {
      vi.unstubAllGlobals();
      release();
      await until(() => !reg.isScanning(ME));
    });

    it("deleting the data stops the scan first, so nothing is written afterwards", async () => {
      await connectImap();
      await reg.startScan(ME);
      await until(() => sinceSeen !== "unset");
      expect(await mailboxes.disconnectMailbox(ME, { wipe: true })).toMatchObject({ found: true });
      expect(reg.isScanning(ME)).toBe(false);
      release();
      await settle();
      expect(await leftovers()).toEqual({ accounts: 0, messagesSeen: 0, scans: 0 });
    });

    it("doesn't wait for a mail server that has stopped answering, and ignores what it sends later", async () => {
      ignoresAbort = true;
      await connectImap();
      await reg.startScan(ME);
      await until(() => sinceSeen !== "unset");
      const started = Date.now();
      await mailboxes.disconnectMailbox(ME, { wipe: true });
      expect(Date.now() - started).toBeLessThan(5_000);
      release();
      await settle();
      expect(await leftovers()).toEqual({ accounts: 0, messagesSeen: 0, scans: 0 });
    });

    it("keeping the data still stops the scan, and records it as cancelled", async () => {
      await connectImap();
      await db.insert(schema.messagesSeen).values({ mailbox: ME, messageId: "earlier" });
      const { scanId } = await reg.startScan(ME);
      await until(() => sinceSeen !== "unset");
      await mailboxes.disconnectMailbox(ME, { wipe: false });
      expect(reg.isScanning(ME)).toBe(false);
      release();
      await settle();
      expect(await statusOf(scanId)).toBe("cancelled");
      expect(await leftovers()).toEqual({ accounts: 0, messagesSeen: 1, scans: 1 });
    });

    it("catches a scan that was only just asked for", async () => {
      await connectImap();
      const starting = reg.startScan(ME);
      await Promise.all([starting, mailboxes.disconnectMailbox(ME, { wipe: true })]);
      release();
      await settle();
      expect(await leftovers()).toEqual({ accounts: 0, messagesSeen: 0, scans: 0 });
    });

    it("no new scan can start while the login is being revoked", async () => {
      let answer: (r: Response) => void = () => {};
      const revoking = vi.fn<typeof fetch>(() => new Promise<Response>((r) => (answer = r)));
      vi.stubGlobal("fetch", revoking);
      await mailboxes.saveConnection({ provider: "google", mailbox: ME, refreshToken: "rt", scopes: "s" });

      const disconnecting = mailboxes.disconnectMailbox(ME, { wipe: true });
      await until(() => revoking.mock.calls.length === 1);
      expect((await reg.startScan(ME)).alreadyRunning).toBe(true);
      answer(new Response("{}", { status: 200 }));
      expect(await disconnecting).toEqual({ found: true, provider: "google", revoked: true });
      expect(sourcesCreated).toBe(0);
      expect(await leftovers()).toEqual({ accounts: 0, messagesSeen: 0, scans: 0 });
      expect(reg.isScanning(ME)).toBe(false); // the mailbox can be connected and scanned again
    });
  });
});
