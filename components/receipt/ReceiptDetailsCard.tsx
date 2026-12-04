/** The rest of the receipt: reference, payment, VAT table and discounts. */

import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { GlassCard, colors, typography, spacing } from "@/components/ui/glass";
import type { ReceiptDetails } from "@/convex/lib/receiptDetails";

const PAYMENT_LABELS = { cash: "Cash", card: "Card", mixed: "Mixed", voucher: "Voucher", other: "Other" };
const pounds = (value: number) => `\u00A3${value.toFixed(2)}`;

export function receiptDetailRows(details: ReceiptDetails): [string, string][] {
  const rows: [string, string | undefined][] = [
    ["Time", details.purchaseTime],
    ["Receipt number", details.receiptNumber],
    ["VAT number", details.vatNumber],
    ["Paid by", details.paymentMethod && PAYMENT_LABELS[details.paymentMethod]],
    ["Amount handed over", details.amountTendered === undefined ? undefined : pounds(details.amountTendered)],
    ["Change", details.changeGiven === undefined ? undefined : pounds(details.changeGiven)],
    ...(details.vatBreakdown ?? []).map((line): [string, string] => [
      `VAT ${line.code ? `${line.code} ` : ""}${line.rate}% (included)`,
      line.sales === undefined ? pounds(line.vat) : `${pounds(line.vat)} of ${pounds(line.sales)}`,
    ]),
    ...(details.discounts ?? []).map((line): [string, string] => [line.description, `-${pounds(line.amount)}`]),
  ];
  return rows.filter((row): row is [string, string] => !!row[1]);
}

export function ReceiptDetailsCard({ details }: { details?: ReceiptDetails }) {
  const rows = details ? receiptDetailRows(details) : [];
  if (rows.length === 0) return null;
  return (
    <GlassCard variant="standard" style={styles.section}>
      <View style={styles.header}>
        <MaterialCommunityIcons name="information-outline" size={20} color={colors.accent.primary} />
        <Text style={styles.title}>Receipt Details</Text>
      </View>
      {rows.map(([label, value], index) => (
        <View key={index} style={styles.row}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.value}>{value}</Text>
        </View>
      ))}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: spacing.md },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.xs, marginBottom: spacing.sm },
  title: { ...typography.labelLarge, color: colors.text.primary },
  row: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md, paddingVertical: spacing.xs },
  label: { ...typography.bodySmall, color: colors.text.secondary, flexShrink: 1 },
  value: { ...typography.bodySmall, color: colors.text.primary, fontWeight: "600" },
});
