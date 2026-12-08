import { useState } from "react";
import { StyleSheet, Text, TextInput } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useMutation } from "convex/react";

import { GlassButton, GlassCard, GlassScreen, SimpleHeader, colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { useMoneySpace } from "@/components/money/space";
import { errorText } from "@/components/money/ui";
import { api } from "@/convex/_generated/api";
import { MAX_STATEMENT_CHARS } from "@/convex/lib/money/statement";
import { SafeKeyboardAwareScrollView } from "@/lib/keyboard/safeKeyboardController";

interface Result {
  added: number;
  known: number;
  matched: number;
  unsorted: number;
  tooOld: number;
  skipped: number;
}

export default function ImportScreen() {
  const importStatement = useMutation(api.money.entries.importStatement);
  const spaceId = useMoneySpace();
  const { alert } = useGlassAlert();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function paste() {
    try {
      setText((await Clipboard.getStringAsync()).slice(0, MAX_STATEMENT_CHARS));
      setResult(null);
    } catch {
      alert("Could not paste", "Copy the statement text first, then try again.");
    }
  }

  async function run() {
    setBusy(true);
    try {
      setResult(await importStatement({ spaceId, text }));
    } catch (error) {
      alert("Could not import", errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <GlassScreen>
      <SimpleHeader title="Import statement" showBack accentColor={colors.semantic.pockets} subtitle="From your bank's CSV export" />
      <SafeKeyboardAwareScrollView bottomOffset={24} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.muted}>
          In your banking app or website, export a statement as CSV, open it and copy everything, then paste it here. Payments you already added or scanned are matched, not counted twice. Importing the same file again is safe.
        </Text>
        <GlassButton variant="secondary" onPress={paste}>Paste from clipboard</GlassButton>
        <TextInput
          style={styles.input}
          multiline
          value={text}
          onChangeText={(value) => { setText(value.slice(0, MAX_STATEMENT_CHARS)); setResult(null); }}
          placeholder="Date,Description,Amount…"
          placeholderTextColor={colors.text.tertiary}
          accessibilityLabel="Statement text"
        />
        <GlassButton variant="primary" onPress={run} loading={busy} disabled={busy || !text.trim()}>Import</GlassButton>
        {result ? (
          <GlassCard>
            <Text style={styles.text}>{result.added} new payment{result.added === 1 ? "" : "s"} added</Text>
            {result.matched > 0 ? <Text style={styles.muted}>{result.matched} matched ones you already had</Text> : null}
            {result.known > 0 ? <Text style={styles.muted}>{result.known} were already imported</Text> : null}
            {result.tooOld > 0 ? <Text style={styles.muted}>{result.tooOld} older than your start date were left out</Text> : null}
            {result.skipped > 0 ? <Text style={styles.muted}>{result.skipped} lines could not be read</Text> : null}
            {result.unsorted > 0 ? <Text style={[styles.muted, { color: colors.accent.warning }]}>{result.unsorted} need a pocket. Open Pockets to sort them; Oja remembers each choice.</Text> : null}
          </GlassCard>
        ) : null}
      </SafeKeyboardAwareScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.md, paddingBottom: 80 },
  muted: { ...typography.bodySmall, color: colors.text.secondary },
  text: { ...typography.bodyMedium, color: colors.text.primary },
  input: { ...typography.bodySmall, color: colors.text.primary, backgroundColor: colors.glass.background, borderWidth: 1, borderColor: colors.glass.border, borderRadius: 12, padding: spacing.md, minHeight: 180, maxHeight: 280, textAlignVertical: "top" },
});
