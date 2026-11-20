// Drafts: cards a user entered in the Editor, saved before they're published.
// Data flow: Editor.tsx (DraftInput) -> POST /api/drafts/addDraft -> here -> drafts.repo.ts -> drafts table
//            drafts table -> here (to_draft_response, snake_case -> camelCase) -> Drafts.tsx (Draft)
// Shapes: DraftInput and Draft in frontend/src/types/drafts.ts

import type { Request, Response } from 'express';
import { db_get_existing_card } from '../cards/cards.repo.ts';
import { INVALID_GAME, is_game } from '../../core/games.ts';
import { is_db_id, is_filled, is_uuid } from '../../core/validation.ts';
import { db_create_draft, db_delete_draft, db_get_drafts } from './drafts.repo.ts';
import { EbayServiceError, end_listings_for_draft } from '../ebay/ebay.service.ts';
import type { Draft } from './drafts.repo.ts';
import { logger } from '../../core/logger.ts';

const log = logger('drafts');

// Same lists as the Editor's dropdowns and the CHECKs on the drafts table
const CONDITIONS = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'];
const GRADING_AUTHORITIES = ['PSA', 'BGS', 'CGC'] as const;

// The database uses snake_case, the frontend uses camelCase. Convert before sending a draft back
function to_draft_response(draft: Draft) {
  return {
    id: draft.id,
    game: draft.game,
    cardName: draft.card_name,
    setName: draft.set_name,
    cardNumber: draft.card_number,
    printing: draft.printing,
    tcgplayerId: draft.tcgplayer_id,
    cardsightId: draft.cardsight_id,
    imageUrl: draft.image_url,
    condition: draft.condition,
    language: draft.language,
    gradingAuthority: draft.grading_authority ?? 'None',
    grade: draft.grade,
    certNumber: draft.cert_number,
  };
}

// POST /api/drafts/addDraft - Save a card from the Editor as a draft
// Body matches DraftInput in frontend/src/types/drafts.ts. The card has to be one from the catalog (existing_cards),
// so its name, set, number and image are copied from there. The cardName, setName and cardNumber sent are ignored
export async function post_drafts(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth
  if (!req.body || typeof req.body !== 'object') {
    res.status(400).json({ error: 'Missing request body.' });
    return;
  }
  const { game, tcgplayerId, cardsightId, printing, condition, language, gradingAuthority, grade, certNumber } = req.body;

  if (!is_game(game)) {
    res.status(400).json({ error: INVALID_GAME });
    return;
  }

  // The exact card picked in the Editor's card number field
  if (!is_db_id(tcgplayerId)) {
    res.status(400).json({ error: 'Missing or invalid tcgplayerId. Pick the card from the lists in the Editor.' });
    return;
  }

  // Optional. Only sent when the card was scanned
  if (cardsightId !== undefined && cardsightId !== null && !is_uuid(cardsightId)) {
    res.status(400).json({ error: 'Invalid cardsightId.' });
    return;
  }

  // Optional fields fall back to the same defaults as the Editor form
  if (condition !== undefined && !CONDITIONS.includes(condition)) {
    res.status(400).json({ error: `Invalid condition. Must be one of: ${CONDITIONS.join(', ')}.` });
    return;
  }

  if (language !== undefined && !is_filled(language)) {
    res.status(400).json({ error: 'Invalid language.' });
    return;
  }

  // The catalog only has English Pokemon cards so far (tcgcsv's Pokemon Japan category isn't imported yet)
  if (game === 'Pokemon' && language !== undefined && language.trim() !== 'English') {
    res.status(400).json({ error: 'Only English Pokemon cards are supported for now.' });
    return;
  }

  // The Editor sends 'None' for cards that aren't graded. The database stores that as null
  const isGraded = gradingAuthority !== undefined && gradingAuthority !== null && gradingAuthority !== 'None';
  if (isGraded && !GRADING_AUTHORITIES.includes(gradingAuthority)) {
    res.status(400).json({ error: `Invalid gradingAuthority. Must be None or one of: ${GRADING_AUTHORITIES.join(', ')}.` });
    return;
  }

  if (isGraded && !is_filled(grade)) {
    res.status(400).json({ error: 'Graded cards need a grade.' });
    return;
  }

  try {
    // Strict: only cards that exist in the catalog can be saved
    const card = await db_get_existing_card(tcgplayerId);
    if (card === null || card.game !== game) {
      res.status(400).json({ error: `There's no ${game} card with tcgplayerId ${tcgplayerId} in the card catalog.` });
      return;
    }

    // The printing has to be one this card comes in. Cards TCGplayer hasn't priced list none, so they can only be 'Normal'
    const printings = card.printings.length > 0 ? card.printings : ['Normal'];
    const chosenPrinting: string = printing ?? printings[0];
    if (!printings.includes(chosenPrinting)) {
      res.status(400).json({ error: `Invalid printing. This card comes in: ${printings.join(', ')}.` });
      return;
    }

    const draft = await db_create_draft({
      user_id: userId,
      game,
      card_name: card.card_name,
      set_name: card.set_name,
      card_number: card.card_number,
      printing: chosenPrinting,
      tcgplayer_id: card.tcgplayer_id,
      cardsight_id: cardsightId ?? null,
      image_url: card.image_url,
      condition: condition ?? 'Near Mint',
      language: language?.trim() ?? 'English',
      grading_authority: isGraded ? gradingAuthority : null,
      // Grade and cert number only make sense on a graded card
      grade: isGraded ? grade.trim() : null,
      cert_number: isGraded && is_filled(certNumber) ? certNumber.trim() : null,
    });

    res.status(201).json(to_draft_response(draft));
  }
  catch (err) {
    log.error('Failed to create draft', err);
    res.status(500).json({ error: 'Failed to save draft.' });
  }
}

// GET /api/drafts/getUserDrafts - Get every draft belonging to the logged-in user, newest first
export async function get_drafts(_req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth

  try {
    const drafts = await db_get_drafts(userId);
    res.status(200).json(drafts.map(to_draft_response));
  }
  catch (err) {
    log.error('Failed to get drafts', err);
    res.status(500).json({ error: 'Failed to get drafts.' });
  }
}

// DELETE /api/drafts/deleteDraft/:id - Delete one of the logged-in user's drafts
export async function delete_draft(req: Request, res: Response): Promise<void> {
  const userId: number = res.locals.userId; // Set by requireAuth

  // :id in the URL, e.g. /api/drafts/deleteDraft/4 gives req.params.id = '4'
  const draftId = Number(req.params.id);
  if (!is_db_id(draftId)) {
    res.status(400).json({ error: 'Invalid draft id.' });
    return;
  }

  try {
    // A card live on eBay has to come down first. Deleting the draft but leaving the listing up would mean someone can buy
    // a card the seller no longer tracks. If eBay can't take it down, the draft is kept, so it's still on screen to deal with.
    // Does nothing (and doesn't call eBay) for a draft that was never listed
    await end_listings_for_draft(userId, draftId);

    const deleted = await db_delete_draft(draftId, userId);

    // Same answer whether the draft doesn't exist or belongs to someone else,
    // so users can't find out which draft ids other people have
    if (deleted === null) {
      res.status(404).json({ error: 'Draft not found.' });
      return;
    }

    res.status(200).json(to_draft_response(deleted));
  }
  catch (err) {
    if (err instanceof EbayServiceError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    log.error('Failed to delete draft', err);
    res.status(500).json({ error: 'Failed to delete draft.' });
  }
}
