// The cart reminder request body, kept in a module of its own so a test can
// hold it to what WhatsAppClient.sendTemplate (src/lib/whatsapp/client.ts)
// sends: language he, one body parameter, and the URL button at index 0 with
// its suffix. Used by scripts/wa-check.mjs send-cart.

export const CART_TEMPLATE_LANGUAGE = 'he';

// Meta rejects template parameters with newlines, tabs or runs of spaces.
function sanitizeTemplateParameter(value) {
  return value.replace(/\s+/g, ' ').trim();
}

export function cartTemplatePayload({ to, templateName, firstName, urlSuffix }) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: templateName,
      language: { code: CART_TEMPLATE_LANGUAGE },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: sanitizeTemplateParameter(firstName) }] },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: urlSuffix }],
        },
      ],
    },
  };
}
