// Pure functions that turn values into display text

// Format a number as US dollars, e.g. 3180 -> '$3,180.00'
export function money(value: number): string {
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}
