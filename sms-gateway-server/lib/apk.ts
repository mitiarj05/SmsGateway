/** Emplacement de l'APK : variable d'environnement si fournie, sinon fichier public. */
export const URL_APK = process.env.NEXT_PUBLIC_URL_APK || '/apk/smstsika.apk'

/** URL absolue de l'APK — nécessaire pour qu'un QR scanné depuis un téléphone fonctionne. */
export function urlApkAbsolue(): string {
  if (/^https?:\/\//i.test(URL_APK)) return URL_APK
  if (typeof window === 'undefined') return URL_APK
  return new URL(URL_APK, window.location.origin).href
}
