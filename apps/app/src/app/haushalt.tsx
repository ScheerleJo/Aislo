import { Redirect, router } from "expo-router";
import { useState } from "react";
import { api, ApiError } from "../lib/api";
import { useMe, useSessionMutation } from "../lib/session";
import { Body, Button, Card, ErrorBanner, Field, Loading, Screen, Title } from "../ui/components";

export default function HouseholdSetupScreen() {
  const me = useMe();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const create = useSessionMutation(api.createHousehold);
  const join = useSessionMutation(api.joinHousehold);

  if (me.isPending) return <Loading />;
  if (me.data === null) return <Redirect href="/login" />;
  if (me.data?.household) return <Redirect href="/" />;

  const done = { onSuccess: () => router.replace("/") };
  const createErr = create.error instanceof ApiError ? create.error : null;
  const joinErr = join.error instanceof ApiError ? join.error : null;

  return (
    <Screen centered>
      <Title>Euer Haushalt</Title>
      <Body muted>
        Alles in Aislo gehört zu einem Haushalt. Die erste Person legt ihn an, alle anderen treten
        mit dem Einladungscode bei.
      </Body>

      <Card>
        <Body>Neuen Haushalt anlegen</Body>
        <Field
          label="Name"
          placeholder="z. B. Familie Muster"
          value={name}
          onChangeText={setName}
          onSubmitEditing={() => create.mutate(name, done)}
          error={createErr?.fields.name}
        />
        <ErrorBanner message={createErr && !createErr.fields.name ? createErr.message : null} />
        <Button title="Anlegen" onPress={() => create.mutate(name, done)} loading={create.isPending} />
      </Card>

      <Card>
        <Body>Mit Einladungscode beitreten</Body>
        <Field
          label="Einladungscode"
          placeholder="ABCD-EFGH"
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          autoCorrect={false}
          onSubmitEditing={() => join.mutate(code, done)}
          error={joinErr?.fields.inviteCode}
        />
        <ErrorBanner message={joinErr && !joinErr.fields.inviteCode ? joinErr.message : null} />
        <Button
          title="Beitreten"
          variant="secondary"
          onPress={() => join.mutate(code, done)}
          loading={join.isPending}
        />
      </Card>
    </Screen>
  );
}
