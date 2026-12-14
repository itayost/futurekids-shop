'use client';

import { LoadNotice } from '../LoadNotice';
import { NOTE } from '../styles';
import { useWhatsapp } from './WhatsappProvider';

export function WhatsappLoadState() {
  const { isSetUp, state, isFresh, loadFailed, reload } = useWhatsapp();
  if (!isSetUp) return <p className={NOTE}>הוואטסאפ עוד לא מחובר לאתר, אז אי אפשר לכתוב ולשלוח הודעות. כדי לחבר, כותבים לאיתי.</p>;

  return (
    <>
      <LoadNotice what="ההודעות" isLoaded={state !== null} failed={loadFailed} onRetry={() => void reload()} />
      {state && !isFresh && !loadFailed && (
        <p className="text-[15px] leading-normal">לא הצלחנו לבדוק מול Meta אם משהו השתנה. מה שכתוב כאן הוא מהבדיקה הקודמת.</p>
      )}
    </>
  );
}
