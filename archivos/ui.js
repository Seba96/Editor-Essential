const byId = id => document.getElementById(id);
const make = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};
const option = (value, label) => new Option(label, value);
const sortByLabel = (first, second) => first.label.localeCompare(second.label, 'es');
const inputLabel = (id, name) => name + ' · ' + id;
const speciesLabel = mon => inputLabel(mon.form ? speciesKey(mon.species, mon.form) : mon.species, mon.name + (mon.formName ? ' — ' + mon.formName :
  mon.form ? ' — Forma ' + mon.form : ''));

function buildPicker(list, entries) {
  const index = new Map();
  const aliases = new Map();
  for (const { key, label, value } of entries.sort(sortByLabel)) {
    byId(list).append(option(label, label));
    index.set(label.toLowerCase(), value);
    index.set(key.toLowerCase(), value);
    const name = label.split(' · ')[0].toLowerCase();
    aliases.set(name, aliases.has(name) ? null : value);
  }
  return input => {
    const key = input.trim().toLowerCase();
    return index.get(key) ?? aliases.get(key);
  };
}
const pickSpecies = buildPicker('species-list', catalog.species.map(mon => ({
  key: mon.form ? speciesKey(mon.species, mon.form) : mon.species, label: speciesLabel(mon), value: mon
})));
const buildNamedPicker = (list, table) => buildPicker(list, Object.entries(table).map(([key, entry]) =>
  ({ key, label: inputLabel(key, entry.name), value: key })));
const pickItem = buildNamedPicker('item-list', catalog.items);
const pickMove = buildNamedPicker('move-list', catalog.moves);
const pickAbility = buildNamedPicker('ability-list', catalog.abilities);
const namedValue = (id, table) => id ? table[id] ? inputLabel(id, table[id].name) : id : '';
const natureStats = { ATTACK: 'Atk', DEFENSE: 'Def', SPECIAL_ATTACK: 'Spa', SPECIAL_DEFENSE: 'Spd', SPEED: 'Vel' };
function natureLabel(nature) {
  const changes = Object.entries(nature.changes).sort(([, a], [, b]) => b - a)
    .map(([stat, amount]) => (amount > 0 ? '+' : '-') + natureStats[stat]);
  return nature.name + ' (' + (changes.join(', ') || 'Neutra') + ')';
}
byId('nature').append(...Object.entries(catalog.natures)
  .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'es')).map(([id, nature]) => option(id, natureLabel(nature))));

function randomButton(input, label, draw) {
  const button = make('button', 'random-button', 'Random');
  button.type = 'button';
  button.setAttribute('aria-label', 'Sortear ' + label);
  button.addEventListener('click', () => {
    const value = draw(input.value);
    if (value === undefined) return;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return button;
}

const speciesInput = byId('species');
const natureInput = byId('nature');
speciesInput.parentElement.append(randomButton(speciesInput, 'Pokémon', value => {
  const current = pickSpecies(value)?.species;
  const species = drawRandom(baseSpecies.filter(mon => mon.species !== current));
  return species ? speciesLabel(species) : undefined;
}));
natureInput.parentElement.append(randomButton(natureInput, 'naturaleza', value => drawRandom(natureIds, [value])));

const abilityInputs = ['Habilidad 1', 'Habilidad 2', 'Habilidad oculta'].map((name, i) => {
  const field = make('div', 'random-field');
  const row = make('div', 'random-input ability-row');
  const label = make('label', '', name);
  const input = make('input');
  input.id = 'ability-' + (i + 1);
  label.htmlFor = input.id;
  input.setAttribute('list', 'ability-list');
  input.autocomplete = 'off';
  input.placeholder = 'Vacía';
  const active = make('input');
  active.type = 'radio';
  active.name = 'active-ability';
  active.title = 'Activar ' + name.toLowerCase();
  active.setAttribute('aria-label', active.title);
  row.append(active, input, randomButton(input, name.toLowerCase(), value => {
    const id = drawRandom(abilityIds, [pickAbility(value)]);
    return id ? namedValue(id, catalog.abilities) : undefined;
  }));
  field.append(label, row);
  byId('abilities').append(field);
  return { input, active };
});
const moveInputs = Array.from({ length: 4 }, (_, i) => {
  const field = make('div', 'random-field');
  const row = make('div', 'random-input');
  const name = 'Movimiento ' + (i + 1);
  const label = make('label', '', name);
  const input = make('input');
  input.id = 'move-' + (i + 1);
  label.htmlFor = input.id;
  input.setAttribute('list', 'move-list');
  input.autocomplete = 'off';
  input.placeholder = 'Vacío';
  row.append(input, randomButton(input, name.toLowerCase(), () => {
    const id = drawRandom(moveIds, moveInputs.map(input => pickMove(input.value)));
    return id ? namedValue(id, catalog.moves) : undefined;
  }));
  field.append(label, row);
  byId('moves').append(field);
  return input;
});
const statInputs = statKeys.map(key => {
  const row = make('tr');
  const name = statNames[key][0];
  const heading = make('th', '', name);
  heading.setAttribute('scope', 'row');
  row.append(heading);
  const inputs = [31, 252].map((max, i) => {
    const cell = make('td');
    const input = make('input');
    input.id = (i ? 'ev-' : 'iv-') + key;
    input.setAttribute('aria-label', (i ? 'EV de ' : 'IV de ') + name);
    input.type = 'number';
    input.min = '0';
    input.max = String(max);
    input.required = true;
    cell.append(input);
    row.append(cell);
    return input;
  });
  byId('stats').append(row);
  return inputs;
});

let save, filename, boxIndex = 0, selection, editedSpecies, suggestMoves, suggestAbilities, pending = false, unexported = false;
let suggestHatchSteps;
function notify(message, error = false) {
  const notice = byId('notice');
  notice.textContent = message;
  notice.hidden = !message;
  notice.classList.toggle('error', error);
}
function formError(message) {
  byId('form-error').textContent = message;
  byId('form-error').hidden = !message;
}

function sprite(species, egg) {
  const frame = make('span', 'icon');
  if (!egg && !species) {
    frame.classList.add('fallback');
    frame.textContent = '？';
    return frame;
  }
  const image = make('img');
  const name = species?.species;
  const baseIcon = egg ? 'Eggs/000_icon.png' : 'Icons/' + name + '.png';
  const paths = !egg && species.form ? ['Icons/' + name + '_' + species.form + '.png', baseIcon] : [baseIcon];
  image.alt = '';
  const candidates = [...paths.map(linkedSpriteUrl), ...paths.map(path => relativeSprites + path)];
  async function nextImage() {
    let url;
    while (!url && candidates.length) url = await candidates.shift();
    if (url) image.src = url;
    else {
      frame.classList.add('fallback');
      frame.textContent = egg ? '◉' : '？';
    }
  }
  image.addEventListener('error', nextImage);
  frame.append(image);
  nextImage();
  return frame;
}

const folderButton = byId('game-folder');
const folderClear = byId('game-folder-clear');
const folderAccess = byId('game-folder-access');
const folderInput = byId('game-folder-files');
const folderStatus = byId('game-folder-status');
const welcomeAction = byId('first-open');
let storedFolder;
let hasSavedFolder = false;
let useFolderInput = typeof window.showDirectoryPicker !== 'function';

function updateOpeningOrder() {
  const linked = !!storedFolder;
  folderButton.hidden = !linked && !save;
  folderButton.textContent = linked ? 'Cambiar carpeta de Pokemon Essential' : 'Vincular carpeta de Pokemon Essential';
  folderClear.hidden = !linked && !hasSavedFolder;
  byId('open').disabled = !linked;
  byId('welcome-title').textContent = linked ? 'Abrí una partida de Pokemon Essential' : 'Vinculá tu carpeta de Pokemon Essential';
  byId('welcome-instructions').textContent = linked
    ? 'Elegí tu Game.rxdata para ver el equipo y las cajas del PC.'
    : 'Elegí la carpeta del juego que contiene Game.exe y Graphics.';
  welcomeAction.textContent = linked ? 'Elegir partida' : 'Vincular carpeta de Pokemon Essential';
  welcomeAction.disabled = !linked && folderButton.disabled;
}

function setFolderBusy(busy) {
  folderButton.disabled = busy;
  folderClear.disabled = busy;
  folderAccess.disabled = busy;
  updateOpeningOrder();
}

function refreshSprites() {
  if (save) renderSlots();
  if (selection) refreshPreview(pickSpecies(byId('species').value));
}

function showLinkedFolder(record, source) {
  storedFolder = record;
  useSpriteSource(source);
  folderAccess.hidden = true;
  folderStatus.textContent = 'Carpeta vinculada · ' + record.name;
  updateOpeningOrder();
  refreshSprites();
}

async function rememberFolder(record, source) {
  showLinkedFolder(record, source);
  try {
    await folderStorage(record);
    hasSavedFolder = true;
  } catch {
    folderStatus.textContent = 'Carpeta vinculada para esta sesión · El navegador no pudo guardar el vínculo.';
  }
}

async function restoreFolder() {
  try {
    storedFolder = await folderStorage();
    hasSavedFolder = !!storedFolder;
    if (!storedFolder) return;
    if (storedFolder.handle) {
      if (await storedFolder.handle.queryPermission({ mode: 'read' }) !== 'granted') {
        folderStatus.textContent = 'Carpeta guardada · ' + storedFolder.name;
        folderAccess.hidden = false;
        return;
      }
      showLinkedFolder(storedFolder, await directorySprites(storedFolder.handle));
    } else {
      const { sprites } = storedFolder;
      showLinkedFolder(storedFolder, async path => sprites.get(path));
    }
  } catch {
    if (storedFolder) {
      storedFolder = undefined;
      folderStatus.textContent = 'La carpeta guardada ya no está accesible. Elegila de nuevo.';
    }
  } finally {
    setFolderBusy(false);
  }
}

async function chooseFolder() {
  if (folderButton.disabled) return;
  if (useFolderInput) {
    folderInput.click();
    return;
  }
  setFolderBusy(true);
  try {
    const directory = await window.showDirectoryPicker({ id: 'anil-sprites', mode: 'read' });
    const source = await directorySprites(directory);
    await rememberFolder({ name: directory.name, handle: directory }, source);
  } catch (error) {
    if (error.name === 'SecurityError' || error.name === 'NotSupportedError') {
      useFolderInput = true;
      folderStatus.textContent = 'Volvé a pulsar el botón para seleccionar la carpeta.';
    } else if (error.name !== 'AbortError') {
      folderStatus.textContent = 'Elegí la carpeta principal de Pokemon Essential, donde está Graphics.';
    }
  } finally {
    setFolderBusy(false);
  }
}
folderButton.addEventListener('click', chooseFolder);
folderClear.addEventListener('click', async () => {
  if (folderClear.disabled || (!storedFolder && !hasSavedFolder)) return;
  setFolderBusy(true);
  try {
    if (hasSavedFolder) await folderStorage(null);
    hasSavedFolder = false;
    storedFolder = undefined;
    folderAccess.hidden = true;
    useSpriteSource(undefined);
    folderStatus.textContent = 'Vinculación eliminada.';
    refreshSprites();
  } catch {
    folderStatus.textContent = 'No se pudo borrar la vinculación guardada.';
  } finally {
    setFolderBusy(false);
  }
});
folderInput.addEventListener('change', async () => {
  const files = [...folderInput.files];
  folderInput.value = '';
  if (!files.length) return;
  setFolderBusy(true);
  try {
    const record = await importFolderSprites(files);
    await rememberFolder(record, async path => record.sprites.get(path));
  } catch (error) {
    folderStatus.textContent = error.message;
  } finally {
    setFolderBusy(false);
  }
});
folderAccess.addEventListener('click', async () => {
  if (!storedFolder?.handle) return;
  setFolderBusy(true);
  try {
    if (await storedFolder.handle.requestPermission({ mode: 'read' }) === 'granted') {
      showLinkedFolder(storedFolder, await directorySprites(storedFolder.handle));
    } else {
      folderStatus.textContent = 'El navegador no concedió acceso a ' + storedFolder.name + '.';
    }
  } catch {
    folderStatus.textContent = 'No se pudo recuperar el acceso. Elegí la carpeta de nuevo.';
  } finally {
    setFolderBusy(false);
  }
});

const boxName = (box, index) => valueOf(box, 'name') || 'Caja ' + (index + 1);
const partySize = () => Math.max(6, save.party.length);
const boxSlots = index => field(save.boxes[index], 'pokemon').items;
function selectedSlots() {
  return selection.box === undefined ? save.party : boxSlots(selection.box);
}
function slotButton(mon, index, box) {
  const control = make('button', 'slot' + (mon ? '' : ' empty'));
  control.type = 'button';
  control.setAttribute('aria-pressed', String(selection?.index === index && selection?.box === box));
  const species = currentSpecies(mon);
  const egg = valueOf(mon, 'steps_to_hatch') > 0;
  const name = mon ? egg ? 'Huevo' : valueOf(mon, 'name') || species?.name || valueOf(mon, 'species') : 'Vacía';
  control.title = egg ? 'Huevo' : mon
    ? name + ' · ' + (species?.name ?? valueOf(mon, 'species')) + ' · Nivel ' + levelOf(mon, species)
    : 'Añadir Pokémon';
  control.setAttribute('aria-label', 'Ranura ' + (index + 1) + ', ' + control.title);
  control.append(mon ? sprite(species, egg) : make('span', '', '+'), make('span', 'slot-name', name));
  if (box === undefined && !mon && index > save.party.length) {
    control.disabled = true;
    control.title = 'Ocupá la primera ranura libre del equipo';
  }
  control.addEventListener('click', () => {
    if (selection?.index === index && selection?.box === box) return;
    if (!discardDraft()) return;
    selection = { index, box };
    renderSlots();
    renderEditor();
    if (matchMedia('(max-width: 690px)').matches) byId('editor').scrollIntoView({ block: 'start' });
  });
  return control;
}

function renderSlots() {
  const team = save.party;
  const slots = save.boxes.length ? boxSlots(boxIndex) : [];
  byId('team-grid').replaceChildren(...Array.from({ length: partySize() }, (_, i) => slotButton(team[i], i)));
  byId('box-grid').replaceChildren(...slots.map((mon, i) => slotButton(mon, i, boxIndex)));
  byId('team-count').textContent = team.filter(Boolean).length + ' / ' + partySize();
  byId('box-count').textContent = slots.filter(Boolean).length + ' / ' + slots.length;
  byId('boxes').value = String(boxIndex);
  byId('prev-box').disabled = boxIndex <= 0;
  byId('next-box').disabled = boxIndex >= save.boxes.length - 1;
}

function discardDraft() {
  return !pending || window.confirm('¿Descartar los cambios de la ranura que todavía no aplicaste?');
}
function changeBox(index) {
  if (index < 0 || index >= save.boxes.length || index === boxIndex) return;
  if (selection?.box !== undefined) {
    if (!discardDraft()) {
      byId('boxes').value = String(boxIndex);
      return;
    }
    selection = undefined;
    renderEditor();
  }
  boxIndex = index;
  renderSlots();
}

function renderAbilities(mon, species) {
  const { choices, active } = abilitySlots(save, mon, species);
  abilityInputs.forEach((row, index) => {
    row.input.value = namedValue(choices[index], catalog.abilities);
    row.active.checked = active === index;
  });
}
function refreshPreview(species) {
  const egg = byId('egg').checked;
  byId('egg-help').hidden = !egg;
  const preview = byId('preview');
  preview.replaceChildren(...(species ? [sprite(species, egg)] : []));
}
function refreshEggSteps(species) {
  const egg = byId('egg').checked;
  const steps = byId('egg-steps');
  byId('egg-steps-field').hidden = !egg;
  steps.disabled = !egg;
  if (egg && suggestHatchSteps) steps.value = species ? Math.max(1, species.hatch ?? 1) : '';
}
function refreshEvTotal() {
  const total = statInputs.reduce((sum, [, ev]) => sum + (ev.valueAsNumber || 0), 0);
  const result = byId('ev-total');
  result.textContent = total + ' / 510';
  result.style.color = total > 510 ? '#8d2632' : '';
}
function renderEditor() {
  pending = false;
  formError('');
  randomEggError('');
  byId('editor').hidden = !selection;
  byId('placeholder').hidden = !!selection;
  if (!selection) return;
  const mon = selectedSlots()[selection.index];
  byId('random-egg').hidden = !!mon;
  byId('delete-mon').hidden = !mon;
  suggestMoves = !mon;
  suggestAbilities = !field(mon, 'editor_ability_slots');
  const species = currentSpecies(mon);
  const hatchSteps = valueOf(mon, 'steps_to_hatch') ?? 0;
  const isEgg = hatchSteps > 0;
  suggestHatchSteps = !isEgg;
  const place = selection.box === undefined ? 'Equipo' : boxName(save.boxes[selection.box], selection.box);
  byId('location').textContent = place + ' · Ranura ' + (selection.index + 1);
  byId('detail-title').textContent = mon ? 'Editar Pokémon' : 'Añadir Pokémon';
  byId('apply').textContent = mon ? 'Aplicar cambios' : 'Añadir a la ranura';
  byId('species').value = species ? speciesLabel(species) : valueOf(mon, 'species') ?? '';
  const nickname = valueOf(mon, 'name') ?? '';
  byId('nickname').value = isEgg && nickname === 'Huevo' ? '' : nickname;
  byId('level').value = levelOf(mon, species);
  const natures = Object.keys(catalog.natures);
  byId('nature').value = valueOf(mon, 'nature') ??
    (mon ? natures[valueOf(mon, 'personalID') % natures.length] : 'HARDY');
  byId('item').value = namedValue(valueOf(mon, 'item'), catalog.items);
  byId('egg').checked = isEgg;
  byId('egg-steps').value = isEgg ? hatchSteps : '';
  renderAbilities(mon, species);
  editedSpecies = species;
  const moves = field(mon, 'moves')?.items ?? [];
  for (const [i, input] of moveInputs.entries()) input.value = namedValue(valueOf(moves[i], 'id'), catalog.moves);
  for (const [i, [iv, ev]] of statInputs.entries()) {
    iv.value = get(field(mon, 'iv'), statKeys[i]) ?? 0;
    ev.value = get(field(mon, 'ev'), statKeys[i]) ?? 0;
  }
  refreshEggSteps(species);
  refreshPreview(species);
  refreshEvTotal();
}
function syncSpecies() {
  const species = pickSpecies(byId('species').value);
  if (species !== editedSpecies) {
    if (species && suggestAbilities) {
      const mon = selectedSlots()[selection.index];
      renderAbilities(currentSpecies(mon) === species ? mon : null, species);
    }
    editedSpecies = species;
    syncSuggestedMoves();
  }
  refreshEggSteps(species);
  refreshPreview(species);
}

function syncSuggestedMoves() {
  if (!editedSpecies || !suggestMoves) return;
  const moves = defaultMoves(editedSpecies, byId('level').valueAsNumber || 1);
  for (const [i, input] of moveInputs.entries()) input.value = namedValue(moves[i], catalog.moves);
}

function saveForm() {
  const form = byId('editor');
  if (!form.reportValidity()) return false;
  try {
    const species = pickSpecies(byId('species').value);
    const itemText = byId('item').value.trim();
    const item = pickItem(itemText) ?? '';
    if (itemText && !item) throw Error('Elegí un objeto de la lista o dejá el campo vacío.');
    const moves = moveInputs.map(input => input.value.trim()).filter(Boolean).map(text => pickMove(text));
    const abilities = abilityInputs.map(({ input }) => pickAbility(input.value) ?? input.value.trim());
    const slots = selectedSlots();
    const { index } = selection;
    if (selection.box === undefined && index > slots.length) throw Error('Ocupá la primera ranura vacía del equipo.');
    slots[index] = updatePokemon(save, slots[index], {
      species, item, moves, level: byId('level').valueAsNumber, egg: byId('egg').checked,
      hatchSteps: byId('egg-steps').valueAsNumber,
      nickname: byId('nickname').value.trim(), nature: byId('nature').value,
      abilities, activeAbility: abilityInputs.findIndex(({ active }) => active.checked),
      ivs: statInputs.map(([iv]) => iv.valueAsNumber), evs: statInputs.map(([, ev]) => ev.valueAsNumber)
    });
    unexported = true;
    renderSlots();
    renderEditor();
    notify('Cambios aplicados en ' + filename + '. Usá Guardar Cambios para descargar la partida editada.');
    return true;
  } catch (error) {
    formError(error.message);
    return false;
  }
}

function randomEggError(message) {
  const error = byId('random-egg-error');
  error.textContent = message;
  error.hidden = !message;
}

function generateRandomEgg(full) {
  if (!selection) return;
  const slots = selectedSlots();
  const { box, index } = selection;
  if (slots[index] || (box === undefined && index > slots.length)) return;
  try {
    const checked = document.querySelectorAll('[name="egg-category"]:checked');
    const includedGroups = new Set(Array.from(checked, control => control.value));
    slots[index] = createRandomEgg(save, byId('egg-stage').value, full, includedGroups);
  } catch (error) {
    randomEggError(error.message);
    return;
  }
  selection = undefined;
  unexported = true;
  renderSlots();
  renderEditor();
  notify('Huevo generado. Usá Guardar Cambios para descargar la partida editada.');
}

function deleteSelectedPokemon() {
  if (!selection) return;
  const slots = selectedSlots();
  const { box, index } = selection;
  const mon = slots[index];
  if (!mon) return;
  const name = valueOf(mon, 'name') || currentSpecies(mon)?.name || 'este Pokémon';
  const location = box === undefined ? 'el equipo' : boxName(save.boxes[box], box);
  if (!window.confirm('¿Borrar a ' + name + ' de ' + location + '? La partida editada incluirá este cambio.')) return;
  if (box === undefined) slots.splice(index, 1);
  else slots[index] = null;
  selection = undefined;
  unexported = true;
  renderSlots();
  renderEditor();
  notify('Pokémon borrado. Usá Guardar Cambios para descargar la partida editada.');
}

async function openSave(file) {
  if (!storedFolder) return;
  try {
    const next = inspectSave(load(await file.arrayBuffer()));
    save = next;
    filename = file.name;
    const currentBox = valueOf(get(save.root, 'storage_system'), 'currentBox') ?? 0;
    boxIndex = Math.max(0, Math.min(currentBox, save.boxes.length - 1));
    selection = undefined;
    unexported = false;
    byId('boxes').replaceChildren(...save.boxes.map((box, i) => option(i, boxName(box, i))));
    byId('welcome').hidden = true;
    byId('workspace').hidden = false;
    byId('download').disabled = false;
    renderSlots();
    renderEditor();
    notify('Partida abierta · ' + filename);
  } catch (error) {
    notify('No se pudo abrir ' + file.name + '. ' + error.message, true);
  }
}

function downloadSave() {
  if (pending && !saveForm()) return;
  try {
    const bytes = dump(save.root);
    inspectSave(load(bytes));
    const file = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(file);
    const link = make('a');
    link.href = url;
    link.download = filename.replace(/\.[^.]+$/, '') + ' - editada.rxdata';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    unexported = false;
    notify('Copia descargada · ' + link.download);
  } catch (error) {
    notify('No se pudo generar la copia. ' + error.message, true);
  }
}

function chooseSaveFile() {
  if (!storedFolder) return;
  if ((pending || unexported) && !window.confirm('¿Abrir otra partida sin descargar los cambios actuales?')) return;
  byId('file').click();
}
byId('open').addEventListener('click', chooseSaveFile);
welcomeAction.addEventListener('click', () => {
  if (storedFolder) chooseSaveFile();
  else chooseFolder();
});
byId('file').addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) openSave(file);
});
byId('prev-box').addEventListener('click', () => changeBox(boxIndex - 1));
byId('next-box').addEventListener('click', () => changeBox(boxIndex + 1));
byId('boxes').addEventListener('change', event => changeBox(Number(event.target.value)));
byId('editor').addEventListener('input', event => {
  if (event.target.id === 'egg-stage' || event.target.name === 'egg-category') {
    randomEggError('');
    return;
  }
  pending = true;
  formError('');
  if (event.target.id === 'species' || event.target.id === 'egg') syncSpecies();
  if (event.target.id === 'egg-steps') suggestHatchSteps = false;
  if (event.target.id === 'level') syncSuggestedMoves();
  if (event.target.id.startsWith('ability-') || event.target.name === 'active-ability') suggestAbilities = false;
  if (event.target.id.startsWith('move-')) suggestMoves = false;
  if (event.target.id.startsWith('ev-')) refreshEvTotal();
});
byId('editor').addEventListener('submit', event => { event.preventDefault(); saveForm(); });
byId('poke-random').addEventListener('click', () => generateRandomEgg(false));
byId('full-random').addEventListener('click', () => generateRandomEgg(true));
byId('delete-mon').addEventListener('click', deleteSelectedPokemon);
byId('reset').addEventListener('click', renderEditor);
byId('download').addEventListener('click', downloadSave);
window.addEventListener('beforeunload', event => {
  if (pending || unexported) {
    event.preventDefault();
    event.returnValue = '';
  }
});
restoreFolder();
