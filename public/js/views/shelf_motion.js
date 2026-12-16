// Movimento do livro do Modo Estante (sem DOM: só números, fácil de testar).
//
// Cada parte do gesto (puxar para fora, atravessar a tela, girar, crescer) é uma mola
// criticamente amortecida: começa com velocidade zero, acelera e assenta sem oscilar nem
// "frear de repente". As partes têm atrasos diferentes e se sobrepõem, como a mão de alguém.
// O caminho é amostrado em quadros e tocado pela Web Animations API (transform e opacity),
// que roda no compositor: o JavaScript não trabalha durante a animação.

const lerp = (a, b, t) => a + (b - a) * t;

// Mola criticamente amortecida de 0 a 1. Chega a 99,9% em `duration` segundos.
export function spring(t, delay, duration) {
  const x = t - delay;
  if (x <= 0) return 0;
  const omega = 9.23 / duration;
  const value = 1 - (1 + omega * x) * Math.exp(-omega * x);
  return value > 0.9995 ? 1 : value;
}

// Ida (estante → destaque) e volta (destaque → estante): tempos em segundos.
const OPEN = {
  duration: 1.25,
  pull: [0, 0.5],
  move: [0.12, 1.05],
  turn: [0.2, 1.05],
  grow: [0.1, 1.0]
};

const CLOSE = {
  duration: 1.05,
  turn: [0, 0.85],
  move: [0.04, 0.85],
  grow: [0.04, 0.8],
  pull: [0.55, 0.5]
};

export const OPEN_MS = OPEN.duration * 1000;
export const CLOSE_MS = CLOSE.duration * 1000;

// Progresso de cada parte no instante t (segundos).
export function channelsAt(t, direction = 'open') {
  if (direction === 'open') {
    return {
      pull: spring(t, ...OPEN.pull),
      move: spring(t, ...OPEN.move),
      turn: spring(t, ...OPEN.turn),
      grow: spring(t, ...OPEN.grow)
    };
  }

  return {
    pull: 1 - spring(t, ...CLOSE.pull),
    move: 1 - spring(t, ...CLOSE.move),
    turn: 1 - spring(t, ...CLOSE.turn),
    grow: 1 - spring(t, ...CLOSE.grow)
  };
}

// Posição do livro para um conjunto de progressos.
// from: { x, y, s, h, rz? } (sobre a lombada; rz = -90 para um livro deitado) · to: { x, y } (vaga de destaque) · dims: { W, H, T }
export function flightState(c, from, to, dims) {
  const s = lerp(from.s, 1, c.grow);
  const ry = 90 * (1 - c.turn);
  const rad = (ry * Math.PI) / 180;
  // Mantém a face voltada para o usuário no plano da tela (sem "pular" de tamanho no início e no fim).
  const faceDepth = ((dims.W / 2) * Math.sin(rad) + (dims.T / 2) * Math.cos(rad)) * s;
  const a = 0.4 * c.pull + 0.6 * c.move;
  const out = 4 * a * (1 - a) * Math.min(160, dims.W * 0.55);
  const lift = c.pull * (1 - c.move) * Math.min(32, from.h * 0.12);

  // Livro deitado: endireita junto com a saída da estante, antes de terminar o giro.
  const rz = (from.rz || 0) * (1 - (0.35 * c.pull + 0.65 * c.move));

  return {
    x: lerp(from.x, to.x, c.move),
    y: lerp(from.y, to.y, c.move) - lift,
    z: -faceDepth + out,
    ry,
    rz,
    rx: -6 * c.pull * (1 - c.move) + 2.5 * Math.sin(Math.PI * c.turn),
    s,
    front: 0.82 * (1 - c.turn) ** 1.6,
    side: 0.5 * c.turn
  };
}

export function transformOf({ x, y, z, ry, rx, s, rz = 0 }) {
  return `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateZ(${rz.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg) rotateX(${rx.toFixed(3)}deg) scale(${s.toFixed(4)})`;
}

// Quadros para a Web Animations API (um a cada ~16 ms).
export function flightFrames(direction, from, to, dims) {
  const total = direction === 'open' ? OPEN.duration : CLOSE.duration;
  const steps = Math.round(total * 60);
  const frames = { box: [], front: [], side: [] };

  for (let i = 0; i <= steps; i += 1) {
    const state = flightState(channelsAt((i / steps) * total, direction), from, to, dims);
    frames.box.push({ transform: transformOf(state) });
    frames.front.push({ opacity: state.front.toFixed(3) });
    frames.side.push({ opacity: state.side.toFixed(3) });
  }

  return frames;
}

// Posição final (em destaque), com a inclinação do cursor ou do dedo.
export function restingTransform(to, dims, tilt = { x: 0, y: 0, dx: 0 }) {
  return `translate3d(${(to.x + (tilt.dx || 0)).toFixed(2)}px, ${to.y.toFixed(2)}px, ${(-dims.T / 2).toFixed(2)}px) rotateY(${tilt.y.toFixed(2)}deg) rotateX(${tilt.x.toFixed(2)}deg)`;
}

// Troca de livro no palco: o atual sai girando para um lado e o próximo entra pelo outro.
// A opacidade vai num elemento à parte (opacidade num elemento 3D o achataria).
export function swapFrames(to, dims, dir, phase) {
  const steps = 30;
  const frames = { box: [], fade: [] };
  const shift = Math.min(dims.W * 0.9, 320);

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    // saída: acelera; entrada: mola (assenta suave)
    const p = phase === 'out' ? t * t : spring(t * 0.62, 0, 0.62);
    const k = phase === 'out' ? p : 1 - p;
    const sign = phase === 'out' ? -dir : dir;
    frames.box.push({ transform: restingTransform(to, dims, { x: 0, y: sign * 38 * k, dx: sign * shift * k }) });
    frames.fade.push({ opacity: (1 - k).toFixed(3) });
  }

  return frames;
}
