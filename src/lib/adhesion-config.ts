// Montants du droit d'adhésion et de la cotisation mensuelle des membres
// actifs — statuts art. 9, règlement intérieur art. 8 : "fixés et, le cas
// échéant, révisés par l'Assemblée Générale". À mettre à jour ici en cas de
// révision : le formulaire /rejoignez-nous et /api/adhesion lisent ces
// valeurs, rien n'est dupliqué ailleurs.
export const DROIT_ADHESION = 10_000;
export const COTISATION_MENSUELLE = 2_000;

/** Préfixe des références de paiement du droit d'adhésion (les dons utilisent JC-DON-). */
export const ADHESION_REFERENCE_PREFIX = "JC-ADH";

export function formatFcfa(montant: number): string {
  // Espace insécable fine comme séparateur de milliers, à la française.
  return `${montant.toLocaleString("fr-FR")} FCFA`;
}
