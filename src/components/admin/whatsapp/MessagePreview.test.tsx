// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MARKETING_FOOTER_TEXT } from '@/lib/whatsapp/consent-text';
import { MessagePreview } from './MessagePreview';

afterEach(cleanup);

const follows = (first: Element, second: Element) =>
  (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe('MessagePreview', () => {
  it('shows the footer that every message gets, between the text and the buttons', () => {
    render(<MessagePreview body="יש ספר חדש" imageUrl={null} buttonLabel="לספר" />);
    const footer = screen.getByText(MARKETING_FOOTER_TEXT);
    expect(follows(screen.getByText('יש ספר חדש'), footer)).toBe(true);
    expect(follows(footer, screen.getByText('לספר'))).toBe(true);
    expect(follows(footer, screen.getByText('הסרה מרשימה'))).toBe(true);
  });

  it('shows it for an empty message without a link button too', () => {
    render(<MessagePreview body="" imageUrl={null} buttonLabel="" />);
    expect(screen.getByText(MARKETING_FOOTER_TEXT)).toBeTruthy();
  });
});
