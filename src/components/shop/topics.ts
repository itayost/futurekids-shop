import type { Product } from '@/types';
import { getProductById } from '@/lib/products';

// The three trilogy topics as the shelf and the bundle pages draw them: the book
// and its workbook from the catalog, and the topic's colour classes (DESIGN.md,
// One Subject, One Marker).

export type Topic = 'ai' | 'encryption' | 'algorithms';

export const TOPIC_ORDER: Topic[] = ['ai', 'encryption', 'algorithms'];

export interface TopicInfo {
  book: Product;
  workbook: Product;
  shortName: string;
  wash: string;
  text: string;
  fill: string;
}

const catalog = (id: string): Product => {
  const product = getProductById(id);
  if (!product) throw new Error(`Missing catalog product: ${id}`);
  return product;
};

const topicInfo = (topic: Topic, shortName: string, classes: Pick<TopicInfo, 'wash' | 'text' | 'fill'>): TopicInfo => ({
  book: catalog(`${topic}-book`),
  workbook: catalog(`${topic}-workbook`),
  shortName,
  ...classes,
});

export const TOPICS: Record<Topic, TopicInfo> = {
  ai: topicInfo('ai', 'בינה מלאכותית', { wash: 'bg-sky-100', text: 'text-sky-700', fill: 'bg-sky-500' }),
  encryption: topicInfo('encryption', 'סודות ההצפנה', { wash: 'bg-pink-100', text: 'text-pink-700', fill: 'bg-pink-500' }),
  algorithms: topicInfo('algorithms', 'אלגוריתמים', { wash: 'bg-emerald-100', text: 'text-emerald-700', fill: 'bg-emerald-500' }),
};
