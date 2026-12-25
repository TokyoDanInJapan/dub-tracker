// Run only before engine changes, using the archived baseline's own web encoder.
import fs from 'node:fs';
import { DEMOS } from '../target/m13-base/web/src/model/demos.ts';
import { encodeSong } from '../target/m13-base/web/src/model/encode.ts';
for (const demo of DEMOS) {
 const path = `tests/fixtures/m14/v12-${demo.key}-2026-11-26.dubt`;
 fs.writeFileSync(path, Buffer.from(encodeSong(demo.make())), {flag:'wx'});
}
