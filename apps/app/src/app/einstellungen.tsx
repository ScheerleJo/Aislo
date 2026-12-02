import * as Clipboard from "expo-clipboard";
import { Redirect, router } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { api, ApiError } from "../lib/api";
import { useMe, useSessionMutation } from "../lib/session";
import { Body, Button, Card, ErrorBanner, Loading, Screen, Title } from "../ui/components";
import { space, useTheme } from "../ui/theme";

export default function SettingsScreen() {
  const me = useMe();
  const t = useTheme();
  const [copied, setCopied] = useState(false);
  const logout = useSessionMutation(api.logout);
  const regenerate = useSessionMutation(api.regenerateInviteCode);

  if (me.isPending) return <Loading />;
  if (me.isError) {
    return (
      <Screen centered>
        <ErrorBanner
          message={me.error instanceof ApiError ? me.error.message : "Unbekannter Fehler."}
        />
        <Button title="Erneut versuchen" onPress={() => me.refetch()} />
      </Screen>
    );
  }
  if (me.data === null) return <Redirect href="/login" />;
  const { user, household } = me.data;
  if (!household) return <Redirect href="/haushalt" />;

  const copy = async () => {
    await Clipboard.setStringAsync(household.inviteCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Screen>
      <Button
        title="‹ Zur Liste"
        variant="link"
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      />
      <Title>Einstellungen</Title>
      <Body muted>Angemeldet als {user.displayName} ({user.email})</Body>

      <Card>
        <Body>{household.name}</Body>
        <View style={{ gap: space.xs }}>
          {household.members.map((m) => (
            <Body key={m.userId} muted>
              {m.displayName}
              {m.role === "owner" ? " (hat den Haushalt angelegt)" : ""}
            </Body>
          ))}
        </View>
        <View
          style={{
            backgroundColor: t.accentSoft,
            borderRadius: 12,
            padding: space.md,
            gap: space.xs,
            marginTop: space.sm,
          }}
        >
          <Text style={{ color: t.textMuted, fontSize: 14 }}>Einladungscode</Text>
          <Text
            selectable
            style={{ color: t.text, fontSize: 28, fontWeight: "700", letterSpacing: 2 }}
          >
            {household.inviteCode}
          </Text>
        </View>
        <Button
          title={copied ? "Kopiert" : "Code kopieren"}
          variant="secondary"
          onPress={copy}
        />
        {household.role === "owner" ? (
          <Button
            title="Neuen Code erzeugen (alter wird ungültig)"
            variant="link"
            onPress={() => regenerate.mutate(undefined)}
            loading={regenerate.isPending}
          />
        ) : null}
      </Card>

      <Button title="Filialen und Laufwege" variant="secondary" onPress={() => router.push("/filialen")} />

      <Button
        title="Abmelden"
        variant="link"
        onPress={() => logout.mutate(undefined, { onSuccess: () => router.replace("/login") })}
      />
    </Screen>
  );
}
