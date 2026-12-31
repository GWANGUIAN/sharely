import type { ko } from "./ko.ts";

export const en: Record<keyof typeof ko, string> = {
  "meta.title": "Sharely: Copy here. Paste there.",
  "meta.description":
    "Copy with a shortcut and paste on another device. Share your clipboard and files between Windows, Mac, Android and iPhone.",
  "nav.download": "Install",
  "nav.otherLanguage": "한국어",
  "nav.skip": "Skip to content",
  "hero.copy": "Copy here.",
  "hero.paste": "Paste there.",
  "hero.body":
    "On a PC or Mac, just press a shortcut without opening the app. What you copy is ready on your Android phone and iPhone too.",
  "hero.copyKeys": "Copy",
  "hero.pasteKeys": "Paste",
  "hero.download": "Install Sharely",
  "hero.key": "You need a registration key to start.",
  "hero.windowsAlt": "The Windows app, with a list of texts and files from other devices.",
  "hero.androidAlt": "The Android app, showing the same list as the PC.",

  "shortcut.title": "The copy and paste you know, plus Shift",
  "shortcut.body":
    "Select text or a file in any program and press the keys. Press the paste shortcut on another computer, and it lands where your cursor is.",
  "shortcut.from": "On your PC",
  "shortcut.to": "On your Mac",
  "shortcut.sampleBefore": "Hi there. ",
  "shortcut.sample": "The meeting is tomorrow at 3 pm.",
  "shortcut.sampleAfter": " Please send the slides before noon.",
  "shortcut.answer": "To do: ",
  "shortcut.separateTitle": "Your own clipboard stays yours",
  "shortcut.separateBody":
    "Normal copy and paste work as always. Only the Sharely shortcuts go further.",
  "shortcut.olderTitle": "Much earlier copies, too",
  "shortcut.olderBody": "Search for an earlier item in a small window and paste it right away.",
  "shortcut.changeTitle": "Keys that suit you",
  "shortcut.changeBody":
    "If another app uses the same keys, change them, or leave them to that app.",

  "preview.title": "See what you’ll paste before you paste it",
  "preview.body":
    "Hold the paste shortcut, and what you’re about to paste appears in the middle of your screen. Not the one you want? Keep holding and flip back through earlier items.",
  "preview.alt":
    "The paste preview window. It shows a photo, the third of four items, with a newer and an older item on either side.",
  "preview.itemText": "The meeting is tomorrow at 3 pm.",
  "preview.itemTextFrom": "My PC · just now",
  "preview.itemFile": "Quarterly report.pdf",
  "preview.itemFileFrom": "MacBook · 5 min ago",
  "preview.itemImage": "Seaside.jpg",
  "preview.itemImageFrom": "My phone · 12 min ago",
  "preview.itemLink": "https://sharely.stream/en",
  "preview.itemLinkFrom": "My PC · 1 hr ago",
  "preview.holdTitle": "Hold to look",
  "preview.holdBody": "Text shows its words, a photo its picture, and a file its name.",
  "preview.pickTitle": "Pick with the arrows",
  "preview.pickBody": "Press → for an older item and ← for a newer one.",
  "preview.releaseTitle": "Let go to paste",
  "preview.releaseBody": "The item you see lands where your cursor is.",
  "preview.note":
    "Works on Windows and Mac. To paste the moment you press, turn the preview off in the settings.",

  "devices.title": "PC to phone, phone to phone",
  "devices.body":
    "Once connected, all your devices see the same list. Send to all of them, or pick just one.",
  "devices.computer": "Windows, Mac",
  "devices.computerBody":
    "Send and paste with shortcuts. You can also drop files on the window. Files you receive are saved to your Downloads folder.",
  "devices.android": "Android",
  "devices.androidBody":
    "Send from the share menu, the menu for selected text, or a Quick Settings tile. Copy what arrives from its notification.",
  "devices.iphone": "iPhone",
  "devices.iphoneBody":
    "A web app that you add to your Home Screen. Open it, then send and copy with a button.",
  "devices.what": "Send text, links, photos and files. Each file can be up to 500 MB.",

  "connect.title": "No account. Just one QR code.",
  "connect.body": "No email, no password. A device you already use lets the new one in.",
  "connect.step1": "On a device you already use, press “Add device”.",
  "connect.step2": "Scan the QR code with the new device, or enter the 6 digits.",
  "connect.step3":
    "If you entered the digits, check that both screens show the same pictures. Done.",
  "connect.alt": "The add-device screen of the Windows app, with a QR code and six digits.",

  "private.title": "Even we can’t read it",
  "private.body":
    "Your device encrypts everything before sending, and the device that receives it decrypts it. The server never has the key.",
  "private.unknownTitle": "What the server doesn’t know",
  "private.unknown1": "What your texts and links say",
  "private.unknown2": "What is in your files, and their names",
  "private.unknown3": "The key to decrypt them",
  "private.knownTitle": "What the server knows",
  "private.known1": "The names and types of your devices",
  "private.known2": "When you send something, and how large it is",
  "private.kept":
    "Text that hasn’t arrived yet is kept encrypted for up to 7 days, files for up to 24 hours. A file is deleted sooner once every device has it.",

  "platforms.title": "What each device can do",
  "platforms.feature": "Feature",
  "platforms.send": "Send without opening the app",
  "platforms.sendAndroid": "Share menu, selection menu, tile",
  "platforms.paste": "Paste without opening the app",
  "platforms.pasteAndroid": "Put on the normal clipboard (optional)",
  "platforms.files": "Send files",
  "platforms.customizable": "(customizable)",
  "platforms.filesComputer": "Drop, choose, shortcut",
  "platforms.filesAndroid": "Share menu, choose",
  "platforms.filesIphone": "Choose in the app",
  "platforms.saved": "Received files",
  "platforms.savedFolder": "Saved to Downloads",
  "platforms.savedIphone": "Saved with a button",
  "platforms.updates": "Updates",
  "platforms.updatesComputer": "In the app",
  "platforms.updatesAndroid": "You’re told, then install it",
  "platforms.updatesIphone": "Automatic",
  "platforms.no": "Not available",

  "download.title": "Install it on every device you use",
  "download.key":
    "Your first device needs a registration key, which you get from the administrator. After that, you connect other devices with a QR code.",
  "download.thisDevice": "This device",
  "download.windows": "Get it for Windows",
  "download.windowsNeeds": "Windows 11",
  "download.windowsNote":
    "If you see “Windows protected your PC”, press “More info” and then “Run anyway”. It appears because the app isn’t signed with a paid certificate yet.",
  "download.mac": "Get it for Mac",
  "download.macNeeds": "Apple silicon, macOS 14 or later",
  "download.macNote":
    "If macOS blocks the first launch, open System Settings, go to Privacy & Security and press “Open Anyway”. The shortcuts also need the Accessibility permission.",
  "download.android": "Get it for Android",
  "download.androidNeeds": "Android 10 or later",
  "download.androidNote":
    "This app comes from here, not from Google Play. When you open the file, allow installing apps from this source.",
  "download.iphone": "Open it on iPhone",
  "download.iphoneNeeds": "Safari",
  "download.iphoneNote":
    "Open app.sharely.stream in Safari. It shows you how to add Sharely to your Home Screen.",

  "faq.title": "Questions and answers",
  "faq.keyQ": "Where do I get a registration key?",
  "faq.keyA":
    "Sharely is for people who know each other, so there is no public sign-up. Start your first device with a key from the administrator, then connect your other devices to it.",
  "faq.offQ": "What if the other device is off?",
  "faq.offA":
    "It arrives when the device is back on. Text waits for up to 7 days, files for up to 24 hours.",
  "faq.passwordQ": "Is it safe to copy a password?",
  "faq.passwordA":
    "If a password manager marks something as private, Sharely doesn’t send it and tells you so. Sharing everything you copy is off unless you turn it on.",
  "faq.countQ": "How many devices can I connect?",
  "faq.countA": "Up to 10. You can disconnect devices you no longer use in your list of devices.",
  "faq.lostQ": "I lost a device.",
  "faq.lostA":
    "Disconnect it from another device. It can’t receive anything you send after that. What it already received stays on it.",

  "footer.source": "See the code on GitHub",
  "choose.title": "Choose your language",
};
