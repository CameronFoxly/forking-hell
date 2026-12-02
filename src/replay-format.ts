export type Decoder<T> = (value: unknown) => T;
export const fail = (): never => { throw new Error('Invalid replay data'); };
export const numeric: Decoder<number> = value => typeof value === 'number' && Number.isFinite(value) ? value : fail();
export const integer = (min = 0, max = Number.MAX_SAFE_INTEGER): Decoder<number> => value => {
  const n = numeric(value);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : fail();
};
export const text: Decoder<string> = value => typeof value === 'string' && value.length <= 256 ? value : fail();
export const boolean: Decoder<boolean> = value => typeof value === 'boolean' ? value : fail();
export const choice = <T extends string | number>(...allowed: T[]): Decoder<T> =>
  value => allowed.some(item => item === value) ? value as T : fail();
export const nullable = <T>(decode: Decoder<T>): Decoder<T | null> => value => value === null ? null : decode(value);
export const optional = <T>(decode: Decoder<T>): Decoder<T | undefined> => value => value === undefined ? undefined : decode(value);
export const list = <T>(decode: Decoder<T>, max = 100000): Decoder<T[]> => value =>
  Array.isArray(value) && value.length <= max ? value.map(decode) : fail();
export const pair = <A, B>(a: Decoder<A>, b: Decoder<B>): Decoder<[A, B]> => value =>
  Array.isArray(value) && value.length === 2 ? [a(value[0]), b(value[1])] : fail();
type Decoded<S extends Record<string, Decoder<unknown>>> =
  { [K in keyof S as undefined extends ReturnType<S[K]> ? never : K]: ReturnType<S[K]> } &
  { [K in keyof S as undefined extends ReturnType<S[K]> ? K : never]?: ReturnType<S[K]> };
export const object = <S extends Record<string, Decoder<unknown>>>(shape: S): Decoder<Decoded<S>> => value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  const source = value as Record<string, unknown>;
  if (Object.keys(source).some(key => !Object.hasOwn(shape, key))) return fail();
  const result = Object.fromEntries(Object.entries(shape).map(([key, decode]) => [key, decode(source[key])]));
  return result as Decoded<S>;
};

export function parseBounded(source: string, bytes: number, sentinels = false): unknown {
  if (typeof source !== 'string' || source.length > bytes || new TextEncoder().encode(source).length > bytes) throw new Error('Replay byte limit exceeded');
  return JSON.parse(source, (_key, value: unknown) => {
    if (sentinels && value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, '$float')) {
      if (Object.keys(value).length !== 1) return fail();
      const tag = (value as Record<string, unknown>).$float;
      if (tag === '-Infinity') return -Infinity;
      if (tag === 'Infinity') return Infinity;
      if (tag === '-0') return -0;
      return fail();
    }
    return value;
  });
}

export function encodeNumbers(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      return Object.fromEntries(Object.keys(item).sort().map(key => [key, (item as Record<string, unknown>)[key]]));
    }
    if (typeof item !== 'number') return item;
    if (Number.isNaN(item)) throw new Error('Invalid checkpoint number');
    return Object.is(item, -0) ? { $float: '-0' } : !Number.isFinite(item) ? { $float: String(item) } : item;
  });
}
