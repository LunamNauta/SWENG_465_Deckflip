// integrations/ebay/listing.ts: turns a draft into an eBay listing. Pure functions, so every rule is checked directly.
// A mistake here means a listing eBay rejects, or one that misdescribes the card to a buyer.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  build_aspects, build_description, build_listing, build_title, clean_set_name, format_price, inventory_item_payload,
  large_image_url, offer_payload, price_problem, sku_for, MAX_PRICE, MIN_PRICE,
} from '../../src/integrations/ebay/listing.ts';
import type { ListingDraft } from '../../src/integrations/ebay/listing.ts';
import { CCG_CATEGORY_ID, MAX_TITLE_LENGTH } from '../../src/integrations/ebay/constants.ts';

function draft(overrides: Partial<ListingDraft> = {}): ListingDraft {
  return {
    id: 42,
    game: 'Pokemon',
    cardName: 'Charizard ex',
    setName: 'SV03: Obsidian Flames',
    cardNumber: '125/197',
    printing: 'Holofoil',
    imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/528771_200w.jpg',
    condition: 'Near Mint',
    language: 'English',
    gradingAuthority: null,
    grade: null,
    certNumber: null,
    ...overrides,
  };
}

describe('clean_set_name', () => {
  it('drops TCGplayer set codes', () => {
    assert.equal(clean_set_name('SV03: Obsidian Flames'), 'Obsidian Flames');
    assert.equal(clean_set_name('SWSH12: Silver Tempest'), 'Silver Tempest');
  });

  it('leaves names whose prefix is not a code', () => {
    assert.equal(clean_set_name('Magic: The Gathering'), 'Magic: The Gathering');
    assert.equal(clean_set_name('Base Set'), 'Base Set');
    assert.equal(clean_set_name('  Base Set  '), 'Base Set');
  });

  it('keeps the whole name if dropping the code would leave nothing', () => {
    assert.equal(clean_set_name('SV03:'), 'SV03:');
  });
});

describe('build_title', () => {
  it('puts the details buyers search for in a stable order', () => {
    assert.equal(build_title(draft()), 'Charizard ex 125/197 Obsidian Flames Holo Pokémon TCG NM');
  });

  it('never exceeds the 80 character limit, and always keeps the card name', () => {
    const long = draft({ cardName: 'A'.repeat(60), setName: 'B'.repeat(40) });
    const title = build_title(long);
    assert.ok(title.length <= MAX_TITLE_LENGTH, `${title.length} chars`);
    assert.ok(title.startsWith('A'.repeat(60)));
  });

  it('cuts a card name that is itself longer than the limit', () => {
    const title = build_title(draft({ cardName: 'X'.repeat(200) }));
    assert.equal(title.length, MAX_TITLE_LENGTH);
  });

  it('drops the least important details first when space runs out', () => {
    const title = build_title(draft({ cardName: 'Some Very Long Card Name That Takes A Lot Of The Space ex', setName: 'SV03: Obsidian Flames' }));
    assert.ok(title.length <= MAX_TITLE_LENGTH);
    assert.ok(title.includes('125/197'), 'the card number is kept before the game tag');
  });

  it('shows the grade for a graded card, and the language when it is not English', () => {
    const title = build_title(draft({ gradingAuthority: 'PSA', grade: '10', language: 'Japanese' }));
    assert.ok(title.includes('PSA 10'));
    assert.ok(title.includes('Japanese'));
  });

  it('writes Magic as MTG, and leaves a plain card with no finish tag', () => {
    const title = build_title(draft({ game: 'Magic', printing: 'Normal', cardName: 'Black Lotus', setName: 'Alpha', cardNumber: null }));
    assert.equal(title, 'Black Lotus Alpha MTG NM');
  });
});

describe('build_aspects (item specifics)', () => {
  it('fills the known fields', () => {
    assert.deepEqual(build_aspects(draft()), {
      Game: ['Pokémon TCG'],
      Set: ['Obsidian Flames'],
      'Card Name': ['Charizard ex'],
      Language: ['English'],
      Finish: ['Holo'],
      'Card Number': ['125/197'],
    });
  });

  it('maps finishes: reverse holo, foil, regular', () => {
    assert.deepEqual(build_aspects(draft({ printing: 'Reverse Holofoil' })).Finish, ['Reverse Holo']);
    assert.deepEqual(build_aspects(draft({ game: 'Magic', printing: 'Foil' })).Finish, ['Foil']);
    assert.deepEqual(build_aspects(draft({ printing: 'Normal' })).Finish, ['Regular']);
  });

  it('marks 1st Edition, and omits the card number when there is none', () => {
    const aspects = build_aspects(draft({ printing: '1st Edition Holofoil', cardNumber: null }));
    assert.deepEqual(aspects.Features, ['1st Edition']);
    assert.equal('Card Number' in aspects, false);
  });

  it('falls back to English when the language is blank', () => {
    assert.deepEqual(build_aspects(draft({ language: '  ' })).Language, ['English']);
  });
});

describe('condition: graded cards', () => {
  it('lists a graded card as LIKE_NEW with the grader and grade descriptors', () => {
    const listing = build_listing(draft({ gradingAuthority: 'PSA', grade: '10', certNumber: '12345678' }));
    assert.equal(listing.condition, 'LIKE_NEW');
    assert.equal(listing.conditionLabel, 'Graded: PSA 10');
    assert.deepEqual(listing.conditionDescriptors, [
      { name: '27501', values: ['275010'] },
      { name: '27502', values: ['275020'] },
      { name: '27503', additionalInfo: '12345678' },
    ]);
    assert.deepEqual(listing.problems, []);
  });

  it('knows the three graders', () => {
    const ids = (['PSA', 'BGS', 'CGC'] as const).map((grader) => build_listing(draft({ gradingAuthority: grader, grade: '9' })).conditionDescriptors[0]!.values![0]);
    assert.deepEqual(ids, ['275010', '275013', '275015']);
  });

  it('understands the many ways graders write a grade', () => {
    const grade_of = (grade: string) => build_listing(draft({ gradingAuthority: 'PSA', grade })).conditionDescriptors.find((d) => d.name === '27502')?.values?.[0];
    assert.equal(grade_of('9.5'), '275021');
    assert.equal(grade_of('GEM MT 10'), '275020');
    assert.equal(grade_of('Pristine 10'), '275020');
    assert.equal(grade_of('9.0'), '275022'); // 9.0 is the same grade as 9
    assert.equal(grade_of('1'), '2750218');
    assert.equal(grade_of('Authentic'), '2750219');
  });

  it('reports a problem, not a guess, for a grade eBay does not have', () => {
    const missing = build_listing(draft({ gradingAuthority: 'PSA', grade: null }));
    assert.deepEqual(missing.problems, ['This card is graded but has no grade.']);
    const odd = build_listing(draft({ gradingAuthority: 'PSA', grade: '11' }));
    assert.equal(odd.problems.length, 1);
    assert.match(odd.problems[0]!, /no grade "11"/);
    assert.equal(build_listing(draft({ gradingAuthority: 'PSA', grade: 'ungradeable' })).problems.length, 1);
  });

  it('leaves off a certification number that is too long, and says so', () => {
    const listing = build_listing(draft({ gradingAuthority: 'CGC', grade: '9', certNumber: '1'.repeat(31) }));
    assert.equal(listing.conditionDescriptors.some((d) => d.name === '27503'), false);
    assert.equal(listing.warnings.length > 0, true);
    assert.deepEqual(listing.problems, []);
  });
});

describe('condition: ungraded cards', () => {
  it('maps each condition to eBay card-game ids', () => {
    const id_of = (condition: string) => build_listing(draft({ condition })).conditionDescriptors[0]?.values?.[0];
    assert.equal(id_of('Near Mint'), '400010');
    assert.equal(id_of('Lightly Played'), '400015');
    assert.equal(id_of('Moderately Played'), '400016');
    assert.equal(id_of('Heavily Played'), '400017');
  });

  it('lists ungraded cards as USED_VERY_GOOD', () => {
    assert.equal(build_listing(draft()).condition, 'USED_VERY_GOOD');
    assert.equal(build_listing(draft()).conditionLabel, 'Ungraded: Near Mint or Better');
  });

  it('lists Damaged as Heavily Played, warns, and tells the buyer in the description', () => {
    const listing = build_listing(draft({ condition: 'Damaged' }));
    assert.equal(listing.conditionDescriptors[0]?.values?.[0], '400017');
    assert.equal(listing.warnings.some((w) => /Damaged/.test(w)), true);
    assert.match(listing.description, /This card is damaged/);
  });

  it('reports a problem for a condition eBay has no equivalent for', () => {
    const listing = build_listing(draft({ condition: 'Mint-ish' }));
    assert.deepEqual(listing.problems, ['eBay has no card condition for "Mint-ish".']);
  });
});

describe('build_listing: title, photos and category', () => {
  it('uses the generated title and the sku DF<id>', () => {
    const listing = build_listing(draft());
    assert.equal(listing.sku, 'DF42');
    assert.equal(listing.title, build_title(draft()));
    assert.equal(listing.categoryId, CCG_CATEGORY_ID);
  });

  it('accepts the seller own title if it fits, and rejects one that is empty or too long', () => {
    assert.equal(build_listing(draft(), { title: '  My own title  ' }).title, 'My own title');
    assert.deepEqual(build_listing(draft(), { title: '   ' }).problems, ['The title is empty.']);
    const long = build_listing(draft(), { title: 'x'.repeat(81) });
    assert.match(long.problems[0]!, /81 characters/);
  });

  it('uses the catalog image, enlarged, as a stock photo, with a warning', () => {
    const listing = build_listing(draft());
    assert.deepEqual(listing.imageUrls, ['https://tcgplayer-cdn.tcgplayer.com/product/528771_in_1000x1000.jpg']);
    assert.equal(listing.usesStockPhoto, true);
    assert.equal(listing.warnings.some((w) => /stock card image/.test(w)), true);
    assert.match(listing.description, /stock image/);
  });

  it('prefers the seller own photos, and checks them', () => {
    const own = build_listing(draft(), { imageUrls: ['https://photos.test/a.jpg', 'https://photos.test/b.jpg'] });
    assert.deepEqual(own.imageUrls, ['https://photos.test/a.jpg', 'https://photos.test/b.jpg']);
    assert.equal(own.usesStockPhoto, false);
    assert.deepEqual(own.problems, []);

    assert.equal(build_listing(draft(), { imageUrls: ['http://insecure.test/a.jpg'] }).problems.length, 1);
    assert.equal(build_listing(draft(), { imageUrls: ['not a url'] }).problems.length, 1);
    assert.equal(build_listing(draft(), { imageUrls: ['https://x.test/' + 'a'.repeat(500)] }).problems.length, 1);
    const tooMany = build_listing(draft(), { imageUrls: Array.from({ length: 25 }, (_, i) => `https://x.test/${i}.jpg`) });
    assert.match(tooMany.problems.join(' '), /24 photos/);
  });

  it('cannot be listed with no photo at all', () => {
    const listing = build_listing(draft({ imageUrl: null }));
    assert.deepEqual(listing.problems, ['This card has no image, and eBay needs at least one photo.']);
  });

  it('collects every problem at once, so the screen can show them together', () => {
    const listing = build_listing(draft({ imageUrl: null, condition: 'Nope', gradingAuthority: null }), { title: '' });
    assert.equal(listing.problems.length, 3);
  });
});

describe('large_image_url', () => {
  it('asks for the 1000px copy of a 200w or 400w TCGplayer image', () => {
    assert.equal(large_image_url('https://x/1_200w.jpg'), 'https://x/1_in_1000x1000.jpg');
    assert.equal(large_image_url('https://x/1_400w.jpg'), 'https://x/1_in_1000x1000.jpg');
  });

  it('passes any other URL through unchanged', () => {
    assert.equal(large_image_url('https://x/other.png'), 'https://x/other.png');
  });
});

describe('build_description', () => {
  it('escapes HTML in seller-controlled text, so a card named A<B cannot break the page', () => {
    const html = build_description(draft({ cardName: 'A<B & "C"' }), 'A<B & "C" title', 'Ungraded', false);
    assert.ok(!html.includes('<B'));
    assert.ok(html.includes('A&lt;B &amp; &quot;C&quot;'));
  });

  it('includes the certification number only for graded cards', () => {
    const graded = build_description(draft({ gradingAuthority: 'PSA', grade: '9', certNumber: '777' }), 't', 'Graded: PSA 9', false);
    assert.match(graded, /Certification number:<\/strong> 777/);
    const raw = build_description(draft({ certNumber: '777' }), 't', 'Ungraded', false);
    assert.ok(!raw.includes('Certification number'));
  });
});

describe('payloads sent to eBay', () => {
  it('describes one copy of the item', () => {
    const listing = build_listing(draft());
    const payload = inventory_item_payload(listing);
    assert.equal(payload.availability.shipToLocationAvailability.quantity, 1);
    assert.equal(payload.condition, 'USED_VERY_GOOD');
    assert.equal(payload.product.title, listing.title);
    assert.deepEqual(payload.product.imageUrls, listing.imageUrls);
  });

  it('sells at a fixed price, good til cancelled, one copy, with the price as a two-decimal string', () => {
    const listing = build_listing(draft());
    const policies = { fulfillmentPolicyId: 'f1', paymentPolicyId: 'p1', returnPolicyId: 'r1' };
    const payload = offer_payload(listing, { price: 42.5, marketplaceId: 'EBAY_US', merchantLocationKey: 'loc-1', policies });
    assert.equal(payload.sku, 'DF42');
    assert.equal(payload.format, 'FIXED_PRICE');
    assert.equal(payload.listingDuration, 'GTC');
    assert.equal(payload.availableQuantity, 1);
    assert.deepEqual(payload.pricingSummary, { price: { currency: 'USD', value: '42.50' } });
    assert.deepEqual(payload.listingPolicies, { fulfillmentPolicyId: 'f1', paymentPolicyId: 'p1', returnPolicyId: 'r1' });
    assert.equal(payload.merchantLocationKey, 'loc-1');
  });

  it('formats prices with two decimals', () => {
    assert.equal(format_price(5), '5.00');
    assert.equal(format_price(0.1 + 0.2), '0.30');
    assert.equal(format_price(1234.567), '1234.57');
  });

  it('makes the same sku for the same draft, so a retry updates the half-made listing', () => {
    assert.equal(sku_for(7), 'DF7');
    assert.equal(sku_for(7), sku_for(7));
  });
});

describe('price_problem', () => {
  it('accepts prices in range, including both limits', () => {
    for (const ok of [MIN_PRICE, 1, 42.5, MAX_PRICE]) assert.equal(price_problem(ok), null, String(ok));
  });

  it('rejects missing, non-numeric, too low and too high prices', () => {
    for (const bad of [undefined, null, '5', NaN, Infinity]) assert.match(price_problem(bad)!, /missing or not a number/);
    assert.match(price_problem(0.5)!, /lowest price is \$0\.99/);
    assert.match(price_problem(0)!, /lowest price/);
    assert.match(price_problem(-3)!, /lowest price/);
    assert.match(price_problem(1_200_000)!, /probably a typo/);
  });
});
