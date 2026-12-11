'use client'

import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import QrCodeSvg from './QrCodeSvg'
import { URL_APK, urlApkAbsolue } from '../lib/apk'

/**
 * QR de téléchargement de l'application Android.
 * Le QR encode toujours une URL absolue, sinon un téléphone qui le scanne
 * ne saurait pas où télécharger l'APK.
 */
export default function QrInstallationApk({
  taille = 160,
  compact = false,
}: {
  taille?: number
  compact?: boolean
}) {
  const [url, setUrl] = useState(URL_APK)
  useEffect(() => { setUrl(urlApkAbsolue()) }, [])

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <QrCodeSvg
        valeur={url}
        taille={taille}
        etiquette={compact ? undefined : "Scannez pour installer l'application Android"}
      />
      <a
        href={url}
        download
        className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-4 py-2 text-[11px] font-bold text-white transition hover:bg-black dark:bg-white dark:text-[#1C1917] dark:hover:bg-stone-200"
      >
        <Download className="h-3.5 w-3.5" /> Télécharger l’APK
      </a>
      {!compact && (
        <p className="max-w-[220px] text-[11px] text-stone-500 dark:text-zinc-400">
          Scannez ce code avec le téléphone qui servira de passerelle, puis associez-le à votre espace.
        </p>
      )}
    </div>
  )
}
