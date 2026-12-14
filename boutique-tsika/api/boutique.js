/**
 * Boutique Tsika — LE point d'entrée serveur du site (api/boutique.js).
 * Un seul fichier : le webhook est reconnu par son en-tête de signature,
 * tout le reste est servi par la boutique elle-même. Pas de magie de routing.
 *
 *   POST avec en-tête X-Smsika-Signature  → récepteur webhook (SMS reçu)
 *   POST sans signature                   → création d'une commande
 *   GET ?code=CMD-1234                    → une commande précise
 *   GET                                   → toutes les commandes (page)
 */
const smstsika = require('../lib/smstsika')
const magasin = require('../lib/magasin')

/** "PAYE CMD-1234" — tolérant à la casse, aux espaces multiples et aux tirets. */
const REGEX_PAIEMENT = /(?:^|[^A-Z0-9])PAYE\s*CMD[-\s]?(\d{3,6})\b/i

function repondre(res, codeStatut, corps) {
  res.statusCode = codeStatut
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(corps))
}

async function lireCorpsBrut(req) {
  let brut = ''
  for await (const morceau of req) brut += morceau
  return brut
}

const PREFIXES_MOBILES = ['032', '033', '034', '038']

/**
 * Mêmes règles que la passerelle : 10 chiffres locaux, préfixes mobiles
 * 032/033/034/038 acceptés uniquement. Renvoie le numéro international
 * (+261…) pour l'envoi, ou une erreur explicite prête à afficher.
 */
function validerNumero(brut) {
  const texte = typeof brut === 'string' ? brut.trim() : ''
  if (!texte) {
    return { ok: false, numero: '', erreur: 'Saisissez un numéro de téléphone.' }
  }
  if (!/^[0-9+\s().\-/]+$/.test(texte)) {
    return { ok: false, numero: '', erreur: 'Le numéro ne doit contenir que des chiffres.' }
  }
  const chiffres = texte.replace(/\D/g, '')
  let local = chiffres
  if (chiffres.startsWith('00261')) {
    local = '0' + chiffres.slice(5)
  } else if (chiffres.startsWith('261')) {
    local = chiffres.slice(3)
    if (local.length === 9) local = '0' + local
  }
  if (!/^0\d{9}$/.test(local)) {
    const nombre = local.replace(/\D/g, '').length
    return {
      ok: false,
      numero: '',
      erreur: `Le numéro doit contenir exactement 10 chiffres (${nombre} saisi${nombre > 1 ? 's' : ''}).`,
    }
  }
  if (!PREFIXES_MOBILES.some((prefixe) => local.startsWith(prefixe))) {
    return { ok: false, numero: '', erreur: 'Le numéro doit commencer par 032, 033, 034 ou 038.' }
  }
  return { ok: true, numero: '+261' + local.slice(1), erreur: '' }
}

function nettoyerTexte(brut, maximum) {
  return String(brut || '').trim().slice(0, maximum)
}

/* ------------------------------------------------------------------ */
/* Récepteur webhook : ce que la passerelle appelle quand un SMS arrive */
/* ------------------------------------------------------------------ */
async function recevoirWebhook(req, res) {
  const brut = await lireCorpsBrut(req)
  if (!smstsika.signatureValide(brut, req.headers['x-smsika-signature'])) {
    // Intrus : on ne dit rien d'autre qu'invalide, on ne traite jamais rien.
    return repondre(res, 401, { recu: false, erreur: 'Signature invalide' })
  }
  let charge = null
  try {
    charge = JSON.parse(brut)
  } catch {
    return repondre(res, 400, { recu: false, erreur: 'Corps illisible' })
  }
  const donnees = (charge && charge.donnees) || {}
  const contenu = typeof donnees.contenu === 'string' ? donnees.contenu : ''
  const expediteur = typeof donnees.expediteur === 'string' ? donnees.expediteur : ''

  const trouvaille = REGEX_PAIEMENT.exec(contenu)
  const compteRendu = { recu: true, commande: null, payee: false, raison: null }
  if (!trouvaille) {
    compteRendu.raison = 'aucune confirmation de paiement reconnue'
    return repondre(res, 200, compteRendu)
  }
  const code = 'CMD-' + trouvaille[1]
  const commande = await magasin.parCode(code)
  if (!commande) {
    compteRendu.raison = 'commande ' + code + ' inconnue ici'
    return repondre(res, 200, compteRendu)
  }
  if (commande.statut === 'PAYEE') {
    compteRendu.commande = code
    compteRendu.raison = 'déjà payée'
    return repondre(res, 200, compteRendu)
  }
  await magasin.payer(code, { expediteur, recu_le: new Date().toISOString() })
  compteRendu.commande = code
  compteRendu.payee = true
  return repondre(res, 200, compteRendu)
}

/* ------------------------------------------------------------------ */
/* Commande : créée par la page, confirmée par un SMS envoyé via clé API */
/* ------------------------------------------------------------------ */
async function creerCommande(req, res) {
  const brut = await lireCorpsBrut(req)
  let corps = null
  try {
    corps = JSON.parse(brut)
  } catch {
    return repondre(res, 400, { erreur: 'Corps illisible' })
  }
  const nom = nettoyerTexte(corps && corps.nom, 80)
  const validationNumero = validerNumero(corps && corps.numero)
  const article = magasin.CATALOGUE.find((a) => a.id === (corps && corps.article)) || null
  if (!nom) return repondre(res, 400, { erreur: 'Le champ "nom" est obligatoire' })
  if (!validationNumero.ok) {
    return repondre(res, 400, { erreur: validationNumero.erreur })
  }
  if (!article) return repondre(res, 400, { erreur: 'Article inconnu' })

  const commande = await magasin.creer({ nom, numero: validationNumero.numero, articleId: article.id })
  const resultatSms = await smstsika.envoyerConfirmation(commande, article)
  await magasin.noterEnvoiSms(commande.code, resultatSms)
  const versionFinale = await magasin.parCode(commande.code)
  return repondre(res, 201, {
    commande: versionFinale,
    sms: { ok: resultatSms.ok, erreur: resultatSms.erreur || null },
  })
}

/* ------------------------------------------------------------------ */
/* Entrée unique                                                       */
/* ------------------------------------------------------------------ */
module.exports = async function gestionnaire(req, res) {
  try {
    if (req.method === 'POST') {
      return req.headers['x-smsika-signature']
        ? recevoirWebhook(req, res)
        : creerCommande(req, res)
    }
    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://local')
      const code = url.searchParams.get('code')
      if (code) {
        const commande = await magasin.parCode(code.trim().toUpperCase())
        return commande
          ? repondre(res, 200, { commande })
          : repondre(res, 404, { erreur: 'Commande inconnue' })
      }
      return repondre(res, 200, {
        commandes: await magasin.toutes(),
        durable: magasin.modeDurable,
      })
    }
    return repondre(res, 405, { erreur: 'Méthode non prévue' })
  } catch (erreur) {
    console.error('[boutique]', erreur)
    return repondre(res, 500, { erreur: 'Erreur interne de la boutique' })
  }
}
