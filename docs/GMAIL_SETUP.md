# Récupération automatique des CV depuis Gmail — Guide de configuration

Ce guide explique, étape par étape, comment activer la récupération
automatique des CV (PDF) reçus par e-mail, après connexion à un compte
Google. Tout se configure **dans l'application** — aucun fichier `.env`
n'est requis (l'app packagée ne peut pas en lire).

---

## 1. Vue d'ensemble

Une fois connecté :

- L'app interroge votre boîte Gmail **toutes les 10 minutes**.
- Elle cherche les e-mails **non lus** comportant une **pièce jointe PDF**
  (requête Gmail : `has:attachment filename:pdf is:unread`, 50 max par cycle).
- Chaque PDF trouvé est enregistré, puis l'e-mail est **marqué comme lu**
  (il ne sera donc pas re-traité).
- Les PDF passent ensuite par le **pipeline habituel** : détection CV →
  extraction Ollama → fiche candidat (exactement comme un PDF déposé à la
  main).
- Les fichiers atterrissent dans le dossier de données :
  `~/Library/Application Support/AICV/resumes/`.

L'accès demandé à Google est **en lecture seule** (`gmail.readonly`) :
l'app ne peut ni envoyer, ni supprimer d'e-mails.

---

## 2. Configuration Google Cloud (une seule fois)

> À faire **une fois** par la personne qui distribue l'app. Tous les
> utilisateurs finaux peuvent ensuite réutiliser le même ID client / secret.

### 2.1 Projet + API Gmail

1. Ouvrez la [Google Cloud Console](https://console.cloud.google.com/).
2. Créez (ou sélectionnez) un projet.
3. **APIs & Services → Library** → cherchez **« Gmail API »** → **Enable**.

### 2.2 Écran de consentement OAuth

1. **APIs & Services → OAuth consent screen**.
2. User type : **External** → Create.
3. Renseignez le nom de l'app, l'e-mail d'assistance et l'e-mail
   développeur.
4. **Scopes** : ajoutez :
   - `.../auth/gmail.readonly`
   - `.../auth/userinfo.email`
   - `openid`
5. **Test users** : ajoutez l'adresse Gmail du recruteur (celle qui recevra
   les CV). En statut *Testing*, seuls les comptes listés ici peuvent se
   connecter.

> ⚠️ **Point critique — expiration à 7 jours.**
> Tant que le statut de publication est **« Testing »**, Google **invalide
> le jeton de rafraîchissement au bout de 7 jours**. La récupération
> s'arrête alors, et l'app repasse automatiquement en état « non connecté »
> (il faudra recliquer sur *Connecter un compte Gmail*).
> Pour éviter ça : **OAuth consent screen → Publish app → In production**.
> Une app non vérifiée reste utilisable pour `gmail.readonly` avec peu
> d'utilisateurs — au premier login Google affiche un avertissement
> « app non vérifiée » qu'il suffit de contourner (*Advanced → Go to …*).

### 2.3 Identifiants OAuth

1. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
2. **Application type : « Web application »**
   (⚠️ **PAS** « Desktop » — l'app utilise une URL de redirection fixe que
   seul le type *Web* permet d'enregistrer).
3. Sous **Authorized redirect URIs**, ajoutez **exactement** :

   ```
   http://127.0.0.1:8000/api/auth/google/callback
   ```

4. **Create** → copiez le **Client ID** et le **Client secret**.

---

## 3. Dans l'application

1. Ouvrez **Paramètres** (bouton en bas de la barre latérale).
2. Section **Source d'e-mails** :
   - Collez le **ID client OAuth** et le **Secret client OAuth**.
   - Cliquez **Enregistrer les identifiants Google**.
3. Le bouton **Connecter un compte Gmail** apparaît alors → cliquez dessus.
4. Le navigateur s'ouvre sur l'écran de consentement Google → approuvez
   (cliquez à travers l'avertissement « non vérifiée » si présent).
5. La page **« Connected! »** s'affiche → revenez à l'app. Le statut affiche
   l'adresse liée sous ~2 minutes.

Pour changer d'identifiants plus tard : **Modifier les identifiants
Google** (réaffiche les champs ID/secret). Pour délier le compte :
**Déconnecter**.

---

## 4. Ce qui se passe ensuite

- Le premier cycle de récupération a lieu **dans les 10 minutes** (ou
  immédiatement si le backend est redémarré).
- Seuls les e-mails **non lus avec pièce jointe `.pdf`** sont traités ;
  chaque e-mail traité est marqué **lu**.
- Les PDF apparaissent dans
  `~/Library/Application Support/AICV/resumes/` (nom `<uuid>_<fichier>.pdf`),
  puis sont extraits par Ollama et deviennent des fiches candidat.

---

## 5. Dépannage

| Symptôme | Cause probable / solution |
|---|---|
| `redirect_uri_mismatch` à la connexion Google | L'URL de redirection n'est pas **exactement** `http://127.0.0.1:8000/api/auth/google/callback`, ou le type de client n'est pas **Web application**. |
| Rien ne se passe / « Identifiants Google manquants ou invalides » | ID client / secret non enregistrés ou erronés. Recliquez sur *Modifier les identifiants Google* et ressaisissez-les. |
| Ça marchait, puis plus rien après ~1 semaine | Expiration des 7 jours du mode *Testing* (§2.2). Reconnectez le compte, ou passez l'app **En production**. |
| Aucun CV ingéré | Backend non démarré sur `:8000` ; e-mails déjà lus ; ou PDF scanné / image uniquement (pas de couche texte → rejeté, **aucun OCR** dans l'app). |
| Avertissement macOS Gatekeeper / quarantaine | Sans rapport avec cette fonctionnalité (voir `HANDOFF.md` pour la distribution). |

---

## 6. Détails techniques (pour info)

- Les identifiants OAuth et les jetons Gmail sont stockés dans
  `~/Library/Application Support/AICV/settings.json` (clés
  `google_client_id`, `google_client_secret`, `gmail_refresh_token`, …).
  C'est volontaire : l'app packagée ne lit pas de `.env`, donc `settings.json`
  fait foi (les variables d'env restent un repli pour le mode développement).
- En cas d'échec de rafraîchissement du jeton (expiration / révocation),
  l'app efface les identifiants Gmail et journalise un avertissement clair,
  pour que l'interface repasse en « non connecté » au lieu d'échouer
  silencieusement en boucle.
- Endpoints concernés : `POST/DELETE /api/settings/google-oauth`,
  `POST /api/auth/google/start`, `GET /api/auth/google/callback`.
