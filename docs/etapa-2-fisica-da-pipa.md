# Etapa 2 — Física de uma pipa

Código: `packages/physics/src/{kite,wind,config,math}`. Parâmetros: `packages/physics/src/config/index.ts` (`defaultPhysicsConfig`, sobrescrevível com `mergeConfig`).

## Modelo
- Mundo: X horizontal, Y profundidade, Z altura; SI (m, s, kg, N).
- `V_rel = V_kite − V_wind`, `q = ½ρ|V_rel|²`, `α = asin(|n·ŵ|)` com `ŵ = −V_rel/|V_rel|`.
- `Lift = q·A·CL`, `CL = liftCoefficient·sin(2α)·(1 − estol)`; `Drag = q·A·CD`, `CD = dragCoefficient·(f0 + (1−f0)·sin²α)`.
- Arrasto ao longo de `ŵ` (contra o movimento relativo do ar); sustentação ⟂ `ŵ`, no plano de `ŵ` e da normal.
- Orientação (quaternion): torque restaurador ∝ `q·A` leva a normal ao alvo `n_t = sinα_t·ŵ + cosα_t·û`; `α_t = trim + pitch·maxPitchOffset`, `û` = "cima" inclinado (bank) para o lado de `steer`. Sem vento não há torque.
- Integração: Euler semi-implícito, passo fixo 60 Hz × 4 subpassos (`KiteSimulation`).
- Estados de voo: `flying`, `stalled`, `grounded`, `free` (linha rompida, Etapa 4).

## Vento (`WindEngine`)
Função determinística de (posição 3D, tempo, seed): vento base, rajadas viajantes, deriva de direção, turbulência (ruído de valor suave), correntes ascendentes e regiões protegidas, com bordas `smoothstep`.

## Controlador híbrido (`HybridController`)
Mouse = ponto-alvo (nunca posição). Erro horizontal → `steer`, erro de altura → `pitch`, A/D → ajuste lateral, W/S → recolher/soltar, Espaço → puxada rápida (duração e cooldown), botão direito → ganho reduzido. Comandos limitados por `commandSlewPerSecond`.

## Linha provisória
`SimpleTether` (mola unilateral) é **temporária**; o StringPhysics XPBD (Etapa 3) a substitui pela interface `LineForceSource`.

## Simulação sem navegador
`npm run sim:kite [segundos]`; testes em `tests/kite-physics`.
