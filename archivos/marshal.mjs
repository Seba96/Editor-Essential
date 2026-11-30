// Ruby Marshal 4.8. Keep the object graph and opaque payloads without running Ruby code.
const decoder = new TextDecoder();
const encoder = new TextEncoder();

export const symbol = value => ({ tag: ':', value });
export const string = value => Object.assign({ tag: '"', bytes: encoder.encode(value) },
  { prefixes: [{ tag: 'I', fields: [[symbol('E'), true]] }] });
export const array = (items = []) => ({ tag: '[', items });
export const hash = (fields = []) => ({ tag: '{', fields });
export const object = (type, fields) => ({ tag: 'o', type: symbol(type),
  fields: Object.entries(fields).map(([key, value]) => [symbol('@' + key), value]) });
export const atom = value => value?.tag === ':' ? value.value :
  value?.tag === '"' ? decoder.decode(value.bytes) :
  value?.tag === 'l' ? Number(value.value) : value;
export const get = (value, key) => value?.fields?.find(([name]) => atom(name) === key)?.[1];
export const field = (value, key) => get(value, '@' + key);
export function put(value, key, data) {
  const entry = value.fields.find(([name]) => atom(name) === key);
  if (entry) entry[1] = data;
  else value.fields.push([symbol(key), data]);
}
export const set = (value, key, data) => put(value, '@' + key, data);

export function load(input) {
  const bytes = new Uint8Array(input);
  let offset = 0;
  const objects = [], symbols = [];
  const byte = () => {
    if (offset >= bytes.length) throw Error('Fin inesperado del archivo.');
    return bytes[offset++];
  };
  const take = length => {
    if (length < 0 || length > bytes.length - offset) throw Error('Longitud inválida en el archivo.');
    const start = offset;
    offset += length;
    return bytes.subarray(start, offset);
  };
  function integer() {
    const first = (byte() << 24) >> 24;
    if (!first) return 0;
    if (first > 4) return first - 5;
    if (first < -4) return first + 5;
    let result = 0;
    for (let i = 0; i < Math.abs(first); i++) result += byte() * 256 ** i;
    return first < 0 ? result - 256 ** -first : result;
  }
  const raw = () => take(integer());
  function list(read) {
    const size = integer();
    if (size < 0 || size > bytes.length - offset) throw Error('Cantidad inválida en el archivo.');
    return Array.from({ length: size }, read);
  }
  const pairs = () => list(() => [read(), read()]);
  function read() {
    const tag = String.fromCharCode(byte());
    switch (tag) {
      case '0': return null;
      case 'T': return true;
      case 'F': return false;
      case 'i': return integer();
      case ';':
      case '@': {
        const value = (tag === ';' ? symbols : objects)[integer()];
        if (!value) throw Error('Referencia inválida en el archivo.');
        return value;
      }
      case ':': {
        const data = raw();
        const value = { tag, value: decoder.decode(data), bytes: data };
        symbols.push(value);
        return value;
      }
      case 'I':
      case 'e':
      case 'C': {
        const prefix = { tag };
        if (tag !== 'I') prefix.type = read();
        const value = read();
        if (!value || typeof value !== 'object') throw Error('Atributos de Ruby no compatibles.');
        if (tag === 'I') prefix.fields = pairs();
        (value.prefixes ??= []).unshift(prefix);
        return value;
      }
    }
    const value = { tag };
    objects.push(value);
    switch (tag) {
      case '"': case '/': case 'f': case 'c': case 'm': case 'M':
        value.bytes = raw();
        if (tag === '/') value.flags = byte();
        break;
      case 'l': {
        value.sign = byte();
        value.bytes = take(integer() * 2);
        value.value = 0n;
        for (let i = value.bytes.length - 1; i >= 0; i--) value.value = (value.value << 8n) | BigInt(value.bytes[i]);
        if (value.sign === 45) value.value = -value.value;
        break;
      }
      case '[': value.items = list(() => read()); break;
      case '{': case '}':
        value.fields = pairs();
        if (tag === '}') value.defaultValue = read();
        break;
      case 'o': case 'S': case 'u': case 'U': case 'd':
        value.type = read();
        if (tag === 'o' || tag === 'S') value.fields = pairs();
        else if (tag === 'u') value.bytes = raw();
        else value.data = read();
        break;
      default: throw Error(`Tipo de Ruby Marshal desconocido (${JSON.stringify(tag)}).`);
    }
    return value;
  }
  if (byte() !== 4 || byte() !== 8) throw Error('Este archivo no tiene formato Ruby Marshal 4.8.');
  const result = read();
  if (offset !== bytes.length) throw Error('Este guardado contiene datos adicionales o usa un formato anterior.');
  return result;
}

export function dump(root) {
  const output = [];
  const objects = new Map(), symbols = new Map();
  const tag = value => output.push(value.charCodeAt(0));
  function integer(value) {
    if (value === 0) return output.push(0);
    if (value > 0 && value <= 122) return output.push(value + 5);
    if (value < 0 && value >= -123) return output.push((value - 5) & 255);
    const digits = [];
    let rest = value;
    while (rest !== 0 && rest !== -1 || digits.length === 0) {
      digits.push(rest & 255);
      rest = Math.floor(rest / 256);
    }
    output.push((value < 0 ? -digits.length : digits.length) & 255, ...digits);
  }
  function raw(bytes) {
    integer(bytes.length);
    for (const byte of bytes) output.push(byte);
  }
  function pairs(fields) {
    integer(fields.length);
    for (const [key, value] of fields) { write(key); write(value); }
  }
  function write(value) {
    if (value == null) return tag('0');
    if (value === true) return tag('T');
    if (value === false) return tag('F');
    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value) || value < -(2 ** 30) || value >= 2 ** 30) {
        throw Error('Número fuera del rango de guardado.');
      }
      tag('i'); integer(value); return;
    }
    const isSymbol = value.tag === ':';
    const links = isSymbol ? symbols : objects;
    const prefixes = value.prefixes ?? [];
    const key = isSymbol && prefixes.length === 0 ? value.value : value;
    if (links.has(key)) { tag(isSymbol ? ';' : '@'); integer(links.get(key)); return; }
    for (const prefix of prefixes) {
      tag(prefix.tag);
      if (prefix.tag !== 'I') write(prefix.type);
    }
    links.set(key, links.size);
    tag(value.tag);
    switch (value.tag) {
      case ':': raw(value.bytes ?? encoder.encode(value.value)); break;
      case '"': case 'f': case 'c': case 'm': case 'M': raw(value.bytes); break;
      case '/': raw(value.bytes); output.push(value.flags); break;
      case 'l':
        output.push(value.sign); integer(value.bytes.length / 2);
        for (const byte of value.bytes) output.push(byte);
        break;
      case '[':
        integer(value.items.length);
        for (const item of value.items) write(item);
        break;
      case '{': case '}':
        pairs(value.fields);
        if (value.tag === '}') write(value.defaultValue);
        break;
      case 'o': case 'S': write(value.type); pairs(value.fields); break;
      case 'u': write(value.type); raw(value.bytes); break;
      case 'U': case 'd': write(value.type); write(value.data); break;
      default: throw Error('Tipo de Ruby inválido al exportar.');
    }
    for (const prefix of [...prefixes].reverse()) if (prefix.tag === 'I') pairs(prefix.fields);
  }
  output.push(4, 8);
  write(root);
  return Uint8Array.from(output);
}
