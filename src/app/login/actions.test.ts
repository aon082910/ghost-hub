import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { verifySessionToken } from "@/lib/session";

let clientIp = "";
const cookie = { set: vi.fn(), delete: vi.fn() };
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": clientIp }),
  cookies: async () => cookie,
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

const PASSWORD = "correct-horse-battery";
const TOO_MANY = { error: "Too many attempts. Try again in 15 minutes." };
const WRONG = { error: "Incorrect password." };

describe("login", () => {
  let login: typeof import("./actions").login;

  beforeEach(async () => {
    process.env.ADMIN_PASSWORD = PASSWORD;
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    process.env.DATABASE_URL = "postgres://x:y@localhost:5432/z";
    process.env.APP_URL = "http://localhost:3000";
    resetEnvCache();
    cookie.set.mockReset();
    vi.resetModules(); // fresh limiters for every test
    ({ login } = await import("./actions"));
  });

  const attempt = (from: string, password: string) => {
    clientIp = from;
    const form = new FormData();
    form.set("password", password);
    return login({}, form);
  };
  const signsIn = async (from: string) => {
    cookie.set.mockClear();
    await expect(attempt(from, PASSWORD)).rejects.toThrow("redirect:/");
    expect(verifySessionToken(cookie.set.mock.calls[0][1])).toBe(true);
  };

  it("lets the owner in while someone else is using up the overall limit", async () => {
    for (let i = 0; i < 30; i++) expect(await attempt(`10.0.0.${i}`, "nope")).toEqual(WRONG);
    expect(await attempt("10.0.1.1", "nope")).toEqual(TOO_MANY);
    await signsIn("192.168.1.5");
    expect(await attempt("10.0.1.2", "nope")).toEqual(TOO_MANY); // signing in doesn't clear it for the others
  });

  it("only wrong passwords count towards the overall limit", async () => {
    for (let i = 0; i < 40; i++) await signsIn(`10.0.0.${i}`);
    expect(await attempt("10.0.1.1", "nope")).toEqual(WRONG);
  });

  it("still stops one client after five wrong passwords, whatever it tries next", async () => {
    for (let i = 0; i < 5; i++) expect(await attempt("10.0.0.1", "nope")).toEqual(WRONG);
    expect(await attempt("10.0.0.1", "nope")).toEqual(TOO_MANY);
    expect(await attempt("10.0.0.1", PASSWORD)).toEqual(TOO_MANY);
    expect(cookie.set).not.toHaveBeenCalled();
  });

  it("a blocked client can't use up the overall limit", async () => {
    for (let i = 0; i < 60; i++) await attempt("10.0.0.1", "nope");
    expect(await attempt("10.0.0.2", "nope")).toEqual(WRONG);
  });

  it("signing in clears that client's earlier mistakes", async () => {
    for (let i = 0; i < 4; i++) await attempt("10.0.0.1", "nope");
    await signsIn("10.0.0.1");
    for (let i = 0; i < 5; i++) expect(await attempt("10.0.0.1", "nope")).toEqual(WRONG);
  });
});
