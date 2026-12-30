import Image from 'next/image';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { BookOpen, ChevronLeft, Users } from 'lucide-react';
import { getProductBySlug, products } from '@/lib/products';
import { ProductPageCTA } from '@/components/ProductPageCTA';
import { ExamplePagesGallery } from '@/components/ExamplePagesGallery';
import { SwingTag, saleLayout } from '@/components/sale/SwingTag';
import { SALE, salePriceOf } from '@/lib/sale';
import { TrackViewItem } from '@/components/tracking/TrackViewItem';

const colorClasses = {
  blue: {
    bg: 'bg-sky-50',
    bgLight: 'bg-sky-100',
    text: 'text-sky-600',
    border: 'border-sky-400',
    button: 'bg-sky-500 hover:bg-sky-600',
    accent: 'bg-sky-500',
    accentHover: 'hover:bg-sky-600',
  },
  pink: {
    bg: 'bg-pink-50',
    bgLight: 'bg-pink-100',
    text: 'text-pink-600',
    border: 'border-pink-400',
    button: 'bg-pink-500 hover:bg-pink-600',
    accent: 'bg-pink-500',
    accentHover: 'hover:bg-pink-600',
  },
  green: {
    bg: 'bg-emerald-50',
    bgLight: 'bg-emerald-100',
    text: 'text-emerald-600',
    border: 'border-emerald-400',
    button: 'bg-emerald-500 hover:bg-emerald-600',
    accent: 'bg-emerald-500',
    accentHover: 'hover:bg-emerald-600',
  },
};

interface Props {
  params: Promise<{ slug: string }>;
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const product = getProductBySlug(slug);

  if (!product) {
    notFound();
  }

  if (product.landingPath) {
    permanentRedirect(product.landingPath);
  }

  const colors = colorClasses[product.color];

  return (
    <div className={`${colors.bg} min-h-screen`}>
      <TrackViewItem productId={product.id} />
      <div className="container mx-auto px-6 py-12">
        {/* Breadcrumb */}
        <div className="text-sm font-bold text-gray-500 mb-8">
          <Link href="/" className="hover:underline">
            החנות
          </Link>
          <ChevronLeft className="inline w-4 h-4 mx-1" />
          <span className="text-[#545454]">{product.name}</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-start">
          {/* Product Image */}
          <div className={`${saleLayout.productRoom} bg-white border-4 border-[#545454] rounded-3xl p-6 hard-shadow relative`}>
            <div className="when-regular absolute -top-4 left-2 sm:-top-6 sm:-left-6 bg-yellow-400 border-4 border-[#545454] text-[#545454] font-black text-xl sm:text-2xl px-4 sm:px-6 py-2 sm:py-3 rounded-full transform -rotate-12 shadow-lg">
              ₪{product.price}
            </div>
            <SwingTag
              className="when-sale absolute z-10 -top-[58px] -left-1.5 sm:-top-[52px] sm:-left-4 lg:-left-12"
              size="product"
              rotate={-8}
              label={`מבצע ${SALE.name}`}
              value={`₪${salePriceOf(product.price)}`}
              note={<>במקום <s>₪{product.price}</s></>}
            />

            <div className={`${colors.bgLight} rounded-xl h-64 sm:h-80 md:h-96 flex items-center justify-center p-4`}>
              <Image
                src={product.image}
                alt={product.name}
                width={280}
                height={400}
                loading="eager"
                fetchPriority="high"
                className="max-h-full max-w-full object-contain rounded-lg"
              />
            </div>
          </div>

          {/* Product Info */}
          <div>
            <h1 className="text-5xl font-black mb-4 leading-tight text-[#545454]">
              {product.name}
            </h1>
            <div className="text-lg font-medium text-gray-600 mb-6 border-b-2 border-gray-200 pb-6">
              מאת: <span className="text-[#545454] font-bold">ד&quot;ר סתיו אלבר</span> | איור:{' '}
              <span className="text-[#545454] font-bold">שמרית שולמן</span>
            </div>

            <p className="text-xl text-gray-800 leading-relaxed mb-8">{product.description}</p>

            <ProductPageCTA product={product} colorClasses={colors} />

            {/* Features */}
            <div className="bg-white border-4 border-[#545454] rounded-xl p-6 mb-6">
              <h3 className="font-black text-xl mb-4 flex items-center gap-2">
                <BookOpen className={`w-6 h-6 ${colors.text}`} />
                מה מגלים בפנים?
              </h3>
              <ul className="space-y-3 text-lg font-medium text-gray-700">
                {product.features.map((feature, index) => (
                  <li key={index} className="flex items-start gap-3">
                    <span className={`${colors.text} font-bold`}>•</span>
                    {feature}
                  </li>
                ))}
              </ul>
            </div>

            {/* Audience */}
            {product.audience && (
              <div className={`${colors.bgLight} border-4 border-[#545454] rounded-xl p-6`}>
                <h3 className="font-black text-xl mb-4 flex items-center gap-2">
                  <Users className={`w-6 h-6 ${colors.text}`} />
                  {product.type === 'workbook' ? 'למי החוברת מתאימה?' : 'למי הספר מתאים?'}
                </h3>
                <p className="text-lg font-medium text-gray-700">{product.audience}</p>
              </div>
            )}
          </div>
        </div>

        {product.examplePages && (
          <ExamplePagesGallery pages={product.examplePages} colorClasses={colors} />
        )}
      </div>
    </div>
  );
}

// Generate static params for all products; ones with their own landing page
// only redirect there, so they are not prerendered here.
export function generateStaticParams() {
  return products.filter((product) => !product.landingPath).map((product) => ({
    slug: product.slug,
  }));
}
