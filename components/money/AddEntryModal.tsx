/** Money out or in, typed by hand, choosing the pocket it comes from. */

import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useMutation } from "convex/react";

import { GlassButton, GlassModal, colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { guessPocketKey } from "@/convex/lib/money/categorize";
import { formatPence, parsePence } from "@/convex/lib/money/pence";
import { addDays, ukDay } from "@/convex/lib/money/period";
import { useMoneySpace } from "./space";
import { Chip, errorText, Field } from "./ui";

export interface Choice {
  pocketId: Id<"pockets">;
  name: string;
  icon: string;
  color: string;
  templateKey?: string;
  leftPence: number;
  uncapped?: boolean;
  archived?: boolean;
}

export function AddEntryModal({ visible, pockets, startPocket, onClose, onOverspend }: {
  visible: boolean; pockets: Choice[]; startPocket?: Id<"pockets">; onClose: () => void;
  /** Called when a spend leaves its pocket over cap, so the page can ask where to fund it from */
  onOverspend?: (pocket: Choice, overPence: number) => void;
}) {
  const add = useMutation(api.money.entries.add);
  const spaceId = useMoneySpace();
  const { alert } = useGlassAlert();
  const [direction, setDirection] = useState<"out" | "in">("out");
  const [amount, setAmount] = useState("");
  const [merchant, setMerchant] = useState("");
  const [picked, setPicked] = useState<Id<"pockets"> | undefined>(undefined);
  const [daysAgo, setDaysAgo] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setDirection("out");
    setAmount("");
    setMerchant("");
    setPicked(startPocket);
    setDaysAgo(0);
  }, [visible, startPocket]);

  const live = pockets.filter((p) => !p.archived);
  // Suggest from the payee until the user chooses for themselves
  const guessed = direction === "out" ? live.find((p) => p.templateKey === guessPocketKey(merchant))?.pocketId : undefined;
  const pocketId = picked ?? guessed;
  const pocket = live.find((p) => p.pocketId === pocketId);
  const pence = parsePence(amount);

  async function save() {
    if (!pence || pence <= 0) {
      alert("Enter an amount", "Use a figure such as 4.50.");
      return;
    }
    setSaving(true);
    try {
      const result = await add({ spaceId, direction, pence, merchant, pocketId, day: addDays(ukDay(), -daysAgo) });
      onClose();
      if (result.joined) alert("Already counted", "This matched a payment on your statement, so it was not added twice.");
      else if (direction === "out" && pocket && !pocket.uncapped && pence > pocket.leftPence) onOverspend?.(pocket, pence - Math.max(0, pocket.leftPence));
    } catch (error) {
      alert("Could not save", errorText(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GlassModal visible={visible} onClose={onClose} maxWidth={380} avoidKeyboard>
      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.chips}>
          <Chip label="I spent" selected={direction === "out"} onPress={() => { setDirection("out"); setPicked(undefined); }} />
          <Chip label="Money in" selected={direction === "in"} onPress={() => { setDirection("in"); setPicked(undefined); }} />
        </View>
        <Field label="Amount (£)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" autoFocus />
        <Field label={direction === "out" ? "Paid to" : "From"} value={merchant} onChangeText={setMerchant} placeholder={direction === "out" ? "e.g. Tesco, TfL" : "e.g. Salary"} />
        <View style={styles.chips}>
          {["Today", "Yesterday", "2 days ago"].map((label, i) => (
            <Chip key={label} label={label} selected={daysAgo === i} onPress={() => setDaysAgo(i)} />
          ))}
        </View>

        <Text style={styles.label}>{direction === "out" ? "Spend from" : "Refund to a pocket? (leave empty for income)"}</Text>
        <View style={styles.chips}>
          {live.map((p) => (
            <Chip key={p.pocketId} label={p.name} iconName={p.icon} color={p.color} selected={pocketId === p.pocketId} onPress={() => setPicked(picked === p.pocketId ? undefined : p.pocketId)} />
          ))}
        </View>
        {pocket && direction === "out" && !pocket.uncapped ? (
          <Text style={[styles.after, pence && pence > pocket.leftPence ? { color: colors.budget.exceeded } : null]}>
            {formatPence(pocket.leftPence)} left in {pocket.name}
            {pence ? ` → ${formatPence(pocket.leftPence - pence)} after this` : ""}
          </Text>
        ) : null}
      </ScrollView>
      <View style={styles.actions}>
        <GlassButton variant="ghost" onPress={onClose} style={styles.action}>Cancel</GlassButton>
        <GlassButton variant="primary" onPress={save} loading={saving} disabled={saving} style={styles.action}>Save</GlassButton>
      </View>
    </GlassModal>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 460 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md },
  label: { ...typography.labelMedium, color: colors.text.secondary, marginBottom: spacing.sm },
  after: { ...typography.bodySmall, color: colors.text.secondary },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  action: { flex: 1 },
});
