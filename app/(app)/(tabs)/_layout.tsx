import { Tabs } from "expo-router";
import { colors } from "@/components/ui/glass";

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { display: "none" },
        sceneStyle: { backgroundColor: colors.background.primary },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Lists" }} />
      <Tabs.Screen name="stock" options={{ title: "Pantry" }} />
      <Tabs.Screen name="scan" options={{ title: "Scan" }} />
      <Tabs.Screen name="pockets" options={{ title: "Pockets" }} />
      <Tabs.Screen name="profile" options={{ title: "Profile" }} />
    </Tabs>
  );
}
