import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useAction, useMutation, useQuery } from "convex/react";

import { GlassButton, GlassCard, GlassScreen, SimpleHeader, colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { Chip, errorText, Field, TextButton } from "@/components/money/ui";
import { useMoneySpace } from "@/components/money/space";
import { api } from "@/convex/_generated/api";
import { GUIDANCE_NOTE } from "@/convex/lib/money/advice";
import { formatPence, parsePence } from "@/convex/lib/money/pence";
import { SafeKeyboardAwareScrollView } from "@/lib/keyboard/safeKeyboardController";

type Housing = "mortgage" | "rent" | "none";
interface Bill { name: string; amount: string }

export default function PlanScreen() {
  const spaceId = useMoneySpace();
  const router = useRouter();
  const { alert } = useGlassAlert();
  const saved = useQuery(api.money.planner.household, { spaceId });
  const [income, setIncome] = useState("");
  const [sharing, setSharing] = useState("");
  const result = useQuery(api.money.planner.plan, { spaceId, incomePence: parsePence(sharing) || undefined });
  const save = useMutation(api.money.planner.saveHousehold);
  const apply = useMutation(api.money.planner.applyPlan);
  const explain = useAction(api.ai.moneyPlan.explainPlan);

  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [kind, setKind] = useState<Housing>("rent");
  const [housing, setHousing] = useState("");
  const [bills, setBills] = useState<Bill[]>([]);
  const [billName, setBillName] = useState("");
  const [billAmount, setBillAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [talk, setTalk] = useState<{ text: string; source: "ai" | "rules" } | null>(null);

  useEffect(() => {
    if (!saved) return;
    setAdults(saved.adults);
    setChildren(saved.children);
    setKind(saved.housingKind);
    setHousing(saved.housingPence ? (saved.housingPence / 100).toString() : "");
    setIncome((saved.takeHomePence / 100).toString());
    setBills(saved.bills.map((b) => ({ name: b.name, amount: (b.pence / 100).toString() })));
  }, [saved]);

  const addBill = () => {
    if (!billName.trim() || !parsePence(billAmount)) return alert("Add a bill", "Give it a name and an amount, like Council tax and 160.");
    setBills([...bills, { name: billName, amount: billAmount }]);
    setBillName("");
    setBillAmount("");
  };

  async function make() {
    const takeHome = parsePence(income);
    const rent = kind === "none" ? 0 : parsePence(housing || "0");
    if (!takeHome || takeHome <= 0 || rent === undefined) return alert("Check the amounts", "Add your monthly take-home pay, and your housing cost if you have one.");
    const parsed = bills.map((b) => ({ name: b.name, pence: parsePence(b.amount) }));
    if (parsed.some((b) => b.pence === undefined)) return alert("Check the bills", "Each bill needs an amount such as 45.");
    setBusy(true);
    try {
      await save({ spaceId, adults, children, housingKind: kind, housingPence: rent, takeHomePence: takeHome, bills: parsed.map((b) => ({ name: b.name, pence: b.pence ?? 0 })) });
      setTalk(null);
    } catch (error) {
      alert("Could not save", errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function explainIt() {
    setBusy(true);
    try {
      setTalk(await explain({ spaceId, incomePence: parsePence(sharing) || undefined }));
    } catch (error) {
      alert("Could not explain", errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const confirmApply = () =>
    alert("Use this plan?", "The caps of the pockets in this plan change to these figures. Any other pockets and your spending history are not touched.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Apply",
        onPress: async () => {
          try {
            const done = await apply({ spaceId });
            alert("Done", done.changed ? `${done.changed} pocket${done.changed === 1 ? "" : "s"} updated.` : "Your pockets already match.");
            router.back();
          } catch (error) {
            alert("Could not apply", errorText(error));
          }
        },
      },
    ]);

  const counter = (label: string, value: number, set: (n: number) => void, least: number, most: number) => (
    <View style={styles.counter}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chips}>
        <Chip label="−" selected={false} onPress={() => set(Math.max(least, value - 1))} />
        <Text style={styles.count}>{value}</Text>
        <Chip label="+" selected={false} onPress={() => set(Math.min(most, value + 1))} />
      </View>
    </View>
  );

  return (
    <GlassScreen>
      <SimpleHeader title="Plan with my family" showBack accentColor={colors.semantic.pockets} subtitle="Pockets that fit your household" />
      <SafeKeyboardAwareScrollView bottomOffset={24} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <GlassCard>
          <View style={styles.counters}>
            {counter("Adults", adults, setAdults, 1, 6)}
            {counter("Children", children, setChildren, 0, 12)}
          </View>
          <Field label="Monthly take-home pay (£)" value={income} onChangeText={setIncome} keyboardType="decimal-pad" placeholder="e.g. 2400" />
          <Text style={styles.label}>Where you live</Text>
          <View style={styles.chips}>
            {(["rent", "mortgage", "none"] as Housing[]).map((k) => (
              <Chip key={k} label={k === "none" ? "No housing cost" : k === "rent" ? "Rent" : "Mortgage"} selected={kind === k} onPress={() => setKind(k)} />
            ))}
          </View>
          {kind !== "none" ? <Field label={`Monthly ${kind} (£)`} value={housing} onChangeText={setHousing} keyboardType="decimal-pad" placeholder="e.g. 950" /> : null}
          <Text style={styles.label}>Regular monthly bills</Text>
          {bills.map((b, i) => (
            <View key={`${b.name}-${i}`} style={styles.bill}>
              <Text style={styles.text}>{b.name}: £{b.amount}</Text>
              <TextButton label="Remove" onPress={() => setBills(bills.filter((_, k) => k !== i))} color={colors.accent.error} />
            </View>
          ))}
          <Field label="Bill name" value={billName} onChangeText={setBillName} placeholder="e.g. Council tax" maxLength={40} />
          <Field label="Bill amount (£)" value={billAmount} onChangeText={setBillAmount} keyboardType="decimal-pad" placeholder="e.g. 160" />
          <TextButton label="Add this bill" iconName="plus" onPress={addBill} />
        </GlassCard>
        <GlassButton variant="primary" onPress={make} loading={busy} disabled={busy}>Make my plan</GlassButton>

        {result ? (
          <>
            <Text style={styles.heading}>Your plan, every month</Text>
            <GlassCard>
              {result.plan.pockets.map((p) => (
                <View key={p.templateKey} style={styles.line}>
                  <Text style={styles.text}>{p.name}</Text>
                  <Text style={styles.text}>{formatPence(p.capPence)}</Text>
                </View>
              ))}
              <View style={styles.line}>
                <Text style={[styles.text, { color: colors.accent.success }]}>Saved first</Text>
                <Text style={[styles.text, { color: colors.accent.success }]}>{formatPence(result.plan.savingsPence)}</Text>
              </View>
              {result.plan.shortfallPence > 0 ? (
                <Text style={[styles.note, { color: colors.accent.warning }]}>Costs are about {formatPence(result.plan.shortfallPence)} more than your take-home pay.</Text>
              ) : null}
              {result.plan.notes.map((n) => <Text key={n} style={styles.note}>{n}</Text>)}
              <Text style={styles.note}>These are starting estimates, not facts about you. Change any cap afterwards. {GUIDANCE_NOTE}</Text>
            </GlassCard>

            <GlassCard>
              <Text style={styles.heading}>When pay arrives</Text>
              <Field label="A payment arriving (£)" value={sharing} onChangeText={setSharing} keyboardType="decimal-pad" placeholder={`e.g. ${(result.incomePence / 100).toFixed(0)}`} />
              <Text style={styles.note}>Saved first: {formatPence(result.income.savingsPence)}</Text>
              {result.income.shares.filter((s) => s.pence > 0).map((s) => (
                <Text key={s.templateKey} style={styles.note}>
                  {result.plan.pockets.find((p) => p.templateKey === s.templateKey)?.name}: {formatPence(s.pence)}
                </Text>
              ))}
            </GlassCard>

            <GlassButton variant="secondary" onPress={explainIt} loading={busy} disabled={busy}>Explain my plan</GlassButton>
            {talk ? (
              <GlassCard>
                <Text style={styles.text}>{talk.text}</Text>
                <Text style={styles.note}>{talk.source === "ai" ? "Written by a free Gemini model from the figures above." : "Summary from the planner's rules."}</Text>
              </GlassCard>
            ) : null}
            <GlassButton variant="primary" onPress={confirmApply}>Use this plan for my pockets</GlassButton>
          </>
        ) : null}
        <View style={styles.spacer} />
      </SafeKeyboardAwareScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.md },
  counters: { flexDirection: "row", justifyContent: "space-between", marginBottom: spacing.md },
  counter: { gap: spacing.xs },
  count: { ...typography.headlineSmall, color: colors.text.primary, minWidth: 24, textAlign: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center", marginBottom: spacing.md },
  label: { ...typography.labelMedium, color: colors.text.secondary, marginBottom: spacing.xs },
  heading: { ...typography.headlineSmall, color: colors.text.primary },
  text: { ...typography.bodyMedium, color: colors.text.primary, flexShrink: 1 },
  note: { ...typography.bodySmall, color: colors.text.secondary, marginTop: spacing.sm },
  line: { flexDirection: "row", justifyContent: "space-between", paddingVertical: spacing.xs, gap: spacing.md },
  bill: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  spacer: { height: 80 },
});
