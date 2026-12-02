import { normalizeName, parseItemText, type ProductDto } from "@aislo/shared";
import { useMemo, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { radius, space, useTheme } from "../ui/theme";

/** Zahl + Einheit vom Anfang übernehmen, wenn ein Vorschlag gewählt wird ("2 kg Kar" -> "2 kg"). */
function quantityPrefix(text: string, name: string): string {
  const idx = text.toLowerCase().lastIndexOf(name.toLowerCase());
  return idx > 0 ? text.slice(0, idx).trimEnd() + " " : "";
}

export function AddBar({
  products,
  onAdd,
  onPhoto,
}: {
  products: ProductDto[];
  onAdd: (text: string) => void;
  onPhoto?: () => void;
}) {
  const t = useTheme();
  const [text, setText] = useState("");
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  const suggestions = useMemo(() => {
    const name = normalizeName(parseItemText(text).name);
    if (name.length < 2) return [];
    const starts = products.filter((p) => normalizeName(p.name).startsWith(name));
    const contains = products.filter(
      (p) => !normalizeName(p.name).startsWith(name) && normalizeName(p.name).includes(name),
    );
    return [...starts, ...contains]
      .filter((p) => normalizeName(p.name) !== name)
      .slice(0, 5);
  }, [text, products]);

  const submit = (value = text) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    onAdd(trimmed);
    setText("");
    // Fokus behalten, damit man mehrere Dinge hintereinander tippen kann.
    requestAnimationFrame(() => input.current?.focus());
  };

  const pick = (product: ProductDto) => {
    const parsedName = parseItemText(text).name;
    submit(quantityPrefix(text, parsedName) + product.name);
  };

  return (
    <View style={{ gap: space.xs }}>
      <View style={[styles.bar, { backgroundColor: t.surface, borderColor: t.accent }]}>
        <TextInput
          ref={input}
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => submit()}
          submitBehavior="submit"
          placeholder="Was fehlt? z. B. 500 g Hackfleisch"
          placeholderTextColor={t.textMuted}
          aria-label="Neuer Eintrag"
          returnKeyType="done"
          autoCorrect={false}
          style={[styles.input, { color: t.text }]}
        />
        {onPhoto ? (
          <Pressable
            accessibilityRole="button"
            aria-label="Foto"
            onPress={onPhoto}
            style={[styles.add, { backgroundColor: t.accentSoft }]}
          >
            <Text style={{ fontSize: 20 }}>📷</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          aria-label="Hinzufügen"
          onPress={() => submit()}
          style={[styles.add, { backgroundColor: t.accent }]}
        >
          <Text style={{ color: t.accentText, fontSize: 24, fontWeight: "600", lineHeight: 26 }}>+</Text>
        </Pressable>
      </View>
      {suggestions.length > 0 ? (
        <View style={styles.chips}>
          {suggestions.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              onPress={() => pick(p)}
              style={[styles.chip, { backgroundColor: t.accentSoft }]}
            >
              <Text style={{ color: t.text, fontSize: 15 }}>{p.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", borderWidth: 2, borderRadius: radius, paddingLeft: space.md },
  // Der grüne Rahmen der Leiste zeigt den Fokus schon; kein zweiter Browser-Rahmen.
  input: { flex: 1, fontSize: 17, paddingVertical: 14, outlineStyle: "none" } as object,
  add: { width: 44, height: 44, margin: 4, marginLeft: 0, borderRadius: radius - 4, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
});
