/** Shaping one pocket, covering it from another, and the money settings. */

import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useMutation } from "convex/react";

import { GlassButton, GlassModal, colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { POCKET_TEMPLATES } from "@/convex/lib/money/categorize";
import { formatPence, parsePence } from "@/convex/lib/money/pence";
import type { Leftover } from "@/convex/lib/money/budget";
import type { Choice } from "./AddEntryModal";
import { useMoneySpace } from "./space";
import { Chip, errorText, Field } from "./ui";

const LEFTOVER: { value: Leftover; label: string; hint: string }[] = [
  { value: "save", label: "Save it", hint: "What is left goes to your savings." },
  { value: "roll", label: "Roll over", hint: "What is left raises next month's cap." },
  { value: "none", label: "Reset", hint: "Next month starts fresh." },
];

export interface Editable {
  pocketId?: Id<"pockets">;
  name: string;
  icon: string;
  color: string;
  capPence: number;
  leftover: Leftover;
}

export const NEW_POCKET: Editable = { name: "", icon: "wallet-outline", color: "#38BDF8", capPence: 0, leftover: "save" };

function Actions({ onClose, onSave, saving }: { onClose: () => void; onSave: () => void; saving: boolean }) {
  return (
    <View style={styles.actions}>
      <GlassButton variant="ghost" onPress={onClose} style={styles.action}>Cancel</GlassButton>
      <GlassButton variant="primary" onPress={onSave} loading={saving} disabled={saving} style={styles.action}>Save</GlassButton>
    </View>
  );
}

function useSave(onClose: () => void) {
  const { alert } = useGlassAlert();
  const [saving, setSaving] = useState(false);
  async function run(work: () => Promise<unknown>) {
    setSaving(true);
    try {
      await work();
      onClose();
    } catch (error) {
      alert("Could not save", errorText(error));
    } finally {
      setSaving(false);
    }
  }
  return { saving, run, alert };
}

export function PocketEditModal({ pocket, onClose }: { pocket: Editable | null; onClose: () => void }) {
  const savePocket = useMutation(api.money.setup.savePocket);
  const spaceId = useMoneySpace();
  const { saving, run, alert } = useSave(onClose);
  const [draft, setDraft] = useState<Editable>(NEW_POCKET);
  const [cap, setCap] = useState("");

  useEffect(() => {
    if (!pocket) return;
    setDraft(pocket);
    setCap(pocket.capPence ? (pocket.capPence / 100).toString() : "");
  }, [pocket]);

  function save() {
    const capPence = cap.trim() ? parsePence(cap) : 0;
    if (capPence === undefined || capPence < 0) return alert("Check the cap", "Use a figure such as 50.");
    run(() => savePocket({ spaceId, ...draft, capPence }));
  }

  return (
    <GlassModal visible={pocket !== null} onClose={onClose} maxWidth={380} avoidKeyboard>
      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
        <Field label="Pocket name" value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} placeholder="e.g. Holidays" maxLength={30} />
        <Field label="Monthly cap (£)" value={cap} onChangeText={setCap} keyboardType="decimal-pad" placeholder="No cap" />
        <Text style={styles.label}>Look</Text>
        <View style={styles.chips}>
          {POCKET_TEMPLATES.map((t) => (
            <Chip key={t.key} label="" iconName={t.icon} color={t.color} selected={draft.icon === t.icon} onPress={() => setDraft({ ...draft, icon: t.icon, color: t.color })} />
          ))}
        </View>
        <Text style={styles.label}>At the end of the month</Text>
        <View style={styles.chips}>
          {LEFTOVER.map((o) => (
            <Chip key={o.value} label={o.label} selected={draft.leftover === o.value} onPress={() => setDraft({ ...draft, leftover: o.value })} />
          ))}
        </View>
        <Text style={styles.hint}>{LEFTOVER.find((o) => o.value === draft.leftover)?.hint}</Text>
      </ScrollView>
      <Actions onClose={onClose} onSave={save} saving={saving} />
    </GlassModal>
  );
}

/** Asks where the extra money for an overspent pocket should come from. */
export function CoverModal({ target, overPence, pockets, canUseAccount, onClose }: {
  target: Choice | null; overPence?: number; pockets: Choice[]; canUseAccount: boolean; onClose: () => void;
}) {
  const moveCap = useMutation(api.money.setup.moveCap);
  const spaceId = useMoneySpace();
  const { saving, run, alert } = useSave(onClose);
  const [from, setFrom] = useState<Id<"pockets"> | "account" | undefined>(undefined);
  const [amount, setAmount] = useState("");

  useEffect(() => {
    setFrom(undefined);
    const over = overPence ?? (target && target.leftPence < 0 ? -target.leftPence : 0);
    setAmount(over > 0 ? (over / 100).toFixed(2) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when a different pocket is chosen
  }, [target?.pocketId, overPence]);

  const sources = pockets.filter((p) => p.pocketId !== target?.pocketId && !p.uncapped && !p.archived && p.leftPence > 0);

  function save() {
    const pence = parsePence(amount);
    if (!from || !pence || pence <= 0) return alert("Choose where it comes from", "Pick a pocket or your account, and an amount.");
    if (from !== "account") {
      const source = sources.find((p) => p.pocketId === from);
      if (!source || pence > source.leftPence) return alert("Check the move", "Choose a pocket with enough left in it.");
    }
    run(() => moveCap({ spaceId, fromPocketId: from === "account" ? undefined : from, toPocketId: target!.pocketId, pence }));
  }

  return (
    <GlassModal visible={target !== null} onClose={onClose} maxWidth={380} avoidKeyboard>
      <Text style={styles.title}>{overPence ? `${target?.name} is over by ${formatPence(overPence)}` : `Top up ${target?.name}`}</Text>
      <Text style={styles.hint}>Where should the extra come from? This period only. Your caps stay as they are.</Text>
      <Field label="Amount (£)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
      <ScrollView style={styles.short}>
        <View style={styles.chips}>
          {canUseAccount ? <Chip label="From my account" iconName="bank-outline" selected={from === "account"} onPress={() => setFrom("account")} /> : null}
          {sources.map((p) => (
            <Chip key={p.pocketId} label={`${p.name} · ${formatPence(p.leftPence)}`} iconName={p.icon} color={p.color} selected={from === p.pocketId} onPress={() => setFrom(p.pocketId)} />
          ))}
        </View>
        {sources.length === 0 ? <Text style={styles.hint}>No other pocket has money left this period.{canUseAccount ? "" : " Add your account balance in Money settings to cover from your account."}</Text> : null}
      </ScrollView>
      <Actions onClose={onClose} onSave={save} saving={saving} />
    </GlassModal>
  );
}

export function MoneySettingsModal({ visible, cycleStartDay, balancePence, goal, onClose }: {
  visible: boolean; cycleStartDay: number; balancePence?: number; goal?: { name: string; pence: number }; onClose: () => void;
}) {
  const update = useMutation(api.money.setup.updateProfile);
  const spaceId = useMoneySpace();
  const { saving, run, alert } = useSave(onClose);
  const [balance, setBalance] = useState("");
  const [payday, setPayday] = useState("");
  const [goalName, setGoalName] = useState("");
  const [goalAmount, setGoalAmount] = useState("");

  useEffect(() => {
    if (!visible) return;
    setBalance("");
    setPayday(String(cycleStartDay));
    setGoalName(goal?.name ?? "");
    setGoalAmount(goal ? (goal.pence / 100).toString() : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fill the form each time it opens
  }, [visible]);

  function save() {
    const held = balance.trim() ? parsePence(balance) : undefined;
    const target = goalAmount.trim() ? parsePence(goalAmount) : 0;
    if ((balance.trim() && held === undefined) || target === undefined || target < 0) return alert("Check the amounts", "Use figures such as 1250.");
    run(() => update({ spaceId, cycleStartDay: parseInt(payday, 10) || cycleStartDay, balancePence: held, goalName, goalPence: target }));
  }

  return (
    <GlassModal visible={visible} onClose={onClose} maxWidth={380} avoidKeyboard>
      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
        <Field label="What you have right now (£)" value={balance} onChangeText={setBalance} keyboardType="decimal-pad"
          placeholder={balancePence === undefined ? "Not set" : `Oja makes it ${formatPence(balancePence)}`} />
        <Field label="Payday (day of month, 1 to 28)" value={payday} onChangeText={setPayday} keyboardType="number-pad" maxLength={2} />
        <Field label="Saving for" value={goalName} onChangeText={setGoalName} placeholder="e.g. Summer holiday" maxLength={40} />
        <Field label="Goal amount (£)" value={goalAmount} onChangeText={setGoalAmount} keyboardType="decimal-pad" placeholder="No goal" />
      </ScrollView>
      <Actions onClose={onClose} onSave={save} saving={saving} />
    </GlassModal>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.headlineSmall, color: colors.text.primary },
  scroll: { maxHeight: 440 },
  short: { maxHeight: 220 },
  label: { ...typography.labelMedium, color: colors.text.secondary, marginBottom: spacing.sm },
  hint: { ...typography.bodySmall, color: colors.text.tertiary, marginBottom: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  action: { flex: 1 },
});
