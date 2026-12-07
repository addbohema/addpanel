# Panel ADD for Windows

Run the following from the repository root on Windows x64 with Node.js, npm and Inno Setup installed:

```powershell
npm ci
& .\windows\package.ps1 -InnoCompiler 'C:\path\to\ISCC.exe'
```

If npm skips the Electron installation script, run `node .\node_modules\electron\install.js` before packaging. The installer is written to `release/`. Set the same release version in `windows/electron-package.json` and `windows/PanelADD.iss`; keep the Inno Setup `AppId` for upgrades.

The desktop app uses the Firebase project in `firebase-applet-config.json`. Packaging does not deploy Firestore rules. Google sign-in uses the system browser and requires `localhost` to be authorized in Firebase Authentication for this configuration.
