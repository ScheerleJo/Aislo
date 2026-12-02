import { CHAINS, type ChainId } from "@aislo/shared";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ApiError } from "../../lib/api";
import { useCreateStore, useStores } from "../../lib/stores";
import { BackLink } from "../../ui/BackLink";
import { Body, Button, ErrorBanner, Field, Screen, Title } from "../../ui/components";
import { space, useTheme } from "../../ui/theme";

export default function NewStoreScreen() {
  const t = useTheme();
  const stores = useStores();
  const create = useCreateStore();
  const [chain, setChain] = useState<ChainId>("rewe");
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState<string | null>(null);

  const chip = (active: boolean) => [styles.chip, { borderColor: active ? t.accent : t.border }, active && { backgroundColor: t.accentSoft }];
  const sameChain = stores.data?.filter((s) => s.chain === chain) ?? [];

  const submit = () =>
    create.mutate(
      { name: name.trim() || (CHAINS.find((c) => c.id === chain)?.name ?? "Laden"), chain, ...(copyFrom ? { copyFrom } : {}) },
      { onSuccess: (store) => router.replace(`/filialen/${store.id}`) },
    );

  return (
    <Screen>
      <BackLink title="Zurück" fallback="/filialen" />
      <Title>Neue Filiale</Title>
      <Text style={{ color: t.textMuted, fontSize: 14, fontWeight: "500" }}>Kette</Text>
      <View style={styles.chips}>
        {CHAINS.map((c) => (
          <Pressable
            key={c.id}
            accessibilityRole="radio"
            aria-checked={chain === c.id}
            onPress={() => {
              setChain(c.id);
              setCopyFrom(null);
            }}
            style={chip(chain === c.id)}
          >
            <Text style={{ color: t.text, fontWeight: chain === c.id ? "600" : "400" }}>{c.name}</Text>
          </Pressable>
        ))}
      </View>
      <Field
        label="Name der Filiale"
        value={name}
        onChangeText={setName}
        placeholder={`z. B. ${CHAINS.find((c) => c.id === chain)?.name} Hauptstraße`}
        onSubmitEditing={submit}
      />
      {sameChain.length > 0 ? (
        <View style={{ gap: space.xs }}>
          <Text style={{ color: t.textMuted, fontSize: 14, fontWeight: "500" }}>Reihenfolge übernehmen von</Text>
          <View style={styles.chips}>
            <Pressable accessibilityRole="radio" aria-checked={!copyFrom} onPress={() => setCopyFrom(null)} style={chip(!copyFrom)}>
              <Text style={{ color: t.text }}>Vorlage der Kette</Text>
            </Pressable>
            {sameChain.map((s) => (
              <Pressable key={s.id} accessibilityRole="radio" aria-checked={copyFrom === s.id} onPress={() => setCopyFrom(s.id)} style={chip(copyFrom === s.id)}>
                <Text style={{ color: t.text }}>{s.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : (
        <Body muted>Die Reihenfolge startet mit einer Vorlage für die Kette. Danach passt du sie an.</Body>
      )}
      <ErrorBanner message={create.error instanceof ApiError ? create.error.message : null} />
      <Button title="Anlegen" onPress={submit} loading={create.isPending} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
});
