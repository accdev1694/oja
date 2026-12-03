import { chunk, parseJsonArray, runJsonBatches } from "../../convex/ai/batches";
import { planSeedBatches, SEED_BATCH_SIZE } from "../../convex/ai/seedPrompts";

jest.mock("../../convex/_generated/api", () => ({ api: {} }));

const metrics = {
  provider: "gemini" as const,
  inputTokens: 1,
  outputTokens: 1,
  estimatedCostUsd: 0,
  isFallback: false,
};

describe("AI batching", () => {
  it("keeps the batches that succeed", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const out = await runJsonBatches(
      [1, 2, 3],
      async (n) => {
        const result = parseJsonArray(n === 2 ? '[{"a":' : `[{"a":${n}}]`);
        return { result, metrics: { ...metrics } as never };
      },
      2
    );
    expect(out.items).toEqual([{ a: 1 }, { a: 3 }]);
    expect(out.failed).toBe(1);
    expect(out.metrics).toHaveLength(2);
  });

  it("accepts a wrapped array and rejects a non-array", () => {
    expect(parseJsonArray('{"items":[{"a":1}]}')).toEqual([{ a: 1 }]);
    expect(() => parseJsonArray('{"a":1}')).toThrow();
  });

  it("plans small seed batches adding up to the total", () => {
    const batches = planSeedBatches(200, ["Indian", "Chinese"]);
    expect(batches.every((b) => b.count <= SEED_BATCH_SIZE)).toBe(true);
    expect(batches.reduce((s, b) => s + b.count, 0)).toBe(200);
    expect(batches.filter((b) => b.source === "local").reduce((s, b) => s + b.count, 0)).toBe(120);
    expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
});
