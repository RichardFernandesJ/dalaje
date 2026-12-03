# Etapa 5 — Renderização isométrica e protótipo jogável

`npm run dev:client` → http://localhost:5173 (você contra um rival controlado por manobras do catálogo).

## Arquitetura (apps/client/src)
- `camera/isometric.ts`: `project` = `screenX=(x−y)·s`, `screenY=(x+y)·s·0,5 − z·hs`; `IsoCamera` FIXA (`fit` escolhe a escala
  para a arena inteira; só afeta a imagem). `aimPoint` converte o cursor em ponto-alvo 3D: a reta da tela mais próxima da pipa.
- `rendering/scenery.ts`: praça com fonte, rua, casas com telhado, árvores, grama; ordenação por profundidade (x+y); sombras.
- `rendering/DynamicRenderer.ts`: linhas físicas (partícula a partícula, escurecem com o desgaste, quebram no ponto de corte),
  pipas orientadas pelo quaternion da física (+ rabiola e sombra no chão), faíscas nos contatos, vento (partículas pelo `WindEngine`),
  flash no rompimento. As linhas passam por cima dos telhados sem alterar a física. Pipas desenhadas 2,6× maiores (só visual).
- `controls/InputController.ts`: mouse = mira, W/S linha, A/D lateral, Espaço puxada, botão direito ajuste fino, R reinicia.
- `interface/Hud.ts`: linha liberada, tensão, integridade, estado, vento, resultado.
- `game/Bot.ts`: rival que só usa comandos (manobras P01, P04, C08, ...); a manobra atual aparece no painel.
- Resolução interna 960×540 ampliada sem suavização (pixel art). A simulação (`DuelSimulation`) roda a 60 Hz fixo, independente do FPS.

## Controlador: previsão
O erro de mira usa a posição prevista (`pos + vel·predictionS`), o que amortece as oscilações (desvio-padrão lateral 3,3 m → 0,7 m).

## Calibração de combate (config)
`wearCoefficient 0,025`, `maxStrength 110 N`: um cruzamento isolado não rompe; serrar sustentado sim. Balanceamento fino fica para a Etapa 8.

---
# Catálogo de trajetórias (trajetorias_linhas.txt)
`packages/game-core/src/maneuvers`:
- `catalog.ts`: 49 manobras (retas, curvas, circulares, ritmo, posicionamento, combinadas) como trajetórias-alvo contínuas;
  `PROTOTYPE_SCOPE` = escopo do §11.
- `ManeuverRunner`: percorre o caminho com o ponto de mira, limitado em velocidade (9 m/s), altura e alcance da linha, e administra
  a linha (soltar/recolher) como um jogador. Registra os dados do §8 (`ManeuverRecord`) e emite `kite.move.started/updated/completed`.
- `TrajectoryTracker`: estados do §7 (estável, instável, em aceleração/desaceleração, em recuperação, sob rajada, fora da zona) e
  eventos `kite.stability.changed`, `kite.wind.gust`, `kite.position.recovered`, `kite.opponent.proximity`, `kite.trajectory.crossed`.
- Limite conhecido: com a linha esticada a faixa de altura é pequena; subida vs descida difere ~3 m em vez dos 9 m pedidos.
