import { formatQuantity, scaleQuantity } from "@aislo/shared";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { radius, space, useTheme } from "../ui/theme";

export interface PickerIngredient {
  key: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  note: string | null;
  pantry: boolean;
}

/** Portionen-Regler mit − und +. */
export function ServingsStepper({
  value,
  onChange,
  base,
}: {
  value: number;
  onChange: (v: number) => void;
  base: number | null;
}) {
  const t = useTheme();
  const step = (delta: number) => onChange(Math.min(100, Math.max(1, value + delta)));
  const button = (label: string, delta: number, aria: string) => (
    <Pressable
      accessibilityRole="button"
      aria-label={aria}
      onPress={() => step(delta)}
      style={[styles.stepButton, { borderColor: t.border, backgroundColor: t.surface }]}
    >
      <Text style={{ color: t.accent, fontSize: 22, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.stepper}>
      {button("−", -1, "Eine Portion weniger")}
      <View style={{ alignItems: "center", minWidth: 110 }}>
        <Text style={{ color: t.text, fontSize: 20, fontWeight: "700" }} aria-live="polite">
          {value} {value === 1 ? "Portion" : "Portionen"}
        </Text>
        {base && base !== value ? (
          <Text style={{ color: t.textMuted, fontSize: 13 }}>Rezept: {base}</Text>
        ) : null}
      </View>
      {button("+", 1, "Eine Portion mehr")}
    </View>
  );
}

export function IngredientPicker({
  ingredients,
  selected,
  onToggle,
  factor,
}: {
  ingredients: PickerIngredient[];
  selected: Set<string>;
  onToggle: (key: string) => void;
  factor: number;
}) {
  const t = useTheme();
  return (
    <View>
      {ingredients.map((ing) => {
        const on = selected.has(ing.key);
        const amount = formatQuantity(scaleQuantity(ing.quantity, ing.unit, factor), ing.unit);
        return (
          <Pressable
            key={ing.key}
            accessibilityRole="checkbox"
            aria-checked={on}
            aria-label={ing.name}
            onPress={() => onToggle(ing.key)}
            style={[styles.row, { borderColor: t.border }]}
          >
            <View
              style={[
                styles.box,
                { borderColor: on ? t.accent : t.textMuted },
                on && { backgroundColor: t.accent },
              ]}
            >
              {on ? <Text style={{ color: t.accentText, fontWeight: "700", fontSize: 13 }}>✓</Text> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: on ? t.text : t.textMuted, fontSize: 16 }}>
                {amount ? <Text style={{ fontWeight: "600" }}>{amount} </Text> : null}
                {ing.name}
              </Text>
              {ing.note || ing.pantry ? (
                <Text style={{ color: t.textMuted, fontSize: 13 }}>
                  {[ing.pantry ? "meist vorrätig" : null, ing.note].filter(Boolean).join(" · ")}
                </Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.md },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: radius,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, alignItems: "center", justifyContent: "center" },
});
