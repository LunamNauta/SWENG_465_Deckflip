// TCGplayer's 400px wide image instead of the 200px one, so a card shown large isn't blurry.
// Used by the Editor's preview and the Pricing screen's card
export function largeImage(imageUrl: string): string {
  return imageUrl.replace('_200w.', '_400w.');
}
