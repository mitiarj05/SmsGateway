import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-serveur'
import { resoudreApplicationEspace } from '@/lib/espace-auth'
import { moisActuel, debutMoisIso } from '@/lib/facturation'

/** Premier instant du mois suivant : borne haute exclue de la période. */
function debutMoisSuivantIso(mois: string): string {
  const [annee, numero] = mois.split('-').map(Number)
  return new Date(Date.UTC(annee, numero, 1)).toISOString()
}

/**
 * GET /api/espace/facturation?mois=AAAA-MM — conso du client connecté uniquement.
 */
export async function GET(request: NextRequest) {
  try {
    const idApplication = await resoudreApplicationEspace(request)
    if (!idApplication) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
    }
    const brut = request.nextUrl.searchParams.get('mois') ?? moisActuel()
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(brut)) {
      return NextResponse.json(
        { error: 'Paramètre "mois" invalide (format AAAA-MM attendu)' },
        { status: 400 }
      )
    }
    const debut = debutMoisIso(brut)
    const fin = debutMoisSuivantIso(brut)
    const [total, envoyes, echecs, recus, app] = await Promise.all([
      supabaseAdmin.from('tache').select('id', { count: 'exact', head: true })
        .eq('id_client', idApplication).gte('date_creation', debut).lt('date_creation', fin)
        .then((r) => r.count ?? 0),
      supabaseAdmin.from('tache').select('id', { count: 'exact', head: true })
        .eq('id_client', idApplication).eq('statut', 'ENVOYE')
        .gte('date_creation', debut).lt('date_creation', fin)
        .then((r) => r.count ?? 0),
      supabaseAdmin.from('tache').select('id', { count: 'exact', head: true })
        .eq('id_client', idApplication).eq('statut', 'ECHOUE')
        .gte('date_creation', debut).lt('date_creation', fin)
        .then((r) => r.count ?? 0),
      supabaseAdmin.from('reponse').select('id', { count: 'exact', head: true })
        .eq('id_client', idApplication)
        .gte('date_reception', debut).lt('date_reception', fin)
        .then((r) => r.count ?? 0),
      supabaseAdmin.from('client').select('nom')
        .eq('id', idApplication).single(),
    ])
    return NextResponse.json({
      mois: brut,
      nom: (app as unknown as { nom: string } | null)?.nom ?? '',
      total_facture: total,
      sms_envoye: envoyes,
      sms_recu: recus,
      echec: echecs,
    })
  } catch {
    return NextResponse.json({ error: 'Erreur interne' }, { status: 500 })
  }
}
