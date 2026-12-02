import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { startOutbox } from "../lib/outbox";
import { useServiceWorker } from "../lib/pwa";
import { useTheme } from "../ui/theme";

const DAY = 24 * 60 * 60 * 1000;
/** Was nach einem Neuladen sofort (auch ohne Netz) wieder da sein soll. */
const PERSISTED = new Set(["me", "list", "products", "stores", "layout"]);

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined";
  } catch {
    return false;
  }
}

export default function RootLayout() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { gcTime: 7 * DAY } } }),
  );
  const [persister] = useState(() =>
    createSyncStoragePersister({ storage: hasLocalStorage() ? localStorage : undefined, key: "aislo.cache.v1" }),
  );
  const t = useTheme();
  useEffect(() => startOutbox(queryClient), [queryClient]);
  const sw = useServiceWorker();

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: 7 * DAY,
        dehydrateOptions: {
          shouldDehydrateQuery: (q) => q.state.status === "success" && PERSISTED.has(String(q.queryKey[0])),
        },
      }}
    >
      <SafeAreaProvider>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.background } }} />
        {sw.updateAvailable ? (
          <View
            style={{
              position: "absolute",
              left: 16,
              right: 16,
              bottom: 24,
              backgroundColor: t.text,
              borderRadius: 12,
              padding: 14,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
            }}
          >
            <Text style={{ color: t.background, flex: 1, fontSize: 15 }}>Neue Version von Aislo verfügbar.</Text>
            <Pressable accessibilityRole="button" onPress={sw.applyUpdate} hitSlop={8}>
              <Text style={{ color: t.accentSoft, fontWeight: "700", fontSize: 15 }}>Aktualisieren</Text>
            </Pressable>
          </View>
        ) : null}
      </SafeAreaProvider>
    </PersistQueryClientProvider>
  );
}
