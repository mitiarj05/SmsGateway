package com.mitia.smsgateway.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.mitia.smsgateway.AppPasserelleSms
import com.mitia.smsgateway.MainActivity
import com.mitia.smsgateway.data.local.PreferencesAppareil
import com.mitia.smsgateway.di.ConteneurApp
import com.mitia.smsgateway.domain.model.ResultatTaches
import com.mitia.smsgateway.util.Constantes
import com.mitia.smsgateway.widget.RenduWidgetPasserelle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class ServicePasserelleSms : Service() {

    private val ETIQUETTE = "ServicePasserelleSms"

    private val porteeService = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var tacheScrutation: Job? = null

    /**
     * Signal de réveil : un push FCM (nouvelle tâche) interrompt l'attente
     * des 30 s pour scruter immédiatement. CONFLATED : les réveils en rafale
     * fusionnent en un seul (pas d'accumulation).
     */
    private val reveil = Channel<Unit>(Channel.CONFLATED)

    private fun conteneur(): ConteneurApp =
        (application as AppPasserelleSms).conteneurApp

    override fun onCreate() {
        super.onCreate()
        creerCanalNotification()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d(ETIQUETTE, "onStartCommand appelé (action=${intent?.action})")
        val notification = construireNotification()
        startForeground(Constantes.ID_NOTIFICATION_PREMIER_PLAN, notification)

        // Push FCM "nouvelle tâche" : réveille la boucle immédiatement
        // au lieu d'attendre la fin des 30 s. Un réveil manuel affiche en
        // plus une alerte qui ouvre l'application d'un appui (Android
        // interdit d'ouvrir une activité depuis l'arrière-plan).
        if (intent?.action == Constantes.ACTION_PING_REVEIL) {
            afficherAlerteReveil()
            reveil.trySend(Unit)
        } else if (intent?.action == "ACTION_POLL_NOW") {
            reveil.trySend(Unit)
        }

        // Évite de lancer 2 boucles si onStartCommand est rappelé
        if (tacheScrutation?.isActive != true) {
            tacheScrutation = porteeService.launch {
                executerConnexion()
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        // Best-effort : prévenir le serveur avant de mourir (bouton Déconnecter
        // ou système). Si ça n'aboutit pas, le sweep HORS_LIGNE serveur (90 s
        // sans scrutation) prend le relais automatiquement.
        try {
            val t = Thread {
                try {
                    kotlinx.coroutines.runBlocking {
                        kotlinx.coroutines.withTimeout(5000L) {
                            val cont = conteneur()
                            val identifiants = cont.depotAppareils.obtenirIdentifiants()
                            if (identifiants != null) {
                                cont.depotAppareils.deconnecter(identifiants.first, identifiants.second)
                            }
                        }
                    }
                } catch (_: Exception) {
                }
            }
            t.start()
            t.join(6000L)
        } catch (_: Exception) {
        }
        tacheScrutation?.cancel()
        porteeService.cancel()
        // Le widget doit cesser d'afficher « En ligne » : petit délai, le temps
        // que le système nous retire de sa liste de services en cours.
        RenduWidgetPasserelle.rafraichirEnArrierePlan(applicationContext, delaiMs = 2_500)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    /**
     * Connexion Android ↔ Serveur :
     * 1. Auth via ControleurAppareils (charger sinon enregistrer).
     * 2. Boucle de scrutation toutes les 30s :
     *    a. rejoue les confirmations (ControleurConfirmationsEnAttente),
     *    b. récupère les tâches, sync l'état local, vérifie le quota,
     *       traite via ControleurTaches (réclamation, SMS, confirmation).
     */
    private suspend fun executerConnexion() {
        val cont = conteneur()

        // Synchronise l'URL du client HTTP avec la préférence stockée.
        val urlBase = cont.depotAppareils.obtenirUrlServeur()
        Log.d(ETIQUETTE, "Serveur : $urlBase")

        // --- 1. Auth ---
        val identifiants = cont.controleurAppareils.assurerEnregistrement() ?: return

        val appareilId = identifiants.first
        val jeton = identifiants.second
        Log.d(ETIQUETTE, "Appareil prêt : id=$appareilId jeton=$jeton")

        // Récupérer et envoyer le jeton FCM actuel
        cont.controleurAppareils.actualiserJetonFcm(appareilId, jeton)

        // --- 2. Boucle de scrutation ---
        var etaitConnecte = false
        var premiereSynchro = true
        var quotaEtaitAtteint = false
        while (currentCoroutineContext().isActive) {
            try {
                // 2a. Rejouer les confirmations en attente (voir ControleurConfirmationsEnAttente).
                cont.controleurConfirmationsEnAttente.rejouerConfirmationsEnAttente(appareilId, jeton)

                // 2abis. Remonter les accusés de réception réseau (DLR) reçus de
                // la téléphonie, même si l'application était fermée à ce moment-là.
                cont.controleurLivraisons.remonterAccuses(appareilId, jeton)

                when (val resultatTaches = cont.depotTaches.recupererTaches(appareilId, jeton)) {
                    is ResultatTaches.Succes -> {
                        if (!etaitConnecte) {
                            etaitConnecte = true
                            cont.depotJournaux.journaliser(
                                if (premiereSynchro) "connexion au serveur ok" else "connexion rétablie"
                            )
                            premiereSynchro = false
                        }
                        val maintenant = System.currentTimeMillis()
                        cont.depotAppareils.enregistrerSynchro(maintenant, resultatTaches.taches.size)
                        cont.depotTaches.enregistrerRecues(resultatTaches.taches)

                        // 2b. Quota serveur (transitions loggées une seule fois)
                        val infosQuota = cont.depotAppareils.obtenirQuota(appareilId, jeton)
                        if (infosQuota != null) {
                            cont.depotAppareils.enregistrerInstantaneQuota(infosQuota.quota, infosQuota.usage)
                            if (infosQuota.quota_reached && !quotaEtaitAtteint) {
                                quotaEtaitAtteint = true
                                cont.depotJournaux.journaliser(
                                    "quota horaire atteint (${infosQuota.usage}/${infosQuota.quota})"
                                )
                            } else if (!infosQuota.quota_reached && quotaEtaitAtteint) {
                                quotaEtaitAtteint = false
                                cont.depotJournaux.journaliser("quota horaire réinitialisé")
                            }
                        }

                        if (resultatTaches.taches.isNotEmpty()) {
                            cont.depotJournaux.journaliser(
                                "sync file d'attente · ${resultatTaches.taches.size} tâche(s)"
                            )
                            // Cadence relue à chaque lot : un réglage changé dans
                            // l'écran Paramètres s'applique dès la synchro suivante.
                            val cadenceEnvoiMs =
                                PreferencesAppareil.obtenirCadenceEnvoiMs(applicationContext)
                            val accuseLivraison =
                                PreferencesAppareil.estAccuseLivraisonActif(applicationContext)
                            cont.controleurTaches.traiterTaches(
                                applicationContext,
                                appareilId,
                                jeton,
                                resultatTaches.taches,
                                cadenceEnvoiMs,
                                accuseLivraison
                            ) { texte -> mettreAJourNotification(texte) }
                        } else {
                            Log.d(ETIQUETTE, "Scrutation des tâches... aucune")
                            // Radio libre : c'est le seul bon moment pour interroger
                            // l'opérateur en USSD (une fois par jour et par carte,
                            // jamais au milieu d'un envoi).
                            cont.controleurSoldeSim.verifierSiNecessaire(
                                applicationContext, appareilId, jeton
                            )
                        }
                    }
                    ResultatTaches.ErreurReseau -> {
                        if (etaitConnecte) {
                            etaitConnecte = false
                            cont.depotJournaux.journaliser("réseau perdu · reprise dans 30 s")
                        }
                    }
                }

                // Le widget d'accueil est un miroir de cet état : redessiné à
                // chaque cycle (donc ~toutes les 30 s), quel que soit le
                // résultat — y compris quand le réseau est coupé.
                RenduWidgetPasserelle.rafraichirEnArrierePlan(applicationContext)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.e(ETIQUETTE, "Erreur inattendue dans la boucle de scrutation", e)
            }
            // Attente 30 s max, interrompue aussitôt qu'un push FCM signale
            // une nouvelle tâche (réveil immédiat, cible ~5 s de bout en bout).
            withTimeoutOrNull(Constantes.INTERVALLE_SCRUTATION_MS) {
                reveil.receive()
            }
        }
    }

    private fun creerCanalNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val gestionnaire = getSystemService(NotificationManager::class.java)
            val canal = NotificationChannel(
                Constantes.CANAL_PREMIER_PLAN_ID,
                "SMSTSIKA",
                NotificationManager.IMPORTANCE_LOW
            )
            gestionnaire.createNotificationChannel(canal)
            val canalReveil = NotificationChannel(
                Constantes.CANAL_REVEIL_ID,
                "Réveil de la passerelle",
                NotificationManager.IMPORTANCE_HIGH
            )
            gestionnaire.createNotificationChannel(canalReveil)
        }
    }

    /** Ouvre l'application (écran principal) quand on touche une alerte. */
    private fun intentionOuvrirApplication(): PendingIntent {
        val intention = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            this,
            0,
            intention,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    /** Alerte affichée au réveil à distance : un appui ouvre l'application. */
    private fun afficherAlerteReveil() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val alerte = NotificationCompat.Builder(this, Constantes.CANAL_REVEIL_ID)
            .setContentTitle("Passerelle réveillée")
            .setContentText("Touchez pour ouvrir l'application")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(intentionOuvrirApplication())
            .setAutoCancel(true)
            .build()
        val gestionnaire = getSystemService(NotificationManager::class.java)
        gestionnaire.notify(Constantes.ID_ALERTE_REVEIL, alerte)
    }

    private fun construireNotification(): Notification {
        return NotificationCompat.Builder(this, Constantes.CANAL_PREMIER_PLAN_ID)
            .setContentTitle("SMSTSIKA actif")
            .setContentText("En attente de tâches...")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setOngoing(true)
            .setContentIntent(intentionOuvrirApplication())
            .build()
    }

    private fun mettreAJourNotification(texte: String) {
        val notification = NotificationCompat.Builder(this, Constantes.CANAL_PREMIER_PLAN_ID)
            .setContentTitle("SMSTSIKA actif")
            .setContentText(texte)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setOngoing(true)
            .setContentIntent(intentionOuvrirApplication())
            .build()
        val gestionnaire = getSystemService(NotificationManager::class.java)
        gestionnaire.notify(Constantes.ID_NOTIFICATION_PREMIER_PLAN, notification)
    }
}
