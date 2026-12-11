import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-serveur'
import { numeroAffiche } from '@/lib/telephone'

/**
 * GET /api/inbox — boîte de réception des SMS entrants (admin).
 * Query : application=<uuid> (optionnel), limit (défaut 100, max 200).
 */
export async function GET(request: NextRequest) {
  try {
    const parametres = request.nextUrl.searchParams
    const application = parametres.get('application')
    const limite = Math.min(200, Math.max(1, Number(parametres.get('limit')) || 100))

    let requete = supabaseAdmin
      .from('reponse')
      .select(
        'id, expediteur, contenu, date_reception, statut_notification, ' +
        'tentative_notification, date_creation, id_client, id_appareil, ' +
        'client(nom), appareil(nom)'
      )
      .order('date_reception', { ascending: false })
      .limit(limite)
    if (application) {
      requete = requete.eq('id_client', application)
    }

    const { data, error } = await requete
    if (error) {
      console.error('[api/inbox] Supabase:', error.message, '| details:', error.details, '| hint:', error.hint)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    const entrants = ((data ?? []) as unknown as Array<Record<string, unknown>>).map((e) => ({
      ...e,
      expediteur: numeroAffiche(e.expediteur),
    }))
    return NextResponse.json({ entrants })
  } catch (erreur) {
    console.error('[api/inbox] inattendue:', erreur)
    return NextResponse.json({ error: 'Erreur interne' }, { status: 500 })
  }
}
