<div align="center">

# VibeTogether

**Listen to Spotify in sync with your friends, like a Jam, but free for everyone.**

![Version](https://img.shields.io/github/package-json/v/proskilah/vibe-together?style=flat-square&color=1ed760&label=version)
[![License: MIT](https://img.shields.io/badge/license-MIT-1ed760?style=flat-square)](LICENSE.md)
[![Made for Spicetify](https://img.shields.io/badge/made%20for-Spicetify-1ed760?style=flat-square&logo=spotify&logoColor=white)](https://spicetify.app)

[**Download**](https://github.com/proskilah/vibe-together/blob/main/vibeTogether.js) · [Install](#install) · [Report a bug](https://github.com/proskilah/vibe-together/issues/new/choose) · [Español](README.es.md)

![VibeTogether panel](preview.png)

</div>

One person starts a session and shares a 6-character code. Everyone else enters it and hears the same song at the same moment, in the Spotify desktop app with [Spicetify](https://spicetify.app). No Premium, no accounts, and no server to set up.

Vibecoded, hence the name. It started as a way for two people to listen together on PC, and it's shared here in case it helps someone else.

## What it does

- **Stays in sync.** Song, position, play and pause follow the host. Drift is corrected automatically.
- **Everyone can control it.** Use the panel or Spotify's own buttons. The host can switch to host-only control.
- **Shared queue.** Right-click a song → *Add to VibeTogether*.
- **Reactions.** Send ❤️ 🔥 😂 👏 😭 and everyone sees them float by.
- **Survives problems.** If the host leaves or crashes, the next person takes over with the same code. Dropped connections come back on their own, and if Spotify closes you can go back to the session with one click.
- **Handles ads.** If your free account gets an ad, the others keep listening and you catch up when it ends. If the host gets one, everyone waits. VibeTogether doesn't block or skip ads.
- **English and Spanish**, up to 20 people.

## Install

**Marketplace:** open Marketplace in Spotify → *Extensions* → search for **VibeTogether** → *Install*.

> **Not showing up?** Marketplace search only covers the extensions it has already loaded, starting with the most starred. Sort by *Last updated*, or scroll to the bottom until no more load, then search again. If sorting doesn't help, your Marketplace is an old version: [update it](https://github.com/spicetify/marketplace#readme) or install manually.

**Manual:** open [`vibeTogether.js`](https://github.com/proskilah/vibe-together/blob/main/vibeTogether.js), press the download button (top right of the file) and put it in your Spicetify `Extensions` folder (`%appdata%\spicetify\Extensions` on Windows, `~/.config/spicetify/Extensions` on macOS and Linux), then run:

```bash
spicetify config extensions vibeTogether.js
spicetify apply
```

## Update

Installed from Marketplace: restart Spotify and you have the latest version. There's no update button; Marketplace loads the newest build each time Spotify starts, and VibeTogether tells you when it has changed.

Installed manually: download the file again, replace the old one and run `spicetify apply`.

The panel shows your version at the bottom, and says so when a newer one is out. To know that, VibeTogether checks this repository when Spotify starts and every 6 hours.

## Use

1. Click the VibeTogether icon at the top of Spotify.
2. **Start a session** and share the code, or type a friend's code and **Join**.
3. Play music as usual. You can close the panel: the session stays active in a small bar.

Everyone needs Spotify desktop with VibeTogether 2 or newer.

## Good to know

- Each person plays the song from their own Spotify account. Only small messages travel between you: which song, where in it, names and profile pictures.
- Songs that aren't available in someone's country, and local files, can't play for them. They rejoin on the next song.
- Every new song takes a moment to load on each computer, so expect a short gap at the start.

## How it connects

Guests connect straight to the host with WebRTC. The free [PeerJS](https://peerjs.com) server introduces them. As in any peer-to-peer connection, the people in a session can see each other's IP address, so share codes with people you trust.

If a network blocks direct connections, the messages go through free public MQTT brokers instead (EMQX, HiveMQ, Eclipse), encrypted with a key derived from the room code. Networks that only allow ordinary web traffic may still not work.

VibeTogether relies on those free public services, and they can have outages. To use your own [PeerServer](https://github.com/peers/peerjs-server), everyone in the session can run this in the Spotify console:

```js
Spicetify.LocalStorage.set("vibeTogether:server", JSON.stringify({ host: "peer.example.com", port: 443, path: "/", secure: true }))
```

## Develop

```bash
npm install
npm run build   # src/ → vibeTogether.js
npm test        # needs Chrome; set CHROME=/path/to/chrome if it isn't found
```

The tests open several browser pages with a simulated Spotify player and connect them over real WebRTC.

## Credits

Interface and clock sync based on [CoListen](https://github.com/Sermyyy/CoListen) by Sermyyy (MIT). Connections by [PeerJS](https://peerjs.com) (MIT).

[MIT license](LICENSE.md)
