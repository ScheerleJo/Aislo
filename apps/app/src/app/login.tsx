import { Link, Redirect, router } from "expo-router";
import { useState } from "react";
import { api, ApiError } from "../lib/api";
import { useMe, useSessionMutation } from "../lib/session";
import { Body, Button, ErrorBanner, Field, Screen, Title } from "../ui/components";

export default function LoginScreen() {
  const me = useMe();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const login = useSessionMutation(api.login);

  if (me.data) return <Redirect href="/" />;

  const submit = () =>
    login.mutate({ email, password }, { onSuccess: () => router.replace("/") });
  const error = login.error instanceof ApiError ? login.error.message : null;

  return (
    <Screen centered>
      <Title>Aislo</Title>
      <Body muted>Melde dich an, um eure Einkaufsliste zu öffnen.</Body>
      <ErrorBanner message={error} />
      <Field
        label="E-Mail"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        inputMode="email"
        returnKeyType="next"
      />
      <Field
        label="Passwort"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Button title="Anmelden" onPress={submit} loading={login.isPending} />
      <Link href="/registrieren" replace asChild>
        <Button title="Noch kein Account? Registrieren" variant="link" onPress={() => {}} />
      </Link>
    </Screen>
  );
}
