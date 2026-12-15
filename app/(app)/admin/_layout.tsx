/**
 * Admin stack layout.
 *
 * Every admin route (tabs screen at /admin, user detail at /admin/users/[id],
 * and any future nested admin screen) shares the same error boundary and
 * toast provider. Centralizing them here means individual routes don't need
 * to wrap themselves — they just render their content.
 *
 * The Stack uses `headerShown: false` because each route renders its own
 * SimpleHeader (so that header styling matches the rest of the app), and
 * `animation: "default"` so push/pop between the list and detail feels
 * native.
 */
import React from "react";
import { Redirect, Stack } from "expo-router";
import { ActivityIndicator } from "react-native";
import { useQuery } from "convex/react";

import { api } from "@/convex/_generated/api";
import { useCurrentUser } from "@/hooks/useCurrentUser";

import { colors } from "@/components/ui/glass";

import { AdminErrorBoundary } from "./components/AdminErrorBoundary";
import { ToastProvider } from "./components/ToastProvider";

export default function AdminLayout() {
  const { user, isLoading } = useCurrentUser();
  const permissions = useQuery(api.admin.getMyPermissions, {});
  // The server refuses admin data anyway; this only spares others an error screen
  if (isLoading || permissions === undefined) return <ActivityIndicator color={colors.accent.primary} />;
  if (!user?.isAdmin && !permissions) return <Redirect href="/(app)/(tabs)" />;

  return (
    <AdminErrorBoundary>
      <ToastProvider>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background.primary },
          }}
        />
      </ToastProvider>
    </AdminErrorBoundary>
  );
}
