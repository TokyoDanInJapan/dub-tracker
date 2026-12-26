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
  { key: "iron-tide", name: "Iron Tide", description: "128 BPM in E minor. Struck iron plates, a gong and a prepared string, whose ringing is the harmony and grows into one long chord." },
  { key: "far-carrier", name: "Far Carrier", description: "136 BPM in A phrygian. One open note moves a 16th later every 16 bars against a kick that never moves." },
  { key: "copper-rain", name: "Copper Rain", description: "126 BPM in D minor. A thumb piano riff in five against four grows from dry drops to a downpour, and back." },
  { key: "north-signal", name: "North Signal", description: "131 BPM in F sharp minor. A narrow resonance walks over the overtones of one low, held voice, with bowed glass and slow pads." },
  { key: "paper-moons", name: "Paper Moons", description: "130 BPM in B flat minor. Wide chords lose their notes one by one, plucked away by a harp with paper between its strings." },
];

export const demoByKey = (key: string): Demo | undefined => DEMOS.find((d) => d.key === key);
/** The demo's set, from the root of the site. */
export const demoFile = (key: string) => `demos/${key}.dubtracker.zip`;
