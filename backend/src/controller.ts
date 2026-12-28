import express from "express";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { PlayRequest } from "@shared/IPlayCard";
import { Card } from "./model/cards/card";
import { Deck } from "./model/cards/cardCollection";
import { GameData } from "./model/GameData";
import * as dotenv from 'dotenv'
import path from "node:path";

dotenv.config()
const app = express();
const server = createServer(app);

const distPath = path.join(__dirname, '../dist')

app.use(express.static(distPath))

const io = new Server(server, {
  cors: { origin: "*" },
  pingInterval: 10000,
  pingTimeout: 5000,
});

app.get('/', (req,res)=>{
  res.sendFile(path.join(distPath, 'index.html'))
})


interface PlayerData {
  pseudo: string;
  socketId: string;
}

interface GameSession {
  code: string;
  isPrivate: boolean;
  players: Map<string, PlayerData>;
  game: GameData | null;
  disconnectionTimers: Map<string, NodeJS.Timeout>;
}

const activeGames = new Map<string, GameSession>();

const makeSessionId = () =>
  Math.random().toString(36).substring(2, 12);

const makeRoomCode = () => {
  let code = "";
  do {
    code = Math.random().toString(36).substring(2, 8).toUpperCase();
  } while (activeGames.has(code));
  return code;
};

io.on("connection", (socket) => {
  let sessionId = String(socket.handshake.auth.sessionId || "");
  const pseudo = String(socket.handshake.auth.pseudo || "Joueur");
  let currentRoomCode: string | null = null;

  if (!sessionId) {
    sessionId = makeSessionId();
  }
  socket.data.sessionId = sessionId;
  socket.emit("session", { sessionId });

  const getCurrentRoom = () =>
    currentRoomCode ? activeGames.get(currentRoomCode) : undefined;

  const sendGameState = (room: GameSession) => {
    if (!room.game) return;
    const entries = Array.from(room.players.entries());
    entries.forEach(([id, player], index) => {
      io.to(player.socketId).emit("updateBoard", room.game?.getGameState(index + 1));
    });
  };

  const startGame = (room: GameSession) => {
    if (room.game || room.players.size !== 2) return;
    const [entry1, entry2] = Array.from(room.players.entries());
    const [id1, data1] = entry1;
    const [id2, data2] = entry2;
    room.game = new GameData(1, data1.pseudo, 2, data2.pseudo);
    sendGameState(room);
  };

  const endGame = (room: GameSession, winnerId: number) => {
    const [id1, data1] = Array.from(room.players.entries())[0];
    const [id2, data2] = Array.from(room.players.entries())[1];

    io.to(winnerId === 1 ? data1.socketId : data2.socketId).emit("won");
    io.to(winnerId === 1 ? data2.socketId : data1.socketId).emit("lost");
    activeGames.delete(room.code);
  };

  const addPlayer = (room: GameSession) => {
    const existing = room.players.get(sessionId);
    if (existing) {
      if (room.disconnectionTimers.has(sessionId)) {
        clearTimeout(room.disconnectionTimers.get(sessionId));
        room.disconnectionTimers.delete(sessionId);
      }
      existing.socketId = socket.id;
      existing.pseudo = pseudo;
    } else {
      if (room.players.size >= 2) {
        socket.emit("roomFull");
        return false;
      }
      room.players.set(sessionId, { pseudo, socketId: socket.id });
    }
    currentRoomCode = room.code;
    socket.data.roomCode = room.code;

    if (room.game) {
      const entries = Array.from(room.players.keys());
      const playerNumber = entries.indexOf(sessionId) + 1;
      socket.emit("updateBoard", room.game.getGameState(playerNumber));
    } else if (room.players.size === 1) {
      socket.emit("wait", { roomCode: room.code, isPrivate: room.isPrivate });
    } else {
      startGame(room);
    }
    return true;
  };

  socket.on("rejoin", () => {
    const room = Array.from(activeGames.values()).find((candidate) =>
      candidate.players.has(sessionId),
    );
    if (!room) {
      socket.emit("sessionExpired");
      return;
    }
    addPlayer(room);
  });

  socket.on("joinRandom", () => {
    let room = Array.from(activeGames.values()).find(
      (candidate) => !candidate.isPrivate && candidate.players.has(sessionId),
    );
    if (room) {
      addPlayer(room);
      return;
    }

    room = Array.from(activeGames.values()).find(
      (candidate) => !candidate.isPrivate && candidate.players.size === 1 && !candidate.game,
    );
    if (!room) {
      room = {
        code: makeRoomCode(),
        isPrivate: false,
        players: new Map(),
        game: null,
        disconnectionTimers: new Map(),
      };
      activeGames.set(room.code, room);
    }
    addPlayer(room);
  });

  socket.on("createPrivate", () => {
    const code = makeRoomCode();
    const room: GameSession = {
      code,
      isPrivate: true,
      players: new Map(),
      game: null,
      disconnectionTimers: new Map(),
    };
    activeGames.set(code, room);
    addPlayer(room);
  });

  socket.on("joinPrivate", (data: { code?: string }) => {
    const code = String(data?.code || "").trim().toUpperCase();
    const room = activeGames.get(code);
    if (!room || !room.isPrivate) {
      socket.emit("roomNotFound");
      return;
    }
    addPlayer(room);
  });

  socket.on("leaveRoom", () => {
    const room = getCurrentRoom();
    if (!room) return;
    if (room.game) return;
    room.players.delete(sessionId);
    if (room.players.size === 0) activeGames.delete(room.code);
    currentRoomCode = null;
  });

  socket.on("playCard", (playRequest: PlayRequest) => {
    const room = getCurrentRoom();
    if (!room?.game) return;
    try {
      const playerNumber = Array.from(room.players.keys()).indexOf(sessionId) + 1;
      room.game.play(playerNumber, playRequest.origin, playRequest.destination);
      sendGameState(room);
      if (room.game.getStatus() === "won") {
        const winnerId = room.game.getWinnerId();
        if (winnerId !== null) endGame(room, winnerId);
      }
    } catch (e) {
      socket.emit("moveError", { message: (e as Error).message });
    }
  });

  socket.on("crapette", () => {
    const room = getCurrentRoom();
    if (!room?.game) return;
    try {
      let otherId: string | null = null;
      let missed = false;
      for (const id of room.players.keys()) {
        if (id !== sessionId) {
          otherId = id;
          const playerNumber = Array.from(room.players.keys()).indexOf(id) + 1;
          missed = room.game.hasMissedCrapette(playerNumber);
        }
      }
      if (missed && otherId) {
        room.game.setGameAfterCrapette();
        io.to(room.players.get(otherId)?.socketId || "").emit("missedCrapette");
      } else {
        socket.emit("didntMissedCrapette");
      }
      sendGameState(room);
    } catch (e) {
      socket.emit("moveError", { message: (e as Error).message });
    }
  });

  socket.on("revealDraw", () => {
    const room = getCurrentRoom();
    if (!room?.game) return;
    try {
      const playerNumber = Array.from(room.players.keys()).indexOf(sessionId) + 1;
      room.game.showDraw(playerNumber);
      sendGameState(room);
    } catch (e) {
      socket.emit("moveError", { message: (e as Error).message });
    }
  });

  socket.on("disconnect", () => {
    const room = getCurrentRoom();
    if (!room) return;
    const player = room.players.get(sessionId);
    if (!player || socket.id !== player.socketId) return;

    if (!room.game && !room.isPrivate) {
      room.players.delete(sessionId);
      if (room.players.size === 0) activeGames.delete(room.code);
      return;
    }

    if (room.disconnectionTimers.has(sessionId)) {
      clearTimeout(room.disconnectionTimers.get(sessionId));
    }
    const timer = setTimeout(() => {
      room.disconnectionTimers.delete(sessionId);
      if (!room.players.has(sessionId)) return;
      if (room.game) {
        const entries = Array.from(room.players.entries());
        if (entries.length === 2) {
          const [id1, data1] = entries[0];
          const [id2, data2] = entries[1];
          if (sessionId === id1) io.to(data2.socketId).emit("wonByDefault");
          else if (sessionId === id2) io.to(data1.socketId).emit("wonByDefault");
        }
        room.players.clear();
        activeGames.delete(room.code);
      } else {
        room.players.delete(sessionId);
        if (room.players.size === 0) activeGames.delete(room.code);
      }
    }, 60000);
    room.disconnectionTimers.set(sessionId, timer);
  });
});

const PORT = process.env.PORT
server.listen(PORT, () => {
  console.log(`Serveur running on port ${PORT}`);
});
