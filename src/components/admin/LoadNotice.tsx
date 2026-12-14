import { ERROR, SECOND } from './styles';

interface Props {
  // What is loading, in the plural: "ההזמנות".
  what: string;
  isLoaded: boolean;
  failed: boolean;
  onRetry: () => void;
}

// Until the data arrives: its outline, or what went wrong and another try.
export function LoadNotice({ what, isLoaded, failed, onRetry }: Props) {
  if (failed) {
    return (
      <div role="alert" className={`${ERROR} flex flex-wrap items-center justify-between gap-3`}>
        <p>{isLoaded ? `${what} לא התעדכנו. מה שמוצג כאן הוא מהטעינה הקודמת.` : `${what} לא נטענו. כדאי לבדוק את האינטרנט.`}</p>
        <button type="button" onClick={onRetry} className={SECOND}>
          לנסות שוב
        </button>
      </div>
    );
  }
  if (isLoaded) return null;

  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">טוען את {what}...</span>
      {['h-36', 'h-14', 'h-52'].map((height) => (
        <div key={height} aria-hidden className={`${height} animate-pulse rounded-2xl bg-rule/60 motion-reduce:animate-none`} />
      ))}
    </div>
  );
}
