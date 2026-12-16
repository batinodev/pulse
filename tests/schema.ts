import { writeFileSync } from "node:fs";
import { z } from "zod";
import { preset } from "../electron/model";
writeFileSync(
  "profiles/schema.json",
  JSON.stringify(z.toJSONSchema(preset), null, 2) + "\n",
);

import { profile } from "../electron/core/calibration";
writeFileSync(
  "profiles/presets/schema.json",
  JSON.stringify(z.toJSONSchema(profile), null, 2) + "\n",
);
