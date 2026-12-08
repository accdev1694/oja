/** Switches between a person's own pockets and the joint spaces they share. */

import { Fragment, useEffect, useState } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "convex/react";

import { spacing } from "@/components/ui/glass";
import { api } from "@/convex/_generated/api";
import { JoinModal, ManageModal } from "./JointModals";
import { setMoneySpace, useMoneySpace } from "./space";
import { Chip } from "./ui";

export function SpaceBar({ ownSetup, onOwnSetup }: { ownSetup: boolean; onOwnSetup: (on: boolean) => void }) {
  const router = useRouter();
  const mine = useQuery(api.money.spaces.mine);
  const spaceId = useMoneySpace();
  const [joining, setJoining] = useState(false);
  const [managing, setManaging] = useState(false);

  // A saved space this person is no longer in, or never was: go back to their own
  useEffect(() => {
    if (mine && spaceId && !mine.spaces.some((s) => s.id === spaceId)) setMoneySpace(undefined);
  }, [mine, spaceId]);

  if (!mine) return null;
  const own = mine.spaces.find((s) => s.kind === "personal");
  const joint = mine.spaces.filter((s) => s.kind === "joint");
  const active = spaceId ?? (own ? undefined : joint[0]?.id);
  const current = mine.spaces.find((s) => s.id === (active ?? own?.id));

  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={styles.row}>
        {own ? <Chip label="My pockets" iconName="wallet-outline" selected={!ownSetup && !active} onPress={() => { onOwnSetup(false); setMoneySpace(undefined); }} /> : (
          <Chip label="Set up my own" iconName="account-outline" selected={ownSetup} onPress={() => onOwnSetup(true)} />
        )}
        {joint.map((s) => (
          <Fragment key={s.id}>
            <Chip label={s.name} iconName="home-heart" selected={!ownSetup && active === s.id} onPress={() => { onOwnSetup(false); setMoneySpace(s.id); }} />
            {!ownSetup && current?.id === s.id ? <Chip label="Members" iconName="account-group-outline" selected={false} onPress={() => setManaging(true)} /> : null}
          </Fragment>
        ))}
        <Chip label="New joint" iconName="plus" selected={false} onPress={() => router.push("/money/joint-new" as never)} />
        <Chip label="Join with a code" iconName="key-variant" selected={false} onPress={() => setJoining(true)} />
      </ScrollView>
      <JoinModal visible={joining} onClose={() => setJoining(false)} />
      <ManageModal space={current?.kind === "joint" ? current : null} visible={managing} ownId={own?.id} onClose={() => setManaging(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  // Without this the bar shrinks to nothing beside a tall screen and clips its buttons
  bar: { flexGrow: 0, flexShrink: 0 },
  row: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.sm },
});
