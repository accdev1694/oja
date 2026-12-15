import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "convex/react";
import { MaterialCommunityIcons } from "@expo/vector-icons";

import { GlassButton, GlassCard, GlassScreen, SimpleHeader, colors, spacing, typography } from "@/components/ui/glass";
import { AddEntryModal, Choice } from "@/components/money/AddEntryModal";
import { EntryModal } from "@/components/money/EntryModal";
import { CoverModal, MoneySettingsModal, NEW_POCKET, PocketEditModal } from "@/components/money/PocketModals";
import type { Editable } from "@/components/money/PocketModals";
import { Insights } from "@/components/money/Insights";
import { Planned } from "@/components/money/Planned";
import { Setup } from "@/components/money/Setup";
import { SpaceBar } from "@/components/money/SpaceBar";
import { useMoneySpace } from "@/components/money/space";
import { Bar, EntryRow, icon, Row, shortDay, TextButton } from "@/components/money/ui";
import { api } from "@/convex/_generated/api";
import { formatPence } from "@/convex/lib/money/pence";
import { useToday } from "@/components/money/useToday";
import { haptic } from "@/lib/haptics/safeHaptics";

export default function PocketsScreen() {
  const router = useRouter();
  const today = useToday();
  const spaceId = useMoneySpace();
  const overview = useQuery(api.money.overview.overview, { today, spaceId });
  const recent = useQuery(api.money.overview.activity, { today, spaceId });
  const planned = useQuery(api.money.shop.planned, { spaceId, today });
  const [ownSetup, setOwnSetup] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Editable | null>(null);
  const [settings, setSettings] = useState(false);
  const [open, setOpen] = useState<Row | null>(null);
  const [covering, setCovering] = useState<{ pocket: Choice; over: number } | null>(null);

  const header = <SimpleHeader title="Pockets" accentColor={colors.semantic.pockets} subtitle="Every pound has a place" />;
  const bar = <SpaceBar ownSetup={ownSetup} onOwnSetup={setOwnSetup} />;

  if (overview === undefined) {
    return (
      <GlassScreen>
        {header}
        {bar}
        <View style={styles.center}><Text style={styles.muted}>Loading…</Text></View>
      </GlassScreen>
    );
  }
  if (!overview.ready || ownSetup) {
    return (
      <GlassScreen>
        {header}
        {bar}
        <Setup bottomPadding={140} onDone={() => setOwnSetup(false)} />
      </GlassScreen>
    );
  }

  const choices: Choice[] = overview.pockets.map((p) => ({
    pocketId: p.pocketId, name: p.name, icon: p.icon, color: p.color, templateKey: p.templateKey,
    leftPence: p.leftPence, uncapped: p.uncapped, archived: p.archived,
  }));
  const goalShare = overview.goal ? Math.min(1, overview.savingsPence / overview.goal.pence) : 0;

  return (
    <GlassScreen>
      {header}
      {bar}
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <GlassCard>
          {overview.space.kind === "joint" ? <Text style={styles.label}>{overview.space.name} · joint</Text> : null}
          <Text style={styles.muted}>Safe to spend today</Text>
          <Text style={styles.big}>{overview.safeTodayPence === undefined ? "–" : formatPence(overview.safeTodayPence)}</Text>
          <Text style={styles.muted}>
            {overview.daysLeft} days to go · {formatPence(overview.spentPence)} spent of {formatPence(overview.capPence)} capped
          </Text>
          <View style={styles.split}>
            <View>
              <Text style={styles.muted}>{overview.balancePence === undefined ? "Balance not set" : "In your account"}</Text>
              <Text style={styles.figure}>{overview.balancePence === undefined ? "–" : formatPence(overview.balancePence)}</Text>
            </View>
            <Pressable onPress={() => router.push("/money/savings" as never)} accessibilityRole="button">
              <Text style={styles.muted}>Savings pot</Text>
              <Text style={[styles.figure, { color: colors.accent.success }]}>{formatPence(overview.savingsPence)}</Text>
            </Pressable>
          </View>
          {overview.goal ? (
            <View style={styles.goal}>
              <Bar spent={overview.savingsPence} limit={overview.goal.pence} color={colors.accent.success} />
              <Text style={styles.muted}>{Math.round(goalShare * 100)}% of {overview.goal.name} ({formatPence(overview.goal.pence)})</Text>
            </View>
          ) : null}
          {overview.spentBy && overview.spentBy.length > 0 ? (
            <Text style={styles.muted}>Spent this period: {overview.spentBy.map((s) => `${s.name} ${formatPence(s.pence)}`).join(" · ")}</Text>
          ) : null}
          {overview.lastClose && overview.lastClose.sweptPence > 0 ? (
            <Text style={styles.muted}>Last period you moved {formatPence(overview.lastClose.sweptPence)} to savings.</Text>
          ) : null}
        </GlassCard>

        {overview.unsorted > 0 ? (
          <Pressable onPress={() => setOpen(recent?.find((e) => e.direction === "out" && !e.transfer && e.parts.some((p) => !p.pocketId)) as Row | null ?? null)} accessibilityRole="button">
            <GlassCard>
              <Text style={[styles.label, { color: colors.accent.warning }]}>
                {overview.unsorted} spend{overview.unsorted === 1 ? "" : "s"} not sorted yet. Tap to choose a pocket.
              </Text>
            </GlassCard>
          </Pressable>
        ) : null}

        {choices.filter((c) => !c.uncapped && !c.archived && c.leftPence < 0).map((c) => (
          <Pressable key={c.pocketId} onPress={() => setCovering({ pocket: c, over: -c.leftPence })} accessibilityRole="button">
            <GlassCard>
              <Text style={[styles.label, { color: colors.budget.exceeded }]}>
                {c.name} is over by {formatPence(-c.leftPence)}. Tap to choose where to cover it from.
              </Text>
            </GlassCard>
          </Pressable>
        ))}

        <View style={styles.actions}>
          <GlassButton variant="primary" onPress={() => setAdding(true)} style={styles.flex}>Add spend</GlassButton>
          <GlassButton variant="secondary" onPress={() => router.push("/money/import" as never)} style={styles.flex}>Import statement</GlassButton>
        </View>

        <Text style={styles.heading}>{shortDay(overview.period.start)} to {shortDay(overview.period.end)}</Text>
        {overview.pockets.map((p) => (
          <Pressable key={p.pocketId} onPress={() => { haptic("light"); router.push(`/pocket/${p.pocketId}` as never); }} accessibilityRole="button">
            <GlassCard>
              <View style={styles.cardTop}>
                <MaterialCommunityIcons name={icon(p.icon)} size={22} color={p.color} />
                <Text style={[styles.label, styles.flex]}>{p.name}</Text>
                <Text style={[styles.label, !p.uncapped && p.leftPence < 0 && { color: colors.budget.exceeded }]}>
                  {p.uncapped ? `${formatPence(p.spentPence)} spent` : p.leftPence < 0 ? `${formatPence(-p.leftPence)} over` : `${formatPence(p.leftPence)} left`}
                </Text>
              </View>
              {p.uncapped ? null : <Bar spent={p.spentPence} limit={p.limitPence} color={p.color} />}
              {p.week ? (
                <Text style={[styles.muted, p.week.leftPence < 0 && { color: colors.budget.exceeded }]}>
                  {p.week.leftPence < 0
                    ? `${formatPence(-p.week.leftPence)} over this week's ${formatPence(p.week.allowancePence)}`
                    : `This week: ${formatPence(p.week.leftPence)} left of ${formatPence(p.week.allowancePence)}`}
                </Text>
              ) : null}
              {!p.uncapped && p.runsOutOn ? <Text style={styles.muted}>At this pace it runs out on {shortDay(p.runsOutOn)}.</Text> : null}
              <Planned plans={planned} pocketId={p.pocketId} leftPence={p.uncapped ? undefined : p.leftPence} />
            </GlassCard>
          </Pressable>
        ))}
        <View style={styles.actions}>
          <TextButton label="New pocket" iconName="plus" onPress={() => setEditing(NEW_POCKET)} />
          <TextButton label="Plan with my family" iconName="account-group-outline" onPress={() => router.push("/money/plan" as never)} />
          <TextButton label="Money settings" iconName="cog-outline" onPress={() => setSettings(true)} />
        </View>

        <Insights today={today} />

        <Text style={styles.heading}>Recent</Text>
        <GlassCard>
          {recent === undefined ? <Text style={styles.muted}>Loading…</Text> : null}
          {recent?.length === 0 ? <Text style={styles.muted}>Nothing yet. Add a spend or scan a receipt in Oja.</Text> : null}
          {recent?.slice(0, 12).map((e) => (
            <EntryRow key={e._id} entry={e as Row} pockets={choices} onPress={() => setOpen(e as Row)} />
          ))}
        </GlassCard>
        <View style={styles.spacer} />
      </ScrollView>

      <AddEntryModal visible={adding} pockets={choices} onClose={() => setAdding(false)} onOverspend={(pocket, over) => setCovering({ pocket, over })} />
      <EntryModal entry={open} pockets={choices} onClose={() => setOpen(null)} onOverspend={(pocket, over) => setCovering({ pocket, over })} />
      <CoverModal target={covering?.pocket ?? null} overPence={covering?.over} pockets={choices} canUseAccount={overview.balancePence !== undefined} onClose={() => setCovering(null)} />
      <PocketEditModal pocket={editing} onClose={() => setEditing(null)} />
      <MoneySettingsModal
        visible={settings}
        cycleStartDay={overview.cycleStartDay}
        balancePence={overview.balancePence}
        goal={overview.goal}
        onClose={() => setSettings(false)}
      />
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.md },
  muted: { ...typography.bodySmall, color: colors.text.secondary },
  big: { ...typography.displaySmall, color: colors.text.primary },
  figure: { ...typography.headlineSmall, color: colors.text.primary },
  label: { ...typography.labelLarge, color: colors.text.primary },
  heading: { ...typography.headlineSmall, color: colors.text.primary, marginTop: spacing.sm },
  split: { flexDirection: "row", justifyContent: "space-between", marginTop: spacing.md },
  goal: { marginTop: spacing.md, gap: spacing.xs },
  actions: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  flex: { flex: 1 },
  cardTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  spacer: { height: 140 },
});
