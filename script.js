document.addEventListener("DOMContentLoaded", function () {

  // ── Tabuleiro principal ────────────────────────────────
  var boardOrientation = 'white';
  var board = Chessboard('board', {
    position: 'start',
    pieceTheme: 'img/chesspieces/wikipedia/{piece}.png',
    orientation: boardOrientation
  });

  // ── Estado ─────────────────────────────────────────────
  var moves        = [];
  var moveIndex    = 0;
  var analysisData = {};

  // ── DOM ────────────────────────────────────────────────
  var output       = document.getElementById("output");
  var prevBtn      = document.getElementById("prevBtn");
  var nextBtn      = document.getElementById("nextBtn");
  var moveCounter  = document.getElementById("moveCounter");
  var scoreFill    = document.getElementById("scoreFill");
  var scoreLabel   = document.getElementById("scoreLabel");
  var pgnInput     = document.getElementById("pgnInput");
  var moveList     = document.getElementById("moveList");
  var comparePanel = document.getElementById("comparePanel");
  var resultsModal = document.getElementById("resultsModal");
  var resWhiteVal  = document.getElementById("resWhiteVal");
  var resBlackVal  = document.getElementById("resBlackVal");

  // ── Flip button ────────────────────────────────────────
  document.getElementById("flipBtn").addEventListener("click", function () {
    boardOrientation = boardOrientation === 'white' ? 'black' : 'white';
    board.orientation(boardOrientation);
  });

  // ── Stockfish ──────────────────────────────────────────
  var engine       = new Worker("stockfish.js");
  var analyzeQueue = [];
  var analyzing    = false;

  engine.onmessage = function (e) { handleEngineMessage(e.data); };
  engine.postMessage("uci");
  engine.postMessage("isready");

  // ── Engine ─────────────────────────────────────────────
  function handleEngineMessage(line) {
    if (line.startsWith("info") && line.includes("score") && line.includes("depth 15")) {
      if (analyzeQueue.length === 0) return;
      var idx       = analyzeQueue[0];
      var cpMatch   = line.match(/score cp (-?\d+)/);
      var mateMatch = line.match(/score mate (-?\d+)/);
      var pvMatch   = line.match(/ pv ([a-h][1-8][a-h][1-8][qrbn]?(?:\s+[a-h][1-8][a-h][1-8][qrbn]?)*)/);
      var pvMoves   = pvMatch ? pvMatch[1].trim().split(/\s+/).slice(0, 5) : [];

      if (mateMatch) {
        var m = parseInt(mateMatch[1]);
        analysisData[idx] = {
          score: m > 0 ? 999 : -999,
          display: (m > 0 ? "Mate em " : "Mate em -") + Math.abs(m),
          bestmove: pvMoves[0] || "?",
          pvMoves: pvMoves,
          isMate: true
        };
      } else if (cpMatch) {
        var cp       = parseInt(cpMatch[1]);
        var adjusted = (idx % 2 === 0) ? cp : -cp;
        analysisData[idx] = {
          score: adjusted / 100,
          display: (adjusted >= 0 ? "+" : "") + (adjusted / 100).toFixed(2),
          bestmove: pvMoves[0] || "?",
          pvMoves: pvMoves,
          isMate: false
        };
      }
    }

    if (line.startsWith("bestmove")) {
      var idx  = analyzeQueue.shift();
      analyzing = false;
      updateMoveListItem(idx);
      updateEvalChart();
      if (idx === moveIndex) refreshInfoPanel(idx);

      if (analyzeQueue.length === 0) {
        // análise concluída — calcula accuracy e mostra modal
        showResultsModal();
      }

      runNextAnalysis();
    }
  }

  function runNextAnalysis() {
    if (analyzing || analyzeQueue.length === 0) return;
    analyzing = true;
    var idx      = analyzeQueue[0];
    var tempGame = new Chess();
    for (var i = 0; i < idx; i++) tempGame.move(moves[i]);
    engine.postMessage("position fen " + tempGame.fen());
    engine.postMessage("go depth 15");
  }

  // ── Score bar ──────────────────────────────────────────
  function updateScoreBar(score) {
    var clamped = Math.max(-10, Math.min(10, score));
    var pct     = ((clamped + 10) / 20) * 100;
    if (score >= 999)  pct = 100;
    if (score <= -999) pct = 0;
    scoreFill.style.height = pct + "%";
    scoreLabel.style.bottom = pct + "%";
    scoreLabel.textContent = (score >= 999 || score <= -999)
      ? "M"
      : Math.abs(score).toFixed(1);
  }

  // ── Modal de resultados ────────────────────────────────
  function calcAccuracy() {
    var whiteLoss = 0, whiteCount = 0;
    var blackLoss = 0, blackCount = 0;
    for (var i = 1; i <= moves.length; i++) {
      if (!analysisData[i] || !analysisData[i-1]) continue;
      if (analysisData[i].isMate || analysisData[i-1].isMate) continue;
      var prev = analysisData[i-1].score, cur = analysisData[i].score;
      var loss = Math.max(0, (i % 2 === 1 ? prev - cur : cur - prev)) * 100;
      if (i % 2 === 1) { whiteLoss += loss; whiteCount++; }
      else             { blackLoss += loss; blackCount++; }
    }
    var wAcc = whiteCount > 0 ? acplToAccuracy(whiteLoss / whiteCount) : null;
    var bAcc = blackCount > 0 ? acplToAccuracy(blackLoss / blackCount) : null;
    return { white: wAcc, black: bAcc };
  }

  function acplToAccuracy(acpl) {
    return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * acpl) - 3.1668));
  }

  function showResultsModal() {
    var acc = calcAccuracy();
    resWhiteVal.textContent = acc.white !== null ? acc.white.toFixed(1) + "%" : "—";
    resBlackVal.textContent = acc.black !== null ? acc.black.toFixed(1) + "%" : "—";
    updateEvalChart();
    resultsModal.classList.add("open");
  }

  document.getElementById("closeResults").addEventListener("click", function () {
    resultsModal.classList.remove("open");
  });

  document.getElementById("startReviewBtn").addEventListener("click", function () {
    resultsModal.classList.remove("open");
    goToMove(1);
  });

  // fechar clicando fora
  resultsModal.addEventListener("click", function (e) {
    if (e.target === resultsModal) resultsModal.classList.remove("open");
  });

  // ── Gráfico de avaliação ───────────────────────────────
  var evalCanvas  = document.getElementById("evalChart");
  var evalCtx     = evalCanvas.getContext("2d");
  var chartCursor = -1; // lance sob o cursor

  function updateEvalChart() {
    var wrap   = document.getElementById("evalChartWrap");
    var W      = wrap.offsetWidth;
    var H      = wrap.offsetHeight;
    evalCanvas.width  = W;
    evalCanvas.height = H;
    evalCtx.clearRect(0, 0, W, H);

    var count = moves.length;
    if (count === 0) return;

    // fundo
    evalCtx.fillStyle = "#161616";
    evalCtx.fillRect(0, 0, W, H);

    // linha do meio (score 0)
    evalCtx.strokeStyle = "#2a2a2a";
    evalCtx.lineWidth   = 1;
    evalCtx.beginPath();
    evalCtx.moveTo(0, H / 2);
    evalCtx.lineTo(W, H / 2);
    evalCtx.stroke();

    function scoreToY(score) {
      var clamped = Math.max(-10, Math.min(10, score));
      if (score >= 999)  clamped = 10;
      if (score <= -999) clamped = -10;
      return H - ((clamped + 10) / 20) * H;
    }

    function idxToX(i) { return (i / count) * W; }

    // área branca (acima de 0) e preta (abaixo)
    for (var pass = 0; pass < 2; pass++) {
      evalCtx.beginPath();
      evalCtx.moveTo(0, H / 2);
      for (var i = 0; i <= count; i++) {
        if (!analysisData[i]) break;
        evalCtx.lineTo(idxToX(i), scoreToY(analysisData[i].score));
      }
      // fecha a área
      var last = i - 1;
      if (analysisData[last]) {
        evalCtx.lineTo(idxToX(last), H / 2);
      }
      evalCtx.closePath();
      evalCtx.fillStyle = pass === 0 ? "rgba(240,217,181,0.85)" : "rgba(50,50,50,0.85)";

      if (pass === 0) {
        // clipa área positiva
        evalCtx.save();
        evalCtx.rect(0, 0, W, H / 2);
        evalCtx.clip();
        evalCtx.fill();
        evalCtx.restore();
      } else {
        evalCtx.save();
        evalCtx.rect(0, H / 2, W, H / 2);
        evalCtx.clip();
        evalCtx.fill();
        evalCtx.restore();
      }
    }

    // linha da curva
    evalCtx.beginPath();
    var started = false;
    for (var i = 0; i <= count; i++) {
      if (!analysisData[i]) break;
      var x = idxToX(i), y = scoreToY(analysisData[i].score);
      if (!started) { evalCtx.moveTo(x, y); started = true; }
      else          { evalCtx.lineTo(x, y); }
    }
    evalCtx.strokeStyle = "#555";
    evalCtx.lineWidth   = 1.5;
    evalCtx.stroke();

    // cursor do lance atual
    if (moveIndex >= 0 && analysisData[moveIndex]) {
      var cx = idxToX(moveIndex);
      evalCtx.strokeStyle = "#ffffff88";
      evalCtx.lineWidth   = 1;
      evalCtx.setLineDash([3, 3]);
      evalCtx.beginPath();
      evalCtx.moveTo(cx, 0);
      evalCtx.lineTo(cx, H);
      evalCtx.stroke();
      evalCtx.setLineDash([]);

      evalCtx.beginPath();
      evalCtx.arc(cx, scoreToY(analysisData[moveIndex].score), 3, 0, Math.PI * 2);
      evalCtx.fillStyle = "white";
      evalCtx.fill();
    }
  }

  // clique no gráfico → navega para o lance
  evalCanvas.addEventListener("click", function (e) {
    if (moves.length === 0) return;
    var rect = evalCanvas.getBoundingClientRect();
    var x    = e.clientX - rect.left;
    var idx  = Math.round((x / evalCanvas.width) * moves.length);
    idx = Math.max(0, Math.min(idx, moves.length));
    goToMove(idx);
  });

  // ── Highlight de casas ─────────────────────────────────
  function clearHighlights() {
    $("#board .square-55d63").removeClass("highlight-from highlight-to");
  }

  function highlightSquares(from, to) {
    clearHighlights();
    if (!from || !to) return;
    $("#board .square-" + from).addClass("highlight-from");
    $("#board .square-" + to).addClass("highlight-to");
  }

  // ── Classificação de lance ─────────────────────────────
  function classifyMove(prevScore, curScore, isWhiteTurn) {
    if (prevScore === undefined || curScore === undefined) return null;
    // loss = perda em pawns do ponto de vista de quem jogou
    var loss = isWhiteTurn ? (prevScore - curScore) : (curScore - prevScore);
    if (loss < 0.1)  return { label: "Melhor",     color: "#4caf50", icon: "✦" };
    if (loss < 0.3)  return { label: "Bom",        color: "#8bc34a", icon: "✔" };
    if (loss < 0.7)  return { label: "Imprecisão", color: "#ffeb3b", icon: "?!" };
    if (loss < 1.5)  return { label: "Erro",       color: "#ff9800", icon: "?"  };
    return                  { label: "Erro grave", color: "#f44336", icon: "??" };
  }

  // ── Painel info ────────────────────────────────────────
  function refreshInfoPanel(idx) {
    clearHighlights();

    if (idx === 0) {
      output.innerHTML = '<span style="color:#555">Posição inicial</span>';
      updateScoreBar(0);
      updateEvalChart();
      return;
    }

    var data     = analysisData[idx];
    var prevData = analysisData[idx - 1];
    var san      = moves[idx - 1];
    var moveNum  = Math.ceil(idx / 2);
    var isWhite  = idx % 2 === 1;

    // highlight casas do lance jogado
    var uciPlayed = sanToUci(idx - 1, san);
    if (uciPlayed) highlightSquares(uciPlayed.slice(0, 2), uciPlayed.slice(2, 4));

    if (!data) {
      output.innerHTML = '<span style="color:#555">Analisando...</span>';
      return;
    }

    updateScoreBar(data.score);
    updateEvalChart();

    var cls     = prevData ? classifyMove(prevData.score, data.score, isWhite) : null;
    var bestUCI = data.bestmove;
    var bestSAN = uciToSan(idx - 1, bestUCI);

    var pvSAN = "";
    if (data.pvMoves && data.pvMoves.length > 1) {
      var tempGame = new Chess();
      for (var i = 0; i < idx; i++) tempGame.move(moves[i]);
      var pvParts = [];
      for (var p = 0; p < data.pvMoves.length; p++) {
        var r = tempGame.move({ from: data.pvMoves[p].slice(0,2), to: data.pvMoves[p].slice(2,4), promotion: data.pvMoves[p][4] || 'q' });
        if (!r) break;
        pvParts.push(r.san);
      }
      pvSAN = pvParts.join(" ");
    }

    var html = '';
    html += '<div class="info-move">';
    html += '<span class="info-num">' + moveNum + (isWhite ? '.' : '...') + '</span>';
    html += '<span class="info-san">' + san + '</span>';
    if (cls) html += '<span class="info-badge" style="background:' + cls.color + '">' + cls.icon + ' ' + cls.label + '</span>';
    html += '</div>';
    html += '<div class="info-score">Avaliação: <strong>' + data.display + '</strong></div>';
    html += '<div class="info-best">Melhor lance: <strong>' + bestSAN + '</strong> <span class="info-uci">(' + bestUCI + ')</span></div>';
    if (pvSAN) html += '<div class="info-loss" style="color:#555;font-size:11px">Linha: ' + pvSAN + '</div>';
    if (prevData && !data.isMate && !prevData.isMate) {
      var loss = (isWhite ? prevData.score - data.score : data.score - prevData.score);
      if (loss > 0.05) html += '<div class="info-loss">Perda: <strong>' + (loss).toFixed(2) + ' pawns</strong></div>';
    }
    // botão comparar (só se bestmove != o lance jogado)
    if (bestUCI && bestUCI !== "?" && uciPlayed && bestUCI !== uciPlayed) {
      html += '<button id="compareBtn" onclick="showCompare(' + idx + ')">⇄ Comparar com melhor lance</button>';
    }

    output.innerHTML = html;
  }

  // ── Helpers UCI/SAN ────────────────────────────────────
  function uciToSan(afterMoveIdx, uci) {
    if (!uci || uci === "?") return "?";
    var g = new Chess();
    for (var i = 0; i < afterMoveIdx; i++) g.move(moves[i]);
    var r = g.move({ from: uci.slice(0,2), to: uci.slice(2,4), promotion: uci[4] || 'q' });
    return r ? r.san : uci;
  }

  function sanToUci(afterMoveIdx, san) {
    if (!san) return null;
    var g = new Chess();
    for (var i = 0; i < afterMoveIdx; i++) g.move(moves[i]);
    var r = g.move(san);
    if (!r) return null;
    return r.from + r.to + (r.promotion || "");
  }

  // ── Move list ──────────────────────────────────────────
  function buildMoveList() {
    moveList.innerHTML = "";
    for (var i = 0; i < moves.length; i += 2) {
      var num = Math.floor(i / 2) + 1;
      var row = document.createElement("div");
      row.className = "move-row";

      var numEl = document.createElement("span");
      numEl.className = "move-num";
      numEl.textContent = num + ".";
      row.appendChild(numEl);

      row.appendChild(makeMoveToken(i + 1, moves[i]));
      if (moves[i + 1]) row.appendChild(makeMoveToken(i + 2, moves[i + 1]));
      moveList.appendChild(row);
    }
  }

  function makeMoveToken(idx, san) {
    var el = document.createElement("span");
    el.className = "move-token";
    el.textContent = san;
    el.dataset.idx = idx;
    el.addEventListener("click", function () { goToMove(parseInt(this.dataset.idx)); });
    return el;
  }

  function updateMoveListItem(idx) {
    var data = analysisData[idx];
    if (!data) return;
    var token = moveList.querySelector('[data-idx="' + idx + '"]');
    if (!token) return;
    var prevData = analysisData[idx - 1];
    var isWhite  = idx % 2 === 1;
    var cls = prevData ? classifyMove(prevData.score, data.score, isWhite) : null;
    if (cls) {
      token.style.color = cls.color;
      token.title = cls.label + " (" + data.display + ")";
      var icon = document.createElement("span");
      icon.className = "token-icon";
      icon.textContent = cls.icon;
      token.appendChild(icon);
    }
  }

  function highlightMoveToken(idx) {
    moveList.querySelectorAll(".move-token").forEach(function (el) { el.classList.remove("active"); });
    if (idx > 0) {
      var el = moveList.querySelector('[data-idx="' + idx + '"]');
      if (el) { el.classList.add("active"); el.scrollIntoView({ block: "nearest" }); }
    }
  }

  // ── Modo comparação ────────────────────────────────────
  var boardPlayed = null;
  var boardBest   = null;

  window.showCompare = function (idx) {
    var data    = analysisData[idx];
    if (!data) return;

    comparePanel.style.display = "block";

    // posição após o lance jogado
    var gameAfter = new Chess();
    for (var i = 0; i < idx; i++) gameAfter.move(moves[i]);
    var fenPlayed = gameAfter.fen();

    // posição após o melhor lance
    var gameBest = new Chess();
    for (var i = 0; i < idx - 1; i++) gameBest.move(moves[i]);
    gameBest.move({ from: data.bestmove.slice(0,2), to: data.bestmove.slice(2,4), promotion: data.bestmove[4] || 'q' });
    var fenBest = gameBest.fen();

    var pieceTheme = 'img/chesspieces/wikipedia/{piece}.png';
    var cfg = { pieceTheme: pieceTheme, orientation: boardOrientation };

    if (boardPlayed) { boardPlayed.destroy(); }
    if (boardBest)   { boardBest.destroy();   }

    boardPlayed = Chessboard('boardPlayed', Object.assign({}, cfg, { position: fenPlayed }));
    boardBest   = Chessboard('boardBest',   Object.assign({}, cfg, { position: fenBest   }));

    // destaca casas nos mini-tabuleiros
    setTimeout(function () {
      var uciPlayed = sanToUci(idx - 1, moves[idx - 1]);
      if (uciPlayed) {
        $("#boardPlayed .square-" + uciPlayed.slice(0,2)).css("background", "rgba(255,255,100,0.4)");
        $("#boardPlayed .square-" + uciPlayed.slice(2,4)).css("background", "rgba(255,255,100,0.4)");
      }
      var bm = data.bestmove;
      if (bm && bm !== "?") {
        $("#boardBest .square-" + bm.slice(0,2)).css("background", "rgba(100,255,100,0.4)");
        $("#boardBest .square-" + bm.slice(2,4)).css("background", "rgba(100,255,100,0.4)");
      }
    }, 100);
  };

  document.getElementById("closeCompare").addEventListener("click", function () {
    comparePanel.style.display = "none";
  });

  // ── Sons ───────────────────────────────────────────────
  var audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtx;
  }

  // Som de peça movendo: clique seco de madeira
  function playMove() {
    var ctx = getAudioCtx(), now = ctx.currentTime;

    var buf = ctx.createBuffer(1, ctx.sampleRate * 0.06, ctx.sampleRate);
    var d   = buf.getChannelData(0);
    for (var i = 0; i < d.length; i++) {
      var t = i / ctx.sampleRate;
      d[i]  = (Math.random() * 2 - 1) * Math.exp(-t * 100) * 0.8;
    }

    var src = ctx.createBufferSource();
    src.buffer = buf;

    var band = ctx.createBiquadFilter();
    band.type            = "bandpass";
    band.frequency.value = 1800;
    band.Q.value         = 1.2;

    var gain = ctx.createGain();
    gain.gain.setValueAtTime(1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    src.connect(band);
    band.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  // Som de check: movimento + sino curto e limpo
  function playCheck() {
    playMove();
    var ctx = getAudioCtx(), now = ctx.currentTime + 0.06;

    var osc  = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1047, now);       // C6
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.15); // A5

    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  function playSoundForMove(san) {
    if (!san) return;
    if (san.includes("+") || san.includes("#")) playCheck();
    else                                         playMove();
  }

  // ── Navegação ──────────────────────────────────────────
  function goToMove(idx) {
    var prevIdx = moveIndex;
    moveIndex   = Math.max(0, Math.min(idx, moves.length));

    var tempGame = new Chess();
    for (var i = 0; i < moveIndex; i++) tempGame.move(moves[i]);
    board.position(tempGame.fen(), false);

    moveCounter.textContent = moveIndex + " / " + moves.length;
    prevBtn.disabled = moveIndex === 0;
    nextBtn.disabled = moveIndex === moves.length;

    highlightMoveToken(moveIndex);
    refreshInfoPanel(moveIndex);

    if (moveIndex > prevIdx && moves[moveIndex - 1]) playSoundForMove(moves[moveIndex - 1]);

    // flechas
    clearArrows();
    if (analysisData[moveIndex] && analysisData[moveIndex].bestmove !== "?") {
      var uciPlayed = moveIndex > 0 ? sanToUci(moveIndex - 1, moves[moveIndex - 1]) : null;
      var bm = analysisData[moveIndex].bestmove;
      // só mostra flecha se bestmove for diferente do lance jogado
      if (!uciPlayed || bm !== uciPlayed) {
        drawArrow(bm, "#00bcd4");
      }
    }
  }

  prevBtn.addEventListener("click", function () { if (moveIndex > 0) goToMove(moveIndex - 1); });
  nextBtn.addEventListener("click", function () { if (moveIndex < moves.length) goToMove(moveIndex + 1); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "ArrowLeft"  && moveIndex > 0)            goToMove(moveIndex - 1);
    if (e.key === "ArrowRight" && moveIndex < moves.length) goToMove(moveIndex + 1);
  });

  // ── Botão Analisar ─────────────────────────────────────
  document.getElementById("analyzeBtn").addEventListener("click", function () {
    analysisData = {};
    analyzeQueue = [];
    analyzing    = false;
    comparePanel.style.display = "none";
    resultsModal.classList.remove("open");
    resWhiteVal.textContent = "—";
    resBlackVal.textContent = "—";

    var pgn  = pgnInput.value.trim();
    var game = new Chess();

    if (!game.load_pgn(pgn)) {
      output.innerHTML = '<span style="color:#f44336">❌ PGN inválido.</span>';
      return;
    }

    moves = game.history();
    if (moves.length === 0) {
      output.innerHTML = '<span style="color:#f44336">❌ Nenhum lance encontrado.</span>';
      return;
    }

    pgnInput.style.display  = "none";
    this.style.display      = "none";
    moveList.style.display  = "flex";

    buildMoveList();
    output.innerHTML = '<span style="color:#555">Analisando ' + moves.length + ' lances...</span>';

    analysisData[0] = { score: 0, display: "0.00", bestmove: "?", pvMoves: [], isMate: false };
    for (var i = 1; i <= moves.length; i++) analyzeQueue.push(i);

    goToMove(0);
    runNextAnalysis();
  });

  // ── Flechas no canvas ──────────────────────────────────
  var arrowCanvas = null, arrowCtx = null;
  var userArrows  = [], rightStart = null;

  function ensureCanvas() {
    if (arrowCanvas) return;
    var boardEl = document.getElementById("board");
    boardEl.style.position = "relative";
    arrowCanvas = document.createElement("canvas");
    arrowCanvas.style.cssText = "position:absolute;top:0;left:0;pointer-events:none;z-index:10;";
    boardEl.appendChild(arrowCanvas);
    arrowCtx = arrowCanvas.getContext("2d");
    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);
  }

  function resizeCanvas() {
    var boardEl = document.getElementById("board");
    arrowCanvas.width  = boardEl.offsetWidth;
    arrowCanvas.height = boardEl.offsetHeight;
    redrawAllArrows();
  }

  function squareToXY(sq) {
    var col  = "abcdefgh".indexOf(sq[0]);
    var row  = 8 - parseInt(sq[1]);
    if (boardOrientation === 'black') { col = 7 - col; row = 7 - row; }
    var size = arrowCanvas.width / 8;
    return { x: col * size + size / 2, y: row * size + size / 2 };
  }

  function pixelToSquare(x, y) {
    var size = arrowCanvas.width / 8;
    var col  = Math.floor(x / size);
    var row  = Math.floor(y / size);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    if (boardOrientation === 'black') { col = 7 - col; row = 7 - row; }
    return "abcdefgh"[col] + (8 - row);
  }

  function drawArrowBetween(from, to, color, alpha) {
    var f    = squareToXY(from), t = squareToXY(to);
    var size = arrowCanvas.width / 8;
    arrowCtx.save();
    arrowCtx.globalAlpha = alpha || 0.82;
    arrowCtx.strokeStyle = color;
    arrowCtx.fillStyle   = color;
    arrowCtx.lineWidth   = size * 0.16;
    arrowCtx.lineCap     = "round";
    var dx = t.x-f.x, dy = t.y-f.y;
    var len = Math.sqrt(dx*dx+dy*dy);
    var ux = dx/len, uy = dy/len;
    var head = size * 0.36;
    arrowCtx.beginPath();
    arrowCtx.moveTo(f.x, f.y);
    arrowCtx.lineTo(t.x - ux*head*0.6, t.y - uy*head*0.6);
    arrowCtx.stroke();
    var angle = Math.atan2(dy, dx);
    arrowCtx.beginPath();
    arrowCtx.moveTo(t.x, t.y);
    arrowCtx.lineTo(t.x - head*Math.cos(angle-0.4), t.y - head*Math.sin(angle-0.4));
    arrowCtx.lineTo(t.x - head*Math.cos(angle+0.4), t.y - head*Math.sin(angle+0.4));
    arrowCtx.closePath();
    arrowCtx.fill();
    arrowCtx.restore();
  }

  function drawArrow(uci, color) {
    if (!uci || uci.length < 4) return;
    ensureCanvas();
    drawArrowBetween(uci.slice(0,2), uci.slice(2,4), color, 0.75);
  }

  function clearArrows() {
    if (!arrowCtx) return;
    arrowCtx.clearRect(0, 0, arrowCanvas.width, arrowCanvas.height);
  }

  function redrawAllArrows() {
    if (!arrowCtx) return;
    clearArrows();
    if (analysisData[moveIndex] && analysisData[moveIndex].bestmove !== "?") {
      drawArrowBetween(analysisData[moveIndex].bestmove.slice(0,2), analysisData[moveIndex].bestmove.slice(2,4), "#00bcd4", 0.75);
    }
    userArrows.forEach(function (a) { drawArrowBetween(a.from, a.to, "#f5a623", 0.85); });
  }

  var boardEl = document.getElementById("board");
  boardEl.addEventListener("mousedown", function (e) {
    if (e.button !== 2) return;
    ensureCanvas();
    var rect = boardEl.getBoundingClientRect();
    rightStart = pixelToSquare(e.clientX - rect.left, e.clientY - rect.top);
  });
  boardEl.addEventListener("mouseup", function (e) {
    if (e.button !== 2 || !rightStart) return;
    var rect = boardEl.getBoundingClientRect();
    var sq   = pixelToSquare(e.clientX - rect.left, e.clientY - rect.top);
    if (sq && sq !== rightStart) {
      var ex = userArrows.findIndex(function (a) { return a.from === rightStart && a.to === sq; });
      if (ex >= 0) userArrows.splice(ex, 1); else userArrows.push({ from: rightStart, to: sq });
    } else {
      userArrows = [];
    }
    rightStart = null;
    redrawAllArrows();
  });
  boardEl.addEventListener("contextmenu", function (e) { e.preventDefault(); });

});
