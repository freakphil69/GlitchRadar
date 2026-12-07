import { useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";

import { ApiError, apiGet, apiPost } from "@/src/lib/api";
import { useToast } from "@/src/components/Toast";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

interface Comment {
  comment_id: string;
  author_id: string;
  author_name: string;
  text: string;
  created_at: string;
}

type Sheet =
  | { kind: "report"; targetType: "comment" | "glitch"; targetId: string }
  | { kind: "block"; userId: string; name: string }
  | null;

const REASONS: { key: string; label: string }[] = [
  { key: "spam", label: "Spam oder Werbung" },
  { key: "beleidigung", label: "Beleidigung oder Kraftausdrücke" },
  { key: "nacktheit", label: "Nacktheit oder sexuelle Inhalte" },
  { key: "gewalt", label: "Gewalt" },
  { key: "illegal", label: "Illegale Inhalte" },
  { key: "kindesmissbrauch", label: "Kindesmissbrauch" },
  { key: "sonstiges", label: "Sonstiges" },
];

export function CommentsSection({ glitchId }: { glitchId: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const toast = useToast();
  const router = useRouter();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [sheet, setSheet] = useState<Sheet>(null);

  const key = ["comments", glitchId];
  const list = useQuery({ queryKey: key, queryFn: () => apiGet<Comment[]>(`/glitches/${glitchId}/comments`), retry: false });
  const needsLogin = list.error instanceof ApiError && list.error.status === 401;

  const send = useMutation({
    mutationFn: () => apiPost<Comment>(`/glitches/${glitchId}/comments`, { text: text.trim() }),
    onSuccess: () => {
      setText("");
      qc.invalidateQueries({ queryKey: key });
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const report = useMutation({
    mutationFn: (v: { targetType: string; targetId: string; reason: string }) =>
      apiPost<{ ok: boolean }>("/reports", { target_type: v.targetType, target_id: v.targetId, reason: v.reason }),
    onSuccess: () => {
      setSheet(null);
      toast("Danke, die Meldung ist eingegangen.", "success");
      qc.invalidateQueries({ queryKey: key });
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const block = useMutation({
    mutationFn: (userId: string) => apiPost<{ ok: boolean }>("/blocks", { user_id: userId }),
    onSuccess: () => {
      setSheet(null);
      toast("Nutzer blockiert. Seine Kommentare sind ausgeblendet.", "success");
      qc.invalidateQueries({ queryKey: key });
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  return (
    <View style={styles.card} testID="comments-section">
      <View style={styles.headRow}>
        <Text style={styles.title}>KOMMENTARE</Text>
        <Pressable
          testID="report-glitch-button"
          hitSlop={8}
          onPress={() => setSheet({ kind: "report", targetType: "glitch", targetId: glitchId })}
          style={styles.actionBtn}
        >
          <MaterialCommunityIcons name="flag-outline" size={14} color={colors.error} />
          <Text style={[styles.actionText, { color: colors.error }]}>DEAL MELDEN</Text>
        </Pressable>
      </View>

      <Text style={styles.rules}>Bitte respektvoll bleiben: keine Beleidigungen, keine Links, keine Nacktheit oder Gewalt. Verstöße kannst du jederzeit melden oder den Nutzer blockieren.</Text>

      {needsLogin ? (
        <Pressable testID="comments-login-button" onPress={() => router.push("/login")} style={styles.primaryBtn}>
          <Text style={styles.primaryText}>ANMELDEN, UM ZU KOMMENTIEREN</Text>
        </Pressable>
      ) : (
        <View style={styles.inputRow}>
          <TextInput
            testID="comment-input"
            value={text}
            onChangeText={setText}
            placeholder="Kommentar schreiben…"
            placeholderTextColor={colors.muted}
            maxLength={500}
            multiline
            style={styles.input}
          />
          <Pressable
            testID="comment-send-button"
            disabled={!text.trim() || send.isPending}
            onPress={() => send.mutate()}
            style={[styles.sendBtn, (!text.trim() || send.isPending) && { opacity: 0.4 }]}
          >
            <MaterialCommunityIcons name="send" size={18} color={colors.onBrandPrimary} />
          </Pressable>
        </View>
      )}

      {list.data && list.data.length === 0 ? <Text style={styles.empty}>Noch keine Kommentare.</Text> : null}

      {(list.data ?? []).map((c) => (
        <View key={c.comment_id} style={styles.comment} testID={`comment-${c.comment_id}`}>
          <Text style={styles.author}>{c.author_name}</Text>
          <Text style={styles.body}>{c.text}</Text>
          <View style={styles.actions}>
            <Pressable
              testID={`report-comment-${c.comment_id}`}
              hitSlop={8}
              onPress={() => setSheet({ kind: "report", targetType: "comment", targetId: c.comment_id })}
              style={styles.actionBtn}
            >
              <MaterialCommunityIcons name="flag-outline" size={14} color={colors.error} />
              <Text style={[styles.actionText, { color: colors.error }]}>MELDEN</Text>
            </Pressable>
            <Pressable
              testID={`block-user-${c.comment_id}`}
              hitSlop={8}
              onPress={() => setSheet({ kind: "block", userId: c.author_id, name: c.author_name })}
              style={styles.actionBtn}
            >
              <MaterialCommunityIcons name="account-cancel-outline" size={14} color={colors.onSurfaceSecondary} />
              <Text style={[styles.actionText, { color: colors.onSurfaceSecondary }]}>BLOCKIEREN</Text>
            </Pressable>
          </View>
        </View>
      ))}

      <Modal visible={!!sheet} transparent animationType="fade" onRequestClose={() => setSheet(null)}>
        <Pressable style={styles.backdrop} onPress={() => setSheet(null)}>
          <Pressable style={styles.sheet} onPress={() => undefined}>
            {sheet?.kind === "report" ? (
              <>
                <Text style={styles.sheetTitle}>{sheet.targetType === "glitch" ? "DEAL MELDEN" : "KOMMENTAR MELDEN"}</Text>
                {REASONS.map((r) => (
                  <Pressable
                    key={r.key}
                    testID={`report-reason-${r.key}`}
                    disabled={report.isPending}
                    onPress={() => report.mutate({ targetType: sheet.targetType, targetId: sheet.targetId, reason: r.key })}
                    style={styles.reasonRow}
                  >
                    <Text style={styles.reasonText}>{r.label}</Text>
                  </Pressable>
                ))}
              </>
            ) : sheet?.kind === "block" ? (
              <>
                <Text style={styles.sheetTitle}>NUTZER BLOCKIEREN</Text>
                <Text style={styles.body}>{sheet.name} blockieren? Seine Kommentare werden dir nicht mehr angezeigt.</Text>
                <Pressable testID="block-confirm-button" disabled={block.isPending} onPress={() => block.mutate(sheet.userId)} style={styles.primaryBtn}>
                  <Text style={styles.primaryText}>BLOCKIEREN</Text>
                </Pressable>
              </>
            ) : null}
            <Pressable testID="sheet-cancel-button" onPress={() => setSheet(null)} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>ABBRECHEN</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontFamily: fonts.mono, fontSize: 11, letterSpacing: 2, color: c.muted },
  rules: { fontFamily: fonts.textRegular, fontSize: 12, lineHeight: 17, color: c.onSurfaceTertiary },
  empty: { fontFamily: fonts.textRegular, fontSize: 13, color: c.onSurfaceTertiary },
  inputRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-end" },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    color: c.onSurface,
    fontFamily: fonts.textRegular,
    fontSize: 14,
    backgroundColor: c.surface,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: c.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  comment: { borderTopWidth: 1, borderTopColor: c.divider, paddingTop: spacing.sm, gap: 4 },
  author: { fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1, color: c.onSurfaceSecondary },
  body: { fontFamily: fonts.textRegular, fontSize: 13, lineHeight: 19, color: c.onSurface },
  actions: { flexDirection: "row", gap: spacing.lg, marginTop: 2 },
  actionBtn: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 28 },
  actionText: { fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1 },
  primaryBtn: {
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: c.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  primaryText: { color: c.onBrandPrimary, fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1 },
  backdrop: { flex: 1, backgroundColor: "#000000aa", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: c.surface,
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sheetTitle: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 2, color: c.muted, marginBottom: spacing.xs },
  reasonRow: { minHeight: 44, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: c.divider },
  reasonText: { fontFamily: fonts.text, fontSize: 15, color: c.onSurface },
  cancelBtn: { height: 44, alignItems: "center", justifyContent: "center" },
  cancelText: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1, color: c.onSurfaceSecondary },
}));
