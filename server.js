const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { Chess } = require("chess.js");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const rooms = new Map();

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true }));

function makeCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}
function publicState(room) {
  const history = room.game.history();
  const outcome = room.game.isCheckmate()
    ? `${room.game.turn() === "w" ? "سیاه" : "سفید"} با کیش‌ومات برنده شد`
    : room.game.isDraw() ? "بازی مساوی شد" : null;

  return {
    code: room.code,
    fen: room.game.fen(),
    history,
    turn: room.game.turn(),
    players: {
      white: room.players.white ? room.players.white.name : "در انتظار بازیکن...",
      black: room.players.black ? room.players.black.name : "در انتظار بازیکن..."
    },
    ready: Boolean(room.players.white && room.players.black),
    finished: room.game.isGameOver(),
    outcome,
    stats: room.stats
  };
}
function emitState(room) {
  io.to(room.code).emit("game-state", publicState(room));
}
function cleanName(value) {
  return String(value || "بازیکن").trim().slice(0, 20) || "بازیکن";
}
function leaveCurrentRoom(socket) {
  const code = socket.data.roomCode;
  const color = socket.data.color;
  if (!code || !rooms.has(code)) return;
  const room = rooms.get(code);
  if (room.players[color]?.id === socket.id) room.players[color] = null;
  socket.leave(code);
  socket.data.roomCode = null;
  socket.data.color = null;
  emitState(room);
  if (!room.players.white && !room.players.black) rooms.delete(code);
}

io.on("connection", socket => {
  socket.on("create-room", ({ name } = {}, callback = () => {}) => {
    leaveCurrentRoom(socket);
    let code;
    do { code = makeCode(); } while (rooms.has(code));
    const room = {
      code,
      game: new Chess(),
      players: { white: { id: socket.id, name: cleanName(name) }, black: null },
      stats: { white: 0, black: 0, draws: 0 }
    };
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.color = "white";
    callback({ ok: true, color: "white", state: publicState(room) });
    emitState(room);
  });

  socket.on("join-room", ({ code, name } = {}, callback = () => {}) => {
    leaveCurrentRoom(socket);
    code = String(code || "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return callback({ ok: false, error: "اتاقی با این کد پیدا نشد." });
    if (room.players.black) return callback({ ok: false, error: "این اتاق قبلاً تکمیل شده است." });
    room.players.black = { id: socket.id, name: cleanName(name) };
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.color = "black";
    callback({ ok: true, color: "black", state: publicState(room) });
    emitState(room);
  });

  socket.on("make-move", ({ from, to, promotion } = {}, callback = () => {}) => {
    const code = socket.data.roomCode;
    const color = socket.data.color;
    const room = rooms.get(code);
    if (!room || !color) return callback({ ok: false, error: "ابتدا وارد یک اتاق شوید." });
    if (!room.players.white || !room.players.black) return callback({ ok: false, error: "هنوز بازیکن دوم وارد نشده است." });
    if (room.game.isGameOver()) return callback({ ok: false, error: "این بازی تمام شده است." });
    if (room.game.turn() !== (color === "white" ? "w" : "b")) {
      return callback({ ok: false, error: "اکنون نوبت شما نیست." });
    }
    try {
      const move = room.game.move({ from, to, promotion: promotion || "q" });
      if (!move) return callback({ ok: false, error: "این حرکت مجاز نیست." });
      if (room.game.isCheckmate()) room.stats[color]++;
      else if (room.game.isDraw()) room.stats.draws++;
      callback({ ok: true });
      emitState(room);
    } catch (_err) {
      callback({ ok: false, error: "حرکت نامعتبر است." });
    }
  });

  socket.on("new-game", (callback = () => {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return callback({ ok: false, error: "اتاق پیدا نشد." });
    room.game = new Chess();
    callback({ ok: true });
    emitState(room);
  });

  socket.on("disconnect", () => leaveCurrentRoom(socket));
});

server.listen(PORT, () => console.log(`Chess server listening on ${PORT}`));
