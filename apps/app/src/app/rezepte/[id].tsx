import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Linking, StyleSheet, Text } from "react-native";
import { IngredientPicker, ServingsStepper, type PickerIngredient } from "../../features/IngredientPicker";
import { ApiError, assetUrl } from "../../lib/api";
import {
  useAddRecipeToList,
  useDeleteRecipe,
  useRecipe,
  useRemoveRecipeFromList,
  useUpdateRecipe,
} from "../../lib/recipes";
import { BackLink } from "../../ui/BackLink";
import { Body, Button, Card, ErrorBanner, Field, Loading, Screen } from "../../ui/components";
import { radius, useTheme } from "../../ui/theme";

export default function RecipeDetailScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useRecipe(id);
  const add = useAddRecipeToList();
  const remove = useRemoveRecipeFromList();
  const update = useUpdateRecipe();
  const del = useDeleteRecipe();
  const [servings, setServings] = useState<number | null>(null);
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [tags, setTags] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);

  useEffect(() => {
    if (recipe.data) setTags(recipe.data.tags.join(", "));
  }, [recipe.data]);

  if (recipe.isPending) return <Loading />;
  if (!recipe.data) {
    return (
      <Screen>
        <BackLink title="Rezepte" fallback="/rezepte" />
        <ErrorBanner message={recipe.error instanceof ApiError ? recipe.error.message : "Rezept nicht gefunden."} />
      </Screen>
    );
  }
  const r = recipe.data;
  const effective = servings ?? r.servings ?? 4;
  const factor = r.servings ? effective / r.servings : 1;
  const ingredients: PickerIngredient[] = r.ingredients.map((i) => ({ ...i, key: i.id }));
  const isSelected = (i: PickerIngredient) => (i.pantry ? toggled.has(i.key) : !toggled.has(i.key));
  const selected = new Set(ingredients.filter(isSelected).map((i) => i.key));

  const error = [add, remove, update, del].find((m) => m.error)?.error;

  const saveTags = () => {
    const next = tags.split(",").map((s) => s.trim()).filter(Boolean);
    if (next.join(",") !== r.tags.join(",")) update.mutate({ id: r.id, tags: next });
  };

  return (
    <Screen>
      <BackLink title="Rezepte" fallback="/rezepte" />
      {r.imageUrl ? <Image source={{ uri: assetUrl(r.imageUrl)! }} style={styles.hero} /> : null}
      <Text style={{ color: t.text, fontSize: 24, fontWeight: "700" }}>{r.title}</Text>
      {r.sourceUrl ? (
        <Button title="Rezept auf der Originalseite öffnen ↗" variant="link" onPress={() => Linking.openURL(r.sourceUrl!)} />
      ) : null}
      <ErrorBanner message={error instanceof ApiError ? error.message : null} />
      {done ? <Body>{done}</Body> : null}

      <Card>
        <ServingsStepper value={effective} onChange={setServings} base={r.servings} />
        <IngredientPicker
          ingredients={ingredients}
          selected={selected}
          factor={factor}
          onToggle={(key) =>
            setToggled((prev) => {
              const next = new Set(prev);
              if (next.has(key)) next.delete(key);
              else next.add(key);
              return next;
            })
          }
        />
        <Button
          title={`${selected.size} ${selected.size === 1 ? "Zutat" : "Zutaten"} auf die Liste`}
          disabled={selected.size === 0}
          loading={add.isPending}
          onPress={() =>
            add.mutate(
              { id: r.id, servings: r.servings ? effective : null, ingredientIds: [...selected] },
              {
                onSuccess: (res) =>
                  setDone(
                    `Auf die Liste gesetzt: ${res.added} neu${res.merged ? `, ${res.merged} mit vorhandenen Einträgen zusammengefasst` : ""}.`,
                  ),
              },
            )
          }
        />
        {r.onList ? (
          <Button
            title="Zutaten wieder von der Liste nehmen"
            variant="secondary"
            loading={remove.isPending}
            onPress={() => remove.mutate(r.id, { onSuccess: () => setDone("Die Zutaten dieses Rezepts sind wieder von der Liste.") })}
          />
        ) : null}
      </Card>

      {r.sourceText ? (
        <Card>
          <Button
            title={showSource ? "Erkannten Originaltext ausblenden" : "Erkannten Originaltext anzeigen"}
            variant="link"
            onPress={() => setShowSource((v) => !v)}
          />
          {showSource ? (
            <Text selectable style={{ color: t.textMuted, fontSize: 14, lineHeight: 20 }}>
              {r.sourceText}
            </Text>
          ) : null}
        </Card>
      ) : null}

      {r.saved ? (
        <Field
          label="Tags (mit Komma trennen)"
          value={tags}
          onChangeText={setTags}
          onBlur={saveTags}
          onSubmitEditing={saveTags}
          placeholder="z. B. schnell, vegetarisch"
        />
      ) : (
        <Button title="In der Sammlung speichern" variant="secondary" onPress={() => update.mutate({ id: r.id, saved: true })} />
      )}

      {confirmDelete ? (
        <Card>
          <Body>Rezept wirklich aus der Sammlung löschen? Einträge auf der Liste bleiben stehen.</Body>
          <Button
            title="Ja, löschen"
            loading={del.isPending}
            onPress={() => del.mutate(r.id, { onSuccess: () => router.dismissTo("/rezepte") })}
          />
          <Button title="Abbrechen" variant="link" onPress={() => setConfirmDelete(false)} />
        </Card>
      ) : (
        <Button title="Aus der Sammlung löschen" variant="link" onPress={() => setConfirmDelete(true)} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { width: "100%", aspectRatio: 16 / 9, borderRadius: radius },
});


