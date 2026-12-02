// Stape's Custom Loader: the GTM container served from our own domain. The
// query is Stape's encoded reference to container GTM-MXT8BGKM; both values
// come from the Stape panel and change only together.
const LOADER_ORIGIN = 'https://load.data.kidcode.org.il';
const LOADER_PATH = '/6uyxmqkxtqa.js';
const LOADER_QUERY = 'a5g=CBVJPz88QDU5JUw6LDogXhdMRlZaVwkWXBodHAgeCR1PHgYfRRgB';

// The id goes into page markup, so accept only a real container id.
export function containerId(raw: string | undefined): string | null {
  return raw && /^GTM-[A-Z0-9]+$/.test(raw) ? raw : null;
}

export function gtmSnippet(): string {
  return `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src="${LOADER_ORIGIN}${LOADER_PATH}?"+i;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${LOADER_QUERY}');`;
}

export function gtmNoscriptUrl(id: string): string {
  return `${LOADER_ORIGIN}/ns.html?id=${id}`;
}
