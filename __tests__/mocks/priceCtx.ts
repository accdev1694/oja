/** Minimal Convex ctx for handler tests: tables for queries, docs for gets. */
export type Row = Record<string, unknown>;
export type Handler = (ctx: unknown, args: Row) => Promise<Row>;

export function makeCtx(tables: Record<string, Row[]>, docs: Record<string, Row> = {}) {
  const inserts: Row[] = [];
  const patch = jest.fn();
  const db = {
    get: async (id: string) => docs[id] ?? null,
    patch,
    insert: async (_table: string, row: Row) => {
      inserts.push(row);
      return "new_id";
    },
    query: (table: string) => {
      const rows = tables[table] ?? [];
      const builder = {
        withIndex: () => builder,
        order: () => builder,
        collect: async () => rows,
        unique: async () => rows[0] ?? null,
        first: async () => rows[0] ?? null,
        take: async (n: number) => rows.slice(0, n),
      };
      return builder;
    },
  };
  const ctx = { auth: { getUserIdentity: async () => ({ subject: "c1" }) }, db };
  return { ctx, inserts, patch };
}
