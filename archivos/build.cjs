// With Node.js installed, run from the game folder: node Editor/archivos/build.cjs
const fs = require('node:fs');
const path = require('node:path');
const { inflateSync } = require('node:zlib');
const folder = path.resolve('Editor', 'archivos');
const read = name => fs.readFileSync(path.join(folder, name), 'utf8');
const codec = read('marshal.mjs').replace(/^export /gm, '');
const { load, atom, field } = new Function(codec + '\nreturn { load, atom, field };')();
const files = name => load(fs.readFileSync(path.resolve('Data', name)));
const records = name => files(name + '.dat').fields.map(([, entry]) => entry);
const values = (record, name) => field(record, name)?.items?.map(atom) ?? [];
const val = (record, name) => atom(field(record, name));
function evolutionStage(record) {
  const evolutions = field(record, 'evolutions').items.map(evolution => evolution.items.map(atom));
  const evolves = evolutions.some(([, method, , previous]) => !previous && method !== 'None');
  const evolved = evolutions.some(([, , , previous]) => previous);
  if (!evolves) return 'final';
  return evolved ? 'middle' : 'initial';
}
const stats = ['HP', 'ATTACK', 'DEFENSE', 'SPEED', 'SPECIAL_ATTACK', 'SPECIAL_DEFENSE'];
const specialEggGroups = new Set(['legendary', 'mythical', 'ultrabeast', 'paradox']);
const species = records('species').map(record => ({
  id: val(record, 'id'), species: val(record, 'species'), form: val(record, 'form'), name: val(record, 'real_name'),
  formName: val(record, 'real_form_name'), growth: val(record, 'growth_rate'),
  hatch: val(record, 'hatch_steps'), happiness: val(record, 'happiness'),
  stage: evolutionStage(record),
  specialGroups: values(record, 'flags').map(flag => flag.toLowerCase()).filter(flag => specialEggGroups.has(flag)),
  stats: Object.fromEntries(field(record, 'base_stats').fields.map(([k, v]) => [atom(k), v])),
  abilities: [...values(record, 'abilities').map((id, index) => [index, id]),
    ...values(record, 'hidden_abilities').map((id, index) => [index + 2, id])].filter(([, id]) => id),
  moves: field(record, 'moves').items.map(move => move.items.map(atom))
}));
const names = (table, extra = () => ({})) => Object.fromEntries(records(table).map(record => [
  val(record, 'id'), { name: val(record, 'real_name'), ...extra(record) }
]));
const scripts = files('Scripts.rxdata').items.map(script => inflateSync(script.items[2].bytes).toString('utf8'));
const natureSource = scripts.find(script => script.includes('GameData::Nature.register'));
const growthSource = scripts.find(script => script.includes('GameData::GrowthRate.register'));
const natures = Object.fromEntries(Array.from(natureSource.matchAll(/GameData::Nature\.register\(\{([\s\S]*?)\}\)/g), ([, record]) => {
  const id = record.match(/:id\s*=>\s*:(\w+)/)[1];
  const name = record.match(/:name\s*=>\s*_INTL\("([^"]+)"\)/)[1];
  const changes = Object.fromEntries(Array.from(record.matchAll(/\[:(\w+),\s*(-?\d+)\]/g), ([, stat, amount]) => [stat, Number(amount)]));
  return [id, { name, changes }];
}));
const growth = Object.fromEntries(Array.from(growthSource.matchAll(/:id\s*=>\s*:(\w+)[\s\S]*?:exp_values\s*=>\s*\[([\s\d,-]+)\]/g),
  ([, id, levels]) => [id, levels.split(',').map(Number)]));
if (Object.keys(natures).length !== 25 || Object.values(growth).some(levels => levels.length < 101) ||
    Object.keys(growth).length !== 6 || species.some(mon => stats.some(stat => !mon.stats[stat]))) {
  throw Error('Los catálogos de esta instalación tienen un formato inesperado.');
}
const pluginPath = path.resolve('Data', 'PluginScripts.rxdata');
const randomizer = fs.existsSync(pluginPath) && files('PluginScripts.rxdata').items.find(plugin =>
  atom(plugin.items[0]) === 'Random Pokemon & Moves + Randomizer EX (Abilities)');
let randomAbilities = null;
if (randomizer) {
  const configFile = randomizer.items[2].items.find(script => atom(script.items[0]) === '000_Config.rb');
  const config = inflateSync(configFile.items[1].bytes).toString('utf8');
  const flag = config.match(/^\s*ABILITY_RANDOMIZER_SWITCH\s*=\s*(\d+)/m);
  const exceptions = config.match(/^\s*SPECIES_WITHOUT_RANDOM_ABS\s*=\s*\[([^\]]*)\]/m);
  if (!flag || !exceptions) throw Error('No se pudo reconocer la configuración de habilidades del modo random.');
  randomAbilities = { switchId: Number(flag[1]), exceptions: [...exceptions[1].matchAll(/:(\w+)/g)].map(match => match[1]) };
}
const data = { species, natures, growth, randomAbilities, moves: names('moves', record => ({ pp: val(record, 'total_pp') })),
  abilities: names('abilities'), items: names('items', record => ({
    holdable: !values(record, 'flags').some(flag => flag.toLowerCase() === 'keyitem') &&
      ![3, 4].includes(val(record, 'field_use'))
  })) };
const escapeScript = source => source.replace(/<\/script/gi, '<\\/script');
const script = codec + '\nconst catalog = ' + JSON.stringify(data) + ';\n' +
  ['pokemon.js', 'sprites.js', 'ui.js'].map(read).join('\n');
const pcSprite = fs.readFileSync(path.resolve('Graphics', 'UI', 'Naming', 'icon_storage.png')).toString('base64');
const html = read('template.html').replace('/* STYLES */', () => read('style.css'))
  .replace('{{PC_SPRITE}}', pcSprite)
  .replace('/* SCRIPT */', () => escapeScript(script));
fs.writeFileSync(path.join(folder, '..', 'Editor de partidas.html'), html);
