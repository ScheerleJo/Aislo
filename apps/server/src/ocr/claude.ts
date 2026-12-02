import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { aiOcrSchema, type AiOcrResult } from "@aislo/shared";

const PROMPT = `Auf dem Foto ist entweder ein Rezept (Kochbuchseite, Screenshot, Zettel) oder ein Einkaufszettel, eventuell handschriftlich.

Gib zurück:
- kind: "recipe" für ein Rezept, "list" für einen Einkaufszettel
- title: der Rezepttitel, sonst null
- servings: Anzahl Portionen/Personen, wenn angegeben, sonst null
- lines: bei einem Rezept jede Zutat als eigene Zeile, mit Menge und Einheit genau so, wie sie dasteht (z. B. "250 g braune Tellerlinsen"); bei einem Einkaufszettel jeder Eintrag als eigene Zeile. Keine Zubereitungsschritte, keine Überschriften.
- fullText: der gesamte lesbare Text in Lesereihenfolge

Schreib nichts dazu, was nicht auf dem Bild steht. Unleserliche Wörter lässt du weg.`;

/**
 * Optionale Texterkennung mit Claude. Liest auch Handschrift und trennt
 * Zutaten von der Zubereitung zuverlässiger als die Heuristik.
 */
export async function readWithClaude(
  image: Buffer,
  { apiKey, model }: { apiKey: string; model: string },
): Promise<AiOcrResult> {
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
  const response = await client.beta.messages.parse({
    model,
    max_tokens: 4000,
    // Ablesen ist eine einfache Aufgabe: wenig Denkaufwand reicht und ist schneller.
    output_config: { effort: "low", format: betaZodOutputFormat(aiOcrSchema) },
    // Lehnt das Modell ab, springt serverseitig ein passendes anderes ein.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image.toString("base64") } },
          { type: "text", text: PROMPT },
        ],
      },
    ],
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new Error(`KI-Erkennung ohne Ergebnis (stop_reason: ${response.stop_reason})`);
  }
  return response.parsed_output;
}
