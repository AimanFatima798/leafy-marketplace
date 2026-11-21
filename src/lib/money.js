export function decimalToMinorUnits(value) {
  const normalized = String(value);
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new TypeError(`Invalid decimal money value: ${normalized}`);
  }
  const [whole, fraction = ''] = normalized.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function minorUnitsToDecimal(value) {
  const amount = BigInt(value);
  const whole = amount / 100n;
  const fraction = String(amount % 100n).padStart(2, '0');
  return `${whole}.${fraction}`;
}

export function calculateLineTotal(unitPrice, quantity) {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new TypeError('Quantity must be a positive integer');
  }
  return decimalToMinorUnits(unitPrice) * BigInt(quantity);
}
