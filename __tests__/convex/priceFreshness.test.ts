import { anchorPrice, Evidence } from "../../convex/lib/priceAnchors";
import { findSighting } from "../../convex/lib/priceSighting";
import { priceOriginLabel } from "../../lib/list/priceOriginLabel";
import { checkImport } from "../../convex/openPrices";

jest.mock("../../convex/_generated/server", () => ({
  internalMutation: (a: { handler: unknown }) => a.handler,
  internalAction: (a: { handler: unknown }) => a.handler,
}));
jest.mock("../../convex/_generated/api", () => ({ internal: {} }));

const NOW = Date.parse("2026-12-05");
const DAY = 86_400_000;
const row = (change: Partial<Evidence> = {}): Evidence => ({ price: 1, itemName: "Baked Beans", size: "415g", storeId: "aldi", date: NOW - DAY, source: "shared", ...change });
const price = (rows: Evidence[]) => anchorPrice({ name: "Baked Beans", size: "415g", storeId: "aldi" }, rows, NOW);

describe("recent prices first", () => {
  const oldHere = row({ price: 1, date: NOW - 200 * DAY });
  const newElsewhere = row({ price: 1.4, storeId: "tesco" });

  it("prefers a recent price elsewhere to an old one at this shop", () => {
    expect(price([oldHere, newElsewhere])?.price).toBe(1.4);
  });

  it("keeps your own receipt at this shop good for 180 days", () => {
    const mine = (days: number, storeId = "aldi") => row({ source: "own", storeId, date: NOW - days * DAY });
    const other = row({ price: 1.4, storeId: "tesco" });
    expect(price([mine(120), other])).toMatchObject({ price: 1, firm: true });
    expect(price([mine(200), other])?.price).toBe(1.4);
    expect(price([mine(120, "lidl"), other])?.price).toBe(1.4);
  });

  it("falls back to an old price, trusted less", () => {
    expect(price([oldHere])).toMatchObject({ price: 1, firm: false });
    expect(price([oldHere])!.confidence).toBeLessThan(price([row()])!.confidence);
  });

  it("keeps an old price for this pack ahead of a recent one for another", () => {
    expect(price([oldHere, row({ price: 3, size: "600g" })])?.price).toBe(1);
  });
});

describe("where a shown price was seen", () => {
  const shown = { price: 1, size: "415g", storeId: "aldi" };

  it("finds your own receipt first, then this shop, then the newest", () => {
    const tesco = row({ storeId: "tesco" });
    const here = row({ date: NOW - 9 * DAY });
    const own = row({ source: "own", date: NOW - 30 * DAY });
    expect(findSighting(shown, [tesco, here, own], NOW)?.source).toBe("own");
    expect(findSighting(shown, [tesco, here], NOW)?.storeId).toBe("aldi");
  });

  it("finds nothing for another price or pack", () => {
    expect(findSighting(shown, [row({ price: 1.01 }), row({ size: "600g" }), row({ size: undefined }), row({ date: NOW - 400 * DAY })], NOW)).toBeUndefined();
    expect(findSighting({ price: 1 }, [row()], NOW)).toBeUndefined();
  });

  it("says where and when, and never gives an estimate a source", () => {
    const seen = { source: "open" as const, date: NOW - 3 * DAY, storeName: "Tesco" };
    expect(priceOriginLabel({ priceSource: "crowdsourced" }, seen, NOW)).toBe("Open Prices at Tesco, 3 days ago");
    expect(priceOriginLabel({ priceSource: "ai" }, seen, NOW)).toBe("Estimate");
    expect(priceOriginLabel({ priceSource: "crowdsourced" }, null, NOW)).toBeNull();
    expect(priceOriginLabel({ priceSource: "personal" }, undefined, NOW)).toBeNull();
    expect(priceOriginLabel({ priceOverride: true }, undefined, NOW)).toBe("Typed price");
  });
});

describe("the import alert", () => {
  const check = checkImport as unknown as (ctx: unknown, args: object) => Promise<boolean>;
  const ctx = (newest: number | undefined, open: object[] = []) => {
    const insert = jest.fn();
    const query = (table: string) => {
      const builder = {
        withIndex: () => builder,
        order: () => builder,
        first: async () => (newest === undefined ? null : { _creationTime: newest }),
        take: async () => (table === "adminAlerts" ? open : []),
      };
      return builder;
    };
    return { db: { query, insert }, insert };
  };

  it("stays quiet while new prices arrive", async () => {
    await expect(check(ctx(Date.now()), { read: 100 })).resolves.toBe(false);
  });

  it.each([
    ["it fails", Date.now(), { error: "503" }],
    ["nothing is returned", Date.now(), { read: 0 }],
    ["nothing returned is usable", Date.now(), { read: 100, usable: 0 }],
    ["nothing new has come for days", Date.now() - 9 * DAY, { read: 100 }],
  ])("is raised when %s", async (_case, newest, args) => {
    const fake = ctx(newest);
    await expect(check(fake, args)).resolves.toBe(true);
    expect(fake.insert).toHaveBeenCalledWith("adminAlerts", expect.objectContaining({ alertType: "price_import" }));
  });

  it("is not repeated while one is still open", async () => {
    await expect(check(ctx(Date.now(), [{ alertType: "price_import" }]), { read: 0 })).resolves.toBe(false);
  });
});
