# VibeTogether

> Listen to Spotify together with friends, in real time.

VibeTogether is a [Spicetify](https://spicetify.app) extension that keeps playback in sync across several Spotify
desktop clients using peer-to-peer connections. Create a session, share the code, and everyone hears the same song
at the same moment.

## Features

- 🎵 **Real-time sync** — every listener hears the same track at the same position
- 👥 **Sessions with codes** — create a room or join one with a short code
- 🔒 **Host-only mode** — choose who is allowed to change tracks
- 🔄 **Manual resync** — force everyone back in sync with one click
- 🎛️ **Playback controls** — play, pause, next and previous from the session panel
- 📱 **Draggable panel** — place the UI anywhere on screen; its position is remembered
- 🌐 **Up to 20 listeners** per session

## Installation

### From the Spicetify Marketplace

1. Open the Marketplace in Spotify.
2. Search for **VibeTogether**.
3. Click **Install**.

### Manual

1. Copy `vibeTogether.js` into your Spicetify extensions folder:
   - **Windows:** `%appdata%\spicetify\Extensions\`
   - **Linux / macOS:** `~/.config/spicetify/Extensions/`
2. Enable it:
   ```bash
   spicetify config extensions vibeTogether.js
   spicetify apply
   ```
3. Restart Spotify.

## Usage

1. Click the **VibeTogether** button (people icon) in Spotify's top bar.
2. **Create a session** and share the code with your friends — or **join** one with a friend's code.
3. Control playback from the session panel.
4. As the host, turn on **host-only mode** to stop others from changing tracks.

## Requirements

- Spotify desktop for Windows, macOS or Linux
- Spicetify 2.0 or newer
- An internet connection (used for P2P signaling)

## How it works

VibeTogether uses [PeerJS](https://peerjs.com/) for direct peer-to-peer connections, with a free public signaling
server to introduce peers. The host's playback state (track, position, play/pause) is broadcast to every listener,
and each client corrects itself automatically when it drifts.

## Troubleshooting

| Problem | Fix |
|---|---|
| Can't connect | Check your internet connection and that the code is correct |
| Out of sync | Click **Manual Sync** in the session panel |
| Button not showing | Make sure the extension is enabled in your Spicetify config and run `spicetify apply` |

## Credits

- UI based on the [CoListen](https://github.com/CharlieS1103/spicetify-plugins) extension
- P2P connections by [PeerJS](https://peerjs.com/)

## License

[MIT](LICENSE.md)
