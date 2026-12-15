import {
  View,
  Text,
  ScrollView,
  Pressable,
  ActivityIndicator,
} from "react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import {
  GlassScreen,
  GlassCard,
  GlassButton,
  SimpleHeader,
  GlassSkeleton,
  GlassToast,
  colors,
} from "@/components/ui/glass";
import { useDelightToast } from "@/hooks/useDelightToast";
import { styles } from "@/components/trip/tripSummaryScreenStyles";
import { TripOutcomeCard } from "@/components/trip/TripOutcomeCard";
import { useTripRestock } from "@/hooks/useTripRestock";
import { useTripRewards } from "@/hooks/useTripRewards";

export default function TripSummaryRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  // Opened without a list there is nothing to summarise
  return id ? <TripSummaryScreen /> : <Redirect href="/(app)/(tabs)" />;
}

function TripSummaryScreen() {
  const params = useLocalSearchParams();
  const listId = params.id as string as Id<"shoppingLists">;
  const router = useRouter();
  const { toast, dismiss, showToast, onNewRecord, onSavingsMilestone } = useDelightToast();

  const summary = useQuery(api.shoppingLists.getTripSummary, { id: listId });
  useTripRewards({ summary, onNewRecord, onSavingsMilestone });

  // Restock
  const { restockState, handleAutoRestock } = useTripRestock({ listId, completedAt: summary?.list.completedAt, showToast });


  if (summary === undefined) {
    return (
      <GlassScreen>
        <SimpleHeader title="Trip Summary" showBack onBack={() => router.back()} />
        <View style={styles.container}>
          <GlassSkeleton variant="card" />
          <GlassSkeleton variant="card" />
          <GlassSkeleton variant="card" />
        </View>
      </GlassScreen>
    );
  }

  if (!summary) {
    return (
      <GlassScreen>
        <SimpleHeader title="Trip Summary" showBack onBack={() => router.back()} />
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>Trip not found</Text>
          <GlassButton variant="primary" onPress={() => router.back()}>
            Go Back
          </GlassButton>
        </View>
      </GlassScreen>
    );
  }

  const {
    list,
    items,
    receipt,
    budget,
    actualTotal,
    difference,
    savedMoney,
    percentSaved,
    pointsEarned,
    itemCount,
    checkedCount,
  } = summary;

  const completedDate = list.completedAt
    ? new Date(list.completedAt).toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "Unknown";

  return (
    <GlassScreen>
      <SimpleHeader
        title={list.name}
        showBack
        onBack={() => router.back()}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <TripOutcomeCard budget={budget} savedMoney={savedMoney} difference={difference} percentSaved={percentSaved} completedDate={completedDate} />
        {/* Budget Breakdown */}
        <GlassCard variant="standard" style={styles.section}>
          <View style={styles.sectionHeader}>
            <MaterialCommunityIcons name="wallet-outline" size={20} color={colors.accent.primary} />
            <Text style={styles.sectionTitle}>Budget Breakdown</Text>
          </View>

          {budget > 0 && (
            <View style={styles.row}>
              <Text style={styles.rowLabel}>Budget</Text>
              <Text style={styles.rowValue}>£{budget.toFixed(2)}</Text>
            </View>
          )}

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Actual Spent</Text>
            <Text style={[styles.rowValue, actualTotal > budget && budget > 0 && { color: colors.semantic.danger }]}>
              £{actualTotal.toFixed(2)}
            </Text>
          </View>

          {budget > 0 && (
            <View style={[styles.row, styles.highlightRow]}>
              <Text style={styles.rowLabel}>Difference</Text>
              <Text style={[styles.rowValue, { color: savedMoney ? colors.semantic.success : colors.semantic.danger }]}>
                {savedMoney ? "+" : "-"}£{Math.abs(difference).toFixed(2)}
              </Text>
            </View>
          )}
        </GlassCard>

        {/* Items Summary */}
        <GlassCard variant="standard" style={styles.section}>
          <View style={styles.sectionHeader}>
            <MaterialCommunityIcons name="cart-outline" size={20} color={colors.accent.primary} />
            <Text style={styles.sectionTitle}>Items</Text>
          </View>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Total Items</Text>
            <Text style={styles.rowValue}>{itemCount}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Checked Off</Text>
            <Text style={styles.rowValue}>{checkedCount} / {itemCount}</Text>
          </View>

          {/* Item list */}
          <View style={styles.itemList}>
            {items.map((item) => (
              <View key={item._id} style={styles.itemRow}>
                <MaterialCommunityIcons
                  name={item.isChecked ? "checkbox-marked" : "checkbox-blank-outline"}
                  size={18}
                  color={item.isChecked ? colors.accent.primary : colors.text.tertiary}
                />
                <Text
                  style={[
                    styles.itemName,
                    item.isChecked && styles.itemChecked,
                  ]}
                  numberOfLines={1}
                >
                  {item.name}
                </Text>
                {item.actualPrice != null && (
                  <Text style={styles.itemPrice}>
                    £{item.actualPrice.toFixed(2)}
                  </Text>
                )}
              </View>
            ))}
          </View>
        </GlassCard>

        {/* Points Earned */}
        {pointsEarned > 0 && (
          <GlassCard variant="bordered" accentColor={colors.accent.secondary} style={styles.section}>
            <View style={styles.pointsRow}>
              <View style={styles.pointsIcon}>
                <MaterialCommunityIcons name="star-circle" size={32} color={colors.accent.secondary} />
              </View>
              <View style={styles.pointsText}>
                <Text style={styles.pointsTitle}>+{pointsEarned} Points Earned</Text>
                <Text style={styles.pointsSubtitle}>
                  From this shopping trip
                </Text>
              </View>
            </View>
          </GlassCard>
        )}

        {/* Receipt Link */}
        {receipt && (
          <GlassCard variant="standard" style={styles.section}>
            <View style={styles.sectionHeader}>
              <MaterialCommunityIcons name="receipt" size={20} color={colors.accent.primary} />
              <Text style={styles.sectionTitle}>Receipt</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>Store</Text>
              <Text style={styles.rowValue}>{receipt.storeName}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>Total</Text>
              <Text style={styles.rowValue}>£{receipt.total.toFixed(2)}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>Items on Receipt</Text>
              <Text style={styles.rowValue}>{receipt.items.length}</Text>
            </View>
          </GlassCard>
        )}

        {/* Trip Details */}
        <GlassCard variant="standard" style={styles.section}>
          <View style={styles.sectionHeader}>
            <MaterialCommunityIcons name="clock-outline" size={20} color={colors.accent.primary} />
            <Text style={styles.sectionTitle}>Trip Details</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Completed</Text>
            <Text style={styles.rowValue}>{completedDate}</Text>
          </View>
          {(() => {
            const segments = (list as Record<string, unknown>).storeSegments as
              | { storeName: string }[] | undefined;
            const names: string[] = [];
            if (segments && segments.length > 0) {
              for (const seg of segments) {
                if (!names.includes(seg.storeName)) names.push(seg.storeName);
              }
            } else if (list.storeName) {
              names.push(list.storeName);
            }
            const storeLabel = names.length <= 2
              ? names.join(" | ")
              : `${names[0]} | ${names[1]} | more...`;
            return names.length > 0 ? (
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{names.length > 1 ? "Stores" : "Store"}</Text>
                <Text style={styles.rowValue}>{storeLabel}</Text>
              </View>
            ) : null;
          })()}
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Status</Text>
            <View style={[styles.statusBadge, { backgroundColor: "rgba(255, 255, 255, 0.13)" }]}>
              <Text style={[styles.statusText, { color: colors.text.tertiary }]}>
                {list.status === "archived" ? "Archived" : "Completed"}
              </Text>
            </View>
          </View>
        </GlassCard>

        {/* Scan Receipt prompt (only if no receipt linked yet) */}
        {!receipt && (
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push({ pathname: "/(app)/(tabs)/scan", params: { listId: listId } } as never);
            }}
          >
            <GlassCard variant="bordered" accentColor={colors.accent.primary} style={styles.section}>
              <View style={styles.scanReceiptRow}>
                <View style={styles.scanReceiptIcon}>
                  <MaterialCommunityIcons name="camera" size={24} color={colors.accent.primary} />
                </View>
                <View style={styles.scanReceiptText}>
                  <Text style={styles.scanReceiptTitle}>Scan Receipt</Text>
                  <Text style={styles.scanReceiptDesc}>
                    Capture your receipt to track exact prices
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.text.tertiary} />
              </View>
            </GlassCard>
          </Pressable>
        )}

        {/* Restock pantry */}
        <GlassCard variant="standard" style={styles.section}>
          <View style={styles.sectionHeader}>
            <MaterialCommunityIcons name="fridge-outline" size={20} color={colors.accent.primary} />
            <Text style={styles.sectionTitle}>Update Pantry</Text>
          </View>

          <View style={styles.restockOptions}>
            <Pressable
              style={[
                styles.restockOption,
                restockState === "done" && styles.restockOptionDone,
              ]}
              onPress={handleAutoRestock}
              disabled={restockState !== "idle"}
            >
              {restockState === "loading" ? (
                <ActivityIndicator size="small" color={colors.accent.primary} />
              ) : (
                <MaterialCommunityIcons
                  name={restockState === "done" ? "check-circle" : "auto-fix"}
                  size={24}
                  color={restockState === "done" ? colors.semantic.success : colors.accent.primary}
                />
              )}
              <Text style={[
                styles.restockLabel,
                restockState === "done" && { color: colors.semantic.success },
              ]}>
                {restockState === "done" ? "Restocked" : "Auto-restock"}
              </Text>
              <Text style={styles.restockDesc}>
                {restockState === "done"
                  ? "Pantry updated"
                  : "Mark all purchased items as stocked"}
              </Text>
            </Pressable>

            <View style={styles.restockDivider} />

            <Pressable
              style={styles.restockOption}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                router.navigate("/(app)/(tabs)/" as never);
              }}
            >
              <MaterialCommunityIcons
                name="pencil-outline"
                size={24}
                color={colors.text.secondary}
              />
              <Text style={styles.restockLabel}>Manual</Text>
              <Text style={styles.restockDesc}>
                Go to pantry and adjust individually
              </Text>
            </Pressable>
          </View>
        </GlassCard>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <GlassToast
        message={toast.message}
        icon={toast.icon}
        iconColor={toast.iconColor}
        visible={toast.visible}
        onDismiss={dismiss}
        duration={4000}
      />
    </GlassScreen>
  );
}
