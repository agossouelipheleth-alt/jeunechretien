import type { APIRoute } from "astro";
import { getSupabaseClient, insertDon, updateDon, type DonInsertPayload } from "../../lib/supabase";
import { isRateLimited } from "../../lib/rate-limit";
import { isMobileMoneyConfigured } from "../../lib/dons-config";
import { createNyoleCheckoutSession } from "../../lib/nyole";
import { ADHESION_REFERENCE_PREFIX, DROIT_ADHESION } from "../../lib/adhesion-config";

// Paiement en ligne du droit d'adhésion depuis le formulaire
// /rejoignez-nous, AVANT l'envoi de la candidature (facultatif). Même
// prestataire et même circuit que les dons (/api/dons) : session de
// paiement nyole, confirmation uniquement par webhook signé
// (/api/webhooks/nyole). Le paiement est enregistré dans la table "dons"
// avec une référence JC-ADH-... qui le distingue d'un don ; cette
// référence est ensuite jointe à la candidature (paiement_adhesion_reference).
//
// Le montant est fixé côté serveur (DROIT_ADHESION) : le client n'envoie
// jamais de montant.

const MAX_EMAIL_LENGTH = 320;
const MAX_NAME_LENGTH = 200;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function isPlausibleEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function generateReference(): string {
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  const timePart = Date.now().toString(36).toUpperCase();
  return `${ADHESION_REFERENCE_PREFIX}-${timePart}-${random}`;
}

export const POST: APIRoute = async (context) => {
  let body: unknown;
  try {
    body = await context.request.json();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  if (typeof body !== "object" || body === null) {
    return json({ ok: false, error: "invalid_body" }, 400);
  }
  const data = body as Record<string, unknown>;

  let rateLimitKey = "adhesion:unknown";
  try {
    rateLimitKey = `adhesion:${context.clientAddress ?? "unknown"}`;
  } catch {
    // clientAddress indisponible (prérendu, adaptateur) — clé générique.
  }
  if (isRateLimited(rateLimitKey)) {
    return json(
      {
        ok: false,
        error: "rate_limited",
        message: "Trop de tentatives récentes. Merci de réessayer un peu plus tard.",
      },
      429
    );
  }

  const email = str(data.email);
  if (!email || !isPlausibleEmail(email) || email.length > MAX_EMAIL_LENGTH) {
    return json(
      {
        ok: false,
        error: "invalid_email",
        message: "Renseigne une adresse e-mail valide dans la partie A avant de payer.",
      },
      400
    );
  }
  const nomComplet = str(data.nomComplet).slice(0, MAX_NAME_LENGTH);

  if (!isMobileMoneyConfigured()) {
    return json({
      ok: true,
      configured: false,
      message:
        "Le paiement en ligne n'est pas encore activé sur le site. Tu peux envoyer ta candidature : l'équipe te communiquera les modalités de paiement du droit d'adhésion.",
    });
  }

  const reference = generateReference();
  const supabase = getSupabaseClient();

  // Enregistrement best-effort avant la session, comme pour les dons : en
  // cas d'échec Supabase le candidat peut quand même payer, mais le suivi
  // automatique (webhook → statut) ne fonctionnera pas pour ce paiement.
  let paiementId: string | null = null;
  if (supabase) {
    const payload: DonInsertPayload = {
      reference,
      montant: DROIT_ADHESION,
      email,
      statut: "initie",
      notes_internes: "Droit d'adhésion (formulaire Rejoignez-nous)",
    };
    const { data: inserted, error } = await insertDon(supabase, payload);
    if (error) {
      console.error("[adhesion] Échec de l'enregistrement du paiement avant session :", error.message);
    } else {
      paiementId = inserted?.id ?? null;
    }
  }

  const origin = context.url.origin;
  const session = await createNyoleCheckoutSession({
    amount: DROIT_ADHESION,
    currency: "XOF",
    customerName: nomComplet || undefined,
    customerEmail: email,
    description: "Droit d'adhésion à Jeune Chrétien",
    successUrl: new URL(`/rejoignez-nous?adhesion=succes&ref=${encodeURIComponent(reference)}`, origin).toString(),
    cancelUrl: new URL(`/rejoignez-nous?adhesion=annule&ref=${encodeURIComponent(reference)}`, origin).toString(),
    metadata: { order_id: reference, objet: "droit_adhesion" },
    idempotencyKey: reference,
  });

  if (!session.ok) {
    if (supabase && paiementId) {
      const { error } = await updateDon(supabase, paiementId, { statut: "echoue" });
      if (error) console.error("[adhesion] Échec de la mise à jour du statut après échec nyole :", error.message);
    }
    return json(
      {
        ok: false,
        error: session.error,
        message:
          "La création du paiement a échoué. Réessaie dans un instant, ou envoie ta candidature et règle ton droit d'adhésion plus tard.",
      },
      502
    );
  }

  if (supabase && paiementId) {
    const { error } = await updateDon(supabase, paiementId, { nyole_session_id: session.data.id });
    if (error) console.error("[adhesion] Échec de l'enregistrement de la session nyole :", error.message);
  }

  return json({ ok: true, configured: true, reference, redirectUrl: session.data.url });
};
