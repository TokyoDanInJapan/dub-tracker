// The demo songs, for the demo picker and the tools. Each is a song set (its song and its samples) in web/public/demos, which the app
// fetches when the demo is chosen. tools/build-demos.ts makes the sets from the modules in tracks/.
export interface Demo {
  /** The name of its module in tracks/ and of its set. */
  key: string;
  name: string;
  description: string;
}

export const DEMOS: readonly Demo[] = [
  { key: "slack-water", name: "Slack Water", description: "174 BPM in D minor. A dark felt piano phrase and its own reversal answer each other over a gliding sub and a live kit." },
  { key: "glass-meridian", name: "Glass Meridian", description: "172 BPM in B minor. Marimba and vibraphone chords in threes and fives, with nylon guitar, clarinet and low strings." },
  { key: "last-platform", name: "Last Platform", description: "130 BPM in C# minor. A small band late at night: worn electric piano, palmed guitar, double bass and late, swung drums." },
  { key: "cold-relay", name: "Cold Relay", description: "174 BPM in F minor. A string orchestra holds one chord over a dry kit while the bass moves under it." },
  { key: "long-exposure", name: "Long Exposure", description: "174 BPM in B flat minor. A chamber group in half time that opens into a two-step after 96 bars." },
];

export const demoByKey = (key: string): Demo | undefined => DEMOS.find((d) => d.key === key);
/** The demo's set, from the root of the site. */
export const demoFile = (key: string) => `demos/${key}.dubtracker.zip`;
