// Analyse un front sans bb :
//   node --experimental-strip-types scripts/inspect.ts <dossier>                 résumé + fonctionnalités
//   node --experimental-strip-types scripts/inspect.ts <dossier> <fonctionnalité|/route> [routes|tree|state|data|smells]
//   node --experimental-strip-types scripts/inspect.ts <dossier> --symbol <Nom>
//   node --experimental-strip-types scripts/inspect.ts <dossier> --smells
import { readFront } from "../reader.ts";
import { autoFeatures, buildFeatureView, buildIndex, featureToText, findSmells, smellsToText } from "../graph.ts";

const [root, target, part] = process.argv.slice(2);
if (!root) {
  console.error("usage : scripts/inspect.ts <dossier du front> [fonctionnalité|/route|--symbol Nom|--smells] [partie]");
  process.exit(1);
}
const app = await readFront(root);
const index = buildIndex(app);
const features = autoFeatures(index);
if (target === "--symbol") {
  for (const symbol of app.symbols.filter((s) => s.name === part || s.id === part)) console.log(JSON.stringify(symbol, null, 2));
} else if (target === "--smells") {
  const smells = findSmells(index);
  const counts: Record<string, number> = {};
  for (const smell of smells) counts[smell.rule] = (counts[smell.rule] ?? 0) + 1;
  console.log(counts);
  console.log(smellsToText(index, smells));
} else if (target) {
  const feature = features.find((f) => f.id === target) ?? { id: "adhoc", name: target, description: "", entries: [target], folders: [], auto: false, updatedAt: null };
  console.log(featureToText(index, buildFeatureView(index, feature), (part as never) ?? "all"));
} else {
  const kinds: Record<string, number> = {};
  for (const symbol of app.symbols) kinds[symbol.kind] = (kinds[symbol.kind] ?? 0) + 1;
  console.log(app.name, `${app.modules.length} modules`, kinds, `${JSON.stringify(app).length} octets`);
  for (const feature of features) console.log(`  ${feature.id.padEnd(20)} ${feature.entries.join(", ")}`);
  for (const warning of app.warnings) console.log("!", warning);
}
