import type { Newsletter } from "@dockpost/sdk";
import { describe, expect, it } from "vitest";

import { keyOf, mailFrom, rowsOf } from "./newsletters";

const letter = (address: string, count: number, last = "2026-12-20T08:00:00Z"): Newsletter => ({
  account: "a1",
  address,
  name: address.split("@")[0]!,
  count,
  last,
  email: `m-${address}`,
});
const leave = (address: string, at: string) => ({ [keyOf({ account: "a1", address })]: { at, name: null, account: "a1", address } });

describe("the list", () => {
  it("starts with who still writes, then who writes most, then what is unsubscribed from", () => {
    const left = { ...leave("Loud@example.com", "2026-12-01T00:00:00Z"), ...leave("quiet@example.com", "2026-12-18T00:00:00Z") };
    const rows = rowsOf([letter("few@example.com", 2), letter("quiet@example.com", 99), letter("many@example.com", 40), letter("loud@example.com", 3)], left);

    expect(rows.map((r) => [r.address, r.ignores, r.left !== null])).toEqual([
      ["loud@example.com", true, true],
      ["many@example.com", false, false],
      ["few@example.com", false, false],
      ["quiet@example.com", false, true],
    ]);
  });

  it("gives a sender ten days to stop", () => {
    const at = "2026-12-10T00:00:00Z";
    const ignores = (last: string) => rowsOf([letter("a@example.com", 2, last)], leave("a@example.com", at))[0]!.ignores;
    expect([ignores("2026-12-19T23:00:00Z"), ignores("2026-12-20T01:00:00Z")]).toEqual([false, true]);
  });

  it("keeps what the user unsubscribed from when its mail is gone", () => {
    expect(rowsOf([], leave("a@example.com", "2026-12-10T00:00:00Z"))).toMatchObject([{ address: "a@example.com", mail: null, ignores: false }]);
  });
});

it("finds a sender's mail across all pages, whatever page size the core allows", async () => {
  const all = Array.from({ length: 25 }, (_, i) => ({ id: `${i}`, from: [{ name: null, email: i % 5 ? "x@example.com" : "News@Example.com" }] }));
  const emails = async ({ offset = 0 }) => all.slice(offset, offset + 10);
  expect(await mailFrom(emails, { account: "a1", mailbox: "inbox", address: "news@example.com" })).toEqual(["0", "5", "10", "15", "20"]);
});
