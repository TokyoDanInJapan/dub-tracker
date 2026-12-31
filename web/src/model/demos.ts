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
  { key: "glass-meridian", name: "Glass Meridian", description: "172 BPM in B minor, with half-time drums. A low, worn mallet tune in a long echo, over strings, a French horn and three tuned toms." },
  { key: "last-platform", name: "Last Platform", description: "118 BPM in C# minor. A station at three in the morning: a slow synth arpeggio and a plain, uneasy lead on failing tape." },
  { key: "cold-relay", name: "Cold Relay", description: "174 BPM in F minor. Three tuned toms carry a slow ritual in half time, with a deep sub under a beating drone that never stops." },
  { key: "long-exposure", name: "Long Exposure", description: "174 BPM in B flat minor. A dark synth repeats three notes in half time, then a long wait opens into a two-step." },
  { key: "iron-tide", name: "Iron Tide", description: "132 BPM in E phrygian. Struck iron in fives and sevens and an acid line in threes, against a straight kick and a drone that rises like a tide." },
  { key: "far-carrier", name: "Far Carrier", description: "128 BPM in A phrygian. An acid line never stops changing, over toms in three and a hand drum in five." },
  { key: "copper-rain", name: "Copper Rain", description: "120 BPM in D minor. Slow dub: a synth loop in five against four, long chords that cross from side to side, and a lonely lead." },
  { key: "north-signal", name: "North Signal", description: "126 BPM in F sharp minor. A narrow resonance walks in seven over one low, held voice, with a line in five and toms in three." },
  { key: "paper-moons", name: "Paper Moons", description: "128 BPM in B flat minor. A chord comes apart into a murky sequence in threes and fives, which loses its notes and finds them again." },
  { key: "eleven-skins", name: "Eleven Skins", description: "138 BPM on F, sinking to E. Tuned drums turn in a cycle of 11 steps over a straight kick, and a second drum falls further behind them each time the two meet." },
];

export const demoByKey = (key: string): Demo | undefined => DEMOS.find((d) => d.key === key);
/** The demo's set, from the root of the site. */
export const demoFile = (key: string) => `demos/${key}.dubtracker.zip`;
