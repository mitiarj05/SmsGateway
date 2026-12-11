/**
 * Numéros de téléphone : une seule forme, sans espace.
 *
 * Les gens écrivent « 034 12 345 67 », « 034.12.345.67 » ou « +261 (0)34 12 345 67 ».
 * Le modem, lui, n'attend qu'une suite de chiffres. On nettoie donc à l'entrée :
 * espaces, points, tirets et parenthèses disparaissent, le « + » initial est conservé.
 */
export function nettoyerNumero(brut: unknown): string {
  const texte = typeof brut === 'string' ? brut.trim() : ''
  if (!texte) return ''
  // On tolère les séparateurs de saisie — jamais les lettres ni les symboles.
  if (!/^[0-9+\s().\-/]+$/.test(texte)) return ''
  const chiffres = texte.replace(/\D/g, '')
  if (!chiffres) return ''
  // 00261… est la même chose que +261… : on garde une seule écriture.
  if (chiffres.startsWith('00')) return `+${chiffres.slice(2)}`
  return texte.startsWith('+') ? `+${chiffres}` : chiffres
}

/**
 * Même nettoyage, mais pour l'affichage : si la valeur stockée est
 * inexploitable (ancienne saisie, expéditeur alphanumérique), on la montre
 * telle quelle plutôt qu'une case vide.
 */
export function numeroAffiche(brut: unknown): string {
  const nettoye = nettoyerNumero(brut)
  return nettoye || (typeof brut === 'string' ? brut : '')
}
