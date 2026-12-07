/** Joining a joint space by code, and looking after its members. */

import { useEffect, useState } from "react";
import { Share, StyleSheet, Text, View } from "react-native";
import { useMutation, useQuery } from "convex/react";

import { GlassButton, GlassModal, colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { setMoneySpace } from "./space";
import { errorText, Field, TextButton } from "./ui";

export function JoinModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const accept = useMutation(api.money.spaces.acceptInvite);
  const { alert } = useGlassAlert();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function join() {
    if (!code.trim()) return alert("Enter a code", "Ask the person who started the joint space for their code.");
    setBusy(true);
    try {
      const { spaceId } = await accept({ code });
      setMoneySpace(spaceId);
      setCode("");
      onClose();
    } catch (error) {
      alert("Could not join", errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <GlassModal visible={visible} onClose={onClose} maxWidth={380} avoidKeyboard>
      <Text style={styles.title}>Join a joint space</Text>
      <Field label="Invite code" value={code} onChangeText={(t) => setCode(t.toUpperCase())} autoCapitalize="characters" maxLength={6} placeholder="e.g. K7MQ2X" />
      <Text style={styles.hint}>You will see and add to the joint pockets only. Your own pockets stay private.</Text>
      <View style={styles.actions}>
        <GlassButton variant="secondary" onPress={onClose} style={styles.flex}>Cancel</GlassButton>
        <GlassButton variant="primary" onPress={join} loading={busy} disabled={busy} style={styles.flex}>Join</GlassButton>
      </View>
    </GlassModal>
  );
}

interface Joint {
  id: Id<"moneySpaces">;
  name: string;
  takesReceipts: boolean;
  isCreator: boolean;
  members: { userId: Id<"users">; name: string }[];
}

export function ManageModal({ space, visible, ownId, onClose }: { space: Joint | null; visible: boolean; ownId?: Id<"moneySpaces">; onClose: () => void }) {
  const me = useQuery(api.money.spaces.mine)?.meId;
  const invite = useMutation(api.money.spaces.createInvite);
  const setReceipts = useMutation(api.money.spaces.setReceiptSpace);
  const leave = useMutation(api.money.spaces.leave);
  const removeMember = useMutation(api.money.spaces.removeMember);
  const { alert } = useGlassAlert();
  const [code, setCode] = useState<string | null>(null);
  const shown = space?.id;
  useEffect(() => setCode(null), [shown]);

  if (!space) return null;
  const spaceId = space.id;

  async function run(work: () => Promise<unknown>, failure: string) {
    try {
      await work();
    } catch (error) {
      alert(failure, errorText(error));
    }
  }

  const makeCode = () =>
    run(async () => {
      const made = await invite({ spaceId });
      setCode(made.code);
      await Share.share({ message: `Join "${space.name}" on Oja Pockets with this code: ${made.code} (valid for 7 days).` }).catch(() => undefined);
    }, "Could not make a code");

  const goodbye = () =>
    alert("Leave this space?", "Everyone else keeps it. Your own pockets are not touched.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Leave",
        style: "destructive",
        onPress: () => run(async () => { await leave({ spaceId }); setMoneySpace(undefined); onClose(); }, "Could not leave"),
      },
    ]);

  return (
    <GlassModal visible={visible} onClose={onClose} maxWidth={380}>
      <Text style={styles.title}>{space.name}</Text>
      <Text style={styles.label}>People ({space.members.length} of 6)</Text>
      {space.members.map((m) => (
        <View key={m.userId} style={styles.member}>
          <Text style={styles.name}>{m.name}{m.userId === me ? " (you)" : ""}</Text>
          {space.isCreator && m.userId !== me ? (
            <TextButton label="Remove" color={colors.accent.error} onPress={() => run(() => removeMember({ spaceId, userId: m.userId }), "Could not remove")} />
          ) : null}
        </View>
      ))}
      <GlassButton variant="primary" onPress={makeCode}>Invite someone</GlassButton>
      {code ? <Text style={styles.code} selectable>{code}</Text> : null}
      {space.takesReceipts ? (
        <>
          <Text style={styles.hint}>Your scanned receipts and shopping lists feed this space, where everyone in it sees them.</Text>
          <TextButton
            label={ownId ? "Send them back to My pockets" : "Stop sending them here"}
            iconName="undo"
            onPress={() => run(() => setReceipts(ownId ? { spaceId: ownId } : { spaceId, on: false }), "Could not change this")}
          />
        </>
      ) : (
        <>
          {ownId ? null : <Text style={styles.hint}>Your scanned receipts are not shared with this space.</Text>}
          <TextButton label="Send my receipts and lists here" iconName="receipt" onPress={() => run(() => setReceipts({ spaceId }), "Could not change this")} />
        </>
      )}
      <View style={styles.actions}>
        <GlassButton variant="secondary" onPress={goodbye} style={styles.flex}>Leave</GlassButton>
        <GlassButton variant="primary" onPress={onClose} style={styles.flex}>Done</GlassButton>
      </View>
    </GlassModal>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.headlineSmall, color: colors.text.primary, marginBottom: spacing.md },
  label: { ...typography.labelMedium, color: colors.text.secondary, marginBottom: spacing.xs },
  hint: { ...typography.bodySmall, color: colors.text.tertiary, marginVertical: spacing.sm },
  member: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: spacing.xs },
  name: { ...typography.bodyMedium, color: colors.text.primary },
  code: { ...typography.headlineSmall, color: colors.accent.primary, textAlign: "center", letterSpacing: 4, marginVertical: spacing.md },
  actions: { flexDirection: "row", gap: spacing.md, marginTop: spacing.md },
  flex: { flex: 1 },
});
