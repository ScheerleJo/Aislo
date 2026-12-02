import { Link, Redirect, router } from "expo-router";
import { useState } from "react";
import { api, ApiError } from "../lib/api";
import { useMe, useSessionMutation } from "../lib/session";
import { Body, Button, ErrorBanner, Field, Screen, Title } from "../ui/components";

export default function RegisterScreen() {
  const me = useMe();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const register = useSessionMutation(api.register);

  if (me.data) return <Redirect href="/" />;

  const submit = () =>
    register.mutate(
      { displayName, email, password },
      { onSuccess: () => router.replace("/haushalt") },
    );
  const err = register.error instanceof ApiError ? register.error : null;
  const fields = err?.fields ?? {};
  const general = err && Object.keys(fields).length === 0 ? err.message : null;

  return (
    <Screen centered>
      <Title>Account anlegen</Title>
      <Body muted>Danach legst du einen Haushalt an oder trittst einem bei.</Body>
      <ErrorBanner message={general} />
      <Field
        label="Name"
        value={displayName}
        onChangeText={setDisplayName}
        autoComplete="name"
        error={fields.displayName}
      />
      <Field
        label="E-Mail"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        inputMode="email"
        error={fields.email}
      />
      <Field
        label="Passwort (mindestens 10 Zeichen)"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        returnKeyType="go"
        onSubmitEditing={submit}
        error={fields.password}
      />
      <Button title="Registrieren" onPress={submit} loading={register.isPending} />
      <Link href="/login" replace asChild>
        <Button title="Schon registriert? Anmelden" variant="link" onPress={() => {}} />
      </Link>
    </Screen>
  );
}
