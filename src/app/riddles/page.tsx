import type { Metadata } from 'next';
import { RiddlesHero } from '@/components/riddles/RiddlesHero';
import { SecondBook } from '@/components/riddles/SecondBook';
import { RiddlesGallery } from '@/components/riddles/RiddlesGallery';
import { PreorderTerms, RiddleCategories, RiddlesAbout, RiddlesClose } from '@/components/riddles/RiddlesDetails';
import { book, book2, galleryPages, galleryPages2, offerAt, shipsBy } from '@/components/riddles/content';
import styles from '@/components/riddles/riddles.module.css';
import { TrackViewItem } from '@/components/tracking/TrackViewItem';
import { handVariables } from '@/fonts/karantina';

const BASE_URL = 'https://www.kidcode.org.il';
const TITLE = shipsBy ? 'חידה! לכל המשפחה | רכישה מוקדמת' : 'חידה! לכל המשפחה';
const DESCRIPTION = shipsBy
  ? `ספר חידות לכל המשפחה מאת ד"ר סתיו אלבר ושמרית שולמן. רכישה מוקדמת ב-₪${book.price}, הספר יגיע במהלך ${shipsBy}.`
  : `ספר חידות לכל המשפחה מאת ד"ר סתיו אלבר ושמרית שולמן: משחקי מילים, הצפנה, מספרים ותבניות.`;
// 1200x630 share card: the cover on the site's cream, logo in the corner.
const OG_IMAGE = { url: '/riddles/og.jpg', width: 1200, height: 630, alt: 'כריכת הספר חידה! לכל המשפחה' };

export const metadata: Metadata = {
  title: `${TITLE} | KidCode`,
  description: DESCRIPTION,
  alternates: { canonical: '/riddles' },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: `${BASE_URL}/riddles`,
    siteName: 'KidCode',
    locale: 'he_IL',
    type: 'website',
    images: [OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

// 'YYYY-MM-DD' of the last day a window ending at `endsAt` covers, in Israel.
function lastDayOf(endsAt: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(endsAt - 1);
}

function productJsonLd() {
  const offer = offerAt(Date.now());
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: book.name,
    description: DESCRIPTION,
    image: `${BASE_URL}${book.image}`,
    brand: { '@type': 'Brand', name: 'KidCode' },
    offers: {
      '@type': 'Offer',
      url: `${BASE_URL}/riddles`,
      priceCurrency: 'ILS',
      // The price when the page is built, valid through the last day it holds
      // (Israel time) if it is due to change. Rich results drop it once that
      // day has passed.
      price: offer.price,
      ...(offer.endsAt && { priceValidUntil: lastDayOf(offer.endsAt) }),
      availability: shipsBy ? 'https://schema.org/PreOrder' : 'https://schema.org/InStock',
    },
  };
}

export default function RiddlesPage() {
  return (
    <div className={`${styles.root} ${handVariables} text-(--r-ink)`}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd()) }}
      />
      <TrackViewItem productId={book.id} />
      <RiddlesHero />
      <SecondBook />
      <div className="container mx-auto px-4 pb-20 md:px-6 md:pb-24">
        <section className="mt-14 md:mt-20" aria-labelledby="riddles-gallery">
          <h2 id="riddles-gallery" className="text-center text-[32px] font-black tracking-[-0.02em] md:text-[44px]">
            הצצה לתוך הספר הראשון
          </h2>
          <p className="mt-2 text-center text-lg md:text-[19px]">מאות חידות בסגנונות שונים. הנה כמה מהן.</p>
          <RiddleCategories />
          <RiddlesGallery pages={galleryPages} />
        </section>
        <section className="mt-16 md:mt-24" aria-labelledby="riddles-gallery-2">
          <h2 id="riddles-gallery-2" className="text-center text-[32px] font-black tracking-[-0.02em] md:text-[44px]">
            הצצה לתוך {book2.name}
          </h2>
          <p className="mt-2 text-center text-lg font-bold text-(--r-ink-strong) md:text-[19px]">
            שעשועי לשון · חידות היגיון · ראייה מרחבית
          </p>
          <RiddlesGallery pages={galleryPages2} height={1382} />
        </section>
        <RiddlesAbout />
        <PreorderTerms />
        <RiddlesClose />
      </div>
    </div>
  );
}
