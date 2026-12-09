// Turns an inventory card into the draft eBay lists from.
//
// Deckflip keeps a card in two places. The inventory (what Inventory, Publisher and Overview show) has one row per user, with a
// parallel array per field. The drafts table (what the Editor writes) keeps the condition, language and grading details, one row
// per card. Only the Editor creates both. Search and Collector add to the inventory alone, so those cards have no draft, yet the
// Publisher still lists them. eBay lists from a draft, so it uses this to make one from the inventory card when none exists.
//
// Pure functions, no database, so the rules can be tested alone.

import { is_game } from '../../core/games.ts';
import type { Inventory } from '../inventories/inventories.repo.ts';
import type { NewDraft } from '../drafts/drafts.repo.ts';

// Same list as the CHECK on drafts.condition, and the Editor's dropdown
const CONDITIONS = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'];
const AUTHORITIES = ['PSA', 'BGS', 'CGC'] as const;
type Authority = (typeof AUTHORITIES)[number];

// The inventory keeps one text for both: the condition ('Near Mint') or, for a graded card, the company and grade ('PSA 10')
export interface ParsedGrade {
  condition: string;
  gradingAuthority: Authority | null;
  grade: string | null;
}

export function parse_inventory_grade(text: string | null | undefined): ParsedGrade {
  const value = (text ?? '').trim();

  const graded = /^(PSA|BGS|CGC)\s+(\S.*)$/i.exec(value);
  if (graded) {
    // A graded card is described by its grade, not its condition. 'Near Mint' is the Editor's own default for it
    return { condition: 'Near Mint', gradingAuthority: graded[1]!.toUpperCase() as Authority, grade: graded[2]!.trim() };
  }

  const condition = CONDITIONS.find((name) => name.toLowerCase() === value.toLowerCase());
  return { condition: condition ?? 'Near Mint', gradingAuthority: null, grade: null };
}

// Whether the inventory calls this card a draft (Search and Collector save 'Draft', Publisher saves 'published')
const is_draft_status = (status: string | undefined): boolean => (status ?? 'draft').toLowerCase() === 'draft';

/*
 * The draft to make for a card in the user's inventory, or null if there isn't one to make: no such card, the card isn't
 * a draft any more (already published), or its game isn't one eBay listing supports.
 *
 * @param inventory The user's inventory row, or null if they have none
 * @param tcgplayerId The card, as the Publisher sends it
 * @param printing The printing; TCGplayer gives every printing the same id, so both pick the card
 */
export function draft_from_inventory(inventory: Inventory | null, userId: number, tcgplayerId: number, printing: string): NewDraft | null {
  if (!inventory?.cardId) return null;

  const index = inventory.cardId.findIndex(
    (id, i) => Number(id) === tcgplayerId && (inventory.printing?.[i] ?? '') === printing && is_draft_status(inventory.status?.[i]),
  );
  if (index < 0) return null;

  const game = inventory.game?.[index];
  if (!is_game(game)) return null;

  const { condition, gradingAuthority, grade } = parse_inventory_grade(inventory.grade?.[index]);
  return {
    user_id: userId,
    game,
    card_name: inventory.cardName?.[index] ?? '',
    set_name: inventory.setName?.[index] ?? '',
    card_number: inventory.cardNumber?.[index] || null,
    printing: inventory.printing?.[index] || 'Normal',
    tcgplayer_id: tcgplayerId,
    cardsight_id: null, // The inventory doesn't keep CardSight's id
    image_url: inventory.cardImage?.[index] || null,
    condition,
    language: 'English',
    grading_authority: gradingAuthority,
    grade,
    cert_number: null,
  };
}
