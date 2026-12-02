import { CHAINS, categoryName, formatQuantity, sortForStore, type ListItemDto } from "@aislo/shared";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "../lib/api";
import { useList, useLiveSync } from "../lib/list";
import { applyOutbox, enqueue, useOutbox } from "../lib/outbox";
import { useMe } from "../lib/session";
import { finishShopping, layoutKey, startShopping, useActiveTrip, useStoreLayout, useStores } from "../lib/stores";
import { BackLink } from "../ui/BackLink";
import { Body, Button, Card, Loading, Screen, Title } from "../ui/components";
import { radius, space, useTheme } from "../ui/theme";

/** Große Zeile zum Abhaken im Laden: ein Tipp genügt. */
function ShopRow({ item, onPress }: { item: ListItemDto; onPress: () => void }) {
  const t = useTheme();
  const amount = formatQuantity(item.quantity, item.unit);
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={item.checked}
      aria-label={item.name}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { borderColor: t.border }, pressed && { backgroundColor: t.accentSoft }]}
    >
      <View style={[styles.box, { borderColor: item.checked ? t.accent : t.textMuted }, item.checked && { backgroundColor: t.accent }]}>
        {item.checked ? <Text style={{ color: t.accentText, fontWeight: "700", fontSize: 16 }}>✓</Text> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.text, { color: item.checked ? t.textMuted : t.text }, item.checked && styles.done]}>
          {amount ? <Text style={{ fontWeight: "700" }}>{amount} </Text> : null}
          {item.name}
        </Text>
        {item.note ? <Text style={{ color: t.textMuted, fontSize: 15 }}>{item.note}</Text> : null}
      </View>
    </Pressable>
  );
}

function StorePicker() {
  const t = useTheme();
  const stores = useStores();
  const client = useQueryClient();
  // Laufwege aller Filialen vorab laden, solange Netz da ist (für den Laden ohne Empfang).
  useEffect(() => {
    for (const s of stores.data ?? []) {
      void client.prefetchQuery({ queryKey: layoutKey(s.id), queryFn: () => api.storeLayout(s.id) });
    }
  }, [stores.data, client]);
  if (stores.isPending) return <Loading />;
  return (
    <Screen>
      <BackLink title="Zur Liste" fallback="/" />
      <Title>Wo kaufst du ein?</Title>
      {stores.data?.length === 0 ? (
        <Body muted>Lege zuerst eine Filiale an. Die Reihenfolge der Gänge kannst du danach an euren Laden anpassen.</Body>
      ) : null}
      {stores.data?.map((s, i) => (
        <Pressable
          key={s.id}
          accessibilityRole="button"
          onPress={() => startShopping(s.id)}
          style={({ pressed }) => [
            styles.store,
            { backgroundColor: i === 0 ? t.accentSoft : t.surface, borderColor: i === 0 ? t.accent : t.border },
            pressed && { opacity: 0.8 },
          ]}
        >
          <Text style={{ color: t.text, fontSize: 18, fontWeight: "700" }}>{s.name}</Text>
          <Text style={{ color: t.textMuted, fontSize: 14 }}>
            {CHAINS.find((c) => c.id === s.chain)?.name}
            {i === 0 && s.lastUsedAt ? " · zuletzt genutzt" : ""}
          </Text>
        </Pressable>
      ))}
      <Button title="+ Filiale anlegen" variant="secondary" onPress={() => router.push("/filialen/neu")} />
      {stores.data?.length ? <Button title="Filialen verwalten" variant="link" onPress={() => router.push("/filialen")} /> : null}
    </Screen>
  );
}

export default function ShoppingScreen() {
  const t = useTheme();
  const me = useMe();
  const trip = useActiveTrip();
  const list = useList();
  const stores = useStores();
  const layout = useStoreLayout(trip?.storeId);
  const outbox = useOutbox();
  const sync = useLiveSync(Boolean(me.data?.household));
  const [showDone, setShowDone] = useState(false);
  const [showElsewhere, setShowElsewhere] = useState(false);
  const [finishing, setFinishing] = useState(false);

  const store = stores.data?.find((s) => s.id === trip?.storeId) ?? layout.data?.store;
  // Fehlt der gelernte Laufweg (offline, Filiale nie geöffnet), reicht die
  // Bereichs-Reihenfolge aus der gespeicherten Filialliste.
  const effectiveLayout = layout.data ?? (store ? { store, ranks: [] } : null);
  const view = useMemo(() => {
    if (!effectiveLayout) return null;
    return sortForStore(applyOutbox(list.data?.items ?? [], outbox), effectiveLayout);
  }, [effectiveLayout, list.data, outbox]);

  if (!trip) return <StorePicker />;
  if (!view || !store) {
    return !store && stores.isFetched ? (
      <Screen>
        <Body muted>Diese Filiale gibt es nicht mehr.</Body>
        <Button title="Andere Filiale wählen" onPress={() => finishShopping(false)} />
      </Screen>
    ) : (
      <Loading />
    );
  }

  const check = (item: ListItemDto, checked: boolean) =>
    enqueue({ kind: "check", itemId: item.id, checked, tripId: checked ? trip.tripId : null });
  const openCount = view.groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <Screen>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 26, fontWeight: "700" }}>{store.name}</Text>
          <Text style={{ color: t.textMuted, fontSize: 15 }}>
            {openCount === 0 ? "Alles im Wagen" : `${openCount} offen`} · {view.done.length} im Wagen
          </Text>
        </View>
        {/* "Live" nur, wenn verbunden UND nichts mehr auf Übertragung wartet. */}
        <Text style={{ color: sync === "live" && outbox.length === 0 ? t.accent : t.danger, fontSize: 13 }}>
          {sync === "live" && outbox.length === 0 ? "● Live" : "● Offline"}
        </Text>
      </View>
      {outbox.length > 0 ? (
        <Body muted>
          {outbox.length} {outbox.length === 1 ? "Änderung wartet" : "Änderungen warten"} auf Netz und{" "}
          {outbox.length === 1 ? "wird" : "werden"} automatisch übertragen.
        </Body>
      ) : null}

      {view.groups.map((group) => (
        <View key={group.categoryId}>
          <Text style={[styles.group, { color: t.accent }]}>{categoryName(group.categoryId)}</Text>
          {group.items.map((item) => (
            <ShopRow key={item.id} item={item} onPress={() => check(item, true)} />
          ))}
        </View>
      ))}

      {view.elsewhere.length > 0 ? (
        <View>
          <Pressable accessibilityRole="button" onPress={() => setShowElsewhere((v) => !v)}>
            <Text style={[styles.group, { color: t.textMuted }]}>
              {showElsewhere ? "▾" : "▸"} Gibt's hier nicht ({view.elsewhere.length})
            </Text>
          </Pressable>
          {showElsewhere ? view.elsewhere.map((item) => <ShopRow key={item.id} item={item} onPress={() => check(item, true)} />) : null}
        </View>
      ) : null}

      {view.done.length > 0 ? (
        <View>
          <Pressable accessibilityRole="button" onPress={() => setShowDone((v) => !v)}>
            <Text style={[styles.group, { color: t.textMuted }]}>
              {showDone ? "▾" : "▸"} Im Wagen ({view.done.length})
            </Text>
          </Pressable>
          {showDone ? view.done.map((item) => <ShopRow key={item.id} item={item} onPress={() => check(item, false)} />) : null}
        </View>
      ) : null}

      {finishing ? (
        <Card>
          <Body>Einkauf abschließen? Nicht gekaufte Einträge bleiben auf der Liste.</Body>
          <Button
            title="Abschließen und Erledigtes entfernen"
            onPress={() => {
              finishShopping(true);
              router.dismissTo("/");
            }}
          />
          <Button
            title="Abschließen, Erledigtes behalten"
            variant="secondary"
            onPress={() => {
              finishShopping(false);
              router.dismissTo("/");
            }}
          />
          <Button title="Weiter einkaufen" variant="link" onPress={() => setFinishing(false)} />
        </Card>
      ) : (
        <Button title="Einkauf abschließen" variant={openCount === 0 ? "primary" : "secondary"} onPress={() => setFinishing(true)} />
      )}
      <Button title="‹ Zur Liste (Einkauf läuft weiter)" variant="link" onPress={() => router.dismissTo("/")} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingTop: space.sm },
  group: { fontSize: 14, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, marginTop: space.md, marginBottom: space.xs },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 14, paddingHorizontal: space.xs, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 60 },
  box: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  text: { fontSize: 20, lineHeight: 26 },
  done: { textDecorationLine: "line-through" },
  store: { borderWidth: 1, borderRadius: radius, padding: space.md, gap: 2 },
});
