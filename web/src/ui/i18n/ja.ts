// The Japanese dictionary. It is split by area so that each part can be edited on its own.
import { JA_APP } from "./ja-app.ts";
import { JA_MISC } from "./ja-misc.ts";
import { JA_PANELS } from "./ja-panels.ts";
import { JA_UI } from "./ja-ui.ts";

export const JA: Record<string, string> = { ...JA_MISC, ...JA_APP, ...JA_PANELS, ...JA_UI };
