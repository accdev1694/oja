import { preview, redeem } from "../../convex/invites";
import { run, world } from "../mocks/moneyWorld";

const later = Date.now() + 60_000;
const earlier = Date.now() - 60_000;

function setup() {
  const w = world();
  w.as("ann");
  const calls: { args: Record<string, unknown> }[] = [];
  const ctx = {
    ...w.ctx,
    runMutation: async (_ref: unknown, args: Record<string, unknown>) => { calls.push({ args }); return { listId: "lists:1", spaceId: "spaces:1" }; },
  };
  const add = (table: string, row: Record<string, unknown>) => w.ctx.db.insert(table, row);
  /** A joint space and an open invite made by someone who is in it */
  const jointInvite = async (code: string, by = w.people.ben) => {
    const space = await add("moneySpaces", { kind: "joint", name: "Home" });
    await add("moneyMembers", { spaceId: space, userId: by, takesReceipts: false, joinedAt: 1 });
    await add("moneyInvites", { code, spaceId: space, createdBy: by, expiresAt: later, isActive: true });
    return space;
  };
  return { w, ctx, calls, add, jointInvite };
}

describe("one door for invite codes", () => {
  it("tells a friend's code, a list code and a joint money code apart", async () => {
    const s = setup();
    await s.add("referralCodes", { userId: s.w.people.ben, code: "FRIEND88", referredUsers: [], pointsEarned: 0 });
    const list = await s.add("shoppingLists", { userId: s.w.people.ben, name: "Weekly", status: "active" });
    await s.add("inviteCodes", { code: "LISTAB", listId: list, createdBy: s.w.people.ben, role: "member", expiresAt: later, isActive: true });
    await s.jointInvite("SPACE2");

    expect(await run(preview, s.ctx, { code: " friend88 " })).toMatchObject({ kind: "referral", from: "ben" });
    expect(await run(preview, s.ctx, { code: "listab" })).toMatchObject({ kind: "list", title: "Weekly", from: "ben" });
    expect(await run(preview, s.ctx, { code: "space2" })).toMatchObject({ kind: "space", title: "Home", from: "ben" });
  });

  it("sends each kind to the function that keeps its rules", async () => {
    const s = setup();
    await s.add("referralCodes", { userId: s.w.people.ben, code: "FRIEND88", referredUsers: [], pointsEarned: 0 });
    const list = await s.add("shoppingLists", { userId: s.w.people.ben, name: "Weekly", status: "active" });
    await s.add("inviteCodes", { code: "LISTAB", listId: list, createdBy: s.w.people.ben, role: "member", expiresAt: later, isActive: true });
    await s.jointInvite("SPACE2");

    expect(await run(redeem, s.ctx, { code: "friend88" })).toEqual({ kind: "referral" });
    expect(await run(redeem, s.ctx, { code: "listab" })).toEqual({ kind: "list", listId: "lists:1" });
    expect(await run(redeem, s.ctx, { code: "space2" })).toEqual({ kind: "space", spaceId: "spaces:1" });
    expect(s.calls.map((c) => c.args.code)).toEqual(["FRIEND88", "LISTAB", "SPACE2"]);
  });

  it("refuses unknown, expired and used codes without calling anything", async () => {
    const s = setup();
    const list = await s.add("shoppingLists", { userId: s.w.people.ben, name: "Weekly", status: "active" });
    await s.add("inviteCodes", { code: "OLDONE", listId: list, createdBy: s.w.people.ben, role: "member", expiresAt: earlier, isActive: true });
    await s.add("inviteCodes", { code: "USEDON", listId: list, createdBy: s.w.people.ben, role: "member", expiresAt: later, isActive: false });
    for (const code of ["NOPE99", "OLDONE", "USEDON"]) {
      await expect(run(redeem, s.ctx, { code })).rejects.toThrow("Invalid or expired invite code");
    }
    expect(s.calls).toHaveLength(0);
  });

  it("refuses a code that two kinds both claim, instead of guessing", async () => {
    const s = setup();
    const list = await s.add("shoppingLists", { userId: s.w.people.ben, name: "Weekly", status: "active" });
    await s.add("inviteCodes", { code: "SAME12", listId: list, createdBy: s.w.people.ben, role: "member", expiresAt: later, isActive: true });
    await s.jointInvite("SAME12");
    await expect(run(redeem, s.ctx, { code: "same12" })).rejects.toThrow("ambiguous");
    expect(s.calls).toHaveLength(0);
  });

  it("does not offer a personal space as a joint invite", async () => {
    const s = setup();
    const space = await s.add("moneySpaces", { kind: "personal", name: "Mine" });
    await s.add("moneyInvites", { code: "PERSON", spaceId: space, createdBy: s.w.people.ben, expiresAt: later, isActive: true });
    await expect(run(preview, s.ctx, { code: "person" })).rejects.toThrow("Invalid or expired invite code");
  });

  it("says why a code cannot be used, before the person confirms", async () => {
    const s = setup();
    const own = await s.add("shoppingLists", { userId: s.w.people.ann, name: "Mine", status: "active" });
    await s.add("inviteCodes", { code: "OWNLST", listId: own, createdBy: s.w.people.ann, role: "member", expiresAt: later, isActive: true });
    await expect(run(preview, s.ctx, { code: "ownlst" })).rejects.toThrow("your own list");

    const bens = await s.add("shoppingLists", { userId: s.w.people.ben, name: "Weekly", status: "active" });
    await s.add("inviteCodes", { code: "ALREAD", listId: bens, createdBy: s.w.people.ben, role: "member", expiresAt: later, isActive: true });
    await s.add("listPartners", { listId: bens, userId: s.w.people.ann, status: "accepted", role: "member" });
    await expect(run(preview, s.ctx, { code: "alread" })).rejects.toThrow("already on this list");

    const space = await s.jointInvite("INSPAC");
    await s.add("moneyMembers", { spaceId: space, userId: s.w.people.ann, takesReceipts: false, joinedAt: 2 });
    await expect(run(preview, s.ctx, { code: "inspac" })).rejects.toThrow("already in this space");
    expect(s.calls).toHaveLength(0);
  });

  it("does not offer joint money whose inviter has left", async () => {
    const s = setup();
    const space = await s.jointInvite("GONE22");
    const row = s.w.tables.moneyMembers.find((m) => m.spaceId === space)!;
    await s.w.ctx.db.delete(row._id);
    await expect(run(preview, s.ctx, { code: "gone22" })).rejects.toThrow("Invalid or expired invite code");
  });
});
