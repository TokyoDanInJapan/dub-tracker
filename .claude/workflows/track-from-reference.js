export const meta = {
  name: 'track-from-reference',
  description: 'Create or refine a Dubtracker track from a reference recording: separate stems, analyse, build, compare and refine',
  whenToUse: 'The user wants a track modelled on one of their recordings (input/songs/*), or an existing track or demo made closer to its reference. Args: {reference: "input/songs/x.m4a", key: "track-key", name?: "Track Name" (for a new one), output?: "track" (default, tracks/<key>.ts written to tracks/out/<key>.dubtracker.json) | "demo" (a built-in demo), notes?: "what the user hears differently"}',
  phases: [
    { title: 'Prepare', detail: 'separate stems; tempo, downbeat, sections' },
    { title: 'Analyse', detail: 'harmony and melody, drums and bass, arrangement and balance' },
    { title: 'Build', detail: 'write or revise the track or demo' },
    { title: 'Compare', detail: 'measure the render against the reference' },
    { title: 'Refine', detail: 'fix the largest gaps, measure again' },
  ],
}

// ------------------------------------------------------------------ inputs

const A = args || {}
if (!A.reference || !A.key) throw new Error('args need {reference: "input/songs/x.m4a", key: "track-key"} (and name for a new one)')
const ref = A.reference
const key = A.key
const demo = A.output === 'demo'
const what = demo ? `the demo "${key}"` : `the track tracks/${key}.ts`
const render = demo
  ? (out) => `node tools/render.ts --demo=${key} -o ${out} --rate 44100`
  : (out) => `node tools/write-track.ts tracks/${key}.ts && node tools/render.ts tracks/out/${key}.dubtracker.json -o ${out} --rate 44100`
const CHECKS = demo
  ? "npx tsc -p web --noEmit and node --test 'web/src/**/*.test.ts' 'tools/**/*.test.ts'"
  : `npx tsc -p web --noEmit and node tools/write-track.ts tracks/${key}.ts`
const base = ref.split('/').pop().replace(/\.[^.]+$/, '')
const stems = `~/.cache/dub-techno-sep/stems/${base}`
const work = `~/.cache/dub-techno-sep/work/${key}`
const notes = A.notes ? `The user says: "${A.notes}". Give that priority.` : ''

const RULES = `Follow the track-from-reference skill: read .claude/skills/track-from-reference/SKILL.md and tools/analysis/README.md first.
Rules: run Python analysis with "python3 -I". Write scratch files only under ${work} (create it), never in the repository or /tmp.
Never edit engine/, never commit, and never add input/ to git. Report measurements with their numbers.`

// ------------------------------------------------------------------ schemas

const PREP = {
  type: 'object',
  properties: {
    bpm: { type: 'number' },
    downbeat: { type: 'number', description: 'seconds of a downbeat at a section boundary (bar 1 for the analysis)' },
    bars: { type: 'number', description: 'song length in bars' },
    sections: { type: 'array', items: { type: 'object', properties: { from: { type: 'number' }, to: { type: 'number' }, what: { type: 'string' } }, required: ['from', 'to', 'what'] } },
    key: { type: 'string' },
    stemDir: { type: 'string' },
    summary: { type: 'string' },
  },
  required: ['bpm', 'downbeat', 'bars', 'sections', 'stemDir', 'summary'],
}
const FINDINGS = {
  type: 'object',
  properties: {
    area: { type: 'string' },
    findings: { type: 'array', items: { type: 'object', properties: { part: { type: 'string' }, measured: { type: 'string' }, howToBuild: { type: 'string' } }, required: ['part', 'measured', 'howToBuild'] } },
    engineGaps: { type: 'array', items: { type: 'string' }, description: 'sounds the engine cannot make, if any' },
  },
  required: ['area', 'findings', 'engineGaps'],
}
const COMPARE = {
  type: 'object',
  properties: {
    acceptable: { type: 'boolean', description: 'true when no gap is large enough to be worth another round' },
    gaps: { type: 'array', items: { type: 'object', properties: { area: { type: 'string' }, measured: { type: 'string' }, target: { type: 'string' }, suggestion: { type: 'string' } }, required: ['area', 'measured', 'target', 'suggestion'] } },
    renderPath: { type: 'string' },
    summary: { type: 'string' },
  },
  required: ['acceptable', 'gaps', 'renderPath', 'summary'],
}

// ------------------------------------------------------------------ prepare

phase('Prepare')
const prep = await agent(`${RULES}

Prepare the reference ${ref} for analysis.
1. If ${stems}/other.f32 does not exist, run: tools/analysis/separate.sh ${ref} ${stems}
   (if the separation environment is missing, stop and say that scripts/init.sh --analysis is needed).
2. Measure the tempo (fold.py), choose a downbeat at a section boundary (down.py), and read the
   arrangement in 4-bar steps (arr.py on mix.f32), naming each section.
Return the tempo, the downbeat, the length in bars, the sections, the key and the stem folder.`,
  { label: 'prepare', schema: PREP })
if (!prep) throw new Error('preparation failed')
log(`${prep.bpm} BPM, ${prep.bars} bars, downbeat ${prep.downbeat} s, ${prep.sections.length} sections`)

const CONTEXT = `Reference ${ref}: ${prep.bpm} BPM, downbeat ${prep.downbeat} s, ${prep.bars} bars, key ${prep.key || 'unknown'}.
Stems (22.05 kHz stereo float32): ${prep.stemDir}/{mix,drums,bass,other,vocals}.f32.
Sections: ${prep.sections.map((s) => `${s.from}-${s.to} ${s.what}`).join('; ')}.
${notes}`

// ------------------------------------------------------------------ analyse

phase('Analyse')
const AREAS = [
  ['harmony and melody', 'On the other stem: the chords (repet.py stab), how and when they change (anticipations), the melody layer (repet.py melody) and whether its hits are chords or single notes, long held tones (longtones.py: pitch, length, swell, pan, semitone clashes), then each part\'s envelope, pitch movement and tone (mprobe.py, hitpeaks.py, contour.py, envfold.py).'],
  ['drums and bass', 'On the drums and bass stems: the kick (kickbright.py, contour.py on 35-90 Hz, env.py), the bass rhythm and pitch movement (grid16.py, contour.py on 45-130 Hz), and the snare, hats and percussion (grid16.py, env.py).'],
  ['arrangement and balance', 'On the mix: the sections and what enters or leaves in each (arr.py, structure.py, bandfold.py), the level of each part over time (bandlvl.py), the stereo width per band, the delay and reverb character, and the overall balance (third-octave levels and power shares).'],
]
const analyses = (await parallel(AREAS.map(([area, how]) => () => agent(`${RULES}

${CONTEXT}

Analyse the ${area} of this reference for building a Dubtracker track. ${how}
For each part, say what you measured (with numbers) and how to build it with the engine's instruments, chord types, pitch envelopes, slides, rim body, synced LFOs and delay taps (see spec/contract.json). List anything the engine cannot do.`,
  { label: `analyse ${area}`, phase: 'Analyse', schema: FINDINGS })))).filter(Boolean)
const FINDINGS_TEXT = analyses.map((a) => `## ${a.area}\n` + a.findings.map((f) => `- ${f.part}: ${f.measured}. Build: ${f.howToBuild}`).join('\n')
  + (a.engineGaps.length ? `\nEngine gaps: ${a.engineGaps.join('; ')}` : '')).join('\n\n')

// ------------------------------------------------------------------ build

phase('Build')
const exists = !A.name
const task = exists
  ? `Revise ${what} so it follows these findings more closely. Keep what already matches.`
  : demo
    ? `Write a new demo "${A.name}" with key "${key}" as tracks/${key}.ts exporting make(): Song, following tracks/cold-relay.ts. Register it in web/src/model/demos.ts, with a Japanese description in web/src/ui/i18n/ja-panels.ts, and build its set with node tools/build-demos.ts ${key}.`
    : `Write a new track "${A.name}" as tracks/${key}.ts exporting make(): Song, following the shape of tracks/cold-relay.ts (imports from ../web/src/...). Do not register it as a demo.`
await agent(`${RULES}

${CONTEXT}

${task}

Findings:
${FINDINGS_TEXT}

Then run ${CHECKS}, and fix any failure.`,
  { label: 'build', phase: 'Build' })

// ------------------------------------------------------------------ compare and refine

const comparePrompt = (round) => `${RULES}

${CONTEXT}

Compare ${what} with the reference (round ${round}). Render it (${render(`${work}/render-${round}.wav`)}), and separate the render with tools/analysis/separate.sh into ${work}/stems-${round}.
Measure as in step 6 of the skill: the balance (cmp2.py over the main section), the harmony bar by bar (repet.py on both other stems), each sound (env.py, contour.py, mprobe.py, kickbright.py on matching stems) and the level over time (bandlvl.py).
List the gaps that matter most, largest first, each with the measured value, the target and a concrete change. Set acceptable when none is worth another round.`

phase('Compare')
let report = await agent(comparePrompt(1), { label: 'compare 1', phase: 'Compare', schema: COMPARE })

for (let round = 2; round <= 3 && report && !report.acceptable; round++) {
  phase('Refine')
  log(`round ${round}: ${report.gaps.length} gaps, largest: ${report.gaps[0] ? report.gaps[0].area : 'none'}`)
  await agent(`${RULES}

${CONTEXT}

Revise ${what} to close these measured gaps, largest first. Change one thing at a time where you can, and revert anything that measures worse:
${report.gaps.map((g) => `- ${g.area}: measured ${g.measured}, target ${g.target}. Suggestion: ${g.suggestion}`).join('\n')}

Then run ${CHECKS}, and fix any failure.`,
    { label: `refine ${round}`, phase: 'Refine' })
  report = await agent(comparePrompt(round), { label: `compare ${round}`, phase: 'Refine', schema: COMPARE })
}

return {
  reference: ref,
  output: demo ? `demo ${key}` : `tracks/${key}.ts, written to tracks/out/${key}.dubtracker.json`,
  tempo: prep.bpm,
  sections: prep.sections,
  engineGaps: analyses.flatMap((a) => a.engineGaps),
  final: report,
}
