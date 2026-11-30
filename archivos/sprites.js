const relativeSprites = '../Graphics/Pokemon/';
let spriteSource;
const spriteUrls = new Map();

function useSpriteSource(source) {
  spriteSource = source;
  for (const pendingUrl of spriteUrls.values()) {
    pendingUrl.then(url => { if (url) URL.revokeObjectURL(url); });
  }
  spriteUrls.clear();
}

function linkedSpriteUrl(path) {
  if (!spriteSource) return undefined;
  if (!spriteUrls.has(path)) {
    const source = spriteSource;
    const promise = source(path).then(file =>
      file && source === spriteSource ? URL.createObjectURL(file) : undefined).catch(() => undefined);
    spriteUrls.set(path, promise);
  }
  return spriteUrls.get(path);
}

async function directorySprites(directory) {
  const graphics = await directory.getDirectoryHandle('Graphics');
  const pokemon = await graphics.getDirectoryHandle('Pokemon');
  const icons = await pokemon.getDirectoryHandle('Icons');
  const eggs = await pokemon.getDirectoryHandle('Eggs').catch(() => undefined);
  return async path => {
    const [kind, filename] = path.split('/');
    const folder = kind === 'Icons' ? icons : eggs;
    if (!folder) return undefined;
    return (await folder.getFileHandle(filename)).getFile();
  };
}

async function importFolderSprites(files) {
  const assets = new Map();
  let name;
  for (const file of files) {
    const parts = file.webkitRelativePath.split('/');
    if (parts.length !== 5 || parts[1] !== 'Graphics' || parts[2] !== 'Pokemon' ||
        !['Icons', 'Eggs'].includes(parts[3]) || !/\.png$/i.test(parts[4])) continue;
    name = parts[0];
    assets.set(parts[3] + '/' + parts[4], file);
  }
  if (![...assets.keys()].some(path => path.startsWith('Icons/'))) {
    throw Error('Elegí la carpeta principal de Pokemon Essential, donde está Graphics.');
  }
  const sprites = new Map();
  const entries = [...assets];
  for (let i = 0; i < entries.length; i += 48) {
    await Promise.all(entries.slice(i, i + 48).map(async ([path, file]) => {
      sprites.set(path, new Blob([await file.arrayBuffer()], { type: 'image/png' }));
    }));
  }
  return { name, sprites };
}

async function folderStorage(record) {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open('pokemon-anil-editor', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('settings');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('settings', record === undefined ? 'readonly' : 'readwrite');
      const store = transaction.objectStore('settings');
      let request;
      if (record === undefined) request = store.get('game-folder');
      else if (record === null) request = store.delete('game-folder');
      else request = store.put(record, 'game-folder');
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}
