// Reading the dollar amounts typed into the offer and counter forms, and comparing them to the asking price
import { money } from './formatHelpers';

// Typed dollars rounded to cents, or null if it isn't an amount the backend takes ($0.01 to $99,999.99)
export function readDollars(text: string): number | null {
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value)) return null;
  const dollars = Math.round(value * 100) / 100;
  return dollars >= 0.01 && dollars <= 99999.99 ? dollars : null;
}

// How an amount compares to the asking price, e.g. '$8.00 below asking (16% off)'. Null when there's no asking price
export function compareToAsking(dollars: number, asking: number | null): string | null {
  if (asking === null || asking <= 0) return null;
  const difference = Math.round((dollars - asking) * 100) / 100;
  if (difference === 0) return 'The same as the asking price.';
  if (difference > 0) return `${money(difference)} above asking.`;
  return `${money(-difference)} below asking (${Math.round((-difference / asking) * 100)}% off).`;
}
