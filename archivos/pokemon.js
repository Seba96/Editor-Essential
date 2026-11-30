const statNames = {
  HP: ['PS', 'totalhp'], ATTACK: ['Ataque', 'attack'], DEFENSE: ['Defensa', 'defense'],
  SPEED: ['Velocidad', 'speed'], SPECIAL_ATTACK: ['Ataque Esp.', 'spatk'],
  SPECIAL_DEFENSE: ['Defensa Esp.', 'spdef']
};
const statKeys = Object.keys(statNames);
const speciesKey = (id, form) => id + ':' + form;
const speciesIndex = new Map(catalog.species.map(s => [speciesKey(s.species, s.form), s]));
const baseSpecies = catalog.species.filter(mon => mon.form === 0);
const abilityIds = Object.keys(catalog.abilities);
const moveIds = Object.keys(catalog.moves);
const natureIds = Object.keys(catalog.natures);
const holdableItems = Object.keys(catalog.items).filter(id => catalog.items[id].holdable);
const valueOf = (object, key) => atom(field(object, key));
const currentSpecies = mon => {
  const id = valueOf(mon, 'species');
  return speciesIndex.get(speciesKey(id, valueOf(mon, 'forced_form') ?? valueOf(mon, 'form') ?? 0)) ??
    speciesIndex.get(speciesKey(id, 0));
};

function inspectSave(root) {
  const player = get(root, 'player');
  const storage = get(root, 'storage_system');
  const party = field(player, 'party')?.items;
  const boxes = field(storage, 'boxes')?.items;
  if (root?.tag !== '{' || atom(player?.type) !== 'Player' ||
      atom(storage?.type) !== 'PokemonStorage' || !party || !boxes) {
    throw Error('No se encontraron el equipo y las cajas de Pokemon Essential en este guardado.');
  }
  const validSlots = slots => Array.isArray(slots) &&
    slots.every(mon => mon === null || atom(mon?.type) === 'Pokemon');
  if (!validSlots(party) || boxes.some(box => !validSlots(field(box, 'pokemon')?.items))) {
    throw Error('Hay datos del equipo o de las cajas que este editor no reconoce.');
  }
  const switches = field(get(root, 'switches'), 'data')?.items;
  const globalMetadata = get(root, 'global_metadata');
  const randomAbilitiesEnabled = !!(catalog.randomAbilities && valueOf(globalMetadata, 'random_enabled') &&
    switches?.[catalog.randomAbilities.switchId]);
  const randomAbilityTable = get(get(root, 'randomized_data'), 'abilities');
  return { root, player, party, boxes, noGrind: !!switches?.[149], randomAbilitiesEnabled, randomAbilityTable };
}

function rbInteger(value) {
  if (value < 2 ** 30) return value;
  const bytes = [];
  for (let rest = value; rest > 0; rest = Math.floor(rest / 256)) bytes.push(rest & 255);
  if (bytes.length % 2) bytes.push(0);
  return { tag: 'l', sign: 43, bytes: Uint8Array.from(bytes), value: BigInt(value) };
}

function levelOf(mon, species) {
  const stored = valueOf(mon, 'level');
  if (stored) return stored;
  const levels = catalog.growth[species?.growth];
  if (!levels) return 1;
  const exp = valueOf(mon, 'exp');
  for (let level = 100; level >= 2; level--) if (exp >= levels[level]) return level;
  return 1;
}

function defaultMoves(species, level) {
  const moves = species.moves.filter(([at, id]) => at <= level && catalog.moves[id]).map(([, id]) => id);
  return [...new Set(moves.reverse())].slice(0, 4).reverse();
}

function speciesAbilities(save, species) {
  if (!species) return [];
  if (!save.randomAbilitiesEnabled || catalog.randomAbilities.exceptions.includes(species.id)) return species.abilities;
  const table = save.randomAbilityTable;
  if (table?.tag !== '{' && table?.tag !== '}') return null;
  const entry = get(table, species.id);
  if (entry?.tag !== '{' && entry?.tag !== '}') return species.abilities;
  const slots = (kind, first) => (get(entry, kind)?.items ?? []).flatMap((value, i) => {
    const id = atom(value);
    return id ? [[i + first, id]] : [];
  });
  return [...slots('base', 0), ...slots('hidden', 2)];
}

function abilitySlots(save, mon, species) {
  const configured = field(mon, 'editor_ability_slots')?.items;
  const available = new Map(speciesAbilities(save, species) ?? []);
  const choices = [0, 1, 2].map(index => configured ? atom(configured[index]) : available.get(index));
  const index = valueOf(mon, 'ability_index') ?? (valueOf(mon, 'personalID') & 1);
  const effective = valueOf(mon, 'ability') ?? available.get(index);
  if (effective) {
    const active = Math.min(index, 2);
    choices[active] = effective;
    return { choices, active };
  }
  const first = choices.findIndex(Boolean);
  return { choices, active: first < 0 ? 0 : first };
}

function drawRandom(options, excluded = []) {
  const choices = options.filter(option => !excluded.includes(option));
  return choices[Math.floor(Math.random() * choices.length)];
}

function drawDistinct(options, count) {
  const result = [];
  while (result.length < count) result.push(drawRandom(options, result));
  return result;
}

function createRandomEgg(save, filter, full, includedGroups) {
  const exclude = filter.startsWith('without-');
  const stage = exclude ? filter.slice('without-'.length) : filter;
  const species = drawRandom(baseSpecies.filter(species =>
    (stage === 'any' || (species.stage === stage) !== exclude) &&
    species.specialGroups.every(group => includedGroups.has(group))));
  if (!species) throw Error('No hay especies que coincidan con esos filtros.');
  if (!full && speciesAbilities(save, species) === null) {
    throw Error('La partida todavía no tiene guardada la tabla de habilidades del modo random.');
  }
  const { choices, active } = full
    ? { choices: drawDistinct(abilityIds, 3), active: 0 }
    : abilitySlots(save, null, species);
  return updatePokemon(save, null, {
    species, level: 1, egg: true, hatchSteps: 1,
    nickname: '', nature: drawRandom(natureIds), item: full ? drawRandom(holdableItems) : '',
    abilities: choices, activeAbility: active, moves: full ? drawDistinct(moveIds, 4) : ['TACKLE'],
    ivs: statKeys.map(() => 0), evs: statKeys.map(() => 0)
  });
}

function newPokemon(save, level, species) {
  const { player, root } = save;
  const owner = object('Pokemon::Owner', {
    id: field(player, 'id') ?? 0, name: field(player, 'name') ?? string(''),
    gender: valueOf(player, 'gender') ?? 2, language: valueOf(player, 'language') ?? 2
  });
  return object('Pokemon', {
    forced_form: null, time_form_set: null, gender: null, shiny: null, nature_for_stats: null,
    status: symbol('NONE'), statusCount: 0, mail: null, moves: array(), first_moves: array(),
    ribbons: array(), cool: 0, beauty: 0, cute: 0, smart: 0, tough: 0, sheen: 0, pokerus: 0,
    happiness: species.happiness, poke_ball: symbol('POKEBALL'), markings: array(),
    iv: hash(), ivMaxed: hash(), ev: hash(), evo_move_count: hash(), evo_crest_count: hash(),
    evo_recoil_count: 0, evo_step_count: 0, owner, obtain_method: 0,
    obtain_map: valueOf(field(get(root, 'map_factory'), 'map'), 'map_id') ?? 0,
    obtain_text: null, obtain_level: level, hatched_map: 0, timeEggHatched: null,
    timeReceived: rbInteger(Math.floor(Date.now() / 1000)), fused: null,
    personalID: rbInteger(crypto.getRandomValues(new Uint32Array(1))[0]), hp: 1, totalhp: 1
  });
}

function recalculate(mon, species, level, noGrind) {
  const nature = catalog.natures[valueOf(mon, 'nature_for_stats') ?? valueOf(mon, 'nature')];
  const ivs = field(mon, 'iv'), evs = field(mon, 'ev'), maxed = field(mon, 'ivMaxed');
  for (const stat of statKeys) {
    const iv = noGrind ? 0 : get(maxed, stat) ? 31 : get(ivs, stat);
    const ev = noGrind ? 0 : get(evs, stat);
    const base = species.stats[stat];
    const core = Math.floor((2 * base + iv + Math.floor(ev / 4)) * level / 100);
    if (stat === 'HP') {
      const hp = base === 1 ? 1 : core + level + 10;
      const previous = valueOf(mon, 'hp');
      set(mon, 'hp', previous === 0 ? 0 : Math.max(1, Math.min(hp, previous + hp - valueOf(mon, 'totalhp'))));
      set(mon, 'totalhp', hp);
    } else {
      const modifier = 100 + (nature?.changes[stat] ?? 0);
      set(mon, statNames[stat][1], Math.floor((core + 5) * modifier / 100));
    }
  }
}

function updatePokemon(save, original, data) {
  const { species, level, egg, hatchSteps, nickname, nature, item, abilities, activeAbility, moves, ivs, evs } = data;
  if (!species || !Number.isInteger(level) || level < 1 || level > 100) throw Error('Elegí una especie y un nivel entre 1 y 100.');
  if (egg && (!Number.isSafeInteger(hatchSteps) || hatchSteps < 1)) {
    throw Error('Ingresá una cantidad entera de pasos mayor o igual a 1.');
  }
  if (!Object.hasOwn(catalog.natures, nature)) throw Error('Elegí una naturaleza válida.');
  if (item && !Object.hasOwn(catalog.items, item)) throw Error('Elegí un objeto válido.');
  if (moves.some(id => !Object.hasOwn(catalog.moves, id))) throw Error('Elegí los movimientos del catálogo.');
  if (new Set(moves).size !== moves.length) throw Error('Cada movimiento tiene que ser distinto.');
  if (moves.length > 4) throw Error('Se pueden guardar hasta cuatro movimientos.');
  if (ivs.some(n => !Number.isInteger(n) || n < 0 || n > 31) ||
      evs.some(n => !Number.isInteger(n) || n < 0 || n > 252) ||
      evs.reduce((total, n) => total + n, 0) > 510) throw Error('Usá IV de 0 a 31 y EV de 0 a 252, con hasta 510 EV en total.');
  if (abilities.some(id => id && !Object.hasOwn(catalog.abilities, id))) {
    throw Error('Elegí las habilidades del catálogo.');
  }
  const selectedAbility = abilities[activeAbility];
  if (!selectedAbility && abilities.some(Boolean)) throw Error('Marcá como activa una ranura que tenga una habilidad.');
  const previousSpecies = currentSpecies(original);
  const changedSpecies = previousSpecies !== species;
  const mon = original ? { ...original, fields: original.fields.map(pair => [...pair]) } : newPokemon(save, level, species);
  if (changedSpecies) {
    set(mon, 'species', symbol(species.species));
    set(mon, 'form', species.form);
    set(mon, 'forced_form', null);
    set(mon, 'time_form_set', null);
    set(mon, 'gender', null);
    set(mon, 'ready_to_evolve', false);
  }
  if (changedSpecies || level !== levelOf(original, previousSpecies)) {
    set(mon, 'level', level);
    set(mon, 'exp', catalog.growth[species.growth][level]);
  }
  const previousSteps = valueOf(original, 'steps_to_hatch') ?? 0;
  set(mon, 'steps_to_hatch', egg ? rbInteger(hatchSteps) : 0);
  if (egg && previousSteps === 0) {
    set(mon, 'status', symbol('NONE'));
    set(mon, 'statusCount', 0);
    set(mon, 'hatched_map', 0);
    set(mon, 'timeEggHatched', null);
    set(mon, 'obtain_method', 1);
  }
  set(mon, 'name', nickname ? string(nickname) : egg ? string('Huevo') : null);
  const previousNature = valueOf(mon, 'nature') ??
    Object.keys(catalog.natures)[valueOf(mon, 'personalID') % Object.keys(catalog.natures).length];
  if (nature !== previousNature) set(mon, 'nature_for_stats', null);
  set(mon, 'nature', symbol(nature));
  const previousAbilityIndex = valueOf(original, 'ability_index');
  const nativeHidden = !changedSpecies && activeAbility === 2 && previousAbilityIndex > 2 &&
    (speciesAbilities(save, species) ?? []).some(([index, id]) => index === previousAbilityIndex && id === selectedAbility);
  set(mon, 'editor_ability_slots', array(abilities.map(id => id ? symbol(id) : null)));
  set(mon, 'ability_index', selectedAbility ? (nativeHidden ? previousAbilityIndex : activeAbility) : null);
  set(mon, 'ability', selectedAbility ? symbol(selectedAbility) : null);
  if ((valueOf(mon, 'item') ?? '') !== item) set(mon, 'mail', null);
  set(mon, 'item', item ? symbol(item) : null);
  const previousMoves = field(mon, 'moves')?.items ?? [];
  set(mon, 'moves', array(moves.map(id => previousMoves.find(move => valueOf(move, 'id') === id) ??
    object('Pokemon::Move', { id: symbol(id), pp: catalog.moves[id].pp, ppup: 0 }))));
  const previousIvs = field(mon, 'iv');
  const previousMaxed = field(mon, 'ivMaxed');
  set(mon, 'iv', hash(statKeys.map((key, i) => [symbol(key), ivs[i]])));
  set(mon, 'ev', hash(statKeys.map((key, i) => [symbol(key), evs[i]])));
  if (previousMaxed?.fields?.length) {
    set(mon, 'ivMaxed', hash(previousMaxed.fields.filter(([key]) => {
      const id = atom(key);
      return ivs[statKeys.indexOf(id)] === get(previousIvs, id);
    })));
  }
  recalculate(mon, species, level, save.noGrind);
  if (original) {
    original.fields = mon.fields;
    return original;
  }
  return mon;
}
