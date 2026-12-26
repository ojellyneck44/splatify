# App Store checklist (the iPhone app, `ios/`)

From Apple's App Review Guidelines (read 2026-12-24) and [hirbod's checklist](https://gist.github.com/hirbod/0bce8482d1282cd7cfa6d6ff97d9c222).

## How the app is built
- **Native screens, the website's engine.** Every screen, button, sheet and the camera is SwiftUI. What makes a splat, draws it, makes the 3D model and
  poses it is the site's own code, inside the app (`ios/bundle-web.mjs` copies it; `ios/Engine/`), run in a web view that shows only the 3D picture.
  One engine means an app scan and a website scan are the same scan. The first version's own trainer was a stand-in and its splats were unusable.
- **Two builds.** `xtool` for trying it. For the App Store: `cd ios && node bundle-web.mjs && xcodegen`, open `Splatify.xcodeproj`, Product > Archive
  (App Store Connect needs the icon in an asset catalog, which only the Xcode build has).

## Rules, and how the app meets them
| Rule | What it asks | Here |
|---|---|---|
| 1.2 Other people's work | a filter, report, block, contact | Only splats whose link someone was given can be opened; Report (POST /api/jobs/ID/report emails the owner) and Hide on each that isn't yours; Contact on the home page. **Answer reports within 24 hours.** |
| 2.1 Complete | no placeholders, a way in for the reviewer | No account is needed to try everything. In the review notes: say so, and give a link to a finished splat. |
| 2.4.2 Heat and battery | don't strain the phone | The person is told it gets warm; training pauses in the background. |
| 2.5.1 / 2.5.2 | public APIs only; no code downloaded | All JavaScript, WebAssembly and models ship in the app; the site is only asked for data. |
| 2.5.4 Background | only for what it's meant for | No background modes are declared. |
| 2.5.14 Recording | clearly shown | The camera shows a red dot and a clock. No sound is recorded, so no microphone permission. |
| 3.1.3(e), 3.1.5 | things used outside the app are paid for outside in-app purchase | Figurines are paid for on Stripe's page. |
| 4.2 More than a website | native features | Native camera with live advice from the gyroscope, Photos picker, share sheet, haptics, native navigation. The biggest risk: say it in the review notes. |
| 4.8 Sign in | Sign in with Apple beside Google and GitHub | Done, first in the list. |
| 5.1.1 | purpose strings that say why; no account forced; delete in the app | Camera, motion, add to Photos. Account sheet > Delete account removes the list and the kept videos. |
| 5.1.2 | say who gets the data, before it goes | Privacy page; frames go to splatify's server only so the splat can be shared. A 3D model goes to the printing company only after "Go on" to an exact price, and the page says so there (2026-12-26; the model page used to send it by being opened, now it shows our estimate). |

## Before sending it in
1. **The owner:** an Apple Developer account, `Splatify.xcodeproj` signed with it, and a run on a real iPhone (the Simulator can't train).
2. Sign in with Apple switched on for the App ID net.splatify.app in the developer account (the server already accepts that id). **Not done, needed before review:** deleting
   an account must also cancel its Sign in with Apple at Apple (POST appleid.apple.com/auth/revoke). It needs a Sign in with Apple key from that account, set as
   secrets; then the app sends `authorizationCode` at sign-in, the server trades it for a refresh token and `deleteAccount` (functions/_lib/auth.js) revokes it.
3. App Store Connect: 6.9" iPhone and 13" iPad screenshots of the app itself, the privacy answers as in `PrivacyInfo.xcprivacy`, the age rating (people share
   their own scans), support address https://splatify.net/contact, privacy https://splatify.net/privacy.
4. Not "beta" anywhere. Say in the description that making splats needs iOS 26; older iPhones can film, send, view, share and order.
5. Description, keywords and screenshots name no other app, and never Android or another platform (guideline 2.3.10).
6. **EU trader status** (Digital Services Act): figurines are sold, so the app counts as a trader's, and App Store Connect shows an address, phone and
   email to everyone in the EU. Use a business address or a PO box and a separate number, not a home one; or leave the EU out at first.
7. **App Store Small Business Program**: 15% instead of 30%, but only once applied for (developer.apple.com/app-store/small-business-program). Nothing
   is sold through Apple today; apply anyway, before anything is.
8. **Nominate it for featuring** in App Store Connect (Nominations), at least 3 weeks before the release date.
9. The update screen is in the first version already (`GET /api/app`): set the Pages variable `APP_MIN` to the oldest version still allowed, and
   `APP_URL` to the App Store address once there is one.
10. Checked against [app-store-approval](https://github.com/artbyjazi/app-store-approval) (MIT, rules read, not installed) on 2026-12-26: privacy manifest and its reason
    codes, purpose strings, export compliance, launch screen, terms and privacy in the app, contact form, no other platform named, no secrets in the built app: all in order.
    Age rating is five tiers now (4+, 9+, 13+, 16+, 18+). Try it once in Airplane Mode after a fresh install.
