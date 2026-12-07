import { useRouter } from "expo-router";

import { GlassScreen, SimpleHeader, colors } from "@/components/ui/glass";
import { Setup } from "@/components/money/Setup";

export default function NewJointSpace() {
  const router = useRouter();
  return (
    <GlassScreen>
      <SimpleHeader title="New joint space" showBack accentColor={colors.semantic.pockets} subtitle="Pockets you share with your household" />
      <Setup joint bottomPadding={80} onDone={() => router.back()} />
    </GlassScreen>
  );
}
