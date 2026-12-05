import { useEffect, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { useConvex } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { colors, typography } from "@/components/ui/glass";
import { Origin, needsSighting, priceOriginLabel } from "@/lib/list/priceOriginLabel";

interface Props {
  itemId: Id<"listItems">;
  priceSource?: string;
  priceOverride?: boolean;
  /** A change in any of these means the sighting is looked up again */
  name: string;
  size?: string;
  price?: number;
}

export function PriceOrigin({ itemId, priceSource, priceOverride, name, size, price }: Props) {
  const convex = useConvex();
  const wanted = needsSighting({ priceSource, priceOverride });
  const [seen, setSeen] = useState<Origin | null>();

  // Asked once, not subscribed: a live query per row would re-run on every list change
  useEffect(() => {
    let current = true;
    setSeen(undefined);
    if (!wanted) return;
    const look = async () => {
      const found = await convex.query(api.priceOrigin.forItem, { itemId });
      if (current) setSeen(found);
    };
    // The label is optional: a server without it, or an error, must not break the list
    look().catch(() => {});
    return () => {
      current = false;
    };
  }, [convex, itemId, wanted, name, size, price]);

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
