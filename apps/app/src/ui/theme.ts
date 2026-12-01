import { useColorScheme } from "react-native";

const light = {
  background: "#f6f7f5",
  surface: "#ffffff",
  border: "#dfe3dc",
  text: "#1c211d",
  textMuted: "#5d665f",
  accent: "#2f7d4f",
  accentText: "#ffffff",
  accentSoft: "#e3f1e8",
  danger: "#b3261e",
};

const dark: typeof light = {
  background: "#121513",
  surface: "#1c201d",
  border: "#2f3530",
  text: "#eef1ee",
  textMuted: "#a3aca5",
  accent: "#5cb37f",
  accentText: "#0d1a12",
  accentSoft: "#1f3327",
  danger: "#f2b8b5",
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === "dark" ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };
export const radius = 12;
