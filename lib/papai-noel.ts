// Papai Noel do sininho (components/Sininho.tsx): quando chega um aviso na
// época de Natal (lib/natal.ts), ele entra voando pela lateral da tela, para
// do lado do sininho, bate nele três vezes (o sino balança) e vai embora.
// Tudo com Web Animations, num elemento solto no <body> que se remove sozinho
// no fim: não mexe no React nem bloqueia cliques (pointer-events: none).
// Quem pediu "reduzir movimento" no sistema não vê o voo, só ouve o som.

const TAM = 72; // px do desenho

// Desenho virado pra esquerda, com o braço direito (o da mão que bate) num
// grupo próprio que gira no ombro.
const DESENHO = `
<svg viewBox="0 0 80 80" width="${TAM}" height="${TAM}" aria-hidden="true" style="overflow:visible">
  <ellipse cx="44" cy="76" rx="16" ry="2.5" fill="rgba(15,23,42,.18)"/>
  <path d="M28 44 Q27 70 34 72 L56 72 Q62 70 60 44 Q55 36 44 36 Q32 36 28 44 Z" fill="#D7263D"/>
  <path d="M52 40 Q61 44 60 60 Q60 70 56 72 L50 72 Q55 58 52 40 Z" fill="#A61B2E"/>
  <rect x="27" y="57" width="34" height="6" rx="2" fill="#1F2937"/>
  <rect x="40" y="56" width="8" height="8" rx="1.5" fill="none" stroke="#F2C14E" stroke-width="2"/>
  <rect x="30" y="70" width="11" height="6" rx="3" fill="#1F2937"/>
  <rect x="47" y="70" width="11" height="6" rx="3" fill="#1F2937"/>
  <g class="pn-braco-esq">
    <path d="M58 44 Q68 50 66 60" stroke="#D7263D" stroke-width="7" stroke-linecap="round" fill="none"/>
    <circle cx="66" cy="61" r="4" fill="#1F2937"/>
  </g>
  <path d="M30 40 Q36 58 44 60 Q52 58 58 40 Q50 44 44 44 Q38 44 30 40 Z" fill="#F7F7F7"/>
  <circle cx="44" cy="30" r="11" fill="#F6C9A8"/>
  <circle cx="40" cy="29" r="1.4" fill="#1F2937"/>
  <circle cx="47" cy="29" r="1.4" fill="#1F2937"/>
  <circle cx="38" cy="33" r="2" fill="#F29A8C" opacity=".7"/>
  <circle cx="44" cy="32" r="2.2" fill="#E98473"/>
  <path d="M33 34 Q34 46 44 48 Q54 46 55 34 Q50 38 44 37 Q38 38 33 34 Z" fill="#FFFFFF"/>
  <path d="M38 37 Q44 35 50 37" stroke="#E5E7EB" stroke-width="1.5" fill="none"/>
  <path d="M32 23 Q34 8 48 8 Q58 9 60 18 Q62 24 59 27 Q57 20 52 19 Q55 22 56 24 Z" fill="#D7263D"/>
  <circle cx="60" cy="28" r="3.6" fill="#F7F7F7"/>
  <rect x="31" y="20" width="27" height="7" rx="3.5" fill="#F7F7F7"/>
  <g class="pn-braco">
    <path d="M31 45 Q22 42 15 36" stroke="#D7263D" stroke-width="7" stroke-linecap="round" fill="none"/>
    <circle cx="13.5" cy="34.5" r="4.4" fill="#1F2937"/>
  </g>
</svg>`;

let voando = false;

// Devolve false quando não voa (movimento reduzido, já voando, sino
// escondido): aí quem chamou toca o som na hora.
export function chamarPapaiNoel(sino: HTMLElement, aoBater: () => void): boolean {
  if (typeof window === "undefined" || voando) return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  if (!document.body.animate) return false;

  const r = sino.getBoundingClientRect();
  if (r.width === 0) return false;
  voando = true;

  const largura = window.innerWidth;
  // A mão fica no canto esquerdo do desenho: ele para à direita do sino. Se o
  // sino estiver colado na borda direita, vem pela esquerda, espelhado.
  const pelaDireita = r.right + TAM + 8 < largura;
  const paradoX = pelaDireita ? r.right - 22 : r.left - TAM + 22;
  const paradoY = Math.max(4, r.top + r.height / 2 - TAM * 0.42);
  const espelho = pelaDireita ? "" : " scaleX(-1)";

  const noel = document.createElement("div");
  noel.setAttribute("aria-hidden", "true");
  noel.style.cssText = `position:fixed;left:0;top:0;width:${TAM}px;height:${TAM}px;z-index:60;pointer-events:none;will-change:transform`;
  noel.innerHTML = DESENHO;
  document.body.appendChild(noel);

  const braco = noel.querySelector<SVGGElement>(".pn-braco");
  if (braco) {
    braco.style.transformBox = "view-box";
    braco.style.transformOrigin = "31px 45px";
  }

  const pos = (x: number, y: number, giro = 0) =>
    `translate(${x}px, ${y}px) rotate(${giro}deg)${espelho}`;
  const foraX = pelaDireita ? largura + 40 : -TAM - 40;
  const lado = pelaDireita ? 1 : -1;
  const meioX = (foraX + paradoX) / 2;

  // Chegada (1,6 s) com balanço de voo, batidas (1 s), saída por cima (1 s).
  const chegada = 1600;
  const batida = 1000;
  const saida = 1000;
  const total = chegada + batida + saida;
  const t = (ms: number) => ms / total;

  const voo = noel.animate(
    [
      { offset: 0, transform: pos(foraX, paradoY - 70, -8 * lado), opacity: 1, easing: "ease-out" },
      { offset: t(chegada * 0.5), transform: pos(meioX, paradoY - 30, 6 * lado), easing: "ease-in-out" },
      { offset: t(chegada * 0.8), transform: pos(paradoX + 14 * lado, paradoY + 6, -4 * lado), easing: "ease-in-out" },
      { offset: t(chegada), transform: pos(paradoX, paradoY, 0), easing: "ease-in-out" },
      { offset: t(chegada + batida), transform: pos(paradoX, paradoY, 0), easing: "ease-in" },
      { offset: t(chegada + batida + saida * 0.4), transform: pos(paradoX + 30 * lado, paradoY - 40, 10 * lado), opacity: 1 },
      { offset: 1, transform: pos(foraX, paradoY - 160, 14 * lado), opacity: 0 },
    ],
    { duration: total, fill: "forwards" }
  );

  // Três batidas no sino: o braço desce, e o sino balança a cada uma.
  const batidas: Keyframe[] = [{ offset: 0, transform: "rotate(0deg)" }];
  for (let i = 0; i < 3; i++) {
    const base = (i / 3) * 0.8;
    batidas.push({ offset: base + 0.12, transform: "rotate(-28deg)" });
    batidas.push({ offset: base + 0.26, transform: "rotate(8deg)" });
  }
  batidas.push({ offset: 1, transform: "rotate(0deg)" });
  braco?.animate(batidas, { duration: batida, delay: chegada, easing: "ease-in-out" });

  const icone = sino.querySelector("svg") ?? sino;
  icone.animate(
    [
      { transform: "rotate(0deg)" },
      { transform: "rotate(18deg)" },
      { transform: "rotate(-16deg)" },
      { transform: "rotate(14deg)" },
      { transform: "rotate(-12deg)" },
      { transform: "rotate(10deg)" },
      { transform: "rotate(-6deg)" },
      { transform: "rotate(0deg)" },
    ],
    { duration: batida + 300, delay: chegada + 80, easing: "ease-out" }
  );
  (icone as HTMLElement | SVGElement).style.transformOrigin = "50% 10%";
  // O "plim" sai na primeira batida, não antes de ele chegar.
  window.setTimeout(aoBater, chegada + 120);

  const fim = () => {
    noel.remove();
    voando = false;
  };
  voo.onfinish = fim;
  voo.oncancel = fim;
  return true;
}
