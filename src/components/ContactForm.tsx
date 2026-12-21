'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send } from 'lucide-react';
import { CONTACT_FAILED_TEXT, CONTACT_LIMITS } from '@/lib/contact-message';

export default function ContactForm() {
  const router = useRouter();
  const [isSending, setSending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSending) return;
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    setErrorText(null);
    setSending(true);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        // The button stays locked until the thank-you message takes the form's place.
        router.push('/contact?success=true');
        return;
      }
      setErrorText(data.message || CONTACT_FAILED_TEXT);
    } catch {
      setErrorText(CONTACT_FAILED_TEXT);
    }
    setSending(false);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="relative bg-white border-4 border-[#545454] rounded-3xl p-8 hard-shadow"
    >
      {/* Honeypot, left alone by password managers. Clipped and not moved off-screen:
          on a right-to-left page that would make the page scroll sideways. */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        data-lpignore="true"
        data-1p-ignore="true"
        data-bwignore="true"
        data-form-type="other"
        className="sr-only"
      />

      <h2 className="text-2xl font-black mb-8">שלחו הודעה</h2>

      <div className="space-y-4">
        <div>
          <label htmlFor="name" className="block font-bold mb-2">
            שם מלא
          </label>
          <input
            type="text"
            id="name"
            name="name"
            required
            maxLength={CONTACT_LIMITS.name}
            className="w-full border-2 border-[#545454] rounded-xl p-3 font-medium focus:outline-none focus:ring-2 focus:ring-pink-500"
            placeholder="השם שלכם"
          />
        </div>

        <div>
          <label htmlFor="email" className="block font-bold mb-2">
            אימייל
          </label>
          <input
            type="email"
            id="email"
            name="email"
            required
            maxLength={CONTACT_LIMITS.email}
            className="w-full border-2 border-[#545454] rounded-xl p-3 font-medium focus:outline-none focus:ring-2 focus:ring-pink-500"
            placeholder="email@example.com"
            dir="ltr"
          />
        </div>

        <div>
          <label htmlFor="subject" className="block font-bold mb-2">
            נושא
          </label>
          <input
            type="text"
            id="subject"
            name="subject"
            required
            maxLength={CONTACT_LIMITS.subject}
            className="w-full border-2 border-[#545454] rounded-xl p-3 font-medium focus:outline-none focus:ring-2 focus:ring-pink-500"
            placeholder="נושא הפנייה"
          />
        </div>

        <div>
          <label htmlFor="message" className="block font-bold mb-2">
            הודעה
          </label>
          <textarea
            id="message"
            name="message"
            required
            maxLength={CONTACT_LIMITS.message}
            rows={5}
            className="w-full border-2 border-[#545454] rounded-xl p-3 font-medium focus:outline-none focus:ring-2 focus:ring-pink-500 resize-none"
            placeholder="ספרו לי במה אוכל לעזור..."
          />
        </div>

        {/* The empty box stays, so that a screen reader hears the text when it comes. */}
        <div role="alert" className="text-sm font-bold text-brick empty:absolute">
          {errorText}
        </div>

        <button
          type="submit"
          disabled={isSending}
          className="w-full btn-retro bg-pink-500 text-white py-4 rounded-xl font-black text-lg border-2 border-[#545454] hover:bg-pink-600 flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <Send className="w-5 h-5" />
          {isSending ? 'שולחים...' : 'שליחה'}
        </button>
      </div>
    </form>
  );
}
