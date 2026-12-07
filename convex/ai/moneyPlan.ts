import { v } from "convex/values";
import { api } from "../_generated/api";
import { action } from "../_generated/server";
import { GUIDANCE_NOTE, TIPS } from "../lib/money/advice";
import { formatPence } from "../lib/money/pence";
import { enforceGeminiQuota, GeminiQuotaExhaustedError, geminiGenerateInstrumented } from "./shared";

const FEATURE = "money_plan";
/** Anything that sounds like a product, an investment or a named person is not allowed through */
const OFF_LIMITS = new RegExp(
  "\\b(invest\\w*|ISAs?|stocks?|shares|crypto\\w*|bitcoin|pensions?|remortgag\\w+|fund managers?|buy now|guarantee\\w*|loans?|credit cards?|insurance|bonds?|savings accounts?|consolidat\\w+|balance transfers?|overdrafts?|" +
  "martin lewis|dave ramsey|suze orman|warren buffett|robert kiyosaki|ramit sethi|tony robbins|money saving expert)\\b",
  "i"
);
const LONGEST = 900;

/**
 * A short, plain explanation of the user's plan, from a free Gemini model.
 * Only counts and amounts are sent: no names, free text or contact details. Whenever the
 * AI is unavailable, over its free quota or says something off-limits, the
 * rules-based summary is returned instead, so this never costs money or fails.
 */
export const explainPlan = action({
  args: { spaceId: v.optional(v.id("moneySpaces")), incomePence: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ text: string; source: "ai" | "rules" }> => {
    const found = await ctx.runQuery(api.money.planner.plan, { spaceId: args.spaceId, incomePence: args.incomePence });
    if (!found) throw new Error("Tell the planner about your household first");
    const rules = { text: found.summary, source: "rules" as const };

    const usage = await ctx.runQuery(api.aiUsage.canUseFeature, { feature: FEATURE });
    if (!usage.allowed) return rules;
    try {
      await enforceGeminiQuota(ctx);
    } catch (error) {
      if (error instanceof GeminiQuotaExhaustedError) return rules;
      throw error;
    }

    const { household: h, plan } = found;
    const facts = [
      `Household: ${h.adults} adult(s), ${h.children} child(ren).`,
      `Monthly take-home pay: ${formatPence(h.takeHomePence)}. Housing (${h.housingKind}): ${formatPence(h.housingPence)}.`,
      `Other regular bills: ${h.bills.length} in total, ${formatPence(h.bills.reduce((sum, b) => sum + b.pence, 0))} a month.`,
      `Suggested monthly pockets: ${plan.pockets.map((p) => `${p.name} ${formatPence(p.capPence)}`).join(", ")}.`,
      `Set aside for savings first: ${formatPence(plan.savingsPence)}. Shortfall: ${formatPence(plan.shortfallPence)}.`,
    ].join("\n");
    const ideas = TIPS.map((t) => `- ${t.title} (${t.basis}): ${t.body}`).join("\n");
    const prompt = `You are a careful, friendly budgeting coach for UK households. Explain this plan in plain British English in under 130 words.

${facts}

You may draw only on these general budgeting ideas:
${ideas}

Rules:
- Use only the figures above. Do not invent numbers.
- Give general guidance only. Never recommend any financial product, provider, investment, pension, loan, insurance or tax step.
- Do not name or imitate any author or expert.
- If there is a shortfall, say so kindly and point to MoneyHelper's free guidance.
- Finish with this exact sentence: ${GUIDANCE_NOTE}`;

    try {
      // Gemini only: this feature must never be able to reach a paid provider
      const { result, metrics } = await geminiGenerateInstrumented(prompt, { maxTokens: 400, temperature: 0.4 });
      await ctx.runMutation(api.aiUsage.trackAICall, {
        feature: FEATURE, provider: metrics.provider, inputTokens: metrics.inputTokens, outputTokens: metrics.outputTokens,
        estimatedCostUsd: metrics.estimatedCostUsd, isVision: false, isFallback: metrics.isFallback,
      });
      const text = result.trim();
      if (!text || text.length > LONGEST || OFF_LIMITS.test(text)) return rules;
      return { text: text.includes(GUIDANCE_NOTE) ? text : `${text} ${GUIDANCE_NOTE}`, source: "ai" };
    } catch (error) {
      console.error("Plan explanation failed:", error);
      try { await ctx.runMutation(api.aiUsage.trackAICallError, { feature: FEATURE }); } catch { /* the rules text still answers */ }
      return rules;
    }
  },
});
