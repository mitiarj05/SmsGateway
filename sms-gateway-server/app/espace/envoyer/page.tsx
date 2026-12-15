'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Send, Loader2, CheckCircle2, AlertTriangle, Users, Calendar, Clock, Smartphone, Check } from 'lucide-react'
import CoquilleEspace from '../../../composants/CoquilleEspace'
import { Toast } from '../../../composants/interface'
import { validerNumeroMobile } from '../../../lib/telephone'

export default function PageEnvoyerEspace() {
  const [numeros, setNumeros] = useState('+261340000000\n+261330000000')
  const [message, setMessage] = useState("Bonjour ! Votre commande #4821 est prête. Retrait possible dès aujourd'hui au magasin. Merci !")
  const [modeProgrammation, setModeProgrammation] = useState<'immediat' | 'programmer'>('immediat')
  const [programme, setProgramme] = useState('')
  const [envoiEnCours, setEnvoiEnCours] = useState(false)
  const [resultat, setResultat] = useState<{
    reussi: boolean; texte: string; lien?: { href: string; libelle: string }
  } | null>(null)
  const [notification, setNotification] = useState<{ type: 'succes' | 'erreur'; texte: string } | null>(null)

  function afficherNotification(type: 'succes' | 'erreur', texte: string) {
    setNotification({ type, texte })
    setTimeout(() => setNotification(null), 4000)
  }

  const destinatairesListe = numeros.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)
  const nombreDestinataires = destinatairesListe.length
  const numerosInvalides = destinatairesListe
    .map((numero, i) => ({ position: i + 1, numero, validation: validerNumeroMobile(numero) }))
    .filter((x) => !x.validation.ok)
  const nbCaracteres = message.length
  const nbSegments = Math.ceil(nbCaracteres / 160) || 1

  async function soumettre(e: React.FormEvent) {
    e.preventDefault()
    if (destinatairesListe.length === 0) {
      const texte = 'Ajoutez au moins un destinataire.'
      setResultat({ reussi: false, texte })
      afficherNotification('erreur', texte)
      return
    }
    if (numerosInvalides.length > 0) {
      const details = numerosInvalides
        .slice(0, 3)
        .map((x) => `ligne ${x.position} : ${x.validation.erreur}`)
        .join(' · ')
      const reste = numerosInvalides.length > 3 ? ` · et ${numerosInvalides.length - 3} autre(s)` : ''
      const texte = `Numéro(s) refusé(s) — ${details}${reste}`
      setResultat({ reussi: false, texte })
      afficherNotification('erreur', texte)
      return
    }
    if (modeProgrammation === 'programmer' && !programme) {
      afficherNotification('erreur', 'Veuillez choisir la date et l’heure de programmation')
      return
    }

    setEnvoiEnCours(true)
    setResultat(null)
    try {
      // Confirmation avant l'envoi API
      if (!window.confirm('Voulez-vous vraiment envoyer ce SMS à ces destinataires ?')) {
        setEnvoiEnCours(false)
        return
      }

      const programmeA =
        modeProgrammation === 'programmer' && programme ? new Date(programme).toISOString() : undefined

      const reponse = await fetch('/api/espace/envoyer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: nombreDestinataires > 1 ? destinatairesListe : destinatairesListe[0] ?? '',
          message,
          ...(programmeA ? { scheduled_at: programmeA } : {}),
        }),
      })
      const donnees = await reponse.json().catch(() => null)
      if (reponse.ok) {
        setResultat({
          reussi: true,
          texte: donnees?.message ?? (programmeA ? 'SMS programmé avec succès' : 'SMS mis en file d’attente'),
        })
        afficherNotification('succes', programmeA ? 'SMS programmé avec succès' : 'Messages envoyés avec succès')
      } else {
        if (donnees?.code === 'AUCUN_APPAREIL') {
          const texte = 'Il faut au moins un appareil configuré comme passerelle pour envoyer un SMS.'
          setResultat({
            reussi: false,
            texte,
            lien: { href: '/espace/appareils#ajouter', libelle: 'Associer un appareil' },
          })
          afficherNotification('erreur', texte)
        } else {
          afficherNotification('erreur', donnees?.error ?? 'Erreur lors de l’envoi')
        }
      }
    } catch {
      afficherNotification('erreur', 'Erreur réseau')
    } finally {
      setEnvoiEnCours(false)
    }
  }

  return (
    <CoquilleEspace>
      {/* En-tête */}
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h1 className="text-[28px] font-extrabold tracking-tight text-[#1C1917] dark:text-white">Envoyer un SMS</h1>
          <p className="mt-1 text-[13.5px] text-stone-600 dark:text-zinc-400">
            Programmez ou expédiez directement des SMS via votre forfait client.
          </p>
        </div>
      </div>

      {resultat && (
        <div className={`mb-6 rounded-2xl p-4 text-xs font-medium border${
          resultat.reussi
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/20 dark:text-emerald-300'
            : 'bg-red-50 border-red-200 text-red-800 dark:bg-red-500/10 dark:border-red-500/20 dark:text-red-300'
        }`}>
          <p className="flex items-center gap-2 font-bold text-sm">
            {resultat.reussi ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />}
            {resultat.texte}
          </p>
          {resultat.lien && (
            <Link
              href={resultat.lien.href}
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-red-700"
            >
              <Smartphone className="h-3.5 w-3.5" />
              {resultat.lien.libelle}
            </Link>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Formulaire principal à gauche */}
        <section className="rounded-2xl border border-[#1C1917]/10 bg-white shadow-card p-6 dark:bg-zinc-900 dark:border-zinc-800 xl:col-span-2">
          <form onSubmit={soumettre} className="space-y-6">

            {/* Destinataires */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-stone-700 dark:text-zinc-300">
                Destinataires <span className="text-[11px] font-normal text-stone-500">(un par ligne ou séparés par virgules)</span>
              </label>
              <textarea
                required
                rows={3}
                value={numeros}
                onChange={(e) => setNumeros(e.target.value.replace(/[ \t\u00A0\u202F]/g, ''))}
                placeholder="0341234567&#10;0331234567"
                className="w-full resize-y rounded-2xl border border-[#1C1917]/10 p-3.5 font-mono text-xs focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
              <p className="flex items-center gap-1.5 text-[11px] text-stone-600 dark:text-zinc-400 font-semibold">
                <Users className="h-3.5 w-3.5 text-blue-600" />
                <span><strong className="text-blue-600 dark:text-blue-400">{nombreDestinataires} destinataires</strong> détectés · jusqu'à 100 par lot</span>
              </p>
              {numerosInvalides.length > 0 && (
                <ul className="space-y-1 rounded-2xl border border-red-200 bg-red-50 p-3 text-[11px] font-semibold text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
                  {numerosInvalides.slice(0, 4).map((x) => (
                    <li key={x.position} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                      <span>Ligne {x.position} : {x.validation.erreur}</span>
                    </li>
                  ))}
                  {numerosInvalides.length > 4 && (
                    <li className="pl-[18px]">… et {numerosInvalides.length - 4} autre(s)</li>
                  )}
                </ul>
              )}
            </div>

            {/* Message SMS */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-stone-700 dark:text-zinc-300">
                Message SMS
              </label>
              <textarea
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Rédigez votre message ici..."
                className="w-full resize-none rounded-2xl border border-[#1C1917]/10 p-3.5 text-xs focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
              <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-zinc-500">
                <span />
                <span>{nbCaracteres} / 160 caractères · {nbSegments} segment{nbSegments > 1 ? 's' : ''}</span>
              </div>
            </div>

            {/* Programmation */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-stone-700 dark:text-zinc-300">Programmation</p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => { setModeProgrammation('immediat'); setProgramme(''); }}
                  className={`flex flex-1 items-center gap-2 rounded-2xl border p-3 text-xs transition ${
                    modeProgrammation === 'immediat'
                      ? 'border-blue-600 bg-blue-50/50 font-bold text-blue-600 dark:border-blue-500 dark:bg-blue-500/10 dark:text-blue-400'
                      : 'border-[#1C1917]/10 bg-white font-medium text-stone-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200'
                  }`}
                >
                  <Clock className="h-4 w-4 text-stone-500" />
                  <span className="font-medium">Envoi immédiat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModeProgrammation('programmer')}
                  className={`flex flex-1 items-center gap-2 rounded-2xl border p-3 text-xs transition ${
                    modeProgrammation === 'programmer'
                      ? 'border-blue-600 bg-blue-50/50 font-bold text-blue-600 dark:border-blue-500 dark:bg-blue-500/10 dark:text-blue-400'
                      : 'border-[#1C1917]/10 bg-white font-medium text-stone-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200'
                  }`}
                >
                  <Calendar className="h-4 w-4 text-stone-500" /> Programmer
                </button>
              </div>

              {modeProgrammation === 'programmer' && (
                <div className="space-y-1.5 pt-2">
                  <label className="block text-[11px] font-semibold text-stone-600 dark:text-zinc-400">
                    Date et heure d'envoi différé :
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={programme}
                    onChange={(e) => setProgramme(e.target.value)}
                    className="w-full rounded-2xl border border-[#1C1917]/10 bg-white p-3 text-xs font-semibold text-stone-700 focus:outline-none focus:border-blue-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  />
                  <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                    Le SMS sera conservé en statut PROGRAMMÉ et transmis automatiquement à la date indiquée.
                  </p>
                </div>
              )}
            </div>

            {/* Bouton pleine largeur */}
            <button
              type="submit"
              disabled={envoiEnCours}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#2563EB] py-3.5 text-[13px] font-bold text-white shadow-lg hover:bg-[#1D4ED8] disabled:opacity-60 transition"
            >
              {envoiEnCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {envoiEnCours ? 'Expédition en cours...' : modeProgrammation === 'programmer' ? 'Programmer le SMS' : 'Envoyer les messages'}
            </button>
          </form>
        </section>

        {/* Colonne Droite (2 Cards) */}
        <div className="space-y-6">

          {/* Card 1 : Aperçu sur mobile */}
          <div className="rounded-2xl border border-[#1C1917]/10 bg-white shadow-card p-6 dark:bg-zinc-900 dark:border-zinc-800 space-y-4">
            <h3 className="text-xs font-bold text-[#1C1917] dark:text-white">Aperçu sur mobile</h3>

            <div className="rounded-2xl bg-slate-950 p-4 border-4 border-slate-900 shadow-xl space-y-3">
              <p className="text-[10px] text-stone-500 text-center">
                {modeProgrammation === 'programmer' && programme
                  ? `SMS programmé pour le ${new Date(programme).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
                  : 'SMS · aujourd’hui 09:12'}
              </p>

              <div className="rounded-2xl bg-[#1C1917] p-3 text-xs leading-relaxed text-[#F7F5F0] space-y-2">
                <p>
                  {message.trim() || "Rédigez votre message ici..."}
                </p>
                <p className="text-[9px] text-stone-500 text-right">
                  {modeProgrammation === 'programmer' ? '⏳ Programmé' : '✓✓ Remis'}
                </p>
              </div>
            </div>
            {message.trim() && (
              <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                {nbCaracteres} / 160 caractères · {nbSegments} segment{nbSegments > 1 ? 's' : ''}
              </p>
            )}
          </div>

          {/* Card 2 : Règles d'envoi */}
          <div className="rounded-2xl border border-[#1C1917]/10 bg-white shadow-card p-6 dark:bg-zinc-900 dark:border-zinc-800 space-y-3">
            <h3 className="text-xs font-bold text-[#1C1917] dark:text-white">Règles d'envoi</h3>

            <ul className="space-y-2.5 text-xs text-stone-600 dark:text-zinc-400 leading-relaxed">
              <li className="flex items-start gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-600 mt-1.5 shrink-0" />
                <span><b>Envoi différé / programmé</b> : le SMS passe au statut `PROGRAMME` jusqu'à l'échéance.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-600 mt-1.5 shrink-0" />
                <span><b>Limite de destinataires</b> : jusqu'à 100 numéros par lot.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-600 mt-1.5 shrink-0" />
                <span><b>Format</b> : 10 chiffres, sans espace (ex. 0341234567) — préfixes 032, 033, 034 ou 038.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-600 mt-1.5 shrink-0" />
                <span><b>Quota</b> : 20 SMS/h par téléphone du parc.</span>
              </li>
            </ul>
          </div>

        </div>
      </div>

      <Toast notification={notification} />
    </CoquilleEspace>
  )
}
