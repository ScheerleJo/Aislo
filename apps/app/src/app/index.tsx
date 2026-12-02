import { CATEGORIES, categoryOrder, type ListItemDto } from "@aislo/shared";
import { Redirect, router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AddBar } from "../features/AddBar";
import { EditItemSheet } from "../features/EditItemSheet";
import { ItemRow } from "../features/ItemRow";
import { ApiError } from "../lib/api";
import {
  useAddItem,
  useDeleteItem,
  useList,
  useLiveSync,
  useProducts,
  useUpdateItem,
  type SyncStatus,
} from "../lib/list";
import { useMe } from "../lib/session";
import { applyOutbox, enqueue, useOutbox } from "../lib/outbox";
import { useActiveTrip, useStores } from "../lib/stores";
import { Body, Button, ErrorBanner, Loading, Screen } from "../ui/components";
import { space, useTheme } from "../ui/theme";

function groupByCategory(items: ListItemDto[]) {
  const groups = new Map<string, ListItemDto[]>();
  for (const item of items) {
    const list = groups.get(item.categoryId) ?? [];
    list.push(item);
    groups.set(item.categoryId, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => categoryOrder(a) - categoryOrder(b))
    .map(([id, entries]) => ({
      id,
      name: CATEGORIES.find((c) => c.id === id)?.name ?? "Sonstiges",
      items: entries,
    }));
}

function SyncBadge({ status }: { status: SyncStatus }) {
  const t = useTheme();
  const label = { live: "Live", connecting: "Verbinde …", offline: "Getrennt" }[status];
  const color = status === "live" ? t.accent : status === "offline" ? t.danger : t.textMuted;
  return (
    <View style={styles.badge} aria-label={`Synchronisierung: ${label}`}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={{ color: t.textMuted, fontSize: 13 }}>{label}</Text>
    </View>
  );
}

export default function ListScreen() {
  const t = useTheme();
  const me = useMe();
  const hasHousehold = Boolean(me.data?.household);
  const list = useList();
  const products = useProducts();
  const sync = useLiveSync(hasHousehold);
  const add = useAddItem();
  const update = useUpdateItem();
  const remove = useDeleteItem();
  const [editing, setEditing] = useState<ListItemDto | null>(null);
  const [showDone, setShowDone] = useState(false);
  const outbox = useOutbox();
  const activeTrip = useActiveTrip();
  const stores = useStores();
  const activeStore = stores.data?.find((s) => s.id === activeTrip?.storeId);

  // Abhaken läuft über den Postausgang: sofort sichtbar, auch ohne Netz.
  const items = useMemo(() => applyOutbox(list.data?.items ?? [], outbox), [list.data, outbox]);
  const toggle = (item: ListItemDto, checked: boolean) =>
    enqueue({ kind: "check", itemId: item.id, checked, tripId: checked ? (activeTrip?.tripId ?? null) : null });
  const open = useMemo(() => groupByCategory(items.filter((i) => !i.checked)), [items]);
  const done = useMemo(
    () => items.filter((i) => i.checked).sort((a, b) => (b.checkedAt ?? "").localeCompare(a.checkedAt ?? "")),
    [items],
  );

  if (me.isPending) return <Loading />;
  if (me.data === null) return <Redirect href="/login" />;
  if (me.data && !me.data.household) return <Redirect href="/haushalt" />;

  const mutationError = [add, update, remove].find((m) => m.isError)?.error;
  const errorMessage =
    mutationError instanceof ApiError
      ? `Das hat nicht geklappt: ${mutationError.message}`
      : list.error instanceof ApiError
        ? list.error.message
        : null;
  const openCount = items.length - done.length;

  return (
    <Screen>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 28, fontWeight: "700" }}>Einkaufsliste</Text>
          <Text style={{ color: t.textMuted, fontSize: 15 }}>
            {me.data?.household?.name} · {openCount} offen
          </Text>
        </View>
        <SyncBadge status={sync === "live" && outbox.length > 0 ? "offline" : sync} />
        <Pressable
          accessibilityRole="button"
          aria-label="Rezepte"
          onPress={() => router.push("/rezepte")}
          hitSlop={8}
          style={{ padding: space.sm }}
        >
          <Text style={{ color: t.textMuted, fontSize: 15, fontWeight: "600" }}>Rezepte</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          aria-label="Einstellungen"
          onPress={() => router.push("/einstellungen")}
          hitSlop={8}
          style={{ padding: space.sm }}
        >
          <Text style={{ color: t.textMuted, fontSize: 22 }}>⚙</Text>
        </Pressable>
      </View>

      <Button
        title={activeTrip ? `Einkauf fortsetzen${activeStore ? ` (${activeStore.name})` : ""}` : "Einkaufen"}
        onPress={() => router.push("/einkaufen")}
      />
      {outbox.length > 0 ? (
        <Body muted>
          {outbox.length} {outbox.length === 1 ? "Änderung wartet" : "Änderungen warten"} auf Verbindung.
        </Body>
      ) : null}

      <AddBar
        products={products.data ?? []}
        onAdd={(text) => add.mutate(text)}
        onPhoto={() => router.push("/foto")}
      />
      <ErrorBanner message={errorMessage} />

      {list.isPending ? (
        <Body muted>Lade Liste …</Body>
      ) : items.length === 0 ? (
        <View style={{ paddingVertical: space.xl, gap: space.sm }}>
          <Body muted>Die Liste ist leer.</Body>
          <Body muted>
            Tipp: Schreib einfach drauflos, auch mit Menge („2 Zwiebeln“, „500 g Hack“). Die App
            sortiert in Kategorien und fasst Doppeltes zusammen.
          </Body>
        </View>
      ) : null}

      {open.map((group) => (
        <View key={group.id}>
          <Text style={[styles.groupTitle, { color: t.accent }]}>{group.name}</Text>
          {group.items.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              onToggle={() => toggle(item, true)}
              onEdit={() => setEditing(item)}
            />
          ))}
        </View>
      ))}

      {done.length > 0 ? (
        <View style={{ gap: space.xs }}>
          <Pressable accessibilityRole="button" onPress={() => setShowDone((v) => !v)}>
            <Text style={[styles.groupTitle, { color: t.textMuted }]}>
              {showDone ? "▾" : "▸"} Erledigt ({done.length})
            </Text>
          </Pressable>
          {showDone
            ? done.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  onToggle={() => toggle(item, false)}
                  onEdit={() => setEditing(item)}
                />
              ))
            : null}
          <Button
            title="Erledigte entfernen"
            variant="link"
            onPress={() => enqueue({ kind: "clear" })}
          />
        </View>
      ) : null}

      <EditItemSheet
        item={editing}
        onClose={() => setEditing(null)}
        onSave={(changes) => editing && update.mutate({ id: editing.id, update: changes })}
        onDelete={() => editing && remove.mutate(editing.id)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingTop: space.sm },
  badge: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  groupTitle: {
    fontSize: 13,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: space.md,
    marginBottom: space.xs,
  },
});
