# Etapa 4 — Combate

Código: `packages/physics/src/{collisions,cutting}`, `packages/game-core/src/match/DuelSimulation.ts`.
Parâmetros: `defaultPhysicsConfig.combat` e `line.{collisionRadius,abrasiveness,wearResistance,maxStrength}`.

## Colisão (LineCollisionEngine)
- Segmentos com espessura (raio de colisão `collisionRadius`, separado do diâmetro visual). Distância mínima 3D entre
  segmentos (`closestPointsSegments`). Cruzamento só visual (alturas diferentes) não gera contato.
- Broad phase: grade espacial 3D (`cellSize`); só pares de linhas diferentes a menos de `contactMargin`.
- Por subpasso: `prepare()` guarda a normal n₀ (A→B) de cada par próximo; `resolve(h)` depois da física separa as
  linhas até `rA+rB` (correção de posição ponderada por massas inversas), anula a velocidade normal de aproximação e
  aplica atrito de Coulomb (limite μ·N·h). Como a normal vem do instante anterior, linhas rápidas não atravessam
  (anti-tunneling). Saída por contato: distância, ponto, segmentos, velocidade relativa, direção do deslizamento,
  força normal filtrada, ângulo de cruzamento.
- Força normal: `N = Δλ/h² + j/h` (correção de posição + impulso de velocidade), filtrada (`normalForceSmoothingS`).

## Desgaste e rompimento (CuttingSystem)
```
FrictionPower = μ · N · v_t
Wear          = k · FrictionPower · Δt · sin θ · (abrasividade do outro / resistência própria)
Sobrecarga    = rate · (T_filtrada/T_max − 1) · Δt   (só se T_filtrada > T_max)
Integridade   = 1 − desgaste − sobrecarga  →  rompe no segmento que chega a 0
```
Desgaste e sobrecarga ficam por segmento. Contato parado, paralelo ou sem pressão quase não desgasta; não há corte instantâneo.

## Pós-rompimento (`KiteSimulation.breakLine`)
Pipa desconectada (`flight = 'free'`), tensão = 0, velocidade preservada, forças aerodinâmicas mantidas,
estabilidade aerodinâmica reduzida (`freeStabilityFactor`) + torque residual proporcional à tensão liberada
(`breakKick`). A linha rompida permanece simulada: metade no carretel, metade arrastada pela pipa.

## DuelSimulation (game-core)
Duas ou mais pipas/linhas no mesmo mundo, sem renderização. Por ciclo: controladores → por subpasso
[capturar contatos → física → resolver colisões → desgaste/rompimento]. Eventos: LINE_CONTACT, LINE_DAMAGED,
LINE_BROKEN, KITE_LOST, PLAYER_ELIMINATED, MATCH_FINISHED. Regra provisória: perdeu a linha, perdeu a rodada
(regras completas e pontuação na Etapa 8).

## Testes
`tests/line-collisions` (19), `tests/cutting-system` (fórmula, progressão, abrasividade, sobrecarga, pós-rompimento, duelos).
