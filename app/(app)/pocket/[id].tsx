import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useMutation, useQuery } from "convex/react";

import { GlassButton, GlassCard, GlassScreen, SimpleHeader, colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { AddEntryModal, Choice } from "@/components/money/AddEntryModal";
import { EntryModal } from "@/components/money/EntryModal";
import { CoverModal, PocketEditModal } from "@/components/money/PocketModals";
import type { Editable } from "@/components/money/PocketModals";
import { Bar, EntryRow, errorText, Row, shortDay, TextButton } from "@/components/money/ui";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatPence } from "@/convex/lib/money/pence";
import { useMoneySpace } from "@/components/money/space";
import { useToday } from "@/components/money/useToday";
import { Planned } from "@/components/money/Planned";

export default function PocketDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pocketId = id as Id<"pockets">;
  const today = useToday();
  const spaceId = useMoneySpace();
  const detail = useQuery(api.money.overview.pocket, { today, spaceId, pocketId });
  const overview = useQuery(api.money.overview.overview, { today, spaceId });
  const rows = useQuery(api.money.overview.activity, { today, spaceId, pocketId });
  const planned = useQuery(api.money.shop.planned, { spaceId, today });
  const archive = useMutation(api.money.setup.archivePocket);
  const { alert } = useGlassAlert();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Editable | null>(null);
  const [covering, setCovering] = useState<{ pocket: Choice; over?: number } | null>(null);
  const [open, setOpen] = useState<Row | null>(null);

  if (detail === undefined || overview === undefined || !overview.ready) {
    return (
      <GlassScreen>
        <SimpleHeader title="Pocket" showBack accentColor={colors.semantic.pockets} />
        <View style={styles.center}><Text style={styles.muted}>Loading…</Text></View>
      </GlassScreen>
    );
  }
  if (detail === null) {
    return (
      <GlassScreen>
        <SimpleHeader title="Pocket" showBack accentColor={colors.semantic.pockets} />
        <View style={styles.center}><Text style={styles.muted}>This pocket is not available.</Text></View>
      </GlassScreen>
    );
  }

  const card = detail.card;
  const choices: Choice[] = overview.pockets.map((p) => ({
    pocketId: p.pocketId, name: p.name, icon: p.icon, color: p.color, templateKey: p.templateKey,
    leftPence: p.leftPence, uncapped: p.uncapped, archived: p.archived,
  }));
  const me = choices.find((c) => c.pocketId === pocketId);

  const confirmArchive = () =>
    alert("Close this pocket?", "Past spending stays in your history. New spends will go to Everything else.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Close pocket",
        style: "destructive",
        onPress: () => archive({ spaceId, pocketId }).catch((error: unknown) => alert("Could not close it", errorText(error))),
      },
    ]);

  return (
    <GlassScreen>
      <SimpleHeader title={card.name} showBack accentColor={card.color} subtitle={`${shortDay(detail.period.start)} to ${shortDay(detail.period.end)}`} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <GlassCard>
          <Text style={styles.big}>
            {card.uncapped ? formatPence(card.spentPence) : card.leftPence < 0 ? `${formatPence(-card.leftPence)} over` : `${formatPence(card.leftPence)} left`}
          </Text>
          {card.uncapped ? <Text style={styles.muted}>spent this period, no cap</Text> : (
            <>
              <Bar spent={card.spentPence} limit={card.limitPence} color={card.color} />
              <Text style={styles.muted}>{formatPence(card.spentPence)} of {formatPence(card.limitPence)}</Text>
              {card.week ? (
                <Text style={styles.muted}>
                  This week ({shortDay(card.week.start)} to {shortDay(card.week.end)}): {formatPence(card.week.spentPence)} spent of {formatPence(card.week.allowancePence)}
                  {card.week.leftPence < 0 ? `, ${formatPence(-card.week.leftPence)} over` : `, ${formatPence(card.week.leftPence)} left`}
                </Text>
              ) : null}
              <Planned plans={planned} pocketId={pocketId} leftPence={card.uncapped ? undefined : card.leftPence} />
              {card.perDayPence !== undefined ? <Text style={styles.muted}>{formatPence(card.perDayPence)} a day for {card.daysLeft} more days</Text> : null}
              {card.runsOutOn ? <Text style={styles.muted}>At this pace it runs out on {shortDay(card.runsOutOn)}.</Text> : null}
            </>
          )}
        </GlassCard>

        <View style={styles.actions}>
          <GlassButton variant="primary" onPress={() => setAdding(true)} style={styles.flex}>Add spend</GlassButton>
          {!card.uncapped && me ? <GlassButton variant={card.leftPence < 0 ? "primary" : "secondary"} onPress={() => setCovering({ pocket: me, over: card.leftPence < 0 ? -card.leftPence : undefined })} style={styles.flex}>{card.leftPence < 0 ? "Cover the extra" : "Top up"}</GlassButton> : null}
        </View>

        {detail.payees.length ? (
          <GlassCard>
            <Text style={styles.heading}>Where it went</Text>
            {detail.payees.map((p) => (
              <View key={p.name} style={styles.line}>
                <Text style={styles.text} numberOfLines={1}>{p.name}</Text>
                <Text style={styles.text}>{formatPence(p.pence)}</Text>
              </View>
            ))}
          </GlassCard>
        ) : null}

        <Text style={styles.heading}>History</Text>
        <GlassCard>
          {rows === undefined ? <Text style={styles.muted}>Loading…</Text> : null}
          {rows?.length === 0 ? <Text style={styles.muted}>Nothing in this pocket yet.</Text> : null}
          {rows?.map((e) => <EntryRow key={e._id} entry={e as Row} pockets={choices} only={pocketId} onPress={() => setOpen(e as Row)} />)}
        </GlassCard>

        <View style={styles.actions}>
          <TextButton
            label="Edit pocket"
            iconName="pencil-outline"
            onPress={() => setEditing({ pocketId, name: card.name, icon: card.icon, color: card.color, capPence: card.baseCapPence, leftover: card.leftover })}
          />
          {card.templateKey !== "other" ? <TextButton label="Close pocket" iconName="archive-outline" color={colors.accent.error} onPress={confirmArchive} /> : null}
        </View>
        <View style={styles.spacer} />
      </ScrollView>

      <AddEntryModal visible={adding} pockets={choices} startPocket={pocketId} onClose={() => setAdding(false)} onOverspend={(pocket, over) => setCovering({ pocket, over })} />
      <EntryModal entry={open} pockets={choices} onClose={() => setOpen(null)} onOverspend={(pocket, over) => setCovering({ pocket, over })} />
      <PocketEditModal pocket={editing} onClose={() => setEditing(null)} />
      <CoverModal target={covering?.pocket ?? null} overPence={covering?.over} pockets={choices} canUseAccount={overview.balancePence !== undefined} onClose={() => setCovering(null)} />
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.md },
  big: { ...typography.displaySmall, color: colors.text.primary, marginBottom: spacing.sm },
  muted: { ...typography.bodySmall, color: colors.text.secondary, marginTop: spacing.xs },
  text: { ...typography.bodyMedium, color: colors.text.primary, flexShrink: 1 },
  heading: { ...typography.headlineSmall, color: colors.text.primary },
  line: { flexDirection: "row", justifyContent: "space-between", paddingVertical: spacing.xs, gap: spacing.md },
  actions: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  flex: { flex: 1 },
  spacer: { height: 60 },
});
