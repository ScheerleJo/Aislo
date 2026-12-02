import {
  guessCategory,
  isPantryItem,
  parseIngredient,
  type RecipePreviewDto,
} from "@aislo/shared";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { IngredientPicker, ServingsStepper, type PickerIngredient } from "../../features/IngredientPicker";
import { ApiError } from "../../lib/api";
import { useCreateRecipe, usePreviewRecipe } from "../../lib/recipes";
import { BackLink } from "../../ui/BackLink";
import { Body, Button, Card, ErrorBanner, Field, Screen, Title } from "../../ui/components";
import { radius, space, useTheme } from "../../ui/theme";

type Mode = "link" | "hand";

interface Draft {
  title: string;
  imageUrl: string | null;
  sourceUrl: string | null;
  baseServings: number | null;
  raws: string[];
  ingredients: PickerIngredient[];
}

function fromPreview(p: RecipePreviewDto): Draft {
  return {
    title: p.title,
    imageUrl: p.imageUrl,
    sourceUrl: p.sourceUrl,
    baseServings: p.servings,
    raws: p.ingredients.map((i) => i.raw),
    ingredients: p.ingredients.map((i) => ({ ...i, key: String(i.position) })),
  };
}

/** Von Hand: dieselbe Aufbereitung wie auf dem Server, damit die Vorschau stimmt. */
function fromText(title: string, servings: number, text: string): Draft {
  const raws = text.split("\n").map((l) => l.trim()).filter(Boolean);
  return {
    title: title.trim(),
    imageUrl: null,
    sourceUrl: null,
    baseServings: servings,
    raws,
    ingredients: raws.map((raw, i) => {
      const p = parseIngredient(raw);
      const category = guessCategory(p.name, p.unit);
      return { key: String(i), ...p, pantry: isPantryItem(p.name, p.unit, category) };
    }),
  };
}

export default function NewRecipeScreen() {
  const t = useTheme();
  const [mode, setMode] = useState<Mode>("link");
  const [url, setUrl] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [manualText, setManualText] = useState("");
  const [manualServings, setManualServings] = useState(4);
  const [servings, setServings] = useState<number | null>(null);
  // Abweichungen von der Standardauswahl (Vorräte aus, alles andere an).
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [save, setSave] = useState(true);
  const preview = usePreviewRecipe();
  const create = useCreateRecipe();

  const draft = useMemo<Draft | null>(() => {
    if (mode === "link") return preview.data ? fromPreview(preview.data) : null;
    return manualText.trim() ? fromText(manualTitle, manualServings, manualText) : null;
  }, [mode, preview.data, manualTitle, manualText, manualServings]);

  const effectiveServings = servings ?? draft?.baseServings ?? 4;
  const factor = draft?.baseServings ? effectiveServings / draft.baseServings : 1;
  const isSelected = (i: PickerIngredient) => (i.pantry ? toggled.has(i.key) : !toggled.has(i.key));
  const selected = new Set(draft?.ingredients.filter(isSelected).map((i) => i.key) ?? []);

  const load = () => {
    setToggled(new Set());
    setServings(null);
    create.reset();
    preview.mutate(url.trim());
  };

  const submit = (toList: boolean) => {
    if (!draft) return;
    create.mutate(
      {
        title: draft.title || "Rezept",
        sourceUrl: draft.sourceUrl,
        imageUrl: draft.imageUrl,
        servings: draft.baseServings,
        ingredients: draft.raws,
        saved: toList ? save : true,
        addToList: toList
          ? { servings: draft.baseServings ? effectiveServings : null, positions: [...selected].map(Number) }
          : undefined,
      },
      {
        // Zurück zur bereits geöffneten Liste statt eine zweite darüberzulegen.
        onSuccess: ({ recipe }) => (toList ? router.dismissTo("/") : router.replace(`/rezepte/${recipe.id}`)),
      },
    );
  };

  const error = (preview.error ?? create.error) as unknown;
  const errorMessage =
    error instanceof ApiError ? (Object.values(error.fields)[0] ?? error.message) : null;

  return (
    <Screen>
      <BackLink title="Rezepte" fallback="/rezepte" />
      <Title>Rezept hinzufügen</Title>

      <View style={[styles.tabs, { borderColor: t.border }]}>
        <Pressable
          accessibilityRole="tab"
          aria-selected={false}
          onPress={() => router.push("/foto")}
          style={styles.tab}
        >
          <Text style={{ color: t.text }}>Foto</Text>
        </Pressable>
        {(["link", "hand"] as const).map((m) => (
          <Pressable
            key={m}
            accessibilityRole="tab"
            aria-selected={mode === m}
            onPress={() => {
              setMode(m);
              setToggled(new Set());
              setServings(null);
            }}
            style={[styles.tab, mode === m && { backgroundColor: t.accentSoft }]}
          >
            <Text style={{ color: t.text, fontWeight: mode === m ? "700" : "400" }}>
              {m === "link" ? "Per Link" : "Von Hand"}
            </Text>
          </Pressable>
        ))}
      </View>

      {mode === "link" ? (
        <>
          <Field
            label="Link zum Rezept"
            placeholder="https://emmikochteinfach.de/…"
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            inputMode="url"
            onSubmitEditing={load}
          />
          <Button title="Rezept laden" onPress={load} loading={preview.isPending} disabled={!url.trim()} />
        </>
      ) : (
        <>
          <Field label="Titel" value={manualTitle} onChangeText={setManualTitle} placeholder="z. B. Omas Linsensuppe" />
          <View style={{ gap: space.xs }}>
            <Text style={{ color: t.textMuted, fontSize: 14, fontWeight: "500" }}>Zutaten (eine pro Zeile)</Text>
            <TextInput
              multiline
              value={manualText}
              onChangeText={setManualText}
              aria-label="Zutaten"
              placeholder={"250 g Linsen\n1 Bund Suppengrün\n4 Wiener Würstchen"}
              placeholderTextColor={t.textMuted}
              style={[styles.textarea, { color: t.text, backgroundColor: t.surface, borderColor: t.border }]}
            />
          </View>
          <Text style={{ color: t.textMuted, fontSize: 14, fontWeight: "500" }}>Das Rezept ist für</Text>
          <ServingsStepper value={manualServings} onChange={setManualServings} base={null} />
        </>
      )}

      <ErrorBanner message={errorMessage} />

      {draft && mode === "link" && preview.data?.existingId ? (
        <Card>
          <Body>Dieses Rezept ist schon in eurer Sammlung.</Body>
          <Button
            title="Gespeichertes Rezept öffnen"
            variant="secondary"
            onPress={() => router.replace(`/rezepte/${preview.data!.existingId}`)}
          />
        </Card>
      ) : null}

      {draft && draft.ingredients.length > 0 ? (
        <Card>
          {draft.imageUrl ? <Image source={{ uri: draft.imageUrl }} style={styles.hero} /> : null}
          {mode === "link" ? <Text style={{ color: t.text, fontSize: 20, fontWeight: "700" }}>{draft.title}</Text> : null}
          {mode === "link" ? (
            <>
              <ServingsStepper value={effectiveServings} onChange={setServings} base={draft.baseServings} />
              {!draft.baseServings ? (
                <Body muted>Das Rezept nennt keine Portionen, die Mengen bleiben wie angegeben.</Body>
              ) : null}
            </>
          ) : null}
          <Body muted>Was soll auf die Liste? Vorräte wie Salz und Öl sind abgewählt.</Body>
          <IngredientPicker
            ingredients={draft.ingredients}
            selected={selected}
            factor={mode === "link" ? factor : 1}
            onToggle={(key) =>
              setToggled((prev) => {
                const next = new Set(prev);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                return next;
              })
            }
          />
          <Pressable
            accessibilityRole="checkbox"
            aria-checked={save}
            onPress={() => setSave((v) => !v)}
            style={{ flexDirection: "row", gap: space.sm, alignItems: "center", paddingVertical: space.sm }}
          >
            <Text style={{ color: t.accent, fontSize: 18 }}>{save ? "☑" : "☐"}</Text>
            <Text style={{ color: t.text, fontSize: 16 }}>In der Rezeptsammlung speichern</Text>
          </Pressable>
          <Button
            title={`${selected.size} ${selected.size === 1 ? "Zutat" : "Zutaten"} auf die Liste`}
            onPress={() => submit(true)}
            loading={create.isPending}
            disabled={selected.size === 0 || (mode === "hand" && !draft.title)}
          />
          <Button
            title="Nur speichern"
            variant="secondary"
            onPress={() => submit(false)}
            disabled={create.isPending || (mode === "hand" && !draft.title)}
          />
          {mode === "hand" && !draft.title ? <Body muted>Bitte noch einen Titel eingeben.</Body> : null}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", borderWidth: 1, borderRadius: radius, overflow: "hidden" },
  tab: { flex: 1, alignItems: "center", paddingVertical: 10 },
  textarea: { borderWidth: 1, borderRadius: radius, padding: space.md, minHeight: 160, fontSize: 16, textAlignVertical: "top" },
  hero: { width: "100%", aspectRatio: 16 / 9, borderRadius: radius - 4 },
});
