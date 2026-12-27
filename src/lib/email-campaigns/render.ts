// Builds one marketing email for one club member: HTML (table layout, inline
// styles, as the welcome email) and a plain-text twin, plus the one-click
// unsubscribe headers. Pure, so it is unit tested.

import { escapeHtml } from '../welcome-email';
import { applyName, fullSubject } from './content';
import { SHOP_NAME_LINE, SHOP_POSTAL_ADDRESS, SHOP_SITE } from './shop';
import type { EmailContent } from './types';

const INK = '#545454';
const CREAM = '#fefce8';
const PINK = '#ec4899';
const FONT = 'Arial,Helvetica,sans-serif';
const REASON_LINE = 'קיבלת את המייל כי אישרת לקבל עדכונים מ-KidCode.';
const UNSUBSCRIBE_LABEL = 'להסרה מרשימת התפוצה';

export interface RenderInput {
  content: EmailContent;
  firstName: string;
  links: { click: string; unsubscribe: string };
  kind: 'real' | 'test';
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
}

function paragraphsOf(body: string): string[] {
  return body
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

function footerLines(): string[] {
  const lines = [SHOP_NAME_LINE];
  if (SHOP_POSTAL_ADDRESS.trim() !== '') lines.push(SHOP_POSTAL_ADDRESS.trim());
  lines.push(SHOP_SITE, REASON_LINE);
  return lines;
}

function imageHtml(imageUrl: string | null, alt: string): string {
  if (!imageUrl) return '';
  return `<tr>
<td style="border-bottom:4px solid ${INK};">
<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(alt)}" width="512" border="0" style="display:block;width:100%;max-width:512px;height:auto;">
</td>
</tr>`;
}

function paragraphHtml(paragraph: string): string {
  const inner = escapeHtml(paragraph).replace(/\n/g, '<br>');
  return `<p style="margin:0 0 16px;font-size:16px;line-height:1.7;">${inner}</p>`;
}

function buildHtml(args: {
  subject: string;
  preheader: string;
  headline: string;
  paragraphs: string[];
  buttonLabel: string;
  imageUrl: string | null;
  links: RenderInput['links'];
}): string {
  const { links } = args;
  const footer = footerLines().map(escapeHtml).join('<br>');
  return `<!DOCTYPE html>
<html dir="rtl" lang="he">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(args.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${CREAM};direction:rtl;text-align:right;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${CREAM};font-size:1px;line-height:1px;">${escapeHtml(args.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${CREAM};padding:24px 0;">
<tr>
<td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#ffffff;border:4px solid ${INK};border-radius:24px;overflow:hidden;">
${imageHtml(args.imageUrl, args.headline)}
<tr>
<td style="padding:28px 24px;font-family:${FONT};color:${INK};">
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;font-weight:bold;">${escapeHtml(args.headline)}</h1>
${args.paragraphs.map(paragraphHtml).join('\n')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr>
<td align="center" style="padding:8px 0 4px;">
<a href="${escapeHtml(links.click)}" style="display:inline-block;background-color:${PINK};color:#ffffff;font-family:${FONT};font-size:17px;font-weight:bold;text-decoration:none;border:3px solid ${INK};border-radius:12px;padding:14px 36px;">${escapeHtml(args.buttonLabel)}</a>
</td>
</tr>
</table>
</td>
</tr>
<tr>
<td style="background-color:#f9fafb;border-top:2px solid ${INK};padding:16px 24px;text-align:center;font-family:${FONT};">
<p style="margin:0 0 8px;font-size:12px;color:#6b7280;line-height:1.7;">${footer}</p>
<p style="margin:0;font-size:12px;"><a href="${escapeHtml(links.unsubscribe)}" style="color:${INK};text-decoration:underline;">${UNSUBSCRIBE_LABEL}</a></p>
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>`;
}

function buildText(args: {
  headline: string;
  paragraphs: string[];
  buttonLabel: string;
  links: RenderInput['links'];
}): string {
  const footer = [...footerLines(), `${UNSUBSCRIBE_LABEL}: ${args.links.unsubscribe}`].join('\n');
  return [
    args.headline,
    ...args.paragraphs,
    `${args.buttonLabel}: ${args.links.click}`,
    footer,
  ].join('\n\n');
}

export function renderCampaignEmail(input: RenderInput): RenderedEmail {
  const { content, firstName, links, kind } = input;
  const namedSubject = applyName(content.subject, firstName);
  const subject = fullSubject(namedSubject, kind);
  const headline = applyName(content.headline, firstName);
  const paragraphs = paragraphsOf(applyName(content.body, firstName));
  const preheader = applyName(content.preheader, firstName);

  return {
    subject,
    // The title is the real subject, so a test send's body matches a real one.
    html: buildHtml({
      subject: fullSubject(namedSubject, 'real'),
      preheader,
      headline,
      paragraphs,
      buttonLabel: content.buttonLabel,
      imageUrl: content.imageUrl,
      links,
    }),
    text: buildText({ headline, paragraphs, buttonLabel: content.buttonLabel, links }),
    headers: {
      'List-Unsubscribe': `<${links.unsubscribe}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}
