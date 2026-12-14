'use client'

import { useState, useEffect } from 'react'
import {
  Users, Plus, Search, Loader2, Calendar, ArrowUpRight
} from 'lucide-react'
import CoquilleTableauDeBord from '../../composants/CoquilleTableauDeBord'

interface ClientB2B {
  id: string
  initiales: string
  nom: string
  creeLe: string
  utilise_mois: number
  suspendu: boolean
}

const COULEURS_AVATAR = [
  'bg-blue-100 text-blue-600 dark:bg-blue-500/15 dark:text-indigo-300',
  'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
  'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
  'bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300',
  'bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300',
  'bg-slate-200 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300',
]

function couleurAvatar(nom: string): string {
  let h = 0
  for (let i = 0; i < nom.length; i++) h = (h * 31 + nom.charCodeAt(i)) >>> 0
  return COULEURS_AVATAR[h % COULEURS_AVATAR.length]
}

function moisCourant(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function joursAvantPremierDuMois(): number {
  const maintenant = new Date()
  const premier = new Date(maintenant.getFullYear(), maintenant.getMonth() + 1, 1)
  return Math.max(0, Math.ceil((premier.getTime() - maintenant.getTime()) / 86400000))
}

export default function PageClientsAdmin() {
  const [clients, setClients] = useState<ClientB2B[]>([])
  const [chargement, setChargement] = useState(true)
  const [recherche, setRecherche] = useState('')
  const [modalClient, setModalClient] = useState(false)
  const [nouveauNom, setNouveauNom] = useState('')
  const [nouveauEmail, setNouveauEmail] = useState('')
  const [invitationEnCours, setInvitationEnCours] = useState(false)
  const [cleCreee, setCleCreee] = useState<string | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)

  async function charger() {
    try {
      // La liste des clients s'affiche dès qu'elle arrive ; la consommation du
      // mois (plus lente à calculer) est chargée ensuite en arrière-plan.
      const resClients = await fetch('/api/api-clients')
      const dClients = await resClients.json().catch(() => ({}))
      const liste: any[] = Array.isArray(dClients.clients) ? dClients.clients : []
      setClients((precedents) => {
        const consoConnue = new Map(precedents.map((c) => [c.id, c.utilise_mois]))
        return liste.map((c: any) => ({
          id: c.id,
          initiales: (c.nom || '?').substring(0, 2).toUpperCase(),
          nom: c.nom,
          creeLe: c.created_at,
          utilise_mois: consoConnue.get(c.id) ?? 0,
          suspendu: c.suspendu === true,
        }))
      })
      setErreur(null)
      setChargement(false)
      void chargerConsommation()
    } catch {
      setErreur('Chargement impossible. Réessayez.')
      setChargement(false)
    }
  }

  async function chargerConsommation() {
    try {
      const res = await fetch(`/api/facturation?mois=${moisCourant()}`)
      const dFact = await res.json().catch(() => ({}))
      if (!Array.isArray(dFact.lignes)) return
      const conso = new Map<string, number>(
        dFact.lignes.map((l: any) => [l.id_client, l.sms_envoye ?? 0])
      )
      setClients((prev) =>
        prev.map((c) => ({ ...c, utilise_mois: conso.get(c.id) ?? 0 }))
      )
    } catch {
      /* consommation optionnelle : la liste reste utilisable */
    }
  }

  useEffect(() => {
    charger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function ajouterClient() {
    if (!nouveauNom.trim()) return
    const emailPropre = nouveauEmail.trim().toLowerCase()
    if (emailPropre && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailPropre)) {
      setErreur('Adresse e-mail invalide')
      return
    }
    setInvitationEnCours(true)
    setCleCreee(null)
    try {
      const res = await fetch('/api/api-clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nom: nouveauNom.trim(), ...(emailPropre ? { email: emailPropre } : {}) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.client) {
        setErreur(data.error ?? 'Invitation impossible')
        return
      }
      setCleCreee(data.client.cle_api ?? null)
      setNouveauNom('')
      setNouveauEmail('')
      await charger()
    } catch {
      setErreur('Erreur réseau')
    } finally {
      setInvitationEnCours(false)
    }
  }

  async function supprimerClient(id: string, nom: string) {
    if (
      !window.confirm(
        `Supprimer définitivement « ${nom} » ?\n\n` +
          'Ses appareils, SMS, historique, facturation et son compte de connexion ' +
          'seront supprimés. Cette action est irréversible.'
      )
    ) {
      return
    }
    // Retrait immédiat : la ligne quitte la liste au clic, l'API nettoie
    // ensuite en arrière-plan. En cas d'échec on la remet à sa place.
    const position = clients.findIndex((c) => c.id === id)
    const retire = clients[position]
    setClients((prev) => prev.filter((c) => c.id !== id))
    setErreur(null)
    try {
      const res = await fetch(`/api/api-clients/${id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        if (data.compte_supprime === false) {
          setErreur('Client supprimé, mais son compte de connexion n’a pas pu l’être.')
        }
      } else {
        restaurerLigne(retire, position)
        setErreur(data.error ?? 'Suppression impossible')
      }
    } catch {
      restaurerLigne(retire, position)
      setErreur('Erreur réseau — client restauré')
    }
  }

  function restaurerLigne(client: ClientB2B | undefined, position: number) {
    if (!client) return
    setClients((prev) => {
      if (prev.some((c) => c.id === client.id)) return prev
      const copie = [...prev]
      copie.splice(Math.max(0, Math.min(position, copie.length)), 0, client)
      return copie
    })
  }

  async function basculerSuspension(c: ClientB2B) {
    const action = c.suspendu ? 'réactiver' : 'suspendre'
    if (!window.confirm(`${c.suspendu ? 'Réactiver' : 'Suspendre'} l'accès de « ${c.nom} » ?`)) return
    try {
      const res = await fetch(`/api/api-clients/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ suspendu: !c.suspendu }),
      })
      if (res.ok) await charger()
      else setErreur(`${action} impossible`)
    } catch {
      setErreur('Erreur réseau')
    }
  }

  const clientsFiltres = clients.filter((c) =>
    c.nom.toLowerCase().includes(recherche.toLowerCase())
  )
  const totalSmsMois = clients.reduce((s, c) => s + c.utilise_mois, 0)
  const nbSuspendus = clients.filter((c) => c.suspendu).length
  const joursRestants = joursAvantPremierDuMois()

  if (chargement) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#1C1917]/[0.04] dark:bg-zinc-950">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      </div>
    )
  }

  return (
    <CoquilleTableauDeBord>
      {/* En-tête (Exact Screenshot) */}
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h1 className="text-[28px] font-extrabold tracking-tight text-[#1C1917] dark:text-white">
            Clients
          </h1>
          <p className="mt-1 text-[13.5px] text-stone-600 dark:text-zinc-400">
            Les organisations qui utilisent votre infrastructure SMS.
          </p>
        </div>
        <button
          onClick={() => { setModalClient(true); setCleCreee(null) }}
          className="survol-brillance inline-flex items-center gap-2 rounded-full bg-[#2563EB] px-5 py-2.5 text-[13px] font-semibold text-white shadow-lg hover:bg-[#1D4ED8] transition"
        >
          <Users className="h-4 w-4" /> Inviter un client
        </button>
      </div>

      {erreur && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
          {erreur}
        </div>
      )}

      {/* Top 3 Metric Cards (Exact Screenshot) */}
      <div className="grid grid-cols-3 gap-4">
        <div className="survol-lift rounded-2xl border border-[#1C1917]/10 bg-white shadow-card px-6 py-5 dark:bg-zinc-900 dark:border-zinc-800">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
            Espaces actifs
          </p>
          <p className="mt-1.5 text-[30px] font-extrabold leading-none text-[#1C1917] dark:text-white">{clients.length}</p>
        </div>
        <div className="survol-lift rounded-2xl border border-[#1C1917]/10 bg-white shadow-card px-6 py-5 dark:bg-zinc-900 dark:border-zinc-800">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
            SMS ce mois-ci
          </p>
          <p className="mt-1.5 text-[30px] font-extrabold leading-none text-[#1C1917] dark:text-white">{totalSmsMois.toLocaleString('fr-FR')}</p>
        </div>
        <div className="survol-lift rounded-2xl border border-[#1C1917]/10 bg-white shadow-card px-6 py-5 dark:bg-zinc-900 dark:border-zinc-800">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
            Accès suspendus
          </p>
          <p className="mt-1.5 text-[30px] font-extrabold leading-none text-[#1C1917] dark:text-white">{nbSuspendus}</p>
        </div>
      </div>

      {/* Main Grid 2 Colonnes (Exact Screenshot) */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">

        {/* Left Column (2 cols) : Organisations */}
        <div className="rounded-2xl border border-[#1C1917]/10 bg-white shadow-card p-6 dark:bg-zinc-900 dark:border-zinc-800 xl:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[16px] font-bold text-[#1C1917] dark:text-white">
                Organisations
              </h2>
              <p className="mt-0.5 text-[12px] text-stone-500">
                {clients.length} client{clients.length > 1 ? 's' : ''} enregistré{clients.length > 1 ? 's' : ''}
              </p>
            </div>
            <div className="flex w-52 items-center gap-2 rounded-full bg-stone-100 px-4 py-2 text-[12.5px] text-stone-500 dark:bg-zinc-800 dark:border-zinc-700">
              <Search className="h-4 w-4" />
              <input
                type="text"
                placeholder="Rechercher"
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                className="flex-1 bg-transparent focus:outline-none dark:text-zinc-200 text-xs"
              />
            </div>
          </div>

          <div className="mt-5 space-y-6">
            {clientsFiltres.length === 0 && (
              <p className="py-8 text-center text-xs text-stone-500 dark:text-zinc-500">
                Aucun client pour le moment — invitez votre première organisation.
              </p>
            )}
            {clientsFiltres.map((c) => {
              return (
              <div key={c.id} className="border-t border-[#1C1917]/10 pt-5 first:border-0 first:pt-0 dark:border-zinc-800">
                <div className="flex items-center gap-3.5">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl text-[13px] font-extrabold${couleurAvatar(c.nom)}`}
                  >
                    {c.initiales}
                  </div>
                  <div className="flex-1">
                    <p className="text-[14.5px] font-bold text-[#1C1917] dark:text-white">
                      {c.nom}
                    </p>
                    <p className="text-[11.5px] text-stone-500">
                      Client depuis le {c.creeLe ? new Date(c.creeLe).toLocaleDateString('fr-FR') : '—'}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-[10.5px] font-bold${c.suspendu ? 'bg-[#1C1917]/10 text-stone-600 dark:bg-zinc-700 dark:text-zinc-300' : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300'}`}
                  >
                    {c.suspendu ? 'Suspendu' : 'Actif'}
                  </span>
                  <button onClick={() => basculerSuspension(c)} title={c.suspendu ? "Réactiver l'accès" : "Suspendre l'accès"}
                    className="rounded-lg px-2 py-1 text-[11px] font-semibold text-stone-500 hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-amber-500/10">
                    {c.suspendu ? 'Réactiver' : 'Suspendre'}
                  </button>
                  <button onClick={() => supprimerClient(c.id, c.nom)} title="Supprimer définitivement le client"
                    className="rounded-lg px-2 py-1 text-[11px] font-semibold text-stone-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10">
                    Supprimer
                  </button>
                </div>

                <div className="mt-3 pl-[54px]">
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="text-stone-500">SMS ce mois-ci</span>
                    <span className="font-bold text-[#1C1917] dark:text-zinc-200">
                      {c.utilise_mois.toLocaleString('fr-FR')}
                    </span>
                  </div>
                </div>
              </div>
              )
            })}
          </div>
        </div>

        {/* Right Column (1 col) : 2 Cards (Exact Screenshot) */}
        <div className="space-y-4">
          <div className="rounded-2xl bg-gradient-to-br from-[#332c75] to-[#1f1a52] p-6 text-white shadow-card space-y-3">
            <div className="flex items-center gap-2.5 text-white/60">
              <Calendar className="h-4 w-4" />
              <p className="text-[10px] font-bold uppercase tracking-[0.15em]">
                Prochain renouvellement
              </p>
            </div>
            <p className="text-[40px] font-extrabold leading-none">
              {joursRestants} <span className="text-[16px] font-bold text-white/60">jours</span>
            </p>
            <p className="text-[11.5px] leading-relaxed text-white/55">
              Les compteurs de consommation repartent de zéro le 1er du mois.
            </p>
          </div>

          <div className="rounded-2xl bg-gradient-to-br from-[#332c75] to-[#1f1a52] p-6 text-white shadow-card space-y-2">
            <p className="text-[14px] font-bold text-white">
              Un espace par organisation.
            </p>
            <p className="text-[11.5px] leading-relaxed text-white/55">
              Invitez vos clients et gardez leurs accès et leur consommation à portée de main.
            </p>
            <a
              href="/comment-ca-marche"
              className="inline-flex items-center gap-1 text-[12px] font-bold text-white hover:underline pt-1"
            >
              Consulter le guide API <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>

          {/* Top consommateurs du mois (données réelles) */}
          <div className="rounded-2xl border border-[#1C1917]/10 bg-white shadow-card p-6 dark:bg-zinc-900 dark:border-zinc-800 space-y-3">
            <p className="text-[13px] font-bold text-[#1C1917] dark:text-white">
              Top consommateurs ce mois
            </p>
            {(() => {
              const top = [...clients].sort((a, b) => b.utilise_mois - a.utilise_mois).slice(0, 5)
              if (top.length === 0 || top.every((c) => c.utilise_mois === 0)) {
                return (
                  <p className="text-[11.5px] text-stone-500 dark:text-zinc-400">
                    Aucune consommation ce mois pour le moment.
                  </p>
                )
              }
              return (
                <div className="space-y-2.5 pt-1">
                  {top.map((c) => (
                    <div key={c.id} className="flex items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1C1917]/[0.04] text-[10px] font-bold text-stone-700 dark:bg-zinc-800 dark:text-zinc-300">
                        {c.initiales}
                      </span>
                      <p className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-[#1C1917] dark:text-zinc-200">
                        {c.nom}
                        {c.suspendu && <span className="ml-1.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">· suspendu</span>}
                      </p>
                      <span className="shrink-0 text-[12px] font-bold text-[#1C1917] dark:text-zinc-200">
                        {c.utilise_mois.toLocaleString('fr-FR')} SMS
                      </span>
                    </div>
                  ))}
                </div>
              )
            })()}
          </div>
        </div>

      </div>

      {/* Modal d'invitation de client */}
      {modalClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-zinc-900 border border-[#1C1917]/10 dark:border-zinc-800 space-y-4">
            <h3 className="text-base font-bold text-[#1C1917] dark:text-white">Inviter un nouveau client B2B</h3>
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-zinc-300 mb-1">Nom de l'organisation</label>
              <input
                type="text"
                value={nouveauNom}
                onChange={(e) => setNouveauNom(e.target.value)}
                placeholder="Nom de l'organisation"
                className="w-full rounded-xl border border-[#1C1917]/10 p-2.5 text-xs focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-zinc-300 mb-1">E-mail du client (liaison auto à l'inscription)</label>
              <input
                type="email"
                value={nouveauEmail}
                onChange={(e) => setNouveauEmail(e.target.value)}
                placeholder="client@entreprise.com"
                className="w-full rounded-xl border border-[#1C1917]/10 p-2.5 text-xs focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
            {cleCreee && (
              <div className="rounded-xl bg-amber-50 p-3 ring-1 ring-amber-600/20 dark:bg-amber-500/10">
                <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">Clé créée — copiez-la maintenant (affichée une seule fois) :</p>
                <code className="mt-1 block break-all font-mono text-[11px] text-amber-900 dark:text-amber-200">{cleCreee}</code>
              </div>
            )}
            <div className="flex gap-2 pt-2">
              <button onClick={() => setModalClient(false)} className="flex-1 rounded-xl border border-[#1C1917]/10 py-2 text-xs font-semibold text-stone-600 dark:border-zinc-700 dark:text-zinc-300">
                {cleCreee ? 'Fermer' : 'Annuler'}
              </button>
              {!cleCreee && (
                <button onClick={ajouterClient} disabled={invitationEnCours || !nouveauNom.trim()} className="flex-1 survol-brillance rounded-xl bg-blue-600 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                  {invitationEnCours ? 'Création…' : "Inviter l'organisation"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </CoquilleTableauDeBord>
  )
}
