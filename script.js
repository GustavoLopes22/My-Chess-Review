document.addEventListener("DOMContentLoaded", function () {

  // ── Tabuleiro ──────────────────────────────────────────
  var board = Chessboard('board', {
    position: 'start',
    pieceTheme: 'img/chesspieces/wikipedia/{piece}.png'
  });

  // ── Estado da partida ──────────────────────────────────
  var moves        = [];   // lista de lances em notação SAN
  var moveIndex    = 0;    // lance atualmente exibido
  var analysisData = {};   // { índice: { score, bestmove } }

  // ── Elementos DOM ──────────────────────────────────────
  var output      = document.getElementById("output");
  var prevBtn     = document.getElementById("prevBtn");
  var nextBtn     = document.getElementById("nextBtn");
  var moveCounter = document.getElementById("moveCounter");

  // ── Stockfish ──────────────────────────────────────────
  // stockfish.js expõe a função global STOCKFISH()
  var engine = new Worker("stockfish.js");

 engine.onmessage = function (event) {
  handleEngineMessage(event.data);
};

  engine.postMessage("uci");
  engine.postMessage("isready");

  // ── Fila de análise ────────────────────────────────────
  var analyzeQueue = [];
  var analyzing    = false;

  function handleEngineMessage(line) {
    // Filtra só as linhas úteis
    if (line.startsWith("info") && line.includes("score cp") && line.includes("depth 15")) {
      var cpMatch = line.match(/score cp (-?\d+)/);
      var pvMatch = line.match(/ pv (.+)/);
      if (cpMatch) {
        var cp = parseInt(cpMatch[1]);
        var pv = pvMatch ? pvMatch[1].split(" ")[0] : "?";
        // guarda no índice atual
        if (analyzeQueue.length > 0) {
          var idx = analyzeQueue[0];
          analysisData[idx] = { score: cp / 100, bestmove: pv };
        }
      }
    }

    if (line.startsWith("bestmove")) {
      output.textContent += "Lance " + (analyzeQueue[0] + 1) + ": " +
        (analysisData[analyzeQueue[0]]
          ? "score " + analysisData[analyzeQueue[0]].score.toFixed(2) +
            "  melhor " + analysisData[analyzeQueue[0]].bestmove
          : line) + "\n";

      analyzeQueue.shift();
      analyzing = false;
      runNextAnalysis();
    }
  }

  function runNextAnalysis() {
    if (analyzing || analyzeQueue.length === 0) return;
    analyzing = true;

    var idx = analyzeQueue[0];

    // reconstrói a posição até o lance idx
    var tempGame = new Chess();
    for (var i = 0; i < idx; i++) {
      tempGame.move(moves[i]);
    }

    engine.postMessage("position fen " + tempGame.fen());
    engine.postMessage("go depth 15");
  }

  // ── Atualiza tabuleiro e contador ──────────────────────
  function goToMove(idx) {
    moveIndex = idx;

    var tempGame = new Chess();
    for (var i = 0; i < idx; i++) {
      tempGame.move(moves[i]);
    }

    board.position(tempGame.fen());

    var total = moves.length;
    moveCounter.textContent = idx + " / " + total;
    prevBtn.disabled = idx === 0;
    nextBtn.disabled = idx === total;

    // mostra análise do lance atual se disponível
    if (analysisData[idx]) {
      output.textContent = "Lance " + idx + ": " + moves[idx - 1] + "\n" +
        "Score: " + analysisData[idx].score.toFixed(2) + "\n" +
        "Melhor jogada: " + analysisData[idx].bestmove;
    }
  }

  // ── Navegação ──────────────────────────────────────────
  prevBtn.addEventListener("click", function () {
    if (moveIndex > 0) goToMove(moveIndex - 1);
  });

  nextBtn.addEventListener("click", function () {
    if (moveIndex < moves.length) goToMove(moveIndex + 1);
  });

  // ── Botão Analisar ─────────────────────────────────────
  document.getElementById("analyzeBtn").addEventListener("click", function () {

    output.textContent = "";
    analysisData = {};
    analyzeQueue = [];
    analyzing    = false;

    var pgn  = document.getElementById("pgnInput").value.trim();
    var game = new Chess();

    if (!game.load_pgn(pgn)) {
      output.textContent = "❌ PGN inválido. Verifique o formato.";
      return;
    }

    moves = game.history();

    if (moves.length === 0) {
      output.textContent = "❌ Nenhum lance encontrado no PGN.";
      return;
    }

    output.textContent = "Analisando " + moves.length + " lances...\n\n";

    // enfileira análise de cada posição após cada lance
    for (var i = 1; i <= moves.length; i++) {
      analyzeQueue.push(i);
    }

    // vai para o início
    goToMove(0);
    runNextAnalysis();
  });

});