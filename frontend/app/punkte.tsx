import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { OttoRank, RANKS, type RankId } from "@/src/components/OttoRank";
import { useToast } from "@/src/components/Toast";
import { apiGet, apiPost } from "@/src/lib/api";
import { useAuth } from "@/src/lib/auth";
import { fmtDateTime } from "@/src/lib/format";
import type { Glitch } from "@/src/lib/types";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Me = {
  points: number;
  rank: string;
  next_rank: string | null;
  points_to_next: number;
  submissions_left_today: number;
  active_perks: { perk: string; expires_at: string }[];
};
type Perk = { id: string; cost: number; hours: number; title: string; text: string };
type Mine = { submission_id: string; title: string; status: string; reason?: string | null; created_at: string };
type SearchResult = { boost: boolean; limit: number; items: Glitch[] };

const STATUS = {
  pending: { label: "In Prüfung", color: "warning" },
  approved: { label: "Veröffentlicht", color: "success" },
  rejected: { label: "Abgelehnt", color: "error" },
} as const;

export default function PunkteScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useStyles();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [term, setTerm] = useState("");
  const [submitted, setSubmitted] = useState("");

  const me = useQuery({ queryKey: ["community-me"], queryFn: () => apiGet<Me>("/community/me"), enabled: !!user });
  const perks = useQuery({ queryKey: ["community-perks"], queryFn: () => apiGet<Perk[]>("/community/perks") });
  const mine = useQuery({
    queryKey: ["community-mine"],
    queryFn: () => apiGet<Mine[]>("/community/submissions/mine"),
    enabled: !!user,
  });
  const search = useQuery({
    queryKey: ["community-search", submitted],
    queryFn: () => apiGet<SearchResult>(`/community/search?q=${encodeURIComponent(submitted)}`),
    enabled: !!user && submitted.length > 0,
  });

  const redeem = useMutation({
    mutationFn: (perk: string) => apiPost("/community/redeem", { perk }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["community-me"] });
      toast("Belohnung aktiviert", "info");
    },
    onError: (e: Error) => toast(e.message || "Einlösen fehlgeschlagen", "error"),
  });

  const data = me.data;
  const rankId = (data?.rank ?? "Scout").toLowerCase() as RankId;
  const idx = Math.max(0, RANKS.findIndex((r) => r.id === rankId));
  const cur = RANKS[idx];
  const nxt = RANKS[idx + 1];
  const pct = data && nxt ? Math.max(0, Math.min(1, (data.points - cur.min) / (nxt.min - cur.min))) : 1;
  const boostUntil = data?.active_perks?.[0]?.expires_at;

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable testID="punkte-back-button" onPress={() => router.back()} style={styles.iconBtn} hitSlop={8}>
          <MaterialCommunityIcons name="arrow-left" size={22} color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>PUNKTE & RANG</Text>
          <Text style={styles.subtitle}>Finde und teile echte Angebote, sammle Glitch Points</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + spacing.xl }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={me.isRefetching}
            onRefresh={() => {
              me.refetch();
              mine.refetch();
            }}
            tintColor={colors.brandPrimary}
          />
        }
      >
        {!user ? (
          <View style={styles.card} testID="punkte-login-card">
            <View style={{ alignItems: "center" }}>
              <OttoRank moment="willkommen" width={110} height={128} />
            </View>
            <Text style={styles.cardTitle}>Melde dich an, um Punkte zu sammeln</Text>
            <Text style={styles.text}>Mit einem Konto zählen deine Funde, und du steigst im Rang auf.</Text>
            <Pressable testID="punkte-login-button" onPress={() => router.push("/login")} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>ANMELDEN</Text>
            </Pressable>
          </View>
        ) : me.isLoading ? (
          <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 48 }} testID="punkte-loading" />
        ) : !data ? (
          <View style={styles.card}>
            <Text style={styles.text}>Punkte konnten nicht geladen werden. Bitte später erneut versuchen.</Text>
          </View>
        ) : (
          <>
            <View style={styles.card} testID="punkte-rank-card">
              <View style={{ alignItems: "center" }}>
                <OttoRank rank={rankId} width={130} height={150} />
              </View>
              <Text style={styles.rankName}>{cur.label.toUpperCase()}</Text>
              <Text style={styles.points}>{data.points} Glitch Points</Text>
              <View style={styles.barBg}>
                <View style={[styles.barFill, { width: `${Math.round(pct * 100)}%` }]} />
              </View>
              <Text style={styles.text}>
                {data.next_rank
                  ? `Noch ${data.points_to_next} Punkte bis ${data.next_rank}`
                  : "Höchster Rang erreicht"}
              </Text>
            </View>

            <Pressable testID="punkte-submit-button" onPress={() => router.push("/fund-melden")} style={styles.primaryBtn}>
              <MaterialCommunityIcons name="plus-circle-outline" size={18} color={colors.onBrandTertiary} />
              <Text style={styles.primaryBtnText}>FUND MELDEN</Text>
            </Pressable>
            <Text style={styles.hint}>Heute noch {data.submissions_left_today} Einreichungen möglich</Text>

            <Text style={styles.section}>BELOHNUNGEN</Text>
            <View style={styles.card}>
              {boostUntil ? (
                <Text style={[styles.text, { color: colors.success, marginBottom: spacing.sm }]}>
                  Such-Boost aktiv bis {fmtDateTime(boostUntil)}
                </Text>
              ) : null}
              {(perks.data ?? []).map((p, i) => (
                <View key={p.id}>
                  {i > 0 && <View style={styles.divider} />}
                  <View style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{p.title}</Text>
                      <Text style={styles.text}>{p.text}</Text>
                    </View>
                    <Pressable
                      testID={`punkte-redeem-${p.id}`}
                      disabled={data.points < p.cost || redeem.isPending}
                      onPress={() => redeem.mutate(p.id)}
                      style={[styles.redeemBtn, (data.points < p.cost || redeem.isPending) && { opacity: 0.4 }]}
                    >
                      <Text style={styles.redeemText}>{p.cost} P</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>

            <Text style={styles.section}>BOOST-SUCHE</Text>
            <View style={styles.card}>
              <Text style={styles.text}>
                Ohne Boost bis zu 30 Treffer. Mit Boost bis zu 150 Treffer und Archiv der letzten 30 Tage.
              </Text>
              <View style={styles.row}>
                <TextInput
                  testID="punkte-search-input"
                  value={term}
                  onChangeText={setTerm}
                  onSubmitEditing={() => setSubmitted(term.trim())}
                  placeholder="Suchbegriff, z. B. Kopfhörer"
                  placeholderTextColor={colors.muted}
                  returnKeyType="search"
                  style={[styles.input, { flex: 1 }]}
                />
                <Pressable testID="punkte-search-button" onPress={() => setSubmitted(term.trim())} style={styles.iconBtn}>
                  <MaterialCommunityIcons name="magnify" size={20} color={colors.brandPrimary} />
                </Pressable>
              </View>
              {search.isLoading ? <ActivityIndicator color={colors.brandPrimary} /> : null}
              {search.data ? (
                <Text style={styles.hint}>
                  {search.data.items.length} Treffer{search.data.boost ? " (Boost aktiv)" : ""}
                </Text>
              ) : null}
              {(search.data?.items ?? []).map((g) => (
                <Pressable key={g.id} onPress={() => router.push(`/glitch/${g.id}`)} style={styles.resultRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle} numberOfLines={2}>{g.title}</Text>
                    <Text style={styles.meta}>{g.shop}</Text>
                  </View>
                  <MaterialCommunityIcons name="chevron-right" size={18} color={colors.muted} />
                </Pressable>
              ))}
            </View>

            <Text style={styles.section}>MEINE FUNDE</Text>
            <View style={styles.card} testID="punkte-mine-card">
              {(mine.data ?? []).length === 0 ? (
                <Text style={styles.text}>Noch keine Funde gemeldet.</Text>
              ) : (
                (mine.data ?? []).map((m, i) => {
                  const st = STATUS[m.status as keyof typeof STATUS] ?? STATUS.pending;
                  return (
                    <View key={m.submission_id}>
                      {i > 0 && <View style={styles.divider} />}
                      <View style={styles.row}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowTitle} numberOfLines={2}>{m.title}</Text>
                          <Text style={styles.meta}>{fmtDateTime(m.created_at)}</Text>
                          {m.reason ? <Text style={styles.meta}>{m.reason}</Text> : null}
                        </View>
                        <Text style={[styles.status, { color: colors[st.color] }]}>{st.label}</Text>
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>So funktioniert es</Text>
              <Text style={styles.text}>+50 Punkte, wenn dein Fund nach der Prüfung veröffentlicht wird.</Text>
              <Text style={styles.text}>+5 Punkte, wenn andere deinen Fund bestätigen (die ersten 10 Bestätigungen).</Text>
              <Text style={styles.text}>Höchstens 5 Einreichungen pro 24 Stunden. Doppelte Links werden abgelehnt.</Text>
            </View>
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
  cardTitle: { fontFamily: fonts.display, fontSize: 18, color: c.onSurface },
  text: { fontFamily: fonts.textRegular, fontSize: 12, lineHeight: 17, color: c.onSurfaceTertiary },
  hint: { fontFamily: fonts.mono, fontSize: 11, color: c.muted, textAlign: "center" },
  section: { fontFamily: fonts.mono, fontSize: 11, letterSpacing: 2, color: c.muted, marginTop: spacing.sm },
  rankName: { fontFamily: fonts.displayBold, fontSize: 30, color: c.brandPrimary, textAlign: "center", letterSpacing: 2 },
  points: { fontFamily: fonts.mono, fontSize: 14, color: c.onSurface, textAlign: "center" },
  barBg: { height: 10, borderRadius: 5, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  barFill: { height: 10, borderRadius: 5, backgroundColor: c.brandPrimary },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: c.brandTertiary,
    borderWidth: 1,
    borderColor: c.brandPrimary,
  },
  primaryBtnText: { fontFamily: fonts.mono, fontSize: 13, letterSpacing: 1.5, color: c.onBrandTertiary },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  rowTitle: { fontFamily: fonts.text, fontSize: 14, color: c.onSurface },
  meta: { fontFamily: fonts.mono, fontSize: 10, color: c.muted },
  divider: { height: 1, backgroundColor: c.divider, marginVertical: spacing.md },
  redeemBtn: {
    minWidth: 64,
    height: 36,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: c.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  redeemText: { fontFamily: fonts.mono, fontSize: 12, color: c.brandPrimary },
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
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: c.divider,
  },
  status: { fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1 },
}));
