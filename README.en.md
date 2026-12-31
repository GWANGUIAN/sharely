<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/brand/icons/logo-lockup-on-dark.svg">
    <img src="packages/brand/icons/logo-lockup.svg" height="64" alt="Sharely">
  </picture>
</h1>

<p align="center">Copy with a shortcut and paste on another device.<br>Share your clipboard and files between Windows, Mac, Android and iPhone.</p>

<p align="center">
  <a href="https://github.com/GWANGUIAN/sharely/actions/workflows/ci.yml"><img src="https://github.com/GWANGUIAN/sharely/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
</p>

<p align="center"><a href="https://sharely.stream/en">Website</a> · <a href="README.md">한국어</a> · English</p>

<p align="center">
  <img src="docs/assets/readme-en.webp" width="960" alt="The Sharely page. The Windows app and the Android app show the same list, joined by a blue ribbon.">
</p>

## How it works

| | Windows | Mac |
|---|---|---|
| Copy to other devices | `Ctrl` + `Shift` + `C` | `⇧` `⌘` `C` |
| Paste from other devices | `Ctrl` + `Shift` + `V` | `⇧` `⌘` `V` |

- **No need to open the app.** Press the keys in the program you are using. Your normal clipboard stays as it is.
- **Any combination.** Connect PCs and phones, or just phones, and send to all of them or only one.
- **Text, links, photos and files.** Each file can be up to 500 MB.
- **No account.** Connect a device with a QR code or 6 digits.
- **Encrypted on your device.** The server never has the key.

## Install

> [!NOTE]
> The first version isn’t published yet, so these addresses don’t work yet.

| Device | Get it | Needs |
|---|---|---|
| Windows | [Installer](https://app.sharely.stream/download/windows) | Windows 11 |
| Mac | [DMG](https://app.sharely.stream/download/macos) | Apple silicon, macOS 14 or later |
| Android | [APK](https://app.sharely.stream/download/android) | Android 10 or later |
| iPhone | Open [app.sharely.stream](https://app.sharely.stream) in Safari | Add it to the Home Screen |

Your first device needs a **registration key** from the administrator. You add other devices from one that is already connected.

<details>
<summary>If you see a warning while installing</summary>

- **Windows:** press `More info`, then `Run anyway`. The app isn’t signed with a paid certificate yet.
- **Mac:** open System Settings, go to `Privacy & Security` and press `Open Anyway`. The shortcuts also need the Accessibility permission.
- **Android:** when you open the file, allow installing apps from this source.

</details>

## What each device can do

| | Windows | Mac | Android | iPhone |
|---|---|---|---|---|
| Send without opening the app | Shortcut | Shortcut | Share menu, selection menu, tile | Not available |
| Paste without opening the app | Shortcut | Shortcut | Put on the normal clipboard (optional) | Not available |
| Send files | Drop, choose, shortcut | Drop, choose, shortcut | Share menu, choose | Choose in the app |
| Received files | Downloads | Downloads | Downloads | Saved with a button |
| Updates | In the app | In the app | You’re told, then install it | Automatic |

The [feature table](docs/product/feature-matrix.md) (in Korean) has the details, and what has not been verified yet.

## Privacy and security

| What the server doesn’t know | What the server knows |
|---|---|
| What texts and links say, what is in files and their names, the key to decrypt them | The names and types of devices, when something is sent and how large it is |

Text that hasn’t arrived yet is kept encrypted for up to 7 days, files for up to 24 hours. There has been no external security audit. The [security design](docs/architecture/security.md) (in Korean) describes the encryption and its limits.

## Structure

```mermaid
flowchart LR
  PC["Windows, Mac<br/>Tauri"] <--> R
  A["Android<br/>Capacitor, Kotlin"] <--> R
  I["iPhone<br/>web app"] <--> R
  R["Relay<br/>Cloudflare Workers<br/>passes on encrypted data only"]
```

The apps share their screens and sync in TypeScript. Only what needs the operating system, such as shortcuts, is written for each device. More in Korean: [overview](docs/architecture/overview.md) · [packages](docs/architecture/packages.md)

## Development

You need Node 24 or later and pnpm. pnpm switches to the version this repository asks for.

```sh
pnpm install
pnpm check                              # format, types, tests, build
pnpm --filter @sharely/landing dev      # website
pnpm --filter @sharely/desktop dev      # Windows and macOS app
```

In Korean: [documents](docs/README.md) · [working rules](CLAUDE.md) · [releases and updates](docs/architecture/release.md)

---

<sub>Windows is a trademark of the Microsoft group of companies. Mac and iPhone are trademarks of Apple Inc. Android is a trademark of Google LLC. Sharely is not affiliated with them.</sub>
