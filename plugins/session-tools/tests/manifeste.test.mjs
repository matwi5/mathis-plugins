// Le manifeste du plugin : il ne déclare aucune option (le modèle des boutons Réécrire et Effort auto est
// fixé dans le mod). Le moteur des tests n'importe pas un `.json`, d'où ce fichier à part.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("le manifeste ne déclare plus d'option", () => {
  const manifest = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8"));
  assert.equal(manifest.name, "session-tools");
  assert.equal(manifest.userConfig, undefined);
});
