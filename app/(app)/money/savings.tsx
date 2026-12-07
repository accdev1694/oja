import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useMutation, useQuery } from "convex/react";

import { GlassButton, GlassCard, GlassModal, GlassScreen, SimpleHeader, colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { useMoneySpace } from "@/components/money/space";
import { Bar, errorText, Field, shortDay } from "@/components/money/ui";
import { api } from "@/convex/_generated/api";
import { formatPence, parsePence } from "@/convex/lib/money/pence";

export default function SavingsScreen() {
  const spaceId = useMoneySpace();
  const savings = useQuery(api.money.overview.savings, { spaceId });
  const move = useMutation(api.money.setup.moveSavings);
  const { alert } = useGlassAlert();
  const [mode, setMode] = useState<"in" | "out" | null>(null);
  const [amount, setAmount] = useState("");

  async function save() {
    const pence = parsePence(amount);
    if (!pence || pence <= 0) return alert("Enter an amount", "Use a figure such as 25.");
    try {
      await move({ spaceId, pence: mode === "out" ? -pence : pence });
      setMode(null);
      setAmount("");
    } catch (error) {
      alert("Could not save", errorText(error));
    }
  }

  return (
    <GlassScreen>
      <SimpleHeader title="Savings" showBack accentColor={colors.accent.success} subtitle="What you kept under your caps" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {savings === undefined ? <Text style={styles.muted}>Loading…</Text> : null}
        {savings === null ? <Text style={styles.muted}>Set up your pockets first.</Text> : null}
        {savings ? (
          <>
            <GlassCard>
              <Text style={styles.big}>{formatPence(savings.totalPence)}</Text>
              {savings.goal ? (
                <View style={styles.gap}>
                  <Bar spent={savings.totalPence} limit={savings.goal.pence} color={colors.accent.success} />
                  <Text style={styles.muted}>Towards {savings.goal.name}: {formatPence(savings.goal.pence)}</Text>
                </View>
              ) : null}
              <Text style={styles.muted}>This pot is a record inside Oja. Your money stays in your own bank account.</Text>
            </GlassCard>
            <View style={styles.actions}>
              <GlassButton variant="primary" onPress={() => setMode("in")} style={styles.flex}>Add</GlassButton>
              <GlassButton variant="secondary" onPress={() => setMode("out")} style={styles.flex}>Take out</GlassButton>
            </View>
            <Text style={styles.heading}>History</Text>
            <GlassCard>
              {savings.events.length === 0 ? <Text style={styles.muted}>Nothing yet. At the end of each period what you keep under your caps lands here.</Text> : null}
              {savings.events.map((e, i) => (
                <View key={`${e.day}-${i}`} style={styles.event}>
                  <View style={styles.line}>
                    <Text style={styles.text}>{e.label} · {shortDay(e.day)}</Text>
                    <Text style={[styles.text, { color: e.pence < 0 ? colors.accent.error : colors.accent.success }]}>
                      {e.pence < 0 ? "-" : "+"}{formatPence(Math.abs(e.pence))}
                    </Text>
                  </View>
                  {e.lines.map((l) => <Text key={l.name} style={styles.muted}>{l.name}: {formatPence(l.pence)}</Text>)}
                  {e.withheldPence > 0 ? (
                    <Text style={styles.muted}>{formatPence(e.withheldPence)} was held back because you spent more than you had free.</Text>
                  ) : null}
                </View>
              ))}
            </GlassCard>
          </>
        ) : null}
      </ScrollView>

      <GlassModal visible={mode !== null} onClose={() => setMode(null)} maxWidth={380} avoidKeyboard>
        <Field label={mode === "out" ? "Take out (£)" : "Add to savings (£)"} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" autoFocus />
        <View style={styles.actions}>
          <GlassButton variant="ghost" onPress={() => setMode(null)} style={styles.flex}>Cancel</GlassButton>
          <GlassButton variant="primary" onPress={save} style={styles.flex}>Save</GlassButton>
        </View>
      </GlassModal>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.md, paddingBottom: 60 },
  big: { ...typography.displaySmall, color: colors.accent.success },
  muted: { ...typography.bodySmall, color: colors.text.secondary, marginTop: spacing.xs },
  text: { ...typography.bodyMedium, color: colors.text.primary, flexShrink: 1 },
  heading: { ...typography.headlineSmall, color: colors.text.primary },
  gap: { gap: spacing.xs, marginTop: spacing.sm },
  line: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
  event: { paddingVertical: spacing.sm },
  actions: { flexDirection: "row", gap: spacing.md },
  flex: { flex: 1 },
});
