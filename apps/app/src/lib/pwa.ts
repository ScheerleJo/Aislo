import { useEffect, useState } from "react";
import { Platform } from "react-native";

/**
 * Registriert den Service Worker (nur im fertigen Web-Build) und meldet,
 * wenn eine neue Version bereitliegt. Die neue Version übernimmt erst auf
 * Knopfdruck, damit eine offene App nicht mitten im Einkauf neu startet.
 */
export function useServiceWorker() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web" || process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    let reloading = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    void navigator.serviceWorker.register("/sw.js").then((registration) => {
      const track = (worker: ServiceWorker | null) => {
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          // Nur melden, wenn schon eine Version läuft (nicht beim allerersten Start).
          if (worker.state === "installed" && navigator.serviceWorker.controller) setWaiting(worker);
        });
      };
      if (registration.waiting && navigator.serviceWorker.controller) setWaiting(registration.waiting);
      registration.addEventListener("updatefound", () => track(registration.installing));
      // Ab und zu nach Updates schauen (z. B. wenn die App tagelang offen bleibt).
      timer = setInterval(() => void registration.update().catch(() => undefined), 60 * 60 * 1000);
    });
    return () => {
      clearInterval(timer);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return {
    updateAvailable: Boolean(waiting),
    applyUpdate: () => waiting?.postMessage("SKIP_WAITING"),
  };
}
