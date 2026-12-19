import { Chess } from "https://esm.sh/chess.js@1.4.0";

const socket = io();
const $ = id => document.getElementById(id);
const pieces = { w:{k:"♔",q:"♕",r:"♖",b:"♗",n:"♘",p:"♙"}, b:{k:"♚",q:"♛",r:"♜",b:"♝",n:"♞",p:"♟"} };
let myColor = null, roomCode = null, game = new Chess(), selected = null, legalTargets = [], currentState = null, lastMove = null;

function toast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove("show"), 2600);
}
function name() { return $("playerName").value.trim() || "بازیکن"; }
function showLobbyMessage(message, error=false) {
  $("lobbyMessage").textContent = message;
  $("lobbyMessage").classList.toggle("error", error);
}
function enterRoom(result) {
  if (!result?.ok) return showLobbyMessage(result?.error || "ورود ناموفق بود.", true);
  myColor = result.color; currentState = result.state; roomCode = result.state.code;
  $("lobby").classList.add("hidden"); $("game").classList.remove("hidden");
  const url = new URL(location.href); url.searchParams.set("room", roomCode); history.replaceState({}, "", url);
  render(result.state);
}
$("createBtn").addEventListener("click", () => {
  showLobbyMessage("در حال ساخت اتاق...");
  socket.emit("create-room", { name: name() }, enterRoom);
});
$("joinBtn").addEventListener("click", () => {
  const code = $("roomCode").value.trim().toUpperCase();
  if (!code) return showLobbyMessage("کد اتاق را وارد کنید.", true);
  showLobbyMessage("در حال ورود به اتاق...");
  socket.emit("join-room", { code, name: name() }, enterRoom);
});
$("roomCode").addEventListener("input", e => e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,""));
$("copyInvite").addEventListener("click", async () => {
  const link = `${location.origin}${location.pathname}?room=${roomCode}`;
  try { await navigator.clipboard.writeText(link); toast("لینک دعوت کپی شد."); }
  catch { toast(`کد اتاق: ${roomCode}`); }
});
$("newGame").addEventListener("click", () => socket.emit("new-game", result => {
  if (!result?.ok) toast(result?.error || "امکان شروع بازی تازه نیست.");
}));
socket.on("game-state", state => {
  if (roomCode && state.code === roomCode) render(state);
});
socket.on("connect", () => {
  const code = new URLSearchParams(location.search).get("room");
  if (code && !$("game").classList.contains("hidden")) return;
  if (code) $("roomCode").value = code.toUpperCase();
});
socket.on("disconnect", () => toast("ارتباط با سرور قطع شد؛ در حال تلاش برای اتصال مجدد..."));

function render(state) {
  currentState = state; game = new Chess(state.fen); selected = null; legalTargets = [];
  $("roomLabel").textContent = state.code;
  $("whiteName").textContent = state.players.white;
  $("blackName").textContent = state.players.black;
  $("whiteWins").textContent = state.stats.white;
  $("blackWins").textContent = state.stats.black;
  $("draws").textContent = state.stats.draws;
  $("whiteTurn").classList.toggle("active", state.ready && state.turn === "w" && !state.finished);
  $("blackTurn").classList.toggle("active", state.ready && state.turn === "b" && !state.finished);
  if (!state.ready) $("gameMessage").textContent = "کد یا لینک دعوت را برای بازیکن دوم بفرستید.";
  else if (state.finished) $("gameMessage").textContent = state.outcome || "بازی به پایان رسید.";
  else $("gameMessage").textContent = (state.turn === "w" ? "نوبت سفید" : "نوبت سیاه") + (state.turn === (myColor === "white" ? "w" : "b") ? " — نوبت شماست." : " — منتظر حرکت حریف بمانید.");
  const history = state.history;
  $("moveHistory").innerHTML = "";
  if (!history.length) {
    const li = document.createElement("li"); li.className = "empty-history"; li.textContent = "هنوز حرکتی ثبت نشده است."; $("moveHistory").append(li);
  } else {
    for (let i=0;i<history.length;i+=2) {
      const li = document.createElement("li");
      li.textContent = `${Math.floor(i/2)+1}.  ${history[i]}${history[i+1] ? "   ·   "+history[i+1] : ""}`;
      $("moveHistory").append(li);
    }
  }
  drawBoard();
}
function drawBoard() {
  const board = $("board"); board.innerHTML = "";
  const rows = [...Array(8).keys()];
  const cols = [...Array(8).keys()];
  const currentTurn = game.turn();
  for (const r of rows) for (const c of cols) {
    const square = String.fromCharCode(97+c)+(8-r), piece = game.get(square);
    const el = document.createElement("button");
    el.type = "button"; el.className = `square ${(r+c)%2 ? "dark":"light"}`;
    el.setAttribute("aria-label", square);
    if (selected === square) el.classList.add("selected");
    if (lastMove && (lastMove.from === square || lastMove.to === square)) el.classList.add("last-move");
    if (piece) {
      const color = piece.color === "w" ? "w":"b";
      el.textContent = pieces[color][piece.type];
    }
    if (legalTargets.includes(square)) {
      if (piece) el.classList.add("capture");
      else { const dot = document.createElement("span"); dot.className="dot"; el.append(dot); }
    }
    if (c === (myColor === "black" ? 7:0)) {
      const coord = document.createElement("span"); coord.className="coord"; coord.textContent=8-r; el.append(coord);
    }
    el.addEventListener("click", () => onSquare(square));
    board.append(el);
  }
}
function onSquare(square) {
  if (!currentState?.ready || currentState.finished) return;
  if (currentState.turn !== (myColor === "white" ? "w":"b")) return toast("اکنون نوبت شما نیست.");
  const piece = game.get(square);
  if (selected && legalTargets.includes(square)) {
    let promotion;
    const moving = game.get(selected);
    if (moving?.type === "p" && (square.endsWith("8") || square.endsWith("1"))) {
      const answer = prompt("ارتقای پیاده: q=وزیر، r=رخ، b=فیل، n=اسب", "q");
      promotion = ["q","r","b","n"].includes((answer||"q").toLowerCase()) ? answer.toLowerCase() : "q";
    }
    const from = selected; selected = null; legalTargets = []; drawBoard();
    socket.emit("make-move", { from, to: square, promotion }, result => {
      if (!result?.ok) toast(result?.error || "حرکت انجام نشد.");
    });
    return;
  }
  if (piece && piece.color === game.turn()) {
    selected = square;
    legalTargets = game.moves({ square, verbose: true }).map(m => m.to);
  } else { selected = null; legalTargets = []; }
  drawBoard();
}
