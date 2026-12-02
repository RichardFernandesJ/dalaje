# Etapa 3 — Física da linha (StringPhysics, XPBD)

Código: `packages/physics/src/string/StringLine.ts`. Parâmetros: `defaultPhysicsConfig.line`.

## Representação
Cadeia de partículas: 0 = carretel (cinemática), n−1 = pipa (cinemática; recebe a força de reação).
Segmentos de comprimento-alvo ℓ (`segmentLength`); o primeiro, junto ao carretel, varia em [0,5ℓ; 1,5ℓ]:
ao recolher/soltar partículas são removidas/inseridas ali (comprimento liberado = firstLen + (n−2)ℓ,
limitado a [`minLength`, `totalLength`]). `wear` e `integrity` por segmento já existem para a Etapa 4.

## Restrições (XPBD)
- Distância (unilateral): `C = |xᵢ − xᵢ₊₁| − ℓᵢ`, compliance `α = ℓᵢ / EA` (elasticidade, `axialStiffness`).
- Flexão (unilateral): `C = |xᵢ₊₂ − xᵢ| − κ(ℓᵢ+ℓᵢ₊₁)`, `κ = bendStraightness`, compliance `bendCompliance` (flexibilidade).
- `Δλ = (−C − α̃λ)/(Σ w|∇C|² + α̃)`, `α̃ = α/h²`, `Δxᵢ = wᵢ ∇ᵢC Δλ`; tensão do segmento `T = −λ/h²`.
- Distâncias resolvidas por solve tridiagonal direto (Thomas) a cada iteração: com Gauss-Seidel a linha
  ficava "de borracha" (rigidez caía com o nº de segmentos; ~100 iterações para convergir). Com o solve
  direto, 3–4 iterações reproduzem `T = EA·(d−L)/L` (teste de elasticidade).
- Força sobre a pipa = reação das restrições na ponta: `F = λ ∇C / h²` (distância do último segmento + flexão).

## Forças nas partículas
Gravidade, arrasto transversal do vento `−½ρ Cd d ℓ |vₙ| vₙ` (componente normal ao segmento), amortecimento
interno `exp(−c h)`, chão (z ≥ groundZ) com atrito.

## Comportamento
- Frouxa: barriga (compara com a catenária teórica, ±15 %), oscilação amortecida, curva com o vento, pouca força.
- Tensionada: reta, força transmitida, alongamento elástico.

## Integração com a pipa
`KiteSimulation` usa `StringLine` por padrão (`lineModel: 'xpbd'`); `'simple'` mantém a mola da Etapa 2.
Mesmo passo fixo e subpassos da pipa; a linha usa o vento do `WindEngine` em cada partícula.

## Testes
`tests/string-physics/string.test.ts` (20 testes): propriedades, catenária, tensão, elasticidade, comprimento,
recolhimento/soltura, estabilidade, chão, acoplamento com a pipa e determinismo.
