# NexCall — WebRTC Video Chat

A peer-to-peer video/audio chat application built with **WebRTC** and **Socket.io**.

## Features

- 🎥 Real-time video & audio via WebRTC (P2P)
- 💬 In-call text chat
- 🔇 Toggle mic & camera on/off
- 👥 Multi-user rooms (up to 6 participants, auto grid layout)
- 📋 One-click room ID copy & share
- 🎨 Dark UI with smooth animations

## Tech Stack

| Layer | Tech |
|-------|------|
| Frontend | Vanilla HTML/CSS/JS |
| Signaling | Node.js + Socket.io |
| P2P Media | WebRTC (RTCPeerConnection) |
| STUN | Google Public STUN servers |

## Setup & Run

```bash
# Install dependencies
npm install

# Start the server
npm start

# For development with auto-restart
npm run dev
```

Open **http://localhost:3000** in your browser.

## How It Works

```
Peer A                   Signaling Server              Peer B
  |                       (Socket.io)                    |
  |--- join-room -------->|                               |
  |<-- room-peers --------|                               |
  |                       |<--------- join-room ---------|
  |<-- peer-joined -------|                               |
  |--- offer ------------>|-------> offer --------------->|
  |                       |<------- answer ---------------|
  |<-- answer ------------|                               |
  |--- ice-candidate ---->|-----> ice-candidate --------->|
  |<-- ice-candidate -----|<----- ice-candidate ----------|
  |                                                       |
  |<============ Direct P2P Media Stream ================>|
```

## Project Structure

```
webrtc-chat/
├── server/
│   └── index.js          # Express + Socket.io signaling server
├── public/
│   ├── index.html        # App shell
│   ├── css/style.css     # Styles
│   └── js/app.js         # WebRTC + Socket.io client logic
└── package.json
```

## Production Notes

- For HTTPS (required for getUserMedia on remote hosts), add SSL or use a reverse proxy (Nginx).
- For users behind strict NAT/firewalls, add a TURN server to `ICE_SERVERS` in `public/js/app.js`.
- Tested on Chrome, Firefox, Edge (latest versions).
