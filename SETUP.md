# Family Ledger — setup guide

About 15 minutes the first time. You need: a Google account (for Firebase) and a GitHub account.
Everything here is on free plans.

---

## 1. Create the Firebase backend (5 min)

1. Go to <https://console.firebase.google.com> → **Add project** → name it `family-ledger` → you can turn Google Analytics off → **Create**.
2. **Turn on anonymous sign-in**
   Build → **Authentication** → Get started → *Sign-in method* tab → **Anonymous** → Enable → Save.
   *(Why anonymous: Mom doesn't need an email or password. Each phone gets a private ID automatically; the family code links the phones.)*
3. **Create the database**
   Build → **Firestore Database** → Create database → location **asia-south1 (Mumbai)** → start in **production mode**.
4. **Paste the security rules**
   Firestore → **Rules** tab → delete what's there → paste the whole of [`firestore.rules`](firestore.rules) → **Publish**.
5. **Get the app config**
   Project settings (gear icon) → *Your apps* → click the **`</>` (Web)** icon → nickname `family-ledger` → Register app.
   You'll see a `firebaseConfig = { apiKey: ..., authDomain: ..., ... }` block. Keep this tab open.

> You don't need an "Android app" in Firebase or a `google-services.json`. The app talks to Firebase through its web SDK inside the APK.

---

## 2. Build the APK on GitHub (no Android Studio needed)

1. Create a **private** repo on GitHub, e.g. `family-ledger`, and push this folder:
   ```bash
   cd family-ledger
   git init && git add . && git commit -m "Family Ledger"
   git branch -M main
   git remote add origin https://github.com/<your-username>/family-ledger.git
   git push -u origin main
   ```
2. Repo → **Settings → Secrets and variables → Actions → New repository secret**. Add six secrets, copying each value from the `firebaseConfig` block:

   | Secret name | Value from firebaseConfig |
   |---|---|
   | `VITE_FIREBASE_API_KEY` | `apiKey` |
   | `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
   | `VITE_FIREBASE_PROJECT_ID` | `projectId` |
   | `VITE_FIREBASE_STORAGE_BUCKET` | `storageBucket` |
   | `VITE_FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` |
   | `VITE_FIREBASE_APP_ID` | `appId` |

3. Repo → **Actions** tab → **Build APK** → **Run workflow**. (The first push also triggers it, but it fails until the secrets exist — just re-run it.)
4. After ~5 minutes, open the finished run → scroll to **Artifacts** → download `family-ledger-apk`. Unzip it — inside is `family-ledger-build-N.apk`.

Every later push to `main` builds a new APK automatically.

---

## 3. Install on the phones

1. Send the `.apk` to your phone and Mom's (WhatsApp *as a document*, Google Drive, or USB).
2. Tap it → Android asks to allow installing from that app (WhatsApp/Files/Drive) → **Allow** → **Install**.
   Play Protect may say it's from an unknown developer — tap **Install anyway**. This is normal for apps not from the Play Store.
3. **Your phone:** open the app → type your name → **Start a family**. A sheet pops up with the 8-letter code — tap it to share on WhatsApp. (Later, tap your initial in the top-right to see it again.)
4. **Mom's phone:** open the app → type her name (e.g. *Mummy*) → **I have a family code** → type the code → **Join**.

That's it. Anything you add shows up on her phone within a second or two, and each expense also appears as a card in the chat she can react to or reply to.

**Updating:** install the newer APK over the old one. Your data stays (it lives in Firebase), and because every build is signed with the same key in `keystore/`, Android accepts it as an update.

---

## Building locally instead (optional)

Needs Node 22+, Android Studio, and JDK 21.

```bash
cp .env.example .env          # paste the six firebaseConfig values
npm install
npm run build
npx cap add android           # first time only
npx capacitor-assets generate --android --iconBackgroundColor '#C6F15C' --splashBackgroundColor '#FAFAF9' --splashBackgroundColorDark '#0B0B0C'
npx cap sync android
npx cap open android          # then ▶ Run, or Build → Build APK(s)
```

For quick UI work, `npm run dev` runs it in a desktop browser against the same Firebase project.

> An APK built on your laptop is signed with your laptop's debug key, which differs from the GitHub one. Pick one way of building and stick with it, or Mom will need to uninstall before updating.

---

## Good to know

- **Who can see what:** only phones that joined with the code can read the family's data. The rules also stop anyone editing or deleting entries they didn't add, and let each person change only their own reaction. Treat the code like a Wi-Fi password.
- **Updating the rules:** if you set up Firebase with an older copy of `firestore.rules`, paste the new one in again — reactions need it.
- **Offline:** entries and messages you add without internet show up instantly and sync when you're back online.
- **Reinstalling / new phone:** the app will ask to join again — enter the same code. The old phone's ID stays in the member list but can't do anything.
- **Cost:** stays inside Firebase's free tier (Spark plan) easily for a family.
- **Not included yet:** push notifications (needs the paid Blaze plan for Cloud Functions, though it costs ~₹0 at this scale), receipt photos (Firebase Storage also needs Blaze for new projects), and an iPhone version for Dad.

## Project layout

```
src/
  main.js                app startup, Home/Chat tabs, live listeners, Android back button
  firebase.js            Firebase init (anonymous auth + offline cache)
  data.js                every Firestore read/write
  summary.js             month totals, safe-to-spend-per-day, quick-add ranking, WhatsApp summary
  screens/home.js        hero, category bar, quick add, entry list
  screens/add-sheet.js   keypad sheet for adding an expense
  screens/chat.js        family chat + reactions + unread badge
  screens/family-sheet.js  family code, members, budget, your name
  screens/overlays.js    bottom sheets and confirm dialogs
  categories.js          expense categories + colours (edit to add/rename)
  haptics.js             small vibrations on taps and saves
  format.js              ₹ and date formatting
firestore.rules          security rules — paste into Firebase console
.github/workflows/build-apk.yml   cloud APK build
assets/                  source images for the app icon and splash screen
keystore/                fixed debug signing key so updates install cleanly
```
