// integrations/tcgcsv.ts split_name: TCGplayer product names carry the version, collector number and translations.
// The card catalog's names come from this, and every search depends on them.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { quiet_app } from '../helpers/mocks.ts';

await quiet_app();
const { split_name } = await import('../../src/integrations/tcgcsv.ts');

describe('split_name', () => {
  // The examples from the comment above the function, which says what each form means
  const cases: [string, string, string | null][] = [
    ['Charizard ex - 223/197', 'Charizard ex', null],
    ['Charizard (Black Dot Error)', 'Charizard', 'Black Dot Error'],
    ['Lumra, Bellow of the Woods (Borderless) (0342)', 'Lumra, Bellow of the Woods', 'Borderless'],
    ['Alolan Raichu - SM72 (Prerelease) [Staff]', 'Alolan Raichu', 'Prerelease, Staff'],
    ['Rare Candy - 2010 (Michael Pramawat)', 'Rare Candy', '2010, Michael Pramawat'],
    ['Abbey Gargoyles - 1996 Bertrand Lestree (HML) (SB)', 'Abbey Gargoyles', '1996 Bertrand Lestree, HML, SB'],
    ["Aether Shockwave (French) - \"Onde de choc d'Aether\"", 'Aether Shockwave', 'French'],
  ];

  for (const [full, cardName, variant] of cases) {
    it(`${full}  ->  ${cardName}${variant ? ` [${variant}]` : ''}`, () => {
      assert.deepEqual(split_name(full), { cardName, variant });
    });
  }

  it('leaves a plain name alone', () => {
    assert.deepEqual(split_name('Pikachu'), { cardName: 'Pikachu', variant: null });
    assert.deepEqual(split_name('  Pikachu  '), { cardName: 'Pikachu', variant: null });
  });

  it('leaves names whose dash is part of the real name', () => {
    assert.deepEqual(split_name("'Tis But a Scratch! - Dismember"), { cardName: "'Tis But a Scratch! - Dismember", variant: null });
  });

  it('never returns an empty name', () => {
    assert.equal(split_name('(Promo)').cardName, '(Promo)');
  });
});
