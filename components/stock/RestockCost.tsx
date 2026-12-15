/** What restocking would cost, against this week's grocery money. */

import { useState } from "react";
import { StyleSheet, Text } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery } from "convex/react";

import { GlassButton, GlassCard, colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { useToday } from "@/components/money/useToday";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { formatPence, toPence } from "@/convex/lib/money/pence";
import { haptic } from "@/lib/haptics/safeHaptics";
import { defaultListName } from "@/lib/list/helpers";
import { useListBudget } from "@/lib/list/useListBudget";

export function RestockCost({ items }: { items: Doc<"pantryItems">[] }) {
  const week = useQuery(api.money.shop.groceryWeek, { today: useToday() });
  const lists = useQuery(api.shoppingLists.getActive, {});
  const createList = useMutation(api.shoppingLists.create);
  const addItem = useMutation(api.listItems.create);
  const budget = useListBudget();
  const router = useRouter();
  const { alert } = useGlassAlert();
  const [adding, setAdding] = useState(false);

  const wanted = items.filter((i) => i.stockLevel === "low" || i.stockLevel === "out");
  if (wanted.length === 0) return null;
  const priced = wanted.filter((i) => (i.lastPrice ?? 0) > 0);
  const pence = priced.reduce((sum, i) => sum + toPence(i.lastPrice ?? 0), 0);
  const unpriced = wanted.length - priced.length;

  async function makeList() {
    haptic("light");
    setAdding(true);
    try {
      const open = lists?.find((l) => l.status === "active");
      const listId = open?._id ?? (await createList({ name: defaultListName(), budget }));
      // Without force, an item already on the list is left as it is
      for (const item of wanted) {
        await addItem({ listId, name: item.name, category: item.category, quantity: 1, pantryItemId: item._id });
      }
      router.push(`/list/${listId}` as never);
    } catch (error) {
      alert("Could not add them", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setAdding(false);
    }
  }

  return (
    <GlassCard style={styles.card}>
      <Text style={styles.text}>
        {wanted.length} to restock{priced.length ? `, about ${formatPence(pence)}` : ""}.
        {week ? ` ${formatPence(Math.max(0, week.leftPence))} left for groceries this week.` : ""}
      </Text>
      {unpriced > 0 ? <Text style={styles.small}>{unpriced} without a price yet.</Text> : null}
      <GlassButton variant="secondary" size="sm" onPress={makeList} loading={adding} disabled={adding || !lists}>
        Add to my list
      </GlassButton>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: spacing.lg, marginBottom: spacing.sm, gap: spacing.sm },
  text: { ...typography.bodyMedium, color: colors.text.primary },
  small: { ...typography.bodySmall, color: colors.text.secondary },
});
