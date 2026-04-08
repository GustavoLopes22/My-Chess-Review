const engine = new Worker("stockfish.js");

let output = document.getElementById("output");

engine.onmessage = function(event) {
    output.textContent += event.data + "\n";
};

engine.postMessage("uci");

function analisar() {
    output.textContent = "";

    const pgn = document.getElementById("pgnInput").value;

    // posição inicial (vamos melhorar depois com PGN real)
    engine.postMessage("position startpos");
    engine.postMessage("go depth 12");
}