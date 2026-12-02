import { CHAINS } from "@aislo/shared";
import { router } from "expo-router";
import { Pressable, Text } from "react-native";
import { useStores } from "../../lib/stores";
import { BackLink } from "../../ui/BackLink";
import { Body, Button, Screen, Title } from "../../ui/components";
import { radius, space, useTheme } from "../../ui/theme";

export default function StoresScreen() {
  const t = useTheme();
  const stores = useStores();
  return (
    <Screen>
      <BackLink title="Zurück" fallback="/einstellungen" />
      <Title>Filialen</Title>
      <Body muted>Pro Filiale legst du fest, in welcher Reihenfolge du durch den Laden gehst.</Body>
      {stores.data?.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="link"
          onPress={() => router.push(`/filialen/${s.id}`)}
          style={{ borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, borderRadius: radius, padding: space.md }}
        >
          <Text style={{ color: t.text, fontSize: 17, fontWeight: "600" }}>{s.name}</Text>
          <Text style={{ color: t.textMuted, fontSize: 14 }}>{CHAINS.find((c) => c.id === s.chain)?.name}</Text>
        </Pressable>
      ))}
      <Button title="+ Filiale anlegen" onPress={() => router.push("/filialen/neu")} />
    </Screen>
  );
}
