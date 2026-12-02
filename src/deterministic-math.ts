// Native libm results differ across JS engines by a few ULPs, which changes
// collision/index ordering. Shared replay uses the same binary64 evaluations.
const PI = Math.PI, HALF_PI = PI / 2, LN2 = 0.6931471805599453;
const bits = new DataView(new ArrayBuffer(8));

function angle(value: number): number {
  const wrapped = value % (2 * PI);
  return wrapped > PI ? wrapped - 2 * PI : wrapped < -PI ? wrapped + 2 * PI : wrapped;
}

export function sin(value: number): number {
  let x = angle(value);
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  let term = x, sum = x;
  for (let n = 1; n <= 11; n++) { term *= -x * x / (2 * n * (2 * n + 1)); sum += term; }
  return sum;
}

export function cos(value: number): number {
  let x = angle(value), sign = 1;
  if (x > HALF_PI) { x = PI - x; sign = -1; }
  else if (x < -HALF_PI) { x = -PI - x; sign = -1; }
  let term = 1, sum = 1;
  for (let n = 1; n <= 11; n++) { term *= -x * x / ((2 * n - 1) * 2 * n); sum += term; }
  return sign * sum;
}

function atan(value: number): number {
  if (value > 1) return HALF_PI - atan(1 / value);
  const shifted = value > 0.41421356237309503;
  const x = shifted ? (value - 1) / (value + 1) : value;
  let term = x, sum = x;
  for (let n = 1; n <= 24; n++) { term *= -x * x; sum += term / (2 * n + 1); }
  return (shifted ? PI / 4 : 0) + sum;
}

export function atan2(y: number, x: number): number {
  const negative = y < 0 || Object.is(y, -0);
  const a = x === 0 ? (y === 0 ? 0 : HALF_PI) : atan(Math.abs(y / x));
  const result = x < 0 || Object.is(x, -0) ? PI - a : a;
  return negative ? -result : result;
}

export function exp(value: number): number {
  if (value < -745) return 0;
  const power = Math.round(value / LN2), x = value - power * LN2;
  let term = 1, sum = 1;
  for (let n = 1; n <= 20; n++) { term *= x / n; sum += term; }
  return sum * 2 ** power;
}

function log(value: number): number {
  let correction = 0;
  if (value < 2 ** -1022) { value *= 2 ** 52; correction = -52; }
  bits.setFloat64(0, value);
  const high = bits.getUint32(0);
  let power = ((high >>> 20) & 2047) - 1023 + correction;
  bits.setUint32(0, (high & 0xfffff) | (1023 << 20));
  let fraction = bits.getFloat64(0);
  if (fraction > Math.SQRT2) { fraction /= 2; power++; }
  const x = (fraction - 1) / (fraction + 1);
  let term = x, sum = x;
  for (let n = 1; n <= 16; n++) { term *= x * x; sum += term / (2 * n + 1); }
  return 2 * sum + power * LN2;
}

export function pow(base: number, exponent: number): number {
  if (exponent === 0) return 1;
  if (base === 0) return exponent > 0 ? 0 : Infinity;
  if (Number.isInteger(exponent) && exponent >= 0 && exponent <= 8) {
    let result = 1;
    for (let n = 0; n < exponent; n++) result *= base;
    return result;
  }
  return exp(log(base) * exponent);
}

export function hypot(x: number, y: number): number {
  const scale = Math.max(Math.abs(x), Math.abs(y));
  if (!scale) return 0;
  const a = x / scale, b = y / scale;
  return scale * Math.sqrt(a * a + b * b);
}
