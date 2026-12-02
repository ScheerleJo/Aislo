import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { startOutbox } from "../lib/outbox";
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
      </SafeAreaProvider>
    </PersistQueryClientProvider>
  );
}
