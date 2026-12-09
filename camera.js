/**
 * AGROSENSE - MONITORAMENTO AO VIVO (CAMERA SIMULADA)
 * Modulo independente: injeta a secao no dashboard e desenha o galpao em <canvas>.
 * A imagem reage aos dados do painel: temperatura, luminosidade, nivel de agua,
 * ventilador e iluminacao. Le os dados por AgroSenseIoTService (iotService.js).
 * Nenhuma imagem real e usada: tudo e ilustracao gerada no navegador.
 */
(() => {
  "use strict";

  const W = 640, H = 360, HOR = 120, SCALE = 2;
  const VIEWS = [
    { nome: "Visão geral", s: 1, fx: 0.5, fy: 0.5 },
    { nome: "Bebedouros", s: 1.7, fx: 0.3, fy: 0.78 },
    { nome: "Ventilação", s: 1.9, fx: 0.5, fy: 0.15 }
  ];
  // Para usar um video real, salve o arquivo em assets/galpao.mp4. Sem ele, a cena animada e usada.
  const VIDEO_SRC = "assets/galpao.mp4";
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- Estilo (usa .card, .hd, .sub e .btn do painel) ---------- */
  const style = document.createElement("style");
  style.textContent = `
    .cam-frame{position:relative;border-radius:10px;overflow:hidden;background:#06100d;aspect-ratio:16/9;max-width:960px}
    .cam-frame canvas{display:block;width:100%;height:100%}
    .cam .btn[aria-pressed="true"]{background:#1f7a5a;color:#fff;border-color:#1f7a5a}
    .cam .tools{flex-wrap:wrap}
    #camLegenda{margin-top:10px}`;
  document.head.appendChild(style);

  /* ---------- Secao no DOM ---------- */
  const sec = document.createElement("section");
  sec.className = "card cam";
  sec.id = "camera";
  sec.setAttribute("aria-label", "Monitoramento ao vivo");
  sec.innerHTML = `
    <div class="hd">
      <div><h2>Monitoramento ao vivo</h2>
      <p class="sub">Câmera simulada do galpão. A imagem muda com a temperatura, a luz e o ventilador do painel.</p></div>
      <div class="tools">
        ${VIEWS.map((v, i) => `<button class="btn" data-cam="${i}" aria-pressed="${i === 0}">${v.nome}</button>`).join("")}
        <button class="btn" id="camPausa">Pausar</button>
        <button class="btn" id="camFoto">Salvar imagem</button>
      </div>
    </div>
    <div class="cam-frame"><canvas id="camCanvas" width="${W * SCALE}" height="${H * SCALE}" role="img" aria-label="Imagem simulada do galpão"></canvas></div>
    <p class="sub" id="camLegenda"></p>`;
  const ancora = document.getElementById("conexao");
  if (ancora) ancora.before(sec); else document.querySelector("main").appendChild(sec);

  const cv = document.getElementById("camCanvas"), ctx = cv.getContext("2d");
  let view = 0, pausado = false;

  /* ---------- Dados do painel ---------- */
  function galpaoId() {
    const m = ((document.getElementById("tituloGalpao") || {}).textContent || "").match(/\d+/);
    return m ? m[0].padStart(2, "0") : "01";
  }
  const MAPA = { ventilador_01: "vent", iluminacao_01: "luz", abastecimento_01: "bomba", cortina_01: "cortina" };
  // Le o estado dos interruptores na tela (secao Controle de atuadores), a fonte mais fiel ao que o usuario ve.
  function lerSwitches() {
    const raiz = document.getElementById("atuadores"), out = {};
    if (!raiz) return out;
    const folhas = Array.from(raiz.querySelectorAll("*")).filter(e => !e.children.length);
    Object.keys(MAPA).forEach(id => {
      const alvo = folhas.find(e => e.textContent.trim() === id);
      for (let n = alvo; n && n !== raiz; n = n.parentElement) {
        const sw = n.querySelector('input[type="checkbox"],[role="switch"],[role="checkbox"],[aria-checked],[aria-pressed],[class*="switch"],[class*="toggle"],[class*="sw"]');
        if (!sw) continue;
        if (sw.matches("input")) out[MAPA[id]] = sw.checked;
        else {
          const aria = sw.getAttribute("aria-checked") || sw.getAttribute("aria-pressed");
          out[MAPA[id]] = aria != null ? aria === "true" : /\b(on|ativo|active|checked)\b/i.test(sw.className);
        }
        break;
      }
    });
    return out;
  }

  function dados() {
    const S = window.AgroSenseIoTService, g = galpaoId();
    let l = null, at = {};
    try {
      const a = S.lerLeituras(g).length ? S.lerLeituras(g) : S.lerLeituras(String(parseInt(g, 10)));
      l = a[a.length - 1] || null;
    } catch (e) { /* sem leituras ainda */ }
    try {
      const e = S.lerEstadoAtuadores() || {};
      at = (e[g] && typeof e[g] === "object") ? e[g] : e;
    } catch (e) { /* sem estado salvo */ }
    return Object.assign({
      g, t: l ? l.t : 26, u: l ? l.u : 60, lux: l ? l.l : 300, agua: l ? l.a : 70,
      vent: !!at.ventilador_01, luz: !!at.iluminacao_01, bomba: !!at.abastecimento_01, cortina: !!at.cortina_01
    }, lerSwitches());
  }

  /* ---------- Video opcional ---------- */
  const vid = document.createElement("video");
  let temVideo = false;
  vid.muted = true; vid.loop = true; vid.playsInline = true; vid.preload = "auto";
  vid.addEventListener("loadeddata", () => { temVideo = true; if (!reduce && !pausado) vid.play().catch(() => {}); });
  vid.src = VIDEO_SRC;
  function desenharVideo() {
    const r = Math.max(W / vid.videoWidth, H / vid.videoHeight), w = vid.videoWidth * r, h = vid.videoHeight * r;
    ctx.drawImage(vid, (W - w) / 2, (H - h) / 2, w, h);
  }

  /* ---------- Aves ---------- */
  const aves = Array.from({ length: 55 }, () => ({
    x: Math.random(), d: Math.random(), dir: Math.random() < 0.5 ? -1 : 1,
    v: 0.02 + Math.random() * 0.04, ph: Math.random() * 6.28, pausa: 0,
    cor: Math.random() < 0.3 ? "#c98f5a" : "#efe6d3"
  }));
  function moverAves(dt, calor) {
    const f = (calor ? 0.35 : 1) * (reduce ? 0.25 : 1);
    aves.forEach(a => {
      a.ph += dt * 6 * f;
      if (a.pausa > 0) { a.pausa -= dt; return; }
      a.x += a.dir * a.v * dt * f;
      a.d = clamp(a.d + (Math.random() - 0.5) * dt * 0.04, 0, 1);
      if (a.x < 0 || a.x > 1) { a.dir *= -1; a.x = clamp(a.x, 0, 1); }
      if (Math.random() < dt * 0.25) a.pausa = 0.5 + Math.random() * 2;
      if (Math.random() < dt * 0.1) a.dir *= -1;
    });
  }

  /* ---------- Cena ---------- */
  let angulo = 0, vel = 0, luzNivel = 0, proxAt = 0;
  function cena(d, brilho) {
    const g = ctx.createLinearGradient(0, 0, 0, HOR);
    g.addColorStop(0, "#5b6b66"); g.addColorStop(1, "#7d8d86");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, HOR);
    const p = ctx.createLinearGradient(0, HOR, 0, H);
    p.addColorStop(0, "#9c8456"); p.addColorStop(1, "#c4a86d");
    ctx.fillStyle = p; ctx.fillRect(0, HOR, W, H - HOR);

    // luminarias no teto da parede de fundo
    [0.15, 0.85].forEach(px => {
      ctx.fillStyle = luzNivel > 0.5 ? "#fff6c9" : "#4a5752";
      ctx.fillRect(W * px - 22, 14, 44, 7);
    });
    // ventilador
    const cx = W / 2, cy = 62;
    ctx.fillStyle = "#2f3a37"; ctx.beginPath(); ctx.arc(cx, cy, 40, 0, 6.29); ctx.fill();
    ctx.fillStyle = "#8c9b95";
    for (let i = 0; i < 4; i++) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(angulo + i * Math.PI / 2);
      ctx.beginPath(); ctx.ellipse(0, -18, 8, 19, 0, 0, 6.29); ctx.fill(); ctx.restore();
    }
    if (vel > 2) { ctx.fillStyle = `rgba(190,210,204,${Math.min(0.4, vel / 25)})`; ctx.beginPath(); ctx.arc(cx, cy, 37, 0, 6.29); ctx.fill(); }
    ctx.fillStyle = "#1c2422"; ctx.beginPath(); ctx.arc(cx, cy, 5, 0, 6.29); ctx.fill();

    // linhas da cama de aviario (perspectiva)
    ctx.strokeStyle = "rgba(90,70,35,.35)"; ctx.lineWidth = 1;
    for (let i = 0; i <= 8; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + (i - 4) * 14, HOR); ctx.lineTo(i * W / 8, H); ctx.stroke(); }
    // linhas de comedouro e bebedouro
    [0.27, 0.73].forEach((bx, k) => {
      const topo = W / 2 + (bx - 0.5) * 70, base = W * bx;
      ctx.fillStyle = k ? "#7a8a99" : "#6e8aa0";
      ctx.beginPath(); ctx.moveTo(topo - 2, HOR); ctx.lineTo(topo + 2, HOR); ctx.lineTo(base + 14, H); ctx.lineTo(base - 14, H); ctx.fill();
      for (let i = 1; i < 7; i++) {
        const t = i / 7, y = HOR + (H - HOR) * t * t, x = topo + (base - topo) * t * t;
        const pulso = d.bomba ? 1 + 0.3 * Math.sin(performance.now() / 180 - i) : 1;
        ctx.fillStyle = d.bomba ? "#5bb8ff" : "#c9d6df"; ctx.beginPath(); ctx.arc(x, y, (1.5 + t * 5) * pulso, 0, 6.29); ctx.fill();
      }
    });

    // aves, de tras para frente
    aves.slice().sort((a, b) => a.d - b.d).forEach(a => {
      const s = 0.35 + a.d * 1.1;
      const x = W / 2 + (a.x - 0.5) * W * (0.5 + a.d * 0.55);
      const y = HOR + 10 + a.d * (H - HOR - 20) + Math.sin(a.ph) * s * 0.8;
      ctx.fillStyle = "rgba(0,0,0,.18)"; ctx.beginPath(); ctx.ellipse(x, y + 5 * s, 9 * s, 2.5 * s, 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = a.cor; ctx.beginPath(); ctx.ellipse(x, y, 9 * s, 6 * s, 0, 0, 6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(x + a.dir * 8 * s, y - 4 * s, 3.4 * s, 0, 6.29); ctx.fill();
      ctx.fillStyle = "#c0392b"; ctx.fillRect(x + a.dir * 8 * s - s, y - 8 * s, 2 * s, 2 * s);
    });

    // cortinas laterais: fechadas quando desligadas, recolhidas quando abertas
    const larg = d.cortina ? 14 : 70;
    ctx.fillStyle = "rgba(61,107,87,.88)";
    ctx.fillRect(0, 0, larg, H); ctx.fillRect(W - larg, 0, larg, H);
    ctx.strokeStyle = "rgba(0,0,0,.18)";
    for (let x = 10; x < larg; x += 12) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); ctx.beginPath(); ctx.moveTo(W - x, 0); ctx.lineTo(W - x, H); ctx.stroke(); }

    // luz acesa: halos nas luminarias e poças de luz no piso
    if (luzNivel > 0.02) {
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      [[0.15, 0, 18], [0.85, 0, 18], [0.22, 0.55, 190], [0.78, 0.55, 190], [0.5, 0.82, 170]].forEach(([px, py, r]) => {
        const gx = W * px, gy = py ? HOR + (H - HOR) * py : 18;
        const g = ctx.createRadialGradient(gx, gy, 6, gx, gy, r);
        g.addColorStop(0, `rgba(255,226,150,${0.4 * luzNivel})`); g.addColorStop(1, "rgba(255,226,150,0)");
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      });
      ctx.restore();
    }
  }

  /* ---------- Quadro completo ---------- */
  let rafId = 0, ultimo = performance.now(), dadosAtual = dados(), proxLeitura = 0, relogio = 0;

  function quadro(agora) {
    const dt = Math.min(0.1, (agora - ultimo) / 1000); ultimo = agora;
    if (agora > proxLeitura) { dadosAtual = dados(); proxLeitura = agora + 1000; legenda(dadosAtual); }
    const d = dadosAtual;
    if (agora > proxAt) { Object.assign(d, lerSwitches()); proxAt = agora + 150; }
    // transicoes suaves: o ventilador acelera/desacelera e a luz acende/apaga aos poucos
    vel += ((d.vent ? 10 : 0) - vel) * Math.min(1, dt * 1.6);
    luzNivel += ((d.luz ? 1 : 0) - luzNivel) * Math.min(1, dt * 5);
    const ambiente = clamp(d.lux / 500, 0.08, 1);
    const base = clamp(ambiente * 0.6, 0.1, 0.55) + (d.cortina ? 0.12 : 0);
    const brilho = base + (1 - base) * luzNivel;
    const noite = brilho < 0.35, calor = d.t > 32;

    if (!pausado) {
      moverAves(dt, calor);
      angulo += vel * dt;
    }

    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    const v = VIEWS[view];
    ctx.save();
    ctx.translate(W / 2, H / 2); ctx.scale(v.s, v.s);
    ctx.translate(-clamp(v.fx, 0.5 / v.s, 1 - 0.5 / v.s) * W, -clamp(v.fy, 0.5 / v.s, 1 - 0.5 / v.s) * H);
    if (temVideo) desenharVideo(); else cena(d, brilho);
    ctx.restore();

    // iluminacao e efeitos de camera
    ctx.fillStyle = `rgba(0,0,0,${(1 - brilho) * 0.85})`; ctx.fillRect(0, 0, W, H);
    if (noite) { ctx.fillStyle = "rgba(30,255,130,.14)"; ctx.fillRect(0, 0, W, H); }
    if (calor) { ctx.fillStyle = "rgba(255,110,40,.1)"; ctx.fillRect(0, 0, W, H); }
    if (!reduce && !pausado) {
      ctx.fillStyle = noite ? "rgba(200,255,220,.5)" : "rgba(255,255,255,.18)";
      for (let i = 0; i < (noite ? 90 : 25); i++) ctx.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5);
    }

    // informacoes sobre a imagem
    ctx.font = "600 13px 'Hanken Grotesk', system-ui, sans-serif";
    ctx.textBaseline = "top";
    const txt = (t, x, y, al) => {
      ctx.textAlign = al || "left"; ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillText(t, x + 1, y + 1);
      ctx.fillStyle = "#f4fff9"; ctx.fillText(t, x, y);
    };
    txt(`Câmera ${view + 1} · Galpão ${d.g} · ${v.nome}`, 14, 12);
    const ponto = !pausado && Math.floor(agora / 600) % 2 === 0;
    ctx.fillStyle = pausado ? "#e0b13a" : (ponto ? "#e5484d" : "rgba(229,72,77,.25)");
    ctx.beginPath(); ctx.arc(W - 150, 19, 5, 0, 6.29); ctx.fill();
    txt(pausado ? "Pausado" : "Ao vivo", W - 138, 12);
    txt(new Date().toLocaleString("pt-BR"), 14, H - 26);
    txt(`${d.t.toFixed(1)} °C · ${Math.round(d.u)}% umidade`, W - 14, H - 26, "right");
    const avisos = [];
    if (calor) avisos.push("Temperatura alta");
    if (d.agua < 25) avisos.push("Água baixa");
    if (noite) avisos.push("Visão noturna");
    avisos.forEach((a, i) => txt(a, 14, 36 + i * 18));

    if (!pausado) rafId = requestAnimationFrame(quadro);
  }
  function iniciar() { cancelAnimationFrame(rafId); ultimo = performance.now(); rafId = requestAnimationFrame(quadro); }

  function legenda(d) {
    document.getElementById("camLegenda").textContent =
      `Galpão ${d.g}: ${d.t.toFixed(1)} °C, ${Math.round(d.u)}% de umidade, ${Math.round(d.lux)} lux, reservatório em ${Math.round(d.agua)}%. ` +
      `Ventilador ${d.vent ? "ligado" : "desligado"}, iluminação ${d.luz ? "ligada" : "desligada"}.`;
  }

  /* ---------- Controles ---------- */
  sec.querySelectorAll("[data-cam]").forEach(b => b.addEventListener("click", () => {
    view = Number(b.dataset.cam);
    sec.querySelectorAll("[data-cam]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    if (pausado) iniciar();
  }));
  document.getElementById("camPausa").addEventListener("click", e => {
    pausado = !pausado;
    if (temVideo) { if (pausado) vid.pause(); else vid.play().catch(() => {}); }
    e.currentTarget.textContent = pausado ? "Retomar" : "Pausar";
    iniciar();
  });
  document.getElementById("camFoto").addEventListener("click", () => {
    try { cv.toBlob(blob => {
      const a = document.createElement("a"), n = new Date();
      const p = x => String(x).padStart(2, "0");
      a.href = URL.createObjectURL(blob);
      a.download = `agrosense-galpao${dadosAtual.g}-${n.getFullYear()}${p(n.getMonth() + 1)}${p(n.getDate())}-${p(n.getHours())}${p(n.getMinutes())}${p(n.getSeconds())}.png`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }); } catch (e) { alert("Não foi possível salvar: o navegador bloqueia a captura de vídeo aberto direto do disco. Use o site publicado."); }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !pausado) iniciar();
  });

  legenda(dadosAtual);
  iniciar();
})();
