import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { radius, space, useTheme } from "./theme";

export function Screen({ children, centered = false }: { children: ReactNode; centered?: boolean }) {
  const t = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.background }}>
      <ScrollView
        contentContainerStyle={[styles.screen, centered && styles.centered]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.column}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

export function Title({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={[styles.title, { color: t.text }]}>{children}</Text>;
}

export function Body({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  const t = useTheme();
  return <Text style={[styles.body, { color: muted ? t.textMuted : t.text }]}>{children}</Text>;
}

export function Card({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      {children}
    </View>
  );
}

export function Field({
  label,
  error,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: t.textMuted }]}>{label}</Text>
      <TextInput
        placeholderTextColor={t.textMuted}
        {...props}
        aria-label={label}
        style={[
          styles.input,
          { color: t.text, backgroundColor: t.surface, borderColor: error ? t.danger : t.border },
        ]}
      />
      {error ? <Text style={[styles.error, { color: t.danger }]}>{error}</Text> : null}
    </View>
  );
}

export function Button({
  title,
  onPress,
  loading = false,
  variant = "primary",
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  variant?: "primary" | "secondary" | "link";
  disabled?: boolean;
}) {
  const t = useTheme();
  const primary = variant === "primary";
  const link = variant === "link";
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={loading || disabled}
      style={({ pressed }) => [
        link ? styles.link : styles.button,
        !link && {
          backgroundColor: primary ? t.accent : "transparent",
          borderColor: primary ? t.accent : t.border,
        },
        (pressed || disabled) && { opacity: 0.7 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={primary ? t.accentText : t.accent} />
      ) : (
        <Text
          style={[
            styles.buttonText,
            { color: primary ? t.accentText : t.accent },
            link && { fontWeight: "500" },
          ]}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

export function ErrorBanner({ message }: { message?: string | null }) {
  const t = useTheme();
  if (!message) return null;
  return (
    <View accessibilityRole="alert" style={[styles.banner, { borderColor: t.danger }]}>
      <Text style={{ color: t.danger, fontSize: 15 }}>{message}</Text>
    </View>
  );
}

export function Loading() {
  const t = useTheme();
  return (
    <View style={[styles.centered, { flex: 1, backgroundColor: t.background }]}>
      <ActivityIndicator color={t.accent} size="large" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, padding: space.md, alignItems: "center" },
  centered: { justifyContent: "center", alignItems: "center" },
  column: { width: "100%", maxWidth: 480, gap: space.md },
  title: { fontSize: 28, fontWeight: "700" },
  body: { fontSize: 16, lineHeight: 22 },
  card: { borderWidth: 1, borderRadius: radius, padding: space.md, gap: space.sm },
  field: { gap: space.xs },
  label: { fontSize: 14, fontWeight: "500" },
  input: { borderWidth: 1, borderRadius: radius, paddingHorizontal: space.md, paddingVertical: 12, fontSize: 17 },
  error: { fontSize: 14 },
  button: { borderWidth: 1, borderRadius: radius, paddingVertical: 14, alignItems: "center", minHeight: 50, justifyContent: "center" },
  link: { paddingVertical: space.sm, alignItems: "center" },
  buttonText: { fontSize: 17, fontWeight: "600" },
  banner: { borderWidth: 1, borderRadius: radius, padding: space.md },
});
