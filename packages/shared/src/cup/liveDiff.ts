/**
 * How a topic of the cup's live data changes on the wire: a list of ops, each
 * one value set at a path. The server finds them with `diff`; a client applies
 * them with `applyOps` and knows nothing of what the data means.
 *
 * A list is changed item by item only while its length stays; an object only
 * while its keys stay. Otherwise it is sent whole. So there is no "remove" op,
 * and a client needs no rule but "set this here". A list or object whose
 * changes would take more bytes than the thing itself is sent whole too.
 */

/**
 * What a topic is made of: what `JSON.parse` gives. Typed as `unknown` so a
 * topic's own interface can be passed as it is; nothing here reads more of a
 * value than whether it is a list, an object, or neither.
 */
export type LiveValue = unknown;

/** One step of a key path: a key of an object or an index of a list. */
export type LiveKey = string | number;

/** Set `v` at path `p`. The empty path is the whole value. */
export interface LiveOp {
  readonly p: readonly LiveKey[];
  readonly v: LiveValue;
}

type LiveObject = { readonly [key: string]: LiveValue };

const isObject = (value: LiveValue): value is LiveObject => value !== null && typeof value === "object" && !Array.isArray(value);
const isList = (value: LiveValue): value is readonly LiveValue[] => Array.isArray(value);

/** The ops that turn `before` into `after`; none when they are equal. */
export function diff(before: LiveValue, after: LiveValue): LiveOp[] {
  const ops: LiveOp[] = [];
  walk(before, after, [], ops);
  return ops;
}

function walk(before: LiveValue, after: LiveValue, path: LiveKey[], ops: LiveOp[]): void {
  const changes: LiveOp[] = [];
  if (isList(before) && isList(after) && before.length === after.length) {
    before.forEach((item, index) => walk(item, after[index], [...path, index], changes));
  } else if (isObject(before) && isObject(after) && sameKeys(before, after)) {
    for (const key of Object.keys(before)) {
      walk(before[key], after[key], [...path, key], changes);
    }
  } else if (before !== after) {
    // Two lists or objects that get here differ in length or keys: never equal.
    ops.push({ p: path, v: after });
    return;
  }
  ops.push(...shorter(changes, { p: path, v: after }));
}

/** The changes of a list or object, or the list or object whole where that is shorter on the wire. */
function shorter(changes: LiveOp[], whole: LiveOp): LiveOp[] {
  if (changes.length < 2 || JSON.stringify(whole).length >= JSON.stringify(changes).length) {
    return changes;
  }
  return [whole];
}

function sameKeys(a: LiveObject, b: LiveObject): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key));
}

/** `data` with every op applied, in order. `data` itself is left as it was. */
export function applyOps(data: LiveValue, ops: readonly LiveOp[]): LiveValue {
  return ops.reduce((value, op) => setAt(value, op.p, op.v), data);
}

function setAt(value: LiveValue, path: readonly LiveKey[], next: LiveValue): LiveValue {
  if (path.length === 0) {
    return next;
  }
  const [key, ...rest] = path as [LiveKey, ...LiveKey[]];
  if (isList(value) && typeof key === "number") {
    const copy = [...value];
    copy[key] = setAt(copy[key] ?? null, rest, next);
    return copy;
  }
  if (isObject(value) && typeof key === "string") {
    return { ...value, [key]: setAt(value[key] ?? null, rest, next) };
  }
  throw new Error("An op names a path the value does not have.");
}
