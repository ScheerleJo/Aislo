import { formatQuantity, type ListItemDto } from "@aislo/shared";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { space, useTheme } from "../ui/theme";

export function ItemRow({
  item,
  onToggle,
  onEdit,
}: {
  item: ListItemDto;
  onToggle: () => void;
  onEdit: () => void;
}) {
  const t = useTheme();
  const amount = formatQuantity(item.quantity, item.unit);
  const pending = item.id.startsWith("pending-");
  return (
    <View style={[styles.row, { borderColor: t.border }, pending && { opacity: 0.6 }]}>
      <Pressable
        accessibilityRole="checkbox"
        aria-checked={item.checked}
        aria-label={`${item.name} ${item.checked ? "nicht mehr abhaken" : "abhaken"}`}
        onPress={onToggle}
        onLongPress={onEdit}
        disabled={pending}
        style={styles.main}
      >
        <View
          style={[
            styles.box,
            { borderColor: item.checked ? t.accent : t.textMuted },
            item.checked && { backgroundColor: t.accent },
          ]}
        >
          {item.checked ? <Text style={{ color: t.accentText, fontWeight: "700" }}>✓</Text> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Text
            style={[
              styles.text,
              { color: item.checked ? t.textMuted : t.text },
              item.checked && styles.done,
            ]}
          >
            {amount ? <Text style={{ fontWeight: "600" }}>{amount} </Text> : null}
            {item.name}
          </Text>
          {item.note || item.sources.length > 0 ? (
            <Text style={{ color: t.textMuted, fontSize: 14 }} numberOfLines={2}>
              {[item.note, item.sources.length > 0 ? `für ${item.sources.map((s) => s.title).join(", ")}` : null]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        aria-label={`${item.name} bearbeiten`}
        onPress={onEdit}
        disabled={pending}
        hitSlop={8}
        style={styles.edit}
      >
        <Text style={{ color: t.textMuted, fontSize: 20 }}>⋯</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 12 },
  box: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  text: { fontSize: 17, lineHeight: 23 },
  done: { textDecorationLine: "line-through" },
  edit: { paddingHorizontal: space.sm, paddingVertical: 12 },
});
