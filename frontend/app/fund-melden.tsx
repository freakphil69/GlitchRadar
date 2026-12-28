import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { OttoRank } from "@/src/components/OttoRank";
import { useToast } from "@/src/components/Toast";
import { apiPost } from "@/src/lib/api";
import { useAuth } from "@/src/lib/auth";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

function num(s: string): number | undefined {
  const v = parseFloat(s.replace(",", "."));
  return Number.isFinite(v) && v >= 0 ? v : undefined;
}

export default function FundMeldenScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useStyles();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();

  const [title, setTitle] = useState("");
  const [shop, setShop] = useState("");
  const [url, setUrl] = useState("");
  const [price, setPrice] = useState("");
  const [original, setOriginal] = useState("");
  const [plz, setPlz] = useState("");
  const [note, setNote] = useState("");
  const [accepted, setAccepted] = useState(false);

  const plzOk = plz === "" || /^\d{5}$/.test(plz);
  const ready = title.trim().length >= 3 && shop.trim().length >= 2 && url.trim().length >= 10 && plzOk && accepted;

  const send = useMutation({
    mutationFn: () =>
      apiPost("/community/submissions", {
        title: title.trim(),
        shop: shop.trim(),
        url: url.trim(),
        price: num(price),
        original_price: num(original),
        plz: plz || undefined,
        note: note.trim() || undefined,
        rules_accepted: accepted,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["community-me"] });
      qc.invalidateQueries({ queryKey: ["community-mine"] });
      toast("Fund eingereicht. Er wird jetzt geprüft.", "info");
      router.back();
    },
    onError: (e: Error) => toast(e.message || "Einreichen fehlgeschlagen", "error"),
  });

  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    opts: { placeholder?: string; keyboard?: "default" | "numeric" | "url"; max?: number; id: string; multiline?: boolean },
  ) => (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        testID={`fund-${opts.id}`}
        value={value}
        onChangeText={set}
        placeholder={opts.placeholder}
        placeholderTextColor={colors.muted}
        keyboardType={opts.keyboard ?? "default"}
        autoCapitalize={opts.keyboard === "url" ? "none" : "sentences"}
        autoCorrect={false}
        maxLength={opts.max}
        multiline={opts.multiline}
        style={[styles.input, opts.multiline && { minHeight: 80, textAlignVertical: "top", paddingTop: 10 }]}
      />
    </View>
  );

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable testID="fund-back-button" onPress={() => router.back()} style={styles.iconBtn} hitSlop={8}>
          <MaterialCommunityIcons name="close" size={22} color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>FUND MELDEN</Text>
          <Text style={styles.subtitle}>Nach der Prüfung erscheint er im Radar</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + spacing.xl }}
        keyboardShouldPersistTaps="handled"
      >
        {!user ? (
          <View style={styles.card}>
            <View style={{ alignItems: "center" }}>
              <OttoRank moment="willkommen" width={110} height={128} />
            </View>
            <Text style={styles.text}>Bitte melde dich an, um einen Fund einzureichen.</Text>
            <Pressable testID="fund-login-button" onPress={() => router.push("/login")} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>ANMELDEN</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={{ alignItems: "center" }}>
              <OttoRank moment="eingereicht" width={110} height={128} />
            </View>
            {field("TITEL", title, setTitle, { id: "title", placeholder: "Was ist das Angebot?", max: 120 })}
            {field("SHOP", shop, setShop, { id: "shop", placeholder: "z. B. Otto", max: 40 })}
            {field("LINK ZUM ANGEBOT (HTTPS)", url, setUrl, { id: "url", placeholder: "https://...", keyboard: "url", max: 500 })}
            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>{field("PREIS (€)", price, setPrice, { id: "price", keyboard: "numeric", max: 10 })}</View>
              <View style={{ flex: 1 }}>{field("VORHER (€)", original, setOriginal, { id: "original", keyboard: "numeric", max: 10 })}</View>
            </View>
            {field("PLZ (NUR BEI LOKALEN ANGEBOTEN)", plz, setPlz, { id: "plz", keyboard: "numeric", max: 5, placeholder: "optional" })}
            {!plzOk ? <Text style={styles.error}>Bitte eine 5-stellige PLZ eingeben.</Text> : null}
            {field("HINWEIS", note, setNote, { id: "note", placeholder: "Optional, bis 300 Zeichen", max: 300, multiline: true })}

            <Pressable testID="fund-rules" onPress={() => setAccepted((a) => !a)} style={styles.ruleRow}>
              <MaterialCommunityIcons
                name={accepted ? "checkbox-marked" : "checkbox-blank-outline"}
                size={22}
                color={accepted ? colors.brandPrimary : colors.muted}
              />
              <Text style={[styles.text, { flex: 1 }]}>
                Ich melde nur echte, aktuelle Angebote ohne Beleidigungen. Funde werden geprüft und können abgelehnt werden.
              </Text>
            </Pressable>

            <Pressable
              testID="fund-submit-button"
              disabled={!ready || send.isPending}
              onPress={() => send.mutate()}
              style={[styles.primaryBtn, (!ready || send.isPending) && { opacity: 0.4 }]}
            >
              <Text style={styles.primaryBtnText}>{send.isPending ? "SENDE..." : "EINREICHEN"}</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.surface },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontFamily: fonts.displayBold, fontSize: 28, color: c.onSurface, letterSpacing: 1 },
  subtitle: { fontFamily: fonts.textRegular, fontSize: 12, color: c.muted },
  card: {
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  text: { fontFamily: fonts.textRegular, fontSize: 12, lineHeight: 17, color: c.onSurfaceTertiary },
  label: { fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.5, color: c.muted },
  input: {
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceTertiary,
    color: c.onSurface,
    paddingHorizontal: spacing.md,
    fontFamily: fonts.textRegular,
    fontSize: 14,
  },
  twoCol: { flexDirection: "row", gap: spacing.md },
  ruleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  error: { fontFamily: fonts.textRegular, fontSize: 12, color: c.error },
  primaryBtn: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: c.brandTertiary,
    borderWidth: 1,
    borderColor: c.brandPrimary,
  },
  primaryBtnText: { fontFamily: fonts.mono, fontSize: 13, letterSpacing: 1.5, color: c.onBrandTertiary },
}));
