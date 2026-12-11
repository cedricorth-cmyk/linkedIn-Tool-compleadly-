/** Nur für Testdaten und automatische Tests. Im Tool gibt es keine vorgebauten Nachrichtentexte. */
export const SAMPLE_CAMPAIGNS = {
  maschinenbau: {
    name: "Maschinenbau",
    weekdays: [1, 3, 5, 0],
    message1: `Hallo {{anrede}},

danke für die Vernetzung. (Beispieltext für Tests)

Viele Grüße
{{absender}}`,
    message2: `Hallo {{anrede}},

kurze Nachfrage zu meiner letzten Nachricht. (Beispieltext für Tests)

Viele Grüße
{{absender}}`,
  },
  grosshandel: {
    name: "Großhandel",
    weekdays: [2, 4, 6],
    message1: `Hallo {{anrede}},

danke für die Vernetzung. (Beispieltext für Tests)

Viele Grüße
{{absender}}`,
    message2: `Hallo {{anrede}},

noch ein Gedanke zum Thema. (Beispieltext für Tests)

Viele Grüße
{{absender}}`,
  },
} as const;
