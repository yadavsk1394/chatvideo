/**
 * NexCall — WebRTC Video Chat Client
 * Uses Socket.io for signaling, WebRTC for P2P media
 */

const ICE_SERVERS = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ]
};

// ── State ──
const state = {
  socket: null,
  localStream: null,
  peers: new Map(),     // peerId -> { pc: RTCPeerConnection, stream, username }
  roomId: null,
  username: null,
  audioEnabled: true,
  videoEnabled: true,
  chatOpen: false,
  unreadChat: 0,
  mySocketId: null
};

// ── DOM ──
const $ = (id) => document.getElementById(id);
const lobby       = $("lobby");
const callScreen  = $("call-screen");
const videoGrid   = $("video-grid");
const chatPanel   = $("chat-panel");
const chatMsgs    = $("chat-messages");
const chatInput   = $("chat-input");
const roomBadge   = $("room-badge");
const peerCount   = $("peer-count");
const chatBadge   = $("chat-badge");

// ── Utilities ──
function showToast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2800);
}

function randomRoomId() {
  const adj = ["swift","quiet","bright","clever","amber","cosmic","solar","neon"];
  const noun = ["falcon","orbit","pixel","cipher","pulse","nexus","echo","wave"];
  return `${adj[Math.random()*adj.length|0]}-${noun[Math.random()*noun.length|0]}-${Math.floor(Math.random()*9000+1000)}`;
}

function updateGridClass() {
  const n = videoGrid.querySelectorAll(".video-tile").length;
  videoGrid.className = "video-grid" + (n >= 2 ? ` peers-${Math.min(n,6)}` : "");
}

function getInitial(name) {
  return (name || "?")[0].toUpperCase();
}

// ── Lobby ──
$("generate-room-btn").onclick = () => {
  $("room-input").value = randomRoomId();
};

$("join-btn").onclick = async () => {
  const username = $("username-input").value.trim() || "User" + Math.floor(Math.random()*1000);
  const roomId   = $("room-input").value.trim() || randomRoomId();

  try {
    state.localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
  } catch (e) {
    showToast("⚠ Camera/mic access denied. Check permissions.");
    console.error(e);
    return;
  }

  state.username = username;
  state.roomId   = roomId;

  // Show call UI
  lobby.classList.remove("active");
  callScreen.classList.add("active");
  roomBadge.textContent = roomId;

  addLocalTile();
  initSocket();
};

// ── Local Video Tile ──
function addLocalTile() {
  const tile = document.createElement("div");
  tile.className = "video-tile local-tile";
  tile.id = "tile-local";

  const video = document.createElement("video");
  video.autoplay = true;
  video.muted = true;
  video.playsInline = true;
  video.srcObject = state.localStream;

  const label = document.createElement("div");
  label.className = "tile-label";
  label.innerHTML = `<span class="dot"></span>${state.username} (You)`;

  tile.appendChild(video);
  tile.appendChild(label);
  videoGrid.appendChild(tile);
  updateGridClass();
}

function addRemoteTile(peerId, username, stream) {
  // Remove avatar placeholder if exists
  removeAvatarTile(peerId);

  const tile = document.createElement("div");
  tile.className = "video-tile";
  tile.id = `tile-${peerId}`;

  const video = document.createElement("video");
  video.autoplay = true;
  video.playsInline = true;
  if (stream) video.srcObject = stream;

  const label = document.createElement("div");
  label.className = "tile-label";
  label.innerHTML = `<span class="dot"></span>${username}`;

  const mutedBadge = document.createElement("div");
  mutedBadge.className = "tile-muted-badge";
  mutedBadge.id = `muted-${peerId}`;
  mutedBadge.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="1" y1="1" x2="23" y2="23"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/></svg>`;

  tile.appendChild(video);
  tile.appendChild(label);
  tile.appendChild(mutedBadge);
  videoGrid.appendChild(tile);
  updateGridClass();
}

function addAvatarTile(peerId, username) {
  const tile = document.createElement("div");
  tile.className = "video-tile";
  tile.id = `tile-${peerId}`;

  const avatar = document.createElement("div");
  avatar.className = "tile-avatar";
  avatar.textContent = getInitial(username);

  const label = document.createElement("div");
  label.className = "tile-label";
  label.innerHTML = `<span class="dot"></span>${username}`;

  tile.appendChild(avatar);
  tile.appendChild(label);
  videoGrid.appendChild(tile);
  updateGridClass();
}

function removeAvatarTile(peerId) {
  const old = $(`tile-${peerId}`);
  if (old) old.remove();
}

function removeTile(peerId) {
  const tile = $(`tile-${peerId}`);
  if (tile) tile.remove();
  updateGridClass();
}

// ── Socket.io ──
function initSocket() {
  state.socket = io();
  const socket = state.socket;

  socket.on("connect", () => {
    state.mySocketId = socket.id;
    socket.emit("join-room", { roomId: state.roomId, username: state.username });
  });

  // Existing peers in room
  socket.on("room-peers", (peers) => {
    peers.forEach(({ peerId, username }) => {
      addAvatarTile(peerId, username);
      createOffer(peerId, username);
    });
  });

  // New peer joined
  socket.on("peer-joined", ({ peerId, username }) => {
    addAvatarTile(peerId, username);
    addChatSystem(`${username} joined the room`);
    showToast(`${username} joined`);
  });

  socket.on("room-count", (n) => {
    peerCount.textContent = `${n} participant${n !== 1 ? "s" : ""}`;
  });

  // Receive offer → send answer
  socket.on("offer", async ({ from, username, offer }) => {
    const pc = createPeerConnection(from, username);
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit("answer", { to: from, answer });
  });

  // Receive answer
  socket.on("answer", async ({ from, answer }) => {
    const peer = state.peers.get(from);
    if (peer) {
      await peer.pc.setRemoteDescription(new RTCSessionDescription(answer));
    }
  });

  // ICE candidates
  socket.on("ice-candidate", async ({ from, candidate }) => {
    const peer = state.peers.get(from);
    if (peer && candidate) {
      try {
        await peer.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch(e) { console.warn("ICE add failed:", e); }
    }
  });

  // Peer left
  socket.on("peer-left", ({ peerId }) => {
    const peer = state.peers.get(peerId);
    if (peer) {
      peer.pc.close();
      addChatSystem(`${peer.username} left the room`);
      showToast(`${peer.username} left`);
      state.peers.delete(peerId);
    }
    removeTile(peerId);
  });

  // Chat message
  socket.on("chat-message", ({ from, username, message, timestamp }) => {
    const isSelf = from === state.mySocketId;
    addChatMessage(username, message, timestamp, isSelf);
    if (!state.chatOpen) {
      state.unreadChat++;
      chatBadge.textContent = state.unreadChat;
      chatBadge.classList.remove("hidden");
    }
  });

  // Peer media state
  socket.on("peer-media-state", ({ peerId, audio, video }) => {
    const badge = $(`muted-${peerId}`);
    if (badge) badge.classList.toggle("visible", !audio);
  });
}

// ── WebRTC ──
function createPeerConnection(peerId, username) {
  const pc = new RTCPeerConnection(ICE_SERVERS);

  state.peers.set(peerId, { pc, username, stream: null });

  // Add local tracks
  state.localStream.getTracks().forEach(track => pc.addTrack(track, state.localStream));

  // ICE
  pc.onicecandidate = ({ candidate }) => {
    if (candidate) {
      state.socket.emit("ice-candidate", { to: peerId, candidate });
    }
  };

  // Remote stream
  pc.ontrack = ({ streams }) => {
    const peer = state.peers.get(peerId);
    if (peer) peer.stream = streams[0];

    const existingTile = $(`tile-${peerId}`);
    const video = existingTile?.querySelector("video");

    if (video) {
      video.srcObject = streams[0];
    } else {
      addRemoteTile(peerId, username, streams[0]);
    }
  };

  pc.onconnectionstatechange = () => {
    console.log(`[${peerId}] Connection: ${pc.connectionState}`);
    if (pc.connectionState === "failed") showToast("⚠ Connection failed with a peer");
  };

  return pc;
}

async function createOffer(peerId, username) {
  const pc = createPeerConnection(peerId, username);
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  state.socket.emit("offer", { to: peerId, offer });
}

// ── Controls ──
$("toggle-audio-btn").onclick = () => {
  state.audioEnabled = !state.audioEnabled;
  state.localStream.getAudioTracks().forEach(t => t.enabled = state.audioEnabled);

  const btn = $("toggle-audio-btn");
  btn.classList.toggle("active", state.audioEnabled);
  btn.classList.toggle("inactive", !state.audioEnabled);
  btn.querySelector(".icon-on").classList.toggle("hidden", !state.audioEnabled);
  btn.querySelector(".icon-off").classList.toggle("hidden", state.audioEnabled);

  state.socket.emit("media-state", {
    roomId: state.roomId,
    audio: state.audioEnabled,
    video: state.videoEnabled
  });
};

$("toggle-video-btn").onclick = () => {
  state.videoEnabled = !state.videoEnabled;
  state.localStream.getVideoTracks().forEach(t => t.enabled = state.videoEnabled);

  const btn = $("toggle-video-btn");
  btn.classList.toggle("active", state.videoEnabled);
  btn.classList.toggle("inactive", !state.videoEnabled);
  btn.querySelector(".icon-on").classList.toggle("hidden", !state.videoEnabled);
  btn.querySelector(".icon-off").classList.toggle("hidden", state.videoEnabled);

  state.socket.emit("media-state", {
    roomId: state.roomId,
    audio: state.audioEnabled,
    video: state.videoEnabled
  });
};

$("toggle-chat-btn").onclick = () => {
  state.chatOpen = !state.chatOpen;
  chatPanel.classList.toggle("hidden", !state.chatOpen);
  $("toggle-chat-btn").classList.toggle("active", state.chatOpen);

  if (state.chatOpen) {
    state.unreadChat = 0;
    chatBadge.classList.add("hidden");
    chatInput.focus();
    chatMsgs.scrollTop = chatMsgs.scrollHeight;
  }
};

$("close-chat-btn").onclick = () => {
  state.chatOpen = false;
  chatPanel.classList.add("hidden");
  $("toggle-chat-btn").classList.remove("active");
};

$("leave-btn").onclick = () => {
  state.localStream?.getTracks().forEach(t => t.stop());
  state.peers.forEach(({ pc }) => pc.close());
  state.peers.clear();
  state.socket?.disconnect();

  videoGrid.innerHTML = "";
  chatMsgs.innerHTML = "";
  chatPanel.classList.add("hidden");
  state.chatOpen = false;

  callScreen.classList.remove("active");
  lobby.classList.add("active");
};

$("copy-room-btn").onclick = () => {
  navigator.clipboard.writeText(state.roomId).then(() => showToast("Room ID copied!"));
};

// ── Chat ──
function sendChat() {
  const msg = chatInput.value.trim();
  if (!msg) return;
  chatInput.value = "";
  state.socket.emit("chat-message", { roomId: state.roomId, message: msg });
}

$("send-chat-btn").onclick = sendChat;
chatInput.addEventListener("keydown", (e) => { if (e.key === "Enter") sendChat(); });

function addChatMessage(username, message, timestamp, isSelf) {
  const div = document.createElement("div");
  div.className = "chat-msg";

  const t = new Date(timestamp);
  const timeStr = t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  div.innerHTML = `
    <div class="msg-meta">
      <span class="msg-name ${isSelf ? "self" : ""}">${username}</span>
      <span class="msg-time">${timeStr}</span>
    </div>
    <div class="msg-text">${escapeHtml(message)}</div>
  `;

  chatMsgs.appendChild(div);
  chatMsgs.scrollTop = chatMsgs.scrollHeight;
}

function addChatSystem(text) {
  const div = document.createElement("div");
  div.className = "chat-msg system";
  div.innerHTML = `<div class="msg-text">${text}</div>`;
  chatMsgs.appendChild(div);
  chatMsgs.scrollTop = chatMsgs.scrollHeight;
}

function escapeHtml(str) {
  return str.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}
