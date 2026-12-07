import { add } from "../../convex/money/entries";
import { acceptInvite, createInvite, createJoint, leave, mine, removeMember, setReceiptSpace } from "../../convex/money/spaces";
import { start } from "../../convex/money/setup";
import { optionalMoney, receiptSpaceOf, requireMoney } from "../../convex/money/helpers";
import { purgeMoney } from "../../convex/money/purge";
import { overview } from "../../convex/money/overview";
import { recordTransactions } from "../../convex/money/record";

jest.mock("../../convex/lib/featureGating", () => ({ requireFeature: jest.fn(async () => ({ allowed: true })) }));

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: object) => Promise<unknown> };
const run = (fn: unknown, ctx: unknown, args: object = {}) => (fn as Handler)._handler(ctx, args);

/** A small in-memory database that understands the equality and range filters the money code uses. */
function world() {
  const tables: Record<string, Row[]> = {};
  let next = 0;
  let who = "clerk-ann";
  const all = () => Object.values(tables).flat();
  const db = {
    query: (table: string) => ({
      withIndex: (_name: string, build?: (q: unknown) => unknown) => {
        const tests: ((row: Row) => boolean)[] = [];
        const q = {
          eq: (f: string, v: unknown) => { tests.push((r) => r[f] === v); return q; },
          gte: (f: string, v: string) => { tests.push((r) => (r[f] as string) >= v); return q; },
          lte: (f: string, v: string) => { tests.push((r) => (r[f] as string) <= v); return q; },
          lt: (f: string, v: string) => { tests.push((r) => (r[f] as string) < v); return q; },
        };
        build?.(q);
        let desc = false;
        const rows = () => {
          const found = (tables[table] ?? []).filter((r) => tests.every((t) => t(r)));
          return desc ? [...found].reverse() : found;
        };
        const chain = {
          order: (o: string) => { desc = o === "desc"; return chain; },
          collect: async () => rows(),
          take: async (n: number) => rows().slice(0, n),
          first: async () => rows()[0] ?? null,
          unique: async () => rows()[0] ?? null,
        };
        return chain;
      },
    }),
    get: async (id: string) => all().find((r) => r._id === id) ?? null,
    insert: async (table: string, value: object) => { const _id = `${table}:${next++}`; (tables[table] ??= []).push({ ...value, _id, _creationTime: next }); return _id; },
    patch: async (id: string, value: object) => { Object.assign(all().find((r) => r._id === id) as Row, value); },
    delete: async (id: string) => { for (const k of Object.keys(tables)) tables[k] = tables[k].filter((r) => r._id !== id); },
  };
  const ctx = { db, auth: { getUserIdentity: async () => ({ subject: who, name: who }) } };
  const people: Record<string, string> = {};
  for (const name of ["ann", "ben", "cat", "dan", "eve", "fay", "gus"]) {
    (tables.users ??= []).push({ _id: `users:${name}`, clerkId: `clerk-${name}`, name });
    people[name] = `users:${name}`;
  }
  return { ctx, tables, as: (name: string) => { who = `clerk-${name}`; }, people };
}

const setup = { cycleStartDay: 1, wholePeriod: true, balancePence: 100000, pockets: [{ templateKey: "groceries", capPence: 30000 }] };

async function joint(w: ReturnType<typeof world>) {
  w.as("ann");
  const spaceId = (await run(createJoint, w.ctx, { name: "Home", ...setup })) as string;
  return spaceId;
}

async function invite(w: ReturnType<typeof world>, spaceId: string, who: string) {
  w.as("ann");
  const { code } = (await run(createInvite, w.ctx, { spaceId })) as { code: string };
  w.as(who);
  await run(acceptInvite, w.ctx, { code });
}

describe("joint money spaces", () => {
  it("lets someone join by code, once, and add spends that say who added them", async () => {
    const w = world();
    const spaceId = await joint(w);
    w.as("ann");
    const { code } = (await run(createInvite, w.ctx, { spaceId })) as { code: string };
    w.as("ben");
    await run(acceptInvite, w.ctx, { code });
    await run(add, w.ctx, { spaceId, direction: "out", pence: 4000, merchant: "Tesco" });
    const entry = w.tables.moneyEntries[0];
    expect(entry.addedBy).toBe(w.people.ben);
    expect(entry.spaceId).toBe(spaceId);
    // The code works one time only
    w.as("cat");
    await expect(run(acceptInvite, w.ctx, { code })).rejects.toThrow("Invalid or expired");
    // Ann sees Ben's spend, named
    w.as("ann");
    const view = (await run(overview, w.ctx, { today: new Date().toISOString().slice(0, 10), spaceId })) as { spentBy?: { name: string; pence: number }[]; space: { members: unknown[] } };
    expect(view.spentBy).toEqual([{ name: "ben", pence: 4000 }]);
    expect(view.space.members).toHaveLength(2);
  });

  it("keeps a person's own pockets private from the people they share with", async () => {
    const w = world();
    w.as("ann");
    await run(start, w.ctx, setup);
    const own = (w.tables.moneySpaces.find((s) => s.kind === "personal") as Row)._id;
    const spaceId = await joint(w);
    await invite(w, spaceId, "ben");
    w.as("ben");
    await expect(requireMoney(w.ctx as never, own as never)).rejects.toThrow("not in that space");
    expect(await optionalMoney(w.ctx as never, own as never)).toBeNull();
    await expect(run(add, w.ctx, { spaceId: own, direction: "out", pence: 100, merchant: "X" })).rejects.toThrow("not in that space");
    // Ben never set up his own, so he lands in the joint space
    expect((await optionalMoney(w.ctx as never))?.space._id).toBe(spaceId);
  });

  it("holds at six people, counting invites already given out", async () => {
    const w = world();
    const spaceId = await joint(w);
    for (const name of ["ben", "cat", "dan", "eve"]) await invite(w, spaceId, name);
    w.as("ann");
    await run(createInvite, w.ctx, { spaceId }); // sixth place held by this code
    await expect(run(createInvite, w.ctx, { spaceId })).rejects.toThrow("room for 6");
  });

  it("only the one who started it can remove someone, and the space outlives the creator", async () => {
    const w = world();
    const spaceId = await joint(w);
    await invite(w, spaceId, "ben");
    await invite(w, spaceId, "cat");
    w.as("ben");
    await expect(run(removeMember, w.ctx, { spaceId, userId: w.people.cat })).rejects.toThrow("Only the person who started");
    w.as("ann");
    await run(removeMember, w.ctx, { spaceId, userId: w.people.cat });
    await run(leave, w.ctx, { spaceId });
    const space = w.tables.moneySpaces.find((s) => s._id === spaceId) as Row;
    expect(space.createdBy).toBe(w.people.ben);
    // The last one out closes it and everything in it
    w.as("ben");
    await run(add, w.ctx, { spaceId, direction: "out", pence: 500, merchant: "Shop" });
    await run(leave, w.ctx, { spaceId });
    expect(w.tables.moneySpaces.some((s) => s._id === spaceId)).toBe(false);
    expect(w.tables.moneyEntries).toHaveLength(0);
    expect(w.tables.pockets).toHaveLength(0);
  });

  it("sends receipts to the chosen space and back again", async () => {
    const w = world();
    w.as("ann");
    await run(start, w.ctx, setup);
    const spaceId = await joint(w);
    const own = (w.tables.moneySpaces.find((s) => s.kind === "personal") as Row)._id;
    expect((await receiptSpaceOf(w.ctx as never, w.people.ann as never))?._id).toBe(own);
    await run(setReceiptSpace, w.ctx, { spaceId });
    expect((await receiptSpaceOf(w.ctx as never, w.people.ann as never))?._id).toBe(spaceId);
    await run(setReceiptSpace, w.ctx, { spaceId: own });
    expect((await receiptSpaceOf(w.ctx as never, w.people.ann as never))?._id).toBe(own);
  });

  it("gives receipts back to a person's own pockets when they leave", async () => {
    const w = world();
    w.as("ben");
    await run(start, w.ctx, setup);
    const spaceId = await joint(w);
    await invite(w, spaceId, "ben");
    w.as("ben");
    await run(setReceiptSpace, w.ctx, { spaceId });
    await run(leave, w.ctx, { spaceId });
    const own = (w.tables.moneySpaces.find((s) => s.kind === "personal") as Row)._id;
    expect((await receiptSpaceOf(w.ctx as never, w.people.ben as never))?._id).toBe(own);
  });

  it("removes a deleted account's own pockets, but leaves a joint space to the others", async () => {
    const w = world();
    w.as("ben");
    await run(start, w.ctx, setup);
    const spaceId = await joint(w);
    await invite(w, spaceId, "ben");
    w.as("ben");
    await run(add, w.ctx, { spaceId, direction: "out", pence: 700, merchant: "Aldi" });
    await purgeMoney(w.ctx as never, w.people.ben as never);
    expect(w.tables.moneySpaces.filter((s) => s.kind === "personal")).toHaveLength(0);
    expect(w.tables.moneySpaces.some((s) => s._id === spaceId)).toBe(true);
    // Ben's spend stays, and now says "Former member" because he is no longer in the space
    w.tables.users = w.tables.users.filter((u) => u._id !== w.people.ben);
    w.as("ann");
    const list = (await run((await import("../../convex/money/overview")).activity, w.ctx, { today: "2026-12-07", spaceId })) as { addedByName?: string }[];
    expect(list[0].addedByName).toBe("Former member");
  });

  it("lists the spaces a person can switch between", async () => {
    const w = world();
    w.as("ann");
    await run(start, w.ctx, setup);
    await joint(w);
    const found = (await run(mine, w.ctx)) as { spaces: { kind: string; members: unknown[] }[]; hasOwn: boolean };
    expect(found.hasOwn).toBe(true);
    expect(found.spaces.map((s) => s.kind)).toEqual(["personal", "joint"]);
    expect(found.spaces[1].members).toHaveLength(1);
  });

  it("stops a removed member's unused invite codes, and any code made by someone who has left", async () => {
    const w = world();
    const spaceId = await joint(w);
    await invite(w, spaceId, "ben");
    w.as("ben");
    const { code } = (await run(createInvite, w.ctx, { spaceId })) as { code: string };
    w.as("ann");
    await run(removeMember, w.ctx, { spaceId, userId: w.people.ben });
    w.as("ben");
    await expect(run(acceptInvite, w.ctx, { code })).rejects.toThrow("Invalid or expired");
    w.as("cat");
    await expect(run(acceptInvite, w.ctx, { code })).rejects.toThrow("Invalid or expired");
  });

  it("hands the space to the longest-standing member when the creator's account is deleted", async () => {
    const w = world();
    const spaceId = await joint(w);
    await invite(w, spaceId, "ben");
    await invite(w, spaceId, "cat");
    await purgeMoney(w.ctx as never, w.people.ann as never);
    const space = w.tables.moneySpaces.find((s) => s._id === spaceId) as Row;
    expect(space.createdBy).toBe(w.people.ben);
    expect(w.tables.moneyMembers.filter((m) => m.spaceId === spaceId)).toHaveLength(2);
  });

  it("never leaves two of a person's spaces taking their receipts", async () => {
    const w = world();
    const spaceId = await joint(w);
    w.as("ann");
    await run(setReceiptSpace, w.ctx, { spaceId });
    await run(start, w.ctx, setup);
    const mineNow = w.tables.moneyMembers.filter((m) => m.userId === w.people.ann);
    expect(mineNow.filter((m) => m.takesReceipts)).toHaveLength(1);
  });
});

describe("sharing receipts with a joint space", () => {
  const receiptSpace = async (w: ReturnType<typeof world>, who: string) =>
    ((await receiptSpaceOf(w.ctx as never, w.people[who] as never)) as { _id: string } | null)?._id ?? null;

  it("never starts by joining, and can be switched on and off without own pockets", async () => {
    const w = world();
    const spaceId = await joint(w);
    await invite(w, spaceId, "ben");
    expect(await receiptSpace(w, "ben")).toBeNull();

    w.as("ben");
    await run(setReceiptSpace, w.ctx, { spaceId });
    expect(await receiptSpace(w, "ben")).toBe(spaceId);
    await run(setReceiptSpace, w.ctx, { spaceId, on: false });
    expect(await receiptSpace(w, "ben")).toBeNull();
  });
});

describe("two members importing into one space", () => {
  it("counts each one's matching line, and ignores a repeat of their own", async () => {
    const w = world();
    const spaceId = await joint(w);
    await invite(w, spaceId, "ben");
    const profile = w.tables.moneyProfiles.find((p) => p.spaceId === spaceId) as never;
    const line = { day: new Date().toISOString().slice(0, 10), direction: "out" as const, pence: 290, merchant: "TfL", externalId: "csv:tfl:1" };
    const from = async (who: string) =>
      recordTransactions(w.ctx as never, profile, [line], "import", w.people[who] as never);

    expect(await from("ann")).toMatchObject({ added: 1 });
    expect(await from("ben")).toMatchObject({ added: 1, known: 0, matched: 0 });
    expect(await from("ben")).toMatchObject({ added: 0, known: 1 });
  });
});
