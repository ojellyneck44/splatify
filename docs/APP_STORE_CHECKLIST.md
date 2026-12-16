# App Store Publishing Checklist (iOS Native App)

Based on Apple App Store Review Guidelines and [hirbod's App/Play Store checklist](https://gist.github.com/hirbod/0bce8482d1282cd7cfa6d6ff97d9c222).

## Implemented in `ios/`
1. **Native Engine (No Website-in-a-Box / No `WKWebView`):**
   - `Engine/FrameExtractor.swift`: `AVAssetImageGenerator` + `Accelerate`/Laplacian sharpness selection + static black-border cropping.
   - `Engine/NativeSfM.swift`: `ARKit` 6-DoF pose tracking for in-app capture + `Vision` (`VNTranslationalImageRegistrationRequest`) + triangulated point cloud + `sceneUp` / `lookTarget` for imported videos.
   - `Engine/NativeTrainer.swift` + `Resources/SplatShaders.txt`: Native Metal compute pipeline (`trainAccumulateGrad` + `adamStep`) optimizing Gaussian positions, log-scales, logit-opacity, and RGB on the iPhone GPU, with thermal-state throttling.
   - `Engine/MetalSplatViewer.swift` + `Engine/PlyIO.swift`: Real-time Metal 3DGS renderer (GPU bitonic depth sort + alpha-blended Gaussian quads) reading/writing `splatify.net` Morton-chunked compressed `.ply` and `view.json`.
   - `Capture/CaptureView.swift` + `Capture/CaptureJudge.swift`: Native `AVCaptureSession` / `ARSession` + `CoreMotion` 60 Hz IMU + 12-sector live coverage ring + 3-lap/room guidance + haptics.
2. **Permissions (`ios/App-Info.plist`):**
   - Detailed user-value descriptions for `NSCameraUsageDescription`, `NSMicrophoneUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSPhotoLibraryAddUsageDescription`, and `NSMotionUsageDescription`.
   - Native system permission prompts only (no closable pre-prompt dialogs).
3. **Apple Privacy Manifest (`ios/Sources/Splatify/Resources/PrivacyInfo.xcprivacy`):**
   - Declares Required Reason APIs: `UserDefaults` (`CA92.1`), `FileTimestamp` (`C617.1`), `DiskSpace` (`E174.1`), `SystemBootTime` (`35F9.1`).
   - Declares non-tracking account data (`EmailAddress`, `UserID`, `PhotosorVideos` for App Functionality, `NSPrivacyTracking = false`).
4. **Sign in with Apple + Account Deletion (`ios/Sources/Splatify/App/AccountView.swift`, `ios/Splatify.entitlements`):**
   - Includes `SignInWithAppleButton` (`com.apple.developer.applesignin`) alongside Google/GitHub/Email (Guideline 4.8).
   - Includes in-app **Delete Account** (`POST /api/auth/delete`) with confirmation (Guideline 5.1.1(v)).
   - Links to Privacy Policy and Terms of Service.
5. **User-Generated Content (UGC) Safety (`ios/Sources/Splatify/App/SplatDetailView.swift`):**
   - **Report / Hide** menu on shared splats (`Report inappropriate content`, `Hide from my list`), persisting hidden IDs locally.
6. **App Metadata & Size (`ios/xtool.yml`, `ios/App-Info.plist`, `ios/Resources/AppIcon.png`):**
   - Version `1.0.0` (build `1`), no "beta" / "alpha" / "test" labels.
   - `1024x1024` opaque PNG AppIcon (no alpha channel).
   - Zero bundled media bloat; splats and models are fetched on-demand via `URLSession` (`https://splatify.net`, IPv6-compatible via Cloudflare).

## Remaining Before App Store Connect Submission
1. **Sign & Deploy to Physical iPhone:** Run `xtool auth login` (your Apple Developer account + 2FA), then `cd ios && xtool dev run` with your iPhone unlocked and connected.
2. **Backend `/api/auth/apple`:** Add Apple identity-token JWT verification (`https://appleid.apple.com/auth/keys`) in `functions/api/auth/[[route]].js` so Sign in with Apple completes server-side session creation.
3. **UGC Moderation Endpoint:** Wire the "Report inappropriate content" button in `SplatDetailView.swift` to a backend `/api/jobs/<id>/report` endpoint (and review reports within 24 hours).
4. **App Store Connect:** Prepare iPhone 6.7"/6.5" and iPad screenshots (no Android devices, no "beta" text, no unshipped features), set App Privacy answers matching `PrivacyInfo.xcprivacy`, and publish live `/privacy` and `/terms` pages on `splatify.net`.
