/** One ledger line: move it to another pocket, split it, or set it aside. */

import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation } from "convex/react";

import { GlassButton, GlassModal, colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatPence, parsePence } from "@/convex/lib/money/pence";
import type { Choice } from "./AddEntryModal";
import { useMoneySpace } from "./space";
import { Chip, errorText, Field, Row, shortDay, TextButton } from "./ui";

export function EntryModal({ entry, pockets, onClose, onOverspend, spaceId: given }: {
  entry: Row | null; pockets: Choice[]; onClose: () => void; onOverspend?: (pocket: Choice, overPence: number) => void;
  /** For a line shown outside Pockets; otherwise the space on screen. */
  spaceId?: Id<"moneySpaces">;
}) {
  const assign = useMutation(api.money.entries.assign);
  const markTransfer = useMutation(api.money.entries.markTransfer);
  const remove = useMutation(api.money.entries.remove);
  const shown = useMoneySpace();
  const spaceId = given ?? shown;
  const router = useRouter();
  const { alert } = useGlassAlert();
  const [remember, setRemember] = useState(true);
  const [splitting, setSplitting] = useState(false);
  const [shares, setShares] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!entry) return;
    setRemember(true);
    setSplitting(false);
    setShares(Object.fromEntries(entry.parts.filter((p) => p.pocketId).map((p) => [p.pocketId!, (p.pence / 100).toFixed(2)])));
  }, [entry]);

  if (!entry) return null;
  const live = pockets.filter((p) => !p.archived || entry.parts.some((part) => part.pocketId === p.pocketId));
  const shared = Object.values(shares).reduce((sum, text) => sum + (parsePence(text) ?? 0), 0);
  const left = entry.pence - shared;

  async function run(work: () => Promise<unknown>) {
    try {
      await work();
      onClose();
      return true;
    } catch (error) {
      alert("Could not change this", errorText(error));
      return false;
    }
  }

  const choose = async (pocketId: Id<"pockets">) => {
    const pocket = pockets.find((p) => p.pocketId === pocketId);
    // What this line already takes from that pocket is not counted twice
    const already = entry!.parts.filter((p) => p.pocketId === pocketId).reduce((sum, p) => sum + p.pence, 0);
    const room = pocket ? pocket.leftPence + already : 0;
    const saved = await run(() => assign({ spaceId, entryId: entry!._id as Id<"moneyEntries">, parts: [{ pocketId, pence: entry!.pence }], remember }));
    if (saved && entry!.direction === "out" && pocket && !pocket.uncapped && entry!.pence > room) onOverspend?.(pocket, entry!.pence - Math.max(0, room));
  };

  const saveSplit = () =>
    run(() => assign({
      spaceId,
      entryId: entry!._id as Id<"moneyEntries">,
      parts: Object.entries(shares)
        .map(([pocketId, text]) => ({ pocketId: pocketId as Id<"pockets">, pence: parsePence(text) ?? 0 }))
        .filter((p) => p.pence > 0),
    }));

  const confirmRemove = () =>
    alert("Remove this line?", "It will no longer count towards your pockets or balance.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => run(() => remove({ spaceId, entryId: entry._id as Id<"moneyEntries"> })) },
    ]);

  return (
    <GlassModal visible onClose={onClose} maxWidth={380} avoidKeyboard>
      <Text style={styles.title} numberOfLines={2}>{entry.merchant}</Text>
      <Text style={styles.meta}>{formatPence(entry.pence)} {entry.direction === "in" ? "in" : "out"} · {shortDay(entry.day)}</Text>
      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
        {splitting ? (
          <View>
            {live.map((p) => (
              <Field key={p.pocketId} label={`${p.name} (£)`} value={shares[p.pocketId] ?? ""} keyboardType="decimal-pad" placeholder="0.00"
                onChangeText={(value) => setShares((now) => ({ ...now, [p.pocketId]: value }))} />
            ))}
          </View>
        ) : (
          <View>
            <Text style={styles.label}>{entry.direction === "out" ? "Which pocket paid?" : "A refund? Choose its pocket"}</Text>
            <View style={styles.chips}>
              {live.map((p) => (
                <Chip key={p.pocketId} label={p.name} iconName={p.icon} color={p.color}
                  selected={entry.parts.length === 1 && entry.parts[0].pocketId === p.pocketId} onPress={() => choose(p.pocketId)} />
              ))}
            </View>
            {entry.direction === "out" ? (
              <View style={styles.chips}>
                <Chip label="Always use this pocket for them" selected={remember} onPress={() => setRemember(!remember)} />
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>

      {splitting ? (
        <>
          <Text style={[styles.meta, left !== 0 && { color: colors.accent.warning }]}>
            {left === 0 ? "Adds up exactly" : left > 0 ? `${formatPence(left)} still to share` : `${formatPence(-left)} too much`}
          </Text>
          <GlassButton variant="primary" onPress={saveSplit} disabled={left !== 0}>Save split</GlassButton>
        </>
      ) : null}

      <View style={styles.links}>
        {entry.direction === "out" ? <TextButton label={splitting ? "One pocket" : "Split"} iconName="call-split" onPress={() => setSplitting(!splitting)} /> : null}
        {entry.receiptId && entry.ownReceipt !== false ? <TextButton label="Receipt" iconName="receipt" onPress={() => { onClose(); router.push(`/receipt/${entry.receiptId}/confirm` as never); }} /> : null}
        <TextButton label="Moved between my accounts" iconName="swap-horizontal" onPress={() => run(() => markTransfer({ spaceId, entryId: entry._id as Id<"moneyEntries"> }))} />
        <TextButton label="Remove" iconName="delete-outline" color={colors.accent.error} onPress={confirmRemove} />
      </View>
    </GlassModal>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.headlineSmall, color: colors.text.primary },
  meta: { ...typography.bodySmall, color: colors.text.secondary, marginBottom: spacing.md },
  scroll: { maxHeight: 360 },
  label: { ...typography.labelMedium, color: colors.text.secondary, marginBottom: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md },
  links: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md, marginTop: spacing.md },
});
