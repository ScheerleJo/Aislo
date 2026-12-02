import { CATEGORIES, formatQuantity, type CategoryId, type ListItemDto } from "@aislo/shared";
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button, Field } from "../ui/components";
import { radius, space, useTheme } from "../ui/theme";

function itemText(item: ListItemDto): string {
  const amount = formatQuantity(item.quantity, item.unit);
  return amount ? `${amount} ${item.name}` : item.name;
}

export function EditItemSheet({
  item,
  onClose,
  onSave,
  onDelete,
}: {
  item: ListItemDto | null;
  onClose: () => void;
  onSave: (update: { text?: string; note?: string | null; categoryId?: CategoryId }) => void;
  onDelete: () => void;
}) {
  const t = useTheme();
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [category, setCategory] = useState<CategoryId>("sonstiges");

  useEffect(() => {
    if (!item) return;
    setText(itemText(item));
    setNote(item.note ?? "");
    setCategory(item.categoryId);
  }, [item]);

  if (!item) return null;

  const save = () => {
    const update: { text?: string; note?: string | null; categoryId?: CategoryId } = {};
    if (text.trim() && text.trim() !== itemText(item)) update.text = text.trim();
    if ((note.trim() || null) !== item.note) update.note = note.trim() || null;
    if (category !== item.categoryId) update.categoryId = category;
    if (Object.keys(update).length > 0) onSave(update);
    onClose();
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <Pressable style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={onClose} aria-label="Schließen" />
        <View style={[styles.sheet, { backgroundColor: t.background, borderColor: t.border }]}>
        <ScrollView
          style={{ flexShrink: 1 }}
          contentContainerStyle={{ gap: space.md }}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={{ color: t.text, fontSize: 20, fontWeight: "700" }}>Eintrag bearbeiten</Text>
          <Field label="Eintrag" value={text} onChangeText={setText} onSubmitEditing={save} />
          <Field label="Notiz" value={note} onChangeText={setNote} placeholder="z. B. Bio, die große Packung" />
          <View style={{ gap: space.xs }}>
            <Text style={{ color: t.textMuted, fontSize: 14, fontWeight: "500" }}>
              Kategorie (gilt künftig für alle im Haushalt)
            </Text>
            <View style={styles.chips}>
              {CATEGORIES.map((c) => {
                const active = c.id === category;
                return (
                  <Pressable
                    key={c.id}
                    accessibilityRole="radio"
                    aria-checked={active}
                    onPress={() => setCategory(c.id)}
                    style={[
                      styles.chip,
                      { borderColor: active ? t.accent : t.border },
                      active && { backgroundColor: t.accentSoft },
                    ]}
                  >
                    <Text style={{ color: t.text, fontSize: 14, fontWeight: active ? "600" : "400" }}>
                      {c.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <Button title="Speichern" onPress={save} />
          <Button
            title="Eintrag löschen"
            variant="link"
            onPress={() => {
              onDelete();
              onClose();
            }}
          />
        </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "flex-end" },
  backdrop: { backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    maxHeight: "85%",
    borderTopLeftRadius: radius * 1.5,
    borderTopRightRadius: radius * 1.5,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.md,
    paddingBottom: space.xl,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
});
