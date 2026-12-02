import Image from 'next/image';
import { ChevronDown, Cpu, Lock, GitBranch, User } from 'lucide-react';
import LogoMarquee from '@/components/LogoMarquee';
import { RiddlesPromo } from '@/components/riddles/RiddlesPromo';
import { ShopShelf } from '@/components/shop/ShopShelf';
import { SALE } from '@/lib/sale';
import { SwingTag, saleLayout } from '@/components/sale/SwingTag';

export default function Home() {
  return (
    <div className="bg-gradient-to-br from-amber-50 via-pink-50/50 to-sky-50/50">
      {/* Hero Section */}
      <header className="container mx-auto px-6 py-16 flex flex-col md:flex-row items-center gap-12">
        <div className="md:w-1/2 text-center md:text-right">
          <h1 className="text-4xl md:text-5xl font-black text-[#545454] leading-tight mb-6 animate-hero-2">
            הדור הבא של מומחי
            <span className="block">הטכנולוגיה גדל כאן</span>
          </h1>
          <p className="text-xl text-gray-700 mb-8 leading-relaxed animate-hero-3">
            בואו לגלות את סדרת הספרים המצליחה של ד&quot;ר סתיו אלבר שמנגישה לילדים (ולהורים!) את עולמות ההצפנה, הבינה המלאכותית והאלגוריתמים בצורה חווייתית ומרתקת.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center md:justify-start animate-hero-4">
            <a
              href="#books"
              className="btn-retro bg-pink-400 text-white px-8 py-4 rounded-xl font-black text-lg border-2 border-[#545454] hover:bg-pink-500 flex items-center justify-center gap-2"
            >
              <ChevronDown className="w-5 h-5" />
              אני רוצה להזמין
            </a>
          </div>
        </div>
        <div className={`${saleLayout.heroRoom} md:w-1/2 flex justify-center animate-hero-scale pb-3 pr-3 md:pb-4 md:pr-4`}>
          <div className="relative bg-white border-4 border-[#545454] rounded-2xl md:rounded-3xl p-4 md:p-8 hard-shadow-lg flex items-center justify-center">
            <SwingTag
              className="when-sale absolute z-20 -top-[62px] left-0 md:-top-[50px] md:left-3 lg:-left-10 xl:-left-[104px]"
              size="hero"
              rotate={-7}
              label={`מבצע ${SALE.name}`}
              value={`${SALE.percent}% הנחה`}
              note="על כל האתר"
            />
            <div className="relative w-[240px] h-[210px] md:w-[320px] md:h-[280px]">
              {/* Book 1 - AI (back left) */}
              <div className="absolute left-0 top-1/2 -translate-y-[60%] transform -rotate-12 animate-book-1">
                <Image
                  src="/AI.png"
                  alt="בינה מלאכותית לילדים"
                  width={160}
                  height={220}
                  className="w-[120px] md:w-[160px] h-auto drop-shadow-[4px_6px_8px_rgba(0,0,0,0.25)]"
                />
              </div>
              {/* Book 2 - Encryption (back right) */}
              <div className="absolute right-0 top-1/2 -translate-y-[60%] transform rotate-12 animate-book-2">
                <Image
                  src="/encryption.png"
                  alt="סודות ההצפנה לילדים"
                  width={160}
                  height={220}
                  className="w-[120px] md:w-[160px] h-auto drop-shadow-[4px_6px_8px_rgba(0,0,0,0.25)]"
                />
              </div>
              {/* Book 3 - Algorithms (front center) */}
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-[35%] z-10 animate-book-3">
                <Image
                  src="/algorythm.png"
                  alt="אלגוריתמים לילדים"
                  width={170}
                  height={230}
                  className="w-[130px] md:w-[170px] h-auto drop-shadow-[4px_8px_10px_rgba(0,0,0,0.3)]"
                  priority
                />
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Features Bar */}
      <section className="bg-[#545454] text-white py-6">
        <div className="container mx-auto px-6 flex flex-wrap justify-center gap-8 text-center font-bold">
          <div className="flex items-center gap-2">
            <Cpu className="w-6 h-6 text-sky-400" />
            <span>בינה מלאכותית</span>
          </div>
          <div className="flex items-center gap-2">
            <Lock className="w-6 h-6 text-pink-400" />
            <span>הצפנה וסייבר</span>
          </div>
          <div className="flex items-center gap-2">
            <GitBranch className="w-6 h-6 text-emerald-400" />
            <span>אלגוריתמים</span>
          </div>
        </div>
      </section>

      {/* Featured In - Press Logo Marquee */}
      <LogoMarquee />

      {/* New series: the riddles book */}
      <RiddlesPromo />

      {/* Product shelf */}
      <ShopShelf />

      {/* Author Section */}
      <section className="container mx-auto px-6 py-16">
        <div className="bg-blue-50 border-4 border-[#545454] rounded-3xl p-8 md:p-12 flex flex-col md:flex-row items-center gap-8 relative">
          <div className="absolute -top-6 left-1/2 transform -translate-x-1/2 bg-white border-2 border-[#545454] px-6 py-2 rounded-full font-bold shadow-[4px_4px_0px_0px_#545454] flex items-center gap-2">
            <User className="w-5 h-5" />
            מי אני?
          </div>

          <div className="md:w-1/3">
            <div className="w-48 h-48 bg-white border-4 border-[#545454] rounded-full mx-auto overflow-hidden shadow-[8px_8px_0px_0px_rgba(0,0,0,0.1)]">
              <Image
                src="/Stav.png"
                alt="ד״ר סתיו אלבר"
                width={192}
                height={192}
                className="w-full h-full object-cover"
              />
            </div>
          </div>
          <div className="md:w-2/3 text-center md:text-right">
            <h3 className="text-3xl font-black mb-4">היי, אני ד&quot;ר סתיו אלבר!</h3>
            <p className="text-lg text-gray-700 leading-relaxed mb-6">
              היום אני מהנדסת תוכנה ב-Google ומרצה בטכניון, אבל הרבה לפני שכתבתי שורת קוד אחת – הייתי ילדה סקרנית שאהבה לפתור חידות. כתבתי את הספרים האלו כי אני מאמינה שילדים יכולים להבין הכל – מצפנים עתיקים ועד בינה מלאכותית – אם רק מסבירים להם את זה בגובה העיניים. המטרה שלי היא לפתוח לכל ילד וילדה דלת לעולם הטכנולוגי, ולתת להם את הספרים שתמיד חלמתי לקרוא כשאני הייתי ילדה.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
