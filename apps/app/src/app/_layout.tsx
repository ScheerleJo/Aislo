import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useTheme } from "../ui/theme";

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());
  const t = useTheme();
  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider>
        <StatusBar style="auto" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: t.background },
          }}
        />
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}
