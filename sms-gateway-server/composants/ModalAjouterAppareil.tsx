'use client'

import { useState, useEffect } from 'react'
import { X, Link2, Copy, Check, Smartphone, ShieldCheck, AlertTriangle, Download } from 'lucide-react'
import QrCodeSvg from './QrCodeSvg'
import { URL_APK, urlApkAbsolue } from '../lib/apk'

interface PropsModalAjout {
  ouvert: boolean
  onFermer: () => void
}

export default function ModalAjouterAppareil({ ouvert, onFermer }: PropsModalAjout) {
  const [urlServeur, setUrlServeur] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [expireA, setExpireA] = useState<number>(0)
  const [maintenant, setMaintenant] = useState<number>(Date.now())
  const [chargement, setChargement] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const [copie, setCopie] = useState(false)
  const [urlApk, setUrlApk] = useState(URL_APK)

  async function genererCodeLiaison() {
    setChargement(true)
    setErreur(null)
    try {
      const reponse = await fetch('/api/espace/codes-liaison', { method: 'POST' })
      const donnees = await reponse.json().catch(() => null)
      if (!reponse.ok) {
        setErreur(donnees?.error ?? 'Génération impossible')
        return
      }
      setCode(donnees.code)
      setExpireA(donnees.expire_a)
    } catch {
      setErreur('Serveur injoignable')
    } finally {
      setChargement(false)
    }
  }

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setUrlServeur(window.location.origin)
      setUrlApk(urlApkAbsolue())
    }
    if (ouvert) genererCodeLiaison()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvert])

  useEffect(() => {
    if (!ouvert) return
    const minuteur = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => clearInterval(minuteur)
  }, [ouvert])

  if (!ouvert) return null

  const secondesRestantes = Math.max(0, Math.round((expireA - maintenant) / 1000))
  const valeurQr = code ? `${urlServeur}/lier/${code}` : urlServeur
  const mm = String(Math.floor(secondesRestantes / 60)).padStart(2, '0')
  const ss = String(secondesRestantes % 60).padStart(2, '0')

  function copier(texte: String) {
    navigator.clipboard?.writeText(texte.toString())
    setCopie(true)
    setTimeout(() => setCopie(false), 2000)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl border border-slate-200/80 dark:bg-zinc-900 dark:border-zinc-800 space-y-6 max-h-[90vh] overflow-y-auto">

        {/* En-tête de la Modale */}
        <div className="flex items-start justify-between border-b border-slate-100 pb-4 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Ajouter un téléphone SMSTSIKA</h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">Liez le téléphone à votre espace en scannant ce code.</p>
            </div>
          </div>
          <button
            onClick={onFermer}
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Contenu principal QR Code */}
        <div className="flex flex-col items-center justify-center p-4 rounded-2xl bg-slate-50 border border-slate-200/80 dark:bg-zinc-800/50 dark:border-zinc-700/80 text-center space-y-4">
          {chargement && !code ? (
            <p className="text-xs font-semibold text-slate-500 dark:text-zinc-400">Génération du code…</p>
          ) : (
            <QrCodeSvg valeur={valeurQr} taille={180} etiquette="Scannez depuis l'application SMSTSIKA" />
          )}
          {erreur && (
            <p className="text-xs font-semibold text-red-600 dark:text-red-400">{erreur}</p>
          )}
          <div className="space-y-1">
            <p className="text-xs font-bold text-slate-800 dark:text-zinc-200">
              Liaison à votre espace en un flash
            </p>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 max-w-sm">
              Ouvrez l'application SMSTSIKA sur le téléphone, appuyez sur « Scanner QR » puis pointez ce code : le téléphone rejoint votre espace.
            </p>
            {code && (
              <p className="text-[11px] font-bold text-slate-500 dark:text-zinc-400">
                Expire dans {mm}:{ss} —{' '}
                <button
                  type="button"
                  onClick={genererCodeLiaison}
                  disabled={chargement}
                  className="text-blue-600 hover:underline dark:text-blue-400 disabled:opacity-50"
                >
                  Régénérer
                </button>
              </p>
            )}
          </div>
        </div>

        {/* Installation de l'application si ce n'est pas déjà fait */}
        <div className="flex items-center gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-zinc-700/80 dark:bg-zinc-900">
          <QrCodeSvg valeur={urlApk} taille={92} />
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs font-bold text-slate-800 dark:text-zinc-200">
              Pas encore installé ?
            </p>
            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
              Scannez pour télécharger l’application sur le téléphone, puis revenez ici lier l’appareil.
            </p>
            <a
              href={urlApk}
              download
              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-600 hover:underline dark:text-blue-400"
            >
              <Download className="h-3.5 w-3.5" /> Télécharger l’APK
            </a>
          </div>
        </div>

        {/* Bloc d'URL manuelle de secours */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
            URL du serveur (Saisie manuelle si besoin) :
          </label>
          <div className="flex items-center gap-2 rounded-xl bg-slate-100 p-3 border border-slate-200 dark:bg-zinc-800 dark:border-zinc-700">
            <Link2 className="h-4 w-4 text-slate-400 shrink-0" />
            <code className="flex-1 truncate font-mono text-xs font-bold text-slate-800 dark:text-zinc-200">
              {urlServeur || 'https://smstsika.vercel.app'}
            </code>
            <button
              onClick={() => copier(urlServeur || 'https://smstsika.vercel.app')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
            >
              {copie ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Banner Avertissement */}
        <div className="rounded-xl bg-amber-50 p-3 border border-amber-200 text-xs text-amber-900 dark:bg-amber-500/10 dark:border-amber-500/20 dark:text-amber-300 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>N'oubliez pas d'accorder les permissions SMS et Batterie sans restriction.</span>
        </div>

        {/* Pied de Modale */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-zinc-800">
          <span className="flex items-center gap-1.5 text-xs text-slate-400 dark:text-zinc-500">
            <ShieldCheck className="h-4 w-4 text-emerald-500" /> Sécurité chiffrée
          </span>
          <button
            onClick={onFermer}
            className="survol-brillance rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 transition"
          >
            Fermer
          </button>
        </div>

      </div>
    </div>
  )
}
