// Pure functions for working with caught errors

// The message from anything that was thrown. catch gives unknown, since JavaScript can throw any value
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
