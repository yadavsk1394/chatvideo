const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

app.use(express.static(path.join(__dirname, "../public")));

// Track rooms: roomId -> Set of socketIds
const rooms = new Map();

io.on("connection", (socket) => {
  console.log(`[+] Connected: ${socket.id}`);

  // Join a room
  socket.on("join-room", ({ roomId, username }) => {
    socket.data.username = username || "Anonymous";
    socket.data.roomId = roomId;

    if (!rooms.has(roomId)) {
      rooms.set(roomId, new Set());
    }
    const room = rooms.get(roomId);

    // Notify existing peers about new user
    room.forEach((peerId) => {
      io.to(peerId).emit("peer-joined", {
        peerId: socket.id,
        username: socket.data.username
      });
    });

    // Send existing peers list to new user
    const existingPeers = Array.from(room).map((peerId) => {
      const peerSocket = io.sockets.sockets.get(peerId);
      return {
        peerId,
        username: peerSocket?.data?.username || "Unknown"
      };
    });
    socket.emit("room-peers", existingPeers);

    room.add(socket.id);
    socket.join(roomId);

    // Update room user count
    io.to(roomId).emit("room-count", room.size);
    console.log(`[Room ${roomId}] ${username} joined. Size: ${room.size}`);
  });

  // WebRTC Signaling: relay offer
  socket.on("offer", ({ to, offer }) => {
    io.to(to).emit("offer", {
      from: socket.id,
      username: socket.data.username,
      offer
    });
  });

  // WebRTC Signaling: relay answer
  socket.on("answer", ({ to, answer }) => {
    io.to(to).emit("answer", {
      from: socket.id,
      answer
    });
  });

  // WebRTC Signaling: relay ICE candidates
  socket.on("ice-candidate", ({ to, candidate }) => {
    io.to(to).emit("ice-candidate", {
      from: socket.id,
      candidate
    });
  });

  // Chat messages
  socket.on("chat-message", ({ roomId, message }) => {
    io.to(roomId).emit("chat-message", {
      from: socket.id,
      username: socket.data.username,
      message,
      timestamp: new Date().toISOString()
    });
  });

  // Media state changes (mute/video toggle)
  socket.on("media-state", ({ roomId, audio, video }) => {
    socket.to(roomId).emit("peer-media-state", {
      peerId: socket.id,
      audio,
      video
    });
  });

  // Handle disconnect
  socket.on("disconnect", () => {
    const { roomId } = socket.data;
    if (roomId && rooms.has(roomId)) {
      const room = rooms.get(roomId);
      room.delete(socket.id);
      if (room.size === 0) {
        rooms.delete(roomId);
      } else {
        io.to(roomId).emit("peer-left", { peerId: socket.id });
        io.to(roomId).emit("room-count", room.size);
      }
    }
    console.log(`[-] Disconnected: ${socket.id}`);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n🚀 WebRTC Chat Server running at http://localhost:${PORT}\n`);
});
