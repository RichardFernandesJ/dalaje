import type { StringLine, KiteSimulation, PhysicsConfig } from '@ldv/physics';

/** HUD em DOM (nítido sobre o canvas pixelado). Lê o estado; não altera a simulação. */
export class Hud {
  private root = document.createElement('div');
  private panels: HTMLElement[] = [];
  private banner = document.createElement('div');
  private help = document.createElement('div');
  private windEl = document.createElement('div');

  constructor(parent: HTMLElement, names: string[], colors: string[]) {
    this.root.className = 'hud';
    parent.appendChild(this.root);
    names.forEach((n, i) => {
      const p = document.createElement('div');
      p.className = 'panel';
      p.style.borderColor = colors[i]!;
      p.style[i === 0 ? 'right' : 'left'] = '12px';
      p.innerHTML = `<b style="color:${colors[i]}">${n}</b>
        <div class="row"><span>Linha</span><i data-k="len"></i></div>
        <div class="row"><span>Tensão</span><div class="bar"><u data-k="ten"></u></div></div>
        <div class="row"><span>Integridade</span><div class="bar"><u data-k="int" class="good"></u></div></div>
        <div class="row small" data-k="state"></div>`;
      this.root.appendChild(p);
      this.panels.push(p);
    });
    this.windEl.className = 'wind';
    this.banner.className = 'banner';
    this.help.className = 'help';
    this.help.innerHTML = 'Mouse: direcionar · <b>W</b> recolher · <b>S</b> soltar · <b>A/D</b> ajuste lateral · <b>Espaço</b> puxada · <b>Botão direito</b> ajuste fino · <b>R</b> reiniciar';
    this.root.append(this.windEl, this.banner, this.help);
  }

  update(sims: KiteSimulation[], cfg: PhysicsConfig, status: string, winner: number | null, humanIdx = 0, labels: string[] = []) {
    sims.forEach((s, i) => {
      const line = s.line as StringLine;
      const p = this.panels[i]!;
      const q = (k: string) => p.querySelector(`[data-k="${k}"]`) as HTMLElement;
      q('len').textContent = `${line.releasedLength.toFixed(1)} / ${line.totalLength} m`;
      const maxT = line.cfg.maxStrength;
      let integ = 1;
      for (let j = 0; j < line.particleCount - 1; j++) integ = Math.min(integ, line.integrity[j]!);
      const ten = Math.min(1.3, line.smoothTension.length ? Math.max(...Array.from(line.smoothTension.slice(0, line.particleCount - 1))) / maxT : 0);
      (q('ten') as HTMLElement).style.width = `${Math.min(100, ten * 100)}%`;
      (q('ten') as HTMLElement).className = ten > 1 ? 'bad' : ten > 0.7 ? 'warn' : 'good';
      (q('int') as HTMLElement).style.width = `${integ * 100}%`;
      (q('int') as HTMLElement).className = integ < 0.3 ? 'bad' : integ < 0.6 ? 'warn' : 'good';
      const cd = i === humanIdx ? s.controller.quickPullCooldown : 0;
      q('state').textContent = !s.kite.connected ? 'LINHA ROMPIDA — pipa à deriva' : labels[i] ? `manobra: ${labels[i]}` : cd > 0 ? `puxada em recarga ${cd.toFixed(1)}s` : s.kite.flight === 'stalled' ? 'pipa em estol' : 'em voo';
    });
    const w = sims[0]!.wind.sample(sims[0]!.kite.position, sims[0]!.time);
    const sp = Math.hypot(w.x, w.y);
    const ang = (Math.atan2(w.y, w.x) * 180) / Math.PI;
    // direção do vento na tela (isométrica): vetor (x − y, (x + y)/2)
    const sx = w.x - w.y, sy = (w.x + w.y) / 2;
    const screenAng = (Math.atan2(sy, sx) * 180) / Math.PI;
    this.windEl.innerHTML = `Vento <b>${sp.toFixed(1)} m/s</b> <span class="arrow" style="transform:rotate(${screenAng}deg)">➤</span> <small>${ang.toFixed(0)}°</small>`;
    if (status === 'finished') {
      this.banner.style.display = 'block';
      this.banner.innerHTML = winner === null ? 'EMPATE' : winner === humanIdx ? 'VITÓRIA!' : 'DERROTA';
      this.banner.innerHTML += '<small>pressione R para jogar de novo</small>';
    } else this.banner.style.display = 'none';
    void cfg;
  }
}
