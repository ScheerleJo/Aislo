import { guessCategory, isPantryItem, parseIngredient, type OcrKind, type OcrResultDto } from "@aislo/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ServingsStepper } from "../features/IngredientPicker";
import { api, ApiError, assetUrl } from "../lib/api";
import { listKey, productsKey } from "../lib/list";
import { recipesKey, useCreateRecipe } from "../lib/recipes";
import { uuid } from "../lib/uuid";
import { BackLink } from "../ui/BackLink";
import { Body, Button, Card, ErrorBanner, Field, Screen, Title } from "../ui/components";
import { radius, space, useTheme } from "../ui/theme";

interface Row {
  key: string;
  text: string;
  uncertain: boolean;
  checked: boolean;
}

/** Vorräte (Salz, Öl …) sind bei Rezepten zunächst abgewählt, bei Einkaufszetteln nie. */
function defaultChecked(text: string, kind: OcrKind): boolean {
  if (kind === "list") return true;
  const p = parseIngredient(text);
  return !isPantryItem(p.name, p.unit, guessCategory(p.name, p.unit));
}

async function toFormData(asset: ImagePicker.ImagePickerAsset): Promise<FormData> {
  const form = new FormData();
  const name = asset.fileName ?? "foto.jpg";
  const type = asset.mimeType ?? "image/jpeg";
  if (Platform.OS === "web") {
    // Im Browser liefert der Picker eine File; sonst die Daten-URL in einen Blob wandeln.
    const blob = asset.file ?? (await (await fetch(asset.uri)).blob());
    form.append("image", blob, name);
  } else {
    form.append("image", { uri: asset.uri, name, type } as unknown as Blob);
  }
  return form;
}

export default function PhotoScreen() {
  const t = useTheme();
  const client = useQueryClient();
  const [result, setResult] = useState<OcrResultDto | null>(null);
  const [kind, setKind] = useState<OcrKind>("list");
  const [rows, setRows] = useState<Row[]>([]);
  const [title, setTitle] = useState("");
  const [servings, setServings] = useState(4);
  const [save, setSave] = useState(true);
  const [showText, setShowText] = useState(false);

  const upload = useMutation({
    mutationFn: async (asset: ImagePicker.ImagePickerAsset) => api.uploadImage(await toFormData(asset)),
    onSuccess: (r) => {
      setResult(r);
      setKind(r.analysis.kind);
      setTitle(r.analysis.title ?? "");
      setServings(r.analysis.servings ?? 4);
      setRows(
        r.analysis.lines.map((l) => ({
          key: uuid(),
          text: l.text,
          uncertain: l.uncertain,
          checked: defaultChecked(l.text, r.analysis.kind),
        })),
      );
    },
  });
  const addItems = useMutation({
    mutationFn: (texts: string[]) => api.addItems(texts),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: listKey });
      void client.invalidateQueries({ queryKey: productsKey });
      router.dismissTo("/");
    },
  });
  const create = useCreateRecipe();

  const pick = async (camera: boolean) => {
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.9 };
    const picked = camera
      ? await ImagePicker.launchCameraAsync(options).catch(() => ImagePicker.launchImageLibraryAsync(options))
      : await ImagePicker.launchImageLibraryAsync(options);
    if (picked.canceled || !picked.assets[0]) return;
    setResult(null);
    upload.mutate(picked.assets[0]);
  };

  const switchKind = (k: OcrKind) => {
    setKind(k);
    setRows((prev) => prev.map((r) => ({ ...r, checked: defaultChecked(r.text, k) })));
  };
  const update = (key: string, change: Partial<Row>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...change } : r)));

  const filled = rows.filter((r) => r.text.trim());
  const chosen = filled.filter((r) => r.checked);

  const submitRecipe = (toList: boolean) => {
    if (!result) return;
    create.mutate(
      {
        title: title.trim() || "Rezept vom Foto",
        servings,
        ingredients: filled.map((r) => r.text.trim()),
        uploadId: result.uploadId,
        saved: toList ? save : true,
        addToList: toList
          ? { servings, positions: filled.flatMap((r, i) => (r.checked ? [i] : [])) }
          : undefined,
      },
      {
        onSuccess: ({ recipe }) => {
          void client.invalidateQueries({ queryKey: recipesKey });
          if (toList) router.dismissTo("/");
          else router.replace(`/rezepte/${recipe.id}`);
        },
      },
    );
  };

  const error = [upload.error, addItems.error, create.error].find(Boolean);

  return (
    <Screen>
      <BackLink title="Zurück" fallback="/" />
      <Title>Text aus Foto</Title>
      <Body muted>Rezept aus dem Kochbuch, Screenshot oder Einkaufszettel fotografieren.</Body>
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Button title="Foto aufnehmen" onPress={() => pick(true)} disabled={upload.isPending} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Bild auswählen" variant="secondary" onPress={() => pick(false)} disabled={upload.isPending} />
        </View>
      </View>
      <ErrorBanner message={error instanceof ApiError ? error.message : null} />

      {upload.isPending ? (
        <View style={{ alignItems: "center", gap: space.sm, paddingVertical: space.lg }}>
          <ActivityIndicator color={t.accent} size="large" />
          <Body muted>Text wird erkannt …</Body>
        </View>
      ) : null}

      {result ? (
        <Card>
          <Image source={{ uri: assetUrl(result.imageUrl)! }} style={styles.photo} resizeMode="contain" />
          <View style={[styles.tabs, { borderColor: t.border }]}>
            {(["recipe", "list"] as const).map((k) => (
              <Pressable
                key={k}
                accessibilityRole="tab"
                aria-selected={kind === k}
                onPress={() => switchKind(k)}
                style={[styles.tab, kind === k && { backgroundColor: t.accentSoft }]}
              >
                <Text style={{ color: t.text, fontWeight: kind === k ? "700" : "400" }}>
                  {k === "recipe" ? "Rezept" : "Einkaufszettel"}
                </Text>
              </Pressable>
            ))}
          </View>

          {filled.length === 0 ? (
            <Body muted>Es wurde kein Text erkannt. Ein schärferes, gerade aufgenommenes Foto hilft.</Body>
          ) : null}

          {kind === "recipe" ? (
            <>
              <Field label="Titel" value={title} onChangeText={setTitle} placeholder="Titel des Rezepts" />
              <Text style={{ color: t.textMuted, fontSize: 14, fontWeight: "500" }}>Das Rezept ist für</Text>
              <ServingsStepper value={servings} onChange={setServings} base={null} />
            </>
          ) : null}

          <Body muted>
            {kind === "recipe" ? "Zutaten" : "Einträge"} prüfen – du kannst jede Zeile ändern.
            {rows.some((r) => r.uncertain) ? " Gelb markierte Zeilen waren schwer zu lesen." : ""}
          </Body>
          {rows.map((row) => (
            <View
              key={row.key}
              style={[
                styles.row,
                { borderColor: row.uncertain ? "#d4a017" : t.border, backgroundColor: row.uncertain ? "#fff8e1" : t.surface },
              ]}
            >
              <Pressable
                accessibilityRole="checkbox"
                aria-checked={row.checked}
                aria-label={`${row.text} übernehmen`}
                onPress={() => update(row.key, { checked: !row.checked })}
                hitSlop={6}
                style={[styles.box, { borderColor: row.checked ? t.accent : t.textMuted }, row.checked && { backgroundColor: t.accent }]}
              >
                {row.checked ? <Text style={{ color: t.accentText, fontWeight: "700", fontSize: 13 }}>✓</Text> : null}
              </Pressable>
              <TextInput
                value={row.text}
                onChangeText={(text) => update(row.key, { text, uncertain: false })}
                aria-label="Erkannte Zeile"
                style={[styles.input, { color: row.uncertain ? "#1c1c1e" : t.text }]}
              />
              <Pressable
                accessibilityRole="button"
                aria-label={`${row.text} entfernen`}
                onPress={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                hitSlop={6}
              >
                <Text style={{ color: t.textMuted, fontSize: 18, paddingHorizontal: 4 }}>✕</Text>
              </Pressable>
            </View>
          ))}
          <Button
            title="+ Zeile hinzufügen"
            variant="link"
            onPress={() => setRows((prev) => [...prev, { key: uuid(), text: "", uncertain: false, checked: true }])}
          />

          {kind === "recipe" ? (
            <>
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
                title={`${chosen.length} ${chosen.length === 1 ? "Zutat" : "Zutaten"} auf die Liste`}
                onPress={() => submitRecipe(true)}
                loading={create.isPending}
                disabled={chosen.length === 0}
              />
              <Button title="Nur speichern" variant="secondary" onPress={() => submitRecipe(false)} disabled={filled.length === 0 || create.isPending} />
            </>
          ) : (
            <Button
              title={`${chosen.length} ${chosen.length === 1 ? "Eintrag" : "Einträge"} auf die Liste`}
              onPress={() => addItems.mutate(chosen.map((r) => r.text.trim()))}
              loading={addItems.isPending}
              disabled={chosen.length === 0}
            />
          )}

          <Button
            title={showText ? "Erkannten Text ausblenden" : "Erkannten Text anzeigen"}
            variant="link"
            onPress={() => setShowText((v) => !v)}
          />
          {showText ? (
            <Text selectable style={{ color: t.textMuted, fontSize: 13, fontFamily: Platform.OS === "web" ? "monospace" : undefined }}>
              {result.text || "(kein Text)"}
            </Text>
          ) : null}
          <Body muted>
            {result.engine === "claude" ? "Mit KI erkannt." : "Auf eurem Server erkannt (Tesseract)."}
          </Body>
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: { width: "100%", height: 220, borderRadius: radius - 4 },
  tabs: { flexDirection: "row", borderWidth: 1, borderRadius: radius, overflow: "hidden" },
  tab: { flex: 1, alignItems: "center", paddingVertical: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, borderWidth: 1, borderRadius: radius - 4, paddingHorizontal: space.sm },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  input: { flex: 1, fontSize: 16, paddingVertical: 10 },
});
