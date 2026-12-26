---
source:
  start:
    "a5068cc8e3a43efa"
  "#on-a-mac":
    "528be53e1395767f"
  "#on-linux":
    "fde4398c6d62f791"
  "#on-windows":
    "225b8caebdb39382"
  "#on-android":
    "1c48a3f0687b7ddf"
  "#what-you-need":
    "d6255e0fa569bf02"
  "#your-first-launch":
    "d2ffca160c1f3265"
title: Installieren
description: Installiere Miko Crew auf Mac, Linux, Windows oder Android.
---

Lade die stabile Version von Miko Crew für [Mac](https://getinfinitary.com/downloads/#macos), [Linux](https://getinfinitary.com/downloads/#linux) oder [Windows](https://getinfinitary.com/downloads/#windows) herunter.
Willst du einen Download überprüfen, vergleiche seine SHA-256-Prüfsumme mit der, die auf der Download-Seite neben dieser Datei steht.

## Auf einem Mac {#on-a-mac}

Lade das **Disk-Image (.dmg)** für einen Mac mit Apple-Chip oder einen Intel-Mac herunter.
Öffne es und zieh Miko Crew in **Programme**.
Wählst du stattdessen das **ZIP**, öffne es und verschieb die entpackte Miko-Crew-App in **Programme**.

## Auf Linux {#on-linux}

Wähl das **.deb**-Paket für Ubuntu oder Debian oder das **.rpm**-Paket für Fedora oder openSUSE und öffne es mit der Software-Installation deines Systems.
openSUSE fragt nach, bevor es ein Paket ohne Signatur installiert, also installier das .rpm dort im Terminal mit `sudo zypper install --allow-unsigned-rpm ./infinitary-*.rpm`.
Für Arch oder Omarchy nutz das Arch-Paketrezept; für NixOS das Nix-Rezept.
Auf anderen x64- oder ARM64-Linux-Systemen lade das **AppImage** herunter, erlaube ihm in den Dateieigenschaften, als Programm zu laufen, und öffne es dann.
Mit einem AppImage kann dein Computer nicht bestätigen, dass du es bist, deshalb lassen sich die Nutzungen deiner Crew dort nur von einem Telefon, Mac oder Windows-PC erlauben, das sie freigibt; die .deb-, .rpm- und Arch-Pakete bestätigen dich auf dem Computer selbst.

## Auf Windows {#on-windows}

Miko Crew für Windows ist experimentell.
Lade den **Installer (.exe)** für einen Windows-11-PC mit einem 64-Bit-Prozessor von Intel oder AMD herunter.
Der Installer ist noch nicht mit einem Zertifikat signiert, das Microsoft überprüft, daher kennt Windows seinen Herausgeber nicht und warnt vor der Installation zweimal:

1. Wenn dein Browser sagt, dass die Datei nicht häufig heruntergeladen wird, wähl **Beibehalten** und dann **Trotzdem beibehalten**.
2. Wenn du ihn öffnest, meldet Windows „Der Computer wurde durch Windows geschützt“ mit einem unbekannten Herausgeber.
   Wähl **Weitere Informationen** und dann **Trotzdem ausführen**.

Wenn die intelligente App-Steuerung aktiviert ist, blockiert Windows diesen Build und bietet keinen Weg, ihn auszuführen.
Lass die intelligente App-Steuerung bitte aktiviert und warte auf den signierten Build.

Der Installer installiert Miko Crew nur für dich, fügt es dem Startmenü hinzu und öffnet es.
Hat dein PC kein Git for Windows, bietet Miko Crew beim ersten Start an, es zu installieren, denn deine Crew braucht es.

## Auf Android {#on-android}

[Miko Crew auf Android](/de/iphone-and-ipad/)

## Was du brauchst {#what-you-need}

- **Einen Computer.**
  Einen Mac mit macOS 12 oder neuer, einen Linux-Computer mit x64- oder ARM64-Prozessor oder einen Windows-11-PC mit x64-Prozessor (experimentell).
- **Ein KI-Abo.**
  Dein erster Offizier braucht mindestens ein Abo, das antworten kann: Codex, Grok, Claude, Kimi Code, Copilot, OpenCode Go, OpenRouter mit einem API-Schlüssel oder Amazon Bedrock mit deiner AWS-Anmeldung.
- **Claude Code, für Claude.**
  Wenn du ein Claude-Abo nutzt, installier zuerst Claude Code auf diesem Computer.
  Miko Crew nutzt das Claude Code, das du installiert hast.

## Dein erster Start {#your-first-launch}

1. Öffne Miko Crew.
   Das Fenster begrüßt dich und zeigt für jeden Anbieter eine Schaltfläche.
2. Wähl deinen Anbieter und melde dich so an, wie er es verlangt: in deinem Browser, mit einem Code oder mit einem Schlüssel, den du einfügst.
3. Sobald ein Abo antworten kann, öffnet sich das Nachrichtenfeld, und dein erster Offizier ist bereit.

Richte deinen ersten Offizier auf einem Computer ein, der möglichst oft eingeschaltet bleibt.
Deine anderen Geräte brauchen deinen ersten Offizier wach.

Wie du Miko Crew später aktualisierst oder entfernst, steht unter [Miko Crew aktualisieren und entfernen](/de/update-and-remove/).
Wenn etwas nicht funktioniert, siehe [Hilfe bekommen](/de/get-help/).
