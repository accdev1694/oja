import { StyleSheet, Text } from "react-native";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { colors, typography } from "@/components/ui/glass";
import { priceOriginLabel } from "@/lib/list/priceOriginLabel";

interface Props {
  itemId: Id<"listItems">;
  priceSource?: string;
  priceOverride?: boolean;
}

export function PriceOrigin({ itemId, priceSource, priceOverride }: Props) {
  const typed = priceOverride || priceSource === "manual";
  const seen = useQuery(api.priceOrigin.forItem, typed ? "skip" : { itemId });
  const label = priceOriginLabel({ priceSource, priceOverride }, seen);
  if (!label) return null;
  return (
    <Text style={styles.text} numberOfLines={1}>
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: { ...typography.bodySmall, color: colors.text.tertiary },
});
