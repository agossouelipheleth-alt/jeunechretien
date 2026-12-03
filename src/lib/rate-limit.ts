// Limiteur de débit très simple, en mémoire, pour dissuader les envois
// automatisés massifs sur les formulaires publics. Limite volontairement
// modeste par défaut : l'objectif est de filtrer les scripts, pas de gêner
// un visiteur qui écrirait deux messages à quelques minutes d'intervalle.
// Un appelant peut relever le seuil (voir `options`) pour un formulaire où
// un faux positif coûte cher (ex. une IP mobile partagée par de nombreux
// visiteurs via un CGNAT, fréquent en Afrique de l'Ouest) et où l'abus par
// script est de toute façon peu probable (ex. une candidature détaillée,
// rarement spammée comme un simple formulaire de contact).
// Limite : ne fonctionne que par instance de serveur (se réinitialise au
// redémarrage, ne partage rien entre plusieurs instances). Suffisant pour
// un déploiement mono-instance ; à remplacer par un store partagé (ex.
// Redis) si le trafic ou l'infrastructure grandissent.
const DEFAULT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_MAX_REQUESTS_PER_WINDOW = 5;

const hits = new Map<string, number[]>();

export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
}

export function isRateLimited(key: string, options: RateLimitOptions = {}): boolean {
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const maxRequests = options.maxRequests ?? DEFAULT_MAX_REQUESTS_PER_WINDOW;

  const now = Date.now();
  const timestamps = (hits.get(key) ?? []).filter((t) => now - t < windowMs);

  if (timestamps.length >= maxRequests) {
    hits.set(key, timestamps);
    return true;
  }

  timestamps.push(now);
  hits.set(key, timestamps);
  return false;
}
