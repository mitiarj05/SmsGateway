import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-serveur'
import { EVENEMENTS_DISPONIBLES, fabriquerSecretSignature, enfilerEvenement, traiterEvenementsEnAttente } from '@/lib/evenements'

/**
 * GET /api/api-clients/[id]?reveler=1 — renvoie la clé API complète (admin).
 * Sans le paramètre, renvoie la fiche masquée. La clé n'est exposée
 * qu'au clic explicite depuis le dashboard.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    if (request.nextUrl.searchParams.get('reveler') !== '1') {
      const { data, error } = await supabaseAdmin
        .from('client')
        .select('id, nom, date_creation')
        .eq('id', id)
        .single()
      if (error || !data) {
        return NextResponse.json({ error: 'Clé introuvable' }, { status: 404 })
      }
      return NextResponse.json({ client: data })
    }
    const { data, error } = await supabaseAdmin
      .from('client')
      .select('id, cle_api')
      .eq('id', id)
      .single()
    if (error || !data) {
      return NextResponse.json({ error: 'Clé introuvable' }, { status: 404 })
    }
    return NextResponse.json({ id: data.id, cle_api: data.cle_api })
  } catch {
    return NextResponse.json({ error: 'Erreur interne' }, { status: 500 })
  }
}

/**
 * DELETE /api/api-clients/[id] — supprime définitivement un client.
 *
 * Aucune cascade n'est déclarée en base : on supprime donc les dépendances
 * dans l'ordre (réponses, événements, facturation, tâches, appareils), puis
 * la fiche client, puis le compte de connexion Supabase s'il est lié.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    // Fiche et appareils en parallèle : deux lectures indépendantes.
    const [{ data: existant, error: erreurRecup }, { data: appareils }] = await Promise.all([
      supabaseAdmin
        .from('client')
        .select('id, nom, email, id_utilisateur')
        .eq('id', id)
        .single(),
      supabaseAdmin.from('appareil').select('id').eq('id_client', id),
    ])

    if (erreurRecup || !existant) {
      return NextResponse.json({ error: 'Client introuvable' }, { status: 404 })
    }

    const echec = (etape: string, message: string) =>
      NextResponse.json(
        { error: `Suppression impossible (${etape}) : ${message}` },
        { status: 500 }
      )

    // Appareils du client : leurs tâches/réponses doivent partir avant eux.
    const idsAppareils = (appareils ?? []).map((a) => a.id)

    // 1. Données indépendantes supprimées EN PARALLÈLE (le gros du temps) :
    //    SMS reçus (par client, puis par appareil pour les anciennes lignes
    //    détachées lors d'une révocation précédente), événements, facturation.
    const [resReponsesClient, resReponsesAppareils, resEvenements, resFacturation] =
      await Promise.all([
        supabaseAdmin.from('reponse').delete().eq('id_client', id),
        idsAppareils.length > 0
          ? supabaseAdmin.from('reponse').delete().in('id_appareil', idsAppareils)
          : Promise.resolve({ error: null }),
        supabaseAdmin.from('evenement').delete().eq('id_client', id),
        supabaseAdmin.from('facturation').delete().eq('id_client', id),
      ])
    if (resReponsesClient.error) return echec('SMS reçus', resReponsesClient.error.message)
    if (resReponsesAppareils.error) return echec('SMS reçus (appareils)', resReponsesAppareils.error.message)
    if (resEvenements.error) return echec('événements', resEvenements.error.message)
    if (resFacturation.error) return echec('facturation', resFacturation.error.message)

    // 2. Tâches (par client, puis par appareil), également en parallèle.
    const [resTachesClient, resTachesAppareils] = await Promise.all([
      supabaseAdmin.from('tache').delete().eq('id_client', id),
      idsAppareils.length > 0
        ? supabaseAdmin.from('tache').delete().in('id_appareil', idsAppareils)
        : Promise.resolve({ error: null }),
    ])
    if (resTachesClient.error) return echec('tâches', resTachesClient.error.message)
    if (resTachesAppareils.error) return echec('tâches (appareils)', resTachesAppareils.error.message)

    // 3. Appareils passerelles.
    const { error: erreurAppareils } = await supabaseAdmin
      .from('appareil')
      .delete()
      .eq('id_client', id)
    if (erreurAppareils) return echec('appareils', erreurAppareils.message)

    // 4. La fiche client elle-même.
    const { error: erreurClient } = await supabaseAdmin
      .from('client')
      .delete()
      .eq('id', id)
    if (erreurClient) return echec('client', erreurClient.message)

    // 5. Le compte de connexion Supabase et ses codes d'inscription,
    //    supprimés ensemble.
    let compteSupprime = true
    const idUtilisateur = existant.id_utilisateur
    if (idUtilisateur) {
      const [, resultatCompte] = await Promise.all([
        supabaseAdmin.from('validation').delete().eq('id_utilisateur', idUtilisateur),
        supabaseAdmin.auth.admin.deleteUser(idUtilisateur),
      ])
      const { error } = resultatCompte
      compteSupprime = !error || /not found|introuvable/i.test(error.message)
      if (error && !compteSupprime) {
        console.warn(
          `[api-clients] client ${id} supprimé, compte ${idUtilisateur} non supprimé : ${error.message}`
        )
      }
    }

    // Ancienne demande d'accès liée à l'e-mail (comptes historiques).
    if (existant.email) {
      await supabaseAdmin.from('demande').delete().ilike('contact', existant.email)
    }

    return NextResponse.json({
      message: 'Client supprimé définitivement',
      id,
      compte_supprime: compteSupprime,
    })
  } catch {
    return NextResponse.json({ error: 'Erreur interne' }, { status: 500 })
  }
}

/**
 * PATCH /api/api-clients/[id] — configuration webhooks.
 * Corps: { url_application?: string | null, evenement_souscrit?: string[],
 *   evenement_actif?: boolean, regenerer_secret?: boolean, tester?: boolean }
 * Le secret n'est renvoyé en clair QU'À sa (re)génération.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const corps = await request.json().catch(() => null)
    if (!corps || typeof corps !== 'object') {
      return NextResponse.json({ error: 'Corps JSON invalide' }, { status: 400 })
    }

    const { data: existant } = await supabaseAdmin
      .from('client')
      .select('id, secret_signature')
      .eq('id', id)
      .single()
    if (!existant) {
      return NextResponse.json({ error: 'Clé introuvable' }, { status: 404 })
    }

    const maj: Record<string, unknown> = {}
    if ('url_application' in corps) {
      const url = corps.url_application
      if (url !== null && (typeof url !== 'string' || !/^https:\/\/.+/.test(url.trim()))) {
        return NextResponse.json(
          { error: 'Le champ "url_application" doit être une URL HTTPS valide ou null' },
          { status: 400 }
        )
      }
      maj.url_application = url === null ? null : (url as string).trim()
    }
    if ('evenement_souscrit' in corps) {
      const liste = corps.evenement_souscrit
      if (!Array.isArray(liste) || !liste.every((e) => (EVENEMENTS_DISPONIBLES as readonly string[]).includes(e))) {
        return NextResponse.json(
          { error: `Événements acceptés : ${EVENEMENTS_DISPONIBLES.join(', ')}` },
          { status: 400 }
        )
      }
      maj.evenement_souscrit = liste
    }
    if ('evenement_actif' in corps) {
      if (typeof corps.evenement_actif !== 'boolean') {
        return NextResponse.json({ error: 'Le champ "evenement_actif" doit être un booléen' }, { status: 400 })
      }
      maj.evenement_actif = corps.evenement_actif
    }
    if ('suspendu' in corps) {
      if (typeof corps.suspendu !== 'boolean') {
        return NextResponse.json({ error: 'Le champ "suspendu" doit être un booléen' }, { status: 400 })
      }
      maj.suspendu = corps.suspendu
    }

    let secretVisible: string | null = null
    if (corps.regenerer_secret === true || ('url_application' in corps && maj.url_application && !existant.secret_signature)) {
      secretVisible = fabriquerSecretSignature()
      maj.secret_signature = secretVisible
    }

    if (Object.keys(maj).length > 0) {
      const { error } = await supabaseAdmin
        .from('client')
        .update(maj)
        .eq('id', id)
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 })
      }
    }

    const { data: client } = await supabaseAdmin
      .from('client')
      .select('id, nom, url_application, evenement_souscrit, evenement_actif')
      .eq('id', id)
      .single()
    let test: Record<string, unknown> | null = null
    if (corps.tester === true) {
      const idCharge = await enfilerEvenement(id, 'sms.recu', {
        test: true,
        message_test: 'Ping de test depuis le dashboard SMSTSIKA',
      })
      const resultat = await traiterEvenementsEnAttente()
      test = { en_file: !!idCharge, ...resultat }
    }

    return NextResponse.json({
      message: 'Configuration notifications enregistrée',
      client,
      ...(secretVisible ? { secret_signature_visible: secretVisible } : {}),
      ...(test ? { test } : {}),
    })
  } catch {
    return NextResponse.json({ error: 'Erreur interne' }, { status: 500 })
  }
}
