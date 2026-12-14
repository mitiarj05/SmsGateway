import { supabaseAdmin } from './supabase-serveur'
import { STATUT_TACHE } from './statuts'

/**
 * Facturation par client : 1 SMS facturé = 1 tâche créée dans le mois
 * (quel que soit son statut final), + recus compté à part.
 * Table `facturation` recalculée paresseusement à chaque lecture dashboard.
 */

/** Mois courant au format 'AAAA-MM'. */
export function moisActuel(): string {
  const maintenant = new Date()
  return `${maintenant.getFullYear()}-${String(maintenant.getMonth() + 1).padStart(2, '0')}`
}

/** Début du mois (ISO) pour filtrer les créations. */
export function debutMoisIso(mois: string): string {
  const [annee, numero] = mois.split('-').map(Number)
  return new Date(Date.UTC(annee, numero - 1, 1)).toISOString()
}

/** Unités facturables du mois pour un client (tâches créées). */
export async function compterEnvoisMois(idApplication: string, mois: string): Promise<number> {
  const { count } = await supabaseAdmin
    .from('tache')
    .select('id', { count: 'exact', head: true })
    .eq('id_client', idApplication)
    .gte('date_creation', debutMoisIso(mois))
  return count ?? 0
}

export interface LigneFacturation {
  id_client: string
  nom: string
  mois: string
  total_facture: number
  sms_envoye: number
  sms_recu: number
  echec: number
}

/** Recalcule la facturation du mois (tous clients) puis la retourne. */
export async function lireFacturation(mois: string): Promise<LigneFacturation[]> {
  const debut = debutMoisIso(mois)
  const { data: applications } = await supabaseAdmin
    .from('client')
    .select('id, nom')
    .order('nom', { ascending: true })

  const liste = applications ?? []

  // Un client = 4 comptages indépendants ; on traite les clients par lots
  // pour éviter un aller-retour Supabase par client.
  const statsClient = async (app: { id: string; nom: string }): Promise<LigneFacturation> => {
    const [total, envoyes, echecs, recus] = await Promise.all([
      compterEnvoisMois(app.id, mois),
      supabaseAdmin.from('tache').select('id', { count: 'exact', head: true })
        .eq('id_client', app.id).eq('statut', STATUT_TACHE.ENVOYE).gte('date_creation', debut)
        .then((r) => r.count ?? 0),
      supabaseAdmin.from('tache').select('id', { count: 'exact', head: true })
        .eq('id_client', app.id).eq('statut', STATUT_TACHE.ECHOUE).gte('date_creation', debut)
        .then((r) => r.count ?? 0),
      supabaseAdmin.from('reponse').select('id', { count: 'exact', head: true })
        .eq('id_client', app.id).gte('date_reception', debut)
        .then((r) => r.count ?? 0),
    ])
    return {
      id_client: app.id, nom: app.nom, mois,
      total_facture: total,
      sms_envoye: envoyes, sms_recu: recus, echec: echecs,
    }
  }

  const lignes: LigneFacturation[] = []
  const TAILLE_LOT = 8
  for (let i = 0; i < liste.length; i += TAILLE_LOT) {
    const lot = await Promise.all(liste.slice(i, i + TAILLE_LOT).map(statsClient))
    lignes.push(...lot)
  }

  // Un seul upsert groupé au lieu d'un par client.
  if (lignes.length > 0) {
    const dateModification = new Date().toISOString()
    await supabaseAdmin.from('facturation').upsert(
      lignes.map((l) => ({
        id_client: l.id_client, mois, sms_envoye: l.sms_envoye,
        sms_recu: l.sms_recu, echec: l.echec, date_modification: dateModification,
      })),
      { onConflict: 'id_client,mois' }
    )
  }
  return lignes
}
