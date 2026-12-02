import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { ApiError, assetUrl } from "../../lib/api";
import { useRecipes } from "../../lib/recipes";
import { BackLink } from "../../ui/BackLink";
import { Body, Button, ErrorBanner, Field, Screen, Title } from "../../ui/components";
import { radius, space, useTheme } from "../../ui/theme";

export default function RecipesScreen() {
  const t = useTheme();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  // Erst suchen, wenn kurz nicht getippt wird.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const recipes = useRecipes(query);

  return (
    <Screen>
      <BackLink title="Zur Liste" fallback="/" />
      <Title>Rezepte</Title>
      <Button title="+ Rezept hinzufügen" onPress={() => router.push("/rezepte/neu")} />
      <Field label="Suchen" placeholder="Titel oder Tag" value={search} onChangeText={setSearch} />
      <ErrorBanner message={recipes.error instanceof ApiError ? recipes.error.message : null} />

      {recipes.data?.length === 0 ? (
        <Body muted>
          {query
            ? `Nichts gefunden für „${query}“.`
            : "Noch keine Rezepte gespeichert. Füge einen Link von Emmi kocht einfach oder einer anderen Rezeptseite ein."}
        </Body>
      ) : null}

      {recipes.data?.map((r) => (
        <Pressable
          key={r.id}
          accessibilityRole="link"
          onPress={() => router.push(`/rezepte/${r.id}`)}
          style={({ pressed }) => [
            styles.card,
            { backgroundColor: t.surface, borderColor: t.border },
            pressed && { opacity: 0.8 },
          ]}
        >
          {r.imageUrl ? (
            <Image source={{ uri: assetUrl(r.imageUrl)! }} style={styles.image} accessibilityIgnoresInvertColors />
          ) : (
            <View style={[styles.image, { backgroundColor: t.accentSoft }]} />
          )}
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "600" }} numberOfLines={2}>
              {r.title}
            </Text>
            <Text style={{ color: t.textMuted, fontSize: 13 }}>
              {[
                r.servings ? `${r.servings} Portionen` : null,
                `${r.ingredientCount} Zutaten`,
                r.tags.length ? r.tags.join(", ") : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {r.onList ? (
              <Text style={{ color: t.accent, fontSize: 13, fontWeight: "600" }}>Auf der Liste</Text>
            ) : null}
          </View>
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", gap: space.md, alignItems: "center", borderWidth: 1, borderRadius: radius, padding: space.sm },
  image: { width: 72, height: 72, borderRadius: radius - 4 },
});
