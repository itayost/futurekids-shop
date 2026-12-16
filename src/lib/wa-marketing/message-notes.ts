/** Notes the server stores on messages and sends. The pages read them too, so this file imports nothing. */

/** The creation call was made and nobody knows if Meta got it. Such a draft is never sent or written over. */
export const UNKNOWN_OUTCOME_NOTE = 'לא ברור אם ההודעה הגיעה ל-Meta. זה מתברר לבד תוך כמה דקות.';
/** The creation call was never made, or no token was available. */
export const NOT_SENT_NOTE = 'ההודעה לא הגיעה ל-Meta. אפשר לנסות שוב.';
export const MISSING_NOTE = 'Meta כבר לא מציגה את ההודעה.';
/** The owner stopped the send. */
export const MANUAL_PAUSE_NOTE = 'נעצר ידנית.';
/** Meta stopped the send: the account has no working payment method. */
export const PAYMENT_NOTE = 'Meta לא קיבלה את התשלום: צריך אמצעי תשלום תקין בחשבון הוואטסאפ.';
