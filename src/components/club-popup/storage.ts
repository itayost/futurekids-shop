import { CLUB_POPUP_STORAGE_KEY, parseClubPopupState, type ClubPopupState } from '@/lib/club-popup';

export function readState(): ClubPopupState | null {
  try {
    return parseClubPopupState(localStorage.getItem(CLUB_POPUP_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeState(state: ClubPopupState): void {
  try {
    localStorage.setItem(CLUB_POPUP_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable (e.g. private mode) - the popup will simply
    // reappear on the next visit.
  }
}
