export type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: object) => Promise<unknown> };
export const run = (fn: unknown, ctx: unknown, args: object = {}) => (fn as Handler)._handler(ctx, args);

/** A small in-memory database that understands the equality and range filters the money code uses. */
export function world() {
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
  /** Work handed to the scheduler; tests run it by calling the internal function with these args */
  const queued: { ref: unknown; args: Record<string, unknown> }[] = [];
  const scheduler = { runAfter: async (_ms: number, ref: unknown, args: Record<string, unknown>) => { queued.push({ ref, args }); } };
  const ctx = { db, scheduler, auth: { getUserIdentity: async () => ({ subject: who, name: who }) } };
  const people: Record<string, string> = {};
  for (const name of ["ann", "ben", "cat", "dan", "eve", "fay", "gus"]) {
    (tables.users ??= []).push({ _id: `users:${name}`, clerkId: `clerk-${name}`, name });
    people[name] = `users:${name}`;
  }
  return { ctx, tables, queued, as: (name: string) => { who = `clerk-${name}`; }, people };
}
