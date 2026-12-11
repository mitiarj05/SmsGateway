/**
 * Numéros de téléphone : une seule forme, sans espace.
 *
 * Les gens écrivent « 034 12 345 67 », « 034.12.345.67 » ou « +261 (0)34 12 345 67 ».
 * Le modem, lui, n'attend qu'une suite de chiffres. On nettoie donc à l'entrée :
 * espaces, points, tirets et parenthèses disparaissent.
 *
 * Les numéros malgaches (+261…, 00261…, 261…) sont ramenés à leur forme
 * locale à 10 chiffres (0341234567), celle que l'appareil compose.
 */
export function nettoyerNumero(brut: unknown): string {
  const texte = typeof brut === 'string' ? brut.trim() : ''
  if (!texte) return ''
  // On tolère les séparateurs de saisie — jamais les lettres ni les symboles.
  if (!/^[0-9+\s().\-/]+$/.test(texte)) return ''
  const chiffres = texte.replace(/\D/g, '')
  if (!chiffres) return ''

  // Madagascar : +261 / 00261 / 261 -> 0XXXXXXXXX (forme locale).
  let local = chiffres
  let converti = false
  if (local.startsWith('00261')) {
    local = local.slice(5)
    converti = true
  } else if (local.startsWith('261')) {
    local = local.slice(3)
    converti = true
  }
  if (converti) {
    // « +261 (0)34… » ou « +261 34… » : on garantit le 0 initial.
    if (local.length === 9) local = `0${local}`
    return local
  }

  // 00261… est la même chose que +261… : on garde une seule écriture.
  if (chiffres.startsWith('00')) return `+${chiffres.slice(2)}`
  return texte.startsWith('+') ? `+${chiffres}` : chiffres
}

/** Préfixes mobiles malgaches acceptés pour un envoi de SMS. */
export const PREFIXES_MOBILES = ['032', '033', '034', '038'] as const

export interface ValidationNumero {
  ok: boolean
  /** Forme locale à 10 chiffres quand elle a pu être déduite. */
  numero: string
  erreur?: string
}

/**
 * Valide un destinataire : exactement 10 chiffres, commençant par
 * 032, 033, 034 ou 038. Le message d'erreur est prêt à être montré
 * tel quel à l'utilisateur — jamais de GENERIC_FAILURE côté modem.
 */
export function validerNumeroMobile(brut: unknown): ValidationNumero {
  const texte = typeof brut === 'string' ? brut.trim() : ''
  if (!texte) {
    return { ok: false, numero: '', erreur: 'Saisissez un numéro de téléphone.' }
  }
  if (!/^[0-9+\s().\-/]+$/.test(texte)) {
    return { ok: false, numero: '', erreur: 'Le numéro ne doit contenir que des chiffres.' }
  }
  const numero = nettoyerNumero(texte)
  if (!numero) {
    return { ok: false, numero: '', erreur: 'Le numéro ne doit contenir que des chiffres.' }
  }
  if (!/^0\d{9}$/.test(numero)) {
    const nombre = numero.replace(/\D/g, '').length
    return {
      ok: false,
      numero,
      erreur: `Le numéro doit contenir exactement 10 chiffres (${nombre} saisi${nombre > 1 ? 's' : ''}).`,
    }
  }
  if (!PREFIXES_MOBILES.some((prefixe) => numero.startsWith(prefixe))) {
    return {
      ok: false,
      numero,
      erreur: 'Le numéro doit commencer par 032, 033, 034 ou 038.',
    }
  }
  return { ok: true, numero }
}

/**
 * Même nettoyage, mais pour l'affichage : on préfère la forme locale
 * à 10 chiffres ; si la valeur stockée est inexploitable (ancienne saisie,
 * expéditeur alphanumérique), on la montre telle quelle plutôt que vide.
 */
export function numeroAffiche(brut: unknown): string {
  const validation = validerNumeroMobile(brut)
  if (validation.ok) return validation.numero
  const nettoye = nettoyerNumero(brut)
  return nettoye || (typeof brut === 'string' ? brut : '')
}
