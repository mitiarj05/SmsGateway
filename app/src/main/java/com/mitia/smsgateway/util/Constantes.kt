package com.mitia.smsgateway.util

/** Constantes partagées de la scrutation et du foreground service. */
object Constantes {
    /** Intervalle de scrutation des tâches. */
    const val INTERVALLE_SCRUTATION_MS = 30_000L

    /** Canal du service de premier plan. */
    const val CANAL_PREMIER_PLAN_ID = "sms_gateway_channel"
    const val ID_NOTIFICATION_PREMIER_PLAN = 1

    /** Alerte « Passerelle réveillée » : un appui ouvre l'application. */
    const val CANAL_REVEIL_ID = "sms_gateway_reveil_channel"
    const val ID_ALERTE_REVEIL = 2

    /** Action reçue d'un réveil manuel depuis la console (test de liaison). */
    const val ACTION_PING_REVEIL = "com.mitia.smsgateway.ACTION_PING_REVEIL"

    // --- Accusés de réception réseau (DLR) ---
    /**
     * Action du broadcast de remise : le système (téléphonie) la déclenche
     * quand l'opérateur confirme que le SMS est arrivé, parfois plusieurs
     * minutes après l'envoi, et parfois jamais.
     */
    const val ACTION_SMS_LIVRE = "com.mitia.smsgateway.ACTION_SMS_LIVRE"

    /** Extrait portant l'identifiant de la tâche concernée par l'accusé. */
    const val EXTRA_TACHE_ID = "tache_id"

    /**
     * Au-delà de ce délai, un accusé jamais remonté au serveur est abandonné :
     * certains opérateurs n'émettent aucun DLR, on ne garde pas ça pour toujours.
     */
    const val EXPIRATION_ACCUSE_LIVRAISON_MS = 48 * 60 * 60 * 1000L

    // --- Solde de la carte SIM (codes USSD) ---

    /**
     * Délai minimum entre deux relevés automatiques d'une même carte SIM.
     * Un jour : la question n'est pas de suivre le solde à la minute (la
     * consommation réelle, c'est la passerelle qui l'écrit dans ses logs), mais
     * de savoir quand recharger AVANT que les envois ne s'arrêtent. Interroger
     * l'opérateur plus souvent n'apporterait rien et multiplierait les USSD.
     */
    const val INTERVALLE_RELEVE_SOLDE_MS = 24 * 60 * 60 * 1000L

    /**
     * Nombre d'échecs de transmission d'un relevé de solde au serveur avant
     * d'abandonner : au-delà, le relevé est périmé et une nouvelle mesure
     * l'aura remplacé de toute façon.
     */
    const val MAX_TRANSMISSIONS_SOLDE = 5
}
