import { categoryName, type StoreCategory } from "@aislo/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ApiError } from "../../lib/api";
import { useDeleteStore, useStores, useUpdateStore } from "../../lib/stores";
import { BackLink } from "../../ui/BackLink";
import { Body, Button, Card, ErrorBanner, Field, Loading, Screen } from "../../ui/components";
import { radius, space, useTheme } from "../../ui/theme";

export default function StoreDetailScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const stores = useStores();
  const update = useUpdateStore();
  const del = useDeleteStore();
  const store = stores.data?.find((s) => s.id === id);
  const [name, setName] = useState("");
  const [categories, setCategories] = useState<StoreCategory[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Nur beim ersten Laden übernehmen; danach ist die lokale Reihenfolge maßgeblich,
  // sonst würde ein verspätetes Neuladen die Liste kurz zurückspringen lassen.
  useEffect(() => {
    if (store) {
      setName(store.name);
      setCategories(store.categories);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store?.id]);
  useEffect(() => () => clearTimeout(saveTimer.current), []);

  if (stores.isPending) return <Loading />;
  if (!store) {
    return (
      <Screen>
        <BackLink title="Zurück" fallback="/filialen" />
        <Body muted>Diese Filiale gibt es nicht (mehr).</Body>
      </Screen>
    );
  }

  // Jede Änderung sofort speichern: im Laden will niemand einen Speichern-Knopf suchen.
  // Mehrere schnelle Klicks werden gesammelt und als eine Änderung gespeichert.
  const save = (next: StoreCategory[]) => {
    setCategories(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => update.mutate({ id: store.id, categories: next }), 500);
  };
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= categories.length) return;
    const next = [...categories];
    [next[index], next[target]] = [next[target]!, next[index]!];
    save(next);
  };
  const toggle = (index: number) =>
    save(categories.map((c, i) => (i === index ? { ...c, hidden: !c.hidden } : c)));

  const arrow = (label: string, aria: string, onPress: () => void, disabled: boolean) => (
    <Pressable
      accessibilityRole="button"
      aria-label={aria}
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      style={[styles.arrow, { borderColor: t.border, opacity: disabled ? 0.3 : 1 }]}
    >
      <Text style={{ color: t.accent, fontSize: 18, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );

  return (
    <Screen>
      <BackLink title="Zurück" fallback="/filialen" />
      <Field
        label="Name"
        value={name}
        onChangeText={setName}
        onBlur={() => name.trim() && name.trim() !== store.name && update.mutate({ id: store.id, name: name.trim() })}
      />
      <Body muted>
        Sortiere die Bereiche so, wie du durch den Laden gehst. Innerhalb der Bereiche lernt Aislo die Reihenfolge
        beim Abhaken.
      </Body>
      <ErrorBanner message={update.error instanceof ApiError ? update.error.message : null} />
      <View>
        {categories.map((c, i) => (
          <View key={c.id} style={[styles.row, { borderColor: t.border, opacity: c.hidden ? 0.55 : 1 }]}>
            <Text style={{ color: t.textMuted, width: 24, textAlign: "right" }}>{c.hidden ? "–" : i + 1}</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 16 }}>{categoryName(c.id)}</Text>
              <Pressable accessibilityRole="switch" aria-checked={!c.hidden} onPress={() => toggle(i)} hitSlop={4}>
                <Text style={{ color: t.accent, fontSize: 13 }}>{c.hidden ? "Gibt's hier nicht · einblenden" : "Gibt's hier · ausblenden"}</Text>
              </Pressable>
            </View>
            {arrow("↑", `${categoryName(c.id)} nach oben`, () => move(i, -1), i === 0)}
            {arrow("↓", `${categoryName(c.id)} nach unten`, () => move(i, 1), i === categories.length - 1)}
          </View>
        ))}
      </View>
      {confirmDelete ? (
        <Card>
          <Body>Filiale löschen? Die gelernte Reihenfolge geht verloren.</Body>
          <Button title="Ja, löschen" onPress={() => del.mutate(store.id, { onSuccess: () => router.dismissTo("/filialen") })} loading={del.isPending} />
          <Button title="Abbrechen" variant="link" onPress={() => setConfirmDelete(false)} />
        </Card>
      ) : (
        <Button title="Filiale löschen" variant="link" onPress={() => setConfirmDelete(true)} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  arrow: { width: 40, height: 40, borderWidth: 1, borderRadius: radius - 4, alignItems: "center", justifyContent: "center" },
});
