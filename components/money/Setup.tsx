/** First visit: payday, what you hold, and which pockets to start with. */

import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useMutation } from "convex/react";

import { GlassButton, GlassCard, colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { api } from "@/convex/_generated/api";
import { POCKET_TEMPLATES } from "@/convex/lib/money/categorize";
import { parsePence } from "@/convex/lib/money/pence";
import { setMoneySpace } from "./space";
import { Chip, errorText, Field } from "./ui";
import { SafeKeyboardAwareScrollView } from "@/lib/keyboard/safeKeyboardController";

/** A starting point only; every figure can be changed */
const SUGGESTED: Record<string, string> = { groceries: "200", household: "30", transport: "80", eating: "60", fun: "50", shopping: "50" };
const STARTERS = Object.keys(SUGGESTED).concat("bills");

export function Setup({ bottomPadding, joint, onDone }: { bottomPadding: number; joint?: boolean; onDone?: () => void }) {
  const start = useMutation(api.money.setup.start);
  const createJoint = useMutation(api.money.spaces.createJoint);
  const [name, setName] = useState("Home");
  const { alert } = useGlassAlert();
  const [payday, setPayday] = useState("1");
  const [balance, setBalance] = useState("");
  const [wholePeriod, setWholePeriod] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>(() => Object.fromEntries(STARTERS.map((k) => [k, SUGGESTED[k] ?? ""])));
  const [saving, setSaving] = useState(false);

  const toggle = (key: string) =>
    setChosen((now) => {
      const next = { ...now };
      if (key in next) delete next[key];
      else next[key] = SUGGESTED[key] ?? "";
      return next;
    });

  async function begin() {
    const pockets = Object.entries(chosen).map(([templateKey, cap]) => ({ templateKey, capPence: cap.trim() ? parsePence(cap) : 0 }));
    const held = balance.trim() ? parsePence(balance) : undefined;
    if (pockets.some((p) => p.capPence === undefined || p.capPence < 0) || (balance.trim() && held === undefined)) {
      alert("Check the amounts", "Use figures such as 50 or 12.50.");
      return;
    }
    setSaving(true);
    try {
      const setup = {
        cycleStartDay: parseInt(payday, 10) || 1,
        wholePeriod,
        balancePence: held,
        pockets: pockets.map((p) => ({ templateKey: p.templateKey, capPence: p.capPence ?? 0 })),
      };
      if (joint) {
        setMoneySpace(await createJoint({ name, ...setup }));
        onDone?.();
      } else {
        await start(setup);
        // Show the new pockets, not a joint space chosen earlier
        setMoneySpace(undefined);
        onDone?.();
      }
    } catch (error) {
      alert("Could not set up", errorText(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeKeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]} keyboardShouldPersistTaps="handled">
      {joint ? (
        <GlassCard>
          <Field label="What is this space called?" value={name} onChangeText={setName} maxLength={30} placeholder="e.g. Home" />
          <Text style={styles.hint}>You will get a code to share with the people who should join. Your own pockets stay private to you.</Text>
        </GlassCard>
      ) : null}
      <Text style={styles.lead}>
        Give each kind of spending its own pocket and cap. Receipts you scan in Oja fill them for you, and what you keep under cap moves to your savings.
      </Text>

      <GlassCard>
        <Field label="How much money do you have now? (£, optional)" value={balance} onChangeText={setBalance} keyboardType="decimal-pad" placeholder="e.g. 1250" />
        <Field label="Which day of the month are you paid?" value={payday} onChangeText={setPayday} keyboardType="number-pad" placeholder="1 to 28" maxLength={2} />
        <Text style={styles.small}>Start counting</Text>
        <View style={styles.chips}>
          <Chip label="From today" selected={!wholePeriod} onPress={() => setWholePeriod(false)} />
          <Chip label="From my last payday" selected={wholePeriod} onPress={() => setWholePeriod(true)} />
        </View>
        <Text style={styles.hint}>
          {wholePeriod ? "Add or import what you have spent since then." : "This first period's caps are shared over the days left."}
        </Text>
      </GlassCard>

      <Text style={styles.heading}>Your pockets</Text>
      <View style={styles.chips}>
        {POCKET_TEMPLATES.filter((t) => t.key !== "other").map((t) => (
          <Chip key={t.key} label={t.name} iconName={t.icon} color={t.color} selected={t.key in chosen} onPress={() => toggle(t.key)} />
        ))}
      </View>
      <GlassCard>
        {POCKET_TEMPLATES.filter((t) => t.key in chosen).map((t) => (
          <Field
            key={t.key}
            label={`${t.name}: monthly cap (£)`}
            value={chosen[t.key]}
            onChangeText={(value) => setChosen((now) => ({ ...now, [t.key]: value }))}
            keyboardType="decimal-pad"
            placeholder="No cap"
          />
        ))}
        <Text style={styles.hint}>Leave a cap empty to track a pocket without limiting it. Everything else is always included.</Text>
      </GlassCard>

      <GlassButton variant="primary" size="lg" onPress={begin} loading={saving} disabled={saving} fullWidth>
        {joint ? "Create joint space" : "Create my pockets"}
      </GlassButton>
    </SafeKeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  lead: { ...typography.bodyMedium, color: colors.text.secondary },
  heading: { ...typography.headlineSmall, color: colors.text.primary },
  small: { ...typography.labelMedium, color: colors.text.secondary, marginBottom: spacing.xs },
  hint: { ...typography.bodySmall, color: colors.text.tertiary, marginTop: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
