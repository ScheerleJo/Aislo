import { router, type Href } from "expo-router";
import { Button } from "./components";

/** Zurück, oder zur angegebenen Seite, wenn es keinen Verlauf gibt (direkt geöffneter Link). */
export function BackLink({ title, fallback }: { title: string; fallback: Href }) {
  return (
    <Button
      title={`‹ ${title}`}
      variant="link"
      onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
    />
  );
}
